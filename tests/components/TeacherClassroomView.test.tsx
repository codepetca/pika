import { ApiError } from '@/lib/api-error'
import { forwardRef, useEffect, useState } from 'react'
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { TeacherClassroomView } from '@/app/classrooms/[classroomId]/TeacherClassroomView'
import { TEACHER_ASSIGNMENTS_SELECTION_EVENT, TEACHER_GRADE_UPDATED_EVENT } from '@/lib/events'
import type { ClassDay, Classroom, ClassworkMaterial, SurveyWithStats } from '@/types'
import { TooltipProvider } from '@/ui'
import { ClassDaysProvider } from '@/contexts/ClassDaysContext'

const mockAssignmentModalRender = vi.fn()
const mockExecuteRepoLightBatch = vi.fn()
const mockFetchJSONWithCache = vi.fn()
let useSummaryKeys = false
let useRealCache = false
const mockCacheTokens = new Map<string, Set<{ key: string; valid: boolean }>>()
const mockInvalidateCachedJSON = vi.fn()
const mockInvalidateGradebookForClassroom = vi.fn()
const mockFetchClassDaysForClassroom = vi.fn()
const mockToggleSelect = vi.fn()
const mockToggleSelectAll = vi.fn()
const mockClearSelection = vi.fn()
const mockSetSelection = vi.fn()
const mockShowMessage = vi.fn()
const mockUseOverlayMessage = vi.fn()
const mockIsVisibleAtNow = vi.fn(() => true)
const mockUpdateModeLayout = vi.fn()
const mockStudentSelectionState = {
  selectedIds: new Set<string>(),
  allSelected: false,
  selectedCount: 0,
}
let mockClassworkDragEnd: ((event: any) => void) | undefined
let mockWorkReadPaused = false
let mockDeferredWorkPanelStudentId: string | null = null
const mockWorkPanelGradePersistenceState = {
  hasPendingChanges: false,
  isSaving: false,
}

vi.mock('@/lib/repolight-batch', () => ({ executeRepoLightBatch: (...args: unknown[]) => mockExecuteRepoLightBatch(...args) }))

vi.mock('@dnd-kit/core', () => ({
  DndContext: ({ children, onDragEnd }: any) => { mockClassworkDragEnd = onDragEnd; return <div>{children}</div> },
  closestCenter: vi.fn(),
  KeyboardSensor: class {},
  PointerSensor: class {},
  useSensor: vi.fn(() => ({})),
  useSensors: vi.fn(() => []),
}))

vi.mock('@dnd-kit/sortable', () => ({
  arrayMove: vi.fn((items, from, to) => { const result = [...items]; result.splice(to, 0, result.splice(from, 1)[0]); return result }),
  SortableContext: ({ children }: any) => <div>{children}</div>,
  sortableKeyboardCoordinates: vi.fn(),
  useSortable: vi.fn(() => ({
    attributes: {},
    listeners: {},
    setNodeRef: vi.fn(),
    transform: null,
    transition: undefined,
    isDragging: false,
  })),
  verticalListSortingStrategy: vi.fn(),
}))

vi.mock('@dnd-kit/utilities', () => ({
  CSS: {
    Transform: {
      toString: vi.fn(() => undefined),
    },
  },
}))

vi.mock('@/ui', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/ui')>()
  return {
    ...actual,
    RefreshingIndicator: ({ label }: { label: string }) => <div role="status">{label}</div>,
    Button: ({ children, ...props }: any) => <button {...props}>{children}</button>,
    ConfirmDialog: ({ isOpen, title, description, confirmLabel = 'Confirm', cancelLabel = 'Cancel', onConfirm, onCancel, isConfirmDisabled, isCancelDisabled }: any) => (
      isOpen ? (
        <div role="dialog" aria-label={title}>
          <div>{title}</div>
          {description ? <div>{description}</div> : null}
          <button type="button" onClick={onCancel} disabled={isCancelDisabled}>{cancelLabel}</button>
          <button type="button" onClick={onConfirm} disabled={isConfirmDisabled}>{confirmLabel}</button>
        </div>
      ) : null
    ),
    ContentDialog: ({ isOpen, title, subtitle, children }: any) => (
      isOpen ? (
        <div role="dialog" aria-label={title}>
          <div>{title}</div>
          {subtitle ? <div>{subtitle}</div> : null}
          {children}
        </div>
      ) : null
    ),
    DialogPanel: ({ isOpen, children, ariaLabelledBy, className }: any) => (
      isOpen ? (
        <div role="dialog" aria-labelledby={ariaLabelledBy} className={className}>
          {children}
        </div>
      ) : null
    ),
    FormField: ({ label, children, className, labelAccessory }: any) => (
      <label className={className}>
        <span>{label}</span>
        {labelAccessory}
        {children}
      </label>
    ),
    Input: (props: any) => <input {...props} />,
    Select: ({ options = [], ...props }: any) => (
      <select {...props}>
        {options.map((option: any) => (
          <option key={option.value} value={option.value} disabled={option.disabled}>
            {option.label}
          </option>
        ))}
      </select>
    ),
    SplitButton: ({ label, onPrimaryClick, disabled, primaryButtonProps, options = [] }: any) => (
      <div>
        <button
          type="button"
          onClick={onPrimaryClick}
          disabled={disabled}
          {...primaryButtonProps}
        >
          {label}
        </button>
        {options.map((option: any) => (
          <button
            key={option.id}
            type="button"
            onClick={option.onSelect}
            disabled={option.disabled}
            aria-pressed={option.checked}
            onMouseEnter={() => option.onHoverChange?.(true)}
            onMouseLeave={() => option.onHoverChange?.(false)}
            onFocus={() => option.onHoverChange?.(true)}
            onBlur={() => option.onHoverChange?.(false)}
          >
            {option.label}
          </button>
        ))}
      </div>
    ),
    SegmentedControl: ({ ariaLabel, value, options, onChange }: any) => (
      <div role="group" aria-label={ariaLabel}>
        {options.map((option: any) => (
          <button
            key={option.value}
            type="button"
            onClick={() => onChange(option.value)}
            disabled={option.disabled}
            aria-pressed={option.value === value}
            aria-label={option.label}
          >
            {option.icon}
            {option.label}
          </button>
        ))}
      </div>
    ),
    DataTable: ({ children }: any) => <table><tbody>{children}</tbody></table>,
    DataTableBody: ({ children }: any) => <>{children}</>,
    DataTableCell: ({ children }: any) => <td>{children}</td>,
    DataTableHead: ({ children }: any) => <>{children}</>,
    DataTableHeaderCell: ({ children }: any) => <th>{children}</th>,
    DataTableRow: ({ children, ...props }: any) => <tr {...props}>{children}</tr>,
    EmptyStateRow: ({ message }: any) => <tr><td>{message}</td></tr>,
    KeyboardNavigableTable: forwardRef<HTMLDivElement, any>(function KeyboardNavigableTableMock(
      { children },
      ref,
    ) {
      return <div ref={ref}>{children}</div>
    }),
    SortableHeaderCell: ({ label, onClick }: any) => <button type="button" onClick={onClick}>{label}</button>,
    TableCard: ({ children }: any) => <div>{children}</div>,
    Tooltip: ({ children, content }: any) => (
      <span data-tooltip={typeof content === 'string' ? content : undefined}>{children}</span>
    ),
    useAppMessage: () => ({ showMessage: mockShowMessage, clearMessage: vi.fn() }),
    useOverlayMessage: (...args: any[]) => mockUseOverlayMessage(...args),
  }
})

vi.mock('@/hooks/useDelayedBusy', () => ({
  useDelayedBusy: (value: boolean) => value,
}))

vi.mock('@/hooks/useTableSelection', () => ({
  useTableSelection: () => ({
    selectedIds: mockStudentSelectionState.selectedIds,
    toggleSelect: mockToggleSelect,
    toggleSelectAll: mockToggleSelectAll,
    allSelected: mockStudentSelectionState.allSelected,
    someSelected: mockStudentSelectionState.selectedCount > 0 && !mockStudentSelectionState.allSelected,
    clearSelection: mockClearSelection,
    setSelection: mockSetSelection,
    selectedCount: mockStudentSelectionState.selectedCount,
  }),
}))

vi.mock('@/components/Spinner', () => ({
  Spinner: () => <div data-testid="spinner" />,
}))

vi.mock('@/components/AssignmentModal', () => ({
  AssignmentModal: (props: any) => {
    mockAssignmentModalRender(props)
    const { isOpen, assignment, instructionsMode = 'visual', onClose, onRequestDelete } = props
    return isOpen ? (
      <div role="dialog" data-instructions-mode={instructionsMode}>
        {assignment ? `Editing ${assignment.title}` : 'New Assignment'}
        {onRequestDelete && <button type="button" onClick={onRequestDelete}>Delete assignment</button>}
        <button type="button" onClick={onClose}>
          Close assignment modal
        </button>
      </div>
    ) : null
  },
}))

vi.mock('@/components/SortableAssignmentCard', () => ({
  SortableAssignmentCard: ({ assignment, editMode, onOpen, onEdit, onDelete, countsUnavailable }: any) => (
    <div>
      <button type="button" onClick={editMode ? onEdit : onOpen} aria-label={assignment.title}>
        {assignment.title}
      </button>
      <span data-testid={`assignment-count-${assignment.id}`}>
        {assignment.stats ? `${assignment.stats.submitted}/${assignment.stats.total_students}` : countsUnavailable ? 'Count unavailable' : 'Loading count'}
      </span>
      {editMode ? (
        <button type="button" onClick={onDelete} aria-label={`Delete ${assignment.title}`}>
          Delete
        </button>
      ) : null}
    </div>
  ),
}))

vi.mock('@/components/surveys/TeacherSurveyWorkspace', async (importOriginal) => ({
  ...await importOriginal<typeof import('@/components/surveys/TeacherSurveyWorkspace')>(),
}))

vi.mock('@/components/surveys/TeacherSurveyResultsPane', () => ({
  TeacherSurveyResultsPane: ({ survey }: any) => (
    <div data-testid="mock-survey-results-pane">
      Survey results {survey.id}
    </div>
  ),
}))

vi.mock('@/components/AssignmentArtifactsCell', () => ({
  AssignmentArtifactsCell: () => <div>Artifacts</div>,
}))

vi.mock('@/components/TeacherStudentWorkPanel', () => ({
  TeacherStudentWorkPanel: ({
    classroomId,
    assignmentId,
    studentId,
    mode,
    classPane,
    workspaceInspectorOnly = false,
    splitPaneView = 'students-grading',
    studentHeader,
    inspectorWidth,
    refreshKey = 0,
    onLayoutChange,
    onDetailsMetaChange,
    onGradeTemplateChange,
    onGradePersistenceStateChange,
    onWorkReadStateChange,
    highlightedInspectorSections = [],
  }: any) => {
    useEffect(() => {
      onWorkReadStateChange?.({ classroomId, assignmentId, studentId, writesPaused: mockWorkReadPaused || studentId === mockDeferredWorkPanelStudentId })
    }, [classroomId, assignmentId, studentId, onWorkReadStateChange, mockWorkReadPaused, mockDeferredWorkPanelStudentId])
    const [controllerDraft, setControllerDraft] = useState('Initial comment')
    useEffect(() => {
      onDetailsMetaChange?.(
        mode === 'details' || (mode === 'workspace' && splitPaneView !== 'students-grading')
          ? { studentName: `${studentId} Student`, characterCount: 17 }
          : null,
      )
    }, [mode, onDetailsMetaChange, splitPaneView, studentId])

    useEffect(() => {
      onGradeTemplateChange?.(
        (mode === 'overview' || mode === 'workspace') && studentId !== mockDeferredWorkPanelStudentId
          ? {
              assignmentId,
              studentId,
              scoreCompletion: '7',
              scoreThinking: '8',
              scoreWorkflow: '9',
              feedbackDraft: 'Use this feedback for the selected students.',
              gradeMode: 'graded',
            }
          : null,
      )
    }, [assignmentId, mode, onGradeTemplateChange, splitPaneView, studentId, mockDeferredWorkPanelStudentId])

    useEffect(() => {
      onGradePersistenceStateChange?.(mockWorkPanelGradePersistenceState)
    }, [onGradePersistenceStateChange])

    if (mode === 'workspace') {
      return (
        <div
          data-testid="teacher-work-panel"
          data-highlighted-sections={highlightedInspectorSections.join(',')}
          data-refresh-key={refreshKey}
        >
          <div data-testid="assignment-split-pane-view">{splitPaneView}</div>
          <button type="button" onClick={() => setControllerDraft('Unsaved comment')}>Stage controller draft</button>
          <output aria-label="Controller draft">{controllerDraft}</output>
          <div data-testid="assignment-workspace-inspector-width">{inspectorWidth}</div>
          <button
            type="button"
            onClick={() => onLayoutChange?.({ inspectorCollapsed: false, inspectorWidth: 61 })}
          >
            Mock resize split
          </button>
          <div>{`overview:${assignmentId}:${studentId}`}</div>
          <div key={studentId} data-testid="assignment-left-pane">
            {splitPaneView === 'content-grading' ? (
              <>
                {studentHeader}
                <div>{`work:${assignmentId}:${studentId}`}</div>
              </>
            ) : (
              workspaceInspectorOnly ? null : classPane
            )}
          </div>
          <div data-testid="assignment-right-pane">
            <textarea aria-label="Leave a comment..." defaultValue="" />
            <div>{`grading:${assignmentId}:${studentId}`}</div>
          </div>
        </div>
      )
    }

    return (
      <div
        data-testid="teacher-work-panel"
        data-highlighted-sections={highlightedInspectorSections.join(',')}
      >
        {`${mode}:${assignmentId}:${studentId}`}
      </div>
    )
  },
}))

vi.mock('@/components/PageLayout', () => ({
  ACTIONBAR_ICON_BUTTON_CLASSNAME: 'icon-button',
  ACTIONBAR_BUTTON_PRIMARY_CLASSNAME: 'primary-button',
  ACTIONBAR_ICON_BUTTON_WIDE_CLASSNAME: 'wide-button',
  PageLayout: ({ children }: any) => <div>{children}</div>,
  PageActionBar: ({ primary, trailing }: any) => (
    <div>
      {primary}
      {trailing}
    </div>
  ),
  PageContent: ({ children }: any) => <div>{children}</div>,
  PageStack: ({ children }: any) => <div>{children}</div>,
}))

vi.mock('@/components/layout', () => ({
  RightSidebarToggle: () => null,
}))

vi.mock('@/lib/assignments', async importOriginal => ({
  ...await importOriginal<typeof import('@/lib/assignments')>(),
  calculateAssignmentStatus: vi.fn(() => 'submitted_on_time'),
  getAssignmentRubricState: vi.fn((doc: any) => {
    if (!doc) return null
    const filledCount = [doc.score_completion, doc.score_thinking, doc.score_workflow]
      .filter((value) => value !== null && value !== undefined).length
    if (filledCount === 0) return 'blank'
    if (filledCount === 3) return 'complete'
    return 'partial'
  }),
  isAssignmentAlreadyReturnedWithoutResubmission: vi.fn((doc: any) => {
    if (!doc?.returned_at && !doc?.teacher_cleared_at) return false
    const returnedAt = new Date(doc.teacher_cleared_at || doc.returned_at).getTime()
    if (!doc.is_submitted || !doc.submitted_at) return true
    return new Date(doc.submitted_at).getTime() <= returnedAt
  }),
  isAssignmentScheduledForFuture: vi.fn((assignment: any) => (
    !assignment.is_draft &&
    !!assignment.released_at &&
    !mockIsVisibleAtNow(assignment.released_at)
  )),
  getAssignmentStatusIconClass: vi.fn(() => ''),
  getAssignmentStatusLabel: vi.fn(() => 'Submitted'),
  hasDraftSavedGrade: vi.fn(() => false),
}))

vi.mock('@/hooks/use-assignment-grading-layout', () => ({
  useAssignmentGradingLayout: () => ({
    layout: {
      overview: { inspectorCollapsed: false, inspectorWidth: 50 },
      details: { inspectorCollapsed: false, inspectorWidth: 64 },
    },
    updateModeLayout: mockUpdateModeLayout,
  }),
}))

vi.mock('@/lib/scheduling', async (importOriginal) => ({
  ...await importOriginal<typeof import('@/lib/scheduling')>(),
  isVisibleAtNow: (...args: any[]) => mockIsVisibleAtNow(...args),
}))

vi.mock('@/lib/request-cache', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/lib/request-cache')>()
  return {
  fetchJSON: async (input: RequestInfo | URL, options?: { init?: RequestInit }) => {
    if (useRealCache) return actual.fetchJSON(input, options)
    const url = new URL(String(input), 'http://localhost')
    if (url.searchParams.get('summary') === '1') {
      const table = url.pathname.endsWith('/assignments') ? 'assignments' : 'surveys'
      if (!useSummaryKeys) return { summary_only: true, [table]: [] }
      const key = `teacher-${table}-summary:${url.searchParams.get('classroom_id')}`
      return mockFetchJSONWithCache(key, async () => {
        const response = await fetch(input, options?.init)
        const payload = await response.json()
        if (!response.ok) throw new ApiError(response.status, payload?.error || 'Request failed')
        return payload
      })
    }
    return actual.fetchJSON(input, options)
  },
  fetchCachedJSON: (key: string, input: RequestInfo | URL, options?: { ttlMs?: number; errorMessage?: string }) =>
    useRealCache ? actual.fetchCachedJSON(key, input, options) : mockFetchJSONWithCache(
      key,
      async () => {
        const response = await fetch(input)
        const payload = await response.json()
        if (!response.ok) {
          throw new Error(payload?.error || options?.errorMessage || 'Request failed')
        }
        return payload
      },
      options?.ttlMs,
    ),
  peekCachedJSON: (key: string) => useRealCache ? actual.peekCachedJSON(key) : undefined,
  peekPendingCachedJSON: (key: string) => useRealCache ? actual.peekPendingCachedJSON(key) : undefined,
  primeCachedJSON: (...args: Parameters<typeof actual.primeCachedJSON>) => { if (useRealCache) actual.primeCachedJSON(...args) },
  beginCachedJSONRead: (key: string) => {
    if (useRealCache) return actual.beginCachedJSONRead(key)
    const token = { key, valid: true }; const tokens = mockCacheTokens.get(key) ?? new Set()
    tokens.add(token); mockCacheTokens.set(key, tokens); return token
  },
  endCachedJSONRead: (token: { key: string; valid: boolean }) => {
    if (useRealCache) return actual.endCachedJSONRead(token)
    token.valid = false; const tokens = mockCacheTokens.get(token.key); tokens?.delete(token)
    if (tokens?.size === 0) mockCacheTokens.delete(token.key)
  },
  fetchJSONWithCache: (...args: Parameters<typeof actual.fetchJSONWithCache>) => useRealCache ? actual.fetchJSONWithCache(...args) : mockFetchJSONWithCache(...args),
  invalidateCachedJSON: (key: string) => useRealCache ? actual.invalidateCachedJSON(key) : mockInvalidateCachedJSON(key),
  }
})

vi.mock('@/lib/gradebook-cache', () => ({
  invalidateGradebookForClassroom: (...args: any[]) => mockInvalidateGradebookForClassroom(...args),
}))

vi.mock('@/lib/class-days-client', () => ({
  fetchClassDaysForClassroom: (...args: any[]) => mockFetchClassDaysForClassroom(...args),
  invalidateClassDaysForClassroom: vi.fn(),
}))

vi.mock('@/hooks/use-window-size', () => ({
  useWindowSize: () => ({ width: 1440, height: 900 }),
}))

function createDeferred<T>() {
  let resolve!: (value: T) => void
  const promise = new Promise<T>((res) => {
    resolve = res
  })
  return { promise, resolve }
}

const classroom: Classroom = {
  id: 'classroom-1',
  teacher_id: 'teacher-1',
  title: 'Physics',
  class_code: 'ABC123',
  theme_color: 'blue',
  term_label: null,
  allow_enrollment: true,
  start_date: null,
  end_date: null,
  lesson_plan_visibility: 'hidden',
  archived_at: null,
  created_at: '2026-01-01T00:00:00Z',
  updated_at: '2026-01-01T00:00:00Z',
}

function makeAssignmentSummary(id: string, title: string, overrides: Record<string, unknown> = {}) {
  return {
    id,
    classroom_id: classroom.id,
    title,
    description: `${title} description`,
    instructions_markdown: `${title} instructions`,
    rich_instructions: null,
    due_at: '2026-04-20T12:00:00Z',
    position: 0,
    is_draft: false,
    released_at: '2026-04-10T12:00:00Z',
    created_by: 'teacher-1',
    created_at: '2026-04-01T12:00:00Z',
    updated_at: '2026-04-01T12:00:00Z',
    stats: { total_students: 1, submitted: 1, late: 0 },
    ...overrides,
  }
}

function makeMaterialSummary(id: string, title: string, overrides: Partial<ClassworkMaterial> = {}): ClassworkMaterial {
  return {
    id,
    classroom_id: classroom.id,
    title,
    content: { type: 'doc', content: [] },
    is_draft: false,
    released_at: '2026-04-10T12:00:00Z',
    position: 0,
    created_by: 'teacher-1',
    created_at: '2026-04-01T12:00:00Z',
    updated_at: '2026-04-01T12:00:00Z',
    ...overrides,
  }
}

function makeSurveySummary(id: string, title: string, overrides: Partial<SurveyWithStats> = {}): SurveyWithStats {
  return {
    id,
    classroom_id: classroom.id,
    title,
    status: 'draft',
    opens_at: null,
    show_results: true,
    dynamic_responses: false,
    position: 0,
    created_by: 'teacher-1',
    created_at: '2026-04-01T12:00:00Z',
    updated_at: '2026-04-01T12:00:00Z',
    stats: { total_students: 2, responded: 0, questions_count: 0 },
    ...overrides,
  }
}

function makeStudentSubmissionRow(studentId: string, overrides: Record<string, unknown> = {}) {
  return {
    student_id: studentId,
    student_email: `${studentId}@example.com`,
    student_first_name: studentId,
    student_last_name: 'Student',
    status: 'submitted_on_time',
    student_updated_at: '2026-04-10T12:00:00Z',
    artifacts: [],
    doc: {
      submitted_at: '2026-04-10T12:00:00Z',
      updated_at: '2026-04-10T12:00:00Z',
      score_completion: null,
      score_thinking: null,
      score_workflow: null,
      graded_at: null,
      returned_at: null,
      feedback_returned_at: null,
    },
    ...overrides,
  }
}

function makeAssignmentDetails(
  assignmentId: string,
  title: string,
  studentId: string,
  activeAiGradingRun: any = null,
) {
  return {
    assignment: {
      id: assignmentId,
      classroom_id: classroom.id,
      title,
      description: `${title} description`,
      instructions_markdown: `${title} instructions`,
      rich_instructions: null,
      due_at: '2026-04-20T12:00:00Z',
      position: 0,
      is_draft: false,
      released_at: '2026-04-10T12:00:00Z',
      created_by: 'teacher-1',
      created_at: '2026-04-01T12:00:00Z',
      updated_at: '2026-04-01T12:00:00Z',
    },
    students: [
      makeStudentSubmissionRow(studentId),
    ],
    active_ai_grading_run: activeAiGradingRun,
  }
}

function clearSelectionCookie() {
  document.cookie = `${encodeURIComponent(`teacherAssignmentsSelection:${classroom.id}`)}=; Path=/; Max-Age=0; SameSite=Lax`
}

function clearAssignmentWorkspaceStudentCookie(assignmentId = 'assignment-1') {
  document.cookie = `${encodeURIComponent(`pika_assignment_workspace_student:${classroom.id}:${assignmentId}`)}=; Path=/; Max-Age=0; SameSite=Lax`
}

function expectAssignmentSplitPaneIndicator({
  panes,
  iconClasses,
}: {
  panes: string
  iconClasses: string[]
}) {
  const indicator = screen.getByTestId('assignment-split-pane-indicator')
  const iconNode = screen.getByTestId('assignment-split-pane-icons')
  const svgs = Array.from(iconNode.querySelectorAll('svg'))

  expect(indicator).toHaveAttribute('data-view-panes', panes)
  expect(screen.queryByTestId('assignment-split-pane-index')).not.toBeInTheDocument()
  expect(svgs).toHaveLength(iconClasses.length)
  iconClasses.forEach((iconClass, index) => {
    expect(svgs[index]).toHaveClass(iconClass)
  })
}

function clickAssignmentLayoutToggle() {
  fireEvent.click(screen.getByRole('button', { name: /Change assignment layout:/ }))
}

function applySearchParamsUpdate(
  call: [(params: URLSearchParams) => void, { replace?: boolean } | undefined],
  initial = 'tab=assignments',
) {
  const [updater, options] = call
  const params = new URLSearchParams(initial)
  updater(params)
  return { params, options }
}

function openAddClassworkMenu() {
  fireEvent.click(screen.getByRole('button', { name: 'New classwork' }))
}

function openActionMenu(trigger: HTMLElement) {
  if (trigger.getAttribute('aria-expanded') !== 'true') {
    fireEvent.click(trigger)
  }
}

function getClassworkOrganizeAction() {
  const trailingActions = screen.getByTestId('assignment-summary-trailing-actions')
  openActionMenu(within(trailingActions).getByRole('button', { name: 'More actions' }))
  return screen.getByRole('menuitemcheckbox', { name: 'Edit classwork' })
}

function toggleClassworkOrganize() {
  fireEvent.click(getClassworkOrganizeAction())
}

function getAssignmentUtilityAction(name: 'Edit Assignment' | 'Delete Assignment') {
  const trailingActions = screen.getByTestId('assignment-workspace-trailing-actions')
  openActionMenu(within(trailingActions).getByRole('button', { name: 'More actions' }))
  return screen.getByRole('menuitem', { name })
}

async function getSelectedStudentAction(
  name:
    | 'AI Grade 1 student'
    | 'AI Grade 2 students'
    | 'Copy grade to 1 selected'
    | 'Copy grade to 2 selected'
    | `AI Grade ${string}`
    | `Analyze repos for ${number} students`
    | 'Return',
) {
  const trigger = screen.getByRole('button', { name: /Student actions/ })
  await waitFor(() => expect(trigger).toBeEnabled())
  openActionMenu(trigger)
  return screen.findByRole('menuitem', { name: new RegExp(`^${name}`) })
}

// Assignment table scroll containment is covered in the experience matrix browser suite.
describe('TeacherClassroomView', () => {
  beforeEach(() => {
    localStorage.removeItem('teacher-classwork:reverse-order:v1')
    mockAssignmentModalRender.mockReset()
    mockExecuteRepoLightBatch.mockReset()
    vi.stubGlobal('fetch', vi.fn())
    vi.stubGlobal('ResizeObserver', class {
      observe() {}
      disconnect() {}
    })
    mockToggleSelect.mockReset()
    mockToggleSelectAll.mockReset()
    mockClearSelection.mockReset()
    mockSetSelection.mockReset()
    mockShowMessage.mockReset()
    mockUseOverlayMessage.mockReset()
    mockIsVisibleAtNow.mockReset()
    mockUpdateModeLayout.mockReset()
    mockInvalidateGradebookForClassroom.mockReset()
    mockIsVisibleAtNow.mockReturnValue(true)
    mockStudentSelectionState.selectedIds = new Set<string>()
    mockStudentSelectionState.allSelected = false
    mockStudentSelectionState.selectedCount = 0
    mockWorkReadPaused = false
    mockDeferredWorkPanelStudentId = null
    mockWorkPanelGradePersistenceState.hasPendingChanges = false
    mockWorkPanelGradePersistenceState.isSaving = false
    window.sessionStorage.clear()
    clearSelectionCookie()
    clearAssignmentWorkspaceStudentCookie()
    mockFetchClassDaysForClassroom.mockReset()
    mockFetchClassDaysForClassroom.mockResolvedValue([])
    useSummaryKeys = false
    useRealCache = false
    mockCacheTokens.clear()
    mockFetchJSONWithCache.mockReset()
    mockFetchJSONWithCache.mockImplementation((key: string, fetcher: () => Promise<unknown>) => {
      if (key === `teacher-assignments:${classroom.id}`) {
        return Promise.resolve({
          assignments: [
            makeAssignmentSummary('assignment-1', 'Assignment One'),
            makeAssignmentSummary('assignment-2', 'Assignment Two'),
          ],
        })
      }
      if (key === `class-days:${classroom.id}`) {
        return Promise.resolve({ class_days: [] })
      }
      if (key === `teacher-materials:${classroom.id}`) {
        return Promise.resolve({ materials: [] })
      }
      if (key === `teacher-surveys:${classroom.id}`) {
        return Promise.resolve({ surveys: [] })
      }
      return fetcher()
    })
    mockInvalidateCachedJSON.mockReset()
  })

  afterEach(() => {
    vi.unstubAllGlobals()
    vi.restoreAllMocks()
    window.sessionStorage.clear()
    clearSelectionCookie()
    clearAssignmentWorkspaceStudentCookie()
  })

  it('keeps a late assignment create publication out of a replacement classroom list', async () => {
    const replacement = { ...classroom, id: 'classroom-session-B', title: 'Replacement classroom' }
    const createdA = makeAssignmentSummary('late-created-A', 'Late assignment from A')
    mockFetchJSONWithCache.mockImplementation((key: string) => {
      if (key === `teacher-assignments:${classroom.id}`) return Promise.resolve({ assignments: [makeAssignmentSummary('assignment-1', 'Assignment One')] })
      if (key === `teacher-assignments:${replacement.id}`) return Promise.resolve({ assignments: [makeAssignmentSummary('assignment-B', 'Assignment B', { classroom_id: replacement.id })] })
      if (key.startsWith('teacher-materials:')) return Promise.resolve({ materials: [] })
      if (key.startsWith('teacher-surveys:')) return Promise.resolve({ surveys: [] })
      throw new Error(`Unexpected cached request ${key}`)
    })
    const view = render(<TeacherClassroomView classroom={classroom} selectedAssignmentId={null} />)
    await screen.findByRole('button', { name: 'Assignment One' })
    openAddClassworkMenu()
    fireEvent.click(screen.getByRole('menuitem', { name: 'Assignment', exact: true }))
    expect(screen.getByRole('dialog')).toHaveTextContent('New Assignment')
    const originalSuccess = mockAssignmentModalRender.mock.calls.at(-1)![0].onSuccess
    view.rerender(<TeacherClassroomView classroom={replacement} selectedAssignmentId={null} />)
    await screen.findByRole('button', { name: 'Assignment B' })
    await act(async () => { originalSuccess(createdA, { closeModal: false }) })
    expect(screen.queryByRole('button', { name: 'Late assignment from A' })).toBeNull()
    expect(screen.getByRole('button', { name: 'Assignment B' })).toBeInTheDocument()
    // Successful A publication may invalidate A's resource, never B's list.
    expect(mockInvalidateCachedJSON).not.toHaveBeenCalledWith(`teacher-assignments:${replacement.id}`)
  })

  it('does not let a late assignment edit publication supersede the replacement classroom read', async () => {
    const replacement = { ...classroom, id: 'classroom-session-B', title: 'Replacement classroom' }
    const pendingB = createDeferred<{ assignments: ReturnType<typeof makeAssignmentSummary>[] }>()
    mockFetchJSONWithCache.mockImplementation((key: string) => {
      if (key === `teacher-assignments:${classroom.id}`) return Promise.resolve({ assignments: [makeAssignmentSummary('assignment-1', 'Assignment One')] })
      if (key === `teacher-assignments:${replacement.id}`) return pendingB.promise
      if (key.startsWith('teacher-materials:')) return Promise.resolve({ materials: [] })
      if (key.startsWith('teacher-surveys:')) return Promise.resolve({ surveys: [] })
      throw new Error(`Unexpected cached request ${key}`)
    })
    const view = render(<TeacherClassroomView classroom={classroom} selectedAssignmentId={null} />)
    await screen.findByRole('button', { name: 'Assignment One' })
    toggleClassworkOrganize()
    fireEvent.click(screen.getByRole('button', { name: 'Assignment One' }))
    expect(screen.getByRole('dialog')).toHaveTextContent('Editing Assignment One')
    const originalSuccess = mockAssignmentModalRender.mock.calls.at(-1)![0].onSuccess
    const readsBefore = mockFetchJSONWithCache.mock.calls.filter(([key]) => key === `teacher-assignments:${classroom.id}`).length
    view.rerender(<TeacherClassroomView classroom={replacement} selectedAssignmentId={null} />)
    await waitFor(() => expect(mockFetchJSONWithCache).toHaveBeenCalledWith(`teacher-assignments:${replacement.id}`, expect.any(Function), expect.anything()))
    await act(async () => { originalSuccess(makeAssignmentSummary('assignment-1', 'Saved A'), { closeModal: false }) })
    await act(async () => { pendingB.resolve({ assignments: [makeAssignmentSummary('assignment-B', 'Assignment B', { classroom_id: replacement.id })] }); await pendingB.promise })
    expect.soft(mockFetchJSONWithCache.mock.calls.filter(([key]) => key === `teacher-assignments:${classroom.id}`).length).toBe(readsBefore)
    expect(screen.queryByRole('button', { name: 'Assignment B' })).toBeInTheDocument()
    expect(mockInvalidateCachedJSON).toHaveBeenCalledWith(`teacher-assignments:${classroom.id}`)
  })

  it.each([false, true])('retains a successful classwork snapshot (empty=%s) through pending, failed Retry, and recovery', async (empty) => {
    vi.spyOn(console, 'error').mockImplementation(() => {})
    let settle: ((value: unknown) => void) | undefined
    let reject: ((reason: Error) => void) | undefined
    let attempts = 0
    mockFetchJSONWithCache.mockImplementation((key: string, fetcher: () => Promise<unknown>) => {
      if (key === `teacher-assignments:${classroom.id}`) {
        attempts += 1
        if (attempts === 1) return Promise.resolve({ assignments: empty ? [] : [makeAssignmentSummary('assignment-1', 'Assignment One')] })
        return new Promise((resolve, fail) => { settle = resolve; reject = fail })
      }
      if (key === `teacher-materials:${classroom.id}`) return Promise.resolve({ materials: [] })
      if (key === `teacher-surveys:${classroom.id}`) return Promise.resolve({ surveys: [] })
      return fetcher()
    })
    const props = { classroom, selectedAssignmentId: null }
    const view = render(<TeacherClassroomView {...props} />)
    const snapshot = empty
      ? await screen.findByRole('heading', { name: 'No classwork yet' })
      : await screen.findByRole('button', { name: 'Assignment One' })
    view.rerender(<TeacherClassroomView {...props} isActive={false} />)
    view.rerender(<TeacherClassroomView {...props} isActive />)
    expect(await screen.findByText('Refreshing classwork')).toBeInTheDocument()
    expect(snapshot.isConnected).toBe(true)
    await act(async () => reject?.(new Error('Refresh unavailable')))
    expect(await screen.findByRole('alert')).toHaveTextContent('Classwork could not be refreshed')
    expect(snapshot.isConnected).toBe(true)
    const focusRegion = vi.spyOn(screen.getByRole('region', { name: 'Classwork' }), 'focus')
    screen.getByRole('button', { name: 'Retry' }).focus()
    fireEvent.click(screen.getByRole('button', { name: 'Retry' }))
    expect(screen.getByRole('region', { name: 'Classwork' })).toHaveFocus()
    expect(focusRegion).toHaveBeenCalledWith({ preventScroll: true })
    expect(await screen.findByText('Refreshing classwork')).toBeInTheDocument()
    expect(snapshot.isConnected).toBe(true)
    await act(async () => reject?.(new Error('Still unavailable')))
    expect(await screen.findByRole('alert')).toHaveTextContent('Classwork could not be refreshed')
    expect(snapshot.isConnected).toBe(true)
    fireEvent.click(screen.getByRole('button', { name: 'Retry' }))
    await act(async () => settle?.({ assignments: empty ? [] : [makeAssignmentSummary('assignment-1', 'Assignment One')] }))
    await waitFor(() => expect(screen.queryByRole('alert')).not.toBeInTheDocument())
    expect(snapshot.isConnected).toBe(true)
  })

  it('retains the selected student inspector and refreshes detail once per activation without redundant detail reads from list Retry', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {})
    let fail = false
    let removed = false
    const baseMock = mockFetchJSONWithCache.getMockImplementation()!
    mockFetchJSONWithCache.mockImplementation((key: string, fetcher: () => Promise<unknown>) => {
      if (key === `teacher-assignments:${classroom.id}` && fail) return Promise.reject(new Error('Refresh unavailable'))
      if (key === `teacher-assignments:${classroom.id}` && removed) return Promise.resolve({ assignments: [] })
      return baseMock(key, fetcher)
    })
    mockFetchJSONWithCache.mockClear()
    const detail = makeAssignmentDetails('assignment-1', 'Assignment One', 'student-1')
    ;(global.fetch as ReturnType<typeof vi.fn>).mockResolvedValue({ ok: true, json: async () => detail })
    const props = { classroom, selectedAssignmentId: 'assignment-1', selectedAssignmentStudentId: 'student-1' }
    const view = render(<TeacherClassroomView {...props} />)
    const inspector = await screen.findByTestId('teacher-work-panel')
    const draft = screen.getByRole('textbox', { name: 'Leave a comment...' })
    fireEvent.change(draft, { target: { value: 'Keep my local draft' } })
    draft.textContent = 'Retry'
    draft.focus()
    await waitFor(() => expect(global.fetch).toHaveBeenCalledTimes(1))
    view.rerender(<TeacherClassroomView {...props} isActive={false} />)
    view.rerender(<TeacherClassroomView {...props} isActive />)
    await waitFor(() => expect(mockFetchJSONWithCache.mock.calls.filter(([key]) => key === `teacher-assignments:${classroom.id}`)).toHaveLength(2))
    expect(inspector.isConnected).toBe(true)
    expect(global.fetch).toHaveBeenCalledTimes(2)
    fail = true
    view.rerender(<TeacherClassroomView {...props} isActive={false} />)
    view.rerender(<TeacherClassroomView {...props} isActive />)
    expect(await screen.findByRole('alert')).toHaveTextContent('Classwork could not be refreshed')
    expect(inspector.isConnected).toBe(true)
    fireEvent.click(screen.getByRole('button', { name: 'Retry' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('Classwork could not be refreshed')
    expect(inspector.isConnected).toBe(true)
    expect(global.fetch).toHaveBeenCalledTimes(3)
    expect(draft).toHaveFocus()
    expect(draft).toHaveValue('Keep my local draft')
    fail = false
    removed = true
    fireEvent.click(screen.getByRole('button', { name: 'Retry' }))
    expect(await screen.findByRole('heading', { name: 'No classwork yet' })).toBeInTheDocument()
    expect(inspector.isConnected).toBe(false)
  })

  it('refreshes selected rows on activation while preserving the table and local inspector draft through detail failure and Retry', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {})
    const initial = makeAssignmentDetails('assignment-1', 'Assignment One', 'student-1')
    let complete: ((response: unknown) => void) | undefined
    let detailReads = 0
    ;(global.fetch as ReturnType<typeof vi.fn>).mockImplementation(() => {
      detailReads += 1
      if (detailReads === 1) return Promise.resolve({ ok: true, json: async () => initial })
      return new Promise((resolve) => { complete = resolve })
    })
    const props = { classroom, selectedAssignmentId: 'assignment-1', selectedAssignmentStudentId: 'student-1' }
    const view = render(<TeacherClassroomView {...props} />)
    const inspector = await screen.findByTestId('teacher-work-panel')
    const draft = screen.getByRole('textbox', { name: 'Leave a comment...' })
    fireEvent.change(draft, { target: { value: 'Keep my local teacher draft' } })
    draft.textContent = 'Retry'
    draft.focus()
    const row = screen.getByRole('checkbox', { name: 'Select student-1 Student' })
    const scroller = screen.getByTestId('assignment-student-scroll-pane')
    scroller.scrollTop = 85
    fireEvent.scroll(scroller)
    view.rerender(<TeacherClassroomView {...props} isActive={false} />)
    view.rerender(<TeacherClassroomView {...props} isActive />)
    await waitFor(() => expect(detailReads).toBe(2))
    expect(row.isConnected).toBe(true)
    expect(draft).toHaveValue('Keep my local teacher draft')
    expect(draft).toHaveFocus()
    expect(scroller.scrollTop).toBe(85)
    await act(async () => complete?.({ ok: false, json: async () => ({ error: 'Detail refresh unavailable' }) }))
    expect(await screen.findByRole('alert')).toHaveTextContent('Assignment could not be refreshed')
    expect(inspector.isConnected).toBe(true)
    expect(row.isConnected).toBe(true)
    expect(draft).toHaveFocus()
    fireEvent.click(screen.getByRole('button', { name: 'Retry assignment' }))
    await waitFor(() => expect(detailReads).toBe(3))
    expect(row.isConnected).toBe(true)
    const updated = { ...initial, students: [{ ...initial.students[0], student_first_name: 'Updated student' }] }
    await act(async () => complete?.({ ok: true, json: async () => updated }))
    expect(await screen.findByRole('checkbox', { name: 'Select Updated student Student' })).toBe(row)
    expect(screen.queryByRole('alert')).not.toBeInTheDocument()
    expect(draft).toHaveValue('Keep my local teacher draft')
    expect(draft).toHaveFocus()
    expect(scroller.scrollTop).toBe(85)
  })

  it('hides the previous assignment snapshot when a new selected assignment fails', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {})
    ;(global.fetch as ReturnType<typeof vi.fn>).mockImplementation((input: RequestInfo | URL) => {
      if (String(input).endsWith('/assignment-1')) return Promise.resolve({ ok: true, json: async () => makeAssignmentDetails('assignment-1', 'Assignment One', 'student-1') })
      return Promise.resolve({ ok: false, json: async () => ({ error: 'New assignment unavailable' }) })
    })
    const view = render(<TeacherClassroomView classroom={classroom} selectedAssignmentId="assignment-1" />)
    await screen.findByRole('checkbox', { name: 'Select student-1 Student' })
    view.rerender(<TeacherClassroomView classroom={classroom} selectedAssignmentId="assignment-2" />)
    expect(await screen.findByText('New assignment unavailable')).toBeInTheDocument()
    expect(screen.queryByRole('checkbox', { name: 'Select student-1 Student' })).not.toBeInTheDocument()
    expect(screen.queryByTestId('teacher-work-panel')).not.toBeInTheDocument()
  })

  it.each([
    ['summary', 'success'], ['summary', 'failure'],
    ['assignment-2', 'success'], ['assignment-2', 'failure'],
  ])('honors controlled %s navigation during a pending warm list and its late %s', async (target, outcome) => {
    vi.spyOn(console, 'error').mockImplementation(() => {})
    const baseMock = mockFetchJSONWithCache.getMockImplementation()!
    let listReads = 0
    let resolveList: ((value: unknown) => void) | undefined
    let rejectList: ((reason: Error) => void) | undefined
    let resolveOldDetail: ((value: unknown) => void) | undefined
    let firstDetailReads = 0
    mockFetchJSONWithCache.mockImplementation((key: string, fetcher: () => Promise<unknown>) => {
      if (key === `teacher-assignments:${classroom.id}` && ++listReads > 1) {
        return new Promise((resolve, reject) => { resolveList = resolve; rejectList = reject })
      }
      return baseMock(key, fetcher)
    })
    ;(global.fetch as ReturnType<typeof vi.fn>).mockImplementation((input: RequestInfo | URL) => {
      if (String(input).endsWith('/assignment-2')) return Promise.resolve({ ok: true, json: async () => makeAssignmentDetails('assignment-2', 'Assignment Two', 'student-2') })
      firstDetailReads += 1
      if (firstDetailReads === 1) return Promise.resolve({ ok: true, json: async () => makeAssignmentDetails('assignment-1', 'Assignment One', 'student-1') })
      return new Promise((resolve) => { resolveOldDetail = resolve })
    })
    const view = render(<TeacherClassroomView classroom={classroom} selectedAssignmentId="assignment-1" />)
    const oldInspector = await screen.findByTestId('teacher-work-panel')
    view.rerender(<TeacherClassroomView classroom={classroom} selectedAssignmentId="assignment-1" isActive={false} />)
    view.rerender(<TeacherClassroomView classroom={classroom} selectedAssignmentId="assignment-1" isActive />)
    await waitFor(() => expect(firstDetailReads).toBe(2))
    const selectedId = target === 'summary' ? null : target
    view.rerender(<TeacherClassroomView classroom={classroom} selectedAssignmentId={selectedId} isActive />)
    if (selectedId) {
      await waitFor(() => expect(screen.getByRole('checkbox', { name: 'Select student-2 Student' })).toBeInTheDocument())
    } else {
      expect(await screen.findByRole('button', { name: 'Assignment One' })).toBeInTheDocument()
    }
    expect(oldInspector.isConnected).toBe(false)
    expect(screen.queryByRole('checkbox', { name: 'Select student-1 Student' })).not.toBeInTheDocument()
    await act(async () => {
      resolveOldDetail?.({ ok: true, json: async () => makeAssignmentDetails('assignment-1', 'Stale old detail', 'student-old') })
      if (outcome === 'failure') rejectList?.(new Error('Late list failure'))
      else resolveList?.({ assignments: [makeAssignmentSummary('assignment-1', 'Assignment One'), makeAssignmentSummary('assignment-2', 'Assignment Two')] })
    })
    if (selectedId) expect(screen.getByRole('checkbox', { name: 'Select student-2 Student' })).toBeInTheDocument()
    else expect(screen.getByRole('button', { name: 'Assignment One' })).toBeInTheDocument()
    expect(screen.queryByRole('checkbox', { name: 'Select student-old Student' })).not.toBeInTheDocument()
    expect(oldInspector.isConnected).toBe(false)
    expect((global.fetch as ReturnType<typeof vi.fn>).mock.calls.filter(([input]) => String(input).endsWith('/assignment-2'))).toHaveLength(selectedId ? 1 : 0)
  })

  it.each(['summary', 'assignment-2'])('restores cookie %s selection against the current snapshot during warm loading', async (target) => {
    vi.spyOn(console, 'error').mockImplementation(() => {})
    const baseMock = mockFetchJSONWithCache.getMockImplementation()!
    let reads = 0
    let rejectList: ((reason: Error) => void) | undefined
    mockFetchJSONWithCache.mockImplementation((key: string, fetcher: () => Promise<unknown>) => {
      if (key === `teacher-assignments:${classroom.id}` && ++reads > 1) return new Promise((_resolve, reject) => { rejectList = reject })
      return baseMock(key, fetcher)
    })
    ;(global.fetch as ReturnType<typeof vi.fn>).mockImplementation((input: RequestInfo | URL) => {
      const id = String(input).endsWith('/assignment-2') ? 'assignment-2' : 'assignment-1'
      return Promise.resolve({ ok: true, json: async () => makeAssignmentDetails(id, id === 'assignment-2' ? 'Assignment Two' : 'Assignment One', id === 'assignment-2' ? 'student-2' : 'student-1') })
    })
    const view = render(<TeacherClassroomView classroom={classroom} />)
    fireEvent.click(await screen.findByRole('button', { name: 'Assignment One' }))
    const oldInspector = await screen.findByTestId('teacher-work-panel')
    view.rerender(<TeacherClassroomView classroom={classroom} isActive={false} />)
    document.cookie = `${encodeURIComponent(`teacherAssignmentsSelection:${classroom.id}`)}=${encodeURIComponent(target)}; Path=/; SameSite=Lax`
    view.rerender(<TeacherClassroomView classroom={classroom} isActive />)
    await waitFor(() => expect(reads).toBe(2))
    if (target === 'summary') expect(await screen.findByRole('button', { name: 'Assignment One' })).toBeInTheDocument()
    else await waitFor(() => expect(screen.getByRole('checkbox', { name: 'Select student-2 Student' })).toBeInTheDocument())
    expect(oldInspector.isConnected).toBe(false)
    await act(async () => rejectList?.(new Error('Late list failure')))
    expect(oldInspector.isConnected).toBe(false)
  })

  it('shows available classwork before the slowest category and disables reordering until complete', async () => {
    let finishAssignments!: (value: unknown) => void
    const assignments = new Promise(resolve => { finishAssignments = resolve })
    mockFetchJSONWithCache.mockImplementation((key: string, fetcher: () => Promise<unknown>) => {
      if (key === `teacher-assignments:${classroom.id}`) return assignments
      if (key === `teacher-materials:${classroom.id}`) return Promise.resolve({ materials: [makeMaterialSummary('early-material', 'Early material')] })
      if (key === `teacher-surveys:${classroom.id}`) return Promise.resolve({ surveys: [] })
      return fetcher()
    })
    render(<TeacherClassroomView classroom={classroom} selectedAssignmentId={null} />, { wrapper: TooltipProvider })
    expect(await screen.findByRole('button', { name: 'Open Early material' })).toBeInTheDocument()
    expect(screen.queryByText('No classwork yet')).not.toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'More actions' }))
    expect(await screen.findByRole('menuitemcheckbox', { name: 'Edit classwork' })).toBeDisabled()
    await act(async () => finishAssignments({ assignments: [makeAssignmentSummary('late-assignment', 'Late assignment')] }))
    expect(await screen.findByRole('button', { name: 'Late assignment' })).toBeInTheDocument()
    fireEvent.click(await screen.findByRole('menuitemcheckbox', { name: 'Edit classwork' }))
    expect(screen.getByRole('button', { name: 'Drag to reorder material' })).toBeEnabled()
  })

  it('shows assignment and survey titles with unknown counts before legacy statistics resolve', async () => {
    useSummaryKeys = true
    let finishAssignments!: (value: unknown) => void
    let finishSurveys!: (value: unknown) => void
    const assignmentFull = new Promise(resolve => { finishAssignments = resolve })
    const surveyFull = new Promise(resolve => { finishSurveys = resolve })
    const assignment = makeAssignmentSummary('early-assignment', 'Early assignment')
    const survey = makeSurveySummary('early-survey', 'Early survey', { status: 'active' })
    const { stats: _assignmentStats, ...assignmentSummary } = assignment
    const { stats: _surveyStats, ...surveySummary } = survey
    mockFetchJSONWithCache.mockImplementation((key: string) => {
      if (key === `teacher-assignments-summary:${classroom.id}`) return Promise.resolve({ summary_only: true, assignments: [assignmentSummary] })
      if (key === `teacher-surveys-summary:${classroom.id}`) return Promise.resolve({ summary_only: true, surveys: [surveySummary] })
      if (key === `teacher-assignments:${classroom.id}`) return assignmentFull
      if (key === `teacher-surveys:${classroom.id}`) return surveyFull
      if (key === `teacher-materials:${classroom.id}`) return Promise.resolve({ materials: [] })
      return Promise.resolve({ class_days: [] })
    })
    render(<TeacherClassroomView classroom={classroom} selectedAssignmentId={null} />, { wrapper: TooltipProvider })
    expect(await screen.findByRole('button', { name: 'Early assignment' })).toBeInTheDocument()
    expect(await screen.findByRole('button', { name: 'Early survey' })).toBeInTheDocument()
    expect(screen.getAllByText('Loading count')).toHaveLength(2)
    expect(screen.getByRole('button', { name: 'New classwork' })).toBeDisabled()
    await act(async () => finishAssignments({ assignments: [assignment] }))
    expect(screen.getByTestId('assignment-count-early-assignment')).toHaveTextContent('1/1')
    expect(screen.getByText('Loading count')).toBeInTheDocument()
    await act(async () => finishSurveys({ surveys: [survey] }))
    await waitFor(() => expect(screen.queryByText('Loading count')).not.toBeInTheDocument())
    expect(mockFetchJSONWithCache.mock.calls.filter(([key]) => String(key).startsWith('teacher-'))).toHaveLength(5)
  })

  it('preserves reverse order from the summary through the full classwork load', async () => {
    useSummaryKeys = true
    const full = createDeferred<{ assignments: ReturnType<typeof makeAssignmentSummary>[] }>()
    const assignments = [
      makeAssignmentSummary('early-first', 'Early first', { position: 0 }),
      makeAssignmentSummary('early-second', 'Early second', { position: 1 }),
    ]
    const summaries = assignments.map(({ stats: _stats, ...item }) => item)
    mockFetchJSONWithCache.mockImplementation((key: string) => {
      if (key === `teacher-assignments-summary:${classroom.id}`) return Promise.resolve({ summary_only: true, assignments: summaries })
      if (key === `teacher-assignments:${classroom.id}`) return full.promise
      if (key === `teacher-surveys-summary:${classroom.id}`) return Promise.resolve({ surveys: [] })
      if (key === `teacher-materials:${classroom.id}`) return Promise.resolve({ materials: [] })
      return Promise.resolve({ class_days: [] })
    })
    render(<TeacherClassroomView classroom={classroom} selectedAssignmentId={null} />)
    const first = await screen.findByRole('button', { name: 'Early first' })
    const second = screen.getByRole('button', { name: 'Early second' })
    expect(first.compareDocumentPosition(second) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    getClassworkOrganizeAction()
    fireEvent.click(screen.getByRole('menuitemcheckbox', { name: 'Reverse order' }))
    expect(second.compareDocumentPosition(first) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    await act(async () => full.resolve({ assignments }))
    await waitFor(() => expect(screen.queryByText('Loading count')).not.toBeInTheDocument())
    const loadedFirst = screen.getByRole('button', { name: 'Early first' })
    const loadedSecond = screen.getByRole('button', { name: 'Early second' })
    expect(loadedSecond.compareDocumentPosition(loadedFirst) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
  })

  it('retains summary titles when a legacy full read fails', async () => {
    useSummaryKeys = true
    vi.spyOn(console, 'error').mockImplementation(() => {})
    const { stats: _stats, ...assignment } = makeAssignmentSummary('partial-assignment', 'Partial assignment')
    mockFetchJSONWithCache.mockImplementation((key: string) => {
      if (key === `teacher-assignments-summary:${classroom.id}`) return Promise.resolve({ summary_only: true, assignments: [assignment] })
      if (key === `teacher-assignments:${classroom.id}`) return Promise.reject(new Error('Stats unavailable'))
      if (key === `teacher-surveys-summary:${classroom.id}`) return Promise.resolve({ surveys: [] })
      if (key === `teacher-materials:${classroom.id}`) return Promise.resolve({ materials: [] })
      return Promise.resolve({ class_days: [] })
    })
    render(<TeacherClassroomView classroom={classroom} selectedAssignmentId={null} />)
    expect(await screen.findByRole('button', { name: 'Partial assignment' })).toBeInTheDocument()
    expect(await screen.findByRole('alert')).toHaveTextContent('Some classwork details could not load')
    expect(screen.getByText('Count unavailable')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'New classwork' })).toBeDisabled()
  })

  it('discards a partial snapshot when classwork is invalidated during its read', async () => {
    useSummaryKeys = true
    vi.spyOn(console, 'error').mockImplementation(() => {})
    let finishFull!: (value: unknown) => void
    const full = new Promise(resolve => { finishFull = resolve })
    const assignment = makeAssignmentSummary('old-item', 'Old item')
    const { stats: _stats, ...summary } = assignment
    mockFetchJSONWithCache.mockImplementation((key: string) => {
      if (key === `teacher-assignments-summary:${classroom.id}`) return Promise.resolve({ summary_only: true, assignments: [summary] })
      if (key === `teacher-assignments:${classroom.id}`) return full
      if (key === `teacher-surveys-summary:${classroom.id}`) return Promise.resolve({ surveys: [] })
      if (key === `teacher-materials:${classroom.id}`) return Promise.resolve({ materials: [] })
      return Promise.resolve({ class_days: [] })
    })
    render(<TeacherClassroomView classroom={classroom} selectedAssignmentId={null} />)
    expect(await screen.findByRole('button', { name: 'Old item' })).toBeInTheDocument()
    for (const token of mockCacheTokens.get(`teacher-assignments:${classroom.id}`) ?? []) token.valid = false
    await act(async () => finishFull({ assignments: [assignment] }))
    expect(screen.queryByRole('button', { name: 'Old item' })).not.toBeInTheDocument()
    expect(await screen.findByRole('alert')).toHaveTextContent("Classwork couldn't load")
  })

  it('clears summary rows if a full read rejects owner access', async () => {
    useSummaryKeys = true
    vi.spyOn(console, 'error').mockImplementation(() => {})
    let rejectFull!: (reason: Error) => void
    const full = new Promise((_resolve, reject) => { rejectFull = reject })
    const { stats: _stats, ...assignment } = makeAssignmentSummary('revoked', 'Revoked item')
    mockFetchJSONWithCache.mockImplementation((key: string) => {
      if (key === `teacher-assignments-summary:${classroom.id}`) return Promise.resolve({ summary_only: true, assignments: [assignment] })
      if (key === `teacher-assignments:${classroom.id}`) return full
      if (key === `teacher-surveys-summary:${classroom.id}`) return Promise.resolve({ surveys: [] })
      if (key === `teacher-materials:${classroom.id}`) return Promise.resolve({ materials: [] })
      return Promise.resolve({ class_days: [] })
    })
    render(<TeacherClassroomView classroom={classroom} selectedAssignmentId={null} />)
    expect(await screen.findByRole('button', { name: 'Revoked item' })).toBeInTheDocument()
    await act(async () => rejectFull(new ApiError(403, 'Forbidden')))
    expect(screen.queryByRole('button', { name: 'Revoked item' })).not.toBeInTheDocument()
    expect(await screen.findByRole('alert')).toHaveTextContent("Classwork couldn't load")
  })

  it('uses an existing shared full response without issuing a second full request', async () => {
    useSummaryKeys = true
    mockFetchJSONWithCache.mockImplementation((key: string, fetcher: () => Promise<unknown>) => {
      if (key === `teacher-assignments-summary:${classroom.id}`) return Promise.resolve({ assignments: [makeAssignmentSummary('shared-assignment', 'Shared assignment')] })
      if (key === `teacher-surveys-summary:${classroom.id}`) return Promise.resolve({ surveys: [] })
      if (key === `teacher-materials:${classroom.id}`) return Promise.resolve({ materials: [] })
      return fetcher()
    })
    render(<TeacherClassroomView classroom={classroom} selectedAssignmentId={null} />)
    expect(await screen.findByRole('button', { name: 'Shared assignment' })).toBeInTheDocument()
    await waitFor(() => expect(screen.getByRole('button', { name: 'New classwork' })).toBeEnabled())
    const keys = mockFetchJSONWithCache.mock.calls.map(([key]) => key)
    expect(keys).not.toContain(`teacher-assignments:${classroom.id}`)
    expect(keys).not.toContain(`teacher-surveys:${classroom.id}`)
  })

  it('does not join or restore an invalidated in-flight shared summary', async () => {
    useRealCache = true
    const cache = await vi.importActual<typeof import('@/lib/request-cache')>('@/lib/request-cache')
    const key = `teacher-assignments:${classroom.id}`
    cache.invalidateCachedJSON(key)
    cache.invalidateCachedJSON(`teacher-surveys:${classroom.id}`)
    cache.invalidateCachedJSON(`teacher-materials:${classroom.id}`)
    let resolveOld!: (response: Response) => void
    const old = new Promise<Response>(resolve => { resolveOld = resolve })
    let assignmentReads = 0
    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      const url = String(input)
      if (url.includes('/api/teacher/assignments?')) {
        assignmentReads++
        if (assignmentReads === 2) return old
        const item = assignmentReads === 1 ? makeAssignmentSummary('initial', 'Initial item') : makeAssignmentSummary('new', 'New item')
        return new Response(JSON.stringify({ assignments: [item] }), { status: 200 })
      }
      if (url.includes('/materials')) return new Response(JSON.stringify({ materials: [] }), { status: 200 })
      if (url.includes('/surveys?')) return new Response(JSON.stringify({ surveys: [] }), { status: 200 })
      return new Response(JSON.stringify({ class_days: [] }), { status: 200 })
    })
    const view = render(<TeacherClassroomView classroom={classroom} selectedAssignmentId={null} isActive />)
    try {
      await screen.findByRole('button', { name: 'Initial item' })
      cache.invalidateCachedJSON(key)
      view.rerender(<TeacherClassroomView classroom={classroom} selectedAssignmentId={null} isActive={false} />)
      view.rerender(<TeacherClassroomView classroom={classroom} selectedAssignmentId={null} isActive />)
      await waitFor(() => expect(assignmentReads).toBe(2))
      cache.invalidateCachedJSON(key)
      view.rerender(<TeacherClassroomView classroom={classroom} selectedAssignmentId={null} isActive={false} />)
      view.rerender(<TeacherClassroomView classroom={classroom} selectedAssignmentId={null} isActive />)
      await screen.findByRole('button', { name: 'New item' })
      await act(async () => resolveOld(new Response(JSON.stringify({ assignments: [makeAssignmentSummary('old', 'Old item')] }), { status: 200 })))
      expect(screen.queryByRole('button', { name: 'Old item' })).not.toBeInTheDocument()
      expect(cache.peekCachedJSON<{ assignments: Array<{ id: string }> }>(key)?.assignments[0].id).toBe('new')
      expect(assignmentReads).toBe(3)
    } finally {
      view.unmount(); fetchSpy.mockRestore()
      cache.invalidateCachedJSON(key); cache.invalidateCachedJSON(`teacher-surveys:${classroom.id}`); cache.invalidateCachedJSON(`teacher-materials:${classroom.id}`)
    }
  })

  it('shows the mixed list together before a pending assignment prefetch and survey counts finish', async () => {
    useRealCache = true
    const cache = await vi.importActual<typeof import('@/lib/request-cache')>('@/lib/request-cache')
    const keys = ['assignments', 'surveys', 'materials'].map((table) => `teacher-${table}:${classroom.id}`)
    keys.forEach(cache.invalidateCachedJSON)
    const assignment = makeAssignmentSummary('assignment-preview', 'Preview assignment', { position: 1 })
    const material = makeMaterialSummary('material-preview', 'Preview material', { position: 2 })
    const survey = makeSurveySummary('survey-preview', 'Preview survey', { position: 0, status: 'active' })
    const { stats: _assignmentStats, ...assignmentSummary } = assignment
    const { stats: _surveyStats, ...surveySummary } = survey
    const fullAssignments = createDeferred<{ assignments: typeof assignment[] }>()
    const summaryAssignments = createDeferred<Response>()
    const fullSurveys = createDeferred<Response>()
    const prefetch = cache.fetchJSONWithCache(keys[0], () => fullAssignments.promise, 20_000)
    const response = (value: unknown) => new Response(JSON.stringify(value))
    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      const url = String(input)
      if (url.includes('/materials')) return response({ materials: [material] })
      if (url.includes('/assignments?') && url.includes('summary=1')) return summaryAssignments.promise
      if (url.includes('/assignments?')) throw new Error('Duplicate assignment full-list read')
      if (url.includes('/surveys?') && url.includes('summary=1')) return response({ summary_only: true, surveys: [surveySummary] })
      if (url.includes('/surveys?')) return fullSurveys.promise
      return response({ class_days: [] })
    })

    const view = render(<TeacherClassroomView classroom={classroom} selectedAssignmentId={null} />, { wrapper: TooltipProvider })
    try {
      await act(async () => {})
      expect(screen.getByText('Loading classwork')).toBeInTheDocument()
      expect(screen.queryByText(material.title)).not.toBeInTheDocument()
      expect(screen.queryByText(survey.title)).not.toBeInTheDocument()
      expect(fetchSpy.mock.calls.some(([input]) => String(input).endsWith('surveys?classroom_id=classroom-1'))).toBe(false)

      await act(async () => summaryAssignments.resolve(response({ summary_only: true, assignments: [assignmentSummary] })))
      const buttons = [
        screen.getByRole('button', { name: survey.title }),
        screen.getByRole('button', { name: assignment.title }),
        screen.getByRole('button', { name: `Open ${material.title}` }),
      ]
      const expectSavedOrder = () => {
        expect(buttons[0].compareDocumentPosition(buttons[1]) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
        expect(buttons[1].compareDocumentPosition(buttons[2]) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
        for (const button of buttons) expect(button).toBeInTheDocument()
      }
      expectSavedOrder()
      expect(screen.getAllByText('Loading count')).toHaveLength(2)

      await act(async () => { fullAssignments.resolve({ assignments: [assignment] }); await prefetch })
      expect(screen.getByTestId('assignment-count-assignment-preview')).toHaveTextContent('1/1')
      expect(screen.getByText('Loading count')).toBeInTheDocument()
      expectSavedOrder()

      await act(async () => fullSurveys.resolve(response({ surveys: [survey] })))
      expect(screen.queryByText('Loading count')).not.toBeInTheDocument()
      expect(screen.getByRole('button', { name: 'New classwork' })).toBeEnabled()
      expectSavedOrder()
      expect(fetchSpy.mock.calls.filter(([input]) => String(input).includes('/assignments?'))).toHaveLength(1)
    } finally {
      view.unmount()
      fetchSpy.mockRestore()
      keys.forEach(cache.invalidateCachedJSON)
    }
  })

  it('shows survey cards before joining an in-flight full survey read for counts', async () => {
    useRealCache = true
    const cache = await vi.importActual<typeof import('@/lib/request-cache')>('@/lib/request-cache')
    const keys = ['assignments', 'surveys', 'materials'].map((table) => `teacher-${table}:${classroom.id}`)
    keys.forEach(cache.invalidateCachedJSON)
    const survey = makeSurveySummary('prefetched', 'Prefetched item', { status: 'active' })
    const { stats: _stats, ...summary } = survey
    const pending = createDeferred<{ surveys: SurveyWithStats[] }>()
    const prefetch = cache.fetchJSONWithCache(keys[1], () => pending.promise, 20_000)
    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      const url = String(input)
      if (url.includes('/materials')) return new Response(JSON.stringify({ materials: [] }))
      if (url.includes('/surveys?') && url.includes('summary=1')) {
        return new Response(JSON.stringify({ summary_only: true, surveys: [summary] }))
      }
      if (url.includes('/surveys?')) throw new Error('Duplicate survey full-list read')
      if (url.includes('/assignments?')) return new Response(JSON.stringify({ assignments: [] }))
      return new Response(JSON.stringify({ class_days: [] }))
    })
    const view = render(<TeacherClassroomView classroom={classroom} selectedAssignmentId={null} />)
    try {
      expect(await screen.findByRole('button', { name: 'Prefetched item' })).toBeInTheDocument()
      expect(screen.getByText('Loading count')).toBeInTheDocument()
      await act(async () => {
        pending.resolve({ surveys: [survey] })
        await prefetch
      })
      expect(screen.queryByText('Loading count')).not.toBeInTheDocument()
      expect(fetchSpy.mock.calls.filter(([input]) => String(input).includes('/surveys?'))).toHaveLength(1)
    } finally {
      view.unmount()
      fetchSpy.mockRestore()
      keys.forEach(cache.invalidateCachedJSON)
    }
  })

  it('fills a late survey count after the assignment count read fails', async () => {
    useSummaryKeys = true
    vi.spyOn(console, 'error').mockImplementation(() => {})
    const assignment = makeAssignmentSummary('failed-count', 'Assignment with a failed count', { position: 1 })
    const survey = makeSurveySummary('late-count', 'Survey with a late count', { position: 2, status: 'active' })
    const { stats: _assignmentStats, ...assignmentSummary } = assignment
    const { stats: _surveyStats, ...surveySummary } = survey
    const lateSurvey = createDeferred<{ surveys: SurveyWithStats[] }>()
    mockFetchJSONWithCache.mockImplementation((key: string) => {
      if (key === `teacher-assignments-summary:${classroom.id}`) return Promise.resolve({ summary_only: true, assignments: [assignmentSummary] })
      if (key === `teacher-surveys-summary:${classroom.id}`) return Promise.resolve({ summary_only: true, surveys: [surveySummary] })
      if (key === `teacher-materials:${classroom.id}`) return Promise.resolve({ materials: [] })
      if (key === `teacher-assignments:${classroom.id}`) return Promise.reject(new Error('Assignment statistics unavailable'))
      if (key === `teacher-surveys:${classroom.id}`) return lateSurvey.promise
      return Promise.resolve({ class_days: [] })
    })

    render(<TeacherClassroomView classroom={classroom} selectedAssignmentId={null} />)
    expect(await screen.findByRole('button', { name: survey.title })).toBeInTheDocument()
    expect(screen.getAllByText('Loading count')).toHaveLength(2)
    await act(async () => lateSurvey.resolve({ surveys: [survey] }))

    expect(await screen.findByRole('alert')).toHaveTextContent('Some classwork details could not load')
    expect(screen.getByText('Count unavailable')).toBeInTheDocument()
    expect(screen.getByText('0/2')).toBeInTheDocument()
    expect(screen.queryByText('Loading count')).not.toBeInTheDocument()
  })

  it('falls back to the ordinary full list after a non-authorization summary failure', async () => {
    useRealCache = true
    const cache = await vi.importActual<typeof import('@/lib/request-cache')>('@/lib/request-cache')
    const keys = ['assignments', 'surveys', 'materials'].map(kind => `teacher-${kind}:${classroom.id}`)
    keys.forEach(cache.invalidateCachedJSON)
    let summaryReads = 0; let fullReads = 0
    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      const url = String(input)
      if (url.includes('/assignments?')) {
        if (url.includes('summary=1')) { summaryReads++; return new Response(JSON.stringify({ error: 'Unavailable' }), { status: 503 }) }
        fullReads++; return new Response(JSON.stringify({ assignments: [makeAssignmentSummary('fallback', 'Fallback item')] }), { status: 200 })
      }
      if (url.includes('/materials')) return new Response(JSON.stringify({ materials: [] }), { status: 200 })
      if (url.includes('/surveys?')) return new Response(JSON.stringify({ surveys: [] }), { status: 200 })
      return new Response(JSON.stringify({ class_days: [] }), { status: 200 })
    })
    const view = render(<TeacherClassroomView classroom={classroom} selectedAssignmentId={null} />)
    try {
      await screen.findByRole('button', { name: 'Fallback item' })
      expect(summaryReads).toBe(1); expect(fullReads).toBe(1)
      expect(screen.queryByRole('alert')).not.toBeInTheDocument()
    } finally { view.unmount(); fetchSpy.mockRestore(); keys.forEach(cache.invalidateCachedJSON) }
  })

  it.each([401, 403, 404])('does not fall back when a summary is denied with status %s', async (status) => {
    useRealCache = true
    vi.spyOn(console, 'error').mockImplementation(() => {})
    const cache = await vi.importActual<typeof import('@/lib/request-cache')>('@/lib/request-cache')
    const keys = ['assignments', 'surveys', 'materials'].map(kind => `teacher-${kind}:${classroom.id}`)
    keys.forEach(cache.invalidateCachedJSON)
    let fullReads = 0
    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      const url = String(input)
      if (url.includes('/assignments?')) {
        if (url.includes('summary=1')) return new Response(JSON.stringify({ error: 'Denied' }), { status })
        fullReads++; return new Response(JSON.stringify({ assignments: [] }), { status: 200 })
      }
      if (url.includes('/materials')) return new Response(JSON.stringify({ materials: [] }), { status: 200 })
      if (url.includes('/surveys?')) return new Response(JSON.stringify({ surveys: [] }), { status: 200 })
      return new Response(JSON.stringify({ class_days: [] }), { status: 200 })
    })
    const view = render(<TeacherClassroomView classroom={classroom} selectedAssignmentId={null} />)
    try {
      expect(await screen.findByRole('alert')).toHaveTextContent("Classwork couldn't load")
      expect(fullReads).toBe(0)
    } finally { view.unmount(); fetchSpy.mockRestore(); keys.forEach(cache.invalidateCachedJSON) }
  })

  it('defers a material deep link until all classwork lists are verified', async () => {
    useSummaryKeys = true
    let finishAssignments!: (value: unknown) => void
    const pending = new Promise(resolve => { finishAssignments = resolve })
    const material = makeMaterialSummary('material-pending', 'Pending material')
    mockFetchJSONWithCache.mockImplementation((key: string) => {
      if (key === `teacher-assignments-summary:${classroom.id}`) return pending
      if (key === `teacher-surveys-summary:${classroom.id}`) return Promise.resolve({ surveys: [] })
      if (key === `teacher-materials:${classroom.id}`) return Promise.resolve({ materials: [material] })
      return Promise.resolve({ class_days: [] })
    })
    render(<TeacherClassroomView classroom={classroom} selectedMaterialId={material.id} />, { wrapper: TooltipProvider })
    await act(async () => {})
    expect(screen.getByText('Loading classwork')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Open Pending material' })).not.toBeInTheDocument()
    expect(screen.queryByRole('dialog', { name: 'Material' })).not.toBeInTheDocument()
    await act(async () => finishAssignments({ assignments: [] }))
    expect(await screen.findByRole('dialog', { name: 'Material' })).toBeInTheDocument()
  })

  it('closes an already open material deep link when a refresh revokes access', async () => {
    useSummaryKeys = true
    vi.spyOn(console, 'error').mockImplementation(() => {})
    let attempts = 0
    const material = makeMaterialSummary('material-revoked', 'Revoked material')
    vi.mocked(fetch).mockResolvedValue({ ok: true, json: async () => ({ item: material, draft: null, sourceRevision: 'a'.repeat(64) }) } as Response)
    mockFetchJSONWithCache.mockImplementation((key: string) => {
      if (key === `teacher-assignments-summary:${classroom.id}`) {
        attempts++
        return attempts === 1 ? Promise.resolve({ assignments: [] }) : Promise.reject(new ApiError(403, 'Forbidden'))
      }
      if (key === `teacher-surveys-summary:${classroom.id}`) return Promise.resolve({ surveys: [] })
      if (key === `teacher-materials:${classroom.id}`) return Promise.resolve({ materials: [material] })
      return Promise.resolve({ class_days: [] })
    })
    const view = render(<TeacherClassroomView classroom={classroom} selectedMaterialId={material.id} isActive />, { wrapper: TooltipProvider })
    expect(await screen.findByRole('dialog', { name: 'Material' })).toBeInTheDocument()
    view.rerender(<TeacherClassroomView classroom={classroom} selectedMaterialId={material.id} isActive={false} />)
    view.rerender(<TeacherClassroomView classroom={classroom} selectedMaterialId={material.id} isActive />)
    await waitFor(() => expect(screen.queryByRole('dialog', { name: 'Material' })).not.toBeInTheDocument())
    expect(await screen.findByRole('alert')).toHaveTextContent("Classwork couldn't load")
  })

  it.each(['assignment', 'survey'] as const)('shows retry when access is revoked in a selected %s workspace', async (kind) => {
    useSummaryKeys = true
    vi.spyOn(console, 'error').mockImplementation(() => {})
    const observedNodes: Element[] = []
    vi.stubGlobal('ResizeObserver', class {
      observe(node: Element) { observedNodes.push(node) }
      disconnect() {}
    })
    let attempts = 0
    const assignment = makeAssignmentSummary('selected-assignment', 'Selected assignment')
    const survey = makeSurveySummary('selected-survey', 'Selected survey')
    mockFetchJSONWithCache.mockImplementation((key: string) => {
      if (key === `teacher-assignments-summary:${classroom.id}`) {
        attempts++
        return attempts === 2 ? Promise.reject(new ApiError(403, 'Forbidden')) : Promise.resolve({ assignments: [assignment] })
      }
      if (key === `teacher-surveys-summary:${classroom.id}`) return Promise.resolve({ surveys: [survey] })
      if (key === `teacher-materials:${classroom.id}`) return Promise.resolve({ materials: [] })
      if (key.startsWith('teacher-assignment-detail:')) return Promise.resolve(makeAssignmentDetails(assignment.id, assignment.title, 'student-1'))
      return Promise.resolve({ class_days: [] })
    })
    const selection = kind === 'assignment' ? { selectedAssignmentId: assignment.id } : { selectedSurveyId: survey.id }
    const view = render(<TeacherClassroomView classroom={classroom} {...selection} isActive />, { wrapper: TooltipProvider })
    if (kind === 'survey') await screen.findByTestId('mock-survey-results-pane')
    else await screen.findByRole('button', { name: 'Edit A1 Selected assignment' })
    const initialWorkspace = observedNodes.at(-1)
    expect(initialWorkspace).toBeDefined()
    view.rerender(<TeacherClassroomView classroom={classroom} {...selection} isActive={false} />)
    view.rerender(<TeacherClassroomView classroom={classroom} {...selection} isActive />)
    expect(await screen.findByRole('alert')).toHaveTextContent("Classwork couldn't load")
    fireEvent.click(screen.getByRole('button', { name: 'Retry' }))
    await waitFor(() => expect(screen.queryByRole('alert')).not.toBeInTheDocument())
    if (kind === 'survey') expect(await screen.findByTestId('mock-survey-results-pane')).toBeInTheDocument()
    else expect(await screen.findByRole('button', { name: 'Edit A1 Selected assignment' })).toBeInTheDocument()
    await waitFor(() => expect(observedNodes.at(-1)).not.toBe(initialWorkspace))
  })

  it('closes a manually opened material when a refresh revokes access', async () => {
    useSummaryKeys = true
    vi.spyOn(console, 'error').mockImplementation(() => {})
    let attempts = 0
    const material = makeMaterialSummary('material-manual-revoked', 'Manual material')
    vi.mocked(fetch).mockResolvedValue({ ok: true, json: async () => ({ item: material, draft: null, sourceRevision: 'a'.repeat(64) }) } as Response)
    mockFetchJSONWithCache.mockImplementation((key: string) => {
      if (key === `teacher-assignments-summary:${classroom.id}`) {
        attempts++
        return attempts === 1 ? Promise.resolve({ assignments: [] }) : Promise.reject(new ApiError(403, 'Forbidden'))
      }
      if (key === `teacher-surveys-summary:${classroom.id}`) return Promise.resolve({ surveys: [] })
      if (key === `teacher-materials:${classroom.id}`) return Promise.resolve({ materials: [material] })
      return Promise.resolve({ class_days: [] })
    })
    const view = render(<TeacherClassroomView classroom={classroom} isActive />, { wrapper: TooltipProvider })
    const button = await screen.findByRole('button', { name: 'Open Manual material' })
    await waitFor(() => expect(button).toBeEnabled())
    fireEvent.click(button)
    expect(await screen.findByRole('dialog', { name: 'Material' })).toBeInTheDocument()
    view.rerender(<TeacherClassroomView classroom={classroom} isActive={false} />)
    view.rerender(<TeacherClassroomView classroom={classroom} isActive />)
    await waitFor(() => expect(screen.queryByRole('dialog', { name: 'Material' })).not.toBeInTheDocument())
  })

  it('shows a classwork error and restores the list after retry', async () => {
    const consoleError = vi.spyOn(console, 'error').mockImplementation(() => {})
    let assignmentsShouldFail = true
    mockFetchJSONWithCache.mockImplementation((key: string, fetcher: () => Promise<unknown>) => {
      if (key === `teacher-assignments:${classroom.id}`) {
        if (assignmentsShouldFail) {
          return Promise.reject(new Error('Assignments unavailable'))
        }
        return Promise.resolve({
          assignments: [makeAssignmentSummary('assignment-restored', 'Restored assignment')],
        })
      }
      if (key === `teacher-materials:${classroom.id}`) {
        return Promise.resolve({ materials: [] })
      }
      if (key === `teacher-surveys:${classroom.id}`) {
        return Promise.resolve({ surveys: [] })
      }
      return fetcher()
    })

    render(<TeacherClassroomView classroom={classroom} selectedAssignmentId={null} />)

    expect(await screen.findByRole('alert')).toHaveTextContent("Classwork couldn't load")
    expect(screen.queryByText('No classwork yet')).not.toBeInTheDocument()

    assignmentsShouldFail = false
    fireEvent.click(screen.getByRole('button', { name: 'Retry' }))

    expect(await screen.findByRole('button', { name: 'Restored assignment' })).toBeInTheDocument()
    expect(screen.queryByRole('alert')).not.toBeInTheDocument()
    expect(mockInvalidateCachedJSON).toHaveBeenCalledWith(`teacher-assignments:${classroom.id}`)
    expect(mockInvalidateCachedJSON).toHaveBeenCalledWith(`teacher-materials:${classroom.id}`)
    expect(mockInvalidateCachedJSON).toHaveBeenCalledWith(`teacher-surveys:${classroom.id}`)
    expect(consoleError).toHaveBeenCalledWith('Error loading assignments:', expect.any(Error))
  })

  it('treats a survey list failure as a retryable classwork failure', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {})
    let surveysShouldFail = true
    mockFetchJSONWithCache.mockImplementation((key: string, fetcher: () => Promise<unknown>) => {
      if (key === `teacher-assignments:${classroom.id}`) return Promise.resolve({ assignments: [] })
      if (key === `teacher-materials:${classroom.id}`) return Promise.resolve({ materials: [] })
      if (key === `teacher-surveys:${classroom.id}`) {
        if (surveysShouldFail) return Promise.reject(new Error('Surveys unavailable'))
        return Promise.resolve({
          surveys: [makeSurveySummary('survey-restored', 'Recovered survey')],
        })
      }
      return fetcher()
    })

    render(<TeacherClassroomView classroom={classroom} selectedAssignmentId={null} />)

    expect(await screen.findByRole('alert')).toHaveTextContent("Classwork couldn't load")
    expect(screen.queryByText('No classwork yet')).not.toBeInTheDocument()

    surveysShouldFail = false
    fireEvent.click(screen.getByRole('button', { name: 'Retry' }))

    expect(await screen.findByRole('button', { name: 'Recovered survey' })).toBeInTheDocument()
    expect(screen.queryByRole('alert')).not.toBeInTheDocument()
  })

  it('keeps failed classwork in a blocking state while reactivating the tab', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {})
    let assignmentAttempts = 0
    let rejectReactivation: ((reason: Error) => void) | null = null
    mockFetchJSONWithCache.mockImplementation((key: string, fetcher: () => Promise<unknown>) => {
      if (key === `teacher-assignments:${classroom.id}`) {
        assignmentAttempts += 1
        if (assignmentAttempts === 1) {
          return Promise.reject(new Error('Assignments unavailable'))
        }
        if (assignmentAttempts === 2) {
          return new Promise((_resolve, reject) => {
            rejectReactivation = reject
          })
        }
        return Promise.resolve({
          assignments: [makeAssignmentSummary('assignment-recovered', 'Recovered after reactivation')],
        })
      }
      if (key === `teacher-materials:${classroom.id}`) return Promise.resolve({ materials: [] })
      if (key === `teacher-surveys:${classroom.id}`) return Promise.resolve({ surveys: [] })
      return fetcher()
    })

    const view = render(
      <TeacherClassroomView classroom={classroom} selectedAssignmentId={null} isActive />
    )
    expect(await screen.findByRole('alert')).toHaveTextContent("Classwork couldn't load")

    view.rerender(
      <TeacherClassroomView classroom={classroom} selectedAssignmentId={null} isActive={false} />
    )
    view.rerender(
      <TeacherClassroomView classroom={classroom} selectedAssignmentId={null} isActive />
    )

    expect(await screen.findByRole('heading', { name: 'Loading classwork' })).toBeInTheDocument()
    expect(screen.queryByText('No classwork yet')).not.toBeInTheDocument()
    await waitFor(() => expect(rejectReactivation).toEqual(expect.any(Function)))

    await act(async () => {
      rejectReactivation?.(new Error('Assignments still unavailable'))
    })
    expect(await screen.findByRole('alert')).toHaveTextContent("Classwork couldn't load")

    fireEvent.click(screen.getByRole('button', { name: 'Retry' }))
    expect(await screen.findByRole('button', { name: 'Recovered after reactivation' })).toBeInTheDocument()
  })

  it('does not reopen a stale assignment cookie when URL selection is on summary', async () => {
    document.cookie = `${encodeURIComponent(`teacherAssignmentsSelection:${classroom.id}`)}=${encodeURIComponent('assignment-1')}; Path=/; SameSite=Lax`

    render(<TeacherClassroomView classroom={classroom} selectedAssignmentId={null} />)

    await waitFor(() => {
      expect(screen.getByRole('button', { name: 'Assignment One' })).toBeInTheDocument()
    })

    expect(screen.queryByTestId('teacher-work-panel')).not.toBeInTheDocument()
  })

  it('refreshes Classwork once on returning from multiple grade saves', async () => {
    ;(global.fetch as ReturnType<typeof vi.fn>).mockResolvedValue({
      ok: true, json: async () => makeAssignmentDetails('assignment-1', 'Assignment One', 'student-1'),
    })
    const { rerender } = render(<TeacherClassroomView classroom={classroom} selectedAssignmentId="assignment-1" />)
    await screen.findByTestId('teacher-work-panel')
    const key = `teacher-assignments:${classroom.id}`
    const reads = () => mockFetchJSONWithCache.mock.calls.filter(([name]) => name === key).length
    const before = reads()
    for (const studentId of ['student-1', 'student-2']) {
      act(() => {
        window.dispatchEvent(new CustomEvent(TEACHER_GRADE_UPDATED_EVENT, {
          detail: { assignmentId: 'assignment-1', studentId, doc: null },
        }))
      })
    }
    expect(reads()).toBe(before)
    rerender(<TeacherClassroomView classroom={classroom} selectedAssignmentId={null} />)
    await screen.findByRole('button', { name: 'Assignment One' })
    expect(mockInvalidateCachedJSON).toHaveBeenCalledWith(key)
    await waitFor(() => expect(reads()).toBe(before + 1))
  })

  it('invalidates gradebook caches when assignment grade updates arrive', async () => {
    render(<TeacherClassroomView classroom={classroom} selectedAssignmentId={null} />)

    await waitFor(() => {
      expect(screen.getByRole('button', { name: 'Assignment One' })).toBeInTheDocument()
    })

    act(() => {
      window.dispatchEvent(
        new CustomEvent(TEACHER_GRADE_UPDATED_EVENT, {
          detail: {
            assignmentId: 'assignment-1',
            studentId: 'student-1',
            doc: null,
          },
        })
      )
    })

    expect(mockInvalidateGradebookForClassroom).toHaveBeenCalledWith(classroom.id)
  })

  it('uses the shared class-days client without caching failed class-day loads as empty successes', async () => {
    const consoleError = vi.spyOn(console, 'error').mockImplementation(() => {})
    mockFetchClassDaysForClassroom.mockRejectedValueOnce(new Error('Class days unavailable'))

    render(<TeacherClassroomView classroom={classroom} selectedAssignmentId={null} />)

    await waitFor(() => {
      expect(screen.getByRole('button', { name: 'Assignment One' })).toBeInTheDocument()
    })

    expect(mockFetchClassDaysForClassroom).toHaveBeenCalledWith(classroom.id)
    expect(mockFetchJSONWithCache).not.toHaveBeenCalledWith(
      `class-days:${classroom.id}`,
      expect.any(Function),
      expect.any(Number),
    )
    expect(consoleError).toHaveBeenCalledWith('Error loading class days:', expect.any(Error))
  })

  it('shows classwork before pending class days and supplies the schedule when it arrives', async () => {
    const pendingDays = createDeferred<ClassDay[]>()
    const days: ClassDay[] = [{ date: '2026-11-02', is_class_day: true, prompt_text: null }]
    mockFetchClassDaysForClassroom.mockReturnValueOnce(pendingDays.promise)

    render(<TeacherClassroomView classroom={classroom} selectedAssignmentId={null} />)
    expect(await screen.findByRole('button', { name: 'Assignment One' })).toBeInTheDocument()
    expect(mockAssignmentModalRender.mock.calls.at(-1)![0].classDays).toEqual([])
    await act(async () => { pendingDays.resolve(days); await pendingDays.promise })
    await waitFor(() => expect(mockAssignmentModalRender.mock.calls.at(-1)![0].classDays).toEqual(days))
  })

  it('shares the provider read and displays classwork before its schedule arrives', async () => {
    const pendingDays = createDeferred<ClassDay[]>()
    const days: ClassDay[] = [{ date: '2026-11-02', is_class_day: true, prompt_text: null }]
    mockFetchClassDaysForClassroom.mockReturnValueOnce(pendingDays.promise)
    render(<ClassDaysProvider classroomId={classroom.id}><TeacherClassroomView classroom={classroom} selectedAssignmentId={null} /></ClassDaysProvider>)

    expect(await screen.findByRole('button', { name: 'Assignment One' })).toBeInTheDocument()
    expect(mockFetchClassDaysForClassroom).toHaveBeenCalledTimes(1)
    expect(mockAssignmentModalRender.mock.calls.at(-1)![0].classDays).toEqual([])
    await act(async () => { pendingDays.resolve(days); await pendingDays.promise })
    await waitFor(() => expect(mockAssignmentModalRender.mock.calls.at(-1)![0].classDays).toEqual(days))
    expect(mockFetchClassDaysForClassroom).toHaveBeenCalledTimes(1)
  })

  it('keeps provider-backed classwork visible when the pending schedule fails', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {})
    let rejectDays!: (error: Error) => void
    mockFetchClassDaysForClassroom.mockReturnValueOnce(new Promise<ClassDay[]>((_, reject) => { rejectDays = reject }))
    render(<ClassDaysProvider classroomId={classroom.id}><TeacherClassroomView classroom={classroom} selectedAssignmentId={null} /></ClassDaysProvider>)

    const assignment = await screen.findByRole('button', { name: 'Assignment One' })
    expect(mockFetchClassDaysForClassroom).toHaveBeenCalledTimes(1)
    await act(async () => { rejectDays(new Error('Class days unavailable')) })
    expect(assignment.isConnected).toBe(true)
    expect(screen.queryByText("Classwork couldn't load")).not.toBeInTheDocument()
    expect(mockAssignmentModalRender.mock.calls.at(-1)![0].classDays).toEqual([])
  })

  it('does not publish late class days from a previous classroom into the assignment modal', async () => {
    const replacement = { ...classroom, id: 'classroom-2', title: 'Chemistry' }
    const oldDays = createDeferred<ClassDay[]>()
    const newDays = [{ date: '2026-11-03', is_class_day: true, prompt_text: null }]
    mockFetchClassDaysForClassroom.mockImplementation((id: string) => id === classroom.id ? oldDays.promise : Promise.resolve(newDays))
    mockFetchJSONWithCache.mockImplementation((key: string) => {
      if (key.startsWith('teacher-assignments:')) return Promise.resolve({ assignments: [makeAssignmentSummary('assignment-1', 'Assignment One')] })
      if (key.startsWith('teacher-materials:')) return Promise.resolve({ materials: [] })
      if (key.startsWith('teacher-surveys:')) return Promise.resolve({ surveys: [] })
      throw new Error(`Unexpected request ${key}`)
    })
    const view = render(<TeacherClassroomView classroom={classroom} selectedAssignmentId={null} />)
    await screen.findByRole('button', { name: 'Assignment One' })
    view.rerender(<TeacherClassroomView classroom={replacement} selectedAssignmentId={null} />)
    await waitFor(() => expect(mockAssignmentModalRender.mock.calls.at(-1)![0].classDays).toEqual(newDays))
    await act(async () => { oldDays.resolve([{ date: '2026-11-02', is_class_day: true, prompt_text: null }]); await oldDays.promise })
    expect(mockAssignmentModalRender.mock.calls.at(-1)![0].classDays).toEqual(newDays)
  })

  it('ignores stale teacher classwork loads after switching classrooms', async () => {
    const secondClassroom = { ...classroom, id: 'classroom-2', title: 'Chemistry' }
    let resolveFirstAssignments: (() => void) | null = null
    mockFetchJSONWithCache.mockImplementation((key: string, fetcher: () => Promise<unknown>) => {
      if (key === `teacher-assignments:${classroom.id}`) {
        return new Promise((resolve) => {
          resolveFirstAssignments = () => resolve({
            assignments: [
              makeAssignmentSummary('assignment-first', 'First classroom assignment', {
                classroom_id: classroom.id,
              }),
            ],
          })
        })
      }
      if (key === `teacher-materials:${classroom.id}`) {
        return Promise.resolve({ materials: [] })
      }
      if (key === `teacher-surveys:${classroom.id}`) {
        return Promise.resolve({ surveys: [] })
      }
      if (key === `teacher-assignments:${secondClassroom.id}`) {
        return Promise.resolve({
          assignments: [
            makeAssignmentSummary('assignment-second', 'Second classroom assignment', {
              classroom_id: secondClassroom.id,
            }),
          ],
        })
      }
      if (key === `teacher-materials:${secondClassroom.id}`) {
        return Promise.resolve({ materials: [] })
      }
      if (key === `teacher-surveys:${secondClassroom.id}`) {
        return Promise.resolve({ surveys: [] })
      }
      return fetcher()
    })

    const view = render(<TeacherClassroomView classroom={classroom} selectedAssignmentId={null} />)

    await waitFor(() => {
      expect(resolveFirstAssignments).toEqual(expect.any(Function))
    })

    view.rerender(<TeacherClassroomView classroom={secondClassroom} selectedAssignmentId={null} />)

    expect(await screen.findByRole('button', { name: 'Second classroom assignment' })).toBeInTheDocument()

    await act(async () => {
      resolveFirstAssignments?.()
    })

    expect(screen.getByRole('button', { name: 'Second classroom assignment' })).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'First classroom assignment' })).not.toBeInTheDocument()
  })

  it('hides already-loaded teacher classwork while the next classroom loads', async () => {
    const secondClassroom = { ...classroom, id: 'classroom-2', title: 'Chemistry' }
    let resolveSecondAssignments: (() => void) | null = null
    mockFetchJSONWithCache.mockImplementation((key: string, fetcher: () => Promise<unknown>) => {
      if (key === `teacher-assignments:${classroom.id}`) {
        return Promise.resolve({
          assignments: [
            makeAssignmentSummary('assignment-first', 'First classroom assignment', {
              classroom_id: classroom.id,
            }),
          ],
        })
      }
      if (key === `teacher-materials:${classroom.id}`) {
        return Promise.resolve({
          materials: [
            makeMaterialSummary('material-first', 'First classroom material', {
              classroom_id: classroom.id,
            }),
          ],
        })
      }
      if (key === `teacher-surveys:${classroom.id}`) {
        return Promise.resolve({ surveys: [] })
      }
      if (key === `teacher-assignments:${secondClassroom.id}`) {
        return new Promise((resolve) => {
          resolveSecondAssignments = () => resolve({
            assignments: [
              makeAssignmentSummary('assignment-second', 'Second classroom assignment', {
                classroom_id: secondClassroom.id,
              }),
            ],
          })
        })
      }
      if (key === `teacher-materials:${secondClassroom.id}`) {
        return Promise.resolve({ materials: [] })
      }
      if (key === `teacher-surveys:${secondClassroom.id}`) {
        return Promise.resolve({ surveys: [] })
      }
      return fetcher()
    })

    const view = render(<TeacherClassroomView classroom={classroom} selectedAssignmentId={null} />)

    await screen.findByRole('button', { name: 'First classroom assignment' })
    expect(screen.getByRole('button', { name: 'Open First classroom material' })).toBeInTheDocument()

    view.rerender(<TeacherClassroomView classroom={secondClassroom} selectedAssignmentId={null} />)

    expect(screen.queryByRole('button', { name: 'First classroom assignment' })).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Open First classroom material' })).not.toBeInTheDocument()

    await waitFor(() => {
      expect(resolveSecondAssignments).toEqual(expect.any(Function))
    })
    await act(async () => {
      resolveSecondAssignments?.()
    })

    expect(await screen.findByRole('button', { name: 'Second classroom assignment' })).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'First classroom assignment' })).not.toBeInTheDocument()
  })

  it('hides the selected assignment workspace while the next classroom loads', async () => {
    const secondClassroom = { ...classroom, id: 'classroom-2', title: 'Chemistry' }
    let resolveSecondAssignments: (() => void) | null = null
    let detailFetchCount = 0

    mockFetchJSONWithCache.mockImplementation((key: string, fetcher: () => Promise<unknown>) => {
      if (key === `teacher-assignments:${classroom.id}`) {
        return Promise.resolve({
          assignments: [
            makeAssignmentSummary('assignment-first', 'First classroom assignment', {
              classroom_id: classroom.id,
            }),
          ],
        })
      }
      if (key === `teacher-materials:${classroom.id}`) {
        return Promise.resolve({ materials: [] })
      }
      if (key === `teacher-surveys:${classroom.id}`) {
        return Promise.resolve({ surveys: [] })
      }
      if (key === `teacher-assignments:${secondClassroom.id}`) {
        return new Promise((resolve) => {
          resolveSecondAssignments = () => resolve({
            assignments: [
              makeAssignmentSummary('assignment-second', 'Second classroom assignment', {
                classroom_id: secondClassroom.id,
              }),
            ],
          })
        })
      }
      if (key === `teacher-materials:${secondClassroom.id}`) {
        return Promise.resolve({ materials: [] })
      }
      if (key === `teacher-surveys:${secondClassroom.id}`) {
        return Promise.resolve({ surveys: [] })
      }
      return fetcher()
    })
    ;(global.fetch as ReturnType<typeof vi.fn>).mockImplementation((input: RequestInfo | URL) => {
      const url = String(input)

      if (url === '/api/teacher/assignments/assignment-first') {
        detailFetchCount += 1
        const details = makeAssignmentDetails('assignment-first', 'First classroom assignment', 'student-1')
        return Promise.resolve({
          ok: true,
          json: async () => ({
            ...details,
            assignment: {
              ...details.assignment,
              classroom_id: classroom.id,
            },
          }),
        })
      }

      return Promise.resolve({
        ok: false,
        json: async () => ({ error: `Unhandled fetch: ${url}` }),
      })
    })

    const view = render(
      <TeacherClassroomView
        classroom={classroom}
        selectedAssignmentId="assignment-first"
      />,
    )

    expect(await screen.findByTestId('teacher-work-panel')).toHaveTextContent('grading:assignment-first:student-1')
    expect(detailFetchCount).toBe(1)

    view.rerender(
      <TeacherClassroomView
        classroom={secondClassroom}
        selectedAssignmentId="assignment-first"
      />,
    )

    expect(screen.queryByTestId('teacher-work-panel')).not.toBeInTheDocument()

    await waitFor(() => {
      expect(resolveSecondAssignments).toEqual(expect.any(Function))
    })
    await act(async () => {
      resolveSecondAssignments?.()
    })

    expect(screen.queryByTestId('teacher-work-panel')).not.toBeInTheDocument()
    expect(detailFetchCount).toBe(1)
  })

  it('reverses the current classwork order without saving a reorder', async () => {
    render(<TeacherClassroomView classroom={classroom} selectedAssignmentId={null} />)
    const first = await screen.findByRole('button', { name: 'Assignment One' })
    const second = screen.getByRole('button', { name: 'Assignment Two' })
    expect(first.compareDocumentPosition(second) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()

    getClassworkOrganizeAction()
    const toggle = screen.getByRole('menuitemcheckbox', { name: 'Reverse order' })
    expect(toggle).toHaveAttribute('aria-checked', 'false')
    fireEvent.click(toggle)
    expect(second.compareDocumentPosition(first) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    expect(fetch).not.toHaveBeenCalledWith(expect.stringContaining('/classwork/reorder'), expect.anything())

    getClassworkOrganizeAction()
    expect(screen.getByRole('menuitemcheckbox', { name: 'Reverse order' })).toHaveAttribute('aria-checked', 'true')
    fireEvent.click(screen.getByRole('menuitemcheckbox', { name: 'Reverse order' }))
    expect(first.compareDocumentPosition(second) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
  })

  it('saves a drag in reverse view in the underlying forward order', async () => {
    vi.mocked(fetch).mockResolvedValue({ ok: true, json: async () => ({}) } as Response)
    render(<TeacherClassroomView classroom={classroom} selectedAssignmentId={null} />)
    await screen.findByRole('button', { name: 'Assignment One' })
    toggleClassworkOrganize()
    getClassworkOrganizeAction()
    fireEvent.click(screen.getByRole('menuitemcheckbox', { name: 'Reverse order' }))
    await act(async () => {
      mockClassworkDragEnd?.({ active: { id: 'assignment-1' }, over: { id: 'assignment-2' } })
    })
    expect(fetch).toHaveBeenCalledWith(expect.stringContaining('/classwork/reorder'), expect.objectContaining({
      body: JSON.stringify({ items: [
        { type: 'assignment', id: 'assignment-2' },
        { type: 'assignment', id: 'assignment-1' },
      ] }),
    }))
    const first = screen.getByRole('button', { name: 'Assignment One' })
    const second = screen.getByRole('button', { name: 'Assignment Two' })
    expect(first.compareDocumentPosition(second) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
  })

  it('keeps Edit classwork and Markdown actions in the summary More menu', async () => {
    const onEditModeChange = vi.fn()
    const onOpenMarkdownEditor = vi.fn()

    render(
      <TeacherClassroomView
        classroom={classroom}
        selectedAssignmentId={null}
        onEditModeChange={onEditModeChange}
        onOpenMarkdownEditor={onOpenMarkdownEditor}
        showMarkdownEditorOption
      />,
    )

    await waitFor(() => {
      expect(screen.getByRole('button', { name: 'Assignment One' })).toBeInTheDocument()
    })

    const newClasswork = screen.getByRole('button', { name: 'New classwork' })
    expect(newClasswork).toHaveTextContent('New classwork')
    expect(newClasswork.querySelector('svg')).not.toBeNull()
    expect(newClasswork).toHaveAttribute('aria-haspopup', 'menu')
    expect(getClassworkOrganizeAction()).toHaveAttribute('aria-checked', 'false')
    expect(screen.getByTestId('assignment-summary-actionbar-center')).toHaveClass('grid')
    expect(screen.getByRole('region', { name: 'Classwork actions' })).toBeInTheDocument()
    expect(newClasswork.closest('.fixed')).toBeNull()
    expect(screen.queryByRole('button', { name: 'Open assignment code editor' })).not.toBeInTheDocument()
    expect(screen.getByRole('menuitem', { name: 'Edit all assignments in Markdown' })).toBeInTheDocument()

    fireEvent.click(screen.getByRole('menuitem', { name: 'Edit all assignments in Markdown' }))
    expect(onOpenMarkdownEditor).toHaveBeenCalledTimes(1)

    toggleClassworkOrganize()

    expect(screen.getByRole('button', { name: 'New classwork' })).toBeInTheDocument()
    expect(getClassworkOrganizeAction()).toHaveAttribute('aria-checked', 'true')
    expect(screen.getByRole('menuitem', { name: 'Edit all assignments in Markdown' })).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Open assignment code editor' })).not.toBeInTheDocument()
    expect(onEditModeChange).toHaveBeenLastCalledWith(true)

    toggleClassworkOrganize()
    expect(onEditModeChange).toHaveBeenLastCalledWith(false)
    expect(getClassworkOrganizeAction()).toHaveAttribute('aria-checked', 'false')
    expect(screen.getByRole('button', { name: 'New classwork' })).toBeInTheDocument()
    expect(screen.getByRole('menuitem', { name: 'Edit all assignments in Markdown' })).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Open assignment code editor' })).not.toBeInTheDocument()
  })

  it('opens the Blueprint drafting dialog beside New classwork', async () => {
    ;(global.fetch as ReturnType<typeof vi.fn>).mockResolvedValue({
      ok: true,
      json: async () => ({ context: null }),
    })
    render(<TeacherClassroomView classroom={classroom} selectedAssignmentId={null} />)

    await waitFor(() => expect(screen.getByRole('button', { name: 'New classwork' })).toBeEnabled())
    const guidedAction = screen.getByRole('button', { name: 'Draft with Blueprint' })
    expect(guidedAction).not.toHaveAttribute('aria-disabled', 'true')
    fireEvent.click(guidedAction)

    expect(await screen.findByRole('dialog', { name: 'Draft assignment with Blueprint' })).toBeInTheDocument()
    expect(await screen.findByText(/no saved Blueprint Version/i)).toBeInTheDocument()
    expect(screen.queryByRole('dialog', { name: 'New Assignment' })).toBeNull()
  })

  it('toggles selected assignment student gridlines from More actions', async () => {
    ;(global.fetch as ReturnType<typeof vi.fn>).mockResolvedValue({
      ok: true, json: async () => makeAssignmentDetails('assignment-1', 'Assignment One', 'student-1'),
    })
    render(<TeacherClassroomView classroom={classroom} selectedAssignmentId="assignment-1" />)
    await waitFor(() => expect(screen.getByRole('toolbar', { name: 'Assignment grading actions' })).toBeInTheDocument())
    fireEvent.click(await screen.findByRole('button', { name: 'More actions' }))
    expect(screen.getByRole('menuitemcheckbox', { name: 'Show gridlines' })).toHaveAttribute('aria-checked', 'false')
    fireEvent.click(screen.getByRole('menuitemcheckbox', { name: 'Show gridlines' }))
    fireEvent.click(await screen.findByRole('button', { name: 'More actions' }))
    expect(screen.getByRole('menuitemcheckbox', { name: 'Show gridlines' })).toHaveAttribute('aria-checked', 'true')
  })

  it('opens selected assignment Markdown and returns to visual mode on normal edit', async () => {
    ;(global.fetch as ReturnType<typeof vi.fn>).mockImplementation((input: RequestInfo | URL) => {
      const url = String(input)
      return Promise.resolve({ ok: true, json: async () =>
        url.endsWith('/assignment-1') ? makeAssignmentDetails('assignment-1', 'Assignment One', 'student-1') :
        url.includes('class-days') ? { class_days: [] } :
        url.includes('materials') ? { materials: [] } :
        url.includes('surveys') ? { surveys: [] } :
        { assignments: [makeAssignmentSummary('assignment-1', 'Assignment One')] }
      })
    })
    render(<TeacherClassroomView classroom={classroom} selectedAssignmentId="assignment-1" />)
    await waitFor(() => expect(screen.getByRole('toolbar', { name: 'Assignment grading actions' })).toBeInTheDocument())
    fireEvent.click(await screen.findByRole('button', { name: 'More actions' }))
    fireEvent.click(screen.getByRole('menuitem', { name: 'Edit Markdown' }))
    expect(screen.getByRole('dialog')).toHaveAttribute('data-instructions-mode', 'markdown')
    expect(mockAssignmentModalRender.mock.calls.at(-1)![0].classroomName).toBe(classroom.title)
    expect(screen.getByRole('dialog')).toHaveTextContent('Editing Assignment One')
    fireEvent.click(screen.getByRole('button', { name: 'Close assignment modal' }))
    fireEvent.click(screen.getByRole('button', { name: 'More actions' }))
    fireEvent.click(screen.getByRole('menuitem', { name: 'Edit Assignment' }))
    expect(screen.getByRole('dialog')).toHaveAttribute('data-instructions-mode', 'visual')
  })

  it('opens visual editing from the selected assignment title after Markdown editing closes', async () => {
    ;(global.fetch as ReturnType<typeof vi.fn>).mockImplementation((input: RequestInfo | URL) => {
      const url = String(input)
      return Promise.resolve({ ok: true, json: async () =>
        url.endsWith('/assignment-1') ? makeAssignmentDetails('assignment-1', 'Assignment One', 'student-1') :
        url.includes('class-days') ? { class_days: [] } :
        url.includes('materials') ? { materials: [] } :
        url.includes('surveys') ? { surveys: [] } :
        { assignments: [makeAssignmentSummary('assignment-1', 'Assignment One')] }
      })
    })
    render(<TeacherClassroomView classroom={classroom} selectedAssignmentId="assignment-1" />)
    await waitFor(() => expect(screen.getByRole('toolbar', { name: 'Assignment grading actions' })).toBeInTheDocument())

    fireEvent.click(await screen.findByRole('button', { name: 'More actions' }))
    fireEvent.click(screen.getByRole('menuitem', { name: 'Edit Markdown' }))
    expect(screen.getByRole('dialog')).toHaveAttribute('data-instructions-mode', 'markdown')
    fireEvent.click(screen.getByRole('button', { name: 'Close assignment modal' }))
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()

    const editTitle = screen.getByRole('button', { name: 'Edit A1 Assignment One' })
    expect(editTitle).toHaveAttribute('title', 'A1 Assignment One')
    expect(editTitle.querySelector('svg.lucide-pencil')).toHaveAttribute('aria-hidden', 'true')
    fireEvent.click(editTitle)

    expect(screen.getByRole('dialog')).toHaveAttribute('data-instructions-mode', 'visual')
    fireEvent.click(screen.getByRole('button', { name: 'Close assignment modal' }))
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
  })

  it('disables the selected assignment title editor for archived classrooms', async () => {
    ;(global.fetch as ReturnType<typeof vi.fn>).mockImplementation((input: RequestInfo | URL) => {
      const url = String(input)
      return Promise.resolve({ ok: true, json: async () =>
        url.endsWith('/assignment-2') ? makeAssignmentDetails('assignment-2', 'Assignment Two', 'student-1') :
        { class_days: [] }
      })
    })
    render(
      <TeacherClassroomView
        classroom={{ ...classroom, archived_at: '2026-06-01T12:00:00Z' }}
        selectedAssignmentId="assignment-2"
      />,
    )

    const editTitle = await screen.findByRole('button', { name: 'Edit A2 Assignment Two' })
    await waitFor(() => expect(editTitle).toBeDisabled())
    expect(editTitle.querySelector('svg.lucide-pencil')).not.toBeInTheDocument()
    fireEvent.click(editTitle)
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
  })

  it('keeps the selected assignment title editor disabled until its details load', async () => {
    const assignmentDetails = createDeferred<{ ok: boolean; json: () => Promise<unknown> }>()
    ;(global.fetch as ReturnType<typeof vi.fn>).mockImplementation((input: RequestInfo | URL) => {
      const url = String(input)
      if (url.endsWith('/assignment-2')) return assignmentDetails.promise
      return Promise.resolve({ ok: true, json: async () => ({ class_days: [] }) })
    })
    render(<TeacherClassroomView classroom={classroom} selectedAssignmentId="assignment-2" />)

    const editTitle = await screen.findByRole('button', { name: 'Edit A2 Assignment Two' })
    expect(editTitle).toHaveAttribute('aria-disabled', 'true')
    expect(editTitle.querySelector('svg.lucide-pencil')).not.toBeInTheDocument()
    fireEvent.click(editTitle)
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()

    await act(async () => {
      assignmentDetails.resolve({
        ok: true,
        json: async () => makeAssignmentDetails('assignment-2', 'Assignment Two', 'student-1'),
      })
    })

    await waitFor(() => expect(screen.getByRole('button', { name: 'Edit A2 Assignment Two' })).not.toHaveAttribute('aria-disabled'))
    fireEvent.click(screen.getByRole('button', { name: 'Edit A2 Assignment Two' }))
    expect(screen.getByRole('dialog')).toHaveTextContent('Editing Assignment Two')
  })

  it('opens the calendar-selected material and clears its URL selection when closed', async () => {
    const material = makeMaterialSummary('material-calendar', 'Calendar reading')
    vi.mocked(fetch).mockResolvedValue({ ok: true, json: async () => ({ item: material, draft: null, sourceRevision: 'a'.repeat(64) }) } as Response)
    mockFetchJSONWithCache.mockImplementation((key: string) => Promise.resolve(
      key.includes('materials') ? { materials: [material] } : key.includes('surveys') ? { surveys: [] } : { assignments: [] }
    ))
    const updateSearchParams = vi.fn()
    render(<TeacherClassroomView classroom={classroom} selectedMaterialId={material.id} updateSearchParams={updateSearchParams} />, { wrapper: TooltipProvider })
    const dialog = await screen.findByRole('dialog', { name: 'Material' })
    await waitFor(() => expect(within(dialog).getByPlaceholderText('Title')).toHaveValue('Calendar reading'))
    fireEvent.click(within(dialog).getByRole('button', { name: 'Close material modal' }))
    await waitFor(() => expect(screen.queryByRole('dialog', { name: 'Material' })).not.toBeInTheDocument())
    const params = new URLSearchParams('tab=assignments&materialId=material-calendar')
    updateSearchParams.mock.calls.at(-1)?.[0](params)
    expect(params.has('materialId')).toBe(false)
  })

  it.each(['2026-10-21', '2099-01-01'])('applies material post date %s and invalidates calendar caches', async (dateValue) => {
    const material = makeMaterialSummary('material-post-date', 'Calendar reading')
    mockFetchJSONWithCache.mockImplementation((key: string) => Promise.resolve(
      key.includes('materials') ? { materials: [material] } : key.includes('surveys') ? { surveys: [] } : { assignments: [] }
    ))
    vi.mocked(fetch).mockImplementation((_input, init) => Promise.resolve({ ok: true, json: async () =>
      init?.method === 'PUT' ? { draft: { revision: 'revision-1' } } :
      init?.method === 'POST' ? { item: { ...material, posted_on: dateValue } } : { item: material, draft: null, sourceRevision: 'a'.repeat(64) },
    } as Response))
    render(<TeacherClassroomView classroom={classroom} selectedMaterialId={material.id} />, { wrapper: TooltipProvider })
    const dialog = await screen.findByRole('dialog', { name: 'Material' })
    await waitFor(() => expect(within(dialog).getByLabelText('Calendar date (Toronto)')).toBeEnabled())
    fireEvent.change(within(dialog).getByLabelText('Calendar date (Toronto)'), { target: { value: dateValue } })
    fireEvent.click(within(dialog).getByRole('button', { name: 'Apply changes', exact: true }))
    await waitFor(() => expect(fetch).toHaveBeenCalledWith(
      expect.stringContaining('/classwork-authoring/material/material-post-date'),
      expect.objectContaining({ method: 'PUT', body: expect.stringContaining(`"posted_on":"${dateValue}"`) }),
    ))
    await waitFor(() => expect(dialog).not.toBeInTheDocument())
    expect(mockInvalidateCachedJSON).toHaveBeenCalledWith(`teacher-materials:${classroom.id}`)
    expect(mockInvalidateCachedJSON).toHaveBeenCalledWith(`student-materials:${classroom.id}`)
  })

  it('follows Back and Forward for URL-owned material dialogs without closing a local new-material dialog', async () => {
    const material = makeMaterialSummary('material-history', 'History reading')
    vi.mocked(fetch).mockResolvedValue({ ok: true, json: async () => ({ item: material, draft: null, sourceRevision: 'a'.repeat(64) }) } as Response)
    mockFetchJSONWithCache.mockImplementation((key: string) => Promise.resolve(
      key.includes('materials') ? { materials: [material] } : key.includes('surveys') ? { surveys: [] } : { assignments: [] }
    ))
    const view = render(<TeacherClassroomView classroom={classroom} selectedMaterialId={material.id} isActive />, { wrapper: TooltipProvider })
    await screen.findByRole('dialog', { name: 'Material' })
    view.rerender(<TeacherClassroomView classroom={classroom} selectedMaterialId={null} isActive={false} />)
    expect(screen.queryByRole('dialog', { name: 'Material' })).not.toBeInTheDocument()
    view.rerender(<TeacherClassroomView classroom={classroom} selectedMaterialId={material.id} isActive />)
    await screen.findByRole('dialog', { name: 'Material' })
    view.rerender(<TeacherClassroomView classroom={classroom} selectedMaterialId={null} isActive />)
    expect(screen.queryByRole('dialog', { name: 'Material' })).not.toBeInTheDocument()
    openAddClassworkMenu()
    fireEvent.click(screen.getByRole('menuitem', { name: 'Material' }))
    expect(screen.getByRole('dialog', { name: 'New Material' })).toBeVisible()
    view.rerender(<TeacherClassroomView classroom={{ ...classroom }} selectedMaterialId={null} isActive />)
    expect(screen.getByRole('dialog', { name: 'New Material' })).toBeVisible()
    view.rerender(<TeacherClassroomView classroom={{ ...classroom, id: 'replacement-classroom' }} selectedMaterialId={null} isActive />)
    expect(screen.queryByRole('dialog', { name: 'New Material' })).not.toBeInTheDocument()
  })

  it('keeps a late material save from closing a replacement local material dialog', async () => {
    const response = createDeferred<any>()
    vi.mocked(fetch).mockImplementation((input) => String(input).endsWith('/classwork-authoring/material/new')
      ? response.promise : Promise.resolve({ ok: true, json: async () => ({}) } as Response))
    const view = render(<TeacherClassroomView classroom={classroom} />, { wrapper: TooltipProvider })
    await screen.findByRole('button', { name: 'Assignment One' })
    openAddClassworkMenu()
    fireEvent.click(screen.getByRole('menuitem', { name: 'Material' }))
    const dialog = screen.getByRole('dialog', { name: 'New Material' })
    fireEvent.change(within(dialog).getByPlaceholderText('Title'), { target: { value: 'First material' } })
    fireEvent.click(within(dialog).getByRole('button', { name: 'Close material modal' }))
    await waitFor(() => expect(fetch).toHaveBeenCalledWith(expect.stringContaining('/classwork-authoring/material/new'), expect.anything()))
    view.unmount()
    render(<TeacherClassroomView classroom={classroom} />, { wrapper: TooltipProvider })
    await screen.findByRole('button', { name: 'Assignment One' })
    openAddClassworkMenu()
    fireEvent.click(screen.getByRole('menuitem', { name: 'Material' }))
    fireEvent.change(screen.getByPlaceholderText('Title'), { target: { value: 'Replacement' } })
    await act(async () => response.resolve({ ok: true, json: async () => ({ item: makeMaterialSummary('saved', 'First material', { is_draft: true }) }) }))
    expect(screen.getByRole('dialog', { name: 'New Material' })).toBeVisible()
    expect(screen.getByPlaceholderText('Title')).toHaveValue('Replacement')
  })

  it('reopens a body-only draft with its generated title hidden', async () => {
    const material = makeMaterialSummary('body-draft', 'Untitled 2026-11-08 12:00:00', { is_draft: true, released_at: null })
    mockFetchJSONWithCache.mockImplementation((key: string) => Promise.resolve(
      key.includes('materials') ? { materials: [material] } : key.includes('surveys') ? { surveys: [] } : { assignments: [] }
    ))
    render(<TeacherClassroomView classroom={classroom} selectedMaterialId={material.id} />, { wrapper: TooltipProvider })
    const dialog = await screen.findByRole('dialog', { name: 'Material' })
    expect(within(dialog).getByPlaceholderText('Title')).toHaveValue('')
  })

  it('posts a draft material using only the source-checked publication action', async () => {
    const material = makeMaterialSummary('post-cas', 'Draft', { is_draft: true, released_at: null })
    mockFetchJSONWithCache.mockImplementation((key: string) => Promise.resolve(
      key.includes('materials') ? { materials: [material] } : key.includes('surveys') ? { surveys: [] } : { assignments: [] }
    ))
    vi.mocked(fetch).mockImplementation((_input, init) => Promise.resolve({ ok: true, json: async () =>
      init?.method === 'POST' ? { item: { ...material, is_draft: false }, sourceRevision: 'b'.repeat(64) } :
        { item: material, draft: null, sourceRevision: 'a'.repeat(64) },
    } as Response))
    render(<TeacherClassroomView classroom={classroom} selectedMaterialId={material.id} />, { wrapper: TooltipProvider })
    await waitFor(() => expect(screen.getByPlaceholderText('Title')).toBeEnabled(), { timeout: 10000 })
    fireEvent.click(screen.getByRole('button', { name: 'Post', exact: true }))
    await waitFor(() => expect(fetch).toHaveBeenCalledWith(expect.stringContaining('/classwork-authoring/material/post-cas'), expect.objectContaining({
      method: 'POST', body: JSON.stringify({ expectedSourceRevision: 'a'.repeat(64), publication: { is_draft: false } }),
    })))
    expect(vi.mocked(fetch).mock.calls.some(([, init]) => init?.method === 'PATCH')).toBe(false)
  })

  it('shows stale material edits read-only and discards them only after confirmation', async () => {
    const material = makeMaterialSummary('stale-material', 'Current')
    mockFetchJSONWithCache.mockImplementation((key: string) => Promise.resolve(
      key.includes('materials') ? { materials: [material] } : key.includes('surveys') ? { surveys: [] } : { assignments: [] }
    ))
    vi.mocked(fetch).mockImplementation((_input, init) => Promise.resolve({ ok: true, json: async () =>
      init?.method === 'POST' ? { item: material, sourceRevision: 'b'.repeat(64) } :
        { item: material, sourceRevision: 'a'.repeat(64), draft: { stale: true, revision: 'saved-revision', content: { title: 'Older edit', content: material.content, posted_on: '2026-04-10' } } },
    } as Response))
    render(<TeacherClassroomView classroom={classroom} selectedMaterialId={material.id} />, { wrapper: TooltipProvider })
    await waitFor(() => expect(screen.getByPlaceholderText('Title')).toHaveValue('Older edit'), { timeout: 10000 })
    expect(screen.getByPlaceholderText('Title')).toBeDisabled()
    expect(vi.mocked(fetch).mock.calls.some(([, init]) => init?.method === 'POST')).toBe(false)
    fireEvent.click(screen.getByRole('button', { name: 'Discard saved edits' }))
    const confirmation = screen.getByRole('dialog', { name: 'Discard saved edits?' })
    expect(vi.mocked(fetch).mock.calls.some(([, init]) => init?.method === 'POST')).toBe(false)
    fireEvent.click(within(confirmation).getByRole('button', { name: 'Discard saved edits' }))
    await waitFor(() => expect(fetch).toHaveBeenCalledWith(expect.stringContaining('/classwork-authoring/material/stale-material'), expect.objectContaining({
      method: 'POST', body: JSON.stringify({ revision: 'saved-revision', discard: true }),
    })))
  })

  it('keeps the material recovery copy until a conflicting edit is explicitly discarded', async () => {
    const material = makeMaterialSummary('other-tab', 'Published')
    const key = `pika:material-recovery:teacher-recovery:${classroom.id}:${material.id}`
    mockFetchJSONWithCache.mockImplementation((key: string) => Promise.resolve(
      key.includes('materials') ? { materials: [material] } : key.includes('surveys') ? { surveys: [] } : { assignments: [] }
    ))
    vi.mocked(fetch).mockImplementation(async (_input, init) => init?.method === 'PUT'
      ? { ok: false, status: 409, json: async () => ({ error: 'Changed in another tab' }) } as Response
      : { ok: true, json: async () => ({ item: material, draft: null, sourceRevision: 'a'.repeat(64) }) } as Response)
    render(<TeacherClassroomView classroom={classroom} recoveryUserId="teacher-recovery" selectedMaterialId={material.id} />, { wrapper: TooltipProvider })
    await waitFor(() => expect(screen.getByPlaceholderText('Title')).toBeEnabled(), { timeout: 10000 })
    fireEvent.change(screen.getByPlaceholderText('Title'), { target: { value: 'My version' } })
    fireEvent.click(screen.getByRole('button', { name: 'Close material modal' }))
    fireEvent.click(await screen.findByRole('button', { name: 'Go back' }))
    expect(sessionStorage.getItem(key)).toContain('My version')
    fireEvent.click(await screen.findByRole('button', { name: 'Close material modal' }))
    fireEvent.click(await screen.findByRole('button', { name: 'Discard and close' }))
    expect(sessionStorage.getItem(key)).toBeNull()
    expect(vi.mocked(fetch).mock.calls.filter(([, init]) => init?.method === 'PUT')).toHaveLength(1)
  })

  it('saves an unposted material through the source-checked draft endpoint', async () => {
    const material = makeMaterialSummary('unposted-material', 'Draft', { is_draft: true, released_at: null })
    mockFetchJSONWithCache.mockImplementation((key: string) => Promise.resolve(
      key.includes('materials') ? { materials: [material] } : key.includes('surveys') ? { surveys: [] } : { assignments: [] }
    ))
    vi.mocked(fetch).mockImplementation((_input, init) => Promise.resolve({ ok: true, json: async () =>
      init?.method === 'PUT' ? { item: { ...material, title: 'Changed' }, draft: null, sourceRevision: 'b'.repeat(64) } :
        { item: material, draft: null, sourceRevision: 'a'.repeat(64) },
    } as Response))
    render(<TeacherClassroomView classroom={classroom} selectedMaterialId={material.id} />, { wrapper: TooltipProvider })
    await waitFor(() => expect(screen.getByPlaceholderText('Title')).toBeEnabled(), { timeout: 10000 })
    fireEvent.change(screen.getByPlaceholderText('Title'), { target: { value: 'Changed' } })
    fireEvent.click(screen.getByRole('button', { name: 'Close material modal' }))
    await waitFor(() => expect(fetch).toHaveBeenCalledWith(expect.stringContaining('/classwork-authoring/material/unposted-material'), expect.objectContaining({
      method: 'PUT', body: expect.stringContaining(`"expectedSourceRevision":"${'a'.repeat(64)}"`),
    })))
    const saveCall = vi.mocked(fetch).mock.calls.find(([, init]) => init?.method === 'PUT')
    expect(JSON.parse(String(saveCall?.[1]?.body))).toMatchObject({ saveAsDraft: true, expectedRevision: null, content: { title: 'Changed' } })
    expect(vi.mocked(fetch).mock.calls.some(([, init]) => init?.method === 'PATCH')).toBe(false)
  })

  it('restores a private draft when opening posted material', async () => {
    const material = makeMaterialSummary('private-reopen', 'Published')
    mockFetchJSONWithCache.mockImplementation((key: string) => Promise.resolve(
      key.includes('materials') ? { materials: [material] } : key.includes('surveys') ? { surveys: [] } : { assignments: [] }
    ))
    vi.mocked(fetch).mockResolvedValue({ ok: true, json: async () => ({ item: material, sourceRevision: 'a'.repeat(64), draft: { revision: 'saved-revision', content: { title: 'Private edit', content: material.content, posted_on: '2026-04-10' } } }) } as Response)
    render(<TeacherClassroomView classroom={classroom} selectedMaterialId={material.id} />, { wrapper: TooltipProvider })
    await waitFor(() => expect(screen.getByPlaceholderText('Title')).toHaveValue('Private edit'))
    expect(screen.getByLabelText('Calendar date (Toronto)')).toHaveValue('2026-04-10')
  })

  it.each([false, true])('recovers an old same-tab material edit and preserves replacement bytes: %s', async (replaceLocal) => {
    const key = `pika:material-recovery:teacher-recovery:${classroom.id}:new`
    const raw = JSON.stringify({ version: 'new', title: 'Recovered', content: { type: 'doc', content: [] }, postDate: '2026-11-08', action: 'post' })
    sessionStorage.setItem(key, raw)
    const response = createDeferred<any>()
    vi.mocked(fetch).mockImplementation((input) => String(input).endsWith('/classwork-authoring/material/new')
      ? response.promise : Promise.resolve({ ok: true, json: async () => ({}) } as Response))
    render(<TeacherClassroomView classroom={classroom} recoveryUserId="teacher-recovery" />, { wrapper: TooltipProvider })
    await screen.findByRole('button', { name: 'Assignment One' })
    openAddClassworkMenu()
    fireEvent.click(screen.getByRole('menuitem', { name: 'Material' }))
    await waitFor(() => expect(screen.getByPlaceholderText('Title')).toHaveValue('Recovered'))
    fireEvent.click(screen.getByRole('button', { name: 'Close material modal' }))
    await waitFor(() => expect(fetch).toHaveBeenCalledWith(expect.stringContaining('/classwork-authoring/material/new'), expect.anything()))
    expect(JSON.parse(sessionStorage.getItem(key)!)).toEqual(expect.objectContaining({ title: 'Recovered' }))
    const replacement = JSON.stringify({ ...JSON.parse(raw), title: 'Replacement edit' })
    if (replaceLocal) sessionStorage.setItem(key, replacement)
    await act(async () => response.resolve({ ok: true, json: async () => ({ item: makeMaterialSummary('recovered', 'Recovered', { is_draft: true }), sourceRevision: 'a'.repeat(64) }) }))
    await waitFor(() => expect(sessionStorage.getItem(key)).toBe(replaceLocal ? replacement : null))
    sessionStorage.removeItem(key)
  })

  it.each([false, true])('restores a failed new material in the same tab (rejected=%s)', async (rejected) => {
    const user = `teacher-offline-material-${rejected}`
    const key = `pika:material-recovery:${user}:${classroom.id}:new`
    const fetchMock = vi.mocked(fetch)
    const error = rejected ? 'Title is too long' : 'Offline'
    fetchMock.mockImplementation(async (input) => {
      if (!String(input).endsWith('/classwork-authoring/material/new')) return { ok: true, json: async () => ({}) } as Response
      if (!rejected) throw new Error(error)
      return { ok: false, status: 400, json: async () => ({ error }) } as Response
    })
    const ui = <TeacherClassroomView classroom={classroom} recoveryUserId={user} />
    const view = render(ui, { wrapper: TooltipProvider })
    async function openEditor() {
      await screen.findByRole('button', { name: 'Assignment One' })
      openAddClassworkMenu()
      fireEvent.click(screen.getByRole('menuitem', { name: 'Material' }))
      return screen.getByRole('dialog', { name: 'New Material' })
    }
    const first = await openEditor()
    fireEvent.change(within(first).getByPlaceholderText('Title'), { target: { value: 'Offline material' } })
    fireEvent.change(within(first).getByLabelText('Calendar date (Toronto)'), { target: { value: '2026-11-08' } })
    expect(JSON.parse(sessionStorage.getItem(key)!)).toMatchObject({ title: 'Offline material', postDate: '2026-11-08' })
    fireEvent.click(within(first).getByRole('button', { name: 'Close material modal' }))
    await within(first).findByText(error)
    const creation = JSON.parse(sessionStorage.getItem(key)!).creation
    expect(creation === null).toBe(rejected)
    view.unmount()

    fetchMock.mockResolvedValue({ ok: true, json: async () => ({ item: makeMaterialSummary('recovered-offline', 'Offline material', { is_draft: true }), sourceRevision: 'a'.repeat(64) }) } as Response)
    render(ui, { wrapper: TooltipProvider })
    const restored = await openEditor()
    expect(within(restored).getByPlaceholderText('Title')).toHaveValue('Offline material')
    expect(within(restored).getByLabelText('Calendar date (Toronto)')).toHaveValue('2026-11-08')
    if (rejected) fireEvent.change(within(restored).getByPlaceholderText('Title'), { target: { value: 'Corrected title' } })
    fireEvent.click(within(restored).getByRole('button', { name: 'Close material modal' }))
    await waitFor(() => expect(restored).not.toBeInTheDocument())
    const bodies = fetchMock.mock.calls.filter(([url]) => String(url).endsWith('/classwork-authoring/material/new'))
      .map(([, init]) => JSON.parse(String(init?.body)))
    expect(bodies).toHaveLength(2)
    if (rejected) {
      expect(bodies[1].requestId).not.toBe(bodies[0].requestId)
      expect(bodies[1].content.title).toBe('Corrected title')
    } else {
      expect(bodies[1]).toEqual(bodies[0])
      expect(bodies[1].requestId).toBe(creation.requestId)
    }
    expect(sessionStorage.getItem(key)).toBeNull()
  })

  it.each(['legacy', 'earlier-revision', 'saved-revision'])('restores current local material edits only for a matching server draft (%s)', async (localRevision) => {
    const material = makeMaterialSummary('recovery-conflict', 'Published')
    const key = `pika:material-recovery:teacher-recovery:${classroom.id}:${material.id}`
    const raw = JSON.stringify({
      version: material.updated_at,
      ...(localRevision === 'legacy' ? {} : { sourceRevision: 'a'.repeat(64), draftRevision: localRevision }),
      title: 'Local edit', content: material.content, postDate: '2026-04-10',
    })
    sessionStorage.setItem(key, raw)
    mockFetchJSONWithCache.mockImplementation((cacheKey: string) => Promise.resolve(
      cacheKey.includes('materials') ? { materials: [material] } : cacheKey.includes('surveys') ? { surveys: [] } : { assignments: [] }
    ))
    vi.mocked(fetch).mockResolvedValue({ ok: true, json: async () => ({ item: material, sourceRevision: 'a'.repeat(64), draft: { revision: 'saved-revision', content: { title: 'Server edit', content: material.content, posted_on: '2026-04-10' } } }) } as Response)
    render(<TeacherClassroomView classroom={classroom} recoveryUserId="teacher-recovery" selectedMaterialId={material.id} />, { wrapper: TooltipProvider })
    const matching = localRevision === 'saved-revision'
    await waitFor(() => expect(screen.getByPlaceholderText('Title')).toHaveValue(matching ? 'Local edit' : 'Server edit'))
    if (matching) expect(screen.getByText(/recovered an earlier edit/i)).toBeVisible()
    else {
      expect(screen.getByText(/previous local edit could not be restored/)).toBeVisible()
      expect(sessionStorage.getItem(key)).toBe(raw)
    }
    expect(vi.mocked(fetch).mock.calls.some(([, init]) => init?.method === 'PUT' || init?.method === 'POST')).toBe(false)
    sessionStorage.removeItem(key)
  })

  it.each([false, true])('recovers fresh material edits with a previous local conflict (unreadable=%s)', async (unreadable) => {
    const material = makeMaterialSummary('recovered-after-conflict', 'Server material')
    const user = `teacher-recovery-conflict-${unreadable}`
    const key = `pika:material-recovery:${user}:${classroom.id}:${material.id}`
    const previous = unreadable ? '' : JSON.stringify({
      version: 'earlier-version', title: 'Previous local edit', content: material.content, postDate: '2026-04-10',
    })
    sessionStorage.setItem(key, previous)
    mockFetchJSONWithCache.mockImplementation((cacheKey: string) => Promise.resolve(
      cacheKey.includes('materials') ? { materials: [material] } : cacheKey.includes('surveys') ? { surveys: [] } : { assignments: [] }
    ))
    vi.mocked(fetch).mockImplementation(async (_url, init) => {
      if (init?.method === 'PUT') throw new Error('Offline')
      return { ok: true, json: async () => ({ item: material, sourceRevision: 'a'.repeat(64), draft: null }) } as Response
    })
    const ui = <TeacherClassroomView classroom={classroom} recoveryUserId={user} selectedMaterialId={material.id} />
    const view = render(ui, { wrapper: TooltipProvider })
    const title = await screen.findByDisplayValue('Server material')
    await waitFor(() => expect(title).toBeEnabled())
    expect(sessionStorage.getItem(key)).toBe(previous)
    fireEvent.change(title, { target: { value: 'Fresh local edit' } })
    fireEvent.click(screen.getByRole('button', { name: 'Close material modal' }))
    await screen.findByText('Offline')
    view.unmount()

    const preserved = Object.keys(sessionStorage).filter((name) => name.startsWith(`${key}:previous:`))
    expect(preserved).toHaveLength(1)
    expect(sessionStorage.getItem(preserved[0])).toBe(previous)
    render(ui, { wrapper: TooltipProvider })
    expect(await screen.findByDisplayValue('Fresh local edit')).toBeEnabled()
    sessionStorage.removeItem(key)
    sessionStorage.removeItem(preserved[0])
  })

  it('does not create a new material for whitespace-only input', async () => {
    render(<TeacherClassroomView classroom={classroom} />, { wrapper: TooltipProvider })
    await screen.findByRole('button', { name: 'Assignment One' })
    openAddClassworkMenu()
    fireEvent.click(screen.getByRole('menuitem', { name: 'Material' }))
    const dialog = screen.getByRole('dialog', { name: 'New Material' })
    fireEvent.change(within(dialog).getByPlaceholderText('Title'), { target: { value: '   ' } })
    fireEvent.click(within(dialog).getByRole('button', { name: 'Close material modal' }))
    await waitFor(() => expect(dialog).not.toBeInTheDocument())
    expect(fetch).not.toHaveBeenCalledWith(expect.stringContaining('/classwork-authoring/material/new'), expect.anything())
  })

  it('retries a failed material read and uses the fresh source with its revision', async () => {
    const listed = makeMaterialSummary('fresh-material', 'Stale title')
    const fresh = { ...listed, title: 'Fresh title' }
    mockFetchJSONWithCache.mockImplementation((key: string) => Promise.resolve(
      key.includes('materials') ? { materials: [listed] } : key.includes('surveys') ? { surveys: [] } : { assignments: [] }
    ))
    vi.mocked(fetch).mockResolvedValueOnce({ ok: false, json: async () => ({ error: 'Unavailable' }) } as Response)
      .mockResolvedValueOnce({ ok: true, json: async () => ({ item: fresh, draft: null, sourceRevision: 'b'.repeat(64) }) } as Response)
      .mockResolvedValueOnce({ ok: true, json: async () => ({ draft: { revision: 'revision-1' } }) } as Response)
    render(<TeacherClassroomView classroom={classroom} selectedMaterialId={listed.id} />, { wrapper: TooltipProvider })
    await screen.findByText('Unavailable')
    fireEvent.click(screen.getByRole('button', { name: 'Retry' }))
    await waitFor(() => expect(screen.getByPlaceholderText('Title')).toHaveValue('Fresh title'))
    fireEvent.change(screen.getByPlaceholderText('Title'), { target: { value: 'Changed' } })
    fireEvent.click(screen.getByRole('button', { name: 'Close material modal' }))
    await waitFor(() => expect(fetch).toHaveBeenCalledWith(expect.stringContaining('/classwork-authoring/material/fresh-material'), expect.objectContaining({ method: 'PUT', body: expect.stringContaining(`"expectedSourceRevision":"${'b'.repeat(64)}"`) })))
  })

  it('requires applying private material edits before posting a scheduled item now', async () => {
    const material = makeMaterialSummary('scheduled-material', 'Scheduled', { released_at: '2099-07-10T11:00:00Z' })
    mockFetchJSONWithCache.mockImplementation((key: string) => Promise.resolve(
      key.includes('materials') ? { materials: [material] } : key.includes('surveys') ? { surveys: [] } : { assignments: [] }
    ))
    vi.mocked(fetch).mockImplementation((_input, init) => Promise.resolve({ ok: true, json: async () =>
      init?.method === 'PUT' ? { draft: { revision: 'revision-1' } } : { item: material, draft: null, sourceRevision: 'c'.repeat(64) },
    } as Response))
    render(<TeacherClassroomView classroom={classroom} selectedMaterialId={material.id} />, { wrapper: TooltipProvider })
    await waitFor(() => expect(screen.getByPlaceholderText('Title')).toBeEnabled())
    fireEvent.change(screen.getByPlaceholderText('Title'), { target: { value: 'Private edit' } })
    fireEvent.click(screen.getByRole('button', { name: 'Post now', exact: true }))
    fireEvent.click(screen.getByRole('button', { name: 'Post now', exact: true }))
    await screen.findByText('Apply changes before changing the schedule.')
    expect(vi.mocked(fetch).mock.calls.some(([, init]) => init?.method === 'POST' || init?.method === 'PATCH')).toBe(false)
  })

  it('creates a material on edit and flushes before closing', async () => {
    const created = makeMaterialSummary('new-material', 'Reading', { is_draft: true, released_at: null })
    const response = createDeferred<any>()
    vi.mocked(fetch).mockImplementation((input) => String(input).endsWith('/classwork-authoring/material/new')
      ? response.promise : Promise.resolve({ ok: true, json: async () => ({}) } as Response))
    render(<TeacherClassroomView classroom={classroom} />, { wrapper: TooltipProvider })
    await screen.findByRole('button', { name: 'Assignment One' })
    openAddClassworkMenu()
    fireEvent.click(screen.getByRole('menuitem', { name: 'Material' }))
    const dialog = screen.getByRole('dialog', { name: 'New Material' })
    expect(fetch).not.toHaveBeenCalledWith(expect.stringContaining('/classwork-authoring/material/new'), expect.anything())
    fireEvent.change(within(dialog).getByPlaceholderText('Title'), { target: { value: 'Reading' } })
    fireEvent.click(within(dialog).getByRole('button', { name: 'Close material modal' }))
    await waitFor(() => expect(fetch).toHaveBeenCalledWith(expect.stringContaining('/classwork-authoring/material/new'), expect.objectContaining({ method: 'POST' })))
    expect(dialog).toBeInTheDocument()
    await act(async () => response.resolve({ ok: true, json: async () => ({ item: created, draft: null, sourceRevision: 'a'.repeat(64) }) }))
    await waitFor(() => expect(dialog).not.toBeInTheDocument())
  })

  it('saves posted material privately before applying changes', async () => {
    const material = makeMaterialSummary('private-material', 'Reading')
    mockFetchJSONWithCache.mockImplementation((key: string) => Promise.resolve(
      key.includes('materials') ? { materials: [material] } : key.includes('surveys') ? { surveys: [] } : { assignments: [] }
    ))
    vi.mocked(fetch).mockImplementation((_input, init) => Promise.resolve({ ok: true, json: async () =>
      init?.method === 'PUT' ? { draft: { revision: 'revision-1' } } :
      init?.method === 'POST' ? { item: { ...material, title: 'Updated' } } : { item: material, draft: null, sourceRevision: 'a'.repeat(64) },
    } as Response))
    render(<TeacherClassroomView classroom={classroom} selectedMaterialId={material.id} />, { wrapper: TooltipProvider })
    await waitFor(() => expect(within(screen.getByRole('dialog', { name: 'Material' })).getByPlaceholderText('Title')).toBeEnabled())
    const dialog = screen.getByRole('dialog', { name: 'Material' })
    fireEvent.change(within(dialog).getByPlaceholderText('Title'), { target: { value: 'Updated' } })
    fireEvent.click(within(dialog).getByRole('button', { name: 'Apply changes', exact: true }))
    await waitFor(() => expect(fetch).toHaveBeenCalledWith(expect.stringContaining('/classwork-authoring/material/private-material'), expect.objectContaining({ method: 'PUT' })))
    await waitFor(() => expect(fetch).toHaveBeenCalledWith(expect.stringContaining('/classwork-authoring/material/private-material'), expect.objectContaining({ method: 'POST', body: JSON.stringify({ revision: 'revision-1' }) })))
    await waitFor(() => expect(dialog).not.toBeInTheDocument())
  })

  it('uses the assignment formatting toolbar in the single material editor', async () => {
    render(
      <TeacherClassroomView
        classroom={classroom}
        selectedAssignmentId={null}
      />,
      { wrapper: TooltipProvider },
    )

    await screen.findByRole('button', { name: 'Assignment One' })
    openAddClassworkMenu()
    fireEvent.click(screen.getByRole('menuitem', { name: 'Material' }))

    const materialEditor = await screen.findByRole('textbox', { name: 'Material content' })
    expect(within(screen.getByRole('region', { name: 'Material editor' })).getByRole('textbox', { name: 'Material content' })).toBe(materialEditor)
    const dialog = screen.getByRole('dialog', { name: 'New Material' })
    expect(dialog).toHaveClass('h-[90dvh]')
    expect(within(dialog).getByRole('button', { name: 'Post' })).toBeInTheDocument()
    expect(within(dialog).getByRole('button', { name: 'Preview' })).toBeInTheDocument()
    expect(within(dialog).queryByText('Ungraded classwork')).not.toBeInTheDocument()
    expect(materialEditor).toHaveAttribute('contenteditable', 'true')
    expect(
      within(screen.getByRole('dialog', { name: 'New Material' }))
        .getByRole('toolbar', { name: 'Formatting options' }),
    ).toHaveAttribute('data-toolbar-preset', 'markdown-authoring')
  })

  it('disables classwork create and options actions for archived classrooms', async () => {
    const onOpenMarkdownEditor = vi.fn()

    render(
      <TeacherClassroomView
        classroom={{ ...classroom, archived_at: '2026-06-01T12:00:00Z' }}
        selectedAssignmentId={null}
        onOpenMarkdownEditor={onOpenMarkdownEditor}
        showMarkdownEditorOption
      />,
    )

    await waitFor(() => {
      expect(screen.getByRole('button', { name: 'Assignment One' })).toBeInTheDocument()
    })

    const addClasswork = screen.getByRole('button', { name: 'New classwork' })
    const organizeClasswork = getClassworkOrganizeAction()

    expect(addClasswork).toBeDisabled()
    expect(organizeClasswork).toBeDisabled()

    fireEvent.click(organizeClasswork)
    expect(screen.getByRole('menuitem', { name: 'Edit all assignments in Markdown' })).toBeDisabled()
  })

  it('hides the Markdown action when its editor callback is unavailable', async () => {
    render(
      <TeacherClassroomView
        classroom={classroom}
        selectedAssignmentId={null}
        showMarkdownEditorOption
      />,
    )

    await screen.findByRole('button', { name: 'Assignment One' })

    expect(getClassworkOrganizeAction()).toBeInTheDocument()
    expect(screen.queryByRole('menuitem', { name: 'Edit all assignments in Markdown' })).not.toBeInTheDocument()
  })

  it('keeps the Markdown action hidden in organize mode when markdown editing is not enabled', async () => {
    render(
      <TeacherClassroomView
        classroom={classroom}
        selectedAssignmentId={null}
      />,
    )

    await waitFor(() => {
      expect(screen.getByRole('button', { name: 'Assignment One' })).toBeInTheDocument()
    })

    toggleClassworkOrganize()

    expect(getClassworkOrganizeAction()).toHaveAttribute('aria-checked', 'true')
    expect(screen.queryByRole('menuitem', { name: 'Edit all assignments in Markdown' })).not.toBeInTheDocument()
  })

  it('exits classwork organize mode on Escape', async () => {
    render(
      <TeacherClassroomView
        classroom={classroom}
        selectedAssignmentId={null}
      />,
    )

    await waitFor(() => {
      expect(screen.getByRole('button', { name: 'Assignment One' })).toBeInTheDocument()
    })

    toggleClassworkOrganize()
    expect(getClassworkOrganizeAction()).toHaveAttribute('aria-checked', 'true')
    expect(screen.queryByRole('button', { name: 'Open assignment code editor' })).not.toBeInTheDocument()

    fireEvent.keyDown(screen.getByRole('menuitemcheckbox', { name: 'Edit classwork' }), { key: 'Escape' })
    expect(screen.queryByRole('menu')).not.toBeInTheDocument()
    render(<div aria-hidden="true"><div role="dialog">Closing dialog</div></div>)
    fireEvent.keyDown(document, { key: 'Escape' })

    await waitFor(() => {
      expect(getClassworkOrganizeAction()).toHaveAttribute('aria-checked', 'false')
    })
  })

  it('opens the assignment editor from summary cards while organize mode is active', async () => {
    const updateSearchParams = vi.fn()

    render(
      <TeacherClassroomView
        classroom={classroom}
        updateSearchParams={updateSearchParams}
        selectedSurveyId={null}
      />,
    )

    await waitFor(() => {
      expect(screen.getByRole('button', { name: 'Assignment One' })).toBeInTheDocument()
    })

    toggleClassworkOrganize()
    fireEvent.click(screen.getByRole('button', { name: 'Assignment One' }))

    expect(screen.getByRole('dialog')).toHaveTextContent('Editing Assignment One')
    expect(updateSearchParams).not.toHaveBeenCalled()
    expect(screen.queryByTestId('teacher-work-panel')).not.toBeInTheDocument()

    fireEvent.keyDown(document, { key: 'Escape' })
    expect(screen.getByRole('dialog')).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Close assignment modal' }))
    expect(getClassworkOrganizeAction()).toHaveAttribute('aria-checked', 'true')
  })

  it('renders materials and assignments in shared order and gives materials a drag handle in organize mode', async () => {
    mockFetchJSONWithCache.mockImplementation((key: string, fetcher: () => Promise<unknown>) => {
      if (key === `teacher-assignments:${classroom.id}`) {
        return Promise.resolve({
          assignments: [
            makeAssignmentSummary('assignment-1', 'Assignment One', { position: 2 }),
          ],
        })
      }
      if (key === `teacher-materials:${classroom.id}`) {
        return Promise.resolve({
          materials: [
            makeMaterialSummary('material-1', 'Opening Reading', { position: 1 }),
          ],
        })
      }
      if (key === `class-days:${classroom.id}`) {
        return Promise.resolve({ class_days: [] })
      }
      if (key === `teacher-surveys:${classroom.id}`) {
        return Promise.resolve({ surveys: [] })
      }
      return fetcher()
    })

    render(<TeacherClassroomView classroom={classroom} selectedAssignmentId={null} />)

    const materialButton = await screen.findByRole('button', { name: 'Open Opening Reading' })
    const assignmentButton = screen.getByRole('button', { name: 'Assignment One' })
    expect(materialButton.querySelector('svg')).toHaveAttribute('aria-hidden', 'true')
    expect(
      materialButton.compareDocumentPosition(assignmentButton) & Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy()

    toggleClassworkOrganize()
    expect(screen.getByRole('button', { name: 'Drag to reorder material' })).toBeInTheDocument()
    expect(materialButton.querySelector('.border-l-2')).not.toBeInTheDocument()
    expect(materialButton.closest('.bg-info-bg')).not.toHaveClass('border-primary/40')
  })

  it('opens a survey card in the selected results pane with action controls', async () => {
    mockFetchJSONWithCache.mockImplementation((key: string, fetcher: () => Promise<unknown>) => {
      if (key === `teacher-assignments:${classroom.id}`) {
        return Promise.resolve({
          assignments: [
            makeAssignmentSummary('assignment-1', 'Assignment One', { position: 1 }),
          ],
        })
      }
      if (key === `teacher-materials:${classroom.id}`) {
        return Promise.resolve({ materials: [] })
      }
      if (key === `teacher-surveys:${classroom.id}`) {
        return Promise.resolve({
          surveys: [
            makeSurveySummary('survey-1', 'Game Jam Links', {
              position: 2,
              status: 'active',
              dynamic_responses: true,
              stats: { total_students: 2, responded: 0, questions_count: 1 },
            }),
          ],
        })
      }
      if (key === `class-days:${classroom.id}`) {
        return Promise.resolve({ class_days: [] })
      }
      return fetcher()
    })
    const updateSearchParams = vi.fn()

    render(
      <TeacherClassroomView
        classroom={classroom}
        updateSearchParams={updateSearchParams}
      />,
    )

    fireEvent.click(await screen.findByRole('button', { name: 'Game Jam Links' }))

    expect(screen.getByTestId('mock-survey-results-pane')).toHaveTextContent('Survey results survey-1')
    expect(screen.getByRole('region', { name: 'Survey actions' })).toBeInTheDocument()
    expect(screen.getByTestId('survey-workspace-actionbar-center').parentElement).not.toHaveClass('fixed')
    expect(screen.getByRole('button', { name: 'Edit survey' })).toBeInTheDocument()
    const closePollButton = screen.getAllByRole('button', { name: 'Close poll' })[0]
    const hideResultsButton = screen.getByRole('button', { name: 'Hide results' })
    expect(closePollButton).toHaveAttribute('aria-pressed', 'true')
    expect(hideResultsButton).toHaveAttribute('aria-pressed', 'false')
    expect(screen.queryByRole('button', { name: 'Lock responses' })).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Delete survey' })).not.toBeInTheDocument()
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    expect(screen.queryByTestId('teacher-work-panel')).not.toBeInTheDocument()

    ;(global.fetch as ReturnType<typeof vi.fn>).mockResolvedValueOnce({
      ok: true,
      json: async () => ({
        survey: makeSurveySummary('survey-1', 'Game Jam Links', { show_results: false }),
      }),
    })
    fireEvent.click(screen.getByRole('button', { name: 'Hide results' }))
    await waitFor(() => {
      expect(global.fetch).toHaveBeenCalledWith(
        '/api/teacher/surveys/survey-1',
        expect.objectContaining({
          method: 'PATCH',
          body: JSON.stringify({ show_results: false }),
        }),
      )
    })
    await waitFor(() => {
      expect(screen.getByRole('button', { name: 'Show results' })).toHaveAttribute('aria-pressed', 'false')
      expect(screen.getByRole('button', { name: 'Hide results' })).toHaveAttribute('aria-pressed', 'true')
    })

    const { params } = applySearchParamsUpdate(updateSearchParams.mock.calls[0])
    expect(params.get('tab')).toBe('assignments')
    expect(params.get('surveyId')).toBe('survey-1')
    expect(params.get('assignmentId')).toBeNull()
  })

  it('opens a routed survey selection in the selected results pane', async () => {
    mockFetchJSONWithCache.mockImplementation((key: string, fetcher: () => Promise<unknown>) => {
      if (key === `teacher-assignments:${classroom.id}`) {
        return Promise.resolve({
          assignments: [
            makeAssignmentSummary('assignment-1', 'Assignment One'),
          ],
        })
      }
      if (key === `teacher-materials:${classroom.id}`) {
        return Promise.resolve({ materials: [] })
      }
      if (key === `teacher-surveys:${classroom.id}`) {
        return Promise.resolve({
          surveys: [
            makeSurveySummary('survey-1', 'Game Jam Links'),
          ],
        })
      }
      if (key === `class-days:${classroom.id}`) {
        return Promise.resolve({ class_days: [] })
      }
      return fetcher()
    })

    render(
      <TeacherClassroomView
        classroom={classroom}
        selectedSurveyId="survey-1"
      />,
    )

    expect(await screen.findByTestId('mock-survey-results-pane')).toHaveTextContent('Survey results survey-1')
    const openPollButton = screen.getAllByRole('button', { name: 'Open poll' })[0]
    expect(openPollButton).not.toBeDisabled()
    expect(openPollButton).toHaveAttribute('aria-pressed', 'false')
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    expect(screen.queryByTestId('teacher-work-panel')).not.toBeInTheDocument()
    fireEvent.click(openPollButton)
    expect(await screen.findByRole('dialog', { name: 'Edit survey' })).toBeInTheDocument()
    expect((global.fetch as ReturnType<typeof vi.fn>).mock.calls.some(([, init]) => init?.method === 'PATCH')).toBe(false)
  })

  it('keeps a new survey local until the first edit and creates it before close', async () => {
    const created = makeSurveySummary('survey-new', 'New survey')
    const fetchMock = global.fetch as ReturnType<typeof vi.fn>
    fetchMock.mockImplementation(async (url: string, init?: RequestInit) => {
      if (url.endsWith('/classwork-authoring/survey/new')) return { ok: true, json: async () => ({ item: created, sourceRevision: 'a'.repeat(64), draft: { revision: 'revision-1', content: JSON.parse(String(init?.body)).content } }) }
      return { ok: true, json: async () => ({}) }
    })
    render(<TeacherClassroomView classroom={classroom} />)
    await screen.findByRole('button', { name: 'Assignment One' })
    openAddClassworkMenu()
    fireEvent.click(screen.getByRole('menuitem', { name: 'Survey' }))
    const dialog = await screen.findByRole('dialog', { name: 'Edit survey' })
    expect(fetchMock.mock.calls.filter(([url]) => String(url).includes('/classwork-authoring/survey'))).toHaveLength(0)
    fireEvent.change(within(dialog).getByRole('textbox', { name: 'Survey title' }), { target: { value: 'New survey' } })
    fireEvent.click(within(dialog).getByRole('button', { name: 'Close survey editor' }))
    await waitFor(() => expect(fetchMock.mock.calls.some(([url]) => String(url).endsWith('/classwork-authoring/survey/new'))).toBe(true))
    await waitFor(() => expect(screen.queryByRole('dialog', { name: 'Edit survey' })).not.toBeInTheDocument())
  })

  it('keeps a created survey and warns if saving its placement conflicts', async () => {
    const createdSurvey = makeSurveySummary('survey-new', 'New survey', { position: 2 })
    let created = false
    mockFetchJSONWithCache.mockImplementation((key: string) => Promise.resolve(
      key.includes('assignments') ? { assignments: [makeAssignmentSummary('released', 'Released', { position: 0 }), makeAssignmentSummary('draft', 'Draft', { position: 1, is_draft: true })] }
        : key.includes('materials') ? { materials: [] }
          : key.includes('surveys') ? { surveys: created ? [createdSurvey] : [] } : { class_days: [] },
    ))
    const fetchMock = global.fetch as ReturnType<typeof vi.fn>
    fetchMock.mockImplementation(async (url: string, init?: RequestInit) => {
      if (url.endsWith('/classwork-authoring/survey/new')) {
        created = true
        return { ok: true, json: async () => ({ item: createdSurvey, sourceRevision: 'a'.repeat(64), draft: { revision: 'revision-1', content: JSON.parse(String(init?.body)).content } }) }
      }
      return { ok: false, json: async () => ({ error: 'Classwork list changed' }) }
    })
    render(<TeacherClassroomView classroom={classroom} />)
    await screen.findByRole('button', { name: 'Released' })
    openAddClassworkMenu()
    fireEvent.click(screen.getByRole('menuitem', { name: 'Survey' }))
    fireEvent.change(within(await screen.findByRole('dialog', { name: 'Edit survey' })).getByRole('textbox', { name: 'Survey title' }), { target: { value: 'New survey' } })
    await waitFor(() => expect(mockShowMessage).toHaveBeenCalledWith(expect.objectContaining({ text: expect.stringContaining('Classwork was created'), tone: 'warning' })), { timeout: 3000 })
    expect(JSON.parse(fetchMock.mock.calls.find(([url]) => String(url).endsWith('/reorder'))![1].body)).toEqual({ items: [
      { type: 'assignment', id: 'released' }, { type: 'survey', id: 'survey-new' }, { type: 'assignment', id: 'draft' },
    ] })
  })

  it('keeps the survey editor open when the initial save fails', async () => {
    const fetchMock = global.fetch as ReturnType<typeof vi.fn>
    fetchMock.mockResolvedValue({ ok: false, json: async () => ({ error: 'Survey creation unavailable' }) })
    render(<TeacherClassroomView classroom={classroom} />)
    await screen.findByRole('button', { name: 'Assignment One' })
    openAddClassworkMenu()
    fireEvent.click(screen.getByRole('menuitem', { name: 'Survey' }))
    const dialog = await screen.findByRole('dialog', { name: 'Edit survey' })
    fireEvent.change(within(dialog).getByRole('textbox', { name: 'Survey title' }), { target: { value: 'New survey' } })
    fireEvent.click(within(dialog).getByRole('button', { name: 'Close survey editor' }))
    expect(await within(dialog).findByRole('alert')).toHaveTextContent('Survey creation unavailable')
    expect(dialog).toBeInTheDocument()
  })

  it('ignores a pending survey creation response after switching classrooms', async () => {
    const secondClassroom = { ...classroom, id: 'classroom-2', title: 'Chemistry' }
    const creation = createDeferred<{ ok: boolean; json: () => Promise<unknown> }>()
    const fetchMock = global.fetch as ReturnType<typeof vi.fn>
    fetchMock.mockReturnValue(creation.promise)
    mockFetchJSONWithCache.mockImplementation((key: string, fetcher: () => Promise<unknown>) => {
      if (key.startsWith('teacher-assignments:')) return Promise.resolve({ assignments: [makeAssignmentSummary(key.endsWith(secondClassroom.id) ? 'assignment-current' : 'assignment-1', key.endsWith(secondClassroom.id) ? 'Current classroom assignment' : 'Assignment One', { classroom_id: key.endsWith(secondClassroom.id) ? secondClassroom.id : classroom.id })] })
      if (key.startsWith('teacher-materials:')) return Promise.resolve({ materials: [] })
      if (key.startsWith('teacher-surveys:')) return Promise.resolve({ surveys: [] })
      if (key.startsWith('class-days:')) return Promise.resolve({ class_days: [] })
      return fetcher()
    })
    const view = render(<TeacherClassroomView classroom={classroom} />)
    await screen.findByRole('button', { name: 'Assignment One' })
    openAddClassworkMenu()
    fireEvent.click(screen.getByRole('menuitem', { name: 'Survey' }))
    const dialog = await screen.findByRole('dialog', { name: 'Edit survey' })
    fireEvent.change(within(dialog).getByRole('textbox', { name: 'Survey title' }), { target: { value: 'Old classroom survey' } })
    fireEvent.click(within(dialog).getByRole('button', { name: 'Close survey editor' }))
    await waitFor(() => expect(fetchMock).toHaveBeenCalled())
    view.rerender(<TeacherClassroomView classroom={secondClassroom} />)
    await screen.findByRole('button', { name: 'Current classroom assignment' })
    await act(async () => { creation.resolve({ ok: true, json: async () => ({ item: makeSurveySummary('survey-old-classroom', 'Old classroom survey'), sourceRevision: 'a'.repeat(64), draft: { revision: 'revision-1' } }) }); await creation.promise })
    expect(screen.queryByRole('dialog', { name: 'Edit survey' })).not.toBeInTheDocument()
    expect(screen.queryByText('Old classroom survey')).not.toBeInTheDocument()
  })

  it('exits classwork organize mode from the organize toggle', async () => {
    const onEditModeChange = vi.fn()

    render(
      <TeacherClassroomView
        classroom={classroom}
        selectedAssignmentId={null}
        onEditModeChange={onEditModeChange}
      />,
    )

    await waitFor(() => {
      expect(screen.getByRole('button', { name: 'Assignment One' })).toBeInTheDocument()
    })

    toggleClassworkOrganize()

    toggleClassworkOrganize()

    expect(getClassworkOrganizeAction()).toHaveAttribute('aria-checked', 'false')
    expect(onEditModeChange).toHaveBeenLastCalledWith(false)
    expect(screen.getByRole('button', { name: 'New classwork' })).toBeInTheDocument()
  })

  it('keeps organize mode when the selected assignment workspace changes', async () => {
    const onEditModeChange = vi.fn()

    ;(global.fetch as ReturnType<typeof vi.fn>).mockImplementation((input: RequestInfo | URL) => {
      const url = String(input)

      if (url === `/api/classrooms/${classroom.id}/class-days`) {
        return Promise.resolve({
          ok: true,
          json: async () => ({ class_days: [] }),
        })
      }

      if (url === '/api/teacher/assignments/assignment-1') {
        return Promise.resolve({
          ok: true,
          json: async () => makeAssignmentDetails('assignment-1', 'Assignment One', 'student-1'),
        })
      }

      return Promise.resolve({
        ok: false,
        json: async () => ({ error: `Unhandled fetch: ${url}` }),
      })
    })

    const { rerender } = render(
      <TeacherClassroomView
        classroom={classroom}
        selectedAssignmentId={null}
        onEditModeChange={onEditModeChange}
      />,
    )

    await waitFor(() => {
      expect(screen.getByRole('button', { name: 'Assignment One' })).toBeInTheDocument()
    })

    toggleClassworkOrganize()
    expect(getClassworkOrganizeAction()).toHaveAttribute('aria-checked', 'true')

    rerender(
      <TeacherClassroomView
        classroom={classroom}
        selectedAssignmentId="assignment-1"
        onEditModeChange={onEditModeChange}
      />,
    )

    await waitFor(() => {
      expect(screen.queryByTestId('assignment-summary-trailing-actions')).not.toBeInTheDocument()
    })
    expect(onEditModeChange).toHaveBeenLastCalledWith(true)
  })

  it('does not show a manual refresh button in the assignment workspace action bar', async () => {
    let detailFetchCount = 0

    ;(global.fetch as ReturnType<typeof vi.fn>).mockImplementation((input: RequestInfo | URL) => {
      const url = String(input)

      if (url === '/api/teacher/assignments/assignment-1') {
        detailFetchCount += 1
        return Promise.resolve({
          ok: true,
          json: async () => makeAssignmentDetails('assignment-1', 'Assignment One', 'student-1'),
        })
      }

      return Promise.resolve({
        ok: false,
        json: async () => ({ error: `Unhandled fetch: ${url}` }),
      })
    })

    render(
      <TeacherClassroomView
        classroom={classroom}
        selectedAssignmentId="assignment-1"
      />,
    )

    await waitFor(() => {
      expect(detailFetchCount).toBe(1)
    })
    expect(screen.queryByRole('button', { name: 'Refresh submissions' })).not.toBeInTheDocument()
  })

  it.each([
    { name: 'Draft', isDraft: true, fromRoute: false },
    { name: 'Scheduled', isDraft: false, fromRoute: true },
  ])('shows a read-only $name preview in an archived classroom', async ({ name, isDraft, fromRoute }) => {
    mockIsVisibleAtNow.mockReturnValue(false)
    const item = makeAssignmentSummary('unreleased', name, {
      is_draft: isDraft,
      released_at: isDraft ? null : '2026-05-10T12:00:00Z',
    })
    mockFetchJSONWithCache.mockImplementation((key: string, fetcher: () => Promise<unknown>) => {
      if (key === `teacher-assignments:${classroom.id}`) return Promise.resolve({ assignments: [item] })
      if (key === `class-days:${classroom.id}`) return Promise.resolve({ class_days: [] })
      if (key === `teacher-materials:${classroom.id}`) return Promise.resolve({ materials: [] })
      if (key === `teacher-surveys:${classroom.id}`) return Promise.resolve({ surveys: [] })
      return fetcher()
    })
    render(
      <TeacherClassroomView
        classroom={{ ...classroom, archived_at: '2026-06-01T12:00:00Z' }}
        selectedAssignmentId={fromRoute ? item.id : null}
        updateSearchParams={vi.fn()}
      />,
    )
    if (!fromRoute) fireEvent.click(await screen.findByRole('button', { name }))
    const dialog = await screen.findByRole('dialog')
    expect(dialog).toHaveTextContent(name + ' instructions')
    expect(dialog).not.toHaveTextContent('Editing')
    expect(mockAssignmentModalRender.mock.calls.some(([props]) => props.isOpen)).toBe(false)
  })


  it('keeps draft and scheduled assignments opening the editor in normal mode', async () => {
    mockIsVisibleAtNow.mockReturnValue(false)
    mockFetchJSONWithCache.mockImplementation((key: string, fetcher: () => Promise<unknown>) => {
      if (key === `teacher-assignments:${classroom.id}`) {
        return Promise.resolve({
          assignments: [
            makeAssignmentSummary('draft-assignment', 'Draft Assignment', { is_draft: true }),
            makeAssignmentSummary('scheduled-assignment', 'Scheduled Assignment', {
              released_at: '2026-05-10T12:00:00Z',
            }),
          ],
        })
      }
      if (key === `class-days:${classroom.id}`) {
        return Promise.resolve({ class_days: [] })
      }
      if (key === `teacher-materials:${classroom.id}`) {
        return Promise.resolve({ materials: [] })
      }
      if (key === `teacher-surveys:${classroom.id}`) {
        return Promise.resolve({ surveys: [] })
      }
      return fetcher()
    })
    const updateSearchParams = vi.fn()

    render(
      <TeacherClassroomView
        classroom={classroom}
        selectedAssignmentId={null}
        updateSearchParams={updateSearchParams}
      />,
    )

    fireEvent.click(await screen.findByRole('button', { name: 'Draft Assignment' }))
    expect(screen.getByRole('dialog')).toHaveTextContent('Editing Draft Assignment')
    expect(updateSearchParams).not.toHaveBeenCalled()

    fireEvent.click(screen.getByRole('button', { name: 'Scheduled Assignment' }))
    expect(screen.getByRole('dialog')).toHaveTextContent('Editing Scheduled Assignment')
    expect(updateSearchParams).not.toHaveBeenCalled()
  })

  it('clears URL selection after opening an unreleased assignment editor from a route selection', async () => {
    mockIsVisibleAtNow.mockReturnValue(false)
    mockFetchJSONWithCache.mockImplementation((key: string, fetcher: () => Promise<unknown>) => {
      if (key === `teacher-assignments:${classroom.id}`) {
        return Promise.resolve({
          assignments: [
            makeAssignmentSummary('scheduled-assignment', 'Scheduled Assignment', {
              released_at: '2026-05-10T12:00:00Z',
            }),
          ],
        })
      }
      if (key === `class-days:${classroom.id}`) {
        return Promise.resolve({ class_days: [] })
      }
      if (key === `teacher-materials:${classroom.id}`) {
        return Promise.resolve({ materials: [] })
      }
      if (key === `teacher-surveys:${classroom.id}`) {
        return Promise.resolve({ surveys: [] })
      }
      return fetcher()
    })
    const updateSearchParams = vi.fn()

    render(
      <TeacherClassroomView
        classroom={classroom}
        selectedAssignmentId="scheduled-assignment"
        updateSearchParams={updateSearchParams}
      />,
    )

    await waitFor(() => {
      expect(screen.getByRole('dialog')).toHaveTextContent('Editing Scheduled Assignment')
    })

    expect(updateSearchParams).toHaveBeenCalled()
    const { params, options } = applySearchParamsUpdate(
      updateSearchParams.mock.calls[0],
      'tab=calendar&assignmentId=scheduled-assignment&assignmentStudentId=student-1',
    )
    expect(options?.replace).toBe(true)
    expect(params.get('tab')).toBe('assignments')
    expect(params.get('assignmentId')).toBeNull()
    expect(params.get('assignmentStudentId')).toBeNull()
  })

  it('pushes assignment selection into classroom history', async () => {
    const updateSearchParams = vi.fn()

    ;(global.fetch as ReturnType<typeof vi.fn>).mockImplementation((input: RequestInfo | URL) => {
      const url = String(input)

      if (url === `/api/classrooms/${classroom.id}/class-days`) {
        return Promise.resolve({
          ok: true,
          json: async () => ({ class_days: [] }),
        })
      }

      if (url === '/api/teacher/assignments/assignment-1') {
        return Promise.resolve({
          ok: true,
          json: async () => makeAssignmentDetails('assignment-1', 'Assignment One', 'student-1'),
        })
      }

      return Promise.resolve({
        ok: false,
        json: async () => ({ error: `Unhandled fetch: ${url}` }),
      })
    })

    render(
      <TeacherClassroomView
        classroom={classroom}
        selectedAssignmentId={null}
        updateSearchParams={updateSearchParams}
      />,
    )

    fireEvent.click(await screen.findByRole('button', { name: 'Assignment One' }))

    expect(updateSearchParams).toHaveBeenCalled()
    const { params, options } = applySearchParamsUpdate(
      updateSearchParams.mock.calls[0],
      'tab=assignments&assignmentStudentId=student-2',
    )
    expect(options?.replace).not.toBe(true)
    expect(params.get('tab')).toBe('assignments')
    expect(params.get('assignmentId')).toBe('assignment-1')
    expect(params.get('assignmentStudentId')).toBeNull()
  })

  it('replaces the assignment history entry with the default selected student', async () => {
    const updateSearchParams = vi.fn()

    ;(global.fetch as ReturnType<typeof vi.fn>).mockImplementation((input: RequestInfo | URL) => {
      const url = String(input)

      if (url === `/api/classrooms/${classroom.id}/class-days`) {
        return Promise.resolve({
          ok: true,
          json: async () => ({ class_days: [] }),
        })
      }

      if (url === '/api/teacher/assignments/assignment-1') {
        return Promise.resolve({
          ok: true,
          json: async () => makeAssignmentDetails('assignment-1', 'Assignment One', 'student-1'),
        })
      }

      return Promise.resolve({
        ok: false,
        json: async () => ({ error: `Unhandled fetch: ${url}` }),
      })
    })

    render(
      <TeacherClassroomView
        classroom={classroom}
        selectedAssignmentId="assignment-1"
        selectedAssignmentStudentId={null}
        updateSearchParams={updateSearchParams}
      />,
    )

    await waitFor(() => {
      expect(screen.getByTestId('teacher-work-panel')).toHaveTextContent('grading:assignment-1:student-1')
    })

    const replaceCall = updateSearchParams.mock.calls.find((call) => call[1]?.replace === true)
    expect(replaceCall).toBeTruthy()
    const { params } = applySearchParamsUpdate(replaceCall!, 'tab=assignments&assignmentId=assignment-1')
    expect(params.get('assignmentStudentId')).toBe('student-1')
  })

  it('pushes selected student changes into classroom history', async () => {
    const updateSearchParams = vi.fn()

    ;(global.fetch as ReturnType<typeof vi.fn>).mockImplementation((input: RequestInfo | URL) => {
      const url = String(input)

      if (url === `/api/classrooms/${classroom.id}/class-days`) {
        return Promise.resolve({
          ok: true,
          json: async () => ({ class_days: [] }),
        })
      }

      if (url === '/api/teacher/assignments/assignment-1') {
        const details = makeAssignmentDetails('assignment-1', 'Assignment One', 'student-1')
        return Promise.resolve({
          ok: true,
          json: async () => ({
            assignment: details.assignment,
            students: [
              ...details.students,
              {
                student_id: 'student-2',
                student_email: 'student-2@example.com',
                student_first_name: 'student-2',
                student_last_name: 'Student',
                status: 'submitted_on_time',
                student_updated_at: '2026-04-10T12:00:00Z',
                artifacts: [],
                doc: {
                  submitted_at: '2026-04-10T12:00:00Z',
                  updated_at: '2026-04-10T12:00:00Z',
                  score_completion: null,
                  score_thinking: null,
                  score_workflow: null,
                  graded_at: null,
                  returned_at: null,
                  feedback_returned_at: null,
                },
              },
            ],
          }),
        })
      }

      return Promise.resolve({
        ok: false,
        json: async () => ({ error: `Unhandled fetch: ${url}` }),
      })
    })

    render(
      <TeacherClassroomView
        classroom={classroom}
        selectedAssignmentId="assignment-1"
        selectedAssignmentStudentId="student-1"
        updateSearchParams={updateSearchParams}
      />,
    )

    await waitFor(() => {
      expect(screen.getByTestId('teacher-work-panel')).toHaveTextContent('grading:assignment-1:student-1')
    })

    updateSearchParams.mockClear()
    fireEvent.click(screen.getAllByText('student-2')[0])

    await waitFor(() => {
      expect(updateSearchParams).toHaveBeenCalled()
    })
    const { params, options } = applySearchParamsUpdate(
      updateSearchParams.mock.calls[0],
      'tab=assignments&assignmentId=assignment-1&assignmentStudentId=student-1',
    )
    expect(options?.replace).not.toBe(true)
    expect(params.get('assignmentId')).toBe('assignment-1')
    expect(params.get('assignmentStudentId')).toBe('student-2')
  })

  it('clears the old split pane while the next assignment roster is still loading', async () => {
    const assignmentTwoDeferred = createDeferred<any>()

    ;(global.fetch as ReturnType<typeof vi.fn>).mockImplementation((input: RequestInfo | URL) => {
      const url = String(input)

      if (url === `/api/classrooms/${classroom.id}/class-days`) {
        return Promise.resolve({
          ok: true,
          json: async () => ({ class_days: [] }),
        })
      }

      if (url === '/api/teacher/assignments/assignment-1') {
        return Promise.resolve({
          ok: true,
          json: async () => makeAssignmentDetails('assignment-1', 'Assignment One', 'student-1'),
        })
      }

      if (url === '/api/teacher/assignments/assignment-2') {
        return assignmentTwoDeferred.promise
      }

      return Promise.resolve({
        ok: false,
        json: async () => ({ error: `Unhandled fetch: ${url}` }),
      })
    })

    document.cookie = `${encodeURIComponent(`teacherAssignmentsSelection:${classroom.id}`)}=${encodeURIComponent('assignment-1')}; Path=/; SameSite=Lax`

    render(<TeacherClassroomView classroom={classroom} />)

    await waitFor(() => {
      expect(screen.getByTestId('teacher-work-panel')).toHaveTextContent('grading:assignment-1:student-1')
    })

    act(() => {
      window.dispatchEvent(
        new CustomEvent(TEACHER_ASSIGNMENTS_SELECTION_EVENT, {
          detail: { classroomId: classroom.id, value: 'assignment-2' },
        }),
      )
    })

    await waitFor(() => {
      expect(screen.queryByTestId('teacher-work-panel')).not.toBeInTheDocument()
    })

    await act(async () => {
      assignmentTwoDeferred.resolve({
        ok: true,
        json: async () => makeAssignmentDetails('assignment-2', 'Assignment Two', 'student-2'),
      })
    })

    await waitFor(() => {
      expect(screen.getByTestId('teacher-work-panel')).toHaveTextContent('grading:assignment-2:student-2')
    })
  })

  it('renders the split-pane cycle button and grading split button in the selected-assignment action bar', async () => {
    ;(global.fetch as ReturnType<typeof vi.fn>).mockImplementation((input: RequestInfo | URL) => {
      const url = String(input)

      if (url === `/api/classrooms/${classroom.id}/class-days`) {
        return Promise.resolve({
          ok: true,
          json: async () => ({ class_days: [] }),
        })
      }

      if (url === '/api/teacher/assignments/assignment-1') {
        return Promise.resolve({
          ok: true,
          json: async () => makeAssignmentDetails('assignment-1', 'Assignment One', 'student-1'),
        })
      }

      return Promise.resolve({
        ok: false,
        json: async () => ({ error: `Unhandled fetch: ${url}` }),
      })
    })

    document.cookie = `${encodeURIComponent(`teacherAssignmentsSelection:${classroom.id}`)}=${encodeURIComponent('assignment-1')}; Path=/; SameSite=Lax`

    render(<TeacherClassroomView classroom={classroom} />)

    await waitFor(() => {
      expect(screen.getByTestId('teacher-work-panel')).toHaveTextContent('grading:assignment-1:student-1')
    })

    expect(screen.getByRole('button', { name: 'Change assignment layout: Student table' })).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Individual student' })).not.toBeInTheDocument()
    expectAssignmentSplitPaneIndicator({
      panes: 'students-grading',
      iconClasses: ['lucide-users'],
    })
    expect(screen.getByTestId('assignment-split-pane-view')).toHaveTextContent('students-grading')
    expect(screen.queryByRole('group', { name: 'Left pane view' })).not.toBeInTheDocument()
    expect(screen.queryByRole('group', { name: 'Right pane view' })).not.toBeInTheDocument()
    expect(screen.queryByRole('group', { name: 'Assignment workspace view' })).not.toBeInTheDocument()
    expect(screen.queryByRole('tablist')).not.toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Student actions (select students to enable)' })).toBeDisabled()
    const assignmentActions = screen.getByRole('region', { name: 'Assignment actions' })
    expect(assignmentActions).toHaveTextContent('Assignment One')
    expect(within(assignmentActions).getByTitle('A1 Assignment One')).toBeVisible()
    expect(within(assignmentActions).queryByRole('button', { name: /back/i })).not.toBeInTheDocument()
    expect(screen.getByTestId('assignment-workspace-actionbar-center').parentElement).not.toHaveClass('fixed')
    expect(screen.queryByRole('button', { name: 'Edit classwork' })).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Edit assignment' })).not.toBeInTheDocument()

    expect(screen.getByRole('button', { name: 'More actions' })).toBeInTheDocument()

    fireEvent.click(getAssignmentUtilityAction('Edit Assignment'))

    expect(screen.getByRole('dialog')).toHaveTextContent('Editing Assignment One')
  })

  it('deletes a selected assignment from the actions dropdown with confirmation', async () => {
    const fetchMock = global.fetch as ReturnType<typeof vi.fn>
    fetchMock.mockImplementation((input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input)

      if (url === `/api/classrooms/${classroom.id}/class-days`) {
        return Promise.resolve({
          ok: true,
          json: async () => ({ class_days: [] }),
        })
      }

      if (url === '/api/teacher/assignments/assignment-1' && init?.method === 'DELETE') {
        return Promise.resolve({
          ok: true,
          json: async () => ({ success: true }),
        })
      }

      if (url === '/api/teacher/assignments/assignment-1') {
        return Promise.resolve({
          ok: true,
          json: async () => makeAssignmentDetails('assignment-1', 'Assignment One', 'student-1'),
        })
      }

      return Promise.resolve({
        ok: false,
        json: async () => ({ error: `Unhandled fetch: ${url}` }),
      })
    })

    document.cookie = `${encodeURIComponent(`teacherAssignmentsSelection:${classroom.id}`)}=${encodeURIComponent('assignment-1')}; Path=/; SameSite=Lax`

    render(<TeacherClassroomView classroom={classroom} />)

    await waitFor(() => {
      expect(screen.getByTestId('teacher-work-panel')).toHaveTextContent('grading:assignment-1:student-1')
    })

    fireEvent.click(getAssignmentUtilityAction('Delete Assignment'))

    const deleteDialog = (await screen.findByText('Delete assignment?')).parentElement
    expect(deleteDialog).not.toBeNull()
    expect(deleteDialog).toHaveTextContent('Assignment One')
    fireEvent.click(screen.getByRole('button', { name: 'Delete' }))

    await waitFor(() => {
      expect(fetchMock).toHaveBeenCalledWith(
        '/api/teacher/assignments/assignment-1',
        expect.objectContaining({ method: 'DELETE' }),
      )
    })
  })

  it('confirms deletion from the assignment editor', async () => {
    const fetchMock = global.fetch as ReturnType<typeof vi.fn>
    fetchMock.mockImplementation((input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input)

      if (url === `/api/classrooms/${classroom.id}/class-days`) {
        return Promise.resolve({
          ok: true,
          json: async () => ({ class_days: [] }),
        })
      }

      if (url === '/api/teacher/assignments/assignment-1' && init?.method === 'DELETE') {
        return Promise.resolve({
          ok: true,
          json: async () => ({ success: true }),
        })
      }

      if (url === '/api/teacher/assignments/assignment-1') {
        return Promise.resolve({
          ok: true,
          json: async () => makeAssignmentDetails('assignment-1', 'Assignment One', 'student-1'),
        })
      }

      return Promise.resolve({
        ok: false,
        json: async () => ({ error: `Unhandled fetch: ${url}` }),
      })
    })

    document.cookie = `${encodeURIComponent(`teacherAssignmentsSelection:${classroom.id}`)}=${encodeURIComponent('assignment-1')}; Path=/; SameSite=Lax`

    render(<TeacherClassroomView classroom={classroom} />)

    await waitFor(() => {
      expect(screen.getByTestId('teacher-work-panel')).toHaveTextContent('grading:assignment-1:student-1')
    })

    fireEvent.click(getAssignmentUtilityAction('Edit Assignment'))
    fireEvent.click(screen.getByRole('button', { name: 'Delete assignment' }))
    fireEvent.click(within(screen.getByRole('dialog', { name: 'Delete assignment?' })).getByRole('button', { name: 'Cancel' }))
    expect(screen.getByText('Editing Assignment One')).toBeInTheDocument()
    expect(fetchMock.mock.calls.some(([, init]) => init?.method === 'DELETE')).toBe(false)
    fireEvent.click(screen.getByRole('button', { name: 'Delete assignment' }))

    const deleteDialog = (await screen.findByText('Delete assignment?')).parentElement
    expect(deleteDialog).not.toBeNull()
    expect(deleteDialog).toHaveTextContent('Assignment One')
    fireEvent.click(screen.getByRole('button', { name: 'Delete' }))

    await waitFor(() => {
      expect(fetchMock).toHaveBeenCalledWith(
        '/api/teacher/assignments/assignment-1',
        expect.objectContaining({ method: 'DELETE' }),
      )
    })
    await waitFor(() => expect(screen.queryByText('Editing Assignment One')).not.toBeInTheDocument())
  })

  it('copies the active inspector grade to checked students after confirmation', async () => {
    mockStudentSelectionState.selectedIds = new Set(['student-1', 'student-2'])
    mockStudentSelectionState.selectedCount = 2

    const gradeSelectedBodies: Array<Record<string, unknown>> = []
    const details = makeAssignmentDetails('assignment-1', 'Assignment One', 'student-1')
    details.students.push({
      student_id: 'student-2',
      student_email: 'student-2@example.com',
      student_first_name: 'student-2',
      student_last_name: 'Student',
      status: 'submitted_on_time',
      student_updated_at: '2026-04-10T12:00:00Z',
      artifacts: [],
      doc: {
        submitted_at: '2026-04-10T12:00:00Z',
        updated_at: '2026-04-10T12:00:00Z',
        score_completion: null,
        score_thinking: null,
        score_workflow: null,
        graded_at: null,
        returned_at: null,
        feedback_returned_at: null,
      },
    })

    ;(global.fetch as ReturnType<typeof vi.fn>).mockImplementation((input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input)

      if (url === '/api/teacher/assignments/assignment-1') {
        return Promise.resolve({
          ok: true,
          json: async () => details,
        })
      }

      if (url === '/api/teacher/assignments/assignment-1/grade-selected') {
        const body = JSON.parse(String(init?.body || '{}')) as Record<string, unknown>
        gradeSelectedBodies.push(body)
        const studentIds = body.student_ids as string[]
        return Promise.resolve({
          ok: true,
          json: async () => ({
            updated_count: studentIds.length,
            updated_student_ids: studentIds,
            docs: studentIds.map((studentId) => ({
              student_id: studentId,
              score_completion: 7,
              score_thinking: 8,
              score_workflow: 9,
              graded_at: '2026-04-12T12:00:00Z',
              graded_by: 'teacher',
              updated_at: '2026-04-12T12:00:00Z',
            })),
          }),
        })
      }

      return Promise.resolve({
        ok: false,
        json: async () => ({ error: `Unhandled fetch: ${url}` }),
      })
    })

    document.cookie = `${encodeURIComponent(`teacherAssignmentsSelection:${classroom.id}`)}=${encodeURIComponent('assignment-1')}; Path=/; SameSite=Lax`

    render(<TeacherClassroomView classroom={classroom} />)

    await waitFor(() => {
      expect(screen.getByTestId('teacher-work-panel')).toHaveTextContent('overview:assignment-1:student-1')
    })

    const gradeSelectedOption = await getSelectedStudentAction('Copy grade to 2 selected')
    await waitFor(() => {
      expect(gradeSelectedOption).not.toBeDisabled()
    })

    mockClearSelection.mockClear()
    fireEvent.click(gradeSelectedOption)
    expect(screen.getByText('Copy grade to 2 selected students')).toBeInTheDocument()
    const gradePreview = screen.getByRole('group', { name: 'Grade to copy' })
    expect(gradePreview).toHaveTextContent('Completion710')
    expect(gradePreview).toHaveTextContent('Thinking810')
    expect(gradePreview).toHaveTextContent('Workflow910')
    expect(gradePreview).toHaveTextContent('Final grade24/3080%Final')

    fireEvent.click(screen.getByRole('button', { name: 'Copy' }))

    await waitFor(() => {
      expect(gradeSelectedBodies).toHaveLength(1)
    })

    expect(gradeSelectedBodies[0]).toEqual({
      student_ids: ['student-1', 'student-2'],
      apply_target: 'grade',
      expected_doc_updated_at_by_student: {
        'student-1': '2026-04-10T12:00:00Z',
        'student-2': '2026-04-10T12:00:00Z',
      },
      score_completion: '7',
      score_thinking: '8',
      score_workflow: '9',
      save_mode: 'graded',
    })
    expect(mockClearSelection).not.toHaveBeenCalled()
    await waitFor(() => {
      expect(mockShowMessage).toHaveBeenCalledWith({
        text: 'Copied grade to 2 selected students',
        tone: 'info',
      })
    })
  })

  it.each([
    ['comment only', false, 'comments'],
    ['grade and comment', true, 'grade-and-comments'],
  ] as const)('copies %s from the same dialog', async (_label, includeGrade, applyTarget) => {
    mockStudentSelectionState.selectedIds = new Set(['student-1', 'student-2'])
    mockStudentSelectionState.selectedCount = 2

    const gradeSelectedBodies: Array<Record<string, unknown>> = []
    const details = makeAssignmentDetails('assignment-1', 'Assignment One', 'student-1')
    details.students.push({
      student_id: 'student-2',
      student_email: 'student-2@example.com',
      student_first_name: 'student-2',
      student_last_name: 'Student',
      status: 'submitted_on_time',
      student_updated_at: '2026-04-10T12:00:00Z',
      artifacts: [],
      doc: {
        submitted_at: '2026-04-10T12:00:00Z',
        updated_at: '2026-04-10T12:00:00Z',
        score_completion: null,
        score_thinking: null,
        score_workflow: null,
        graded_at: null,
        returned_at: null,
        feedback_returned_at: null,
      },
    })

    ;(global.fetch as ReturnType<typeof vi.fn>).mockImplementation((input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input)

      if (url === '/api/teacher/assignments/assignment-1') {
        return Promise.resolve({
          ok: true,
          json: async () => details,
        })
      }

      if (url === '/api/teacher/assignments/assignment-1/grade-selected') {
        const body = JSON.parse(String(init?.body || '{}')) as Record<string, unknown>
        gradeSelectedBodies.push(body)
        const studentIds = body.student_ids as string[]
        return Promise.resolve({
          ok: true,
          json: async () => ({
            updated_count: studentIds.length,
            updated_student_ids: studentIds,
            docs: studentIds.map((studentId) => ({
              student_id: studentId,
              teacher_feedback_draft: 'Use this feedback for the selected students.',
              teacher_feedback_draft_updated_at: '2026-04-12T12:00:00Z',
              updated_at: '2026-04-12T12:00:00Z',
            })),
          }),
        })
      }

      return Promise.resolve({
        ok: false,
        json: async () => ({ error: `Unhandled fetch: ${url}` }),
      })
    })

    document.cookie = `${encodeURIComponent(`teacherAssignmentsSelection:${classroom.id}`)}=${encodeURIComponent('assignment-1')}; Path=/; SameSite=Lax`

    render(<TeacherClassroomView classroom={classroom} />)

    await waitFor(() => {
      expect(screen.getByTestId('teacher-work-panel')).toHaveTextContent('overview:assignment-1:student-1')
    })

    const copyOption = await getSelectedStudentAction('Copy grade to 2 selected')
    await waitFor(() => expect(copyOption).not.toBeDisabled())

    mockClearSelection.mockClear()
    fireEvent.click(copyOption)
    const dialog = within(screen.getByRole('dialog', { name: 'Copy grade to 2 selected students' }))
    const grade = dialog.getByRole('checkbox', { name: 'Grade' })
    const comment = dialog.getByRole('checkbox', { name: 'Comment' })
    const copy = dialog.getByRole('button', { name: 'Copy' })
    expect(grade).toBeChecked()
    expect(comment).not.toBeChecked()
    expect(dialog.queryByRole('textbox', { name: 'Comment to copy' })).not.toBeInTheDocument()

    fireEvent.click(grade)
    expect(dialog.queryByRole('group', { name: 'Grade to copy' })).not.toBeInTheDocument()
    expect(copy).toBeDisabled()
    fireEvent.click(comment)
    expect(dialog.getByRole('textbox', { name: 'Comment to copy' })).toHaveTextContent(
      'Use this feedback for the selected students.',
    )
    if (includeGrade) {
      fireEvent.click(grade)
      expect(dialog.getByRole('group', { name: 'Grade to copy' })).toBeInTheDocument()
    }
    fireEvent.click(copy)

    await waitFor(() => {
      expect(gradeSelectedBodies).toHaveLength(1)
    })

    expect(gradeSelectedBodies[0]).toEqual({
      student_ids: ['student-1', 'student-2'],
      apply_target: applyTarget,
      expected_doc_updated_at_by_student: {
        'student-1': '2026-04-10T12:00:00Z',
        'student-2': '2026-04-10T12:00:00Z',
      },
      feedback: 'Use this feedback for the selected students.',
      ...(includeGrade ? {
        score_completion: '7',
        score_thinking: '8',
        score_workflow: '9',
        save_mode: 'graded',
      } : {}),
    })
    expect(mockClearSelection).not.toHaveBeenCalled()
    await waitFor(() => {
      expect(mockShowMessage).toHaveBeenCalledWith({
        text: `Copied ${includeGrade ? 'grade and comment' : 'comment'} to 2 selected students`,
        tone: 'info',
      })
    })
  })

  it('offers one copy action and highlights the grade while hovering', async () => {
    mockStudentSelectionState.selectedIds = new Set(['student-1', 'student-2'])
    mockStudentSelectionState.selectedCount = 2

    ;(global.fetch as ReturnType<typeof vi.fn>).mockImplementation((input: RequestInfo | URL) => {
      const url = String(input)

      if (url === '/api/teacher/assignments/assignment-1') {
        const details = makeAssignmentDetails('assignment-1', 'Assignment One', 'student-1')
        details.students.push({
          student_id: 'student-2',
          student_email: 'student-2@example.com',
          student_first_name: 'student-2',
          student_last_name: 'Student',
          status: 'submitted_on_time',
          student_updated_at: '2026-04-10T12:00:00Z',
          artifacts: [],
          doc: null,
        })
        return Promise.resolve({
          ok: true,
          json: async () => details,
        })
      }

      return Promise.resolve({
        ok: false,
        json: async () => ({ error: `Unhandled fetch: ${url}` }),
      })
    })

    document.cookie = `${encodeURIComponent(`teacherAssignmentsSelection:${classroom.id}`)}=${encodeURIComponent('assignment-1')}; Path=/; SameSite=Lax`

    render(<TeacherClassroomView classroom={classroom} />)

    const workPanel = await screen.findByTestId('teacher-work-panel')
    const applyGradeOption = await getSelectedStudentAction('Copy grade to 2 selected')
    expect(screen.queryByRole('menuitem', { name: /Copy comment/ })).not.toBeInTheDocument()
    await waitFor(() => expect(applyGradeOption).not.toBeDisabled())

    fireEvent.mouseEnter(applyGradeOption)
    expect(workPanel).toHaveAttribute('data-highlighted-sections', 'grades')

    fireEvent.mouseLeave(applyGradeOption)
    expect(workPanel).toHaveAttribute('data-highlighted-sections', '')

  })

  it('dismisses a copy dialog when its source or checked students change', async () => {
    mockStudentSelectionState.selectedIds = new Set(['student-1', 'student-2'])
    mockStudentSelectionState.selectedCount = 2
    const first = makeAssignmentDetails('assignment-1', 'Assignment One', 'student-1')
    const second = makeAssignmentDetails('assignment-1', 'Assignment One', 'student-2')
    const updateSearchParams = vi.fn()
    const fetchMock = global.fetch as ReturnType<typeof vi.fn>
    fetchMock.mockImplementation(async (input: RequestInfo | URL) => {
      if (String(input) === '/api/teacher/assignments/assignment-1') {
        return { ok: true, json: async () => ({ ...first, students: [...first.students, ...second.students] }) }
      }
      return { ok: false, json: async () => ({ error: `Unhandled fetch: ${input}` }) }
    })
    const workspace = (studentId: string) => (
      <TeacherClassroomView
        classroom={classroom}
        selectedAssignmentId="assignment-1"
        selectedAssignmentStudentId={studentId}
        updateSearchParams={updateSearchParams}
      />
    )
    const { rerender } = render(workspace('student-1'))
    const dialogName = 'Copy grade to 2 selected students'

    await waitFor(() => expect(screen.getByTestId('teacher-work-panel')).toHaveTextContent('overview:assignment-1:student-1'))
    rerender(workspace('student-2'))
    await waitFor(() => expect(screen.getByTestId('teacher-work-panel')).toHaveTextContent('overview:assignment-1:student-2'))
    fireEvent.click(await getSelectedStudentAction('Copy grade to 2 selected'))
    fireEvent.click(within(screen.getByRole('dialog', { name: dialogName })).getByRole('checkbox', { name: 'Comment' }))

    rerender(workspace('student-1'))
    await waitFor(() => expect(screen.getByTestId('teacher-work-panel')).toHaveTextContent('overview:assignment-1:student-1'))
    expect(screen.queryByRole('dialog', { name: dialogName })).not.toBeInTheDocument()

    rerender(workspace('student-2'))
    await waitFor(() => expect(screen.getByTestId('teacher-work-panel')).toHaveTextContent('overview:assignment-1:student-2'))
    expect(screen.queryByRole('dialog', { name: dialogName })).not.toBeInTheDocument()
    fireEvent.click(await getSelectedStudentAction('Copy grade to 2 selected'))
    expect(within(screen.getByRole('dialog', { name: dialogName })).getByRole('checkbox', { name: 'Comment' })).not.toBeChecked()

    mockStudentSelectionState.selectedIds = new Set(['student-2'])
    mockStudentSelectionState.selectedCount = 1
    rerender(workspace('student-2'))
    expect(screen.queryByRole('dialog', { name: /^Copy grade/ })).not.toBeInTheDocument()
    expect(fetchMock.mock.calls.some(([url]) => String(url).endsWith('/grade-selected'))).toBe(false)
  })

  it('keeps checked students selected when copying a grade fails', async () => {
    mockStudentSelectionState.selectedIds = new Set(['student-1'])
    mockStudentSelectionState.selectedCount = 1
    const failedCopy = createDeferred<{ ok: false; json: () => Promise<{ error: string }> }>()

    ;(global.fetch as ReturnType<typeof vi.fn>).mockImplementation((input: RequestInfo | URL) => {
      const url = String(input)

      if (url === '/api/teacher/assignments/assignment-1') {
        return Promise.resolve({
          ok: true,
          json: async () => makeAssignmentDetails('assignment-1', 'Assignment One', 'student-1'),
        })
      }

      if (url === '/api/teacher/assignments/assignment-1/grade-selected') {
        return failedCopy.promise
      }

      return Promise.resolve({
        ok: false,
        json: async () => ({ error: `Unhandled fetch: ${url}` }),
      })
    })

    document.cookie = `${encodeURIComponent(`teacherAssignmentsSelection:${classroom.id}`)}=${encodeURIComponent('assignment-1')}; Path=/; SameSite=Lax`

    render(<TeacherClassroomView classroom={classroom} />)

    await waitFor(() => {
      expect(screen.getByTestId('teacher-work-panel')).toHaveTextContent('overview:assignment-1:student-1')
    })

    mockClearSelection.mockClear()
    const gradeSelectedOption = await getSelectedStudentAction('Copy grade to 1 selected')
    await waitFor(() => {
      expect(gradeSelectedOption).not.toBeDisabled()
    })

    fireEvent.click(gradeSelectedOption)
    const dialog = within(screen.getByRole('dialog', { name: 'Copy grade to 1 selected student' }))
    fireEvent.click(dialog.getByRole('button', { name: 'Copy' }))
    expect(dialog.getByRole('checkbox', { name: 'Grade' })).toHaveAttribute('disabled')
    expect(dialog.getByRole('checkbox', { name: 'Comment' })).toHaveAttribute('disabled')

    failedCopy.resolve({ ok: false, json: async () => ({ error: 'Batch save failed' }) })
    expect(await dialog.findByRole('alert')).toHaveTextContent('Batch save failed')
    expect(dialog.getByRole('button', { name: 'Copy' })).toBeEnabled()
    expect(mockClearSelection).not.toHaveBeenCalled()
  })

  it('cycles to content and grading with student controls in the content pane', async () => {
    ;(global.fetch as ReturnType<typeof vi.fn>).mockImplementation((input: RequestInfo | URL) => {
      const url = String(input)

      if (url === `/api/classrooms/${classroom.id}/class-days`) {
        return Promise.resolve({
          ok: true,
          json: async () => ({ class_days: [] }),
        })
      }

      if (url === '/api/teacher/assignments/assignment-1') {
        return Promise.resolve({
          ok: true,
          json: async () => makeAssignmentDetails('assignment-1', 'Assignment One', 'student-1'),
        })
      }

      return Promise.resolve({
        ok: false,
        json: async () => ({ error: `Unhandled fetch: ${url}` }),
      })
    })

    document.cookie = `${encodeURIComponent(`teacherAssignmentsSelection:${classroom.id}`)}=${encodeURIComponent('assignment-1')}; Path=/; SameSite=Lax`

    render(<TeacherClassroomView classroom={classroom} />)

    await waitFor(() => {
      expect(screen.getByTestId('teacher-work-panel')).toHaveTextContent('grading:assignment-1:student-1')
    })

    clickAssignmentLayoutToggle()

    await waitFor(() => {
      expect(screen.getByTestId('assignment-split-pane-view')).toHaveTextContent('content-grading')
      expect(screen.getByTestId('teacher-work-panel')).toHaveTextContent('work:assignment-1:student-1')
      expect(screen.getByTestId('teacher-work-panel')).toHaveTextContent('grading:assignment-1:student-1')
    })
    expect(JSON.parse(
      window.sessionStorage.getItem(`pika_assignment_split_pane_view:${classroom.id}:assignment-1`) ?? 'null',
    )).toBe('content-grading')

    expect(screen.getByTestId('assignment-workspace-inspector-width')).toHaveTextContent('64')
    fireEvent.click(screen.getByRole('button', { name: 'Mock resize split' }))

    expect(mockUpdateModeLayout).toHaveBeenCalledWith('details', {
      inspectorCollapsed: false,
      inspectorWidth: 61,
    })
    expect(screen.getByRole('button', { name: 'Change assignment layout: Individual student' })).toBeInTheDocument()
    expectAssignmentSplitPaneIndicator({
      panes: 'content-grading',
      iconClasses: ['lucide-user'],
    })
    expect(screen.getByRole('button', { name: 'Student actions for student-1 Student' })).toBeEnabled()
    expect(screen.queryByRole('button', { name: /Send/i })).not.toBeInTheDocument()
    expect(screen.getAllByText('student-1 Student').length).toBeGreaterThan(0)
    await waitFor(() => {
      expect(screen.getByText('17 chars')).toBeInTheDocument()
    })
    expect(screen.getByRole('button', { name: 'Previous student' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Next student' })).toBeInTheDocument()
  })

  it('reviews a group and confirms only its current gradable revisions, independently of the roster', async () => {
    const details = makeAssignmentDetails('assignment-1', 'Assignment One', 'student-1')
    const revision = '2026-04-10T12:00:00Z'
    const returned_at = '2026-04-09T12:00:00Z'
    const handIn = { is_submitted: true, submitted_at: revision, updated_at: revision, ai_gradable: true }
    details.students = [
      makeStudentSubmissionRow('A', { doc: handIn }),
      makeStudentSubmissionRow('B', { doc: { ...handIn, returned_at } }),
      makeStudentSubmissionRow('C', { doc: { ...handIn, graded_at: revision } }),
      makeStudentSubmissionRow('D', { doc: { ...handIn, returned_at } }),
      makeStudentSubmissionRow('E', { doc: { ...handIn, ai_gradable: false } }),
      makeStudentSubmissionRow('F', { doc: null }),
    ]
    const bodies: unknown[] = []
    ;(global.fetch as ReturnType<typeof vi.fn>).mockImplementation(async (input: RequestInfo | URL, init?: RequestInit) => {
      if (String(input).endsWith('/auto-grade')) {
        bodies.push(JSON.parse(String(init?.body)))
        return { ok: true, status: 202, json: async () => ({ run: {
          id: 'group-run', error_samples: [], assignment_id: 'assignment-1', status: 'completed', completed_count: 2,
          processed_count: 2, failed_count: 0, skipped_empty_count: 0, skipped_missing_count: 0,
        } }) }
      }
      return { ok: true, json: async () => String(input).endsWith('/assignment-1') ? details : { class_days: [] } }
    })
    document.cookie = `${encodeURIComponent(`teacherAssignmentsSelection:${classroom.id}`)}=assignment-1; Path=/; SameSite=Lax`
    render(<TeacherClassroomView classroom={classroom} />)
    fireEvent.click(await screen.findByRole('button', { name: 'Review' }))
    expect(screen.getByText('1 of 2')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'AI grade 1' })).toBeInTheDocument()
    openActionMenu(screen.getByRole('button', { name: 'Group: To review' }))
    fireEvent.click(await screen.findByRole('menuitemradio', { name: /Resubmitted/ }))
    expect(screen.getByRole('button', { name: 'Previous student' })).toBeDisabled()
    fireEvent.click(screen.getByRole('button', { name: 'Next student' }))
    expect(screen.getByRole('button', { name: 'Next student' })).toBeDisabled()
    expect(screen.getByRole('button', { name: 'Student actions for D Student' })).toBeEnabled()
    const grade = screen.getByRole('button', { name: 'AI grade 2' })
    fireEvent.click(grade)
    const dialog = screen.getByRole('dialog', { name: 'AI grade 2 resubmissions?' })
    expect(dialog).toHaveTextContent('B Student and D Student')
    expect(dialog).toHaveTextContent('teacher edits')
    expect(bodies).toEqual([])
    fireEvent.click(within(dialog).getByRole('button', { name: 'AI grade 2' }))
    await waitFor(() => expect(bodies).toEqual([{
      student_ids: ['B', 'D'], review_group: 'resubmitted', revisions: { B: revision, D: revision },
    }]))
    expect(await screen.findByRole('button', { name: 'Group: Last batch' })).toBeInTheDocument()
    expect(screen.getByText('2 of 2')).toBeInTheDocument()
  })

  it('keeps manual review available to owners without provider access', async () => {
    const details = makeAssignmentDetails('assignment-1', 'Assignment One', 'A')
    details.students = [makeStudentSubmissionRow('A', {
      doc: { is_submitted: true, updated_at: '2026-04-10T12:00:00Z', ai_gradable: true },
    })]
    const fetchMock = global.fetch as ReturnType<typeof vi.fn>
    fetchMock.mockImplementation(async (input: RequestInfo | URL) => ({
      ok: true, json: async () => String(input).endsWith('/assignment-1') ? details : { class_days: [] },
    }))
    document.cookie = `${encodeURIComponent(`teacherAssignmentsSelection:${classroom.id}`)}=assignment-1; Path=/; SameSite=Lax`
    render(<TeacherClassroomView classroom={classroom} canAiGrade={false} />)
    fireEvent.click(await screen.findByRole('button', { name: 'Review 1' }))
    expect(screen.getByText('1 of 1')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /AI grade/i })).toBeNull()
  })

  it.each([100, 101])('respects the grading limit for a group of %i students', async count => {
    const details = makeAssignmentDetails('assignment-1', 'Assignment One', 'A')
    details.students = Array.from({ length: count }, (_, index) => makeStudentSubmissionRow(String(index), {
      doc: { is_submitted: true, updated_at: '2026-04-10T12:00:00Z', ai_gradable: true },
    }))
    const fetchMock = global.fetch as ReturnType<typeof vi.fn>
    fetchMock.mockImplementation(async (input: RequestInfo | URL) => ({
      ok: true, json: async () => String(input).endsWith('/assignment-1') ? details : { class_days: [] },
    }))
    document.cookie = `${encodeURIComponent(`teacherAssignmentsSelection:${classroom.id}`)}=assignment-1; Path=/; SameSite=Lax`
    render(<TeacherClassroomView classroom={classroom} />)
    fireEvent.click(await screen.findByRole('button', { name: 'Review' }))
    fireEvent.click(screen.getByRole('button', { name: count === 100 ? 'AI grade 100' : 'AI grade…' }))
    if (count === 100) {
      expect(screen.getByRole('dialog', { name: 'AI grade 100 submissions?' })).toBeInTheDocument()
    } else {
      const dialog = screen.getByRole('dialog', { name: 'Choose up to 100 students' })
      fireEvent.click(within(dialog).getByRole('button', { name: 'Roster' }))
      expect(screen.getByRole('button', { name: 'Change assignment layout: Student table' })).toBeInTheDocument()
    }
    expect(fetchMock.mock.calls.some(([, init]) => init?.method === 'POST')).toBe(false)
  })

  it.each(['AI Grade', 'Return'] as const)('targets only the displayed student for individual %s actions', async (action) => {
    const details = makeAssignmentDetails('assignment-1', 'Assignment One', 'student-1')
    details.students.push(makeStudentSubmissionRow('student-2'))
    mockStudentSelectionState.selectedIds = new Set(['student-1', 'student-2'])
    mockStudentSelectionState.selectedCount = 2
    const bodies: unknown[] = []
    const endpoint = action === 'AI Grade' ? 'auto-grade' : 'return'
    ;(global.fetch as ReturnType<typeof vi.fn>).mockImplementation((input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input)
      if (url === `/api/classrooms/${classroom.id}/class-days`) {
        return Promise.resolve({ ok: true, json: async () => ({ class_days: [] }) })
      }
      if (url === '/api/teacher/assignments/assignment-1') {
        return Promise.resolve({ ok: true, json: async () => details })
      }
      if (url === `/api/teacher/assignments/assignment-1/${endpoint}` && init?.method === 'POST') {
        bodies.push(JSON.parse(String(init.body)))
        return Promise.resolve({ ok: true, json: async () => ({
          graded_count: 1, returned_count: 1, returned_student_ids: ['student-2'],
        }) })
      }
      return Promise.resolve({ ok: false, json: async () => ({ error: `Unhandled fetch: ${url}` }) })
    })
    document.cookie = `${encodeURIComponent(`teacherAssignmentsSelection:${classroom.id}`)}=${encodeURIComponent('assignment-1')}; Path=/; SameSite=Lax`
    const { rerender } = render(<TeacherClassroomView classroom={classroom} />)
    await waitFor(() => expect(screen.getByTestId('teacher-work-panel')).toHaveTextContent('grading:assignment-1:student-1'))
    clickAssignmentLayoutToggle()
    expect(mockSetSelection).not.toHaveBeenCalled()
    await getSelectedStudentAction('AI Grade student-1 Student')
    expect(screen.getAllByRole('menuitem')).toHaveLength(2)
    expect(screen.queryByRole('menuitem', { name: /Copy/ })).not.toBeInTheDocument()
    fireEvent.keyDown(screen.getByRole('menu', { name: 'Selected student assignment actions' }), { key: 'Escape' })
    mockDeferredWorkPanelStudentId = 'student-2'
    fireEvent.click(screen.getByRole('button', { name: 'Next student' }))
    expect(screen.getByRole('button', { name: 'Student actions for student-2 Student' })).toBeDisabled()
    expect(bodies).toEqual([])
    mockDeferredWorkPanelStudentId = null
    rerender(<TeacherClassroomView classroom={classroom} />)
    expect(screen.getByRole('button', { name: 'Student actions for student-2 Student' })).toBeEnabled()
    expect(mockSetSelection).not.toHaveBeenCalled()
    fireEvent.click(await getSelectedStudentAction(action === 'AI Grade' ? 'AI Grade student-2 Student' : 'Return'))
    const dialog = screen.getByRole('dialog', { name: action === 'AI Grade'
      ? 'AI grade student-2 Student?' : 'Return work to student-2 Student?' })
    fireEvent.click(within(dialog).getByRole('button', { name: action === 'AI Grade' ? 'AI grade' : 'Return', exact: true }))
    await waitFor(() => expect(bodies).toEqual([{ student_ids: ['student-2'] }]))
    const clearsBeforeToggle = mockClearSelection.mock.calls.length
    clickAssignmentLayoutToggle()
    expect(mockClearSelection).toHaveBeenCalledTimes(clearsBeforeToggle + 1)
    expect(screen.getByTestId('assignment-split-pane-view')).toHaveTextContent('students-grading')
  })

  it.each(['table', 'individual'] as const)('pauses parent AI and Return confirmations when the current work read pauses in %s view', async (view) => {
    mockStudentSelectionState.selectedIds = new Set(['student-1'])
    mockStudentSelectionState.selectedCount = 1
    const details = makeAssignmentDetails('assignment-1', 'Assignment One', 'student-1')
    ;(global.fetch as ReturnType<typeof vi.fn>).mockImplementation((input: RequestInfo | URL) => {
      const url = String(input)
      if (url === '/api/teacher/assignments/assignment-1') return Promise.resolve({ ok: true, json: async () => details })
      return Promise.resolve({ ok: true, json: async () => ({ class_days: [] }) })
    })
    document.cookie = `${encodeURIComponent(`teacherAssignmentsSelection:${classroom.id}`)}=${encodeURIComponent('assignment-1')}; Path=/; SameSite=Lax`
    const { rerender } = render(<TeacherClassroomView classroom={classroom} />)
    await waitFor(() => expect(screen.getByTestId('teacher-work-panel')).toHaveTextContent('grading:assignment-1:student-1'))
    if (view === 'individual') clickAssignmentLayoutToggle()
    fireEvent.click(await getSelectedStudentAction(view === 'individual' ? 'AI Grade student-1 Student' : 'AI Grade'))
    const aiDialog = screen.getByRole('dialog', { name: /AI grade/ })
    mockWorkReadPaused = true
    rerender(<TeacherClassroomView classroom={classroom} />)
    expect(within(aiDialog).getByRole('button', { name: 'AI grade', exact: true })).toBeDisabled()
    fireEvent.click(within(aiDialog).getByRole('button', { name: 'Cancel' }))
    expect(screen.getByRole('button', { name: /Student actions for/ })).toBeDisabled()
    mockWorkReadPaused = false
    rerender(<TeacherClassroomView classroom={classroom} />)
    fireEvent.click(await getSelectedStudentAction('Return'))
    const returnDialog = screen.getByRole('dialog', { name: /Return work/ })
    mockWorkReadPaused = true
    rerender(<TeacherClassroomView classroom={classroom} />)
    expect(within(returnDialog).getByRole('button', { name: 'Return', exact: true })).toBeDisabled()
    fireEvent.click(within(returnDialog).getByRole('button', { name: 'Return', exact: true }))
    expect((global.fetch as ReturnType<typeof vi.fn>).mock.calls.filter(([, init]) => init?.method === 'POST')).toEqual([])
  })

  it('toggles table and individual views while preserving the marking controller', async () => {
    ;(global.fetch as ReturnType<typeof vi.fn>).mockImplementation((input: RequestInfo | URL) => {
      const url = String(input)

      if (url === `/api/classrooms/${classroom.id}/class-days`) {
        return Promise.resolve({
          ok: true,
          json: async () => ({ class_days: [] }),
        })
      }

      if (url === '/api/teacher/assignments/assignment-1') {
        return Promise.resolve({
          ok: true,
          json: async () => makeAssignmentDetails('assignment-1', 'Assignment One', 'student-1'),
        })
      }

      return Promise.resolve({
        ok: false,
        json: async () => ({ error: `Unhandled fetch: ${url}` }),
      })
    })

    document.cookie = `${encodeURIComponent(`teacherAssignmentsSelection:${classroom.id}`)}=${encodeURIComponent('assignment-1')}; Path=/; SameSite=Lax`

    render(<TeacherClassroomView classroom={classroom} />)

    await waitFor(() => {
      expect(screen.getByTestId('teacher-work-panel')).toHaveTextContent('grading:assignment-1:student-1')
    })

    fireEvent.click(screen.getByRole('button', { name: 'Stage controller draft' }))
    const originalPanel = screen.getByTestId('teacher-work-panel')
    const originalTable = screen.getByTestId('assignment-student-scroll-pane')
    const workspaceFrame = originalPanel.closest('.workspace-entry')
    expect(workspaceFrame).not.toBeNull()
    clickAssignmentLayoutToggle()

    await waitFor(() => {
      expect(screen.getByTestId('teacher-work-panel')).toBe(originalPanel)
      expect(originalPanel.closest('.workspace-entry')).toBe(workspaceFrame)
      expect(screen.getByLabelText('Controller draft')).toHaveTextContent('Unsaved comment')
      expect(screen.getByTestId('assignment-student-scroll-pane')).toBe(originalTable)
      expect(screen.getByTestId('assignment-split-pane-view')).toHaveTextContent('content-grading')
      expectAssignmentSplitPaneIndicator({
        panes: 'content-grading',
        iconClasses: ['lucide-user'],
      })
      expect(screen.getByTestId('teacher-work-panel')).toHaveTextContent('work:assignment-1:student-1')
      expect(screen.getByTestId('teacher-work-panel')).toHaveTextContent('grading:assignment-1:student-1')
    })

    clickAssignmentLayoutToggle()

    await waitFor(() => {
      expect(screen.getByTestId('teacher-work-panel')).toBe(originalPanel)
      expect(originalPanel.closest('.workspace-entry')).toBe(workspaceFrame)
      expect(screen.getByLabelText('Controller draft')).toHaveTextContent('Unsaved comment')
      expect(screen.getByTestId('assignment-student-scroll-pane')).toBe(originalTable)
      expect(screen.getByTestId('assignment-split-pane-view')).toHaveTextContent('students-grading')
      expectAssignmentSplitPaneIndicator({
        panes: 'students-grading',
        iconClasses: ['lucide-users'],
      })
      expect(screen.getByTestId('assignment-student-scroll-pane')).toHaveTextContent('student-1')
      expect(screen.getByTestId('assignment-right-pane')).toHaveTextContent('grading:assignment-1:student-1')
      expect(screen.getByTestId('assignment-right-pane')).not.toHaveTextContent('work:assignment-1:student-1')
    })
  })

  it('restores the assignment split-pane view from browser session storage', async () => {
    ;(global.fetch as ReturnType<typeof vi.fn>).mockImplementation((input: RequestInfo | URL) => {
      const url = String(input)

      if (url === `/api/classrooms/${classroom.id}/class-days`) {
        return Promise.resolve({
          ok: true,
          json: async () => ({ class_days: [] }),
        })
      }

      if (url === '/api/teacher/assignments/assignment-1') {
        return Promise.resolve({
          ok: true,
          json: async () => makeAssignmentDetails('assignment-1', 'Assignment One', 'student-1'),
        })
      }

      return Promise.resolve({
        ok: false,
        json: async () => ({ error: `Unhandled fetch: ${url}` }),
      })
    })

    document.cookie = `${encodeURIComponent(`teacherAssignmentsSelection:${classroom.id}`)}=${encodeURIComponent('assignment-1')}; Path=/; SameSite=Lax`
    window.sessionStorage.setItem(
      `pika_assignment_split_pane_view:${classroom.id}:assignment-1`,
      JSON.stringify('content-grading'),
    )

    render(<TeacherClassroomView classroom={classroom} />)

    await waitFor(() => {
      expect(screen.getByTestId('assignment-split-pane-view')).toHaveTextContent('content-grading')
      expectAssignmentSplitPaneIndicator({
        panes: 'content-grading',
        iconClasses: ['lucide-user'],
      })
      expect(screen.getByTestId('assignment-student-scroll-pane')).toHaveTextContent('student-1')
      expect(screen.getByTestId('assignment-left-pane')).toHaveTextContent('work:assignment-1:student-1')
      expect(screen.getByTestId('assignment-right-pane')).toHaveTextContent('grading:assignment-1:student-1')
    })
    expect(screen.getByRole('button', { name: 'Change assignment layout: Individual student' })).toBeInTheDocument()
  })

  it('keeps the students and grading view active when clicking a student row', async () => {
    ;(global.fetch as ReturnType<typeof vi.fn>).mockImplementation((input: RequestInfo | URL) => {
      const url = String(input)

      if (url === `/api/classrooms/${classroom.id}/class-days`) {
        return Promise.resolve({
          ok: true,
          json: async () => ({ class_days: [] }),
        })
      }

      if (url === '/api/teacher/assignments/assignment-1') {
        return Promise.resolve({
          ok: true,
          json: async () => ({
            assignment: makeAssignmentDetails('assignment-1', 'Assignment One', 'student-1').assignment,
            students: [
              ...makeAssignmentDetails('assignment-1', 'Assignment One', 'student-1').students,
              {
                student_id: 'student-2',
                student_email: 'student-2@example.com',
                student_first_name: 'student-2',
                student_last_name: 'Student',
                status: 'submitted_on_time',
                student_updated_at: '2026-04-10T12:00:00Z',
                artifacts: [],
                doc: {
                  submitted_at: '2026-04-10T12:00:00Z',
                  updated_at: '2026-04-10T12:00:00Z',
                  score_completion: null,
                  score_thinking: null,
                  score_workflow: null,
                  graded_at: null,
                  returned_at: null,
                  feedback_returned_at: null,
                },
              },
            ],
          }),
        })
      }

      return Promise.resolve({
        ok: false,
        json: async () => ({ error: `Unhandled fetch: ${url}` }),
      })
    })

    document.cookie = `${encodeURIComponent(`teacherAssignmentsSelection:${classroom.id}`)}=${encodeURIComponent('assignment-1')}; Path=/; SameSite=Lax`

    render(<TeacherClassroomView classroom={classroom} />)

    await waitFor(() => {
      expect(screen.getByTestId('teacher-work-panel')).toHaveTextContent('grading:assignment-1:student-1')
    })

    fireEvent.click(screen.getAllByText('student-2')[0])

    await waitFor(() => {
      expect(screen.getByTestId('teacher-work-panel')).toHaveTextContent('grading:assignment-1:student-2')
    })

    expect(screen.getByTestId('assignment-split-pane-view')).toHaveTextContent('students-grading')
    expect(screen.getByRole('button', { name: 'Change assignment layout: Student table' })).toBeInTheDocument()
  })

  it('restores the class-pane scroll position after selecting a lower student row', async () => {
    ;(global.fetch as ReturnType<typeof vi.fn>).mockImplementation((input: RequestInfo | URL) => {
      const url = String(input)

      if (url === `/api/classrooms/${classroom.id}/class-days`) {
        return Promise.resolve({
          ok: true,
          json: async () => ({ class_days: [] }),
        })
      }

      if (url === '/api/teacher/assignments/assignment-1') {
        return Promise.resolve({
          ok: true,
          json: async () => ({
            assignment: makeAssignmentDetails('assignment-1', 'Assignment One', 'student-01').assignment,
            students: Array.from({ length: 30 }, (_, index) =>
              makeStudentSubmissionRow(`student-${String(index + 1).padStart(2, '0')}`),
            ),
          }),
        })
      }

      return Promise.resolve({
        ok: false,
        json: async () => ({ error: `Unhandled fetch: ${url}` }),
      })
    })

    document.cookie = `${encodeURIComponent(`teacherAssignmentsSelection:${classroom.id}`)}=${encodeURIComponent('assignment-1')}; Path=/; SameSite=Lax`

    render(<TeacherClassroomView classroom={classroom} />)

    await waitFor(() => {
      expect(screen.getByTestId('teacher-work-panel')).toHaveTextContent('grading:assignment-1:student-01')
    })

    const scrollPane = screen.getByTestId('assignment-student-scroll-pane') as HTMLDivElement
    scrollPane.scrollTop = 520
    fireEvent.scroll(scrollPane)

    fireEvent.click(screen.getAllByText('student-25')[0])

    await waitFor(() => {
      expect(screen.getByTestId('teacher-work-panel')).toHaveTextContent('grading:assignment-1:student-25')
    })
    await waitFor(() => {
      expect(screen.getByTestId('assignment-student-scroll-pane')).toHaveProperty('scrollTop', 520)
    })
    expect(screen.getByTestId('assignment-student-scroll-pane')).toBe(scrollPane)
  })

  it('keeps the active student selected when Escape is pressed in class mode', async () => {
    ;(global.fetch as ReturnType<typeof vi.fn>).mockImplementation((input: RequestInfo | URL) => {
      const url = String(input)

      if (url === `/api/classrooms/${classroom.id}/class-days`) {
        return Promise.resolve({
          ok: true,
          json: async () => ({ class_days: [] }),
        })
      }

      if (url === '/api/teacher/assignments/assignment-1') {
        return Promise.resolve({
          ok: true,
          json: async () => makeAssignmentDetails('assignment-1', 'Assignment One', 'student-1'),
        })
      }

      return Promise.resolve({
        ok: false,
        json: async () => ({ error: `Unhandled fetch: ${url}` }),
      })
    })

    document.cookie = `${encodeURIComponent(`teacherAssignmentsSelection:${classroom.id}`)}=${encodeURIComponent('assignment-1')}; Path=/; SameSite=Lax`

    render(<TeacherClassroomView classroom={classroom} />)

    await waitFor(() => {
      expect(screen.getByTestId('teacher-work-panel')).toHaveTextContent('grading:assignment-1:student-1')
    })

    fireEvent.keyDown(document, { key: 'Escape' })

    await waitFor(() => {
      expect(screen.getByTestId('teacher-work-panel')).toHaveTextContent('grading:assignment-1:student-1')
    })
    expect(screen.getByText('student-1')).toBeInTheDocument()
  })

  it.each([401, 403, 404])('never advances assignment AI grading after status HTTP %i', async (status) => {
    const initialRun = {
      id: 'run-1', assignment_id: 'assignment-1', status: 'running', model: null,
      requested_count: 1, gradable_count: 1, processed_count: 0, completed_count: 0,
      skipped_missing_count: 0, skipped_empty_count: 0, failed_count: 0, pending_count: 1,
      next_retry_at: null, error_samples: [], started_at: null, completed_at: null,
      created_at: '2026-10-08T12:00:00Z',
    }
    const fetchMock = global.fetch as ReturnType<typeof vi.fn>
    fetchMock.mockImplementation((input: RequestInfo | URL) => {
      const url = String(input)
      if (url === `/api/classrooms/${classroom.id}/class-days`) {
        return Promise.resolve({ ok: true, json: async () => ({ class_days: [] }) })
      }
      if (url === '/api/teacher/assignments/assignment-1') {
        return Promise.resolve({ ok: true, json: async () => makeAssignmentDetails(
          'assignment-1', 'Assignment One', 'student-1', initialRun,
        ) })
      }
      return Promise.resolve({ ok: false, status, json: async () => ({ error: 'Unavailable' }) })
    })
    document.cookie = `${encodeURIComponent(`teacherAssignmentsSelection:${classroom.id}`)}=${encodeURIComponent('assignment-1')}; Path=/; SameSite=Lax`
    render(<TeacherClassroomView classroom={classroom} />)
    await waitFor(() => expect(fetchMock.mock.calls.some(([url]) => String(url).endsWith('/auto-grade-runs/run-1'))).toBe(true))
    await act(async () => { await Promise.resolve(); await Promise.resolve() })
    expect(fetchMock.mock.calls.some(([url]) => String(url).endsWith('/tick'))).toBe(false)
    expect(screen.getByText('Grading status is unavailable. Reload this page to reconnect to the saved run.')).toBeInTheDocument()
    expect(mockUseOverlayMessage).toHaveBeenLastCalledWith(false, '', { tone: 'loading' })
  })

  it('resumes an active assignment AI grading run and reports the final counts', async () => {
    const initialRun = {
      id: 'run-1',
      assignment_id: 'assignment-1',
      status: 'running',
      model: 'gpt-5-nano',
      requested_count: 2,
      gradable_count: 1,
      processed_count: 0,
      completed_count: 0,
      skipped_missing_count: 1,
      skipped_empty_count: 0,
      failed_count: 0,
      pending_count: 2,
      next_retry_at: null,
      error_samples: [],
      started_at: '2026-04-20T12:00:00Z',
      completed_at: null,
      created_at: '2026-04-20T12:00:00Z',
    }

    let assignmentFetchCount = 0

    ;(global.fetch as ReturnType<typeof vi.fn>).mockImplementation((input: RequestInfo | URL) => {
      const url = String(input)

      if (url === `/api/classrooms/${classroom.id}/class-days`) {
        return Promise.resolve({
          ok: true,
          json: async () => ({ class_days: [] }),
        })
      }

      if (url === '/api/teacher/assignments/assignment-1') {
        assignmentFetchCount += 1
        return Promise.resolve({
          ok: true,
          json: async () =>
            makeAssignmentDetails(
              'assignment-1',
              'Assignment One',
              'student-1',
              assignmentFetchCount === 1 ? initialRun : null,
            ),
        })
      }

      if (url === '/api/teacher/assignments/assignment-1/auto-grade-runs/run-1') {
        return Promise.resolve({
          ok: true,
          json: async () => ({
            run: {
              ...initialRun,
              processed_count: 1,
              pending_count: 1,
              next_retry_at: null,
            },
          }),
        })
      }

      if (url === '/api/teacher/assignments/assignment-1/auto-grade-runs/run-1/tick') {
        return Promise.resolve({
          ok: true,
          json: async () => ({
            claimed: true,
            run: {
              ...initialRun,
              status: 'completed',
              processed_count: 2,
              completed_count: 1,
              pending_count: 0,
              next_retry_at: null,
              completed_at: '2026-04-20T12:02:00Z',
            },
          }),
        })
      }

      return Promise.resolve({
        ok: false,
        json: async () => ({ error: `Unhandled fetch: ${url}` }),
      })
    })

    document.cookie = `${encodeURIComponent(`teacherAssignmentsSelection:${classroom.id}`)}=${encodeURIComponent('assignment-1')}; Path=/; SameSite=Lax`

    render(<TeacherClassroomView classroom={classroom} />)

    await waitFor(() => {
      expect(mockShowMessage).toHaveBeenCalledWith({ text: 'Graded 1 • 1 missing', tone: 'info' })
    })
    expect(mockClearSelection).toHaveBeenCalled()
  })

  it.each(['ready', 'not_configured'] as const)('RepoLight selected action reflects the teacher connection: %s', async (connectionState) => {
    mockStudentSelectionState.selectedIds = new Set(['student-1', 'student-2'])
    mockStudentSelectionState.selectedCount = 2
    const details = makeAssignmentDetails('assignment-1', 'Assignment One', 'student-1')
    details.students.push(makeStudentSubmissionRow('student-2'))
    ;(global.fetch as ReturnType<typeof vi.fn>).mockImplementation((input: RequestInfo | URL) => {
      const url = String(input)
      if (url === '/api/teacher/assignments/assignment-1') return Promise.resolve({ok:true,json:async () => details})
      if (url.endsWith('/repolight/runs')) return Promise.resolve({ok:true,json:async () => ({state:connectionState,source:{repositoryChoices:[],available:true,repositoryUrl:'https://github.com/example/repo',githubUsername:'sample',usernameProvenance:'artifact',requirementId:null,period:null,periodDefaulted:false,notice:null},run:null})})
      return Promise.resolve({ok:false,json:async () => ({error:'unavailable'})})
    })
    document.cookie = `${encodeURIComponent(`teacherAssignmentsSelection:${classroom.id}`)}=${encodeURIComponent('assignment-1')}; Path=/; SameSite=Lax`
    render(<TeacherClassroomView classroom={classroom} />)
    await screen.findByTestId('teacher-work-panel')
    await waitFor(() => expect(global.fetch).toHaveBeenCalledWith(expect.stringContaining('/repolight/runs'), expect.anything()))
    await act(async () => {
      const accessCall = mockFetchJSONWithCache.mock.calls.findIndex(([key]) => String(key).startsWith('repolight-batch-access:'))
      await mockFetchJSONWithCache.mock.results[accessCall].value
    })
    const toolbar = screen.getByRole('toolbar', { name: 'Assignment grading actions' })
    const trigger = within(toolbar).getByRole('button', {name:/Student actions/})
    await waitFor(() => expect(trigger).toBeEnabled())
    openActionMenu(trigger)
    expect(await screen.findByRole('menuitem', {name:'AI Grade 2 students'})).toBeInTheDocument()
    if (connectionState === 'not_configured') {
      await waitFor(() => expect(screen.queryByRole('menuitem', {name:'Analyze repos for 2 students'})).not.toBeInTheDocument())
      expect(mockExecuteRepoLightBatch).not.toHaveBeenCalled()
      return
    }
    fireEvent.click(await screen.findByRole('menuitem', {name:'Analyze repos for 2 students'}))
    const dialog = screen.getByRole('dialog', {name:'Analyze repos for 2 students?'})
    expect(dialog).toHaveTextContent('rule-based summary')
    expect(dialog).toHaveTextContent('private comment draft')
    expect(dialog).toHaveTextContent('No comments are sent and grades do not change')
    expect(dialog).toHaveTextContent('Keep this page open')
    expect(mockExecuteRepoLightBatch).not.toHaveBeenCalled()
    fireEvent.click(within(dialog).getByRole('button', {name:'Cancel'}))
    expect(mockExecuteRepoLightBatch).not.toHaveBeenCalled()
    fireEvent.click(await getSelectedStudentAction('Analyze repos for 2 students'))
    mockExecuteRepoLightBatch.mockResolvedValue([{studentId:'student-1',status:'imported',reason:'Added to the private comment draft.'},{studentId:'student-2',status:'skipped',reason:'A valid GitHub username is required.'}])
    fireEvent.click(within(screen.getByRole('dialog', {name:'Analyze repos for 2 students?'})).getByRole('button', {name:'Analyze repos'}))
    await waitFor(() => expect(mockExecuteRepoLightBatch).toHaveBeenCalledTimes(1))
    expect(mockExecuteRepoLightBatch).toHaveBeenCalledWith(expect.objectContaining({assignmentId:'assignment-1',students:[{studentId:'student-1',expectedDocUpdatedAt:'2026-04-10T12:00:00Z'},{studentId:'student-2',expectedDocUpdatedAt:'2026-04-10T12:00:00Z'}]}))
    expect((global.fetch as ReturnType<typeof vi.fn>).mock.calls.filter(([, init]) => init?.method === 'POST')).toEqual([])
    expect(await screen.findByText(/A valid GitHub username is required/)).toBeInTheDocument()
  })

  it('does not repaint the new assignment when an old repository batch finishes late', async () => {
    mockStudentSelectionState.selectedIds = new Set(['student-1', 'student-2'])
    mockStudentSelectionState.selectedCount = 2
    const details = makeAssignmentDetails('assignment-1', 'Assignment One', 'student-1')
    details.students.push(makeStudentSubmissionRow('student-2'))
    ;(global.fetch as ReturnType<typeof vi.fn>).mockImplementation((input: RequestInfo | URL) => {
      const url = String(input)
      if (url.endsWith('/repolight/runs')) return Promise.resolve({ ok: true, json: async () => ({ state: 'ready', source: { repositoryChoices: [], available: true, repositoryUrl: 'https://github.com/example/repo', githubUsername: 'sample', usernameProvenance: 'artifact', requirementId: null, period: null, periodDefaulted: false, notice: null }, run: null }) })
      if (url.endsWith('/assignment-1')) return Promise.resolve({ ok: true, json: async () => details })
      if (url.endsWith('/assignment-2')) return Promise.resolve({ ok: true, json: async () => makeAssignmentDetails('assignment-2', 'Assignment Two', 'student-2') })
      return Promise.resolve({ ok: false, json: async () => ({ error: 'unavailable' }) })
    })
    let rejectBatch!: (reason: Error) => void
    mockExecuteRepoLightBatch.mockReturnValue(new Promise((_resolve, reject) => { rejectBatch = reject }))
    const view = render(<TeacherClassroomView classroom={classroom} selectedAssignmentId="assignment-1" />)
    await screen.findByTestId('teacher-work-panel')
    await waitFor(() => expect(global.fetch).toHaveBeenCalledWith(expect.stringContaining('/repolight/runs'), expect.anything()))
    await act(async () => {
      const call = mockFetchJSONWithCache.mock.calls.findIndex(([key]) => String(key).startsWith('repolight-batch-access:'))
      await mockFetchJSONWithCache.mock.results[call].value
    })
    fireEvent.click(await getSelectedStudentAction('Analyze repos for 2 students'))
    fireEvent.click(within(screen.getByRole('dialog', { name: 'Analyze repos for 2 students?' })).getByRole('button', { name: 'Analyze repos' }))
    await waitFor(() => expect(mockExecuteRepoLightBatch).toHaveBeenCalledOnce())
    const request = mockExecuteRepoLightBatch.mock.calls[0][0]
    expect(screen.getByRole('dialog', { name: 'Repository analysis' })).toBeInTheDocument()

    view.rerender(<TeacherClassroomView classroom={classroom} selectedAssignmentId="assignment-2" />)
    expect(await screen.findByRole('checkbox', { name: 'Select student-2 Student' })).toBeInTheDocument()
    expect(request.signal.aborted).toBe(true)
    act(() => request.onProgress({ studentId: 'student-1', index: 0, total: 1, phase: 'finished', result: { studentId: 'student-1', status: 'failed', reason: 'Old batch result' } }))
    await act(async () => { rejectBatch(new Error('Old batch failure')); await Promise.resolve() })
    expect(screen.queryByRole('dialog', { name: 'Repository analysis' })).not.toBeInTheDocument()
    expect(screen.queryByText('Old batch result')).not.toBeInTheDocument()
    expect(screen.queryByText('Old batch failure')).not.toBeInTheDocument()
    expect(screen.getByRole('checkbox', { name: 'Select student-2 Student' })).toBeInTheDocument()
  })

  it.each([1, 2])('confirms AI grading for %i selected students before starting and polling a Gradex assignment run', async (selectedCount) => {
    const selectedIds = ['student-1', 'student-2'].slice(0, selectedCount)
    mockStudentSelectionState.selectedIds = new Set(selectedIds)
    mockStudentSelectionState.selectedCount = selectedCount

    const gradexRun = {
      id: 'run-gradex-1',
      assignment_id: 'assignment-1',
      status: 'queued',
      model: 'gradex:pika-assignment-v1',
      requested_count: 1,
      gradable_count: 1,
      processed_count: 0,
      completed_count: 0,
      skipped_missing_count: 0,
      skipped_empty_count: 0,
      failed_count: 0,
      pending_count: 1,
      next_retry_at: null,
      error_samples: [],
      started_at: null,
      completed_at: null,
      created_at: '2026-04-20T12:00:00Z',
    }

    const autoGradeBodies: Array<Record<string, unknown>> = []
    let assignmentFetchCount = 0
    let statusFetchCount = 0
    let tickFetchCount = 0

    ;(global.fetch as ReturnType<typeof vi.fn>).mockImplementation((input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input)

      if (url === `/api/classrooms/${classroom.id}/class-days`) {
        return Promise.resolve({
          ok: true,
          json: async () => ({ class_days: [] }),
        })
      }

      if (url === '/api/teacher/assignments/assignment-1') {
        assignmentFetchCount += 1
        return Promise.resolve({
          ok: true,
          json: async () =>
            makeAssignmentDetails(
              'assignment-1',
              'Assignment One',
              'student-1',
              assignmentFetchCount === 1 ? null : { ...gradexRun, status: 'completed', processed_count: 1, completed_count: 1, pending_count: 0 },
            ),
        })
      }

      if (url === '/api/teacher/assignments/assignment-1/auto-grade' && init?.method === 'POST') {
        autoGradeBodies.push(JSON.parse(String(init.body || '{}')) as Record<string, unknown>)
        return Promise.resolve({
          ok: true,
          status: 202,
          json: async () => ({
            mode: 'background',
            run: gradexRun,
          }),
        })
      }

      if (url === '/api/teacher/assignments/assignment-1/auto-grade-runs/run-gradex-1') {
        statusFetchCount += 1
        return Promise.resolve({
          ok: true,
          json: async () => ({
            run: {
              ...gradexRun,
              status: 'running',
              started_at: '2026-04-20T12:00:30Z',
            },
          }),
        })
      }

      if (url === '/api/teacher/assignments/assignment-1/auto-grade-runs/run-gradex-1/tick') {
        tickFetchCount += 1
        return Promise.resolve({
          ok: true,
          json: async () => ({
            claimed: true,
            run: {
              ...gradexRun,
              status: 'completed',
              processed_count: 1,
              completed_count: 1,
              pending_count: 0,
              started_at: '2026-04-20T12:00:30Z',
              completed_at: '2026-04-20T12:01:00Z',
            },
          }),
        })
      }

      return Promise.resolve({
        ok: false,
        json: async () => ({ error: `Unhandled fetch: ${url}` }),
      })
    })

    document.cookie = `${encodeURIComponent(`teacherAssignmentsSelection:${classroom.id}`)}=${encodeURIComponent('assignment-1')}; Path=/; SameSite=Lax`

    const { rerender } = render(<TeacherClassroomView classroom={classroom} />)

    await waitFor(() => {
      expect(screen.getByTestId('teacher-work-panel')).toHaveTextContent('grading:assignment-1:student-1')
    })

    const actionLabel = selectedCount === 1 ? 'AI Grade 1 student' : 'AI Grade 2 students'
    fireEvent.click(await getSelectedStudentAction(actionLabel))
    const dialog = screen.getByRole('dialog', { name: `AI grade ${selectedCount} student${selectedCount === 1 ? '' : 's'}` })
    expect(dialog).toHaveTextContent('This will overwrite existing grade, comments and teacher edits.')
    expect(autoGradeBodies).toEqual([])
    fireEvent.click(within(dialog).getByRole('button', { name: 'Cancel' }))
    expect(screen.queryByRole('dialog', { name: /^AI grade/ })).not.toBeInTheDocument()
    expect(autoGradeBodies).toEqual([])

    fireEvent.click(await getSelectedStudentAction(actionLabel))
    mockStudentSelectionState.selectedIds = new Set()
    mockStudentSelectionState.selectedCount = 0
    rerender(<TeacherClassroomView classroom={classroom} />)
    const confirmationButton = within(screen.getByRole('dialog', { name: /^AI grade/ })).getByRole('button', { name: 'AI grade', exact: true })
    expect(confirmationButton).toBeDisabled()
    fireEvent.click(confirmationButton)
    expect(autoGradeBodies).toEqual([])
    mockStudentSelectionState.selectedIds = new Set(selectedIds)
    mockStudentSelectionState.selectedCount = selectedCount
    rerender(<TeacherClassroomView classroom={classroom} />)
    expect(confirmationButton).toBeEnabled()
    fireEvent.click(confirmationButton)
    expect(screen.queryByRole('dialog', { name: /^AI grade/ })).not.toBeInTheDocument()
    await waitFor(() => {
      expect(autoGradeBodies).toEqual([{ student_ids: selectedIds }])
    })
    await waitFor(() => {
      expect(tickFetchCount).toBe(1)
    })
    expect(statusFetchCount).toBeGreaterThanOrEqual(1)
    expect(mockClearSelection).toHaveBeenCalled()
    await waitFor(() => {
      expect(mockShowMessage).toHaveBeenCalledWith({ text: 'Graded 1', tone: 'info' })
    })
    expect(screen.getByTestId('teacher-work-panel')).toHaveAttribute('data-refresh-key', '1')
  })

  it('shows only unique true errors in the completion message and treats empty work as missing', async () => {
    const initialRun = {
      id: 'run-1',
      assignment_id: 'assignment-1',
      status: 'running',
      model: 'gpt-5-nano',
      requested_count: 3,
      gradable_count: 2,
      processed_count: 0,
      completed_count: 0,
      skipped_missing_count: 0,
      skipped_empty_count: 1,
      failed_count: 0,
      pending_count: 3,
      next_retry_at: null,
      error_samples: [],
      started_at: '2026-04-20T12:00:00Z',
      completed_at: null,
      created_at: '2026-04-20T12:00:00Z',
    }

    let assignmentFetchCount = 0

    ;(global.fetch as ReturnType<typeof vi.fn>).mockImplementation((input: RequestInfo | URL) => {
      const url = String(input)

      if (url === `/api/classrooms/${classroom.id}/class-days`) {
        return Promise.resolve({
          ok: true,
          json: async () => ({ class_days: [] }),
        })
      }

      if (url === '/api/teacher/assignments/assignment-1') {
        assignmentFetchCount += 1
        return Promise.resolve({
          ok: true,
          json: async () =>
            makeAssignmentDetails(
              'assignment-1',
              'Assignment One',
              'student-1',
              assignmentFetchCount === 1 ? initialRun : null,
            ),
        })
      }

      if (url === '/api/teacher/assignments/assignment-1/auto-grade-runs/run-1') {
        return Promise.resolve({
          ok: true,
          json: async () => ({
            run: {
              ...initialRun,
              processed_count: 1,
              pending_count: 2,
              next_retry_at: null,
            },
          }),
        })
      }

      if (url === '/api/teacher/assignments/assignment-1/auto-grade-runs/run-1/tick') {
        return Promise.resolve({
          ok: true,
          json: async () => ({
            claimed: true,
            run: {
              ...initialRun,
              status: 'completed_with_errors',
              processed_count: 3,
              completed_count: 0,
              failed_count: 2,
              pending_count: 0,
              next_retry_at: null,
              error_samples: [
                {
                  student_id: 'student-1',
                  code: 'server',
                  message: 'AI grading service failed for this submission. Try again.',
                },
                {
                  student_id: 'student-2',
                  code: 'server',
                  message: 'AI grading service failed for this submission. Try again.',
                },
              ],
              completed_at: '2026-04-20T12:02:00Z',
            },
          }),
        })
      }

      return Promise.resolve({
        ok: false,
        json: async () => ({ error: `Unhandled fetch: ${url}` }),
      })
    })

    document.cookie = `${encodeURIComponent(`teacherAssignmentsSelection:${classroom.id}`)}=${encodeURIComponent('assignment-1')}; Path=/; SameSite=Lax`

    render(<TeacherClassroomView classroom={classroom} />)

    await waitFor(() => {
      expect(screen.getByText(/1 missing • 2 failed/)).toBeInTheDocument()
    })
    expect(screen.getByText(/AI grading service failed for this submission\. Try again\./)).toBeInTheDocument()
    expect(screen.queryByText(/2 students:/)).not.toBeInTheDocument()
  })

  it('waits for the next retry window before polling tick again', async () => {
    const nextRetryAt = new Date(Date.now() + 60_000).toISOString()
    let statusFetchCount = 0
    let tickFetchCount = 0

    const initialRun = {
      id: 'run-1',
      assignment_id: 'assignment-1',
      status: 'running',
      model: 'gpt-5-nano',
      requested_count: 2,
      gradable_count: 2,
      processed_count: 1,
      completed_count: 1,
      skipped_missing_count: 0,
      skipped_empty_count: 0,
      failed_count: 0,
      pending_count: 1,
      next_retry_at: nextRetryAt,
      error_samples: [],
      started_at: '2026-04-20T12:00:00Z',
      completed_at: null,
      created_at: '2026-04-20T12:00:00Z',
    }

    ;(global.fetch as ReturnType<typeof vi.fn>).mockImplementation((input: RequestInfo | URL) => {
      const url = String(input)

      if (url === `/api/classrooms/${classroom.id}/class-days`) {
        return Promise.resolve({
          ok: true,
          json: async () => ({ class_days: [] }),
        })
      }

      if (url === '/api/teacher/assignments/assignment-1') {
        return Promise.resolve({
          ok: true,
          json: async () =>
            makeAssignmentDetails(
              'assignment-1',
              'Assignment One',
              'student-1',
              initialRun,
            ),
        })
      }

      if (url === '/api/teacher/assignments/assignment-1/auto-grade-runs/run-1') {
        statusFetchCount += 1
        return Promise.resolve({
          ok: true,
          json: async () => ({
            run: initialRun,
          }),
        })
      }

      if (url === '/api/teacher/assignments/assignment-1/auto-grade-runs/run-1/tick') {
        tickFetchCount += 1
        return Promise.resolve({
          ok: true,
          json: async () => ({
            claimed: true,
            run: initialRun,
          }),
        })
      }

      return Promise.resolve({
        ok: false,
        json: async () => ({ error: `Unhandled fetch: ${url}` }),
      })
    })

    document.cookie = `${encodeURIComponent(`teacherAssignmentsSelection:${classroom.id}`)}=${encodeURIComponent('assignment-1')}; Path=/; SameSite=Lax`

    render(<TeacherClassroomView classroom={classroom} />)

    await waitFor(() => {
      expect(statusFetchCount).toBeGreaterThan(0)
    })
    expect(mockUseOverlayMessage).toHaveBeenCalledWith(
      true,
      expect.stringMatching(/Grading \d+ of 2 students/),
      { tone: 'loading' },
    )
    expect(tickFetchCount).toBe(0)
  })

  it('retries after a transient tick failure while the assignment stays open', async () => {
    vi.useFakeTimers()

    const initialRun = {
      id: 'run-1',
      assignment_id: 'assignment-1',
      status: 'running',
      model: 'gpt-5-nano',
      requested_count: 2,
      gradable_count: 2,
      processed_count: 0,
      completed_count: 0,
      skipped_missing_count: 0,
      skipped_empty_count: 0,
      failed_count: 0,
      pending_count: 2,
      next_retry_at: null,
      error_samples: [],
      started_at: '2026-04-20T12:00:00Z',
      completed_at: null,
      created_at: '2026-04-20T12:00:00Z',
    }

    let assignmentFetchCount = 0
    let tickFetchCount = 0

    ;(global.fetch as ReturnType<typeof vi.fn>).mockImplementation((input: RequestInfo | URL) => {
      const url = String(input)

      if (url === `/api/classrooms/${classroom.id}/class-days`) {
        return Promise.resolve({
          ok: true,
          json: async () => ({ class_days: [] }),
        })
      }

      if (url === '/api/teacher/assignments/assignment-1') {
        assignmentFetchCount += 1
        return Promise.resolve({
          ok: true,
          json: async () =>
            makeAssignmentDetails(
              'assignment-1',
              'Assignment One',
              'student-1',
              assignmentFetchCount === 1 ? initialRun : null,
            ),
        })
      }

      if (url === '/api/teacher/assignments/assignment-1/auto-grade-runs/run-1') {
        return Promise.resolve({
          ok: true,
          json: async () => ({
            run: initialRun,
          }),
        })
      }

      if (url === '/api/teacher/assignments/assignment-1/auto-grade-runs/run-1/tick') {
        tickFetchCount += 1
        if (tickFetchCount === 1) {
          return Promise.reject(new Error('temporary network issue'))
        }

        return Promise.resolve({
          ok: true,
          json: async () => ({
            claimed: true,
            run: {
              ...initialRun,
              status: 'completed',
              processed_count: 2,
              completed_count: 2,
              pending_count: 0,
              completed_at: '2026-04-20T12:03:00Z',
            },
          }),
        })
      }

      return Promise.resolve({
        ok: false,
        json: async () => ({ error: `Unhandled fetch: ${url}` }),
      })
    })

    document.cookie = `${encodeURIComponent(`teacherAssignmentsSelection:${classroom.id}`)}=${encodeURIComponent('assignment-1')}; Path=/; SameSite=Lax`

    try {
      render(<TeacherClassroomView classroom={classroom} />)

      await act(async () => {
        await Promise.resolve()
        await Promise.resolve()
      })
      expect(tickFetchCount).toBe(1)

      await act(async () => {
        vi.advanceTimersByTime(2_100)
        await Promise.resolve()
        await Promise.resolve()
      })

      await act(async () => {
        await Promise.resolve()
      })

      expect(mockShowMessage).toHaveBeenCalledWith({ text: 'Graded 2', tone: 'info' })
      expect(tickFetchCount).toBe(2)
    } finally {
      vi.useRealTimers()
    }
  })

  it('disables batch actions while the mounted editor has unsaved grade changes', async () => {
    mockStudentSelectionState.selectedIds = new Set(['student-1'])
    mockStudentSelectionState.selectedCount = 1
    mockWorkPanelGradePersistenceState.hasPendingChanges = true
    const details = makeAssignmentDetails('assignment-1', 'Assignment One', 'student-1')
    details.students[0]!.doc = {
      ...details.students[0]!.doc,
      score_completion: 8,
      score_thinking: 7,
      score_workflow: 9,
      graded_at: '2026-04-10T13:00:00Z',
    }

    ;(global.fetch as ReturnType<typeof vi.fn>).mockImplementation((input: RequestInfo | URL) => {
      const url = String(input)
      if (url === '/api/teacher/assignments/assignment-1') {
        return Promise.resolve({ ok: true, json: async () => details })
      }
      return Promise.resolve({
        ok: false,
        json: async () => ({ error: `Unhandled fetch: ${url}` }),
      })
    })

    document.cookie = `${encodeURIComponent(`teacherAssignmentsSelection:${classroom.id}`)}=${encodeURIComponent('assignment-1')}; Path=/; SameSite=Lax`
    render(<TeacherClassroomView classroom={classroom} />)

    await waitFor(() => {
      expect(screen.getByTestId('teacher-work-panel')).toHaveTextContent('grading:assignment-1:student-1')
      expect(screen.getByRole('button', { name: 'Student actions for 1 selected' })).toBeDisabled()
    })
  })

  it('disables batch return when selected students have nothing returnable', async () => {
    mockStudentSelectionState.selectedIds = new Set(['student-1', 'student-2'])
    mockStudentSelectionState.selectedCount = 2

    ;(global.fetch as ReturnType<typeof vi.fn>).mockImplementation((input: RequestInfo | URL) => {
      const url = String(input)

      if (url === `/api/classrooms/${classroom.id}/class-days`) {
        return Promise.resolve({
          ok: true,
          json: async () => ({ class_days: [] }),
        })
      }

      if (url === '/api/teacher/assignments/assignment-1') {
        return Promise.resolve({
          ok: true,
          json: async () => ({
            assignment: makeAssignmentDetails('assignment-1', 'Assignment One', 'student-1').assignment,
            students: [
              {
                student_id: 'student-1',
                student_email: 'student-1@example.com',
                student_first_name: 'student-1',
                student_last_name: 'Student',
                status: 'submitted_on_time',
                student_updated_at: '2026-04-10T12:00:00Z',
                artifacts: [],
                doc: {
                  is_submitted: false,
                  submitted_at: '2026-04-09T12:00:00Z',
                  updated_at: '2026-04-09T12:00:00Z',
                  score_completion: 7,
                  score_thinking: 7,
                  score_workflow: 7,
                  graded_at: '2026-04-09T13:00:00Z',
                  returned_at: '2026-04-09T14:00:00Z',
                  teacher_cleared_at: '2026-04-09T14:00:00Z',
                  feedback_returned_at: '2026-04-09T14:00:00Z',
                },
              },
              {
                student_id: 'student-2',
                student_email: 'student-2@example.com',
                student_first_name: 'student-2',
                student_last_name: 'Student',
                status: 'submitted_on_time',
                student_updated_at: '2026-04-10T12:00:00Z',
                artifacts: [],
                doc: {
                  is_submitted: false,
                  submitted_at: null,
                  updated_at: '2026-04-10T12:00:00Z',
                  score_completion: 8,
                  score_thinking: null,
                  score_workflow: 9,
                  graded_at: null,
                  returned_at: null,
                  teacher_cleared_at: null,
                  feedback_returned_at: null,
                },
              },
            ],
          }),
        })
      }

      return Promise.resolve({
        ok: false,
        json: async () => ({ error: `Unhandled fetch: ${url}` }),
      })
    })

    document.cookie = `${encodeURIComponent(`teacherAssignmentsSelection:${classroom.id}`)}=${encodeURIComponent('assignment-1')}; Path=/; SameSite=Lax`

    render(<TeacherClassroomView classroom={classroom} />)

    await waitFor(() => {
      expect(screen.getByTestId('teacher-work-panel')).toHaveTextContent('grading:assignment-1:student-1')
    })

    const returnButton = await getSelectedStudentAction('Return')
    expect(returnButton).toBeDisabled()

    fireEvent.click(returnButton)
    expect(screen.queryByText(/Return work to 2 selected student/)).not.toBeInTheDocument()
  })

  it('keeps blocked students selected and clears returned, created, and already-returned students after a mixed batch return', async () => {
    mockStudentSelectionState.selectedIds = new Set(['student-1', 'student-2', 'student-3', 'student-4'])
    mockStudentSelectionState.selectedCount = 4

    ;(global.fetch as ReturnType<typeof vi.fn>).mockImplementation((input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input)

      if (url === `/api/classrooms/${classroom.id}/class-days`) {
        return Promise.resolve({
          ok: true,
          json: async () => ({ class_days: [] }),
        })
      }

      if (url === '/api/teacher/assignments/assignment-1') {
        return Promise.resolve({
          ok: true,
          json: async () => ({
            assignment: makeAssignmentDetails('assignment-1', 'Assignment One', 'student-1').assignment,
            students: [
              {
                student_id: 'student-1',
                student_email: 'student-1@example.com',
                student_first_name: 'student-1',
                student_last_name: 'Student',
                status: 'submitted_on_time',
                student_updated_at: '2026-04-10T12:00:00Z',
                artifacts: [],
                doc: {
                  submitted_at: '2026-04-10T12:00:00Z',
                  updated_at: '2026-04-10T12:00:00Z',
                  score_completion: 8,
                  score_thinking: 7,
                  score_workflow: 9,
                  graded_at: '2026-04-10T13:00:00Z',
                  returned_at: null,
                  feedback_returned_at: null,
                },
              },
              {
                student_id: 'student-2',
                student_email: 'student-2@example.com',
                student_first_name: 'student-2',
                student_last_name: 'Student',
                status: 'submitted_on_time',
                student_updated_at: '2026-04-10T12:00:00Z',
                artifacts: [],
                doc: {
                  submitted_at: '2026-04-10T12:00:00Z',
                  updated_at: '2026-04-10T12:00:00Z',
                  score_completion: 8,
                  score_thinking: null,
                  score_workflow: 9,
                  graded_at: null,
                  returned_at: null,
                  feedback_returned_at: null,
                },
              },
              {
                student_id: 'student-3',
                student_email: 'student-3@example.com',
                student_first_name: 'student-3',
                student_last_name: 'Student',
                status: 'not_started',
                student_updated_at: null,
                artifacts: [],
                doc: null,
              },
              {
                student_id: 'student-4',
                student_email: 'student-4@example.com',
                student_first_name: 'student-4',
                student_last_name: 'Student',
                status: 'returned',
                student_updated_at: '2026-04-09T12:00:00Z',
                artifacts: [],
                doc: {
                  is_submitted: false,
                  submitted_at: '2026-04-09T12:00:00Z',
                  updated_at: '2026-04-09T12:00:00Z',
                  score_completion: 7,
                  score_thinking: 7,
                  score_workflow: 7,
                  graded_at: '2026-04-09T13:00:00Z',
                  returned_at: '2026-04-09T14:00:00Z',
                  teacher_cleared_at: '2026-04-09T14:00:00Z',
                  feedback_returned_at: '2026-04-09T14:00:00Z',
                },
              },
            ],
          }),
        })
      }

      if (url === '/api/teacher/assignments/assignment-1/return') {
        expect(init?.method).toBe('POST')
        return Promise.resolve({
          ok: true,
          json: async () => ({
            returned_count: 2,
            cleared_count: 2,
            created_count: 1,
            returned_student_ids: ['student-1', 'student-3'],
            blocked_count: 1,
            blocked_student_ids: ['student-2'],
            already_returned_count: 1,
            already_returned_student_ids: ['student-4'],
            missing_count: 0,
            missing_student_ids: [],
          }),
        })
      }

      return Promise.resolve({
        ok: false,
        json: async () => ({ error: `Unhandled fetch: ${url}` }),
      })
    })

    document.cookie = `${encodeURIComponent(`teacherAssignmentsSelection:${classroom.id}`)}=${encodeURIComponent('assignment-1')}; Path=/; SameSite=Lax`

    render(<TeacherClassroomView classroom={classroom} />)

    await waitFor(() => {
      expect(screen.getByTestId('teacher-work-panel')).toHaveTextContent('grading:assignment-1:student-1')
    })

    fireEvent.click(await getSelectedStudentAction('Return'))

    expect(
      screen.getByText(/partial rubric drafts and must be completed or cleared before return/i),
    ).toBeInTheDocument()
    expect(screen.getByText(/create returned 0\/0\/0 documents/i)).toBeInTheDocument()
    expect(screen.getByText(/already returned and will be skipped/i)).toBeInTheDocument()

    const confirmReturnButton = screen.getAllByRole('button', { name: 'Return' }).at(-1)
    expect(confirmReturnButton).toBeDefined()
    fireEvent.click(confirmReturnButton!)

    await waitFor(() => {
      expect(mockShowMessage).toHaveBeenCalledWith({
        text: 'Returned 1 • Created 1 zero-grade return • Skipped 1 already returned • Blocked 1 partial-rubric draft',
        tone: 'info',
      })
    })
    expect(mockSetSelection).toHaveBeenCalledWith(['student-2'])
  })

  it('refreshes assignment list card counts after returning selected work', async () => {
    mockStudentSelectionState.selectedIds = new Set(['student-1'])
    mockStudentSelectionState.selectedCount = 1
    let assignmentSummaryLoadCount = 0

    mockFetchJSONWithCache.mockImplementation((key: string, fetcher: () => Promise<unknown>) => {
      if (key === `teacher-assignments:${classroom.id}`) {
        assignmentSummaryLoadCount += 1
        return Promise.resolve({
          assignments: [
            makeAssignmentSummary('assignment-1', 'Assignment One', {
              stats: {
                total_students: 31,
                submitted: assignmentSummaryLoadCount === 1 ? 1 : 0,
                late: 0,
              },
            }),
          ],
        })
      }
      if (key === `class-days:${classroom.id}`) {
        return Promise.resolve({ class_days: [] })
      }
      if (key === `teacher-materials:${classroom.id}`) {
        return Promise.resolve({ materials: [] })
      }
      if (key === `teacher-surveys:${classroom.id}`) {
        return Promise.resolve({ surveys: [] })
      }
      return fetcher()
    })

    ;(global.fetch as ReturnType<typeof vi.fn>).mockImplementation((input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input)

      if (url === '/api/teacher/assignments/assignment-1') {
        return Promise.resolve({
          ok: true,
          json: async () => ({
            assignment: makeAssignmentDetails('assignment-1', 'Assignment One', 'student-1').assignment,
            students: [
              {
                student_id: 'student-1',
                student_email: 'student-1@example.com',
                student_first_name: 'student-1',
                student_last_name: 'Student',
                status: 'resubmitted',
                student_updated_at: '2026-04-22T12:00:00Z',
                artifacts: [],
                doc: {
                  is_submitted: true,
                  submitted_at: '2026-04-22T12:00:00Z',
                  updated_at: '2026-04-22T12:00:00Z',
                  score_completion: 8,
                  score_thinking: 8,
                  score_workflow: 8,
                  graded_at: '2026-04-22T13:00:00Z',
                  returned_at: '2026-04-21T12:00:00Z',
                  teacher_cleared_at: '2026-04-21T12:00:00Z',
                  feedback_returned_at: '2026-04-21T12:00:00Z',
                },
              },
            ],
          }),
        })
      }

      if (url === '/api/teacher/assignments/assignment-1/return') {
        expect(init?.method).toBe('POST')
        return Promise.resolve({
          ok: true,
          json: async () => ({
            returned_count: 1,
            cleared_count: 1,
            created_count: 0,
            returned_student_ids: ['student-1'],
            blocked_count: 0,
            blocked_student_ids: [],
            already_returned_count: 0,
            already_returned_student_ids: [],
            missing_count: 0,
            missing_student_ids: [],
          }),
        })
      }

      return Promise.resolve({
        ok: false,
        json: async () => ({ error: `Unhandled fetch: ${url}` }),
      })
    })

    render(<TeacherClassroomView classroom={classroom} />)

    expect(await screen.findByRole('button', { name: 'Assignment One' })).toBeInTheDocument()
    expect(screen.getByTestId('assignment-count-assignment-1')).toHaveTextContent('1/31')

    fireEvent.click(screen.getByRole('button', { name: 'Assignment One' }))
    await waitFor(() => {
      expect(screen.getByTestId('teacher-work-panel')).toHaveTextContent('overview:assignment-1:student-1')
    })

    fireEvent.click(await getSelectedStudentAction('Return'))
    const confirmReturnButton = screen.getAllByRole('button', { name: 'Return' }).at(-1)
    expect(confirmReturnButton).toBeDefined()
    fireEvent.click(confirmReturnButton!)

    await waitFor(() => {
      expect(mockInvalidateCachedJSON).toHaveBeenCalledWith(`teacher-assignments:${classroom.id}`)
    })
    await waitFor(() => {
      expect(screen.getByTestId('teacher-work-panel')).toHaveAttribute('data-refresh-key', '1')
    })
    act(() => {
      window.dispatchEvent(
        new CustomEvent(TEACHER_ASSIGNMENTS_SELECTION_EVENT, {
          detail: { classroomId: classroom.id, value: 'summary' },
        }),
      )
    })

    await waitFor(() => {
      expect(screen.getByTestId('assignment-count-assignment-1')).toHaveTextContent('0/31')
    })
    expect(assignmentSummaryLoadCount).toBeGreaterThan(1)
    expect((global.fetch as ReturnType<typeof vi.fn>).mock.calls.filter(([input]) => String(input) === '/api/teacher/assignments/assignment-1')).toHaveLength(2)
  })
  it('keeps assignment cleanup pending visible and retries its authoritative saved operation ID',async()=>{
    const operationId = '80000000-0000-4000-8000-000000000001'
    const bodies: Array<{operationId:string}> = []
    const fetchMock = global.fetch as ReturnType<typeof vi.fn>
    fetchMock.mockImplementation(async(input:RequestInfo | URL,init?:RequestInit)=>{
      const url = String(input)
      if (url === `/api/classrooms/${classroom.id}/class-days`) return {ok:true,json:async()=>({class_days:[]})}
      if (url === '/api/teacher/assignments/assignment-1' && init?.method === 'DELETE') {
        bodies.push(JSON.parse(String(init.body)))
        return bodies.length < 3 ? {ok:false,status:409,json:async()=>({errorCode:'repolight_cleanup_pending',operationId})} : {ok:true,status:200,json:async()=>({success:true})}
      }
      if (url === '/api/teacher/assignments/assignment-1') return {ok:true,json:async()=>makeAssignmentDetails('assignment-1','Assignment One','student-1')}
      return {ok:false,json:async()=>({error:`Unhandled fetch: ${url}`})}
    })
    document.cookie = `${encodeURIComponent(`teacherAssignmentsSelection:${classroom.id}`)}=${encodeURIComponent('assignment-1')}; Path=/; SameSite=Lax`
    render(<TeacherClassroomView classroom={classroom} />)
    await waitFor(()=>expect(screen.getByTestId('teacher-work-panel')).toHaveTextContent('assignment-1'))
    fireEvent.click(getAssignmentUtilityAction('Delete Assignment'))
    fireEvent.click(screen.getByRole('button',{name:'Delete'}))
    await screen.findByRole('button',{name:'Retry deletion'})
    expect(screen.getByRole('dialog')).toHaveTextContent('The assignment has not been deleted.')
    expect(bodies).toHaveLength(1)
    expect(bodies[0].operationId).toMatch(/^[0-9a-f-]{36}$/)
    fireEvent.click(screen.getByRole('button',{name:'Retry deletion'}))
    await waitFor(()=>expect(bodies).toHaveLength(2))
    expect(bodies[1].operationId).toBe(operationId)
    expect(screen.getByRole('dialog')).toHaveTextContent('Repository-report cleanup is pending.')
    fireEvent.click(screen.getByRole('button',{name:'Cancel'}))
    fireEvent.click(getAssignmentUtilityAction('Delete Assignment'))
    fireEvent.click(screen.getByRole('button',{name:'Retry deletion'}))
    await waitFor(()=>expect(bodies).toHaveLength(3))
    expect(bodies[2].operationId).toBe(operationId)
    await waitFor(()=>expect(screen.queryByRole('dialog')).not.toBeInTheDocument())
  })

})
