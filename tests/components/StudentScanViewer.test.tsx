import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { TooltipProvider } from '@/ui'
import { GradingScanPage } from '@/components/MarkedScanViewer'
import { StudentScanViewer } from '@/components/StudentScanViewer'

vi.mock('@/lib/paper-scan-metadata', () => ({ loadPaperScanMetadata: vi.fn().mockResolvedValue({ url: '/scan?token=1', page_count: 1 }) }))
const result = { question_id: 'q1', question_type: 'multiple_choice' as const, question_text: 'Two plus two?', options: ['3', '4'], points: 1, response_max_chars: 100, correct_option: 1, selected_option: 0, response_text: null, score: 0, feedback: 'Review addition', graded_at: '2026-01-01', is_correct: false }

describe('StudentScanViewer', () => {
  beforeEach(() => {
    vi.stubGlobal('ResizeObserver', class { observe() {} disconnect() {} })
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue({ ok: true, headers: new Headers({ 'content-type': 'image/jpeg', 'X-Pika-Grid': '[["q1",1000,2000,500,0,100]]' }), blob: async () => new Blob(['image']) }))
    URL.createObjectURL = vi.fn(() => 'blob:scan')
    URL.revokeObjectURL = vi.fn()
  })
  afterEach(() => { vi.restoreAllMocks(); vi.unstubAllGlobals() })
  it('reviews authorized answers and feedback with a marked/original toggle', async () => {
    render(<TooltipProvider><StudentScanViewer testId="test" onAccessChange={() => {}} results={[result]} /></TooltipProvider>)
    fireEvent.click(await screen.findByRole('button', { name: /View your scanned/ }))
    const scan = await screen.findByAltText('Scanned answer sheet 1')
    Object.defineProperties(scan, { naturalWidth: { value: 800 }, naturalHeight: { value: 1000 } })
    fireEvent.load(scan)
    const review = screen.getByRole('complementary', { name: 'Review mistakes' })
    fireEvent.click(within(review).getByRole('button', { name: /Question 1/ }))
    expect(within(review).getByText(/A · 3/)).toBeInTheDocument()
    expect(within(review).getByText(/B · 4/)).toBeInTheDocument()
    expect(within(review).getByText('Review addition')).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Original' }))
    expect(screen.getByRole('button', { name: 'Original' })).toHaveAttribute('aria-pressed', 'true')
    expect(fetch).toHaveBeenCalledWith('/scan?token=1&page=1', expect.objectContaining({ cache: 'no-store', redirect: 'error', headers: { 'X-Pika-Scan-Viewer': '1' } }))
  })
  it('updates the inline marking without fetching the page again and drops it on a student change', async () => {
    const page = (url: string, answer: typeof result) => (
      <TooltipProvider><GradingScanPage url={url} number={1} results={[answer]} /></TooltipProvider>
    )
    const { rerender } = render(page('/draft-a', result))
    const scan = await screen.findByAltText('Scanned answer sheet 1')
    const marks = screen.getByRole('list', { name: 'Scan markings' })
    expect(marks).toHaveTextContent('Incorrect')
    expect(screen.queryByRole('complementary')).not.toBeInTheDocument()
    rerender(page('/draft-a', { ...result, is_correct: true, selected_option: 1, score: 1 }))
    expect(marks).toHaveTextContent('Correct. Current answer: B')
    expect(screen.getByAltText('Scanned answer sheet 1')).toBe(scan)
    expect(fetch).toHaveBeenCalledTimes(1)
    vi.mocked(fetch).mockResolvedValueOnce(new Response(null, { status: 409 }))
    rerender(page('/draft-b', result))
    expect(scan).not.toBeInTheDocument()
    expect(URL.revokeObjectURL).toHaveBeenCalledWith('blob:scan')
    expect(await screen.findByText('Unable to load this page')).toBeVisible()
  })

  it('formats fractional totals like returned Test results', async () => {
    const correct = { ...result, selected_option: 1, is_correct: true }
    const results = [
      { ...correct, points: 0.1, score: 0.1 },
      { ...correct, question_id: 'q2', points: 0.2, score: 0.2 },
    ]
    render(<TooltipProvider><StudentScanViewer testId="test" onAccessChange={() => {}} results={results} /></TooltipProvider>)
    fireEvent.click(await screen.findByRole('button', { name: /View your scanned/ }))
    const sidebar = await screen.findByRole('complementary', { name: 'Review mistakes' })
    expect(within(sidebar).getByText('0.30 / 0.30')).toBeVisible()
  })

  it('falls back to original-only for invalid grids', async () => {
    vi.mocked(fetch).mockResolvedValueOnce({ ok: true, headers: new Headers({ 'content-type': 'image/jpeg', 'X-Pika-Grid': '[["unknown",1000,2000,500,0,100]]' }), blob: async () => new Blob(['image']) } as Response)
    render(<TooltipProvider><StudentScanViewer testId="test" onAccessChange={() => {}} results={[result]} /></TooltipProvider>)
    fireEvent.click(await screen.findByRole('button', { name: /View your scanned/ }))
    await waitFor(() => expect(screen.getByAltText('Scanned answer sheet 1')).toBeInTheDocument())
    expect(screen.queryByRole('button', { name: 'Marked' })).not.toBeInTheDocument()
    expect(screen.queryByRole('complementary', { name: 'Review mistakes' })).not.toBeInTheDocument()
  })
})
