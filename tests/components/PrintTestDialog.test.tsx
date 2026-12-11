import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { zipSync, strToU8 } from 'fflate'
import { PrintTestDialog } from '@/components/test-workspace/PrintTestDialog'

afterEach(() => { vi.restoreAllMocks(); vi.unstubAllGlobals() })

describe('PrintTestDialog', () => {
  it('generates a single packet and exposes both named PDFs', async () => {
    const zip = zipSync({ 'question-booklet.pdf': strToU8('questions'), 'answer-sheets.pdf': strToU8('answers') })
    const fetchMock = vi.fn().mockResolvedValue({ ok: true, headers: new Headers({ 'X-Pika-Paper-Form': 'form123' }), arrayBuffer: async () => zip.buffer })
    vi.stubGlobal('fetch', fetchMock)
    vi.stubGlobal('URL', Object.assign(URL, { createObjectURL: vi.fn().mockReturnValueOnce('blob:questions').mockReturnValueOnce('blob:answers'), revokeObjectURL: vi.fn() }))
    const { unmount } = render(<PrintTestDialog testId="test-id" title="Unit 1 Test" onClose={vi.fn()} />)
    expect(screen.getByText(/Print on Letter paper at actual size/)).toHaveTextContent('Print one question booklet per student.')
    expect(screen.getByText(/Print on Letter paper at actual size/)).toHaveTextContent('Print the answer-sheet PDF once, single-sided. Each set has its own code.')
    expect(screen.getByText(/Print on Letter paper at actual size/)).toHaveTextContent('Text references are included in the question booklet.')
    fireEvent.change(screen.getByLabelText('Number of student booklets'), { target: { value: '25' } })
    fireEvent.click(screen.getByRole('button', { name: 'Generate PDFs' }))
    await waitFor(() => expect(screen.getByRole('link', { name: 'Download answer sheets' })).toHaveAttribute('download', 'unit-1-test-form123-answer-sheets.pdf'))
    expect(screen.getByRole('link', { name: 'Download question booklet' })).toHaveAttribute('href', 'blob:questions')
    expect(fetchMock).toHaveBeenCalledWith('/api/teacher/tests/test-id/paper', expect.objectContaining({ method: 'POST', body: JSON.stringify({ copies: 25 }) }))
    unmount()
    expect(URL.revokeObjectURL).toHaveBeenCalledTimes(2)
  })

  it('rejects invalid copy counts and reports request errors', async () => {
    const fetchMock = vi.fn().mockResolvedValue({ ok: false, json: async () => ({ error: 'Cannot print this test.' }) })
    vi.stubGlobal('fetch', fetchMock)
    render(<PrintTestDialog testId="test-id" title="Test" onClose={vi.fn()} />)
    fireEvent.change(screen.getByLabelText('Number of student booklets'), { target: { value: '101' } })
    fireEvent.click(screen.getByRole('button', { name: 'Generate PDFs' }))
    expect(screen.getByText('Enter a whole number from 1 to 100.')).toBeInTheDocument()
    expect(fetchMock).not.toHaveBeenCalled()
    fireEvent.change(screen.getByLabelText('Number of student booklets'), { target: { value: '1' } })
    fireEvent.click(screen.getByRole('button', { name: 'Generate PDFs' }))
    expect(await screen.findByText('Cannot print this test.')).toBeInTheDocument()
  })

  it('aborts an in-flight request on unmount and prevents repeat submissions', async () => {
    let signal: AbortSignal | undefined
    const fetchMock = vi.fn((_url: string, options: RequestInit) => {
      signal = options.signal as AbortSignal
      return new Promise<Response>(() => {})
    })
    vi.stubGlobal('fetch', fetchMock)
    const { unmount, rerender } = render(<PrintTestDialog testId="test-id" title="Test" onClose={vi.fn()} />)
    fireEvent.change(screen.getByLabelText('Number of student booklets'), { target: { value: '5' } })
    fireEvent.click(screen.getByRole('button', { name: 'Generate PDFs' }))
    expect(fetchMock).toHaveBeenCalledTimes(1)
    rerender(<PrintTestDialog testId="test-id" title="Test" onClose={vi.fn()} />)
    expect(screen.getByLabelText('Number of student booklets')).toHaveValue(5)
    expect(screen.getByLabelText('Number of student booklets')).toBeDisabled()
    expect(screen.getByRole('button', { name: 'Generating…' })).toBeDisabled()
    unmount()
    expect(signal?.aborted).toBe(true)
  })

})
