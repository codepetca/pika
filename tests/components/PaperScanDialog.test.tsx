import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { PaperScanDialog } from '@/components/test-workspace/PaperScanDialog'

vi.mock('@/lib/paper-scan-read', () => ({ readPaperScan: vi.fn().mockResolvedValue([{ ordinal: 1, barcode: null, name: null }]) }))

const index = { forms: [{ code: 'FORM', copies: 2, pageCount: 2 }], roster: [{ id: 'student-1', name: 'Synthetic Student' }], batches: [{ id: 'batch-1', createdAt: '2026-12-01T00:00:00Z', pageCount: 3 }] }
const review = { id: 'batch-1', version: 1, pageCount: 3, readyCount: 0, booklets: [{ form: 'FORM', booklet: 1, studentId: null, needsStudent: true, names: ['Synthetic'], pages: [{ page: 1, ordinals: [1, 2], selected: null, missingAccepted: false }, { page: 2, ordinals: [], selected: null, missingAccepted: false }], ready: false }], unassigned: [{ ordinal: 3, barcode: null }] }
const response = (body: unknown, ok = true) => ({ ok, json: async () => body })
afterEach(() => { vi.restoreAllMocks(); vi.unstubAllGlobals() })

describe('PaperScanDialog', () => {
  it('resumes a batch and saves a student decision with the current version', async () => {
    const fetchMock = vi.fn().mockResolvedValueOnce(response(index)).mockResolvedValueOnce(response(review)).mockResolvedValueOnce(response({ ...review, version: 2 }))
    vi.stubGlobal('fetch', fetchMock)
    render(<PaperScanDialog testId="test-1" title="Test" onClose={vi.fn()} />)
    fireEvent.click(await screen.findByRole('button', { name: /3 pages/ }))
    expect(await screen.findByText('Read names: Synthetic')).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'View scanned page 3' })).toHaveAttribute('href', '/api/teacher/tests/test-1/paper/scans/batch-1/file#page=3')
    fireEvent.change(screen.getByLabelText('Student for FORM, booklet 1'), { target: { value: 'student-1' } })
    await waitFor(() => expect(fetchMock).toHaveBeenLastCalledWith('/api/teacher/tests/test-1/paper/scans/batch-1', expect.objectContaining({ method: 'PATCH', body: JSON.stringify({ version: 1, action: { kind: 'student', form: 'FORM', booklet: 1, studentId: 'student-1' } }) })))
  })
  it('exposes retry when loading batches fails', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValueOnce(response({ error: 'Unavailable' }, false)).mockResolvedValueOnce(response(index)))
    render(<PaperScanDialog testId="test-1" title="Test" onClose={vi.fn()} />)
    expect(await screen.findByRole('alert')).toHaveTextContent('Unavailable')
    fireEvent.click(screen.getByRole('button', { name: 'Retry' }))
    expect(await screen.findByLabelText('Scanned PDF')).toBeInTheDocument()
  })
})

describe('scan review safety', () => {
  it('does not offer reassignment for a recognized foreign code', async () => {
    const foreign = { ...review, unassigned: [{ ordinal: 3, barcode: 'P1|otherform123|001|1|2' }] }
    vi.stubGlobal('fetch', vi.fn().mockResolvedValueOnce(response(index)).mockResolvedValueOnce(response(foreign)))
    render(<PaperScanDialog testId="test-1" title="Test" onClose={vi.fn()} />)
    fireEvent.click(await screen.findByRole('button', { name: /3 pages/ }))
    expect(await screen.findByText(/different or invalid printed code/)).toBeInTheDocument()
    expect(screen.queryByLabelText('Form for scanned page 3')).not.toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Exclude page' })).toBeInTheDocument()
  })

  it('confirms removal of the entire batch before deleting', async () => {
    const fetchMock = vi.fn().mockResolvedValueOnce(response(index)).mockResolvedValueOnce(response(review))
      .mockResolvedValueOnce(response({ deleted: true })).mockResolvedValueOnce(response({ ...index, batches: [] }))
    vi.stubGlobal('fetch', fetchMock)
    render(<PaperScanDialog testId="test-1" title="Test" onClose={vi.fn()} />)
    fireEvent.click(await screen.findByRole('button', { name: /3 pages/ }))
    fireEvent.click(await screen.findByRole('button', { name: 'Remove batch' }))
    expect(await screen.findByText('This revokes access to the scan and removes its review decisions. The PDF is queued for physical deletion.')).toBeInTheDocument()
    expect(fetchMock).toHaveBeenCalledTimes(2)
    const confirmation = screen.getByRole('dialog', { name: 'Remove scan batch?' })
    fireEvent.click(within(confirmation).getByRole('button', { name: 'Remove batch' }))
    await waitFor(() => expect(fetchMock).toHaveBeenCalledWith('/api/teacher/tests/test-1/paper/scans/batch-1', { method: 'DELETE' }))
    expect(await screen.findByLabelText('Scanned PDF')).toBeInTheDocument()
  })
})


describe('scan retries', () => {
  it('finishes an already uploaded PDF without uploading it again', async () => {
    const fetchMock = vi.fn().mockResolvedValueOnce(response(index))
      .mockResolvedValueOnce(response({ uploadUrl: null, batchId: null }))
      .mockResolvedValueOnce(response(review))
    vi.stubGlobal('fetch', fetchMock)
    vi.stubGlobal('crypto', { subtle: { digest: vi.fn().mockResolvedValue(new Uint8Array(32).buffer) } })
    render(<PaperScanDialog testId="test-1" title="Test" onClose={vi.fn()} />)
    const file = new File(['synthetic'], 'scan.pdf', { type: 'application/pdf' })
    Object.defineProperty(file, 'arrayBuffer', { value: async () => new ArrayBuffer(4) })
    fireEvent.change(await screen.findByLabelText('Scanned PDF'), { target: { files: [file] } })
    fireEvent.click(screen.getByRole('button', { name: 'Process scan' }))
    expect(await screen.findByText('Read names: Synthetic')).toBeInTheDocument()
    expect(fetchMock).toHaveBeenCalledTimes(3)
    expect(JSON.parse(fetchMock.mock.calls[2][1].body)).toMatchObject({ action: 'finish', pages: [{ ordinal: 1 }] })
  })

  it('offers a batch reload after a version conflict', async () => {
    const fetchMock = vi.fn().mockResolvedValueOnce(response(index)).mockResolvedValueOnce(response(review))
      .mockResolvedValueOnce(response({ error: 'Batch changed.' }, false)).mockResolvedValueOnce(response(index)).mockResolvedValueOnce(response({ ...review, version: 2 }))
    vi.stubGlobal('fetch', fetchMock)
    render(<PaperScanDialog testId="test-1" title="Test" onClose={vi.fn()} />)
    fireEvent.click(await screen.findByRole('button', { name: /3 pages/ }))
    fireEvent.change(await screen.findByLabelText('Student for FORM, booklet 1'), { target: { value: 'student-1' } })
    expect(await screen.findByRole('alert')).toHaveTextContent('Batch changed.')
    fireEvent.click(screen.getByRole('button', { name: 'Reload batch' }))
    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(5))
    expect(screen.queryByRole('alert')).not.toBeInTheDocument()
  })
})

describe('competing booklets', () => {
  it('allows matching a spare to an already assigned student and confirms exclusion', async () => {
    const conflict = {
      ...review, booklets: [
        { ...review.booklets[0], studentId: 'student-1', studentConflict: true },
        { ...review.booklets[0], booklet: 2, studentId: 'student-1', studentConflict: true },
      ]
    }
    const fetchMock = vi.fn().mockResolvedValueOnce(response(index)).mockResolvedValueOnce(response(conflict))
      .mockResolvedValueOnce(response({ ...review, version: 2 }))
    vi.stubGlobal('fetch', fetchMock)
    render(<PaperScanDialog testId="test-1" title="Test" onClose={vi.fn()} />)
    fireEvent.click(await screen.findByRole('button', { name: /3 pages/ }))
    const select = await screen.findByLabelText('Student for FORM, booklet 1')
    expect(within(select).getByRole('option', { name: 'Synthetic Student' })).toBeEnabled()
    fireEvent.click(screen.getAllByRole('button', { name: 'Exclude this booklet' })[0])
    const confirmation = screen.getByRole('dialog', { name: 'Exclude this booklet?' })
    expect(confirmation).toHaveTextContent('The original PDF will be kept.')
    fireEvent.click(within(confirmation).getByRole('button', { name: 'Exclude booklet' }))
    await waitFor(() => expect(fetchMock).toHaveBeenLastCalledWith('/api/teacher/tests/test-1/paper/scans/batch-1', expect.objectContaining({
      method: 'PATCH', body: JSON.stringify({ version: 1, action: { kind: 'discardBooklet', form: 'FORM', booklet: 1 } }),
    })))
  })
})


describe('saved scan decisions', () => {
  it('shows each saved decision only when expanded and sends a versioned undo', async () => {
    const decisions = [
      { kind: 'student', form: 'FORM', booklet: 1, studentId: 'student-1' },
      { kind: 'duplicate', form: 'FORM', booklet: 1, page: 1, ordinal: 2 },
      { kind: 'missing', form: 'FORM', booklet: 1, page: 2 },
      { kind: 'locate', form: 'FORM', booklet: 2, page: 1, ordinal: 3 },
      { kind: 'exclude', ordinal: 4 },
      { kind: 'discardBooklet', form: 'FORM', booklet: 2 },
    ]
    const fetchMock = vi.fn().mockResolvedValueOnce(response(index)).mockResolvedValueOnce(response({ ...review, decisions }))
      .mockResolvedValueOnce(response({ ...review, version: 2, decisions: decisions.slice(1) }))
    vi.stubGlobal('fetch', fetchMock)
    render(<PaperScanDialog testId="test-1" title="Test" onClose={vi.fn()} />)
    fireEvent.click(await screen.findByRole('button', { name: /3 pages/ }))
    const summary = await screen.findByText('Review saved decisions')
    expect(summary.closest('details')).not.toHaveAttribute('open')
    fireEvent.click(summary)
    expect(screen.getAllByRole('button', { name: /^Undo / })).toHaveLength(6)
    fireEvent.click(screen.getByRole('button', { name: 'Undo FORM · booklet 1: assigned to Synthetic Student' }))
    await waitFor(() => expect(fetchMock).toHaveBeenLastCalledWith('/api/teacher/tests/test-1/paper/scans/batch-1', expect.objectContaining({
      method: 'PATCH', body: JSON.stringify({ version: 1, action: { kind: 'undo', index: 0 } }),
    })))
  })
  it('explains a decoded booklet with no recognized name', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValueOnce(response(index)).mockResolvedValueOnce(response({ ...review, booklets: [{ ...review.booklets[0], names: [] }] })))
    render(<PaperScanDialog testId="test-1" title="Test" onClose={vi.fn()} />)
    expect(await screen.findByText(/searchable PDF with text recognition/)).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: /3 pages/ }))
    expect(await screen.findByText(/Booklet identified; no name was recognized/)).toBeInTheDocument()
  })
})
