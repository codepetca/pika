import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { act, render as rtlRender, screen, fireEvent, waitFor } from '@testing-library/react'
import { type ReactElement, forwardRef, useEffect, useImperativeHandle } from 'react'
import { StudentAssignmentsTab } from '@/app/classrooms/[classroomId]/StudentAssignmentsTab'
import { AppMessageProvider, TooltipProvider } from '@/ui'
import { invalidateCachedJSONMatching } from '@/lib/request-cache'
import type { Classroom, AssignmentWithStatus, ClassworkMaterial, StudentSurveyView } from '@/types'

function render(ui: ReactElement) {
  return rtlRender(ui, {
    wrapper: ({ children }) => <TooltipProvider><AppMessageProvider>{children}</AppMessageProvider></TooltipProvider>,
  })
}

// --- Mocks ---

const mockPush = vi.fn()
let searchParamsMap = new Map<string, string>()
let mockEditorState: { isSubmitted: boolean; canSubmit: boolean; canUnsubmit: boolean; submitting: boolean; hasOutstanding?: boolean } = {
  isSubmitted: false,
  canSubmit: false,
  canUnsubmit: false,
  submitting: false,
}

vi.mock('next/navigation', () => ({
  useRouter: () => ({ push: mockPush }),
  useSearchParams: () => ({
    get: (key: string) => searchParamsMap.get(key) ?? null,
    toString: () => {
      const parts: string[] = []
      searchParamsMap.forEach((v, k) => parts.push(`${k}=${v}`))
      return parts.join('&')
    },
  }),
}))

vi.mock('@/components/StudentAssignmentEditor', () => ({
  StudentAssignmentEditor: forwardRef((props: any, ref) => {
    useImperativeHandle(ref, () => ({
      submit: vi.fn(),
      unsubmit: vi.fn(),
      ...mockEditorState,
    }))
    useEffect(() => {
      props.onStateChange?.(mockEditorState)
    }, [props.onStateChange])
    return <div data-testid="student-editor">Editor<textarea aria-label="Assignment response" defaultValue="" /></div>
  }),
}))

vi.mock('@/components/editor', () => ({
  RichTextViewer: ({ content }: any) => <div data-testid="rich-text-viewer">{JSON.stringify(content)}</div>,
}))

vi.mock('@/components/gradebook/StudentReturnedMarks', () => ({
  StudentReturnedMarks: ({ classroomId, isActive }: { classroomId: string; isActive: boolean }) => (
    <div data-testid="returned-marks" data-classroom-id={classroomId} data-active={isActive} />
  ),
}))

// --- Helpers ---

const classroom: Classroom = {
  id: 'cls-1',
  teacher_id: 'teacher-1',
  title: 'Test Class',
  class_code: 'ABC123',
  theme_color: 'blue',
  term_label: null,
  allow_enrollment: true,
  start_date: null,
  end_date: null,
  lesson_plan_visibility: 'hidden',
  archived_at: null,
  created_at: '2024-01-01T00:00:00Z',
  updated_at: '2024-01-01T00:00:00Z',
}

function makeAssignment(overrides: Partial<AssignmentWithStatus> = {}): AssignmentWithStatus {
  return {
    id: 'asgn-1',
    classroom_id: 'cls-1',
    title: 'Essay Assignment',
    description: 'Write an essay',
    instructions_markdown: 'Write an essay',
    rich_instructions: null,
    due_at: '2025-06-01T00:00:00Z',
    position: 0,
    is_draft: false,
    released_at: '2025-05-01T00:00:00Z',
    track_authenticity: true,
    created_by: 'teacher-1',
    created_at: '2024-01-01T00:00:00Z',
    updated_at: '2024-01-01T00:00:00Z',
    status: 'not_started',
    doc: null,
    ...overrides,
  } as AssignmentWithStatus
}

function makeMaterial(overrides: Partial<ClassworkMaterial> = {}): ClassworkMaterial {
  return {
    id: 'mat-1',
    classroom_id: 'cls-1',
    title: 'Reference Material',
    content: { type: 'doc', content: [] },
    is_draft: false,
    released_at: '2025-05-01T00:00:00Z',
    position: 0,
    created_by: 'teacher-1',
    created_at: '2024-01-01T00:00:00Z',
    updated_at: '2024-01-01T00:00:00Z',
    ...overrides,
  }
}

function makeSurvey(overrides: Partial<StudentSurveyView> = {}): StudentSurveyView {
  return {
    id: 'survey-1',
    classroom_id: classroom.id,
    title: 'Class survey',
    status: 'active',
    opens_at: null,
    show_results: true,
    dynamic_responses: false,
    position: 0,
    created_by: 'teacher-1',
    created_at: '2024-01-01T00:00:00Z',
    updated_at: '2024-01-01T00:00:00Z',
    student_status: 'not_started',
    ...overrides,
  }
}

function mockFetchClasswork(assignments: AssignmentWithStatus[], materials: ClassworkMaterial[] = [], surveys: StudentSurveyView[] = []) {
  ;(global.fetch as ReturnType<typeof vi.fn>)
    .mockResolvedValueOnce({
      ok: true,
      json: async () => ({ assignments }),
    })
    .mockResolvedValueOnce({
      ok: true,
      json: async () => ({ materials }),
    })
    .mockResolvedValueOnce({
      ok: true,
      json: async () => ({ surveys }),
    })
}

const mockFetchAssignments = mockFetchClasswork

function mockJSONResponse(body: unknown) {
  return {
    ok: true,
    json: async () => body,
  }
}

describe('StudentAssignmentsTab', () => {
  beforeEach(() => {
    vi.stubGlobal('fetch', vi.fn())
    invalidateCachedJSONMatching('student-assignments:')
    invalidateCachedJSONMatching('student-materials:')
    invalidateCachedJSONMatching('student-surveys:')
    searchParamsMap = new Map()
    mockEditorState = {
      isSubmitted: false,
      canSubmit: false,
      canUnsubmit: false,
      submitting: false,
    }
    mockPush.mockClear()
  })

  afterEach(() => {
    vi.unstubAllGlobals()
    vi.restoreAllMocks()
  })

  it('uses the Gradebook code even when earlier assignments are hidden', async () => {
    mockFetchClasswork([makeAssignment({ title: 'A14: Game Jam', gradebook_code: 'A10' })])
    render(<StudentAssignmentsTab classroom={classroom} />)
    expect(await screen.findByTestId('assignment-card')).toHaveTextContent(/A10\s*Game Jam/)
    expect(screen.getByText('Game Jam')).toHaveClass('break-words')
  })

  it('includes returned standalone marks in an empty Classwork summary', async () => {
    mockFetchClasswork([])
    const { rerender } = render(<StudentAssignmentsTab classroom={classroom} />)
    expect(await screen.findByTestId('returned-marks')).toHaveAttribute('data-classroom-id', classroom.id)
    expect(screen.getByTestId('returned-marks')).toHaveAttribute('data-active', 'true')
    rerender(<StudentAssignmentsTab classroom={classroom} isActive={false} />)
    expect(screen.getByTestId('returned-marks')).toHaveAttribute('data-active', 'false')
  })

  it('preserves the selected editor and content frame across shell metadata updates', async () => {
    mockFetchClasswork([makeAssignment({ instructions_markdown: null, description: null })])
    const view = render(<StudentAssignmentsTab classroom={classroom} />)
    await screen.findByTestId('assignment-card')
    view.rerender(<StudentAssignmentsTab classroom={classroom} selectedAssignmentId="asgn-1" />)
    const editor = await screen.findByTestId('student-editor')
    const frame = editor.parentElement
    editor.setAttribute('tabindex', '0')
    editor.focus()
    view.rerender(<StudentAssignmentsTab classroom={{ ...classroom, title: 'Updated title' }} selectedAssignmentId="asgn-1" />)
    expect(screen.getByTestId('student-editor')).toBe(editor)
    expect(editor.parentElement).toBe(frame)
    expect(editor).toHaveFocus()
    view.rerender(<StudentAssignmentsTab classroom={classroom} />)
    expect(screen.queryByTestId('student-editor')).not.toBeInTheDocument()
    expect(screen.getByTestId('assignment-card')).toBeInTheDocument()
  })

  it('shows a classwork error and restores the list after retry', async () => {
    const retryClassroom = { ...classroom, id: 'cls-classwork-retry' }
    const consoleError = vi.spyOn(console, 'error').mockImplementation(() => {})
    let assignmentsShouldFail = true

    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: RequestInfo | URL) => {
        const url = String(input)
        if (url.includes('/api/student/assignments')) {
          if (assignmentsShouldFail) {
            return {
              ok: false,
              json: async () => ({ error: 'Assignments unavailable' }),
            }
          }
          return mockJSONResponse({
            assignments: [
              makeAssignment({
                classroom_id: retryClassroom.id,
                title: 'Restored assignment',
              }),
            ],
          })
        }
        if (url.includes('/materials')) {
          return mockJSONResponse({ materials: [] })
        }
        if (url.includes('/api/student/surveys')) {
          return mockJSONResponse({ surveys: [] })
        }
        throw new Error(`Unexpected request: ${url}`)
      }),
    )

    render(<StudentAssignmentsTab classroom={retryClassroom} />)

    expect(await screen.findByRole('alert')).toHaveTextContent("Classwork couldn't load")
    expect(screen.queryByText('No classwork yet')).not.toBeInTheDocument()

    assignmentsShouldFail = false
    fireEvent.click(screen.getByRole('button', { name: 'Retry' }))

    expect(await screen.findByText('Restored assignment')).toBeInTheDocument()
    expect(screen.queryByRole('alert')).not.toBeInTheDocument()
    expect(consoleError).toHaveBeenCalledWith('Error loading assignments:', expect.any(Error))
  })

  it('treats a survey list failure as a retryable classwork failure', async () => {
    const retryClassroom = { ...classroom, id: 'cls-survey-retry' }
    vi.spyOn(console, 'error').mockImplementation(() => {})
    let surveysShouldFail = true

    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: RequestInfo | URL) => {
        const url = String(input)
        if (url.includes('/api/student/assignments')) return mockJSONResponse({ assignments: [] })
        if (url.includes('/materials')) return mockJSONResponse({ materials: [] })
        if (url.includes('/api/student/surveys')) {
          if (surveysShouldFail) {
            return {
              ok: false,
              json: async () => ({ error: 'Surveys unavailable' }),
            }
          }
          return mockJSONResponse({
            surveys: [makeSurvey({ classroom_id: retryClassroom.id, title: 'Recovered survey' })],
          })
        }
        throw new Error(`Unexpected request: ${url}`)
      }),
    )

    render(<StudentAssignmentsTab classroom={retryClassroom} />)

    expect(await screen.findByRole('alert')).toHaveTextContent("Classwork couldn't load")
    expect(screen.queryByText('No classwork yet')).not.toBeInTheDocument()

    surveysShouldFail = false
    fireEvent.click(screen.getByRole('button', { name: 'Retry' }))

    expect(await screen.findByText('Recovered survey')).toBeInTheDocument()
    expect(screen.queryByRole('alert')).not.toBeInTheDocument()
  })

  it('keeps failed classwork in a blocking state while reactivating the tab', async () => {
    const retryClassroom = { ...classroom, id: 'cls-classwork-reactivation' }
    vi.spyOn(console, 'error').mockImplementation(() => {})
    let assignmentAttempts = 0
    let resolveReactivation: ((response: ReturnType<typeof mockJSONResponse>) => void) | null = null

    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: RequestInfo | URL) => {
        const url = String(input)
        if (url.includes('/api/student/assignments')) {
          assignmentAttempts += 1
          if (assignmentAttempts === 1) {
            return {
              ok: false,
              json: async () => ({ error: 'Assignments unavailable' }),
            }
          }
          if (assignmentAttempts === 2) {
            return await new Promise<ReturnType<typeof mockJSONResponse>>((resolve) => {
              resolveReactivation = resolve
            })
          }
          return mockJSONResponse({
            assignments: [
              makeAssignment({
                classroom_id: retryClassroom.id,
                title: 'Recovered after reactivation',
              }),
            ],
          })
        }
        if (url.includes('/materials')) return mockJSONResponse({ materials: [] })
        if (url.includes('/api/student/surveys')) return mockJSONResponse({ surveys: [] })
        throw new Error(`Unexpected request: ${url}`)
      }),
    )

    const view = render(<StudentAssignmentsTab classroom={retryClassroom} isActive />)
    expect(await screen.findByRole('alert')).toHaveTextContent("Classwork couldn't load")

    view.rerender(<StudentAssignmentsTab classroom={retryClassroom} isActive={false} />)
    view.rerender(<StudentAssignmentsTab classroom={retryClassroom} isActive />)

    expect(await screen.findByRole('heading', { name: 'Loading classwork' })).toBeInTheDocument()
    expect(screen.queryByText('No classwork yet')).not.toBeInTheDocument()
    await waitFor(() => expect(resolveReactivation).toEqual(expect.any(Function)))

    await act(async () => {
      resolveReactivation?.({
        ok: false,
        json: async () => ({ error: 'Assignments still unavailable' }),
      })
    })
    expect(await screen.findByRole('alert')).toHaveTextContent("Classwork couldn't load")

    fireEvent.click(screen.getByRole('button', { name: 'Retry' }))
    expect(await screen.findByText('Recovered after reactivation')).toBeInTheDocument()
  })

  it.each(['assignments', 'materials', 'surveys'])('retains the complete same-classroom snapshot if %s refresh fails and through retry', async (failedResource) => {
    vi.spyOn(console, 'error').mockImplementation(() => {})
    let shouldFail = false
    vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input)
      if (shouldFail && url.includes(failedResource)) return { ok: false, json: async () => ({ error: 'Temporary failure' }) }
      if (url.includes('/api/student/assignments')) return mockJSONResponse({ assignments: [makeAssignment()] })
      if (url.includes('/materials')) return mockJSONResponse({ materials: [makeMaterial()] })
      if (url.includes('/api/student/surveys')) return mockJSONResponse({ surveys: [makeSurvey()] })
      throw new Error(`Unexpected request: ${url}`)
    }))
    const view = render(<StudentAssignmentsTab classroom={classroom} isActive />)
    const assignment = await screen.findByTestId('assignment-card')
    const material = screen.getByTestId('material-card')
    const survey = screen.getByTestId('survey-card')
    for (const card of [assignment, material, survey]) {
      expect(card).toHaveClass('motion-reduce:transition-none')
      expect(card.className).not.toContain('hover:-translate')
    }
    for (const card of [assignment, material, survey]) {
      expect(card.querySelector('svg')).toHaveAttribute('aria-hidden', 'true')
    }
    shouldFail = true
    invalidateCachedJSONMatching('student-')
    view.rerender(<StudentAssignmentsTab classroom={classroom} isActive={false} />)
    view.rerender(<StudentAssignmentsTab classroom={classroom} isActive />)
    expect(await screen.findByRole('alert')).toHaveTextContent('Showing the last loaded classwork')
    for (const [id, node] of [['assignment-card', assignment], ['material-card', material], ['survey-card', survey]] as const) {
      expect(screen.getByTestId(id)).toBe(node)
    }
    fireEvent.click(screen.getByRole('button', { name: 'Retry' }))
    expect(screen.getByRole('region', { name: 'Classwork' })).toHaveFocus()
    expect(screen.getByTestId('assignment-card')).toBe(assignment)
    expect(await screen.findByRole('alert')).toHaveTextContent('Showing the last loaded classwork')
    shouldFail = false
    fireEvent.click(screen.getByRole('button', { name: 'Retry' }))
    await waitFor(() => expect(screen.queryByRole('alert')).not.toBeInTheDocument())
    expect(screen.getByTestId('assignment-card')).toBe(assignment)
  })

  it('preserves the selected editor, draft and focus on refresh failure, and the editor through repeated retries', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {})
    let shouldFail = false
    const assignment = makeAssignment({ doc: { viewed_at: '2026-08-17T12:00:00Z' } as AssignmentWithStatus['doc'] })
    vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input)
      if (url.includes('/api/student/assignments')) {
        if (shouldFail) return { ok: false, json: async () => ({ error: 'Temporary failure' }) }
        return mockJSONResponse({ assignments: [assignment] })
      }
      if (url.includes('/materials')) return mockJSONResponse({ materials: [] })
      if (url.includes('/api/student/surveys')) return mockJSONResponse({ surveys: [] })
      throw new Error(`Unexpected request: ${url}`)
    }))
    const props = { classroom, selectedAssignmentId: assignment.id }
    const view = render(<StudentAssignmentsTab {...props} isActive />)
    const editor = await screen.findByTestId('student-editor')
    const draft = screen.getByRole('textbox', { name: 'Assignment response' })
    fireEvent.change(draft, { target: { value: 'Keep this unsaved response' } })
    draft.focus()
    shouldFail = true
    invalidateCachedJSONMatching('student-')
    view.rerender(<StudentAssignmentsTab {...props} isActive={false} />)
    view.rerender(<StudentAssignmentsTab {...props} isActive />)
    await screen.findByRole('alert')
    expect(screen.getByTestId('student-editor')).toBe(editor)
    expect(draft).toHaveValue('Keep this unsaved response')
    expect(draft).toHaveFocus()
    fireEvent.click(screen.getByRole('button', { name: 'Retry' }))
    expect(screen.getByTestId('student-editor')).toBe(editor)
    await screen.findByRole('alert')
    shouldFail = false
    fireEvent.click(screen.getByRole('button', { name: 'Retry' }))
    await waitFor(() => expect(screen.queryByRole('alert')).not.toBeInTheDocument())
    expect(screen.getByTestId('student-editor')).toBe(editor)
    expect(draft).toHaveValue('Keep this unsaved response')
  })

  it('retains a successful empty snapshot when its background refresh fails', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {})
    mockFetchClasswork([])
    const view = render(<StudentAssignmentsTab classroom={classroom} isActive />)
    await screen.findByText('No classwork yet')
    invalidateCachedJSONMatching('student-')
    ;(global.fetch as ReturnType<typeof vi.fn>).mockResolvedValue({ ok: false, json: async () => ({ error: 'Temporary failure' }) })
    view.rerender(<StudentAssignmentsTab classroom={classroom} isActive={false} />)
    view.rerender(<StudentAssignmentsTab classroom={classroom} isActive />)
    expect(await screen.findByRole('alert')).toHaveTextContent('Showing the last loaded classwork')
    expect(screen.getByText('No classwork yet')).toBeInTheDocument()
  })

  it.each(['failure', 'success'])('ignores a late refresh %s after switching classrooms', async (outcome) => {
    vi.spyOn(console, 'error').mockImplementation(() => {})
    const nextClassroom = { ...classroom, id: 'cls-next-snapshot' }
    let refreshing = false
    let resolveRefresh: ((response: ReturnType<typeof mockJSONResponse>) => void) | undefined
    vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input)
      if (url.includes('/api/student/assignments')) {
        if (refreshing && url.includes(classroom.id)) {
          return new Promise<ReturnType<typeof mockJSONResponse>>((resolve) => { resolveRefresh = resolve })
        }
        return mockJSONResponse({ assignments: [makeAssignment({
          classroom_id: url.includes(nextClassroom.id) ? nextClassroom.id : classroom.id,
          title: url.includes(nextClassroom.id) ? 'Next classroom work' : 'Current classroom work',
        })] })
      }
      if (url.includes('/materials')) return mockJSONResponse({ materials: [] })
      if (url.includes('/api/student/surveys')) return mockJSONResponse({ surveys: [] })
      throw new Error(`Unexpected request: ${url}`)
    }))
    const view = render(<StudentAssignmentsTab classroom={classroom} isActive />)
    await screen.findByText('Current classroom work')
    refreshing = true
    invalidateCachedJSONMatching('student-')
    view.rerender(<StudentAssignmentsTab classroom={classroom} isActive={false} />)
    view.rerender(<StudentAssignmentsTab classroom={classroom} isActive />)
    await waitFor(() => expect(resolveRefresh).toEqual(expect.any(Function)))
    view.rerender(<StudentAssignmentsTab classroom={nextClassroom} isActive />)
    expect(screen.queryByText('Current classroom work')).not.toBeInTheDocument()
    const nextCard = await screen.findByText('Next classroom work')
    await act(async () => {
      resolveRefresh?.(outcome === 'failure'
        ? { ok: false, json: async () => ({ error: 'Obsolete refresh failed' }) }
        : mockJSONResponse({ assignments: [makeAssignment({ title: 'Obsolete classroom work' })] }))
    })
    expect(screen.getByText('Next classroom work')).toBe(nextCard)
    expect(screen.queryByText('Obsolete classroom work')).not.toBeInTheDocument()
    expect(screen.queryByRole('alert')).not.toBeInTheDocument()
  })

  it('shows the complete assignment name and Toronto deadline above the editor without a modal', async () => {
    mockFetchAssignments([makeAssignment({ doc: null, gradebook_code: 'A1' })])
    render(<StudentAssignmentsTab classroom={classroom} selectedAssignmentId="asgn-1" />)
    await screen.findByTestId('student-editor')
    const heading = screen.getByRole('heading', { name: /A1.*Essay Assignment/ })
    expect(heading).toBeVisible()
    expect(screen.getByText('Essay Assignment')).toHaveClass('break-words')
    expect(screen.getByText('Due Sat, May 31 at 8:00 PM')).toHaveAttribute('datetime', '2025-06-01T00:00:00Z')
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
  })

  it.each([null, '', 'invalid', '2026-02-30T04:59:00Z'])('keeps Classwork and the editor usable without a valid deadline (%s)', async dueAt => {
    // Some responses have no deadline even though the published assignment type requires a string.
    mockFetchAssignments([makeAssignment({ due_at: dueAt as string })])
    const view = render(<StudentAssignmentsTab classroom={classroom} />)
    const card = await screen.findByTestId('assignment-card')
    expect(card).toHaveTextContent('Due date not set')
    expect(card).not.toHaveTextContent(/overdue|Dec 31/i)
    view.rerender(<StudentAssignmentsTab classroom={classroom} selectedAssignmentId="asgn-1" />)
    expect(await screen.findByTestId('student-editor')).toBeVisible()
    expect(screen.getByText('Due date not set')).toBeVisible()
    expect(document.querySelector('time')).toBeNull()
  })

  it.each([true, false])('keeps Submit available and adjusts emphasis for outstanding items (%s)', async outstanding => {
    mockEditorState = { ...mockEditorState, canSubmit: true, hasOutstanding: outstanding }
    mockFetchAssignments([makeAssignment()])
    render(<StudentAssignmentsTab classroom={classroom} selectedAssignmentId="asgn-1" />)
    const submit = await screen.findByRole('button', { name: 'Submit' })
    await waitFor(() => expect(submit).toBeEnabled())
    expect(submit).toHaveClass(outstanding ? 'bg-surface-2' : 'bg-primary-solid')
  })

  it('does not show a separate Repo action when editing an assignment', async () => {
    const viewed = makeAssignment({
      doc: {
        id: 'doc-1',
        assignment_id: 'asgn-1',
        student_id: 'stu-1',
        content: { type: 'doc', content: [] },
        is_submitted: false,
        submitted_at: null,
        viewed_at: '2024-06-01T00:00:00Z',
        created_at: '2024-01-01T00:00:00Z',
        updated_at: '2024-01-01T00:00:00Z',
      } as any,
    })
    searchParamsMap.set('assignmentId', 'asgn-1')
    mockFetchAssignments([viewed])

    render(
      <StudentAssignmentsTab
        classroom={classroom}
        selectedAssignmentId={searchParamsMap.get('assignmentId') ?? null}
      />
    )

    await waitFor(() => {
      expect(screen.getByTestId('student-editor')).toBeInTheDocument()
    })
    expect(screen.queryByRole('button', { name: 'Repo' })).not.toBeInTheDocument()
  })

  it('hides Unsubmit after submitted work has been returned', async () => {
    mockEditorState = {
      isSubmitted: true,
      canSubmit: false,
      canUnsubmit: false,
      submitting: false,
    }
    const viewed = makeAssignment({
      doc: {
        id: 'doc-1',
        assignment_id: 'asgn-1',
        student_id: 'stu-1',
        content: { type: 'doc', content: [] },
        is_submitted: true,
        submitted_at: '2024-10-23T12:00:00Z',
        returned_at: '2024-10-22T12:00:00Z',
        teacher_cleared_at: '2024-10-22T12:00:00Z',
        viewed_at: '2024-06-01T00:00:00Z',
        created_at: '2024-01-01T00:00:00Z',
        updated_at: '2024-01-01T00:00:00Z',
      } as any,
    })
    searchParamsMap.set('assignmentId', 'asgn-1')
    mockFetchAssignments([viewed])

    render(
      <StudentAssignmentsTab
        classroom={classroom}
        selectedAssignmentId={searchParamsMap.get('assignmentId') ?? null}
      />
    )

    await waitFor(() => {
      expect(screen.getByTestId('student-editor')).toBeInTheDocument()
    })
    expect(screen.queryByRole('button', { name: 'Unsubmit' })).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Submit' })).not.toBeInTheDocument()
  })

  it('groups pending, undated, survey and completed work and skips empty sections', async () => {
    mockFetchClasswork([
      makeAssignment({ id: 'later', title: 'Later', due_at: '2026-10-09T16:00:00Z' }),
      makeAssignment({ id: 'undated', title: 'Undated', due_at: 'invalid' }),
      makeAssignment({ id: 'submitted', title: 'Handed in', status: 'submitted_on_time' }),
      makeAssignment({ id: 'earlier', title: 'Earlier', status: 'in_progress_late', due_at: '2026-10-01T16:00:00Z' }),
      makeAssignment({ id: 'resubmitted', position: 1, title: 'Revision', status: 'resubmitted' }),
    ], [], [makeSurvey(), makeSurvey({ id: 'results', title: 'Poll results', student_status: 'can_view_results' })])
    render(<StudentAssignmentsTab classroom={classroom} />)
    await screen.findByText('Earlier')
    expect(screen.getAllByRole('heading', { level: 2 }).map(el => el.textContent)).toEqual([
      'To do', 'Surveys', 'Submitted & returned',
    ])
    const rows = screen.getAllByTestId(/-card$/)
    const titles = ['Earlier', 'Later', 'Undated', 'Class survey', 'Poll results', 'Handed in', 'Revision']
    expect(rows).toHaveLength(titles.length)
    titles.forEach((title, i) => expect(rows[i]).toHaveTextContent(title))
    expect(rows[0]).toHaveTextContent('In progress')
    expect(rows[0]).not.toHaveTextContent('(late)')
    expect(rows[5]).not.toHaveTextContent(/Overdue|On time/)
  })

  it('refreshes the Toronto deadline across midnight and the daylight saving change', async () => {
    vi.useFakeTimers({ toFake: ['Date'] })
    try {
      vi.setSystemTime(new Date('2026-11-01T03:59:00Z'))
      mockFetchClasswork([makeAssignment({ due_at: '2026-11-02T04:59:00Z' })])
      render(<StudentAssignmentsTab classroom={classroom} />)
      const row = await screen.findByTestId('assignment-card')
      expect(row).toHaveTextContent('Due tomorrow, 11:59 PM')
      vi.setSystemTime(new Date('2026-11-01T04:00:00Z'))
      fireEvent(document, new Event('visibilitychange'))
      expect(row).toHaveTextContent('Due today, 11:59 PM')
      vi.setSystemTime(new Date('2026-11-02T05:00:00Z'))
      fireEvent(document, new Event('visibilitychange'))
      expect(row).toHaveTextContent('Overdue · Sun Nov 1, 11:59 PM')
    } finally {
      vi.useRealTimers()
    }
  })

  it('remembers the student’s view across classrooms without sharing it with other students', async () => {
    mockFetchClasswork([makeAssignment()])
    const { rerender } = render(<StudentAssignmentsTab studentId="first" classroom={classroom} />)
    fireEvent.click(await screen.findByRole('button', { name: /View classwork, By task/ }))
    fireEvent.click(screen.getByRole('menuitemradio', { name: 'Newest first' }))
    expect(screen.getByRole('heading', { name: 'Newest first' })).toBeVisible()

    const otherClass = { ...classroom, id: 'class-2' }
    mockFetchClasswork([], [makeMaterial({ classroom_id: otherClass.id })])
    rerender(<StudentAssignmentsTab studentId="first" classroom={otherClass} />)
    await screen.findByTestId('material-card')
    expect(screen.getByRole('heading', { name: 'Newest first' })).toBeVisible()
    rerender(<StudentAssignmentsTab studentId="second" classroom={otherClass} />)
    expect(screen.getByRole('heading', { name: 'Materials' })).toBeVisible()
    rerender(<StudentAssignmentsTab studentId="first" classroom={otherClass} />)
    expect(screen.getByRole('heading', { name: 'Newest first' })).toBeVisible()
  })

  it('keeps the view usable when preference storage is unavailable', async () => {
    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => { throw new Error('blocked') })
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => { throw new Error('blocked') })
    mockFetchClasswork([makeAssignment()])
    render(<StudentAssignmentsTab studentId="blocked" classroom={classroom} />)
    fireEvent.click(await screen.findByRole('button', { name: /View classwork, By task/ }))
    fireEvent.click(screen.getByRole('menuitemradio', { name: 'Newest first' }))
    expect(screen.getByRole('heading', { name: 'Newest first' })).toBeVisible()
  })

  it('renders assignments, materials and surveys newest-posted first', async () => {
    const mixedClassroom = { ...classroom, id: 'cls-mixed' }
    mockFetchClasswork(
      [
        makeAssignment({ classroom_id: mixedClassroom.id, title: 'Essay Assignment', position: 1, released_at: '2025-05-03T12:00:00Z' }),
        makeAssignment({ id: 'asgn-legacy', classroom_id: mixedClassroom.id, title: 'Legacy Assignment', position: 0, released_at: null, created_at: '2025-05-02T12:00:00Z' }),
      ],
      [makeMaterial({ classroom_id: mixedClassroom.id, title: 'Opening Reading', position: 3, released_at: '2025-05-01T12:00:00Z' })],
      [makeSurvey({ classroom_id: mixedClassroom.id, title: 'Class Survey', position: 2, opens_at: '2025-05-04T12:00:00Z' })],
    )

    render(<StudentAssignmentsTab classroom={mixedClassroom} />)

    await waitFor(() => {
      expect(screen.getByText('Opening Reading')).toBeInTheDocument()
    })

    expect(screen.getByRole('heading', { name: 'To do' })).toBeVisible()
    fireEvent.click(screen.getByRole('button', { name: /View classwork/ }))
    expect(screen.getByRole('menuitemradio', { name: 'By task' })).toBeChecked()
    fireEvent.click(screen.getByRole('menuitemradio', { name: 'Newest first' }))
    const cards = screen.getAllByTestId(/^(assignment|material|survey)-card$/)

    expect(cards[0]).toHaveTextContent('Class Survey')
    expect(cards[1]).toHaveTextContent('Essay Assignment')
    expect(cards[2]).toHaveTextContent('Legacy Assignment')
    expect(cards[3]).toHaveTextContent('Opening Reading')
    expect(cards[3]).toHaveClass('border-0')
    expect(cards[3]).not.toHaveClass('border-primary/40')
    expect(cards[3].querySelector('.border-l-2')).not.toBeInTheDocument()
  })

  it('reloads active classwork on classroom change without showing stale classwork', async () => {
    invalidateCachedJSONMatching('student-assignments:')
    invalidateCachedJSONMatching('student-materials:')
    invalidateCachedJSONMatching('student-surveys:')
    const firstClassroom = { ...classroom, id: 'cls-first-classwork' }
    const secondClassroom = { ...classroom, id: 'cls-second-classwork' }
    let resolveSecondAssignments: (() => void) | null = null

    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: RequestInfo | URL) => {
        const url = String(input)
        if (url.includes('/api/student/assignments') && url.includes(firstClassroom.id)) {
          return mockJSONResponse({
            assignments: [
              makeAssignment({
                id: 'asgn-first',
                classroom_id: firstClassroom.id,
                title: 'First classroom assignment',
              }),
            ],
          })
        }
        if (url.includes('/api/student/assignments') && url.includes(secondClassroom.id)) {
          return new Promise((resolve) => {
            resolveSecondAssignments = () => resolve(mockJSONResponse({
              assignments: [
                makeAssignment({
                  id: 'asgn-second',
                  classroom_id: secondClassroom.id,
                  title: 'Second classroom assignment',
                }),
              ],
            }))
          })
        }
        if (url.includes('/materials')) {
          return mockJSONResponse({ materials: [] })
        }
        if (url.includes('/api/student/surveys')) {
          return mockJSONResponse({ surveys: [] })
        }
        throw new Error(`Unexpected request: ${url}`)
      }),
    )

    const view = render(<StudentAssignmentsTab classroom={firstClassroom} />)

    await screen.findByText('First classroom assignment')

    view.rerender(<StudentAssignmentsTab classroom={secondClassroom} />)

    expect(screen.queryByText('First classroom assignment')).not.toBeInTheDocument()

    await waitFor(() => {
      expect(resolveSecondAssignments).toEqual(expect.any(Function))
    })
    await act(async () => {
      resolveSecondAssignments?.()
    })

    expect(await screen.findByText('Second classroom assignment')).toBeInTheDocument()
    expect(screen.queryByText('First classroom assignment')).not.toBeInTheDocument()
  })

  it('freezes assignment card timing once work is submitted', async () => {
    const submittedClassroom = { ...classroom, id: 'cls-submitted' }
    mockFetchAssignments([
      makeAssignment({
        classroom_id: submittedClassroom.id,
        due_at: '2024-10-20T12:00:00Z',
        status: 'submitted_late',
        doc: {
          id: 'doc-1',
          assignment_id: 'asgn-1',
          student_id: 'stu-1',
          content: { type: 'doc', content: [] },
          is_submitted: true,
          submitted_at: '2024-10-21T12:00:00Z',
          viewed_at: '2024-06-01T00:00:00Z',
          created_at: '2024-01-01T00:00:00Z',
          updated_at: '2024-01-01T00:00:00Z',
        } as any,
      }),
    ])

    render(<StudentAssignmentsTab classroom={submittedClassroom} />)

    await waitFor(() => {
      expect(screen.getByText('Submitted 1 day late')).toBeInTheDocument()
    })
    expect(screen.queryByText(/days overdue/i)).not.toBeInTheDocument()
  })

  it('freezes returned late assignment card timing at the original submission timestamp', async () => {
    const returnedClassroom = { ...classroom, id: 'cls-returned' }
    mockFetchAssignments([
      makeAssignment({
        classroom_id: returnedClassroom.id,
        due_at: '2024-10-20T12:00:00Z',
        status: 'returned',
        doc: {
          id: 'doc-1',
          assignment_id: 'asgn-1',
          student_id: 'stu-1',
          content: { type: 'doc', content: [] },
          is_submitted: false,
          submitted_at: '2024-10-21T12:00:00Z',
          returned_at: '2024-10-22T12:00:00Z',
          viewed_at: '2024-06-01T00:00:00Z',
          created_at: '2024-01-01T00:00:00Z',
          updated_at: '2024-01-01T00:00:00Z',
        } as any,
      }),
    ])

    render(<StudentAssignmentsTab classroom={returnedClassroom} />)

    await waitFor(() => {
      expect(screen.getByText('Submitted 1 day late')).toBeInTheDocument()
    })
    expect(screen.getByText('Returned')).toBeInTheDocument()
    expect(screen.getByRole('heading', { name: 'Submitted & returned' })).toBeVisible()
    expect(screen.queryByRole('heading', { name: 'To do' })).toBeNull()
    expect(screen.queryByText(/days overdue/i)).not.toBeInTheDocument()
  })
})
