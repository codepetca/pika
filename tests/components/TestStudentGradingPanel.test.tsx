import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
vi.mock('@/lib/paper-scan-metadata', () => ({ confirmOnlineOnly: vi.fn().mockResolvedValue(false), loadPaperScanMetadata: vi.fn().mockResolvedValue(null) }))
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { TestStudentGradingPanel } from '@/components/TestStudentGradingPanel'
import { confirmOnlineOnly, loadPaperScanMetadata } from '@/lib/paper-scan-metadata'
import { TEACHER_TEST_GRADING_ROW_UPDATED_EVENT } from '@/lib/events'
import { Profiler, StrictMode } from 'react'
import { createTestResultsReader } from '@/lib/test-results-reader'

vi.mock('@/components/Spinner', () => ({
  Spinner: () => <div data-testid="spinner" />,
}))

vi.mock('@/components/QuestionMarkdown', () => ({
  QuestionMarkdown: ({ content }: { content: string }) => <div>{content}</div>,
}))

vi.mock('@/ui', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/ui')>()
  return {
    ...actual,
    Button: ({ children, ...props }: any) => <button {...props}>{children}</button>,
    Input: (props: any) => <input {...props} />,
  }
})

function deferred<T>() {
  let resolve!: (value: T) => void
  const promise = new Promise<T>((resolver) => {
    resolve = resolver
  })
  return { promise, resolve }
}

function makeResultsPayload(score: number | null, feedback: string | null, responseRevision = 1) {
  return {
    test: { id: 'test-1', title: 'Unit Test' },
    questions: [
      {
        id: 'q-open-1',
        question_text: 'Explain osmosis.',
        question_type: 'open_response' as const,
        options: [],
        points: 5,
      },
    ],
    students: [
      {
        student_id: 'student-1',
        name: 'Student One',
        email: 'student1@example.com',
        status: 'submitted' as const,
        submitted_at: '2026-03-08T12:00:00.000Z',
        last_activity_at: '2026-03-08T12:01:00.000Z',
        points_earned: score ?? 0,
        points_possible: 5,
        percent: score == null ? null : (score / 5) * 100,
        graded_open_responses: score == null ? 0 : 1,
        ungraded_open_responses: score == null ? 1 : 0,
        answers: {
          'q-open-1': {
            response_id: 'response-1',
            response_revision: responseRevision,
            question_type: 'open_response' as const,
            selected_option: null,
            response_text: 'Water moves to balance concentration.',
            score,
            feedback,
            graded_at: score == null ? null : '2026-03-08T12:05:00.000Z',
          },
        },
        focus_summary: null,
      },
    ],
  }
}

function makeMixedResultsPayload(
  mcScore: number,
  openScore: number | null,
  feedback: string | null,
  options: {
    selectedOption?: number
    correctOption?: number | null
  } = {}
) {
  const selectedOption = options.selectedOption ?? 1
  const correctOption = options.correctOption ?? 1
  return {
    test: { id: 'test-1', title: 'Unit Test' },
    questions: [
      {
        id: 'q-mc-1',
        question_text: 'What is 2 + 2?',
        question_type: 'multiple_choice' as const,
        options: ['3', '4', '5'],
        correct_option: correctOption,
        points: 2,
      },
      {
        id: 'q-open-1',
        question_text: 'Explain osmosis.',
        question_type: 'open_response' as const,
        options: [],
        correct_option: null,
        points: 5,
      },
    ],
    students: [
      {
        student_id: 'student-1',
        name: 'Student One',
        email: 'student1@example.com',
        status: 'submitted' as const,
        submitted_at: '2026-03-08T12:00:00.000Z',
        last_activity_at: '2026-03-08T12:01:00.000Z',
        points_earned: mcScore + (openScore ?? 0),
        points_possible: 7,
        percent: ((mcScore + (openScore ?? 0)) / 7) * 100,
        graded_open_responses: openScore == null ? 0 : 1,
        ungraded_open_responses: openScore == null ? 1 : 0,
        answers: {
          'q-mc-1': {
            response_id: 'response-mc-1',
            response_revision: 1,
            question_type: 'multiple_choice' as const,
            selected_option: selectedOption,
            response_text: null,
            score: mcScore,
            feedback: null,
            graded_at: '2026-03-08T12:04:00.000Z',
          },
          'q-open-1': {
            response_id: 'response-open-1',
            response_revision: 1,
            question_type: 'open_response' as const,
            selected_option: null,
            response_text: 'Water moves to balance concentration.',
            score: openScore,
            feedback,
            graded_at: openScore == null ? null : '2026-03-08T12:05:00.000Z',
          },
        },
        focus_summary: null,
      },
    ],
  }
}

describe('TestStudentGradingPanel save-all grading', () => {
  beforeEach(() => {
    vi.stubGlobal('fetch', vi.fn())
  })

  afterEach(() => {
    vi.useRealTimers()
    vi.unstubAllGlobals()
    vi.restoreAllMocks()
  })

  it('uses the issued prompt and drops the previous scan on the first commit selecting an online student', async () => {
    const data = makeResultsPayload(3, null)
    data.students.push({ ...data.students[0], student_id: 'student-2', name: 'Student Two' })
    vi.mocked(loadPaperScanMetadata).mockResolvedValueOnce({ url: '/private-scan', page_count: 1,
      questions: [{ question_id: 'q-open-1', question_text: 'Original printed question', options: [] }] })
    vi.mocked(global.fetch).mockResolvedValueOnce(Response.json(data))
    const commits: string[] = []
    const panel = (studentId: string) => (
      <Profiler id="grading" onRender={() => { commits.push(document.body.textContent ?? '') }}>
        <TestStudentGradingPanel testId="test-1" selectedStudentId={studentId} />
      </Profiler>
    )
    const { rerender } = render(panel('student-1'))
    expect(await screen.findByText('Original printed question')).toBeVisible()
    expect(screen.queryByText('Explain osmosis.')).toBeNull()
    commits.length = 0
    rerender(panel('student-2'))
    expect(commits[0]).not.toContain('Original printed question')
    expect(commits[0]).not.toContain('View scanned answer sheets')
    expect(await screen.findByText('Explain osmosis.')).toBeVisible()
  })

  it('keeps online-only questions available if scan metadata fails', async () => {
    vi.mocked(confirmOnlineOnly).mockResolvedValueOnce(true)
    vi.mocked(loadPaperScanMetadata).mockRejectedValueOnce(new Error('offline'))
    vi.mocked(global.fetch).mockResolvedValueOnce(Response.json(makeResultsPayload(3, null)))
    render(<TestStudentGradingPanel testId="test-1" selectedStudentId="student-1" />)
    expect(await screen.findByText('Explain osmosis.')).toBeVisible()
    expect(screen.queryByRole('button', { name: 'Retry question lookup' })).toBeNull()
    expect(screen.getByRole('spinbutton')).toBeEnabled()
  })

  it('resolves the receipt after delayed results so a concurrent paper import uses its printed wording', async () => {
    const pending = deferred<Response>()
    const lookup = vi.mocked(loadPaperScanMetadata)
    lookup.mockClear()
    vi.mocked(global.fetch).mockReturnValueOnce(pending.promise)
    render(<TestStudentGradingPanel testId="test-1" selectedStudentId="student-1" />)
    await waitFor(() => expect(global.fetch).toHaveBeenCalled())
    expect(lookup).not.toHaveBeenCalled()
    lookup.mockResolvedValueOnce({ url: '/new-scan', page_count: 1,
      questions: [{ question_id: 'q-open-1', question_text: 'Newly imported prompt', options: [] }] })
    pending.resolve(Response.json(makeResultsPayload(3, null)))
    expect(await screen.findByText('Newly imported prompt')).toBeVisible()
    expect(screen.queryByText('Explain osmosis.')).toBeNull()
  })

  it.each(['submitted', 'returned', 'closed', 'in_progress', 'not_started'])(
    'hides stale %s work on receipt conflict and requests a fresh result before retrying',
    async status => {
      const lookup = vi.mocked(loadPaperScanMetadata)
      lookup.mockResolvedValueOnce({ changed: true }).mockResolvedValueOnce(null)
      const replacement = makeResultsPayload(4, null)
      replacement.students[0].answers['q-open-1'].response_id = 'replacement'
      const stale = makeResultsPayload(3, null)
      const row = stale.students[0]
      const empty = status === 'in_progress' || status === 'not_started'
      const students = [{ ...row, status, answers: empty ? {} : row.answers }]
      vi.mocked(global.fetch).mockResolvedValueOnce(Response.json({ ...stale, students }))
        .mockResolvedValueOnce(Response.json(replacement))
      render(<TestStudentGradingPanel testId="test-1" selectedStudentId="student-1" />)
      const reload = await screen.findByRole('button', { name: 'Reload results' })
      expect(lookup).toHaveBeenLastCalledWith(expect.any(String), true, empty ? '' : 'response-1')
      expect(screen.queryByRole('spinbutton')).toBeNull()
      expect(screen.queryByText('Explain osmosis.')).toBeNull()
      fireEvent.click(reload)
      expect(await screen.findByText('Explain osmosis.')).toBeVisible()
      expect(screen.getByRole('spinbutton')).toHaveValue(4)
      expect(lookup).toHaveBeenLastCalledWith(expect.any(String), true, 'replacement')
    },
  )

  it('keeps printed prompts after the PDF is removed without showing a scan link', async () => {
    vi.mocked(loadPaperScanMetadata).mockResolvedValueOnce({ retired: true,
      questions: [{ question_id: 'q-open-1', question_text: 'Retained prompt', options: [] }] })
    vi.mocked(global.fetch).mockResolvedValueOnce(Response.json(makeResultsPayload(3, null)))
    render(<TestStudentGradingPanel testId="test-1" selectedStudentId="student-1" />)
    expect(await screen.findByText('Retained prompt')).toBeVisible()
    expect(screen.queryByText('Explain osmosis.')).toBeNull()
    expect(screen.queryByRole('button', { name: 'View scanned answer sheets' })).toBeNull()
    expect(screen.getByRole('spinbutton')).toHaveValue(3)
  })

  it('withholds live wording during lookup and retries failed and mismatched printed prompts without losing edits', async () => {
    const lookup = deferred<null>()
    const metadata = { url: '/private-scan', page_count: 1 }
    vi.mocked(loadPaperScanMetadata)
      .mockReturnValueOnce(lookup.promise.then(() => { throw new Error('offline') }))
      .mockResolvedValueOnce({ ...metadata, questions: [{ question_id: 'wrong', question_text: 'Wrong prompt', options: [] }] })
      .mockResolvedValueOnce({ ...metadata, questions: [{ question_id: 'q-open-1', question_text: 'Printed prompt', options: [] }] })
    vi.mocked(global.fetch).mockResolvedValueOnce(Response.json(makeResultsPayload(3, null)))
    render(<TestStudentGradingPanel testId="test-1" selectedStudentId="student-1" />)
    const score = await screen.findByRole('spinbutton')
    fireEvent.change(score, { target: { value: '99' } })
    expect(screen.queryByText('Explain osmosis.')).toBeNull()
    await act(async () => lookup.resolve(null))
    expect(screen.queryByText('Explain osmosis.')).toBeNull()
    fireEvent.click(await screen.findByRole('button', { name: 'Retry question lookup' }))
    await screen.findByRole('button', { name: 'View scanned answer sheets' })
    expect(screen.queryByText('Wrong prompt')).toBeNull()
    expect(screen.queryByText('Explain osmosis.')).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: 'Retry question lookup' }))
    expect(await screen.findByText('Printed prompt')).toBeVisible()
    expect(screen.getByRole('spinbutton')).toHaveValue(99)
  })

  it('switches the inline scan page while keeping grading available', async () => {
    vi.mocked(loadPaperScanMetadata).mockResolvedValueOnce({ url: '/private-scan', page_count: 3 })
    vi.mocked(global.fetch).mockResolvedValueOnce({ ok: true, json: async () => makeResultsPayload(3, null) } as Response)
    render(<TestStudentGradingPanel testId="test-1" selectedStudentId="student-1" />)
    fireEvent.click(await screen.findByRole('button', { name: 'View scanned answer sheets' }))
    expect(screen.getByTitle('Scanned answer sheet, page 1')).toHaveAttribute('src', '/private-scan?page=1#toolbar=0&navpanes=0&view=FitH')
    expect(screen.getByRole('spinbutton')).toHaveValue(3)
    fireEvent.click(screen.getByRole('button', { name: 'Page 2' }))
    expect(screen.getByTitle('Scanned answer sheet, page 2')).toHaveAttribute('src', '/private-scan?page=2#toolbar=0&navpanes=0&view=FitH')
    expect(screen.getByRole('link', { name: 'Open page 2 in a new tab' })).toHaveAttribute('href', '/private-scan?page=2')
    fireEvent.click(screen.getByRole('button', { name: 'Next page' }))
    expect(screen.getByTitle('Scanned answer sheet, page 3')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Next page' })).toBeDisabled()
    fireEvent.click(screen.getByRole('button', { name: 'Previous page' }))
    expect(screen.getByTitle('Scanned answer sheet, page 2')).toBeInTheDocument()
  })

  it('shares a pending roster read through StrictMode replay without cancelling it', async () => {
    const pending = deferred<any>()
    const fetch = global.fetch as ReturnType<typeof vi.fn>
    fetch.mockReturnValue(pending.promise)
    const reader = createTestResultsReader()
    const rosterRead = reader.read('/api/teacher/tests/test-1/results')
    render(<StrictMode><TestStudentGradingPanel testId="test-1" selectedStudentId="student-1" resultsReader={reader} /></StrictMode>)
    expect(fetch).toHaveBeenCalledTimes(1)
    await act(async () => { pending.resolve({ ok: true, json: async () => makeResultsPayload(3, null, 7) }); await rosterRead })
    expect(await screen.findByRole('spinbutton')).toHaveValue(3)
    expect(screen.queryByTestId('spinner')).not.toBeInTheDocument()
    expect(fetch).toHaveBeenCalledTimes(1)
  })

  it('joins the workspace mutation barrier without invalidating its fresh roster read', async () => {
    const next = deferred<any>()
    const fetch = global.fetch as ReturnType<typeof vi.fn>
    fetch.mockResolvedValueOnce({ ok: true, json: async () => makeResultsPayload(1, null, 3) })
      .mockReturnValueOnce(next.promise)
    const reader = createTestResultsReader()
    const { rerender } = render(<TestStudentGradingPanel testId="test-1" selectedStudentId="student-1" resultsReader={reader} />)
    expect(await screen.findByRole('spinbutton')).toHaveValue(1)
    const url = '/api/teacher/tests/test-1/results'
    reader.invalidate(url)
    const generation = reader.generation(url)
    const roster = reader.read(url)
    rerender(<TestStudentGradingPanel testId="test-1" selectedStudentId="student-1" resultsReader={reader} refreshToken={1} />)
    expect(reader.generation(url)).toBe(generation)
    await act(async () => { next.resolve({ ok: true, json: async () => makeResultsPayload(4, null, 4) }); await roster })
    expect(await screen.findByRole('spinbutton')).toHaveValue(4)
    expect(fetch).toHaveBeenCalledTimes(2)
    expect(reader.generation(url)).toBe(generation)
  })

  it.each(['success', 'failure'])('ignores a stale Test A %s after Test B loads', async (outcome) => {
    const old = deferred<any>()
    const fetch = global.fetch as ReturnType<typeof vi.fn>
    fetch.mockReturnValueOnce(old.promise).mockResolvedValue({
      ok: true, json: async () => ({ ...makeResultsPayload(4, null), test: { id: 'test-2', title: 'Second Test' } }),
    })
    const { rerender } = render(<TestStudentGradingPanel testId="test-1" selectedStudentId="student-1" />)
    rerender(<TestStudentGradingPanel testId="test-2" selectedStudentId="student-1" />)
    expect(await screen.findByRole('spinbutton')).toHaveValue(4)
    await act(async () => { old.resolve(outcome === 'success'
      ? { ok: true, json: async () => makeResultsPayload(1, null) }
      : { ok: false, json: async () => ({ error: 'Old Test A failed' }) }) })
    expect(screen.getByRole('spinbutton')).toHaveValue(4)
    expect(screen.queryByText('Old Test A failed')).not.toBeInTheDocument()
    expect(screen.queryByTestId('spinner')).not.toBeInTheDocument()
  })

  it('shows a current failure then clears it on a later explicit successful refresh', async () => {
    const fetch = global.fetch as ReturnType<typeof vi.fn>
    fetch.mockResolvedValueOnce({ ok: false, json: async () => ({ error: 'Current read failed' }) })
      .mockResolvedValue({ ok: true, json: async () => makeResultsPayload(2, null, 9) })
    const { rerender } = render(<TestStudentGradingPanel testId="test-1" selectedStudentId="student-1" />)
    expect(await screen.findByText('Current read failed')).toBeInTheDocument()
    expect(fetch).toHaveBeenCalledTimes(1)
    rerender(<TestStudentGradingPanel testId="test-1" selectedStudentId="student-1" refreshToken={1} />)
    expect(await screen.findByRole('spinbutton')).toHaveValue(2)
    expect(screen.queryByText('Current read failed')).not.toBeInTheDocument()
  })

  it('hides the previous Test immediately while a new Test is loading', async () => {
    const next = deferred<any>()
    const fetch = global.fetch as ReturnType<typeof vi.fn>
    const register = vi.fn()
    fetch.mockResolvedValueOnce({ ok: true, json: async () => makeResultsPayload(3, null) })
      .mockReturnValueOnce(next.promise)
    const { rerender } = render(<TestStudentGradingPanel testId="test-1" selectedStudentId="student-1" onRegisterSaveHandler={register} />)
    expect(await screen.findByRole('spinbutton')).toHaveValue(3)
    fireEvent.change(screen.getByRole('spinbutton'), { target: { value: '2' } })
    rerender(<TestStudentGradingPanel testId="test-2" selectedStudentId="student-1" onRegisterSaveHandler={register} />)
    expect(screen.queryByRole('spinbutton')).not.toBeInTheDocument()
    expect(screen.getByTestId('spinner')).toBeInTheDocument()
    expect(register).toHaveBeenLastCalledWith(null)
    await act(async () => { next.resolve({ ok: true, json: async () => ({ ...makeResultsPayload(4, null), test: { id: 'test-2' } }) }) })
    expect(await screen.findByRole('spinbutton')).toHaveValue(4)
  })

  it.each(['success', 'failure'])('ignores an obsolete same-Test %s and keeps the fresh read loading', async (outcome) => {
    const old = deferred<any>()
    const next = deferred<any>()
    const fetch = global.fetch as ReturnType<typeof vi.fn>
    fetch.mockReturnValueOnce(old.promise).mockReturnValueOnce(next.promise)
    const { rerender } = render(<TestStudentGradingPanel testId="test-1" selectedStudentId="student-1" />)
    rerender(<TestStudentGradingPanel testId="test-1" selectedStudentId="student-1" refreshToken={1} />)
    expect(fetch).toHaveBeenCalledTimes(1)
    await act(async () => { old.resolve(outcome === 'success'
      ? { ok: true, json: async () => makeResultsPayload(1, null, 3) }
      : { ok: false, json: async () => ({ error: 'Obsolete failure' }) }) })
    expect(fetch).toHaveBeenCalledTimes(2)
    expect(screen.getByTestId('spinner')).toBeInTheDocument()
    expect(screen.queryByText('Obsolete failure')).not.toBeInTheDocument()
    await act(async () => { next.resolve({ ok: true, json: async () => makeResultsPayload(4, null, 4) }) })
    expect(await screen.findByRole('spinbutton')).toHaveValue(4)
  })

  it('preserves manual drafts while a refresh replaces the saved response revision', async () => {
    const fetch = global.fetch as ReturnType<typeof vi.fn>
    fetch.mockResolvedValueOnce({ ok: true, json: async () => makeResultsPayload(1, null, 3) })
      .mockResolvedValueOnce({ ok: true, json: async () => makeResultsPayload(2, null, 4) })
      .mockResolvedValue({ ok: true, json: async () => ({ responses: [{ id: 'response-1', revision: 5 }] }) })
    let save: (() => Promise<void>) | null = null
    const register = (handler: (() => Promise<void>) | null) => { save = handler }
    const { rerender } = render(<TestStudentGradingPanel testId="test-1" selectedStudentId="student-1" onRegisterSaveHandler={register} />)
    fireEvent.change(await screen.findByRole('spinbutton'), { target: { value: '4' } })
    rerender(<TestStudentGradingPanel testId="test-1" selectedStudentId="student-1" refreshToken={1} onRegisterSaveHandler={register} />)
    expect(await screen.findByRole('spinbutton')).toHaveValue(4)
    await act(async () => { await save?.() })
    const patch = fetch.mock.calls.find(([, init]) => init?.method === 'PATCH')
    expect(JSON.parse(patch?.[1].body).grades[0]).toMatchObject({ score: 4, expected_response_revision: 4 })
  })

  it.each([
    { status: 'returned', edit: 'score' },
    { status: 'returned', edit: 'comment' },
    { status: 'returned', edit: 'both' },
    { status: 'submitted', edit: 'score' },
    { status: 'submitted', edit: 'comment' },
    { status: 'submitted', edit: 'both' },
  ] as const)('rebases only local $edit edits when $status work refreshes', async ({ status, edit }) => {
    let reads = 0
    const fetch = global.fetch as ReturnType<typeof vi.fn>
    fetch.mockImplementation((_url, init) => {
      if (init?.method === 'PATCH') {
        return Promise.resolve({ ok: true, json: async () => ({ responses: [{ id: 'response-1', revision: 3 }] }) })
      }
      reads += 1
      const payload = makeResultsPayload(reads === 1 ? 5 : 3,
        reads === 1 ? 'Original sent' : 'Newer sent elsewhere', reads)
      return Promise.resolve({ ok: true, json: async () => ({
        ...payload, students: payload.students.map((student) => ({ ...student, status })),
      }) })
    })
    let save: (() => Promise<void>) | null = null
    const register = (handler: (() => Promise<void>) | null) => { save = handler }
    const { rerender } = render(<TestStudentGradingPanel testId="test-1" selectedStudentId="student-1" onRegisterSaveHandler={register} />)
    expect(await screen.findByRole('spinbutton')).toHaveValue(5)
    if (edit !== 'comment') fireEvent.change(screen.getByRole('spinbutton'), { target: { value: '4' } })
    if (edit !== 'score') fireEvent.change(screen.getByRole('textbox'), { target: { value: 'New local comment' } })
    rerender(<TestStudentGradingPanel testId="test-1" selectedStudentId="student-1" refreshToken={1} onRegisterSaveHandler={register} />)
    expect(await screen.findByRole('spinbutton')).toHaveValue(edit === 'comment' ? 3 : 4)
    expect(screen.getByRole('textbox')).toHaveValue(edit === 'score'
      ? status === 'returned' ? '' : 'Newer sent elsewhere'
      : 'New local comment')
    if (status === 'returned') expect(screen.getByText('Newer sent elsewhere')).toBeInTheDocument()
    await act(async () => { await save?.() })
    const patch = fetch.mock.calls.find(([, init]) => init?.method === 'PATCH')
    expect(JSON.parse(String(patch?.[1]?.body)).grades[0]).toMatchObject({
      expected_response_revision: 2,
      score: edit === 'comment' ? 3 : 4,
      feedback: edit === 'score' ? 'Newer sent elsewhere' : 'New local comment',
    })
    expect(screen.getByRole('textbox')).toHaveValue(status === 'returned' ? ''
      : edit === 'score' ? 'Newer sent elsewhere' : 'New local comment')
  })

  it('finishes a fresh reload when a manual save invalidates an overlapping refresh', async () => {
    const patch = deferred<any>()
    const oldRead = deferred<any>()
    let reads = 0
    const fetch = global.fetch as ReturnType<typeof vi.fn>
    fetch.mockImplementation((_url, init) => {
      if (init?.method === 'PATCH') return patch.promise
      reads += 1
      if (reads === 2) return oldRead.promise
      return Promise.resolve({ ok: true, json: async () => makeResultsPayload(reads === 1 ? 1 : 4, null, reads === 1 ? 3 : 4) })
    })
    let save: (() => Promise<void>) | null = null
    const register = (handler: (() => Promise<void>) | null) => { save = handler }
    const { rerender } = render(<TestStudentGradingPanel testId="test-1" selectedStudentId="student-1" onRegisterSaveHandler={register} />)
    fireEvent.change(await screen.findByRole('spinbutton'), { target: { value: '4' } })
    let saving!: Promise<void>
    act(() => { saving = save!() })
    rerender(<TestStudentGradingPanel testId="test-1" selectedStudentId="student-1" refreshToken={1} onRegisterSaveHandler={register} />)
    await act(async () => { patch.resolve({ ok: true, json: async () => ({ responses: [{ id: 'response-1', revision: 4 }] }) }); await saving })
    expect(screen.getByTestId('spinner')).toBeInTheDocument()
    await act(async () => { oldRead.resolve({ ok: true, json: async () => makeResultsPayload(1, null, 3) }) })
    expect(await screen.findByRole('spinbutton')).toHaveValue(4)
    expect(reads).toBe(3)
    expect(screen.queryByTestId('spinner')).not.toBeInTheDocument()
  })

  it('preserves a newer save failure across a pending refresh without resubmitting', async () => {
    const patch = deferred<any>()
    const refresh = deferred<any>()
    let reads = 0
    let writes = 0
    const fetch = global.fetch as ReturnType<typeof vi.fn>
    fetch.mockImplementation((_url, init) => {
      if (init?.method === 'PATCH') { writes += 1; return patch.promise }
      return ++reads === 1
        ? Promise.resolve({ ok: true, json: async () => makeResultsPayload(1, null, 1) })
        : refresh.promise
    })
    let save: (() => Promise<void>) | null = null
    const register = (handler: (() => Promise<void>) | null) => { save = handler }
    const { rerender } = render(<TestStudentGradingPanel testId="test-1" selectedStudentId="student-1" onRegisterSaveHandler={register} />)
    expect(await screen.findByRole('spinbutton')).toHaveValue(1)
    vi.useFakeTimers()
    fireEvent.change(screen.getByRole('spinbutton'), { target: { value: '4' } })
    let saving!: Promise<void>
    act(() => { saving = save!() })
    rerender(<TestStudentGradingPanel testId="test-1" selectedStudentId="student-1" refreshToken={1} onRegisterSaveHandler={register} />)
    await act(async () => {
      patch.resolve({ ok: false, status: 500, json: async () => ({ error: 'Save failed; review before retry' }) })
      await saving
    })
    await act(async () => { refresh.resolve({ ok: true, json: async () => makeResultsPayload(1, null, 2) }) })
    expect(screen.getByRole('spinbutton')).toHaveValue(4)
    expect(screen.getByText('Save failed; review before retry')).toBeInTheDocument()
    await act(async () => { await vi.advanceTimersByTimeAsync(5000) })
    expect(writes).toBe(1)
  })

  it('keeps the consecutive conflict retry bound through overlapping and later refreshes', async () => {
    const firstPatch = deferred<any>()
    const refresh = deferred<any>()
    let reads = 0
    let writes = 0
    const conflict = { ok: false, status: 409, json: async () => ({ error: 'Grades changed' }) }
    const fetch = global.fetch as ReturnType<typeof vi.fn>
    fetch.mockImplementation((_url, init) => {
      if (init?.method === 'PATCH') return ++writes === 1 ? firstPatch.promise : Promise.resolve(conflict)
      reads += 1
      return reads === 2 ? refresh.promise
        : Promise.resolve({ ok: true, json: async () => makeResultsPayload(1, null, reads) })
    })
    let save: (() => Promise<void>) | null = null
    const register = (handler: (() => Promise<void>) | null) => { save = handler }
    const { rerender } = render(<TestStudentGradingPanel testId="test-1" selectedStudentId="student-1" onRegisterSaveHandler={register} />)
    expect(await screen.findByRole('spinbutton')).toHaveValue(1)
    vi.useFakeTimers()
    fireEvent.change(screen.getByRole('spinbutton'), { target: { value: '4' } })
    let saving!: Promise<void>
    act(() => { saving = save!() })
    rerender(<TestStudentGradingPanel testId="test-1" selectedStudentId="student-1" refreshToken={1} onRegisterSaveHandler={register} />)
    await act(async () => { firstPatch.resolve(conflict) })
    await act(async () => {
      refresh.resolve({ ok: true, json: async () => makeResultsPayload(1, null, 2) })
      await saving
    })
    await act(async () => { await vi.advanceTimersByTimeAsync(1200) })
    expect(writes).toBe(2)
    expect(screen.getByText('Grades changed again. Your edits are preserved; review them and try saving again.')).toBeInTheDocument()
    await act(async () => {
      rerender(<TestStudentGradingPanel testId="test-1" selectedStudentId="student-1" refreshToken={2} onRegisterSaveHandler={register} />)
    })
    expect(screen.getByRole('spinbutton')).toHaveValue(4)
    expect(screen.getByText('Grades changed again. Your edits are preserved; review them and try saving again.')).toBeInTheDocument()
    await act(async () => { await vi.advanceTimersByTimeAsync(5000) })
    expect(writes).toBe(2)
  })

  it('renders coding answers with their source formatting in teacher results', async () => {
    const payload = makeResultsPayload(null, null)
    const responseText = 'function greet() {\n\treturn "hello"\n}'
    ;(global.fetch as ReturnType<typeof vi.fn>).mockResolvedValue({
      ok: true,
      json: async () => ({
        ...payload,
        questions: [{ ...payload.questions[0], response_monospace: true }],
        students: [{
          ...payload.students[0],
          answers: {
            'q-open-1': { ...payload.students[0].answers['q-open-1'], response_text: responseText },
          },
        }],
      }),
    })

    const { container } = render(<TestStudentGradingPanel testId="test-1" selectedStudentId="student-1" />)

    expect(await screen.findByText('Q1 Code')).toBeInTheDocument()
    const response = container.querySelector('pre')
    expect(response?.textContent).toBe(responseText)
    expect(response).toHaveClass('font-mono', 'overflow-x-auto')
    expect(response).toHaveStyle({ tabSize: 4 })
  })

  it('removes per-question AI/single-save actions and saves edits via registered handler', async () => {
    let persistedScore: number | null = null
    let persistedFeedback: string | null = null
    let persistedRevision = 3
    const patchBodies: Array<Record<string, unknown>> = []
    const gradingRowUpdates: Array<CustomEvent> = []
    const handleGradingRowUpdated = (event: Event) => {
      gradingRowUpdates.push(event as CustomEvent)
    }
    window.addEventListener(TEACHER_TEST_GRADING_ROW_UPDATED_EVENT, handleGradingRowUpdated, { once: true })

    ;(global.fetch as ReturnType<typeof vi.fn>).mockImplementation((input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input)
      if (url.endsWith('/api/teacher/tests/test-1/results')) {
        return Promise.resolve({
          ok: true,
          json: async () => makeResultsPayload(persistedScore, persistedFeedback, persistedRevision),
        })
      }
      if (url.endsWith('/api/teacher/tests/test-1/students/student-1/grades') && init?.method === 'PATCH') {
        const body = JSON.parse(String(init.body || '{}')) as Record<string, unknown>
        patchBodies.push(body)
        const grade = Array.isArray(body.grades) ? (body.grades[0] as Record<string, unknown>) : null
        if (grade?.clear_grade === true) {
          persistedScore = null
          persistedFeedback = null
        } else {
          persistedScore = Number(grade?.score)
          persistedFeedback = typeof grade?.feedback === 'string' ? grade.feedback : null
        }
        persistedRevision += 1
        return Promise.resolve({
          ok: true,
          json: async () => ({
            saved_count: 1,
            responses: [{ id: 'response-1', revision: persistedRevision }],
          }),
        })
      }
      return Promise.resolve({
        ok: false,
        json: async () => ({ error: `Unhandled fetch: ${url}` }),
      })
    })

    let saveHandler: (() => Promise<void>) | null = null
    const saveStates: Array<{ canSave: boolean; isSaving: boolean }> = []

    const user = userEvent.setup()
    render(
      <TestStudentGradingPanel
        testId="test-1"
        selectedStudentId="student-1"
        onRegisterSaveHandler={(handler) => {
          saveHandler = handler
        }}
        onSaveStateChange={(state) => {
          saveStates.push(state)
        }}
      />
    )

    await screen.findByText('Water moves to balance concentration.')
    expect(screen.queryByRole('button', { name: 'AI Suggest' })).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Save Grade' })).not.toBeInTheDocument()
    await waitFor(() => {
      expect(typeof saveHandler).toBe('function')
    })

    const scoreInput = screen.getByRole('spinbutton')
    await user.clear(scoreInput)
    await user.type(scoreInput, '4')

    await waitFor(() => {
      expect(saveStates.at(-1)).toMatchObject({ canSave: true, isSaving: false })
    })

    await act(async () => {
      await saveHandler?.()
    })

    await waitFor(() => {
      expect(patchBodies).toEqual([
        expect.objectContaining({
          grades: [
            expect.objectContaining({
              question_id: 'q-open-1',
              response_id: 'response-1',
              expected_response_revision: 3,
              score: 4,
              feedback: '',
            }),
          ],
        }),
      ])
    })

    await waitFor(() => {
      expect(gradingRowUpdates).toHaveLength(1)
    })
    expect(gradingRowUpdates[0].detail).toMatchObject({
      testId: 'test-1',
      studentId: 'student-1',
      pointsEarned: 4,
      pointsPossible: 5,
      percent: 80,
      gradedOpenResponses: 1,
      ungradedOpenResponses: 0,
    })

    const resultsCalls = (global.fetch as ReturnType<typeof vi.fn>).mock.calls.filter(([input]) =>
      String(input).endsWith('/api/teacher/tests/test-1/results')
    )
    expect(resultsCalls).toHaveLength(1)

    await user.clear(scoreInput)
    await user.type(scoreInput, '5')
    await act(async () => {
      await saveHandler?.()
    })
    await waitFor(() => expect(patchBodies).toHaveLength(2))
    expect(patchBodies[1]).toMatchObject({
      grades: [{
        question_id: 'q-open-1',
        response_id: 'response-1',
        expected_response_revision: 4,
        score: 5,
      }],
    })
  })

  it('preserves and autosaves a student draft across grading selection changes', async () => {
    const payload = makeResultsPayload(null, null)
    const studentTwo: typeof payload.students[number] = {
      ...payload.students[0],
      student_id: 'student-2',
      name: 'Student Two',
      email: 'student2@example.com',
      answers: {
        'q-open-1': {
          ...payload.students[0].answers['q-open-1'],
          response_id: 'response-2',
          response_text: 'Student two response.',
        },
      },
    }
    payload.students.push(studentTwo)
    const patchCalls: Array<{ url: string; body: Record<string, unknown> }> = []

    ;(global.fetch as ReturnType<typeof vi.fn>).mockImplementation(
      (input: RequestInfo | URL, init?: RequestInit) => {
        const url = String(input)
        if (url.endsWith('/api/teacher/tests/test-1/results')) {
          return Promise.resolve({ ok: true, json: async () => payload })
        }
        if (
          url.endsWith('/api/teacher/tests/test-1/students/student-1/grades')
          && init?.method === 'PATCH'
        ) {
          patchCalls.push({
            url,
            body: JSON.parse(String(init.body || '{}')) as Record<string, unknown>,
          })
          return Promise.resolve({
            ok: true,
            json: async () => ({
              saved_count: 1,
              responses: [{ id: 'response-1', revision: 2 }],
            }),
          })
        }
        return Promise.resolve({
          ok: false,
          json: async () => ({ error: `Unhandled fetch: ${url}` }),
        })
      }
    )

    const view = render(
      <TestStudentGradingPanel testId="test-1" selectedStudentId="student-1" />
    )
    await screen.findByText('Water moves to balance concentration.')

    fireEvent.change(screen.getByRole('spinbutton'), { target: { value: '4' } })
    view.rerender(
      <TestStudentGradingPanel testId="test-1" selectedStudentId="student-2" />
    )
    expect(await screen.findByText('Student two response.')).toBeInTheDocument()

    view.rerender(
      <TestStudentGradingPanel testId="test-1" selectedStudentId="student-1" />
    )
    expect(await screen.findByText('Water moves to balance concentration.')).toBeInTheDocument()
    expect(screen.getByRole('spinbutton')).toHaveValue(4)

    await waitFor(() => {
      expect(patchCalls).toHaveLength(1)
    }, { timeout: 2_000 })
    expect(patchCalls[0]).toMatchObject({
      url: '/api/teacher/tests/test-1/students/student-1/grades',
      body: {
        grades: [expect.objectContaining({ response_id: 'response-1', score: 4 })],
      },
    })
  })

  it('renders score inputs for MC and open questions and saves MC overrides', async () => {
    let persistedMcScore = 2
    let persistedOpenScore: number | null = 3
    let persistedOpenFeedback: string | null = 'Solid explanation.'
    const patchCalls: Array<{ url: string; body: Record<string, unknown> }> = []

    ;(global.fetch as ReturnType<typeof vi.fn>).mockImplementation((input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input)
      if (url.endsWith('/api/teacher/tests/test-1/results')) {
        return Promise.resolve({
          ok: true,
          json: async () => makeMixedResultsPayload(
            persistedMcScore,
            persistedOpenScore,
            persistedOpenFeedback
          ),
        })
      }

      if (url.endsWith('/api/teacher/tests/test-1/students/student-1/grades') && init?.method === 'PATCH') {
        const body = JSON.parse(String(init.body || '{}')) as Record<string, unknown>
        patchCalls.push({ url, body })
        const grades = Array.isArray(body.grades) ? (body.grades as Array<Record<string, unknown>>) : []
        const mcGrade = grades.find((grade) => grade.question_id === 'q-mc-1')
        const openGrade = grades.find((grade) => grade.question_id === 'q-open-1')
        if (mcGrade) {
          persistedMcScore = Number(mcGrade.score)
        }
        if (openGrade && openGrade.clear_grade !== true) {
          persistedOpenScore = Number(openGrade.score)
          persistedOpenFeedback = typeof openGrade.feedback === 'string' ? openGrade.feedback : null
        }
        return Promise.resolve({
          ok: true,
          json: async () => ({
            saved_count: grades.length,
            responses: grades.map((grade) => ({
              id: grade.question_id === 'q-mc-1' ? 'response-mc-1' : 'response-open-1',
              revision: 2,
            })),
          }),
        })
      }

      return Promise.resolve({
        ok: false,
        json: async () => ({ error: `Unhandled fetch: ${url}` }),
      })
    })

    let saveHandler: (() => Promise<void>) | null = null
    const user = userEvent.setup()
    render(
      <TestStudentGradingPanel
        testId="test-1"
        selectedStudentId="student-1"
        onRegisterSaveHandler={(handler) => {
          saveHandler = handler
        }}
      />
    )

    const scoreInputs = await screen.findAllByRole('spinbutton')
    expect(scoreInputs).toHaveLength(2)
    expect(screen.queryByText(/pts/i)).not.toBeInTheDocument()

    await user.clear(scoreInputs[0])
    await user.type(scoreInputs[0], '1')

    await act(async () => {
      await saveHandler?.()
    })

    await waitFor(() => {
      expect(patchCalls).toHaveLength(1)
    })
    expect(patchCalls[0]).toMatchObject({
      url: expect.stringContaining('/students/student-1/grades'),
      body: {
        grades: [
          {
            question_id: 'q-mc-1',
            response_id: 'response-mc-1',
            expected_response_revision: 1,
            score: 1,
          },
        ],
      },
    })
  })

  it('shows MC options in original order with compact gutter markers', async () => {
    ;(global.fetch as ReturnType<typeof vi.fn>).mockImplementation((input: RequestInfo | URL) => {
      const url = String(input)
      if (url.endsWith('/api/teacher/tests/test-1/results')) {
        return Promise.resolve({
          ok: true,
          json: async () => makeMixedResultsPayload(0, null, null, { correctOption: 2 }),
        })
      }

      return Promise.resolve({
        ok: false,
        json: async () => ({ error: `Unhandled fetch: ${url}` }),
      })
    })

    render(
      <TestStudentGradingPanel
        testId="test-1"
        selectedStudentId="student-1"
      />
    )

    const optionList = await screen.findByRole('list', { name: 'Multiple choice answer options' })

    expect(screen.queryByText('Student answer')).not.toBeInTheDocument()
    expect(screen.queryByText('Correct answer')).not.toBeInTheDocument()

    const optionRows = within(optionList).getAllByRole('listitem')
    expect(optionRows).toHaveLength(3)
    expect(within(optionRows[0]).getByText('A')).toBeInTheDocument()
    expect(within(optionRows[0]).getByText('3')).toBeInTheDocument()
    expect(within(optionRows[1]).getByText('B')).toBeInTheDocument()
    expect(within(optionRows[1]).getByText('4')).toBeInTheDocument()
    expect(within(optionRows[2]).getByText('C')).toBeInTheDocument()
    expect(within(optionRows[2]).getByText('5')).toBeInTheDocument()
    expect(within(optionRows[1]).getByText('✕')).toHaveClass('text-warning')
    expect(within(optionRows[2]).getByText('✓')).toHaveClass('text-success')
    expect(optionRows[1]).toHaveClass('bg-warning-bg')
    expect(optionRows[2]).toHaveClass('bg-success-bg-muted')
  })

  it('uses only the check marker for correct MC answers', async () => {
    ;(global.fetch as ReturnType<typeof vi.fn>).mockImplementation((input: RequestInfo | URL) => {
      const url = String(input)
      if (url.endsWith('/api/teacher/tests/test-1/results')) {
        return Promise.resolve({
          ok: true,
          json: async () => makeMixedResultsPayload(2, null, null),
        })
      }

      return Promise.resolve({
        ok: false,
        json: async () => ({ error: `Unhandled fetch: ${url}` }),
      })
    })

    render(
      <TestStudentGradingPanel
        testId="test-1"
        selectedStudentId="student-1"
      />
    )

    const optionList = await screen.findByRole('list', { name: 'Multiple choice answer options' })
    const optionRows = within(optionList).getAllByRole('listitem')

    expect(within(optionRows[1]).queryByText('✕')).not.toBeInTheDocument()
    expect(within(optionRows[1]).getByText('✓')).toHaveClass('text-success')
    expect(optionRows[1]).toHaveClass('bg-success-bg-muted')
  })

  it('saves cleared score/feedback as clear_grade through save-all handler', async () => {
    let persistedScore: number | null = 4
    let persistedFeedback: string | null = 'Nice work'
    const patchBodies: Array<Record<string, unknown>> = []

    ;(global.fetch as ReturnType<typeof vi.fn>).mockImplementation((input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input)
      if (url.endsWith('/api/teacher/tests/test-1/results')) {
        return Promise.resolve({
          ok: true,
          json: async () => makeResultsPayload(persistedScore, persistedFeedback),
        })
      }
      if (url.endsWith('/api/teacher/tests/test-1/students/student-1/grades') && init?.method === 'PATCH') {
        const body = JSON.parse(String(init.body || '{}')) as Record<string, unknown>
        patchBodies.push(body)
        persistedScore = null
        persistedFeedback = null
        return Promise.resolve({
          ok: true,
          json: async () => ({
            saved_count: 1,
            responses: [{ id: 'response-1', revision: 2 }],
          }),
        })
      }
      return Promise.resolve({
        ok: false,
        json: async () => ({ error: `Unhandled fetch: ${url}` }),
      })
    })

    let saveHandler: (() => Promise<void>) | null = null
    const user = userEvent.setup()
    render(
      <TestStudentGradingPanel
        testId="test-1"
        selectedStudentId="student-1"
        onRegisterSaveHandler={(handler) => {
          saveHandler = handler
        }}
      />
    )

    const scoreInput = await screen.findByRole('spinbutton')
    const feedbackInput = screen.getByRole('textbox')
    await user.clear(scoreInput)
    await user.clear(feedbackInput)

    await act(async () => {
      await saveHandler?.()
    })

    await waitFor(() => {
      expect(patchBodies).toEqual([
        {
          grades: [{
            question_id: 'q-open-1',
            response_id: 'response-1',
            expected_response_revision: 1,
            clear_grade: true,
          }],
        },
      ])
    })
  })

  it('clears the comment box when refreshed work is returned, preserving sent feedback on score edits', async () => {
    const payload = makeResultsPayload(2, 'Sent test comment')
    let returned = false
    const fetchMock = global.fetch as ReturnType<typeof vi.fn>
    fetchMock.mockImplementation((_input: RequestInfo | URL, init?: RequestInit) => Promise.resolve({
      ok: true,
      json: async () => init?.method === 'PATCH'
        ? { responses: [{ id: 'response-1', revision: 2 }] }
        : { ...payload, students: payload.students.map((student) => ({ ...student, status: returned ? 'returned' : 'submitted' })) },
    }))
    let saveHandler: (() => Promise<void>) | null = null
    const register = (handler: (() => Promise<void>) | null) => { saveHandler = handler }
    const { rerender } = render(<TestStudentGradingPanel testId="test-1" selectedStudentId="student-1" refreshToken={0} onRegisterSaveHandler={register} />)
    expect(await screen.findByRole('textbox')).toHaveValue('Sent test comment')
    returned = true
    rerender(<TestStudentGradingPanel testId="test-1" selectedStudentId="student-1" refreshToken={1} onRegisterSaveHandler={register} />)
    await waitFor(() => expect(screen.getByRole('textbox')).toHaveValue(''))
    expect(screen.getByText('Sent test comment')).toBeInTheDocument()
    expect(screen.getByPlaceholderText('Leave a comment...')).toBeInTheDocument()
    fireEvent.change(screen.getByRole('spinbutton', { name: 'Q1 score' }), { target: { value: '4' } })
    await act(async () => { await saveHandler?.() })
    const patch = fetchMock.mock.calls.find(([, init]) => init?.method === 'PATCH')
    expect(JSON.parse(String(patch?.[1]?.body)).grades[0]).toMatchObject({ score: 4, feedback: 'Sent test comment' })
    expect(screen.getByRole('textbox')).toHaveValue('')
    fireEvent.change(screen.getByRole('textbox'), { target: { value: 'New comment' } })
    expect(screen.getByRole('textbox')).toHaveValue('New comment')
  })

  it.each(['success', 'failure', 'typing'] as const)('handles %s when saving a new comment on returned test work', async (outcome) => {
    const payload = makeResultsPayload(5, 'Already sent')
    const patchResponse = deferred<any>()
    const fetchMock = global.fetch as ReturnType<typeof vi.fn>
    fetchMock.mockImplementation((_input: RequestInfo | URL, init?: RequestInit) => init?.method === 'PATCH'
      ? patchResponse.promise
      : Promise.resolve({ ok: true, json: async () => ({ ...payload, students: payload.students.map((student) => ({ ...student, status: 'returned' })) }) }))
    let saveHandler: (() => Promise<void>) | null = null
    const register = (handler: (() => Promise<void>) | null) => { saveHandler = handler }
    render(<TestStudentGradingPanel testId="test-1" selectedStudentId="student-1" onRegisterSaveHandler={register} />)
    const input = await screen.findByRole('textbox')
    fireEvent.change(input, { target: { value: 'New comment' } })
    let saving: Promise<void> | undefined
    act(() => { saving = saveHandler?.() })
    if (outcome === 'typing') fireEvent.change(input, { target: { value: 'New comment still being edited' } })
    await act(async () => {
      patchResponse.resolve({ ok: outcome !== 'failure', json: async () => outcome === 'failure'
        ? { error: 'Save failed' }
        : { responses: [{ id: 'response-1', revision: 2 }] } })
      await saving
    })
    expect(input).toHaveValue(outcome === 'success' ? '' : outcome === 'typing' ? 'New comment still being edited' : 'New comment')
    if (outcome === 'success') expect(screen.getByText('New comment')).toBeInTheDocument()
    if (outcome === 'failure') expect(screen.getByText('Save failed')).toBeInTheDocument()
  })

  it('cancels an unsent returned-work comment without erasing sent feedback, including later score saves', async () => {
    const payload = makeResultsPayload(5, 'Already sent')
    const fetchMock = global.fetch as ReturnType<typeof vi.fn>
    fetchMock.mockImplementation((_input: RequestInfo | URL, init?: RequestInit) => Promise.resolve({
      ok: true, json: async () => init?.method === 'PATCH'
        ? { responses: [{ id: 'response-1', revision: 2 }] }
        : { ...payload, students: payload.students.map(student => ({ ...student, status: 'returned' })) },
    }))
    let saveHandler: (() => Promise<void>) | null = null
    render(<TestStudentGradingPanel testId="test-1" selectedStudentId="student-1" onRegisterSaveHandler={handler => { saveHandler = handler }} />)
    const input = await screen.findByRole('textbox')
    fireEvent.change(input, { target: { value: 'Cancelled comment' } })
    fireEvent.change(input, { target: { value: '' } })
    await act(async () => { await new Promise(resolve => setTimeout(resolve, 1000)) })
    expect(fetchMock.mock.calls.filter(([, init]) => init?.method === 'PATCH')).toHaveLength(0)
    fireEvent.change(screen.getByRole('spinbutton', { name: 'Q1 score' }), { target: { value: '4' } })
    await act(async () => { await saveHandler?.() })
    const patch = fetchMock.mock.calls.find(([, init]) => init?.method === 'PATCH')
    expect(JSON.parse(String(patch?.[1]?.body)).grades[0]).toMatchObject({ score: 4, feedback: 'Already sent' })
    expect(input).toHaveValue('')
  })

  it('keeps newly sent feedback when the next draft is erased during an in-flight save', async () => {
    const payload = makeResultsPayload(5, 'Already sent')
    const patchResponse = deferred<any>()
    const fetchMock = global.fetch as ReturnType<typeof vi.fn>
    fetchMock.mockImplementation((_input: RequestInfo | URL, init?: RequestInit) => init?.method === 'PATCH'
      ? patchResponse.promise
      : Promise.resolve({ ok: true, json: async () => ({ ...payload, students: payload.students.map(student => ({ ...student, status: 'returned' })) }) }))
    let saveHandler: (() => Promise<void>) | null = null
    render(<TestStudentGradingPanel testId="test-1" selectedStudentId="student-1" onRegisterSaveHandler={handler => { saveHandler = handler }} />)
    const input = await screen.findByRole('textbox')
    fireEvent.change(input, { target: { value: 'New sent comment' } })
    let saving: Promise<void> | undefined
    act(() => { saving = saveHandler?.() })
    fireEvent.change(input, { target: { value: 'Cancelled next comment' } })
    fireEvent.change(input, { target: { value: '' } })
    await act(async () => {
      patchResponse.resolve({ ok: true, json: async () => ({ responses: [{ id: 'response-1', revision: 2 }] }) })
      await saving
    })
    await act(async () => { await new Promise(resolve => setTimeout(resolve, 1000)) })
    expect(fetchMock.mock.calls.filter(([, init]) => init?.method === 'PATCH')).toHaveLength(1)
    expect(input).toHaveValue('')
    expect(screen.getByText('New sent comment')).toBeInTheDocument()
    fireEvent.change(screen.getByRole('spinbutton', { name: 'Q1 score' }), { target: { value: '4' } })
    await act(async () => { await saveHandler?.() })
    const patches = fetchMock.mock.calls.filter(([, init]) => init?.method === 'PATCH')
    expect(JSON.parse(String(patches[1]?.[1]?.body)).grades[0]).toMatchObject({ score: 4, feedback: 'New sent comment' })
  })

  it.each(['cancel', 'score', 'new-comment'] as const)('reconciles %s after a returned-comment save conflicts with newer sent feedback', async (edit) => {
    const conflictResponse = deferred<any>()
    let resultsReads = 0
    let patchCount = 0
    const fetchMock = global.fetch as ReturnType<typeof vi.fn>
    fetchMock.mockImplementation((_input: RequestInfo | URL, init?: RequestInit) => {
      if (init?.method === 'PATCH') {
        patchCount += 1
        return patchCount === 1 ? conflictResponse.promise
          : Promise.resolve({ ok: true, json: async () => ({ responses: [{ id: 'response-1', revision: 3 }] }) })
      }
      resultsReads += 1
      const payload = makeResultsPayload(5, resultsReads === 1 ? 'Original sent' : 'Newer sent elsewhere', resultsReads)
      return Promise.resolve({ ok: true, json: async () => ({ ...payload, students: payload.students.map(student => ({ ...student, status: 'returned' })) }) })
    })
    let saveHandler: (() => Promise<void>) | null = null
    render(<TestStudentGradingPanel testId="test-1" selectedStudentId="student-1" onRegisterSaveHandler={handler => { saveHandler = handler }} />)
    const input = await screen.findByRole('textbox')
    fireEvent.change(input, { target: { value: 'In-flight comment' } })
    let saving: Promise<void> | undefined
    act(() => { saving = saveHandler?.() })
    fireEvent.change(input, { target: { value: edit === 'new-comment' ? 'New local comment' : '' } })
    if (edit !== 'cancel') fireEvent.change(screen.getByRole('spinbutton', { name: 'Q1 score' }), { target: { value: '4' } })
    await act(async () => {
      conflictResponse.resolve({ ok: false, status: 409, json: async () => ({ error: 'Grades changed' }) })
      await saving
    })
    await act(async () => { await new Promise(resolve => setTimeout(resolve, 1400)) })
    const patches = fetchMock.mock.calls.filter(([, init]) => init?.method === 'PATCH')
    expect(patches).toHaveLength(edit === 'cancel' ? 1 : 2)
    if (edit === 'cancel') {
      expect(screen.getByText('Newer sent elsewhere')).toBeInTheDocument()
    } else {
      expect(JSON.parse(String(patches[1][1]?.body)).grades[0]).toMatchObject({
        score: 4, feedback: edit === 'score' ? 'Newer sent elsewhere' : 'New local comment', expected_response_revision: 2,
      })
    }
    expect(input).toHaveValue('')
  })

  it('allows clearing a returned grade while its comment composer is empty', async () => {
    const payload = makeResultsPayload(5, 'Already sent')
    const fetchMock = global.fetch as ReturnType<typeof vi.fn>
    fetchMock.mockImplementation((_input: RequestInfo | URL, init?: RequestInit) => Promise.resolve({
      ok: true, json: async () => init?.method === 'PATCH'
        ? { responses: [{ id: 'response-1', revision: 2 }] }
        : { ...payload, students: payload.students.map(student => ({ ...student, status: 'returned' })) },
    }))
    let saveHandler: (() => Promise<void>) | null = null
    render(<TestStudentGradingPanel testId="test-1" selectedStudentId="student-1" onRegisterSaveHandler={handler => { saveHandler = handler }} />)
    await screen.findByRole('textbox')
    fireEvent.change(screen.getByRole('spinbutton', { name: 'Q1 score' }), { target: { value: '' } })
    await act(async () => { await saveHandler?.() })
    const patch = fetchMock.mock.calls.find(([, init]) => init?.method === 'PATCH')
    expect(JSON.parse(String(patch?.[1]?.body)).grades[0]).toMatchObject({ clear_grade: true })
    expect(screen.getByRole('textbox')).toHaveValue('')
    expect(screen.queryByText('Already sent')).not.toBeInTheDocument()
  })

  it('opens returned test work with an empty comment box without saving a blank over sent feedback', async () => {
    const payload = makeResultsPayload(5, 'Already sent')
    const fetchMock = global.fetch as ReturnType<typeof vi.fn>
    fetchMock.mockResolvedValue({ ok: true, json: async () => ({ ...payload, students: payload.students.map((student) => ({ ...student, status: 'returned' })) }) })
    render(<TestStudentGradingPanel testId="test-1" selectedStudentId="student-1" />)
    expect(await screen.findByRole('textbox')).toHaveValue('')
    expect(screen.getByText('Already sent')).toBeInTheDocument()
    await act(async () => { await new Promise((resolve) => setTimeout(resolve, 1000)) })
    expect(fetchMock).toHaveBeenCalledTimes(1)
  })

  it('reloads results when refreshToken changes', async () => {
    const fetchMock = global.fetch as ReturnType<typeof vi.fn>
    fetchMock
      .mockResolvedValueOnce({
        ok: true,
        json: async () => makeResultsPayload(2, 'Initial feedback'),
      })
      .mockResolvedValueOnce({
        ok: true,
        json: async () => makeResultsPayload(5, 'Updated feedback'),
      })

    const { rerender } = render(
      <TestStudentGradingPanel
        testId="test-1"
        selectedStudentId="student-1"
        refreshToken={0}
      />
    )

    await screen.findByDisplayValue('2')
    await screen.findByDisplayValue('Initial feedback')

    rerender(
      <TestStudentGradingPanel
        testId="test-1"
        selectedStudentId="student-1"
        refreshToken={1}
      />
    )

    await screen.findByDisplayValue('5')
    await screen.findByDisplayValue('Updated feedback')
    expect(fetchMock).toHaveBeenCalledTimes(2)
  })

  it('autosaves feedback with debounce instead of per keypress', async () => {
    const patchBodies: Array<Record<string, unknown>> = []

    ;(global.fetch as ReturnType<typeof vi.fn>).mockImplementation((input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input)
      if (url.endsWith('/api/teacher/tests/test-1/results')) {
        return Promise.resolve({
          ok: true,
          json: async () => makeResultsPayload(null, null),
        })
      }
      if (url.endsWith('/api/teacher/tests/test-1/students/student-1/grades') && init?.method === 'PATCH') {
        patchBodies.push(JSON.parse(String(init.body || '{}')) as Record<string, unknown>)
        return Promise.resolve({
          ok: true,
          json: async () => ({
            saved_count: 1,
            responses: [{ id: 'response-1', revision: 2 }],
          }),
        })
      }
      return Promise.resolve({
        ok: false,
        json: async () => ({ error: `Unhandled fetch: ${url}` }),
      })
    })

    render(
      <TestStudentGradingPanel
        testId="test-1"
        selectedStudentId="student-1"
      />
    )

    const scoreInput = await screen.findByRole('spinbutton')
    const feedbackInput = screen.getByRole('textbox')

    fireEvent.change(scoreInput, { target: { value: '4' } })
    fireEvent.change(feedbackInput, { target: { value: 'Great' } })
    fireEvent.change(feedbackInput, { target: { value: 'Great detail.' } })

    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 800))
    })
    expect(patchBodies).toHaveLength(0)

    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 600))
    })

    await waitFor(() => {
      expect(patchBodies).toHaveLength(1)
    })
    expect(patchBodies[0]).toMatchObject({
      grades: [
        {
          question_id: 'q-open-1',
          response_id: 'response-1',
          expected_response_revision: 1,
          score: 4,
          feedback: 'Great detail.',
        },
      ],
    })
  })

  it('preserves edits entered while a grade save is in flight', async () => {
    const patchResponse = deferred<{
      ok: boolean
      json: () => Promise<{ saved_count: number; responses: Array<{ id: string; revision: number }> }>
    }>()
    ;(global.fetch as ReturnType<typeof vi.fn>).mockImplementation(
      (input: RequestInfo | URL, init?: RequestInit) => {
        const url = String(input)
        if (url.endsWith('/api/teacher/tests/test-1/results')) {
          return Promise.resolve({
            ok: true,
            json: async () => makeResultsPayload(null, null),
          })
        }
        if (url.endsWith('/api/teacher/tests/test-1/students/student-1/grades') && init?.method === 'PATCH') {
          return patchResponse.promise
        }
        return Promise.resolve({
          ok: false,
          json: async () => ({ error: `Unhandled fetch: ${url}` }),
        })
      },
    )

    let saveHandler: (() => Promise<void>) | null = null
    render(
      <TestStudentGradingPanel
        testId="test-1"
        selectedStudentId="student-1"
        onRegisterSaveHandler={(handler) => {
          saveHandler = handler
        }}
      />,
    )

    const scoreInput = await screen.findByRole('spinbutton')
    fireEvent.change(scoreInput, { target: { value: '4' } })
    await waitFor(() => expect(saveHandler).not.toBeNull())

    let savePromise: Promise<void> | undefined
    await act(async () => {
      savePromise = saveHandler?.()
      await Promise.resolve()
    })
    fireEvent.change(scoreInput, { target: { value: '5' } })
    patchResponse.resolve({
      ok: true,
      json: async () => ({
        saved_count: 1,
        responses: [{ id: 'response-1', revision: 2 }],
      }),
    })
    await act(async () => {
      await savePromise
    })

    expect(scoreInput).toHaveValue(5)
  })

  it('reloads a conflicting revision, preserves the draft, and autosaves it again', async () => {
    let resultsRevision = 1
    let resultsScore: number | null = null
    const patchBodies: Array<Record<string, unknown>> = []

    ;(global.fetch as ReturnType<typeof vi.fn>).mockImplementation(
      (input: RequestInfo | URL, init?: RequestInit) => {
        const url = String(input)
        if (url.endsWith('/api/teacher/tests/test-1/results')) {
          return Promise.resolve({
            ok: true,
            status: 200,
            json: async () => makeResultsPayload(resultsScore, null, resultsRevision),
          })
        }
        if (url.endsWith('/api/teacher/tests/test-1/students/student-1/grades') && init?.method === 'PATCH') {
          const body = JSON.parse(String(init.body || '{}')) as Record<string, unknown>
          patchBodies.push(body)
          if (patchBodies.length === 1) {
            resultsRevision = 2
            resultsScore = 3
            return Promise.resolve({
              ok: false,
              status: 409,
              json: async () => ({ error: 'Test response grade changed; reload and retry' }),
            })
          }
          resultsRevision = 3
          resultsScore = 4
          return Promise.resolve({
            ok: true,
            status: 200,
            json: async () => ({
              saved_count: 1,
              responses: [{ id: 'response-1', revision: resultsRevision }],
            }),
          })
        }
        return Promise.resolve({
          ok: false,
          status: 404,
          json: async () => ({ error: `Unhandled fetch: ${url}` }),
        })
      },
    )

    render(
      <TestStudentGradingPanel
        testId="test-1"
        selectedStudentId="student-1"
      />,
    )

    const scoreInput = await screen.findByRole('spinbutton')
    fireEvent.change(scoreInput, { target: { value: '4' } })

    await waitFor(() => expect(patchBodies).toHaveLength(2), { timeout: 4000 })
    expect(patchBodies[0]).toMatchObject({
      grades: [expect.objectContaining({ expected_response_revision: 1, score: 4 })],
    })
    expect(patchBodies[1]).toMatchObject({
      grades: [expect.objectContaining({ expected_response_revision: 2, score: 4 })],
    })
    expect(scoreInput).toHaveValue(4)
  })

  it('preserves a submitted draft changed back to its baseline during conflict reload', async () => {
    let resultsRevision = 1
    let resultsScore: number | null = 1
    const conflictResponse = deferred<{
      ok: boolean
      status: number
      json: () => Promise<{ error: string }>
    }>()

    ;(global.fetch as ReturnType<typeof vi.fn>).mockImplementation(
      (input: RequestInfo | URL, init?: RequestInit) => {
        const url = String(input)
        if (url.endsWith('/api/teacher/tests/test-1/results')) {
          return Promise.resolve({
            ok: true,
            status: 200,
            json: async () => makeResultsPayload(resultsScore, null, resultsRevision),
          })
        }
        if (url.endsWith('/api/teacher/tests/test-1/students/student-1/grades') && init?.method === 'PATCH') {
          return conflictResponse.promise
        }
        return Promise.resolve({
          ok: false,
          status: 404,
          json: async () => ({ error: `Unhandled fetch: ${url}` }),
        })
      },
    )

    let saveHandler: (() => Promise<void>) | null = null
    render(
      <TestStudentGradingPanel
        testId="test-1"
        selectedStudentId="student-1"
        onRegisterSaveHandler={(handler) => {
          saveHandler = handler
        }}
      />,
    )

    const scoreInput = await screen.findByRole('spinbutton')
    fireEvent.change(scoreInput, { target: { value: '4' } })
    await waitFor(() => expect(saveHandler).not.toBeNull())

    let savePromise: Promise<void> | undefined
    await act(async () => {
      savePromise = saveHandler?.()
      await Promise.resolve()
    })
    fireEvent.change(scoreInput, { target: { value: '1' } })
    resultsRevision = 2
    resultsScore = 3
    conflictResponse.resolve({
      ok: false,
      status: 409,
      json: async () => ({ error: 'Test response grade changed; reload and retry' }),
    })
    await act(async () => {
      await savePromise
    })

    expect(scoreInput).toHaveValue(1)
  })

  it('stops automatic autosave after a second consecutive revision conflict', async () => {
    let resultsRevision = 1
    const patchBodies: Array<Record<string, unknown>> = []

    ;(global.fetch as ReturnType<typeof vi.fn>).mockImplementation(
      (input: RequestInfo | URL, init?: RequestInit) => {
        const url = String(input)
        if (url.endsWith('/api/teacher/tests/test-1/results')) {
          return Promise.resolve({
            ok: true,
            status: 200,
            json: async () => makeResultsPayload(2, null, resultsRevision),
          })
        }
        if (url.endsWith('/api/teacher/tests/test-1/students/student-1/grades') && init?.method === 'PATCH') {
          patchBodies.push(JSON.parse(String(init.body || '{}')) as Record<string, unknown>)
          resultsRevision += 1
          return Promise.resolve({
            ok: false,
            status: 409,
            json: async () => ({ error: 'Test response grade changed; reload and retry' }),
          })
        }
        return Promise.resolve({
          ok: false,
          status: 404,
          json: async () => ({ error: `Unhandled fetch: ${url}` }),
        })
      },
    )

    render(
      <TestStudentGradingPanel
        testId="test-1"
        selectedStudentId="student-1"
      />,
    )

    const scoreInput = await screen.findByRole('spinbutton')
    fireEvent.change(scoreInput, { target: { value: '4' } })

    await screen.findByText(/Grades changed again/gi, {}, { timeout: 5000 })
    expect(patchBodies).toHaveLength(2)
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 1400))
    })
    expect(patchBodies).toHaveLength(2)
    expect(scoreInput).toHaveValue(4)
  })
})
