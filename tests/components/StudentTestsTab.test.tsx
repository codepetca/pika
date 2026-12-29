import { renderWithTooltips as render } from '../helpers/renderWithTooltips'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act, cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { StudentTestsTab } from '@/app/classrooms/[classroomId]/StudentTestsTab'
import {
  STUDENT_TEST_EXAM_MODE_CHANGE_EVENT,
  STUDENT_TEST_ROUTE_EXIT_ATTEMPT_EVENT,
} from '@/lib/events'
import { invalidateCachedJSONMatching } from '@/lib/request-cache'
import type { TestFocusSummary } from '@/types'
import { createMockClassroom } from '../helpers/mocks'

describe('StudentTestsTab exam mode', () => {
  const classroom = createMockClassroom()
  let fetchMock: ReturnType<typeof vi.fn>

  it('does not retain the removed titlebar classroom-switch exit source', () => {
    const source = readFileSync(
      resolve(process.cwd(), 'src/app/classrooms/[classroomId]/StudentTestsTab.tsx'),
      'utf8',
    )

    expect(source).not.toContain("'classroom_switch'")
  })

  beforeEach(() => {
    fetchMock = vi.fn()
    vi.stubGlobal('fetch', fetchMock)
  })

  afterEach(() => {
    vi.useRealTimers()
    cleanup()
    vi.useRealTimers()
    Object.defineProperty(window, 'innerWidth', {
      configurable: true,
      writable: true,
      value: 1024,
    })
    Object.defineProperty(window, 'innerHeight', {
      configurable: true,
      writable: true,
      value: 768,
    })
    Object.defineProperty(window.screen, 'availWidth', {
      configurable: true,
      value: 1024,
    })
    Object.defineProperty(window.screen, 'availHeight', {
      configurable: true,
      value: 768,
    })
    invalidateCachedJSONMatching('student-tests:')
    vi.unstubAllGlobals()
    vi.restoreAllMocks()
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

  function jsonResponse(body: unknown, ok = true): Response {
    return { ok, json: async () => body } as Response
  }

  function queueTestList(gradebook_code?: string) {
    fetchMock.mockResolvedValueOnce({
      ok: true,
      json: async () => ({
        tests: [{
          id: 'test-1',
          title: 'Midterm Test',
          gradebook_code,
          assessment_type: 'test',
          status: 'active',
          show_results: false,
          position: 0,
          student_status: 'not_started',
        }],
      }),
    })
  }

  function queueTestDetail() {
    fetchMock.mockResolvedValueOnce({
      ok: true,
      json: async () => ({
        test: {
          id: 'test-1',
          title: 'Midterm Test',
          assessment_type: 'test',
          status: 'active',
          show_results: false,
          position: 0,
          student_status: 'not_started',
        },
        student_status: 'not_started',
        questions: [
          {
            id: 'q1',
            test_id: 'test-1',
            question_text: '2 + 2 = ?',
            options: ['3', '4'],
            question_type: 'multiple_choice',
            points: 1,
            response_max_chars: 5000,
            position: 0,
          },
        ],
        student_responses: {},
        focus_summary: null,
      }),
    })
  }

  it('opens a permitted calendar deep link without starting the test', async () => {
    queueTestList('T4')
    queueTestDetail()
    render(<StudentTestsTab classroom={classroom} selectedTestId="test-1" />)
    expect(await screen.findByRole('button', { name: 'Start the Test' })).toBeInTheDocument()
    expect(screen.getByText('Midterm Test').parentElement).toHaveTextContent(/^T4\s*Midterm Test$/)
    expect(fetchMock).toHaveBeenCalledTimes(2)
    expect(fetchMock.mock.calls.every(([, options]) => !options?.method || options.method === 'GET')).toBe(true)
  })

  it('does not request detail for a calendar deep link absent from the permitted list', async () => {
    queueTestList()
    render(<StudentTestsTab classroom={classroom} selectedTestId="hidden-test" />)
    expect(await screen.findByText('Midterm Test')).toBeInTheDocument()
    expect(fetchMock).toHaveBeenCalledTimes(1)
    expect(screen.queryByRole('button', { name: 'Start the Test' })).not.toBeInTheDocument()
  })

  it('hides future closed Tests while retaining today, open, active and responded Tests', async () => {
    vi.useFakeTimers()
    vi.setSystemTime(new Date('2026-10-20T03:59:59Z'))
    const base = { assessment_type: 'test', status: 'closed', show_results: false, position: 0, student_status: 'not_started', effective_access: 'closed' }
    fetchMock.mockResolvedValueOnce(jsonResponse({ tests: [
      { ...base, id: 'future', title: 'Scheduled Test', test_date: '2026-10-20' },
      { ...base, id: 'today', title: 'Today Test', test_date: '2026-10-19' },
      { ...base, id: 'open', title: 'Opened Test', test_date: '2026-10-20', effective_access: 'open' },
      { ...base, id: 'active', title: 'Active Test', test_date: '2026-10-20', status: 'active' },
      { ...base, id: 'responded', title: 'Saved Work Test', test_date: '2026-10-20', student_status: 'responded' },
      { ...base, id: 'returned', title: 'Returned Test', test_date: '2026-10-20', student_status: 'can_view_results' },
    ] }))
    render(<StudentTestsTab classroom={classroom} />)
    await act(async () => {})
    expect(screen.queryByText('Scheduled Test')).not.toBeInTheDocument()
    for (const title of ['Today Test', 'Opened Test', 'Active Test', 'Saved Work Test', 'Returned Test']) {
      expect(screen.getByText(title)).toBeInTheDocument()
    }
    expect(screen.getByRole('button', { name: /Today Test Not open/ })).toBeDisabled()
    await act(async () => { await vi.advanceTimersByTimeAsync(1_000) })
    expect(screen.getByRole('button', { name: /Scheduled Test Not open/ })).toBeDisabled()
    expect(screen.getByRole('button', { name: /Today Test Closed/ })).toBeDisabled()
    expect(fetchMock).toHaveBeenCalledTimes(1)
  })

  it('moves a reopened make-up ahead of a waiting test and keeps individual closures in history', async () => {
    vi.useFakeTimers()
    vi.setSystemTime(new Date('2026-10-20T12:00:00Z'))
    const base = { status: 'closed', test_date: '2026-10-20', student_status: 'not_started', effective_access: 'closed' }
    const waiting = { ...base, id: 'today', title: 'Today' }
    const makeup = { ...base, id: 'old', title: 'Make-up', test_date: '2026-10-19' }
    const closed = { ...base, id: 'individual', title: 'Individual', access_state: 'closed' }
    fetchMock.mockResolvedValueOnce(jsonResponse({ tests: [waiting, closed, makeup] }))
      .mockResolvedValueOnce(jsonResponse({ tests: [waiting, closed, { ...makeup, effective_access: 'open', access_state: 'open' }] }))
      .mockResolvedValueOnce(jsonResponse({ tests: [{ ...waiting, status: 'active', effective_access: 'open' }] }))
    const view = render(<StudentTestsTab classroom={classroom} />)
    await act(async () => {})
    const upcoming = within(screen.getByRole('region', { name: 'Up next' }))
    expect(upcoming.getByRole('button', { name: /Today Not open/ })).toBeDisabled()
    const history = within(screen.getByRole('region', { name: 'Test history' }))
    expect(history.getByRole('button', { name: /Make-up Closed/ })).toBeDisabled()
    expect(history.getByRole('button', { name: /Individual Closed/ })).toBeDisabled()
    await act(async () => { await vi.advanceTimersByTimeAsync(30_000) })
    expect(upcoming.getAllByRole('button')[0]).toHaveAccessibleName('Make-up View details')
    expect(upcoming.getAllByRole('button')[1]).toBeDisabled()
    view.rerender(<StudentTestsTab classroom={classroom} isActive={false} />)
    await act(async () => { await vi.advanceTimersByTimeAsync(30_000) })
    expect(fetchMock).toHaveBeenCalledTimes(2)
    view.rerender(<StudentTestsTab classroom={classroom} />)
    await act(async () => {})
    expect(upcoming.getByRole('button', { name: /Today View details/ })).toBeEnabled()
    expect(screen.queryByText('Test history')).not.toBeInTheDocument()
    expect(fetchMock).toHaveBeenCalledTimes(3)
  })

  it('keeps focus on the same test when a delayed Back refresh moves it into history', async () => {
    queueTestList()
    queueTestDetail()
    const refresh = createDeferred<Response>()
    fetchMock.mockReturnValueOnce(refresh.promise)
    render(<StudentTestsTab classroom={classroom} />)
    fireEvent.click(await screen.findByRole('button', { name: /Midterm Test View details/ }))
    await screen.findByRole('button', { name: 'Start the Test' })
    fireEvent.click(screen.getByRole('button', { name: 'Back to tests' }))
    expect(screen.getByRole('button', { name: /Midterm Test View details/ })).toHaveFocus()

    await act(async () => refresh.resolve(jsonResponse({ tests: [{
      id: 'test-1', title: 'Midterm Test', status: 'active', student_status: 'responded',
    }] })))
    const history = within(screen.getByRole('region', { name: 'Test history' }))
    expect(history.getByRole('button', { name: /Midterm Test Submitted/ })).toHaveFocus()
  })

  it('explains a scheduled Calendar selection without fetching locked detail', async () => {
    fetchMock.mockResolvedValueOnce(jsonResponse({ tests: [{
      id: 'future', title: 'Scheduled Test', gradebook_code: 'T6', assessment_type: 'test', status: 'closed',
      test_date: '9999-10-20', show_results: false, position: 0,
      student_status: 'not_started', effective_access: 'closed',
    }] }))
    render(<StudentTestsTab classroom={classroom} selectedTestId="future" />)
    expect(await screen.findByText(/This test is scheduled for 9999-10-20/)).toBeInTheDocument()
    expect(screen.getByText('Scheduled Test').parentElement).toHaveTextContent(/^T6\s*Scheduled Test$/)
    expect(fetchMock).toHaveBeenCalledTimes(1)
    expect(screen.queryByText('Test unavailable')).not.toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Back to tests' }))
    expect(screen.getByText('No tests available.')).toBeInTheDocument()
  })

  async function renderActiveTest() {
    vi.useFakeTimers()
    vi.setSystemTime(new Date('2026-10-10T12:00:00Z'))
    localStorage.clear()
    queueTestList()
    queueTestDetail()
    const view = render(<StudentTestsTab classroom={classroom} />)
    await act(async () => {})
    await act(async () => { fireEvent.click(screen.getByText('Midterm Test')) })
    fireEvent.click(screen.getByRole('button', { name: 'Start the Test' }))
    fetchMock.mockResolvedValueOnce(jsonResponse({ started: true, attempt: { draft_revision: 41 } }))
    await act(async () => { fireEvent.click(screen.getByText('Start test')) })
    fetchMock.mockImplementation(async (url: string) => {
      if (url.endsWith('/session-status')) return jsonResponse({ can_continue: true })
      if (url.endsWith('/attempt')) return jsonResponse({ attempt: { draft_revision: 42 } })
      if (url.endsWith('/focus-events')) return jsonResponse({ success: true, focus_summary: makeFocusSummary() })
      throw new Error(`Unexpected fetch: ${url}`)
    })
    return view
  }

  const sessionReads = () => fetchMock.mock.calls.filter(([url]: [string]) => url.endsWith('/session-status'))
  const draftWrites = () => fetchMock.mock.calls.filter(([url]: [string]) => url.endsWith('/attempt'))

  const focusWrites = () => fetchMock.mock.calls
    .filter(([url]: [string]) => url.endsWith('/focus-events'))
    .map(([, options]) => JSON.parse(options.body))

  it('counts selected-text popup exits in accessible references and ignores internal focus transfers', async () => {
    vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('visible')
    const hasFocus = vi.spyOn(document, 'hasFocus').mockReturnValue(true)
    await renderActiveTest()
    const frame = document.createElement('iframe')
    screen.getByRole('region', { name: 'Tests' }).append(frame)
    frame.dispatchEvent(new Event('load'))
    const referenceWindow = frame.contentWindow!
    const text = frame.contentDocument!.createElement('p')
    text.textContent = 'Reference phrase'
    frame.contentDocument!.body.append(text)
    fireEvent(window, new Event('blur'))
    fireEvent(referenceWindow, new Event('focus'))
    await act(async () => { await vi.advanceTimersByTimeAsync(800) })
    expect(focusWrites()).toEqual([])

    const range = frame.contentDocument!.createRange()
    range.selectNodeContents(text)
    referenceWindow.getSelection()!.addRange(range)
    fireEvent.contextMenu(text)
    hasFocus.mockReturnValue(false)
    fireEvent(referenceWindow, new Event('blur'))
    await act(async () => { await vi.advanceTimersByTimeAsync(900) })
    expect(focusWrites().map(body => body.event_type)).toEqual(['away_start'])
    hasFocus.mockReturnValue(true)
    await act(async () => { fireEvent(referenceWindow, new Event('focus')) })
    expect(focusWrites().map(body => body.event_type)).toEqual(['away_start', 'away_end'])
    expect(focusWrites()[1].metadata).toMatchObject({ source: 'focus', duration_ms: 900 })

    hasFocus.mockReturnValue(false)
    fireEvent(referenceWindow, new Event('blur'))
    await act(async () => { await vi.advanceTimersByTimeAsync(800) })
    expect(focusWrites().map(body => body.event_type)).toEqual(['away_start', 'away_end', 'away_start'])
  })

  it('keeps the pending draft debounce through parent renders and eventually saves once', async () => {
    const view = await renderActiveTest()
    fireEvent.click(screen.getByRole('radio', { name: '4' }))
    await act(async () => { await vi.advanceTimersByTimeAsync(1000) })
    await act(async () => { view.rerender(<StudentTestsTab classroom={{ ...classroom, title: 'Updated classroom' }} />) })
    expect(draftWrites()).toHaveLength(0)
    expect(screen.getByRole('radio', { name: '4' })).toBeChecked()
    await act(async () => { await vi.advanceTimersByTimeAsync(3999) })
    expect(draftWrites()).toHaveLength(0)
    await act(async () => { await vi.advanceTimersByTimeAsync(1) })
    expect(draftWrites()).toHaveLength(1)
    expect(JSON.parse(draftWrites()[0][1].body)).toMatchObject({ trigger: 'autosave', expected_revision: 41 })
  })

  it('coalesces settled focus and visible bursts while preserving later focus, polling and hidden skips', async () => {
    await renderActiveTest()
    let visibilityState = 'visible'
    vi.spyOn(document, 'visibilityState', 'get').mockImplementation(() => visibilityState as DocumentVisibilityState)
    await act(async () => { fireEvent(window, new Event('focus')) })
    expect(sessionReads()).toHaveLength(1)
    expect(sessionReads()[0][1]).toEqual({ cache: 'no-store' })
    await act(async () => { await vi.advanceTimersByTimeAsync(100); fireEvent(document, new Event('visibilitychange')) })
    await act(async () => { fireEvent(window, new Event('focus')) })
    expect(sessionReads()).toHaveLength(1)
    await act(async () => { await vi.advanceTimersByTimeAsync(650); fireEvent(window, new Event('focus')) })
    expect(sessionReads()).toHaveLength(2)
    // A focus immediately before the regular tick must not postpone that tick.
    await act(async () => { await vi.advanceTimersByTimeAsync(29150); fireEvent(window, new Event('focus')) })
    expect(sessionReads()).toHaveLength(3)
    await act(async () => { await vi.advanceTimersByTimeAsync(100) })
    expect(sessionReads()).toHaveLength(4)
    visibilityState = 'hidden'
    await act(async () => { fireEvent(window, new Event('focus')); fireEvent(document, new Event('visibilitychange')); await vi.advanceTimersByTimeAsync(30000) })
    expect(sessionReads()).toHaveLength(4)
    visibilityState = 'visible'
    await act(async () => { fireEvent(document, new Event('visibilitychange')) })
    expect(sessionReads()).toHaveLength(5)
  })

  it('refreshes availability immediately after a rejected draft even within the focus burst window', async () => {
    const view = await renderActiveTest()
    await act(async () => { fireEvent(window, new Event('focus')) })
    await act(async () => { view.rerender(<StudentTestsTab classroom={{ ...classroom, title: 'Latest classroom' }} />) })
    fireEvent.click(screen.getByRole('radio', { name: '4' }))
    fireEvent.click(screen.getByRole('button', { name: 'Submit' }))
    fetchMock.mockResolvedValueOnce(jsonResponse({ error: 'Test is not active' }, false))
    await act(async () => { fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Submit' })) })
    expect(draftWrites()).toHaveLength(1)
    expect(sessionReads()).toHaveLength(2)
  })

  it('keeps a pending submission visible when an earlier session poll reports submitted', async () => {
    await renderActiveTest()
    const status = createDeferred<Response>()
    const submission = createDeferred<Response>()
    fetchMock.mockImplementation(async (url: string, options?: RequestInit) => {
      if (url.endsWith('/session-status')) return status.promise
      if (url.endsWith('/attempt') && options?.method === 'PATCH') return jsonResponse({ attempt: { draft_revision: 42 } })
      if (url.endsWith('/respond')) return submission.promise
      if (url.endsWith('/focus-events')) return jsonResponse({ success: true, focus_summary: makeFocusSummary() })
      throw new Error(`Unexpected fetch: ${url}`)
    })
    await act(async () => { fireEvent(window, new Event('focus')) })
    fireEvent.click(screen.getByRole('radio', { name: '4' }))
    fireEvent.click(screen.getByRole('button', { name: 'Submit' }))
    await act(async () => { fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Submit' })) })
    await act(async () => { status.resolve(jsonResponse({ can_continue: false, student_status: 'responded', message: 'Your current work has been submitted.' })) })
    expect(screen.getByText('2 + 2 = ?')).toBeVisible()
    expect(screen.getByRole('radio', { name: '4' })).toBeChecked()
    await act(async () => { submission.resolve(jsonResponse({ success: true })) })
    expect(screen.getByText('Submitted successfully — your answers were saved.')).toBeInTheDocument()
  })

  it('keeps the submission receipt when an earlier session poll resolves afterwards', async () => {
    await renderActiveTest()
    const status = createDeferred<Response>()
    fetchMock.mockImplementation(async (url: string, options?: RequestInit) => {
      if (url.endsWith('/session-status')) return status.promise
      if (url.endsWith('/attempt') && options?.method === 'PATCH') return jsonResponse({ attempt: { draft_revision: 42 } })
      if (url.endsWith('/respond')) return jsonResponse({ success: true })
      if (url.endsWith('/focus-events')) return jsonResponse({ success: true, focus_summary: makeFocusSummary() })
      throw new Error(`Unexpected fetch: ${url}`)
    })
    await act(async () => { fireEvent(window, new Event('focus')) })
    fireEvent.click(screen.getByRole('radio', { name: '4' }))
    fireEvent.click(screen.getByRole('button', { name: 'Submit' }))
    await act(async () => { fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Submit' })) })
    expect(screen.getByText('Submitted successfully — your answers were saved.')).toBeInTheDocument()
    await act(async () => { status.resolve(jsonResponse({ can_continue: false, student_status: 'responded', message: 'Your current work has been submitted.' })) })
    expect(screen.getByText('Submitted successfully — your answers were saved.')).toBeInTheDocument()
    expect(screen.queryByText('This test is closed.')).not.toBeInTheDocument()
  })

  it('keeps overlapping activity checks coalesced without extending the burst window', async () => {
    await renderActiveTest()
    const pendingStatus = createDeferred<Response>()
    fetchMock.mockReturnValueOnce(pendingStatus.promise)
    await act(async () => { fireEvent(window, new Event('focus')) })
    await act(async () => { await vi.advanceTimersByTimeAsync(800); fireEvent(document, new Event('visibilitychange')) })
    expect(sessionReads()).toHaveLength(1)
    await act(async () => { pendingStatus.resolve(jsonResponse({ can_continue: true })) })
    await act(async () => { fireEvent(window, new Event('focus')) })
    expect(sessionReads()).toHaveLength(2)
  })

  it('starts a fresh activity window when the active test session resumes', async () => {
    const view = await renderActiveTest()
    await act(async () => { fireEvent(window, new Event('focus')) })
    await act(async () => { view.rerender(<StudentTestsTab classroom={classroom} isActive={false} />) })
    await act(async () => { view.rerender(<StudentTestsTab classroom={classroom} />) })
    await act(async () => { fireEvent(window, new Event('focus')) })
    expect(sessionReads()).toHaveLength(2)
  })

  it('keeps failed detail reads separate from list metadata and restores focus after recovery', async () => {
    queueTestList()
    const detail = createDeferred<Response>()
    fetchMock.mockReturnValueOnce(detail.promise)

    render(<StudentTestsTab classroom={classroom} />)
    const opener = await screen.findByRole('button', { name: /Midterm Test/ })
    opener.focus()
    fireEvent.click(opener)

    expect(screen.getByText('Loading test')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Back to tests' })).toHaveFocus()
    await act(async () => { detail.resolve(jsonResponse({ error: 'Access denied' }, false)) })

    expect(await screen.findByRole('alert')).toHaveTextContent('Test unavailable')
    expect(screen.queryByRole('button', { name: 'Start the Test' })).not.toBeInTheDocument()
    expect(screen.queryByText('Response Submitted')).not.toBeInTheDocument()
    queueTestDetail()
    fireEvent.click(screen.getByRole('button', { name: 'Retry' }))
    expect(await screen.findByRole('button', { name: 'Start the Test' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Back to tests' })).toHaveFocus()

    queueTestList()
    fireEvent.click(screen.getByRole('button', { name: 'Back to tests' }))
    expect(await screen.findByRole('button', { name: /Midterm Test/ })).toHaveFocus()
  })

  it('ignores a failed detail request that resolves after returning to the list', async () => {
    queueTestList()
    const detail = createDeferred<Response>()
    fetchMock.mockReturnValueOnce(detail.promise)
    render(<StudentTestsTab classroom={classroom} />)
    fireEvent.click(await screen.findByRole('button', { name: /Midterm Test/ }))
    queueTestList()
    fireEvent.click(screen.getByRole('button', { name: 'Back to tests' }))
    await act(async () => { detail.resolve(jsonResponse({ error: 'Late failure' }, false)) })
    expect(screen.queryByText('Test unavailable')).not.toBeInTheDocument()
    expect(screen.queryByText('Loading test')).not.toBeInTheDocument()
    expect(await screen.findByRole('button', { name: /Midterm Test/ })).toHaveFocus()
  })

  it('shows a retryable error instead of an empty state when the tests list fails', async () => {
    fetchMock
      .mockResolvedValueOnce(jsonResponse({ error: 'Database unavailable' }, false))
      .mockResolvedValueOnce(jsonResponse({ error: 'Still unavailable' }, false))
      .mockResolvedValueOnce(jsonResponse({
        tests: [{
          id: 'test-recovered',
          title: 'Recovered Test',
          assessment_type: 'test',
          status: 'active',
          show_results: false,
          position: 0,
          student_status: 'not_started',
        }],
      }))

    render(<StudentTestsTab classroom={classroom} />)

    expect(await screen.findByText('Tests unavailable')).toBeInTheDocument()
    expect(screen.queryByText('No tests available.')).not.toBeInTheDocument()

    fireEvent.click(screen.getByRole('button', { name: 'Retry' }))

    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(2))
    expect(screen.getByRole('region', { name: 'Tests' })).toHaveFocus()

    fireEvent.click(await screen.findByRole('button', { name: 'Retry' }))

    expect(await screen.findByText('Recovered Test')).toBeInTheDocument()
    expect(screen.getByRole('region', { name: 'Tests' })).toHaveFocus()
    expect(screen.queryByText('Tests unavailable')).not.toBeInTheDocument()
  })

  it('keeps the current list visible when a background refresh fails', async () => {
    queueTestList()
    queueTestDetail()
    fetchMock.mockResolvedValueOnce(jsonResponse({ error: 'Refresh failed' }, false))

    render(<StudentTestsTab classroom={classroom} />)

    fireEvent.click(await screen.findByText('Midterm Test'))
    expect(await screen.findByRole('button', { name: 'Start the Test' })).toBeInTheDocument()

    fireEvent.click(screen.getByRole('button', { name: 'Back to tests' }))

    expect(await screen.findByText('Midterm Test')).toBeInTheDocument()
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Tests could not be refreshed. Showing the last loaded list.',
    )
    expect(screen.queryByText('No tests available.')).not.toBeInTheDocument()
  })

  it('does not paint the previous classroom list while the next classroom loads', async () => {
    const firstClassroom = createMockClassroom({ id: 'classroom-a', title: 'Classroom A' })
    const secondClassroom = createMockClassroom({ id: 'classroom-b', title: 'Classroom B' })
    const secondList = createDeferred<Response>()

    fetchMock.mockImplementation((url: string) => {
      if (url.includes('/api/student/tests?classroom_id=classroom-a')) {
        return Promise.resolve(jsonResponse({
          tests: [{
            id: 'test-old',
            title: 'Previous Classroom Test',
            assessment_type: 'test',
            status: 'active',
            show_results: false,
            position: 0,
            student_status: 'not_started',
          }],
        }))
      }
      if (url.includes('/api/student/tests?classroom_id=classroom-b')) return secondList.promise
      throw new Error(`Unexpected fetch: ${url}`)
    })

    const { rerender } = render(
      <StudentTestsTab classroom={firstClassroom} />
    )

    expect(await screen.findByText('Previous Classroom Test')).toBeInTheDocument()

    rerender(<StudentTestsTab classroom={secondClassroom} />)

    expect(screen.queryByText('Previous Classroom Test')).not.toBeInTheDocument()
    expect(screen.getByText('Loading tests')).toBeInTheDocument()

    await act(async () => {
      secondList.resolve(jsonResponse({ tests: [] }))
      await secondList.promise
    })

    expect(await screen.findByText('No tests available.')).toBeInTheDocument()
  })

  it('ignores stale assessment list responses after classroom changes', async () => {
    const firstClassroom = createMockClassroom({ id: 'classroom-a', title: 'Classroom A' })
    const secondClassroom = createMockClassroom({ id: 'classroom-b', title: 'Classroom B' })
    const firstList = createDeferred<Response>()
    const secondList = createDeferred<Response>()

    fetchMock.mockImplementation((url: string) => {
      if (url.includes('/api/student/tests?classroom_id=classroom-a')) return firstList.promise
      if (url.includes('/api/student/tests?classroom_id=classroom-b')) return secondList.promise
      throw new Error(`Unexpected fetch: ${url}`)
    })

    const { rerender } = render(
      <StudentTestsTab classroom={firstClassroom} />
    )

    await waitFor(() => {
      expect(fetchMock).toHaveBeenCalledWith('/api/student/tests?classroom_id=classroom-a&documents=0')
    })

    rerender(<StudentTestsTab classroom={secondClassroom} />)

    await waitFor(() => {
      expect(fetchMock).toHaveBeenCalledWith('/api/student/tests?classroom_id=classroom-b&documents=0')
    })

    await act(async () => {
      secondList.resolve(jsonResponse({
        tests: [{
          id: 'test-current',
          title: 'Current Classroom Test',
          assessment_type: 'test',
          status: 'active',
          show_results: false,
          position: 0,
          student_status: 'not_started',
        }],
      }))
      await secondList.promise
    })

    await waitFor(() => {
      expect(screen.getByText('Current Classroom Test')).toBeInTheDocument()
    })

    await act(async () => {
      firstList.resolve(jsonResponse({
        tests: [{
          id: 'test-stale',
          title: 'Stale Classroom Test',
          assessment_type: 'test',
          status: 'active',
          show_results: false,
          position: 0,
          student_status: 'not_started',
        }],
      }))
      await firstList.promise
    })

    expect(screen.getByText('Current Classroom Test')).toBeInTheDocument()
    expect(screen.queryByText('Stale Classroom Test')).not.toBeInTheDocument()
  })

  it('ignores stale assessment detail responses after classroom changes', async () => {
    const firstClassroom = createMockClassroom({ id: 'classroom-a', title: 'Classroom A' })
    const secondClassroom = createMockClassroom({ id: 'classroom-b', title: 'Classroom B' })
    const firstDetail = createDeferred<Response>()

    fetchMock.mockImplementation((url: string) => {
      if (url.includes('/api/student/tests?classroom_id=classroom-a')) {
        return Promise.resolve(jsonResponse({
          tests: [{
            id: 'test-old',
            title: 'Older Test',
            assessment_type: 'test',
            status: 'active',
            show_results: false,
            position: 0,
            student_status: 'not_started',
          }],
        }))
      }
      if (url.includes('/api/student/tests?classroom_id=classroom-b')) {
        return Promise.resolve(jsonResponse({
          tests: [{
            id: 'test-current',
            title: 'Current Classroom Test',
            assessment_type: 'test',
            status: 'active',
            show_results: false,
            position: 0,
            student_status: 'not_started',
          }],
        }))
      }
      if (url.endsWith('/api/student/tests/test-old')) return firstDetail.promise
      throw new Error(`Unexpected fetch: ${url}`)
    })

    const { rerender } = render(
      <StudentTestsTab classroom={firstClassroom} />
    )

    await waitFor(() => {
      expect(screen.getByText('Older Test')).toBeInTheDocument()
    })

    fireEvent.click(screen.getByText('Older Test'))

    await waitFor(() => {
      expect(fetchMock).toHaveBeenCalledWith('/api/student/tests/test-old')
    })

    rerender(<StudentTestsTab classroom={secondClassroom} />)

    await waitFor(() => {
      expect(screen.getByText('Current Classroom Test')).toBeInTheDocument()
    })

    await act(async () => {
      firstDetail.resolve(jsonResponse({
        test: {
          id: 'test-old',
          title: 'Older Test',
          assessment_type: 'test',
          status: 'active',
          show_results: false,
          position: 0,
          student_status: 'not_started',
        },
        student_status: 'not_started',
        questions: [
          {
            id: 'q-stale',
            test_id: 'test-old',
            question_text: 'Stale detail question',
            options: ['A', 'B'],
            question_type: 'multiple_choice',
            points: 1,
            response_max_chars: 5000,
            position: 0,
          },
        ],
        student_responses: {},
        focus_summary: null,
      }))
      await firstDetail.promise
    })

    expect(screen.getByText('Current Classroom Test')).toBeInTheDocument()
    expect(screen.queryByText('Stale detail question')).not.toBeInTheDocument()
  })

  function getSplitContainer(container: HTMLElement): HTMLDivElement {
    const splitContainer = container.querySelector(
      '[data-testid="student-test-split-container"]'
    )

    if (!splitContainer || !(splitContainer instanceof HTMLDivElement)) {
      throw new Error('Split container not found')
    }
    return splitContainer
  }

  function querySplitContainer(container: HTMLElement): HTMLDivElement | null {
    const splitContainer = container.querySelector(
      '[data-testid="student-test-split-container"]'
    )
    return splitContainer instanceof HTMLDivElement ? splitContainer : null
  }

  function makeFocusSummary(overrides: Partial<TestFocusSummary> = {}): TestFocusSummary {
    return {
      exit_count: 0,
      away_count: 0,
      away_total_seconds: 0,
      route_exit_attempts: 0,
      window_unmaximize_attempts: 0,
      last_away_started_at: null,
      last_away_ended_at: null,
      ...overrides,
    }
  }

  function mockFullscreenSuccess() {
    let fullscreenElement: Element | null = null

    Object.defineProperty(document, 'fullscreenElement', {
      configurable: true,
      get: () => fullscreenElement,
    })

    const requestFullscreen = vi.fn().mockImplementation(async () => {
      fullscreenElement = document.documentElement
      document.dispatchEvent(new Event('fullscreenchange'))
    })

    Object.defineProperty(document.documentElement, 'requestFullscreen', {
      configurable: true,
      value: requestFullscreen,
    })

    return { requestFullscreen }
  }

  it('renders verified student PDFs without sandboxing other uploaded documents', async () => {
    mockFullscreenSuccess()
    queueTestList()
    fetchMock.mockResolvedValueOnce(jsonResponse({
      test: {
        id: 'test-1', title: 'Midterm Test', assessment_type: 'test', status: 'active',
        show_results: false, position: 0, student_status: 'not_started',
        documents: [
          {
            id: 'pdf', title: 'World PDF', source: 'upload',
            storage_path: 'classroom-1/tests/test-1/pdf/world.txt',
            upload_content_type: 'application/pdf',
          },
          {
            id: 'text', title: 'Text file', source: 'upload',
            storage_path: 'classroom-1/tests/test-1/text/notes.pdf',
            upload_content_type: 'text/plain',
          },
        ],
      },
      student_status: 'not_started',
      questions: [{
        id: 'q1', test_id: 'test-1', question_text: '2 + 2 = ?', options: ['3', '4'],
        question_type: 'multiple_choice', points: 1, response_max_chars: 5000, position: 0,
      }],
      student_responses: {},
      focus_summary: null,
    }))

    render(<StudentTestsTab classroom={classroom} />)
    fireEvent.click(await screen.findByRole('button', { name: /Midterm Test/ }))
    fireEvent.click(await screen.findByRole('button', { name: 'Start the Test' }))
    fetchMock.mockResolvedValueOnce(jsonResponse({ started: true, attempt: { draft_revision: 41 } }))
    fireEvent.click(await screen.findByText('Start test'))

    const pdfButton = await screen.findByRole('button', { name: 'World PDF' })
    expect(screen.queryByTitle('World PDF')).not.toBeInTheDocument()
    expect(screen.getByTitle('Text file')).toHaveAttribute('sandbox')
    fireEvent.click(pdfButton)
    expect(screen.getByTitle('World PDF')).toHaveAttribute(
      'src', '/api/student/tests/test-1/documents/pdf/file',
    )
    expect(screen.getByTitle('World PDF')).not.toHaveAttribute('sandbox')
  })

  it('does not show an in-panel exit control for active tests', async () => {
    queueTestList()
    queueTestDetail()

    render(<StudentTestsTab classroom={classroom} />)

    await waitFor(() => {
      expect(screen.getByText('Midterm Test')).toBeInTheDocument()
    })

    fireEvent.click(screen.getByText('Midterm Test'))
    expect(screen.queryByText('Start this test?')).not.toBeInTheDocument()
    await waitFor(() => {
      expect(screen.getByRole('button', { name: 'Start the Test' })).toBeInTheDocument()
    })
    fireEvent.click(screen.getByRole('button', { name: 'Start the Test' }))

    await waitFor(() => {
      expect(screen.getByText('Start this test?')).toBeInTheDocument()
    })

    fetchMock.mockResolvedValueOnce(jsonResponse({ started: true, attempt: { draft_revision: 41 } }))
    fireEvent.click(screen.getByText('Start test'))

    await waitFor(() => {
      expect(screen.getByText('2 + 2 = ?')).toBeInTheDocument()
    })

    expect(screen.queryByTestId('exam-content-obscurer')).not.toBeInTheDocument()
    expect(screen.getByText('2 + 2 = ?')).toBeInTheDocument()
    expect(screen.getByText('3')).toBeInTheDocument()
    expect(screen.getByText('4')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Go to question 1' })).toBeInTheDocument()
    expect(screen.queryByText('Exit Test')).not.toBeInTheDocument()
    expect(screen.queryByText('Leave this test?')).not.toBeInTheDocument()
  })

  it('keeps details visible and retries when durable Start fails', async () => {
    queueTestList()
    queueTestDetail()
    render(<StudentTestsTab classroom={classroom} />)
    fireEvent.click(await screen.findByText('Midterm Test'))
    fireEvent.click(await screen.findByRole('button', { name: 'Start the Test' }))
    fetchMock.mockResolvedValueOnce(jsonResponse({ error: 'Test editing requires migration 143 to be applied' }, false))
    fireEvent.click(await screen.findByText('Start test'))
    await waitFor(() => expect(screen.getByRole('alert')).toHaveTextContent('migration 143'))
    expect(screen.getByRole('heading', { name: 'Midterm Test' })).toBeInTheDocument()
    expect(screen.queryByText("Pika couldn't load this test.")).not.toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Try Start Again' }))
    fetchMock.mockResolvedValueOnce(jsonResponse({ started: true, attempt: { draft_revision: 41 } }))
    fireEvent.click(await screen.findByText('Start test'))
    await waitFor(() => expect(screen.getByRole('button', { name: 'Go to question 1' })).toBeInTheDocument())
  })

  it('shows total points before starting and progress during the attempt', async () => {
    queueTestList()
    queueTestDetail()

    render(<StudentTestsTab classroom={classroom} />)

    await waitFor(() => {
      expect(screen.getByText('Midterm Test')).toBeInTheDocument()
    })

    fireEvent.click(screen.getByText('Midterm Test'))
    await waitFor(() => {
      expect(screen.getByRole('button', { name: 'Start the Test' })).toBeInTheDocument()
    })

    expect(screen.getByText('1 question · 1 pt total')).toBeInTheDocument()

    fireEvent.click(screen.getByRole('button', { name: 'Start the Test' }))
    await waitFor(() => {
      expect(screen.getByText('Start this test?')).toBeInTheDocument()
    })
    fetchMock.mockResolvedValueOnce(jsonResponse({ started: true, attempt: { draft_revision: 41 } }))
    fireEvent.click(screen.getByText('Start test'))

    await waitFor(() => {
      expect(screen.getByText('2 + 2 = ?')).toBeInTheDocument()
    })

    expect(screen.getByRole('button', { name: '0 of 1 answered' })).toBeVisible()
    expect(screen.queryByRole('region', { name: 'Test documents' })).not.toBeInTheDocument()
  })

  it('dispatches exam mode state changes for active test sessions', async () => {
    queueTestList()
    queueTestDetail()

    const events: Array<{ active?: boolean; testId?: string | null }> = []
    const handler = (event: Event) => {
      const detail = (event as CustomEvent<{ active?: boolean; testId?: string | null }>).detail
      events.push(detail)
    }
    window.addEventListener(STUDENT_TEST_EXAM_MODE_CHANGE_EVENT, handler)

    const { unmount } = render(
      <StudentTestsTab classroom={classroom} />
    )

    await waitFor(() => {
      expect(screen.getByText('Midterm Test')).toBeInTheDocument()
    })

    fireEvent.click(screen.getByText('Midterm Test'))
    await waitFor(() => {
      expect(screen.getByRole('button', { name: 'Start the Test' })).toBeInTheDocument()
    })
    fireEvent.click(screen.getByRole('button', { name: 'Start the Test' }))
    await waitFor(() => {
      expect(screen.getByText('Start this test?')).toBeInTheDocument()
    })
    fetchMock.mockResolvedValueOnce(jsonResponse({ started: true, attempt: { draft_revision: 41 } }))
    fireEvent.click(screen.getByText('Start test'))

    await waitFor(() => {
      expect(events.some((event) => event.active === true && event.testId === 'test-1')).toBe(true)
    })

    unmount()

    await waitFor(() => {
      expect(events.some((event) => event.active === false)).toBe(true)
    })

    window.removeEventListener(STUDENT_TEST_EXAM_MODE_CHANGE_EVENT, handler)
  })

  it('requests full screen when opening a not-started test', async () => {
    queueTestList()
    queueTestDetail()
    fetchMock.mockResolvedValue({
      ok: true,
      json: async () => ({
        success: true,
        focus_summary: makeFocusSummary(),
      }),
    })
    const { requestFullscreen } = mockFullscreenSuccess()

    render(
      <StudentTestsTab classroom={classroom} />
    )

    await waitFor(() => {
      expect(screen.getByText('Midterm Test')).toBeInTheDocument()
    })

    fireEvent.click(screen.getByText('Midterm Test'))
    await waitFor(() => {
      expect(screen.getByRole('button', { name: 'Start the Test' })).toBeInTheDocument()
    })
    fireEvent.click(screen.getByRole('button', { name: 'Start the Test' }))
    await waitFor(() => {
      expect(screen.getByText('Start this test?')).toBeInTheDocument()
    })
    fetchMock.mockResolvedValueOnce(jsonResponse({ started: true, attempt: { draft_revision: 41 } }))
    fireEvent.click(screen.getByText('Start test'))

    await waitFor(() => {
      expect(requestFullscreen).toHaveBeenCalled()
    })
  })

  it('does not count a rejected fullscreen request as an exit', async () => {
    queueTestList()
    queueTestDetail()
    fetchMock.mockResolvedValue({
      ok: true,
      json: async () => ({ success: true, focus_summary: makeFocusSummary() }),
    })
    Object.defineProperty(document, 'fullscreenElement', {
      configurable: true,
      get: () => null,
    })
    const requestFullscreen = vi.fn().mockRejectedValue(new DOMException(
      'Fullscreen requires a user gesture',
      'NotAllowedError'
    ))
    Object.defineProperty(document.documentElement, 'requestFullscreen', {
      configurable: true,
      value: requestFullscreen,
    })

    render(<StudentTestsTab classroom={classroom} />)

    fireEvent.click(await screen.findByText('Midterm Test'))
    fireEvent.click(await screen.findByRole('button', { name: 'Start the Test' }))
    fetchMock.mockResolvedValueOnce(jsonResponse({ started: true, attempt: { draft_revision: 41 } }))
    fireEvent.click(await screen.findByText('Start test'))

    await waitFor(() => {
      expect(requestFullscreen).toHaveBeenCalled()
      expect(screen.getByText('2 + 2 = ?')).toBeInTheDocument()
    })
    expect(fetchMock.mock.calls.some(
      ([url]: [string]) => url.includes('/focus-events')
    )).toBe(false)
  })

  it('records distinct resizes around a compliant restoration after fullscreen rejection', async () => {
    queueTestList()
    queueTestDetail()
    fetchMock.mockResolvedValue({
      ok: true,
      json: async () => ({ success: true, focus_summary: makeFocusSummary() }),
    })
    Object.defineProperty(document, 'fullscreenElement', {
      configurable: true,
      get: () => null,
    })
    const requestFullscreen = vi.fn().mockRejectedValue(new DOMException(
      'Fullscreen requires a user gesture',
      'NotAllowedError'
    ))
    Object.defineProperty(document.documentElement, 'requestFullscreen', {
      configurable: true,
      value: requestFullscreen,
    })
    Object.defineProperty(window, 'innerWidth', {
      configurable: true,
      writable: true,
      value: 900,
    })
    Object.defineProperty(window, 'innerHeight', {
      configurable: true,
      writable: true,
      value: 700,
    })
    Object.defineProperty(window.screen, 'availWidth', {
      configurable: true,
      value: 1400,
    })
    Object.defineProperty(window.screen, 'availHeight', {
      configurable: true,
      value: 900,
    })

    render(<StudentTestsTab classroom={classroom} />)

    fireEvent.click(await screen.findByText('Midterm Test'))
    fireEvent.click(await screen.findByRole('button', { name: 'Start the Test' }))
    await screen.findByText('Start this test?')
    fetchMock.mockResolvedValueOnce(jsonResponse({ started: true, attempt: { draft_revision: 41 } }))
    fireEvent.click(screen.getByText('Start test'))
    await waitFor(() => {
      expect(requestFullscreen).toHaveBeenCalled()
      expect(screen.getByTestId('exam-content-obscurer')).toBeInTheDocument()
    })
    vi.useFakeTimers()
    expect(fetchMock.mock.calls.some(
      ([url]: [string]) => url.includes('/focus-events')
    )).toBe(false)

    fireEvent(window, new Event('resize'))
    await act(async () => {
      vi.advanceTimersByTime(1600)
    })

    const focusCalls = fetchMock.mock.calls.filter(
      ([url]: [string]) => url.includes('/focus-events')
    )
    expect(focusCalls).toHaveLength(1)
    expect(JSON.parse(String(focusCalls[0][1]?.body || '{}'))).toMatchObject({
      event_type: 'window_unmaximize_attempt',
      metadata: { source: 'window_resize' },
    })

    Object.defineProperty(window, 'innerWidth', {
      configurable: true,
      writable: true,
      value: 1400,
    })
    Object.defineProperty(window, 'innerHeight', {
      configurable: true,
      writable: true,
      value: 900,
    })
    fireEvent(window, new Event('resize'))

    expect(screen.queryByTestId('exam-content-obscurer')).not.toBeInTheDocument()

    Object.defineProperty(window, 'innerWidth', {
      configurable: true,
      writable: true,
      value: 900,
    })
    Object.defineProperty(window, 'innerHeight', {
      configurable: true,
      writable: true,
      value: 700,
    })
    fireEvent(window, new Event('resize'))
    await act(async () => {
      vi.advanceTimersByTime(800)
    })

    const restoredFocusCalls = fetchMock.mock.calls.filter(
      ([url]: [string]) => url.includes('/focus-events')
    )
    expect(restoredFocusCalls).toHaveLength(2)
    const firstIncidentId = JSON.parse(String(restoredFocusCalls[0][1]?.body || '{}')).incident_id
    const secondIncidentId = JSON.parse(String(restoredFocusCalls[1][1]?.body || '{}')).incident_id
    expect(secondIncidentId).not.toBe(firstIncidentId)
  })

  it('shows a closure notice when an active test is closed remotely and returns to the tests list after acknowledgment', async () => {
    let listReads = 0
    const setIntervalSpy = vi.spyOn(window, 'setInterval')
    fetchMock.mockImplementation(async (url: string) => {
      if (url.includes('/api/student/tests?classroom_id=')) {
        listReads += 1
        return {
          ok: true,
          json: async () => ({
            tests: [{
              id: 'test-1',
              title: 'Midterm Test',
              assessment_type: 'test',
              status: listReads === 1 ? 'active' : 'closed',
              show_results: false,
              position: 0,
              student_status: listReads === 1 ? 'not_started' : 'responded',
            }],
          }),
        }
      }

      if (url.endsWith('/api/student/tests/test-1')) {
        return {
          ok: true,
          json: async () => ({
            test: {
              id: 'test-1',
              title: 'Midterm Test',
              assessment_type: 'test',
              status: 'active',
              show_results: false,
              position: 0,
              student_status: 'not_started',
            },
            student_status: 'not_started',
            questions: [
              {
                id: 'q1',
                test_id: 'test-1',
                question_text: '2 + 2 = ?',
                options: ['3', '4'],
                question_type: 'multiple_choice',
                points: 1,
                response_max_chars: 5000,
                position: 0,
              },
            ],
            student_responses: {},
            focus_summary: null,
          }),
        }
      }

      if (url.endsWith('/api/student/tests/test-1/session-status')) {
        return {
          ok: true,
          json: async () => ({
            test: {
              id: 'test-1',
              status: 'closed',
              assessment_type: 'test',
              student_status: 'responded',
              returned_at: null,
            },
            student_status: 'responded',
            returned_at: null,
            can_continue: false,
            message: 'Your current work has been submitted.',
          }),
        }
      }

      throw new Error(`Unexpected fetch: ${url}`)
    })

    mockFullscreenSuccess()

    render(<StudentTestsTab classroom={classroom} />)

    await waitFor(() => {
      expect(screen.getByText('Midterm Test')).toBeInTheDocument()
    })

    fireEvent.click(screen.getByText('Midterm Test'))
    await waitFor(() => {
      expect(screen.getByRole('button', { name: 'Start the Test' })).toBeInTheDocument()
    })
    fireEvent.click(screen.getByRole('button', { name: 'Start the Test' }))
    await waitFor(() => {
      expect(screen.getByText('Start this test?')).toBeInTheDocument()
    })
    fetchMock.mockResolvedValueOnce(jsonResponse({ started: true, attempt: { draft_revision: 41 } }))
    fireEvent.click(screen.getByText('Start test'))

    await waitFor(() => {
      expect(screen.getByText('2 + 2 = ?')).toBeInTheDocument()
    })

    expect(setIntervalSpy.mock.calls.some(([, delay]) => delay === 30_000)).toBe(true)

    await act(async () => {
      window.dispatchEvent(new Event('focus'))
      await Promise.resolve()
    })

    await waitFor(() => {
      expect(screen.getByText('This test is closed.')).toBeInTheDocument()
    })
    expect(screen.getByText('Your current work has been submitted.')).toBeInTheDocument()

    fireEvent.click(screen.getByRole('button', { name: 'Return to tests' }))

    await waitFor(() => {
      expect(screen.queryByText('This test is closed.')).not.toBeInTheDocument()
      expect(screen.getByText('Access closed')).toBeInTheDocument()
    })
  })

  it('shows the results-available closure copy when the returned-work session is closed remotely', async () => {
    fetchMock.mockImplementation(async (url: string) => {
      if (url.includes('/api/student/tests?classroom_id=')) {
        return {
          ok: true,
          json: async () => ({
            tests: [
              {
                id: 'test-1',
                title: 'Midterm Test',
                assessment_type: 'test',
                status: 'active',
                show_results: false,
                position: 0,
                student_status: 'not_started',
              },
            ],
          }),
        }
      }

      if (url === '/api/student/tests/test-1') {
        return {
          ok: true,
          json: async () => ({
            test: {
              id: 'test-1',
              title: 'Midterm Test',
              assessment_type: 'test',
              status: 'active',
              show_results: false,
              position: 0,
              student_status: 'not_started',
            },
            student_status: 'not_started',
            questions: [
              {
                id: 'q1',
                test_id: 'test-1',
                question_text: '2 + 2 = ?',
                options: ['3', '4'],
                question_type: 'multiple_choice',
                points: 1,
                response_max_chars: 5000,
                position: 0,
              },
            ],
            student_responses: {},
            focus_summary: null,
          }),
        }
      }

      if (url.endsWith('/api/student/tests/test-1/session-status')) {
        return {
          ok: true,
          json: async () => ({
            test: {
              id: 'test-1',
              status: 'closed',
              assessment_type: 'test',
              student_status: 'can_view_results',
              returned_at: '2026-01-02T00:00:00.000Z',
            },
            student_status: 'can_view_results',
            returned_at: '2026-01-02T00:00:00.000Z',
            can_continue: false,
            message: 'Your current work has been submitted. Results are now available from the tests list.',
          }),
        }
      }

      throw new Error(`Unexpected fetch: ${url}`)
    })

    mockFullscreenSuccess()

    render(<StudentTestsTab classroom={classroom} />)

    await waitFor(() => {
      expect(screen.getByText('Midterm Test')).toBeInTheDocument()
    })

    fireEvent.click(screen.getByText('Midterm Test'))
    await waitFor(() => {
      expect(screen.getByRole('button', { name: 'Start the Test' })).toBeInTheDocument()
    })
    fireEvent.click(screen.getByRole('button', { name: 'Start the Test' }))
    await waitFor(() => {
      expect(screen.getByText('Start this test?')).toBeInTheDocument()
    })
    fetchMock.mockResolvedValueOnce(jsonResponse({ started: true, attempt: { draft_revision: 41 } }))
    fireEvent.click(screen.getByText('Start test'))

    await waitFor(() => {
      expect(screen.getByText('2 + 2 = ?')).toBeInTheDocument()
    })

    await act(async () => {
      window.dispatchEvent(new Event('focus'))
      await Promise.resolve()
    })

    await waitFor(() => {
      expect(screen.getByText('This test is closed.')).toBeInTheDocument()
    })
    expect(screen.getByText('Your current work has been submitted. Results are now available from the tests list.')).toBeInTheDocument()
  })

  it('keeps detailed exit and away indicators accessible in active test detail', async () => {
    mockFullscreenSuccess()

    fetchMock.mockImplementation(async (url: string) => {
      if (url.includes('/api/student/tests?classroom_id=')) {
        return {
          ok: true,
          json: async () => ({
            tests: [{
              id: 'test-1',
              title: 'Midterm Test',
              assessment_type: 'test',
              status: 'active',
              show_results: false,
              position: 0,
              student_status: 'not_started',
            }],
          }),
        }
      }

      if (url.endsWith('/api/student/tests/test-1')) {
        return {
          ok: true,
          json: async () => ({
            test: {
              id: 'test-1',
              title: 'Midterm Test',
              assessment_type: 'test',
              status: 'active',
              show_results: false,
              documents: [
                {
                  id: 'doc-1',
                  title: 'Node.js API',
                  url: 'https://nodejs.org/api/fs.html',
                  source: 'link',
                  snapshot_path: 'link-docs/teacher-1/test-1/doc-1/snapshot',
                  snapshot_content_type: 'text/html',
                  synced_at: '2026-04-02T12:00:00.000Z',
                },
              ],
              position: 0,
              student_status: 'not_started',
            },
            student_status: 'not_started',
            questions: [
              {
                id: 'q1',
                test_id: 'test-1',
                question_text: '2 + 2 = ?',
                options: ['3', '4'],
                question_type: 'multiple_choice',
                points: 1,
                response_max_chars: 5000,
                position: 0,
              },
            ],
            student_responses: {},
            focus_summary: makeFocusSummary({
              exit_count: 4,
              away_count: 4,
              away_total_seconds: 13,
              route_exit_attempts: 2,
              window_unmaximize_attempts: 3,
            }),
          }),
        }
      }

      if (url.includes('/api/student/tests/test-1/focus-events')) {
        return {
          ok: true,
          json: async () => ({
            success: true,
            focus_summary: makeFocusSummary({
              exit_count: 4,
              away_count: 4,
              away_total_seconds: 13,
              route_exit_attempts: 2,
              window_unmaximize_attempts: 3,
            }),
          }),
        }
      }

      throw new Error(`Unexpected fetch call: ${url}`)
    })

    render(<StudentTestsTab classroom={classroom} />)

    await waitFor(() => {
      expect(screen.getByText('Midterm Test')).toBeInTheDocument()
    })

    fireEvent.click(screen.getByText('Midterm Test'))
    await waitFor(() => {
      expect(screen.getByRole('button', { name: 'Start the Test' })).toBeInTheDocument()
    })
    fireEvent.click(screen.getByRole('button', { name: 'Start the Test' }))
    await waitFor(() => {
      expect(screen.getByText('Start this test?')).toBeInTheDocument()
    })
    fetchMock.mockResolvedValueOnce(jsonResponse({ started: true, attempt: { draft_revision: 41 } }))
    fireEvent.click(screen.getByText('Start test'))

    await waitFor(() => {
      expect(screen.getByText('2 + 2 = ?')).toBeInTheDocument()
    })

    expect(screen.getByLabelText(/Exits 4\./)).toBeInTheDocument()
    expect(screen.getByLabelText('Away time 13s.')).toBeInTheDocument()
    expect(screen.queryByText('Window must be maximized in exam mode.')).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /Maximize/i })).not.toBeInTheDocument()
    expect(screen.queryByTestId('exam-content-obscurer')).not.toBeInTheDocument()
    expect(screen.queryByTestId('exam-interaction-blocker')).not.toBeInTheDocument()
    expect(screen.queryByText(/Window status:/i)).not.toBeInTheDocument()
    expect(screen.queryByText(/Focus events:/i)).not.toBeInTheDocument()
    expect(screen.queryByText(/Browser minimization attempts/i)).not.toBeInTheDocument()
  })

  it('uses centered detail before start and 30/70 exam mode split after start', async () => {
    mockFullscreenSuccess()

    fetchMock.mockImplementation(async (url: string) => {
      if (url.includes('/api/student/tests?classroom_id=')) {
        return {
          ok: true,
          json: async () => ({
            tests: [{
              id: 'test-1',
              title: 'Midterm Test',
              assessment_type: 'test',
              status: 'active',
              show_results: false,
              position: 0,
              student_status: 'not_started',
            }],
          }),
        }
      }

      if (url.endsWith('/api/student/tests/test-1')) {
        return {
          ok: true,
          json: async () => ({
            test: {
              id: 'test-1',
              title: 'Midterm Test',
              assessment_type: 'test',
              status: 'active',
              show_results: false,
              documents: [
                {
                  id: 'doc-1',
                  title: 'Node.js API',
                  url: 'https://nodejs.org/api/fs.html',
                  source: 'link',
                  snapshot_path: 'link-docs/teacher-1/test-1/doc-1/snapshot',
                  snapshot_content_type: 'text/html',
                  synced_at: '2026-04-02T12:00:00.000Z',
                },
              ],
              position: 0,
              student_status: 'not_started',
            },
            student_status: 'not_started',
            questions: [
              {
                id: 'q1',
                test_id: 'test-1',
                question_text: 'Use [Formula Sheet](https://example.com/formula.pdf). 2 + 2 = ?',
                options: ['3', '4'],
                question_type: 'multiple_choice',
                points: 1,
                response_max_chars: 5000,
                position: 0,
              },
            ],
            student_responses: {},
            focus_summary: makeFocusSummary({
              exit_count: 1,
              away_count: 1,
              away_total_seconds: 7,
              route_exit_attempts: 1,
              window_unmaximize_attempts: 1,
            }),
          }),
        }
      }

      if (url.includes('/api/student/tests/test-1/focus-events')) {
        return {
          ok: true,
          json: async () => ({
            success: true,
            focus_summary: makeFocusSummary({
              exit_count: 1,
              away_count: 1,
              away_total_seconds: 7,
              route_exit_attempts: 1,
              window_unmaximize_attempts: 1,
            }),
          }),
        }
      }

      throw new Error(`Unexpected fetch call: ${url}`)
    })

    const { container } = render(<StudentTestsTab classroom={classroom} />)

    await waitFor(() => {
      expect(screen.getByText('Midterm Test')).toBeInTheDocument()
    })

    fireEvent.click(screen.getByText('Midterm Test'))
    await waitFor(() => {
      expect(screen.getByRole('button', { name: 'Start the Test' })).toBeInTheDocument()
    })
    expect(querySplitContainer(container)).toBeNull()
    expect(screen.getByRole('button', { name: 'Back to tests' })).toBeInTheDocument()
    expect(screen.queryByRole('heading', { name: 'Tests' })).not.toBeInTheDocument()

    fireEvent.click(screen.getByRole('button', { name: 'Start the Test' }))
    await waitFor(() => {
      expect(screen.getByText('Start this test?')).toBeInTheDocument()
    })
    fetchMock.mockResolvedValueOnce(jsonResponse({ started: true, attempt: { draft_revision: 41 } }))
    fireEvent.click(screen.getByText('Start test'))

    await waitFor(() => {
      expect(screen.getByText(/2 \+ 2 = \?/)).toBeInTheDocument()
    })

    const splitContainerAfterStart = getSplitContainer(container)
    expect(splitContainerAfterStart.parentElement).toHaveStyle({
      '--exam-documents-grow': '30',
      '--exam-questions-grow': '70',
    })
    expect(screen.getByRole('heading', { name: 'References' })).toBeInTheDocument()
    expect(screen.queryByRole('heading', { name: 'Exam Mode' })).not.toBeInTheDocument()

    const sections = container.querySelectorAll('section')
    const leftPane = sections.item(0)
    expect(leftPane).toBeTruthy()
    expect(within(leftPane).queryByRole('heading', { name: 'Tests' })).not.toBeInTheDocument()
    const documentButton = within(leftPane).getByRole('button', { name: 'Node.js API' })
    expect(documentButton).toBeInTheDocument()
    expect(within(documentButton).getByTestId('student-test-document-open-icon')).toBeInTheDocument()
    expect(within(leftPane).queryByLabelText(/Exits /)).not.toBeInTheDocument()
    expect(within(leftPane).queryByLabelText(/Away time/)).not.toBeInTheDocument()
  })

  it('preserves the user pane width when opening reference documents and returning', async () => {
    mockFullscreenSuccess()
    vi.stubGlobal('ResizeObserver', class { observe() {} disconnect() {} })

    fetchMock.mockImplementation(async (url: string) => {
      if (url.includes('/api/student/tests?classroom_id=')) {
        return {
          ok: true,
          json: async () => ({
            tests: [{
              id: 'test-1',
              title: 'Midterm Test',
              assessment_type: 'test',
              status: 'active',
              show_results: false,
              position: 0,
              student_status: 'not_started',
            }],
          }),
        }
      }

      if (url.endsWith('/api/student/tests/test-1')) {
        return {
          ok: true,
          json: async () => ({
            test: {
              id: 'test-1',
              title: 'Midterm Test',
              assessment_type: 'test',
              status: 'active',
              show_results: false,
              documents: [
                { id: 'doc-3', title: 'Start world', source: 'upload', storage_bucket: 'test-documents', storage_path: 'classrooms/classroom-1/tests/test-1/documents/doc-3/images/start.png' },
                {
                  id: 'doc-1',
                  title: 'Node.js API',
                  url: 'https://nodejs.org/api/fs.html',
                  source: 'link',
                  snapshot_path: 'link-docs/teacher-1/test-1/doc-1/snapshot',
                  snapshot_content_type: 'text/html',
                  synced_at: '2026-04-02T12:00:00.000Z',
                },
                {
                  id: 'doc-2',
                  title: 'Teacher reference PDF',
                  source: 'upload',
                  storage_bucket: 'test-documents',
                  storage_path: 'classrooms/classroom-1/tests/test-1/documents/doc-2/pdf-named-as-image.png',
                  managed_object_id: '10000000-0000-4000-8000-000000000001',
                },
              ],
              position: 0,
              student_status: 'not_started',
            },
            student_status: 'not_started',
            questions: [
              {
                id: 'q1',
                test_id: 'test-1',
                question_text: 'Use documentation for this question.',
                options: ['A', 'B'],
                question_type: 'multiple_choice',
                points: 1,
                response_max_chars: 5000,
                position: 0,
              },
            ],
            student_responses: {},
            focus_summary: {
              away_count: 0,
              away_total_seconds: 0,
              route_exit_attempts: 0,
              window_unmaximize_attempts: 0,
              last_away_started_at: null,
              last_away_ended_at: null,
            },
          }),
        }
      }

      if (url.includes('/api/student/tests/test-1/focus-events')) {
        return {
          ok: true,
          json: async () => ({
            success: true,
            focus_summary: {
              away_count: 0,
              away_total_seconds: 0,
              route_exit_attempts: 0,
              window_unmaximize_attempts: 0,
              last_away_started_at: null,
              last_away_ended_at: null,
            },
          }),
        }
      }

      throw new Error(`Unexpected fetch call: ${url}`)
    })

    const { container } = render(<StudentTestsTab classroom={classroom} />)

    await waitFor(() => {
      expect(screen.getByText('Midterm Test')).toBeInTheDocument()
    })

    fireEvent.click(screen.getByText('Midterm Test'))
    await waitFor(() => {
      expect(screen.getByRole('button', { name: 'Start the Test' })).toBeInTheDocument()
    })
    fireEvent.click(screen.getByRole('button', { name: 'Start the Test' }))
    await waitFor(() => {
      expect(screen.getByText('Start this test?')).toBeInTheDocument()
    })
    fetchMock.mockResolvedValueOnce(jsonResponse({ started: true, attempt: { draft_revision: 41 } }))
    fireEvent.click(screen.getByText('Start test'))

    await waitFor(() => {
      expect(screen.getByRole('button', { name: 'Node.js API' })).toBeInTheDocument()
    })
    expect(container.querySelector('iframe[title="Node.js API"]')).toBeInTheDocument()

    const splitContainerExamMode = getSplitContainer(container)
    expect(splitContainerExamMode.parentElement).toHaveStyle({
      '--exam-documents-grow': '30',
      '--exam-questions-grow': '70',
    })
    expect(splitContainerExamMode.parentElement?.className || '').toContain('h-[calc(100dvh-3.25rem)]')
    expect(splitContainerExamMode.parentElement?.className || '').toContain('min-h-0')

    const documentsPane = screen.getByTestId('student-test-documents-pane')
    const detailPane = screen.getByTestId('student-test-detail-pane')
    expect(documentsPane.className).toContain('min-h-0')
    expect(documentsPane.className).toContain('overflow-hidden')
    expect(documentsPane.className).not.toContain('lg:sticky')
    expect(detailPane.className).toContain('min-h-0')
    expect(detailPane.className).toContain('overflow-y-auto')
    expect(detailPane.className).not.toContain('lg:sticky')

    const leftPaneScroller = documentsPane.querySelector('.scrollbar-hover')
    expect(leftPaneScroller).toBeInTheDocument()
    expect(leftPaneScroller?.className || '').toContain('overflow-y-auto')

    fireEvent.keyDown(screen.getByRole('separator', { name: 'Resize documents and questions panes' }), { key: 'ArrowRight' })
    fireEvent.click(screen.getByRole('button', { name: 'Node.js API' }))

    await waitFor(() => {
      expect(screen.getByRole('button', { name: 'Back to documents list' })).toBeInTheDocument()
    })
    expect(screen.queryByRole('button', { name: 'Open in new tab' })).not.toBeInTheDocument()
    const activeIframe = container.querySelector('iframe[title="Node.js API"]')
    expect(activeIframe).toBeInTheDocument()
    expect(activeIframe?.getAttribute('src')).toBe('/api/student/tests/test-1/documents/doc-1/snapshot')
    expect(activeIframe?.className || '').toContain('w-[calc(100%+10px)]')
    expect(activeIframe?.className || '').not.toContain('group-hover:w-full')
    expect(activeIframe?.className || '').not.toContain('group-focus-within:w-full')
    expect(container.querySelector('.z-\\[1\\].w-3.bg-white')).not.toBeInTheDocument()
    const splitContainerDocOpen = getSplitContainer(container)
    expect(splitContainerDocOpen.parentElement).toHaveStyle({
      '--exam-documents-grow': '35',
      '--exam-questions-grow': '65',
    })
    expect(screen.getByRole('separator', { name: 'Resize documents and questions panes' }))
      .toHaveAttribute('aria-valuenow', '35')

    fireEvent.click(screen.getByRole('button', { name: 'Back to documents list' }))

    await waitFor(() => {
      expect(screen.getByRole('button', { name: 'Node.js API' })).toBeInTheDocument()
    })
    const splitContainerBack = getSplitContainer(container)
    expect(splitContainerBack.parentElement).toHaveStyle({
      '--exam-documents-grow': '35',
      '--exam-questions-grow': '65',
    })
    fireEvent.click(screen.getByRole('button', { name: 'Teacher reference PDF' }))
    await waitFor(() => {
      expect(container.querySelector('iframe[title="Teacher reference PDF"]')).toBeInTheDocument()
    })
    expect(container.querySelector('iframe[title="Teacher reference PDF"]')?.getAttribute('src'))
      .toBe('/api/student/tests/test-1/documents/doc-2/file')
    fireEvent.click(screen.getByRole('button', { name: 'Back to documents list' }))
    fireEvent.click(screen.getByRole('button', { name: 'Start world' }))
    expect(screen.getByAltText('Start world')).toHaveAttribute('src', '/api/student/tests/test-1/documents/doc-3/file')
    expect(container.querySelector('iframe[src="/api/student/tests/test-1/documents/doc-3/file"]')).toBeNull()
  })

  it('renders the submit actions after the last question in an active test', async () => {
    let fullscreenElement: Element | null = null

    Object.defineProperty(document, 'fullscreenElement', {
      configurable: true,
      get: () => fullscreenElement,
    })
    Object.defineProperty(document.documentElement, 'requestFullscreen', {
      configurable: true,
      value: vi.fn().mockImplementation(async () => {
        fullscreenElement = document.documentElement
      }),
    })
    fetchMock.mockImplementation(async (url: string) => {
      if (url.includes('/api/student/tests?classroom_id=')) {
        return {
          ok: true,
          json: async () => ({
            tests: [{
              id: 'test-1',
              title: 'Midterm Test',
              assessment_type: 'test',
              status: 'active',
              show_results: false,
              position: 0,
              student_status: 'not_started',
            }],
          }),
        }
      }

      if (url.endsWith('/api/student/tests/test-1')) {
        return {
          ok: true,
          json: async () => ({
            test: {
              id: 'test-1',
              title: 'Midterm Test',
              assessment_type: 'test',
              status: 'active',
              show_results: false,
              position: 0,
              student_status: 'not_started',
            },
            student_status: 'not_started',
            questions: Array.from({ length: 12 }, (_, index) => ({
              id: `q${index + 1}`,
              test_id: 'test-1',
              question_text: `Question ${index + 1}?`,
              options: ['A', 'B'],
              question_type: 'multiple_choice' as const,
              points: 1,
              response_max_chars: 5000,
              position: index,
            })),
            student_responses: {},
            focus_summary: makeFocusSummary(),
          }),
        }
      }

      throw new Error(`Unexpected fetch call: ${url}`)
    })

    render(<StudentTestsTab classroom={classroom} />)

    await waitFor(() => {
      expect(screen.getByText('Midterm Test')).toBeInTheDocument()
    })

    fireEvent.click(screen.getByText('Midterm Test'))
    await waitFor(() => {
      expect(screen.getByRole('button', { name: 'Start the Test' })).toBeInTheDocument()
    })
    fireEvent.click(screen.getByRole('button', { name: 'Start the Test' }))
    await waitFor(() => {
      expect(screen.getByText('Start this test?')).toBeInTheDocument()
    })
    fetchMock.mockResolvedValueOnce(jsonResponse({ started: true, attempt: { draft_revision: 41 } }))
    fireEvent.click(screen.getByText('Start test'))

    await waitFor(() => {
      expect(screen.getByText('Question 12?')).toBeInTheDocument()
    })

    const detailPane = screen.getByTestId('student-test-detail-pane')
    const actionFooter = within(detailPane).getByTestId('student-test-action-footer')
    const questionsStack = screen.getByText('Question 12?').closest('[data-question-id="q12"]')
      ?.parentElement

    expect(detailPane.className).toContain('overflow-y-auto')
    expect(questionsStack?.lastElementChild).toBe(actionFooter)
    expect(actionFooter.className).not.toContain('sticky')
    expect(within(actionFooter).getByRole('button', { name: 'Go to question 1' })).toBeEnabled()
    expect(within(actionFooter).queryByRole('button', { name: 'Submit' })).not.toBeInTheDocument()
  })

  it('does not record exam exits for in-window pointer dragging during an active test', async () => {
    const focusBodies: Array<Record<string, any>> = []
    let fullscreenElement: Element | null = null

    Object.defineProperty(document, 'fullscreenElement', {
      configurable: true,
      get: () => fullscreenElement,
    })
    Object.defineProperty(document.documentElement, 'requestFullscreen', {
      configurable: true,
      value: vi.fn().mockImplementation(async () => {
        fullscreenElement = document.documentElement
      }),
    })

    fetchMock.mockImplementation(async (url: string, options?: RequestInit) => {
      if (url.includes('/api/student/tests?classroom_id=')) {
        return {
          ok: true,
          json: async () => ({
            tests: [{
              id: 'test-1',
              title: 'Midterm Test',
              assessment_type: 'test',
              status: 'active',
              show_results: false,
              position: 0,
              student_status: 'not_started',
            }],
          }),
        }
      }

      if (url.endsWith('/api/student/tests/test-1')) {
        return {
          ok: true,
          json: async () => ({
            test: {
              id: 'test-1',
              title: 'Midterm Test',
              assessment_type: 'test',
              status: 'active',
              show_results: false,
              position: 0,
              student_status: 'not_started',
            },
            student_status: 'not_started',
            questions: [
              {
                id: 'q1',
                test_id: 'test-1',
                question_text: '2 + 2 = ?',
                options: ['3', '4'],
                question_type: 'multiple_choice',
                points: 1,
                response_max_chars: 5000,
                position: 0,
              },
            ],
            student_responses: {},
            focus_summary: makeFocusSummary(),
          }),
        }
      }

      if (url.includes('/api/student/tests/test-1/focus-events')) {
        focusBodies.push(JSON.parse(String(options?.body || '{}')) as Record<string, any>)
        return {
          ok: true,
          json: async () => ({
            success: true,
            focus_summary: makeFocusSummary(),
          }),
        }
      }

      throw new Error(`Unexpected fetch call: ${url}`)
    })

    render(<StudentTestsTab classroom={classroom} />)

    await waitFor(() => {
      expect(screen.getByText('Midterm Test')).toBeInTheDocument()
    })

    fireEvent.click(screen.getByText('Midterm Test'))
    await waitFor(() => {
      expect(screen.getByRole('button', { name: 'Start the Test' })).toBeInTheDocument()
    })
    fireEvent.click(screen.getByRole('button', { name: 'Start the Test' }))
    await waitFor(() => {
      expect(screen.getByText('Start this test?')).toBeInTheDocument()
    })
    fetchMock.mockResolvedValueOnce(jsonResponse({ started: true, attempt: { draft_revision: 41 } }))
    fireEvent.click(screen.getByText('Start test'))

    const detailPane = await screen.findByTestId('student-test-detail-pane')

    fireEvent.pointerDown(detailPane, { clientX: 300, clientY: 320 })
    fireEvent.pointerMove(detailPane, { clientX: 460, clientY: 320 })
    fireEvent.pointerUp(detailPane, { clientX: 460, clientY: 320 })

    expect(focusBodies).toEqual([])
  })

  it('suppresses iframe doc-triggered fullscreen and resize exits', async () => {
    const focusBodies: Array<Record<string, any>> = []
    let fullscreenElement: Element | null = null

    Object.defineProperty(document, 'fullscreenElement', {
      configurable: true,
      get: () => fullscreenElement,
    })
    Object.defineProperty(document.documentElement, 'requestFullscreen', {
      configurable: true,
      value: vi.fn().mockImplementation(async () => {
        fullscreenElement = document.documentElement
      }),
    })
    Object.defineProperty(window, 'innerWidth', {
      configurable: true,
      writable: true,
      value: 900,
    })
    Object.defineProperty(window, 'innerHeight', {
      configurable: true,
      writable: true,
      value: 700,
    })
    Object.defineProperty(window.screen, 'availWidth', {
      configurable: true,
      value: 1400,
    })
    Object.defineProperty(window.screen, 'availHeight', {
      configurable: true,
      value: 900,
    })

    fetchMock.mockImplementation(async (url: string, options?: RequestInit) => {
      if (url.includes('/api/student/tests?classroom_id=')) {
        return {
          ok: true,
          json: async () => ({
            tests: [{
              id: 'test-1',
              title: 'Midterm Test',
              assessment_type: 'test',
              status: 'active',
              show_results: false,
              position: 0,
              student_status: 'not_started',
            }],
          }),
        }
      }

      if (url.endsWith('/api/student/tests/test-1')) {
        return {
          ok: true,
          json: async () => ({
            test: {
              id: 'test-1',
              title: 'Midterm Test',
              assessment_type: 'test',
              status: 'active',
              show_results: false,
              documents: [
                {
                  id: 'doc-1',
                  title: 'Node.js API',
                  url: 'https://nodejs.org/api/fs.html',
                  source: 'link',
                  snapshot_path: 'link-docs/teacher-1/test-1/doc-1/snapshot',
                  snapshot_content_type: 'text/html',
                  synced_at: '2026-04-02T12:00:00.000Z',
                },
              ],
              position: 0,
              student_status: 'not_started',
            },
            student_status: 'not_started',
            questions: [
              {
                id: 'q1',
                test_id: 'test-1',
                question_text: 'Use documentation for this question.',
                options: ['A', 'B'],
                question_type: 'multiple_choice',
                points: 1,
                response_max_chars: 5000,
                position: 0,
              },
            ],
            student_responses: {},
            focus_summary: makeFocusSummary(),
          }),
        }
      }

      if (url.includes('/api/student/tests/test-1/focus-events')) {
        const parsedBody = JSON.parse(String(options?.body || '{}')) as Record<string, any>
        focusBodies.push(parsedBody)
        return {
          ok: true,
          json: async () => ({
            success: true,
            focus_summary: makeFocusSummary(),
          }),
        }
      }

      throw new Error(`Unexpected fetch call: ${url}`)
    })

    const { container } = render(<StudentTestsTab classroom={classroom} />)

    await waitFor(() => {
      expect(screen.getByText('Midterm Test')).toBeInTheDocument()
    })

    fireEvent.click(screen.getByText('Midterm Test'))
    await waitFor(() => {
      expect(screen.getByRole('button', { name: 'Start the Test' })).toBeInTheDocument()
    })
    fireEvent.click(screen.getByRole('button', { name: 'Start the Test' }))
    await waitFor(() => {
      expect(screen.getByText('Start this test?')).toBeInTheDocument()
    })
    fetchMock.mockResolvedValueOnce(jsonResponse({ started: true, attempt: { draft_revision: 41 } }))
    fireEvent.click(screen.getByText('Start test'))

    await waitFor(() => {
      expect(screen.getByRole('button', { name: 'Node.js API' })).toBeInTheDocument()
      expect(fullscreenElement).toBe(document.documentElement)
    })

    fireEvent.click(screen.getByRole('button', { name: 'Node.js API' }))

    await waitFor(() => {
      expect(screen.getByRole('button', { name: 'Back to documents list' })).toBeInTheDocument()
    })

    const iframe = container.querySelector('iframe[title="Node.js API"]')
    expect(iframe).toBeInTheDocument()
    fireEvent.pointerEnter(iframe!)
    fullscreenElement = null
    fireEvent(document, new Event('fullscreenchange'))
    fireEvent(window, new Event('resize'))

    await new Promise((resolve) => setTimeout(resolve, 0))

    expect(focusBodies).toEqual([])
  })

  it('suppresses document blur noise but records an immediate hidden-page exit', async () => {
    const focusBodies: Array<Record<string, any>> = []
    let visibilityState: DocumentVisibilityState = 'visible'

    Object.defineProperty(document, 'visibilityState', {
      configurable: true,
      get: () => visibilityState,
    })
    Object.defineProperty(window, 'getSelection', {
      configurable: true,
      value: vi.fn(() => ({
        toString: () => 'Selected reference text',
      })),
    })

    fetchMock.mockImplementation(async (url: string, options?: RequestInit) => {
      if (url.includes('/api/student/tests?classroom_id=')) {
        return {
          ok: true,
          json: async () => ({
            tests: [{
              id: 'test-1',
              title: 'Midterm Test',
              assessment_type: 'test',
              status: 'active',
              show_results: false,
              position: 0,
              student_status: 'not_started',
            }],
          }),
        }
      }

      if (url.endsWith('/api/student/tests/test-1')) {
        return {
          ok: true,
          json: async () => ({
            test: {
              id: 'test-1',
              title: 'Midterm Test',
              assessment_type: 'test',
              status: 'active',
              show_results: false,
              documents: [
                {
                  id: 'doc-1',
                  title: 'Formula Sheet',
                  content: 'Solve using `public static`.\n\n```java\npublic class Main {}\n```',
                  source: 'text',
                },
              ],
              position: 0,
              student_status: 'not_started',
            },
            student_status: 'not_started',
            questions: [
              {
                id: 'q1',
                test_id: 'test-1',
                question_text: 'Use the formula sheet.',
                options: ['A', 'B'],
                question_type: 'multiple_choice',
                points: 1,
                response_max_chars: 5000,
                position: 0,
              },
            ],
            student_responses: {},
            focus_summary: makeFocusSummary(),
          }),
        }
      }

      if (url.includes('/api/student/tests/test-1/focus-events')) {
        const parsedBody = JSON.parse(String(options?.body || '{}')) as Record<string, any>
        focusBodies.push(parsedBody)
        return {
          ok: true,
          json: async () => ({
            success: true,
            focus_summary: makeFocusSummary(),
          }),
        }
      }

      throw new Error(`Unexpected fetch call: ${url}`)
    })

    render(<StudentTestsTab classroom={classroom} />)

    await waitFor(() => {
      expect(screen.getByText('Midterm Test')).toBeInTheDocument()
    })

    fireEvent.click(screen.getByText('Midterm Test'))
    await waitFor(() => {
      expect(screen.getByRole('button', { name: 'Start the Test' })).toBeInTheDocument()
    })
    fireEvent.click(screen.getByRole('button', { name: 'Start the Test' }))
    await waitFor(() => {
      expect(screen.getByText('Start this test?')).toBeInTheDocument()
    })
    fetchMock.mockResolvedValueOnce(jsonResponse({ started: true, attempt: { draft_revision: 41 } }))
    fireEvent.click(screen.getByText('Start test'))

    await waitFor(() => {
      expect(screen.getByRole('button', { name: 'Formula Sheet' })).toBeInTheDocument()
    })

    fireEvent.click(screen.getByRole('button', { name: 'Formula Sheet' }))

    await waitFor(() => {
      expect(screen.getByRole('button', { name: 'Back to documents list' })).toBeInTheDocument()
    })

    expect(screen.getByText('public static')).toHaveClass('font-mono')
    expect(screen.getByText('public class Main {}')).toBeInTheDocument()
    expect(screen.queryByText(/```/)).not.toBeInTheDocument()
    expect(screen.getByText(/Solve using/).parentElement).toHaveClass('break-words')

    fireEvent.mouseUp(screen.getByText(/Solve using/))
    fireEvent(window, new Event('blur'))
    visibilityState = 'hidden'
    fireEvent(document, new Event('visibilitychange'))
    await new Promise((resolve) => setTimeout(resolve, 150))
    visibilityState = 'visible'
    fireEvent(document, new Event('visibilitychange'))

    await waitFor(() => {
      expect(focusBodies).toHaveLength(2)
    })
    expect(focusBodies.map((body) => body.event_type)).toEqual(['away_start', 'away_end'])
    expect(focusBodies[0].incident_id).toMatch(/^incident_/)
    expect(focusBodies[1].incident_id).toBe(focusBodies[0].incident_id)
    expect(screen.getByRole('button', { name: 'Back to documents list' })).toBeInTheDocument()
  })

  it('does not log exit telemetry when returning from an open doc to the docs list', async () => {
    const focusBodies: Array<Record<string, any>> = []

    fetchMock.mockImplementation(async (url: string, options?: RequestInit) => {
      if (url.includes('/api/student/tests?classroom_id=')) {
        return {
          ok: true,
          json: async () => ({
            tests: [{
              id: 'test-1',
              title: 'Midterm Test',
              assessment_type: 'test',
              status: 'active',
              show_results: false,
              position: 0,
              student_status: 'not_started',
            }],
          }),
        }
      }

      if (url.endsWith('/api/student/tests/test-1')) {
        return {
          ok: true,
          json: async () => ({
            test: {
              id: 'test-1',
              title: 'Midterm Test',
              assessment_type: 'test',
              status: 'active',
              show_results: false,
              documents: [
                {
                  id: 'doc-1',
                  title: 'Node.js API',
                  url: 'https://nodejs.org/api/fs.html',
                  source: 'link',
                  snapshot_path: 'link-docs/teacher-1/test-1/doc-1/snapshot',
                  snapshot_content_type: 'text/html',
                  synced_at: '2026-04-02T12:00:00.000Z',
                },
              ],
              position: 0,
              student_status: 'not_started',
            },
            student_status: 'not_started',
            questions: [
              {
                id: 'q1',
                test_id: 'test-1',
                question_text: 'Use documentation for this question.',
                options: ['A', 'B'],
                question_type: 'multiple_choice',
                points: 1,
                response_max_chars: 5000,
                position: 0,
              },
            ],
            student_responses: {},
            focus_summary: makeFocusSummary(),
          }),
        }
      }

      if (url.includes('/api/student/tests/test-1/focus-events')) {
        const parsedBody = JSON.parse(String(options?.body || '{}')) as Record<string, any>
        focusBodies.push(parsedBody)
        return {
          ok: true,
          json: async () => ({
            success: true,
            focus_summary: makeFocusSummary(),
          }),
        }
      }

      throw new Error(`Unexpected fetch call: ${url}`)
    })

    render(<StudentTestsTab classroom={classroom} />)

    await waitFor(() => {
      expect(screen.getByText('Midterm Test')).toBeInTheDocument()
    })

    fireEvent.click(screen.getByText('Midterm Test'))
    await waitFor(() => {
      expect(screen.getByRole('button', { name: 'Start the Test' })).toBeInTheDocument()
    })
    fireEvent.click(screen.getByRole('button', { name: 'Start the Test' }))
    await waitFor(() => {
      expect(screen.getByText('Start this test?')).toBeInTheDocument()
    })
    fetchMock.mockResolvedValueOnce(jsonResponse({ started: true, attempt: { draft_revision: 41 } }))
    fireEvent.click(screen.getByText('Start test'))

    await waitFor(() => {
      expect(screen.getByRole('button', { name: 'Node.js API' })).toBeInTheDocument()
    })

    fireEvent.click(screen.getByRole('button', { name: 'Node.js API' }))

    await waitFor(() => {
      expect(screen.getByRole('button', { name: 'Back to documents list' })).toBeInTheDocument()
    })

    fireEvent.click(screen.getByRole('button', { name: 'Back to documents list' }))

    await new Promise((resolve) => setTimeout(resolve, 0))

    expect(focusBodies).toEqual([])
  })

  it('shows an unavailable state for unsynced link docs', async () => {
    fetchMock.mockImplementation(async (url: string) => {
      if (url.includes('/api/student/tests?classroom_id=')) {
        return {
          ok: true,
          json: async () => ({
            tests: [{
              id: 'test-1',
              title: 'Midterm Test',
              assessment_type: 'test',
              status: 'active',
              show_results: false,
              position: 0,
              student_status: 'not_started',
            }],
          }),
        }
      }

      if (url.endsWith('/api/student/tests/test-1')) {
        return {
          ok: true,
          json: async () => ({
            test: {
              id: 'test-1',
              title: 'Midterm Test',
              assessment_type: 'test',
              status: 'active',
              show_results: false,
              documents: [
                {
                  id: 'doc-1',
                  title: 'Node.js API',
                  url: 'https://nodejs.org/api/fs.html',
                  source: 'link',
                },
              ],
              position: 0,
              student_status: 'not_started',
            },
            student_status: 'not_started',
            questions: [
              {
                id: 'q1',
                test_id: 'test-1',
                question_text: 'Use documentation for this question.',
                options: ['A', 'B'],
                question_type: 'multiple_choice',
                points: 1,
                response_max_chars: 5000,
                position: 0,
              },
            ],
            student_responses: {},
            focus_summary: makeFocusSummary(),
          }),
        }
      }

      if (url.includes('/api/student/tests/test-1/focus-events')) {
        return {
          ok: true,
          json: async () => ({
            success: true,
            focus_summary: makeFocusSummary(),
          }),
        }
      }

      throw new Error(`Unexpected fetch call: ${url}`)
    })

    render(<StudentTestsTab classroom={classroom} />)

    await waitFor(() => {
      expect(screen.getByText('Midterm Test')).toBeInTheDocument()
    })

    fireEvent.click(screen.getByText('Midterm Test'))
    await waitFor(() => {
      expect(screen.getByRole('button', { name: 'Start the Test' })).toBeInTheDocument()
    })
    fireEvent.click(screen.getByRole('button', { name: 'Start the Test' }))
    await waitFor(() => {
      expect(screen.getByText('Start this test?')).toBeInTheDocument()
    })
    fetchMock.mockResolvedValueOnce(jsonResponse({ started: true, attempt: { draft_revision: 41 } }))
    fireEvent.click(screen.getByText('Start test'))

    await waitFor(() => {
      expect(screen.getByRole('button', { name: 'Node.js API' })).toBeInTheDocument()
    })

    fireEvent.click(screen.getByRole('button', { name: 'Node.js API' }))

    await waitFor(() => {
      expect(screen.getByText('This document is unavailable.')).toBeInTheDocument()
    })

    expect(document.querySelector('iframe[title="Node.js API"]')).not.toBeInTheDocument()
  })

  it('uses centered detail when student is viewing returned test results', async () => {
    fetchMock.mockImplementation(async (url: string) => {
      if (url.includes('/api/student/tests?classroom_id=')) {
        return {
          ok: true,
          json: async () => ({
            tests: [{
              id: 'test-1',
              title: 'Midterm Test',
              assessment_type: 'test',
              status: 'closed',
              show_results: false,
              position: 0,
              student_status: 'can_view_results',
            }],
          }),
        }
      }

      if (url.endsWith('/api/student/tests/test-1')) {
        return {
          ok: true,
          json: async () => ({
            test: {
              id: 'test-1',
              title: 'Midterm Test',
              assessment_type: 'test',
              status: 'closed',
              show_results: false,
              position: 0,
              student_status: 'can_view_results',
            },
            student_status: 'can_view_results',
            questions: [
              {
                id: 'q1',
                test_id: 'test-1',
                question_text: '2 + 2 = ?',
                options: ['3', '4'],
                question_type: 'multiple_choice',
                points: 1,
                response_max_chars: 5000,
                position: 0,
              },
            ],
            student_responses: {
              q1: {
                question_type: 'multiple_choice',
                selected_option: 1,
              },
            },
            focus_summary: null,
          }),
        }
      }

      if (url.endsWith('/api/student/tests/test-1/results')) {
        return {
          ok: true,
          json: async () => ({
            test: {
              id: 'test-1',
              title: 'Midterm Test',
              status: 'closed',
              returned_at: '2026-03-06T10:00:00.000Z',
            },
            results: [],
            question_results: [
              {
                question_id: 'q1',
                question_type: 'multiple_choice',
                question_text: '2 + 2 = ?',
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
        }
      }

      throw new Error(`Unexpected fetch call: ${url}`)
    })

    const { container } = render(<StudentTestsTab classroom={classroom} />)

    await waitFor(() => {
      expect(screen.getByText('Midterm Test')).toBeInTheDocument()
    })

    fireEvent.click(screen.getByText('Midterm Test'))

    await waitFor(() => {
      expect(screen.getByText('Score')).toBeInTheDocument()
    })
    expect(screen.getByRole('heading', { name: 'Midterm Test Results' })).toBeInTheDocument()
    expect(screen.queryByText('Your response has been submitted.')).not.toBeInTheDocument()
    expect(screen.getByText('Returned')).toBeInTheDocument()
    expect(screen.queryByText('View Results')).not.toBeInTheDocument()

    expect(querySplitContainer(container)).toBeNull()
    expect(screen.getByRole('button', { name: 'Back to tests' })).toBeInTheDocument()
  })

  it('shows Closed, Submitted, and Returned status pills for tests', async () => {
    fetchMock.mockResolvedValueOnce({
      ok: true,
      json: async () => ({
        tests: [
          {
            id: 'test-closed',
            title: 'Closed Test',
            assessment_type: 'test',
            status: 'closed',
            show_results: false,
            position: 0,
            student_status: 'responded',
          },
          {
            id: 'test-submitted',
            title: 'Submitted Test',
            assessment_type: 'test',
            status: 'active',
            show_results: false,
            position: 1,
            student_status: 'responded',
          },
          {
            id: 'test-returned',
            title: 'Returned Test',
            assessment_type: 'test',
            status: 'closed',
            show_results: false,
            position: 2,
            student_status: 'can_view_results',
          },
          {
            id: 'test-individually-closed',
            title: 'Individually Closed Test',
            assessment_type: 'test',
            status: 'active',
            show_results: false,
            position: 3,
            student_status: 'not_started',
            effective_access: 'closed',
          },
          {
            id: 'test-open-after-publish',
            title: 'Opened Published Test',
            assessment_type: 'test',
            status: 'closed',
            show_results: false,
            position: 4,
            student_status: 'not_started',
            effective_access: 'open',
          },
        ],
      }),
    })

    render(<StudentTestsTab classroom={classroom} />)

    await waitFor(() => {
      expect(screen.getByText('Closed Test')).toBeInTheDocument()
      expect(screen.getByText('Submitted Test')).toBeInTheDocument()
      expect(screen.getByText('Returned Test')).toBeInTheDocument()
      expect(screen.getByText('Individually Closed Test')).toBeInTheDocument()
      expect(screen.getByText('Opened Published Test')).toBeInTheDocument()
    })

    const closedCard = screen.getByRole('button', { name: /^Closed Test\b/i })
    const submittedCard = screen.getByRole('button', { name: /Submitted Test/i })
    const returnedCard = screen.getByRole('button', { name: /Returned Test/i })
    const notOpenCard = screen.getByRole('button', { name: /Individually Closed Test/i })
    const openedPublishedCard = screen.getByRole('button', { name: /Opened Published Test/i })

    expect(within(closedCard).getByText('Submitted')).toBeInTheDocument()
    expect(within(closedCard).getByText('Access closed')).toBeInTheDocument()
    expect(closedCard).toBeEnabled()
    expect(within(submittedCard).getByText('Submitted')).toBeInTheDocument()
    expect(within(returnedCard).getByText('Returned')).toBeInTheDocument()
    expect(within(notOpenCard).getByText('Closed')).toBeInTheDocument()
    expect(notOpenCard).toBeDisabled()
    expect(within(openedPublishedCard).getByText('View details')).toBeInTheDocument()
    expect(openedPublishedCard).toBeEnabled()
    expect(screen.queryByText('View Results')).not.toBeInTheDocument()
  })

  it('puts open tests before newest-first history, using the Toronto creation day for undated tests', async () => {
    fetchMock.mockResolvedValueOnce({
      ok: true,
      json: async () => ({
        tests: [
          {
            id: 'test-active-new',
            title: 'Newest Active Test',
            assessment_type: 'test',
            status: 'active',
            show_results: false,
            position: 4,
            test_date: '2025-05-04',
            student_status: 'not_started',
          },
          {
            id: 'test-active-old',
            title: 'Older Active Test',
            assessment_type: 'test',
            status: 'active',
            show_results: false,
            position: 2,
            test_date: null,
            created_at: '2025-05-04T02:00:00Z',
            student_status: 'responded',
          },
          {
            id: 'test-returned-new',
            title: 'Newest Returned Test',
            assessment_type: 'test',
            status: 'closed',
            show_results: false,
            position: 1,
            test_date: '2025-05-05',
            created_at: '2025-01-01T00:00:00Z',
            student_status: 'can_view_results',
          },
        ],
      }),
    })

    render(<StudentTestsTab classroom={classroom} />)

    await waitFor(() => {
      expect(screen.getByText('Newest Active Test')).toBeInTheDocument()
    })

    expect(screen.getAllByRole('heading', { level: 3 }).map((heading) => heading.textContent)).toEqual([
      'Newest Active Test',
      'Newest Returned Test',
      'Older Active Test',
    ])
  })

  it('renders text documents inline in the left doc panel', async () => {
    fetchMock.mockImplementation(async (url: string) => {
      if (url.includes('/api/student/tests?classroom_id=')) {
        return {
          ok: true,
          json: async () => ({
            tests: [{
              id: 'test-1',
              title: 'Midterm Test',
              assessment_type: 'test',
              status: 'active',
              show_results: false,
              position: 0,
              student_status: 'not_started',
            }],
          }),
        }
      }

      if (url.endsWith('/api/student/tests/test-1')) {
        return {
          ok: true,
          json: async () => ({
            test: {
              id: 'test-1',
              title: 'Midterm Test',
              assessment_type: 'test',
              status: 'active',
              show_results: false,
              documents: [
                {
                  id: 'doc-text-1',
                  title: 'Allowed formulas',
                  source: 'text',
                  content: 'distance = rate * time',
                },
              ],
              position: 0,
              student_status: 'not_started',
            },
            student_status: 'not_started',
            questions: [
              {
                id: 'q1',
                test_id: 'test-1',
                question_text: 'Use provided formulas.',
                options: ['A', 'B'],
                question_type: 'multiple_choice',
                points: 1,
                response_max_chars: 5000,
                position: 0,
              },
            ],
            student_responses: {},
            focus_summary: null,
          }),
        }
      }

      if (url.includes('/api/student/tests/test-1/focus-events')) {
        return {
          ok: true,
          json: async () => ({
            success: true,
            focus_summary: {
              away_count: 0,
              away_total_seconds: 0,
              route_exit_attempts: 0,
              window_unmaximize_attempts: 0,
              last_away_started_at: null,
              last_away_ended_at: null,
            },
          }),
        }
      }

      throw new Error(`Unexpected fetch call: ${url}`)
    })

    render(<StudentTestsTab classroom={classroom} />)

    await waitFor(() => {
      expect(screen.getByText('Midterm Test')).toBeInTheDocument()
    })

    fireEvent.click(screen.getByText('Midterm Test'))
    await waitFor(() => {
      expect(screen.getByRole('button', { name: 'Start the Test' })).toBeInTheDocument()
    })
    fireEvent.click(screen.getByRole('button', { name: 'Start the Test' }))
    await waitFor(() => {
      expect(screen.getByText('Start this test?')).toBeInTheDocument()
    })
    fetchMock.mockResolvedValueOnce(jsonResponse({ started: true, attempt: { draft_revision: 41 } }))
    fireEvent.click(screen.getByText('Start test'))

    await waitFor(() => {
      expect(screen.getByRole('button', { name: 'Allowed formulas' })).toBeInTheDocument()
    })

    fireEvent.click(screen.getByRole('button', { name: 'Allowed formulas' }))

    await waitFor(() => {
      expect(screen.getByText('distance = rate * time')).toBeInTheDocument()
    })
    expect(screen.queryByRole('button', { name: 'Open in new tab' })).not.toBeInTheDocument()
  })

  it('refreshes list statuses after submit when returning from detail', async () => {
    let listCallCount = 0
    let detailCallCount = 0

    fetchMock.mockImplementation(async (url: string, options?: RequestInit) => {
      if (url.includes('/api/student/tests?classroom_id=')) {
        listCallCount += 1
        return {
          ok: true,
          json: async () => ({
            tests: [
              {
                id: 'test-1',
                title: 'Midterm Test',
                assessment_type: 'test',
                status: 'active',
                show_results: false,
                position: 0,
                student_status: listCallCount > 1 ? 'responded' : 'not_started',
              },
              {
                id: 'test-2',
                title: 'Final Test',
                assessment_type: 'test',
                status: 'active',
                show_results: false,
                position: 1,
                student_status: 'not_started',
              },
            ],
          }),
        }
      }

      if (url.endsWith('/api/student/tests/test-1')) {
        detailCallCount += 1
        return {
          ok: true,
          json: async () => ({
            test: {
              id: 'test-1',
              title: 'Midterm Test',
              assessment_type: 'test',
              status: 'active',
              show_results: false,
              position: 0,
              student_status: detailCallCount > 1 ? 'responded' : 'not_started',
            },
            student_status: detailCallCount > 1 ? 'responded' : 'not_started',
            questions: [
              {
                id: 'q1',
                test_id: 'test-1',
                question_text: '2 + 2 = ?',
                options: ['3', '4'],
                question_type: 'multiple_choice',
                points: 1,
                response_max_chars: 5000,
                position: 0,
              },
            ],
            student_responses:
              detailCallCount > 1
                ? {
                    q1: {
                      question_type: 'multiple_choice',
                      selected_option: 1,
                    },
                  }
                : {},
            focus_summary: null,
          }),
        }
      }

      if (url.endsWith('/api/student/tests/test-1/attempt') && options?.method === 'PATCH') {
        expect(JSON.parse(String(options.body)).expected_revision).toBe(41)
        return {
          ok: true,
          json: async () => ({ success: true, attempt: { draft_revision: 700 } }),
        }
      }

      if (url.endsWith('/api/student/tests/test-1/respond') && options?.method === 'POST') {
        expect(JSON.parse(String(options.body)).expected_revision).toBe(700)
        return {
          ok: true,
          json: async () => ({ success: true }),
        }
      }

      throw new Error(`Unexpected fetch call: ${url}`)
    })

    render(<StudentTestsTab classroom={classroom} isActive={false} />)

    await waitFor(() => {
      expect(screen.getByText('Final Test')).toBeInTheDocument()
    })

    fireEvent.click(screen.getByText('Midterm Test'))
    await waitFor(() => {
      expect(screen.getByRole('button', { name: 'Start the Test' })).toBeInTheDocument()
    })
    fireEvent.click(screen.getByRole('button', { name: 'Start the Test' }))
    await waitFor(() => {
      expect(screen.getByText('Start this test?')).toBeInTheDocument()
    })
    fetchMock.mockResolvedValueOnce(jsonResponse({ started: true, attempt: { draft_revision: 41 } }))
    fireEvent.click(screen.getByText('Start test'))

    await waitFor(() => {
      expect(screen.getByText('2 + 2 = ?')).toBeInTheDocument()
    })

    fireEvent.click(screen.getByRole('radio', { name: '4' }))
    fireEvent.click(screen.getByRole('button', { name: 'Submit' }))

    await waitFor(() => {
      expect(screen.getByText('Submit your answers?')).toBeInTheDocument()
    })
    const submitDialog = screen.getByRole('dialog', { name: 'Submit your answers?' })
    fireEvent.click(within(submitDialog).getByRole('button', { name: 'Submit' }))

    await waitFor(() => {
      expect(screen.getByText('Submitted successfully — your answers were saved.')).toBeInTheDocument()
    })

    expect(detailCallCount).toBe(1)
    expect(querySplitContainer(document.body)).toBeNull()
    expect(screen.queryByText('Final Test')).not.toBeInTheDocument()

    fireEvent.click(screen.getByRole('button', { name: 'Back to tests' }))

    await waitFor(() => {
      expect(screen.getByText('Final Test')).toBeInTheDocument()
    })
    expect(screen.getByText('Submitted')).toBeInTheDocument()
  })

  it.each([{ ctrlKey: true }, { metaKey: true }])('blocks browser Find only during an active test: %j', async (modifier) => {
    const focusBodies: Array<Record<string, any>> = []
    let fullscreenElement: Element | null = null

    Object.defineProperty(document, 'fullscreenElement', {
      configurable: true,
      get: () => fullscreenElement,
    })
    Object.defineProperty(document.documentElement, 'requestFullscreen', {
      configurable: true,
      value: vi.fn().mockImplementation(async () => {
        fullscreenElement = document.documentElement
      }),
    })

    fetchMock.mockImplementation(async (url: string, options?: RequestInit) => {
      if (url.includes('/api/student/tests?classroom_id=')) {
        return {
          ok: true,
          json: async () => ({
            tests: [{
              id: 'test-1',
              title: 'Midterm Test',
              assessment_type: 'test',
              status: 'active',
              show_results: false,
              position: 0,
              student_status: 'not_started',
            }],
          }),
        }
      }

      if (url.endsWith('/api/student/tests/test-1')) {
        return {
          ok: true,
          json: async () => ({
            test: {
              id: 'test-1',
              title: 'Midterm Test',
              assessment_type: 'test',
              status: 'active',
              show_results: false,
              position: 0,
              student_status: 'not_started',
            },
            student_status: 'not_started',
            questions: [
              {
                id: 'q1',
                test_id: 'test-1',
                question_text: '2 + 2 = ?',
                options: ['3', '4'],
                question_type: 'multiple_choice',
                points: 1,
                response_max_chars: 5000,
                position: 0,
              },
            ],
            student_responses: {},
            focus_summary: null,
          }),
        }
      }

      if (url.includes('/api/student/tests/test-1/focus-events')) {
        const parsedBody = JSON.parse(String(options?.body || '{}')) as Record<string, any>
        focusBodies.push(parsedBody)
        return {
          ok: true,
          json: async () => ({
            success: true,
            focus_summary: makeFocusSummary(),
          }),
        }
      }

      throw new Error(`Unexpected fetch call: ${url}`)
    })

    const { unmount } = render(<StudentTestsTab classroom={classroom} />)

    await waitFor(() => {
      expect(screen.getByText('Midterm Test')).toBeInTheDocument()
    })

    const findShortcut = () => new KeyboardEvent('keydown', { key: 'f', ...modifier, bubbles: true, cancelable: true })
    expect(window.dispatchEvent(findShortcut())).toBe(true)

    fireEvent.click(screen.getByText('Midterm Test'))
    await waitFor(() => {
      expect(screen.getByRole('button', { name: 'Start the Test' })).toBeInTheDocument()
    })
    fireEvent.click(screen.getByRole('button', { name: 'Start the Test' }))
    await waitFor(() => {
      expect(screen.getByText('Start this test?')).toBeInTheDocument()
    })
    fetchMock.mockResolvedValueOnce(jsonResponse({ started: true, attempt: { draft_revision: 41 } }))
    fireEvent.click(screen.getByText('Start test'))

    await waitFor(() => {
      expect(screen.getByText('2 + 2 = ?')).toBeInTheDocument()
      expect(fullscreenElement).toBe(document.documentElement)
    })

    vi.useFakeTimers()
    expect(window.dispatchEvent(findShortcut())).toBe(false)
    const reference = document.createElement('iframe')
    document.body.append(reference)
    reference.dispatchEvent(new Event('load'))
    expect(reference.contentWindow!.dispatchEvent(findShortcut())).toBe(false)
    expect(window.dispatchEvent(new KeyboardEvent('keydown', {
      key: 'F', ...modifier, bubbles: true, cancelable: true,
    }))).toBe(false)
    expect(window.dispatchEvent(new KeyboardEvent('keydown', {
      key: 'f', bubbles: true, cancelable: true,
    }))).toBe(true)
    expect(window.dispatchEvent(new KeyboardEvent('keydown', {
      key: 'f', ...modifier, shiftKey: true, bubbles: true, cancelable: true,
    }))).toBe(true)

    await act(async () => {
      vi.advanceTimersByTime(800)
    })
    expect(focusBodies).toEqual([])

    // A selected-text context menu (including Chrome translation) grants no exemption.
    const question = screen.getByText('2 + 2 = ?')
    const selection = document.getSelection()!
    const range = document.createRange()
    range.selectNodeContents(question)
    selection.removeAllRanges()
    selection.addRange(range)
    fireEvent.contextMenu(question)
    fireEvent(window, new Event('blur'))
    await act(async () => {
      vi.advanceTimersByTime(800)
    })
    expect(focusBodies).toEqual(expect.arrayContaining([
      expect.objectContaining({ event_type: 'away_start' }),
    ]))
    await act(async () => { fireEvent(window, new Event('focus')) })
    expect(focusBodies.map(body => body.event_type)).toEqual(['away_start', 'away_end'])
    expect(focusBodies[1].incident_id).toBe(focusBodies[0].incident_id)
    expect(focusBodies[1].metadata.duration_ms).toBe(800)
    expect(focusBodies.some(body => body.metadata?.source === 'browser_interaction')).toBe(false)
    selection.removeAllRanges()

    unmount()
    expect(window.dispatchEvent(findShortcut())).toBe(true)
    expect(reference.contentWindow!.dispatchEvent(findShortcut())).toBe(true)
    reference.remove()
  })

  it('ignores transient noise but captures sustained blur when its timer is throttled', async () => {
    const focusBodies: Array<Record<string, any>> = []
    const firstFocusResponse = createDeferred<void>()
    let fullscreenElement: Element | null = null

    Object.defineProperty(document, 'fullscreenElement', {
      configurable: true,
      get: () => fullscreenElement,
    })
    Object.defineProperty(document.documentElement, 'requestFullscreen', {
      configurable: true,
      value: vi.fn().mockImplementation(async () => {
        fullscreenElement = document.documentElement
      }),
    })

    fetchMock.mockImplementation(async (url: string, options?: RequestInit) => {
      if (url.includes('/api/student/tests?classroom_id=')) {
        return {
          ok: true,
          json: async () => ({
            tests: [{
              id: 'test-1',
              title: 'Midterm Test',
              assessment_type: 'test',
              status: 'active',
              show_results: false,
              position: 0,
              student_status: 'not_started',
            }],
          }),
        }
      }

      if (url.endsWith('/api/student/tests/test-1')) {
        return {
          ok: true,
          json: async () => ({
            test: {
              id: 'test-1',
              title: 'Midterm Test',
              assessment_type: 'test',
              status: 'active',
              show_results: false,
              position: 0,
              student_status: 'not_started',
            },
            student_status: 'not_started',
            questions: [
              {
                id: 'q1',
                test_id: 'test-1',
                question_text: '2 + 2 = ?',
                options: ['3', '4'],
                question_type: 'multiple_choice',
                points: 1,
                response_max_chars: 5000,
                position: 0,
              },
            ],
            student_responses: {},
            focus_summary: null,
          }),
        }
      }

      if (url.includes('/api/student/tests/test-1/focus-events')) {
        const parsedBody = JSON.parse(String(options?.body || '{}')) as Record<string, any>
        focusBodies.push(parsedBody)
        const awayStarts = focusBodies.filter((body) => body.event_type === 'away_start').length
        const awayEnds = focusBodies.filter((body) => body.event_type === 'away_end').length
        const windowAttempts = focusBodies.filter(
          (body) => body.event_type === 'window_unmaximize_attempt'
        ).length
        const routeAttempts = focusBodies.filter(
          (body) => body.event_type === 'route_exit_attempt'
        ).length
        const focusSummaryAtRequest = makeFocusSummary({
          exit_count: Math.max(awayStarts, windowAttempts + routeAttempts),
          away_count: awayStarts,
          away_total_seconds: awayEnds > 0 ? 1 : 0,
          route_exit_attempts: routeAttempts,
          window_unmaximize_attempts: windowAttempts,
          last_away_ended_at: awayEnds > 0 ? '2026-02-24T12:00:01.000Z' : null,
        })
        if (parsedBody.event_type === 'away_start') {
          await firstFocusResponse.promise
        }
        return {
          ok: true,
          json: async () => ({
            success: true,
            focus_summary: focusSummaryAtRequest,
          }),
        }
      }

      throw new Error(`Unexpected fetch call: ${url}`)
    })

    render(<StudentTestsTab classroom={classroom} />)

    await waitFor(() => {
      expect(screen.getByText('Midterm Test')).toBeInTheDocument()
    })

    fireEvent.click(screen.getByText('Midterm Test'))
    await waitFor(() => {
      expect(screen.getByRole('button', { name: 'Start the Test' })).toBeInTheDocument()
    })
    fireEvent.click(screen.getByRole('button', { name: 'Start the Test' }))
    await waitFor(() => {
      expect(screen.getByText('Start this test?')).toBeInTheDocument()
    })
    fetchMock.mockResolvedValueOnce(jsonResponse({ started: true, attempt: { draft_revision: 41 } }))
    fireEvent.click(screen.getByText('Start test'))

    await waitFor(() => {
      expect(screen.getByText('2 + 2 = ?')).toBeInTheDocument()
    })

    fireEvent(window, new Event('blur'))
    fullscreenElement = null
    fireEvent(document, new Event('fullscreenchange'))
    fireEvent(window, new Event('resize'))
    fireEvent(window, new Event('focus'))

    await new Promise((resolve) => setTimeout(resolve, 800))

    expect(focusBodies.filter((body) => body.event_type === 'away_start')).toHaveLength(0)
    expect(focusBodies.filter((body) => body.event_type === 'window_unmaximize_attempt')).toHaveLength(0)
    expect(focusBodies.filter((body) => body.event_type === 'away_end')).toHaveLength(0)

    vi.useFakeTimers()
    const blurredAtMs = Date.now()
    fireEvent(window, new Event('blur'))
    vi.setSystemTime(blurredAtMs + 1_000)
    fireEvent(window, new Event('focus'))

    await act(async () => {
      await Promise.resolve()
    })

    expect(focusBodies.map((body) => body.event_type)).toEqual(['away_start'])
    await act(async () => {
      vi.advanceTimersByTime(5_000)
      await Promise.resolve()
      await Promise.resolve()
      await Promise.resolve()
    })

    expect(focusBodies.map((body) => body.event_type)).toEqual(['away_start', 'away_end'])
    expect(focusBodies[0].incident_id).toMatch(/^incident_/)
    expect(focusBodies[1].incident_id).toBe(focusBodies[0].incident_id)
    expect(focusBodies[1].metadata?.duration_ms).toBe(1_000)
    expect(screen.getByLabelText(/Exits 1\./)).toBeInTheDocument()
    expect(screen.getByLabelText('Away time 1s.')).toBeInTheDocument()

    firstFocusResponse.resolve(undefined)
    await act(async () => {
      await firstFocusResponse.promise
      await Promise.resolve()
      await Promise.resolve()
    })
    expect(screen.getByLabelText(/Exits 1\./)).toBeInTheDocument()
    expect(screen.getByLabelText('Away time 1s.')).toBeInTheDocument()
  })

  it('tracks swipe-away visibility changes as one exit', async () => {
    const focusBodies: Array<Record<string, any>> = []
    let visibilityState: DocumentVisibilityState = 'visible'

    Object.defineProperty(document, 'visibilityState', {
      configurable: true,
      get: () => visibilityState,
    })

    fetchMock.mockImplementation(async (url: string, options?: RequestInit) => {
      if (url.includes('/api/student/tests?classroom_id=')) {
        return {
          ok: true,
          json: async () => ({
            tests: [{
              id: 'test-1',
              title: 'Midterm Test',
              assessment_type: 'test',
              status: 'active',
              show_results: false,
              position: 0,
              student_status: 'not_started',
            }],
          }),
        }
      }

      if (url.endsWith('/api/student/tests/test-1')) {
        return {
          ok: true,
          json: async () => ({
            test: {
              id: 'test-1',
              title: 'Midterm Test',
              assessment_type: 'test',
              status: 'active',
              show_results: false,
              position: 0,
              student_status: 'not_started',
            },
            student_status: 'not_started',
            questions: [
              {
                id: 'q1',
                test_id: 'test-1',
                question_text: '2 + 2 = ?',
                options: ['3', '4'],
                question_type: 'multiple_choice',
                points: 1,
                response_max_chars: 5000,
                position: 0,
              },
            ],
            student_responses: {},
            focus_summary: null,
          }),
        }
      }

      if (url.includes('/api/student/tests/test-1/focus-events')) {
        const parsedBody = JSON.parse(String(options?.body || '{}')) as Record<string, any>
        focusBodies.push(parsedBody)
        return {
          ok: true,
          json: async () => ({
            success: true,
            focus_summary: makeFocusSummary({
              exit_count: focusBodies.some((body) => body.event_type === 'away_start') ? 1 : 0,
              away_count: focusBodies.filter((body) => body.event_type === 'away_start').length,
            }),
          }),
        }
      }

      throw new Error(`Unexpected fetch call: ${url}`)
    })

    render(<StudentTestsTab classroom={classroom} />)

    await waitFor(() => {
      expect(screen.getByText('Midterm Test')).toBeInTheDocument()
    })

    fireEvent.click(screen.getByText('Midterm Test'))
    await waitFor(() => {
      expect(screen.getByRole('button', { name: 'Start the Test' })).toBeInTheDocument()
    })
    fireEvent.click(screen.getByRole('button', { name: 'Start the Test' }))
    await waitFor(() => {
      expect(screen.getByText('Start this test?')).toBeInTheDocument()
    })
    fetchMock.mockResolvedValueOnce(jsonResponse({ started: true, attempt: { draft_revision: 41 } }))
    fireEvent.click(screen.getByText('Start test'))

    await waitFor(() => {
      expect(screen.getByText('2 + 2 = ?')).toBeInTheDocument()
    })

    visibilityState = 'hidden'
    fireEvent(document, new Event('visibilitychange'))
    visibilityState = 'visible'
    fireEvent(document, new Event('visibilitychange'))

    await waitFor(() => {
      expect(focusBodies.filter((body) => body.event_type === 'away_start')).toHaveLength(1)
      expect(focusBodies.filter((body) => body.event_type === 'away_end')).toHaveLength(1)
      expect(focusBodies.filter((body) => body.event_type === 'window_unmaximize_attempt')).toHaveLength(0)
    })
    const [awayStart, awayEnd] = focusBodies
    expect(awayStart.incident_id).toMatch(/^incident_/)
    expect(awayEnd.incident_id).toBe(awayStart.incident_id)
    expect(awayStart.client_event_id).not.toBe(awayEnd.client_event_id)
    expect(awayStart.client_occurred_at).toEqual(expect.any(String))
    expect(awayEnd.metadata?.duration_ms).toEqual(expect.any(Number))
  })

  it('dispatches teardown telemetry immediately while ordered telemetry is still pending', async () => {
    const focusBodies: Array<Record<string, any>> = []
    const firstFocusResponse = createDeferred<void>()
    let visibilityState: DocumentVisibilityState = 'visible'

    Object.defineProperty(document, 'visibilityState', {
      configurable: true,
      get: () => visibilityState,
    })

    fetchMock.mockImplementation(async (url: string, options?: RequestInit) => {
      if (url.includes('/api/student/tests?classroom_id=')) {
        return {
          ok: true,
          json: async () => ({
            tests: [{
              id: 'test-1',
              title: 'Midterm Test',
              assessment_type: 'test',
              status: 'active',
              show_results: false,
              position: 0,
              student_status: 'not_started',
            }],
          }),
        }
      }

      if (url.endsWith('/api/student/tests/test-1')) {
        return {
          ok: true,
          json: async () => ({
            test: {
              id: 'test-1',
              title: 'Midterm Test',
              assessment_type: 'test',
              status: 'active',
              show_results: false,
              position: 0,
              student_status: 'not_started',
            },
            student_status: 'not_started',
            questions: [
              {
                id: 'q1',
                test_id: 'test-1',
                question_text: '2 + 2 = ?',
                options: ['3', '4'],
                question_type: 'multiple_choice',
                points: 1,
                response_max_chars: 5000,
                position: 0,
              },
            ],
            student_responses: {},
            focus_summary: null,
          }),
        }
      }

      if (url.includes('/api/student/tests/test-1/focus-events')) {
        const parsedBody = JSON.parse(String(options?.body || '{}')) as Record<string, any>
        focusBodies.push(parsedBody)
        if (parsedBody.event_type === 'away_start') {
          await firstFocusResponse.promise
        }
        const routeExitAttempts = focusBodies.filter(
          (body) => body.event_type === 'route_exit_attempt'
        ).length
        return {
          ok: true,
          json: async () => ({
            success: true,
            focus_summary: makeFocusSummary({
              exit_count: routeExitAttempts > 0 ? 1 : 0,
              route_exit_attempts: routeExitAttempts,
            }),
          }),
        }
      }

      throw new Error(`Unexpected fetch call: ${url}`)
    })

    const { unmount } = render(<StudentTestsTab classroom={classroom} />)

    await waitFor(() => {
      expect(screen.getByText('Midterm Test')).toBeInTheDocument()
    })

    fireEvent.click(screen.getByText('Midterm Test'))
    await waitFor(() => {
      expect(screen.getByRole('button', { name: 'Start the Test' })).toBeInTheDocument()
    })
    fireEvent.click(screen.getByRole('button', { name: 'Start the Test' }))
    await waitFor(() => {
      expect(screen.getByText('Start this test?')).toBeInTheDocument()
    })
    fetchMock.mockResolvedValueOnce(jsonResponse({ started: true, attempt: { draft_revision: 41 } }))
    fireEvent.click(screen.getByText('Start test'))

    await waitFor(() => {
      expect(screen.getByText('2 + 2 = ?')).toBeInTheDocument()
    })

    visibilityState = 'hidden'
    fireEvent(document, new Event('visibilitychange'))
    await waitFor(() => {
      expect(focusBodies.map((body) => body.event_type)).toEqual(['away_start'])
    })

    window.dispatchEvent(
      new CustomEvent(STUDENT_TEST_ROUTE_EXIT_ATTEMPT_EVENT, {
        detail: { classroomId: classroom.id, source: 'in_app_navigation' },
      })
    )
    fireEvent(window, new Event('pagehide'))
    unmount()

    await waitFor(() => {
      const routeExits = focusBodies.filter((body) => body.event_type === 'route_exit_attempt')
      expect(routeExits).toHaveLength(2)
      expect(routeExits.map((body) => body.metadata?.source)).toEqual([
        'pagehide',
        'component_unmount',
      ])
      expect(focusBodies.filter((body) => body.event_type === 'away_end')).toHaveLength(1)
    })

    visibilityState = 'visible'
    firstFocusResponse.resolve(undefined)
    await waitFor(() => {
      const routeExits = focusBodies.filter((body) => body.event_type === 'route_exit_attempt')
      expect(routeExits).toHaveLength(3)
      expect(routeExits.map((body) => body.metadata?.source)).toEqual(expect.arrayContaining([
        'in_app_navigation',
        'pagehide',
        'component_unmount',
      ]))
    })
  })

  it('logs real route and page exits after the docs suppression window elapses', async () => {
    const focusBodies: Array<Record<string, any>> = []

    fetchMock.mockImplementation(async (url: string, options?: RequestInit) => {
      if (url.includes('/api/student/tests?classroom_id=')) {
        return {
          ok: true,
          json: async () => ({
            tests: [{
              id: 'test-1',
              title: 'Midterm Test',
              assessment_type: 'test',
              status: 'active',
              show_results: false,
              position: 0,
              student_status: 'not_started',
            }],
          }),
        }
      }

      if (url.endsWith('/api/student/tests/test-1')) {
        return {
          ok: true,
          json: async () => ({
            test: {
              id: 'test-1',
              title: 'Midterm Test',
              assessment_type: 'test',
              status: 'active',
              show_results: false,
              documents: [
                {
                  id: 'doc-1',
                  title: 'Node.js API',
                  url: 'https://nodejs.org/api/fs.html',
                  source: 'link',
                  snapshot_path: 'link-docs/teacher-1/test-1/doc-1/snapshot',
                  snapshot_content_type: 'text/html',
                  synced_at: '2026-04-02T12:00:00.000Z',
                },
              ],
              position: 0,
              student_status: 'not_started',
            },
            student_status: 'not_started',
            questions: [
              {
                id: 'q1',
                test_id: 'test-1',
                question_text: 'Use documentation for this question.',
                options: ['A', 'B'],
                question_type: 'multiple_choice',
                points: 1,
                response_max_chars: 5000,
                position: 0,
              },
            ],
            student_responses: {},
            focus_summary: null,
          }),
        }
      }

      if (url.includes('/api/student/tests/test-1/focus-events')) {
        const parsedBody = JSON.parse(String(options?.body || '{}')) as Record<string, any>
        focusBodies.push(parsedBody)
        const routeExitAttempts = focusBodies.filter(
          (body) => body.event_type === 'route_exit_attempt'
        ).length
        return {
          ok: true,
          json: async () => ({
            success: true,
            focus_summary: makeFocusSummary({
              exit_count: routeExitAttempts > 0 ? 1 : 0,
              route_exit_attempts: routeExitAttempts,
            }),
          }),
        }
      }

      throw new Error(`Unexpected fetch call: ${url}`)
    })

    render(<StudentTestsTab classroom={classroom} />)

    await waitFor(() => {
      expect(screen.getByText('Midterm Test')).toBeInTheDocument()
    })

    fireEvent.click(screen.getByText('Midterm Test'))
    await waitFor(() => {
      expect(screen.getByRole('button', { name: 'Start the Test' })).toBeInTheDocument()
    })
    fireEvent.click(screen.getByRole('button', { name: 'Start the Test' }))
    await waitFor(() => {
      expect(screen.getByText('Start this test?')).toBeInTheDocument()
    })
    fetchMock.mockResolvedValueOnce(jsonResponse({ started: true, attempt: { draft_revision: 41 } }))
    fireEvent.click(screen.getByText('Start test'))

    await waitFor(() => {
      expect(screen.getByRole('button', { name: 'Node.js API' })).toBeInTheDocument()
    })

    fireEvent.click(screen.getByRole('button', { name: 'Node.js API' }))

    await waitFor(() => {
      expect(screen.getByRole('button', { name: 'Back to documents list' })).toBeInTheDocument()
    })

    const iframe = document.querySelector('iframe[title="Node.js API"]')
    expect(iframe).toBeInTheDocument()
    fireEvent.pointerEnter(iframe!)
    await new Promise((resolve) => setTimeout(resolve, 1250))

    window.dispatchEvent(
      new CustomEvent(STUDENT_TEST_ROUTE_EXIT_ATTEMPT_EVENT, {
        detail: { classroomId: classroom.id, source: 'in_app_navigation' },
      })
    )
    fireEvent(window, new Event('pagehide'))

    await waitFor(() => {
      expect(focusBodies.filter((body) => body.event_type === 'route_exit_attempt')).toHaveLength(2)
    })
  })

  it('keeps the question visible on transient fullscreen loss when the window still looks maximized', async () => {
    const focusBodies: Array<Record<string, any>> = []
    let fullscreenElement: Element | null = null

    Object.defineProperty(document, 'fullscreenElement', {
      configurable: true,
      get: () => fullscreenElement,
    })
    Object.defineProperty(document.documentElement, 'requestFullscreen', {
      configurable: true,
      value: vi.fn().mockImplementation(async () => {
        fullscreenElement = document.documentElement
        document.dispatchEvent(new Event('fullscreenchange'))
      }),
    })

    fetchMock.mockImplementation(async (url: string, options?: RequestInit) => {
      if (url.includes('/api/student/tests?classroom_id=')) {
        return {
          ok: true,
          json: async () => ({
            tests: [{
              id: 'test-1',
              title: 'Midterm Test',
              assessment_type: 'test',
              status: 'active',
              show_results: false,
              position: 0,
              student_status: 'not_started',
            }],
          }),
        }
      }

      if (url.endsWith('/api/student/tests/test-1')) {
        return {
          ok: true,
          json: async () => ({
            test: {
              id: 'test-1',
              title: 'Midterm Test',
              assessment_type: 'test',
              status: 'active',
              show_results: false,
              position: 0,
              student_status: 'not_started',
            },
            student_status: 'not_started',
            questions: [
              {
                id: 'q1',
                test_id: 'test-1',
                question_text: '2 + 2 = ?',
                options: ['3', '4'],
                question_type: 'multiple_choice',
                points: 1,
                response_max_chars: 5000,
                position: 0,
              },
            ],
            student_responses: {},
            focus_summary: null,
          }),
        }
      }

      if (url.includes('/api/student/tests/test-1/focus-events')) {
        const parsedBody = JSON.parse(String(options?.body || '{}')) as Record<string, any>
        focusBodies.push(parsedBody)
        return {
          ok: true,
          json: async () => ({
            success: true,
            focus_summary: makeFocusSummary(),
          }),
        }
      }

      throw new Error(`Unexpected fetch call: ${url}`)
    })

    render(<StudentTestsTab classroom={classroom} />)

    await waitFor(() => {
      expect(screen.getByText('Midterm Test')).toBeInTheDocument()
    })

    fireEvent.click(screen.getByText('Midterm Test'))
    await waitFor(() => {
      expect(screen.getByRole('button', { name: 'Start the Test' })).toBeInTheDocument()
    })
    fireEvent.click(screen.getByRole('button', { name: 'Start the Test' }))
    await waitFor(() => {
      expect(screen.getByText('Start this test?')).toBeInTheDocument()
    })
    fetchMock.mockResolvedValueOnce(jsonResponse({ started: true, attempt: { draft_revision: 41 } }))
    fireEvent.click(screen.getByText('Start test'))

    await waitFor(() => {
      expect(screen.getByText('2 + 2 = ?')).toBeInTheDocument()
      expect(fullscreenElement).toBe(document.documentElement)
    })

    vi.useFakeTimers()
    fullscreenElement = null
    fireEvent(document, new Event('fullscreenchange'))

    await act(async () => {
      vi.advanceTimersByTime(800)
    })

    expect(screen.getByText('2 + 2 = ?')).toBeInTheDocument()
    expect(screen.queryByTestId('exam-content-obscurer')).not.toBeInTheDocument()
    expect(focusBodies.filter((body) => body.event_type === 'window_unmaximize_attempt')).toHaveLength(0)
  })

  it('locks after sustained fullscreen loss when the window remains non-compliant', async () => {
    const focusBodies: Array<Record<string, any>> = []
    let fullscreenElement: Element | null = null

    Object.defineProperty(document, 'fullscreenElement', {
      configurable: true,
      get: () => fullscreenElement,
    })
    Object.defineProperty(document.documentElement, 'requestFullscreen', {
      configurable: true,
      value: vi.fn().mockImplementation(async () => {
        fullscreenElement = document.documentElement
        document.dispatchEvent(new Event('fullscreenchange'))
      }),
    })

    fetchMock.mockImplementation(async (url: string, options?: RequestInit) => {
      if (url.includes('/api/student/tests?classroom_id=')) {
        return {
          ok: true,
          json: async () => ({
            tests: [{
              id: 'test-1',
              title: 'Midterm Test',
              assessment_type: 'test',
              status: 'active',
              show_results: false,
              position: 0,
              student_status: 'not_started',
            }],
          }),
        }
      }

      if (url.endsWith('/api/student/tests/test-1')) {
        return {
          ok: true,
          json: async () => ({
            test: {
              id: 'test-1',
              title: 'Midterm Test',
              assessment_type: 'test',
              status: 'active',
              show_results: false,
              position: 0,
              student_status: 'not_started',
            },
            student_status: 'not_started',
            questions: [
              {
                id: 'q1',
                test_id: 'test-1',
                question_text: '2 + 2 = ?',
                options: ['3', '4'],
                question_type: 'multiple_choice',
                points: 1,
                response_max_chars: 5000,
                position: 0,
              },
            ],
            student_responses: {},
            focus_summary: null,
          }),
        }
      }

      if (url.includes('/api/student/tests/test-1/focus-events')) {
        const parsedBody = JSON.parse(String(options?.body || '{}')) as Record<string, any>
        focusBodies.push(parsedBody)
        return {
          ok: true,
          json: async () => ({
            success: true,
            focus_summary: makeFocusSummary({
              window_unmaximize_attempts: focusBodies.filter(
                (body) => body.event_type === 'window_unmaximize_attempt'
              ).length,
            }),
          }),
        }
      }

      throw new Error(`Unexpected fetch call: ${url}`)
    })

    render(<StudentTestsTab classroom={classroom} />)

    await waitFor(() => {
      expect(screen.getByText('Midterm Test')).toBeInTheDocument()
    })

    fireEvent.click(screen.getByText('Midterm Test'))
    await waitFor(() => {
      expect(screen.getByRole('button', { name: 'Start the Test' })).toBeInTheDocument()
    })
    fireEvent.click(screen.getByRole('button', { name: 'Start the Test' }))
    await waitFor(() => {
      expect(screen.getByText('Start this test?')).toBeInTheDocument()
    })
    fetchMock.mockResolvedValueOnce(jsonResponse({ started: true, attempt: { draft_revision: 41 } }))
    fireEvent.click(screen.getByText('Start test'))

    await waitFor(() => {
      expect(screen.getByText('2 + 2 = ?')).toBeInTheDocument()
      expect(fullscreenElement).toBe(document.documentElement)
    })

    vi.useFakeTimers()
    fullscreenElement = null
    Object.defineProperty(window, 'innerWidth', {
      configurable: true,
      writable: true,
      value: 900,
    })
    Object.defineProperty(window, 'innerHeight', {
      configurable: true,
      writable: true,
      value: 700,
    })
    Object.defineProperty(window.screen, 'availWidth', {
      configurable: true,
      value: 1400,
    })
    Object.defineProperty(window.screen, 'availHeight', {
      configurable: true,
      value: 900,
    })
    fireEvent(document, new Event('fullscreenchange'))

    await act(async () => {
      vi.advanceTimersByTime(800)
    })

    expect(screen.getByTestId('exam-content-obscurer')).toBeInTheDocument()
    expect(screen.getByText('2 + 2 = ?')).not.toBeVisible()
    expect(
      focusBodies.some(
        (body) =>
          body.event_type === 'window_unmaximize_attempt' &&
          body.metadata?.source === 'fullscreen_exit'
      )
    ).toBe(true)
  })

  it('cancels the pending lock when compliance returns before the grace window expires', async () => {
    const focusBodies: Array<Record<string, any>> = []
    let fullscreenElement: Element | null = null

    Object.defineProperty(document, 'fullscreenElement', {
      configurable: true,
      get: () => fullscreenElement,
    })
    Object.defineProperty(document.documentElement, 'requestFullscreen', {
      configurable: true,
      value: vi.fn().mockImplementation(async () => {
        fullscreenElement = document.documentElement
        document.dispatchEvent(new Event('fullscreenchange'))
      }),
    })

    fetchMock.mockImplementation(async (url: string, options?: RequestInit) => {
      if (url.includes('/api/student/tests?classroom_id=')) {
        return {
          ok: true,
          json: async () => ({
            tests: [{
              id: 'test-1',
              title: 'Midterm Test',
              assessment_type: 'test',
              status: 'active',
              show_results: false,
              position: 0,
              student_status: 'not_started',
            }],
          }),
        }
      }

      if (url.endsWith('/api/student/tests/test-1')) {
        return {
          ok: true,
          json: async () => ({
            test: {
              id: 'test-1',
              title: 'Midterm Test',
              assessment_type: 'test',
              status: 'active',
              show_results: false,
              position: 0,
              student_status: 'not_started',
            },
            student_status: 'not_started',
            questions: [
              {
                id: 'q1',
                test_id: 'test-1',
                question_text: '2 + 2 = ?',
                options: ['3', '4'],
                question_type: 'multiple_choice',
                points: 1,
                response_max_chars: 5000,
                position: 0,
              },
            ],
            student_responses: {},
            focus_summary: null,
          }),
        }
      }

      if (url.includes('/api/student/tests/test-1/focus-events')) {
        const parsedBody = JSON.parse(String(options?.body || '{}')) as Record<string, any>
        focusBodies.push(parsedBody)
        return {
          ok: true,
          json: async () => ({
            success: true,
            focus_summary: makeFocusSummary(),
          }),
        }
      }

      throw new Error(`Unexpected fetch call: ${url}`)
    })

    render(<StudentTestsTab classroom={classroom} />)

    await waitFor(() => {
      expect(screen.getByText('Midterm Test')).toBeInTheDocument()
    })

    fireEvent.click(screen.getByText('Midterm Test'))
    await waitFor(() => {
      expect(screen.getByRole('button', { name: 'Start the Test' })).toBeInTheDocument()
    })
    fireEvent.click(screen.getByRole('button', { name: 'Start the Test' }))
    await waitFor(() => {
      expect(screen.getByText('Start this test?')).toBeInTheDocument()
    })
    fetchMock.mockResolvedValueOnce(jsonResponse({ started: true, attempt: { draft_revision: 41 } }))
    fireEvent.click(screen.getByText('Start test'))

    await waitFor(() => {
      expect(screen.getByText('2 + 2 = ?')).toBeInTheDocument()
      expect(fullscreenElement).toBe(document.documentElement)
    })

    vi.useFakeTimers()
    fullscreenElement = null
    Object.defineProperty(window, 'innerWidth', {
      configurable: true,
      writable: true,
      value: 900,
    })
    Object.defineProperty(window, 'innerHeight', {
      configurable: true,
      writable: true,
      value: 700,
    })
    Object.defineProperty(window.screen, 'availWidth', {
      configurable: true,
      value: 1400,
    })
    Object.defineProperty(window.screen, 'availHeight', {
      configurable: true,
      value: 900,
    })
    fireEvent(document, new Event('fullscreenchange'))

    await act(async () => {
      vi.advanceTimersByTime(200)
    })

    Object.defineProperty(window, 'innerWidth', {
      configurable: true,
      writable: true,
      value: 1024,
    })
    Object.defineProperty(window, 'innerHeight', {
      configurable: true,
      writable: true,
      value: 768,
    })
    Object.defineProperty(window.screen, 'availWidth', {
      configurable: true,
      value: 1024,
    })
    Object.defineProperty(window.screen, 'availHeight', {
      configurable: true,
      value: 768,
    })
    fireEvent(window, new Event('resize'))

    await act(async () => {
      vi.advanceTimersByTime(300)
    })

    expect(screen.getByText('2 + 2 = ?')).toBeInTheDocument()
    expect(screen.queryByTestId('exam-content-obscurer')).not.toBeInTheDocument()
    expect(focusBodies.filter((body) => body.event_type === 'window_unmaximize_attempt')).toHaveLength(0)
  })

  it('locks after the grace window when exam mode window is reduced', async () => {
    const focusBodies: Array<Record<string, any>> = []
    let fullscreenElement: Element | null = null

    Object.defineProperty(document, 'fullscreenElement', {
      configurable: true,
      get: () => fullscreenElement,
    })
    Object.defineProperty(document.documentElement, 'requestFullscreen', {
      configurable: true,
      value: vi.fn().mockImplementation(async () => {
        fullscreenElement = document.documentElement
        document.dispatchEvent(new Event('fullscreenchange'))
      }),
    })

    fetchMock.mockImplementation(async (url: string, options?: RequestInit) => {
      if (url.includes('/api/student/tests?classroom_id=')) {
        return {
          ok: true,
          json: async () => ({
            tests: [{
              id: 'test-1',
              title: 'Midterm Test',
              assessment_type: 'test',
              status: 'active',
              show_results: false,
              position: 0,
              student_status: 'not_started',
            }],
          }),
        }
      }

      if (url.endsWith('/api/student/tests/test-1')) {
        return {
          ok: true,
          json: async () => ({
            test: {
              id: 'test-1',
              title: 'Midterm Test',
              assessment_type: 'test',
              status: 'active',
              show_results: false,
              position: 0,
              student_status: 'not_started',
            },
            student_status: 'not_started',
            questions: [
              {
                id: 'q1',
                test_id: 'test-1',
                question_text: '2 + 2 = ?',
                options: ['3', '4'],
                question_type: 'multiple_choice',
                points: 1,
                response_max_chars: 5000,
                position: 0,
              },
            ],
            student_responses: {},
            focus_summary: null,
          }),
        }
      }

      if (url.includes('/api/student/tests/test-1/focus-events')) {
        const parsedBody = JSON.parse(String(options?.body || '{}')) as Record<string, any>
        focusBodies.push(parsedBody)
        return {
          ok: true,
          json: async () => ({
            success: true,
            focus_summary: {
              away_count: 0,
              away_total_seconds: 0,
              route_exit_attempts: 0,
              window_unmaximize_attempts: focusBodies.filter(
                (body) => body.event_type === 'window_unmaximize_attempt'
              ).length,
              last_away_started_at: null,
              last_away_ended_at: null,
            },
          }),
        }
      }

      throw new Error(`Unexpected fetch call: ${url}`)
    })

    render(<StudentTestsTab classroom={classroom} />)

    await waitFor(() => {
      expect(screen.getByText('Midterm Test')).toBeInTheDocument()
    })

    fireEvent.click(screen.getByText('Midterm Test'))
    await waitFor(() => {
      expect(screen.getByRole('button', { name: 'Start the Test' })).toBeInTheDocument()
    })
    fireEvent.click(screen.getByRole('button', { name: 'Start the Test' }))
    await waitFor(() => {
      expect(screen.getByText('Start this test?')).toBeInTheDocument()
    })
    fetchMock.mockResolvedValueOnce(jsonResponse({ started: true, attempt: { draft_revision: 41 } }))
    fireEvent.click(screen.getByText('Start test'))

    await waitFor(() => {
      expect(screen.getByText('2 + 2 = ?')).toBeInTheDocument()
      expect(fullscreenElement).toBe(document.documentElement)
    })

    vi.useFakeTimers()
    fullscreenElement = null
    Object.defineProperty(window, 'innerWidth', {
      configurable: true,
      writable: true,
      value: 900,
    })
    Object.defineProperty(window, 'innerHeight', {
      configurable: true,
      writable: true,
      value: 700,
    })
    Object.defineProperty(window.screen, 'availWidth', {
      configurable: true,
      value: 1400,
    })
    Object.defineProperty(window.screen, 'availHeight', {
      configurable: true,
      value: 900,
    })
    fireEvent(window, new Event('resize'))

    await act(async () => {
      vi.advanceTimersByTime(800)
    })

    expect(screen.getByTestId('exam-content-obscurer')).toBeInTheDocument()
    expect(screen.getByText('2 + 2 = ?')).not.toBeVisible()
    expect(
      focusBodies.some(
        (body) =>
          body.event_type === 'window_unmaximize_attempt' &&
          body.metadata?.source === 'window_resize'
      )
    ).toBe(true)
  })

  it('keeps the active test visible when an answer tap causes a transient resize', async () => {
    const focusBodies: Array<Record<string, any>> = []
    let fullscreenElement: Element | null = null

    Object.defineProperty(document, 'fullscreenElement', {
      configurable: true,
      get: () => fullscreenElement,
    })
    Object.defineProperty(document.documentElement, 'requestFullscreen', {
      configurable: true,
      value: vi.fn().mockImplementation(async () => {
        fullscreenElement = document.documentElement
        document.dispatchEvent(new Event('fullscreenchange'))
      }),
    })

    fetchMock.mockImplementation(async (url: string, options?: RequestInit) => {
      if (url.includes('/api/student/tests?classroom_id=')) {
        return {
          ok: true,
          json: async () => ({
            tests: [{
              id: 'test-1',
              title: 'Midterm Test',
              assessment_type: 'test',
              status: 'active',
              show_results: false,
              position: 0,
              student_status: 'not_started',
            }],
          }),
        }
      }

      if (url.endsWith('/api/student/tests/test-1')) {
        return {
          ok: true,
          json: async () => ({
            test: {
              id: 'test-1',
              title: 'Midterm Test',
              assessment_type: 'test',
              status: 'active',
              show_results: false,
              position: 0,
              student_status: 'not_started',
            },
            student_status: 'not_started',
            questions: [
              {
                id: 'q1',
                test_id: 'test-1',
                question_text: '2 + 2 = ?',
                options: ['3', '4'],
                question_type: 'multiple_choice',
                points: 1,
                response_max_chars: 5000,
                position: 0,
              },
            ],
            student_responses: {},
            focus_summary: null,
          }),
        }
      }

      if (url.includes('/api/student/tests/test-1/focus-events')) {
        const parsedBody = JSON.parse(String(options?.body || '{}')) as Record<string, any>
        focusBodies.push(parsedBody)
        return {
          ok: true,
          json: async () => ({
            success: true,
            focus_summary: {
              away_count: 0,
              away_total_seconds: 0,
              route_exit_attempts: 0,
              window_unmaximize_attempts: focusBodies.filter(
                (body) => body.event_type === 'window_unmaximize_attempt'
              ).length,
              last_away_started_at: null,
              last_away_ended_at: null,
            },
          }),
        }
      }

      throw new Error(`Unexpected fetch call: ${url}`)
    })

    render(<StudentTestsTab classroom={classroom} />)

    await waitFor(() => {
      expect(screen.getByText('Midterm Test')).toBeInTheDocument()
    })

    fireEvent.click(screen.getByText('Midterm Test'))
    await waitFor(() => {
      expect(screen.getByRole('button', { name: 'Start the Test' })).toBeInTheDocument()
    })
    fireEvent.click(screen.getByRole('button', { name: 'Start the Test' }))
    await waitFor(() => {
      expect(screen.getByText('Start this test?')).toBeInTheDocument()
    })
    fetchMock.mockResolvedValueOnce(jsonResponse({ started: true, attempt: { draft_revision: 41 } }))
    fireEvent.click(screen.getByText('Start test'))

    await waitFor(() => {
      expect(screen.getByText('2 + 2 = ?')).toBeInTheDocument()
      expect(fullscreenElement).toBe(document.documentElement)
    })

    vi.useFakeTimers()
    const answer = screen.getByText('3')
    fireEvent.pointerDown(answer)
    fireEvent.click(answer)

    fullscreenElement = null
    Object.defineProperty(window, 'innerWidth', {
      configurable: true,
      writable: true,
      value: 900,
    })
    Object.defineProperty(window, 'innerHeight', {
      configurable: true,
      writable: true,
      value: 700,
    })
    Object.defineProperty(window.screen, 'availWidth', {
      configurable: true,
      value: 1400,
    })
    Object.defineProperty(window.screen, 'availHeight', {
      configurable: true,
      value: 900,
    })
    fireEvent(window, new Event('resize'))

    await act(async () => {
      vi.advanceTimersByTime(450)
    })

    expect(screen.queryByTestId('exam-content-obscurer')).not.toBeInTheDocument()
    expect(screen.getByText('2 + 2 = ?')).toBeVisible()
    expect(screen.getByText('3').closest('[data-question-option]')).toHaveClass('border-primary')
    expect(
      focusBodies.some(
        (body) =>
          body.event_type === 'window_unmaximize_attempt' &&
          body.metadata?.source === 'window_resize'
      )
    ).toBe(false)

    Object.defineProperty(window, 'innerWidth', {
      configurable: true,
      writable: true,
      value: 1400,
    })
    Object.defineProperty(window, 'innerHeight', {
      configurable: true,
      writable: true,
      value: 900,
    })
    fireEvent(window, new Event('resize'))

    await act(async () => {
      vi.advanceTimersByTime(1_600)
    })

    expect(screen.queryByTestId('exam-content-obscurer')).not.toBeInTheDocument()
    expect(screen.getByText('2 + 2 = ?')).toBeVisible()
  })

  it('keeps mobile browsers without fullscreen support usable after re-entering a saved test', async () => {
    const requestFullscreenDescriptor = Object.getOwnPropertyDescriptor(
      document.documentElement,
      'requestFullscreen'
    )
    const maxTouchPointsDescriptor = Object.getOwnPropertyDescriptor(
      window.navigator,
      'maxTouchPoints'
    )
    let savedResponses: Record<string, unknown> = {
      q1: { question_type: 'multiple_choice', selected_option: 2 },
    }

    try {
      Object.defineProperty(document, 'fullscreenElement', {
        configurable: true,
        get: () => null,
      })
      Object.defineProperty(document.documentElement, 'requestFullscreen', {
        configurable: true,
        value: undefined,
      })
      Object.defineProperty(window.navigator, 'maxTouchPoints', {
        configurable: true,
        value: 5,
      })
      Object.defineProperty(window, 'innerWidth', {
        configurable: true,
        writable: true,
        value: 390,
      })
      Object.defineProperty(window, 'innerHeight', {
        configurable: true,
        writable: true,
        value: 664,
      })
      Object.defineProperty(window.screen, 'availWidth', {
        configurable: true,
        value: 390,
      })
      Object.defineProperty(window.screen, 'availHeight', {
        configurable: true,
        value: 844,
      })

      fetchMock.mockImplementation(async (url: string, options?: RequestInit) => {
        if (url.includes('/api/student/tests?classroom_id=')) {
          return {
            ok: true,
            json: async () => ({
              tests: [{
                id: 'test-1',
                title: 'Midterm Test',
                assessment_type: 'test',
                status: 'active',
                show_results: false,
                position: 0,
                student_status: 'not_started',
              }],
            }),
          }
        }

        if (url.includes('/api/student/tests/test-1/session-status')) {
          return {
            ok: true,
            json: async () => ({
              test: {
                id: 'test-1',
                status: 'active',
                assessment_type: 'test',
                student_status: 'not_started',
                returned_at: null,
              },
              student_status: 'not_started',
              returned_at: null,
              can_continue: true,
              message: null,
            }),
          }
        }

        if (url.includes('/api/student/tests/test-1') && !url.includes('/session-status') && !url.includes('/focus-events') && !url.includes('/attempt')) {
          return {
            ok: true,
            json: async () => ({
              test: {
                id: 'test-1',
                title: 'Midterm Test',
                assessment_type: 'test',
                status: 'active',
                show_results: false,
                position: 0,
                student_status: 'not_started',
              },
              student_status: 'not_started',
              questions: [
                {
                  id: 'q1',
                  test_id: 'test-1',
                  question_text: 'Which HTTP method is usually used for partial updates?',
                  options: ['GET', 'POST', 'PATCH', 'DELETE'],
                  question_type: 'multiple_choice',
                  points: 1,
                  response_max_chars: 5000,
                  position: 0,
                },
              ],
              student_responses: savedResponses,
              focus_summary: makeFocusSummary(),
            }),
          }
        }

        if (url.includes('/api/student/tests/test-1/attempt') && options?.method === 'PATCH') {
          const body = JSON.parse(String(options.body || '{}')) as { responses?: Record<string, unknown> }
          savedResponses = body.responses || {}
          return {
            ok: true,
            json: async () => ({
              attempt: {
                draft_revision: 700,
                id: 'attempt-1',
                responses: savedResponses,
                is_submitted: false,
              },
            }),
          }
        }

        if (url.includes('/api/student/tests/test-1/focus-events')) {
          return {
            ok: true,
            json: async () => ({
              success: true,
              focus_summary: makeFocusSummary(),
            }),
          }
        }

        throw new Error(`Unexpected fetch call: ${url}`)
      })

      render(<StudentTestsTab classroom={classroom} />)

      await waitFor(() => {
        expect(screen.getByText('Midterm Test')).toBeInTheDocument()
      })

      fireEvent.click(screen.getByText('Midterm Test'))
      await waitFor(() => {
        expect(screen.getByRole('button', { name: 'Start the Test' })).toBeInTheDocument()
      })
      fireEvent.click(screen.getByRole('button', { name: 'Start the Test' }))
      await waitFor(() => {
        expect(screen.getByText('Start this test?')).toBeInTheDocument()
      })

      vi.useFakeTimers()
      fetchMock.mockResolvedValueOnce(jsonResponse({ started: true, attempt: { draft_revision: 41 } }))
    fireEvent.click(screen.getByText('Start test'))

      await act(async () => {
        await Promise.resolve()
      })

      expect(screen.getByText('Which HTTP method is usually used for partial updates?')).toBeInTheDocument()
      expect(screen.getByText('PATCH').closest('[data-question-option]')).toHaveClass('border-primary')

      fireEvent.click(screen.getByText('GET'))

      await act(async () => {
        vi.advanceTimersByTime(450)
        await Promise.resolve()
      })

      expect(screen.queryByTestId('exam-content-obscurer')).not.toBeInTheDocument()
      expect(screen.getByText('Which HTTP method is usually used for partial updates?')).toBeVisible()
      expect(screen.getByText('GET').closest('[data-question-option]')).toHaveClass('border-primary')

      await act(async () => {
        vi.advanceTimersByTime(5_000)
        await Promise.resolve()
        await Promise.resolve()
      })

      expect(savedResponses).toEqual({
        q1: { question_type: 'multiple_choice', selected_option: 0 },
      })
    } finally {
      if (requestFullscreenDescriptor) {
        Object.defineProperty(document.documentElement, 'requestFullscreen', requestFullscreenDescriptor)
      } else {
        delete (document.documentElement as HTMLElement & { requestFullscreen?: unknown }).requestFullscreen
      }

      if (maxTouchPointsDescriptor) {
        Object.defineProperty(window.navigator, 'maxTouchPoints', maxTouchPointsDescriptor)
      } else {
        delete (window.navigator as Navigator & { maxTouchPoints?: unknown }).maxTouchPoints
      }
    }
  })

  it('preserves unsaved in-progress test answers when exam window compliance changes', async () => {
    let fullscreenElement: Element | null = null
    let savedResponses: Record<string, unknown> = {}
    const focusBodies: Array<Record<string, any>> = []

    Object.defineProperty(document, 'fullscreenElement', {
      configurable: true,
      get: () => fullscreenElement,
    })
    Object.defineProperty(document.documentElement, 'requestFullscreen', {
      configurable: true,
      value: vi.fn().mockImplementation(async () => {
        fullscreenElement = document.documentElement
        document.dispatchEvent(new Event('fullscreenchange'))
      }),
    })

    fetchMock.mockImplementation(async (url: string, options?: RequestInit) => {
      if (url.includes('/api/student/tests?classroom_id=')) {
        return {
          ok: true,
          json: async () => ({
            tests: [{
              id: 'test-1',
              title: 'Midterm Test',
              assessment_type: 'test',
              status: 'active',
              show_results: false,
              position: 0,
              student_status: 'not_started',
            }],
          }),
        }
      }

      if (url.includes('/api/student/tests/test-1/session-status')) {
        return {
          ok: true,
          json: async () => ({
            test: {
              id: 'test-1',
              status: 'active',
              assessment_type: 'test',
              student_status: 'not_started',
              returned_at: null,
            },
            student_status: 'not_started',
            returned_at: null,
            can_continue: true,
            message: null,
          }),
        }
      }

      if (url.includes('/api/student/tests/test-1') && !url.includes('/session-status') && !url.includes('/focus-events') && !url.includes('/attempt')) {
        return {
          ok: true,
          json: async () => ({
            test: {
              id: 'test-1',
              title: 'Midterm Test',
              assessment_type: 'test',
              status: 'active',
              show_results: false,
              position: 0,
              student_status: 'not_started',
            },
            student_status: 'not_started',
            questions: [
              {
                id: 'q1',
                test_id: 'test-1',
                question_text: '2 + 2 = ?',
                options: ['3', '4'],
                question_type: 'multiple_choice',
                points: 1,
                response_max_chars: 5000,
                position: 0,
              },
              {
                id: 'q2',
                test_id: 'test-1',
                question_text: 'Explain one benefit of writing tests before implementation.',
                options: [],
                question_type: 'open_response',
                points: 4,
                response_max_chars: 5000,
                position: 1,
              },
            ],
            student_responses: savedResponses,
            focus_summary: makeFocusSummary({
              window_unmaximize_attempts: focusBodies.filter(
                (body) => body.event_type === 'window_unmaximize_attempt'
              ).length,
            }),
          }),
        }
      }

      if (url.includes('/api/student/tests/test-1/attempt') && options?.method === 'PATCH') {
        const body = JSON.parse(String(options.body || '{}')) as { responses?: Record<string, unknown> }
        savedResponses = body.responses || {}
        return {
          ok: true,
          json: async () => ({
            attempt: {
              id: 'attempt-1',
              responses: savedResponses,
              is_submitted: false,
            },
          }),
        }
      }

      if (url.includes('/api/student/tests/test-1/focus-events')) {
        const parsedBody = JSON.parse(String(options?.body || '{}')) as Record<string, any>
        focusBodies.push(parsedBody)
        return {
          ok: true,
          json: async () => ({
            success: true,
            focus_summary: makeFocusSummary({
              window_unmaximize_attempts: focusBodies.filter(
                (body) => body.event_type === 'window_unmaximize_attempt'
              ).length,
            }),
          }),
        }
      }

      throw new Error(`Unexpected fetch call: ${url}`)
    })

    render(<StudentTestsTab classroom={classroom} />)

    await waitFor(() => {
      expect(screen.getByText('Midterm Test')).toBeInTheDocument()
    })

    fireEvent.click(screen.getByText('Midterm Test'))
    await waitFor(() => {
      expect(screen.getByRole('button', { name: 'Start the Test' })).toBeInTheDocument()
    })
    fireEvent.click(screen.getByRole('button', { name: 'Start the Test' }))
    await waitFor(() => {
      expect(screen.getByText('Start this test?')).toBeInTheDocument()
    })
    fetchMock.mockResolvedValueOnce(jsonResponse({ started: true, attempt: { draft_revision: 41 } }))
    fireEvent.click(screen.getByText('Start test'))

    await waitFor(() => {
      expect(
        screen.getByText('Explain one benefit of writing tests before implementation.')
      ).toBeInTheDocument()
    })

    vi.useFakeTimers()

    const responseBox = screen.getAllByPlaceholderText('Write your response...')[0]
    fireEvent.change(responseBox, {
      target: { value: 'TDD clarifies expected behavior before coding.' },
    })

    expect(savedResponses).toEqual({})

    fullscreenElement = null
    Object.defineProperty(window, 'innerWidth', {
      configurable: true,
      writable: true,
      value: 900,
    })
    Object.defineProperty(window, 'innerHeight', {
      configurable: true,
      writable: true,
      value: 700,
    })
    Object.defineProperty(window.screen, 'availWidth', {
      configurable: true,
      value: 1400,
    })
    Object.defineProperty(window.screen, 'availHeight', {
      configurable: true,
      value: 900,
    })
    fireEvent(document, new Event('fullscreenchange'))

    await act(async () => {
      vi.advanceTimersByTime(800)
    })

    expect(screen.getByTestId('exam-content-obscurer')).toBeInTheDocument()

    Object.defineProperty(window, 'innerWidth', {
      configurable: true,
      writable: true,
      value: 1400,
    })
    Object.defineProperty(window, 'innerHeight', {
      configurable: true,
      writable: true,
      value: 900,
    })
    Object.defineProperty(window.screen, 'availWidth', {
      configurable: true,
      value: 1400,
    })
    Object.defineProperty(window.screen, 'availHeight', {
      configurable: true,
      value: 900,
    })
    await act(async () => {
      fireEvent(window, new Event('resize'))
    })

    expect(screen.queryByTestId('exam-content-obscurer')).not.toBeInTheDocument()
    expect(screen.getByDisplayValue('TDD clarifies expected behavior before coding.')).toBeVisible()
  })
})
