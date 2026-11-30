import { beforeEach, describe, expect, it, vi } from 'vitest'
import { act, cleanup, fireEvent, render as renderComponent, screen, waitFor } from '@testing-library/react'
import { TooltipProvider } from '@/ui'
import TeacherBlueprintsPage from '@/app/teacher/blueprints/page'
import { fetchJSONWithCache, invalidateCachedJSONMatching } from '@/lib/request-cache'
import { COURSE_BLUEPRINT_PACKAGE_MAX_BYTES } from '@/lib/contracts/course-blueprint-package'

const render: typeof renderComponent = (ui, options) => renderComponent(ui, {
  wrapper: ({ children }) => <TooltipProvider>{children}</TooltipProvider>,
  ...options,
})

const mockPush = vi.fn()
let searchParamsMap = new Map<string, string>()

vi.mock('next/navigation', () => ({
  useRouter: () => ({ push: mockPush }),
  useSearchParams: () => ({
    get: (key: string) => searchParamsMap.get(key) ?? null,
  }),
}))

vi.mock('@/components/PageLayout', () => ({
  PageLayout: ({ children }: any) => <div>{children}</div>,
  PageContent: ({ children }: any) => <div>{children}</div>,
  PageActionBar: ({ primary, actions = [] }: any) => (
    <div>
      {primary}
      {actions.map((action: any) => (
        <button key={action.id} type="button" onClick={action.onSelect} disabled={action.disabled}>
          {action.label}
        </button>
      ))}
    </div>
  ),
}))

vi.mock('@/components/CreateBlueprintModal', () => ({
  CreateBlueprintModal: ({
    isOpen,
    onSuccess,
  }: {
    isOpen: boolean
    onSuccess: (blueprint: typeof blueprintOneDetail) => void | Promise<void>
  }) => (
    isOpen ? (
      <div role="dialog" aria-label="Create Course Blueprint">
        <button type="button" onClick={() => onSuccess(blueprintOneDetail)}>
          Complete Blueprint creation
        </button>
      </div>
    ) : null
  ),
}))

vi.mock('@/components/CreateClassroomModal', () => ({
  CreateClassroomModal: ({ isOpen, onSuccess }: { isOpen: boolean; onSuccess: (classroom: any) => void }) => (
    isOpen ? (
      <div role="dialog" aria-label="Create Classroom">
        Create Classroom
        <button type="button" onClick={() => onSuccess({ id: 'classroom-new' })}>
          Complete Classroom creation
        </button>
      </div>
    ) : null
  ),
}))

vi.mock('@/components/CourseBlueprintPurgeDialog', () => ({
  CourseBlueprintPurgeDialog: ({
    courseBlueprintTitle,
    onCompleted,
  }: {
    courseBlueprintTitle: string
    onCompleted: () => void
  }) => (
    <div role="dialog" aria-label={`Delete ${courseBlueprintTitle}?`}>
      <p>
        Linked Classrooms are kept, but their Blueprint connection is removed.
        This cannot be undone.
      </p>
      <button type="button" onClick={onCompleted}>Confirm permanent deletion</button>
    </div>
  ),
}))

vi.mock('@/components/Spinner', () => ({
  Spinner: () => <div>Loading…</div>,
}))

vi.mock('@/lib/request-cache', () => ({
  fetchJSONWithCache: vi.fn((_key: string, load: () => Promise<unknown>) => load()),
  invalidateCachedJSON: vi.fn(),
  invalidateCachedJSONMatching: vi.fn(),
  prefetchJSON: vi.fn(),
}))

const blueprintList = [
  {
    id: 'b-1',
    title: 'Blueprint One',
    subject: '',
    grade_level: '',
    course_code: '',
  },
  {
    id: 'b-2',
    title: 'Blueprint Two',
    subject: 'Computer Science',
    grade_level: 'Grade 11',
    course_code: 'ICS3U',
  },
]

const blueprintDetail = {
  id: 'b-2',
  teacher_id: 'teacher-1',
  authority_mode: 'pika',
  title: 'Blueprint Two',
  subject: 'Computer Science',
  grade_level: 'Grade 11',
  course_code: 'ICS3U',
  term_template: '',
  overview_markdown: 'Overview',
  outline_markdown: 'Outline',
  resources_markdown: 'Resources',
  gradebook_use_weights: true,
  gradebook_assignments_weight: 65,
  gradebook_tests_weight: 35,
  planned_site_slug: null,
  planned_site_published: false,
  planned_site_config: {
    overview: true,
    outline: true,
    resources: true,
    assignments: true,
    tests: true,
    lesson_plans: true,
  },
  assignments: [],
  assessments: [],
  lesson_templates: [],
  materials: [],
  surveys: [],
  linked_classrooms: [
    {
      id: 'c-9',
      title: 'Semester 2',
      class_code: 'ABC123',
      theme_color: 'blue',
      term_label: null,
      actual_site_slug: null,
      actual_site_published: false,
      archived_at: null,
      created_at: '2026-01-01T00:00:00Z',
      updated_at: '2026-01-01T00:00:00Z',
    },
  ],
}

const blueprintOneDetail = {
  ...blueprintDetail,
  id: 'b-1',
  title: 'Blueprint One',
  subject: '',
  grade_level: '',
  course_code: '',
  linked_classrooms: [],
}

function proposalFixture(id: string, revision: number) {
  return {
    id,
    source_kind: 'ai',
    target_kind: 'blueprint',
    target_classroom_id: null,
    status: 'ready',
    base_blueprint_revision: revision,
    base_classroom_revision: null,
    applied_blueprint_revision: null,
    applied_classroom_revision: null,
    operations_json: [],
    diff_json: { summary: { update: 1 } },
    created_at: '2026-08-17T00:00:00.000Z',
  }
}

function mergeSuggestionResponse(title: string): Response {
  return jsonResponse({
    suggestion_set: {
      classroom_id: 'c-9',
      classroom_title: 'Semester 2',
      classroom_revision: 2,
      blueprint_id: 'b-2',
      blueprint_revision: 4,
      generated_at: '2026-08-17T00:00:00.000Z',
      suggestions: [{
        area: 'overview',
        title,
        summary: `${title} summary`,
        items: [],
      }],
    },
  })
}

function jsonResponse(body: unknown, ok = true): Response {
  return {
    ok,
    json: async () => body,
  } as Response
}

function openSection(workspace: 'Content' | 'Updates' | 'Settings', section: string | RegExp) {
  fireEvent.click(screen.getByRole('tab', { name: workspace }))
  fireEvent.click(screen.getByRole('tab', { name: section }))
}

describe('TeacherBlueprintsPage', () => {
  beforeEach(() => {
    searchParamsMap = new Map([
      ['blueprint', 'b-2'],
      ['fromClassroom', 'c-9'],
    ])
    mockPush.mockClear()
    vi.mocked(fetchJSONWithCache).mockImplementation((_key, load) => load())
    vi.mocked(invalidateCachedJSONMatching).mockClear()
    vi.stubGlobal('fetch', vi.fn((input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input)
      const method = init?.method || 'GET'
      if (url === '/api/auth/me') {
        return Promise.resolve(jsonResponse({ user: { id: 'teacher-1', email: 'teacher@example.com', role: 'teacher' } }))
      }
      if (url === '/api/teacher/course-blueprints' && method === 'GET') {
        return Promise.resolve(jsonResponse({ blueprints: blueprintList }))
      }
      if (url === '/api/teacher/course-blueprints/b-1' && method === 'GET') {
        return Promise.resolve(jsonResponse({ blueprint: blueprintOneDetail }))
      }
      if (url === '/api/teacher/course-blueprints/b-2' && method === 'GET') {
        return Promise.resolve(jsonResponse({ blueprint: blueprintDetail }))
      }
      if (url === '/api/teacher/course-blueprints/b-2' && method === 'PATCH') {
        return Promise.resolve(jsonResponse({ blueprint: blueprintDetail }))
      }
      if (url === '/api/teacher/course-blueprints/b-2' && method === 'DELETE') {
        return Promise.resolve(jsonResponse({ success: true }))
      }
      if (
        url === '/api/teacher/course-blueprints/b-2/merge-suggestions?classroomId=c-9'
        && method === 'GET'
      ) {
        return Promise.resolve(jsonResponse({
          suggestion_set: {
            classroom_id: 'c-9',
            classroom_title: 'Semester 2',
            classroom_revision: 2,
            blueprint_id: 'b-2',
            blueprint_revision: 4,
            generated_at: '2026-07-29T00:00:00.000Z',
            suggestions: [],
          },
        }))
      }
      if (url === '/api/teacher/course-blueprints/b-1' && method === 'DELETE') {
        return Promise.resolve(jsonResponse({ success: true }))
      }
      return Promise.reject(new Error(`Unexpected fetch: ${url}`))
    }) as any)
  })

  afterEach(() => {
    vi.unstubAllGlobals()
    cleanup()
  })

  it('recovers a failed cold list without presenting empty or selection onboarding', async () => {
    searchParamsMap.clear()
    const defaultFetch = vi.mocked(fetch).getMockImplementation()!
    let reads = 0
    let resolveRetry!: (response: Response) => void
    const pendingRetry = new Promise<Response>((resolve) => { resolveRetry = resolve })
    vi.mocked(fetch).mockImplementation((input, init) => {
      if (String(input) === '/api/teacher/course-blueprints') {
        reads += 1
        return reads === 1 ? Promise.resolve(jsonResponse({ error: 'private database exception' }, false)) : pendingRetry
      }
      return defaultFetch(input, init)
    })
    render(<TeacherBlueprintsPage />)
    const retry = await screen.findByRole('button', { name: 'Retry course blueprint list' })
    expect(screen.getByRole('alert')).toHaveTextContent('Could not load course blueprints')
    expect(screen.queryByText('private database exception')).toBeNull()
    expect(screen.queryByText('No course blueprints yet.')).toBeNull()
    expect(screen.queryByText('Select a course blueprint to edit its course package.')).toBeNull()
    retry.focus()
    act(() => {
      fireEvent.click(retry)
      fireEvent.click(retry)
    })
    expect(screen.getByRole('region', { name: 'Course blueprint list' })).toHaveFocus()
    expect(screen.getByRole('status')).toHaveAttribute('aria-busy', 'true')
    await waitFor(() => expect(reads).toBe(2))
    expect(invalidateCachedJSONMatching).toHaveBeenCalledWith('teacher-blueprints:')
    await act(async () => resolveRetry(jsonResponse({ blueprints: blueprintList })))
    expect(await screen.findByRole('heading', { name: 'Blueprint One' })).toBeInTheDocument()
    expect(reads).toBe(2)
  })

  it('shows empty onboarding only after a successful empty list', async () => {
    searchParamsMap.clear()
    const defaultFetch = vi.mocked(fetch).getMockImplementation()!
    vi.mocked(fetch).mockImplementation((input, init) => String(input) === '/api/teacher/course-blueprints'
      ? Promise.resolve(jsonResponse({ blueprints: [] })) : defaultFetch(input, init))
    render(<TeacherBlueprintsPage />)
    expect(await screen.findByText('No course blueprints yet.')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Retry course blueprint list' })).toBeNull()
  })

  it('retries the selected missing detail and keeps the independent list error', async () => {
    const defaultFetch = vi.mocked(fetch).getMockImplementation()!
    let detailReads = 0
    vi.mocked(fetch).mockImplementation((input, init) => {
      const url = String(input)
      if (url === '/api/teacher/course-blueprints') return Promise.resolve(jsonResponse({ error: 'list unavailable' }, false))
      if (url === '/api/teacher/course-blueprints/b-2') {
        detailReads += 1
        return detailReads === 1 ? Promise.reject(new Error('private detail error')) : defaultFetch(input, init)
      }
      return defaultFetch(input, init)
    })
    render(<TeacherBlueprintsPage />)
    const retry = await screen.findByRole('button', { name: 'Retry selected course blueprint' })
    expect(screen.queryByText('Select a course blueprint to edit its course package.')).toBeNull()
    expect(screen.queryByText('private detail error')).toBeNull()
    retry.focus()
    act(() => {
      fireEvent.click(retry)
      fireEvent.click(retry)
    })
    expect(screen.getByRole('region', { name: 'Selected course blueprint' })).toHaveFocus()
    expect(await screen.findByRole('heading', { name: 'Blueprint Two' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Retry course blueprint list' })).toBeInTheDocument()
    expect(detailReads).toBe(2)
  })

  it('keeps the selected-detail error when retrying its failed list', async () => {
    const defaultFetch = vi.mocked(fetch).getMockImplementation()!
    let listReads = 0
    vi.mocked(fetch).mockImplementation((input, init) => {
      const url = String(input)
      if (url === '/api/teacher/course-blueprints') {
        listReads += 1
        if (listReads === 1) return Promise.resolve(jsonResponse({}, false))
      }
      if (url === '/api/teacher/course-blueprints/b-2') return Promise.resolve(jsonResponse({}, false))
      return defaultFetch(input, init)
    })
    render(<TeacherBlueprintsPage />)
    await screen.findByRole('button', { name: 'Retry selected course blueprint' })
    fireEvent.click(await screen.findByRole('button', { name: 'Retry course blueprint list' }))
    expect(await screen.findByRole('button', { name: /Blueprint One/ })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Retry selected course blueprint' })).toBeInTheDocument()
    expect(screen.queryByText('Select a course blueprint to edit its course package.')).toBeNull()
  })

  it('keeps a successful preferred detail available when its list read fails', async () => {
    const defaultFetch = vi.mocked(fetch).getMockImplementation()!
    vi.mocked(fetch).mockImplementation((input, init) => String(input) === '/api/teacher/course-blueprints'
      ? Promise.reject(new Error('list unavailable')) : defaultFetch(input, init))
    render(<TeacherBlueprintsPage />)
    expect(await screen.findByRole('heading', { name: 'Blueprint Two' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Retry course blueprint list' })).toBeInTheDocument()
    expect(screen.queryByText('No course blueprints yet.')).toBeNull()
  })

  it('retains operation feedback, rows, editor DOM, dirty sections and tab during warm list recovery', async () => {
    const defaultFetch = vi.mocked(fetch).getMockImplementation()!
    let listReads = 0
    let detailReads = 0
    let resolveRetry!: (response: Response) => void
    const pendingRetry = new Promise<Response>((resolve) => { resolveRetry = resolve })
    vi.mocked(fetch).mockImplementation((input, init) => {
      const url = String(input)
      if (url === '/api/teacher/course-blueprints/b-2/export') return Promise.resolve(jsonResponse({ error: 'Blueprint Two export failed' }, false))
      if (url === '/api/teacher/course-blueprints/b-2') detailReads += 1
      if (url === '/api/teacher/course-blueprints') {
        listReads += 1
        if (listReads === 2) return Promise.reject(new Error('warm list unavailable'))
        if (listReads === 3) return pendingRetry
      }
      return defaultFetch(input, init)
    })
    const view = render(<TeacherBlueprintsPage />)
    await screen.findByRole('heading', { name: 'Blueprint Two' })
    fireEvent.click(screen.getByRole('button', { name: 'Export Course Package' }))
    expect(await screen.findByText('Blueprint Two export failed')).toBeInTheDocument()
    openSection('Content', 'Outline')
    fireEvent.change(screen.getByRole('textbox', { name: 'Outline Markdown' }), { target: { value: 'Unsaved outline' } })
    openSection('Settings', 'Course Details')
    const title = screen.getByRole('textbox', { name: 'Title' })
    fireEvent.change(title, { target: { value: 'Unsaved title' } })
    searchParamsMap.delete('blueprint')
    view.rerender(<TeacherBlueprintsPage />)
    const retry = await screen.findByRole('button', { name: 'Retry course blueprint list' })
    expect(screen.getByText('Blueprint Two export failed')).toBeInTheDocument()
    fireEvent.click(retry)
    await waitFor(() => expect(listReads).toBe(3))
    expect(screen.getByRole('button', { name: /Blueprint One/ })).toBeInTheDocument()
    expect(screen.getByRole('textbox', { name: 'Title' })).toBe(title)
    expect(screen.getByText('Blueprint Two export failed')).toBeInTheDocument()
    expect(title).toHaveValue('Unsaved title')
    expect(screen.getByRole('tab', { name: 'Settings' })).toHaveAttribute('aria-selected', 'true')
    await act(async () => resolveRetry(jsonResponse({}, false)))
    expect(screen.getByRole('button', { name: 'Retry course blueprint list' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: /Blueprint One/ })).toBeInTheDocument()
    expect(screen.getByRole('textbox', { name: 'Title' })).toBe(title)
    expect(screen.getByText('Blueprint Two export failed')).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Retry course blueprint list' }))
    await waitFor(() => expect(screen.queryByRole('button', { name: 'Retry course blueprint list' })).toBeNull())
    expect(listReads).toBe(4)
    expect(screen.getByRole('textbox', { name: 'Title' })).toBe(title)
    expect(screen.getByText('Blueprint Two export failed')).toBeInTheDocument()
    expect(detailReads).toBe(1)
    openSection('Content', 'Outline')
    expect(screen.getByRole('textbox', { name: 'Outline Markdown' })).toHaveValue('Unsaved outline')
    const unload = new Event('beforeunload', { cancelable: true })
    window.dispatchEvent(unload)
    expect(unload.defaultPrevented).toBe(true)
  })

  it.each(['success', 'failure'] as const)('ignores late selected-detail retry %s and finalization after selecting another Blueprint', async (outcome) => {
    const defaultFetch = vi.mocked(fetch).getMockImplementation()!
    let aReads = 0
    let settleA!: (response: Response) => void
    let settleB!: (response: Response) => void
    const delayedA = new Promise<Response>((resolve) => { settleA = resolve })
    const delayedB = new Promise<Response>((resolve) => { settleB = resolve })
    vi.mocked(fetch).mockImplementation((input, init) => {
      if (String(input) === '/api/teacher/course-blueprints/b-2') {
        aReads += 1
        return aReads === 1 ? Promise.resolve(jsonResponse({}, false)) : delayedA
      }
      if (String(input) === '/api/teacher/course-blueprints/b-1') return delayedB
      return defaultFetch(input, init)
    })
    render(<TeacherBlueprintsPage />)
    fireEvent.click(await screen.findByRole('button', { name: 'Retry selected course blueprint' }))
    await waitFor(() => expect(aReads).toBe(2))
    fireEvent.click(screen.getByRole('button', { name: /Blueprint One/ }))
    await act(async () => settleA(outcome === 'success' ? jsonResponse({ blueprint: blueprintDetail }) : jsonResponse({}, false)))
    expect(screen.getByText('Loading course blueprint')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Retry selected course blueprint' })).toBeNull()
    expect(screen.queryByRole('heading', { name: 'Blueprint Two' })).toBeNull()
    await act(async () => settleB(jsonResponse({ blueprint: blueprintOneDetail })))
    expect(await screen.findByRole('heading', { name: 'Blueprint One' })).toBeInTheDocument()
  })

  it('clears previous Blueprint operation feedback when selecting a different Blueprint', async () => {
    const defaultFetch = vi.mocked(fetch).getMockImplementation()!
    vi.mocked(fetch).mockImplementation((input, init) => String(input) === '/api/teacher/course-blueprints/b-2/export'
      ? Promise.resolve(jsonResponse({ error: 'Blueprint Two export failed' }, false)) : defaultFetch(input, init))
    render(<TeacherBlueprintsPage />)
    await screen.findByRole('heading', { name: 'Blueprint Two' })
    fireEvent.click(screen.getByRole('button', { name: 'Export Course Package' }))
    expect(await screen.findByText('Blueprint Two export failed')).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: /Blueprint One/ }))
    await screen.findByRole('heading', { name: 'Blueprint One' })
    expect(screen.queryByText('Blueprint Two export failed')).toBeNull()
  })


  it('clears previous Blueprint operation feedback from a failed save when selecting a different Blueprint', async () => {
    const defaultFetch = vi.mocked(fetch).getMockImplementation()!
    vi.mocked(fetch).mockImplementation((input, init) => String(input) === '/api/teacher/course-blueprints/b-2' && init?.method === 'PATCH'
      ? Promise.resolve(jsonResponse({ error: 'Blueprint Two save failed' }, false)) : defaultFetch(input, init))
    render(<TeacherBlueprintsPage />)
    await screen.findByRole('heading', { name: 'Blueprint Two' })
    openSection('Settings', 'Course Details')
    fireEvent.click(screen.getByRole('button', { name: 'Save Details' }))
    expect(await screen.findByText('Blueprint Two save failed')).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: /Blueprint One/ }))
    await screen.findByRole('heading', { name: 'Blueprint One' })
    expect(screen.queryByText('Blueprint Two save failed')).toBeNull()
  })

  it('selects the blueprint from the query param and shows workflow-oriented package actions', async () => {
    render(<TeacherBlueprintsPage />)

    await waitFor(() => {
      expect(screen.getByRole('heading', { name: 'Blueprint Two' })).toBeInTheDocument()
    })

    expect(screen.getByText('Course Blueprints')).toBeInTheDocument()
    expect(screen.getByText('Build, publish, export, and reuse course packages.')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Create course blueprint' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Import Course Package' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Create classroom from blueprint' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Export Course Package' })).toBeInTheDocument()
    expect(screen.getByText('Course blueprint saved from Semester 2. Review it here, then use it for another classroom or export the course package.')).toBeInTheDocument()
    openSection('Settings', 'Course Details')
    expect(screen.getByText('Portable Course Package')).toBeInTheDocument()
    expect(screen.getByText(/Exports a .course-package.tar file with manifest.json and editable Markdown files./)).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Quizzes' })).toBeNull()
    fireEvent.click(screen.getByRole('tab', { name: 'Content' }))
    expect(screen.getByRole('tab', { name: 'Materials' })).toBeInTheDocument()
    expect(screen.getByRole('tab', { name: 'Surveys' })).toBeInTheDocument()
    openSection('Settings', 'Grading')
    expect(screen.getByText('Reusable Gradebook Setup')).toBeInTheDocument()
    expect(screen.getByDisplayValue('65')).toBeInTheDocument()
    expect(screen.getByDisplayValue('35')).toBeInTheDocument()
    expect(fetchJSONWithCache).toHaveBeenCalledWith(
      'teacher-blueprints:teacher-1:list',
      expect.any(Function),
      20_000,
    )
    expect(fetchJSONWithCache).toHaveBeenCalledWith(
      'teacher-blueprints:teacher-1:detail:b-2',
      expect.any(Function),
      20_000,
    )
  })

  it('exposes workspace tabs and moves focus with arrow keys', async () => {
    render(<TeacherBlueprintsPage />)
    await waitFor(() => expect(screen.getByRole('heading', { name: 'Blueprint Two' })).toBeInTheDocument())

    const overview = screen.getByRole('tab', { name: 'Overview' })
    const content = screen.getByRole('tab', { name: 'Content' })
    expect(overview).toHaveAttribute('aria-selected', 'true')
    expect(overview).toHaveAttribute('aria-controls', 'blueprint-overview-panel')
    overview.focus()
    fireEvent.keyDown(overview, { key: 'ArrowRight' })
    expect(content).toHaveFocus()
    expect(content).toHaveAttribute('aria-selected', 'true')
    expect(screen.getByRole('tabpanel', { name: 'Content' })).toHaveAttribute(
      'aria-labelledby', 'blueprint-content-tab',
    )
  })

  it('reviews and rejects a proposed guidance edit without saving it', async () => {
    render(<TeacherBlueprintsPage />)
    await waitFor(() => expect(screen.getByRole('heading', { name: 'Blueprint Two' })).toBeInTheDocument())
    fireEvent.click(screen.getByRole('tab', { name: 'Authoring Guidance' }))
    fireEvent.click(screen.getByRole('button', { name: 'Markdown source' }))
    const field = screen.getByRole('textbox', { name: 'Course expectations Markdown' })
    fireEvent.change(field, { target: { value: 'Use consistent examples.' } })
    fireEvent.click(screen.getByRole('button', { name: 'Review changes' }))
    expect(screen.getByRole('heading', { name: 'Review guidance changes' })).toBeInTheDocument()
    expect(screen.getByText('Use consistent examples.')).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Reject changes' }))
    expect(field).toHaveValue('')
    expect(screen.getByRole('button', { name: 'Review changes' })).toBeDisabled()
  })

  it('carries the signed saved-guidance preview into a proposal after teacher edits', async () => {
    const defaultFetch = vi.mocked(fetch).getMockImplementation()
    vi.mocked(fetch).mockImplementation((input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input)
      if (url === '/api/teacher/course-blueprints/b-2/ai/suggest' && init?.method === 'POST') {
        return Promise.resolve(jsonResponse({ suggestion: {
          target: 'tests', content: 'Original test draft', draft_provenance_token: 'signed-token',
          original_content_sha256: 'a'.repeat(64),
          guidance: {
            target: 'tests', blueprint_revision: 4, unit_exception_id: null, unit_label: null,
            rules_markdown: 'Saved course rules', trial: false,
          },
        } }))
      }
      if (url === '/api/teacher/course-blueprints/b-2/ai/apply' && init?.method === 'POST') {
        return Promise.resolve(jsonResponse({ proposal: proposalFixture('ai', 4) }))
      }
      if (url === '/api/teacher/course-blueprints/b-2/proposals') {
        return Promise.resolve(jsonResponse({ proposals: [] }))
      }
      return defaultFetch!(input, init)
    })

    render(<TeacherBlueprintsPage />)
    await waitFor(() => expect(screen.getByRole('heading', { name: 'Blueprint Two' })).toBeInTheDocument())
    openSection('Content', 'AI Drafting')
    fireEvent.change(screen.getByRole('combobox', { name: 'Draft Section' }), { target: { value: 'tests' } })
    fireEvent.click(screen.getByRole('button', { name: 'Draft Preview' }))
    await waitFor(() => expect(screen.getByText('Preview: Tests')).toBeInTheDocument())
    fireEvent.change(screen.getByRole('textbox', { name: 'Draft preview Markdown' }), {
      target: { value: 'Teacher-edited test draft' },
    })
    fireEvent.click(screen.getByRole('button', { name: 'Propose Change' }))
    await waitFor(() => expect(vi.mocked(fetch)).toHaveBeenCalledWith(
      '/api/teacher/course-blueprints/b-2/ai/apply',
      expect.objectContaining({ method: 'POST' }),
    ))
    const applyCall = vi.mocked(fetch).mock.calls.find(([input]) =>
      String(input) === '/api/teacher/course-blueprints/b-2/ai/apply')
    const payload = JSON.parse(String(applyCall?.[1]?.body))
    expect(payload).toEqual(expect.objectContaining({
      target: 'tests',
      content: 'Teacher-edited test draft',
      original_content_sha256: 'a'.repeat(64),
      draft_provenance_token: 'signed-token',
      expected_blueprint_revision: 4,
    }))
  })

  it.each(['section', 'unit', 'workspace', 'content-tab', 'back', 'preview', 'direction'] as const)('reconciles a committed proposal after changing the drafting %s', async change => {
    const defaultFetch = vi.mocked(fetch).getMockImplementation()!
    const unitId = '11111111-1111-4111-8111-111111111111'
    let resolveApply!: (response: Response) => void
    let committed = false
    const pendingApply = new Promise<Response>(resolve => { resolveApply = resolve })
    vi.mocked(fetch).mockImplementation((input, init) => {
      const url = String(input)
      if (url === '/api/teacher/course-blueprints/b-2' && (!init?.method || init.method === 'GET')) return Promise.resolve(jsonResponse({ blueprint: {
        ...blueprintDetail, authoring_guidance: { course_expectations_markdown: '', assignment_guidance_markdown: '', test_guidance_markdown: '',
          unit_exceptions: [{ id: unitId, unit_label: 'Unit One', assignment_guidance_markdown: '', test_guidance_markdown: '' }] },
      } }))
      if (url.endsWith('/ai/suggest')) return Promise.resolve(jsonResponse({ suggestion: {
        target: 'tests', content: 'A saved-guidance test draft', draft_provenance_token: 'signed-token', original_content_sha256: 'a'.repeat(64),
        guidance: { target: 'tests', blueprint_revision: 4, unit_exception_id: null, unit_label: null, rules_markdown: 'Saved rules', trial: false },
      } }))
      if (url.endsWith('/ai/apply')) return pendingApply
      if (url === '/api/teacher/course-blueprints/b-2/proposals') return Promise.resolve(jsonResponse({ proposals: committed ? [proposalFixture('committed', 4)] : [] }))
      return defaultFetch(input, init)
    })
    render(<TeacherBlueprintsPage />)
    await screen.findByRole('heading', { name: 'Blueprint Two' })
    openSection('Content', 'AI Drafting')
    fireEvent.change(screen.getByRole('combobox', { name: 'Draft Section' }), { target: { value: 'tests' } })
    fireEvent.click(screen.getByRole('button', { name: 'Draft Preview' }))
    await screen.findByText('Preview: Tests')
    fireEvent.click(screen.getByRole('button', { name: 'Propose Change' }))
    await waitFor(() => expect(vi.mocked(fetch).mock.calls.some(([url]) => String(url).endsWith('/ai/apply'))).toBe(true))
    const readsBefore = vi.mocked(fetch).mock.calls.filter(([url]) => String(url).endsWith('/b-2/proposals')).length
    if (change === 'section' || change === 'unit') {
      fireEvent.change(screen.getByRole('combobox', { name: change === 'section' ? 'Draft Section' : 'Unit guidance' }), { target: { value: change === 'section' ? 'outline' : unitId } })
    } else if (change === 'workspace') openSection('Settings', 'Course Details')
    else if (change === 'content-tab') fireEvent.click(screen.getByRole('tab', { name: 'Outline' }))
    else if (change === 'back') {
      window.history.replaceState(null, '', '/teacher/blueprints?section=overview')
      fireEvent.popState(window)
    } else if (change === 'direction') fireEvent.change(screen.getByRole('textbox', { name: 'Direction' }), { target: { value: 'New direction after proposing' } })
    else fireEvent.change(screen.getByRole('textbox', { name: 'Draft preview Markdown' }), { target: { value: 'Newer teacher-edited preview' } })
    await act(async () => { committed = true; resolveApply(jsonResponse({ proposal: proposalFixture('committed', 4) })) })
    await waitFor(() => expect(vi.mocked(fetch).mock.calls.filter(([url]) => String(url).endsWith('/b-2/proposals')).length).toBe(readsBefore + 1))
    if (change === 'workspace') expect(screen.getByRole('tab', { name: 'Course Details' })).toHaveAttribute('aria-selected', 'true')
    else if (change === 'content-tab' || change === 'back') expect(screen.getByRole('tab', { name: change === 'back' ? 'Overview' : 'Outline' })).toHaveAttribute('aria-selected', 'true')
    else {
      expect(screen.getByRole('tab', { name: 'AI Drafting' })).toHaveAttribute('aria-selected', 'true')
      expect(screen.getByRole('combobox', { name: 'Draft Section' })).toHaveValue(change === 'section' ? 'outline' : 'tests')
      if (change === 'unit') expect(screen.getByRole('combobox', { name: 'Unit guidance' })).toHaveValue(unitId)
      if (change === 'preview') expect(screen.getByRole('textbox', { name: 'Draft preview Markdown' })).toHaveValue('Newer teacher-edited preview')
      if (change === 'direction') expect(screen.getByRole('textbox', { name: 'Direction' })).toHaveValue('New direction after proposing')
    }
    openSection('Updates', /^Proposals/)
    expect(await screen.findByText('ai changes')).toBeInTheDocument()
  })

  it.each([
    {},
    { suggestion: { target: 'analyze', content: '', analysis: { missing: [], suggestions: 'bad' } } },
    { suggestion: { target: 'analyze', content: '', analysis: { missing: [] } } },
  ])('shows a recoverable error for malformed copilot responses', async (payload) => {
    const defaultFetch = vi.mocked(fetch).getMockImplementation()!
    vi.mocked(fetch).mockImplementation((input, init) => String(input).endsWith('/ai/suggest')
      ? Promise.resolve(jsonResponse(payload)) : defaultFetch(input, init))
    render(<TeacherBlueprintsPage />)
    await screen.findByRole('heading', { name: 'Blueprint Two' })
    openSection('Content', 'AI Drafting')
    fireEvent.click(screen.getByRole('button', { name: 'Review Course Blueprint' }))
    expect(await screen.findByText(/response was invalid.*try again/i)).toBeInTheDocument()
    expect(screen.queryByText('Completeness Review')).not.toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Review Course Blueprint' })).toBeEnabled()
  })

  it('ignores an old blueprint copilot response after switching owners', async () => {
    const defaultFetch = vi.mocked(fetch).getMockImplementation()!
    let resolveSuggestion!: (response: Response) => void
    const pending = new Promise<Response>((resolve) => { resolveSuggestion = resolve })
    let resolveNewSuggestion!: (response: Response) => void
    const pendingNew = new Promise<Response>((resolve) => { resolveNewSuggestion = resolve })
    vi.mocked(fetch).mockImplementation((input, init) => String(input) === '/api/teacher/course-blueprints/b-2/ai/suggest'
      ? pending : String(input) === '/api/teacher/course-blueprints/b-1/ai/suggest' ? pendingNew : defaultFetch(input, init))
    render(<TeacherBlueprintsPage />)
    await screen.findByRole('heading', { name: 'Blueprint Two' })
    openSection('Content', 'AI Drafting')
    fireEvent.click(screen.getByRole('button', { name: 'Review Course Blueprint' }))
    fireEvent.click(screen.getByRole('button', { name: /Blueprint One/ }))
    await screen.findByRole('heading', { name: 'Blueprint One' })
    openSection('Content', 'AI Drafting')
    fireEvent.click(screen.getByRole('button', { name: 'Review Course Blueprint' }))
    await act(async () => resolveSuggestion(jsonResponse({ suggestion: { target: 'analyze', content: '', analysis: { missing: ['OLD BLUEPRINT'], suggestions: [], counts: { assignments: 0, tests: 0, lesson_templates: 0, materials: 0, surveys: 0 } } } })))
    expect(screen.queryByText(/OLD BLUEPRINT/)).not.toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Working...' })).toBeDisabled()
    await act(async () => resolveNewSuggestion(jsonResponse({ suggestion: { target: 'analyze', content: '', analysis: { missing: ['NEW BLUEPRINT'], suggestions: [], counts: { assignments: 0, tests: 0, lesson_templates: 0, materials: 0, surveys: 0 } } } })))
    expect(screen.getByText(/NEW BLUEPRINT/)).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Review Course Blueprint' })).toBeEnabled()
  })

  it('discards an in-flight draft when the requested section changes', async () => {
    const defaultFetch = vi.mocked(fetch).getMockImplementation()!
    let resolveSuggestion!: (response: Response) => void
    const pending = new Promise<Response>((resolve) => { resolveSuggestion = resolve })
    vi.mocked(fetch).mockImplementation((input, init) => String(input).endsWith('/ai/suggest') ? pending : defaultFetch(input, init))
    render(<TeacherBlueprintsPage />)
    await screen.findByRole('heading', { name: 'Blueprint Two' })
    openSection('Content', 'AI Drafting')
    fireEvent.click(screen.getByRole('button', { name: 'Draft Preview' }))
    fireEvent.change(screen.getByRole('combobox', { name: 'Draft Section' }), { target: { value: 'outline' } })
    await act(async () => resolveSuggestion(jsonResponse({ suggestion: { target: 'overview', content: 'Old draft', analysis: { missing: [], suggestions: [], counts: { assignments: 0, tests: 0, lesson_templates: 0, materials: 0, surveys: 0 } } } })))
    expect(screen.queryByText('Preview: Overview')).not.toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Draft Preview' })).toBeEnabled()
  })

  it('reuses one import key when the same course package is retried', async () => {
    const view = render(<TeacherBlueprintsPage />)

    await waitFor(() => {
      expect(screen.getByRole('heading', { name: 'Blueprint Two' })).toBeInTheDocument()
    })

    const fetchMock = vi.mocked(fetch)
    const fileInput = view.container.querySelector<HTMLInputElement>('input[type="file"]')
    expect(fileInput).not.toBeNull()
    const file = new File(['bundle'], 'course-package.tar', { type: 'application/x-tar' })
    Object.defineProperty(file, 'arrayBuffer', {
      value: async () => new TextEncoder().encode('bundle').buffer,
    })

    fetchMock.mockResolvedValueOnce(jsonResponse({ error: 'Temporary import failure' }, false))
    fireEvent.change(fileInput!, { target: { files: [file] } })
    expect(await screen.findByText('Temporary import failure')).toBeInTheDocument()

    fetchMock.mockResolvedValueOnce(jsonResponse({ blueprint: blueprintDetail }))
    fireEvent.change(fileInput!, { target: { files: [file] } })

    await waitFor(() => {
      const importCalls = fetchMock.mock.calls.filter(([url]) => (
        String(url) === '/api/teacher/course-blueprints/import'
      ))
      expect(importCalls).toHaveLength(2)
    })
    const importCalls = fetchMock.mock.calls.filter(([url]) => (
      String(url) === '/api/teacher/course-blueprints/import'
    ))
    expect((importCalls[0][1]?.headers as Record<string, string>)['Idempotency-Key']).toBe(
      (importCalls[1][1]?.headers as Record<string, string>)['Idempotency-Key'],
    )
  })

  it('rejects an oversized TAR from the package picker before reading it', async () => {
    const view = render(<TeacherBlueprintsPage />)
    await screen.findByRole('heading', { name: 'Blueprint Two' })
    const fileInput = view.container.querySelector<HTMLInputElement>('input[type="file"]')!
    const file = new File([], 'oversized.course-package.tar', { type: 'application/x-tar' })
    const read = vi.fn(async () => new ArrayBuffer(0))
    Object.defineProperties(file, {
      size: { value: COURSE_BLUEPRINT_PACKAGE_MAX_BYTES + 1 },
      arrayBuffer: { value: read },
    })
    const fetchMock = vi.mocked(fetch)
    fetchMock.mockClear()

    fireEvent.change(fileInput, { target: { files: [file] } })

    expect(await screen.findByText(/exceeds the 8 MiB format limit/)).toBeInTheDocument()
    expect(read).not.toHaveBeenCalled()
    expect(fetchMock.mock.calls.some(([url]) => String(url) === '/api/teacher/course-blueprints/import')).toBe(false)
    expect(screen.getByRole('button', { name: 'Import Course Package' })).toBeEnabled()
  })

  it('explains a non-JSON delivery limit and keeps the same key when the TAR is retried', async () => {
    const view = render(<TeacherBlueprintsPage />)
    await screen.findByRole('heading', { name: 'Blueprint Two' })
    const fileInput = view.container.querySelector<HTMLInputElement>('input[type="file"]')!
    const bytes = new Uint8Array(5 * 1024 * 1024)
    bytes.set([0, 255, 127])
    const file = new File([bytes], 'within-format.course-package.tar', { type: 'application/x-tar' })
    Object.defineProperty(file, 'arrayBuffer', { value: async () => bytes.buffer })
    const fetchMock = vi.mocked(fetch)
    fetchMock.mockResolvedValueOnce(new Response('FUNCTION_PAYLOAD_TOO_LARGE', { status: 413 }))
    fireEvent.change(fileInput, { target: { files: [file] } })
    expect(await screen.findByText(/too large to upload directly/)).toBeInTheDocument()

    fetchMock.mockResolvedValueOnce(jsonResponse({ blueprint: blueprintDetail }))
    fireEvent.change(fileInput, { target: { files: [file] } })
    const importCalls = () => fetchMock.mock.calls.filter(([url]) => String(url) === '/api/teacher/course-blueprints/import')
    await waitFor(() => expect(importCalls()).toHaveLength(2))
    const [first, retry] = importCalls().map(([, init]) => init)
    expect(first?.body).toBe(bytes.buffer)
    expect(retry?.body).toBe(bytes.buffer)
    expect((first?.headers as Record<string, string>)['Idempotency-Key'])
      .toBe((retry?.headers as Record<string, string>)['Idempotency-Key'])
    expect(screen.queryByText(/too large to upload directly/)).not.toBeInTheDocument()
  })

  it('normalizes JSON retry identity and resets it after changed content and success', async () => {
    const view = render(<TeacherBlueprintsPage />)

    await waitFor(() => {
      expect(screen.getByRole('heading', { name: 'Blueprint Two' })).toBeInTheDocument()
    })

    const fetchMock = vi.mocked(fetch)
    const fileInput = view.container.querySelector<HTMLInputElement>('input[type="file"]')
    expect(fileInput).not.toBeNull()
    const bundle = { manifest: { version: '5', title: 'Imported course' }, files: {} }
    const changedBundle = { manifest: { version: '5', title: 'Changed course' }, files: {} }
    const createJsonFile = (contents: unknown, formatted = false) => {
      const file = new File([], 'course-package.json', { type: 'application/json' })
      Object.defineProperty(file, 'text', {
        value: async () => JSON.stringify(contents, null, formatted ? 2 : undefined),
      })
      return file
    }
    const importCalls = () => fetchMock.mock.calls.filter(([url]) => (
      String(url) === '/api/teacher/course-blueprints/import'
    ))
    const importFile = async (file: File, response: Response, expectedCalls: number) => {
      fetchMock.mockResolvedValueOnce(response)
      fireEvent.change(fileInput!, { target: { files: [file] } })
      await waitFor(() => expect(importCalls()).toHaveLength(expectedCalls))
      await waitFor(() => {
        expect(screen.getByRole('button', { name: 'Import Course Package' })).not.toBeDisabled()
      })
    }

    await importFile(
      createJsonFile(bundle, true),
      jsonResponse({ error: 'Temporary import failure' }, false),
      1,
    )
    await importFile(
      createJsonFile(bundle),
      jsonResponse({ error: 'Temporary import failure' }, false),
      2,
    )
    await importFile(
      createJsonFile(changedBundle),
      jsonResponse({ blueprint: blueprintDetail }),
      3,
    )
    await importFile(
      createJsonFile(changedBundle),
      jsonResponse({ blueprint: blueprintDetail }),
      4,
    )

    const calls = importCalls()
    const keys = calls.map(([, init]) => (
      (init?.headers as Record<string, string>)['Idempotency-Key']
    ))
    expect(calls[0][1]?.body).toBe(JSON.stringify(bundle))
    expect(calls[1][1]?.body).toBe(JSON.stringify(bundle))
    expect(keys[0]).toBe(keys[1])
    expect(keys[2]).not.toBe(keys[1])
    expect(keys[3]).not.toBe(keys[2])
  })

  it('disables package import while the current request is pending', async () => {
    let resolveImport!: (response: Response) => void
    const pendingImport = new Promise<Response>((resolve) => {
      resolveImport = resolve
    })
    const view = render(<TeacherBlueprintsPage />)

    await waitFor(() => {
      expect(screen.getByRole('heading', { name: 'Blueprint Two' })).toBeInTheDocument()
    })

    const fetchMock = vi.mocked(fetch)
    const fileInput = view.container.querySelector<HTMLInputElement>('input[type="file"]')
    const file = new File(['bundle'], 'course-package.tar', { type: 'application/x-tar' })
    Object.defineProperty(file, 'arrayBuffer', {
      value: async () => new TextEncoder().encode('bundle').buffer,
    })
    fetchMock.mockReturnValueOnce(pendingImport)

    fireEvent.change(fileInput!, { target: { files: [file] } })

    expect(await screen.findByRole('button', { name: 'Importing Course Package...' })).toBeDisabled()
    fireEvent.change(fileInput!, { target: { files: [file] } })
    expect(fetchMock.mock.calls.filter(([url]) => (
      String(url) === '/api/teacher/course-blueprints/import'
    ))).toHaveLength(1)

    await act(async () => {
      resolveImport(jsonResponse({ error: 'Temporary import failure' }, false))
    })
    expect(await screen.findByRole('button', { name: 'Import Course Package' })).not.toBeDisabled()
  })

  it('clears the previous editor until an imported Blueprint detail loads', async () => {
    let resolveImportedDetail!: (response: Response) => void
    const pendingImportedDetail = new Promise<Response>((resolve) => {
      resolveImportedDetail = resolve
    })
    const defaultFetch = vi.mocked(fetch).getMockImplementation()
    vi.mocked(fetch).mockImplementation((input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input)
      const method = init?.method || 'GET'
      if (url === '/api/teacher/course-blueprints/import' && method === 'POST') {
        return Promise.resolve(jsonResponse({ blueprint: blueprintOneDetail }))
      }
      if (url === '/api/teacher/course-blueprints/b-1' && method === 'GET') {
        return pendingImportedDetail
      }
      return defaultFetch!(input, init)
    })

    const view = render(<TeacherBlueprintsPage />)
    await waitFor(() => expect(screen.getByRole('heading', { name: 'Blueprint Two' })).toBeInTheDocument())

    const fileInput = view.container.querySelector<HTMLInputElement>('input[type="file"]')
    const file = new File(['bundle'], 'course-package.tar', { type: 'application/x-tar' })
    Object.defineProperty(file, 'arrayBuffer', {
      value: async () => new TextEncoder().encode('bundle').buffer,
    })
    fireEvent.change(fileInput!, { target: { files: [file] } })

    await waitFor(() => expect(screen.queryByRole('textbox', { name: 'Title' })).toBeNull())
    expect(screen.queryByRole('button', { name: 'Save Details' })).toBeNull()

    await act(async () => {
      resolveImportedDetail(jsonResponse({ blueprint: blueprintOneDetail }))
    })
    await waitFor(() => expect(screen.getByRole('heading', { name: 'Blueprint One' })).toBeInTheDocument())
  })

  it('ignores an older Blueprint list response after import reloads the list', async () => {
    let resolveInitialList!: (response: Response) => void
    const pendingInitialList = new Promise<Response>((resolve) => {
      resolveInitialList = resolve
    })
    let listRequestCount = 0
    vi.stubGlobal('fetch', vi.fn((input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input)
      const method = init?.method || 'GET'
      if (url === '/api/auth/me') {
        return Promise.resolve(jsonResponse({ user: { id: 'teacher-1', email: 'teacher@example.com', role: 'teacher' } }))
      }
      if (url === '/api/teacher/course-blueprints' && method === 'GET') {
        listRequestCount += 1
        return listRequestCount === 1
          ? pendingInitialList
          : Promise.resolve(jsonResponse({ blueprints: blueprintList }))
      }
      if (url === '/api/teacher/course-blueprints/import' && method === 'POST') {
        return Promise.resolve(jsonResponse({ blueprint: blueprintOneDetail }))
      }
      if (url === '/api/teacher/course-blueprints/b-1' && method === 'GET') {
        return Promise.resolve(jsonResponse({ blueprint: blueprintOneDetail }))
      }
      if (url === '/api/teacher/course-blueprints/b-2' && method === 'GET') {
        return Promise.resolve(jsonResponse({ blueprint: blueprintDetail }))
      }
      return Promise.reject(new Error(`Unexpected fetch: ${url}`))
    }) as any)

    const view = render(<TeacherBlueprintsPage />)
    await waitFor(() => expect(screen.getByRole('heading', { name: 'Blueprint Two' })).toBeInTheDocument())
    expect(screen.getByRole('button', { name: 'Import Course Package' })).not.toBeDisabled()

    const fileInput = view.container.querySelector<HTMLInputElement>('input[type="file"]')
    const file = new File(['bundle'], 'course-package.tar', { type: 'application/x-tar' })
    Object.defineProperty(file, 'arrayBuffer', {
      value: async () => new TextEncoder().encode('bundle').buffer,
    })
    fireEvent.change(fileInput!, { target: { files: [file] } })

    await waitFor(() => expect(screen.getByRole('heading', { name: 'Blueprint One' })).toBeInTheDocument())
    expect(screen.getByRole('button', { name: /Blueprint One/ })).toBeInTheDocument()

    await act(async () => {
      resolveInitialList(jsonResponse({ blueprints: [blueprintList[1]] }))
      await pendingInitialList
    })

    expect(screen.getByRole('heading', { name: 'Blueprint One' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: /Blueprint One/ })).toBeInTheDocument()
  })

  it('clears the previous editor until a newly created Blueprint detail loads', async () => {
    let resolveCreatedDetail!: (response: Response) => void
    const pendingCreatedDetail = new Promise<Response>((resolve) => {
      resolveCreatedDetail = resolve
    })
    const defaultFetch = vi.mocked(fetch).getMockImplementation()
    vi.mocked(fetch).mockImplementation((input: RequestInfo | URL, init?: RequestInit) => {
      if (String(input) === '/api/teacher/course-blueprints/b-1' && (init?.method || 'GET') === 'GET') {
        return pendingCreatedDetail
      }
      return defaultFetch!(input, init)
    })

    render(<TeacherBlueprintsPage />)
    await waitFor(() => expect(screen.getByRole('heading', { name: 'Blueprint Two' })).toBeInTheDocument())

    fireEvent.click(screen.getByRole('button', { name: 'Create course blueprint' }))
    fireEvent.click(screen.getByRole('button', { name: 'Complete Blueprint creation' }))

    await waitFor(() => expect(screen.queryByRole('textbox', { name: 'Title' })).toBeNull())
    expect(screen.queryByRole('button', { name: 'Save Details' })).toBeNull()

    await act(async () => {
      resolveCreatedDetail(jsonResponse({ blueprint: blueprintOneDetail }))
    })
    await waitFor(() => expect(screen.getByRole('heading', { name: 'Blueprint One' })).toBeInTheDocument())
  })

  it('opens classroom change review from the archived reuse handoff', async () => {
    searchParamsMap = new Map([
      ['blueprint', 'b-2'],
      ['reviewClassroom', 'c-9'],
    ])

    render(<TeacherBlueprintsPage />)

    expect(await screen.findByRole('button', {
      name: 'Save Classroom Changes to Blueprint',
    })).toBeInTheDocument()
    expect(screen.getByDisplayValue('Semester 2')).toBeInTheDocument()
    await waitFor(() => expect(fetch).toHaveBeenCalledWith(
      '/api/teacher/course-blueprints/b-2/merge-suggestions?classroomId=c-9',
    ))
  })

  it('ignores stale detail responses after selecting a different blueprint', async () => {
    let resolveDelayedDetail: ((response: Response) => void) | undefined
    const delayedDetail = new Promise<Response>((resolve) => {
      resolveDelayedDetail = resolve
    })
    vi.stubGlobal('fetch', vi.fn((input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input)
      const method = init?.method || 'GET'
      if (url === '/api/auth/me') {
        return Promise.resolve(jsonResponse({ user: { id: 'teacher-1', email: 'teacher@example.com', role: 'teacher' } }))
      }
      if (url === '/api/teacher/course-blueprints' && method === 'GET') {
        return Promise.resolve(jsonResponse({ blueprints: blueprintList }))
      }
      if (url === '/api/teacher/course-blueprints/b-2' && method === 'GET') {
        return delayedDetail
      }
      if (url === '/api/teacher/course-blueprints/b-1' && method === 'GET') {
        return Promise.resolve(jsonResponse({ blueprint: blueprintOneDetail }))
      }
      return Promise.reject(new Error(`Unexpected fetch: ${url}`))
    }) as any)

    render(<TeacherBlueprintsPage />)

    fireEvent.click(await screen.findByRole('button', { name: /Blueprint One/ }))

    await waitFor(() => {
      expect(screen.getByRole('heading', { name: 'Blueprint One' })).toBeInTheDocument()
    })

    await act(async () => {
      resolveDelayedDetail?.(jsonResponse({ blueprint: blueprintDetail }))
      await delayedDetail
    })

    expect(screen.getByRole('heading', { name: 'Blueprint One' })).toBeInTheDocument()
    expect(screen.queryByDisplayValue('Blueprint Two')).toBeNull()
  })

  it('ignores an older proposal response after returning to the same Blueprint', async () => {
    let resolveOlderProposals!: (response: Response) => void
    const olderProposals = new Promise<Response>((resolve) => {
      resolveOlderProposals = resolve
    })
    let blueprintTwoProposalRequests = 0
    const defaultFetch = vi.mocked(fetch).getMockImplementation()
    vi.mocked(fetch).mockImplementation((input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input)
      const method = init?.method || 'GET'
      if (url === '/api/teacher/course-blueprints/b-2/proposals' && method === 'GET') {
        blueprintTwoProposalRequests += 1
        return blueprintTwoProposalRequests === 1
          ? olderProposals
          : Promise.resolve(jsonResponse({ proposals: [proposalFixture('newer', 22)] }))
      }
      if (url === '/api/teacher/course-blueprints/b-1/proposals' && method === 'GET') {
        return Promise.resolve(jsonResponse({ proposals: [] }))
      }
      return defaultFetch!(input, init)
    })

    render(<TeacherBlueprintsPage />)
    await waitFor(() => expect(screen.getByRole('heading', { name: 'Blueprint Two' })).toBeInTheDocument())

    fireEvent.click(screen.getByRole('button', { name: /Blueprint One/ }))
    await waitFor(() => expect(screen.getByRole('heading', { name: 'Blueprint One' })).toBeInTheDocument())
    fireEvent.click(screen.getByRole('button', { name: /Blueprint Two/ }))
    await waitFor(() => expect(screen.getByRole('heading', { name: 'Blueprint Two' })).toBeInTheDocument())
    openSection('Updates', /^Proposals/)

    expect(await screen.findByText(/based on Blueprint revision 22/)).toBeInTheDocument()

    await act(async () => {
      resolveOlderProposals(jsonResponse({ proposals: [proposalFixture('older', 11)] }))
      await olderProposals
    })

    expect(screen.getByText(/based on Blueprint revision 22/)).toBeInTheDocument()
    expect(screen.queryByText(/based on Blueprint revision 11/)).toBeNull()
  })

  it('ignores an older classroom comparison after starting a newer one', async () => {
    let resolveOlderSuggestions!: (response: Response) => void
    const olderSuggestions = new Promise<Response>((resolve) => {
      resolveOlderSuggestions = resolve
    })
    let suggestionRequests = 0
    const defaultFetch = vi.mocked(fetch).getMockImplementation()
    vi.mocked(fetch).mockImplementation((input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input)
      const method = init?.method || 'GET'
      if (
        url === '/api/teacher/course-blueprints/b-2/merge-suggestions?classroomId=c-9'
        && method === 'GET'
      ) {
        suggestionRequests += 1
        return suggestionRequests === 1
          ? olderSuggestions
          : Promise.resolve(mergeSuggestionResponse('Newer comparison'))
      }
      return defaultFetch!(input, init)
    })

    render(<TeacherBlueprintsPage />)
    await waitFor(() => expect(screen.getByRole('heading', { name: 'Blueprint Two' })).toBeInTheDocument())
    openSection('Updates', 'Classroom Updates')

    const compareButton = screen.getByRole('button', {
      name: 'Save Classroom Changes to Blueprint',
    })
    fireEvent.click(compareButton)
    await waitFor(() => expect(compareButton).toBeDisabled())

    fireEvent.change(screen.getByRole('combobox', { name: 'Classroom' }), {
      target: { value: '' },
    })
    fireEvent.change(screen.getByRole('combobox', { name: 'Classroom' }), {
      target: { value: 'c-9' },
    })
    fireEvent.click(compareButton)

    expect(await screen.findByText('Newer comparison')).toBeInTheDocument()

    await act(async () => {
      resolveOlderSuggestions(mergeSuggestionResponse('Older comparison'))
      await olderSuggestions
    })

    expect(screen.getByText('Newer comparison')).toBeInTheDocument()
    expect(screen.queryByText('Older comparison')).toBeNull()
  })

  it('invalidates blueprint caches before reloading after saving metadata', async () => {
    render(<TeacherBlueprintsPage />)

    await waitFor(() => {
      expect(screen.getByRole('heading', { name: 'Blueprint Two' })).toBeInTheDocument()
    })

    openSection('Settings', 'Course Details')
    fireEvent.click(screen.getByRole('button', { name: 'Save Details' }))

    await waitFor(() => {
      expect(invalidateCachedJSONMatching).toHaveBeenCalledWith('teacher-blueprints:')
    })
  })

  it('preserves an unsaved Outline while saving course details', async () => {
    render(<TeacherBlueprintsPage />)

    await waitFor(() => {
      expect(screen.getByRole('heading', { name: 'Blueprint Two' })).toBeInTheDocument()
    })

    openSection('Content', 'Outline')
    const outline = screen.getByRole('textbox', { name: 'Outline Markdown' })
    fireEvent.change(outline, { target: { value: 'Unsaved revised outline' } })
    openSection('Settings', 'Course Details')
    fireEvent.change(screen.getByRole('textbox', { name: 'Title' }), {
      target: { value: 'Updated Blueprint Two' },
    })

    expect(screen.getByRole('status')).toHaveTextContent('Unsaved')
    fireEvent.click(screen.getByRole('button', { name: 'Save Details' }))

    await waitFor(() => {
      expect(fetch).toHaveBeenCalledWith(
        '/api/teacher/course-blueprints/b-2',
        expect.objectContaining({
          method: 'PATCH',
          body: expect.stringContaining('Updated Blueprint Two'),
        }),
      )
    })
    await waitFor(() => expect(screen.getByRole('button', { name: 'Save Details' })).not.toBeDisabled())
    openSection('Content', 'Outline')
    expect(screen.getByRole('textbox', { name: 'Outline Markdown' })).toHaveValue('Unsaved revised outline')
    expect(screen.getByRole('status')).toHaveTextContent('Unsaved')
  })

  it('locks editor writes while a save can replace accepted server state', async () => {
    let resolveSave!: (response: Response) => void
    const pendingSave = new Promise<Response>((resolve) => {
      resolveSave = resolve
    })
    const defaultFetch = vi.mocked(fetch).getMockImplementation()
    vi.mocked(fetch).mockImplementation((input: RequestInfo | URL, init?: RequestInit) => {
      if (String(input) === '/api/teacher/course-blueprints/b-2' && init?.method === 'PATCH') {
        return pendingSave
      }
      return defaultFetch!(input, init)
    })

    render(<TeacherBlueprintsPage />)
    await waitFor(() => expect(screen.getByRole('heading', { name: 'Blueprint Two' })).toBeInTheDocument())

    openSection('Settings', 'Course Details')
    const title = screen.getByRole('textbox', { name: 'Title' })
    fireEvent.change(title, { target: { value: 'Saving Blueprint Two' } })
    fireEvent.click(screen.getByRole('button', { name: 'Save Details' }))

    await waitFor(() => expect(title).toBeDisabled())
    expect(screen.getByRole('button', { name: /Blueprint One/ })).toBeDisabled()
    openSection('Updates', 'Classroom Updates')
    expect(screen.getByRole('button', {
      name: 'Update Classroom from Blueprint',
    })).toBeDisabled()

    await act(async () => {
      resolveSave(jsonResponse({ blueprint: blueprintDetail }))
    })
    openSection('Settings', 'Course Details')
    await waitFor(() => expect(screen.getByRole('textbox', { name: 'Title' })).not.toBeDisabled())
  })

  it('clears the saved section without changing its accepted server value', async () => {
    let serverDetail = blueprintDetail
    const defaultFetch = vi.mocked(fetch).getMockImplementation()
    vi.mocked(fetch).mockImplementation((input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input)
      const method = init?.method || 'GET'
      if (url === '/api/teacher/course-blueprints/b-2' && method === 'PATCH') {
        const updates = JSON.parse(String(init?.body || '{}'))
        serverDetail = { ...serverDetail, ...updates }
        return Promise.resolve(jsonResponse({ blueprint: serverDetail }))
      }
      if (url === '/api/teacher/course-blueprints/b-2' && method === 'GET') {
        return Promise.resolve(jsonResponse({ blueprint: serverDetail }))
      }
      return defaultFetch!(input, init)
    })

    render(<TeacherBlueprintsPage />)
    await waitFor(() => expect(screen.getByRole('heading', { name: 'Blueprint Two' })).toBeInTheDocument())

    openSection('Settings', 'Course Details')
    fireEvent.change(screen.getByRole('textbox', { name: 'Title' }), {
      target: { value: 'Updated Blueprint Two' },
    })
    expect(screen.getByRole('status')).toHaveTextContent('Unsaved')

    fireEvent.click(screen.getByRole('button', { name: 'Save Details' }))

    await waitFor(() => expect(screen.getByRole('status')).toHaveTextContent('Saved'))
    expect(screen.getByRole('textbox', { name: 'Title' })).toHaveValue('Updated Blueprint Two')
  })

  it('keeps editing or explicitly discards changes before switching Blueprints', async () => {
    render(<TeacherBlueprintsPage />)
    await waitFor(() => expect(screen.getByRole('heading', { name: 'Blueprint Two' })).toBeInTheDocument())

    openSection('Settings', 'Course Details')
    fireEvent.change(screen.getByRole('textbox', { name: 'Title' }), {
      target: { value: 'Unsaved title' },
    })
    fireEvent.click(screen.getByRole('button', { name: /Blueprint One/ }))

    expect(screen.getByRole('dialog', { name: 'Switch Course Blueprints?' })).toBeInTheDocument()
    expect(screen.getByText(/Unsaved sections: course details/)).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Keep editing' }))
    expect(screen.getByRole('textbox', { name: 'Title' })).toHaveValue('Unsaved title')

    fireEvent.click(screen.getByRole('button', { name: /Blueprint One/ }))
    fireEvent.click(screen.getByRole('button', { name: 'Discard and switch' }))
    await waitFor(() => expect(screen.getByRole('heading', { name: 'Blueprint One' })).toBeInTheDocument())
  })

  it('requires confirmation before creating a classroom from the saved version', async () => {
    render(<TeacherBlueprintsPage />)
    await waitFor(() => expect(screen.getByRole('heading', { name: 'Blueprint Two' })).toBeInTheDocument())

    openSection('Settings', 'Course Details')
    fireEvent.change(screen.getByRole('textbox', { name: 'Title' }), {
      target: { value: 'Unsaved title' },
    })
    fireEvent.click(screen.getByRole('button', { name: 'Create classroom from blueprint' }))

    expect(screen.getByRole('dialog', { name: 'Use the saved Blueprint?' })).toBeInTheDocument()
    expect(screen.queryByRole('dialog', { name: 'Create Classroom' })).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: 'Use saved version' }))
    expect(screen.getByRole('dialog', { name: 'Create Classroom' })).toBeInTheDocument()
  })

  it('opens a newly created classroom on the combined Daily surface', async () => {
    render(<TeacherBlueprintsPage />)
    await waitFor(() => expect(screen.getByRole('heading', { name: 'Blueprint Two' })).toBeInTheDocument())

    fireEvent.click(screen.getByRole('button', { name: 'Create classroom from blueprint' }))
    fireEvent.click(screen.getByRole('button', { name: 'Complete Classroom creation' }))

    expect(mockPush).toHaveBeenCalledWith('/classrooms/classroom-new?tab=daily')
  })

  it('requires confirmation before preparing a classroom update from the saved version', async () => {
    const defaultFetch = vi.mocked(fetch).getMockImplementation()
    vi.mocked(fetch).mockImplementation((input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input)
      const method = init?.method || 'GET'
      if (
        url === '/api/teacher/course-blueprints/b-2/proposals/classrooms'
        && method === 'POST'
      ) {
        return Promise.resolve(jsonResponse({ proposal: proposalFixture('classroom-update', 4) }))
      }
      if (url === '/api/teacher/course-blueprints/b-2/proposals' && method === 'GET') {
        return Promise.resolve(jsonResponse({ proposals: [] }))
      }
      return defaultFetch!(input, init)
    })

    render(<TeacherBlueprintsPage />)
    await waitFor(() => expect(screen.getByRole('heading', { name: 'Blueprint Two' })).toBeInTheDocument())

    openSection('Settings', 'Course Details')
    fireEvent.change(screen.getByRole('textbox', { name: 'Title' }), {
      target: { value: 'Unsaved title' },
    })
    openSection('Updates', 'Classroom Updates')
    fireEvent.click(screen.getByRole('button', { name: 'Update Classroom from Blueprint' }))

    expect(screen.getByRole('dialog', {
      name: 'Update the Classroom from the saved Blueprint?',
    })).toBeInTheDocument()
    expect(fetch).not.toHaveBeenCalledWith(
      '/api/teacher/course-blueprints/b-2/proposals/classrooms',
      expect.objectContaining({ method: 'POST' }),
    )

    fireEvent.click(screen.getByRole('button', { name: 'Use saved version' }))
    await waitFor(() => expect(fetch).toHaveBeenCalledWith(
      '/api/teacher/course-blueprints/b-2/proposals/classrooms',
      expect.objectContaining({ method: 'POST' }),
    ))
  })

  it('prevents Blueprint switching while a classroom update proposal is pending', async () => {
    let resolveProposal!: (response: Response) => void
    const pendingProposal = new Promise<Response>((resolve) => {
      resolveProposal = resolve
    })
    const defaultFetch = vi.mocked(fetch).getMockImplementation()
    vi.mocked(fetch).mockImplementation((input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input)
      const method = init?.method || 'GET'
      if (
        url === '/api/teacher/course-blueprints/b-2/proposals/classrooms'
        && method === 'POST'
      ) {
        return pendingProposal
      }
      if (url === '/api/teacher/course-blueprints/b-2/proposals' && method === 'GET') {
        return Promise.resolve(jsonResponse({ proposals: [] }))
      }
      return defaultFetch!(input, init)
    })

    render(<TeacherBlueprintsPage />)
    await waitFor(() => expect(screen.getByRole('heading', { name: 'Blueprint Two' })).toBeInTheDocument())
    openSection('Updates', 'Classroom Updates')
    fireEvent.click(screen.getByRole('button', { name: 'Update Classroom from Blueprint' }))

    const blueprintOne = screen.getByRole('button', { name: /Blueprint One/ })
    await waitFor(() => expect(blueprintOne).toBeDisabled())
    fireEvent.click(blueprintOne)
    expect(screen.getByRole('heading', { name: 'Blueprint Two' })).toBeInTheDocument()

    await act(async () => {
      resolveProposal(jsonResponse({ proposal: proposalFixture('classroom-update', 4) }))
      await pendingProposal
    })

    await waitFor(() => expect(blueprintOne).not.toBeDisabled())
    expect(screen.getByRole('heading', { name: 'Blueprint Two' })).toBeInTheDocument()
  })

  it('registers unload protection only while the Blueprint has unsaved changes', async () => {
    render(<TeacherBlueprintsPage />)
    await waitFor(() => expect(screen.getByRole('heading', { name: 'Blueprint Two' })).toBeInTheDocument())

    openSection('Settings', 'Course Details')
    const cleanUnload = new Event('beforeunload', { cancelable: true })
    window.dispatchEvent(cleanUnload)
    expect(cleanUnload.defaultPrevented).toBe(false)

    const title = screen.getByRole('textbox', { name: 'Title' })
    fireEvent.change(title, { target: { value: 'Unsaved title' } })
    const dirtyUnload = new Event('beforeunload', { cancelable: true })
    window.dispatchEvent(dirtyUnload)
    expect(dirtyUnload.defaultPrevented).toBe(true)

    fireEvent.change(title, { target: { value: 'Blueprint Two' } })
    const revertedUnload = new Event('beforeunload', { cancelable: true })
    window.dispatchEvent(revertedUnload)
    expect(revertedUnload.defaultPrevented).toBe(false)
  })

  it('warns about linked classrooms before deleting the selected Blueprint', async () => {
    render(<TeacherBlueprintsPage />)

    await waitFor(() => {
      expect(screen.getByRole('heading', { name: 'Blueprint Two' })).toBeInTheDocument()
    })

    fireEvent.click(screen.getByRole('button', { name: 'Delete permanently' }))

    expect(screen.getByRole('dialog', { name: 'Delete Blueprint Two?' })).toBeInTheDocument()
    expect(screen.getByText(
      'Linked Classrooms are kept, but their Blueprint connection is removed. This cannot be undone.',
    )).toBeInTheDocument()

    fireEvent.click(screen.getByRole('button', { name: 'Confirm permanent deletion' }))
    expect(invalidateCachedJSONMatching).toHaveBeenCalledWith('teacher-blueprints:')
    expect(mockPush).toHaveBeenCalledWith('/teacher/blueprints')

    await waitFor(() => {
      expect(screen.getByRole('heading', { name: 'Blueprint One' })).toBeInTheDocument()
    })
  })

  it('keeps editing or explicitly discards changes before opening permanent deletion', async () => {
    render(<TeacherBlueprintsPage />)
    await waitFor(() => expect(screen.getByRole('heading', { name: 'Blueprint Two' })).toBeInTheDocument())

    openSection('Settings', 'Course Details')
    const title = screen.getByRole('textbox', { name: 'Title' })
    fireEvent.change(title, { target: { value: 'Unsaved title' } })
    fireEvent.click(screen.getByRole('button', { name: 'Delete permanently' }))

    expect(screen.getByRole('dialog', { name: 'Delete this Course Blueprint?' })).toBeInTheDocument()
    expect(screen.queryByRole('dialog', { name: 'Delete Blueprint Two?' })).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: 'Keep editing' }))
    expect(title).toHaveValue('Unsaved title')

    fireEvent.click(screen.getByRole('button', { name: 'Delete permanently' }))
    fireEvent.click(screen.getByRole('button', { name: 'Discard and review deletion' }))
    expect(screen.getByRole('dialog', { name: 'Delete Blueprint Two?' })).toBeInTheDocument()
  })

  it('ignores a pre-purge list response after authoritative deletion reload', async () => {
    let resolvePrePurgeList!: (response: Response) => void
    const pendingPrePurgeList = new Promise<Response>((resolve) => {
      resolvePrePurgeList = resolve
    })
    let listRequestCount = 0
    vi.stubGlobal('fetch', vi.fn((input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input)
      const method = init?.method || 'GET'
      if (url === '/api/auth/me') {
        return Promise.resolve(jsonResponse({ user: { id: 'teacher-1', email: 'teacher@example.com', role: 'teacher' } }))
      }
      if (url === '/api/teacher/course-blueprints' && method === 'GET') {
        listRequestCount += 1
        return listRequestCount === 1
          ? pendingPrePurgeList
          : Promise.resolve(jsonResponse({ blueprints: [blueprintList[0]] }))
      }
      if (url === '/api/teacher/course-blueprints/b-1' && method === 'GET') {
        return Promise.resolve(jsonResponse({ blueprint: blueprintOneDetail }))
      }
      if (url === '/api/teacher/course-blueprints/b-2' && method === 'GET') {
        return Promise.resolve(jsonResponse({ blueprint: blueprintDetail }))
      }
      return Promise.reject(new Error(`Unexpected fetch: ${url}`))
    }) as any)

    render(<TeacherBlueprintsPage />)
    await waitFor(() => expect(screen.getByRole('heading', { name: 'Blueprint Two' })).toBeInTheDocument())

    fireEvent.click(screen.getByRole('button', { name: 'Delete permanently' }))
    fireEvent.click(screen.getByRole('button', { name: 'Confirm permanent deletion' }))

    await waitFor(() => expect(screen.getByRole('heading', { name: 'Blueprint One' })).toBeInTheDocument())
    expect(screen.queryByRole('button', { name: /Blueprint Two/ })).toBeNull()

    await act(async () => {
      resolvePrePurgeList(jsonResponse({ blueprints: blueprintList }))
      await pendingPrePurgeList
    })

    expect(screen.getByRole('heading', { name: 'Blueprint One' })).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /Blueprint Two/ })).toBeNull()
  })

  it('never offers deletion for stale detail during a Blueprint selection change', async () => {
    let resolveBlueprintOne: ((response: Response) => void) | undefined
    const delayedBlueprintOne = new Promise<Response>((resolve) => {
      resolveBlueprintOne = resolve
    })
    const defaultFetch = vi.mocked(fetch).getMockImplementation()
    vi.mocked(fetch).mockImplementation((input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input)
      const method = init?.method || 'GET'
      if (url === '/api/teacher/course-blueprints/b-1' && method === 'GET') {
        return delayedBlueprintOne
      }
      return defaultFetch!(input, init)
    })

    render(<TeacherBlueprintsPage />)

    await waitFor(() => {
      expect(screen.getByRole('heading', { name: 'Blueprint Two' })).toBeInTheDocument()
    })
    fireEvent.click(screen.getByRole('button', { name: /Blueprint One/ }))

    expect(screen.queryByRole('button', { name: 'Delete permanently' })).toBeNull()
    expect(screen.queryByRole('dialog')).toBeNull()

    await act(async () => {
      resolveBlueprintOne?.(jsonResponse({ blueprint: blueprintOneDetail }))
      await delayedBlueprintOne
    })

    fireEvent.click(await screen.findByRole('button', { name: 'Delete permanently' }))
    expect(screen.getByRole('dialog', { name: 'Delete Blueprint One?' })).toBeInTheDocument()
    expect(screen.getByText(
      'Linked Classrooms are kept, but their Blueprint connection is removed. This cannot be undone.',
    )).toBeInTheDocument()

    fireEvent.click(screen.getByRole('button', { name: 'Confirm permanent deletion' }))
  })

  it('does not offer deletion while repository authority is active', async () => {
    const defaultFetch = vi.mocked(fetch).getMockImplementation()
    vi.mocked(fetch).mockImplementation((input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input)
      const method = init?.method || 'GET'
      if (url === '/api/teacher/course-blueprints/b-2' && method === 'GET') {
        return Promise.resolve(jsonResponse({
          blueprint: { ...blueprintDetail, authority_mode: 'repository' },
        }))
      }
      return defaultFetch!(input, init)
    })

    render(<TeacherBlueprintsPage />)

    await waitFor(() => {
      expect(screen.getByText(/Repository-managed/)).toBeInTheDocument()
    })
    expect(screen.queryByRole('button', { name: 'Delete permanently' })).toBeNull()
  })
})
