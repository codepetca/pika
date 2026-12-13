import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
vi.mock('@/lib/paper-scan-metadata', () => ({ loadPaperScanMetadata: vi.fn().mockResolvedValue(null) }))
import { TooltipProvider } from '@/ui'
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { StudentTestResults } from '@/components/StudentTestResults'
import { loadPaperScanMetadata } from '@/lib/paper-scan-metadata'

describe('StudentTestResults', () => {
  beforeEach(() => {
    vi.stubGlobal('fetch', vi.fn())
  })

  afterEach(() => {
    Reflect.deleteProperty(navigator, 'maxTouchPoints')
    vi.restoreAllMocks()
    vi.unstubAllGlobals()
  })

  function createDeferred<T>() {
    let resolve!: (value: T) => void
    let reject!: (reason?: unknown) => void
    const promise = new Promise<T>((promiseResolve, promiseReject) => {
      resolve = promiseResolve
      reject = promiseReject
    })
    return { promise, resolve, reject }
  }

  function jsonResponse(body: unknown): Response {
    return { ok: true, json: async () => body } as Response
  }

  it('does not repaint the selected returned Test when an older results request completes late', async () => {
    const first = createDeferred<Response>()
    const payload = (title: string) => ({
      question_results: [{ question_id: title, question_type: 'open_response', question_text: title,
        options: [], points: 5, response_max_chars: 5000, correct_option: null, selected_option: null,
        response_text: 'Returned answer', score: 0, feedback: null, graded_at: null, is_correct: null }],
      summary: { earned_points: 0, possible_points: 5, percent: 0 },
    })
    const fetchMock = global.fetch as unknown as ReturnType<typeof vi.fn>
    fetchMock.mockReturnValueOnce(first.promise).mockResolvedValueOnce(jsonResponse(payload('Second Test')))
    const { rerender } = render(<StudentTestResults testId="first" showSubmissionBanner={false} />)
    rerender(<StudentTestResults testId="second" showSubmissionBanner={false} />)
    expect(await screen.findByText('Second Test')).toBeInTheDocument()
    await act(async () => {
      first.resolve(jsonResponse(payload('First Test')))
      await first.promise
    })
    expect(screen.getByText('Second Test')).toBeInTheDocument()
    expect(screen.queryByText('First Test')).not.toBeInTheDocument()
    expect(fetchMock).toHaveBeenCalledTimes(2)
  })

  it.each([
    { score: null, summary: null },
    { score: 2, summary: null },
    { score: 2, summary: { earned_points: 2, possible_points: 10, percent: 20 } },
  ])('keeps returned work read-only and shows pending grading with score $score and summary $summary', async ({ score, summary }) => {
    const fetchMock = global.fetch as unknown as ReturnType<typeof vi.fn>
    fetchMock.mockResolvedValueOnce(jsonResponse({
      question_results: [score, null].map((answerScore, index) => ({
        question_id: `q${index}`, question_type: 'open_response', question_text: `Explain ${index}.`,
        options: [], points: 5, response_max_chars: 5000, correct_option: null,
        selected_option: null, response_text: 'Saved unfinished answer', score: answerScore,
        feedback: null, graded_at: null, is_correct: null,
      })),
      // Older API generations may still send a partial numeric total.
      summary,
    }))
    render(<StudentTestResults testId="test-1" showSubmissionBanner={false} />)
    expect(await screen.findByText('Pending grading')).toBeInTheDocument()
    expect(screen.getAllByText('Score: Pending grading')).toHaveLength(score === null ? 2 : 1)
    expect(screen.getAllByText('Saved unfinished answer')).toHaveLength(2)
    expect(screen.queryByText(/\d+(\.\d+)?%/)).not.toBeInTheDocument()
    expect(screen.queryByRole('textbox')).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /submit/i })).not.toBeInTheDocument()
  })

  function returnedPaper(userAgent = 'Mozilla/5.0 (X11; Linux x86_64)', mode = 'full') {
    vi.spyOn(navigator, 'userAgent', 'get').mockReturnValue(userAgent)
    vi.stubGlobal('ResizeObserver', class { observe() {} disconnect() {} })
    vi.stubGlobal('URL', class extends URL {
      static createObjectURL = vi.fn(() => 'blob:protected-page')
      static revokeObjectURL = vi.fn()
    })
    vi.mocked(loadPaperScanMetadata).mockReset().mockResolvedValue({ url: '/api/student/tests/test-1/paper?studentId=student-1', page_count: 2 })
    vi.mocked(global.fetch).mockResolvedValueOnce(jsonResponse({ paper_review: mode, question_results: [{
      question_id: 'q1', question_type: 'open_response', question_text: 'Explain.', options: [], points: 1,
      response_max_chars: 100, correct_option: null, selected_option: null, response_text: 'Answer', score: 1,
      feedback: 'Good detail.', graded_at: null, is_correct: null,
    }] }))
    return render(<StudentTestResults testId="test-1" />, { wrapper: TooltipProvider })
  }

  const openScan = async () => fireEvent.click(await screen.findByRole('button', { name: 'View your scanned answer sheets' }))
  const pageResponse = () => new Response('image', { headers: { 'Content-Type': 'image/jpeg' } })

  it('only requests a single scan page when opened and discards it on navigation', async () => {
    returnedPaper()
    const pending = createDeferred<Response>()
    vi.mocked(fetch).mockResolvedValueOnce(pageResponse()).mockReturnValueOnce(pending.promise)
    expect(await screen.findByText('Good detail.')).toBeInTheDocument()
    expect(fetch).toHaveBeenCalledTimes(1)
    expect(screen.queryByRole('link')).toBeNull()
    await openScan()
    const image = await screen.findByAltText('Scanned answer sheet 1')
    expect(image).toHaveAttribute('src', 'blob:protected-page')
    expect(fireEvent.contextMenu(image)).toBe(false)
    expect(fetch).toHaveBeenLastCalledWith('/api/student/tests/test-1/paper?studentId=student-1&page=1',
      expect.objectContaining({ cache: 'no-store', headers: { 'X-Pika-Scan-Viewer': '1' } }))
    expect(screen.getByRole('button', { name: 'Previous page' })).toBeDisabled()
    fireEvent.click(screen.getByRole('button', { name: 'Next page' }))
    expect(screen.getByRole('button', { name: 'Next page' })).toBeDisabled()
    expect(URL.revokeObjectURL).toHaveBeenCalledWith('blob:protected-page')
    expect(image).not.toBeInTheDocument()
    fireEvent.keyDown(document, { key: 'Escape' })
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
    expect(vi.mocked(fetch).mock.calls[2][1]?.signal?.aborted).toBe(true)
    await act(async () => { pending.resolve(pageResponse()); await pending.promise })
    expect(URL.createObjectURL).toHaveBeenCalledTimes(1)
  })

  it('discards a delayed detailed response from before the tab was hidden', async () => {
    const pending = createDeferred<Response>()
    vi.mocked(loadPaperScanMetadata).mockClear()
    vi.spyOn(navigator, 'userAgent', 'get').mockReturnValue('Mozilla/5.0 (Windows NT 10.0)')
    vi.mocked(fetch).mockReturnValueOnce(pending.promise).mockResolvedValueOnce(new Response(null, { status: 403 }))
    render(<StudentTestResults testId="test-1" />, { wrapper: TooltipProvider })
    await waitFor(() => expect(fetch).toHaveBeenCalledTimes(1))
    const hidden = vi.spyOn(document, 'hidden', 'get').mockReturnValue(true)
    fireEvent(document, new Event('visibilitychange'))
    hidden.mockReturnValue(false)
    fireEvent(document, new Event('visibilitychange'))
    await act(async () => pending.resolve(jsonResponse({ paper_review: 'full', question_results: [{
      question_id: 'q1', question_type: 'open_response', question_text: 'Private question', options: [], points: 1,
      response_text: 'Private answer', score: 1,
    }] })))
    expect(screen.queryByText('Private question')).toBeNull()
    expect(screen.queryByText('Private answer')).toBeNull()
    expect(await screen.findByText('Failed to load results')).toBeVisible()
    expect(loadPaperScanMetadata).not.toHaveBeenCalled()
  })

  it('refreshes marks-only paper results on tab return after the teacher enables review', async () => {
    returnedPaper(undefined, 'marks')
    expect(await screen.findByText('Good detail.')).toBeVisible()
    vi.mocked(fetch).mockResolvedValueOnce(jsonResponse({ paper_review: 'full', question_results: [{
      question_id: 'q1', question_type: 'open_response', question_text: 'Review enabled', options: [], points: 1,
      response_text: 'Answer', score: 1,
    }] }))
    const hidden = vi.spyOn(document, 'hidden', 'get').mockReturnValue(true)
    fireEvent(document, new Event('visibilitychange'))
    hidden.mockReturnValue(false)
    fireEvent(document, new Event('visibilitychange'))
    expect(await screen.findByText('Review enabled')).toBeVisible()
  })

  it('discards the scan when hidden and requires fresh authorization when reopened', async () => {
    returnedPaper()
    vi.mocked(fetch).mockResolvedValueOnce(pageResponse()).mockResolvedValueOnce(new Response(null, { status: 403 }))
    await openScan()
    const image = await screen.findByAltText('Scanned answer sheet 1')
    const hidden = vi.spyOn(document, 'hidden', 'get').mockReturnValue(true)
    fireEvent(document, new Event('visibilitychange'))
    hidden.mockReturnValue(false)
    fireEvent(document, new Event('visibilitychange'))
    expect(image).not.toBeInTheDocument()
    expect(URL.revokeObjectURL).toHaveBeenCalledWith('blob:protected-page')
    expect(screen.queryByRole('dialog')).toBeNull()
    expect(await screen.findByText('Failed to load results')).toBeInTheDocument()
    expect(screen.queryByText('Answer')).toBeNull()
    expect(screen.queryByRole('button', { name: /scanned answer sheets/i })).toBeNull()
    expect(screen.queryByAltText('Scanned answer sheet 1')).toBeNull()
    expect(URL.createObjectURL).toHaveBeenCalledTimes(1)
  })

  it('closes an open page when the teacher withdraws access, without fetching another image', async () => {
    const timer = vi.spyOn(window, 'setInterval')
    returnedPaper()
    vi.mocked(fetch).mockResolvedValueOnce(pageResponse())
    await openScan()
    const image = await screen.findByAltText('Scanned answer sheet 1')
    vi.mocked(loadPaperScanMetadata).mockResolvedValueOnce(null)
    vi.mocked(fetch).mockResolvedValueOnce(jsonResponse({ paper_review: 'marks', question_results: [
      { question_id: 'q1', points: 1, score: 1, feedback: 'Good detail.' },
    ] }))
    const tick = timer.mock.calls.find(([, ms]) => ms === 60_000)?.[0]
    expect(tick).toBeTypeOf('function')
    await act(async () => { if (typeof tick === 'function') await tick() })
    expect(image).not.toBeInTheDocument()
    expect(await screen.findByText('Good detail.')).toBeVisible()
    expect(screen.queryByText('Answer')).toBeNull()
    expect(URL.createObjectURL).toHaveBeenCalledTimes(1)
  })

  it('rechecks detailed questions even when the scan is unavailable on first load', async () => {
    const timer = vi.spyOn(window, 'setInterval')
    returnedPaper()
    vi.mocked(loadPaperScanMetadata).mockResolvedValueOnce(null)
    expect(await screen.findByText('Answer')).toBeVisible()
    expect(screen.queryByRole('button', { name: /scanned answer sheets/i })).toBeNull()
    vi.mocked(fetch).mockResolvedValueOnce(jsonResponse({ paper_review: 'marks', question_results: [
      { question_id: 'q1', points: 1, score: 1, feedback: 'Good detail.' },
    ] }))
    const tick = timer.mock.calls.find(([, ms]) => ms === 60_000)?.[0]
    expect(tick).toBeTypeOf('function')
    await act(async () => { if (typeof tick === 'function') await tick() })
    expect(await screen.findByText('Good detail.')).toBeVisible()
    expect(screen.queryByText('Answer')).toBeNull()
  })

  it('refuses a PDF response and retries with a fresh page request', async () => {
    returnedPaper()
    vi.mocked(fetch).mockResolvedValueOnce(new Response('pdf', { headers: { 'Content-Type': 'application/pdf' } }))
      .mockResolvedValueOnce(pageResponse())
    await openScan()
    const retry = await screen.findByRole('button', { name: 'Try again' })
    expect(URL.createObjectURL).not.toHaveBeenCalled()
    fireEvent.click(retry)
    expect(await screen.findByAltText('Scanned answer sheet 1')).toBeInTheDocument()
    expect(fetch).toHaveBeenCalledTimes(3)
  })

  it('shows just marks and feedback for a closed paper review even on a computer', async () => {
    returnedPaper(undefined, 'marks')
    expect(await screen.findByText('Good detail.')).toBeInTheDocument()
    expect(screen.getByText('Score: 1 / 1')).toBeInTheDocument()
    expect(screen.queryByText('Explain.')).toBeNull()
    expect(screen.queryByText('Answer')).toBeNull()
    expect(screen.queryByText(/on a computer/)).toBeNull()
    expect(loadPaperScanMetadata).not.toHaveBeenCalled()
  })

  it('keeps detailed paper content off a desktop-mode Android tablet', async () => {
    Object.defineProperty(navigator, 'maxTouchPoints', { configurable: true, value: 5 })
    returnedPaper('Mozilla/5.0 (X11; Linux x86_64) Chrome/119.0.0.0')
    expect(await screen.findByText('Good detail.')).toBeInTheDocument()
    expect(screen.queryByText('Answer')).toBeNull()
    expect(loadPaperScanMetadata).not.toHaveBeenCalled()
    expect(vi.mocked(fetch).mock.calls[0][1]?.headers).toBeUndefined()
    Reflect.deleteProperty(navigator, 'maxTouchPoints')
  })

  it.each(['iPhone Mobile', 'Linux; Android 13', 'Macintosh; Intel Mac OS X', 'unknown'])(
    'keeps feedback and marks without scan access on %s', async userAgent => {
      Object.defineProperty(navigator, 'maxTouchPoints', { configurable: true, value: 5 })
      returnedPaper(userAgent, 'desktop')
      expect(await screen.findByText('View scanned answer sheets on a computer.')).toBeInTheDocument()
      expect(screen.getByText('Good detail.')).toBeInTheDocument()
      expect(screen.getByText('100.0%')).toBeInTheDocument()
      expect(screen.queryByRole('button', { name: /scanned answer sheets/i })).toBeNull()
      expect(screen.queryByRole('link')).toBeNull()
      expect(fetch).toHaveBeenCalledTimes(1)
      Reflect.deleteProperty(navigator, 'maxTouchPoints')
    })

  it('shows loading spinner initially', () => {
    const fetchMock = global.fetch as unknown as ReturnType<typeof vi.fn>
    fetchMock.mockReturnValue(new Promise(() => {})) // never resolves

    const { container } = render(
      <StudentTestResults testId="test-1" />
    )

    // Spinner renders an svg or loading element
    expect(container.querySelector('[class*="animate"]')).toBeInTheDocument()
  })

  it('shows error message on fetch failure', async () => {
    const fetchMock = global.fetch as unknown as ReturnType<typeof vi.fn>
    fetchMock.mockResolvedValueOnce({
      ok: false,
      json: async () => ({ error: 'Test not found' }),
    })

    render(<StudentTestResults testId="test-1" />)

    await waitFor(() => {
      expect(screen.getByText('Test not found')).toBeInTheDocument()
    })
  })

  it('shows empty state when no results', async () => {
    const fetchMock = global.fetch as unknown as ReturnType<typeof vi.fn>
    fetchMock.mockResolvedValueOnce({
      ok: true,
      json: async () => ({ results: [] }),
    })

    render(<StudentTestResults testId="test-1" />)

    await waitFor(() => {
      expect(screen.getByText('No results available.')).toBeInTheDocument()
    })
  })

  it('hides submission confirmation banner when disabled', async () => {
    const fetchMock = global.fetch as unknown as ReturnType<typeof vi.fn>
    fetchMock.mockResolvedValueOnce({
      ok: true,
      json: async () => ({
        question_results: [
          {
            question_id: 'q1',
            question_type: 'multiple_choice',
            question_text: 'What is 2 + 2?',
            options: ['3', '4'],
            points: 1,
            response_max_chars: 5000,
            correct_option: 1,
            selected_option: 1,
            response_text: null,
            score: 1,
            feedback: 'Correct',
            graded_at: '2026-03-06T10:00:00.000Z',
            is_correct: true,
          },
        ],
        summary: {
          earned_points: 1,
          possible_points: 1,
          percent: 100,
        },
      }),
    })

    render(
      <StudentTestResults
        testId="test-1"
        apiBasePath="/api/student/tests"
        showSubmissionBanner={false}
      />
    )

    await waitFor(() => {
      expect(screen.getByText('Score')).toBeInTheDocument()
    })
    expect(screen.queryByText('Your response has been submitted.')).not.toBeInTheDocument()
    expect(screen.queryByRole('heading', { name: 'Results' })).not.toBeInTheDocument()
  })

  it('shows multiple-choice test options in original order with compact gutter markers', async () => {
    const fetchMock = global.fetch as unknown as ReturnType<typeof vi.fn>
    fetchMock.mockResolvedValueOnce({
      ok: true,
      json: async () => ({
        question_results: [
          {
            question_id: 'q1',
            question_type: 'multiple_choice',
            question_text: 'What is 2 + 2?',
            options: ['3', '4'],
            points: 1,
            response_max_chars: 5000,
            correct_option: 1,
            selected_option: 0,
            response_text: null,
            score: 0,
            feedback: null,
            graded_at: '2026-03-06T10:00:00.000Z',
            is_correct: false,
          },
        ],
        summary: {
          earned_points: 0,
          possible_points: 1,
          percent: 0,
        },
      }),
    })

    const { container } = render(
      <StudentTestResults
        testId="test-1"
        apiBasePath="/api/student/tests"
      />
    )

    await waitFor(() => {
      expect(screen.getByRole('list', { name: 'Multiple choice answer options' })).toBeInTheDocument()
    })

    expect(screen.queryByText('Your answer')).not.toBeInTheDocument()
    expect(screen.queryByText('Correct answer')).not.toBeInTheDocument()

    const optionList = screen.getByRole('list', { name: 'Multiple choice answer options' })
    const optionRows = within(optionList).getAllByRole('listitem')
    expect(optionRows).toHaveLength(2)
    expect(within(optionRows[0]).getByText('A')).toBeInTheDocument()
    expect(within(optionRows[0]).getByText('3')).toBeInTheDocument()
    expect(within(optionRows[1]).getByText('B')).toBeInTheDocument()
    expect(within(optionRows[1]).getByText('4')).toBeInTheDocument()

    expect(within(optionRows[0]).getByText('✕')).toHaveClass('text-warning')
    expect(within(optionRows[1]).getByText('✓')).toHaveClass('text-success')
    expect(optionRows[0]).toHaveClass('bg-warning-bg')
    expect(optionRows[1]).toHaveClass('bg-success-bg-muted')
    expect(container.querySelector('.border-danger.bg-danger-bg')).toBeNull()
  })

  it('shows unanswered multiple-choice test questions in the question meta line', async () => {
    const fetchMock = global.fetch as unknown as ReturnType<typeof vi.fn>
    fetchMock.mockResolvedValueOnce({
      ok: true,
      json: async () => ({
        question_results: [
          {
            question_id: 'q1',
            question_type: 'multiple_choice',
            question_text: 'What is 2 + 2?',
            options: ['3', '4'],
            points: 1,
            response_max_chars: 5000,
            correct_option: 1,
            selected_option: null,
            response_text: null,
            score: 0,
            feedback: null,
            graded_at: '2026-03-06T10:00:00.000Z',
            is_correct: false,
          },
        ],
        summary: {
          earned_points: 0,
          possible_points: 1,
          percent: 0,
        },
      }),
    })

    render(
      <StudentTestResults
        testId="test-1"
        apiBasePath="/api/student/tests"
      />
    )

    await waitFor(() => {
      expect(screen.getByText('Q1 · 1 pts · No answer')).toBeInTheDocument()
    })

    const optionList = screen.getByRole('list', { name: 'Multiple choice answer options' })
    expect(within(optionList).queryByText('✕')).not.toBeInTheDocument()
    expect(within(optionList).getByText('✓')).toHaveClass('text-success')
  })

  it('shows coding sample solutions on returned test open responses', async () => {
    const fetchMock = global.fetch as unknown as ReturnType<typeof vi.fn>
    fetchMock.mockResolvedValueOnce({
      ok: true,
      json: async () => ({
        question_results: [
          {
            question_id: 'q-open-1',
            question_type: 'open_response',
            question_text: 'Write a loop.',
            options: [],
            points: 5,
            response_max_chars: 5000,
            response_monospace: true,
            sample_solution: 'for (int i = 0; i < 5; i++) {\n  println(i);\n}',
            correct_option: null,
            selected_option: null,
            response_text: 'for(int i=0;i<5;i++){println(i);}',
            score: 4,
            feedback: 'Strength: Good loop. Next Step: format it more clearly. Improve: Add braces and spacing for full marks.',
            graded_at: '2026-03-06T10:00:00.000Z',
            is_correct: null,
          },
        ],
        summary: {
          earned_points: 4,
          possible_points: 5,
          percent: 80,
        },
      }),
    })

    render(
      <StudentTestResults
        testId="test-1"
        apiBasePath="/api/student/tests"
      />
    )

    await waitFor(() => {
      expect(screen.getByText('Sample solution')).toBeInTheDocument()
    })

    expect(screen.getByText('Sample solution')).toBeInTheDocument()
    expect(screen.getByText(/for \(int i = 0; i < 5; i\+\+\)/)).toBeInTheDocument()
    expect(screen.getByText(/Strength: Good loop/)).toBeInTheDocument()
  })
})
