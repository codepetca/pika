import { getTodayInToronto } from '@/lib/timezone'
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { render, screen, fireEvent, waitFor, act, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { StrictMode, useEffect, useState, type ReactNode } from 'react'
import type { TestResultsReader } from '@/lib/test-results-reader'
import { TeacherTestsTab } from '@/app/classrooms/[classroomId]/TeacherTestsTab'
import { AppMessageProvider, TooltipProvider } from '@/ui'
import { TEACHER_TESTS_UPDATED_EVENT, TEACHER_TEST_GRADING_ROW_UPDATED_EVENT } from '@/lib/events'
import { createMockClassroom, createMockTest } from '../helpers/mocks'
import { fetchJSONWithCache, invalidateCachedJSON } from '@/lib/request-cache'
import type { Classroom, TestAssessmentWithStats } from '@/types'
import type { DragEndEvent } from '@dnd-kit/core'
import { contextualTestPublicationRequestSchema } from '@/lib/validations/contextual-test-publication'
import { contextualTestReorderRequestSchema } from '@/lib/validations/contextual-test-reorder'

const dragCapture = vi.hoisted(() => ({ end: undefined as ((event: DragEndEvent) => Promise<void>) | undefined }))
vi.mock('@dnd-kit/core', async (importOriginal) => {
  const original = await importOriginal<typeof import('@dnd-kit/core')>()
  return { ...original, DndContext: (props: React.ComponentProps<typeof original.DndContext>) => {
    dragCapture.end = props.onDragEnd as typeof dragCapture.end
    return <original.DndContext {...props} />
  } }
})

vi.mock('@/components/ClassroomBlueprintDraftSource', () => ({
  ClassroomBlueprintDraftSource: () => null,
}))

const { setOpenMock, gradingSaveCallbacks, inspectorReads } = vi.hoisted(() => ({
  setOpenMock: vi.fn(),
  inspectorReads: { enabled: false },
  gradingSaveCallbacks: new Map<string, ((state: {
    canSave: boolean
    isSaving: boolean
    status: 'idle' | 'unsaved' | 'saving' | 'saved'
    testId: string
    studentId: string | null
  }) => void)>(),
}))
const mockInvalidateGradebookForClassroom = vi.hoisted(() => vi.fn())

vi.mock('@/components/layout', () => ({
  useRightSidebar: () => ({ setOpen: setOpenMock }),
}))

vi.mock('@/lib/gradebook-cache', () => ({
  invalidateGradebookForClassroom: mockInvalidateGradebookForClassroom,
}))

vi.mock('@/components/TestDetailPanel', () => ({
  TestDetailPanel: ({
    classroomName,
    test,
    testQuestionLayout,
    showPreviewButton,
    showResultsTab,
    onPendingMarkdownImportChange,
    onSaveStatusChange,
    onRequestTestPreview,
    onDraftSummaryChange,
    onTestUpdate,
    onDraftPristineCheckReady,
    initialSplitView,
    onRequestClose,
    onRequestDelete,
    onRequestPublish,
    generatedTitleLabel,
  }: {
    classroomName?: string
    test?: TestAssessmentWithStats
    testQuestionLayout?: string
    showPreviewButton?: boolean
    showResultsTab?: boolean
    onPendingMarkdownImportChange?: (pending: boolean) => void
    onSaveStatusChange?: (status: 'saved' | 'saving' | 'unsaved') => void
    onRequestTestPreview?: (preview: { testId: string; title: string }) => void
    onDraftSummaryChange?: (update: {
      title: string
      show_results: boolean
      questions_count: number
    }) => void
    onTestUpdate?: (update?: {
      title: string
      show_results: boolean
      questions_count: number
    }) => void
    onDraftPristineCheckReady?: (
      check: (() => { isPristine: boolean; draftVersion: number; testUpdatedAt: string }) | null
    ) => void
    initialSplitView?: 'edit' | 'markdown'
    onRequestClose?: () => void
    onRequestDelete?: () => void
    onRequestPublish?: () => void
    generatedTitleLabel?: string
  }) => {
    if (!test) throw new Error('Mock TestDetailPanel requires test')
    const [pendingMarkdown, setPendingMarkdown] = useState(false)
    const [markdownView, setMarkdownView] = useState(initialSplitView === 'markdown')
    const displayedTitle = /^Untitled(?:\s+\d{4}-\d{2}-\d{2}(?:\s+\d{2}:\d{2}:\d{2})?)?$/.test(test.title)
      ? generatedTitleLabel || 'Untitled'
      : test.title
    onDraftPristineCheckReady?.(() => ({
      isPristine: (
        displayedTitle === (generatedTitleLabel || 'Untitled')
        && (test.stats.questions_count || 0) === 0
        && (test.documents || []).length === 0
        && test.show_results === false
      ),
      draftVersion: 4,
      testUpdatedAt: test.updated_at,
    }))

    return (
      <>
        <div
          data-testid="mock-test-detail"
          data-classroom-name={classroomName}
          data-question-layout={testQuestionLayout}
          data-editor-view={markdownView ? 'markdown' : 'edit'}
          data-show-preview={String(showPreviewButton)}
          data-show-results={String(showResultsTab)}
        >
          {onRequestDelete && <button type="button" onClick={onRequestDelete}>Delete test</button>}
          Detail for {test.title}
          {testQuestionLayout === 'split' ? <label>Title<input value={displayedTitle} readOnly /></label> : null}
          {testQuestionLayout === 'split' ? (
            <button type="button" aria-pressed={markdownView} onClick={() => setMarkdownView((current) => !current)}>
              Markdown
            </button>
          ) : null}
          {showPreviewButton || testQuestionLayout === 'split' ? (
            <button
              type="button"
              disabled={pendingMarkdown}
              onClick={() => onRequestTestPreview?.({ testId: test.id, title: test.title })}
            >
              Preview
            </button>
          ) : null}
          {testQuestionLayout === 'split' ? (
            <>
              {test.status === 'draft' ? (
                <button type="button" disabled={pendingMarkdown} onClick={onRequestPublish}>Publish</button>
              ) : null}
              <button type="button" onClick={onRequestClose}>Close</button>
            </>
          ) : null}
          <button
            type="button"
            onClick={() => {
              setPendingMarkdown(true)
              onPendingMarkdownImportChange?.(true)
            }}
          >
            Mark pending markdown
          </button>
          <button
            type="button"
            onClick={() => {
              setPendingMarkdown(false)
              onPendingMarkdownImportChange?.(false)
            }}
          >
            Clear pending markdown
          </button>
          <button type="button" onClick={() => onSaveStatusChange?.('unsaved')}>
            Mark editor unsaved
          </button>
          <button type="button" onClick={() => onSaveStatusChange?.('saved')}>
            Mark editor saved
          </button>
          <button
            type="button"
            onClick={() =>
              onDraftSummaryChange?.({
                title: `${test.title} Draft`,
                show_results: false,
                questions_count: 0,
              })
            }
          >
            Simulate draft change
          </button>
          <button
            type="button"
            onClick={() =>
              onTestUpdate?.({
                title: `${test.title} Updated`,
                show_results: false,
                questions_count: 0,
              })
            }
          >
            Simulate autosave update
          </button>
        </div>
      </>
    )
  },
}))

vi.mock('@/components/TestStudentGradingPanel', () => ({
  TestStudentGradingPanel: ({
    testId,
    selectedStudentId,
    resultsReader,
    refreshToken,
    onSaveStateChange,
  }: {
    testId: string
    selectedStudentId: string | null
    resultsReader?: TestResultsReader
    refreshToken?: number
    onSaveStateChange?: (state: {
      canSave: boolean
      isSaving: boolean
      status: 'idle' | 'unsaved' | 'saving' | 'saved'
      testId: string
      studentId: string | null
    }) => void
  }) => {
    const [inspectorScore, setInspectorScore] = useState<number | null>(null)
    useEffect(() => {
      if (inspectorReads.enabled) {
        if (!resultsReader) throw new Error('Missing workspace results reader')
        let disposed = false
        void resultsReader.read(`/api/teacher/tests/${testId}/results`).then(({ data }) => {
          if (!disposed) setInspectorScore((data as { students: Array<{ points_earned: number }> }).students[0]?.points_earned ?? null)
        })
        return () => { disposed = true }
      }
    }, [refreshToken, resultsReader, testId])
    useEffect(() => {
      if (!selectedStudentId || !onSaveStateChange) return
      gradingSaveCallbacks.set(selectedStudentId, onSaveStateChange)
      onSaveStateChange({
        canSave: false,
        isSaving: false,
        status: 'idle',
        testId,
        studentId: selectedStudentId,
      })
      return () => {
        if (gradingSaveCallbacks.get(selectedStudentId) === onSaveStateChange) {
          gradingSaveCallbacks.delete(selectedStudentId)
        }
      }
    }, [onSaveStateChange, selectedStudentId, testId])

    return (
      <div data-testid="mock-test-grading-panel">
        {inspectorReads.enabled ? <span>Inspector points: {inspectorScore}</span> : null}
        Grading panel for {testId}:{selectedStudentId || 'none'}
        <button
          type="button"
          onClick={() => onSaveStateChange?.({
            canSave: true,
            isSaving: false,
            status: 'unsaved',
            testId,
            studentId: selectedStudentId,
          })}
        >
          Mark grades unsaved
        </button>
        <button
          type="button"
          onClick={() => onSaveStateChange?.({
            canSave: false,
            isSaving: true,
            status: 'saving',
            testId,
            studentId: selectedStudentId,
          })}
        >
          Mark grades saving
        </button>
        <button
          type="button"
          onClick={() => onSaveStateChange?.({
            canSave: false,
            isSaving: false,
            status: 'saved',
            testId,
            studentId: selectedStudentId,
          })}
        >
          Mark grades saved
        </button>
      </div>
    )
  },
}))

function Wrapper({ children }: { children: ReactNode }) {
  return (
    <AppMessageProvider>
      <TooltipProvider>{children}</TooltipProvider>
    </AppMessageProvider>
  )
}

function makeTest(overrides: Partial<TestAssessmentWithStats> = {}): TestAssessmentWithStats {
  const base = createMockTest({
    assessment_type: 'test',
    status: 'active',
    ...overrides,
  })
  return {
    ...base,
    assessment_type: 'test',
    test_date: getTodayInToronto(),
    stats: { total_students: 10, responded: 5, questions_count: 3 },
    ...overrides,
  } as TestAssessmentWithStats
}

function listFetchCalls(fetchMock: ReturnType<typeof vi.fn>) {
  return fetchMock.mock.calls.filter(
    ([url]: [string]) =>
      typeof url === 'string' && url.includes('/api/teacher/tests') && url.includes('?classroom_id=')
  )
}

function resultsFetchCalls(fetchMock: ReturnType<typeof vi.fn>) {
  return fetchMock.mock.calls.filter(
    ([url]: [string]) => typeof url === 'string' && url.includes('/api/teacher/tests/') && url.endsWith('/results')
  )
}

function makeGradingStudent(overrides: Record<string, unknown> = {}) {
  return {
    student_id: 'student-1',
    name: 'Alice Zephyr',
    first_name: 'Alice',
    last_name: 'Zephyr',
    email: 'alice@example.com',
    status: 'submitted',
    submitted_at: null,
    last_activity_at: '2026-04-17T18:15:00.000Z',
    points_earned: 3,
    points_possible: 5,
    percent: 60,
    graded_open_responses: 0,
    ungraded_open_responses: 1,
    focus_summary: {
      away_count: 1,
      away_total_seconds: 45,
      route_exit_attempts: 1,
      window_unmaximize_attempts: 0,
    },
    ...overrides,
  }
}

function makeTestAiRun(overrides: Record<string, unknown> = {}) {
  return {
    id: 'run-1', test_id: 'test-1', status: 'running', model: null,
    prompt_guideline_override: null, requested_count: 18, eligible_student_count: 18,
    queued_response_count: 90, processed_count: 0, completed_count: 0,
    skipped_unanswered_count: 0, skipped_already_graded_count: 0, failed_count: 0,
    pending_count: 90, next_retry_at: null, error_samples: [], started_at: null,
    completed_at: null, created_at: '2026-10-08T12:00:00Z',
    ...overrides,
  }
}

function makeResultsResponse(overrides?: {
  testId?: string
  testTitle?: string
  students?: Array<Record<string, unknown>>
  questions?: Array<Record<string, unknown>>
  testStatus?: TestAssessmentWithStats['status']
  activeRun?: Record<string, unknown> | null
}) {
  const testSummary = {
    id: overrides?.testId ?? 'test-1',
    title: overrides?.testTitle ?? 'Unit Test',
    status: overrides?.testStatus ?? 'active',
    grading_finalized_at: null,
  }

  return {
    ok: true,
    json: async () => ({
      test: testSummary,
      questions:
        overrides?.questions ?? [
          {
            id: 'q1',
            question_type: 'open_response',
            response_monospace: false,
            points: 5,
          },
        ],
      students:
        overrides?.students ?? [makeGradingStudent()],
      active_ai_grading_run: overrides?.activeRun ?? null,
    }),
  }
}

describe('TeacherTestsTab', () => {
  const classroom = createMockClassroom()
  const secondClassroom = createMockClassroom({ id: 'classroom-2', title: 'Second Classroom' })
  let fetchMock: ReturnType<typeof vi.fn>
  let summaryFetchMock: ReturnType<typeof vi.fn>

  beforeEach(() => {
    localStorage.removeItem('teacher-tests:reverse-order:v1')
    invalidateCachedJSON(`teacher-tests:${classroom.id}`)
    invalidateCachedJSON(`teacher-tests:${secondClassroom.id}`)
    invalidateCachedJSON('teacher-test-detail:test-1')
    fetchMock = vi.fn()
    summaryFetchMock = vi.fn().mockResolvedValue({ ok: false, json: async () => ({}) })
    vi.stubGlobal('fetch', vi.fn((input: RequestInfo | URL, init?: RequestInit) => {
      if (String(input).endsWith('/paper/review') && !init?.method) {
        return Promise.resolve(Response.json({ enabled: false, has_paper: false }))
      }
      return String(input).includes('/tests/summary?') ? summaryFetchMock(input, init) : fetchMock(input, init)
    }))
    setOpenMock.mockReset()
    mockInvalidateGradebookForClassroom.mockClear()
    gradingSaveCallbacks.clear()
    inspectorReads.enabled = false
  })

  afterEach(() => {
    window.localStorage.clear()
    invalidateCachedJSON(`teacher-tests:${classroom.id}`)
    invalidateCachedJSON(`teacher-tests:${secondClassroom.id}`)
    invalidateCachedJSON('teacher-test-detail:test-1')
    vi.useRealTimers()
    vi.unstubAllGlobals()
    vi.restoreAllMocks()
  })

  function mockTestsResponse(tests: TestAssessmentWithStats[] = []) {
    fetchMock.mockResolvedValueOnce({
      ok: true,
      json: async () => ({ tests }),
    })
  }

  it('switches from scheduled to closed at Toronto midnight without granting access', async () => {
    vi.useFakeTimers()
    try {
      vi.setSystemTime(new Date('2026-11-02T04:59:59Z'))
      mockTestsResponse([makeTest({
        status: 'closed', test_date: '2026-11-02',
        stats: { total_students: 28, open_access: 0, closed_access: 28, responded: 0, submitted: 0, questions_count: 4 },
      })])
      renderTab()
      await act(async () => {})
      expect(screen.getByText('Publishes Nov 2')).toBeVisible()
      await act(async () => { await vi.advanceTimersByTimeAsync(1_100) })
      expect(screen.getByText('Closed')).toBeVisible()
      expect(screen.getByText('0/28 submitted')).toBeVisible()
      expect(listFetchCalls(fetchMock)).toHaveLength(1)
    } finally {
      vi.useRealTimers()
    }
  })

  it('shows titles with unknown counts while the full list is pending, then enables the real card', async () => {
    const test = makeTest({ id: 'test-1', title: 'Early Test', status: 'active' })
    const { stats: _stats, ...summary } = test
    summaryFetchMock.mockResolvedValue({ ok: true, json: async () => ({ tests: [summary] }) })
    let finish!: (value: unknown) => void
    fetchMock.mockReturnValue(new Promise(resolve => { finish = resolve }))
    renderTab()
    expect(await screen.findByText('Early Test')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'T1 Early Test' })).toBeDisabled()
    expect(screen.getByLabelText('Submitted count loading')).toHaveTextContent('—/—')
    expect(screen.getByText('Checking access')).toBeInTheDocument()
    expect(screen.queryByText(/Open to/)).not.toBeInTheDocument()
    await act(async () => { finish({ ok: true, json: async () => ({ tests: [test] }) }) })
    await waitFor(() => expect(screen.getByRole('button', { name: 'T1 Early Test' })).toBeEnabled())
    expect(screen.queryByLabelText('Submitted count loading')).not.toBeInTheDocument()
    expect(summaryFetchMock).toHaveBeenCalledTimes(1)
    expect(listFetchCalls(fetchMock)).toHaveLength(1)
  })

  it('retains titles and shows retry when statistics fail', async () => {
    const { stats: _stats, ...summary } = makeTest({ id: 'test-1', title: 'Visible Test', status: 'active' })
    summaryFetchMock.mockResolvedValue({ ok: true, json: async () => ({ tests: [summary] }) })
    let finish!: (value: unknown) => void
    fetchMock.mockReturnValueOnce(new Promise(resolve => { finish = resolve }))
    renderTab()
    await screen.findByText('Visible Test')
    await act(async () => { finish({ ok: false, json: async () => ({ error: 'Unavailable' }) }) })
    expect(await screen.findByRole('alert')).toHaveTextContent('Test statistics could not be loaded')
    expect(screen.getByRole('button', { name: 'T1 Visible Test' })).toBeDisabled()
    expect(screen.getByLabelText('Submitted count unavailable')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Retry' })).toBeEnabled()
  })

  it('keeps the chosen order while statistics load and after they arrive', async () => {
    const tests = [makeTest({ id: 'test-1', title: 'First' }), makeTest({ id: 'test-2', title: 'Second' })]
    const summaries = tests.map(({ stats: _stats, ...test }) => test)
    summaryFetchMock.mockResolvedValue({ ok: true, json: async () => ({ tests: summaries }) })
    let finish!: (value: unknown) => void
    fetchMock.mockReturnValue(new Promise(resolve => { finish = resolve }))
    renderTab()
    await screen.findByText('First')
    const firstBeforeSecond = () => !!(screen.getByText('First').compareDocumentPosition(screen.getByText('Second')) & Node.DOCUMENT_POSITION_FOLLOWING)
    expect(firstBeforeSecond()).toBe(true)
    fireEvent.click(screen.getByRole('button', { name: 'More actions' }))
    fireEvent.click(screen.getByRole('menuitemcheckbox', { name: 'Reverse order' }))
    expect(firstBeforeSecond()).toBe(false)
    await act(async () => { finish({ ok: true, json: async () => ({ tests }) }) })
    await waitFor(() => expect(screen.getByRole('button', { name: 'T1 First' })).toBeEnabled())
    expect(firstBeforeSecond()).toBe(false)
  })

  it('shows a retryable error instead of an empty state when the tests list fails', async () => {
    fetchMock
      .mockResolvedValueOnce({
        ok: false,
        json: async () => ({ error: 'Database unavailable' }),
      })
      .mockResolvedValueOnce({
        ok: false,
        json: async () => ({ error: 'Still unavailable' }),
      })
      .mockResolvedValueOnce({
        ok: true,
        json: async () => ({ tests: [makeTest({ id: 'test-1', title: 'Recovered Test' })] }),
      })

    renderTab()

    expect(await screen.findByText('Tests unavailable')).toBeInTheDocument()
    expect(screen.queryByText('No tests yet')).not.toBeInTheDocument()

    fireEvent.click(screen.getByRole('button', { name: 'Retry' }))

    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(2))
    expect(screen.getByRole('region', { name: 'Tests' })).toHaveFocus()

    fireEvent.click(await screen.findByRole('button', { name: 'Retry' }))

    expect(await screen.findByText('Recovered Test')).toBeInTheDocument()
    expect(screen.getByRole('region', { name: 'Tests' })).toHaveFocus()
    expect(screen.queryByText('Tests unavailable')).not.toBeInTheDocument()
  })

  it('keeps the current list visible when a background refresh fails', async () => {
    fetchMock
      .mockResolvedValueOnce({
        ok: true,
        json: async () => ({ tests: [makeTest({ id: 'test-1', title: 'Current Test' })] }),
      })
      .mockResolvedValueOnce({
        ok: false,
        json: async () => ({ error: 'Refresh failed' }),
      })

    renderTab()

    expect(await screen.findByText('Current Test')).toBeInTheDocument()

    act(() => {
      window.dispatchEvent(
        new CustomEvent(TEACHER_TESTS_UPDATED_EVENT, { detail: { classroomId: classroom.id } }),
      )
    })

    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Tests could not be refreshed. Showing the last loaded list.',
    )
    expect(screen.getByText('Current Test')).toBeInTheDocument()
    expect(screen.queryByText('No tests yet')).not.toBeInTheDocument()
  })

  function renderTab(options?: {
    testExperienceMode?: 'existing' | 'shared'
    classroom?: Classroom
    testsTabClickToken?: number
    selectedTestId?: string | null
    selectedTestMode?: 'authoring' | 'grading' | null
    selectedTestStudentId?: string | null
    updateSearchParams?: (
      updater: (params: URLSearchParams) => void,
      options?: { replace?: boolean },
    ) => void
    onSelectTest?: (test: TestAssessmentWithStats | null) => void
    onRequestTestPreview?: (preview: { testId: string; title: string }) => void
    onRequestDelete?: () => void
    onTestGradingContextChange?: (context: {
      mode: 'authoring' | 'grading'
      testId: string | null
      studentId: string | null
      studentName: string | null
    }) => void
  }) {
    return render(
      <TeacherTestsTab
        testExperienceMode={options?.testExperienceMode}
        classroom={options?.classroom ?? classroom}
        testsTabClickToken={options?.testsTabClickToken}
        selectedTestId={options?.selectedTestId}
        selectedTestMode={options?.selectedTestMode}
        selectedTestStudentId={options?.selectedTestStudentId}
        updateSearchParams={options?.updateSearchParams}
        onSelectTest={options?.onSelectTest}
        onRequestTestPreview={options?.onRequestTestPreview}
        onRequestDelete={options?.onRequestDelete}
        onTestGradingContextChange={options?.onTestGradingContextChange}
      />,
      { wrapper: Wrapper }
    )
  }

  it('shares StrictMode roster reads and a focus poll overlapping inspector selection', async () => {
    inspectorReads.enabled = true
    vi.spyOn(document, 'hasFocus').mockReturnValue(true)
    let resolveInitial!: (response: ReturnType<typeof makeResultsResponse>) => void
    let resolvePoll!: (response: ReturnType<typeof makeResultsResponse>) => void
    const initial = new Promise<ReturnType<typeof makeResultsResponse>>((resolve) => { resolveInitial = resolve })
    const poll = new Promise<ReturnType<typeof makeResultsResponse>>((resolve) => { resolvePoll = resolve })
    let reads = 0
    fetchMock.mockImplementation((input: RequestInfo | URL) => {
      if (String(input).endsWith('/results')) return ++reads === 1 ? initial : poll
      return Promise.resolve({ ok: true, json: async () => ({ tests: [makeTest({ id: 'test-1', title: 'Unit Test' })] }) })
    })
    render(<StrictMode><TeacherTestsTab classroom={classroom} selectedTestId="test-1" selectedTestMode="grading" /></StrictMode>, { wrapper: Wrapper })
    await waitFor(() => expect(resultsFetchCalls(fetchMock)).toHaveLength(1))
    await act(async () => { resolveInitial(makeResultsResponse()) })
    expect(await screen.findByText('Alice Zephyr')).toBeInTheDocument()
    act(() => { window.dispatchEvent(new Event('focus')) })
    await waitFor(() => expect(resultsFetchCalls(fetchMock)).toHaveLength(2))
    fireEvent.click(screen.getByText('Alice Zephyr'))
    expect(await screen.findByTestId('mock-test-grading-panel')).toBeInTheDocument()
    expect(resultsFetchCalls(fetchMock)).toHaveLength(2)
    await act(async () => { resolvePoll(makeResultsResponse()) })
    expect(screen.getByText('Alice Zephyr')).toBeInTheDocument()
    expect(resultsFetchCalls(fetchMock)).toHaveLength(2)
  })

  async function openEditModalFromSelectedTest(title = 'Unit Test') {
    fireEvent.click(await screen.findByText(title))
    expect(await screen.findByText('Alice Zephyr')).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'More actions' }))
    fireEvent.click(screen.getByRole('menuitem', { name: 'Edit Test' }))
    return screen.findByTestId('mock-test-detail')
  }

  function toggleTestListControls() {
    fireEvent.click(screen.getByRole('button', { name: 'More actions' }))
    fireEvent.click(screen.getByRole('menuitemcheckbox', { name: 'Edit Tests' }))
  }

  const dragTests = (active = 'test-1', over = 'test-2') => act(async () => {
    await dragCapture.end?.({ active: { id: active }, over: { id: over } } as DragEndEvent)
  })

  it.each(['existing', 'shared'] as const)('reorders every current Test including retired rows with the %s endpoint', async (testExperienceMode) => {
    const targetClassroom = createMockClassroom({ id: '11111111-1111-4111-8111-111111111111' })
    const firstId = '22222222-2222-4222-8222-222222222222'
    const secondId = '33333333-3333-4333-8333-333333333333'
    const retiredId = '44444444-4444-4444-8444-444444444444'
    const rows = [makeTest({ id: firstId, title: 'First', classroom_id: targetClassroom.id }), makeTest({ id: secondId, title: 'Second', classroom_id: targetClassroom.id }), makeTest({ id: retiredId, title: 'Retired', status: 'retired', classroom_id: targetClassroom.id })]
    mockTestsResponse(rows)
    const view = renderTab({ testExperienceMode, classroom: targetClassroom })
    await screen.findByText('First')
    toggleTestListControls()
    fetchMock.mockResolvedValueOnce({ ok: true, json: async () => ({ success: true }) })
      .mockResolvedValueOnce({ ok: true, json: async () => ({ tests: rows }) })
    await dragTests(firstId, secondId)
    const body = { classroom_id: targetClassroom.id, test_ids: [secondId, firstId, retiredId] }
    expect(fetchMock).toHaveBeenCalledWith(`/api/teacher/tests/${testExperienceMode === 'shared' ? 'reorder/atomic' : 'reorder'}`, expect.objectContaining({ method: 'POST', body: JSON.stringify(body) }))
    expect(contextualTestReorderRequestSchema.safeParse(body).success).toBe(true)
    view.unmount()
  })

  it.each([true, false])('displays and saves a dragged order with reverse=%s', async (reverse) => {
    const rows = [makeTest({ id: 'test-1', title: 'First' }), makeTest({ id: 'test-2', title: 'Second' }), makeTest({ id: 'test-3', title: 'Third' })]
    mockTestsResponse(rows)
    renderTab()
    await screen.findByText('First')
    const titles = () => ['T1 First', 'T2 Second', 'T3 Third'].sort((a, b) =>
      screen.getByRole('button', { name: a }).compareDocumentPosition(screen.getByRole('button', { name: b })) & Node.DOCUMENT_POSITION_FOLLOWING ? -1 : 1)
    expect(titles()).toEqual(['T1 First', 'T2 Second', 'T3 Third'])
    fireEvent.click(screen.getByRole('button', { name: 'More actions' }))
    expect(screen.getByRole('menuitemcheckbox', { name: 'Reverse order' })).toHaveAttribute('aria-checked', 'true')
    if (!reverse) fireEvent.click(screen.getByRole('menuitemcheckbox', { name: 'Reverse order' }))
    else fireEvent.click(screen.getByRole('button', { name: 'More actions' }))
    expect(titles()).toEqual(reverse ? ['T1 First', 'T2 Second', 'T3 Third'] : ['T3 Third', 'T2 Second', 'T1 First'])
    toggleTestListControls()
    fetchMock.mockResolvedValueOnce({ ok: true, json: async () => ({ success: true }) })
      .mockResolvedValueOnce({ ok: true, json: async () => ({ tests: rows }) })
    await dragTests('test-1', 'test-3')
    const expected = ['test-2', 'test-3', 'test-1']
    expect(fetchMock).toHaveBeenCalledWith('/api/teacher/tests/reorder', expect.objectContaining({
      method: 'POST', body: JSON.stringify({ classroom_id: classroom.id, test_ids: expected }),
    }))
  })

  it('recovers a shared reorder conflict with a canonical read and no second write', async () => {
    const rows = [makeTest({ id: 'test-1', title: 'First' }), makeTest({ id: 'test-2', title: 'Second' })]
    mockTestsResponse(rows)
    renderTab({ testExperienceMode: 'shared' })
    await screen.findByText('First')
    toggleTestListControls()
    fetchMock.mockResolvedValueOnce({ ok: false, status: 409, json: async () => ({ error: 'Membership changed' }) })
      .mockResolvedValueOnce({ ok: true, json: async () => ({ tests: [rows[1], rows[0]] }) })
    await dragTests()
    await waitFor(() => expect(listFetchCalls(fetchMock)).toHaveLength(2))
    expect(fetchMock.mock.calls.filter(([, init]) => init?.method === 'POST')).toHaveLength(1)
    expect(screen.getByText('Failed to save test order')).toBeInTheDocument()
  })

  it('rejects an unverified shared reorder acknowledgement and reloads once', async () => {
    const rows = [makeTest({ id: 'test-1', title: 'First' }), makeTest({ id: 'test-2', title: 'Second' })]
    mockTestsResponse(rows)
    renderTab({ testExperienceMode: 'shared' })
    await screen.findByText('First')
    toggleTestListControls()
    fetchMock.mockResolvedValueOnce({ ok: true, json: async () => ({}) })
      .mockResolvedValueOnce({ ok: true, json: async () => ({ tests: rows }) })
    await dragTests()
    await waitFor(() => expect(listFetchCalls(fetchMock)).toHaveLength(2))
    expect(fetchMock.mock.calls.filter(([, init]) => init?.method === 'POST')).toHaveLength(1)
    expect(screen.getByText('Failed to save test order')).toBeInTheDocument()
  })

  it.each([true, false])('ignores a late shared reorder success=%s after a Classroom change', async (ok) => {
    const rows = [makeTest({ id: 'test-1', title: 'First' }), makeTest({ id: 'test-2', title: 'Second' })]
    mockTestsResponse(rows)
    const view = renderTab({ testExperienceMode: 'shared' })
    await screen.findByText('First')
    toggleTestListControls()
    let finish!: (value: unknown) => void
    fetchMock.mockImplementation((url: string, init?: RequestInit) => init?.method
      ? new Promise(resolve => { finish = resolve })
      : Promise.resolve({ ok: true, json: async () => ({ tests: [makeTest({ id: 'new', title: 'New Class Test', classroom_id: secondClassroom.id })] }) }))
    let pending!: Promise<void>
    act(() => { pending = dragCapture.end!({ active: { id: 'test-1' }, over: { id: 'test-2' } } as DragEndEvent) })
    view.rerender(<TeacherTestsTab classroom={secondClassroom} testExperienceMode="shared" />)
    await screen.findByText('New Class Test')
    const reads = listFetchCalls(fetchMock).length
    await act(async () => { finish({ ok, json: async () => ({ success: ok }) }); await pending })
    expect(listFetchCalls(fetchMock)).toHaveLength(reads)
    expect(screen.queryByText('Failed to save test order')).not.toBeInTheDocument()
  })

  it('rejects shared reordering over the operating ceiling without a write', async () => {
    const rows = Array.from({ length: 1001 }, (_, i) => makeTest({ id: `test-${i + 1}`, title: `Test ${i + 1}` }))
    mockTestsResponse(rows)
    renderTab({ testExperienceMode: 'shared' })
    await screen.findByText('Test 1')
    toggleTestListControls()
    await dragTests()
    expect(fetchMock.mock.calls.filter(([, init]) => init?.method === 'POST')).toHaveLength(0)
    // This renders 1,001 real list rows; allow bounded headroom under the wider
    // concurrent suite while preserving the exact rejection/no-write assertion.
  }, 15000)

  it('rejects shared reorder commands while the complete snapshot is refreshing or a write is pending', async () => {
    const rows = [makeTest({ id: 'test-1', title: 'First' }), makeTest({ id: 'test-2', title: 'Second' })]
    mockTestsResponse(rows)
    renderTab({ testExperienceMode: 'shared' })
    await screen.findByText('First')
    toggleTestListControls()
    let finishRead!: (value: unknown) => void
    fetchMock.mockImplementationOnce(() => new Promise(resolve => { finishRead = resolve }))
    await act(async () => {
      window.dispatchEvent(new CustomEvent(TEACHER_TESTS_UPDATED_EVENT, { detail: { classroomId: classroom.id } }))
      // Do not let React rerender between refresh start and the drag command.
      await dragCapture.end!({ active: { id: 'test-1' }, over: { id: 'test-2' } } as DragEndEvent)
    })
    expect(fetchMock.mock.calls.filter(([, init]) => init?.method)).toHaveLength(0)
    await act(async () => { finishRead({ ok: true, json: async () => ({ tests: rows }) }) })
    let finishWrite!: (value: unknown) => void
    fetchMock.mockImplementationOnce(() => new Promise(resolve => { finishWrite = resolve }))
      .mockResolvedValueOnce({ ok: true, json: async () => ({ tests: rows }) })
    let pending!: Promise<void>
    act(() => {
      const command = dragCapture.end!
      pending = command({ active: { id: 'test-1' }, over: { id: 'test-2' } } as DragEndEvent)
      void command({ active: { id: 'test-1' }, over: { id: 'test-2' } } as DragEndEvent)
    })
    expect(fetchMock.mock.calls.filter(([, init]) => init?.method)).toHaveLength(1)
    await act(async () => { finishWrite({ ok: true, json: async () => ({ success: true }) }); await pending })
  })

  it.each(['id', 'classroom_id', 'status'])('refuses shared publication confirmation from a mismatched saved %s', async (field) => {
    const test = makeTest({ id: 'test-1', title: 'First', status: 'draft' })
    fetchMock.mockImplementation((url: string) => {
      if (url.includes('?classroom_id=')) return Promise.resolve({ ok: true, json: async () => ({ tests: [test] }) })
      if (url.endsWith('/results')) return Promise.resolve(makeResultsResponse({ testStatus: 'draft' }))
      return Promise.resolve({ ok: true, json: async () => ({ test: { ...test, [field]: field === 'status' ? 'closed' : 'foreign' }, draft_version: 7, questions: [{ id: 'q1', question_type: 'multiple_choice', question_text: 'Ready?', options: ['Yes', 'No'], correct_option: 0, points: 1 }] }) })
    })
    renderTab({ testExperienceMode: 'shared', selectedTestId: test.id, selectedTestMode: 'grading' })
    await screen.findByText('Alice Zephyr')
    fireEvent.click(within(screen.getByTestId('test-workspace-trailing-actions')).getByRole('button', { name: 'Publish', hidden: true }))
    fireEvent.click(screen.getByRole('menuitem', { name: 'Publish today' }))
    expect(await screen.findByText('Could not verify the saved test. Refresh and try again.')).toBeInTheDocument()
    expect(screen.queryByRole('dialog', { name: 'Publish test?' })).not.toBeInTheDocument()
    expect(fetchMock.mock.calls.filter(([, init]) => init?.method)).toHaveLength(0)
  })

  async function prepareSharedPublish(writeResult: () => Promise<unknown>, mode: 'shared' | 'existing' = 'shared') {
    const first = makeTest({ id: 'test-1', title: 'First', status: 'draft' })
    const second = makeTest({ id: 'test-2', title: 'Second', status: 'draft' })
    fetchMock.mockImplementation((url: string, init?: RequestInit) => {
      if (init?.method) return writeResult()
      if (url.includes('?classroom_id=')) return Promise.resolve({ ok: true, json: async () => ({ tests: [first, second] }) })
      if (url.endsWith('/results')) return Promise.resolve(makeResultsResponse({ testStatus: 'draft' }))
      return Promise.resolve({ ok: true, json: async () => ({ test: first, draft_version: 7, questions: [{ id: 'q1', question_type: 'multiple_choice', question_text: 'Ready?', options: ['Yes', 'No'], correct_option: 0, points: 1 }] }) })
    })
    const view = renderTab({ testExperienceMode: mode, selectedTestId: first.id, selectedTestMode: 'grading' })
    await screen.findByText('Alice Zephyr')
    fireEvent.click(within(screen.getByTestId('test-workspace-trailing-actions')).getByRole('button', { name: 'Publish', hidden: true }))
    fireEvent.click(screen.getByRole('menuitem', { name: 'Publish today' }))
    const dialog = await screen.findByRole('dialog', { name: 'Publish test?' })
    expect(within(dialog).getByRole('button', { name: 'Cancel' })).toHaveFocus()
    fireEvent.click(within(dialog).getByRole('button', { name: 'Publish' }))
    return view
  }

  it.each([403, 404, 409, 503])('shows shared publication failure %s with the original version and no retry/fallback', async (status) => {
    await prepareSharedPublish(async () => ({ ok: false, status, json: async () => ({ error: 'Saved version unavailable' }) }))
    expect(await screen.findByText('Saved version unavailable')).toBeInTheDocument()
    const writes = fetchMock.mock.calls.filter(([, init]) => init?.method)
    expect(writes).toHaveLength(1)
    expect(writes[0]).toEqual(['/api/teacher/tests/test-1/publish', expect.objectContaining({ method: 'POST', body: '{"status":"closed","draft_version":7}' })])
    expect(screen.getByRole('button', { name: 'Publish' })).toBeInTheDocument()
  })

  it.each(['test', 'classroom', 'status'])('rejects a shared publication acknowledgement with the wrong %s', async (problem) => {
    await prepareSharedPublish(async () => ({ ok: true, json: async () => ({ test: { id: problem === 'test' ? 'test-2' : 'test-1', classroom_id: problem === 'classroom' ? 'foreign' : classroom.id, status: problem === 'status' ? 'draft' : 'closed' } }) }))
    expect(await screen.findByText('Could not verify the saved test. Refresh and try again.')).toBeInTheDocument()
    expect(fetchMock.mock.calls.filter(([, init]) => init?.method)).toHaveLength(1)
  })

  it.each(['selection', 'classroom', 'mode'])('ignores a late shared publication after %s changes', async (changed) => {
    let finish!: (value: unknown) => void
    const view = await prepareSharedPublish(() => new Promise(resolve => { finish = resolve }))
    view.rerender(<TeacherTestsTab classroom={changed === 'classroom' ? secondClassroom : classroom} testExperienceMode={changed === 'mode' ? 'existing' : 'shared'} selectedTestId={changed === 'selection' ? 'test-2' : 'test-1'} selectedTestMode="grading" />)
    await act(async () => { finish({ ok: true, json: async () => ({ test: { id: 'test-1', classroom_id: classroom.id, status: 'closed' } }) }) })
    expect(screen.getByRole('button', { name: 'Publish' })).toBeInTheDocument()
    expect(screen.queryByText('Could not verify the saved test. Refresh and try again.')).not.toBeInTheDocument()
  })

  it('ignores a late existing publication after switching to shared mode', async () => {
    let finish!: (value: unknown) => void
    const view = await prepareSharedPublish(() => new Promise(resolve => { finish = resolve }), 'existing')
    view.rerender(<TeacherTestsTab classroom={classroom} testExperienceMode="shared" selectedTestId="test-1" selectedTestMode="grading" />)
    await act(async () => { finish({ ok: true, json: async () => ({ test: { id: 'test-1', classroom_id: classroom.id, status: 'closed' } }) }) })
    expect(screen.getByRole('button', { name: 'Publish' })).toBeInTheDocument()
  })

  it('renders the tests list by default with no selected workspace', async () => {
    mockTestsResponse([makeTest({ id: 'test-1', title: 'Unit Test' })])
    renderTab()

    expect(await screen.findByText('Unit Test')).toBeInTheDocument()
    const contextBar = screen.getByRole('region', { name: 'Test actions' })
    expect(contextBar).toHaveClass('grid', 'relative', 'z-floating')
    expect(screen.getByRole('button', { name: 'Create test' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Create test' }).closest('.fixed')).toBeNull()
    expect(screen.queryByRole('button', { name: 'Organize tests' })).not.toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'More actions' }))
    expect(screen.getByRole('menuitemcheckbox', { name: 'Edit Tests' })).toHaveAttribute('aria-checked', 'false')
    expect(screen.queryByRole('button', { name: 'Edit' })).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Authoring' })).not.toBeInTheDocument()
    expect(screen.queryByText('Choose a test to review settings, questions, and grading details.')).not.toBeInTheDocument()
    expect(listFetchCalls(fetchMock)[0][0]).toContain('/api/teacher/tests?classroom_id=')
  })

  it('ignores late tests-list responses after switching classrooms', async () => {
    type PendingFetch = {
      url: string
      resolve: (value: { ok: boolean; json: () => Promise<{ tests: TestAssessmentWithStats[] }> }) => void
    }
    const pending: PendingFetch[] = []

    fetchMock.mockImplementation((url: string) => (
      new Promise((resolve) => {
        pending.push({ url, resolve: resolve as PendingFetch['resolve'] })
      })
    ))

    function resolveTests(classroomId: string, tests: TestAssessmentWithStats[]) {
      const request = pending.find((item) => item.url === `/api/teacher/tests?classroom_id=${classroomId}`)
      expect(request).toBeTruthy()
      request?.resolve({
        ok: true,
        json: async () => ({ tests }),
      })
    }

    const view = renderTab({ classroom })

    await waitFor(() => {
      expect(fetchMock).toHaveBeenCalledWith(`/api/teacher/tests?classroom_id=${classroom.id}`, undefined)
    })

    view.rerender(
      <TeacherTestsTab
        classroom={secondClassroom}
      />,
    )

    await waitFor(() => {
      expect(fetchMock).toHaveBeenCalledWith(`/api/teacher/tests?classroom_id=${secondClassroom.id}`, undefined)
    })

    await act(async () => {
      resolveTests(secondClassroom.id, [makeTest({ id: 'test-b', classroom_id: secondClassroom.id, title: 'Class B Test' })])
      await Promise.resolve()
    })

    expect(await screen.findByText('Class B Test')).toBeInTheDocument()

    await act(async () => {
      resolveTests(classroom.id, [makeTest({ id: 'test-a', classroom_id: classroom.id, title: 'Class A Test' })])
      await Promise.resolve()
    })

    expect(screen.queryByText('Class A Test')).not.toBeInTheDocument()
    expect(screen.getByText('Class B Test')).toBeInTheDocument()
  })

  it('confirms deletion from the test editor and keeps the editor on cancel', async () => {
    mockTestsResponse([makeTest({ id: 'test-1', title: 'Unit Test' })])
    fetchMock.mockResolvedValueOnce(makeResultsResponse())
    renderTab()
    await openEditModalFromSelectedTest()
    fireEvent.click(screen.getByRole('button', { name: 'Delete test' }))
    const confirmation = screen.getByRole('dialog', { name: 'Delete test?' })
    fireEvent.click(within(confirmation).getByRole('button', { name: 'Cancel' }))
    expect(screen.getByTestId('mock-test-detail')).toBeInTheDocument()
    expect(fetchMock.mock.calls.some(([, init]) => init?.method === 'DELETE')).toBe(false)
    fireEvent.click(screen.getByRole('button', { name: 'Delete test' }))
    fetchMock.mockResolvedValueOnce({ ok: true, json: async () => ({ success: true }) })
    fireEvent.click(within(screen.getByRole('dialog', { name: 'Delete test?' })).getByRole('button', { name: 'Delete' }))
    await waitFor(() => expect(fetchMock).toHaveBeenCalledWith('/api/teacher/tests/test-1', { method: 'DELETE' }))
    await waitFor(() => expect(screen.queryByTestId('mock-test-detail')).not.toBeInTheDocument())
  })

  it('clears pending test delete confirmation after switching classrooms', async () => {
    mockTestsResponse([makeTest({ id: 'test-a', classroom_id: classroom.id, title: 'Class A Test' })])
    const view = renderTab({ classroom })

    expect(await screen.findByText('Class A Test')).toBeInTheDocument()

    toggleTestListControls()
    fireEvent.click(screen.getByRole('button', { name: 'Delete T1 Class A Test' }))
    expect(await screen.findByText('Delete test?')).toBeInTheDocument()

    mockTestsResponse([makeTest({ id: 'test-b', classroom_id: secondClassroom.id, title: 'Class B Test' })])
    view.rerender(
      <TeacherTestsTab
        classroom={secondClassroom}
      />,
    )

    await waitFor(() => {
      expect(screen.queryByText('Delete test?')).not.toBeInTheDocument()
    })
    expect(await screen.findByText('Class B Test')).toBeInTheDocument()
  })

  it('closes the edit dialog after switching classrooms', async () => {
    mockTestsResponse([makeTest({ id: 'test-a', classroom_id: classroom.id, title: 'Class A Test' })])
    fetchMock.mockResolvedValueOnce(makeResultsResponse({ testId: 'test-a', testTitle: 'Class A Test' }))
    const view = renderTab({ classroom })

    fireEvent.click(await screen.findByText('Class A Test'))
    expect(await screen.findByText('Alice Zephyr')).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'More actions' }))
    fireEvent.click(screen.getByRole('menuitem', { name: 'Edit Test' }))
    expect(await screen.findByTestId('mock-test-detail')).toHaveTextContent('Detail for Class A Test')

    mockTestsResponse([makeTest({ id: 'test-b', classroom_id: secondClassroom.id, title: 'Class B Test' })])
    view.rerender(
      <TeacherTestsTab
        classroom={secondClassroom}
      />,
    )

    await waitFor(() => {
      expect(screen.queryByTestId('mock-test-detail')).not.toBeInTheDocument()
    })
    expect(await screen.findByText('Class B Test')).toBeInTheDocument()
  })

  it('ignores a late create-test response after switching classrooms', async () => {
    type PendingCreate = {
      resolve: (value: { ok: boolean; json: () => Promise<{ test: TestAssessmentWithStats }> }) => void
    }
    let pendingCreate: PendingCreate | null = null

    fetchMock.mockImplementation((url: string, init?: RequestInit) => {
      if (url === '/api/teacher/tests' && init?.method === 'POST') {
        return new Promise((resolve) => {
          pendingCreate = { resolve: resolve as PendingCreate['resolve'] }
        })
      }
      if (url === `/api/teacher/tests?classroom_id=${secondClassroom.id}`) {
        return Promise.resolve({
          ok: true,
          json: async () => ({
            tests: [makeTest({ id: 'test-b', classroom_id: secondClassroom.id, title: 'Class B Test' })],
          }),
        })
      }
      return Promise.resolve({
        ok: true,
        json: async () => ({ tests: [] }),
      })
    })

    const view = renderTab({ classroom })

    expect(await screen.findByRole('button', { name: 'Create test' })).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Create test' }))

    await waitFor(() => {
      expect(pendingCreate).toBeTruthy()
    })

    view.rerender(
      <TeacherTestsTab
        classroom={secondClassroom}
      />,
    )

    expect(await screen.findByText('Class B Test')).toBeInTheDocument()

    await act(async () => {
      pendingCreate?.resolve({
        ok: true,
        json: async () => ({
          test: makeTest({ id: 'test-a-created', classroom_id: classroom.id, title: 'Created In Class A' }),
        }),
      })
      await Promise.resolve()
    })

    expect(screen.queryByText('Created In Class A')).not.toBeInTheDocument()
    expect(screen.queryByTestId('mock-test-detail')).not.toBeInTheDocument()
    expect(screen.getByText('Class B Test')).toBeInTheDocument()
  })

  it('does not let an old create request clear the current classroom create state', async () => {
    type PendingCreate = {
      classroomId: string
      resolve: (value: { ok: boolean; json: () => Promise<{ test: TestAssessmentWithStats }> }) => void
    }
    const pendingCreates: PendingCreate[] = []

    fetchMock.mockImplementation((url: string, init?: RequestInit) => {
      if (url === '/api/teacher/tests' && init?.method === 'POST') {
        const classroomId = JSON.parse(init.body as string).classroom_id as string
        return new Promise((resolve) => {
          pendingCreates.push({ classroomId, resolve: resolve as PendingCreate['resolve'] })
        })
      }
      if (url === `/api/teacher/tests?classroom_id=${secondClassroom.id}`) {
        return Promise.resolve({
          ok: true,
          json: async () => ({
            tests: [makeTest({ id: 'test-b', classroom_id: secondClassroom.id, title: 'Class B Test' })],
          }),
        })
      }
      return Promise.resolve({
        ok: true,
        json: async () => ({ tests: [] }),
      })
    })

    const view = renderTab({ classroom })

    expect(await screen.findByRole('button', { name: 'Create test' })).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Create test' }))

    await waitFor(() => {
      expect(pendingCreates.some((request) => request.classroomId === classroom.id)).toBe(true)
    })

    view.rerender(
      <TeacherTestsTab
        classroom={secondClassroom}
      />,
    )

    expect(await screen.findByText('Class B Test')).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Create test' }))

    await waitFor(() => {
      expect(pendingCreates.some((request) => request.classroomId === secondClassroom.id)).toBe(true)
    })

    const newTestButton = screen.getByRole('button', { name: 'Create test' })
    expect(newTestButton).toBeDisabled()

    const oldRequest = pendingCreates.find((request) => request.classroomId === classroom.id)
    await act(async () => {
      oldRequest?.resolve({
        ok: true,
        json: async () => ({
          test: makeTest({ id: 'test-a-created', classroom_id: classroom.id, title: 'Created In Class A' }),
        }),
      })
      await Promise.resolve()
    })

    expect(screen.getByRole('button', { name: 'Create test' })).toBeDisabled()
    expect(screen.queryByText('Created In Class A')).not.toBeInTheDocument()
    expect(screen.getByText('Class B Test')).toBeInTheDocument()
  })

  it('disables test create and options actions for archived classrooms', async () => {
    mockTestsResponse([makeTest({ id: 'test-1', title: 'Unit Test' })])
    renderTab({
      classroom: {
        ...classroom,
        archived_at: '2026-06-01T12:00:00Z',
      },
    })

    expect(await screen.findByText('Unit Test')).toBeInTheDocument()

    const newTest = screen.getByRole('button', { name: 'Create test' })
    expect(newTest).toBeDisabled()
    fireEvent.click(screen.getByRole('button', { name: 'More actions' }))
    const editTests = screen.getByRole('menuitemcheckbox', { name: 'Edit Tests' })
    expect(editTests).toBeDisabled()

    fireEvent.click(editTests)
    expect(screen.queryByRole('button', { name: 'Drag to reorder T1 Unit Test' })).not.toBeInTheDocument()
  })

  it('disables the selected test title editor for archived classrooms', async () => {
    mockTestsResponse([makeTest({ id: 'test-1', title: 'Unit Test' })])
    fetchMock.mockResolvedValueOnce(makeResultsResponse())
    renderTab({
      classroom: {
        ...classroom,
        archived_at: '2026-06-01T12:00:00Z',
      },
    })

    fireEvent.click(await screen.findByText('Unit Test'))
    expect(await screen.findByText('Alice Zephyr')).toBeInTheDocument()

    const editTitle = screen.getByRole('button', { name: 'Edit T1 Unit Test' })
    expect(editTitle).toBeDisabled()
    expect(editTitle.querySelector('svg.lucide-pencil')).not.toBeInTheDocument()
    fireEvent.click(editTitle)
    expect(screen.queryByRole('dialog', { name: 'Edit test' })).not.toBeInTheDocument()
  })

  it('opens a selected test in grading mode and edits in a modal', async () => {
    const onSelectTest = vi.fn()

    mockTestsResponse([makeTest({ id: 'test-1', title: 'Unit Test' })])
    fetchMock.mockResolvedValueOnce(makeResultsResponse())
    renderTab({ onSelectTest })

    await openEditModalFromSelectedTest()
    expect(screen.queryByRole('button', { name: 'Authoring' })).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Grading' })).not.toBeInTheDocument()

    expect(await screen.findByTestId('mock-test-detail')).toHaveTextContent('Detail for Unit Test')
    expect(screen.getByTestId('mock-test-detail')).toHaveAttribute('data-question-layout', 'split')
    expect(screen.getByTestId('mock-test-detail')).toHaveAttribute('data-show-preview', 'false')
    expect(screen.getByTestId('mock-test-detail')).toHaveAttribute('data-show-results', 'false')
    const dialog = screen.getByRole('dialog')
    const markdownToggle = within(dialog).getByRole('button', { name: 'Markdown' })
    expect(markdownToggle).toHaveAttribute('aria-pressed', 'false')
    fireEvent.click(markdownToggle)
    expect(screen.getByTestId('mock-test-detail')).toHaveAttribute('data-editor-view', 'markdown')
    expect(markdownToggle).toHaveAttribute('aria-pressed', 'true')
    fireEvent.click(markdownToggle)
    expect(screen.getByTestId('mock-test-detail')).toHaveAttribute('data-editor-view', 'edit')
    expect(markdownToggle).toHaveAttribute('aria-pressed', 'false')
    expect(onSelectTest).toHaveBeenLastCalledWith(
      expect.objectContaining({ id: 'test-1', title: 'Unit Test' })
    )
  })

  it('announces grading save transitions from the selected student workspace', async () => {
    mockTestsResponse([makeTest({ id: 'test-1', title: 'Unit Test' })])
    fetchMock.mockResolvedValueOnce(makeResultsResponse())
    renderTab()

    fireEvent.click(await screen.findByText('Unit Test'))
    fireEvent.click(await screen.findByText('Alice Zephyr'))

    const saveStatus = screen.getByTestId('teacher-test-grading-save-status')
    expect(saveStatus).toHaveAttribute('aria-live', 'polite')
    expect(saveStatus).toHaveAttribute('aria-atomic', 'true')

    fireEvent.click(screen.getByRole('button', { name: 'Mark grades unsaved' }))
    expect(saveStatus).toHaveTextContent('Unsaved grade changes')

    fireEvent.click(screen.getByRole('button', { name: 'Mark grades saving' }))
    expect(saveStatus).toHaveTextContent('Saving grades')

    fireEvent.click(screen.getByRole('button', { name: 'Mark grades saved' }))
    expect(saveStatus).toHaveTextContent('Grades saved')
  })

  it('does not announce an earlier student save after the grading selection changes', async () => {
    mockTestsResponse([makeTest({ id: 'test-1', title: 'Unit Test' })])
    fetchMock.mockResolvedValueOnce(makeResultsResponse({
      students: [
        makeGradingStudent(),
        makeGradingStudent({
          student_id: 'student-2',
          name: 'Bob Yellow',
          first_name: 'Bob',
          last_name: 'Yellow',
          email: 'bob@example.com',
        }),
      ],
    }))
    renderTab()

    fireEvent.click(await screen.findByText('Unit Test'))
    fireEvent.click(await screen.findByText('Alice Zephyr'))
    const aliceSaveState = gradingSaveCallbacks.get('student-1')
    expect(aliceSaveState).toBeTruthy()

    act(() => {
      aliceSaveState?.({
        canSave: false,
        isSaving: true,
        status: 'saving',
        testId: 'test-1',
        studentId: 'student-1',
      })
    })
    const saveStatus = screen.getByTestId('teacher-test-grading-save-status')
    expect(saveStatus).toHaveTextContent('Saving grades')

    fireEvent.click(screen.getByText('Bob Yellow'))
    await waitFor(() => {
      expect(gradingSaveCallbacks.get('student-2')).toBeTruthy()
      expect(saveStatus).toBeEmptyDOMElement()
    })

    act(() => {
      aliceSaveState?.({
        canSave: false,
        isSaving: false,
        status: 'saved',
        testId: 'test-1',
        studentId: 'student-1',
      })
    })
    expect(saveStatus).toBeEmptyDOMElement()
  })

  it('toggles selected Test student gridlines from More actions', async () => {
    mockTestsResponse([makeTest({ id: 'test-1', title: 'Unit Test' })])
    fetchMock.mockResolvedValueOnce(makeResultsResponse())
    const { container } = renderTab()
    fireEvent.click(await screen.findByText('Unit Test'))
    await screen.findByText('Alice Zephyr')
    const body = container.querySelector('tbody')!
    expect(body).not.toHaveClass('divide-y')
    fireEvent.click(screen.getByRole('button', { name: 'More actions' }))
    expect(screen.getByRole('menuitemcheckbox', { name: 'Show gridlines' })).toHaveAttribute('aria-checked', 'false')
    fireEvent.click(screen.getByRole('menuitemcheckbox', { name: 'Show gridlines' }))
    expect(body).toHaveClass('divide-y')
    fireEvent.click(screen.getByRole('button', { name: 'More actions' }))
    expect(screen.getByRole('menuitemcheckbox', { name: 'Show gridlines' })).toHaveAttribute('aria-checked', 'true')
  })

  it('opens the edit modal from the selected test actions menu', async () => {
    const updateSearchParams = vi.fn((updater: (params: URLSearchParams) => void) => {
      const params = new URLSearchParams('tab=tests')
      updater(params)
    })

    mockTestsResponse([makeTest({ id: 'test-1', title: 'Unit Test' })])
    fetchMock.mockResolvedValueOnce(makeResultsResponse())
    renderTab({ updateSearchParams })

    fireEvent.click(await screen.findByText('Unit Test'))
    expect(await screen.findByText('Alice Zephyr')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Edit' })).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Edit Test' })).not.toBeInTheDocument()
    const moreActionsButton = screen.getByRole('button', { name: 'More actions' })
    expect(moreActionsButton).toBeEnabled()
    expect(screen.getByTestId('test-workspace-trailing-actions')).toContainElement(moreActionsButton)
    expect(screen.queryByRole('toolbar', { name: 'Selected student Test actions' })).not.toBeInTheDocument()

    fireEvent.focus(moreActionsButton)
    expect(await screen.findByRole('tooltip')).toHaveTextContent('More actions')
    fireEvent.click(moreActionsButton)
    expect(screen.getByRole('menu', { name: 'Test actions' })).toBeInTheDocument()
    fireEvent.click(screen.getByRole('menuitem', { name: 'Edit Test' }))

    expect(await screen.findByTestId('mock-test-detail')).toHaveTextContent('Detail for Unit Test')
    expect(screen.getByRole('dialog', { name: 'Edit test' })).toBeInTheDocument()
    expect(screen.getByRole('dialog', { name: 'Edit test' })).toBeInTheDocument()
    expect(updateSearchParams).toHaveBeenCalledTimes(2)
    const params = new URLSearchParams('tab=tests&testId=test-1&testMode=grading&testStudentId=student-1')
    updateSearchParams.mock.calls[1][0](params)
    expect(params.get('testId')).toBe('test-1')
    expect(params.get('testMode')).toBe('authoring')
    expect(params.get('testStudentId')).toBeNull()
    expect(screen.getByRole('dialog')).toBeInTheDocument()
    expect(screen.getByTestId('mock-test-detail')).toHaveAttribute('data-question-layout', 'split')
    expect(within(screen.getByRole('dialog')).getByRole('button', { name: 'Markdown' })).toHaveAttribute(
      'aria-pressed',
      'false'
    )

    fetchMock.mockResolvedValueOnce(makeResultsResponse())
    fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Close' }))
    await waitFor(() => {
      expect(screen.getByRole('button', { name: 'More actions' })).toHaveFocus()
    })
  })

  it('opens visual editing from the selected test title after Markdown editing closes', async () => {
    mockTestsResponse([makeTest({ id: 'test-1', title: 'Unit Test' })])
    fetchMock.mockResolvedValue(makeResultsResponse())
    renderTab()

    fireEvent.click(await screen.findByText('Unit Test'))
    expect(await screen.findByText('Alice Zephyr')).toBeInTheDocument()

    fireEvent.click(screen.getByRole('button', { name: 'More actions' }))
    fireEvent.click(screen.getByRole('menuitem', { name: 'Edit Markdown' }))
    expect(within(screen.getByRole('dialog', { name: 'Edit test' })).getByRole('button', { name: 'Markdown' }))
      .toHaveAttribute('aria-pressed', 'true')

    fireEvent.click(screen.getByRole('button', { name: 'Close' }))
    await waitFor(() => {
      expect(screen.queryByRole('dialog', { name: 'Edit test' })).not.toBeInTheDocument()
    })

    const editTitle = screen.getByRole('button', { name: 'Edit T1 Unit Test' })
    expect(editTitle).toHaveAttribute('title', 'T1 Unit Test')
    expect(editTitle.querySelector('svg.lucide-pencil')).toHaveAttribute('aria-hidden', 'true')
    fireEvent.click(editTitle)

    expect(await screen.findByTestId('mock-test-detail')).toHaveAttribute('data-question-layout', 'split')
    expect(within(screen.getByRole('dialog', { name: 'Edit test' })).getByRole('button', { name: 'Markdown' }))
      .toHaveAttribute('aria-pressed', 'false')

    fireEvent.click(screen.getByRole('button', { name: 'Close' }))
    await waitFor(() => {
      expect(screen.queryByRole('dialog', { name: 'Edit test' })).not.toBeInTheDocument()
    })
  })

  it('offers every listed test through the list Markdown picker', async () => {
    mockTestsResponse([
      makeTest({ id: 'test-1', title: 'Unit Test' }),
      makeTest({ id: 'test-2', title: 'Second Test' }),
    ])
    fetchMock.mockResolvedValue(makeResultsResponse())
    renderTab()
    await screen.findByText('Unit Test')
    fireEvent.click(screen.getByRole('button', { name: 'More actions' }))
    fireEvent.click(screen.getByRole('menuitem', { name: 'Edit Markdown' }))
    const picker = screen.getByRole('dialog', { name: 'Edit test in Markdown' })
    expect(within(picker).getByRole('button', { name: 'T2 Unit Test' })).toBeEnabled()
    fireEvent.click(within(picker).getByRole('button', { name: 'T1 Second Test' }))
    expect(await screen.findByTestId('mock-test-detail')).toHaveTextContent('Second Test')
    expect(screen.getByTestId('mock-test-detail')).toHaveAttribute('data-editor-view', 'markdown')
    expect(screen.queryByRole('dialog', { name: 'Edit test in Markdown' })).not.toBeInTheDocument()
  })

  it('opens selected test directly in Markdown from More actions', async () => {
    mockTestsResponse([makeTest({ id: 'test-1', title: 'Unit Test' })])
    fetchMock.mockResolvedValueOnce(makeResultsResponse())
    renderTab()
    fireEvent.click(await screen.findByText('Unit Test'))
    await screen.findByText('Alice Zephyr')
    fireEvent.click(screen.getByRole('button', { name: 'More actions' }))
    fireEvent.click(screen.getByRole('menuitem', { name: 'Edit Markdown' }))
    expect(await screen.findByTestId('mock-test-detail')).toHaveAttribute('data-editor-view', 'markdown')
    expect(within(screen.getByRole('dialog')).getByRole('button', { name: 'Markdown' })).toHaveAttribute('aria-pressed', 'true')
  })

  it('closes the edit modal when controlled params return from authoring to grading', async () => {
    const updateSearchParams = vi.fn()

    mockTestsResponse([makeTest({ id: 'test-1', title: 'Unit Test' })])
    fetchMock.mockResolvedValueOnce(makeResultsResponse())

    const view = renderTab({
      selectedTestId: 'test-1',
      selectedTestMode: 'grading',
      updateSearchParams,
    })

    expect(await screen.findByText('Alice Zephyr')).toBeInTheDocument()

    fireEvent.click(screen.getByRole('button', { name: 'More actions' }))
    fireEvent.click(screen.getByRole('menuitem', { name: 'Edit Test' }))
    expect(await screen.findByTestId('mock-test-detail')).toBeInTheDocument()

    view.rerender(
      <TeacherTestsTab
        classroom={classroom}
        selectedTestId="test-1"
        selectedTestMode="authoring"
        updateSearchParams={updateSearchParams}
      />
    )
    expect(screen.getByTestId('mock-test-detail')).toBeInTheDocument()

    fetchMock.mockResolvedValueOnce(makeResultsResponse())
    view.rerender(
      <TeacherTestsTab
        classroom={classroom}
        selectedTestId="test-1"
        selectedTestMode="grading"
        updateSearchParams={updateSearchParams}
      />
    )

    await waitFor(() => {
      expect(screen.queryByTestId('mock-test-detail')).not.toBeInTheDocument()
    })
  })

  it('requests selected test deletion from the selected test actions menu', async () => {
    const onRequestDelete = vi.fn()

    mockTestsResponse([makeTest({ id: 'test-1', title: 'Unit Test' })])
    fetchMock.mockResolvedValueOnce(makeResultsResponse())
    renderTab({ onRequestDelete })

    fireEvent.click(await screen.findByText('Unit Test'))
    expect(await screen.findByText('Alice Zephyr')).toBeInTheDocument()

    fireEvent.click(screen.getByRole('button', { name: 'More actions' }))
    fireEvent.click(screen.getByRole('menuitem', { name: 'Delete Test' }))

    expect(onRequestDelete).toHaveBeenCalledTimes(1)
    expect(screen.queryByText('Delete test?')).not.toBeInTheDocument()
  })

  it('opens scan management from the normal draft Test while keeping print disabled', async () => {
    mockTestsResponse([makeTest({ id: 'test-1', title: 'Unit Test', status: 'draft' })])
    fetchMock.mockResolvedValueOnce(makeResultsResponse({ testStatus: 'draft' }))
      .mockResolvedValueOnce({ ok: true, json: async () => ({ forms: [], roster: [], batches: [] }) })
    renderTab()
    fireEvent.click(await screen.findByText('Unit Test'))
    expect(await screen.findByText('Alice Zephyr')).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'More actions' }))
    expect(screen.getByRole('menuitem', { name: 'Print test' })).toBeDisabled()
    fireEvent.click(screen.getByRole('menuitem', { name: 'Scan answer sheets' }))
    expect(await screen.findByRole('dialog', { name: 'Scan answer sheets' })).toBeInTheDocument()
  })

  it('keeps access disabled before publication and disables publishing while markdown edits are pending', async () => {
    mockTestsResponse([makeTest({ id: 'test-1', title: 'Unit Test', status: 'draft' })])
    fetchMock.mockResolvedValueOnce(makeResultsResponse({ testStatus: 'draft' }))
    renderTab()

    await openEditModalFromSelectedTest()
    expect(screen.getByLabelText('Test access: Draft')).toBeDisabled()
    expect(within(screen.getByTestId('test-workspace-trailing-actions')).getByRole('button', { name: 'Publish', hidden: true })).toBeEnabled()

    expect(await screen.findByTestId('mock-test-detail')).toHaveTextContent('Detail for Unit Test')
    expect(screen.getByTestId('mock-test-detail')).toHaveAttribute('data-question-layout', 'split')
    expect(screen.getByTestId('mock-test-detail')).toHaveAttribute('data-show-preview', 'false')
    expect(screen.getByTestId('mock-test-detail')).toHaveAttribute('data-show-results', 'false')

    fireEvent.click(screen.getByRole('button', { name: 'Mark pending markdown' }))

    await waitFor(() => {
      expect(screen.getByLabelText('Test access: Draft')).toBeDisabled()
      expect(within(screen.getByTestId('test-workspace-trailing-actions')).getByRole('button', { name: 'Publish', hidden: true })).toBeDisabled()
      expect(
        screen.getByText('Apply or undo markdown changes before previewing or changing the test status.')
      ).toBeInTheDocument()
    })
    expect(screen.getByRole('button', { name: 'Preview' })).toBeDisabled()

    fireEvent.click(screen.getByRole('button', { name: 'Clear pending markdown' }))

    await waitFor(() => {
      expect(screen.getByLabelText('Test access: Draft')).toBeDisabled()
      expect(within(screen.getByTestId('test-workspace-trailing-actions')).getByRole('button', { name: 'Publish', hidden: true })).toBeEnabled()
      expect(screen.getByRole('button', { name: 'Preview' })).toBeEnabled()
    })

    fireEvent.click(screen.getByRole('button', { name: 'Mark editor unsaved' }))

    await waitFor(() => {
      expect(screen.getByRole('button', { name: 'Preview' })).toBeEnabled()
    })

    fireEvent.click(screen.getByRole('button', { name: 'Mark editor saved' }))

    await waitFor(() => {
      expect(screen.getByRole('button', { name: 'Preview' })).toBeEnabled()
    })
  })

  it('disables student work actions and grading inspection until a draft test is published', async () => {
    mockTestsResponse([makeTest({ id: 'test-1', title: 'Unit Test', status: 'draft' })])
    fetchMock.mockResolvedValueOnce(makeResultsResponse({
      testStatus: 'draft',
      students: [makeGradingStudent({ effective_access: 'open', access_state: 'open' })],
      activeRun: { id: 'run-1', status: 'running' },
    }))
    renderTab()

    fireEvent.click(await screen.findByText('Unit Test'))
    const row = await screen.findByTestId('test-grading-student-row-student-1')
    expect(screen.getByRole('button', { name: 'Publish' })).toBeEnabled()
    expect(screen.getByRole('button', { name: 'Test access: Draft' })).toBeDisabled()
    expect(screen.queryByRole('button', { name: /Student actions/ })).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /New exits/ })).not.toBeInTheDocument()
    expect(screen.getByRole('checkbox', { name: 'Select all students' })).toBeDisabled()
    expect(screen.getByRole('checkbox', { name: 'Select Alice Zephyr' })).toBeDisabled()
    const selectionHelp = screen.getAllByRole('note', { name: 'Publish the test first to select students.' })
    expect(selectionHelp).toHaveLength(2)
    fireEvent.focus(selectionHelp[0])
    expect(await screen.findByRole('tooltip')).toHaveTextContent('Publish the test first to select students.')
    fireEvent.blur(selectionHelp[0])
    expect(within(row).getByRole('button', { name: /Mark Alice Zephyr unsubmitted/ })).toBeDisabled()
    expect(within(row).getByRole('switch', { name: /Close access for Alice Zephyr/ })).toBeDisabled()

    fireEvent.click(row)
    expect(screen.queryByTestId('mock-test-grading-panel')).not.toBeInTheDocument()
    expect(fetchMock).not.toHaveBeenCalledWith(expect.stringMatching(/auto-grade|return|unsubmit|bulk-delete|student-access/), expect.anything())
    expect(fetchMock.mock.calls.some(([url]: [string]) => url.includes('/auto-grade-runs/'))).toBe(false)
  })

  it('delegates preview from the test edit modal', async () => {
    const onRequestTestPreview = vi.fn()
    mockTestsResponse([makeTest({ id: 'test-1', title: 'Unit Test', status: 'draft' })])
    fetchMock.mockResolvedValueOnce(makeResultsResponse({ testStatus: 'draft' }))
    renderTab({ onRequestTestPreview })

    await openEditModalFromSelectedTest()
    expect(await screen.findByTestId('mock-test-detail')).toBeInTheDocument()

    fireEvent.click(screen.getByRole('button', { name: 'Mark editor unsaved' }))
    expect(screen.getByRole('button', { name: 'Preview' })).toBeEnabled()
    fireEvent.click(screen.getByRole('button', { name: 'Preview' }))

    await waitFor(() => {
      expect(onRequestTestPreview).toHaveBeenCalledWith({
        gradebookCode: 'T1',
        testId: 'test-1',
        title: 'Unit Test',
      })
    })
  })

  it('updates the selected test header and publication state immediately from modal draft changes', async () => {
    mockTestsResponse([makeTest({ id: 'test-1', title: 'Unit Test', status: 'draft' })])
    fetchMock.mockResolvedValueOnce(makeResultsResponse({ testStatus: 'draft' }))
    const onSelectTest = vi.fn()
    renderTab({ onSelectTest })

    await openEditModalFromSelectedTest()
    expect(screen.getByLabelText('Test access: Draft')).toBeDisabled()
    expect(within(screen.getByTestId('test-workspace-trailing-actions')).getByRole('button', { name: 'Publish', hidden: true })).toBeEnabled()

    expect(await screen.findByTestId('mock-test-detail')).toHaveTextContent('Detail for Unit Test')
    expect(listFetchCalls(fetchMock)).toHaveLength(1)

    fireEvent.click(screen.getByRole('button', { name: 'Simulate draft change' }))

    await waitFor(() => {
      expect(onSelectTest).toHaveBeenLastCalledWith(expect.objectContaining({ title: 'Unit Test Draft' }))
      expect(screen.getByLabelText('Test access: Draft')).toBeDisabled()
      expect(within(screen.getByTestId('test-workspace-trailing-actions')).getByRole('button', { name: 'Publish', hidden: true })).toBeDisabled()
    })

    expect(screen.getByTestId('mock-test-detail')).toBeInTheDocument()
    expect(listFetchCalls(fetchMock)).toHaveLength(1)
  })

  it('keeps the selected workspace mounted and updates saved test metadata after autosave', async () => {
    mockTestsResponse([makeTest({ id: 'test-1', title: 'Unit Test', status: 'draft' })])
    fetchMock.mockResolvedValueOnce(makeResultsResponse({ testStatus: 'draft' }))
    const onSelectTest = vi.fn()
    renderTab({ onSelectTest })

    await openEditModalFromSelectedTest()
    expect(screen.getByLabelText('Test access: Draft')).toBeDisabled()

    expect(await screen.findByTestId('mock-test-detail')).toHaveTextContent('Detail for Unit Test')
    expect(listFetchCalls(fetchMock)).toHaveLength(1)

    fireEvent.click(screen.getByRole('button', { name: 'Simulate autosave update' }))

    await waitFor(() => {
      expect(screen.getByTestId('mock-test-detail')).toHaveTextContent('Detail for Unit Test Updated')
      expect(onSelectTest).toHaveBeenLastCalledWith(expect.objectContaining({ title: 'Unit Test Updated' }))
      expect(screen.getByLabelText('Test access: Draft')).toBeDisabled()
    })

    expect(screen.getByTestId('mock-test-detail')).toBeInTheDocument()
    expect(listFetchCalls(fetchMock)).toHaveLength(1)
  })

  it('creates a draft test directly and opens visual editing', async () => {
    const existingTests = [makeTest({ id: 'existing-released', title: 'Existing released test', status: 'open' }), makeTest({ id: 'existing-draft', title: 'Existing draft test', status: 'draft' })]
    mockTestsResponse(existingTests)
    const view = renderTab({ testsTabClickToken: 0 })

    expect(await screen.findByText('Existing released test')).toBeInTheDocument()

    const createdTest = makeTest({ id: 'created-test-id', title: 'Untitled 2026-05-14 10:45:00' })
    fetchMock.mockImplementation((url: string, init?: RequestInit) => {
      if (url === '/api/teacher/tests' && init?.method === 'POST') {
        return Promise.resolve({
          ok: true,
          json: async () => ({ test: createdTest }),
        })
      }
      if (typeof url === 'string' && url.includes('/api/teacher/tests?classroom_id=')) {
        return Promise.resolve({
          ok: true,
          json: async () => ({ tests: [createdTest, ...existingTests] }),
        })
      }
      if (url === '/api/teacher/tests/created-test-id/results') {
        return Promise.resolve(makeResultsResponse({
          testId: 'created-test-id',
          testTitle: 'Untitled 2026-05-14 10:45:00',
          testStatus: 'draft',
          students: [],
        }))
      }
      return Promise.reject(new Error(`Unexpected fetch ${String(url)}`))
    })

    fireEvent.click(screen.getByRole('button', { name: 'Create test' }))

    expect(await screen.findByTestId('mock-test-detail')).toHaveTextContent('Detail for Untitled 2026-05-14 10:45:00')
    const dialog = screen.getByRole('dialog')
    expect(within(dialog).getByRole('textbox', { name: 'Title' })).toHaveValue('Untitled Test')
    expect(within(dialog).queryByRole('heading', { name: 'Test' })).not.toBeInTheDocument()
    expect(fetchMock).toHaveBeenCalledWith('/api/teacher/tests', expect.objectContaining({
      method: 'POST',
      body: JSON.stringify({ classroom_id: classroom.id }),
    }))
    expect(screen.getByTestId('mock-test-detail')).toHaveAttribute('data-question-layout', 'split')
    expect(within(screen.getByRole('dialog')).getByRole('button', { name: 'Markdown' })).toHaveAttribute('aria-pressed', 'false')
    expect(screen.queryByRole('button', { name: 'Authoring' })).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Edit' })).not.toBeInTheDocument()
    view.rerender(<TeacherTestsTab classroom={classroom} testsTabClickToken={1} />)
    const newest = await screen.findByRole('button', { name: `T3 ${createdTest.title}`, exact: true })
    const existing = screen.getByRole('button', { name: 'T2 Existing released test', exact: true })
    expect(newest.compareDocumentPosition(existing) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
  })

  it('discards a newly created untouched Test when the authoring dialog closes', async () => {
    mockTestsResponse([])
    renderTab()

    expect(await screen.findByText('No tests yet')).toBeInTheDocument()

    const createdTest = makeTest({
      id: 'created-test-id',
      title: 'Untitled 2026-05-14 10:45:00',
      stats: { total_students: 0, responded: 0, questions_count: 0 },
    })
    let deleted = false
    fetchMock.mockImplementation((url: string, init?: RequestInit) => {
      if (url === '/api/teacher/tests' && init?.method === 'POST') {
        return Promise.resolve({
          ok: true,
          json: async () => ({ test: createdTest }),
        })
      }
      if (url === '/api/teacher/tests/created-test-id/discard-pristine' && init?.method === 'POST') {
        deleted = true
        return Promise.resolve({
          ok: true,
          json: async () => ({ discarded: true }),
        })
      }
      if (typeof url === 'string' && url.includes('/api/teacher/tests?classroom_id=')) {
        return Promise.resolve({
          ok: true,
          json: async () => ({ tests: deleted ? [] : [createdTest] }),
        })
      }
      return Promise.reject(new Error(`Unexpected fetch ${String(url)}`))
    })

    fireEvent.click(screen.getByRole('button', { name: 'Create test' }))
    const dialog = await screen.findByRole('dialog', { name: 'Edit test' })
    fireEvent.click(within(dialog).getByRole('button', { name: 'Close' }))

    await waitFor(() => {
      expect(fetchMock).toHaveBeenCalledWith(
        '/api/teacher/tests/created-test-id/discard-pristine',
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            expected_draft_version: 4,
            expected_test_updated_at: createdTest.updated_at,
          }),
        },
      )
    })
    expect(screen.queryByRole('dialog', { name: 'Edit test' })).not.toBeInTheDocument()
    expect(screen.getByText('No tests yet')).toBeInTheDocument()
  })

  it('keeps a newly created Test when another tab edits it before pristine cleanup', async () => {
    mockTestsResponse([])
    renderTab()

    expect(await screen.findByText('No tests yet')).toBeInTheDocument()

    const createdTest = makeTest({
      id: 'created-test-id',
      title: 'Untitled 2026-05-14 10:45:00',
      stats: { total_students: 0, responded: 0, questions_count: 0 },
    })
    const concurrentlyEditedTest = { ...createdTest, title: 'Edited in another tab' }
    fetchMock.mockImplementation((url: string, init?: RequestInit) => {
      if (url === '/api/teacher/tests' && init?.method === 'POST') {
        return Promise.resolve({ ok: true, json: async () => ({ test: createdTest }) })
      }
      if (url === '/api/teacher/tests/created-test-id/discard-pristine' && init?.method === 'POST') {
        return Promise.resolve({
          ok: true,
          json: async () => ({ discarded: false, test: concurrentlyEditedTest }),
        })
      }
      if (url === '/api/teacher/tests/created-test-id/results') {
        return Promise.resolve(makeResultsResponse())
      }
      if (typeof url === 'string' && url.includes('/api/teacher/tests?classroom_id=')) {
        return Promise.resolve({ ok: true, json: async () => ({ tests: [concurrentlyEditedTest] }) })
      }
      return Promise.reject(new Error(`Unexpected fetch ${String(url)}`))
    })

    fireEvent.click(screen.getByRole('button', { name: 'Create test' }))
    const dialog = await screen.findByRole('dialog', { name: 'Edit test' })
    fireEvent.click(within(dialog).getByRole('button', { name: 'Close' }))

    await waitFor(() => {
      expect(screen.queryByRole('dialog', { name: 'Edit test' })).not.toBeInTheDocument()
    })
    expect(screen.queryByText('No tests yet')).not.toBeInTheDocument()
    expect(screen.queryByText(/Unexpected fetch/)).not.toBeInTheDocument()
  })

  it('updates the tests list from edit modal draft title changes', async () => {
    mockTestsResponse([makeTest({ id: 'test-1', title: 'Unit Test', status: 'draft' })])
    fetchMock.mockResolvedValueOnce(makeResultsResponse({ testStatus: 'draft' }))
    const view = renderTab({ testsTabClickToken: 0 })

    expect(await openEditModalFromSelectedTest()).toHaveTextContent('Detail for Unit Test')
    expect(screen.getByTestId('mock-test-detail')).toHaveAttribute('data-classroom-name', classroom.title)

    fireEvent.click(screen.getByRole('button', { name: 'Simulate draft change' }))
    fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Close' }))

    view.rerender(
      <TeacherTestsTab
        classroom={classroom}
        testsTabClickToken={1}
      />
    )

    await waitFor(() => {
      expect(screen.getByText('Unit Test Draft')).toBeInTheDocument()
    })
    expect(screen.queryByText('Unit Test')).not.toBeInTheDocument()
  })

  it.each(['existing', 'shared'] as const)('publishes an unpublished test through the %s contract and removes Publish', async (testExperienceMode) => {
    fetchMock
      .mockResolvedValueOnce({
        ok: true,
        json: async () => ({ tests: [makeTest({ id: 'test-1', title: 'Unit Test', status: 'draft' })] }),
      })
      .mockResolvedValueOnce(makeResultsResponse({ testStatus: 'draft' }))
      .mockResolvedValueOnce({
        ok: true,
        json: async () => ({
          test: { id: 'test-1', classroom_id: classroom.id, title: 'Unit Test', status: 'draft' },
          draft_version: 7,
          questions: [
            {
              id: 'q1',
              question_type: 'multiple_choice',
              question_text: 'Ready to publish?',
              options: ['Yes', 'No'],
              correct_option: 0,
              points: 1,
            },
          ],
        }),
      })
      .mockResolvedValueOnce({
        ok: true,
        json: async () => ({ test: { id: 'test-1', classroom_id: classroom.id, status: 'closed' } }),
      })

    renderTab({ testExperienceMode })

    fireEvent.click(await screen.findByText('Unit Test'))
    expect(await screen.findByText('Alice Zephyr')).toBeInTheDocument()
    fireEvent.click(within(screen.getByTestId('test-workspace-trailing-actions')).getByRole('button', { name: 'Publish', hidden: true }))
    fireEvent.click(screen.getByRole('menuitem', { name: 'Publish today' }))

    expect(await screen.findByText('Publish test?')).toBeInTheDocument()
    expect(screen.getByText('Test will remain locked to students.')).toBeInTheDocument()
    fireEvent.click(within(screen.getByRole('dialog', { name: 'Publish test?' })).getByRole('button', { name: 'Publish' }))

    await waitFor(() => {
      expect(fetchMock).toHaveBeenCalledWith(testExperienceMode === 'shared' ? '/api/teacher/tests/test-1/publish' : '/api/teacher/tests/test-1', expect.objectContaining({ method: testExperienceMode === 'shared' ? 'POST' : 'PATCH' }))
    })

    const patchCall = fetchMock.mock.calls.find(
      ([url, init]: [string, RequestInit | undefined]) =>
        url === (testExperienceMode === 'shared' ? '/api/teacher/tests/test-1/publish' : '/api/teacher/tests/test-1') && init?.method === (testExperienceMode === 'shared' ? 'POST' : 'PATCH')
    )
    expect(patchCall).toBeTruthy()
    const publicationBody = JSON.parse((patchCall?.[1] as RequestInit).body as string)
    expect(publicationBody).toEqual({ status: 'closed', draft_version: 7 })
    expect(contextualTestPublicationRequestSchema.safeParse(publicationBody).success).toBe(true)

    await waitFor(() => {
      expect(screen.getByRole('button', { name: 'Test access: Closed' })).toBeEnabled()
      expect(screen.queryByRole('button', { name: 'Publish' })).not.toBeInTheDocument()
    })
    fireEvent.click(screen.getByRole('checkbox', { name: 'Select Alice Zephyr' }))
    expect(screen.getByRole('button', { name: 'Student actions for 1 selected' })).toBeEnabled()
    expect(screen.queryByRole('note', { name: /Publish the test first/ })).not.toBeInTheDocument()
    expect(listFetchCalls(fetchMock)).toHaveLength(1)
  })

  it('offers Return to draft for a closed test with no known work and cancels without a request', async () => {
    const test = makeTest({ title: 'Unit Test', status: 'closed', stats: { total_students: 1, responded: 0, questions_count: 1, open_access: 0 } })
    mockTestsResponse([test])
    fetchMock.mockResolvedValueOnce(makeResultsResponse({ testStatus: 'closed', students: [] }))
    renderTab()

    fireEvent.click(await screen.findByText('Unit Test'))
    await screen.findByRole('button', { name: 'Test access: Closed' })
    fireEvent.click(screen.getByRole('button', { name: /Test date:/ }))
    fireEvent.click(screen.getByRole('menuitem', { name: 'Unpublish' }))

    const dialog = screen.getByRole('dialog', { name: 'Return test to draft?' })
    expect(dialog).toHaveTextContent('Students will no longer see this test.')
    fireEvent.click(within(dialog).getByRole('button', { name: 'Cancel' }))
    expect(screen.queryByRole('dialog', { name: 'Return test to draft?' })).not.toBeInTheDocument()
    expect(fetchMock.mock.calls.some(([url]: [string]) => String(url).endsWith('/unpublish'))).toBe(false)
  })

  it.each([
    { title: 'Draft Test', status: 'draft' as const, responded: 0, openAccess: 0, offered: false },
    { title: 'Active Test', status: 'active' as const, responded: 0, openAccess: 0, offered: false },
    { title: 'Responded Test', status: 'closed' as const, responded: 1, openAccess: 0, offered: true },
    { title: 'Open Test', status: 'closed' as const, responded: 0, openAccess: 1, offered: true },
  ])('hides or disables Return to draft for $title', async ({ title, status, responded, openAccess, offered }) => {
    const test = makeTest({
      title, status,
      stats: { total_students: 1, responded, questions_count: 1, open_access: openAccess },
    })
    mockTestsResponse([test])
    fetchMock.mockResolvedValueOnce(makeResultsResponse({ testStatus: status, students: [] }))
    renderTab({ selectedTestId: 'test-1', selectedTestMode: 'grading' })

    await screen.findByRole('button', { name: `Edit T1 ${title}` })
    fireEvent.click(screen.getByRole('button', { name: offered ? /Test date:/ : 'More actions' }))
    if (offered) {
      expect(screen.getByRole('menuitem', { name: 'Unpublish' })).toBeDisabled()
    } else {
      expect(screen.queryByRole('menuitem', { name: 'Unpublish' })).not.toBeInTheDocument()
    }
  })

  it('returns a closed test to draft only after a matching acknowledgement', async () => {
    const test = makeTest({ title: 'Unit Test', status: 'closed', stats: { total_students: 0, responded: 0, questions_count: 1, open_access: 0 } })
    mockTestsResponse([test])
    fetchMock.mockResolvedValueOnce(makeResultsResponse({ testStatus: 'closed', students: [] }))
    fetchMock.mockResolvedValueOnce({ ok: true, json: async () => ({ test: { ...test, title: 'Saved title', status: 'draft' }, draft_version: 8 }) })
    renderTab()

    fireEvent.click(await screen.findByText('Unit Test'))
    await screen.findByRole('button', { name: 'Test access: Closed' })
    fireEvent.click(screen.getByRole('button', { name: /Test date:/ }))
    fireEvent.click(screen.getByRole('menuitem', { name: 'Unpublish' }))
    fireEvent.click(within(screen.getByRole('dialog', { name: 'Return test to draft?' })).getByRole('button', { name: 'Return to draft' }))

    await waitFor(() => expect(fetchMock).toHaveBeenCalledWith('/api/teacher/tests/test-1/unpublish', expect.objectContaining({ method: 'POST', body: '{}' })))
    await waitFor(() => expect(screen.getByRole('button', { name: 'Publish' })).toBeInTheDocument())
    expect(screen.getByRole('button', { name: 'Edit T1 Saved title' })).toBeInTheDocument()
    expect(screen.queryByRole('dialog', { name: 'Return test to draft?' })).not.toBeInTheDocument()
    expect(mockInvalidateGradebookForClassroom).toHaveBeenCalledOnce()
    expect(mockInvalidateGradebookForClassroom).toHaveBeenCalledWith(classroom.id)
  })

  it('keeps a conflict in the confirmation and permits retry', async () => {
    const test = makeTest({ title: 'Unit Test', status: 'closed', stats: { total_students: 0, responded: 0, questions_count: 1, open_access: 0 } })
    mockTestsResponse([test])
    fetchMock.mockResolvedValueOnce(makeResultsResponse({ testStatus: 'closed', students: [] }))
    fetchMock.mockResolvedValueOnce({ ok: false, status: 409, json: async () => ({ error: 'A student has started this test.' }) })
    fetchMock.mockResolvedValueOnce({ ok: true, json: async () => ({ test: { ...test, status: 'draft' }, draft_version: 2 }) })
    renderTab()

    fireEvent.click(await screen.findByText('Unit Test'))
    await screen.findByRole('button', { name: 'Test access: Closed' })
    fireEvent.click(screen.getByRole('button', { name: /Test date:/ }))
    fireEvent.click(screen.getByRole('menuitem', { name: 'Unpublish' }))
    await fetchJSONWithCache('teacher-test-detail:test-1', async () => ({ stamp: 'stale' }), 60_000)
    const dialog = screen.getByRole('dialog', { name: 'Return test to draft?' })
    fireEvent.click(within(dialog).getByRole('button', { name: 'Return to draft' }))
    expect(await within(dialog).findByRole('alert')).toHaveTextContent('A student has started this test.')
    expect(mockInvalidateGradebookForClassroom).not.toHaveBeenCalled()
    expect(listFetchCalls(fetchMock)).toHaveLength(1)
    const conflictCacheReload = vi.fn(async () => ({ stamp: 'fresh' }))
    expect(await fetchJSONWithCache('teacher-test-detail:test-1', conflictCacheReload)).toEqual({ stamp: 'stale' })
    expect(conflictCacheReload).not.toHaveBeenCalled()
    fireEvent.click(within(dialog).getByRole('button', { name: 'Return to draft' }))
    await waitFor(() => expect(screen.getByRole('button', { name: 'Publish' })).toBeInTheDocument())
  })

  it.each(['wrong test identity', 'invalid draft version'])(
    'does not repaint on a success acknowledgement with %s', async (problem) => {
      const test = makeTest({ title: 'Unit Test', status: 'closed', stats: { total_students: 0, responded: 0, questions_count: 1, open_access: 0 } })
      mockTestsResponse([test])
      fetchMock.mockResolvedValueOnce(makeResultsResponse({ testStatus: 'closed', students: [] }))
      fetchMock.mockResolvedValueOnce({
        ok: true,
        json: async () => ({
          test: { ...test, id: problem === 'wrong test identity' ? 'other' : test.id, status: 'draft' },
          draft_version: problem === 'invalid draft version' ? 0 : 4,
        }),
      })
      renderTab()

      fireEvent.click(await screen.findByText('Unit Test'))
      await screen.findByRole('button', { name: 'Test access: Closed' })
      fireEvent.click(screen.getByRole('button', { name: /Test date:/ }))
      fireEvent.click(screen.getByRole('menuitem', { name: 'Unpublish' }))
      await fetchJSONWithCache('teacher-test-detail:test-1', async () => ({ stamp: 'stale' }), 60_000)
      const dialog = screen.getByRole('dialog', { name: 'Return test to draft?' })
      fireEvent.click(within(dialog).getByRole('button', { name: 'Return to draft' }))
      expect(await within(dialog).findByRole('alert')).toHaveTextContent('Could not verify the saved test')
      expect(screen.queryByRole('button', { name: 'Publish' })).not.toBeInTheDocument()
      expect(mockInvalidateGradebookForClassroom).not.toHaveBeenCalled()
      expect(listFetchCalls(fetchMock)).toHaveLength(1)
      const malformedCacheReload = vi.fn(async () => ({ stamp: 'fresh' }))
      expect(await fetchJSONWithCache('teacher-test-detail:test-1', malformedCacheReload)).toEqual({ stamp: 'stale' })
      expect(malformedCacheReload).not.toHaveBeenCalled()
    },
  )

  it('keeps confirmation open and Escape disabled while returning, then ignores a response after selection changes', async () => {
    const first = makeTest({ id: 'test-1', title: 'First Test', status: 'closed', stats: { total_students: 0, responded: 0, questions_count: 1, open_access: 0 } })
    const second = makeTest({ id: 'test-2', title: 'Second Test', status: 'closed', stats: { total_students: 0, responded: 0, questions_count: 1, open_access: 0 } })
    mockTestsResponse([first, second])
    let firstServerStatus: 'closed' | 'draft' = 'closed'
    let resolveUnpublish!: (value: { ok: boolean; json: () => Promise<unknown> }) => void
    fetchMock.mockImplementation((url: string) => {
      if (url === '/api/teacher/tests/test-1/unpublish') {
        return new Promise((resolve) => { resolveUnpublish = resolve })
      }
      if (url.includes('/api/teacher/tests?classroom_id=')) {
        return Promise.resolve({ ok: true, json: async () => ({ tests: [{ ...first, status: 'draft' }, second] }) })
      }
      if (url.endsWith('/results')) {
        return Promise.resolve(makeResultsResponse({
          testId: url.includes('/test-2/') ? 'test-2' : 'test-1',
          testStatus: url.includes('/test-2/') ? 'closed' : firstServerStatus,
          students: [],
        }))
      }
      return Promise.reject(new Error(`Unexpected fetch ${url}`))
    })
    const view = renderTab({ selectedTestId: 'test-1', selectedTestMode: 'grading' })

    await screen.findByRole('button', { name: 'Edit T1 First Test' })
    fireEvent.click(screen.getByRole('button', { name: /Test date:/ }))
    fireEvent.click(screen.getByRole('menuitem', { name: 'Unpublish' }))
    const dialog = screen.getByRole('dialog', { name: 'Return test to draft?' })
    fireEvent.click(within(dialog).getByRole('button', { name: 'Return to draft' }))
    expect(within(dialog).getByRole('button', { name: 'Returning…' })).toBeDisabled()
    expect(within(dialog).getByRole('button', { name: 'Cancel' })).toBeDisabled()
    fireEvent.keyDown(document, { key: 'Escape' })
    expect(screen.getByRole('dialog', { name: 'Return test to draft?' })).toBeInTheDocument()

    view.rerender(<TeacherTestsTab classroom={classroom} selectedTestId="test-2" selectedTestMode="grading" />)
    await screen.findByRole('button', { name: 'Edit T2 Second Test' })
    await fetchJSONWithCache(`teacher-tests:${classroom.id}`, async () => ({ tests: [first, second] }), 60_000)
    await fetchJSONWithCache('teacher-test-detail:test-1', async () => ({ stamp: 'stale' }), 60_000)
    await act(async () => {
      firstServerStatus = 'draft'
      resolveUnpublish({ ok: true, json: async () => ({ test: { ...first, status: 'draft' }, draft_version: 3 }) })
    })
    await waitFor(() => expect(listFetchCalls(fetchMock)).toHaveLength(2))
    expect(mockInvalidateGradebookForClassroom).toHaveBeenCalledOnce()
    expect(mockInvalidateGradebookForClassroom).toHaveBeenCalledWith(classroom.id)
    const staleCacheReload = vi.fn(async () => ({ stamp: 'fresh' }))
    expect(await fetchJSONWithCache('teacher-test-detail:test-1', staleCacheReload)).toEqual({ stamp: 'fresh' })
    expect(staleCacheReload).toHaveBeenCalledOnce()
    expect(screen.getByRole('button', { name: 'Edit T2 Second Test' })).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Publish' })).not.toBeInTheDocument()
    view.rerender(<TeacherTestsTab classroom={classroom} selectedTestId="test-1" selectedTestMode="grading" />)
    await screen.findByRole('button', { name: 'Edit T1 First Test' })
    expect(screen.getByRole('button', { name: 'Publish' })).toBeInTheDocument()
  })

  it('publishes an unpublished test closed from the authoring dialog', async () => {
    fetchMock
      .mockResolvedValueOnce({
        ok: true,
        json: async () => ({ tests: [makeTest({ id: 'test-1', title: 'Unit Test', status: 'draft' })] }),
      })
      .mockResolvedValueOnce(makeResultsResponse({ testStatus: 'draft' }))
      .mockResolvedValueOnce({
        ok: true,
        json: async () => ({
          test: { id: 'test-1', title: 'Unit Test' },
          draft_version: 7,
          questions: [
            {
              id: 'q1',
              question_type: 'multiple_choice',
              question_text: 'Ready to publish?',
              options: ['Yes', 'No'],
              correct_option: 0,
              points: 1,
            },
          ],
        }),
      })
      .mockResolvedValueOnce(makeResultsResponse({ testStatus: 'draft' }))
      .mockResolvedValueOnce({
        ok: true,
        json: async () => ({ test: { id: 'test-1', status: 'closed' } }),
      })

    renderTab()

    await openEditModalFromSelectedTest()
    fireEvent.click(within(screen.getByRole('dialog', { name: 'Edit test' })).getByRole('button', { name: 'Publish' }))

    expect(await screen.findByText('Publish test?')).toBeInTheDocument()
    expect(screen.getByText('Test will remain locked to students.')).toBeInTheDocument()
    fireEvent.click(within(screen.getByRole('dialog', { name: 'Publish test?' })).getByRole('button', { name: 'Publish' }))

    await waitFor(() => {
      expect(fetchMock).toHaveBeenCalledWith('/api/teacher/tests/test-1', expect.objectContaining({ method: 'PATCH' }))
    })

    const patchCall = fetchMock.mock.calls.find(
      ([url, init]: [string, RequestInit | undefined]) =>
        url === '/api/teacher/tests/test-1' && init?.method === 'PATCH'
    )
    expect(patchCall).toBeTruthy()
    expect(JSON.parse((patchCall?.[1] as RequestInit).body as string)).toEqual({
      status: 'closed',
      draft_version: 7,
    })

    await waitFor(() => {
      expect(screen.getByRole('button', { name: 'Test access: Closed' })).toBeEnabled()
      expect(screen.queryByRole('button', { name: 'Publish' })).not.toBeInTheDocument()
    })
    expect(listFetchCalls(fetchMock)).toHaveLength(1)
  })

  it('requires a real title before publishing a Test', async () => {
    mockTestsResponse([
      makeTest({ id: 'test-1', title: 'Untitled 2026-05-14 10:45:00', status: 'draft' }),
    ])
    fetchMock.mockResolvedValueOnce(makeResultsResponse({
      testTitle: 'Untitled 2026-05-14 10:45:00',
      testStatus: 'draft',
    }))
    renderTab()

    fireEvent.click(await screen.findByText('Untitled 2026-05-14 10:45:00'))
    expect(await screen.findByText('Alice Zephyr')).toBeInTheDocument()
    fireEvent.click(
      within(screen.getByTestId('test-workspace-trailing-actions')).getByRole('button', {
        name: 'Publish',
      }),
    )

    fireEvent.click(screen.getByRole('menuitem', { name: 'Publish today' }))
    expect(await screen.findByText('Add a title before publishing this Test')).toBeInTheDocument()
    expect(screen.queryByText('Publish test?')).not.toBeInTheDocument()
    expect(fetchMock).not.toHaveBeenCalledWith('/api/teacher/tests/test-1', expect.anything())
  })

  it('confirms and opens access for all students from the test access menu', async () => {
    fetchMock
      .mockResolvedValueOnce({
        ok: true,
        json: async () => ({ tests: [makeTest({ id: 'test-1', title: 'Unit Test', status: 'active' })] }),
      })
      .mockResolvedValueOnce(makeResultsResponse({
        testStatus: 'active',
        students: [
          {
            student_id: 'student-1',
            name: 'Alice Zephyr',
            first_name: 'Alice',
            last_name: 'Zephyr',
            email: 'alice@example.com',
            status: 'submitted',
            submitted_at: null,
            last_activity_at: '2026-04-17T18:15:00.000Z',
            points_earned: 3,
            points_possible: 5,
            percent: 60,
            graded_open_responses: 0,
            ungraded_open_responses: 1,
            access_state: 'closed',
            effective_access: 'closed',
            access_source: 'student',
            focus_summary: null,
          },
        ],
      }))
      .mockResolvedValueOnce({
        ok: true,
        json: async () => ({ updated_count: 1, skipped_count: 0, state: 'open' }),
      })
      .mockResolvedValueOnce(makeResultsResponse({ testStatus: 'active' }))

    renderTab()

    fireEvent.click(await screen.findByText('Unit Test'))
    expect(await screen.findByText('Alice Zephyr')).toBeInTheDocument()

    fireEvent.click(screen.getByRole('button', { name: 'Test access: Closed' }))
    fireEvent.click(await screen.findByRole('menuitem', { name: 'Open for all 1' }))
    expect(await screen.findByText('Open access for 1 student?')).toBeInTheDocument()
    expect(
      fetchMock.mock.calls.some(
        ([url]: [string]) => typeof url === 'string' && url === '/api/teacher/tests/test-1/student-access'
      )
    ).toBe(false)

    fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Open Access' }))

    await waitFor(() => {
      expect(fetchMock).toHaveBeenCalledWith(
        '/api/teacher/tests/test-1/student-access',
        expect.objectContaining({ method: 'POST' })
      )
    })

    const accessCall = fetchMock.mock.calls.find(
      ([url]: [string]) => typeof url === 'string' && url === '/api/teacher/tests/test-1/student-access'
    )
    expect(accessCall).toBeTruthy()
    expect(JSON.parse(accessCall?.[1]?.body as string)).toMatchObject({
      student_ids: ['student-1'],
      state: 'open',
    })

    await waitFor(() => {
      expect(screen.getByRole('button', { name: 'Test access: Open to all' })).toBeInTheDocument()
    })
    expect(listFetchCalls(fetchMock)).toHaveLength(1)
  })

  it('shows a busy error inside the access confirmation so it can be retried', async () => {
    fetchMock
      .mockResolvedValueOnce({ ok: true, json: async () => ({ tests: [makeTest({ id: 'test-1', title: 'Unit Test', status: 'active' })] }) })
      .mockResolvedValueOnce(makeResultsResponse({ testStatus: 'active' }))
      .mockResolvedValueOnce({ ok: false, status: 409, json: async () => ({ error: 'Test is busy. Try again.' }) })
    renderTab()
    fireEvent.click(await screen.findByText('Unit Test'))
    await screen.findByText('Alice Zephyr')
    fireEvent.click(screen.getByRole('button', { name: 'Test access: Open to all' }))
    fireEvent.click(await screen.findByRole('menuitem', { name: 'Close for all 1' }))
    const dialog = await screen.findByRole('dialog')
    fireEvent.click(within(dialog).getByRole('button', { name: 'Close Access' }))
    expect(await within(dialog).findByRole('alert')).toHaveTextContent('Test is busy. Try again.')
    const retry = within(dialog).getByRole('button', { name: 'Close Access' })
    expect(retry).toBeEnabled()
    await waitFor(() => expect(retry).toHaveFocus())
  })

  it('names the one open student, keeps the initial grouping stable and closes only that make-up', async () => {
    const alice = makeGradingStudent({ effective_access: 'open' })
    const bob = makeGradingStudent({
      student_id: 'student-2', name: 'Bob Abel', first_name: 'Bob', last_name: 'Abel',
      effective_access: 'closed', status: 'returned',
    })
    fetchMock
      .mockResolvedValueOnce({
        ok: true,
        json: async () => ({ tests: [makeTest({ id: 'test-1', title: 'Unit Test', status: 'closed' })] }),
      })
      .mockResolvedValueOnce(makeResultsResponse({ testStatus: 'closed', students: [bob, alice] }))
      .mockResolvedValueOnce({
        ok: true, json: async () => ({ updated_count: 1, skipped_count: 0, state: 'closed' }),
      })
      .mockResolvedValueOnce(makeResultsResponse({
        testStatus: 'closed', students: [bob, { ...alice, effective_access: 'closed' }],
      }))

    renderTab()
    fireEvent.click(await screen.findByText('Unit Test'))
    const access = await screen.findByRole('button', { name: 'Test access: Open to 1' })
    const firstRow = () => screen.getAllByTestId(/^test-grading-student-row-/)[0]
    expect(firstRow()).toHaveTextContent('Alice Zephyr')
    expect(screen.getByText('2/2 submitted')).toBeVisible()
    fireEvent.click(access)
    expect(screen.getByRole('menuitem', { name: 'Open for all 2' })).toBeVisible()
    fireEvent.click(screen.getByRole('menuitem', { name: 'Close for Alice Zephyr' }))
    const dialog = await screen.findByRole('dialog', { name: 'Close access for Alice Zephyr?' })
    fireEvent.click(within(dialog).getByRole('button', { name: 'Close Access' }))
    await screen.findByRole('button', { name: 'Test access: Closed' })
    const update = fetchMock.mock.calls.find(([url]) => url.endsWith('/student-access'))
    expect(JSON.parse(update?.[1].body)).toMatchObject({ student_ids: ['student-1'], state: 'closed' })
    expect(firstRow()).toHaveTextContent('Alice Zephyr')
    const name = screen.getByRole('button', { name: 'Name' })
    fireEvent.click(name)
    expect(firstRow()).toHaveTextContent('Bob Abel')
    fireEvent.click(name)
    expect(firstRow()).toHaveTextContent('Alice Zephyr')
  })

  it('confirms and closes access for all students from the test access menu', async () => {
    fetchMock
      .mockResolvedValueOnce({
        ok: true,
        json: async () => ({ tests: [makeTest({ id: 'test-1', title: 'Unit Test', status: 'active' })] }),
      })
      .mockResolvedValueOnce(makeResultsResponse({ testStatus: 'active' }))
      .mockResolvedValueOnce({
        ok: true,
        json: async () => ({ updated_count: 1, skipped_count: 0, state: 'closed' }),
      })
      .mockResolvedValueOnce(makeResultsResponse({
        testStatus: 'active',
        students: [
          {
            student_id: 'student-1',
            name: 'Alice Zephyr',
            first_name: 'Alice',
            last_name: 'Zephyr',
            email: 'alice@example.com',
            status: 'in_progress',
            submitted_at: null,
            last_activity_at: '2026-04-17T18:15:00.000Z',
            points_earned: 0,
            points_possible: 5,
            percent: null,
            graded_open_responses: 0,
            ungraded_open_responses: 0,
            access_state: 'closed',
            effective_access: 'closed',
            access_source: 'student',
            focus_summary: null,
          },
          {
            student_id: 'student-2',
            name: 'Bob Yellow',
            first_name: 'Bob',
            last_name: 'Yellow',
            email: 'bob@example.com',
            status: 'in_progress',
            submitted_at: null,
            last_activity_at: '2026-04-17T18:10:00.000Z',
            points_earned: 0,
            points_possible: 5,
            percent: null,
            graded_open_responses: 0,
            ungraded_open_responses: 0,
            access_state: 'closed',
            effective_access: 'closed',
            access_source: 'student',
            focus_summary: null,
          },
        ],
      }))

    renderTab()

    fireEvent.click(await screen.findByText('Unit Test'))
    expect(await screen.findByText('Alice Zephyr')).toBeInTheDocument()

    fireEvent.click(screen.getByRole('button', { name: 'Test access: Open to all' }))
    fireEvent.click(await screen.findByRole('menuitem', { name: 'Close for all 1' }))
    expect(await screen.findByText('Close access for 1 student?')).toBeInTheDocument()

    fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Close Access' }))

    await waitFor(() => {
      expect(fetchMock).toHaveBeenCalledWith(
        '/api/teacher/tests/test-1/student-access',
        expect.objectContaining({ method: 'POST' })
      )
    })

    const accessCall = fetchMock.mock.calls.find(
      ([url]: [string]) => typeof url === 'string' && url === '/api/teacher/tests/test-1/student-access'
    )
    expect(accessCall).toBeTruthy()
    expect(JSON.parse(accessCall?.[1]?.body as string)).toMatchObject({
      student_ids: ['student-1'],
      state: 'closed',
    })

    await waitFor(() => {
      expect(screen.getByRole('button', { name: 'Test access: Closed' })).toBeInTheDocument()
    })
    expect(listFetchCalls(fetchMock)).toHaveLength(1)
  })

  it('shows test-card preview and access/submission counts without card status actions', async () => {
    const onRequestTestPreview = vi.fn()
    mockTestsResponse([
      makeTest({
        id: 'test-1',
        title: 'Unit Test',
        status: 'active',
        stats: {
          total_students: 2,
          responded: 2,
          submitted: 1,
          open_access: 1,
          closed_access: 1,
          questions_count: 3,
        },
      }),
    ])

    renderTab({ onRequestTestPreview })

    expect(await screen.findByText('Unit Test')).toBeInTheDocument()
    expect(screen.getByLabelText('1 of 2 submitted')).toHaveTextContent('1/2')
    expect(screen.getByText('Open to 1', { exact: true })).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Open test' })).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Close test' })).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Reopen test' })).not.toBeInTheDocument()

    expect(screen.getByRole('button', { name: 'Preview T1 Unit Test' })).toHaveTextContent(/^$/)
    fireEvent.click(screen.getByRole('button', { name: 'Preview T1 Unit Test' }))

    expect(onRequestTestPreview).toHaveBeenCalledWith({
      gradebookCode: 'T1',
      testId: 'test-1',
      title: 'Unit Test',
    })
    expect(listFetchCalls(fetchMock)).toHaveLength(1)
  })

  it('shows a closed badge when an active test is closed for all students', async () => {
    mockTestsResponse([
      makeTest({
        id: 'test-1',
        title: 'Unit Test',
        status: 'active',
        stats: {
          total_students: 2,
          responded: 1,
          submitted: 1,
          open_access: 0,
          closed_access: 2,
          questions_count: 3,
        },
      }),
    ])

    renderTab()

    expect(await screen.findByText('Unit Test')).toBeInTheDocument()
    expect(screen.getByText('Closed')).toBeInTheDocument()
    expect(screen.queryByText('Open')).not.toBeInTheDocument()
  })

  it('shows an open badge when a closed test has reopened student access', async () => {
    mockTestsResponse([
      makeTest({
        id: 'test-1',
        title: 'Unit Test',
        status: 'closed',
        stats: {
          total_students: 2,
          responded: 1,
          submitted: 1,
          open_access: 1,
          closed_access: 1,
          questions_count: 3,
        },
      }),
    ])

    renderTab()

    expect(await screen.findByText('Unit Test')).toBeInTheDocument()
    expect(screen.getByText('Open to 1')).toBeInTheDocument()
    expect(screen.queryByText('Closed')).not.toBeInTheDocument()
  })

  it('shows card reorder controls from the list actions menu and resets reorder mode when tests is revisited', async () => {
    mockTestsResponse([makeTest({ id: 'test-1', title: 'Unit Test' })])
    const view = renderTab({ testsTabClickToken: 0 })

    expect(await screen.findByText('Unit Test')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Drag to reorder T1 Unit Test' })).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Delete T1 Unit Test' })).not.toBeInTheDocument()
    toggleTestListControls()

    expect(screen.getByRole('button', { name: 'Drag to reorder T1 Unit Test' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Delete T1 Unit Test' })).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'More actions' }))
    expect(screen.getByRole('menuitemcheckbox', { name: 'Edit Tests' })).toHaveAttribute('aria-checked', 'true')
    fireEvent.click(screen.getByRole('menuitemcheckbox', { name: 'Edit Tests' }))
    expect(screen.queryByRole('button', { name: 'Drag to reorder T1 Unit Test' })).not.toBeInTheDocument()

    toggleTestListControls()
    view.rerender(
      <TeacherTestsTab
        classroom={classroom}
        testsTabClickToken={1}
      />
    )

    await waitFor(() => {
      expect(screen.queryByRole('button', { name: 'Drag to reorder T1 Unit Test' })).not.toBeInTheDocument()
    })
    expect(screen.queryByRole('button', { name: 'Drag to reorder T1 Unit Test' })).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Delete T1 Unit Test' })).not.toBeInTheDocument()
  })

  it('exits list edit mode on Escape after the menu closes', async () => {
    mockTestsResponse([makeTest({ id: 'test-1', title: 'Unit Test' })])
    renderTab()
    await screen.findByText('Unit Test')
    toggleTestListControls()

    fireEvent.click(screen.getByRole('button', { name: 'More actions' }))
    fireEvent.keyDown(screen.getByRole('menuitemcheckbox', { name: 'Edit Tests' }), { key: 'Escape' })
    expect(screen.queryByRole('menu')).not.toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Delete T1 Unit Test' })).toBeInTheDocument()

    fireEvent.click(screen.getByRole('button', { name: 'Delete T1 Unit Test' }))
    fireEvent.keyDown(window, { key: 'Escape' })
    expect(screen.getByRole('dialog')).toBeInTheDocument()
    fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Cancel' }))
    expect(screen.getByRole('button', { name: 'Delete T1 Unit Test' })).toBeInTheDocument()

    render(<div aria-hidden="true"><div role="dialog">Closing dialog</div></div>)
    fireEvent.keyDown(window, { key: 'Escape' })
    expect(screen.queryByRole('button', { name: 'Delete T1 Unit Test' })).not.toBeInTheDocument()
  })

  it('keeps list edit mode after deleting a test so another test can be deleted', async () => {
    const first = makeTest({ id: 'test-1', title: 'Unit Test' })
    const second = makeTest({ id: 'test-2', title: 'Second Test' })
    mockTestsResponse([first, second])
    renderTab()
    await screen.findByText('Unit Test')
    toggleTestListControls()

    fetchMock.mockResolvedValueOnce({ ok: true, json: async () => ({ success: true }) })
      .mockResolvedValueOnce({ ok: true, json: async () => ({ tests: [second] }) })
    fireEvent.click(screen.getByRole('button', { name: 'Delete T2 Unit Test' }))
    fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Delete' }))
    await waitFor(() => expect(screen.queryByText('Unit Test')).not.toBeInTheDocument())
    fireEvent.click(screen.getByRole('button', { name: 'Delete T1 Second Test' }))
    expect(screen.getByRole('dialog')).toHaveTextContent('Delete test?')
    fetchMock.mockResolvedValueOnce({ ok: true, json: async () => ({ success: true }) })
      .mockResolvedValueOnce({ ok: true, json: async () => ({ tests: [] }) })
    fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Delete' }))
    await waitFor(() => expect(fetchMock).toHaveBeenCalledWith('/api/teacher/tests/test-2', expect.objectContaining({ method: 'DELETE' })))
  })

  it('shows whole-test delete in list settings mode', async () => {
    mockTestsResponse([makeTest({ id: 'test-1', title: 'Unit Test' })])
    renderTab()

    expect(await screen.findByText('Unit Test')).toBeInTheDocument()
    toggleTestListControls()

    expect(screen.getByRole('button', { name: 'Drag to reorder T1 Unit Test' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Delete T1 Unit Test' })).toBeInTheDocument()
  })

  it('deletes a test from the list settings card action with confirmation', async () => {
    mockTestsResponse([makeTest({ id: 'test-1', title: 'Unit Test' })])
    renderTab()

    expect(await screen.findByText('Unit Test')).toBeInTheDocument()

    fetchMock
      .mockResolvedValueOnce({
        ok: true,
        json: async () => ({ success: true, responses_count: 0 }),
      })
      .mockResolvedValueOnce({
        ok: true,
        json: async () => ({ tests: [] }),
      })

    toggleTestListControls()
    fireEvent.click(screen.getByRole('button', { name: 'Delete T1 Unit Test' }))
    expect(await screen.findByText('Delete test?')).toBeInTheDocument()
    fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Delete' }))

    await waitFor(() => {
      expect(fetchMock).toHaveBeenCalledWith('/api/teacher/tests/test-1', expect.objectContaining({ method: 'DELETE' }))
    })
    await waitFor(() => {
      expect(screen.queryByText('Unit Test')).not.toBeInTheDocument()
    })
  })

  it('returns to the tests list when the tests tab is clicked again', async () => {
    const onSelectTest = vi.fn()

    mockTestsResponse([makeTest({ id: 'test-1', title: 'Unit Test' })])
    fetchMock.mockResolvedValueOnce(makeResultsResponse())
    const view = renderTab({ onSelectTest, testsTabClickToken: 0 })

    fireEvent.click(await screen.findByText('Unit Test'))
    expect(await screen.findByText('Alice Zephyr')).toBeInTheDocument()

    view.rerender(
      <TeacherTestsTab
        classroom={classroom}
        testsTabClickToken={1}
        onSelectTest={onSelectTest}
      />
    )

    await waitFor(() => {
      expect(screen.queryByText('Alice Zephyr')).not.toBeInTheDocument()
    })
    expect(screen.getByText('Unit Test')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Authoring' })).not.toBeInTheDocument()
    expect(onSelectTest).toHaveBeenLastCalledWith(null)
  })

  it('shows grading in the main pane and only renders the inspector after row selection', async () => {
    const onTestGradingContextChange = vi.fn()

    fetchMock
      .mockResolvedValueOnce({
        ok: true,
        json: async () => ({ tests: [makeTest({ id: 'test-1', title: 'Unit Test' })] }),
      })
      .mockResolvedValueOnce(makeResultsResponse())

    renderTab({ onTestGradingContextChange })

    fireEvent.click(await screen.findByText('Unit Test'))
    setOpenMock.mockClear()

    expect(await screen.findByText('Alice Zephyr')).toBeInTheDocument()
    expect(screen.queryByTestId('mock-test-grading-panel')).not.toBeInTheDocument()
    expect(setOpenMock).not.toHaveBeenCalledWith(true)
    expect(onTestGradingContextChange).toHaveBeenLastCalledWith({
      mode: 'grading',
      testId: 'test-1',
      studentId: null,
      studentName: null,
    })

    fireEvent.click(screen.getByText('Alice Zephyr'))

    await waitFor(() => {
      expect(screen.getByTestId('mock-test-grading-panel')).toHaveTextContent('Grading panel for test-1:student-1')
    })
    expect(setOpenMock).not.toHaveBeenCalledWith(true)
    expect(onTestGradingContextChange).toHaveBeenLastCalledWith({
      mode: 'grading',
      testId: 'test-1',
      studentId: 'student-1',
      studentName: 'Alice Zephyr',
    })
  })

  it('invalidates gradebook caches when test grading rows update', async () => {
    fetchMock
      .mockResolvedValueOnce({
        ok: true,
        json: async () => ({ tests: [makeTest({ id: 'test-1', title: 'Unit Test' })] }),
      })
      .mockResolvedValueOnce(makeResultsResponse())

    renderTab()

    fireEvent.click(await screen.findByText('Unit Test'))
    expect(await screen.findByText('Alice Zephyr')).toBeInTheDocument()

    act(() => {
      window.dispatchEvent(
        new CustomEvent(TEACHER_TEST_GRADING_ROW_UPDATED_EVENT, {
          detail: {
            testId: 'test-1',
            studentId: 'student-1',
            pointsEarned: 4,
            pointsPossible: 5,
            percent: 80,
            gradedOpenResponses: 1,
            ungradedOpenResponses: 0,
          },
        })
      )
    })

    expect(mockInvalidateGradebookForClassroom).toHaveBeenCalledWith(classroom.id)
  })

  it('keeps the online grader mounted across a paper draft and guards unsaved corrections before batch review', async () => {
    const original = globalThis.fetch
    vi.stubGlobal('fetch', (input: RequestInfo | URL, init?: RequestInit) => {
      if (String(input).endsWith('/paper/review')) return Promise.resolve(Response.json({ has_paper: true, enabled: false }))
      if (String(input).endsWith('/paper/drafts')) return Promise.resolve(Response.json({ needsReview: true, drafts: [{
        batchId: 'batch', version: 3, form: 'ABC', booklet: 1, studentId: 'student-2', pages: [{ page: 1, selected: 2 }],
      }] }))
      if (String(input).includes('/booklets/')) return Promise.resolve(Response.json({ questions: [{
        id: 'code', question_type: 'open_response', points: 3, question_text: 'Write code', options: [],
      }] }))
      return original(input, init)
    })
    fetchMock.mockResolvedValueOnce({ ok: true, json: async () => ({ tests: [makeTest({ id: 'test-1', title: 'Unit Test' })] }) })
      .mockResolvedValueOnce(makeResultsResponse({ students: [makeGradingStudent(), makeGradingStudent({
        student_id: 'student-2', name: 'Bob Zulu', first_name: 'Bob', last_name: 'Zulu', email: 'bob@example.com',
        status: 'not_started', last_activity_at: null,
      })] }))
    renderTab()
    fireEvent.click(await screen.findByText('Unit Test'))
    fireEvent.click(await screen.findByText('Alice Zephyr'))
    const panel = await screen.findByTestId('mock-test-grading-panel')
    fireEvent.click(await screen.findByText('Paper draft'))
    fireEvent.change(await screen.findByLabelText('Score for question 1'), { target: { value: '2' } })
    expect(panel).toBeInTheDocument()
    expect(panel).not.toBeVisible()
    fireEvent.click(screen.getByText('Alice Zephyr'))
    expect(screen.getByTestId('mock-test-grading-panel')).toBe(panel)
    expect(panel).toBeVisible()
    fireEvent.click(screen.getByRole('button', { name: 'Review scans' }))
    expect(await screen.findByRole('dialog', { name: 'Discard unsaved paper grades?' })).toBeVisible()
  })

  it('moves the selected grading student with up and down arrows', async () => {
    fetchMock
      .mockResolvedValueOnce({
        ok: true,
        json: async () => ({ tests: [makeTest({ id: 'test-1', title: 'Unit Test' })] }),
      })
      .mockResolvedValueOnce(makeResultsResponse({
        students: [
          makeGradingStudent(),
          makeGradingStudent({
            student_id: 'student-2',
            name: 'Bob Zulu',
            first_name: 'Bob',
            last_name: 'Zulu',
            email: 'bob@example.com',
            points_earned: 4,
            percent: 80,
          }),
        ],
      }))

    renderTab()

    fireEvent.click(await screen.findByText('Unit Test'))
    fireEvent.click(await screen.findByText('Alice Zephyr'))

    await waitFor(() => {
      expect(screen.getByTestId('mock-test-grading-panel')).toHaveTextContent('Grading panel for test-1:student-1')
    })

    const studentKeyboardRegion = screen.getByRole('region', { name: 'Test grading students' })
    fireEvent.keyDown(studentKeyboardRegion, { key: 'ArrowDown' })

    await waitFor(() => {
      expect(screen.getByTestId('mock-test-grading-panel')).toHaveTextContent('Grading panel for test-1:student-2')
    })

    fireEvent.keyDown(studentKeyboardRegion, { key: 'ArrowUp' })

    await waitFor(() => {
      expect(screen.getByTestId('mock-test-grading-panel')).toHaveTextContent('Grading panel for test-1:student-1')
    })
  })

  it('uses independent scroll containers for the selected test grading panes', async () => {
    fetchMock
      .mockResolvedValueOnce({
        ok: true,
        json: async () => ({ tests: [makeTest({ id: 'test-1', title: 'Unit Test' })] }),
      })
      .mockResolvedValueOnce(makeResultsResponse())

    renderTab()

    fireEvent.click(await screen.findByText('Unit Test'))

    const studentScrollPane = await screen.findByTestId('test-grading-student-scroll-pane')
    expect(studentScrollPane).toHaveClass('flex-1')
    expect(studentScrollPane).toHaveClass('overflow-auto')

    fireEvent.click(screen.getByText('Alice Zephyr'))

    const inspectorScrollPane = await screen.findByTestId('test-grading-inspector-scroll-pane')
    expect(inspectorScrollPane).toHaveClass('h-full')
    expect(inspectorScrollPane).toHaveClass('min-h-0')
    expect(inspectorScrollPane).toHaveClass('min-w-0')
    expect(inspectorScrollPane).toHaveClass('flex-1')
    expect(inspectorScrollPane).toHaveClass('overflow-x-hidden')
    expect(inspectorScrollPane).toHaveClass('overflow-y-auto')
    expect(within(inspectorScrollPane).getByTestId('mock-test-grading-panel')).toBeInTheDocument()
  })

  it('keeps the grading student table constrained on mobile widths', async () => {
    fetchMock
      .mockResolvedValueOnce({
        ok: true,
        json: async () => ({ tests: [makeTest({ id: 'test-1', title: 'Unit Test' })] }),
      })
      .mockResolvedValueOnce(makeResultsResponse())

    renderTab()

    fireEvent.click(await screen.findByText('Unit Test'))

    const studentScrollPane = await screen.findByTestId('test-grading-student-scroll-pane')
    expect(screen.getByRole('region', { name: 'Test grading students' })).toHaveAttribute(
      'aria-keyshortcuts',
      'ArrowUp ArrowDown Home End Escape',
    )
    const table = within(studentScrollPane).getByRole('table')
    expect(table).toHaveClass('table-fixed')
    expect(table).not.toHaveClass('lg:table-auto')

    const row = screen.getByTestId('test-grading-student-row-student-1')
    expect(within(row).getByText('Alice Zephyr').closest('td')).toHaveClass('min-w-0')
    expect(within(row).getByRole('button', { name: 'Review exits for Alice Zephyr' }).closest('td')).not.toHaveClass('hidden')
    expect(within(row).getByLabelText(/Away time/)).toBeInTheDocument()

    expect(screen.getByRole('columnheader', { name: 'Name' })).not.toHaveClass('hidden')
    expect(screen.getByRole('columnheader', { name: 'Seen' })).not.toHaveClass('hidden')
    expect(screen.getByRole('columnheader', { name: 'Exits' })).not.toHaveClass('hidden')
  })

  it('leaves rounded zero away time blank', async () => {
    fetchMock
      .mockResolvedValueOnce({
        ok: true,
        json: async () => ({ tests: [makeTest({ id: 'test-1', title: 'Unit Test' })] }),
      })
      .mockResolvedValueOnce(makeResultsResponse({
        students: [makeGradingStudent({
          focus_summary: {
            exit_count: 1,
            away_count: 1,
            away_total_seconds: 0.153,
            route_exit_attempts: 0,
            window_unmaximize_attempts: 0,
            last_away_started_at: '2026-04-17T18:15:00.000Z',
            last_away_ended_at: '2026-04-17T18:15:00.153Z',
          },
        })],
      }))

    renderTab()
    fireEvent.click(await screen.findByText('Unit Test'))

    const row = await screen.findByTestId('test-grading-student-row-student-1')
    expect(within(row).queryByLabelText(/Away time/)).not.toBeInTheDocument()
  })

  it('uses shared sorting, selection, and resizable grading columns', async () => {
    fetchMock
      .mockResolvedValueOnce({
        ok: true,
        json: async () => ({ tests: [makeTest({ id: 'test-1', title: 'Unit Test' })] }),
      })
      .mockResolvedValueOnce(makeResultsResponse({
        students: [
          makeGradingStudent(),
          makeGradingStudent({
            student_id: 'student-2',
            name: 'Bob Zulu',
            first_name: 'Bob',
            last_name: 'Zulu',
            email: 'bob@example.com',
            points_earned: 4,
            percent: 80,
          }),
        ],
      }))

    renderTab()

    fireEvent.click(await screen.findByText('Unit Test'))

    const nameResize = await screen.findByRole('separator', { name: 'Resize Name column' })
    expect(nameResize).toHaveAttribute('aria-valuenow', '180')
    expect(screen.getByRole('separator', { name: 'Resize Status column' })).toBeInTheDocument()
    expect(screen.getByRole('separator', { name: 'Resize Access column' })).toBeInTheDocument()
    expect(screen.getByRole('separator', { name: 'Resize Score column' })).toBeInTheDocument()

    fireEvent.keyDown(nameResize, { key: 'Home' })
    expect(nameResize).toHaveAttribute('aria-valuenow', '112')

    const contextBar = screen.getByTestId('test-grading-context-bar')
    expect(contextBar).toHaveTextContent('Unit Test')
    expect(within(contextBar).getByTitle('T1 Unit Test')).toBeVisible()
    expect(within(contextBar).queryByRole('button', { name: /back/i })).not.toBeInTheDocument()
    expect(contextBar).not.toHaveTextContent(/Draft|Active|Closed/)
    expect(within(contextBar).getByRole('button', { name: 'Test access: Open to all' })).toBeEnabled()
    expect(within(contextBar).queryByRole('button', { name: 'Edit Test' })).not.toBeInTheDocument()
    expect(within(contextBar).getByRole('button', { name: 'More actions' })).toBeEnabled()
    expect(within(contextBar).getByText('2/2 submitted')).toBeVisible()
    expect(within(contextBar).queryByRole('button', { name: /Student actions/ })).not.toBeInTheDocument()
    expect(screen.getByTestId('test-grading-student-scroll-pane').querySelector('thead')).toHaveClass(
      'sticky',
      'top-0',
    )

    const submittedStatusSort = screen.getByRole('button', {
      name: 'Status: Submitted, 2 students. Sort Submitted first',
    })
    expect(submittedStatusSort).toHaveAttribute('aria-pressed', 'false')
    fireEvent.click(submittedStatusSort)
    expect(submittedStatusSort).toHaveAttribute('aria-pressed', 'true')
    fireEvent.click(submittedStatusSort)
    expect(screen.getByRole('button', { name: 'Status: Returned, 0 students. Sort Submitted first' })).toHaveAttribute('aria-pressed', 'true')
    expect(screen.getByRole('columnheader', { name: 'Status' })).toHaveAttribute('aria-sort', 'other')

    fireEvent.click(screen.getByRole('checkbox', { name: 'Select Alice Zephyr' }))
    expect(screen.getByRole('checkbox', { name: 'Select all students' })).toHaveAttribute(
      'aria-checked',
      'mixed',
    )
    const gradingToolbar = screen.getByRole('toolbar', { name: 'Test grading actions' })
    const studentActionsButton = within(gradingToolbar).getByRole('button', {
      name: 'Student actions for 1 selected',
    })
    expect(studentActionsButton).toBeEnabled()
    expect(studentActionsButton).toHaveTextContent('1 selected')
    expect(within(gradingToolbar).getByRole('button', { name: 'Test access: Open to all' })).toBeInTheDocument()
    fireEvent.click(studentActionsButton)
    expect(screen.getAllByRole('menuitem').map((item) => item.textContent)).toEqual([
      'AI Grade 1 student',
      'Unsubmit',
      'Return',
      'Delete Work',
    ])
    expect(screen.getByRole('menuitem', { name: 'Return' }).querySelector('svg')).toHaveClass(
      'lucide-reply',
    )
    expect(screen.queryByRole('menuitem', { name: /Open selected/i })).not.toBeInTheDocument()
    expect(screen.queryByRole('menuitem', { name: /Clear selection/i })).not.toBeInTheDocument()
    fireEvent.keyDown(window, { key: 'Escape' })

    fireEvent.click(screen.getByRole('button', { name: 'Score' }))
    expect(screen.getByRole('button', { name: 'Status: Returned, 0 students. Sort Returned first' })).toHaveAttribute('aria-pressed', 'false')
    expect(screen.getByRole('columnheader', { name: 'Score' })).toHaveAttribute(
      'aria-sort',
      'ascending',
    )
    fireEvent.click(screen.getByRole('button', { name: 'Score' }))
    expect(screen.getByRole('columnheader', { name: 'Score' })).toHaveAttribute(
      'aria-sort',
      'descending',
    )
  })

  it('toggles the Status heading between Submitted and Returned', async () => {
    const statuses = ['not_started', 'in_progress', 'closed', 'returned', 'submitted'] as const
    const students = statuses.map((status, index) => makeGradingStudent({
      student_id: `student-${index + 1}`,
      name: `Student ${index + 1} Alpha${index + 1}`,
      first_name: `Student ${index + 1}`,
      last_name: `Alpha${index + 1}`,
      email: `student${index + 1}@example.com`,
      status,
    }))
    fetchMock
      .mockResolvedValueOnce({
        ok: true,
        json: async () => ({ tests: [makeTest({ id: 'test-1', title: 'Unit Test' })] }),
      })
      .mockResolvedValueOnce(makeResultsResponse({ students }))

    renderTab()
    fireEvent.click(await screen.findByText('Unit Test'))

    const rowIds = () => Array.from(
      screen.getByTestId('test-grading-student-scroll-pane').querySelectorAll('[data-test-grading-student-row-id]'),
      (row) => row.getAttribute('data-test-grading-student-row-id'),
    )
    const statusHeader = await screen.findByRole('columnheader', { name: 'Status' })
    const currentStatusButton = () => within(statusHeader).getByRole('button')
    expect(within(statusHeader).getAllByRole('button')).toHaveLength(1)
    expect(currentStatusButton()).toHaveTextContent('Status')
    expect(currentStatusButton()).toHaveAttribute('aria-pressed', 'false')
    expect(screen.getByText('2/5 submitted')).toBeVisible()
    fireEvent.click(currentStatusButton())
    expect(currentStatusButton()).toHaveAccessibleName('Status: Submitted, 1 student. Sort Returned first')
    expect(rowIds()).toEqual(['student-5', 'student-4', 'student-1', 'student-2', 'student-3'])
    expect(statusHeader).toHaveAttribute('aria-sort', 'ascending')

    currentStatusButton().focus()
    expect(currentStatusButton()).toHaveFocus()
    await userEvent.keyboard('{Enter}')
    expect(currentStatusButton()).toHaveAccessibleName('Status: Returned, 1 student. Sort Submitted first')
    expect(rowIds()).toEqual(['student-4', 'student-5', 'student-1', 'student-2', 'student-3'])
    expect(statusHeader).toHaveAttribute('aria-sort', 'other')

    fireEvent.click(currentStatusButton())
    expect(currentStatusButton()).toHaveAccessibleName('Status: Submitted, 1 student. Sort Returned first')
    expect(rowIds()).toEqual(['student-5', 'student-4', 'student-1', 'student-2', 'student-3'])
    expect(statusHeader).toHaveAttribute('aria-sort', 'ascending')
  })

  it('keeps selection while a menu is open and clears it with Escape after the menu is hidden', async () => {
    fetchMock
      .mockResolvedValueOnce({
        ok: true,
        json: async () => ({ tests: [makeTest({ id: 'test-1', title: 'Unit Test' })] }),
      })
      .mockResolvedValueOnce(makeResultsResponse())

    renderTab()

    fireEvent.click(await screen.findByText('Unit Test'))
    fireEvent.click(await screen.findByText('Alice Zephyr'))

    await waitFor(() => {
      expect(screen.getByTestId('mock-test-grading-panel')).toBeInTheDocument()
    })
    const selectedRow = screen.getByTestId('test-grading-student-row-student-1')
    expect(selectedRow).toHaveAttribute('id', 'test-grading-student-row-student-1')
    expect(selectedRow).toHaveAttribute('tabindex', '-1')
    expect(selectedRow).toHaveAttribute(
      'aria-selected',
      'true',
    )

    const workspaceFrame = selectedRow.closest('.workspace-entry')
    expect(workspaceFrame).not.toBeNull()

    const menu = render(<div role="menu" aria-hidden="false">User menu fixture</div>)
    fireEvent.keyDown(window, { key: 'Escape' })
    expect(screen.getByTestId('mock-test-grading-panel')).toBeInTheDocument()
    menu.rerender(<div role="menu" aria-hidden="true">User menu fixture</div>)
    fireEvent.keyDown(window, { key: 'Escape' })

    await waitFor(() => {
      expect(screen.queryByTestId('mock-test-grading-panel')).not.toBeInTheDocument()
      expect(selectedRow.closest('.workspace-entry')).toBe(workspaceFrame)
    })
  })

  it('clears batch selection and the active grading student with Escape from the student table', async () => {
    fetchMock
      .mockResolvedValueOnce({
        ok: true,
        json: async () => ({ tests: [makeTest({ id: 'test-1', title: 'Unit Test' })] }),
      })
      .mockResolvedValueOnce(makeResultsResponse())

    renderTab()

    fireEvent.click(await screen.findByText('Unit Test'))
    fireEvent.click(await screen.findByLabelText('Select Alice Zephyr'))
    fireEvent.click(await screen.findByText('Alice Zephyr'))

    await waitFor(() => {
      expect(screen.getByTestId('mock-test-grading-panel')).toBeInTheDocument()
    })
    expect(screen.getByLabelText('Select Alice Zephyr')).toBeChecked()

    fireEvent.keyDown(screen.getByTestId('test-grading-student-scroll-pane'), { key: 'Escape' })

    await waitFor(() => {
      expect(screen.queryByTestId('mock-test-grading-panel')).not.toBeInTheDocument()
    })
    expect(screen.getByLabelText('Select Alice Zephyr')).not.toBeChecked()
  })

  it('clears the selected grading row when clicking table chrome outside the highlighted row', async () => {
    fetchMock
      .mockResolvedValueOnce({
        ok: true,
        json: async () => ({ tests: [makeTest({ id: 'test-1', title: 'Unit Test' })] }),
      })
      .mockResolvedValueOnce(makeResultsResponse())

    renderTab()

    fireEvent.click(await screen.findByText('Unit Test'))
    fireEvent.click(await screen.findByText('Alice Zephyr'))

    await waitFor(() => {
      expect(screen.getByTestId('mock-test-grading-panel')).toBeInTheDocument()
    })

    fireEvent.pointerDown(screen.getByText('Score'))

    await waitFor(() => {
      expect(screen.queryByTestId('mock-test-grading-panel')).not.toBeInTheDocument()
    })
  })

  it('uses controlled test params and reports selection changes through search params', async () => {
    const updateSearchParams = vi.fn((updater: (params: URLSearchParams) => void) => {
      const params = new URLSearchParams('tab=tests')
      updater(params)
    })

    mockTestsResponse([makeTest({ id: 'test-1', title: 'Unit Test' })])
    fetchMock.mockResolvedValueOnce(makeResultsResponse())
    renderTab({ selectedTestId: null, updateSearchParams })

    fireEvent.click(await screen.findByText('Unit Test'))

    expect(updateSearchParams).toHaveBeenCalledWith(expect.any(Function), undefined)
    const params = new URLSearchParams('tab=tests')
    updateSearchParams.mock.calls[0][0](params)
    expect(params.get('testId')).toBe('test-1')
    expect(params.get('testMode')).toBe('grading')
    expect(params.get('testStudentId')).toBeNull()
  })

  it('reports selected grading student changes through search params', async () => {
    const updateSearchParams = vi.fn((updater: (params: URLSearchParams) => void) => {
      const params = new URLSearchParams('tab=tests')
      updater(params)
    })

    mockTestsResponse([makeTest({ id: 'test-1', title: 'Unit Test' })])
    fetchMock.mockResolvedValueOnce(makeResultsResponse())
    renderTab({ updateSearchParams })

    fireEvent.click(await screen.findByText('Unit Test'))
    expect(await screen.findByText('Alice Zephyr')).toBeInTheDocument()
    fireEvent.click(screen.getByText('Alice Zephyr'))

    await waitFor(() => {
      expect(updateSearchParams).toHaveBeenCalledTimes(2)
    })

    const params = new URLSearchParams('tab=tests&testId=test-1&testMode=grading')
    updateSearchParams.mock.calls[1][0](params)
    expect(params.get('testId')).toBe('test-1')
    expect(params.get('testMode')).toBe('grading')
    expect(params.get('testStudentId')).toBe('student-1')
  })

  it('opens controlled authoring params in the test editor', async () => {
    const updateSearchParams = vi.fn()

    mockTestsResponse([makeTest({ id: 'test-1', title: 'Unit Test' })])

    renderTab({
      selectedTestId: 'test-1',
      selectedTestMode: 'authoring',
      updateSearchParams,
    })

    expect(await screen.findByTestId('mock-test-detail')).toHaveAttribute('data-question-layout', 'split')
    expect(screen.queryByText('Alice Zephyr')).not.toBeInTheDocument()
    expect(resultsFetchCalls(fetchMock)).toHaveLength(0)
    expect(updateSearchParams).not.toHaveBeenCalled()
  })

  it('returns controlled authoring params to grading params when the editor closes', async () => {
    const updateSearchParams = vi.fn((updater: (params: URLSearchParams) => void) => {
      const params = new URLSearchParams('tab=tests&testId=test-1&testMode=authoring')
      updater(params)
    })

    mockTestsResponse([makeTest({ id: 'test-1', title: 'Unit Test' })])

    renderTab({
      selectedTestId: 'test-1',
      selectedTestMode: 'authoring',
      updateSearchParams,
    })

    expect(await screen.findByTestId('mock-test-detail')).toBeInTheDocument()

    fireEvent.click(screen.getByRole('button', { name: 'Close' }))

    await waitFor(() => {
      expect(updateSearchParams).toHaveBeenCalledWith(expect.any(Function), { replace: true })
    })
    const params = new URLSearchParams('tab=tests&testId=test-1&testMode=authoring')
    updateSearchParams.mock.calls[0][0](params)
    expect(params.get('testId')).toBe('test-1')
    expect(params.get('testMode')).toBe('grading')
    expect(params.get('testStudentId')).toBeNull()
  })

  it('models Browser Back by following controlled test params back to summary', async () => {
    mockTestsResponse([makeTest({ id: 'test-1', title: 'Unit Test' })])
    const view = renderTab({ selectedTestId: 'test-1', selectedTestMode: 'authoring' })

    expect(await screen.findByTestId('mock-test-detail')).toBeInTheDocument()

    view.rerender(
      <TeacherTestsTab
        classroom={classroom}
        selectedTestId={null}
        selectedTestMode={null}
      />
    )

    await waitFor(() => {
      expect(screen.queryByTestId('mock-test-detail')).not.toBeInTheDocument()
    })
    expect(screen.getByText('Unit Test')).toBeInTheDocument()
  })

  it('keeps valid controlled test params while the test list is still loading', async () => {
    let resolveTests:
      | ((value: { ok: boolean; json: () => Promise<any> }) => void)
      | null = null
    const updateSearchParams = vi.fn()

    fetchMock.mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          resolveTests = resolve
        }) as unknown as Promise<Response>,
    )

    renderTab({
      selectedTestId: 'test-1',
      selectedTestMode: 'authoring',
      updateSearchParams,
    })

    await act(async () => {
      await Promise.resolve()
    })

    expect(updateSearchParams).not.toHaveBeenCalled()

    await act(async () => {
      resolveTests?.({
        ok: true,
        json: async () => ({ tests: [makeTest({ id: 'test-1', title: 'Unit Test' })] }),
      })
      await Promise.resolve()
    })

    expect(await screen.findByTestId('mock-test-detail')).toBeInTheDocument()
    expect(resultsFetchCalls(fetchMock)).toHaveLength(0)
    expect(updateSearchParams).not.toHaveBeenCalled()
  })

  it('keeps controlled test params intact when the tests list fails', async () => {
    const updateSearchParams = vi.fn()
    fetchMock.mockResolvedValueOnce({
      ok: false,
      json: async () => ({ error: 'Database unavailable' }),
    })

    renderTab({
      selectedTestId: 'test-1',
      selectedTestMode: 'authoring',
      updateSearchParams,
    })

    expect(await screen.findByText('Tests unavailable')).toBeInTheDocument()
    expect(updateSearchParams).not.toHaveBeenCalled()
  })

  it('replaces invalid controlled test params with summary params', async () => {
    const updateSearchParams = vi.fn()

    mockTestsResponse([makeTest({ id: 'test-1', title: 'Unit Test' })])
    renderTab({ selectedTestId: 'missing-test', selectedTestMode: 'grading', updateSearchParams })

    await waitFor(() => {
      expect(updateSearchParams).toHaveBeenCalledWith(expect.any(Function), { replace: true })
    })

    const params = new URLSearchParams('tab=tests&testId=missing-test&testMode=grading&testStudentId=student-1')
    updateSearchParams.mock.calls[0][0](params)
    expect(params.get('tab')).toBe('tests')
    expect(params.get('testId')).toBeNull()
    expect(params.get('testMode')).toBeNull()
    expect(params.get('testStudentId')).toBeNull()
  })

  it('polls grading rows only while grading is visible and focused', async () => {
    let visibilityState: DocumentVisibilityState = 'visible'
    let hasFocus = true

    Object.defineProperty(document, 'visibilityState', {
      configurable: true,
      get: () => visibilityState,
    })
    vi.spyOn(document, 'hasFocus').mockImplementation(() => hasFocus)
    const setIntervalSpy = vi
      .spyOn(window, 'setInterval')
      .mockImplementation((() => 1) as typeof window.setInterval)
    const clearIntervalSpy = vi
      .spyOn(window, 'clearInterval')
      .mockImplementation((() => undefined) as typeof window.clearInterval)

    fetchMock
      .mockResolvedValueOnce({
        ok: true,
        json: async () => ({ tests: [makeTest({ id: 'test-1', title: 'Unit Test', status: 'active' })] }),
      })
      .mockResolvedValue(makeResultsResponse())

    renderTab()

    fireEvent.click(await screen.findByText('Unit Test'))

    expect(await screen.findByText('Alice Zephyr')).toBeInTheDocument()
    expect(resultsFetchCalls(fetchMock)).toHaveLength(1)
    expect(setIntervalSpy).toHaveBeenCalledWith(expect.any(Function), 15_000)

    hasFocus = false
    window.dispatchEvent(new Event('blur'))
    expect(clearIntervalSpy).toHaveBeenCalled()

    hasFocus = true
    await act(async () => {
      window.dispatchEvent(new Event('focus'))
      await Promise.resolve()
    })

    await waitFor(() => {
      expect(resultsFetchCalls(fetchMock)).toHaveLength(2)
    })

    visibilityState = 'hidden'
    await act(async () => {
      document.dispatchEvent(new Event('visibilitychange'))
      await Promise.resolve()
    })

    await act(async () => {
      window.dispatchEvent(new Event('focus'))
      await Promise.resolve()
    })

    expect(resultsFetchCalls(fetchMock)).toHaveLength(2)

    visibilityState = 'visible'
    await act(async () => {
      document.dispatchEvent(new Event('visibilitychange'))
      await Promise.resolve()
    })

    await waitFor(() => {
      expect(resultsFetchCalls(fetchMock)).toHaveLength(3)
    })
  })

  it('keeps grading rows visible while a background poll refreshes', async () => {
    let intervalCallback: (() => void) | null = null
    let resolvePoll:
      | ((value: { ok: boolean; json: () => Promise<any> }) => void)
      | null = null

    Object.defineProperty(document, 'visibilityState', {
      configurable: true,
      get: () => 'visible',
    })
    vi.spyOn(document, 'hasFocus').mockImplementation(() => true)
    vi.spyOn(window, 'setInterval').mockImplementation(((callback: TimerHandler) => {
      intervalCallback = callback as () => void
      return 1
    }) as typeof window.setInterval)

    const pollResultsPromise = new Promise<{ ok: boolean; json: () => Promise<any> }>((resolve) => {
      resolvePoll = resolve
    })

    fetchMock
      .mockResolvedValueOnce({
        ok: true,
        json: async () => ({ tests: [makeTest({ id: 'test-1', title: 'Unit Test', status: 'active' })] }),
      })
      .mockResolvedValueOnce(makeResultsResponse())
      .mockImplementationOnce(() => pollResultsPromise as unknown as Promise<Response>)

    renderTab()

    fireEvent.click(await screen.findByText('Unit Test'))

    expect(await screen.findByText('Alice Zephyr')).toBeInTheDocument()
    expect(screen.getByText('Ungraded')).toBeInTheDocument()
    const icons = within(screen.getByTestId('test-grading-student-row-student-1')).getAllByTestId('assessment-status-icon-submitted')
    expect(icons).toHaveLength(2)
    for (const icon of icons) expect(icon).toHaveClass('text-success')
    expect(screen.getByRole('columnheader', { name: 'Status' })).toBeInTheDocument()
    expect(screen.getByRole('columnheader', { name: 'Access' })).toBeInTheDocument()
    expect(screen.getByText('Submitted')).toBeVisible()

    await act(async () => {
      intervalCallback?.()
      await Promise.resolve()
    })

    expect(screen.getByText('Alice Zephyr')).toBeInTheDocument()
    expect(screen.getByText('Ungraded')).toBeInTheDocument()
    await waitFor(() => {
      expect(screen.getByRole('status')).toHaveTextContent('Refreshing grades')
    })

    await act(async () => {
      resolvePoll?.(
        makeResultsResponse({
          students: [
            {
              student_id: 'student-1',
              name: 'Alice Zephyr',
              first_name: 'Alice',
              last_name: 'Zephyr',
              email: 'alice@example.com',
              status: 'submitted',
              submitted_at: null,
              last_activity_at: '2026-04-17T18:20:00.000Z',
              points_earned: 4,
              points_possible: 5,
              percent: 80,
              graded_open_responses: 1,
              ungraded_open_responses: 0,
              focus_summary: null,
            },
          ],
        })
      )
      await Promise.resolve()
    })

    await waitFor(() => {
      expect(screen.getByText('4/5')).toBeInTheDocument()
    })
    await waitFor(() => {
      expect(screen.queryByRole('status')).not.toBeInTheDocument()
    })
  })

  it('shows a simple exit alert and unreviewed row highlight when polling detects a new exit', async () => {
    let intervalCallback: (() => void) | null = null
    let resolvePoll:
      | ((value: { ok: boolean; json: () => Promise<any> }) => void)
      | null = null

    Object.defineProperty(document, 'visibilityState', {
      configurable: true,
      get: () => 'visible',
    })
    vi.spyOn(document, 'hasFocus').mockImplementation(() => true)
    vi.spyOn(window, 'setInterval').mockImplementation(((callback: TimerHandler) => {
      intervalCallback = callback as () => void
      return 1
    }) as typeof window.setInterval)

    const pollResultsPromise = new Promise<{ ok: boolean; json: () => Promise<any> }>((resolve) => {
      resolvePoll = resolve
    })
    const focusSummary = {
      exit_count: 0,
      away_count: 0,
      away_total_seconds: 0,
      route_exit_attempts: 0,
      window_unmaximize_attempts: 0,
      last_away_started_at: null,
      last_away_ended_at: null,
    }

    fetchMock
      .mockResolvedValueOnce({
        ok: true,
        json: async () => ({ tests: [makeTest({ id: 'test-1', title: 'Unit Test', status: 'active' })] }),
      })
      .mockResolvedValueOnce(makeResultsResponse({
        students: [makeGradingStudent({ focus_summary: focusSummary })],
      }))
      .mockImplementationOnce(() => pollResultsPromise as unknown as Promise<Response>)

    renderTab()

    fireEvent.click(await screen.findByText('Unit Test'))

    const row = await screen.findByTestId('test-grading-student-row-student-1')
    expect(screen.queryByTestId('test-exit-detected-alert')).not.toBeInTheDocument()
    expect(within(row).queryByRole('button', { name: /Review exits/ })).not.toBeInTheDocument()

    await act(async () => {
      intervalCallback?.()
      await Promise.resolve()
    })

    await act(async () => {
      resolvePoll?.(
        makeResultsResponse({
          students: [
            makeGradingStudent({
              focus_summary: {
                ...focusSummary,
                exit_count: 1,
                away_count: 1,
                away_total_seconds: 12,
              },
            }),
          ],
        })
      )
      await Promise.resolve()
    })

    const alert = await screen.findByRole('button', { name: /New exits · 1 student/ })
    const highlightedRow = screen.getByTestId('test-grading-student-row-student-1')
    expect(highlightedRow).toHaveClass('bg-warning-bg')
    expect(within(highlightedRow).getByText('1')).toHaveClass('text-warning')
    fireEvent.click(highlightedRow)
    expect(alert).toBeInTheDocument()

    fireEvent.click(alert)
    const dialog = await screen.findByRole('dialog', { name: 'Test exits' })
    expect(within(dialog).getByText('Alice Zephyr')).toBeVisible()
    fireEvent.click(within(dialog).getByRole('button', { name: 'Mark reviewed for Alice Zephyr' }))
    expect(screen.queryByTestId('test-exit-detected-alert')).not.toBeInTheDocument()
    expect(highlightedRow).toHaveClass('bg-surface-selected')
    expect(within(highlightedRow).getByText('1')).toHaveClass('text-text-muted')
  })

  it('does not start polling when the server reports the test is closed', async () => {
    let visibilityState: DocumentVisibilityState = 'visible'
    let hasFocus = true

    Object.defineProperty(document, 'visibilityState', {
      configurable: true,
      get: () => visibilityState,
    })
    vi.spyOn(document, 'hasFocus').mockImplementation(() => hasFocus)
    const setIntervalSpy = vi
      .spyOn(window, 'setInterval')
      .mockImplementation((() => 1) as typeof window.setInterval)

    fetchMock
      .mockResolvedValueOnce({
        ok: true,
        json: async () => ({ tests: [makeTest({ id: 'test-1', title: 'Unit Test', status: 'active' })] }),
      })
      .mockResolvedValue(makeResultsResponse({ testStatus: 'closed' }))

    renderTab()

    fireEvent.click(await screen.findByText('Unit Test'))

    expect(await screen.findByText('Alice Zephyr')).toBeInTheDocument()
    expect(resultsFetchCalls(fetchMock)).toHaveLength(1)
    expect(setIntervalSpy).not.toHaveBeenCalledWith(expect.any(Function), 15_000)

    await act(async () => {
      window.dispatchEvent(new Event('focus'))
      document.dispatchEvent(new Event('visibilitychange'))
      await Promise.resolve()
    })

    expect(resultsFetchCalls(fetchMock)).toHaveLength(1)
  })

  it('does not poll grades when every student has closed access', async () => {
    let visibilityState: DocumentVisibilityState = 'visible'
    let hasFocus = true

    Object.defineProperty(document, 'visibilityState', {
      configurable: true,
      get: () => visibilityState,
    })
    vi.spyOn(document, 'hasFocus').mockImplementation(() => hasFocus)
    const setIntervalSpy = vi
      .spyOn(window, 'setInterval')
      .mockImplementation((() => 1) as typeof window.setInterval)

    fetchMock
      .mockResolvedValueOnce({
        ok: true,
        json: async () => ({ tests: [makeTest({ id: 'test-1', title: 'Unit Test', status: 'active' })] }),
      })
      .mockResolvedValue(
        makeResultsResponse({
          students: [
            {
              student_id: 'student-1',
              name: 'Alice Zephyr',
              first_name: 'Alice',
              last_name: 'Zephyr',
              email: 'alice@example.com',
              status: 'closed',
              submitted_at: null,
              last_activity_at: '2026-04-17T18:15:00.000Z',
              points_earned: 3,
              points_possible: 5,
              percent: 60,
              graded_open_responses: 0,
              ungraded_open_responses: 1,
              access_state: 'closed',
              effective_access: 'closed',
              access_source: 'student',
              focus_summary: null,
            },
          ],
        })
      )

    renderTab()

    fireEvent.click(await screen.findByText('Unit Test'))

    expect(await screen.findByText('Alice Zephyr')).toBeInTheDocument()
    expect(resultsFetchCalls(fetchMock)).toHaveLength(1)
    expect(setIntervalSpy).not.toHaveBeenCalledWith(expect.any(Function), 15_000)

    await act(async () => {
      window.dispatchEvent(new Event('focus'))
      document.dispatchEvent(new Event('visibilitychange'))
      await Promise.resolve()
    })

    expect(resultsFetchCalls(fetchMock)).toHaveLength(1)
    expect(screen.queryByRole('status')).not.toBeInTheDocument()
  })

  it('starts polling a closed published test when a student has open access', async () => {
    let visibilityState: DocumentVisibilityState = 'visible'
    let hasFocus = true

    Object.defineProperty(document, 'visibilityState', {
      configurable: true,
      get: () => visibilityState,
    })
    vi.spyOn(document, 'hasFocus').mockImplementation(() => hasFocus)
    const setIntervalSpy = vi
      .spyOn(window, 'setInterval')
      .mockImplementation((() => 1) as typeof window.setInterval)

    fetchMock
      .mockResolvedValueOnce({
        ok: true,
        json: async () => ({ tests: [makeTest({ id: 'test-1', title: 'Unit Test', status: 'closed' })] }),
      })
      .mockResolvedValue(makeResultsResponse({
        testStatus: 'closed',
        students: [makeGradingStudent({
          access_state: 'open',
          effective_access: 'open',
          access_source: 'student',
        })],
      }))

    renderTab()

    fireEvent.click(await screen.findByText('Unit Test'))

    expect(await screen.findByText('Alice Zephyr')).toBeInTheDocument()
    expect(resultsFetchCalls(fetchMock)).toHaveLength(1)
    expect(setIntervalSpy).toHaveBeenCalledWith(expect.any(Function), 15_000)
  })

  it('ignores stale grading responses after switching to a different test', async () => {
    let resolveFirstResults:
      | ((value: { ok: boolean; json: () => Promise<any> }) => void)
      | null = null
    let resolveSecondResults:
      | ((value: { ok: boolean; json: () => Promise<any> }) => void)
      | null = null

    const firstResultsPromise = new Promise<{ ok: boolean; json: () => Promise<any> }>((resolve) => {
      resolveFirstResults = resolve
    })
    const secondResultsPromise = new Promise<{ ok: boolean; json: () => Promise<any> }>((resolve) => {
      resolveSecondResults = resolve
    })

    fetchMock
      .mockResolvedValueOnce({
        ok: true,
        json: async () => ({
          tests: [
            makeTest({ id: 'test-1', title: 'Unit Test A' }),
            makeTest({ id: 'test-2', title: 'Unit Test B' }),
          ],
        }),
      })
      .mockImplementationOnce(() => firstResultsPromise as unknown as Promise<Response>)
      .mockImplementationOnce(() => secondResultsPromise as unknown as Promise<Response>)

    const view = renderTab({ testsTabClickToken: 0 })

    fireEvent.click(await screen.findByText('Unit Test A'))

    view.rerender(
      <TeacherTestsTab
        classroom={classroom}
        testsTabClickToken={1}
      />
    )

    await waitFor(() => {
      expect(screen.queryByTestId('mock-test-detail')).not.toBeInTheDocument()
    })

    fireEvent.click(screen.getByText('Unit Test B'))

    await act(async () => {
      resolveSecondResults?.(
        makeResultsResponse({
          testId: 'test-2',
          testTitle: 'Unit Test B',
          students: [
            {
              student_id: 'student-2',
              name: 'Bob Yellow',
              first_name: 'Bob',
              last_name: 'Yellow',
              email: 'bob@example.com',
              status: 'submitted',
              submitted_at: null,
              last_activity_at: '2026-04-17T18:20:00.000Z',
              points_earned: 4,
              points_possible: 5,
              percent: 80,
              graded_open_responses: 1,
              ungraded_open_responses: 0,
              focus_summary: null,
            },
          ],
        })
      )
      await Promise.resolve()
    })

    expect(await screen.findByText('Bob Yellow')).toBeInTheDocument()

    await act(async () => {
      resolveFirstResults?.(
        makeResultsResponse({
          testId: 'test-1',
          testTitle: 'Unit Test A',
          students: [
            {
              student_id: 'student-1',
              name: 'Alice Zephyr',
              first_name: 'Alice',
              last_name: 'Zephyr',
              email: 'alice@example.com',
              status: 'submitted',
              submitted_at: null,
              last_activity_at: '2026-04-17T18:15:00.000Z',
              points_earned: 3,
              points_possible: 5,
              percent: 60,
              graded_open_responses: 0,
              ungraded_open_responses: 1,
              focus_summary: null,
            },
          ],
        })
      )
      await Promise.resolve()
    })

    await waitFor(() => {
      expect(screen.getByText('Bob Yellow')).toBeInTheDocument()
      expect(screen.queryByText('Alice Zephyr')).not.toBeInTheDocument()
    })
  })

  it('returns closed unsubmitted work even when open responses are ungraded', async () => {
    const student = makeGradingStudent({
      status: 'closed',
      access_state: 'closed',
      effective_access: 'closed',
      points_earned: 0,
      percent: null,
      graded_open_responses: 0,
      ungraded_open_responses: 1,
    })
    fetchMock
      .mockResolvedValueOnce({
        ok: true,
        json: async () => ({ tests: [makeTest({ id: 'test-1', title: 'Unit Test', status: 'active' })] }),
      })
      .mockResolvedValueOnce(makeResultsResponse({ students: [student] }))
      .mockResolvedValueOnce({
        ok: true,
        json: async () => ({ returned_count: 1, skipped_count: 0, test_closed: false }),
      })
      .mockResolvedValueOnce(makeResultsResponse({ students: [{ ...student, status: 'returned' }] }))

    renderTab()
    fireEvent.click(await screen.findByText('Unit Test'))
    fireEvent.click(await screen.findByLabelText('Select Alice Zephyr'))
    expect(screen.getByText('Ungraded')).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Student actions for 1 selected' }))
    fireEvent.click(screen.getByRole('menuitem', { name: 'Return' }))
    const confirm = await screen.findByRole('dialog', { name: 'Return work to 1 student?' })
    expect(confirm).toHaveAccessibleDescription(/Students will see their results.*1 student has ungraded work/)
    fireEvent.click(screen.getByRole('button', { name: 'Return' }))

    expect(await screen.findByText('Returned 1 student')).toBeInTheDocument()
    const request = fetchMock.mock.calls.find(([url]) => url === '/api/teacher/tests/test-1/return')
    expect(request?.[1]).toMatchObject({ method: 'POST' })
    expect(JSON.parse(request?.[1]?.body as string)).toEqual({ student_ids: ['student-1'] })
  })

  it('requires selected students to be closed before returning work', async () => {
    fetchMock
      .mockResolvedValueOnce({
        ok: true,
        json: async () => ({ tests: [makeTest({ id: 'test-1', title: 'Unit Test', status: 'active' })] }),
      })
      .mockResolvedValueOnce(makeResultsResponse())

    renderTab()

    fireEvent.click(await screen.findByText('Unit Test'))
    expect(await screen.findByText('Alice Zephyr')).toBeInTheDocument()

    fireEvent.click(screen.getByLabelText('Select Alice Zephyr'))
    fireEvent.click(screen.getByRole('button', { name: 'Student actions for 1 selected' }))
    fireEvent.click(screen.getByRole('menuitem', { name: 'Return' }))

    expect(await screen.findByText('Close selected students before returning')).toBeInTheDocument()
    expect(fetchMock.mock.calls.some(([url]) => url === '/api/teacher/tests/test-1/return')).toBe(false)
  })

  it('keeps global access controls available while students are selected', async () => {
    fetchMock
      .mockResolvedValueOnce({
        ok: true,
        json: async () => ({ tests: [makeTest({ id: 'test-1', title: 'Unit Test', status: 'active' })] }),
      })
      .mockResolvedValueOnce(makeResultsResponse({
        students: [
          {
            student_id: 'student-1',
            name: 'Alice Zephyr',
            first_name: 'Alice',
            last_name: 'Zephyr',
            email: 'alice@example.com',
            status: 'in_progress',
            submitted_at: null,
            last_activity_at: '2026-04-17T18:15:00.000Z',
            points_earned: 0,
            points_possible: 5,
            percent: null,
            graded_open_responses: 0,
            ungraded_open_responses: 0,
            access_state: null,
            effective_access: 'open',
            access_source: 'test',
            focus_summary: null,
          },
        ],
      }))
      .mockResolvedValueOnce({
        ok: true,
        json: async () => ({ updated_count: 1, skipped_count: 0, state: 'closed' }),
      })
      .mockResolvedValueOnce(makeResultsResponse({
        students: [
          {
            student_id: 'student-1',
            name: 'Alice Zephyr',
            first_name: 'Alice',
            last_name: 'Zephyr',
            email: 'alice@example.com',
            status: 'in_progress',
            submitted_at: null,
            last_activity_at: '2026-04-17T18:15:00.000Z',
            points_earned: 0,
            points_possible: 5,
            percent: null,
            graded_open_responses: 0,
            ungraded_open_responses: 0,
            access_state: 'closed',
            effective_access: 'closed',
            access_source: 'student',
            focus_summary: null,
          },
        ],
      }))

    renderTab()

    fireEvent.click(await screen.findByText('Unit Test'))
    expect(await screen.findByText('Alice Zephyr')).toBeInTheDocument()
    expect(screen.getByLabelText(/Access open, inherited from test status/)).toBeInTheDocument()

    fireEvent.click(screen.getByLabelText('Select Alice Zephyr'))
    expect(screen.getByRole('button', { name: 'Student actions for 1 selected' })).toBeEnabled()
    expect(screen.getByRole('button', { name: 'Test access: Open to all' })).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Test access: Open to all' }))
    fireEvent.click(await screen.findByRole('menuitem', { name: 'Close for all 1' }))
    expect(await screen.findByText(/Saved work stays available for grading/)).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Close Access' }))

    await waitFor(() => {
      expect(fetchMock).toHaveBeenCalledWith(
        '/api/teacher/tests/test-1/student-access',
        expect.objectContaining({ method: 'POST' })
      )
    })

    const accessCall = fetchMock.mock.calls.find(
      ([url]: [string]) => typeof url === 'string' && url === '/api/teacher/tests/test-1/student-access'
    )
    expect(accessCall).toBeTruthy()
    expect(JSON.parse(accessCall?.[1]?.body as string)).toMatchObject({
      student_ids: ['student-1'],
      state: 'closed',
    })
    expect(await screen.findByLabelText(/Access closed for this student/)).toBeInTheDocument()
  })

  it('toggles one student access immediately from the row switch', async () => {
    fetchMock
      .mockResolvedValueOnce({
        ok: true,
        json: async () => ({ tests: [makeTest({ id: 'test-1', title: 'Unit Test', status: 'active' })] }),
      })
      .mockResolvedValueOnce(makeResultsResponse())
      .mockResolvedValueOnce({
        ok: true,
        json: async () => ({ updated_count: 1, skipped_count: 0, locked_count: 1, state: 'closed' }),
      })
      .mockResolvedValueOnce(makeResultsResponse({
        students: [
          {
            student_id: 'student-1',
            name: 'Alice Zephyr',
            first_name: 'Alice',
            last_name: 'Zephyr',
            email: 'alice@example.com',
            status: 'closed',
            submitted_at: null,
            last_activity_at: '2026-04-17T18:15:00.000Z',
            points_earned: 3,
            points_possible: 5,
            percent: 60,
            graded_open_responses: 0,
            ungraded_open_responses: 0,
            access_state: 'closed',
            effective_access: 'closed',
            access_source: 'student',
            focus_summary: null,
          },
        ],
      }))
      .mockResolvedValueOnce({
        ok: true,
        json: async () => ({ updated_count: 1, skipped_count: 0, locked_count: 0, state: 'open' }),
      })
      .mockResolvedValueOnce(makeResultsResponse())

    renderTab()

    fireEvent.click(await screen.findByText('Unit Test'))
    expect(await screen.findByText('Alice Zephyr')).toBeInTheDocument()

    const openAccessSwitch = screen.getByRole('switch', { name: /Close access for Alice Zephyr/ })
    expect(openAccessSwitch).toHaveAttribute('aria-checked', 'true')
    fireEvent.click(openAccessSwitch)
    expect(screen.queryByText('Close access for Alice Zephyr?')).not.toBeInTheDocument()

    await waitFor(() => {
      expect(fetchMock).toHaveBeenCalledWith(
        '/api/teacher/tests/test-1/student-access',
        expect.objectContaining({ method: 'POST' })
      )
    })
    let accessCalls = fetchMock.mock.calls.filter(
      ([url]: [string]) => typeof url === 'string' && url === '/api/teacher/tests/test-1/student-access'
    )
    expect(JSON.parse(accessCalls[0][1]?.body as string)).toMatchObject({
      student_ids: ['student-1'],
      state: 'closed',
    })

    const closedAccessSwitch = await screen.findByRole('switch', { name: /Open access for Alice Zephyr/ })
    expect(closedAccessSwitch).toHaveAttribute('aria-checked', 'false')
    fireEvent.click(closedAccessSwitch)
    expect(screen.queryByText('Open access for Alice Zephyr?')).not.toBeInTheDocument()

    await waitFor(() => {
      accessCalls = fetchMock.mock.calls.filter(
        ([url]: [string]) => typeof url === 'string' && url === '/api/teacher/tests/test-1/student-access'
      )
      expect(accessCalls).toHaveLength(2)
    })
    expect(JSON.parse(accessCalls[1][1]?.body as string)).toMatchObject({
      student_ids: ['student-1'],
      state: 'open',
    })
    expect(await screen.findByRole('switch', { name: /Close access for Alice Zephyr/ })).toHaveAttribute(
      'aria-checked',
      'true',
    )
  })

  it('marks selected student attempts unsubmitted without opening access', async () => {
    fetchMock
      .mockResolvedValueOnce({
        ok: true,
        json: async () => ({ tests: [makeTest({ id: 'test-1', title: 'Unit Test', status: 'closed' })] }),
      })
      .mockResolvedValueOnce(makeResultsResponse({
        testStatus: 'closed',
        students: [
          {
            student_id: 'student-1',
            name: 'Alice Zephyr',
            first_name: 'Alice',
            last_name: 'Zephyr',
            email: 'alice@example.com',
            status: 'submitted',
            submitted_at: '2026-04-17T18:15:00.000Z',
            last_activity_at: '2026-04-17T18:15:00.000Z',
            points_earned: 3,
            points_possible: 5,
            percent: 60,
            graded_open_responses: 1,
            ungraded_open_responses: 0,
            access_state: 'closed',
            effective_access: 'closed',
            access_source: 'student',
            focus_summary: null,
          },
          {
            student_id: 'student-2',
            name: 'Bob Yellow',
            first_name: 'Bob',
            last_name: 'Yellow',
            email: 'bob@example.com',
            status: 'in_progress',
            submitted_at: null,
            last_activity_at: '2026-04-17T18:10:00.000Z',
            points_earned: 0,
            points_possible: 5,
            percent: null,
            graded_open_responses: 0,
            ungraded_open_responses: 0,
            access_state: 'closed',
            effective_access: 'closed',
            access_source: 'student',
            focus_summary: null,
          },
        ],
      }))
      .mockResolvedValueOnce({
        ok: true,
        json: async () => ({ unsubmitted_count: 1, skipped_count: 0 }),
      })
      .mockResolvedValueOnce(makeResultsResponse({
        testStatus: 'closed',
        students: [
          {
            student_id: 'student-1',
            name: 'Alice Zephyr',
            first_name: 'Alice',
            last_name: 'Zephyr',
            email: 'alice@example.com',
            status: 'in_progress',
            submitted_at: null,
            last_activity_at: '2026-04-17T18:15:00.000Z',
            points_earned: 0,
            points_possible: 5,
            percent: null,
            graded_open_responses: 0,
            ungraded_open_responses: 0,
            access_state: 'closed',
            effective_access: 'closed',
            access_source: 'student',
            focus_summary: null,
          },
        ],
      }))

    renderTab()

    fireEvent.click(await screen.findByText('Unit Test'))
    expect(await screen.findByText('Alice Zephyr')).toBeInTheDocument()

    fireEvent.click(screen.getByLabelText('Select Alice Zephyr'))
    fireEvent.click(screen.getByLabelText('Select Bob Yellow'))
    const studentActionsButton = screen.getByRole('button', { name: 'Student actions for 2 selected' })
    expect(studentActionsButton).toHaveTextContent('2 selected')
    fireEvent.click(studentActionsButton)
    expect(screen.getByRole('menuitem', { name: 'AI Grade 2 students' })).toBeEnabled()
    expect(screen.getByRole('menuitem', { name: 'Unsubmit' })).toBeEnabled()
    expect(screen.getByRole('menuitem', { name: 'Return' })).toBeEnabled()
    expect(screen.getByRole('menuitem', { name: 'Delete Work' })).toBeEnabled()
    fireEvent.click(screen.getByRole('menuitem', { name: 'Unsubmit' }))
    expect(await screen.findByText('Mark 1 selected attempt unsubmitted?')).toBeInTheDocument()
    expect(await screen.findByText(/Students keep their current access/)).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Mark Unsubmitted' }))

    await waitFor(() => {
      expect(fetchMock).toHaveBeenCalledWith(
        '/api/teacher/tests/test-1/unsubmit',
        expect.objectContaining({ method: 'POST' })
      )
    })

    const unsubmitCall = fetchMock.mock.calls.find(
      ([url]: [string]) => typeof url === 'string' && url === '/api/teacher/tests/test-1/unsubmit'
    )
    expect(unsubmitCall).toBeTruthy()
    expect(JSON.parse(unsubmitCall?.[1]?.body as string)).toMatchObject({
      student_ids: ['student-1'],
    })
  })

  it('disables unsubmit selected when selected students have no submitted work', async () => {
    fetchMock
      .mockResolvedValueOnce({
        ok: true,
        json: async () => ({ tests: [makeTest({ id: 'test-1', title: 'Unit Test', status: 'active' })] }),
      })
      .mockResolvedValueOnce(makeResultsResponse({
        students: [
          {
            student_id: 'student-1',
            name: 'Alice Zephyr',
            first_name: 'Alice',
            last_name: 'Zephyr',
            email: 'alice@example.com',
            status: 'in_progress',
            submitted_at: null,
            last_activity_at: '2026-04-17T18:15:00.000Z',
            points_earned: 0,
            points_possible: 5,
            percent: null,
            graded_open_responses: 0,
            ungraded_open_responses: 0,
            focus_summary: null,
          },
        ],
      }))

    renderTab()

    fireEvent.click(await screen.findByText('Unit Test'))
    expect(await screen.findByText('Alice Zephyr')).toBeInTheDocument()

    fireEvent.click(screen.getByLabelText('Select Alice Zephyr'))
    fireEvent.click(screen.getByRole('button', { name: 'Student actions for 1 selected' }))
    expect(screen.getByRole('menuitem', { name: 'Unsubmit' })).toBeDisabled()
  })

  it.each(['online', 'paper'])('handles %s work from the row Unsubmit confirmation', async (delivery) => {
    fetchMock
      .mockResolvedValueOnce({
        ok: true,
        json: async () => ({ tests: [makeTest({ id: 'test-1', title: 'Unit Test', status: 'closed' })] }),
      })
      .mockResolvedValueOnce(makeResultsResponse({
        testStatus: 'closed',
        students: [
          {
            student_id: 'student-1',
            name: 'Alice Zephyr',
            first_name: 'Alice',
            last_name: 'Zephyr',
            email: 'alice@example.com',
            status: 'submitted',
            submitted_at: '2026-04-17T18:15:00.000Z',
            last_activity_at: '2026-04-17T18:15:00.000Z',
            points_earned: 3,
            points_possible: 5,
            percent: 60,
            graded_open_responses: 1,
            ungraded_open_responses: 0,
            access_state: 'closed',
            effective_access: 'closed',
            access_source: 'student',
            focus_summary: null,
          },
        ],
      }))
      .mockResolvedValueOnce({
        ok: delivery === 'online',
        json: async () => delivery === 'paper'
          ? { error: 'This selection includes imported paper work.' }
          : { unsubmitted_count: 1, skipped_count: 0 },
      })
      .mockResolvedValueOnce(makeResultsResponse({
        testStatus: 'closed',
        students: [
          {
            student_id: 'student-1',
            name: 'Alice Zephyr',
            first_name: 'Alice',
            last_name: 'Zephyr',
            email: 'alice@example.com',
            status: 'in_progress',
            submitted_at: null,
            last_activity_at: '2026-04-17T18:15:00.000Z',
            points_earned: 0,
            points_possible: 5,
            percent: null,
            graded_open_responses: 0,
            ungraded_open_responses: 0,
            access_state: 'closed',
            effective_access: 'closed',
            access_source: 'student',
            focus_summary: null,
          },
        ],
      }))

    renderTab()

    fireEvent.click(await screen.findByText('Unit Test'))
    expect(await screen.findByText('Alice Zephyr')).toBeInTheDocument()

    fireEvent.click(screen.getByRole('button', { name: /Mark Alice Zephyr unsubmitted/ }))
    expect(await screen.findByText('Mark Alice Zephyr unsubmitted?')).toBeInTheDocument()
    expect(screen.getByText(/Unsubmit applies to online attempts only/)).toBeVisible()
    fireEvent.click(screen.getByRole('button', { name: 'Mark Unsubmitted' }))
    if (delivery === 'paper') {
      const dialog = screen.getByRole('dialog')
      expect(await within(dialog).findByRole('alert')).toHaveTextContent('This selection includes imported paper work.')
      expect(within(dialog).getByRole('button', { name: 'Cancel' })).toBeEnabled()
    }

    await waitFor(() => {
      expect(fetchMock).toHaveBeenCalledWith(
        '/api/teacher/tests/test-1/unsubmit',
        expect.objectContaining({ method: 'POST' })
      )
    })
    const unsubmitCall = fetchMock.mock.calls.find(
      ([url]: [string]) => typeof url === 'string' && url === '/api/teacher/tests/test-1/unsubmit'
    )
    expect(JSON.parse(unsubmitCall?.[1]?.body as string)).toMatchObject({
      student_ids: ['student-1'],
    })
  })

  it('clears student selections with Escape and disables the persistent student actions menu', async () => {
    fetchMock
      .mockResolvedValueOnce({
        ok: true,
        json: async () => ({ tests: [makeTest({ id: 'test-1', title: 'Unit Test', status: 'active' })] }),
      })
      .mockResolvedValueOnce(makeResultsResponse())

    renderTab()

    fireEvent.click(await screen.findByText('Unit Test'))
    expect(await screen.findByText('Alice Zephyr')).toBeInTheDocument()

    const rowCheckbox = screen.getByLabelText('Select Alice Zephyr') as HTMLInputElement
    fireEvent.click(rowCheckbox)

    expect(rowCheckbox.checked).toBe(true)
    expect(screen.queryByRole('button', { name: 'Delete Alice Zephyr test' })).not.toBeInTheDocument()
    expect(screen.getByRole('toolbar', { name: 'Test grading actions' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Student actions for 1 selected' })).toBeEnabled()

    fireEvent.keyDown(window, { key: 'Escape' })

    expect(rowCheckbox.checked).toBe(false)
    expect(screen.getByRole('toolbar', { name: 'Test grading actions' })).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /Student actions/ })).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Edit' })).not.toBeInTheDocument()
  })

  it('deletes selected student test work from the selection action bar', async () => {
    fetchMock
      .mockResolvedValueOnce({
        ok: true,
        json: async () => ({ tests: [makeTest({ id: 'test-1', title: 'Unit Test', status: 'active' })] }),
      })
      .mockResolvedValueOnce(makeResultsResponse())
      .mockResolvedValueOnce({
        ok: true,
        json: async () => ({
          requested_count: 1,
          deleted_student_count: 1,
          deleted_attempts: 1,
          deleted_responses: 2,
          deleted_focus_events: 1,
          deleted_ai_grading_items: 0,
        }),
      })
      .mockResolvedValueOnce(makeResultsResponse({
        students: [
          {
            student_id: 'student-1',
            name: 'Alice Zephyr',
            first_name: 'Alice',
            last_name: 'Zephyr',
            email: 'alice@example.com',
            status: 'not_started',
            submitted_at: null,
            last_activity_at: null,
            points_earned: 0,
            points_possible: 5,
            percent: null,
            graded_open_responses: 0,
            ungraded_open_responses: 0,
            effective_access: 'open',
            access_source: 'test',
            focus_summary: null,
          },
        ],
      }))

    renderTab()

    fireEvent.click(await screen.findByText('Unit Test'))
    expect(await screen.findByText('Alice Zephyr')).toBeInTheDocument()

    expect(screen.queryByRole('button', { name: /Student actions/ })).not.toBeInTheDocument()

    fireEvent.click(screen.getByLabelText('Select Alice Zephyr'))
    fireEvent.click(screen.getByRole('button', { name: 'Student actions for 1 selected' }))
    fireEvent.click(screen.getByRole('menuitem', { name: 'Delete Work' }))

    expect(await screen.findByText('Delete 1 selected test work item?')).toBeInTheDocument()
    fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Delete Work' }))

    await waitFor(() => {
      expect(fetchMock).toHaveBeenCalledWith(
        '/api/teacher/tests/test-1/students/attempts/bulk-delete',
        expect.objectContaining({ method: 'POST' })
      )
    })
    const deleteCall = fetchMock.mock.calls.find(
      ([url]: [string]) => typeof url === 'string' && url === '/api/teacher/tests/test-1/students/attempts/bulk-delete'
    )
    expect(JSON.parse(deleteCall?.[1]?.body as string)).toEqual({ student_ids: ['student-1'] })
    expect(await screen.findAllByLabelText('Status Not started')).toHaveLength(2)
  })

  it('keeps selected test work pending when the atomic bulk delete fails', async () => {
    fetchMock
      .mockResolvedValueOnce({
        ok: true,
        json: async () => ({ tests: [makeTest({ id: 'test-1', title: 'Unit Test', status: 'active' })] }),
      })
      .mockResolvedValueOnce(makeResultsResponse({
        students: [
          makeGradingStudent(),
          makeGradingStudent({
            student_id: 'student-2',
            name: 'Bob Yellow',
            first_name: 'Bob',
            last_name: 'Yellow',
            email: 'bob@example.com',
          }),
        ],
      }))
      .mockResolvedValueOnce({
        ok: false,
        json: async () => ({ error: 'Failed to delete selected student test work' }),
      })

    renderTab()

    fireEvent.click(await screen.findByText('Unit Test'))
    expect(await screen.findByText('Alice Zephyr')).toBeInTheDocument()

    fireEvent.click(screen.getByLabelText('Select Alice Zephyr'))
    fireEvent.click(screen.getByLabelText('Select Bob Yellow'))
    fireEvent.click(screen.getByRole('button', { name: 'Student actions for 2 selected' }))
    fireEvent.click(screen.getByRole('menuitem', { name: 'Delete Work' }))

    expect(await screen.findByText('Delete 2 selected test work items?')).toBeInTheDocument()
    fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Delete Work' }))

    await waitFor(() => {
      expect(fetchMock).toHaveBeenCalledWith(
        '/api/teacher/tests/test-1/students/attempts/bulk-delete',
        expect.objectContaining({ method: 'POST' })
      )
    })
    const deleteCall = fetchMock.mock.calls.find(
      ([url]: [string]) => typeof url === 'string' && url === '/api/teacher/tests/test-1/students/attempts/bulk-delete'
    )
    expect(JSON.parse(deleteCall?.[1]?.body as string).student_ids.sort()).toEqual(['student-1', 'student-2'])
    expect(await screen.findByText('Failed to delete selected student test work')).toBeInTheDocument()
    expect(screen.getByText('Delete 2 selected test work items?')).toBeInTheDocument()
    expect(resultsFetchCalls(fetchMock)).toHaveLength(1)
  })

  it('stops test AI polling on invalid status and shows reconnect guidance', async () => {
    const activeRun = {
      id: 'run-1', test_id: 'test-1', status: 'running', model: null,
      prompt_guideline_override: null, requested_count: 1, eligible_student_count: 1,
      queued_response_count: 1, processed_count: 0, completed_count: 0,
      skipped_unanswered_count: 0, skipped_already_graded_count: 0, failed_count: 0,
      pending_count: 1, next_retry_at: null, error_samples: [], started_at: null,
      completed_at: null, created_at: '2026-10-08T12:00:00Z',
    }
    fetchMock.mockImplementation((input: RequestInfo | URL) => {
      const url = String(input)
      if (url === `/api/teacher/tests?classroom_id=${classroom.id}`) {
        return Promise.resolve({ ok: true, json: async () => ({ tests: [makeTest({ id: 'test-1', title: 'Unit Test', status: 'active' })] }) })
      }
      if (url === '/api/teacher/tests/test-1/results') {
        return Promise.resolve(makeResultsResponse({ activeRun }))
      }
      return Promise.resolve({ ok: true, json: async () => ({ run: { ...activeRun, status: 'invalid' } }) })
    })
    renderTab()
    fireEvent.click(await screen.findByText('Unit Test'))
    expect(await screen.findByText('Grading status is unavailable. Reload this page to reconnect to the saved run.')).toBeInTheDocument()
    expect(fetchMock.mock.calls.some(([url]) => String(url).endsWith('/tick'))).toBe(false)
    expect(screen.queryByText(/Grading 0 of 1 answer/)).not.toBeInTheDocument()
  })

  it('reports answer progress without capping it at the student count', async () => {
    const activeRun = makeTestAiRun({ processed_count: 45, completed_count: 45, pending_count: 45 })
    fetchMock.mockImplementation((input: RequestInfo | URL) => {
      const url = String(input)
      if (url === `/api/teacher/tests?classroom_id=${classroom.id}`) {
        return Promise.resolve({ ok: true, json: async () => ({ tests: [makeTest({ id: 'test-1', title: 'Unit Test', status: 'active' })] }) })
      }
      if (url === '/api/teacher/tests/test-1/results') {
        return Promise.resolve(makeResultsResponse({ activeRun }))
      }
      return new Promise(() => {})
    })

    renderTab()
    fireEvent.click(await screen.findByText('Unit Test'))
    expect(await screen.findByRole('status')).toHaveTextContent('Grading 45 of 90 answers')
    expect(screen.queryByText(/of 18 students/)).not.toBeInTheDocument()
  })

  it.each([
    {
      name: 'answers across distinct students',
      run: makeTestAiRun({ status: 'completed', processed_count: 90, completed_count: 90, completed_student_count: 18, pending_count: 0 }),
      message: 'Graded 90 answers across 18 students',
    },
    {
      name: 'partial failures and each skipped unit',
      run: makeTestAiRun({ status: 'completed_with_errors', processed_count: 90, completed_count: 87, completed_student_count: 18, failed_count: 3, skipped_unanswered_count: 2, skipped_already_graded_count: 1, skipped_student_count: 4, pending_count: 0 }),
      message: 'Graded 87 answers across 18 students • 2 answers unanswered • 1 answer already graded • 3 answers failed • 4 students skipped',
    },
    {
      name: 'legacy summaries without a distinct student count',
      run: makeTestAiRun({ status: 'completed', processed_count: 90, completed_count: 90, pending_count: 0 }),
      message: 'Graded 90 answers',
    },
    {
      name: 'singular answer and student counts',
      run: makeTestAiRun({ status: 'completed', processed_count: 1, completed_count: 1, completed_student_count: 1, skipped_student_count: 1, pending_count: 0 }),
      message: 'Graded 1 answer across 1 student • 1 student skipped',
    },
    {
      name: 'an empty completed run without false graded counts',
      run: makeTestAiRun({ status: 'completed', queued_response_count: 0, pending_count: 0 }),
      message: 'No grading changes were needed',
    },
  ])('reports $name', async ({ run, message }) => {
    fetchMock
      .mockResolvedValueOnce({
        ok: true,
        json: async () => ({ tests: [makeTest({ id: 'test-1', title: 'Unit Test', status: 'active' })] }),
      })
      .mockResolvedValueOnce(makeResultsResponse({ activeRun: run }))
      .mockResolvedValue(makeResultsResponse())

    renderTab()
    fireEvent.click(await screen.findByText('Unit Test'))
    expect(await screen.findByText(message)).toBeInTheDocument()
    if (run.completed_student_count == null) {
      expect(screen.queryByText(/Graded .* across .* students/)).not.toBeInTheDocument()
    }
  })

  it('reports a no-op selection with answer and student skips', async () => {
    fetchMock
      .mockResolvedValueOnce({
        ok: true,
        json: async () => ({ tests: [makeTest({ id: 'test-1', title: 'Unit Test', status: 'active' })] }),
      })
      .mockResolvedValueOnce(makeResultsResponse())
      .mockResolvedValueOnce({
        ok: true,
        status: 200,
        json: async () => ({ summary: {
          message: 'No AI grading was needed for this selection.',
          skipped_unanswered_count: 5,
          skipped_already_graded_count: 2,
          skipped_student_count: 1,
        } }),
      })
      .mockResolvedValue(makeResultsResponse())

    renderTab()
    fireEvent.click(await screen.findByText('Unit Test'))
    await screen.findByText('Alice Zephyr')
    fireEvent.click(screen.getByLabelText('Select Alice Zephyr'))
    fireEvent.click(screen.getByRole('button', { name: 'Student actions for 1 selected' }))
    fireEvent.click(screen.getByRole('menuitem', { name: 'AI Grade 1 student' }))
    fireEvent.click(screen.getByRole('button', { name: 'AI grade', exact: true }))
    expect(await screen.findByText('No AI grading was needed for this selection. • 5 answers unanswered • 2 answers already graded • 1 student skipped')).toBeInTheDocument()
    expect(screen.queryByText(/Graded 0/)).not.toBeInTheDocument()
  })

  it('does not publish an old grading-start response after switching tests', async () => {
    const first = makeTest({ id: 'test-1', title: 'First Test', status: 'active' })
    const second = makeTest({ id: 'test-2', title: 'Second Test', status: 'active' })
    let resolveStart!: (response: { ok: boolean; status: number; json: () => Promise<unknown> }) => void
    fetchMock.mockImplementation((input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input)
      if (url.includes('/api/teacher/tests?classroom_id=')) return Promise.resolve({ ok: true, json: async () => ({ tests: [first, second] }) })
      if (url === '/api/teacher/tests/test-1/auto-grade' && init?.method === 'POST') return new Promise(resolve => { resolveStart = resolve })
      if (url.endsWith('/test-1/results')) return Promise.resolve(makeResultsResponse({ testId: 'test-1', testTitle: 'First Test' }))
      if (url.endsWith('/test-2/results')) return Promise.resolve(makeResultsResponse({ testId: 'test-2', testTitle: 'Second Test', students: [makeGradingStudent({ student_id: 'student-2', name: 'Bob Baker', first_name: 'Bob', last_name: 'Baker' })] }))
      return Promise.reject(new Error(`Unexpected fetch ${url}`))
    })
    const view = renderTab({ selectedTestId: 'test-1', selectedTestMode: 'grading' })
    await screen.findByText('Alice Zephyr')
    fireEvent.click(screen.getByLabelText('Select Alice Zephyr'))
    fireEvent.click(screen.getByRole('button', { name: 'Student actions for 1 selected' }))
    fireEvent.click(screen.getByRole('menuitem', { name: 'AI Grade 1 student' }))
    fireEvent.click(screen.getByRole('button', { name: 'AI grade', exact: true }))
    await waitFor(() => expect(resolveStart).toBeTypeOf('function'))
    const start = fetchMock.mock.calls.find(([url]) => url === '/api/teacher/tests/test-1/auto-grade')!

    view.rerender(<TeacherTestsTab classroom={classroom} selectedTestId="test-2" selectedTestMode="grading" />)
    expect(await screen.findByText('Bob Baker')).toBeInTheDocument()
    expect((start[1] as RequestInit).signal?.aborted).toBe(true)
    const readsBefore = resultsFetchCalls(fetchMock).length
    await act(async () => { resolveStart({ ok: false, status: 409, json: async () => ({ error: 'Old grading error', run: makeTestAiRun({ id: 'old-run', test_id: 'test-1' }) }) }) })
    expect(screen.getByText('Bob Baker')).toBeInTheDocument()
    expect(screen.queryByText('Old grading error')).not.toBeInTheDocument()
    expect(fetchMock.mock.calls.some(([url]) => String(url).includes('/auto-grade-runs/old-run'))).toBe(false)
    expect(resultsFetchCalls(fetchMock)).toHaveLength(readsBefore)
    expect(mockInvalidateGradebookForClassroom).not.toHaveBeenCalled()
  }, 15000)

  it.each([202, 200])('preserves a newly selected student through a delayed grading response %s', async (status) => {
    const run = makeTestAiRun({ id: 'run-selection', test_id: 'test-1', status: 'running', requested_count: 1, eligible_student_count: 1, queued_response_count: 1, pending_count: 1 })
    let resolveStart!: (value: { ok: boolean; status: number; json: () => Promise<unknown> }) => void
    const students = [makeGradingStudent(), makeGradingStudent({ student_id: 'student-2', name: 'Bob Baker', first_name: 'Bob', last_name: 'Baker' })]
    fetchMock.mockImplementation((input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input)
      if (url.includes('/api/teacher/tests?classroom_id=')) return Promise.resolve({ ok: true, json: async () => ({ tests: [makeTest({ id: 'test-1', title: 'Unit Test', status: 'active' })] }) })
      if (url === '/api/teacher/tests/test-1/results') return Promise.resolve(makeResultsResponse({ students }))
      if (url === '/api/teacher/tests/test-1/auto-grade' && init?.method === 'POST') return new Promise(resolve => { resolveStart = resolve })
      if (url === '/api/teacher/tests/test-1/auto-grade-runs/run-selection') return Promise.resolve({ ok: true, json: async () => ({ run: { ...run, status: 'completed', processed_count: 1, completed_count: 1, pending_count: 0 } }) })
      return Promise.reject(new Error(`Unexpected fetch ${url}`))
    })
    renderTab()
    fireEvent.click(await screen.findByText('Unit Test'))
    await screen.findByText('Alice Zephyr')
    fireEvent.click(screen.getByLabelText('Select Alice Zephyr'))
    fireEvent.click(screen.getByRole('button', { name: 'Student actions for 1 selected' }))
    fireEvent.click(screen.getByRole('menuitem', { name: 'AI Grade 1 student' }))
    fireEvent.click(screen.getByRole('button', { name: 'AI grade', exact: true }))
    await waitFor(() => expect(resolveStart).toBeTypeOf('function'))
    fireEvent.click(screen.getByLabelText('Select Bob Baker'))
    expect(screen.getByLabelText('Select Bob Baker')).toBeChecked()
    await act(async () => { resolveStart({ ok: true, status, json: async () => status === 202 ? { run } : { summary: { message: 'No AI grading was needed' } } }) })
    if (status === 202) await screen.findByText('Graded 1 answer')
    else await screen.findByText('No AI grading was needed')
    await waitFor(() => expect(screen.getByLabelText('Select Bob Baker')).toBeChecked())
  }, 15000)

  it('starts a background AI grading run, polls it, and refreshes rows on completion', async () => {
    inspectorReads.enabled = true
    let completed = false
    const activeRun = {
      id: 'run-1',
      test_id: 'test-1',
      status: 'running',
      model: 'gpt-5-nano',
      prompt_guideline_override: null,
      requested_count: 1,
      eligible_student_count: 1,
      queued_response_count: 1,
      processed_count: 0,
      completed_count: 0,
      skipped_unanswered_count: 0,
      skipped_already_graded_count: 0,
      failed_count: 0,
      pending_count: 1,
      next_retry_at: null,
      error_samples: [],
      started_at: '2026-04-20T12:00:00.000Z',
      completed_at: null,
      created_at: '2026-04-20T12:00:00.000Z',
    }

    fetchMock.mockImplementation((input: RequestInfo | URL, init?: RequestInit) => {
        const url = String(input)

        if (url === `/api/teacher/tests?classroom_id=${classroom.id}`) {
          return Promise.resolve({
            ok: true,
            json: async () => ({ tests: [makeTest({ id: 'test-1', title: 'Unit Test', status: 'active' })] }),
          })
        }

        if (url === '/api/teacher/tests/test-1/results') {
          return Promise.resolve(makeResultsResponse({ activeRun: null,
            students: [makeGradingStudent({ points_earned: completed ? 5 : 3,
              percent: completed ? 100 : 60, graded_open_responses: completed ? 1 : 0,
              ungraded_open_responses: completed ? 0 : 1 })] }))
        }

        if (url === '/api/teacher/tests/test-1/auto-grade' && init?.method === 'POST') {
          return Promise.resolve({
            ok: true,
            status: 202,
            json: async () => ({
              mode: 'background',
              run: activeRun,
            }),
          })
        }

        if (url === '/api/teacher/tests/test-1/auto-grade-runs/run-1') {
          return Promise.resolve({
            ok: true,
            json: async () => ({
              run: activeRun,
            }),
          })
        }

        if (url === '/api/teacher/tests/test-1/auto-grade-runs/run-1/tick') {
          completed = true
          return Promise.resolve({
            ok: true,
            json: async () => ({
              claimed: true,
              run: {
                ...activeRun,
                status: 'completed',
                processed_count: 1,
                completed_count: 1,
                pending_count: 0,
                completed_at: '2026-04-20T12:01:00.000Z',
              },
            }),
          })
        }

        return Promise.resolve({
          ok: false,
          json: async () => ({ error: `Unhandled fetch: ${url}` }),
        })
      })

    renderTab()

    fireEvent.click(await screen.findByText('Unit Test'))
    expect(await screen.findByText('Alice Zephyr')).toBeInTheDocument()

    fireEvent.click(screen.getByText('Alice Zephyr'))
    expect(await screen.findByText('Inspector points: 3')).toBeInTheDocument()

    fireEvent.click(screen.getByLabelText('Select Alice Zephyr'))
    fireEvent.click(screen.getByRole('button', { name: 'Student actions for 1 selected' }))
    fireEvent.click(screen.getByRole('menuitem', { name: 'AI Grade 1 student' }))
    expect(await screen.findByRole('button', { name: 'AI grade', exact: true })).toBeEnabled()
    expect(screen.getByRole('dialog', { name: 'AI grade 1 student' })).toHaveTextContent(
      'Saved work from unfinished attempts will be closed to editing before grading. This will overwrite existing grade, comments and teacher edits.',
    )
    expect(screen.queryByRole('button', { name: 'Only ungraded' })).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Regrade all' })).not.toBeInTheDocument()
    expect(fetchMock.mock.calls.some(
      ([url, init]) => url === '/api/teacher/tests/test-1/auto-grade' && init?.method === 'POST',
    )).toBe(false)
    fireEvent.click(screen.getByRole('button', { name: 'Cancel', exact: true }))
    expect(screen.queryByRole('dialog', { name: 'AI grade 1 student' })).not.toBeInTheDocument()
    expect(fetchMock.mock.calls.some(
      ([url, init]) => url === '/api/teacher/tests/test-1/auto-grade' && init?.method === 'POST',
    )).toBe(false)
    fireEvent.click(screen.getByRole('button', { name: 'Student actions for 1 selected' }))
    fireEvent.click(screen.getByRole('menuitem', { name: 'AI Grade 1 student' }))
    fireEvent.click(screen.getByRole('button', { name: 'AI grade', exact: true }))

    await waitFor(() => {
      expect(screen.getByRole('status')).toHaveTextContent(/grading/i)
    })

    await act(async () => {
      await Promise.resolve()
      await Promise.resolve()
    })

    await waitFor(() => {
      expect(screen.getByRole('status')).toHaveTextContent('Graded 1 answer')
    })
    expect(await screen.findByText('Inspector points: 5')).toBeInTheDocument()
    const gradedRow = screen.getByText('Alice Zephyr').closest('tr')!
    expect(within(gradedRow).getByText('5/5')).toBeInTheDocument()
    expect(fetchMock).toHaveBeenCalledWith(
      '/api/teacher/tests/test-1/auto-grade-runs/run-1/tick',
      expect.objectContaining({ method: 'POST' }),
    )
    const autoGradeCall = fetchMock.mock.calls.find(
      ([url, init]) => url === '/api/teacher/tests/test-1/auto-grade' && init?.method === 'POST',
    )
    expect(JSON.parse(autoGradeCall?.[1]?.body as string)).toMatchObject({
      student_ids: ['student-1'],
      grade_scope: 'all',
    })
  })

  it('does not expose the AI prompt or legacy destructive options', async () => {
    const onRequestDelete = vi.fn()
    fetchMock
      .mockResolvedValueOnce({
        ok: true,
        json: async () => ({ tests: [makeTest({ id: 'test-1', title: 'Unit Test', status: 'active' })] }),
      })
      .mockResolvedValue(makeResultsResponse())

    renderTab({ onRequestDelete })

    fireEvent.click(await screen.findByText('Unit Test'))
    await screen.findByText('Alice Zephyr')

    fireEvent.click(screen.getByRole('button', { name: 'More actions' }))

    expect(screen.queryByRole('menuitem', { name: 'AI Prompt' })).not.toBeInTheDocument()
    expect(screen.queryByRole('menuitem', { name: 'Delete' })).not.toBeInTheDocument()
    expect(screen.getByRole('menuitem', { name: 'Edit Test' })).toBeEnabled()
    expect(screen.getByRole('menuitem', { name: 'Delete Test' })).toBeEnabled()
    expect(screen.queryByRole('menuitem', { name: /Delete Selected/ })).not.toBeInTheDocument()
    expect(screen.queryByRole('menuitem', { name: 'Clear Open Grades' })).not.toBeInTheDocument()
    expect(screen.queryByLabelText('Grading strategy')).not.toBeInTheDocument()
    expect(screen.queryByText('Grading strategy')).not.toBeInTheDocument()
  })

  it('keeps student actions visible and disabled until students are selected', async () => {
    fetchMock
      .mockResolvedValueOnce({
        ok: true,
        json: async () => ({ tests: [makeTest({ id: 'test-1', title: 'Unit Test', status: 'active' })] }),
      })
      .mockResolvedValue(makeResultsResponse())

    renderTab()

    fireEvent.click(await screen.findByText('Unit Test'))
    await screen.findByText('Alice Zephyr')

    expect(screen.queryByRole('button', { name: /Student actions/ })).not.toBeInTheDocument()
    fireEvent.click(screen.getByLabelText('Select Alice Zephyr'))
    fireEvent.click(screen.getByRole('button', { name: 'Student actions for 1 selected' }))
    expect(screen.getByRole('menuitem', { name: 'AI Grade 1 student' })).toBeEnabled()
    expect(screen.queryByRole('menuitem', { name: /Open selected/i })).not.toBeInTheDocument()
    expect(screen.queryByRole('menuitem', { name: /Clear selection/i })).not.toBeInTheDocument()
  })

  it('reloads the visible list once when the update event fires', async () => {
    mockTestsResponse([])
    renderTab()

    await waitFor(() => {
      expect(listFetchCalls(fetchMock)).toHaveLength(1)
    })

    mockTestsResponse([makeTest({ id: 'test-reloaded', title: 'Reloaded Test' })])

    act(() => {
      window.dispatchEvent(
        new CustomEvent(TEACHER_TESTS_UPDATED_EVENT, {
          detail: { classroomId: classroom.id },
        })
      )
    })

    await waitFor(() => {
      expect(listFetchCalls(fetchMock)).toHaveLength(2)
    })
    expect(await screen.findByText('Reloaded Test')).toBeInTheDocument()
  })
})
