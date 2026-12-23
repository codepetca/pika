// Integration tests mount the real TestQuestionEditor, including header Points
// synchronization and image Markdown imports into its prompt editor.
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { act, render as renderWithTestingLibrary, screen, fireEvent, waitFor, within, type RenderOptions } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { useState, type ReactElement, type ReactNode } from 'react'
import { TestDetailPanel } from '@/components/TestDetailPanel'
import { TooltipProvider } from '@/ui'
import { createMockTest, createMockTestQuestion } from '../helpers/mocks'
import { testToMarkdown } from '@/lib/test-markdown'
import { TEST_CORRECTIONS_MESSAGE } from '@/lib/test-editing-policy'
import type { TestAssessmentWithStats, TestAssessmentQuestion, TestResultsAggregate } from '@/types'

function Wrapper({ children }: { children: ReactNode }) {
  return <TooltipProvider>{children}</TooltipProvider>
}

function render(ui: ReactElement, options?: RenderOptions) {
  return renderWithTestingLibrary(ui, { wrapper: Wrapper, ...options })
}

function makeTestWithStats(overrides: Partial<TestAssessmentWithStats> = {}): TestAssessmentWithStats {
  const base = createMockTest(overrides)
  return {
    ...base,
    stats: { total_students: 25, responded: 0, questions_count: 2 },
    ...overrides,
  } as TestAssessmentWithStats
}

function holdAutosaveDebounce() {
  const nativeSetTimeout = globalThis.setTimeout
  vi.spyOn(globalThis, 'setTimeout').mockImplementation(((callback, delay, ...args) => (
    nativeSetTimeout(callback, delay === 3_000 ? 3_600_000 : delay, ...args)
  )) as typeof setTimeout)
}

const sampleQuestions: TestAssessmentQuestion[] = [
  createMockTestQuestion({ id: 'q1', question_text: 'Favorite color?', options: ['Red', 'Blue', 'Green'], position: 0 }),
  createMockTestQuestion({ id: 'q2', question_text: 'Favorite animal?', options: ['Cat', 'Dog'], position: 1 }),
]

const summaryDetailQuestions: TestAssessmentQuestion[] = [
  createMockTestQuestion({
    id: 'sq1',
    assessment_type: 'test',
    question_type: 'open_response',
    question_text: 'Explain the runtime complexity of your solution.',
    options: [],
    correct_option: null,
    answer_key: 'Look for linear-time reasoning and mention of hash-map tradeoffs.',
    sample_solution: 'A good answer explains O(n) time and O(n) space.',
    points: 6,
    response_monospace: true,
    position: 0,
  }),
  createMockTestQuestion({
    id: 'sq2',
    assessment_type: 'test',
    question_type: 'multiple_choice',
    question_text: 'Which traversal visits the root node first?',
    options: ['Inorder', 'Preorder', 'Postorder'],
    correct_option: 1,
    points: 3,
    position: 1,
  }),
]

const markdownQuestionId1 = '11111111-1111-4111-8111-111111111111'
const markdownQuestionId2 = '22222222-2222-4222-8222-222222222222'

describe('TestDetailPanel', () => {
  beforeEach(() => {
    vi.stubGlobal('fetch', vi.fn())
  })

  afterEach(() => {
    vi.useRealTimers()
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

  function jsonResponse(body: unknown): Response {
    return { ok: true, json: async () => body } as Response
  }

  function mockFetchForTest(
    questions: TestAssessmentQuestion[],
    results?: TestResultsAggregate[],
    draftOverrides?: {
      title?: string
      show_results?: boolean
      version?: number
      structureLocked?: boolean
    }
  ) {
    const fetchMock = global.fetch as unknown as ReturnType<typeof vi.fn>
    const draftContent: Record<string, unknown> = { questions }
    if (typeof draftOverrides?.title === 'string') {
      draftContent.title = draftOverrides.title
    }
    if (typeof draftOverrides?.show_results === 'boolean') {
      draftContent.show_results = draftOverrides.show_results
    }

    // First call: GET assessment draft
    fetchMock.mockResolvedValueOnce({
      ok: true,
      json: async () => ({
        editingPolicy: { structureLocked: draftOverrides?.structureLocked ?? false }, draft: {
          version: draftOverrides?.version ?? 1,
          content: draftContent,
        },
      }),
    })
    // Second call (if results provided): GET assessment results
    if (results) {
      fetchMock.mockResolvedValueOnce({
        ok: true,
        json: async () => ({ results, responders: [] }),
      })
    }
    return fetchMock
  }

  it('starts results alongside detail after the draft and ignores stale responses', async () => {
    const pending = new Map<string, ReturnType<typeof createDeferred<Response>>>()
    const fetchMock = global.fetch as unknown as ReturnType<typeof vi.fn>
    fetchMock.mockImplementation((url: string) => {
      const response = createDeferred<Response>()
      pending.set(url, response)
      return response.promise
    })
    const stats = { total_students: 1, responded: 1, questions_count: 0 }
    const first = makeTestWithStats({ id: 'first', stats })
    const second = makeTestWithStats({ id: 'second', stats })
    const view = render(<TestDetailPanel test={first} classroomId={first.classroom_id} onTestUpdate={vi.fn()} />)
    expect(fetchMock.mock.calls.map(([url]) => url)).toEqual(['/api/teacher/tests/first/draft'])
    await act(async () => {
      pending.get('/api/teacher/tests/first/draft')!.resolve(jsonResponse({ draft: { version: 1, content: { questions: [] } } }))
    })
    expect(fetchMock.mock.calls.map(([url]) => url)).toEqual([
      '/api/teacher/tests/first/draft', '/api/teacher/tests/first', '/api/teacher/tests/first/results',
    ])
    view.rerender(<TestDetailPanel test={second} classroomId={second.classroom_id} onTestUpdate={vi.fn()} />)
    expect(fetchMock.mock.calls.map(([url]) => url)).toEqual([
      '/api/teacher/tests/first/draft', '/api/teacher/tests/first', '/api/teacher/tests/first/results', '/api/teacher/tests/second/draft',
    ])
    await act(async () => {
      pending.get('/api/teacher/tests/second/draft')!.resolve(jsonResponse({ draft: { version: 1, content: { questions: [createMockTestQuestion({ id: 'current-q', question_text: 'Current question' })] } } }))
    })
    expect(fetchMock.mock.calls.map(([url]) => url).slice(-2)).toEqual(['/api/teacher/tests/second', '/api/teacher/tests/second/results'])
    await act(async () => {
      pending.get('/api/teacher/tests/second')!.resolve(jsonResponse({ test: { documents: [] } }))
      pending.get('/api/teacher/tests/second/results')!.resolve(jsonResponse({ results: [] }))
    })
    expect(await screen.findByText('Current question')).toBeInTheDocument()
    await act(async () => {
      pending.get('/api/teacher/tests/first')!.resolve(jsonResponse({ test: { documents: [] } }))
      pending.get('/api/teacher/tests/first/results')!.resolve(jsonResponse({ results: [] }))
    })
    expect(screen.getByText('Current question')).toBeInTheDocument()
  })

  it('skips results without responses', async () => {
    const draft = createDeferred<Response>()
    const fetchMock = global.fetch as unknown as ReturnType<typeof vi.fn>
    fetchMock.mockImplementation((url: string) => url.endsWith('/draft') ? draft.promise : Promise.resolve(jsonResponse({ test: { documents: [] } })))
    const test = makeTestWithStats({ id: 'no-results' })
    render(<TestDetailPanel test={test} classroomId={test.classroom_id} onTestUpdate={vi.fn()} />)
    await act(async () => { draft.resolve(jsonResponse({ draft: { version: 1, content: { questions: [] } } })) })
    expect(fetchMock.mock.calls.map(([url]) => url)).toEqual(['/api/teacher/tests/no-results/draft', '/api/teacher/tests/no-results'])
  })

  it('handles results rejecting while detail is pending', async () => {
    const detail = createDeferred<Response>()
    const results = createDeferred<Response>()
    const fetchMock = global.fetch as unknown as ReturnType<typeof vi.fn>
    fetchMock.mockImplementation((url: string) => {
      if (url.endsWith('/draft')) return Promise.resolve(jsonResponse({ draft: { version: 1, content: { questions: [] } } }))
      return url.endsWith('/results') ? results.promise : detail.promise
    })
    const errorLog = vi.spyOn(console, 'error').mockImplementation(() => {})
    const test = makeTestWithStats({ id: 'failure', stats: { total_students: 1, responded: 1, questions_count: 0 } })
    render(<TestDetailPanel test={test} classroomId={test.classroom_id} onTestUpdate={vi.fn()} />)
    await waitFor(() => expect(fetchMock).toHaveBeenCalledWith('/api/teacher/tests/failure'))
    await act(async () => { results.reject(new Error('Results unavailable')) })
    await act(async () => { detail.resolve(jsonResponse({ test: { documents: [] } })) })
    expect(await screen.findByText('Results unavailable')).toBeInTheDocument()
    expect(errorLog).toHaveBeenCalled()
  })

  it('replaces the standalone date field with the publication menu in the split editor', async () => {
    const test = makeTestWithStats({ status: 'draft' })
    mockFetchForTest(sampleQuestions)
    render(<TestDetailPanel test={test} classroomId={test.classroom_id} onTestUpdate={vi.fn()} onRequestPublish={vi.fn()} testQuestionLayout="split" />, { wrapper: Wrapper })
    const publish = await screen.findByRole('button', { name: 'Publish' })
    const preview = screen.getByRole('button', { name: 'Preview' })
    expect(preview.compareDocumentPosition(publish) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    expect(screen.queryByRole('button', { name: /settings/i })).not.toBeInTheDocument()
    expect(screen.queryByLabelText(/^Test date/)).not.toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Publish' }))
    expect(screen.getByRole('menuitem', { name: 'Publish today' })).toBeInTheDocument()
    expect(screen.getByRole('menuitem', { name: 'Schedule test' })).toBeInTheDocument()
  })

  it('keeps whole-test deletion outside the split editor even when available to the teacher', async () => {
    const test = makeTestWithStats({ status: 'draft' })
    mockFetchForTest(sampleQuestions)
    render(<TestDetailPanel test={test} classroomId={test.classroom_id} onTestUpdate={vi.fn()} onRequestDelete={vi.fn()} testQuestionLayout="split" />)
    await screen.findByRole('button', { name: 'Preview' })
    expect(screen.queryByRole('button', { name: /settings|delete test|test actions/i })).not.toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Question actions' }))
    expect(screen.getByRole('menuitem', { name: 'Delete question' })).toBeInTheDocument()
    expect(screen.queryByRole('menuitem', { name: /delete test/i })).not.toBeInTheDocument()
  })

  describe('actual split Add question lifetime', () => {
    function props() {
      return { test: makeTestWithStats({ assessment_type: 'test', status: 'draft' }), classroomId: 'classroom-1', onTestUpdate: vi.fn(), onDraftSummaryChange: vi.fn(), testQuestionLayout: 'split' as const }
    }
    function captureClick(node: HTMLElement) {
      const key = Object.keys(node).find((name) => name.startsWith('__reactProps$'))!
      return (node as unknown as Record<string, { onClick: (event: { stopPropagation: () => void }) => void }>)[key].onClick
    }
    async function open() {
      fireEvent.click(await screen.findByRole('button', { name: 'Add question' }))
      return screen.getByRole('menuitem', { name: 'Add open-response question' })
    }
    it('dismisses the add menu with inert presentation and no insertion', async () => {
      vi.spyOn(window, 'matchMedia').mockReturnValue({ matches: false, addEventListener: vi.fn(), removeEventListener: vi.fn() } as unknown as MediaQueryList)
      vi.spyOn(window, 'getComputedStyle').mockReturnValue({ getPropertyValue: () => '100ms' } as unknown as CSSStyleDeclaration)
      const fetchMock = mockFetchForTest(sampleQuestions)
      const input = props()
      const view = render(<TestDetailPanel {...input} />, { wrapper: Wrapper })
      const queuedClick = captureClick(await open())
      input.onDraftSummaryChange.mockClear()
      fireEvent.keyDown(screen.getByRole('menuitem', { name: 'Add open-response question' }), { key: 'Escape' })
      const closing = view.container.querySelector('[data-menu-closing]') as HTMLElement
      expect(closing).toHaveAttribute('aria-hidden', 'true'); expect(closing.inert).toBe(true)
      expect(closing.querySelector('.lucide-plus')).toBeInTheDocument()
      act(() => queuedClick({ stopPropagation() {} }))
      expect(input.onDraftSummaryChange).not.toHaveBeenCalled()
      expect(fetchMock.mock.calls.filter((call) => call[1]?.method === 'PATCH')).toHaveLength(0)
    })
    it.each(['isClosing', 'isPreparingPublish'] as const)('retires actual commands during %s', async (busyFlag) => {
      mockFetchForTest(sampleQuestions)
      const input = props()
      const view = render(<TestDetailPanel {...input} />, { wrapper: Wrapper })
      const queuedClick = captureClick(await open())
      input.onDraftSummaryChange.mockClear()
      view.rerender(<TestDetailPanel {...input} {...{ [busyFlag]: true }} />)
      expect(screen.queryByRole('menu')).not.toBeInTheDocument()
      act(() => queuedClick({ stopPropagation() {} }))
      expect(input.onDraftSummaryChange).not.toHaveBeenCalled()
      view.rerender(<TestDetailPanel {...input} />)
      expect(screen.queryByRole('menu')).not.toBeInTheDocument()
    })
    it.each(['test', 'classroom', 'api'] as const)('retires %s scope before replacement loading resolves', async (scope) => {
      const fetchMock = mockFetchForTest(sampleQuestions)
      fetchMock.mockResolvedValueOnce(jsonResponse({ test: { documents: [] } }))
      const pending = createDeferred<Response>()
      fetchMock.mockImplementation(() => pending.promise)
      const input = props()
      const view = render(<TestDetailPanel {...input} />, { wrapper: Wrapper })
      const queuedClick = captureClick(await open())
      input.onDraftSummaryChange.mockClear()
      view.rerender(<TestDetailPanel {...input} test={scope === 'test' ? { ...input.test, id: 'replacement' } : input.test} classroomId={scope === 'classroom' ? 'replacement' : input.classroomId} apiBasePath={scope === 'api' ? '/api/teacher/alternate-tests' : '/api/teacher/tests'} />)
      expect(screen.queryByRole('menu')).not.toBeInTheDocument()
      act(() => queuedClick({ stopPropagation() {} }))
      expect(input.onDraftSummaryChange).not.toHaveBeenCalled()
    })
    it('preserves actual split editor and menu ownership across same-ID summaries', async () => {
      const fetchMock = mockFetchForTest(sampleQuestions)
      const input = props()
      const view = render(<TestDetailPanel {...input} />, { wrapper: Wrapper })
      await open()
      const editor = screen.getByRole('textbox', { name: 'Question 1 prompt' })
      const trigger = screen.getByRole('button', { name: 'Add question' })
      const count = fetchMock.mock.calls.length
      view.rerender(<TestDetailPanel {...input} test={{ ...input.test, title: 'Parent summary', updated_at: '2026-10-11T02:00:00Z' }} />)
      expect(screen.getByRole('textbox', { name: 'Question 1 prompt' })).toBe(editor)
      expect(screen.getByRole('button', { name: 'Add question' })).toBe(trigger)
      expect(screen.getByRole('menu')).toBeInTheDocument()
      expect(fetchMock.mock.calls).toHaveLength(count)
    })
    it('retires actual commands while the real preview save is unresolved', async () => {
      const fetchMock = mockFetchForTest(sampleQuestions)
      fetchMock.mockResolvedValueOnce(jsonResponse({ test: { documents: [] } }))
      const patch = createDeferred<Response>()
      fetchMock.mockImplementation((_url: string, options?: RequestInit) => options?.method === 'PATCH' ? patch.promise : Promise.resolve(jsonResponse({})))
      const input = props(); const preview = vi.fn()
      render(<TestDetailPanel {...input} onRequestTestPreview={preview} />, { wrapper: Wrapper })
      const queuedClick = captureClick(await open())
      input.onDraftSummaryChange.mockClear()
      fireEvent.click(screen.getByRole('button', { name: 'Preview' }))
      await waitFor(() => expect(fetchMock.mock.calls.filter((call) => call[1]?.method === 'PATCH')).toHaveLength(1))
      expect(screen.queryByRole('menu')).not.toBeInTheDocument()
      act(() => queuedClick({ stopPropagation() {} }))
      expect(input.onDraftSummaryChange).not.toHaveBeenCalled(); expect(preview).not.toHaveBeenCalled()
      const body = JSON.parse(String(fetchMock.mock.calls.find((call) => call[1]?.method === 'PATCH')![1].body))
      expect(body.content.questions).toHaveLength(2)
      await act(async () => patch.resolve(jsonResponse({ editingPolicy: { structureLocked: false }, draft: { version: 2, content: body.content } })))
      expect(preview).toHaveBeenCalledOnce()
      expect(screen.queryByRole('menu')).not.toBeInTheDocument()
    })
  })

  it('shows the updated post-start boundary and leaves existing MC choice text editable', async () => {
    mockFetchForTest([sampleQuestions[0]], undefined, { structureLocked: true })
    render(
      <TestDetailPanel
        test={makeTestWithStats({ status: 'active' })}
        classroomId="classroom-1"
        onTestUpdate={vi.fn()}
        testQuestionLayout="split"
      />,
      { wrapper: Wrapper },
    )

    expect(await within(await screen.findByTestId('test-editor-content-pane')).findByText(
      'A student has started. Question structure and grading are locked.',
    )).toBeInTheDocument()
    expect(screen.getByRole('textbox', { name: 'Question 1 option A' })).toBeEnabled()
    expect(screen.getByRole('button', { name: 'Mark option A correct' })).toBeDisabled()
    expect(screen.getByRole('button', { name: /Reorder option A/ })).toBeDisabled()
  })

  it('saves started-Test choice corrections one at a time before another choice can change', async () => {
    const fetchMock = global.fetch as unknown as ReturnType<typeof vi.fn>
    const firstPatch = createDeferred<Response>()
    const patchBodies: Array<{ version: number; content: { questions: TestAssessmentQuestion[] } }> = []
    mockFetchForTest([sampleQuestions[0]], undefined, { structureLocked: true })
    fetchMock.mockImplementation((_url: string, options?: RequestInit) => {
      if (options?.method !== 'PATCH') return jsonResponse({})
      const body = JSON.parse(String(options.body)) as typeof patchBodies[number]
      patchBodies.push(body)
      return patchBodies.length === 1
        ? firstPatch.promise
        : Promise.resolve(jsonResponse({
            editingPolicy: { structureLocked: true },
            draft: { version: 3, content: body.content },
          }))
    })

    render(
      <TestDetailPanel
        test={makeTestWithStats({ status: 'active' })}
        classroomId="classroom-1"
        onTestUpdate={vi.fn()}
        testQuestionLayout="split"
      />,
      { wrapper: Wrapper },
    )

    const firstChoice = await screen.findByRole('textbox', { name: 'Question 1 option A' })
    fireEvent.change(firstChoice, { target: { value: 'Reddish' } })
    fireEvent.blur(firstChoice)
    await waitFor(() => expect(patchBodies).toHaveLength(1))
    expect(patchBodies[0].content.questions[0].options).toEqual(['Reddish', 'Blue', 'Green'])
    expect(screen.getByRole('textbox', { name: 'Question 1 option B' })).toBeDisabled()

    await act(async () => {
      firstPatch.resolve(jsonResponse({
        editingPolicy: { structureLocked: true },
        draft: { version: 2, content: patchBodies[0].content },
      }))
      await firstPatch.promise
    })
    const secondChoice = await screen.findByRole('textbox', { name: 'Question 1 option B' })
    await waitFor(() => expect(secondChoice).toBeEnabled())
    fireEvent.change(secondChoice, { target: { value: 'Bluish' } })
    fireEvent.blur(secondChoice)
    await waitFor(() => expect(patchBodies).toHaveLength(2))
    expect(patchBodies[1].version).toBe(2)
    expect(patchBodies[1].content.questions[0].options).toEqual(['Reddish', 'Bluish', 'Green'])
  })

  it('restores the prior choice text when an immediate correction save fails', async () => {
    const fetchMock = global.fetch as unknown as ReturnType<typeof vi.fn>
    mockFetchForTest([sampleQuestions[0]], undefined, { structureLocked: true })
    fetchMock.mockImplementation((_url: string, options?: RequestInit) => options?.method === 'PATCH'
      ? Promise.resolve({ ok: false, status: 500, json: async () => ({ error: 'Save unavailable' }) })
      : jsonResponse({}))

    render(
      <TestDetailPanel
        test={makeTestWithStats({ status: 'active' })}
        classroomId="classroom-1"
        onTestUpdate={vi.fn()}
        testQuestionLayout="split"
      />,
      { wrapper: Wrapper },
    )

    const choice = await screen.findByRole('textbox', { name: 'Question 1 option A' })
    fireEvent.change(choice, { target: { value: 'Reddish' } })
    fireEvent.blur(choice)
    await waitFor(() => expect(screen.getByText('Save unavailable')).toBeInTheDocument())
    await waitFor(() => expect(screen.getByRole('textbox', { name: 'Question 1 option A' })).toHaveValue('Red'))
    expect(screen.getByRole('textbox', { name: 'Question 1 option B' })).toBeEnabled()
  })

  it('keeps a failed choice correction out of a title save queued behind it', async () => {
    const fetchMock = global.fetch as unknown as ReturnType<typeof vi.fn>
    const firstPatch = createDeferred<Response>()
    const patchBodies: Array<{ version: number; content: { title: string; questions: TestAssessmentQuestion[] } }> = []
    mockFetchForTest([sampleQuestions[0]], undefined, { structureLocked: true })
    fetchMock.mockImplementation((_url: string, options?: RequestInit) => {
      if (options?.method !== 'PATCH') return jsonResponse({})
      const body = JSON.parse(String(options.body)) as typeof patchBodies[number]
      patchBodies.push(body)
      return patchBodies.length === 1
        ? firstPatch.promise
        : Promise.resolve(jsonResponse({
            editingPolicy: { structureLocked: true },
            draft: { version: 2, content: body.content },
          }))
    })

    render(
      <TestDetailPanel
        test={makeTestWithStats({ status: 'active' })}
        classroomId="classroom-1"
        onTestUpdate={vi.fn()}
        testQuestionLayout="split"
      />,
      { wrapper: Wrapper },
    )

    const choice = await screen.findByRole('textbox', { name: 'Question 1 option A' })
    fireEvent.change(choice, { target: { value: 'Reddish' } })
    fireEvent.blur(choice)
    await waitFor(() => expect(patchBodies).toHaveLength(1))

    const title = screen.getByPlaceholderText('Untitled Test')
    fireEvent.change(title, { target: { value: 'Retitled Test' } })
    fireEvent.blur(title)
    expect(patchBodies).toHaveLength(1)

    await act(async () => {
      firstPatch.resolve({ ok: false, status: 500, json: async () => ({ error: 'Save unavailable' }) } as Response)
      await firstPatch.promise
    })
    await waitFor(() => expect(patchBodies).toHaveLength(2))
    expect(patchBodies[1].content.title).toBe('Retitled Test')
    expect(patchBodies[1].content.questions[0].options).toEqual(['Red', 'Blue', 'Green'])
    await waitFor(() => expect(screen.getByRole('textbox', { name: 'Question 1 option A' })).toHaveValue('Red'))
  })

  it('preserves a Markdown correction to another choice when the first choice save fails', async () => {
    const fetchMock = global.fetch as unknown as ReturnType<typeof vi.fn>
    const firstPatch = createDeferred<Response>()
    const question = createMockTestQuestion({
      id: markdownQuestionId1,
      question_text: 'Favorite color?',
      options: ['Red', 'Blue', 'Green'],
      correct_option: 0,
      position: 0,
    })
    const patchBodies: Array<{ content: { questions: TestAssessmentQuestion[]; source_markdown: string } }> = []
    mockFetchForTest([question], undefined, { title: 'Queued Markdown Test', structureLocked: true })
    fetchMock.mockImplementation((_url: string, options?: RequestInit) => {
      if (options?.method !== 'PATCH') return jsonResponse({ test: { documents: [] } })
      const body = JSON.parse(String(options.body)) as typeof patchBodies[number]
      patchBodies.push(body)
      return patchBodies.length === 1
        ? firstPatch.promise
        : Promise.resolve(jsonResponse({
            editingPolicy: { structureLocked: true },
            draft: { version: patchBodies.length, content: body.content },
          }))
    })

    render(
      <TestDetailPanel
        test={makeTestWithStats({ title: 'Queued Markdown Test', status: 'active' })}
        classroomId="classroom-1"
        onTestUpdate={vi.fn()}
        testQuestionLayout="summary-detail"
      />,
      { wrapper: Wrapper },
    )

    const firstChoice = await screen.findByRole('textbox', { name: 'Question 1 option A' })
    fireEvent.change(firstChoice, { target: { value: 'Reddish' } })
    fireEvent.blur(firstChoice)
    await waitFor(() => expect(patchBodies).toHaveLength(1))

    const markdownPane = screen.getByTestId('test-question-markdown-pane')
    fireEvent.click(within(markdownPane).getByRole('button', { name: 'Edit Markdown' }))
    fireEvent.change(within(markdownPane).getByTestId('test-markdown-editor'), {
      target: {
        value: testToMarkdown({
          title: 'Queued Markdown Test',
          show_results: false,
          questions: [{ ...question, options: ['Reddish', 'Bluish', 'Green'] }],
          documents: [],
        }),
      },
    })
    fireEvent.click(within(markdownPane).getByRole('button', { name: 'Apply Markdown' }))
    expect(patchBodies).toHaveLength(1)

    await act(async () => {
      firstPatch.resolve({ ok: false, status: 500, json: async () => ({ error: 'Save unavailable' }) } as Response)
      await firstPatch.promise
    })
    await waitFor(() => expect(patchBodies).toHaveLength(2))
    expect(patchBodies[1].content.questions[0].options).toEqual(['Red', 'Bluish', 'Green'])
    expect(patchBodies[1].content.source_markdown).toContain('Bluish')
    expect(patchBodies[1].content.source_markdown).not.toContain('Reddish')
    await waitFor(() => expect(screen.getByRole('textbox', { name: 'Question 1 option A' })).toHaveValue('Red'))

    await waitFor(() => expect(within(markdownPane).getByRole('button', { name: 'Edit Markdown' })).toBeEnabled())
    fireEvent.click(within(markdownPane).getByRole('button', { name: 'Edit Markdown' }))
    fireEvent.change(within(markdownPane).getByTestId('test-markdown-editor'), {
      target: {
        value: testToMarkdown({
          title: 'Queued Markdown Test',
          show_results: false,
          questions: [{ ...question, options: ['Reddish', 'Bluish', 'Green'] }],
          documents: [],
        }),
      },
    })
    fireEvent.click(within(markdownPane).getByRole('button', { name: 'Apply Markdown' }))
    await waitFor(() => expect(patchBodies).toHaveLength(3))
    expect(patchBodies[2].content.questions[0].options).toEqual(['Reddish', 'Bluish', 'Green'])
    expect(patchBodies[2].content.source_markdown).toContain('Reddish')
  })

  it('uses the split authoring layout with one navigable question and real document actions', async () => {
    mockFetchForTest(sampleQuestions)
    render(
      <TestDetailPanel
        test={makeTestWithStats({ status: 'draft' })}
        classroomId="classroom-1"
        classroomName="Health for Life"
        onTestUpdate={vi.fn()}
        onRequestClose={vi.fn()}
        showCloseButton={false}
        onRequestPublish={vi.fn()}
        testQuestionLayout="split"
      />,
      { wrapper: Wrapper },
    )

    expect(screen.queryByRole('button', { name: 'Close test editor' })).not.toBeInTheDocument()
    expect(await screen.findByTestId('test-split-layout')).toBeInTheDocument()
    const title = within(screen.getByTestId('test-editor-details-pane')).getByRole('textbox', { name: 'Title' })
    expect(screen.getByTitle('Test · Health for Life')).toBeInTheDocument()
    expect(title.getAttribute('placeholder')).toBeTruthy()
    expect(document.getElementById(title.getAttribute('aria-labelledby')!)).toHaveClass('sr-only')
    expect(screen.getByTestId('test-editor-footer')).toContainElement(screen.getByText('Saved'))
    expect(screen.getByTestId('test-editor-footer')).toContainElement(screen.getByRole('button', { name: 'References' }))
    expect(screen.getByTestId('test-question-actionbar')).toHaveTextContent('Q1')
    expect(within(screen.getByTestId('test-question-actionbar')).getByRole('button', { name: 'Question actions' })).toBeInTheDocument()
    expect(within(screen.getByTestId('test-editor-details-pane')).getByRole('button', { name: 'Write' })).toHaveAttribute('aria-pressed', 'true')
    expect(screen.getByRole('textbox', { name: 'Question 1 prompt' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Insert image' })).toBeInTheDocument()
    expect(screen.queryByRole('textbox', { name: 'Question 2 prompt' })).not.toBeInTheDocument()
    const navigation = screen.getByRole('group', { name: 'Question navigation' })
    const number = within(navigation).getByRole('spinbutton', { name: 'Question number' })
    expect(number).toHaveValue(1)
    expect(number).toHaveAccessibleDescription('Total questions 2')
    expect(navigation).not.toHaveTextContent('/')
    const list = screen.getByRole('navigation', { name: 'Questions' })
    expect(within(list).getByRole('button', { name: 'Question 1: Favorite color?' })).toHaveAttribute('aria-current', 'step')
    expect(within(list).getByRole('button', { name: 'Question 2: Favorite animal?' })).toBeVisible()

    fireEvent.click(screen.getByRole('button', { name: 'Next question' }))
    expect(screen.getByRole('textbox', { name: 'Question 2 prompt' })).toBeInTheDocument()
    expect(screen.getByRole('spinbutton', { name: 'Question number' })).toHaveValue(2)

    fireEvent.click(screen.getByRole('button', { name: 'References' }))
    const panel = screen.getByRole('dialog', { name: 'References' })
    fireEvent.click(within(panel).getByRole('button', { name: 'Add reference' }))
    expect(screen.getByRole('menuitem', { name: 'Link' })).toBeInTheDocument()
    expect(screen.getByRole('menuitem', { name: 'Upload PDF or image' })).toBeInTheDocument()
    expect(screen.getByRole('menuitem', { name: 'Markdown text' })).toBeInTheDocument()
  })

  it('flushes option edits before switching questions and blocks invalid choices', async () => {
    holdAutosaveDebounce()
    mockFetchForTest(sampleQuestions)
    render(<TestDetailPanel test={makeTestWithStats({ status: 'draft' })} classroomId="classroom-1" onTestUpdate={vi.fn()} testQuestionLayout="split" />, { wrapper: Wrapper })
    const option = await screen.findByRole('textbox', { name: 'Question 1 option A' })
    fireEvent.change(option, { target: { value: '' } })
    fireEvent.click(screen.getByRole('button', { name: 'Next question' }))
    expect(screen.getByRole('spinbutton', { name: 'Question number' })).toHaveValue(1)
    fireEvent.change(option, { target: { value: 'Updated answer' } })
    fireEvent.click(screen.getByRole('button', { name: 'Next question' }))
    expect(screen.getByRole('spinbutton', { name: 'Question number' })).toHaveValue(2)
    fireEvent.click(screen.getByRole('button', { name: 'Previous question' }))
    expect(screen.getByRole('textbox', { name: 'Question 1 option A' })).toHaveValue('Updated answer')
  })

  it('keeps question actions and Markdown inside the split editor', async () => {
    const onRequestClose = vi.fn()
    holdAutosaveDebounce()
    mockFetchForTest(summaryDetailQuestions)
    render(
      <TestDetailPanel
        test={makeTestWithStats({ status: 'draft' })}
        classroomId="classroom-1"
        onTestUpdate={vi.fn()}
        onRequestClose={onRequestClose}
        testQuestionLayout="split"
      />,
      { wrapper: Wrapper },
    )

    expect(await screen.findByRole('textbox', { name: 'Question 1 prompt' })).toBeInTheDocument()
    expect(screen.getByLabelText('Maximum points')).toHaveValue(6)
    fireEvent.click(screen.getByRole('button', { name: 'Question actions' }))
    expect(screen.getByRole('menuitemcheckbox', { name: 'Code response' })).toHaveAttribute('aria-checked', 'true')
    fireEvent.click(screen.getByRole('menuitem', { name: 'Duplicate question' }))
    const number = screen.getByRole('spinbutton', { name: 'Question number' })
    expect(number).toHaveValue(2)
    expect(number).toHaveAccessibleDescription('Total questions 3')
    expect(screen.getByLabelText('Maximum points')).toHaveValue(6)

    fireEvent.click(screen.getByRole('button', { name: 'Markdown' }))
    expect(screen.getByTestId('test-markdown-editor')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Markdown' })).toHaveAttribute('aria-pressed', 'true')
    fireEvent.click(screen.getByRole('button', { name: 'Close test editor' }))
    expect(onRequestClose).toHaveBeenCalledOnce()
  })

  it('flushes header points into the same draft before question navigation and Markdown view', async () => {
    holdAutosaveDebounce()
    mockFetchForTest(sampleQuestions)
    render(<TestDetailPanel test={makeTestWithStats({ status: 'draft' })} classroomId="classroom-1" onTestUpdate={vi.fn()} testQuestionLayout="split" />, { wrapper: Wrapper })
    await screen.findByRole('textbox', { name: 'Question 1 prompt' })
    const points = within(screen.getByTestId('test-question-actionbar')).getByRole('spinbutton', { name: 'Maximum points' })
    expect(points).toHaveValue(1)
    expect(screen.queryByLabelText(/^Total points:/)).not.toBeInTheDocument()
    const list = within(screen.getByRole('navigation', { name: 'Questions' }))
    const second = list.getByRole('button', { name: /^Question 2:/ })
    expect(list.getByRole('button', { name: /^Question 1:/ })).toHaveAttribute('aria-current', 'step')
    fireEvent.change(points, { target: { value: '0' } })
    expect(points).toHaveValue(0)
    fireEvent.click(second)
    expect(screen.getByRole('spinbutton', { name: 'Question number' })).toHaveValue(1)
    expect(screen.getByRole('alert')).toHaveTextContent('Points must be greater than 0')
    fireEvent.change(points, { target: { value: '8' } })
    expect(points).toHaveValue(8)
    fireEvent.click(second)
    expect(screen.getByRole('spinbutton', { name: 'Question number' })).toHaveValue(2)
    expect(second).toHaveAttribute('aria-current', 'step')
    expect(points).toHaveValue(1)
    fireEvent.click(screen.getByRole('button', { name: 'Previous question' }))
    expect(screen.getByRole('spinbutton', { name: 'Maximum points' })).toHaveValue(8)
    fireEvent.click(screen.getByRole('button', { name: 'Markdown', exact: true }))
    expect((screen.getByLabelText('Test markdown editor') as HTMLTextAreaElement).value).toContain('Points: 8')
  })

  it('imports prompt image references through whole-test Markdown without dropping them on mode changes', async () => {
    holdAutosaveDebounce()
    const initialQuestion = { ...sampleQuestions[0], id: markdownQuestionId1 }
    const imagePrompt = 'Inspect the diagram.\n\n![Labeled wetland](https://example.com/wetland.png "Study diagram")'
    const updatedQuestion = { ...initialQuestion, question_text: imagePrompt }
    const test = makeTestWithStats({ status: 'draft' })
    const fetchMock = mockFetchForTest([initialQuestion])
    fetchMock.mockResolvedValue({ ok: true, json: async () => ({ draft: { version: 2, content: { title: test.title, show_results: test.show_results, questions: [updatedQuestion] } } }) })
    render(<TestDetailPanel test={test} classroomId="classroom-1" onTestUpdate={vi.fn()} testQuestionLayout="split" />, { wrapper: Wrapper })
    await screen.findByRole('textbox', { name: 'Question 1 prompt' })
    fireEvent.click(screen.getByRole('button', { name: 'Markdown', exact: true }))
    fireEvent.change(screen.getByLabelText('Test markdown editor'), { target: { value: testToMarkdown({ title: test.title, show_results: test.show_results, questions: [updatedQuestion] }) } })
    fireEvent.click(screen.getByRole('button', { name: 'Apply Markdown', exact: true }))
    await waitFor(() => expect(screen.getByRole('button', { name: 'Write', exact: true })).toBeEnabled())
    const patch = fetchMock.mock.calls.find((call: unknown[]) => (call[1] as RequestInit | undefined)?.method === 'PATCH')
    expect(JSON.parse(String((patch?.[1] as RequestInit).body)).content.questions[0].question_text).toBe(imagePrompt)
    const appliedSource = (screen.getByLabelText('Test markdown editor') as HTMLTextAreaElement).value
    fireEvent.click(screen.getByRole('button', { name: 'Write', exact: true }))
    expect(await screen.findByRole('img', { name: 'Labeled wetland' })).toHaveAttribute('src', 'https://example.com/wetland.png')
    fireEvent.click(screen.getByRole('button', { name: 'Markdown', exact: true }))
    expect((screen.getByLabelText('Test markdown editor') as HTMLTextAreaElement).value).toContain('![Labeled wetland](https://example.com/wetland.png "Study diagram")')
    expect(screen.getByLabelText('Test markdown editor')).toHaveValue(appliedSource)
  })

  it('keeps pending Markdown verbatim until explicitly applied or undone', async () => {
    holdAutosaveDebounce()
    mockFetchForTest(sampleQuestions)
    render(<TestDetailPanel test={makeTestWithStats({ status: 'draft' })} classroomId="classroom-1" onTestUpdate={vi.fn()} testQuestionLayout="split" />, { wrapper: Wrapper })
    await screen.findByRole('textbox', { name: 'Question 1 prompt' })
    fireEvent.click(screen.getByRole('button', { name: 'Markdown', exact: true }))
    const source = screen.getByLabelText('Test markdown editor') as HTMLTextAreaElement
    const pending = source.value + '\n<!-- preserve this unrecognized draft syntax -->\n'
    fireEvent.change(source, { target: { value: pending } })
    expect(screen.getByRole('button', { name: 'Write', exact: true })).toBeDisabled()
    fireEvent.click(screen.getByRole('button', { name: 'Write', exact: true }))
    expect(source).toHaveValue(pending)
    expect(screen.queryByRole('button', { name: 'Question actions', exact: true })).not.toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Undo markdown edits', exact: true }))
    fireEvent.click(screen.getByRole('button', { name: 'Write', exact: true }))
    expect(screen.getByRole('textbox', { name: 'Question 1 prompt' })).toBeInTheDocument()
  })

  it('shows rejected Markdown inside the editor and does not send it on close', async () => {
    const question = { ...sampleQuestions[0], id: markdownQuestionId1 }
    const fetchMock = mockFetchForTest([question], undefined, { structureLocked: true })
    fetchMock.mockResolvedValue(jsonResponse({ test: { documents: [] } }))
    const flushReady = vi.fn<(flush: ((mode?: 'close') => Promise<boolean>) | null) => void>()
    const panel = render(
      <TestDetailPanel test={makeTestWithStats({ status: 'closed' })} classroomId="classroom-1"
        onTestUpdate={vi.fn()} testQuestionLayout="split" onDraftFlushReady={flushReady} />,
    )
    await screen.findByRole('textbox', { name: 'Question 1 prompt' })
    fireEvent.click(screen.getByRole('button', { name: 'Markdown', exact: true }))
    const editor = screen.getByRole('textbox', { name: 'Test markdown editor' })
    fireEvent.change(editor, { target: { value: (editor as HTMLTextAreaElement).value.replace('Points: 1', 'Points: 9') } })
    fireEvent.click(screen.getByRole('button', { name: 'Apply Markdown' }))

    expect(within(screen.getByTestId('test-editor-content-pane')).getByRole('alert')).toHaveTextContent(TEST_CORRECTIONS_MESSAGE)
    expect(editor).toHaveAccessibleDescription(TEST_CORRECTIONS_MESSAGE)
    expect(screen.getAllByText(TEST_CORRECTIONS_MESSAGE)).toHaveLength(1)
    await act(async () => {
      const flush = flushReady.mock.lastCall?.[0]
      expect(await flush?.('close')).toBe(false)
    })
    panel.unmount()
    expect(fetchMock.mock.calls.filter(([, init]) => init?.method === 'PATCH')).toHaveLength(0)
  })

  it('restores the saved summary and does not retry a rejected draft on close', async () => {
    const test = makeTestWithStats({ title: 'Saved title', status: 'closed' })
    const fetchMock = mockFetchForTest([sampleQuestions[0]], undefined, { title: test.title, structureLocked: true })
    fetchMock.mockImplementation((_url, init) => Promise.resolve(init?.method === 'PATCH'
      ? { status: 409, ok: false, json: async () => ({ error: TEST_CORRECTIONS_MESSAGE }) } as Response
      : jsonResponse({ test: { documents: [] } })))
    const flushReady = vi.fn<(flush: ((mode?: 'close') => Promise<boolean>) | null) => void>()
    const onDraftSummaryChange = vi.fn()
    const panel = render(<TestDetailPanel test={test} classroomId="classroom-1" onTestUpdate={vi.fn()}
      testQuestionLayout="split" onDraftFlushReady={flushReady} onDraftSummaryChange={onDraftSummaryChange} />)
    await screen.findByRole('textbox', { name: 'Question 1 prompt' })
    const title = screen.getByRole('textbox', { name: 'Title' })
    fireEvent.change(title, { target: { value: 'Rejected title' } })
    fireEvent.blur(title)
    await within(screen.getByTestId('test-editor-content-pane')).findByRole('alert')

    await act(async () => {
      const flush = flushReady.mock.lastCall?.[0]
      expect(await flush?.('close')).toBe(false)
    })
    panel.unmount()
    expect(onDraftSummaryChange).toHaveBeenLastCalledWith(expect.objectContaining({ title: test.title }))
    expect(fetchMock.mock.calls.filter(([, init]) => init?.method === 'PATCH')).toHaveLength(1)
  })

  it('ignores stale draft responses after selected assessment changes', async () => {
    const fetchMock = global.fetch as unknown as ReturnType<typeof vi.fn>
    const staleDraft = createDeferred<Response>()
    const currentDraft = createDeferred<Response>()
    const staleQuestion = createMockTestQuestion({
      id: 'q-stale',
      test_id: 'test-stale',
      question_text: 'Stale draft question',
      position: 0,
    })
    const currentQuestion = createMockTestQuestion({
      id: 'q-current',
      test_id: 'test-current',
      question_text: 'Current draft question',
      position: 0,
    })

    fetchMock.mockImplementation((url: string) => {
      if (url.endsWith('/api/teacher/tests/test-stale/draft')) return staleDraft.promise
      if (url.endsWith('/api/teacher/tests/test-current/draft')) return currentDraft.promise
      if (url.endsWith('/api/teacher/tests/test-stale') || url.endsWith('/api/teacher/tests/test-current')) return Promise.resolve(jsonResponse({ test: { documents: [] } }))
      throw new Error(`Unexpected fetch: ${url}`)
    })

    const staleTest = makeTestWithStats({ id: 'test-stale', title: 'Stale Test' })
    const currentTest = makeTestWithStats({ id: 'test-current', title: 'Current Test' })
    const { rerender } = render(
      <TestDetailPanel test={staleTest} classroomId="classroom-1" onTestUpdate={vi.fn()} />,
      { wrapper: Wrapper }
    )

    await waitFor(() => {
      expect(fetchMock).toHaveBeenCalledWith('/api/teacher/tests/test-stale/draft')
    })

    rerender(
      <TestDetailPanel test={currentTest} classroomId="classroom-1" onTestUpdate={vi.fn()} />
    )

    await waitFor(() => {
      expect(fetchMock).toHaveBeenCalledWith('/api/teacher/tests/test-current/draft')
    })

    await act(async () => {
      currentDraft.resolve(jsonResponse({
        editingPolicy: { structureLocked: false },        draft: {
          version: 1,
          content: {
            title: 'Current Test',
            show_results: true,
            questions: [currentQuestion],
          },
        },
      }))
      await currentDraft.promise
    })

    await waitFor(() => {
      expect(screen.getByText('Current draft question')).toBeInTheDocument()
    })

    await act(async () => {
      staleDraft.resolve(jsonResponse({
        editingPolicy: { structureLocked: false },        draft: {
          version: 1,
          content: {
            title: 'Stale Test',
            show_results: true,
            questions: [staleQuestion],
          },
        },
      }))
      await staleDraft.promise
    })

    expect(screen.getByText('Current draft question')).toBeInTheDocument()
    expect(screen.queryByText('Stale draft question')).not.toBeInTheDocument()
  })

  it('preserves loaded references across summary refreshes and preview saves', async () => {
    const documents = [
      { id: '11111111-1111-4111-8111-111111111111', title: 'Coding instructions', source: 'text', content: '# Instructions\nUse helper methods.' },
      { id: '22222222-2222-4222-8222-222222222222', title: 'Karel worlds', source: 'upload', storage_bucket: 'test-documents', storage_path: 'classrooms/classroom-1/tests/test-1/documents/worlds.png' },
    ]
    const fetchMock = global.fetch as unknown as ReturnType<typeof vi.fn>
    fetchMock.mockImplementation((url: string, options?: RequestInit) => {
      if (url.endsWith('/draft')) {
        return Promise.resolve(jsonResponse({
          editingPolicy: { structureLocked: false },
          draft: { version: options?.method === 'PATCH' ? 2 : 1, content: { title: 'Reference test', show_results: false, questions: sampleQuestions } },
        }))
      }
      return Promise.resolve(jsonResponse({ test: { documents } }))
    })
    const onRequestTestPreview = vi.fn()
    function Parent() {
      const [test, setTest] = useState(makeTestWithStats({ title: 'Reference test', status: 'draft' }))
      return <>
        <button onClick={() => setTest(current => ({ ...current, stats: { ...current.stats, questions_count: 3 } }))}>Refresh summary</button>
        <TestDetailPanel test={test} classroomId="classroom-1" testQuestionLayout="split"
          onTestUpdate={() => setTest(current => ({ ...current, updated_at: '2026-09-27T12:00:00Z' }))}
          onRequestTestPreview={onRequestTestPreview} />
      </>
    }
    render(<Parent />, { wrapper: Wrapper })
    fireEvent.click(await screen.findByRole('button', { name: 'References, 2' }))
    expect(await screen.findByRole('button', { name: 'Edit Coding instructions' })).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Refresh summary' }))
    expect(screen.getByRole('button', { name: 'Edit Coding instructions' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Edit Karel worlds' })).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Preview' }))
    await waitFor(() => expect(onRequestTestPreview).toHaveBeenCalled())
    const patchCall = fetchMock.mock.calls.find(call => call[1]?.method === 'PATCH')
    const body = JSON.parse(patchCall![1].body)
    expect(body.documents).toEqual(documents)
    expect(body.content.source_markdown).toContain('Coding instructions')
    expect(body.content.source_markdown).toContain('Karel worlds')
    expect(screen.getByRole('button', { name: 'Edit Coding instructions' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Edit Karel worlds' })).toBeInTheDocument()
  })

  it.each(['classroom', 'api'] as const)('retries stale link sync after a %s owner change', async (owner) => {
    const documents = [{ id: '11111111-1111-4111-8111-111111111111', title: 'Link reference', source: 'link', url: 'https://example.com/reference' }]
    const fetchMock = global.fetch as unknown as ReturnType<typeof vi.fn>
    fetchMock.mockImplementation((url: string) => {
      if (url.endsWith('/sync')) return Promise.resolve(new Response(JSON.stringify({ error: 'Sync unavailable' }), { status: 500, headers: { 'Content-Type': 'application/json' } }))
      if (url.endsWith('/draft')) return Promise.resolve(jsonResponse({
        editingPolicy: { structureLocked: false },
        draft: { version: 1, content: { title: 'Test', show_results: false, questions: sampleQuestions } },
      }))
      return Promise.resolve(jsonResponse({ test: { documents } }))
    })
    const panel = (changed: boolean) => <TestDetailPanel test={makeTestWithStats({ status: 'draft' })}
      classroomId={changed && owner === 'classroom' ? 'classroom-2' : 'classroom-1'}
      apiBasePath={changed && owner === 'api' ? '/api/teacher/assignments' : '/api/teacher/tests'}
      testQuestionLayout="split" onTestUpdate={vi.fn()} />
    const { rerender } = render(panel(false), { wrapper: Wrapper })
    const syncCalls = () => fetchMock.mock.calls.filter(call => call[0].endsWith('/sync'))
    await waitFor(() => expect(syncCalls()).toHaveLength(1))
    rerender(panel(true))
    await waitFor(() => expect(syncCalls()).toHaveLength(2))
    expect(syncCalls()[1][0]).toContain(owner === 'api' ? '/api/teacher/assignments/' : '/api/teacher/tests/')
  })

  it('syncs only the new owner links when changing API scope', async () => {
    const oldDoc = { id: '11111111-1111-4111-8111-111111111111', title: 'Old link', source: 'link', url: 'https://example.com/old' }
    const newDoc = { id: '22222222-2222-4222-8222-222222222222', title: 'New link', source: 'link', url: 'https://example.com/new' }
    const fetchMock = global.fetch as unknown as ReturnType<typeof vi.fn>
    fetchMock.mockImplementation((url: string) => {
      if (url.endsWith('/sync')) return Promise.resolve(new Response('{}', { status: 500 }))
      if (url.endsWith('/draft')) return Promise.resolve(jsonResponse({
        editingPolicy: { structureLocked: false },
        draft: { version: 1, content: { title: 'Test', show_results: false, questions: sampleQuestions } },
      }))
      return Promise.resolve(jsonResponse({ test: { documents: [url.startsWith('/api/teacher/tests') ? oldDoc : newDoc] } }))
    })
    const panel = (apiBasePath: string) => <TestDetailPanel test={makeTestWithStats({ status: 'draft' })}
      classroomId="classroom-1" apiBasePath={apiBasePath} testQuestionLayout="split" onTestUpdate={vi.fn()} />
    const { rerender } = render(panel('/api/teacher/tests'), { wrapper: Wrapper })
    await waitFor(() => expect(fetchMock).toHaveBeenCalledWith(`/api/teacher/tests/test-1/documents/${oldDoc.id}/sync`, { method: 'POST' }))
    rerender(panel('/api/teacher/assignments'))
    await waitFor(() => expect(fetchMock).toHaveBeenCalledWith(`/api/teacher/assignments/test-1/documents/${newDoc.id}/sync`, { method: 'POST' }))
    expect(fetchMock).not.toHaveBeenCalledWith(`/api/teacher/assignments/test-1/documents/${oldDoc.id}/sync`, expect.anything())
  })

  it('ignores a document edit completing after switching tests', async () => {
    const staleMutation = createDeferred<Response>()
    const currentDocuments = [{ id: '22222222-2222-4222-8222-222222222222', title: 'Current instructions', source: 'text', content: 'Current content' }]
    const staleDocuments = [{ id: '11111111-1111-4111-8111-111111111111', title: 'Old instructions', source: 'text', content: 'Old content' }]
    const fetchMock = global.fetch as unknown as ReturnType<typeof vi.fn>
    fetchMock.mockImplementation((url: string, options?: RequestInit) => {
      if (url.endsWith('/test-old') && options?.method === 'PATCH') return staleMutation.promise
      if (url.endsWith('/draft')) return Promise.resolve(jsonResponse({
        editingPolicy: { structureLocked: false },
        draft: { version: 1, content: { title: 'Test', show_results: false, questions: sampleQuestions } },
      }))
      return Promise.resolve(jsonResponse({ test: { documents: url.endsWith('/test-old') ? staleDocuments : currentDocuments } }))
    })
    const onRequestTestPreview = vi.fn()
    const panel = (id: string) => <TestDetailPanel test={makeTestWithStats({ id, status: 'draft' })}
      classroomId="classroom-1" testQuestionLayout="split" onTestUpdate={vi.fn()}
      onRequestTestPreview={onRequestTestPreview} />
    const { rerender } = render(panel('test-old'), { wrapper: Wrapper })
    fireEvent.click(await screen.findByRole('button', { name: 'References, 1' }))
    fireEvent.click(await screen.findByRole('button', { name: 'Edit Old instructions' }))
    fireEvent.change(screen.getByRole('textbox', { name: 'Document text' }), { target: { value: 'Edited old content' } })
    fireEvent.click(screen.getByRole('button', { name: 'Save', exact: true }))
    await waitFor(() => expect(fetchMock.mock.calls.some(call => call[0].endsWith('/test-old') && call[1]?.method === 'PATCH')).toBe(true))
    rerender(panel('test-current'))
    fireEvent.click(await screen.findByRole('button', { name: 'References, 1' }))
    expect(await screen.findByRole('button', { name: 'Edit Current instructions' })).toBeInTheDocument()
    await act(async () => {
      staleMutation.resolve(jsonResponse({ test: { documents: staleDocuments } }))
      await staleMutation.promise
    })
    expect(screen.getByRole('button', { name: 'Edit Current instructions' })).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Edit Old instructions' })).not.toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Preview' }))
    await waitFor(() => expect(onRequestTestPreview).toHaveBeenCalled())
    const previewSave = fetchMock.mock.calls.find(call => call[0].endsWith('/test-current/draft') && call[1]?.method === 'PATCH')
    expect(JSON.parse(previewSave![1].body).documents).toEqual(currentDocuments)
  })

  it('ignores stale test detail documents after selected assessment changes', async () => {
    const fetchMock = global.fetch as unknown as ReturnType<typeof vi.fn>
    const staleDetail = createDeferred<Response>()
    const currentDetail = createDeferred<Response>()

    fetchMock.mockImplementation((url: string) => {
      if (url.endsWith('/api/teacher/tests/test-stale/draft')) {
        return Promise.resolve(jsonResponse({
          editingPolicy: { structureLocked: false },          draft: {
            version: 1,
            content: {
              title: 'Stale Test',
              show_results: true,
              questions: summaryDetailQuestions,
            },
          },
        }))
      }
      if (url.endsWith('/api/teacher/tests/test-current/draft')) {
        return Promise.resolve(jsonResponse({
          editingPolicy: { structureLocked: false },          draft: {
            version: 1,
            content: {
              title: 'Current Test',
              show_results: true,
              questions: summaryDetailQuestions,
            },
          },
        }))
      }
      if (url.endsWith('/api/teacher/tests/test-stale')) return staleDetail.promise
      if (url.endsWith('/api/teacher/tests/test-current')) return currentDetail.promise
      throw new Error(`Unexpected fetch: ${url}`)
    })

    const staleTest = makeTestWithStats({
      id: 'test-stale',
      title: 'Stale Test',
      assessment_type: 'test',
    })
    const currentTest = makeTestWithStats({
      id: 'test-current',
      title: 'Current Test',
      assessment_type: 'test',
    })
    const { rerender } = render(
      <TestDetailPanel test={staleTest}
        classroomId="classroom-1"
        apiBasePath="/api/teacher/tests"
        onTestUpdate={vi.fn()}
      />,
      { wrapper: Wrapper }
    )

    await waitFor(() => {
      expect(fetchMock).toHaveBeenCalledWith('/api/teacher/tests/test-stale')
    })

    rerender(
      <TestDetailPanel test={currentTest}
        classroomId="classroom-1"
        apiBasePath="/api/teacher/tests"
        onTestUpdate={vi.fn()}
      />
    )

    await waitFor(() => {
      expect(fetchMock).toHaveBeenCalledWith('/api/teacher/tests/test-current')
    })

    await act(async () => {
      currentDetail.resolve(jsonResponse({
        test: {
          documents: [
            { id: 'doc-current', title: 'Current Reference', source: 'text', content: 'Current' },
          ],
        },
      }))
      await currentDetail.promise
    })

    await waitFor(() => {
      expect(screen.getByRole('tab', { name: 'Documents (1)' })).toBeInTheDocument()
    })

    fireEvent.click(screen.getByRole('tab', { name: 'Documents (1)' }))
    expect(screen.getByText('Current Reference')).toBeInTheDocument()

    await act(async () => {
      staleDetail.resolve(jsonResponse({
        test: {
          documents: [
            { id: 'doc-stale', title: 'Stale Reference', source: 'text', content: 'Stale' },
          ],
        },
      }))
      await staleDetail.promise
    })

    expect(screen.getByText('Current Reference')).toBeInTheDocument()
    expect(screen.queryByText('Stale Reference')).not.toBeInTheDocument()
  })

  describe('tabs', () => {    it('shows question count in Questions tab', async () => {
      mockFetchForTest(sampleQuestions)
      const testAssessment = makeTestWithStats()

      render(<TestDetailPanel test={testAssessment} classroomId="classroom-1" onTestUpdate={vi.fn()} />, { wrapper: Wrapper })

      await waitFor(() => {
        expect(screen.getByText('Questions (2)')).toBeInTheDocument()
      })
    })

    it('shows Documents tab for tests', async () => {
      const fetchMock = global.fetch as unknown as ReturnType<typeof vi.fn>
      fetchMock.mockResolvedValueOnce({
        ok: true,
        json: async () => ({
          editingPolicy: { structureLocked: false },          draft: {
            version: 1,
            content: {
              title: 'Docs Test',
              show_results: true,
              questions: sampleQuestions,
            },
          },
        }),
      })
      fetchMock.mockResolvedValueOnce({
        ok: true,
        json: async () => ({
          test: {
            documents: [
              { id: 'doc-1', title: 'Java API', url: 'https://docs.oracle.com', source: 'link' },
            ],
          },
          questions: sampleQuestions,
        }),
      })

      const testAssessment = makeTestWithStats({
        assessment_type: 'test',
        title: 'Docs Test',
      })

      render(
        <TestDetailPanel test={testAssessment}
          classroomId="classroom-1"
          apiBasePath="/api/teacher/tests"
          onTestUpdate={vi.fn()}
        />,
        { wrapper: Wrapper }
      )

      await waitFor(() => {
        expect(screen.getByText('Documents (1)')).toBeInTheDocument()
      })
      expect(screen.getByText('Markdown')).toBeInTheDocument()
      expect(screen.getByRole('button', { name: 'Preview' })).toBeInTheDocument()
    })

    it('does not render a Preview tab in tests', async () => {
      const fetchMock = global.fetch as unknown as ReturnType<typeof vi.fn>
      fetchMock.mockResolvedValueOnce({
        ok: true,
        json: async () => ({
          editingPolicy: { structureLocked: false },          draft: {
            version: 1,
            content: {
              title: 'Docs Tab Order Test',
              show_results: true,
              questions: sampleQuestions,
            },
          },
        }),
      })
      fetchMock.mockResolvedValueOnce({
        ok: true,
        json: async () => ({
          test: {
            documents: [
              { id: 'doc-1', title: 'Java API', url: 'https://docs.oracle.com', source: 'link' },
            ],
          },
          questions: sampleQuestions,
        }),
      })

      const testAssessment = makeTestWithStats({
        assessment_type: 'test',
        title: 'Docs Tab Order Test',
      })

      render(
        <TestDetailPanel test={testAssessment}
          classroomId="classroom-1"
          apiBasePath="/api/teacher/tests"
          onTestUpdate={vi.fn()}
        />,
        { wrapper: Wrapper }
      )

      await waitFor(() => {
        expect(screen.getByText('Documents (1)')).toBeInTheDocument()
      })

      const tabList = screen.getByRole('tablist', { name: 'Test workspace modes' })
      const tabLabels = within(tabList).getAllByRole('tab').map((tab) => tab.textContent?.trim() || '')
      expect(tabLabels).toEqual(['Questions (2)', 'Documents (1)', 'Markdown'])
      const questionsTab = within(tabList).getByRole('tab', { name: 'Questions (2)' })
      expect(questionsTab).toHaveAttribute('aria-selected', 'true')
      expect(questionsTab).toHaveAttribute('aria-controls')
      expect(screen.getByRole('tabpanel')).toHaveAttribute('aria-labelledby', questionsTab.id)
      expect(screen.getByRole('button', { name: 'Preview' })).toBeInTheDocument()
    })

  it('exposes test question card controls with accessible names', async () => {
      const fetchMock = global.fetch as unknown as ReturnType<typeof vi.fn>
      fetchMock.mockResolvedValueOnce({
        ok: true,
        json: async () => ({
          editingPolicy: { structureLocked: false },          draft: {
            version: 1,
            content: {
              title: 'Accessible Test',
              show_results: true,
              questions: summaryDetailQuestions,
            },
          },
        }),
      })
      fetchMock.mockResolvedValueOnce({
        ok: true,
        json: async () => ({
          test: { documents: [] },
          questions: summaryDetailQuestions,
        }),
      })

      const testAssessment = makeTestWithStats({
        assessment_type: 'test',
        title: 'Accessible Test',
        stats: { total_students: 25, responded: 0, questions_count: 2 },
      })

      render(
        <TestDetailPanel test={testAssessment}
          classroomId="classroom-1"
          apiBasePath="/api/teacher/tests"
          onTestUpdate={vi.fn()}
          showPreviewButton={false}
          showResultsTab={false}
        />,
        { wrapper: Wrapper }
      )

      expect(await screen.findByLabelText('Question 1 prompt')).toHaveTextContent(
        'Explain the runtime complexity of your solution.'
      )
      expect(screen.getByLabelText('Question 1 points')).toHaveValue('6')
      fireEvent.click(screen.getByRole('button', { name: 'Grading Notes Added' }))
      expect(screen.getByLabelText('Question 1 answer key')).toHaveValue(
        'Look for linear-time reasoning and mention of hash-map tradeoffs.'
      )
      expect(screen.getByLabelText('Question 1 sample solution')).toHaveValue(
        'A good answer explains O(n) time and O(n) space.'
      )
      expect(screen.getByLabelText('Question 2 option A correct answer')).not.toBeChecked()
      expect(screen.getByLabelText('Question 2 option B correct answer')).toBeChecked()
      expect(screen.getByLabelText('Question 2 option A')).toHaveValue('Inorder')
      expect(screen.getByRole('button', { name: 'Remove question 2 option A' })).toBeInTheDocument()
    })

    it('renders tests in summary-detail mode with accordion editors on the left and markdown on the right', async () => {
      const fetchMock = global.fetch as unknown as ReturnType<typeof vi.fn>
      fetchMock.mockResolvedValueOnce({
        ok: true,
        json: async () => ({
          editingPolicy: { structureLocked: false },          draft: {
            version: 1,
            content: {
              title: 'Two Pane Test',
              show_results: true,
              questions: summaryDetailQuestions,
            },
          },
        }),
      })
      fetchMock.mockResolvedValueOnce({
        ok: true,
        json: async () => ({
          test: {
            documents: [],
          },
        }),
      })

      const testAssessment = makeTestWithStats({
        assessment_type: 'test',
        title: 'Two Pane Test',
        stats: { total_students: 25, responded: 0, questions_count: 2 },
      })

      render(
        <TestDetailPanel test={testAssessment}
          classroomId="classroom-1"
          apiBasePath="/api/teacher/tests"
          onTestUpdate={vi.fn()}
          testQuestionLayout="summary-detail"
          showPreviewButton={false}
          showResultsTab={false}
        />,
        { wrapper: Wrapper }
      )

      expect(await screen.findByTestId('test-summary-detail-layout')).toBeInTheDocument()
      expect(
        screen.getByRole('separator', { name: 'Resize question and markdown panes' })
      ).toBeInTheDocument()
      const editorPane = screen.getByTestId('test-question-editor-pane')
      const markdownPane = screen.getByTestId('test-question-markdown-pane')
      expect(editorPane).toBeInTheDocument()
      expect(markdownPane).toBeInTheDocument()
      expect(within(editorPane).getByTestId('test-documents-card')).toBeInTheDocument()
      expect(within(editorPane).getByText('Documents')).toBeInTheDocument()
      expect(within(editorPane).getByText('0 documents')).toBeInTheDocument()
      expect(within(editorPane).getByRole('button', { name: 'Add Document' })).toBeInTheDocument()
      expect(within(editorPane).getByRole('button', { name: 'Add Document' })).toHaveTextContent('+')

      expect(within(editorPane).getByTestId('test-question-editor-header-summary')).toHaveTextContent('2 questions')
      expect(within(editorPane).getByTestId('test-question-editor-header-summary')).toHaveTextContent('9 pts')
      fireEvent.click(within(editorPane).getByRole('button', { name: 'Expand all sections' }))
      await waitFor(() => {
        expect(within(editorPane).getByRole('button', { name: 'Collapse all sections' })).toBeInTheDocument()
        expect(within(editorPane).getByRole('button', { name: 'Collapse question 1' })).toBeInTheDocument()
        expect(within(editorPane).getByRole('button', { name: 'Collapse question 2' })).toBeInTheDocument()
        expect(within(editorPane).getByRole('button', { name: 'Duplicate question 1' })).toBeInTheDocument()
        expect(within(editorPane).getByRole('button', { name: 'Delete question 1' })).toBeInTheDocument()
      })
      expect(within(editorPane).getByRole('button', { name: '+ MC Question' })).toHaveClass('bg-primary-solid')
      expect(within(editorPane).getByRole('button', { name: 'Choose question type' })).toBeInTheDocument()
      expect(within(editorPane).getByLabelText('Question 1 points')).toHaveValue(6)
      expect(within(editorPane).getByLabelText('Question 1 code response')).toBeChecked()
      expect(within(editorPane).getByTestId('question-sq1-answer-section')).toHaveClass('bg-surface', 'p-px')
      expect(within(editorPane).getByLabelText('Question 1 prompt')).toHaveTextContent('Explain the runtime complexity of your solution.')
      expect(within(editorPane).getByLabelText('Question 1 answer key')).toHaveValue(
        'Look for linear-time reasoning and mention of hash-map tradeoffs.'
      )
      expect(within(editorPane).getByLabelText('Question 1 sample solution')).toHaveValue(
        'A good answer explains O(n) time and O(n) space.'
      )
      expect(within(editorPane).getByLabelText('Question 1 prompt')).toHaveTextContent(
        'Explain the runtime complexity of your solution.'
      )
      expect(
        within(editorPane).getByDisplayValue('Look for linear-time reasoning and mention of hash-map tradeoffs.')
      ).toBeInTheDocument()
      expect(within(editorPane).getByLabelText('Question 2 prompt')).toHaveTextContent(
        'Which traversal visits the root node first?'
      )
      expect(within(editorPane).getByLabelText('Question 2 option A correct answer')).not.toBeChecked()
      expect(within(editorPane).getByLabelText('Question 2 option B correct answer')).toBeChecked()
      expect(within(editorPane).getByLabelText('Question 2 option A')).toHaveValue('Inorder')
      expect(within(editorPane).getByRole('button', { name: 'Remove question 2 option A' })).toBeInTheDocument()

      const markdownEditor = within(markdownPane).getByLabelText('Test markdown editor')
      expect((markdownEditor as HTMLTextAreaElement).value).toContain('Explain the runtime complexity of your solution.')
      expect((markdownEditor as HTMLTextAreaElement).value).toContain('Which traversal visits the root node first?')
      expect(markdownEditor).toHaveProperty('readOnly', true)
      expect(within(markdownPane).getByTestId('markdown-helper-status')).toHaveTextContent('Markdown mirror')
      expect(within(markdownPane).getByRole('button', { name: 'Edit Markdown' })).toBeInTheDocument()
      expect(within(markdownPane).queryByText('Markdown')).not.toBeInTheDocument()
      expect(within(markdownPane).queryByText('Edit the full test source alongside the structured questions.')).not.toBeInTheDocument()
      expect(within(markdownPane).queryByRole('button', { name: 'Details' })).not.toBeInTheDocument()
      expect(screen.queryByRole('button', { name: 'Select question 2' })).not.toBeInTheDocument()

      fireEvent.click(within(editorPane).getByRole('button', { name: 'Collapse documents' }))

      await waitFor(() => {
        expect(within(editorPane).getByRole('button', { name: 'Expand documents' })).toBeInTheDocument()
        expect(within(editorPane).getByRole('button', { name: 'Add Document' })).toBeInTheDocument()
        expect(within(editorPane).getByRole('button', { name: 'Add Document' })).toHaveTextContent('+')
      })

      fireEvent.click(within(editorPane).getByRole('button', { name: 'Expand documents' }))

      await waitFor(() => {
        expect(within(editorPane).getByRole('button', { name: 'Collapse documents' })).toBeInTheDocument()
        expect(within(editorPane).getByRole('button', { name: 'Add Document' })).toBeInTheDocument()
      })

      fireEvent.click(within(editorPane).getByRole('button', { name: 'Collapse all sections' }))

      await waitFor(() => {
        expect(within(editorPane).getByRole('button', { name: 'Expand all sections' })).toBeInTheDocument()
      })

      fireEvent.click(within(editorPane).getByRole('button', { name: 'Expand all sections' }))

      await waitFor(() => {
        expect(within(editorPane).getByRole('button', { name: 'Collapse all sections' })).toBeInTheDocument()
        expect(within(editorPane).getByRole('button', { name: 'Collapse documents' })).toBeInTheDocument()
        expect(within(editorPane).getByLabelText('Question 2 points')).toHaveValue(3)
        expect(within(editorPane).getByLabelText('Question 2 prompt')).toHaveTextContent(
          'Which traversal visits the root node first?'
        )
        expect(within(editorPane).queryByTestId('question-sq2-collapsed-summary')).not.toBeInTheDocument()
        expect(within(editorPane).getByDisplayValue('Inorder')).toBeInTheDocument()
        expect(within(editorPane).getByDisplayValue('Preorder')).toBeInTheDocument()
        expect(within(editorPane).getByDisplayValue('Postorder')).toBeInTheDocument()
      })

      fireEvent.click(within(editorPane).getByRole('button', { name: 'Collapse all sections' }))

      await waitFor(() => {
        expect(within(editorPane).getByRole('button', { name: 'Expand all sections' })).toBeInTheDocument()
        expect(within(editorPane).getByRole('button', { name: 'Expand documents' })).toBeInTheDocument()
        expect(within(editorPane).queryByLabelText('Question 1 prompt')).not.toBeInTheDocument()
        expect(within(editorPane).queryByLabelText('Question 2 prompt')).not.toBeInTheDocument()
        expect(within(editorPane).getByTestId('question-sq1-collapsed-summary')).toHaveTextContent(
          'Explain the runtime complexity of your solution.'
        )
        expect(within(editorPane).getByTestId('question-sq2-collapsed-summary')).toHaveTextContent(
          'Which traversal visits the root node first?'
        )
      })
    })

    it('renders tests in editor-only mode with the question editor pane and no tabs', async () => {
      const fetchMock = global.fetch as unknown as ReturnType<typeof vi.fn>
      fetchMock.mockResolvedValueOnce({
        ok: true,
        json: async () => ({
          editingPolicy: { structureLocked: false },          draft: {
            version: 1,
            content: {
              title: 'Editor Modal Test',
              show_results: true,
              questions: summaryDetailQuestions,
            },
          },
        }),
      })
      fetchMock.mockResolvedValueOnce({
        ok: true,
        json: async () => ({
          test: {
            documents: [],
          },
        }),
      })

      const testAssessment = makeTestWithStats({
        assessment_type: 'test',
        title: 'Editor Modal Test',
        stats: { total_students: 25, responded: 0, questions_count: 2 },
      })

      render(
        <TestDetailPanel test={testAssessment}
          classroomId="classroom-1"
          apiBasePath="/api/teacher/tests"
          onTestUpdate={vi.fn()}
          testQuestionLayout="editor-only"
          showPreviewButton={false}
          showResultsTab={false}
        />,
        { wrapper: Wrapper }
      )

      expect(await screen.findByTestId('test-editor-only-layout')).toBeInTheDocument()
      expect(screen.getByRole('button', { name: 'Edit test title' })).toHaveTextContent('Editor Modal Test')
      const editorPane = screen.getByTestId('test-question-editor-pane')
      expect(editorPane).toBeInTheDocument()
      expect(screen.queryByTestId('test-summary-detail-layout')).not.toBeInTheDocument()
      expect(screen.queryByTestId('test-question-markdown-pane')).not.toBeInTheDocument()
      expect(screen.queryByText('Questions (2)')).not.toBeInTheDocument()
      expect(screen.queryByText('Markdown')).not.toBeInTheDocument()
      expect(within(editorPane).getByTestId('test-documents-card')).toBeInTheDocument()
      expect(within(editorPane).getByRole('button', { name: '+ MC Question' })).toBeInTheDocument()
    })

    it('moves the editable test title into the supplied modal header target', async () => {
      const fetchMock = global.fetch as unknown as ReturnType<typeof vi.fn>
      fetchMock.mockResolvedValueOnce({
        ok: true,
        json: async () => ({
          editingPolicy: { structureLocked: false },          draft: {
            version: 1,
            content: {
              title: 'Untitled 2026-05-14 10:45:00',
              show_results: true,
              questions: summaryDetailQuestions,
            },
          },
        }),
      })
      fetchMock.mockResolvedValueOnce({
        ok: true,
        json: async () => ({
          test: {
            documents: [],
          },
        }),
      })

      const testAssessment = makeTestWithStats({
        assessment_type: 'test',
        title: 'Untitled 2026-05-14 10:45:00',
        stats: { total_students: 25, responded: 0, questions_count: 2 },
      })

      function PortalHarness() {
        const [titleTarget, setTitleTarget] = useState<HTMLDivElement | null>(null)
        return (
          <>
            <div data-testid="test-modal-title-target" ref={setTitleTarget} />
            <TestDetailPanel test={testAssessment}
              classroomId="classroom-1"
              apiBasePath="/api/teacher/tests"
              onTestUpdate={vi.fn()}
              testQuestionLayout="editor-only"
              showPreviewButton={false}
              showResultsTab={false}
              titlePortalTarget={titleTarget}
              generatedTitleLabel="Untitled Test"
            />
          </>
        )
      }

      render(<PortalHarness />, { wrapper: Wrapper })

      const editorLayout = await screen.findByTestId('test-editor-only-layout')
      const titleTarget = screen.getByTestId('test-modal-title-target')
      expect(within(titleTarget).getByRole('button', { name: 'Edit test title' })).toHaveTextContent('Untitled Test')
      expect(within(editorLayout).queryByRole('button', { name: 'Edit test title' })).not.toBeInTheDocument()
    })

    it('exposes whether a newly created Test draft is still pristine', async () => {
      const fetchMock = global.fetch as unknown as ReturnType<typeof vi.fn>
      fetchMock
        .mockResolvedValueOnce({
          ok: true,
          json: async () => ({
            editingPolicy: { structureLocked: false },
            draft: {
              version: 1,
              content: {
                title: 'Untitled 2026-05-14 10:45:00',
                show_results: false,
                questions: [],
              },
            },
          }),
        })
        .mockResolvedValueOnce({
          ok: true,
          json: async () => ({ test: { documents: [] } }),
        })
        .mockResolvedValueOnce({
          ok: true,
          json: async () => ({
            editingPolicy: { structureLocked: false },
            draft: {
              version: 2,
              content: {
                title: 'A real title',
                show_results: false,
                questions: [],
              },
            },
            test: { updated_at: '2026-05-14T10:46:00.000Z' },
          }),
        })

      let checkPristine: (() => {
        isPristine: boolean
        draftVersion: number
        testUpdatedAt: string
      }) | null = null
      render(
        <TestDetailPanel
          test={makeTestWithStats({
            title: 'Untitled 2026-05-14 10:45:00',
            show_results: false,
            stats: { total_students: 0, responded: 0, questions_count: 0 },
          })}
          classroomId="classroom-1"
          onTestUpdate={vi.fn()}
          onDraftPristineCheckReady={(check) => {
            checkPristine = check
          }}
        />,
        { wrapper: Wrapper },
      )

      await waitFor(() => {
        expect(fetchMock).toHaveBeenCalledTimes(2)
        expect(checkPristine).not.toBeNull()
        expect(checkPristine?.()).toEqual({
          isPristine: true,
          draftVersion: 1,
          testUpdatedAt: '2024-10-10T10:00:00Z',
        })
      })

      fireEvent.click(screen.getByRole('button', { name: 'Edit test title' }))
      fireEvent.change(screen.getByRole('textbox', { name: 'Test title' }), {
        target: { value: 'A real title' },
      })
      fireEvent.keyDown(screen.getByRole('textbox', { name: 'Test title' }), { key: 'Escape' })

      await waitFor(() => {
        expect(checkPristine?.()).toEqual({
          isPristine: false,
          draftVersion: 2,
          testUpdatedAt: '2026-05-14T10:46:00.000Z',
        })
      })
      expect(screen.getByRole('button', { name: 'Edit test title' })).toHaveTextContent('A real title')
    })

    it('renders tests in markdown-only mode with the markdown editor and no tabs', async () => {
      const fetchMock = global.fetch as unknown as ReturnType<typeof vi.fn>
      fetchMock.mockResolvedValueOnce({
        ok: true,
        json: async () => ({
          editingPolicy: { structureLocked: false },          draft: {
            version: 1,
            content: {
              title: 'Markdown Modal Test',
              show_results: true,
              questions: summaryDetailQuestions,
            },
          },
        }),
      })
      fetchMock.mockResolvedValueOnce({
        ok: true,
        json: async () => ({
          test: {
            documents: [],
          },
        }),
      })

      const testAssessment = makeTestWithStats({
        assessment_type: 'test',
        title: 'Markdown Modal Test',
        stats: { total_students: 25, responded: 0, questions_count: 2 },
      })

      render(
        <TestDetailPanel test={testAssessment}
          classroomId="classroom-1"
          apiBasePath="/api/teacher/tests"
          onTestUpdate={vi.fn()}
          testQuestionLayout="markdown-only"
          showPreviewButton={false}
          showResultsTab={false}
        />,
        { wrapper: Wrapper }
      )

      expect(await screen.findByTestId('test-markdown-only-layout')).toBeInTheDocument()
      const markdownEditor = screen.getByTestId('test-markdown-editor') as HTMLTextAreaElement
      expect(markdownEditor.value).toContain('Explain the runtime complexity of your solution.')
      expect(markdownEditor).toHaveProperty('readOnly', false)
      expect(screen.getByTestId('markdown-helper-status')).toHaveTextContent('Editing markdown')
      expect(screen.queryByRole('button', { name: 'Edit Markdown' })).not.toBeInTheDocument()
      expect(screen.queryByTestId('test-editor-only-layout')).not.toBeInTheDocument()
      expect(screen.queryByTestId('test-question-editor-pane')).not.toBeInTheDocument()
      expect(screen.queryByText('Questions (2)')).not.toBeInTheDocument()
      expect(screen.queryByText('Markdown')).not.toBeInTheDocument()
    })

  it('cleans up interrupted summary-detail drags and resets on double click', async () => {
      const fetchMock = global.fetch as unknown as ReturnType<typeof vi.fn>
      fetchMock.mockResolvedValueOnce({
        ok: true,
        json: async () => ({
          editingPolicy: { structureLocked: false },          draft: {
            version: 1,
            content: {
              title: 'Resizable Test',
              show_results: true,
              questions: summaryDetailQuestions,
            },
          },
        }),
      })
      fetchMock.mockResolvedValueOnce({
        ok: true,
        json: async () => ({
          test: {
            documents: [],
          },
        }),
      })

      const testAssessment = makeTestWithStats({
        assessment_type: 'test',
        title: 'Resizable Test',
        stats: { total_students: 25, responded: 0, questions_count: 2 },
      })

      render(
        <TestDetailPanel test={testAssessment}
          classroomId="classroom-1"
          apiBasePath="/api/teacher/tests"
          onTestUpdate={vi.fn()}
          testQuestionLayout="summary-detail"
          showPreviewButton={false}
          showResultsTab={false}
        />,
        { wrapper: Wrapper }
      )

      const layout = await screen.findByTestId('test-summary-detail-layout')
      const separator = screen.getByRole('separator', { name: 'Resize question and markdown panes' })
      const markdownPaneWrapper = screen.getByTestId('test-question-markdown-pane').parentElement
      const pointerListeners: {
        move?: (event: PointerEvent) => void
        up?: (event: PointerEvent) => void
        cancel?: (event: PointerEvent) => void
        blur?: (event: Event) => void
      } = {}
      const originalAddEventListener = window.addEventListener.bind(window)
      const originalRemoveEventListener = window.removeEventListener.bind(window)

      vi.spyOn(window, 'addEventListener').mockImplementation((type, listener, options) => {
        if (type === 'pointermove') {
          pointerListeners.move = listener as (event: PointerEvent) => void
        }
        if (type === 'pointerup') {
          pointerListeners.up = listener as (event: PointerEvent) => void
        }
        if (type === 'pointercancel') {
          pointerListeners.cancel = listener as (event: PointerEvent) => void
        }
        if (type === 'blur') {
          pointerListeners.blur = listener as (event: Event) => void
        }
        return originalAddEventListener(type, listener, options)
      })
      vi.spyOn(window, 'removeEventListener').mockImplementation((type, listener, options) => {
        if (type === 'pointermove' && pointerListeners.move === listener) {
          pointerListeners.move = undefined
        }
        if (type === 'pointerup' && pointerListeners.up === listener) {
          pointerListeners.up = undefined
        }
        if (type === 'pointercancel' && pointerListeners.cancel === listener) {
          pointerListeners.cancel = undefined
        }
        if (type === 'blur' && pointerListeners.blur === listener) {
          pointerListeners.blur = undefined
        }
        return originalRemoveEventListener(type, listener, options)
      })

      expect(markdownPaneWrapper).toHaveStyle({ width: '50%', flexBasis: '50%' })
      expect(separator).toHaveAttribute('tabindex', '0')
      expect(separator).toHaveAttribute('aria-valuemin', '0')
      expect(separator).toHaveAttribute('aria-valuemax', '100')
      expect(separator).toHaveAttribute('aria-valuenow', '50')

      fireEvent.keyDown(separator, { key: 'ArrowLeft' })
      await waitFor(() => {
        expect(markdownPaneWrapper).toHaveStyle({ width: '52%', flexBasis: '52%' })
      })
      fireEvent.keyDown(separator, { key: 'ArrowRight' })
      await waitFor(() => {
        expect(markdownPaneWrapper).toHaveStyle({ width: '50%', flexBasis: '50%' })
      })

      vi.spyOn(layout, 'getBoundingClientRect').mockReturnValue(new DOMRect(0, 0, 1200, 800))

      fireEvent.pointerDown(separator)
      expect(pointerListeners.move).toBeTypeOf('function')
      expect(pointerListeners.up).toBeTypeOf('function')
      expect(pointerListeners.cancel).toBeTypeOf('function')
      expect(pointerListeners.blur).toBeTypeOf('function')

      await act(async () => {
        pointerListeners.move?.({ clientX: 900 } as PointerEvent)
      })

      await waitFor(() => {
        expect(markdownPaneWrapper).toHaveStyle({ width: '30%', flexBasis: '30%' })
      })

      await act(async () => {
        pointerListeners.move?.({ clientX: 250 } as PointerEvent)
      })

      await waitFor(() => {
        expect(markdownPaneWrapper).toHaveStyle({ width: '65%', flexBasis: '65%' })
      })

      await act(async () => {
        pointerListeners.blur?.(new Event('blur'))
      })

      expect(pointerListeners.move).toBeUndefined()
      expect(pointerListeners.up).toBeUndefined()
      expect(pointerListeners.cancel).toBeUndefined()
      expect(pointerListeners.blur).toBeUndefined()

      fireEvent.doubleClick(separator)

      await waitFor(() => {
        expect(markdownPaneWrapper).toHaveStyle({ width: '50%', flexBasis: '50%' })
      })
    })

    it('applies current test markdown fields and documents to an empty test', async () => {
      const fetchMock = global.fetch as unknown as ReturnType<typeof vi.fn>
      fetchMock.mockResolvedValueOnce({
        ok: true,
        json: async () => ({
          editingPolicy: { structureLocked: false },          draft: {
            version: 1,
            content: {
              title: 'Empty Markdown Import Test',
              show_results: true,
              questions: [],
            },
          },
        }),
      })
      fetchMock.mockResolvedValueOnce({
        ok: true,
        json: async () => ({
          editingPolicy: { structureLocked: false },          draft: {
            version: 2,
            content: {},
          },
        }),
      })
      fetchMock.mockResolvedValueOnce({
        ok: true,
        json: async () => ({
          test: {
            documents: [],
          },
        }),
      })

      const testAssessment = makeTestWithStats({
        assessment_type: 'test',
        title: 'Empty Markdown Import Test',
        stats: { total_students: 25, responded: 0, questions_count: 0 },
      })

      render(
        <TestDetailPanel test={testAssessment}
          classroomId="classroom-1"
          apiBasePath="/api/teacher/tests"
          onTestUpdate={vi.fn()}
          testQuestionLayout="summary-detail"
          showPreviewButton={false}
          showResultsTab={false}
        />,
        { wrapper: Wrapper }
      )

      const markdownPane = await screen.findByTestId('test-question-markdown-pane')
      const markdownEditor = within(markdownPane).getByTestId('test-markdown-editor')

      expect(markdownEditor).toBeInTheDocument()
      expect(markdownEditor).toHaveProperty('readOnly', true)
      expect(within(markdownPane).getByRole('button', { name: 'Edit Markdown' })).toBeInTheDocument()

      fireEvent.click(within(markdownPane).getByRole('button', { name: 'Edit Markdown' }))
      fireEvent.change(markdownEditor, {
        target: {
          value: `# Test
Title: Empty Markdown Import Test
Show Results: true

## Questions
### Question 1
ID: ${markdownQuestionId1}
Type: open_response
Points: 4
Code: true
Max Chars: 1200
Prompt:
Explain the implementation.
Answer Key:
Identify the relevant tradeoffs.
Sample Solution:
Use the current Test Markdown contract.

## Documents
### Document 1
ID: 33333333-3333-4333-8333-333333333333
Source: text
Title: Reference
Content:
Current Test reference material.
`,
        },
      })

      fireEvent.click(within(markdownPane).getByRole('button', { name: 'Apply Markdown' }))

      await waitFor(() => {
        expect(fetchMock).toHaveBeenCalledTimes(3)
      })

      const patchCall = fetchMock.mock.calls[2]
      const patchBody = JSON.parse(String(patchCall?.[1]?.body))
      expect(patchCall?.[0]).toBe('/api/teacher/tests/test-1/draft')
      expect(patchCall?.[1]?.method).toBe('PATCH')
      expect(patchBody.content.question_identity_version).toBe(1)
      expect(patchBody.content.questions[0]).toMatchObject({
        id: markdownQuestionId1,
        question_type: 'open_response',
        answer_key: 'Identify the relevant tradeoffs.',
        sample_solution: 'Use the current Test Markdown contract.',
        points: 4,
        response_max_chars: 1200,
        response_monospace: true,
      })
      expect(patchBody.content.source_markdown).toContain('## Documents')
      expect(patchBody.documents).toEqual([
        expect.objectContaining({
          id: '33333333-3333-4333-8333-333333333333',
          source: 'text',
          title: 'Reference',
          content: 'Current Test reference material.',
        }),
      ])
    })

    it('emits draft summary changes immediately for structured test edits before autosave completes', async () => {
      const fetchMock = global.fetch as unknown as ReturnType<typeof vi.fn>
      const onDraftSummaryChange = vi.fn()
      fetchMock.mockResolvedValueOnce({
        ok: true,
        json: async () => ({
          editingPolicy: { structureLocked: false },          draft: {
            version: 1,
            content: {
              title: 'Two Pane Test',
              show_results: true,
              questions: summaryDetailQuestions,
            },
          },
        }),
      })
      fetchMock.mockResolvedValueOnce({
        ok: true,
        json: async () => ({
          test: {
            documents: [],
          },
        }),
      })

      const testAssessment = makeTestWithStats({
        assessment_type: 'test',
        title: 'Two Pane Test',
        stats: { total_students: 25, responded: 0, questions_count: 2 },
      })

      render(
        <TestDetailPanel test={testAssessment}
          classroomId="classroom-1"
          apiBasePath="/api/teacher/tests"
          onTestUpdate={vi.fn()}
          onDraftSummaryChange={onDraftSummaryChange}
          testQuestionLayout="summary-detail"
          showPreviewButton={false}
          showResultsTab={false}
        />,
        { wrapper: Wrapper }
      )

      const editorPane = await screen.findByTestId('test-question-editor-pane')
      await waitFor(() => {
        expect(within(editorPane).getByTestId('test-question-editor-header-summary')).toHaveTextContent('2 questions')
      })
      onDraftSummaryChange.mockClear()

      fireEvent.click(within(editorPane).getByRole('button', { name: '+ MC Question' }))

      await waitFor(() => {
        expect(onDraftSummaryChange).toHaveBeenLastCalledWith({
          title: 'Two Pane Test',
          show_results: true,
          questions_count: 3,
        })
      })

      expect(fetchMock).toHaveBeenCalledTimes(2)
    })

    it('does not force-save unsaved drafts again when callback props change before autosave fires', async () => {
      const fetchMock = global.fetch as unknown as ReturnType<typeof vi.fn>
      fetchMock.mockImplementation(async (url: string, options?: RequestInit) => {
        if (url === '/api/teacher/tests/test-race/draft' && !options) {
          return {
            ok: true,
            json: async () => ({
              editingPolicy: { structureLocked: false },              draft: {
                version: 1,
                content: {
                  title: 'Race Test',
                  show_results: false,
                  questions: [],
                },
              },
            }),
          }
        }

        if (url === '/api/teacher/tests/test-race' && !options) {
          return {
            ok: true,
            json: async () => ({
              test: {
                documents: [],
              },
            }),
          }
        }

        if (url === '/api/teacher/tests/test-race/draft' && options?.method === 'PATCH') {
          const body = JSON.parse(String(options.body ?? '{}'))
          return {
            ok: true,
            json: async () => ({
              editingPolicy: { structureLocked: false },              draft: {
                version: Number(body.version ?? 1) + 1,
                content: body.content,
              },
            }),
          }
        }

        throw new Error(`Unexpected fetch: ${url} ${options?.method || 'GET'}`)
      })

      const testAssessment = makeTestWithStats({
        id: 'test-race',
        assessment_type: 'test',
        title: 'Race Test',
        show_results: false,
        stats: { total_students: 25, responded: 0, questions_count: 0 },
      })

      const onTestUpdateInitial = vi.fn()
      const { rerender } = render(
        <TestDetailPanel test={testAssessment}
          classroomId="classroom-1"
          apiBasePath="/api/teacher/tests"
          onTestUpdate={onTestUpdateInitial}
          testQuestionLayout="summary-detail"
          showPreviewButton={false}
          showResultsTab={false}
        />,
        { wrapper: Wrapper }
      )

      const addQuestionButton = await screen.findByRole('button', { name: '+ MC Question' })
      const saveStatus = screen.getByTestId('teacher-test-authoring-save-status')
      fireEvent.click(addQuestionButton)

      await waitFor(() => {
        expect(screen.getByText('Unsaved changes')).toBeInTheDocument()
        expect(saveStatus).toHaveTextContent('Unsaved test changes')
      })

      const onTestUpdateNext = vi.fn()
      rerender(
        <TestDetailPanel test={testAssessment}
          classroomId="classroom-1"
          apiBasePath="/api/teacher/tests"
          onTestUpdate={onTestUpdateNext}
          testQuestionLayout="summary-detail"
          showPreviewButton={false}
          showResultsTab={false}
        />
      )

      await new Promise((resolve) => setTimeout(resolve, 50))

      let patchCalls = fetchMock.mock.calls.filter((call: any[]) => call[1]?.method === 'PATCH')
      expect(patchCalls).toHaveLength(0)

      await new Promise((resolve) => setTimeout(resolve, 3_200))

      await waitFor(() => {
        patchCalls = fetchMock.mock.calls.filter((call: any[]) => call[1]?.method === 'PATCH')
        expect(patchCalls).toHaveLength(1)
        expect(saveStatus).toHaveTextContent('Test saved')
      })

      const patchBody = JSON.parse(String(patchCalls[0]?.[1]?.body ?? '{}'))
      expect(String(patchCalls[0]?.[0])).toContain('/api/teacher/tests/test-race/draft')
      expect(patchBody.version).toBe(1)
      expect(patchBody.content?.questions).toHaveLength(1)
    }, 10_000)

    it('clears the prior test save announcement when the selected assessment changes', async () => {
      const fetchMock = global.fetch as unknown as ReturnType<typeof vi.fn>
      fetchMock.mockImplementation((url: string) => {
        if (url.endsWith('/draft')) {
          return Promise.resolve(jsonResponse({
            editingPolicy: { structureLocked: false },            draft: {
              version: 1,
              content: {
                title: url.includes('test-next') ? 'Next Test' : 'First Test',
                show_results: false,
                questions: [],
              },
            },
          }))
        }
        return Promise.resolve(jsonResponse({ test: { documents: [] } }))
      })

      const { rerender } = render(
        <TestDetailPanel
          test={makeTestWithStats({ id: 'test-first', title: 'First Test' })}
          classroomId="classroom-1"
          onTestUpdate={vi.fn()}
          testQuestionLayout="summary-detail"
          showPreviewButton={false}
          showResultsTab={false}
        />,
        { wrapper: Wrapper }
      )

      fireEvent.click(await screen.findByRole('button', { name: '+ MC Question' }))
      const saveStatus = screen.getByTestId('teacher-test-authoring-save-status')
      expect(saveStatus).toHaveTextContent('Unsaved test changes')

      rerender(
        <TestDetailPanel
          test={makeTestWithStats({ id: 'test-next', title: 'Next Test' })}
          classroomId="classroom-1"
          onTestUpdate={vi.fn()}
          testQuestionLayout="summary-detail"
          showPreviewButton={false}
          showResultsTab={false}
        />
      )

      await waitFor(() => {
        expect(screen.getByTestId('teacher-test-authoring-save-status')).toBeEmptyDOMElement()
      })
    })

    it('does not report saved when an older autosave finishes after a newer edit', async () => {
      const fetchMock = global.fetch as unknown as ReturnType<typeof vi.fn>
      const onSaveStatusChange = vi.fn()
      let resolveFirstPatch: ((response: Response) => void) | null = null

      fetchMock.mockImplementation((url: string, options?: RequestInit) => {
        if (url === '/api/teacher/tests/test-stale-save/draft' && !options) {
          return Promise.resolve({
            ok: true,
            json: async () => ({
              editingPolicy: { structureLocked: false },              draft: {
                version: 1,
                content: {
                  title: 'Stale Save Test',
                  show_results: false,
                  questions: [],
                },
              },
            }),
          } as Response)
        }

        if (url === '/api/teacher/tests/test-stale-save' && !options) {
          return Promise.resolve({
            ok: true,
            json: async () => ({
              test: {
                documents: [],
              },
            }),
          } as Response)
        }

        if (url === '/api/teacher/tests/test-stale-save/draft' && options?.method === 'PATCH') {
          return new Promise<Response>((resolve) => {
            resolveFirstPatch = resolve
          })
        }

        throw new Error(`Unexpected fetch: ${url} ${options?.method || 'GET'}`)
      })

      const testAssessment = makeTestWithStats({
        id: 'test-stale-save',
        assessment_type: 'test',
        title: 'Stale Save Test',
        show_results: false,
        stats: { total_students: 25, responded: 0, questions_count: 0 },
      })

      render(
        <TestDetailPanel test={testAssessment}
          classroomId="classroom-1"
          apiBasePath="/api/teacher/tests"
          onTestUpdate={vi.fn()}
          onSaveStatusChange={onSaveStatusChange}
          testQuestionLayout="summary-detail"
          showPreviewButton={false}
          showResultsTab={false}
        />,
        { wrapper: Wrapper }
      )

      const addQuestionButton = await screen.findByRole('button', { name: '+ MC Question' })
      const saveStatus = screen.getByTestId('teacher-test-authoring-save-status')
      expect(saveStatus).toHaveTextContent('')
      expect(saveStatus).toHaveAttribute('role', 'status')
      expect(saveStatus).toHaveAttribute('aria-live', 'polite')
      expect(saveStatus).toHaveAttribute('aria-atomic', 'true')
      vi.useFakeTimers()

      fireEvent.click(addQuestionButton)
      expect(screen.getByText('Unsaved changes')).toBeInTheDocument()
      expect(saveStatus).toHaveTextContent('Unsaved test changes')

      await act(async () => {
        vi.advanceTimersByTime(3_100)
      })
      expect(saveStatus).toHaveTextContent('Saving test')

      const patchCalls = fetchMock.mock.calls.filter((call: any[]) => call[1]?.method === 'PATCH')
      expect(patchCalls).toHaveLength(1)
      expect(resolveFirstPatch).toBeTruthy()

      fireEvent.click(addQuestionButton)
      expect(screen.getByText('Unsaved changes')).toBeInTheDocument()
      expect(saveStatus).toHaveTextContent('Unsaved test changes')
      onSaveStatusChange.mockClear()

      await act(async () => {
        resolveFirstPatch?.({
          ok: true,
          json: async () => ({
            editingPolicy: { structureLocked: false },            draft: {
              version: 2,
              content: {
                title: 'Stale Save Test',
                show_results: false,
                questions: [createMockTestQuestion({ id: 'saved-q1' })],
              },
            },
          }),
        } as Response)
        await Promise.resolve()
      })

      expect(onSaveStatusChange).not.toHaveBeenCalledWith('saved')
      expect(screen.getByText('Unsaved changes')).toBeInTheDocument()
      expect(saveStatus).toHaveTextContent('Unsaved test changes')
    })

    it('ignores stale save responses after selected assessment changes', async () => {
      const fetchMock = global.fetch as unknown as ReturnType<typeof vi.fn>
      const staleSave = createDeferred<Response>()
      const currentQuestion = createMockTestQuestion({
        id: 'q-current-save-scope',
        assessment_type: 'test',
        question_type: 'open_response',
        question_text: 'Current switched test question',
        options: [],
        correct_option: null,
        points: 2,
        position: 0,
      })

      fetchMock.mockImplementation((url: string, options?: RequestInit) => {
        if (url === '/api/teacher/tests/test-save-stale/draft' && options?.method === 'PATCH') {
          return staleSave.promise
        }
        if (url === '/api/teacher/tests/test-save-stale/draft' && !options) {
          return Promise.resolve(jsonResponse({
            editingPolicy: { structureLocked: false },            draft: {
              version: 1,
              content: {
                title: 'Stale Save Test',
                show_results: false,
                questions: [],
              },
            },
          }))
        }
        if (url === '/api/teacher/tests/test-save-stale' && !options) {
          return Promise.resolve(jsonResponse({ test: { documents: [] } }))
        }
        if (url === '/api/teacher/tests/test-save-current/draft' && !options) {
          return Promise.resolve(jsonResponse({
            editingPolicy: { structureLocked: false },            draft: {
              version: 1,
              content: {
                title: 'Current Save Test',
                show_results: false,
                questions: [currentQuestion],
              },
            },
          }))
        }
        if (url === '/api/teacher/tests/test-save-current' && !options) {
          return Promise.resolve(jsonResponse({ test: { documents: [] } }))
        }

        throw new Error(`Unexpected fetch: ${url} ${options?.method || 'GET'}`)
      })

      const staleTest = makeTestWithStats({
        id: 'test-save-stale',
        assessment_type: 'test',
        title: 'Stale Save Test',
        show_results: false,
        stats: { total_students: 25, responded: 0, questions_count: 0 },
      })
      const currentTest = makeTestWithStats({
        id: 'test-save-current',
        assessment_type: 'test',
        title: 'Current Save Test',
        show_results: false,
        stats: { total_students: 25, responded: 0, questions_count: 1 },
      })

      const { rerender } = render(
        <TestDetailPanel test={staleTest}
          classroomId="classroom-1"
          apiBasePath="/api/teacher/tests"
          onTestUpdate={vi.fn()}
          testQuestionLayout="summary-detail"
          showPreviewButton={false}
          showResultsTab={false}
        />,
        { wrapper: Wrapper }
      )

      const addQuestionButton = await screen.findByRole('button', { name: '+ MC Question' })
      vi.useFakeTimers()

      fireEvent.click(addQuestionButton)

      await act(async () => {
        vi.advanceTimersByTime(3_100)
      })

      expect(fetchMock.mock.calls.filter((call: any[]) => call[1]?.method === 'PATCH')).toHaveLength(1)
      vi.useRealTimers()

      rerender(
        <TestDetailPanel test={currentTest}
          classroomId="classroom-1"
          apiBasePath="/api/teacher/tests"
          onTestUpdate={vi.fn()}
          testQuestionLayout="summary-detail"
          showPreviewButton={false}
          showResultsTab={false}
        />
      )

      expect(await screen.findByLabelText('Question 1 prompt')).toHaveTextContent(
        'Current switched test question'
      )

      await act(async () => {
        staleSave.resolve(jsonResponse({
          editingPolicy: { structureLocked: false },          draft: {
            version: 2,
            content: {
              title: 'Stale Save Test',
              show_results: false,
              questions: [
                createMockTestQuestion({
                  id: 'q-stale-save-scope',
                  assessment_type: 'test',
                  question_type: 'multiple_choice',
                  question_text: 'Stale saved question',
                  position: 0,
                }),
              ],
            },
          },
        }))
        await staleSave.promise
      })

      expect(screen.getByLabelText('Question 1 prompt')).toHaveTextContent(
        'Current switched test question'
      )
      expect(screen.queryByText('Stale saved question')).not.toBeInTheDocument()
    })

    it('persists pending debounced saves after selected assessment changes', async () => {
      const fetchMock = global.fetch as unknown as ReturnType<typeof vi.fn>

      fetchMock.mockImplementation((url: string, options?: RequestInit) => {
        if (url === '/api/teacher/tests/test-pending-save/draft' && options?.method === 'PATCH') {
          const body = JSON.parse(String(options.body ?? '{}'))
          return Promise.resolve(jsonResponse({
            editingPolicy: { structureLocked: false },            draft: {
              version: Number(body.version ?? 1) + 1,
              content: body.content,
            },
          }))
        }
        if (url === '/api/teacher/tests/test-pending-save/draft' && !options) {
          return Promise.resolve(jsonResponse({
            editingPolicy: { structureLocked: false },            draft: {
              version: 1,
              content: {
                title: 'Pending Save Test',
                show_results: false,
                questions: [],
              },
            },
          }))
        }
        if (url === '/api/teacher/tests/test-pending-save' && !options) {
          return Promise.resolve(jsonResponse({ test: { documents: [] } }))
        }
        if (url === '/api/teacher/tests/test-pending-current/draft' && !options) {
          return Promise.resolve(jsonResponse({
            editingPolicy: { structureLocked: false },            draft: {
              version: 1,
              content: {
                title: 'Pending Current Test',
                show_results: false,
                questions: [],
              },
            },
          }))
        }
        if (url === '/api/teacher/tests/test-pending-current' && !options) {
          return Promise.resolve(jsonResponse({ test: { documents: [] } }))
        }

        throw new Error(`Unexpected fetch: ${url} ${options?.method || 'GET'}`)
      })

      const staleTest = makeTestWithStats({
        id: 'test-pending-save',
        assessment_type: 'test',
        title: 'Pending Save Test',
        show_results: false,
        stats: { total_students: 25, responded: 0, questions_count: 0 },
      })
      const currentTest = makeTestWithStats({
        id: 'test-pending-current',
        assessment_type: 'test',
        title: 'Pending Current Test',
        show_results: false,
        stats: { total_students: 25, responded: 0, questions_count: 0 },
      })

      const { rerender } = render(
        <TestDetailPanel test={staleTest}
          classroomId="classroom-1"
          apiBasePath="/api/teacher/tests"
          onTestUpdate={vi.fn()}
          testQuestionLayout="summary-detail"
          showPreviewButton={false}
          showResultsTab={false}
        />,
        { wrapper: Wrapper }
      )

      const addQuestionButton = await screen.findByRole('button', { name: '+ MC Question' })
      vi.useFakeTimers()

      fireEvent.click(addQuestionButton)
      expect(fetchMock.mock.calls.filter((call: any[]) => call[1]?.method === 'PATCH')).toHaveLength(0)

      rerender(
        <TestDetailPanel test={currentTest}
          classroomId="classroom-1"
          apiBasePath="/api/teacher/tests"
          onTestUpdate={vi.fn()}
          testQuestionLayout="summary-detail"
          showPreviewButton={false}
          showResultsTab={false}
        />
      )

      await act(async () => {
        await Promise.resolve()
        vi.advanceTimersByTime(3_100)
        await Promise.resolve()
      })
      vi.useRealTimers()

      const patchCalls = fetchMock.mock.calls.filter((call: any[]) => call[1]?.method === 'PATCH')
      expect(patchCalls).toHaveLength(1)
      expect(String(patchCalls[0]?.[0])).toBe('/api/teacher/tests/test-pending-save/draft')
      const patchBody = JSON.parse(String(patchCalls[0]?.[1]?.body ?? '{}'))
      expect(patchBody.content?.questions).toHaveLength(1)
    })

    it('duplicates a test question immediately below the source in summary-detail mode', async () => {
      const fetchMock = global.fetch as unknown as ReturnType<typeof vi.fn>
      fetchMock.mockResolvedValueOnce({
        ok: true,
        json: async () => ({
          editingPolicy: { structureLocked: false },          draft: {
            version: 1,
            content: {
              title: 'Duplicate Test',
              show_results: true,
              questions: summaryDetailQuestions,
            },
          },
        }),
      })
      fetchMock.mockResolvedValueOnce({
        ok: true,
        json: async () => ({
          test: {
            documents: [],
          },
        }),
      })

      const testAssessment = makeTestWithStats({
        assessment_type: 'test',
        title: 'Duplicate Test',
        stats: { total_students: 25, responded: 0, questions_count: 2 },
      })

      render(
        <TestDetailPanel test={testAssessment}
          classroomId="classroom-1"
          apiBasePath="/api/teacher/tests"
          onTestUpdate={vi.fn()}
          testQuestionLayout="summary-detail"
          showPreviewButton={false}
          showResultsTab={false}
        />,
        { wrapper: Wrapper }
      )

      const editorPane = await screen.findByTestId('test-question-editor-pane')
      fireEvent.click(within(editorPane).getByRole('button', { name: 'Duplicate question 1' }))

      await waitFor(() => {
        expect(within(editorPane).getByTestId('test-question-editor-header-summary')).toHaveTextContent('3 questions')
        expect(within(editorPane).getByTestId('test-question-editor-header-summary')).toHaveTextContent('15 pts')
        expect(within(editorPane).getByRole('button', { name: 'Collapse question 1' })).toBeInTheDocument()
        expect(within(editorPane).getByRole('button', { name: 'Collapse question 2' })).toBeInTheDocument()
        expect(within(editorPane).getByRole('button', { name: 'Expand question 3' })).toBeInTheDocument()
        expect(within(editorPane).getByLabelText('Question 2 points')).toHaveValue(6)
        expect(within(editorPane).getByLabelText('Question 2 code response')).toBeChecked()
        expect(within(editorPane).getByLabelText('Question 1 prompt')).toHaveTextContent(
          'Explain the runtime complexity of your solution.'
        )
        expect(within(editorPane).getByLabelText('Question 2 prompt')).toHaveTextContent(
          'Explain the runtime complexity of your solution.'
        )
        expect(within(editorPane).getByTestId('question-sq2-collapsed-summary')).toHaveTextContent(
          'Which traversal visits the root node first?'
        )
      })
    })

    it('remembers the last selected question type in the add split button', async () => {
      const fetchMock = global.fetch as unknown as ReturnType<typeof vi.fn>
      fetchMock.mockResolvedValueOnce({
        ok: true,
        json: async () => ({
          editingPolicy: { structureLocked: false },          draft: {
            version: 1,
            content: {
              title: 'Split Button Test',
              show_results: true,
              questions: summaryDetailQuestions,
            },
          },
        }),
      })
      fetchMock.mockResolvedValueOnce({
        ok: true,
        json: async () => ({
          test: {
            documents: [],
          },
        }),
      })

      const testAssessment = makeTestWithStats({
        assessment_type: 'test',
        title: 'Split Button Test',
        stats: { total_students: 25, responded: 0, questions_count: 2 },
      })

      render(
        <TestDetailPanel test={testAssessment}
          classroomId="classroom-1"
          apiBasePath="/api/teacher/tests"
          onTestUpdate={vi.fn()}
          testQuestionLayout="summary-detail"
          showPreviewButton={false}
          showResultsTab={false}
        />,
        { wrapper: Wrapper }
      )

      const editorPane = await screen.findByTestId('test-question-editor-pane')
      expect(within(editorPane).getByRole('button', { name: '+ MC Question' })).toBeInTheDocument()

      fireEvent.click(within(editorPane).getByRole('button', { name: 'Choose question type' }))
      fireEvent.click(screen.getByRole('menuitem', { name: 'Open' }))

      await waitFor(() => {
        expect(within(editorPane).getByTestId('test-question-editor-header-summary')).toHaveTextContent('3 questions')
        expect(within(editorPane).getByRole('button', { name: '+ Open Question' })).toBeInTheDocument()
      })

      fireEvent.click(within(editorPane).getByRole('button', { name: '+ Open Question' }))

      await waitFor(() => {
        expect(within(editorPane).getByTestId('test-question-editor-header-summary')).toHaveTextContent('4 questions')
        expect(within(editorPane).getByRole('button', { name: '+ Open Question' })).toBeInTheDocument()
      })
    })

    it('updates the markdown mirror immediately after structured edits in summary-detail mode', async () => {
      holdAutosaveDebounce()
      const fetchMock = global.fetch as unknown as ReturnType<typeof vi.fn>
      fetchMock.mockResolvedValueOnce({
        ok: true,
        json: async () => ({
          editingPolicy: { structureLocked: false },          draft: {
            version: 1,
            content: {
              title: 'Mirror Test',
              show_results: true,
              questions: summaryDetailQuestions,
            },
          },
        }),
      })
      fetchMock.mockResolvedValueOnce({
        ok: true,
        json: async () => ({
          test: {
            documents: [],
          },
        }),
      })

      const testAssessment = makeTestWithStats({
        assessment_type: 'test',
        title: 'Mirror Test',
        stats: { total_students: 25, responded: 0, questions_count: 2 },
      })

      render(
        <TestDetailPanel test={testAssessment}
          classroomId="classroom-1"
          apiBasePath="/api/teacher/tests"
          onTestUpdate={vi.fn()}
          testQuestionLayout="summary-detail"
          showPreviewButton={false}
          showResultsTab={false}
        />,
        { wrapper: Wrapper }
      )

      const editorPane = await screen.findByTestId('test-question-editor-pane')
      const markdownPane = screen.getByTestId('test-question-markdown-pane')
      const user = userEvent.setup()
      const promptField = within(editorPane).getByLabelText('Question 1 prompt')

      promptField.focus()
      await user.keyboard('{Control>}a{/Control}')
      await user.paste('Explain the amortized runtime complexity of your solution.')
      fireEvent.blur(promptField)

      expect(
        (within(markdownPane).getByTestId('test-markdown-editor') as HTMLTextAreaElement).value
      ).toContain('Explain the amortized runtime complexity of your solution.')

      const patchCalls = fetchMock.mock.calls.filter((call: any[]) => call[1]?.method === 'PATCH')
      expect(patchCalls).toHaveLength(0)
    })

    it('locks the left pane while markdown edits are pending in summary-detail mode', async () => {
      const onPendingMarkdownImportChange = vi.fn()
      const fetchMock = global.fetch as unknown as ReturnType<typeof vi.fn>
      fetchMock.mockResolvedValueOnce({
        ok: true,
        json: async () => ({
          editingPolicy: { structureLocked: false },          draft: {
            version: 1,
            content: {
              title: 'Pending Markdown Test',
              show_results: true,
              questions: summaryDetailQuestions,
            },
          },
        }),
      })
      fetchMock.mockResolvedValueOnce({
        ok: true,
        json: async () => ({
          test: {
            documents: [],
          },
        }),
      })

      const testAssessment = makeTestWithStats({
        assessment_type: 'test',
        title: 'Pending Markdown Test',
        stats: { total_students: 25, responded: 0, questions_count: 2 },
      })

      render(
        <TestDetailPanel test={testAssessment}
          classroomId="classroom-1"
          apiBasePath="/api/teacher/tests"
          onTestUpdate={vi.fn()}
          onPendingMarkdownImportChange={onPendingMarkdownImportChange}
          testQuestionLayout="summary-detail"
          showPreviewButton={false}
          showResultsTab={false}
        />,
        { wrapper: Wrapper }
      )

      const editorPane = await screen.findByTestId('test-question-editor-pane')
      const markdownPane = screen.getByTestId('test-question-markdown-pane')
      const markdownEditor = within(markdownPane).getByTestId('test-markdown-editor')

      fireEvent.click(within(markdownPane).getByRole('button', { name: 'Edit Markdown' }))
      expect(markdownEditor).toHaveProperty('readOnly', false)

      fireEvent.change(markdownEditor, {
        target: { value: '# Test\nTitle: Pending Markdown Test\nShow Results: true\n' },
      })

      await waitFor(() => {
        expect(within(markdownPane).getByTestId('markdown-helper-status')).toHaveTextContent(
          'Markdown edits not applied'
        )
        expect(within(markdownPane).getByRole('button', { name: 'Apply Markdown' })).toBeInTheDocument()
        expect(within(markdownPane).getByRole('button', { name: 'Undo markdown edits' })).toBeInTheDocument()
        expect(screen.getByTestId('markdown-pending-lock')).toBeInTheDocument()
        expect(within(editorPane).getByRole('button', { name: '+ MC Question' })).toBeDisabled()
        expect(onPendingMarkdownImportChange).toHaveBeenLastCalledWith(true)
      })
    })

    it('applies markdown to the left pane before the save request resolves', async () => {
      const fetchMock = global.fetch as unknown as ReturnType<typeof vi.fn>
      let resolvePatch: ((value: { ok: boolean; json: () => Promise<any> }) => void) | null = null
      const patchPromise = new Promise<{ ok: boolean; json: () => Promise<any> }>((resolve) => {
        resolvePatch = resolve
      })

      fetchMock
        .mockResolvedValueOnce({
          ok: true,
          json: async () => ({
            editingPolicy: { structureLocked: false },            draft: {
              version: 1,
              content: {
                title: 'Apply Timing Test',
                show_results: true,
                questions: summaryDetailQuestions,
              },
            },
          }),
        })
        .mockResolvedValueOnce({
          ok: true,
          json: async () => ({
            test: {
              documents: [],
            },
          }),
        })
        .mockImplementationOnce(() => patchPromise as unknown as Promise<Response>)

      const testAssessment = makeTestWithStats({
        assessment_type: 'test',
        title: 'Apply Timing Test',
        stats: { total_students: 25, responded: 0, questions_count: 2 },
      })

      render(
        <TestDetailPanel test={testAssessment}
          classroomId="classroom-1"
          apiBasePath="/api/teacher/tests"
          onTestUpdate={vi.fn()}
          testQuestionLayout="summary-detail"
          showPreviewButton={false}
          showResultsTab={false}
        />,
        { wrapper: Wrapper }
      )

      const editorPane = await screen.findByTestId('test-question-editor-pane')
      const markdownPane = screen.getByTestId('test-question-markdown-pane')

      fireEvent.click(within(markdownPane).getByRole('button', { name: 'Edit Markdown' }))
      fireEvent.change(within(markdownPane).getByTestId('test-markdown-editor'), {
        target: {
          value: `# Test
Title: Apply Timing Test Updated
Show Results: true

## Questions
### Question 1
ID: ${markdownQuestionId1}
Type: multiple_choice
Points: 1
Prompt:
Updated prompt before save returns?
Options:
- A
- B
Correct Option: 2

## Documents
_None_
`,
        },
      })
      fireEvent.click(within(markdownPane).getByRole('button', { name: 'Apply Markdown' }))

      await waitFor(() => {
        expect(within(editorPane).getByLabelText('Question 1 prompt')).toHaveTextContent(
          'Updated prompt before save returns?'
        )
        expect(within(markdownPane).getByTestId('markdown-helper-status')).toHaveTextContent('Applying markdown...')
      })

      resolvePatch?.({
        ok: true,
        json: async () => ({
          editingPolicy: { structureLocked: false },          draft: {
            version: 2,
            content: {
              title: 'Apply Timing Test Updated',
              show_results: true,
              questions: [
                {
                  id: markdownQuestionId1,
                  question_type: 'multiple_choice',
                  question_text: 'Updated prompt before save returns?',
                  options: ['A', 'B'],
                  correct_option: 1,
                  answer_key: null,
                  sample_solution: null,
                  points: 1,
                  response_max_chars: 5000,
                  response_monospace: false,
                },
              ],
            },
          },
        }),
      })

      await waitFor(() => {
        expect(within(markdownPane).getByText('Markdown applied')).toBeInTheDocument()
      })
    })

    it('saves draft and opens student preview route for tests', async () => {
      const fetchMock = global.fetch as unknown as ReturnType<typeof vi.fn>
      fetchMock
        .mockResolvedValueOnce({
          ok: true,
          json: async () => ({
            editingPolicy: { structureLocked: false },            draft: {
              version: 1,
              content: {
                title: 'Preview Action Test',
                show_results: true,
                questions: sampleQuestions,
              },
            },
          }),
        })
        .mockResolvedValueOnce({
          ok: true,
          json: async () => ({
            test: {
              documents: [],
            },
          }),
        })
        .mockResolvedValueOnce({
          ok: true,
          json: async () => ({
            editingPolicy: { structureLocked: false },            draft: {
              version: 2,
              content: {
                title: 'Preview Action Test',
                show_results: true,
                questions: sampleQuestions,
              },
            },
          }),
        })

      const replaceSpy = vi.fn()
      const fakePreviewWindow = {
        closed: false,
        close: vi.fn(),
        focus: vi.fn(),
        moveTo: vi.fn(),
        resizeTo: vi.fn(),
        document: {
          title: '',
          body: {
            innerHTML: '',
            style: {
              margin: '',
            },
          },
        },
        location: {
          replace: replaceSpy,
        },
      } as unknown as Window
      const openSpy = vi.spyOn(window, 'open').mockImplementation(() => fakePreviewWindow)

      const testAssessment = makeTestWithStats({
        id: 'test-preview-action-id',
        assessment_type: 'test',
        title: 'Preview Action Test',
      })

      render(
        <TestDetailPanel test={testAssessment}
          classroomId="classroom-1"
          apiBasePath="/api/teacher/tests"
          onTestUpdate={vi.fn()}
        />,
        { wrapper: Wrapper }
      )

      await waitFor(() => {
        expect(screen.getByRole('button', { name: 'Preview' })).toBeInTheDocument()
      })

      const preview = screen.getByRole('button', { name: 'Preview' })
      expect(preview).toHaveTextContent(/^$/)
      fireEvent.click(preview)

      await waitFor(() => {
        expect(openSpy).toHaveBeenCalled()
      })
      const openArgs = openSpy.mock.calls.at(0)
      expect(openArgs?.[0]).toBe('')
      expect(openArgs?.[1]).toBe('_blank')
      expect(openArgs?.[2]).toContain('popup=yes')
      expect(openArgs?.[2]).toContain('width=')
      expect(openArgs?.[2]).toContain('height=')
      await waitFor(() => expect(replaceSpy).toHaveBeenCalledWith('/classrooms/classroom-1/tests/test-preview-action-id/preview'))

      const patchCall = fetchMock.mock.calls.find(
        (call: any[]) =>
          typeof call[0] === 'string' &&
          call[0].includes('/api/teacher/tests/test-preview-action-id/draft') &&
          call[1]?.method === 'PATCH'
      )
      expect(patchCall).toBeTruthy()

      openSpy.mockRestore()
    })

    it('uses the in-app preview callback for tests when provided', async () => {
      const fetchMock = global.fetch as unknown as ReturnType<typeof vi.fn>
      fetchMock.mockImplementation((url: string, options?: RequestInit) => {
        if (url === '/api/teacher/tests/test-inline-preview-id/draft' && options?.method === 'PATCH') {
          return Promise.resolve({
            ok: true,
            json: async () => ({
              editingPolicy: { structureLocked: false },              draft: {
                version: 2,
                content: {
                  title: 'Inline Preview Test',
                  show_results: true,
                  questions: sampleQuestions,
                },
              },
            }),
          })
        }

        if (url === '/api/teacher/tests/test-inline-preview-id/draft') {
          return Promise.resolve({
            ok: true,
            json: async () => ({
              editingPolicy: { structureLocked: false },              draft: {
                version: 1,
                content: {
                  title: 'Inline Preview Test',
                  show_results: true,
                  questions: sampleQuestions,
                },
              },
            }),
          })
        }

        if (url === '/api/teacher/tests/test-inline-preview-id') {
          return Promise.resolve({
            ok: true,
            json: async () => ({
              test: {
                documents: [],
              },
            }),
          })
        }

        throw new Error(`Unexpected fetch in in-app preview test: ${url}`)
      })

      const onRequestTestPreview = vi.fn()
      const openSpy = vi.spyOn(window, 'open').mockImplementation(() => null)

      const testAssessment = makeTestWithStats({
        id: 'test-inline-preview-id',
        assessment_type: 'test',
        title: 'Inline Preview Test',
      })

      render(
        <TestDetailPanel test={testAssessment}
          classroomId="classroom-1"
          apiBasePath="/api/teacher/tests"
          onTestUpdate={vi.fn()}
          onRequestTestPreview={onRequestTestPreview}
        />,
        { wrapper: Wrapper }
      )

      await waitFor(() => {
        expect(screen.getByRole('button', { name: 'Preview' })).toBeInTheDocument()
        expect(fetchMock).toHaveBeenCalledWith('/api/teacher/tests/test-inline-preview-id/draft')
        expect(fetchMock).toHaveBeenCalledWith('/api/teacher/tests/test-inline-preview-id')
      })

      fireEvent.click(screen.getByRole('button', { name: 'Preview' }))

      await waitFor(() => {
        expect(onRequestTestPreview).toHaveBeenCalledWith({
          testId: 'test-inline-preview-id',
          title: 'Inline Preview Test',
        })
      }, { timeout: 5_000 })
      expect(openSpy).not.toHaveBeenCalled()

      const patchCall = fetchMock.mock.calls.find(
        (call: any[]) =>
          typeof call[0] === 'string' &&
          call[0].includes('/api/teacher/tests/test-inline-preview-id/draft') &&
          call[1]?.method === 'PATCH'
      )
      expect(patchCall).toBeTruthy()

      openSpy.mockRestore()
    }, 10_000)
  })

  describe('Markdown tab', () => {
    it('loads persisted markdown as a read-only mirror and undo restores it after edits', async () => {
      const fetchMock = global.fetch as unknown as ReturnType<typeof vi.fn>
      const persistedSourceMarkdown = `# Test
Title: Markdown Test
Show Results: false

<!-- teacher formatting should survive -->

## Questions
### Question 1
ID: ${markdownQuestionId1}
Type: multiple_choice
Prompt:
Favorite color?
Options:
- Red
- Blue
- Green
Correct Option: 2
`

      fetchMock
        .mockResolvedValueOnce({
          ok: true,
          json: async () => ({
            editingPolicy: { structureLocked: false },            draft: {
              version: 1,
              content: {
                title: 'Markdown Test',
                show_results: false,
                questions: sampleQuestions,
                source_format: 'markdown',
                source_markdown: persistedSourceMarkdown,
              },
            },
          }),
        })
        .mockResolvedValueOnce({
          ok: true,
          json: async () => ({
            test: {
              documents: [],
            },
          }),
        })

      const testAssessment = makeTestWithStats({
        assessment_type: 'test',
        title: 'Markdown Test',
      })

      render(
        <TestDetailPanel test={testAssessment}
          classroomId="classroom-1"
          apiBasePath="/api/teacher/tests"
          onTestUpdate={vi.fn()}
        />,
        { wrapper: Wrapper }
      )

      fireEvent.click(await screen.findByText('Markdown'))

      const textarea = await screen.findByRole('textbox')
      expect((textarea as HTMLTextAreaElement).value).toContain('Favorite color?')
      expect((textarea as HTMLTextAreaElement).value).toContain('Favorite animal?')
      expect(textarea).not.toHaveValue(persistedSourceMarkdown)
      expect(textarea).toHaveProperty('readOnly', true)
      expect(screen.getByTestId('markdown-helper-status')).toHaveTextContent('Markdown mirror')
      expect(screen.getByRole('button', { name: 'Edit Markdown' })).toBeInTheDocument()

      fireEvent.click(screen.getByRole('button', { name: 'Edit Markdown' }))
      expect(screen.getByRole('textbox')).toHaveProperty('readOnly', false)
      fireEvent.change(textarea, { target: { value: 'edited markdown' } })
      expect(screen.getByTestId('markdown-helper-status')).toHaveTextContent('Markdown edits not applied')
      fireEvent.click(screen.getByRole('button', { name: 'Undo markdown edits' }))

      await waitFor(() => {
        expect((screen.getByRole('textbox') as HTMLTextAreaElement).value).toContain('Favorite color?')
        expect((screen.getByRole('textbox') as HTMLTextAreaElement).value).toContain('Favorite animal?')
        expect(screen.getByRole('textbox')).toHaveProperty('readOnly', true)
      })
    })

    it('starts the markdown-only layout in editable mode by default', async () => {
      const fetchMock = global.fetch as unknown as ReturnType<typeof vi.fn>
      fetchMock
        .mockResolvedValueOnce({
          ok: true,
          json: async () => ({
            editingPolicy: { structureLocked: false },            draft: {
              version: 1,
              content: {
                title: 'Markdown Creation Test',
                show_results: false,
                questions: sampleQuestions,
              },
            },
          }),
        })
        .mockResolvedValueOnce({
          ok: true,
          json: async () => ({
            test: {
              documents: [],
            },
          }),
        })

      const testAssessment = makeTestWithStats({
        assessment_type: 'test',
        title: 'Markdown Creation Test',
      })

      render(
        <TestDetailPanel test={testAssessment}
          classroomId="classroom-1"
          apiBasePath="/api/teacher/tests"
          onTestUpdate={vi.fn()}
          testQuestionLayout="markdown-only"
        />,
        { wrapper: Wrapper }
      )

      const textarea = await screen.findByTestId('test-markdown-editor')
      expect(textarea).toHaveProperty('readOnly', false)
      expect(screen.getByTestId('markdown-helper-status')).toHaveTextContent('Editing markdown')
      expect(screen.queryByRole('button', { name: 'Edit Markdown' })).not.toBeInTheDocument()
    })

    it('applies valid markdown and saves through draft endpoint', async () => {
      const fetchMock = global.fetch as unknown as ReturnType<typeof vi.fn>
      const onTestUpdate = vi.fn()
      const assessmentId = 'markdown-apply-owner'
      holdAutosaveDebounce()
      const initialDraftResponse = {
        ok: true,
        json: async () => ({
          editingPolicy: { structureLocked: false },            draft: {
            version: 1,
            content: {
              title: 'Markdown Test',
              show_results: false,
              questions: sampleQuestions,
            },
          },
        }),
      }
      const detailsResponse = {
        ok: true,
        json: async () => ({
          test: {
            documents: [],
          },
        }),
      }
      const savedDraftResponse = {
        ok: true,
        json: async () => ({
          editingPolicy: { structureLocked: false },            draft: {
            version: 2,
            content: {
              title: 'Markdown Test Updated',
              show_results: true,
              questions: [
                {
                  id: markdownQuestionId1,
                  question_type: 'multiple_choice',
                  question_text: 'Updated prompt?',
                  options: ['A', 'B'],
                  correct_option: 1,
                  answer_key: null,
                  points: 1,
                  response_max_chars: 5000,
                  response_monospace: false,
                },
                {
                  id: markdownQuestionId2,
                  question_type: 'open_response',
                  question_text: 'Explain why.',
                  options: [],
                  correct_option: null,
                  answer_key: 'Any valid explanation.',
                  points: 5,
                  response_max_chars: 5000,
                  response_monospace: true,
                },
              ],
            },
          },
        }),
      }
      // Bind responses to this owner and request instead of a shared positional
      // queue; the assertions below still reject duplicate owner requests.
      fetchMock.mockImplementation(async (input: RequestInfo | URL, init?: RequestInit) => {
        const request = `${init?.method ?? 'GET'} ${String(input)}`
        if (request === `GET /api/teacher/tests/${assessmentId}/draft`) return initialDraftResponse
        if (request === `GET /api/teacher/tests/${assessmentId}`) return detailsResponse
        if (request === `PATCH /api/teacher/tests/${assessmentId}/draft`) return savedDraftResponse
        throw new Error(`Unexpected request in Markdown apply fixture: ${request}`)
      })

      const testAssessment = makeTestWithStats({
        id: assessmentId,
        assessment_type: 'test',
        title: 'Markdown Test',
      })

      render(
        <TestDetailPanel test={testAssessment}
          classroomId="classroom-1"
          apiBasePath="/api/teacher/tests"
          onTestUpdate={onTestUpdate}
        />,
        { wrapper: Wrapper }
      )

      await waitFor(() => {
        expect(screen.getByText('Markdown')).toBeInTheDocument()
      })

      // Verify the expected initial draft before editing.
      await waitFor(() => expect(screen.getByRole('textbox', { name: 'Question 1 option A' })).toHaveValue('Red'))

      fireEvent.click(screen.getByText('Markdown'))
      fireEvent.click(screen.getByRole('button', { name: 'Edit Markdown' }))
      fireEvent.change(screen.getByRole('textbox'), {
        target: {
          value: `# Test
Title: Markdown Test Updated
Show Results: true

## Questions
### Question 1
ID: ${markdownQuestionId1}
Type: multiple_choice
Points: 1
Prompt:
Updated prompt?
Options:
- A
- B
Correct Option: 2

### Question 2
ID: ${markdownQuestionId2}
Type: open_response
Points: 5
Code: true
Prompt:
Explain why.
Answer Key:
Any valid explanation.

## Documents
_None_
`,
        },
      })
      fireEvent.click(screen.getByRole('button', { name: 'Apply Markdown' }))

      await waitFor(() => {
        expect(screen.getByText('Markdown applied')).toBeInTheDocument()
      })

      const ownerCalls = fetchMock.mock.calls.filter(([input]) => (
        String(input) === `/api/teacher/tests/${assessmentId}`
        || String(input) === `/api/teacher/tests/${assessmentId}/draft`
      ))
      expect(ownerCalls.map(([input, init]) => `${init?.method ?? 'GET'} ${String(input)}`)).toEqual([
        `GET /api/teacher/tests/${assessmentId}/draft`,
        `GET /api/teacher/tests/${assessmentId}`,
        `PATCH /api/teacher/tests/${assessmentId}/draft`,
      ])
      expect(onTestUpdate).toHaveBeenCalledTimes(1)

      const patchCall = ownerCalls.find(([, init]) => init?.method === 'PATCH')
      expect(patchCall).toBeTruthy()
      const body = JSON.parse(patchCall?.[1]?.body ?? '{}')
      expect(body.version).toBe(1)
      expect(body.content.source_format).toBe('markdown')
      expect(body.content.source_markdown).toContain('Updated prompt?')
      expect(body.content.title).toBe('Markdown Test Updated')
      expect(body.content.show_results).toBe(true)
      expect(body.content.questions).toHaveLength(2)
      expect(body.documents).toEqual([])
      expect(onTestUpdate).toHaveBeenLastCalledWith({
        title: 'Markdown Test Updated',
        show_results: true,
        questions_count: 2,
      })
    })

    it('blocks apply when markdown is invalid', async () => {
      const fetchMock = global.fetch as unknown as ReturnType<typeof vi.fn>
      fetchMock
        .mockResolvedValueOnce({
          ok: true,
          json: async () => ({
            editingPolicy: { structureLocked: false },            draft: {
              version: 1,
              content: {
                title: 'Markdown Test',
                show_results: false,
                questions: sampleQuestions,
              },
            },
          }),
        })
        .mockResolvedValueOnce({
          ok: true,
          json: async () => ({
            test: {
              documents: [],
            },
          }),
        })

      const testAssessment = makeTestWithStats({
        id: 'test-invalid-markdown',
        assessment_type: 'test',
        title: 'Markdown Test',
      })

      render(
        <TestDetailPanel test={testAssessment}
          classroomId="classroom-1"
          apiBasePath="/api/teacher/tests"
          onTestUpdate={vi.fn()}
        />,
        { wrapper: Wrapper }
      )

      await waitFor(() => {
        expect(screen.getByText('Markdown')).toBeInTheDocument()
      })

      fireEvent.click(screen.getByText('Markdown'))
      fireEvent.click(screen.getByRole('button', { name: 'Edit Markdown' }))
      fireEvent.change(screen.getByRole('textbox'), {
        target: {
          value: `# Test
Show Results: maybe

## Questions
### Question 1
Type: multiple_choice
Prompt:
`,
        },
      })
      fireEvent.click(screen.getByRole('button', { name: 'Apply Markdown' }))

      expect(screen.getByText(/Title is required/)).toBeInTheDocument()

      const patchCalls = fetchMock.mock.calls.filter(
        (call: any[]) =>
          call[0] === '/api/teacher/tests/test-invalid-markdown/draft' &&
          call[1]?.method === 'PATCH'
      )
      expect(patchCalls).toHaveLength(0)
    })

    it('does not show markdown copy or schema actions', async () => {
      const fetchMock = global.fetch as unknown as ReturnType<typeof vi.fn>
      fetchMock
        .mockResolvedValueOnce({
          ok: true,
          json: async () => ({
            editingPolicy: { structureLocked: false },            draft: {
              version: 1,
              content: {
                title: 'Markdown Test',
                show_results: false,
                questions: sampleQuestions,
              },
            },
          }),
        })
        .mockResolvedValueOnce({
          ok: true,
          json: async () => ({
            test: {
              documents: [],
            },
          }),
        })

      const testAssessment = makeTestWithStats({
        assessment_type: 'test',
        title: 'Markdown Test',
      })

      render(
        <TestDetailPanel test={testAssessment}
          classroomId="classroom-1"
          apiBasePath="/api/teacher/tests"
          onTestUpdate={vi.fn()}
        />,
        { wrapper: Wrapper }
      )

      await waitFor(() => {
        expect(screen.getByText('Markdown')).toBeInTheDocument()
      })

      fireEvent.click(screen.getByText('Markdown'))

      expect(screen.queryByRole('button', { name: 'Copy' })).not.toBeInTheDocument()
      expect(screen.queryByRole('button', { name: 'Schema' })).not.toBeInTheDocument()
    })
  })

  describe('Questions tab', () => {
    it('shows test title that is click-to-edit', async () => {
      mockFetchForTest(sampleQuestions)
      const testAssessment = makeTestWithStats({ title: 'My Cool Test' })

      render(<TestDetailPanel test={testAssessment} classroomId="classroom-1" onTestUpdate={vi.fn()} />, { wrapper: Wrapper })

      await waitFor(() => {
        expect(screen.getByText('My Cool Test')).toBeInTheDocument()
      })

      // Click to enter edit mode
      fireEvent.click(screen.getByText('My Cool Test'))
      expect(screen.getByDisplayValue('My Cool Test')).toBeInTheDocument()
    })

    it('does not show activation warning label when no questions', async () => {
      mockFetchForTest([])
      const testAssessment = makeTestWithStats()

      render(<TestDetailPanel test={testAssessment} classroomId="classroom-1" onTestUpdate={vi.fn()} />, { wrapper: Wrapper })

      await waitFor(() => {
        expect(screen.queryByText('Test must have at least 1 question')).not.toBeInTheDocument()
      })
    })

    it('in tests authoring, question type is fixed and open-response char limit is hidden', async () => {
      const testQuestion = createMockTestQuestion({
        id: 'test-q1',
        question_type: 'open_response',
        question_text: 'Explain your reasoning',
        options: [],
        points: 5,
        response_max_chars: 5000,
        answer_key: null,
      })
      mockFetchForTest([testQuestion])
      const testAssessment = makeTestWithStats({
        assessment_type: 'test',
        title: 'Mixed Format Test',
      })

      render(
        <TestDetailPanel test={testAssessment}
          classroomId="classroom-1"
          apiBasePath="/api/teacher/tests"
          onTestUpdate={vi.fn()}
        />,
        { wrapper: Wrapper }
      )

      await waitFor(() => {
        expect(screen.getByText('Questions (1)')).toBeInTheDocument()
      })
      fireEvent.click(screen.getByText('Questions (1)'))

      await waitFor(() => {
        expect(screen.getByLabelText('Question 1 prompt')).toHaveTextContent('Explain your reasoning')
      })

      const promptField = screen.getByLabelText('Question 1 prompt')
      expect(promptField.tagName).toBe('DIV')
      expect(promptField).toHaveAttribute('contenteditable', 'true')

      expect(screen.queryByRole('combobox')).not.toBeInTheDocument()
      expect(screen.queryByPlaceholderText('Character limit')).not.toBeInTheDocument()
      expect(screen.getByLabelText('Code')).toBeInTheDocument()
      expect(screen.getByText('Points')).toBeInTheDocument()
      const gridContainer = promptField.closest('.simple-editor-wrapper')?.parentElement?.parentElement
      expect(gridContainer?.className).toContain('md:grid-cols-[16px_24px_minmax(0,1fr)_112px]')
      expect(screen.getByRole('button', { name: 'Add Grading Notes' })).toBeInTheDocument()
      expect(screen.queryByPlaceholderText('Enter an optional answer key for AI-assisted grading...')).not.toBeInTheDocument()
      expect(screen.queryByText('Open response')).not.toBeInTheDocument()
      expect(screen.queryByText('Multiple choice')).not.toBeInTheDocument()
    })

    it('keeps answer key collapsed by default and expands on click', async () => {
      const testQuestion = createMockTestQuestion({
        id: 'test-q-open',
        question_type: 'open_response',
        question_text: 'Explain photosynthesis.',
        options: [],
        points: 5,
        response_max_chars: 5000,
        answer_key: null,
      })
      mockFetchForTest([testQuestion])
      const testAssessment = makeTestWithStats({
        assessment_type: 'test',
        title: 'Open Response Test',
      })

      render(
        <TestDetailPanel test={testAssessment}
          classroomId="classroom-1"
          apiBasePath="/api/teacher/tests"
          onTestUpdate={vi.fn()}
        />,
        { wrapper: Wrapper }
      )

      await waitFor(() => {
        expect(screen.getByText('Questions (1)')).toBeInTheDocument()
      })
      fireEvent.click(screen.getByText('Questions (1)'))

      await waitFor(() => {
        expect(screen.getByRole('button', { name: 'Add Grading Notes' })).toBeInTheDocument()
      })
      expect(screen.queryByPlaceholderText('Enter an optional answer key for AI-assisted grading...')).not.toBeInTheDocument()

      fireEvent.click(screen.getByRole('button', { name: 'Add Grading Notes' }))
      expect(screen.getByPlaceholderText('Enter an optional answer key for AI-assisted grading...')).toBeInTheDocument()
    })

    it('sends answer_key when saving an open-response question', async () => {
      const fetchMock = global.fetch as unknown as ReturnType<typeof vi.fn>
      fetchMock
        .mockResolvedValueOnce({
          ok: true,
          json: async () => ({
            editingPolicy: { structureLocked: false },
            questions: [
              createMockTestQuestion({
                id: 'test-q-save',
                question_type: 'open_response',
                question_text: 'Explain inertia.',
                options: [],
                points: 5,
                response_max_chars: 5000,
                answer_key: null,
              }),
            ],
          }),
        })
        .mockResolvedValueOnce({
          ok: true,
          json: async () => ({ question: { id: 'test-q-save' } }),
        })
        .mockResolvedValueOnce({
          ok: true,
          json: async () => ({
            questions: [
              createMockTestQuestion({
                id: 'test-q-save',
                question_type: 'open_response',
                question_text: 'Explain inertia.',
                options: [],
                points: 5,
                response_max_chars: 5000,
                answer_key: 'Objects resist changes in motion.',
              }),
            ],
          }),
        })

      const testAssessment = makeTestWithStats({
        assessment_type: 'test',
        title: 'Save Answer Key Test',
      })

      render(
        <TestDetailPanel test={testAssessment}
          classroomId="classroom-1"
          apiBasePath="/api/teacher/tests"
          onTestUpdate={vi.fn()}
        />,
        { wrapper: Wrapper }
      )

      await waitFor(() => {
        expect(screen.getByText('Questions (1)')).toBeInTheDocument()
      })
      fireEvent.click(screen.getByText('Questions (1)'))

      await waitFor(() => {
        expect(screen.getByLabelText('Question 1 prompt')).toHaveTextContent('Explain inertia.')
      })

      fireEvent.click(screen.getByRole('button', { name: 'Add Grading Notes' }))
      const answerKeyField = screen.getByPlaceholderText('Enter an optional answer key for AI-assisted grading...')
      fireEvent.change(
        answerKeyField,
        { target: { value: 'Objects resist changes in motion.' } }
      )
      fireEvent.blur(answerKeyField)
      await new Promise((resolve) => setTimeout(resolve, 3_200))

      const patchCall = [...fetchMock.mock.calls]
        .reverse()
        .find(
          (call: any[]) =>
            call[1]?.method === 'PATCH' &&
            typeof call[0] === 'string' &&
            call[0].includes('/draft')
        )
      expect(patchCall).toBeTruthy()
      const patchBody = JSON.parse(patchCall?.[1]?.body ?? '{}')
      const answerKeyFromContent = patchBody?.content?.questions?.[0]?.answer_key
      const answerKeyFromPatch = Array.isArray(patchBody?.patch)
        ? patchBody.patch.find((op: any) => String(op?.path || '').includes('answer_key'))?.value
        : undefined
      expect(answerKeyFromContent ?? answerKeyFromPatch).toBe('Objects resist changes in motion.')
    })

    it('creates new test questions with empty question_text so placeholder text remains a placeholder', async () => {
      const fetchMock = global.fetch as unknown as ReturnType<typeof vi.fn>
      fetchMock
        .mockResolvedValueOnce({
          ok: true,
          json: async () => ({
            editingPolicy: { structureLocked: false },            draft: {
              version: 1,
              content: {
                title: 'Draft Test',
                show_results: true,
                questions: [],
              },
            },
          }),
        })
        .mockResolvedValueOnce({
          ok: true,
          json: async () => ({}),
        })

      const testAssessment = makeTestWithStats({
        assessment_type: 'test',
        title: 'Draft Test',
      })

      render(
        <TestDetailPanel test={testAssessment}
          classroomId="classroom-1"
          apiBasePath="/api/teacher/tests"
          onTestUpdate={vi.fn()}
        />,
        { wrapper: Wrapper }
      )

      await waitFor(() => {
        expect(screen.getByText('Questions (0)')).toBeInTheDocument()
      })
      fireEvent.click(screen.getByText('Questions (0)'))

      await waitFor(() => {
        expect(screen.getByText('+ MC Question')).toBeInTheDocument()
      })

      fireEvent.click(screen.getByText('+ MC Question'))

      await waitFor(() => {
        expect(screen.getByText('Questions (1)')).toBeInTheDocument()
      })

      const promptField = screen.getByLabelText('Question 1 prompt')
      expect(promptField).toHaveTextContent('')
      expect(screen.getByText('Unsaved changes')).toBeInTheDocument()

      expect(fetchMock.mock.calls.some((call: any[]) => call[1]?.method === 'POST')).toBe(false)
    })

    it('adds a link document and sends documents payload to tests PATCH endpoint', async () => {
      const fetchMock = global.fetch as unknown as ReturnType<typeof vi.fn>
      fetchMock.mockImplementation(async (url: string, options?: RequestInit) => {
        if (url.includes('/draft')) {
          return {
            ok: true,
            json: async () => ({
              editingPolicy: { structureLocked: false },              draft: {
                version: 1,
                content: {
                  title: 'Doc Save Test',
                  show_results: true,
                  questions: sampleQuestions,
                },
              },
            }),
          }
        }

        if (url === '/api/teacher/tests/test-1' && (!options?.method || options.method === 'GET')) {
          return {
            ok: true,
            json: async () => ({
              test: { documents: [] },
            }),
          }
        }

        if (url === '/api/teacher/tests/test-1' && options?.method === 'PATCH') {
          const body = JSON.parse(String(options.body))
          return {
            ok: true,
            json: async () => ({
              test: {
                documents: body.documents,
              },
            }),
          }
        }

        if (url.match(/\/api\/teacher\/tests\/test-1\/documents\/.+\/sync$/) && options?.method === 'POST') {
          return {
            ok: true,
            json: async () => ({
              test: {
                documents: [
                  {
                    id: JSON.parse(String(fetchMock.mock.calls.find((call: any[]) => call[1]?.method === 'PATCH')?.[1]?.body)).documents[0].id,
                    title: 'Java API',
                    url: 'https://docs.oracle.com',
                    source: 'link',
                    snapshot_path: 'link-docs/teacher-1/test-1/doc-1/snapshot',
                    snapshot_content_type: 'text/html',
                    synced_at: '2026-04-02T12:00:00.000Z',
                  },
                ],
              },
            }),
          }
        }

        throw new Error(`Unexpected fetch call: ${url}`)
      })

      const testAssessment = makeTestWithStats({
        assessment_type: 'test',
        title: 'Doc Save Test',
      })

      render(
        <TestDetailPanel test={testAssessment}
          classroomId="classroom-1"
          apiBasePath="/api/teacher/tests"
          onTestUpdate={vi.fn()}
        />,
        { wrapper: Wrapper }
      )

      await waitFor(() => {
        expect(screen.getByRole('tab', { name: /Documents/ })).toBeInTheDocument()
      })

      fireEvent.click(screen.getByRole('tab', { name: /Documents/ }))
      fireEvent.click(screen.getByRole('button', { name: 'Add Document' }))
      expect(screen.getByRole('heading', { name: 'Add Document' })).toBeInTheDocument()
      fireEvent.change(screen.getByPlaceholderText('Title'), {
        target: { value: 'Java API' },
      })
      fireEvent.change(screen.getByPlaceholderText('https://...'), {
        target: { value: 'https://docs.oracle.com' },
      })
      fireEvent.click(screen.getByRole('button', { name: 'Add link document' }))

      await waitFor(() => {
        const patchCall = fetchMock.mock.calls.find((call: any[]) => call[1]?.method === 'PATCH')
        expect(patchCall).toBeTruthy()
        const body = JSON.parse(patchCall![1].body)
        expect(body.documents).toEqual([
          {
            id: expect.any(String),
            title: 'Java API',
            url: 'https://docs.oracle.com',
            source: 'link',
          },
        ])
      })

      await waitFor(() => {
        expect(screen.getByText('Java API')).toBeInTheDocument()
      })

      await waitFor(() => {
        expect(
          fetchMock.mock.calls.some(
            (call: any[]) => String(call[0]).includes('/documents/') && call[1]?.method === 'POST'
          )
        ).toBe(true)
      })
    })

    it('shows compact sync age and refreshes existing link documents', async () => {
      const fetchMock = global.fetch as unknown as ReturnType<typeof vi.fn>
      fetchMock.mockImplementation(async (url: string, options?: RequestInit) => {
        if (url.includes('/draft')) {
          return {
            ok: true,
            json: async () => ({
              editingPolicy: { structureLocked: false },              draft: {
                version: 1,
                content: {
                  title: 'Doc Refresh Test',
                  show_results: true,
                  questions: sampleQuestions,
                },
              },
            }),
          }
        }

        if (url === '/api/teacher/tests/test-1' && (!options?.method || options.method === 'GET')) {
          return {
            ok: true,
            json: async () => ({
              test: {
                documents: [
                  {
                    id: 'doc-1',
                    title: 'Java API',
                    url: 'https://docs.oracle.com',
                    source: 'link',
                    snapshot_path: 'link-docs/teacher-1/test-1/doc-1/snapshot',
                    snapshot_content_type: 'text/html',
                    synced_at: new Date(Date.now() - 4 * 60 * 1000).toISOString(),
                  },
                ],
              },
            }),
          }
        }

        if (url === '/api/teacher/tests/test-1/documents/doc-1/sync' && options?.method === 'POST') {
          return {
            ok: true,
            json: async () => ({
              test: {
                documents: [
                  {
                    id: 'doc-1',
                    title: 'Java API',
                    url: 'https://docs.oracle.com',
                    source: 'link',
                    snapshot_path: 'link-docs/teacher-1/test-1/doc-1/snapshot',
                    snapshot_content_type: 'text/html',
                    synced_at: '2026-04-02T12:00:00.000Z',
                  },
                ],
              },
            }),
          }
        }

        throw new Error(`Unexpected fetch call: ${url}`)
      })

      const testAssessment = makeTestWithStats({
        assessment_type: 'test',
        title: 'Doc Refresh Test',
      })

      render(
        <TestDetailPanel test={testAssessment}
          classroomId="classroom-1"
          apiBasePath="/api/teacher/tests"
          onTestUpdate={vi.fn()}
        />,
        { wrapper: Wrapper }
      )

      await waitFor(() => {
        expect(screen.getByRole('tab', { name: /Documents/ })).toBeInTheDocument()
      })

      fireEvent.click(screen.getByRole('tab', { name: /Documents/ }))

      await waitFor(() => {
        expect(screen.getByText('4m')).toBeInTheDocument()
      })

      expect(
        fetchMock.mock.calls.some(
          (call: any[]) => call[0] === '/api/teacher/tests/test-1/documents/doc-1/sync' && call[1]?.method === 'POST'
        )
      ).toBe(false)

      fireEvent.click(screen.getByRole('button', { name: 'Refresh Java API' }))

      await waitFor(() => {
        expect(fetchMock).toHaveBeenCalledWith(
          '/api/teacher/tests/test-1/documents/doc-1/sync',
          expect.objectContaining({ method: 'POST' })
        )
      })
    })

    it('auto-syncs stale link documents when a teacher opens the test', async () => {
      const fetchMock = global.fetch as unknown as ReturnType<typeof vi.fn>
      fetchMock.mockImplementation(async (url: string, options?: RequestInit) => {
        if (url.includes('/draft')) {
          return {
            ok: true,
            json: async () => ({
              editingPolicy: { structureLocked: false },              draft: {
                version: 1,
                content: {
                  title: 'Doc Auto Sync Test',
                  show_results: true,
                  questions: sampleQuestions,
                },
              },
            }),
          }
        }

        if (url === '/api/teacher/tests/test-1' && (!options?.method || options.method === 'GET')) {
          return {
            ok: true,
            json: async () => ({
              test: {
                documents: [
                  {
                    id: 'doc-1',
                    title: 'Java API',
                    url: 'https://docs.oracle.com',
                    source: 'link',
                    snapshot_path: 'link-docs/teacher-1/test-1/doc-1/snapshot',
                    snapshot_content_type: 'text/html',
                    synced_at: new Date(Date.now() - 25 * 60 * 60 * 1000).toISOString(),
                  },
                ],
              },
            }),
          }
        }

        if (url === '/api/teacher/tests/test-1/documents/doc-1/sync' && options?.method === 'POST') {
          return {
            ok: true,
            json: async () => ({
              test: {
                documents: [
                  {
                    id: 'doc-1',
                    title: 'Java API',
                    url: 'https://docs.oracle.com',
                    source: 'link',
                    snapshot_path: 'link-docs/teacher-1/test-1/doc-1/snapshot',
                    snapshot_content_type: 'text/html',
                    synced_at: new Date().toISOString(),
                  },
                ],
              },
            }),
          }
        }

        throw new Error(`Unexpected fetch call: ${url}`)
      })

      const testAssessment = makeTestWithStats({
        assessment_type: 'test',
        title: 'Doc Auto Sync Test',
      })

      render(
        <TestDetailPanel test={testAssessment}
          classroomId="classroom-1"
          apiBasePath="/api/teacher/tests"
          onTestUpdate={vi.fn()}
        />,
        { wrapper: Wrapper }
      )

      await waitFor(() => {
        expect(screen.getByRole('tab', { name: /Documents/ })).toBeInTheDocument()
      })

      await waitFor(() => {
        expect(fetchMock).toHaveBeenCalledWith(
          '/api/teacher/tests/test-1/documents/doc-1/sync',
          expect.objectContaining({ method: 'POST' })
        )
      })
    })

    it('adds a text document and sends text content in documents payload', async () => {
      const fetchMock = global.fetch as unknown as ReturnType<typeof vi.fn>
      fetchMock
        .mockResolvedValueOnce({
          ok: true,
          json: async () => ({
            editingPolicy: { structureLocked: false },            draft: {
              version: 1,
              content: {
                title: 'Doc Text Save Test',
                show_results: true,
                questions: sampleQuestions,
              },
            },
          }),
        })
        .mockResolvedValueOnce({
          ok: true,
          json: async () => ({
            test: { documents: [] },
          }),
        })
        .mockResolvedValueOnce({
          ok: true,
          json: async () => ({
            test: {
              documents: [
                {
                  id: 'doc-text-1',
                  title: 'Allowed formulas',
                  source: 'text',
                  content: 'distance = rate * time',
                },
              ],
            },
          }),
        })
        .mockResolvedValueOnce({
          ok: true,
          json: async () => ({
            editingPolicy: { structureLocked: false },            draft: {
              version: 2,
              content: {
                title: 'Doc Text Save Test',
                show_results: true,
                questions: sampleQuestions,
              },
            },
          }),
        })
        .mockResolvedValueOnce({
          ok: true,
          json: async () => ({
            test: {
              documents: [
                {
                  id: 'doc-text-1',
                  title: 'Allowed formulas',
                  source: 'text',
                  content: 'distance = rate * time',
                },
              ],
            },
          }),
        })

      const testAssessment = makeTestWithStats({
        assessment_type: 'test',
        title: 'Doc Text Save Test',
      })

      render(
        <TestDetailPanel test={testAssessment}
          classroomId="classroom-1"
          apiBasePath="/api/teacher/tests"
          onTestUpdate={vi.fn()}
        />,
        { wrapper: Wrapper }
      )

      await waitFor(() => {
        expect(screen.getByRole('tab', { name: 'Documents' })).toBeInTheDocument()
      })

      fireEvent.click(screen.getByRole('tab', { name: 'Documents' }))
      fireEvent.click(screen.getByRole('button', { name: 'Add Document' }))
      fireEvent.keyDown(screen.getByRole('tab', { name: 'Link' }), { key: 'ArrowLeft' })
      expect(screen.getByRole('tab', { name: 'Text' })).toHaveAttribute('aria-selected', 'true')
      expect(screen.getByRole('tabpanel', { name: 'Text' })).toBeInTheDocument()
      fireEvent.change(screen.getByPlaceholderText('Title'), {
        target: { value: 'Allowed formulas' },
      })
      fireEvent.change(screen.getByPlaceholderText('Paste text students can reference during the test...'), {
        target: { value: 'distance = rate * time' },
      })
      fireEvent.click(screen.getByRole('button', { name: 'Add text document' }))

      await waitFor(() => {
        const patchCall = fetchMock.mock.calls.find((call: any[]) => call[1]?.method === 'PATCH')
        expect(patchCall).toBeTruthy()
        const body = JSON.parse(patchCall![1].body)
        expect(body.documents).toEqual([
          {
            id: expect.any(String),
            title: 'Allowed formulas',
            source: 'text',
            content: 'distance = rate * time',
          },
        ])
      })

      await waitFor(() => {
        expect(screen.getByText('Allowed formulas')).toBeInTheDocument()
      })
    })

    it('opens the Upload tab from Add Document', async () => {
      const fetchMock = global.fetch as unknown as ReturnType<typeof vi.fn>
      fetchMock
        .mockResolvedValueOnce({
          ok: true,
          json: async () => ({
            editingPolicy: { structureLocked: false },            draft: {
              version: 1,
              content: {
                title: 'Doc Upload Modal Test',
                show_results: true,
                questions: sampleQuestions,
              },
            },
          }),
        })
        .mockResolvedValueOnce({
          ok: true,
          json: async () => ({
            test: { documents: [] },
          }),
        })

      const testAssessment = makeTestWithStats({
        assessment_type: 'test',
        title: 'Doc Upload Modal Test',
      })

      render(
        <TestDetailPanel test={testAssessment}
          classroomId="classroom-1"
          apiBasePath="/api/teacher/tests"
          onTestUpdate={vi.fn()}
        />,
        { wrapper: Wrapper }
      )

      await waitFor(() => {
        expect(screen.getByRole('tab', { name: 'Documents' })).toBeInTheDocument()
      })

      fireEvent.click(screen.getByRole('tab', { name: 'Documents' }))
      fireEvent.click(screen.getByRole('button', { name: 'Add Document' }))
      fireEvent.click(screen.getByRole('tab', { name: 'Upload' }))

      expect(screen.getByRole('heading', { name: 'Add Document' })).toBeInTheDocument()
      expect(screen.getByRole('button', { name: 'Choose file' })).toBeInTheDocument()
    })
  })

  describe('title editing', () => {
    it('saves title on Enter key', async () => {
      const fetchMock = mockFetchForTest(sampleQuestions)
      const testAssessment = makeTestWithStats({ title: 'Old Title' })

      render(<TestDetailPanel test={testAssessment} classroomId="classroom-1" onTestUpdate={vi.fn()} />, { wrapper: Wrapper })

      await waitFor(() => {
        expect(screen.getByText('Old Title')).toBeInTheDocument()
      })

      fireEvent.click(screen.getByText('Old Title'))

      const input = screen.getByDisplayValue('Old Title')
      fireEvent.change(input, { target: { value: 'New Title' } })

      // Mock the PATCH call
      fetchMock.mockResolvedValueOnce({ ok: true, json: async () => ({}) })

      fireEvent.keyDown(input, { key: 'Enter' })

      await waitFor(() => {
        const patchCall = fetchMock.mock.calls.find(
          (call: any[]) => call[1]?.method === 'PATCH'
        )
        expect(patchCall).toBeTruthy()
        expect(String(patchCall?.[0])).toContain('/draft')
        const patchBody = JSON.parse(patchCall?.[1]?.body ?? '{}')
        expect(patchBody.version).toBe(1)
        const payload = JSON.stringify(patchBody.content ?? patchBody.patch ?? {})
        expect(payload).toContain('New Title')
      })
    })

    it('saves title on Escape key', async () => {
      const fetchMock = mockFetchForTest(sampleQuestions)
      const testAssessment = makeTestWithStats({ title: 'Original' })

      render(<TestDetailPanel test={testAssessment} classroomId="classroom-1" onTestUpdate={vi.fn()} />, { wrapper: Wrapper })

      await waitFor(() => {
        expect(screen.getByText('Original')).toBeInTheDocument()
      })

      fireEvent.click(screen.getByText('Original'))
      const input = screen.getByDisplayValue('Original')
      fireEvent.change(input, { target: { value: 'Changed' } })
      fetchMock.mockResolvedValueOnce({
        ok: true,
        json: async () => ({
          draft: {
            version: 2,
            content: { title: 'Changed', show_results: false, questions: sampleQuestions },
          },
          test: { updated_at: '2026-05-14T10:46:00.000Z' },
        }),
      })
      fireEvent.keyDown(input, { key: 'Escape' })

      await waitFor(() => {
        expect(screen.getByRole('button', { name: 'Edit test title' })).toHaveTextContent('Changed')
      })
      expect(fetchMock.mock.calls.some((call: any[]) => call[1]?.method === 'PATCH')).toBe(true)
    })
  })
})
