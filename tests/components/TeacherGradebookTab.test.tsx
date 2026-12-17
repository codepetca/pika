import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { TeacherGradebookTab } from '@/app/classrooms/[classroomId]/TeacherGradebookTab'
import { AppMessageProvider, TooltipProvider } from '@/ui'
import { createMockClassroom } from '../helpers/mocks'

// Address loading/copying has a real-hook integration suite of its own.
vi.mock('@/hooks/useGradebookEmail2', () => ({
  useGradebookEmail2: () => ({ rows: [], loading: false, error: null, reload: vi.fn() }),
}))

vi.mock('@/lib/request-cache', () => ({
  fetchJSONWithCache: vi.fn((_key: string, load: () => Promise<unknown>) => load()),
  invalidateCachedJSONMatching: vi.fn(),
}))

function gradebookResponse() {
  return {
    settings: {
      use_weights: false,
      assignments_weight: 50,
      tests_weight: 30,
    },
    categories: [
      { id: '10000000-0000-4000-8000-000000000001', name: 'Attendance', percentage: 10, default_assessment_weight: 10, position: 0, is_default: false },
      { id: '10000000-0000-4000-8000-000000000002', name: 'Term', percentage: 65, default_assessment_weight: 10, position: 1, is_default: true },
      { id: '10000000-0000-4000-8000-000000000003', name: 'Final', percentage: 25, default_assessment_weight: 10, position: 2, is_default: false },
    ],
    assessment_columns: [
      {
        assessment_id: 'assignment-1',
        assessment_type: 'assignment',
        code: 'A1',
        title: 'Essay',
        possible: 10,
        weight: 10,
        include_in_final: true,
        category_id: '10000000-0000-4000-8000-000000000002',
        category_name: 'Term',
        category_percentage: 65,
        exact_course_weight: 32.5,
        due_at: '2025-01-01T12:00:00.000Z',
        is_draft: false,
      },
      {
        assessment_id: 'test-1',
        assessment_type: 'test',
        code: 'T1',
        title: 'Test 1',
        possible: 10,
        weight: 10,
        include_in_final: true,
        category_id: '10000000-0000-4000-8000-000000000002',
        category_name: 'Term',
        category_percentage: 65,
        exact_course_weight: 32.5,
        status: 'closed',
      },
    ],
    students: [
      {
        student_id: 'student-2',
        student_email: 'grace@example.com',
        student_number: '0002',
        student_first_name: 'Grace',
        student_last_name: 'Hopper',
        assignments_earned: 6,
        assignments_possible: 10,
        assignments_percent: 60,
        tests_earned: 8,
        tests_possible: 10,
        tests_percent: 80,
        final_percent: 70,
        assessment_scores: [
          {
            assessment_id: 'assignment-1',
            assessment_type: 'assignment',
            earned: 6,
            possible: 10,
            percent: 60,
            is_graded: true,
          },
          {
            assessment_id: 'test-1',
            assessment_type: 'test',
            earned: 8,
            possible: 10,
            percent: 80,
            is_graded: true,
          },
        ],
      },
      {
        student_id: 'student-1',
        student_email: 'ada@example.com',
        student_number: '1001',
        student_first_name: 'Ada',
        student_last_name: 'Lovelace',
        assignments_earned: 8,
        assignments_possible: 10,
        assignments_percent: 80,
        tests_earned: 9,
        tests_possible: 10,
        tests_percent: 90,
        final_percent: 85,
        assessment_scores: [
          {
            assessment_id: 'assignment-1',
            assessment_type: 'assignment',
            earned: 8,
            possible: 10,
            percent: 80,
            is_graded: true,
            status: 'submitted_late',
          },
          {
            assessment_id: 'test-1',
            assessment_type: 'test',
            earned: 9,
            possible: 10,
            percent: 90,
            is_graded: true,
          },
        ],
      },
    ],
    class_summary: {
      total_students: 2,
      average_final_percent: 77.5,
      assignments: [],
      tests: [],
    },
  }
}

// GradebookTable long-roster scrolling is covered in the experience matrix browser suite.
describe('TeacherGradebookTab', () => {
  const classroom = createMockClassroom()
  let fetchMock: ReturnType<typeof vi.fn>
  let clipboardWriteText: ReturnType<typeof vi.fn>

  beforeEach(() => {
    window.localStorage.clear()
    fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => gradebookResponse(),
    })
    vi.stubGlobal('fetch', fetchMock)
    clipboardWriteText = vi.fn().mockResolvedValue(undefined)
    Object.defineProperty(navigator, 'clipboard', {
      configurable: true,
      value: { writeText: clipboardWriteText },
    })
  })

  afterEach(() => {
    vi.unstubAllGlobals()
    vi.restoreAllMocks()
  })

  function renderGradebook(sectionParam: 'grades' | 'settings', onSectionChange = vi.fn()) {
    return render(
      <AppMessageProvider>
        <TooltipProvider>
          <TeacherGradebookTab
            classroom={classroom}
            sectionParam={sectionParam}
            onSectionChange={onSectionChange}
          />
        </TooltipProvider>
      </AppMessageProvider>,
    )
  }

  function openGradebookActions() {
    const existingMenu = screen.queryByRole('menu')
    if (existingMenu) return existingMenu

    fireEvent.click(screen.getByRole('button', { name: 'Gradebook more actions' }))
    return screen.getByRole('menu')
  }

  it('keeps student Grades off by default and persists the teacher visibility switch', async () => {
    const onClassroomUpdated = vi.fn()
    fetchMock.mockImplementation(async (input: RequestInfo | URL, init?: RequestInit) => {
      if (init?.method === 'PATCH') {
        const body = JSON.parse(String(init.body))
        return {
          ok: true,
          json: async () => ({ classroom: { ...classroom, feature_visibility: body.featureVisibility } }),
        }
      }
      return { ok: true, json: async () => gradebookResponse() }
    })

    render(
      <AppMessageProvider>
        <TooltipProvider>
          <TeacherGradebookTab classroom={classroom} onClassroomUpdated={onClassroomUpdated} />
        </TooltipProvider>
      </AppMessageProvider>,
    )

    const toggle = screen.getByRole('switch', { name: 'Student grades visibility' })
    expect(toggle).toHaveAttribute('aria-checked', 'false')
    fireEvent.focus(toggle)
    expect(await screen.findByRole('tooltip')).toHaveTextContent('Show grades to students')
    fireEvent.click(toggle)

    await waitFor(() => expect(fetchMock).toHaveBeenCalledWith(
      `/api/teacher/classrooms/${classroom.id}`,
      expect.objectContaining({ method: 'PATCH' }),
    ))
    const patchCall = fetchMock.mock.calls.find(([, init]) => init?.method === 'PATCH')
    expect(JSON.parse(String(patchCall?.[1]?.body))).toMatchObject({
      featureVisibility: { student_grades: true },
    })
    await waitFor(() => expect(onClassroomUpdated).toHaveBeenCalled())
    expect(toggle).toHaveAttribute('aria-checked', 'true')
  })

  it('shows the requested visibility immediately and rolls back a failed save', async () => {
    let resolvePatch: ((response: { ok: boolean; json: () => Promise<{ error: string }> }) => void) | undefined
    fetchMock.mockImplementation(async (_input: RequestInfo | URL, init?: RequestInit) => {
      if (init?.method === 'PATCH') {
        return await new Promise((resolve) => { resolvePatch = resolve })
      }
      return { ok: true, json: async () => gradebookResponse() }
    })

    render(
      <AppMessageProvider>
        <TooltipProvider>
          <TeacherGradebookTab classroom={classroom} />
        </TooltipProvider>
      </AppMessageProvider>,
    )

    const toggle = screen.getByRole('switch', { name: 'Student grades visibility' })
    await waitFor(() => expect(toggle).not.toBeDisabled())
    fireEvent.click(toggle)

    await waitFor(() => expect(toggle).toHaveAttribute('aria-checked', 'true'))
    expect(resolvePatch).toBeTypeOf('function')
    expect(toggle).toBeDisabled()
    expect(toggle.firstElementChild).toHaveClass('bg-success-solid')

    await act(async () => {
      resolvePatch?.({ ok: false, json: async () => ({ error: 'Visibility save failed' }) })
    })

    await waitFor(() => expect(toggle).toHaveAttribute('aria-checked', 'false'))
    expect(toggle).not.toBeDisabled()
    expect(screen.getByRole('alert')).toHaveTextContent('Visibility save failed')
  })

  async function renderWeightEditor() {
    const view = renderGradebook('grades')
    await screen.findByText('Ada')
    fireEvent.click(screen.getByRole('button', { name: 'Show weights' }))
    return view
  }

  it('opens the approved compact category and assessment editors', async () => {
    renderGradebook('grades')
    await screen.findByText('Ada')
    fireEvent.click(within(openGradebookActions()).getByRole('menuitem', { name: 'Edit categories' }))
    expect(screen.getByRole('heading', { name: 'Edit categories' })).toBeInTheDocument()
    expect(screen.getByRole('textbox', { name: 'Category name for Attendance' })).toHaveValue('Attendance')
    expect(screen.queryByText('Total:')).not.toBeInTheDocument()
    expect(screen.queryByText('Default item weight')).not.toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Term is the default category' })).toHaveAttribute('aria-pressed', 'true')
    fireEvent.click(screen.getByRole('button', { name: 'Close' }))
    fireEvent.click(screen.getByRole('button', { name: 'Edit A1: Essay' }))
    expect(screen.getByRole('heading', { name: 'Edit assessment' })).toBeInTheDocument()
    expect(screen.getByRole('textbox', { name: 'Assessment title' })).toHaveValue('Essay')
    expect(screen.getByRole('combobox', { name: 'Category' })).toHaveValue('10000000-0000-4000-8000-000000000002')
    expect(screen.getByRole('textbox', { name: 'Course weight' })).toHaveValue('32.5%')
  })

  it('defaults gridlines off and persists the chosen display across remounts', async () => {
    const view = renderGradebook('grades')
    await screen.findByText('Ada')
    expect(within(openGradebookActions()).getByRole('menuitemcheckbox', { name: 'Show gridlines' })).toHaveAttribute('aria-checked', 'false')
    fireEvent.click(screen.getByRole('menuitemcheckbox', { name: 'Show gridlines' }))
    expect(screen.getByRole('row', { name: /Ada Lovelace/ }).parentElement!.className).toContain('border-b')
    expect(JSON.parse(window.localStorage.getItem('teacher-gradebook:display:v1')!)).toMatchObject({ showGridlines: true })
    view.unmount()
    renderGradebook('grades')
    await screen.findByText('Ada')
    expect(within(openGradebookActions()).getByRole('menuitemcheckbox', { name: 'Show gridlines' })).toHaveAttribute('aria-checked', 'true')
    fireEvent.click(screen.getByRole('menuitemcheckbox', { name: 'Show gridlines' }))
    expect(screen.getByRole('row', { name: /Ada Lovelace/ }).parentElement!.className).toBe('')
  })

  it('persists display preferences and exposes three weight metadata rows', async () => {
    renderGradebook('grades')
    await screen.findByText('Ada')
    expect(screen.getByRole('button', { name: 'Student Actions' })).toBeDisabled()
    expect(screen.queryByText('1001')).not.toBeInTheDocument()
    expect(screen.getByLabelText('Class Average 77.5% · Median 77.5%')).toHaveTextContent('Class Average 77.5% · Median 77.5%')
    expect(screen.queryByRole('group', { name: 'Class summary' })).not.toBeInTheDocument()
    expect(screen.getByRole('row', { name: 'Class average' })).toHaveTextContent('70%85%77.5%')
    fireEvent.click(screen.getByRole('button', { name: 'Show %' }))
    expect(screen.getByRole('row', { name: /Ada Lovelace.*8 9 85[.]0%/ })).toBeInTheDocument()
    fireEvent.click(within(openGradebookActions()).getByRole('menuitem', { name: 'Show last name in column 1' }))
    fireEvent.click(within(openGradebookActions()).getByRole('menuitemcheckbox', { name: 'Show student IDs' }))
    expect(screen.getByText('1001')).toBeInTheDocument()
    const headers = screen.getAllByRole('columnheader')
    expect(headers[1]).toHaveTextContent('Last')
    const firstResize = screen.getByRole('separator', { name: 'Resize First column' })
    fireEvent.keyDown(firstResize, { key: 'ArrowRight' })
    expect(firstResize).toHaveAttribute('aria-valuenow', '104')
    fireEvent.click(screen.getByRole('button', { name: 'Show weights' }))
    expect(screen.getByRole('row', { name: 'Category' })).toHaveTextContent('TermTerm')
    expect(screen.getByRole('row', { name: 'Weight' })).toBeInTheDocument()
    expect(screen.getByRole('row', { name: 'Course %' })).toBeInTheDocument()
    expect(screen.getByLabelText('Course weight for Essay')).toHaveTextContent('32.5%')
    expect(JSON.parse(window.localStorage.getItem('teacher-gradebook:display:v1')!)).toMatchObject({
      scoreDisplayMode: 'raw', summaryKind: 'average', lastNameFirst: true, showStudentIds: true, showWeights: true,
    })
  })

  it('remembers the compact setting after remount and restores the detailed view when toggled off', async () => {
    const view = renderGradebook('grades')
    await screen.findByText('Ada')
    fireEvent.click(within(openGradebookActions()).getByRole('menuitemcheckbox', { name: 'Ultra-compact gradebook' }))
    expect(screen.getByRole('button', { name: 'Edit A1: Essay' })).toHaveTextContent(/^A1$/)
    expect(JSON.parse(window.localStorage.getItem('teacher-gradebook:display:v1')!)).toMatchObject({ ultraCompact: true })
    view.unmount()
    renderGradebook('grades')
    await screen.findByText('Ada')
    expect(screen.getByRole('button', { name: 'Edit A1: Essay' })).toHaveTextContent(/^A1$/)
    fireEvent.click(within(openGradebookActions()).getByRole('menuitemcheckbox', { name: 'Ultra-compact gradebook' }))
    const expanded = screen.getByRole('button', { name: 'Edit A1: Essay' })
    expect(within(expanded).getByText('A1')).toBeVisible()
    expect(within(expanded).getByText('Essay')).toBeVisible()
  })

  it('hides draft assignments and tests by default and restores them when the saved toggle is off', async () => {
    const response = gradebookResponse()
    response.assessment_columns.push(
      { ...response.assessment_columns[0], assessment_id: 'assignment-draft', code: 'A2', title: 'Draft Essay', is_draft: true },
      { ...response.assessment_columns[1], assessment_id: 'test-draft', code: 'T2', title: 'Draft Test', status: 'draft' },
    )
    fetchMock.mockResolvedValue({ ok: true, json: async () => response })

    const view = renderGradebook('grades')
    await screen.findByText('Ada')
    expect(screen.getByRole('button', { name: 'Edit A1: Essay' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Edit T1: Test 1' })).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Edit A2: Draft Essay' })).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Edit T2: Draft Test' })).not.toBeInTheDocument()

    const hideItem = within(openGradebookActions()).getByRole('menuitemcheckbox', { name: 'Hide unreleased assessments' })
    expect(hideItem).toHaveAttribute('aria-checked', 'true')
    fireEvent.click(hideItem)
    expect(screen.getByRole('button', { name: 'Edit A2: Draft Essay' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Edit T2: Draft Test' })).toBeInTheDocument()
    expect(JSON.parse(window.localStorage.getItem('teacher-gradebook:display:v1')!)).toMatchObject({ hideUnreleasedAssessments: false })

    view.unmount()
    renderGradebook('grades')
    await screen.findByText('Ada')
    expect(screen.getByRole('button', { name: 'Edit A2: Draft Essay' })).toBeInTheDocument()
    expect(within(openGradebookActions()).getByRole('menuitemcheckbox', { name: 'Hide unreleased assessments' })).toHaveAttribute('aria-checked', 'false')
  })

  it('defaults to one shared compact setting and persists it while keeping zero-weight columns visible', async () => {
    const response = gradebookResponse()
    response.assessment_columns[0].weight = 0
    window.localStorage.setItem('teacher-gradebook:display:v1', JSON.stringify({ hideZeroWeightTeacher: true }))
    fetchMock.mockImplementation(async (_input: unknown, init?: RequestInit) => {
      if (init?.method === 'PATCH') {
        const body = JSON.parse(String(init.body))
        return { ok: true, json: async () => ({ classroom: { ...classroom, feature_visibility: body.featureVisibility } }) }
      }
      return { ok: true, json: async () => response }
    })
    renderGradebook('grades')
    await screen.findByText('Ada')
    const header = screen.getByRole('button', { name: 'Edit A1: Essay' }).closest('th')!
    expect(header).toHaveAttribute('data-compact-zero-weight', 'true')
    const menu = openGradebookActions()
    expect(within(menu).queryByRole('menuitemcheckbox', { name: /Hide 0-weight/ })).not.toBeInTheDocument()
    const toggle = within(menu).getByRole('menuitemcheckbox', { name: 'Compact 0-weight assessments' })
    expect(toggle).toHaveAttribute('aria-checked', 'true')
    fireEvent.click(toggle)
    await waitFor(() => expect(fetchMock).toHaveBeenCalledWith(expect.stringContaining('/api/teacher/classrooms/'), expect.objectContaining({ method: 'PATCH' })))
    await waitFor(() => expect(header).not.toHaveAttribute('data-compact-zero-weight'))
    const writes = fetchMock.mock.calls.filter(([, init]) => init?.method === 'PATCH')
    expect(writes).toHaveLength(1)
    expect(JSON.parse(String(writes[0][1].body)).featureVisibility).toMatchObject({ gradebook_compact_zero_weight_assessments: false })
    expect(screen.getByRole('button', { name: 'Edit A1: Essay' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Edit T1: Test 1' })).toBeInTheDocument()
    expect(within(openGradebookActions()).getByRole('menuitemcheckbox', { name: 'Compact 0-weight assessments' })).toHaveAttribute('aria-checked', 'false')
  })

  it('restores the compact zero-weight choice after a failed save and leaves teacher columns visible', async () => {
    fetchMock.mockImplementation(async (_input: unknown, init?: RequestInit) => init?.method === 'PATCH'
      ? { ok: false, json: async () => ({ error: 'Settings save failed' }) }
      : { ok: true, json: async () => gradebookResponse() })
    renderGradebook('grades')
    await screen.findByText('Ada')
    fireEvent.click(within(openGradebookActions()).getByRole('menuitemcheckbox', { name: 'Compact 0-weight assessments' }))
    await screen.findByText('Settings save failed')
    expect(within(openGradebookActions()).getByRole('menuitemcheckbox', { name: 'Compact 0-weight assessments' })).toHaveAttribute('aria-checked', 'true')
    expect(screen.getByRole('button', { name: 'Edit A1: Essay' })).toBeInTheDocument()
  })

  it('ignores a student-setting response after switching classrooms', async () => {
    let finishSave!: (value: unknown) => void
    const pendingSave = new Promise(resolve => { finishSave = resolve })
    fetchMock.mockImplementation(async (_input: unknown, init?: RequestInit) => init?.method === 'PATCH'
      ? pendingSave : { ok: true, json: async () => gradebookResponse() })
    const onClassroomUpdated = vi.fn()
    const tree = (current: typeof classroom) => <AppMessageProvider><TooltipProvider>
      <TeacherGradebookTab classroom={current} onClassroomUpdated={onClassroomUpdated} />
    </TooltipProvider></AppMessageProvider>
    const view = render(tree(classroom))
    await screen.findByText('Ada')
    fireEvent.click(within(openGradebookActions()).getByRole('menuitemcheckbox', { name: 'Compact 0-weight assessments' }))
    view.rerender(tree({ ...classroom, id: 'other-classroom' }))
    await act(async () => { finishSave({ ok: true, json: async () => ({ classroom: { ...classroom, feature_visibility: { ...classroom.feature_visibility, gradebook_compact_zero_weight_assessments: false } } }) }) })
    expect(onClassroomUpdated).not.toHaveBeenCalled()
    expect(within(openGradebookActions()).getByRole('menuitemcheckbox', { name: 'Compact 0-weight assessments' })).toHaveAttribute('aria-checked', 'true')
  })

  it('restores an existing maximum while production changes are paused and blocks other columns', async () => {
    const data = gradebookResponse()
    let restored = false
    fetchMock.mockImplementation(async (_url: string, init?: RequestInit) => {
      if (init?.method === 'PUT') { restored = true; return { ok: true, json: async () => ({}) } }
      return { ok: true, json: async () => ({ ...data, maximum_overrides_available: true, maximum_edits_enabled: false,
        assessment_columns: data.assessment_columns.map((column, index) => ({ ...column, source_possible: 10,
          possible: index === 0 && !restored ? 5 : 10, maximum_scale: index === 0 && !restored ? 0.5 : 1,
          is_maximum_override: index === 0 && !restored })) }) }
    })
    renderGradebook('grades')
    await screen.findByText('Ada')
    fireEvent.click(screen.getByRole('button', { name: 'Show %' }))
    expect(screen.getByRole('button', { name: 'Maximum mark for Test 1' })).toBeDisabled()
    fireEvent.click(screen.getByRole('button', { name: 'Maximum mark for Essay, overridden' }))
    expect(screen.getByRole('spinbutton', { name: 'Max mark' })).toBeDisabled()
    expect(screen.getByRole('combobox', { name: 'Existing marks' })).toBeDisabled()
    expect(screen.getByRole('button', { name: 'Save max mark' })).toBeDisabled()
    fireEvent.click(screen.getByRole('button', { name: 'Undo override' }))
    await waitFor(() => expect(screen.getByRole('spinbutton', { name: 'Max mark' })).toHaveValue(10))
    expect(screen.queryByRole('button', { name: 'Undo override' })).not.toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }))
    expect(screen.getByRole('button', { name: 'Maximum mark for Essay' })).toBeDisabled()
    const writes = fetchMock.mock.calls.filter(([, init]) => init?.method === 'PUT')
    expect(writes).toHaveLength(1)
    expect(JSON.parse(writes[0][1].body)).toMatchObject({ maximum: null, mode: 'reset', expected_maximum: 5, expected_scale: 0.5 })
  })

  it('saves a maximum with the chosen behavior and retains the dialog on failure', async () => {
    const data = gradebookResponse()
    const maximumData = { ...data, maximum_overrides_available: true, assessment_columns: data.assessment_columns.map((column) => ({ ...column, source_possible: 10, maximum_scale: 1 })) }
    fetchMock.mockImplementation(async (_url: string, init?: RequestInit) => init?.method === 'PUT'
      ? { ok: false, json: async () => ({ error: 'This maximum changed. Refresh and try again' }) }
      : { ok: true, json: async () => maximumData })
    renderGradebook('grades')
    await screen.findByText('Ada')
    fireEvent.click(screen.getByRole('button', { name: 'Show %' }))
    fireEvent.click(screen.getByRole('button', { name: 'Maximum mark for Essay' }))
    fireEvent.change(screen.getByRole('spinbutton', { name: 'Max mark' }), { target: { value: '5' } })
    fireEvent.change(screen.getByRole('combobox', { name: 'Existing marks' }), { target: { value: 'preserve_percentages' } })
    fireEvent.click(screen.getByRole('button', { name: 'Save max mark' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('This maximum changed')
    const write = fetchMock.mock.calls.find(([_url, init]) => init?.method === 'PUT')
    expect(JSON.parse(write![1].body)).toMatchObject({ maximum: 5, mode: 'preserve_percentages', expected_maximum: 10, expected_scale: 1 })
    expect(screen.getByRole('dialog', { name: 'Edit max mark' })).toBeInTheDocument()
  })

  it('supports shared keyboard row navigation and dismissal', async () => {
    renderGradebook('grades')

    expect(await screen.findByText('Ada')).toBeInTheDocument()
    const tableRegion = screen.getByRole('region', { name: 'Gradebook students' })
    expect(tableRegion).toHaveAttribute('aria-keyshortcuts', 'ArrowUp ArrowDown Home End Escape')

    fireEvent.keyDown(tableRegion, { key: 'End' })
    await waitFor(() => {
      expect(screen.getAllByRole('region', { name: 'Ada Lovelace assessment details' })).toHaveLength(2)
    })
    expect(screen.getByRole('row', { name: /Ada Lovelace.*80% 90% 85\.0%/ })).toHaveFocus()

    fireEvent.keyDown(screen.getByRole('row', { name: /Ada Lovelace.*80% 90% 85\.0%/ }), { key: 'Escape' })
    expect(screen.queryByRole('region', { name: 'Ada Lovelace assessment details' })).not.toBeInTheDocument()
  })

  it('allows the details pane to grow while retaining a usable student-name pane', async () => {
    renderGradebook('grades')
    await screen.findByText('Ada')
    fireEvent.click(screen.getByRole('row', { name: /Ada Lovelace.*80% 90% 85\.0%/ }))
    const rectSpy = vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockReturnValue({ x: 0, y: 0, top: 0, left: 0, right: 1000, bottom: 600, width: 1000, height: 600, toJSON: () => ({}) })
    try {
      const divider = screen.getByRole('separator', { name: 'Resize gradebook details' })
      fireEvent.keyDown(divider, { key: 'Home' })
      expect(divider).toHaveAttribute('aria-valuenow', '76')
      expect(divider).toHaveAttribute('aria-valuemax', '85')
      expect(screen.getAllByRole('region', { name: 'Ada Lovelace assessment details' })).toHaveLength(2)
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
      expect(screen.queryByRole('button', { name: 'Close student details' })).not.toBeInTheDocument()
      fireEvent.doubleClick(divider)
      expect(divider).toHaveAttribute('aria-valuenow', '32')
    } finally { rectSpy.mockRestore() }
  })

  it('distinguishes a cold failure from an empty gradebook and restores focus after retry', async () => {
    let attempts = 0
    let resolveRetry: (() => void) | null = null
    fetchMock.mockImplementation(() => {
      attempts += 1
      if (attempts === 1) {
        return Promise.resolve({
          ok: false,
          json: async () => ({ error: 'Gradebook service unavailable' }),
        })
      }
      return new Promise((resolve) => {
        resolveRetry = () => resolve({
          ok: true,
          json: async () => gradebookResponse(),
        })
      })
    })

    renderGradebook('grades')

    expect(await screen.findByText('Gradebook unavailable')).toBeInTheDocument()
    expect(screen.getByRole('alert')).toHaveTextContent('Gradebook service unavailable')
    expect(screen.queryByText('No students enrolled yet')).not.toBeInTheDocument()

    const retry = screen.getByRole('button', { name: 'Retry loading gradebook' })
    retry.focus()
    fireEvent.click(retry)
    expect(screen.getByRole('button', { name: 'Retrying gradebook' })).toHaveFocus()
    expect(screen.getByRole('button', { name: 'Retrying gradebook' })).toHaveAttribute(
      'aria-disabled',
      'true',
    )

    await act(async () => {
      resolveRetry?.()
    })

    expect(await screen.findByText('Ada')).toBeInTheDocument()
    expect(screen.getByRole('region', { name: 'Gradebook students' })).toHaveFocus()
  })

  it.each([false, true])('uses the visible mobile workspace when table focus fails (empty: %s)', async (empty) => {
    const originalFocus = HTMLElement.prototype.focus
    vi.spyOn(HTMLElement.prototype, 'focus').mockImplementation(function (this: HTMLElement, options) {
      if (this.getAttribute('aria-label') !== 'Gradebook students') originalFocus.call(this, options)
    })
    fetchMock.mockResolvedValueOnce({ ok: false, json: async () => ({ error: 'Unavailable' }) })
    const response = gradebookResponse()
    if (empty) response.students = []
    fetchMock.mockResolvedValueOnce({ ok: true, json: async () => response })
    renderGradebook('grades')
    const retry = await screen.findByRole('button', { name: 'Retry loading gradebook' })
    retry.focus()
    fireEvent.click(retry)
    await waitFor(() => expect(screen.getByRole('region', { name: 'Gradebook workspace' })).toHaveFocus())
    expect(screen.queryByText('Gradebook unavailable')).not.toBeInTheDocument()
  })

  it('does not autofocus a successful initial read', async () => {
    const outside = document.createElement('button')
    document.body.append(outside)
    outside.focus()
    renderGradebook('grades')
    await screen.findByText('Ada')
    expect(outside).toHaveFocus()
    outside.remove()
  })

  it('does not steal focus when an explicit retry completes after deactivation', async () => {
    let finish: ((value: unknown) => void) | undefined
    fetchMock.mockResolvedValueOnce({ ok: false, json: async () => ({ error: 'Unavailable' }) })
    fetchMock.mockImplementationOnce(() => new Promise(resolve => { finish = resolve }))
    const view = render(<AppMessageProvider><TooltipProvider><TeacherGradebookTab classroom={classroom} isActive /></TooltipProvider></AppMessageProvider>)
    const retry = await screen.findByRole('button', { name: 'Retry loading gradebook' })
    retry.focus()
    fireEvent.click(retry)
    view.rerender(<AppMessageProvider><TooltipProvider><TeacherGradebookTab classroom={classroom} isActive={false} /></TooltipProvider></AppMessageProvider>)
    const outside = document.createElement('button')
    document.body.append(outside)
    outside.focus()
    await act(async () => { finish?.({ ok: true, json: async () => gradebookResponse() }) })
    expect(outside).toHaveFocus()
    outside.remove()
  })

  it('does not carry retry focus into a different classroom', async () => {
    let finish: ((value: unknown) => void) | undefined
    fetchMock.mockResolvedValueOnce({ ok: false, json: async () => ({ error: 'Unavailable' }) })
    fetchMock.mockImplementationOnce(() => new Promise(resolve => { finish = resolve }))
    const view = renderGradebook('grades')
    const retry = await screen.findByRole('button', { name: 'Retry loading gradebook' })
    retry.focus()
    fireEvent.click(retry)
    view.rerender(<AppMessageProvider><TooltipProvider><TeacherGradebookTab classroom={createMockClassroom({ id: 'other-classroom' })} /></TooltipProvider></AppMessageProvider>)
    await screen.findByText('Ada')
    const outside = document.createElement('button')
    document.body.append(outside)
    outside.focus()
    await act(async () => { finish?.({ ok: true, json: async () => gradebookResponse() }) })
    expect(outside).toHaveFocus()
    outside.remove()
  })

  it('renders a successful empty gradebook without an error', async () => {
    const emptyResponse = gradebookResponse()
    emptyResponse.students = []
    fetchMock.mockResolvedValueOnce({
      ok: true,
      json: async () => emptyResponse,
    })

    renderGradebook('grades')

    expect(await screen.findByText('No students enrolled yet')).toBeInTheDocument()
    expect(screen.queryByText('Gradebook unavailable')).not.toBeInTheDocument()
    expect(screen.queryByRole('alert')).not.toBeInTheDocument()
  })

  it('retains the last loaded matrix when a post-save refresh fails', async () => {
    let gradebookReads = 0
    fetchMock.mockImplementation((input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input)
      if (url === '/api/teacher/gradebook' && init?.method === 'PATCH') {
        return Promise.resolve({
          ok: true,
          json: async () => ({ assessment: { gradebook_weight: 20 } }),
        })
      }
      if (url === `/api/teacher/gradebook?classroom_id=${classroom.id}`) {
        gradebookReads += 1
        if (gradebookReads !== 2 && gradebookReads !== 3) {
          return Promise.resolve({ ok: true, json: async () => gradebookResponse() })
        }
        return Promise.resolve({
          ok: false,
          json: async () => ({ error: 'Refresh failed' }),
        })
      }
      throw new Error(`Unhandled fetch: ${init?.method ?? 'GET'} ${url}`)
    })

    await renderWeightEditor()
    const weightInput = await screen.findByRole('spinbutton', { name: 'Category weight for Essay' })
    fireEvent.change(weightInput, { target: { value: '20' } })
    fireEvent.blur(weightInput)

    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Gradebook could not be refreshed. Showing the last loaded grades.',
    )
    expect(screen.getByText('Ada')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Edit A1: Essay' })).toBeInTheDocument()
    const retry = screen.getByRole('button', { name: 'Retry loading gradebook' })
    retry.focus()
    fireEvent.click(retry)

    await waitFor(() => {
      expect(screen.getByRole('button', { name: 'Retry loading gradebook' })).toHaveFocus()
    })
    expect(screen.getByRole('alert')).toHaveTextContent(
      'Gradebook could not be refreshed. Showing the last loaded grades.',
    )
    fireEvent.click(screen.getByRole('button', { name: 'Retry loading gradebook' }))

    await waitFor(() => {
      expect(screen.getByRole('region', { name: 'Gradebook students' })).toHaveFocus()
    })
    expect(screen.queryByRole('alert')).not.toBeInTheDocument()
  })

  it('saves and reloads a zero assessment weight', async () => {
    let persistedWeight = 10
    fetchMock.mockImplementation((input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input)
      if (url === '/api/teacher/gradebook' && init?.method === 'PATCH') {
        const body = JSON.parse(String(init.body)) as { gradebook_weight: number }
        persistedWeight = body.gradebook_weight
        return Promise.resolve({ ok: true, json: async () => ({ assessment: { gradebook_weight: persistedWeight } }) })
      }
      if (url === `/api/teacher/gradebook?classroom_id=${classroom.id}`) {
        const response = gradebookResponse()
        response.assessment_columns = response.assessment_columns.map((column) => (
          column.assessment_id === 'assignment-1' ? { ...column, weight: persistedWeight } : column
        ))
        return Promise.resolve({ ok: true, json: async () => response })
      }
      throw new Error(`Unhandled fetch: ${init?.method ?? 'GET'} ${url}`)
    })

    await renderWeightEditor()
    const input = await screen.findByRole('spinbutton', { name: 'Category weight for Essay' })
    fireEvent.change(input, { target: { value: '0' } })
    fireEvent.blur(input)
    await waitFor(() => expect(persistedWeight).toBe(0))
    await waitFor(() => expect(screen.getByRole('spinbutton', { name: 'Category weight for Essay' })).toHaveValue(0))
    expect(screen.queryByText('Assessment weight must be an integer 0-999')).not.toBeInTheDocument()
  })

  it('refreshes the matrix after each concurrently saved assessment weight', async () => {
    let gradebookReads = 0
    let a1Weight = 10
    let t1Weight = 10
    let resolveA1Save: (() => void) | null = null
    fetchMock.mockImplementation((input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input)
      if (url === '/api/teacher/gradebook' && init?.method === 'PATCH') {
        const body = JSON.parse(String(init.body)) as {
          assessment_id: string
          gradebook_weight: number
        }
        if (body.assessment_id === 'assignment-1') {
          return new Promise((resolve) => {
            resolveA1Save = () => {
              a1Weight = body.gradebook_weight
              resolve({ ok: true, json: async () => ({}) })
            }
          })
        }
        t1Weight = body.gradebook_weight
        return Promise.resolve({ ok: true, json: async () => ({}) })
      }
      if (url === `/api/teacher/gradebook?classroom_id=${classroom.id}`) {
        gradebookReads += 1
        const response = gradebookResponse()
        response.assessment_columns = response.assessment_columns.map((column) => ({
          ...column,
          weight: column.assessment_id === 'assignment-1' ? a1Weight : t1Weight,
        }))
        return Promise.resolve({ ok: true, json: async () => response })
      }
      throw new Error(`Unhandled fetch: ${init?.method ?? 'GET'} ${url}`)
    })

    await renderWeightEditor()
    const a1Input = await screen.findByRole('spinbutton', { name: 'Category weight for Essay' })
    const t1Input = screen.getByRole('spinbutton', { name: 'Category weight for Test 1' })
    fireEvent.change(a1Input, { target: { value: '20' } })
    fireEvent.blur(a1Input)
    await waitFor(() => expect(resolveA1Save).toEqual(expect.any(Function)))

    fireEvent.change(t1Input, { target: { value: '30' } })
    fireEvent.blur(t1Input)
    await waitFor(() => expect(gradebookReads).toBe(2))
    expect(screen.getByRole('spinbutton', { name: 'Category weight for Test 1' })).toHaveValue(30)

    await act(async () => {
      resolveA1Save?.()
    })

    await waitFor(() => expect(gradebookReads).toBe(3))
    expect(screen.getByRole('spinbutton', { name: 'Category weight for Essay' })).toHaveValue(20)
    expect(screen.getByRole('spinbutton', { name: 'Category weight for Test 1' })).toHaveValue(30)
  })

  it('serializes rapid saves for the same assessment so the newest weight persists', async () => {
    let persistedWeight = 10
    let resolveFirstSave: (() => void) | null = null
    const patchWeights: number[] = []
    fetchMock.mockImplementation((input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input)
      if (url === '/api/teacher/gradebook' && init?.method === 'PATCH') {
        const body = JSON.parse(String(init.body)) as { gradebook_weight: number }
        patchWeights.push(body.gradebook_weight)
        if (patchWeights.length === 1) {
          return new Promise((resolve) => {
            resolveFirstSave = () => {
              persistedWeight = body.gradebook_weight
              resolve({ ok: true, json: async () => ({}) })
            }
          })
        }
        persistedWeight = body.gradebook_weight
        return Promise.resolve({ ok: true, json: async () => ({}) })
      }
      if (url === `/api/teacher/gradebook?classroom_id=${classroom.id}`) {
        const response = gradebookResponse()
        response.assessment_columns = response.assessment_columns.map((column) => ({
          ...column,
          weight: column.assessment_id === 'assignment-1' ? persistedWeight : column.weight,
        }))
        return Promise.resolve({ ok: true, json: async () => response })
      }
      throw new Error(`Unhandled fetch: ${init?.method ?? 'GET'} ${url}`)
    })

    await renderWeightEditor()
    let input = await screen.findByRole('spinbutton', { name: 'Category weight for Essay' })
    fireEvent.change(input, { target: { value: '20' } })
    fireEvent.blur(input)
    await waitFor(() => expect(resolveFirstSave).toEqual(expect.any(Function)))

    input = screen.getByRole('spinbutton', { name: 'Category weight for Essay' })
    input.removeAttribute('disabled')
    fireEvent.change(input, { target: { value: '30' } })
    fireEvent.blur(input)
    expect(patchWeights).toEqual([20])

    await act(async () => {
      resolveFirstSave?.()
    })

    await waitFor(() => expect(patchWeights).toEqual([20, 30]))
    await waitFor(() => {
      expect(screen.getByRole('spinbutton', { name: 'Category weight for Essay' })).toHaveValue(30)
    })
    expect(persistedWeight).toBe(30)
  })

  it('preserves another assessment’s unsaved draft during a save refresh', async () => {
    await renderWeightEditor()
    const essay = screen.getByRole('spinbutton', { name: 'Category weight for Essay' })
    const test = screen.getByRole('spinbutton', { name: 'Category weight for Test 1' })
    fireEvent.change(test, { target: { value: '37' } })
    fireEvent.change(essay, { target: { value: '20' } })
    fireEvent.blur(essay)
    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(3))
    expect(test).toHaveValue(37)
  })

  it('keeps category drafts when saving fails and retries the same draft', async () => {
    renderGradebook('grades')
    await screen.findByText('Ada')
    fireEvent.click(within(openGradebookActions()).getByRole('menuitem', { name: 'Edit categories' }))
    fireEvent.change(screen.getByRole('textbox', { name: 'Category name for Term' }), { target: { value: 'Term work' } })
    fetchMock.mockResolvedValueOnce({ ok: false, json: async () => ({ error: 'Try again' }) })
    fireEvent.click(screen.getByRole('button', { name: 'Save categories' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('Try again')
    expect(screen.getByRole('textbox', { name: 'Category name for Term work' })).toHaveValue('Term work')
    fireEvent.click(screen.getByRole('button', { name: 'Save categories' }))
    await waitFor(() => expect(screen.queryByRole('heading', { name: 'Edit categories' })).not.toBeInTheDocument())
    const puts = fetchMock.mock.calls.filter(([, init]) => init?.method === 'PUT')
    expect(puts).toHaveLength(2)
    expect(puts[0][1].body).toEqual(puts[1][1].body)
  })

  it('disables gradebook edits for an archived classroom', async () => {
    render(<AppMessageProvider><TooltipProvider><TeacherGradebookTab classroom={{ ...classroom, archived_at: '2026-09-01T00:00:00Z' }} /></TooltipProvider></AppMessageProvider>)
    await screen.findByText('Ada')
    expect(screen.getByRole('button', { name: 'Edit A1: Essay' })).toBeDisabled()
    fireEvent.click(screen.getByRole('button', { name: 'Show weights' }))
    expect(screen.getByRole('spinbutton', { name: 'Category weight for Essay' })).toBeDisabled()
    expect(within(openGradebookActions()).getByRole('menuitem', { name: 'Edit categories' })).toBeDisabled()
  })

  it('refreshes canonical titles when returning from Classwork', async () => {
    const view = render(<AppMessageProvider><TooltipProvider><TeacherGradebookTab classroom={classroom} isActive /></TooltipProvider></AppMessageProvider>)
    await screen.findByText('Ada')
    view.rerender(<AppMessageProvider><TooltipProvider><TeacherGradebookTab classroom={classroom} isActive={false} /></TooltipProvider></AppMessageProvider>)
    const response = gradebookResponse()
    response.assessment_columns[0].title = 'Renamed in Classwork'
    fetchMock.mockResolvedValueOnce({ ok: true, json: async () => response })
    view.rerender(<AppMessageProvider><TooltipProvider><TeacherGradebookTab classroom={classroom} isActive /></TooltipProvider></AppMessageProvider>)
    expect(await screen.findByRole('button', { name: 'Edit A1: Renamed in Classwork' })).toBeInTheDocument()
  })

  it('ignores a stale classroom response after the classroom changes', async () => {
    const secondClassroom = createMockClassroom({ id: 'classroom-2', title: 'Second classroom' })
    let resolveFirst: ((value: unknown) => void) | null = null
    let resolveSecond: ((value: unknown) => void) | null = null
    fetchMock.mockImplementation((input: RequestInfo | URL) => {
      const url = String(input)
      if (url.includes(`classroom_id=${classroom.id}`)) {
        return new Promise((resolve) => { resolveFirst = resolve })
      }
      if (url.includes(`classroom_id=${secondClassroom.id}`)) {
        return new Promise((resolve) => { resolveSecond = resolve })
      }
      throw new Error(`Unhandled fetch: ${url}`)
    })

    const view = renderGradebook('grades')
    view.rerender(
      <AppMessageProvider>
        <TooltipProvider>
          <TeacherGradebookTab
            classroom={secondClassroom}
            sectionParam="grades"
            onSectionChange={vi.fn()}
          />
        </TooltipProvider>
      </AppMessageProvider>,
    )

    const secondResponse = gradebookResponse()
    secondResponse.students = secondResponse.students.map((student) => ({
      ...student,
      student_first_name: `Second ${student.student_first_name}`,
    }))
    await act(async () => {
      resolveSecond?.({ ok: true, json: async () => secondResponse })
    })
    expect(await screen.findByText('Second Ada')).toBeInTheDocument()

    await act(async () => {
      resolveFirst?.({ ok: true, json: async () => gradebookResponse() })
    })
    expect(screen.getByText('Second Ada')).toBeInTheDocument()
    expect(screen.queryByText('Ada', { exact: true })).not.toBeInTheDocument()
  })

  it('does not apply or refresh an assessment save after the classroom changes', async () => {
    const secondClassroom = createMockClassroom({ id: 'classroom-2', title: 'Second classroom' })
    let resolveSave: ((value: unknown) => void) | null = null
    fetchMock.mockImplementation((input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input)
      if (url === '/api/teacher/gradebook' && init?.method === 'PATCH') {
        return new Promise((resolve) => { resolveSave = resolve })
      }
      if (url.includes(`classroom_id=${classroom.id}`)) {
        return Promise.resolve({ ok: true, json: async () => gradebookResponse() })
      }
      if (url.includes(`classroom_id=${secondClassroom.id}`)) {
        const response = gradebookResponse()
        response.students = response.students.map((student) => ({
          ...student,
          student_first_name: `Second ${student.student_first_name}`,
        }))
        return Promise.resolve({ ok: true, json: async () => response })
      }
      throw new Error(`Unhandled fetch: ${init?.method ?? 'GET'} ${url}`)
    })

    const view = await renderWeightEditor()
    const weightInput = await screen.findByRole('spinbutton', { name: 'Category weight for Essay' })
    fireEvent.change(weightInput, { target: { value: '20' } })
    fireEvent.blur(weightInput)
    await waitFor(() => expect(resolveSave).toEqual(expect.any(Function)))

    view.rerender(
      <AppMessageProvider>
        <TooltipProvider>
          <TeacherGradebookTab
            classroom={secondClassroom}
            sectionParam="grades"
            onSectionChange={vi.fn()}
          />
        </TooltipProvider>
      </AppMessageProvider>,
    )
    expect(await screen.findByText('Second Ada')).toBeInTheDocument()

    await act(async () => {
      resolveSave?.({ ok: true, json: async () => ({ assessment: { gradebook_weight: 20 } }) })
    })

    expect(screen.getByText('Second Ada')).toBeInTheDocument()
    expect(fetchMock.mock.calls.filter(([input]) => (
      String(input) === `/api/teacher/gradebook?classroom_id=${classroom.id}`
    ))).toHaveLength(1)
  })

  it('does not close or refresh the next classroom after a delayed mark save', async () => {
    const secondClassroom = createMockClassroom({ id: 'classroom-2', title: 'Second classroom' })
    let resolveSave: ((value: unknown) => void) | null = null
    fetchMock.mockImplementation((input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input)
      if (url === '/api/teacher/gradebook/manual-scores' && init?.method === 'PUT') {
        return new Promise((resolve) => { resolveSave = resolve })
      }
      if (url.includes(`classroom_id=${classroom.id}`)) {
        return Promise.resolve({ ok: true, json: async () => gradebookResponse() })
      }
      if (url.includes(`classroom_id=${secondClassroom.id}`)) {
        const response = gradebookResponse()
        response.students = response.students.map((student) => ({
          ...student,
          student_first_name: `Second ${student.student_first_name}`,
        }))
        return Promise.resolve({ ok: true, json: async () => response })
      }
      throw new Error(`Unhandled fetch: ${init?.method ?? 'GET'} ${url}`)
    })

    const view = renderGradebook('grades')
    await screen.findByText('Ada')
    fireEvent.click(screen.getByRole('button', { name: /Edit Ada Lovelace mark for Essay/ }))
    fireEvent.change(screen.getByRole('spinbutton', { name: 'Mark earned' }), { target: { value: '9.5' } })
    fireEvent.click(screen.getByRole('button', { name: 'Save mark' }))
    await waitFor(() => expect(resolveSave).toEqual(expect.any(Function)))

    view.rerender(
      <AppMessageProvider>
        <TooltipProvider>
          <TeacherGradebookTab classroom={secondClassroom} sectionParam="grades" onSectionChange={vi.fn()} />
        </TooltipProvider>
      </AppMessageProvider>,
    )
    expect(await screen.findByText('Second Ada')).toBeInTheDocument()

    await act(async () => {
      resolveSave?.({ ok: true, json: async () => ({ saved: true }) })
    })

    expect(screen.getByText('Second Ada')).toBeInTheDocument()
    expect(fetchMock.mock.calls.filter(([input]) => (
      String(input) === `/api/teacher/gradebook?classroom_id=${classroom.id}`
    ))).toHaveLength(1)
  })

  it('does not close or refresh the next classroom after a delayed cell undo', async () => {
    const secondClassroom = createMockClassroom({ id: 'classroom-2', title: 'Second classroom' })
    let resolveUndo: ((value: unknown) => void) | null = null
    fetchMock.mockImplementation((input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input)
      if (url === '/api/teacher/gradebook/manual-scores' && init?.method === 'DELETE') {
        return new Promise((resolve) => { resolveUndo = resolve })
      }
      const response = gradebookResponse()
      if (url.includes(`classroom_id=${classroom.id}`)) {
        const ada = response.students.find((student) => student.student_id === 'student-1')
        if (!ada) throw new Error('Missing Ada fixture')
        ada.assessment_scores[0] = {
          ...ada.assessment_scores[0],
          earned: 9,
          percent: 90,
          is_manual_override: true,
          calculated_earned: 8,
        }
        return Promise.resolve({ ok: true, json: async () => response })
      }
      if (url.includes(`classroom_id=${secondClassroom.id}`)) {
        response.students = response.students.map((student) => ({
          ...student,
          student_first_name: `Second ${student.student_first_name}`,
        }))
        return Promise.resolve({ ok: true, json: async () => response })
      }
      throw new Error(`Unhandled fetch: ${init?.method ?? 'GET'} ${url}`)
    })

    const view = renderGradebook('grades')
    await screen.findByText('Ada')
    fireEvent.click(screen.getByRole('button', { name: /Edit Ada Lovelace mark for Essay: 90%, overridden/ }))
    fireEvent.click(screen.getByRole('button', { name: 'Undo override' }))
    await waitFor(() => expect(resolveUndo).toEqual(expect.any(Function)))

    view.rerender(
      <AppMessageProvider>
        <TooltipProvider>
          <TeacherGradebookTab classroom={secondClassroom} sectionParam="grades" onSectionChange={vi.fn()} />
        </TooltipProvider>
      </AppMessageProvider>,
    )
    expect(await screen.findByText('Second Ada')).toBeInTheDocument()

    await act(async () => {
      resolveUndo?.({ ok: true, json: async () => ({ deleted: true }) })
    })

    const deleteCall = fetchMock.mock.calls.find(([, init]) => init?.method === 'DELETE')
    expect(JSON.parse(String(deleteCall?.[1]?.body))).toMatchObject({ scope: 'one', classroom_id: classroom.id })
    expect(screen.getByText('Second Ada')).toBeInTheDocument()
    expect(fetchMock.mock.calls.filter(([input]) => (
      String(input) === `/api/teacher/gradebook?classroom_id=${classroom.id}`
    ))).toHaveLength(1)
  })

  it('does not close or refresh the next classroom after a delayed undo-all request', async () => {
    const secondClassroom = createMockClassroom({ id: 'classroom-2', title: 'Second classroom' })
    let resolveUndo: ((value: unknown) => void) | null = null
    fetchMock.mockImplementation((input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input)
      if (url === '/api/teacher/gradebook/manual-scores' && init?.method === 'DELETE') {
        return new Promise((resolve) => { resolveUndo = resolve })
      }
      const response = gradebookResponse()
      if (url.includes(`classroom_id=${classroom.id}`)) {
        const ada = response.students.find((student) => student.student_id === 'student-1')
        if (!ada) throw new Error('Missing Ada fixture')
        ada.is_final_override = true
        ada.calculated_final_percent = 80
        return Promise.resolve({ ok: true, json: async () => response })
      }
      if (url.includes(`classroom_id=${secondClassroom.id}`)) {
        response.students = response.students.map((student) => ({
          ...student,
          student_first_name: `Second ${student.student_first_name}`,
        }))
        return Promise.resolve({ ok: true, json: async () => response })
      }
      throw new Error(`Unhandled fetch: ${init?.method ?? 'GET'} ${url}`)
    })

    const view = renderGradebook('grades')
    await screen.findByText('Ada')
    fireEvent.click(within(openGradebookActions()).getByRole('menuitem', { name: 'Undo all overrides' }))
    fireEvent.click(screen.getByRole('button', { name: 'Undo all' }))
    await waitFor(() => expect(resolveUndo).toEqual(expect.any(Function)))

    view.rerender(
      <AppMessageProvider>
        <TooltipProvider>
          <TeacherGradebookTab classroom={secondClassroom} sectionParam="grades" onSectionChange={vi.fn()} />
        </TooltipProvider>
      </AppMessageProvider>,
    )
    expect(await screen.findByText('Second Ada')).toBeInTheDocument()

    await act(async () => {
      resolveUndo?.({ ok: true, json: async () => ({ deleted: true }) })
    })

    const deleteCall = fetchMock.mock.calls.find(([, init]) => init?.method === 'DELETE')
    expect(JSON.parse(String(deleteCall?.[1]?.body))).toEqual({ scope: 'all', classroom_id: classroom.id })
    expect(screen.getByText('Second Ada')).toBeInTheDocument()
    expect(fetchMock.mock.calls.filter(([input]) => (
      String(input) === `/api/teacher/gradebook?classroom_id=${classroom.id}`
    ))).toHaveLength(1)
  })

  it('color codes grade text by percentage band', async () => {
    const response = gradebookResponse()
    const grace = response.students.find((student) => student.student_id === 'student-2')
    if (!grace) throw new Error('Missing Grace fixture')

    grace.final_percent = 40
    grace.assessment_scores[0] = {
      ...grace.assessment_scores[0],
      earned: 1,
      percent: 10,
      is_graded: true,
    }
    grace.assessment_scores[1] = {
      ...grace.assessment_scores[1],
      earned: 7,
      percent: 70,
      is_graded: true,
    }

    fetchMock.mockResolvedValueOnce({
      ok: true,
      json: async () => response,
    })

    renderGradebook('grades')

    const graceRow = await screen.findByRole('row', { name: /Grace Hopper.*10%.*70%.*40\.0%/ })
    expect(within(graceRow).getByText('40.0%')).toHaveClass('text-danger')
    expect(within(graceRow).getByText('10%')).toHaveClass('text-danger')
    expect(within(graceRow).getByText('70%')).toHaveClass('text-text-default')

    expect(screen.getByLabelText('Class Average 62.5% · Median 62.5%')).toBeInTheDocument()
    const avgRow = screen.getByRole('row', { name: 'Class average' })
    expect(within(avgRow).getByText('45%')).toHaveClass('text-danger')
    expect(within(avgRow).getByText('80%')).toHaveClass('text-text-default')
    expect(within(avgRow).getByText('62.5%')).toHaveClass('text-warning')

    fireEvent.click(graceRow)
    const detailPanel = screen.getAllByRole('region', { name: 'Grace Hopper assessment details' })[0]
    expect(within(detailPanel).getByText('40.0%')).toHaveClass('text-danger')
    expect(within(detailPanel).getByText('10%')).toHaveClass('text-danger')
    expect(within(detailPanel).getByText('70%')).toHaveClass('text-text-default')
  })

  it('keeps menus outside the scrollable display cluster and frozen cells opaque', async () => {
    renderGradebook('grades')
    await screen.findByText('Ada')
    expect(screen.getByRole('region', { name: 'Gradebook controls' })).toHaveClass('grid', 'relative', 'z-floating')
    expect(screen.getByRole('button', { name: 'Gradebook more actions' }).closest('.fixed')).toBeNull()
    expect(screen.getByRole('columnheader', { name: 'First' })).toHaveClass('sticky', 'bg-surface-3', 'z-sticky-table')
    expect(screen.getByRole('columnheader', { name: 'Final' })).toHaveClass('sticky', 'bg-surface-3')
    expect(screen.getByRole('table')).toHaveClass('border-separate', 'border-spacing-0')
    expect(screen.getByTestId('gradebook-display-controls')).not.toContainElement(screen.getByRole('button', { name: 'Student Actions' }))
  })

  it('keeps selection while changing display settings and copies selected emails', async () => {
    renderGradebook('grades')
    await screen.findByText('Ada')
    fireEvent.click(screen.getByRole('checkbox', { name: 'Select Ada Lovelace' }))
    fireEvent.click(screen.getByRole('button', { name: '1 selected' }))
    fireEvent.click(screen.getByRole('menuitem', { name: 'Copy emails' }))
    await waitFor(() => expect(clipboardWriteText).toHaveBeenCalledWith('ada@example.com'))
    fireEvent.click(screen.getByRole('button', { name: 'Show weights' }))
    expect(screen.getByRole('checkbox', { name: 'Select Ada Lovelace' })).toBeChecked()
    expect(screen.getByRole('button', { name: '1 selected' })).toBeInTheDocument()
  })

  it('opens the categories modal for a legacy settings link', async () => {
    const onSectionChange = vi.fn()
    renderGradebook('settings', onSectionChange)
    expect(await screen.findByRole('heading', { name: 'Edit categories' })).toBeInTheDocument()
    expect(onSectionChange).toHaveBeenCalledWith('grades')
  })

})
