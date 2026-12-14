import { act, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { zipSync, strToU8 } from 'fflate'
import { PrintTestDialog } from '@/components/test-workspace/PrintTestDialog'

afterEach(() => { vi.useRealTimers(); vi.restoreAllMocks(); vi.unstubAllGlobals() })

describe('PrintTestDialog', () => {
  function setup() {
    const zip = zipSync({ 'question-booklet.pdf': strToU8('questions'), 'answer-sheets.pdf': strToU8('answers') })
    const fetchMock = vi.fn().mockResolvedValue({ ok: true, headers: new Headers({ 'X-Pika-Paper-Form': 'form123' }), arrayBuffer: async () => zip.buffer })
    vi.stubGlobal('fetch', fetchMock)
    vi.stubGlobal('URL', Object.assign(URL, { createObjectURL: vi.fn().mockReturnValueOnce('blob:questions').mockReturnValueOnce('blob:answers'), revokeObjectURL: vi.fn() }))
    const { unmount } = render(<PrintTestDialog testId="test-id" title="Unit 1 Test" onClose={vi.fn()} />)
    return { unmount, fetchMock }
  }

  async function generate() {
    const result = setup()
    fireEvent.click(screen.getByRole('button', { name: 'Generate PDFs' }))
    await screen.findByRole('link', { name: 'Download answer sheets' })
    return result
  }

  function pdfTab(url: string) {
    return { opener: window, closed: false, document: { URL: url, readyState: 'complete', contentType: 'application/pdf' }, print: vi.fn() }
  }

  it('prints the matching generated files without reissuing booklets or printing a blank tab', async () => {
    const { fetchMock } = await generate()
    const tab = pdfTab('about:blank')
    const open = vi.spyOn(window, 'open').mockReturnValue(tab as unknown as Window)
    vi.useFakeTimers()
    for (const [label, url] of [['question booklet', 'blob:questions'], ['answer sheets', 'blob:answers']]) {
      tab.document.URL = 'about:blank'
      tab.print.mockClear()
      fireEvent.click(screen.getByRole('button', { name: 'Print ' + label }))
      expect(open).toHaveBeenLastCalledWith(url, '_blank')
      expect(tab.opener).toBeNull()
      act(() => vi.advanceTimersByTime(500))
      expect(tab.print).not.toHaveBeenCalled()
      tab.document.URL = url
      act(() => vi.advanceTimersByTime(1500))
      expect(tab.print).toHaveBeenCalledTimes(1)
      expect(screen.getByRole('link', { name: 'Download ' + label })).toHaveAttribute('href', url)
    }
    expect(fetchMock).toHaveBeenCalledTimes(1)
  })

  it('keeps the download available if the browser blocks printing', async () => {
    await generate()
    vi.spyOn(window, 'open').mockReturnValue(null)
    fireEvent.click(screen.getByRole('button', { name: 'Print answer sheets' }))
    expect(screen.getByRole('alert')).toHaveTextContent(/allow pop-ups/i)
    expect(screen.getByRole('link', { name: 'Download answer sheets' })).toHaveAttribute('href', 'blob:answers')
  })

  it('cancels a pending print when the copy count changes or the dialog closes', async () => {
    for (const close of [false, true]) {
      const { unmount } = await generate()
      vi.useFakeTimers()
      const tab = pdfTab('about:blank')
      vi.spyOn(window, 'open').mockReturnValue(tab as unknown as Window)
      fireEvent.click(screen.getByRole('button', { name: 'Print answer sheets' }))
      if (close) unmount()
      else fireEvent.change(screen.getByLabelText('Number of student booklets'), { target: { value: '3' } })
      expect(screen.queryByRole('button', { name: 'Print answer sheets' })).toBeNull()
      tab.document.URL = 'blob:answers'
      act(() => vi.advanceTimersByTime(20_000))
      vi.useRealTimers()
      expect(tab.print).not.toHaveBeenCalled()
      if (!close) unmount()
    }
  })

  it('never prints a different document and offers a fallback if the viewer does not load', async () => {
    await generate()
    const tab = pdfTab('about:blank')
    vi.spyOn(window, 'open').mockReturnValue(tab as unknown as Window)
    vi.useFakeTimers()
    const button = screen.getByRole('button', { name: 'Print question booklet' })
    fireEvent.click(button)
    tab.document.URL = 'https://example.invalid/other'
    act(() => vi.advanceTimersByTime(500))
    expect(button).toBeEnabled()
    tab.document.URL = 'about:blank'
    fireEvent.click(button)
    act(() => vi.advanceTimersByTime(20_000))
    expect(screen.getByRole('alert')).toHaveTextContent(/download the PDF/i)
    expect(button).toBeEnabled()
    expect(tab.print).not.toHaveBeenCalled()
  })

  it('generates a single packet and exposes both named PDFs', async () => {
    const { unmount, fetchMock } = setup()
    expect(screen.getByText(/Print on Letter paper at actual size/)).toHaveTextContent('Print one question booklet per student.')
    expect(screen.getByText(/Print on Letter paper at actual size/)).toHaveTextContent('Print the answer-sheet PDF once, single-sided. Each set has its own code.')
    expect(screen.getByText(/Print on Letter paper at actual size/)).toHaveTextContent('Text references are included in the question booklet.')
    fireEvent.change(screen.getByLabelText('Number of student booklets'), { target: { value: '25' } })
    fireEvent.click(screen.getByRole('button', { name: 'Generate PDFs' }))
    await waitFor(() => expect(screen.getByRole('link', { name: 'Download answer sheets' })).toHaveAttribute('download', 'unit-1-test-form123-answer-sheets.pdf'))
    expect(screen.getByRole('link', { name: 'Download question booklet' })).toHaveAttribute('href', 'blob:questions')
    expect(screen.getByText('Print 25 copies, one per student.')).toBeVisible()
    expect(screen.getByText('Print 1 copy. It includes all 25 coded sets.')).toBeVisible()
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
