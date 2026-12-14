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
    expect(screen.getByRole('link', { name: 'View scanned page 3' })).toHaveAttribute('href', '/api/teacher/tests/test-1/paper/scans/batch-1/file?page=3')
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
    expect(await screen.findByText('This removes the scan from Tests and deletes its review decisions. Pika queues the PDF for deletion.')).toBeInTheDocument()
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

describe('ready booklet review', () => {
  it('lets a teacher distinguish same-name students and explicitly save a correction', async () => {
    const roster = [
      { id: 'student-1', name: 'Synthetic Student', label: 'Synthetic Student (first@example.test)' },
      { id: 'student-2', name: 'Synthetic Student', label: 'Synthetic Student (second@example.test)' },
    ]
    const assigned = { ...review.booklets[0], studentId: 'student-1', needsStudent: false, ready: true, pages: [{ page: 1, ordinals: [1], selected: 1, missingAccepted: false }] }
    const current = { ...review, version: 3, readyCount: 1, booklets: [assigned], unassigned: [] }
    const fetchMock = vi.fn().mockResolvedValueOnce(response({ ...index, roster })).mockResolvedValueOnce(response(current))
      .mockResolvedValueOnce(response({ ...current, version: 4, booklets: [{ ...assigned, studentId: 'student-2' }] }))
    vi.stubGlobal('fetch', fetchMock)
    render(<PaperScanDialog testId="test-1" title="Test" onClose={vi.fn()} />)
    fireEvent.click(await screen.findByRole('button', { name: /3 pages/ }))
    expect(await screen.findByRole('heading', { name: /first@example.test/ })).toBeInTheDocument()
    const change = screen.getByRole('button', { name: 'Change student' })
    fireEvent.click(change)
    const student = screen.getByRole('combobox', { name: 'Student', exact: true })
    expect(student).toHaveFocus()
    expect(within(student).getByRole('option', { name: roster[0].label })).toBeInTheDocument()
    expect(within(student).getByRole('option', { name: roster[1].label })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Save student' })).toBeDisabled()
    fireEvent.change(student, { target: { value: 'student-2' } })
    fireEvent.click(screen.getByRole('button', { name: 'Cancel', exact: true }))
    expect(change).toHaveFocus()
    expect(fetchMock).toHaveBeenCalledTimes(2)
    fireEvent.click(change)
    fireEvent.change(screen.getByRole('combobox', { name: 'Student', exact: true }), { target: { value: 'student-2' } })
    fireEvent.click(screen.getByRole('button', { name: 'Save student' }))
    expect(await screen.findByRole('heading', { name: /second@example.test/ })).toBeInTheDocument()
    expect(fetchMock).toHaveBeenLastCalledWith('/api/teacher/tests/test-1/paper/scans/batch-1', expect.objectContaining({
      method: 'PATCH', body: JSON.stringify({ version: 3, action: { kind: 'student', form: 'FORM', booklet: 1, studentId: 'student-2' } }),
    }))
    expect(screen.queryByRole('combobox')).not.toBeInTheDocument()
  })

  it('shows an imported booklet with its decisions locked', async () => {
    const assigned = { ...review.booklets[0], studentId: 'student-1', needsStudent: false, ready: true, imported: true,
      pages: [{ page: 1, ordinals: [1], selected: 1, missingAccepted: false }] }
    vi.stubGlobal('fetch', vi.fn().mockResolvedValueOnce(response(index)).mockResolvedValueOnce(response({
      ...review, booklets: [assigned], decisions: [{ kind: 'student', form: 'FORM', booklet: 1, studentId: 'student-1' }],
    })))
    render(<PaperScanDialog testId="test-1" title="Test" onClose={vi.fn()} />)
    fireEvent.click(await screen.findByRole('button', { name: /3 pages/ }))
    expect(await screen.findByText('Imported. Continue grading in Tests.')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Change student' })).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Review answers' })).not.toBeInTheDocument()
    fireEvent.click(screen.getByText('Review saved decisions'))
    expect(screen.queryByRole('button', { name: /^Undo/ })).not.toBeInTheDocument()
  })

  it('prefills a matching reviewed bundle without importing it', async () => {
    const studentId = '11111111-1111-4111-8111-111111111111'
    const questionId = '22222222-2222-4222-8222-222222222222'
    const form = 'form12345678'
    const ready = { ...review, readyCount: 1, unassigned: [], booklets: [{ ...review.booklets[0], form, studentId, needsStudent: false, ready: true, pages: [{ page: 1, ordinals: [1], selected: 1, missingAccepted: false }] }] }
    const fetchMock = vi.fn().mockResolvedValueOnce(response({ ...index, roster: [{ id: studentId, name: 'Synthetic Student' }] })).mockResolvedValueOnce(response(ready))
      .mockResolvedValueOnce(response({ questions: [{ id: questionId, question_text: 'Explain', question_type: 'open_response', options: [], points: 3 }], imported: false }))
    vi.stubGlobal('fetch', fetchMock)
    render(<PaperScanDialog testId="test-1" title="Test" onClose={vi.fn()} />)
    fireEvent.click(await screen.findByRole('button', { name: /3 pages/ }))
    fireEvent.click(await screen.findByRole('button', { name: 'Review answers' }))
    const file = new File([''], 'review.json', { type: 'application/json' })
    Object.defineProperty(file, 'text', { value: async () => JSON.stringify({ format: 'pika-paper-review-v1', form, booklet: 1, studentId, answers: [{ questionId, responseText: 'Reviewed draft', score: 2, feedback: 'Check this' }] }) })
    const template = (await screen.findByRole('link', { name: 'Download review template' })).getAttribute('href')!
    expect(JSON.parse(decodeURIComponent(template.split(',')[1]))).toMatchObject({
      format: 'pika-paper-review-v1', form, booklet: 1, studentId, answers: [{ questionId }],
    })
    fireEvent.change(await screen.findByLabelText('Load reviewed answers (optional)'), { target: { files: [file] } })
    expect(await screen.findByDisplayValue('Reviewed draft')).toBeInTheDocument()
    fireEvent.change(screen.getByDisplayValue('Reviewed draft'), { target: { value: 'Revised draft' } })
    expect(screen.getByLabelText('Score for question 1')).toHaveValue(2)
    expect(screen.getByDisplayValue('Check this')).toBeInTheDocument()
    expect(fetchMock).toHaveBeenCalledTimes(3)
  })

  it('lets a teacher review answers and approve a versioned import', async () => {
    const ready = { ...review, readyCount: 1, unassigned: [], booklets: [{ ...review.booklets[0], studentId: 'student-1', needsStudent: false, ready: true, pages: [{ page: 1, ordinals: [1], selected: 1, missingAccepted: false }] }] }
    const questions = [
      { id: 'q1', question_text: 'Choose', question_type: 'multiple_choice', options: ['A', 'B'], points: 1, pageOrdinals: [1] },
      { id: 'q2', question_text: 'Explain', question_type: 'open_response', options: [], points: 3, pageOrdinals: [1] },
    ]
    const fetchMock = vi.fn().mockResolvedValueOnce(response(index)).mockResolvedValueOnce(response(ready))
      .mockResolvedValueOnce(response({ questions, imported: false })).mockResolvedValueOnce(response({ studentId: 'student-1' }))
    const onImported = vi.fn()
    vi.stubGlobal('fetch', fetchMock)
    render(<PaperScanDialog testId="test-1" title="Test" onClose={vi.fn()} onImported={onImported} />)
    fireEvent.click(await screen.findByRole('button', { name: /3 pages/ }))
    fireEvent.click(await screen.findByRole('button', { name: 'Review answers' }))
    fireEvent.change(await screen.findByLabelText('Answer for question 1'), { target: { value: '1' } })
    fireEvent.change(screen.getByLabelText('Answer for question 2'), { target: { value: 'Synthetic response' } })
    fireEvent.change(screen.getByLabelText('Score for question 2'), { target: { value: '2' } })
    fireEvent.change(screen.getByLabelText('Comment for question 2'), { target: { value: 'Good work' } })
    fireEvent.click(screen.getByRole('button', { name: 'Approve and import answers' }))
    await waitFor(() => expect(fetchMock).toHaveBeenLastCalledWith('/api/teacher/tests/test-1/paper/scans/batch-1/booklets/FORM.1/import', expect.objectContaining({ method: 'POST', body: JSON.stringify({ version: 1, studentId: 'student-1', answers: [
      { questionId: 'q1', selectedOption: 1 }, { questionId: 'q2', responseText: 'Synthetic response', score: 2, feedback: 'Good work' },
    ] }) })))
    expect(await screen.findByText('Imported. Continue grading in Tests.')).toBeInTheDocument()
    expect(onImported).toHaveBeenCalledWith('student-1')
  })
})

describe('written answer review', () => {
  it('requires an explicit read, resolves uncertainty, and clears marks after editing a transcript', async () => {
    const ready = { ...review, handwritingEnabled: true, readyCount: 1, unassigned: [], booklets: [{ ...review.booklets[0], studentId: 'student-1', needsStudent: false, ready: true, pages: [{ page: 1, ordinals: [1], selected: 1, missingAccepted: false }] }] }
    const questions = [
      { id: 'q1', question_text: 'Explain', question_type: 'open_response', options: [], points: 3 },
      { id: 'q2', question_text: 'Code', question_type: 'open_response', options: [], points: 4 },
    ]
    const fetchMock = vi.fn().mockResolvedValueOnce(response(index)).mockResolvedValueOnce(response(ready))
      .mockResolvedValueOnce(response({ questions, imported: false, handwritingEnabled: true }))
      .mockResolvedValueOnce(response({ responseText: 'Answer one', score: 2, feedback: 'Good', reason: null, images: ['data:image/png;base64,AA=='] }))
      .mockResolvedValueOnce(response({ responseText: 'Answer two', score: 3, feedback: 'Check', reason: 'Unclear writing', images: [] }))
      .mockResolvedValueOnce(response({ studentId: 'student-1' }))
    vi.stubGlobal('fetch', fetchMock)
    render(<PaperScanDialog testId="test-1" title="Test" onClose={vi.fn()} />)
    fireEvent.click(await screen.findByRole('button', { name: /3 pages/ }))
    expect(fetchMock).toHaveBeenCalledTimes(2)
    expect(await screen.findByText(/Only written answer crops are sent to AI/)).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Read and grade writing' }))
    expect(await screen.findByText('Needs review: Unclear writing')).toBeInTheDocument()
    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(5))
    expect(JSON.parse(fetchMock.mock.calls[3][1].body)).toEqual({ version: 1, studentId: 'student-1', questionId: 'q1' })
    expect(screen.queryByLabelText('Answer for question 1')).not.toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Approve and import ready booklets (0)' })).toBeDisabled()
    fireEvent.click(screen.getByRole('button', { name: 'Confirm written answer' }))
    expect(await screen.findByRole('button', { name: 'Approve and import ready booklets (1)' })).toBeEnabled()
    fireEvent.click(screen.getByRole('button', { name: 'Show all answers' }))
    expect(screen.getByRole('img', { name: 'Scanned answer for question 1, part 1' })).toBeInTheDocument()
    fireEvent.change(screen.getByLabelText('Answer for question 1'), { target: { value: 'Corrected' } })
    expect(screen.getByLabelText('Score for question 1')).toHaveValue(null)
    expect(screen.getByLabelText('Comment for question 1')).toHaveValue('')
    fireEvent.change(screen.getByLabelText('Score for question 1'), { target: { value: '1' } })
    fireEvent.change(screen.getByLabelText('Comment for question 1'), { target: { value: 'Manual' } })
    fireEvent.change(screen.getByLabelText('Answer for question 1'), { target: { value: 'Corrected again' } })
    expect(screen.getByLabelText('Score for question 1')).toHaveValue(1)
    expect(screen.getByLabelText('Comment for question 1')).toHaveValue('Manual')
    fireEvent.click(screen.getByRole('button', { name: 'Approve and import answers' }))
    expect(screen.getByRole('alert')).toHaveTextContent('Resolve each uncertain written answer')
    expect(fetchMock).toHaveBeenCalledTimes(5)
  })
})

it('keeps the batch open and refreshes the workspace once after multiple imports', async () => {
  const onImported = vi.fn(), onBatchImported = vi.fn()
  const ready = { ...review, readyCount: 2, unassigned: [], booklets: [1, 2].map(booklet => ({
    ...review.booklets[0], booklet, studentId: 'student-' + booklet, needsStudent: false, ready: true,
    pages: [{ page: 1, ordinals: [booklet], selected: booklet, missingAccepted: false }],
  })) }
  const question = { id: 'q1', question_text: 'Explain', question_type: 'open_response', options: [], points: 3 }
  const fetchMock = vi.fn().mockResolvedValueOnce(response({...index,handwritingEnabled:true})).mockResolvedValueOnce(response(ready))
  for (const i of [1,2]) {
    fetchMock.mockResolvedValueOnce(response({questions:[question],imported:false}))
      .mockResolvedValueOnce(response({responseText:'Work ' + i,score:2,feedback:'Good',reason:null,images:[]}))
  }
  for (const i of [1,2]) fetchMock.mockResolvedValueOnce(response({studentId:'student-' + i}))
  vi.stubGlobal('fetch',fetchMock)
  render(<PaperScanDialog testId="test-1" title="Test" onClose={vi.fn()} onImported={onImported} onBatchImported={onBatchImported} />)
  fireEvent.click(await screen.findByRole('button',{name:/3 pages/}))
  fireEvent.click(await screen.findByRole('button',{name:'Read and grade writing'}))
  const approve = await screen.findByRole('button',{name:'Approve and import ready booklets (2)'})
  await waitFor(() => expect(approve).toBeEnabled())
  fireEvent.click(approve)
  await waitFor(() => expect(onBatchImported).toHaveBeenCalledTimes(1))
  expect(onImported).not.toHaveBeenCalled()
  expect(screen.getAllByText('Imported. Continue grading in Tests.')).toHaveLength(2)
  expect(screen.getByText(/0 booklets ready/)).toBeInTheDocument()
  expect(fetchMock).toHaveBeenCalledTimes(8)
})

it('allows a failed read into the ready batch only after teacher resolution and a valid mark', async () => {
  const ready = { ...review, readyCount: 1, unassigned: [], booklets: [{
    ...review.booklets[0], studentId: 'student-1', needsStudent: false, ready: true,
    pages: [{ page: 1, ordinals: [1], selected: 1, missingAccepted: false }],
  }] }
  const question = { id: 'q1', question_text: 'Explain', question_type: 'open_response', options: [], points: 3 }
  const fetchMock = vi.fn().mockResolvedValueOnce(response({...index,handwritingEnabled:true})).mockResolvedValueOnce(response(ready))
    .mockResolvedValueOnce(response({questions:[question],imported:false}))
    .mockResolvedValueOnce(response({error:'Manual review'},false))
  vi.stubGlobal('fetch',fetchMock)
  render(<PaperScanDialog testId="test-1" title="Test" onClose={vi.fn()} />)
  fireEvent.click(await screen.findByRole('button',{name:/3 pages/}))
  fireEvent.click(await screen.findByRole('button',{name:'Read and grade writing'}))
  await screen.findByText('Needs review: Manual review')
  fireEvent.change(screen.getByLabelText('Answer for question 1'),{target:{value:'Teacher transcript'}})
  fireEvent.change(screen.getByLabelText('Score for question 1'),{target:{value:'2'}})
  expect(screen.getByRole('button',{name:'Approve and import ready booklets (0)'})).toBeDisabled()
  fireEvent.click(screen.getByRole('button',{name:'Confirm written answer'}))
  expect(await screen.findByRole('button',{name:'Approve and import ready booklets (1)'})).toBeEnabled()
})
