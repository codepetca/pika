import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act, fireEvent, render as renderWithTestingLibrary, screen, waitFor, within, type RenderOptions } from '@testing-library/react'
import { flushSync } from 'react-dom'
import { createRoot } from 'react-dom/client'
import { useRef, useState, type ReactElement, type ReactNode } from 'react'
import { CreationModalShell } from '@/components/creation/CreationModalShell'
import { TooltipProvider } from '@/ui'
import { SurveySnapshotWorkspace, TeacherSurveyWorkspace } from '@/components/surveys/TeacherSurveyWorkspace'
import type { Survey, SurveyQuestion } from '@/types'

vi.mock('@/ui', async (importOriginal) => ({
  ...await importOriginal<typeof import('@/ui')>(),
  Tooltip: ({ children }: { children: ReactNode }) => children,
}))

vi.mock('@/components/editor', () => ({
  MarkdownContentEditor: ({ markdown, onMarkdownChange, readOnly, disabled, ...props }: {
    markdown: string; onMarkdownChange: (value: string) => void; readOnly?: boolean; disabled?: boolean; 'aria-label'?: string
  }) => <textarea aria-label={props['aria-label']} value={markdown} disabled={readOnly || disabled} onChange={(event) => onMarkdownChange(event.target.value)} />,
}))

function Wrapper({ children }: { children: ReactNode }) {
  return <TooltipProvider>{children}</TooltipProvider>
}

function render(ui: ReactElement, options?: RenderOptions) {
  return renderWithTestingLibrary(ui, { wrapper: Wrapper, ...options })
}

function selectQuestion(number: number) {
  fireEvent.change(screen.getByRole('spinbutton', { name: 'Question number' }), { target: { value: String(number) } })
  fireEvent.blur(screen.getByRole('spinbutton', { name: 'Question number' }))
}

function questionAction(name: string) {
  fireEvent.click(screen.getByRole('button', { name: 'Question actions', exact: true }))
  fireEvent.click(screen.getByRole('menuitem', { name, exact: true }))
}

function makeSurvey(overrides: Partial<Survey> = {}): Survey {
  return {
    id: 'survey-1',
    classroom_id: 'classroom-1',
    title: 'Game Jam Links',
    status: 'draft',
    opens_at: null,
    show_results: true,
    dynamic_responses: true,
    position: 0,
    created_by: 'teacher-1',
    created_at: '2026-01-01T00:00:00.000Z',
    updated_at: '2026-01-01T00:00:00.000Z',
    ...overrides,
  }
}

function createDeferred<T>() {
  let resolve!: (value: T) => void
  let reject!: (reason?: unknown) => void
  const promise = new Promise<T>((promiseResolve, promiseReject) => {
    resolve = promiseResolve
    reject = promiseReject
  })
  return { promise, resolve, reject }
}

function makeQuestion(overrides: Partial<SurveyQuestion> = {}): SurveyQuestion {
  return {
    id: 'question-1',
    survey_id: 'survey-1',
    question_type: 'multiple_choice',
    question_text: 'Choose a project',
    options: ['Game', 'Website'],
    response_max_chars: 500,
    position: 0,
    created_at: '2026-01-01T00:00:00.000Z',
    updated_at: '2026-01-01T00:00:00.000Z',
    ...overrides,
  }
}

function jsonResponse(body: unknown): Response {
  return { ok: true, json: async () => body } as Response
}

function createMountedRoot() {
  const host = document.createElement('div')
  document.body.appendChild(host)
  const root = createRoot(host)
  return {
    render: (node: ReactNode) => root.render(<Wrapper>{node}</Wrapper>),
    cleanup: () => {
      root.unmount()
      host.remove()
    },
  }
}

describe('TeacherSurveyWorkspace', () => {
  let fetchMock: ReturnType<typeof vi.fn>

  beforeEach(() => {
    fetchMock = vi.fn(async (url: string | URL) => {
      const href = String(url)
      if (href.endsWith('/results')) {
        return {
          ok: true,
          json: async () => ({
            results: [],
            stats: { total_students: 0, responded: 0 },
          }),
        }
      }

      return {
        ok: true,
        json: async () => ({
          survey: makeSurvey(),
          questions: [],
        }),
      }
    })
    vi.stubGlobal('fetch', fetchMock)
  })

  afterEach(() => {
    vi.unstubAllGlobals()
    vi.restoreAllMocks()
  })

  it('lets the modal shell own dismissal while loading without rendering a duplicate X', async () => {
    fetchMock.mockReturnValue(new Promise(() => {}))
    const onBack = vi.fn(), onCloseReady = vi.fn(), onCloseDisabledChange = vi.fn()
    render(<TeacherSurveyWorkspace classroomId="classroom-1" surveyId="survey-1" onBack={onBack}
      showCloseButton={false} onCloseReady={onCloseReady} onCloseDisabledChange={onCloseDisabledChange}
      onSurveyUpdated={vi.fn()} onSurveyDeleted={vi.fn()} />)
    expect(screen.queryByRole('button', { name: 'Close survey editor' })).not.toBeInTheDocument()
    expect(onCloseReady).toHaveBeenCalledWith(expect.any(Function))
    expect(onCloseDisabledChange).toHaveBeenCalledWith(false)
    await act(async () => { await onCloseReady.mock.calls.at(-1)?.[0]() })
    expect(onBack).toHaveBeenCalledOnce()
  })

  it('routes Escape from the containing shell to the changed survey confirmation', async () => {
    fetchMock.mockResolvedValue(jsonResponse({ survey: makeSurvey(), questions: [] }))
    const onBack = vi.fn()
    function Shell() {
      const closeRef = useRef<(() => Promise<void>) | null>(null)
      return <CreationModalShell isOpen onClose={() => { void closeRef.current?.() }} title="Edit survey" titleId="survey-shell-title" closeLabel="Close survey editor">
        <TeacherSurveyWorkspace classroomId="classroom-1" surveyId="survey-1" showCloseButton={false} onCloseReady={(close) => { closeRef.current = close }} onBack={onBack} onSurveyUpdated={vi.fn()} onSurveyDeleted={vi.fn()} />
      </CreationModalShell>
    }
    render(<Shell />)
    const title = await screen.findByLabelText('Survey title')
    await waitFor(() => expect(title).toHaveValue('Game Jam Links'))
    await waitFor(() => expect(title).toBeEnabled())
    fireEvent.change(title, { target: { value: 'Changed survey' } })
    fireEvent.keyDown(title, { key: 'Escape' })
    const confirmation = await screen.findByRole('dialog', { name: 'Close survey editor?' })
    fireEvent.click(within(confirmation).getByRole('button', { name: 'Keep editing' }))
    expect(title).toHaveValue('Changed survey')
    expect(onBack).not.toHaveBeenCalled()
  })

  it.each(['loading', 'failed'] as const)('allows the shell and visible close control to dismiss a %s survey', async (state) => {
    fetchMock.mockReturnValue(state === 'loading' ? new Promise(() => {}) : Promise.resolve({ ok: false, json: async () => ({ error: 'Survey unavailable' }) }))
    const onBack = vi.fn()
    const onCloseReady = vi.fn()
    render(<TeacherSurveyWorkspace classroomId="classroom-1" surveyId="survey-1" onBack={onBack} onCloseReady={onCloseReady} onSurveyUpdated={vi.fn()} onSurveyDeleted={vi.fn()} />)
    if (state === 'failed') expect(await screen.findByRole('alert')).toHaveTextContent('Survey unavailable')
    fireEvent.click(screen.getByRole('button', { name: 'Close survey editor' }))
    expect(onBack).toHaveBeenCalledTimes(1)
    await act(async () => { await onCloseReady.mock.calls.at(-1)?.[0]() })
    expect(onBack).toHaveBeenCalledTimes(2)
    expect(fetchMock).toHaveBeenCalledTimes(1)
  })

  it('ignores a detail response after the loading workspace is closed', async () => {
    const pendingDetail = createDeferred<Response>()
    fetchMock.mockReturnValue(pendingDetail.promise)
    const onSurveyUpdated = vi.fn()
    const view = render(<TeacherSurveyWorkspace classroomId="classroom-1" surveyId="survey-1" onBack={vi.fn()} onSurveyUpdated={onSurveyUpdated} onSurveyDeleted={vi.fn()} />)
    view.unmount()
    await act(async () => { pendingDetail.resolve(jsonResponse({ survey: makeSurvey(), questions: [] })); await pendingDetail.promise })
    expect(onSurveyUpdated).not.toHaveBeenCalled()
  })

  it.each(['', 'Incomplete prompt'] as const)('cancels an unwanted staged question with prompt %j without creating it', async (prompt) => {
    fetchMock.mockResolvedValue(jsonResponse({ survey: makeSurvey(), questions: [makeQuestion(), makeQuestion({ id: 'question-2', question_text: 'Original second question' })] }))
    render(<TeacherSurveyWorkspace classroomName="Health for Life" classroomId="classroom-1" surveyId="survey-1" onBack={vi.fn()} onSurveyUpdated={vi.fn()} onSurveyDeleted={vi.fn()} />)
    await screen.findByLabelText('Prompt')
    expect(screen.getByTitle('Survey · Health for Life')).toHaveTextContent('Health for Life')
    selectQuestion(2)
    await waitFor(() => expect(screen.getByLabelText('Prompt')).toHaveValue('Original second question'))
    questionAction('Add multiple-choice question')
    fireEvent.change(await screen.findByLabelText('New question'), { target: { value: prompt } })
    fireEvent.click(screen.getByRole('button', { name: 'Cancel new question' }))
    expect(await screen.findByLabelText('Prompt')).toHaveValue('Original second question')
    expect(screen.getByRole('spinbutton', { name: 'Question number' })).toHaveValue(2)
    expect(fetchMock.mock.calls.filter((call) => call[1]?.method === 'POST')).toHaveLength(0)
  })

  it('clears an incomplete first question so an empty Survey can close without a question POST', async () => {
    fetchMock.mockResolvedValue(jsonResponse({ survey: makeSurvey(), questions: [] }))
    const onBack = vi.fn()
    render(<TeacherSurveyWorkspace classroomId="classroom-1" surveyId="survey-1" onBack={onBack} onSurveyUpdated={vi.fn()} onSurveyDeleted={vi.fn()} />)
    fireEvent.change(await screen.findByLabelText('New question'), { target: { value: 'Incomplete first question' } })
    fireEvent.click(screen.getByRole('button', { name: 'Cancel new question' }))
    expect(screen.getByLabelText('New question')).toHaveValue('')
    fireEvent.click(screen.getByRole('button', { name: 'Close survey editor' }))
    await waitFor(() => expect(onBack).toHaveBeenCalledTimes(1))
    expect(fetchMock.mock.calls.filter((call) => call[1]?.method === 'POST')).toHaveLength(0)
  })

  it('confirms an incomplete new question and keeps it open when it cannot be saved', async () => {
    fetchMock.mockResolvedValue(jsonResponse({ survey: makeSurvey(), questions: [] }))
    const onBack = vi.fn()
    render(<TeacherSurveyWorkspace classroomId="classroom-1" surveyId="survey-1" onBack={onBack} onSurveyUpdated={vi.fn()} onSurveyDeleted={vi.fn()} />)
    fireEvent.change(await screen.findByLabelText('New question'), { target: { value: 'Incomplete question' } })
    fireEvent.click(screen.getByRole('button', { name: 'Close survey editor' }))
    expect(screen.getByRole('dialog', { name: 'Close survey editor?' })).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Save and close' }))
    await waitFor(() => expect(screen.getByLabelText('New question')).toHaveValue('Incomplete question'))
    expect(onBack).not.toHaveBeenCalled()
    expect(fetchMock.mock.calls.filter((call) => call[1]?.method === 'POST')).toHaveLength(0)
  })

  it('ignores stale detail responses after selected survey changes', async () => {
    const staleDetail = createDeferred<Response>()
    const currentDetail = createDeferred<Response>()

    fetchMock.mockImplementation((url: string | URL) => {
      const href = String(url)
      if (href.endsWith('/api/teacher/surveys/survey-stale')) return staleDetail.promise
      if (href.endsWith('/api/teacher/surveys/survey-current')) return currentDetail.promise
      throw new Error(`Unexpected fetch: ${href}`)
    })

    const { rerender } = render(
      <TeacherSurveyWorkspace
        classroomId="classroom-1"
        surveyId="survey-stale"
        onBack={vi.fn()}
        onSurveyUpdated={vi.fn()}
        onSurveyDeleted={vi.fn()}
      />
    )

    await waitFor(() => {
      expect(fetchMock).toHaveBeenCalledWith('/api/teacher/surveys/survey-stale')
    })

    rerender(
      <TeacherSurveyWorkspace
        classroomId="classroom-1"
        surveyId="survey-current"
        onBack={vi.fn()}
        onSurveyUpdated={vi.fn()}
        onSurveyDeleted={vi.fn()}
      />
    )

    await waitFor(() => {
      expect(fetchMock).toHaveBeenCalledWith('/api/teacher/surveys/survey-current')
    })

    await act(async () => {
      currentDetail.resolve(jsonResponse({
        survey: makeSurvey({ id: 'survey-current', title: 'Current Survey' }),
        questions: [{
          id: 'question-current',
          survey_id: 'survey-current',
          question_type: 'short_text',
          question_text: 'Current survey question',
          options: [],
          response_max_chars: 1200,
          position: 0,
          created_at: '2026-01-01T00:00:00.000Z',
          updated_at: '2026-01-01T00:00:00.000Z',
        }],
      }))
      await currentDetail.promise
    })

    expect(await screen.findByLabelText('Survey title')).toHaveValue('Current Survey')
    expect(screen.getByDisplayValue('Current survey question')).toBeInTheDocument()

    await act(async () => {
      staleDetail.resolve(jsonResponse({
        survey: makeSurvey({ id: 'survey-stale', title: 'Stale Survey' }),
        questions: [{
          id: 'question-stale',
          survey_id: 'survey-stale',
          question_type: 'short_text',
          question_text: 'Stale survey question',
          options: [],
          response_max_chars: 1200,
          position: 0,
          created_at: '2026-01-01T00:00:00.000Z',
          updated_at: '2026-01-01T00:00:00.000Z',
        }],
      }))
      await staleDetail.promise
    })

    expect(screen.getByLabelText('Survey title')).toHaveValue('Current Survey')
    expect(screen.getByDisplayValue('Current survey question')).toBeInTheDocument()
    expect(screen.queryByDisplayValue('Stale survey question')).not.toBeInTheDocument()
  })

  it('hides loaded detail immediately when selected survey changes', async () => {
    const currentDetail = createDeferred<Response>()

    fetchMock.mockImplementation((url: string | URL) => {
      const href = String(url)
      if (href.endsWith('/api/teacher/surveys/survey-stale')) {
        return Promise.resolve(jsonResponse({
          survey: makeSurvey({ id: 'survey-stale', title: 'Already Loaded Stale Survey' }),
          questions: [{
            id: 'question-stale',
            survey_id: 'survey-stale',
            question_type: 'short_text',
            question_text: 'Already loaded stale question',
            options: [],
            response_max_chars: 1200,
            position: 0,
            created_at: '2026-01-01T00:00:00.000Z',
            updated_at: '2026-01-01T00:00:00.000Z',
          }],
        }))
      }
      if (href.endsWith('/api/teacher/surveys/survey-current')) return currentDetail.promise
      throw new Error(`Unexpected fetch: ${href}`)
    })

    const mounted = createMountedRoot()
    try {
      await act(async () => {
        mounted.render(
          <TeacherSurveyWorkspace
            classroomId="classroom-1"
            surveyId="survey-stale"
            onBack={vi.fn()}
            onSurveyUpdated={vi.fn()}
            onSurveyDeleted={vi.fn()}
          />
        )
      })

      expect(await screen.findByDisplayValue('Already loaded stale question')).toBeInTheDocument()

      flushSync(() => {
        mounted.render(
          <TeacherSurveyWorkspace
            classroomId="classroom-1"
            surveyId="survey-current"
            onBack={vi.fn()}
            onSurveyUpdated={vi.fn()}
            onSurveyDeleted={vi.fn()}
          />
        )
      })

      expect(screen.queryByDisplayValue('Already loaded stale question')).not.toBeInTheDocument()

      await act(async () => {
        currentDetail.resolve(jsonResponse({
          survey: makeSurvey({ id: 'survey-current', title: 'Current Survey' }),
          questions: [{
            id: 'question-current',
            survey_id: 'survey-current',
            question_type: 'short_text',
            question_text: 'Current loaded question',
            options: [],
            response_max_chars: 1200,
            position: 0,
            created_at: '2026-01-01T00:00:00.000Z',
            updated_at: '2026-01-01T00:00:00.000Z',
          }],
        }))
        await currentDetail.promise
      })

      expect(await screen.findByDisplayValue('Current loaded question')).toBeInTheDocument()
    } finally {
      mounted.cleanup()
    }
  })

  it('honors an explicit markdown authoring mode', async () => {
    const onInitialEditModeConsumed = vi.fn()

    render(
      <TeacherSurveyWorkspace
        classroomId="classroom-1"
        surveyId="survey-1"
        initialEditMode="markdown"
        onInitialEditModeConsumed={onInitialEditModeConsumed}
        onBack={vi.fn()}
        onSurveyUpdated={vi.fn()}
        onSurveyDeleted={vi.fn()}
      />
    )

    const editor = await screen.findByLabelText('Survey markdown editor')
    const editorValue = (editor as HTMLTextAreaElement).value

    expect(editorValue).toContain('# Survey')
    expect(editorValue).toContain('Dynamic Responses: true')
    await waitFor(() => {
      expect(onInitialEditModeConsumed).toHaveBeenCalledTimes(1)
    })
  })

  it('saves title edits from the selected survey header', async () => {
    let surveyState = makeSurvey({ title: 'Untitled 2026-05-14 10:15:30' })
    fetchMock.mockImplementation(async (url: string | URL, init?: RequestInit) => {
      const href = String(url)
      if (href.endsWith('/results')) {
        return {
          ok: true,
          json: async () => ({
            results: [],
            stats: { total_students: 0, responded: 0 },
          }),
        }
      }

      if (init?.method === 'PATCH') {
        surveyState = {
          ...surveyState,
          ...JSON.parse(String(init.body || '{}')),
        }
        return {
          ok: true,
          json: async () => ({ survey: surveyState }),
        }
      }

      return {
        ok: true,
        json: async () => ({
          survey: surveyState,
          questions: [],
        }),
      }
    })

    render(
      <TeacherSurveyWorkspace
        classroomId="classroom-1"
        surveyId="survey-1"
        onBack={vi.fn()}
        onSurveyUpdated={vi.fn()}
        onSurveyDeleted={vi.fn()}
      />
    )

    await screen.findByLabelText('Survey title')

    const titleInput = screen.getByLabelText('Survey title') as HTMLInputElement
    expect(titleInput.value).toBe('Untitled Survey')

    fireEvent.change(titleInput, { target: { value: 'Planning Poll' } })
    fireEvent.blur(titleInput)

    await waitFor(() => {
      expect(fetchMock).toHaveBeenCalledWith(
        '/api/teacher/surveys/survey-1',
        expect.objectContaining({
          method: 'PATCH',
          body: JSON.stringify({ title: 'Planning Poll' }),
        }),
      )
    })
    expect(await screen.findByLabelText('Survey title')).toHaveValue('Planning Poll')
  })

  it('auto-selects the generated survey title when requested', async () => {
    fetchMock.mockResolvedValue({
      ok: true,
      json: async () => ({
        survey: makeSurvey({ title: 'Untitled 2026-05-14 10:15:30' }),
        questions: [],
      }),
    })

    render(
      <TeacherSurveyWorkspace
        classroomId="classroom-1"
        surveyId="survey-1"
        autoEditTitle
        onBack={vi.fn()}
        onSurveyUpdated={vi.fn()}
        onSurveyDeleted={vi.fn()}
      />
    )

    const titleInput = await screen.findByLabelText('Survey title') as HTMLInputElement
    await waitFor(() => expect(titleInput).toHaveFocus())
    expect(titleInput.value).toBe('Untitled Survey')
    expect(titleInput.selectionStart).toBe(0)
    expect(titleInput.selectionEnd).toBe('Untitled Survey'.length)
  })

  it('focuses the generated title after the parent consumes the initial editor intent', async () => {
    fetchMock.mockResolvedValue(jsonResponse({
      survey: makeSurvey({ title: 'Untitled 2026-05-14 10:15:30' }),
      questions: [],
    }))
    const onIntentConsumed = vi.fn()
    function CreationParent() {
      const [pendingIntent, setPendingIntent] = useState(true)
      return (
        <TeacherSurveyWorkspace
          classroomId="classroom-1"
          surveyId="survey-1"
          initialEditMode={pendingIntent ? 'edit' : undefined}
          autoEditTitle={pendingIntent}
          onInitialEditModeConsumed={() => {
            onIntentConsumed()
            setPendingIntent(false)
          }}
          onBack={vi.fn()}
          onSurveyUpdated={vi.fn()}
          onSurveyDeleted={vi.fn()}
        />
      )
    }
    render(<CreationParent />)

    const title = await screen.findByLabelText('Survey title') as HTMLInputElement
    await waitFor(() => {
      expect(onIntentConsumed).toHaveBeenCalledTimes(1)
      expect(title).toHaveValue('Untitled Survey')
      expect(title).toHaveFocus()
      expect(title.selectionStart).toBe(0)
      expect(title.selectionEnd).toBe('Untitled Survey'.length)
    })
    expect(fetchMock.mock.calls.filter((call) => call[1]?.method === 'PATCH')).toHaveLength(0)
  })

  it('preserves response length when editing a text survey question', async () => {
    fetchMock.mockImplementation(async (url: string | URL, init?: RequestInit) => {
      const href = String(url)
      if (href.endsWith('/results')) {
        return {
          ok: true,
          json: async () => ({
            results: [],
            stats: { total_students: 0, responded: 0 },
          }),
        }
      }

      if (init?.method === 'PATCH' && href.includes('/questions/question-1')) {
        const update = JSON.parse(String(init.body || '{}'))
        return {
          ok: true,
          json: async () => ({
            question: {
              id: 'question-1',
              survey_id: 'survey-1',
              question_type: update.question_type,
              question_text: update.question_text,
              options: update.options,
              response_max_chars: update.response_max_chars,
              position: 0,
              created_at: '2026-01-01T00:00:00.000Z',
              updated_at: '2026-01-01T00:00:00.000Z',
            },
          }),
        }
      }

      return {
        ok: true,
        json: async () => ({
          survey: makeSurvey(),
          questions: [
            {
              id: 'question-1',
              survey_id: 'survey-1',
              question_type: 'short_text',
              question_text: 'Share one note',
              options: [],
              response_max_chars: 1200,
              position: 0,
              created_at: '2026-01-01T00:00:00.000Z',
              updated_at: '2026-01-01T00:00:00.000Z',
            },
          ],
        }),
      }
    })

    render(
      <TeacherSurveyWorkspace
        classroomId="classroom-1"
        surveyId="survey-1"
        onBack={vi.fn()}
        onSurveyUpdated={vi.fn()}
        onSurveyDeleted={vi.fn()}
      />
    )

    expect(await screen.findByDisplayValue('Share one note')).toBeInTheDocument()
    expect(screen.getByLabelText('Response character limit')).toHaveValue(1200)
    expect(screen.queryByRole('button', { name: 'Save' })).not.toBeInTheDocument()

    fireEvent.change(screen.getByDisplayValue('Share one note'), {
      target: { value: 'Share one note today' },
    })

    await waitFor(() => {
      expect(fetchMock).toHaveBeenCalledWith(
        '/api/teacher/surveys/survey-1/questions/question-1',
        expect.objectContaining({
          method: 'PATCH',
          body: JSON.stringify({
            question_type: 'short_text',
            question_text: 'Share one note today',
            options: [],
            response_max_chars: 1200,
          }),
        }),
      )
    })
  })

  it('keeps survey results and visibility toggles out of the authoring workspace', async () => {
    render(
      <TeacherSurveyWorkspace
        classroomId="classroom-1"
        surveyId="survey-1"
        onBack={vi.fn()}
        onSurveyUpdated={vi.fn()}
        onSurveyDeleted={vi.fn()}
      />
    )

    await waitFor(() => {
      expect(screen.getByLabelText('Survey title')).toBeInTheDocument()
    })
    expect(screen.queryByLabelText('Poll visibility')).not.toBeInTheDocument()
    expect(screen.queryByLabelText('Results visibility')).not.toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Settings', exact: true })).toBeInTheDocument()
    const title = screen.getByLabelText('Survey title')
    expect(title).toHaveAttribute('placeholder', 'Title')
    expect(document.getElementById(title.getAttribute('aria-labelledby')!)).toHaveClass('sr-only')
    expect(screen.getByTestId('survey-editor-content-pane')).toContainElement(screen.getByText('Saved'))
    expect(screen.queryByRole('heading', { name: 'Results' })).not.toBeInTheDocument()
    expect(fetchMock).not.toHaveBeenCalledWith('/api/teacher/surveys/survey-1/results')
  })

  it.each(['title', 'settings'] as const)('keeps circular saving feedback visible for %s edits in Preview', async (field) => {
    const pending = createDeferred<Response>()
    const survey = makeSurvey()
    let patch: Partial<Survey> = {}
    fetchMock.mockImplementation(async (_url: string | URL, init?: RequestInit) => {
      if (init?.method === 'PATCH') {
        patch = JSON.parse(String(init.body))
        return pending.promise
      }
      return jsonResponse({ survey, questions: [makeQuestion()] })
    })
    render(<TeacherSurveyWorkspace classroomId="classroom-1" surveyId="survey-1"
      onBack={vi.fn()} onSurveyUpdated={vi.fn()} onSurveyDeleted={vi.fn()} />)
    fireEvent.click(await screen.findByRole('button', { name: 'Preview', exact: true }))
    await screen.findByText('Student preview')
    if (field === 'title') {
      const title = screen.getByLabelText('Survey title')
      fireEvent.change(title, { target: { value: 'Updated preview title' } })
      fireEvent.blur(title)
    } else {
      fireEvent.click(screen.getByRole('button', { name: 'Settings', exact: true }))
      fireEvent.click(screen.getByRole('menuitemcheckbox', { name: 'Show class results to students' }))
    }
    const pane = screen.getByTestId('survey-editor-content-pane')
    await waitFor(() => expect(within(pane).getByRole('status')).toHaveTextContent('Saving…'))
    expect(within(pane).getByRole('status').querySelector('svg')).toBeInTheDocument()
    await act(async () => { pending.resolve(jsonResponse({ survey: { ...survey, ...patch } })) })
    await waitFor(() => expect(within(pane).getByRole('status')).toHaveTextContent('Saved'))
    expect(within(pane).getByRole('status').querySelector('svg')).not.toBeInTheDocument()
  })

  it('previews the survey from the authoring workspace without saving preview responses', async () => {
    fetchMock.mockImplementation(async (url: string | URL) => {
      const href = String(url)
      if (href.endsWith('/results')) {
        return {
          ok: true,
          json: async () => ({
            results: [],
            stats: { total_students: 0, responded: 0 },
          }),
        }
      }

      return {
        ok: true,
        json: async () => ({
          survey: makeSurvey({ title: 'Exit Ticket' }),
          questions: [
            {
              id: 'question-1',
              survey_id: 'survey-1',
              question_type: 'multiple_choice',
              question_text: 'Can you attend?',
              options: ['Yes', 'No'],
              response_max_chars: 1200,
              position: 0,
              created_at: '2026-01-01T00:00:00.000Z',
              updated_at: '2026-01-01T00:00:00.000Z',
            },
          ],
        }),
      }
    })

    render(
      <TeacherSurveyWorkspace
        classroomId="classroom-1"
        surveyId="survey-1"
        onBack={vi.fn()}
        onSurveyUpdated={vi.fn()}
        onSurveyDeleted={vi.fn()}
      />
    )

    fireEvent.click(await screen.findByRole('button', { name: 'Preview' }))

    expect(await screen.findByRole('heading', { name: 'Exit Ticket' })).toBeInTheDocument()
    expect(screen.getByText('Student preview')).toBeInTheDocument()
    expect(within(screen.getByTestId('survey-editor-content-pane')).getByText('Can you attend?')).toBeInTheDocument()

    const yesOption = screen.getByRole('button', { name: 'Yes' })
    expect(yesOption).toHaveAttribute('aria-pressed', 'false')

    fireEvent.click(yesOption)

    expect(yesOption).toHaveAttribute('aria-pressed', 'true')
    expect(screen.getByRole('button', { name: 'Submit' })).toBeDisabled()
    expect(fetchMock).not.toHaveBeenCalledWith(
      '/api/teacher/surveys/survey-1',
      expect.objectContaining({ method: 'PATCH' }),
    )
  })

  it('shows one question at a time with number navigation and compact details', async () => {
    const second = makeQuestion({ id: 'question-2', question_type: 'short_text', question_text: 'Explain your choice', options: [], position: 1 })
    fetchMock.mockResolvedValue(jsonResponse({ survey: makeSurvey(), questions: [makeQuestion(), second] }))
    render(<TeacherSurveyWorkspace classroomId="classroom-1" surveyId="survey-1" onBack={vi.fn()} onSurveyUpdated={vi.fn()} onSurveyDeleted={vi.fn()} />)
    expect(await screen.findByDisplayValue('Choose a project')).toBeInTheDocument()
    expect(screen.getByRole('spinbutton', { name: 'Question number' })).toHaveValue(1)
    expect(screen.queryByRole('navigation', { name: 'Survey questions' })).not.toBeInTheDocument()
    expect(screen.queryByDisplayValue('Explain your choice')).not.toBeInTheDocument()
    selectQuestion(2)
    expect(await screen.findByDisplayValue('Explain your choice')).toBeInTheDocument()
    expect(screen.queryByDisplayValue('Choose a project')).not.toBeInTheDocument()
    // The selected editor commits before the number draft's passive-effect update.
    await waitFor(() => expect(screen.getByRole('spinbutton', { name: 'Question number' })).toHaveValue(2))
    expect(fetchMock).toHaveBeenCalledTimes(1)
  })

  it.each(['Next question', 'Add open-response question', 'Markdown', 'Preview', 'Close survey editor', 'Publish', 'Duplicate question'])(
    'waits for the pending question save before %s', async (destination) => {
      const save = createDeferred<Response>()
      const first = makeQuestion()
      const second = makeQuestion({ id: 'question-2', question_type: 'short_text', question_text: 'Explain your choice', options: [], position: 1 })
      const onBack = vi.fn()
      fetchMock.mockImplementation((_url: string | URL, init?: RequestInit) => {
        if (init?.method === 'PATCH' && String(_url).includes('/questions/')) return save.promise
        if (init?.method === 'PATCH') return Promise.resolve(jsonResponse({ survey: makeSurvey({ status: 'active' }) }))
        if (init?.method === 'POST') return Promise.resolve(jsonResponse({ question: makeQuestion({ id: 'question-copy', position: 2, question_text: 'Choose your next project' }) }))
        return Promise.resolve(jsonResponse({ survey: makeSurvey(), questions: [first, second] }))
      })
      render(<TeacherSurveyWorkspace classroomId="classroom-1" surveyId="survey-1" onBack={onBack} onSurveyUpdated={vi.fn()} onSurveyDeleted={vi.fn()} />)
      fireEvent.change(await screen.findByDisplayValue('Choose a project'), { target: { value: 'Choose your next project' } })
      if (destination === 'Add open-response question' || destination === 'Duplicate question') questionAction(destination)
      else fireEvent.click(screen.getByRole('button', { name: destination, exact: true }))
      if (destination === 'Close survey editor') {
        expect(onBack).not.toHaveBeenCalled()
        fireEvent.click(screen.getByRole('button', { name: 'Save and close' }))
      }
      await waitFor(() => expect(fetchMock).toHaveBeenCalledWith('/api/teacher/surveys/survey-1/questions/question-1', expect.objectContaining({
        method: 'PATCH', body: JSON.stringify({ question_type: 'multiple_choice', question_text: 'Choose your next project', options: ['Game', 'Website'], response_max_chars: 500 }),
      })))
      expect(screen.getByDisplayValue('Choose your next project')).toBeInTheDocument()
      expect(onBack).not.toHaveBeenCalled()
      expect(fetchMock.mock.calls.filter((call) => call[1]?.method === 'POST')).toHaveLength(0)
      await act(async () => { save.resolve(jsonResponse({ question: { ...first, question_text: 'Choose your next project' } })); await save.promise })
      if (destination === 'Next question') expect(await screen.findByDisplayValue('Explain your choice')).toBeInTheDocument()
      else if (destination === 'Add open-response question') expect(await screen.findByLabelText('New question')).toBeInTheDocument()
      else if (destination === 'Markdown') expect(await screen.findByLabelText('Survey markdown editor')).toBeInTheDocument()
      else if (destination === 'Preview') expect(await screen.findByText('Student preview')).toBeInTheDocument()
      else if (destination === 'Close survey editor') await waitFor(() => expect(onBack).toHaveBeenCalledTimes(1))
      else if (destination === 'Publish') await waitFor(() => expect(fetchMock).toHaveBeenCalledWith('/api/teacher/surveys/survey-1', expect.objectContaining({ method: 'PATCH', body: JSON.stringify({ status: 'active' }) })))
      else await waitFor(() => expect(fetchMock.mock.calls.filter((call) => call[1]?.method === 'POST')).toHaveLength(1))
      expect(fetchMock.mock.calls.filter((call) => call[1]?.method === 'PATCH' && String(call[0]).includes('/questions/'))).toHaveLength(1)
    },
  )

  it('keeps the survey open after close-save fails and retries only after confirmation', async () => {
    const first = makeQuestion()
    let attempts = 0
    const onBack = vi.fn()
    fetchMock.mockImplementation((_url: string | URL, init?: RequestInit) => {
      if (init?.method === 'PATCH') {
        attempts += 1
        return Promise.resolve(attempts === 1
          ? { ok: false, json: async () => ({ error: 'Question save failed' }) } as Response
          : jsonResponse({ question: { ...first, question_text: 'Updated question' } }))
      }
      return Promise.resolve(jsonResponse({ survey: makeSurvey(), questions: [first] }))
    })
    render(<TeacherSurveyWorkspace classroomId="classroom-1" surveyId="survey-1" onBack={onBack} onSurveyUpdated={vi.fn()} onSurveyDeleted={vi.fn()} />)
    fireEvent.change(await screen.findByDisplayValue('Choose a project'), { target: { value: 'Updated question' } })
    fireEvent.click(screen.getByRole('button', { name: 'Close survey editor' }))
    fireEvent.click(screen.getByRole('button', { name: 'Save and close' }))
    expect(await screen.findByText('Question save failed')).toBeInTheDocument()
    expect(onBack).not.toHaveBeenCalled()
    expect(screen.getByDisplayValue('Updated question')).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Close survey editor' }))
    fireEvent.click(screen.getByRole('button', { name: 'Save and close' }))
    await waitFor(() => expect(onBack).toHaveBeenCalledOnce())
    expect(attempts).toBe(2)
  })

  it('blocks navigation after a failed save and retries on the next explicit navigation', async () => {
    const failedSave = createDeferred<Response>()
    const first = makeQuestion()
    const second = makeQuestion({ id: 'question-2', question_type: 'short_text', question_text: 'Explain your choice', options: [], position: 1 })
    let attempts = 0
    fetchMock.mockImplementation((_url: string | URL, init?: RequestInit) => {
      if (init?.method === 'PATCH') return ++attempts === 1 ? failedSave.promise : Promise.resolve(jsonResponse({ question: { ...first, question_text: 'Updated project question' } }))
      return Promise.resolve(jsonResponse({ survey: makeSurvey(), questions: [first, second] }))
    })
    render(<TeacherSurveyWorkspace classroomId="classroom-1" surveyId="survey-1" onBack={vi.fn()} onSurveyUpdated={vi.fn()} onSurveyDeleted={vi.fn()} />)
    fireEvent.change(await screen.findByDisplayValue('Choose a project'), { target: { value: 'Updated project question' } })
    selectQuestion(2)
    await waitFor(() => expect(attempts).toBe(1))
    await act(async () => { failedSave.resolve({ ok: false, json: async () => ({ error: 'Question save failed' }) } as Response); await failedSave.promise })
    expect(await screen.findByText('Question save failed')).toBeInTheDocument()
    expect(screen.getByDisplayValue('Updated project question')).toBeInTheDocument()
    expect(screen.getByRole('spinbutton', { name: 'Question number' })).toHaveValue(1)
    fireEvent.click(screen.getByRole('button', { name: 'Next question' }))
    expect(await screen.findByDisplayValue('Explain your choice')).toBeInTheDocument()
    expect(attempts).toBe(2)
  })

  it.each([
    { type: 'multiple_choice', action: 'Add multiple-choice question', prompt: 'Choose a project', options: ['Game', 'Website'] },
    { type: 'short_text', action: 'Add open-response question', prompt: 'Explain your choice', options: [] },
  ] as const)('adds a $type question using the existing API', async ({ type, action, prompt, options }) => {
    const onQuestionCountChanged = vi.fn()
    fetchMock.mockImplementation(async (_url: string | URL, init?: RequestInit) => jsonResponse(init?.method === 'POST'
      ? { question: makeQuestion({ question_type: type, question_text: prompt, options: [...options] }) }
      : { survey: makeSurvey(), questions: [] }))
    render(<TeacherSurveyWorkspace classroomId="classroom-1" surveyId="survey-1" onBack={vi.fn()} onSurveyUpdated={vi.fn()} onSurveyDeleted={vi.fn()} onQuestionCountChanged={onQuestionCountChanged} />)
    await screen.findByLabelText('New question')
    questionAction(action)
    fireEvent.change(await screen.findByLabelText('New question'), { target: { value: prompt } })
    if (type === 'multiple_choice') {
      fireEvent.change(screen.getByLabelText('Option A'), { target: { value: options[0] } })
      fireEvent.change(screen.getByLabelText('Option B'), { target: { value: options[1] } })
    }
    fireEvent.click(screen.getByRole('button', { name: 'Add question', exact: true }))
    await waitFor(() => expect(fetchMock).toHaveBeenCalledWith('/api/teacher/surveys/survey-1/questions', expect.objectContaining({
      method: 'POST', body: JSON.stringify({ question_type: type, question_text: prompt, options: [...options], response_max_chars: 500 }),
    })))
    expect(await screen.findByLabelText('Prompt')).toHaveValue(prompt)
    expect(screen.queryByLabelText('New question')).not.toBeInTheDocument()
    expect(onQuestionCountChanged).toHaveBeenCalledWith('survey-1', 1)
  })

  it('keeps incomplete multiple-choice questions local until prompt and two options are valid', async () => {
    render(<TeacherSurveyWorkspace classroomId="classroom-1" surveyId="survey-1" onBack={vi.fn()} onSurveyUpdated={vi.fn()} onSurveyDeleted={vi.fn()} />)
    fireEvent.change(await screen.findByLabelText('New question'), { target: { value: 'Choose one' } })
    fireEvent.change(screen.getByLabelText('Option A'), { target: { value: 'First choice' } })
    expect(screen.getByRole('button', { name: 'Add question', exact: true })).toBeDisabled()
    fireEvent.click(screen.getByRole('button', { name: 'Add question', exact: true }))
    expect(fetchMock.mock.calls.filter((call) => call[1]?.method === 'POST')).toHaveLength(0)
    fireEvent.change(screen.getByLabelText('Option B'), { target: { value: 'Second choice' } })
    expect(screen.getByRole('button', { name: 'Add question', exact: true })).not.toBeDisabled()
  })

  it('deletes the selected question and shows a new form after deleting the last question', async () => {
    const onQuestionCountChanged = vi.fn()
    const second = makeQuestion({ id: 'question-2', question_type: 'short_text', question_text: 'Explain your choice', options: [], position: 1 })
    fetchMock.mockImplementation(async (_url: string | URL, init?: RequestInit) => jsonResponse(init?.method === 'DELETE' ? { success: true } : { survey: makeSurvey(), questions: [makeQuestion(), second] }))
    render(<TeacherSurveyWorkspace classroomId="classroom-1" surveyId="survey-1" onBack={vi.fn()} onSurveyUpdated={vi.fn()} onSurveyDeleted={vi.fn()} onQuestionCountChanged={onQuestionCountChanged} />)
    await screen.findByLabelText('Prompt')
    selectQuestion(2)
    await screen.findByDisplayValue('Explain your choice')
    questionAction('Delete question')
    expect(await screen.findByDisplayValue('Choose a project')).toBeInTheDocument()
    expect(onQuestionCountChanged).toHaveBeenLastCalledWith('survey-1', 1)
    questionAction('Delete question')
    expect(await screen.findByLabelText('New question')).toBeInTheDocument()
    expect(onQuestionCountChanged).toHaveBeenLastCalledWith('survey-1', 0)
  })

  it('disables all question mutations in a read-only workspace', async () => {
    fetchMock.mockResolvedValue(jsonResponse({ survey: makeSurvey(), questions: [makeQuestion()] }))
    render(<TeacherSurveyWorkspace classroomId="classroom-1" surveyId="survey-1" isReadOnly onBack={vi.fn()} onSurveyUpdated={vi.fn()} onSurveyDeleted={vi.fn()} />)
    expect(await screen.findByLabelText('Prompt')).toBeDisabled()
    expect(screen.getByLabelText('Option A')).toBeDisabled()
    expect(screen.getByLabelText('Survey title')).toBeDisabled()
    expect(screen.getByRole('button', { name: 'Settings', exact: true })).toBeDisabled()
    expect(screen.getByRole('button', { name: 'Question actions', exact: true })).toBeDisabled()
    expect(screen.getByRole('button', { name: 'Publish', exact: true })).toBeDisabled()
    expect(fetchMock).toHaveBeenCalledTimes(1)
  })

  it('ignores a question save completing after the selected survey changes', async () => {
    const pendingSave = createDeferred<Response>()
    const currentQuestion = makeQuestion({ id: 'question-current', survey_id: 'survey-current', question_text: 'Current survey prompt' })
    fetchMock.mockImplementation((_url: string | URL, init?: RequestInit) => {
      if (init?.method === 'PATCH') return pendingSave.promise
      return Promise.resolve(jsonResponse(String(_url).endsWith('/survey-current')
        ? { survey: makeSurvey({ id: 'survey-current', title: 'Current survey' }), questions: [currentQuestion] }
        : { survey: makeSurvey(), questions: [makeQuestion()] }))
    })
    const onBack = vi.fn()
    const onSurveyUpdated = vi.fn()
    const view = render(<TeacherSurveyWorkspace classroomId="classroom-1" surveyId="survey-1" onBack={onBack} onSurveyUpdated={onSurveyUpdated} onSurveyDeleted={vi.fn()} />)
    fireEvent.change(await screen.findByLabelText('Prompt'), { target: { value: 'Older pending edit' } })
    fireEvent.click(screen.getByRole('button', { name: 'Close survey editor' }))
    await waitFor(() => expect(fetchMock).toHaveBeenCalledWith('/api/teacher/surveys/survey-1/questions/question-1', expect.objectContaining({ method: 'PATCH' })))
    view.rerender(<TeacherSurveyWorkspace classroomId="classroom-1" surveyId="survey-current" onBack={onBack} onSurveyUpdated={onSurveyUpdated} onSurveyDeleted={vi.fn()} />)
    expect(await screen.findByLabelText('Prompt')).toHaveValue('Current survey prompt')
    await act(async () => { pendingSave.resolve(jsonResponse({ question: makeQuestion({ question_text: 'Older pending edit' }) })); await pendingSave.promise })
    expect(screen.getByLabelText('Prompt')).toHaveValue('Current survey prompt')
    expect(screen.getByLabelText('Survey title')).toHaveValue('Current survey')
    expect(onBack).not.toHaveBeenCalled()
  })

  it('persists edited and keyboard-reordered MC choices without changing their text', async () => {
    const original = makeQuestion({ options: ['Game', 'Website', 'Animation'] })
    fetchMock.mockImplementation(async (_url: string | URL, init?: RequestInit) => jsonResponse(init?.method === 'PATCH'
      ? { question: { ...original, ...JSON.parse(String(init.body)) } }
      : { survey: makeSurvey(), questions: [original] }))
    render(<TeacherSurveyWorkspace classroomId="classroom-1" surveyId="survey-1" onBack={vi.fn()} onSurveyUpdated={vi.fn()} onSurveyDeleted={vi.fn()} />)
    fireEvent.change(await screen.findByLabelText('Option A'), { target: { value: 'Collaborative game' } })
    fireEvent.keyDown(screen.getByRole('button', { name: /Reorder option A;/ }), { key: 'ArrowDown' })
    expect(screen.getByLabelText('Option A')).toHaveValue('Website')
    expect(screen.getByLabelText('Option B')).toHaveValue('Collaborative game')
    fireEvent.click(screen.getByRole('button', { name: 'Close survey editor' }))
    await waitFor(() => expect(fetchMock).toHaveBeenCalledWith('/api/teacher/surveys/survey-1/questions/question-1', expect.objectContaining({
      method: 'PATCH', body: JSON.stringify({ question_type: 'multiple_choice', question_text: 'Choose a project', options: ['Website', 'Collaborative game', 'Animation'], response_max_chars: 500 }),
    })))
  })

  it('duplicates the saved question with its type, choices and response limit', async () => {
    const original = makeQuestion({ response_max_chars: 1200 })
    const countChanged = vi.fn()
    fetchMock.mockImplementation(async (_url: string | URL, init?: RequestInit) => jsonResponse(init?.method === 'POST'
      ? { question: { ...original, ...JSON.parse(String(init.body)), id: 'question-copy', position: 1 } }
      : { survey: makeSurvey(), questions: [original] }))
    render(<TeacherSurveyWorkspace classroomId="classroom-1" surveyId="survey-1" onBack={vi.fn()} onSurveyUpdated={vi.fn()} onSurveyDeleted={vi.fn()} onQuestionCountChanged={countChanged} />)
    await screen.findByLabelText('Prompt')
    questionAction('Duplicate question')
    await waitFor(() => expect(fetchMock).toHaveBeenCalledWith('/api/teacher/surveys/survey-1/questions', expect.objectContaining({
      method: 'POST', body: expect.any(String),
    })))
    const createCall = fetchMock.mock.calls.find((call) => call[1]?.method === 'POST')!
    expect(JSON.parse(String(createCall[1].body))).toMatchObject({ question_type: 'multiple_choice', question_text: 'Choose a project', options: ['Game', 'Website'], response_max_chars: 1200 })
    expect(countChanged).toHaveBeenLastCalledWith('survey-1', 2)
  })

  it('imports a prompt image through whole-survey Markdown and preserves it in the writing draft', async () => {
    const image = '![Labeled wetland](https://example.com/wetland.png "Study diagram")'
    const initialQuestion = makeQuestion()
    const updatedQuestion = { ...initialQuestion, question_text: initialQuestion.question_text + '\n\n' + image }
    fetchMock.mockImplementation(async (_url: string | URL, init?: RequestInit) => init?.method === 'PATCH'
      ? jsonResponse({ question: updatedQuestion })
      : jsonResponse({ survey: makeSurvey(), questions: [initialQuestion] }))
    render(<TeacherSurveyWorkspace classroomId="classroom-1" surveyId="survey-1" onBack={vi.fn()} onSurveyUpdated={vi.fn()} onSurveyDeleted={vi.fn()} />)
    fireEvent.click(await screen.findByRole('button', { name: 'Markdown', exact: true }))
    const source = await screen.findByLabelText('Survey markdown editor') as HTMLTextAreaElement
    fireEvent.change(source, { target: { value: source.value.replace(initialQuestion.question_text, updatedQuestion.question_text) } })
    fireEvent.click(screen.getByRole('button', { name: 'Apply Markdown', exact: true }))
    await waitFor(() => expect(screen.getByRole('button', { name: 'Write', exact: true })).toBeEnabled())
    const patch = fetchMock.mock.calls.find((call) => call[1]?.method === 'PATCH')
    expect(JSON.parse(String(patch?.[1]?.body)).question_text).toBe(updatedQuestion.question_text)
    const appliedSource = source.value
    fireEvent.click(screen.getByRole('button', { name: 'Write', exact: true }))
    expect(await screen.findByLabelText('Prompt')).toHaveValue(updatedQuestion.question_text)
    fireEvent.click(screen.getByRole('button', { name: 'Markdown', exact: true }))
    expect((await screen.findByLabelText('Survey markdown editor') as HTMLTextAreaElement).value).toContain(image)
    expect(screen.getByLabelText('Survey markdown editor')).toHaveValue(appliedSource)
  })

  it('keeps question navigation and source mode in one header and preserves unrecognized source while switching is blocked', async () => {
    fetchMock.mockResolvedValue(jsonResponse({ survey: makeSurvey(), questions: [makeQuestion()] }))
    render(<TeacherSurveyWorkspace classroomId="classroom-1" surveyId="survey-1" onBack={vi.fn()} onSurveyUpdated={vi.fn()} onSurveyDeleted={vi.fn()} />)
    const header = await screen.findByTestId('survey-question-actionbar')
    expect(header).toHaveTextContent('Q1')
    expect(header).toContainElement(screen.getByRole('group', { name: 'Question navigation' }))
    expect(screen.getByTestId('survey-editor-details-pane')).toContainElement(screen.getByRole('button', { name: 'Markdown', exact: true }))
    fireEvent.click(screen.getByRole('button', { name: 'Markdown', exact: true }))
    const source = await screen.findByLabelText('Survey markdown editor') as HTMLTextAreaElement
    const pending = source.value + '\n<!-- preserve this unrecognized draft syntax -->\n'
    fireEvent.change(source, { target: { value: pending } })
    expect(screen.getByRole('button', { name: 'Write', exact: true })).toBeDisabled()
    fireEvent.click(screen.getByRole('button', { name: 'Write', exact: true }))
    expect(source).toHaveValue(pending)
    expect(screen.queryByRole('button', { name: 'Question actions', exact: true })).not.toBeInTheDocument()
  })

  it('locks competing metadata changes while Markdown edits are pending and restores them on undo', async () => {
    fetchMock.mockResolvedValue(jsonResponse({ survey: makeSurvey(), questions: [makeQuestion()] }))
    render(<TeacherSurveyWorkspace classroomId="classroom-1" surveyId="survey-1" onBack={vi.fn()} onSurveyUpdated={vi.fn()} onSurveyDeleted={vi.fn()} />)
    fireEvent.click(await screen.findByRole('button', { name: 'Markdown', exact: true }))
    const markdown = await screen.findByLabelText('Survey markdown editor') as HTMLTextAreaElement
    const initial = markdown.value
    fireEvent.change(markdown, { target: { value: initial.replace('Title: Game Jam Links', 'Title: Pending title') } })
    expect(screen.getByLabelText('Survey title')).toBeDisabled()
    expect(screen.getByRole('button', { name: 'Settings', exact: true })).toBeDisabled()
    expect(screen.getByRole('button', { name: 'Publish', exact: true })).toBeDisabled()
    fireEvent.click(screen.getByRole('button', { name: 'Undo markdown edits' }))
    expect(markdown).toHaveValue(initial)
    fireEvent.click(screen.getByRole('button', { name: 'Write', exact: true }))
    await waitFor(() => expect(screen.getByLabelText('Survey title')).not.toBeDisabled())
    expect(screen.getByRole('button', { name: 'Settings', exact: true })).not.toBeDisabled()
  })

  it('persists survey settings without loading response results', async () => {
    let survey = makeSurvey()
    const onSurveyUpdated = vi.fn()
    fetchMock.mockImplementation(async (_url: string | URL, init?: RequestInit) => {
      if (init?.method === 'PATCH') { survey = { ...survey, ...JSON.parse(String(init.body)) }; return jsonResponse({ survey }) }
      return jsonResponse({ survey, questions: [] })
    })
    render(<TeacherSurveyWorkspace classroomId="classroom-1" surveyId="survey-1" onBack={vi.fn()} onSurveyUpdated={onSurveyUpdated} onSurveyDeleted={vi.fn()} />)
    fireEvent.click(await screen.findByRole('button', { name: 'Settings', exact: true }))
    expect(screen.getByRole('menuitemcheckbox', { name: 'Show class results to students' })).toHaveAttribute('aria-checked', 'true')
    fireEvent.click(screen.getByRole('menuitemcheckbox', { name: 'Allow students to update responses' }))
    await waitFor(() => expect(fetchMock).toHaveBeenCalledWith('/api/teacher/surveys/survey-1', expect.objectContaining({ method: 'PATCH', body: JSON.stringify({ dynamic_responses: false }) })))
    expect(onSurveyUpdated).toHaveBeenLastCalledWith(expect.objectContaining({ dynamic_responses: false }))
    fireEvent.click(screen.getByRole('button', { name: 'Settings', exact: true }))
    fireEvent.click(screen.getByRole('menuitemcheckbox', { name: 'Show class results to students' }))
    await waitFor(() => expect(fetchMock).toHaveBeenCalledWith('/api/teacher/surveys/survey-1', expect.objectContaining({ method: 'PATCH', body: JSON.stringify({ show_results: false }) })))
    expect(fetchMock).not.toHaveBeenCalledWith('/api/teacher/surveys/survey-1/results')
  })
})


describe('SurveySnapshotWorkspace', () => {
  afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks() })

  it('does not create an untouched survey and saves incomplete questions before closing', async () => {
    let close: (() => Promise<void>) | null = null
    const onBack = vi.fn()
    const fetchMock = vi.fn(async (_url: string, init: RequestInit) => {
      const body = JSON.parse(String(init.body))
      return jsonResponse({ item: makeSurvey(), draft: { revision: 'revision-1', content: body.content }, sourceRevision: 'a'.repeat(64) })
    })
    vi.stubGlobal('fetch', fetchMock)
    render(<SurveySnapshotWorkspace classroomId="classroom-1" surveyId={null} onBack={onBack} onCloseReady={value => { close = value }} onCloseDisabledChange={() => {}} onSurveyCreated={() => {}} onSurveyUpdated={() => {}} onSurveyDeleted={() => {}} />)
    expect(fetchMock).not.toHaveBeenCalled()
    fireEvent.change(screen.getByRole('textbox', { name: 'New question' }), { target: { value: 'Partial question' } })
    await act(async () => { await close?.() })
    expect(onBack).toHaveBeenCalledOnce()
    expect(fetchMock).toHaveBeenCalledOnce()
    const body = JSON.parse(String(fetchMock.mock.calls[0][1].body))
    expect(body.content.questions).toEqual([])
    expect(body.content.editor.question.question_text).toBe('Partial question')
    expect(body.content.editor.unresolved).toBe(true)
  })

  it('keeps the editor open when saving fails', async () => {
    let close: (() => Promise<void>) | null = null
    const onBack = vi.fn()
    vi.stubGlobal('fetch', vi.fn(async () => ({ ok: false, json: async () => ({ error: 'Save failed' }) })))
    render(<SurveySnapshotWorkspace classroomId="classroom-1" surveyId={null} onBack={onBack} onCloseReady={value => { close = value }} onCloseDisabledChange={() => {}} onSurveyCreated={() => {}} onSurveyUpdated={() => {}} onSurveyDeleted={() => {}} />)
    fireEvent.change(screen.getByRole('textbox', { name: 'Title' }), { target: { value: 'New survey' } })
    await act(async () => { await close?.() })
    expect(onBack).not.toHaveBeenCalled()
    expect(screen.getByRole('alert')).toHaveTextContent('Save failed')
  })

  it('uses a new request for a corrected survey after validation rejects the first snapshot', async () => {
    let close: (() => Promise<void>) | null = null
    const onBack = vi.fn()
    const fetchMock = vi.fn(async (_url: string, init: RequestInit) => {
      const body = JSON.parse(String(init.body))
      return jsonResponse({ item: makeSurvey({ title: body.content.title }), draft: { revision: body.requestId, content: body.content }, sourceRevision: 'a'.repeat(64) })
    }).mockResolvedValueOnce({ ok: false, status: 400, json: async () => ({ error: 'Invalid title' }) } as ReturnType<typeof jsonResponse>)
    vi.stubGlobal('fetch', fetchMock)
    render(<SurveySnapshotWorkspace classroomId="classroom-1" surveyId={null} onBack={onBack} onCloseReady={value => { close = value }} onCloseDisabledChange={() => {}} onSurveyCreated={() => {}} onSurveyUpdated={() => {}} onSurveyDeleted={() => {}} />)
    const title = screen.getByRole('textbox', { name: 'Title' })
    fireEvent.change(title, { target: { value: 'Rejected' } })
    await act(async () => { await close?.() })
    expect(onBack).not.toHaveBeenCalled()
    expect(screen.getByRole('alert')).toHaveTextContent('Invalid title')
    fireEvent.change(title, { target: { value: 'Corrected' } })
    await act(async () => { await close?.() })
    expect(onBack).toHaveBeenCalledOnce()
    const [first, corrected] = fetchMock.mock.calls.map(([, init]) => JSON.parse(String(init.body)))
    expect(corrected.content.title).toBe('Corrected')
    expect(corrected.requestId).not.toBe(first.requestId)
  })

  it('keeps title and privacy settings in sync with the only editable Markdown source', async () => {
    const live = makeSurvey({ status: 'active', show_results: false, dynamic_responses: false })
    const question = makeQuestion({ id: '9f16d74c-0a43-4de5-8c8a-e8137c144a45' })
    let close: (() => Promise<void>) | null = null
    const fetchMock = vi.fn(async (_url: string, init?: RequestInit) => init?.method === 'PUT'
      ? jsonResponse({ draft: { revision: 'private' }, sourceRevision: 'a'.repeat(64) })
      : jsonResponse({ item: { ...live, questions: [question] }, draft: null, sourceRevision: 'a'.repeat(64) }))
    vi.stubGlobal('fetch', fetchMock)
    render(<SurveySnapshotWorkspace classroomId="classroom-1" surveyId="survey-1" onBack={() => {}} onCloseReady={value => { close = value }} onCloseDisabledChange={() => {}} onSurveyCreated={() => {}} onSurveyUpdated={() => {}} onSurveyDeleted={() => {}} />)
    fireEvent.click(await screen.findByRole('button', { name: 'Markdown' }))
    const markdown = screen.getByLabelText('Survey markdown editor') as HTMLTextAreaElement
    const title = screen.getByRole('textbox', { name: 'Title' })
    const settings = screen.getByRole('button', { name: 'Settings' })
    expect(title).toBeDisabled()
    expect(settings).toBeDisabled()
    fireEvent.change(markdown, { target: { value: markdown.value.replace('Choose a project', 'Pick one project') } })
    expect(settings).toBeDisabled()
    fireEvent.click(screen.getByRole('button', { name: 'Apply Markdown' }))
    expect(settings).toBeEnabled()
    expect(title).toBeEnabled()
    await act(async () => { await close?.() })
    const saved = JSON.parse(String(fetchMock.mock.calls.at(-1)?.[1]?.body))
    expect(saved.content).toMatchObject({ title: live.title, show_results: false, dynamic_responses: false, questions: [{ question_text: 'Pick one project' }] })
  })

  it('can discard a restored private deletion rejected because a question has responses', async () => {
    const live = makeSurvey({ status: 'active' })
    const question = makeQuestion({ id: '9f16d74c-0a43-4de5-8c8a-e8137c144a45' })
    const kept = makeQuestion({ id: '9f16d74c-0a43-4de5-8c8a-e8137c144a46', question_text: 'Remaining question' })
    const item = { ...live, questions: [question, kept] }
    const content = { title: live.title, show_results: false, dynamic_responses: false, questions: [kept] }
    const fetchMock = vi.fn().mockResolvedValueOnce(jsonResponse({ item, draft: { revision: 'pending', stale: false, content }, sourceRevision: 'a'.repeat(64) }))
      .mockResolvedValueOnce({ ok: false, status: 409, json: async () => ({ error: 'Cannot delete answered questions' }) })
      .mockResolvedValueOnce(jsonResponse({ item, sourceRevision: 'a'.repeat(64) }))
    vi.stubGlobal('fetch', fetchMock)
    render(<SurveySnapshotWorkspace classroomId="classroom-1" surveyId="survey-1" onBack={() => {}} onCloseReady={() => {}} onCloseDisabledChange={() => {}} onSurveyCreated={() => {}} onSurveyUpdated={() => {}} onSurveyDeleted={() => {}} />)
    fireEvent.click(await screen.findByRole('button', { name: 'Apply changes' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('Cannot delete answered questions')
    fireEvent.click(screen.getByRole('button', { name: 'Discard saved edits' }))
    expect(fetchMock).toHaveBeenCalledTimes(2)
    fireEvent.click(screen.getByRole('button', { name: 'Discard edits' }))
    await waitFor(() => expect(screen.getByRole('button', { name: 'Apply changes' })).toBeDisabled())
    await waitFor(() => expect(screen.queryByRole('button', { name: 'Discard saved edits' })).toBeNull())
    expect(screen.getByText('Questions: 2')).toBeInTheDocument()
    expect(fetchMock).toHaveBeenLastCalledWith(expect.any(String), expect.objectContaining({ method: 'POST', body: JSON.stringify({ revision: 'pending', discard: true }) }))
  })

  it('retries a busy survey save with the same request when closing again', async () => {
    let close: (() => Promise<void>) | null = null
    const onBack = vi.fn()
    const fetchMock = vi.fn().mockResolvedValueOnce(jsonResponse({ item: makeSurvey(), draft: null, sourceRevision: 'a'.repeat(64) }))
      .mockResolvedValueOnce({ ok: false, status: 409, json: async () => ({ error: 'Classwork is busy. Try again.' }) })
      .mockResolvedValueOnce(jsonResponse({ draft: { revision: 'saved' } }))
    vi.stubGlobal('fetch', fetchMock)
    render(<SurveySnapshotWorkspace classroomId="classroom-1" surveyId="survey-1" onBack={onBack} onCloseReady={value => { close = value }} onCloseDisabledChange={() => {}} onSurveyCreated={() => {}} onSurveyUpdated={() => {}} onSurveyDeleted={() => {}} />)
    fireEvent.change(await screen.findByRole('textbox', { name: 'Title' }), { target: { value: 'My version' } })
    await act(async () => { await close?.() })
    expect(screen.queryByRole('button', { name: 'Discard and close' })).toBeNull()
    expect(screen.getByRole('alert')).toHaveTextContent('Classwork is busy')
    expect(onBack).not.toHaveBeenCalled()
    await act(async () => { await close?.() })
    expect(onBack).toHaveBeenCalledOnce()
    expect(fetchMock.mock.calls[1][1].body).toEqual(fetchMock.mock.calls[2][1].body)
  })

  it('leaves a conflicting survey save only after confirming local discard', async () => {
    let close: (() => Promise<void>) | null = null
    const onBack = vi.fn()
    const fetchMock = vi.fn().mockResolvedValueOnce(jsonResponse({ item: makeSurvey(), draft: null, sourceRevision: 'a'.repeat(64) }))
      .mockResolvedValueOnce({ ok: false, status: 409, json: async () => ({ error: 'Conflict' }) })
    vi.stubGlobal('fetch', fetchMock)
    render(<SurveySnapshotWorkspace classroomId="classroom-1" surveyId="survey-1" onBack={onBack} onCloseReady={value => { close = value }} onCloseDisabledChange={() => {}} onSurveyCreated={() => {}} onSurveyUpdated={() => {}} onSurveyDeleted={() => {}} />)
    fireEvent.change(await screen.findByRole('textbox', { name: 'Title' }), { target: { value: 'My version' } })
    await act(async () => { await close?.() })
    fireEvent.click(screen.getByRole('button', { name: 'Go back' }))
    expect(onBack).not.toHaveBeenCalled()
    await act(async () => { await close?.() })
    fireEvent.click(screen.getByRole('button', { name: 'Discard and close' }))
    expect(onBack).toHaveBeenCalledOnce()
    expect(fetchMock).toHaveBeenCalledTimes(2)
  })

  it('restores an active survey snapshot and applies it without changing live content first', async () => {
    const onSurveyUpdated = vi.fn()
    const live = makeSurvey({ status: 'active', title: 'Published title' })
    const question = makeQuestion({ id: '9f16d74c-0a43-4de5-8c8a-e8137c144a45' })
    const content = { title: 'Private title', show_results: true, dynamic_responses: true, questions: [question] }
    let completeApply!: (response: ReturnType<typeof jsonResponse>) => void
    const pendingApply = new Promise<ReturnType<typeof jsonResponse>>(resolve => { completeApply = resolve })
    const fetchMock = vi.fn(async (_url: string, init?: RequestInit) => {
      if (init?.method === 'POST') return pendingApply
      return jsonResponse({ item: { ...live, questions: [question] }, draft: { revision: 'revision-1', content }, sourceRevision: 'a'.repeat(64) })
    })
    vi.stubGlobal('fetch', fetchMock)
    render(<SurveySnapshotWorkspace classroomId="classroom-1" surveyId="survey-1" onBack={() => {}} onCloseReady={() => {}} onCloseDisabledChange={() => {}} onSurveyCreated={() => {}} onSurveyUpdated={onSurveyUpdated} onSurveyDeleted={() => {}} />)
    expect(await screen.findByDisplayValue('Private title')).toBeInTheDocument()
    expect(fetchMock).toHaveBeenCalledTimes(1)
    fireEvent.click(screen.getByRole('button', { name: 'Markdown' }))
    const markdown = await screen.findByLabelText('Survey markdown editor')
    expect(markdown).not.toHaveAttribute('readonly')
    fireEvent.click(screen.getByRole('button', { name: 'Apply changes' }))
    expect(markdown).toHaveAttribute('readonly')
    await act(async () => completeApply(jsonResponse({ item: { ...live, title: 'Private title', questions: [question] }, sourceRevision: 'b'.repeat(64) })))
    await waitFor(() => expect(onSurveyUpdated).toHaveBeenCalledWith(expect.objectContaining({ title: 'Private title' })))
    expect(fetchMock).toHaveBeenLastCalledWith(expect.stringContaining('/classwork-authoring/survey/survey-1'), expect.objectContaining({ method: 'POST', body: JSON.stringify({ revision: 'revision-1' }) }))
  })


  it('publishes a legacy draft by creating a snapshot without requiring an edit', async () => {
    const live = makeSurvey({ status: 'draft' })
    const question = makeQuestion({ id: '9f16d74c-0a43-4de5-8c8a-e8137c144a45' })
    const sourceRevision = 'a'.repeat(64)
    const fetchMock = vi.fn(async (_url: string, init?: RequestInit) => {
      if (init?.method === 'PUT') return jsonResponse({ draft: { revision: 'draft-revision' } })
      if (init?.method === 'POST') return jsonResponse({ item: { ...live, status: 'active' }, sourceRevision: 'b'.repeat(64) })
      return jsonResponse({ item: { ...live, questions: [question] }, draft: null, sourceRevision })
    })
    vi.stubGlobal('fetch', fetchMock)
    render(<SurveySnapshotWorkspace classroomId="classroom-1" surveyId="survey-1" onBack={() => {}} onCloseReady={() => {}} onCloseDisabledChange={() => {}} onSurveyCreated={() => {}} onSurveyUpdated={() => {}} onSurveyDeleted={() => {}} />)
    fireEvent.click(await screen.findByRole('button', { name: 'Publish' }))
    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(3))
    const put = fetchMock.mock.calls[1][1] as RequestInit
    expect(put.method).toBe('PUT')
    expect(JSON.parse(String(put.body))).toEqual(expect.objectContaining({ expectedRevision: null, expectedSourceRevision: sourceRevision }))
    expect(JSON.parse(String((fetchMock.mock.calls[2][1] as RequestInit).body))).toEqual({ revision: 'draft-revision', publish: true })
  })

  it('offers retry without showing an editable blank survey after loading fails', async () => {
    const live = makeSurvey()
    const fetchMock = vi.fn().mockResolvedValueOnce({ ok: false, json: async () => ({ error: 'Load failed' }) }).mockResolvedValueOnce(jsonResponse({ item: { ...live, questions: [] }, draft: null, sourceRevision: 'a'.repeat(64) }))
    vi.stubGlobal('fetch', fetchMock)
    render(<SurveySnapshotWorkspace classroomId="classroom-1" surveyId="survey-1" onBack={() => {}} onCloseReady={() => {}} onCloseDisabledChange={() => {}} onSurveyCreated={() => {}} onSurveyUpdated={() => {}} onSurveyDeleted={() => {}} />)
    expect(await screen.findByRole('alert')).toHaveTextContent('Load failed')
    expect(screen.queryByRole('textbox')).not.toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Retry' }))
    expect(await screen.findByDisplayValue('Game Jam Links')).toBeInTheDocument()
  })

  it('loads only the live detail for read-only classrooms', async () => {
    const fetchMock = vi.fn(async () => jsonResponse({ survey: makeSurvey(), questions: [] }))
    vi.stubGlobal('fetch', fetchMock)
    render(<SurveySnapshotWorkspace classroomId="classroom-1" surveyId="survey-1" isReadOnly onBack={() => {}} onCloseReady={() => {}} onCloseDisabledChange={() => {}} onSurveyCreated={() => {}} onSurveyUpdated={() => {}} onSurveyDeleted={() => {}} />)
    expect(await screen.findByDisplayValue('Game Jam Links')).toBeDisabled()
    expect(fetchMock).toHaveBeenCalledOnce()
    expect(fetchMock).toHaveBeenCalledWith('/api/teacher/surveys/survey-1')
  })


  it('discards an incomplete edit and restores the existing canonical question', async () => {
    const question = makeQuestion({ id: '9f16d74c-0a43-4de5-8c8a-e8137c144a45' })
    vi.stubGlobal('fetch', vi.fn(async () => jsonResponse({ item: { ...makeSurvey(), questions: [question] }, draft: null, sourceRevision: 'a'.repeat(64) })))
    render(<SurveySnapshotWorkspace classroomId="classroom-1" surveyId="survey-1" onBack={() => {}} onCloseReady={() => {}} onCloseDisabledChange={() => {}} onSurveyCreated={() => {}} onSurveyUpdated={() => {}} onSurveyDeleted={() => {}} />)
    const prompt = await screen.findByRole('textbox', { name: 'Prompt' })
    expect(prompt).toHaveValue('Choose a project')
    fireEvent.change(prompt, { target: { value: '' } })
    fireEvent.click(screen.getByRole('button', { name: 'Discard incomplete question changes' }))
    expect(screen.getByRole('textbox', { name: 'Prompt' })).toHaveValue('Choose a project')
  })


  it('shows a stale snapshot read-only and discards it only after confirmation', async () => {
    const live = makeSurvey({ status: 'active', title: 'Current survey' })
    const question = makeQuestion({ id: '9f16d74c-0a43-4de5-8c8a-e8137c144a45' })
    const onSurveyUpdated = vi.fn()
    const fetchMock = vi.fn(async (_url: string, init?: RequestInit) => {
      if (init?.method === 'POST') return jsonResponse({ item: { ...live, questions: [question] }, sourceRevision: 'b'.repeat(64) })
      return jsonResponse({ item: { ...live, questions: [question] }, draft: { revision: 'stale-revision', stale: true, content: { title: 'Saved edits', show_results: true, dynamic_responses: true, questions: [question] } }, sourceRevision: 'a'.repeat(64) })
    })
    vi.stubGlobal('fetch', fetchMock)
    render(<SurveySnapshotWorkspace classroomId="classroom-1" surveyId="survey-1" onBack={() => {}} onCloseReady={() => {}} onCloseDisabledChange={() => {}} onSurveyCreated={() => {}} onSurveyUpdated={onSurveyUpdated} onSurveyDeleted={() => {}} />)
    expect(await screen.findByDisplayValue('Saved edits')).toBeDisabled()
    fireEvent.click(screen.getByRole('button', { name: 'Discard saved edits' }))
    expect(fetchMock).toHaveBeenCalledTimes(1)
    fireEvent.click(screen.getByRole('button', { name: 'Discard edits' }))
    await waitFor(() => expect(screen.getByDisplayValue('Current survey')).toBeEnabled())
    expect(fetchMock).toHaveBeenLastCalledWith(expect.any(String), expect.objectContaining({ method: 'POST', body: JSON.stringify({ revision: 'stale-revision', discard: true }) }))
    expect(onSurveyUpdated).toHaveBeenCalledWith(expect.objectContaining({ title: 'Current survey' }))
  })

  it('reconciles question IDs returned by Apply', async () => {
    const live = makeSurvey({ status: 'active' })
    const oldQuestion = makeQuestion({ id: '9f16d74c-0a43-4de5-8c8a-e8137c144a45' })
    const newQuestion = { ...oldQuestion, id: '9f16d74c-0a43-4de5-8c8a-e8137c144a46', question_text: 'Canonical result' }
    const content = { title: live.title, show_results: true, dynamic_responses: true, questions: [oldQuestion] }
    const fetchMock = vi.fn(async (_url: string, init?: RequestInit) => init?.method === 'POST'
      ? jsonResponse({ item: { ...live, questions: [newQuestion] }, sourceRevision: 'b'.repeat(64) })
      : jsonResponse({ item: { ...live, questions: [oldQuestion] }, draft: { revision: 'revision-1', content }, sourceRevision: 'a'.repeat(64) }))
    vi.stubGlobal('fetch', fetchMock)
    render(<SurveySnapshotWorkspace classroomId="classroom-1" surveyId="survey-1" onBack={() => {}} onCloseReady={() => {}} onCloseDisabledChange={() => {}} onSurveyCreated={() => {}} onSurveyUpdated={() => {}} onSurveyDeleted={() => {}} />)
    fireEvent.click(await screen.findByRole('button', { name: 'Apply changes' }))
    expect(await screen.findByDisplayValue('Canonical result')).toBeInTheDocument()
  })

  it('reports the canonical draft from autosave to the classroom', async () => {
    let close: (() => Promise<void>) | null = null
    const onSurveyUpdated = vi.fn()
    const live = makeSurvey({ status: 'draft' })
    const question = makeQuestion({ id: '9f16d74c-0a43-4de5-8c8a-e8137c144a45' })
    const fetchMock = vi.fn(async (_url: string, init?: RequestInit) => init?.method === 'PUT'
      ? jsonResponse({ item: { ...live, title: 'New title', questions: [question] }, draft: { revision: 'revision-1' }, sourceRevision: 'b'.repeat(64) })
      : jsonResponse({ item: { ...live, questions: [question] }, draft: null, sourceRevision: 'a'.repeat(64) }))
    vi.stubGlobal('fetch', fetchMock)
    render(<SurveySnapshotWorkspace classroomId="classroom-1" surveyId="survey-1" onBack={() => {}} onCloseReady={value => { close = value }} onCloseDisabledChange={() => {}} onSurveyCreated={() => {}} onSurveyUpdated={onSurveyUpdated} onSurveyDeleted={() => {}} />)
    fireEvent.change(await screen.findByDisplayValue(live.title), { target: { value: 'New title' } })
    await act(async () => { await close?.() })
    expect(onSurveyUpdated).toHaveBeenCalledWith(expect.objectContaining({ title: 'New title', questions: [question] }))
  })


  it('closes a stale saved snapshot without attempting to overwrite it', async () => {
    let close: (() => Promise<void>) | null = null
    const onBack = vi.fn()
    const live = makeSurvey({ status: 'active' })
    const content = { title: 'Saved edits', show_results: true, dynamic_responses: false, questions: [] }
    const fetchMock = vi.fn(async () => jsonResponse({ item: { ...live, questions: [] }, draft: { revision: 'revision-1', stale: true, content }, sourceRevision: 'a'.repeat(64) }))
    vi.stubGlobal('fetch', fetchMock)
    render(<SurveySnapshotWorkspace classroomId="classroom-1" surveyId="survey-1" onBack={onBack} onCloseReady={value => { close = value }} onCloseDisabledChange={() => {}} onSurveyCreated={() => {}} onSurveyUpdated={() => {}} onSurveyDeleted={() => {}} />)
    await screen.findByDisplayValue('Saved edits')
    await act(async () => { await close?.() })
    expect(onBack).toHaveBeenCalledOnce()
    expect(fetchMock).toHaveBeenCalledOnce()
  })

})
