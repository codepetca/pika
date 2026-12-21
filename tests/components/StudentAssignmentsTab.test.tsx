import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { act, render, screen, fireEvent, waitFor } from '@testing-library/react'
import { forwardRef, useEffect, useImperativeHandle } from 'react'
import { StudentAssignmentsTab } from '@/app/classrooms/[classroomId]/StudentAssignmentsTab'
import { AppMessageProvider } from '@/ui'
import { invalidateCachedJSONMatching } from '@/lib/request-cache'
import type { Classroom, AssignmentWithStatus, ClassworkMaterial, StudentSurveyView } from '@/types'

// --- Mocks ---

const mockPush = vi.fn()
let searchParamsMap = new Map<string, string>()
let mockEditorState = {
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
    const view = render(<StudentAssignmentsTab classroom={classroom} isActive />, { wrapper: AppMessageProvider })
    const assignment = await screen.findByTestId('assignment-card')
    const material = screen.getByTestId('material-card')
    const survey = screen.getByTestId('survey-card')
    for (const card of [assignment, material, survey]) {
      expect(card).toHaveClass('motion-reduce:transition-none', 'motion-reduce:hover:translate-y-0')
    }
    for (const card of [assignment, material, survey]) {
      expect(card.querySelector('svg')).toHaveAttribute('aria-hidden', 'true')
    }
    shouldFail = true
    invalidateCachedJSONMatching('student-')
    view.rerender(<StudentAssignmentsTab classroom={classroom} isActive={false} />)
    view.rerender(<StudentAssignmentsTab classroom={classroom} isActive />, { wrapper: AppMessageProvider })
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
    const view = render(<StudentAssignmentsTab {...props} isActive />, { wrapper: AppMessageProvider })
    const editor = await screen.findByTestId('student-editor')
    const draft = screen.getByRole('textbox', { name: 'Assignment response' })
    fireEvent.change(draft, { target: { value: 'Keep this unsaved response' } })
    draft.focus()
    shouldFail = true
    invalidateCachedJSONMatching('student-')
    view.rerender(<StudentAssignmentsTab {...props} isActive={false} />)
    view.rerender(<StudentAssignmentsTab {...props} isActive />, { wrapper: AppMessageProvider })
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
    const view = render(<StudentAssignmentsTab classroom={classroom} isActive />, { wrapper: AppMessageProvider })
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
    const view = render(<StudentAssignmentsTab classroom={classroom} isActive />, { wrapper: AppMessageProvider })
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

  it('first-time view: auto-shows instructions modal', async () => {
    const unviewed = makeAssignment({ doc: null })
    searchParamsMap.set('assignmentId', 'asgn-1')
    mockFetchAssignments([unviewed])

    render(
      <StudentAssignmentsTab
        classroom={classroom}
        selectedAssignmentId={searchParamsMap.get('assignmentId') ?? null}
      />
    )

    // Modal should auto-appear for first-time view with assignment description
    await waitFor(() => {
      expect(screen.getByText('Write an essay')).toBeInTheDocument()
    })
    // Modal heading "Instructions" + action bar button "Instructions" = 2 matches
    expect(screen.getAllByText('Instructions').length).toBeGreaterThanOrEqual(1)
  })

  it('Instructions button reopens modal for viewed assignment', async () => {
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

    // Wait for the Instructions button to appear
    await waitFor(() => {
      expect(screen.getByRole('button', { name: 'Instructions', hidden: true })).toBeInTheDocument()
    })

    // Click the Instructions button
    fireEvent.click(screen.getByRole('button', { name: 'Instructions' }))

    // Modal should now be visible
    expect(screen.getByRole('dialog', { name: 'Instructions' })).toBeInTheDocument()
    expect(screen.getByText('Write an essay')).toBeInTheDocument()
  })

  it('closing modal dismisses it', async () => {
    const unviewed = makeAssignment({ doc: null })
    searchParamsMap.set('assignmentId', 'asgn-1')
    mockFetchAssignments([unviewed])

    render(
      <StudentAssignmentsTab
        classroom={classroom}
        selectedAssignmentId={searchParamsMap.get('assignmentId') ?? null}
      />
    )

    // Wait for modal
    await waitFor(() => {
      expect(screen.getByText('Write an essay')).toBeInTheDocument()
    })

    // Close via the dialog header button
    fireEvent.click(screen.getByRole('button', { name: 'Close' }))

    // Modal should be gone
    await waitFor(() => {
      expect(screen.queryByText('Write an essay')).not.toBeInTheDocument()
    })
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
      expect(screen.getByRole('button', { name: 'Instructions' })).toBeInTheDocument()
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
      expect(screen.getByRole('button', { name: 'Instructions' })).toBeInTheDocument()
    })
    expect(screen.queryByRole('button', { name: 'Unsubmit' })).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Submit' })).not.toBeInTheDocument()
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
    expect(screen.queryByText(/days overdue/i)).not.toBeInTheDocument()
  })
})
