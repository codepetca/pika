'use client'

import { AssessmentTitle } from '@/components/gradebook/AssessmentTitle'
import { useTestGradingBatchController } from '@/hooks/useTestGradingBatchController'

import gradingTableStyles from './test-grading-table.module.css'

import { useStudentTableGridlines } from '@/hooks/useStudentTableGridlines'
import { usePersistentBoolean } from '@/hooks/usePersistentBoolean'

import { startAiGradingRunPolling } from '@/lib/ai-grading-run-poll'

import { Plus } from 'lucide-react'

import { useCallback, useEffect, useMemo, useRef, useState, type PointerEvent as ReactPointerEvent, type ReactNode } from 'react'
import {
  DndContext,
  closestCenter,
  KeyboardSensor,
  PointerSensor,
  useSensor,
  useSensors,
  type DragEndEvent,
} from '@dnd-kit/core'
import {
  arrayMove,
  SortableContext,
  sortableKeyboardCoordinates,
  verticalListSortingStrategy,
} from '@dnd-kit/sortable'
import { ArrowDownUp, ChevronDown, ClockAlert, Code, EllipsisVertical, Lock, LogOut, Pencil, Printer, Reply, ScanLine, RotateCcw, Sparkles, Trash2, Unlock, X } from 'lucide-react'
import { Spinner } from '@/components/Spinner'
import { TeacherTestCard } from '@/components/TeacherTestCard'
import { BlueprintDraftButton } from './BlueprintDraftButton'
import { ClassroomBlueprintDraftDialog } from '@/components/ClassroomBlueprintDraftDialog'
import {
  AssessmentStatusIndicator,
  getTestGradingWorkStatusDisplay,
} from '@/components/AssessmentStatusIndicator'
import { AssessmentStatusIcon, type AssessmentStatusIconState } from '@/components/AssessmentStatusIcon'
import { TestStudentGradingPanel } from '@/components/TestStudentGradingPanel'
import { TeacherTestAuthoringDialog } from '@/components/test-workspace/TeacherTestAuthoringDialog'
import { PrintTestDialog } from '@/components/test-workspace/PrintTestDialog'
import { PaperBookletReview } from '@/components/test-workspace/PaperBookletReview'
import { usePaperGradingDrafts } from '@/components/test-workspace/usePaperGradingDrafts'
import { PaperReviewSetting } from '@/components/test-workspace/PaperReviewSetting'
import { PaperScanDialog } from '@/components/test-workspace/PaperScanDialog'
import {
  TeacherWorkSurfaceActionCluster,
  TeacherWorkSurfaceIconButton,
  TeacherWorkSurfaceIconMenuButton,
  TeacherWorkSurfaceMenuButton,
  type TeacherWorkSurfaceActionItem,
} from '@/components/teacher-work-surface/TeacherWorkSurfaceActionCluster'
import { TeacherWorkSurfaceContextBar } from '@/components/teacher-work-surface/TeacherWorkSurfaceContextBar'
import { TeacherWorkSurfaceTableFrame } from '@/components/teacher-work-surface/TeacherWorkSurfaceTableFrame'
import { TeacherWorkItemList } from '@/components/teacher-work-surface/TeacherWorkItemList'
import { TeacherWorkSurfaceShell } from '@/components/teacher-work-surface/TeacherWorkSurfaceShell'
import { TeacherWorkspaceSplit } from '@/components/teacher-work-surface/TeacherWorkspaceSplit'
import {
  TEACHER_TESTS_UPDATED_EVENT,
  TEACHER_TEST_GRADING_ROW_UPDATED_EVENT,
  type TeacherTestGradingRowUpdatedEventDetail,
} from '@/lib/events'
import { invalidateGradebookForClassroom } from '@/lib/gradebook-cache'
import { getTestExitCount } from '@/lib/tests'
import { compareTestGradingStatusGroups, getTestGradingStatusGroup, type TestGradingStatusGroup, type TestGradingStatusSort } from '@/lib/test-grading-status-sort'
import { testCodes, assessmentLabel } from '@/lib/assignment-labels'
import { getDisplayAssessmentTitle, isGeneratedAssessmentTitle } from '@/lib/assessment-titles'
import { fetchJSONWithCache, invalidateCachedJSON } from '@/lib/request-cache'
import { createTestResultsReader } from '@/lib/test-results-reader'
import { validateTestQuestionCreate } from '@/lib/test-questions'
import {
  readTeacherTestResultsFromPayload,
  readTestFromPayload,
  type TeacherTestGradingQuestionSummary as TestGradingQuestionSummary,
  type TeacherTestGradingStudentRow as TestGradingStudentRow,
  type TeacherTestResultsPayload,
} from '@/lib/test-api-contract'
import { applyTestSummaryPatchToTest } from '@/lib/test-summary-patch'
import { applyDirection, compareByNameFields, toggleSort } from '@/lib/table-sort'
import { useTableSelection } from '@/hooks/useTableSelection'
import { useTableColumnWidths } from '@/hooks/useTableColumnWidths'
import { useScrollPositionMemory } from '@/hooks/useScrollPositionMemory'
import { TestPublicationControl } from '@/components/test-workspace/TestPublicationControl'
import { useTorontoToday } from '@/hooks/use-toronto-today'
import { useTeacherTestList } from '@/hooks/useTeacherTestList'
import {
  useTestWorkspaceNavigation,
  type TestWorkspaceState as WorkspaceState,
  type TestWorkspaceTab as WorkspaceTab,
  type UpdateSearchParamsFn,
} from '@/hooks/useTestWorkspaceNavigation'
import {
  Button,
  ConfirmDialog,
  ColumnResizeHandle,
  DataTable,
  DataTableBody,
  DataTableCell,
  DataTableHead,
  DataTableHeaderCell,
  DataTableRow,
  DialogPanel,
  EmptyState,
  KeyboardNavigableTable,
  PageState,
  RefreshingIndicator,
  Select,
  SortableHeaderCell,
  TableSelectionCell,
  TableSelectionHeaderCell,
  Tooltip,
  cn,
  useAppMessage,
  useOverlayMessage,
} from '@/ui'
import type {
  AssessmentEditorSummaryUpdate,
  AssessmentWorkspaceSummaryPatch,
  Classroom,
  TestAssessment,
  TestAssessmentWithStats,
  TestAiGradingRunSummary,
} from '@/types'

const getTestGradingStudentRowId = (studentId: string) => `test-grading-student-row-${studentId}`

interface Props {
  classroom: Classroom
  testExperienceMode?: 'existing' | 'shared'
  summaryCacheKey?: string
  testsTabClickToken?: number
  selectedTestId?: string | null
  selectedTestMode?: WorkspaceTab | null
  selectedTestStudentId?: string | null
  updateSearchParams?: UpdateSearchParamsFn
  onSelectTest?: (test: TestAssessmentWithStats | null) => void
  onTestGradingDataRefresh?: () => void
  onTestGradingContextChange?: (context: {
    mode: 'authoring' | 'grading'
    testId: string | null
    studentId: string | null
    studentName: string | null
  }) => void
  onRequestTestPreview?: (preview: { testId: string; title: string; gradebookCode?: string }) => void
  onRequestDelete?: () => void
}

type TestGradingSortColumn =
  | 'first_name'
  | 'last_name'
  | 'status'
  | 'access'
  | 'score'
  | 'last_activity'
  | 'exits'
  | 'away'
type TestGradingResizableColumn = 'first' | 'last' | 'status' | 'access' | 'score' | 'last_activity'
const TEST_GRADING_COLUMN_LIMITS = {
  first: { defaultWidth: 96, min: 72, max: 180 },
  last: { defaultWidth: 120, min: 80, max: 220 },
  status: { defaultWidth: 88, min: 72, max: 160 },
  access: { defaultWidth: 72, min: 56, max: 112 },
  score: { defaultWidth: 80, min: 64, max: 120 },
  last_activity: { defaultWidth: 104, min: 80, max: 160 },
} satisfies Record<TestGradingResizableColumn, { defaultWidth: number; min: number; max: number }>

const TEST_GRADING_SORTABLE_STATUSES: TestGradingStatusSort[] = ['submitted', 'returned']

const TEST_GRADING_STATUS_CHIP_META: Record<TestGradingStatusSort, { label: string; iconState: AssessmentStatusIconState }> = {
  submitted: { label: 'Submitted', iconState: 'submitted' },
  returned: { label: 'Returned', iconState: 'returned' },
}

const TEST_GRADING_STATUS_CHIP_CLASSES: Record<TestGradingStatusSort, string> = {
  submitted: 'bg-success-bg text-success',
  returned: 'bg-info-bg text-primary',
}

const GRADING_POLL_INTERVAL_MS = 15_000

function getTestGradingExitCount(student: TestGradingStudentRow): number {
  return getTestExitCount(student.focus_summary)
}

function TestGradingStatusSortChip({
  status,
  count,
  active,
  nextStatus,
  onClick,
}: {
  status: TestGradingStatusSort
  count: number
  active: boolean
  nextStatus: TestGradingStatusSort
  onClick: () => void
}) {
  const { label, iconState } = TEST_GRADING_STATUS_CHIP_META[status]
  const studentLabel = count === 1 ? 'student' : 'students'
  const nextLabel = TEST_GRADING_STATUS_CHIP_META[nextStatus].label

  return (
    <Tooltip content={`${label}: ${count} ${studentLabel}. Click to sort ${nextLabel.toLowerCase()} first.`}>
      <Button
        type="button"
        variant="ghost"
        size="xs"
        className="rounded-badge px-0 py-0"
        aria-label={`Status: ${label}, ${count} ${studentLabel}. Sort ${nextLabel} first`}
        aria-pressed={active}
        onClick={onClick}
      >
        <span
          aria-hidden="true"
          className={cn(
            'inline-flex h-6 min-w-9 items-center justify-center gap-1 rounded-badge px-1.5 text-sm font-semibold',
            TEST_GRADING_STATUS_CHIP_CLASSES[status],
            active && 'ring-foundation ring-focus ring-offset-2 ring-offset-surface',
          )}
        >
          <AssessmentStatusIcon state={iconState} className="!h-3.5 !w-3.5" />
          {count}
        </span>
      </Button>
    </Tooltip>
  )
}

function TestStudentAccessToggle({
  isOpen,
  disabled,
  ariaLabel,
  tooltip,
  onToggle,
}: {
  isOpen: boolean
  disabled: boolean
  ariaLabel: string
  tooltip: string
  onToggle: () => void
}) {
  const AccessIcon = isOpen ? Unlock : Lock

  return (
    <Tooltip content={tooltip}>
      <span className="inline-flex">
        <Button
          type="button"
          role="switch"
          aria-checked={isOpen}
          aria-label={ariaLabel}
          variant="ghost"
          size="xs"
          disabled={disabled}
          onClick={(event) => {
            event.stopPropagation()
            onToggle()
          }}
          className="gap-1 px-1"
        >
          <span
            className={cn(
              'inline-flex h-5 w-9 items-center rounded-badge transition-colors',
              isOpen ? 'justify-end bg-success-solid' : 'justify-start bg-danger-solid',
            )}
            aria-hidden="true"
          >
            <span className="mx-0.5 h-4 w-4 rounded-badge bg-surface shadow-sm" />
          </span>
          <AccessIcon
            className={cn('h-4 w-4', isOpen ? 'text-success' : 'text-danger')}
            aria-hidden="true"
          />
        </Button>
      </span>
    </Tooltip>
  )
}

function TestWorkspacePaneFrame({ children }: { children: ReactNode }) {
  return (
    <div className="flex h-full min-h-0 flex-col">
      <div className="flex min-h-0 flex-1 overflow-hidden">
        {children}
      </div>
    </div>
  )
}

function splitDisplayName(name: string | null): { firstName: string | null; lastName: string | null } {
  const trimmed = (name || '').trim()
  if (!trimmed) return { firstName: null, lastName: null }

  const parts = trimmed.split(/\s+/)
  if (parts.length === 1) return { firstName: parts[0], lastName: null }

  return {
    firstName: parts[0],
    lastName: parts.slice(1).join(' '),
  }
}

function getSortableNameParts(student: TestGradingStudentRow): { firstName: string | null; lastName: string | null } {
  const firstName = (student.first_name || '').trim()
  const lastName = (student.last_name || '').trim()
  if (firstName || lastName) {
    return {
      firstName: firstName || null,
      lastName: lastName || null,
    }
  }

  return splitDisplayName(student.name)
}

function getEffectiveTestAccess(
  student: Pick<TestGradingStudentRow, 'effective_access'>,
  testStatus: TestAssessment['status'] | null | undefined,
): 'open' | 'closed' {
  return student.effective_access || (testStatus === 'active' ? 'open' : 'closed')
}

function formatTorontoTime(iso: string | null): { value: string; isPm: boolean } {
  if (!iso) return { value: '—', isPm: false }

  const formatter = new Intl.DateTimeFormat('en-US', {
    timeZone: 'America/Toronto',
    hour: 'numeric',
    minute: '2-digit',
    hour12: true,
  })
  const parts = formatter.formatToParts(new Date(iso))
  const hour = parts.find((part) => part.type === 'hour')?.value ?? ''
  const minute = parts.find((part) => part.type === 'minute')?.value ?? ''
  const dayPeriod = (parts.find((part) => part.type === 'dayPeriod')?.value ?? '').toLowerCase()
  return {
    value: `${hour}:${minute}`,
    isPm: dayPeriod === 'pm',
  }
}

function formatPoints(value: number): string {
  return Number.isInteger(value) ? String(value) : value.toFixed(2)
}

function isTestAiGradingRunActive(run: TestAiGradingRunSummary | null): boolean {
  return !!run && (run.status === 'queued' || run.status === 'running')
}

function formatTestAiGradingRunMessage(run: TestAiGradingRunSummary): {
  info: string
  error: string
} {
  const summaryParts: string[] = []

  if (run.completed_count > 0) {
    const answers = `${run.completed_count} answer${run.completed_count === 1 ? '' : 's'}`
    const students = run.completed_student_count == null
      ? ''
      : ` across ${run.completed_student_count} student${run.completed_student_count === 1 ? '' : 's'}`
    summaryParts.push(`Graded ${answers}${students}`)
  }
  if (run.skipped_unanswered_count > 0) {
    summaryParts.push(`${run.skipped_unanswered_count} answer${run.skipped_unanswered_count === 1 ? '' : 's'} unanswered`)
  }
  if (run.skipped_already_graded_count > 0) {
    summaryParts.push(`${run.skipped_already_graded_count} answer${run.skipped_already_graded_count === 1 ? '' : 's'} already graded`)
  }
  if (run.failed_count > 0) {
    summaryParts.push(`${run.failed_count} answer${run.failed_count === 1 ? '' : 's'} failed`)
  }

  if ((run.skipped_student_count ?? 0) > 0) {
    summaryParts.push(`${run.skipped_student_count} student${run.skipped_student_count === 1 ? '' : 's'} skipped`)
  }

  const summary = summaryParts.length > 0
    ? summaryParts.join(' • ')
    : 'No grading changes were needed'
  const errorDetails = run.error_samples
    .slice(0, 3)
    .map((sample) => sample.message)
    .join('\n')

  if (run.status === 'completed_with_errors' || run.status === 'failed') {
    return {
      info: '',
      error: errorDetails ? `${summary}\n${errorDetails}` : summary,
    }
  }

  return {
    info: summary,
    error: '',
  }
}

function withDefaultTestStats(test: TestAssessment): TestAssessmentWithStats {
  return {
    ...test,
    assessment_type: 'test',
    documents: test.documents,
    stats: {
      total_students: 0,
      responded: 0,
      submitted: 0,
      open_access: 0,
      closed_access: 0,
      questions_count: 0,
      ...((test as Partial<TestAssessmentWithStats>).stats ?? {}),
    },
  }
}

function readUnpublishAcknowledgement(
  payload: unknown,
  testId: string,
  classroomId: string,
): { test: TestAssessment; draftVersion: number } | null {
  if (!payload || typeof payload !== 'object') return null
  const record = payload as Record<string, unknown>
  const test = record.test
  if (!test || typeof test !== 'object') return null
  const saved = test as Record<string, unknown>
  if (
    saved.id !== testId ||
    saved.classroom_id !== classroomId ||
    saved.assessment_type !== 'test' ||
    saved.status !== 'draft' ||
    typeof saved.title !== 'string' ||
    typeof saved.show_results !== 'boolean' ||
    typeof record.draft_version !== 'number' ||
    !Number.isSafeInteger(record.draft_version) ||
    record.draft_version < 1
  ) return null
  return { test: saved as unknown as TestAssessment, draftVersion: record.draft_version }
}

export function TeacherTestsTab({
  classroom,
  testExperienceMode = 'existing',
  summaryCacheKey,
  testsTabClickToken = 0,
  selectedTestId: selectedTestIdProp,
  selectedTestMode,
  selectedTestStudentId,
  updateSearchParams,
  onSelectTest,
  onTestGradingDataRefresh,
  onTestGradingContextChange,
  onRequestTestPreview,
  onRequestDelete,
}: Props) {
  const apiBasePath = '/api/teacher/tests'
  const resultsReadScope = useMemo(() => ({ classroomId: classroom.id, mode: testExperienceMode,
    reader: createTestResultsReader() }), [classroom.id, testExperienceMode])
  const resultsReader = resultsReadScope.reader
  const currentResultsReaderRef = useRef(resultsReader)
  currentResultsReaderRef.current = resultsReader
  const isReadOnly = !!classroom.archived_at
  const previousTestsTabClickTokenRef = useRef(testsTabClickToken)
  const previousSelectedTestModeRef = useRef<WorkspaceTab | null | undefined>(selectedTestMode)
  const gradingSelectionRef = useRef<{
    workspaceState: WorkspaceState
    selectedWorkspaceTab: WorkspaceTab
    selectedTestId: string | null
  }>({
    workspaceState: 'list',
    selectedWorkspaceTab: 'grading',
    selectedTestId: null,
  })
  const latestGradingRequestIdRef = useRef(0)
  const gradingExitCountsRef = useRef<{ testId: string | null; counts: Map<string, number> }>({
    testId: null,
    counts: new Map(),
  })
  const latestCreateTestRequestIdRef = useRef(0)
  const latestUnpublishRequestIdRef = useRef(0)
  const unpublishMountedRef = useRef(true)
  const currentClassroomIdRef = useRef(classroom.id)
  const currentTestExperienceModeRef = useRef(testExperienceMode)
  currentTestExperienceModeRef.current = testExperienceMode
  const publicationRequestIdRef = useRef(0)
  const publicationSelectionRef = useRef<string | null>(null)
  const reorderRequestIdRef = useRef(0)
  const reorderPendingRef = useRef(false)
  const testsRegionRef = useRef<HTMLDivElement>(null)
  const previousClassroomIdRef = useRef(classroom.id)
  const handledCompletedRunKeysRef = useRef<Set<string>>(new Set())

  const { showMessage } = useAppMessage()
  const { showGridlines, gridlinesAction } = useStudentTableGridlines()
  const [testEditMode, setTestEditMode] = useState(false)
  const today = useTorontoToday()
  const [reverseTestOrder, setReverseTestOrder] = usePersistentBoolean('teacher-tests:reverse-order:v1', true)
  const testDragActiveRef = useRef(false)
  const [isReorderingTests, setIsReorderingTests] = useState(false)
  const [selectedTestDraftSummary, setSelectedTestDraftSummary] = useState<AssessmentEditorSummaryUpdate | null>(null)
  const [hasPendingMarkdownImport, setHasPendingMarkdownImport] = useState(false)
  const [testEditorInitialView, setTestEditorInitialView] = useState<'edit' | 'markdown'>('edit')
  const [showMarkdownTestPicker, setShowMarkdownTestPicker] = useState(false)
  const [isCreatingTest, setIsCreatingTest] = useState(false)
  const [isBlueprintDraftOpen, setIsBlueprintDraftOpen] = useState(false)
  const [showEditModal, setShowEditModal] = useState(false)
  const [newlyCreatedTestId, setNewlyCreatedTestId] = useState<string | null>(null)
  const [pendingDeleteTest, setPendingDeleteTest] = useState<TestAssessmentWithStats | null>(null)
  const [isDeletingTest, setIsDeletingTest] = useState(false)

  const [gradingStudents, setGradingStudents] = useState<TestGradingStudentRow[]>([])
  const [unreviewedExitCounts, setUnreviewedExitCounts] = useState<Record<string, number>>({})
  const [exitAlertStudentId, setExitAlertStudentId] = useState<string | null>(null)
  const [gradingQuestions, setGradingQuestions] = useState<TestGradingQuestionSummary[]>([])
  const [gradingServerTestStatus, setGradingServerTestStatus] = useState<TestAssessment['status'] | null>(null)
  const [gradingServerTestId, setGradingServerTestId] = useState<string | null>(null)
  const [unavailableTestAiPollKey, setUnavailableTestAiPollKey] = useState<string | null>(null)
  const [testAiGradingRun, setTestAiGradingRun] = useState<TestAiGradingRunSummary | null>(null)
  const [gradingLoading, setGradingLoading] = useState(false)
  const [gradingRefreshing, setGradingRefreshing] = useState(false)
  const [gradingError, setGradingError] = useState('')
  const [gradingSortState, setGradingSortState] = useState<{
    column: TestGradingSortColumn
    direction: 'asc' | 'desc'
    status: TestGradingStatusSort
  }>({ column: 'status', direction: 'asc', status: 'submitted' })
  const [gradingInspectorWidth, setGradingInspectorWidth] = useState(50)
  const [testGradingPanelRefreshToken, setTestGradingPanelRefreshToken] = useState(0)
  const [testGradingSaveState, setTestGradingSaveState] = useState<{
    canSave: boolean
    isSaving: boolean
    status: 'idle' | 'unsaved' | 'saving' | 'saved'
    scopeKey: string | null
  }>({
    canSave: false,
    isSaving: false,
    status: 'idle',
    scopeKey: null,
  })

  const {
    selectedTestId,
    selectedWorkspaceTab,
    selectedStudentId,
    workspaceState,
    setSelectedStudentId,
    navigateTestWorkspace,
    clearTestWorkspace,
  } = useTestWorkspaceNavigation({
    selectedTestId: selectedTestIdProp,
    selectedTestMode,
    selectedTestStudentId,
    updateSearchParams,
  })
  publicationSelectionRef.current = selectedTestId
  const activeTestGradingSaveScopeKey =
    selectedTestId && selectedWorkspaceTab === 'grading' && selectedStudentId
      ? `${classroom.id}:${selectedTestId}:${selectedStudentId}`
      : null
  const handleTestGradingSaveStateChange = useCallback((state: {
    canSave: boolean
    isSaving: boolean
    status: 'idle' | 'unsaved' | 'saving' | 'saved'
    testId: string
    studentId: string | null
  }) => {
    const scopeKey = state.studentId
      ? `${classroom.id}:${state.testId}:${state.studentId}`
      : null
    setTestGradingSaveState({
      canSave: state.canSave,
      isSaving: state.isSaving,
      status: state.status,
      scopeKey,
    })
  }, [classroom.id])
  currentClassroomIdRef.current = classroom.id
  const {
    tests,
    setTests,
    visibleTests,
    loading,
    error: testsLoadError,
    hasLoadedSnapshot: hasTestsSnapshot,
    isSnapshotReady,
    loadTests,
    retryTests,
    summaryTests,
  } = useTeacherTestList({
    classroomId: classroom.id,
    selectedTestId,
    selectedTestDraftSummary,
    apiBasePath,
    progressive: testExperienceMode === 'existing',
    summaryCacheKey,
  })
  const handleRetryTests = useCallback(() => {
    testsRegionRef.current?.focus()
    void retryTests()
  }, [retryTests])
  const [gradingInfo, setGradingInfo] = useState('')
  const [isBatchReturning, setIsBatchReturning] = useState(false)
  const [isBatchUnsubmitting, setIsBatchUnsubmitting] = useState(false)
  const [isBatchUpdatingAccess, setIsBatchUpdatingAccess] = useState(false)
  const [showReturnConfirm, setShowReturnConfirm] = useState(false)
  const [unsubmitError, setUnsubmitError] = useState('')
  const [showUnsubmitConfirm, setShowUnsubmitConfirm] = useState(false)
  const [pendingUnsubmitStudent, setPendingUnsubmitStudent] = useState<TestGradingStudentRow | null>(null)
  const [showCloseAccessConfirm, setShowCloseAccessConfirm] = useState(false)
  const [pendingOpenAccessStudentIds, setPendingOpenAccessStudentIds] = useState<string[] | null>(null)
  const [pendingCloseAccessStudentIds, setPendingCloseAccessStudentIds] = useState<string[] | null>(null)
  const [showBatchGradeModal, setShowBatchGradeModal] = useState(false)
  const [pendingDeleteStudentAttemptIds, setPendingDeleteStudentAttemptIds] = useState<string[] | null>(null)
  const [isDeletingStudentAttempt, setIsDeletingStudentAttempt] = useState(false)

  const [printTest, setPrintTest] = useState<{ id: string; title: string } | null>(null)
  const [scanTest, setScanTest] = useState<{ id: string; title: string } | null>(null)
  useEffect(() => { setPrintTest(null); setScanTest(null) }, [classroom.id, selectedTestId])
  const [statusActionError, setStatusActionError] = useState('')

  useEffect(() => {
    const previousMode = previousSelectedTestModeRef.current
    previousSelectedTestModeRef.current = selectedTestMode

    if (selectedTestMode !== undefined && previousMode === 'authoring' && selectedTestMode !== 'authoring') {
      setShowEditModal(false)
      setHasPendingMarkdownImport(false)
    }
  }, [selectedTestMode])
  const [statusUpdating, setStatusUpdating] = useState(false)
  const [checkingPublication, setCheckingPublication] = useState(false)
  const [showPublishConfirm, setShowPublishConfirm] = useState(false)
  const [showUnpublishConfirm, setShowUnpublishConfirm] = useState(false)
  const [isUnpublishing, setIsUnpublishing] = useState(false)
  const [unpublishError, setUnpublishError] = useState('')
  const [publicationDraftVersion, setPublicationDraftVersion] = useState<number | null>(null)

  useEffect(() => {
    unpublishMountedRef.current = true
    return () => { unpublishMountedRef.current = false; latestUnpublishRequestIdRef.current += 1; publicationRequestIdRef.current += 1; reorderRequestIdRef.current += 1 }
  }, [])

  useEffect(() => {
    publicationRequestIdRef.current += 1
    setStatusUpdating(false)
    setCheckingPublication(false)
    setPublicationDraftVersion(null)
    setShowPublishConfirm(false)
    setStatusActionError('')
  }, [classroom.id, selectedTestId, testExperienceMode])

  useEffect(() => {
    reorderRequestIdRef.current += 1
    reorderPendingRef.current = false
    setIsReorderingTests(false)
  }, [classroom.id, testExperienceMode])

  const testSortSensors = useSensors(
    useSensor(PointerSensor, {
      activationConstraint: {
        distance: 3,
      },
    }),
    useSensor(KeyboardSensor, {
      coordinateGetter: sortableKeyboardCoordinates,
    })
  )

  const codes = useMemo(
    () => testCodes(hasTestsSnapshot ? visibleTests : summaryTests ?? []),
    [hasTestsSnapshot, visibleTests, summaryTests],
  )
  const displayedTests = useMemo(
    () => reverseTestOrder ? visibleTests : [...visibleTests].reverse(),
    [reverseTestOrder, visibleTests]
  )
  const displayedSummaryTests = useMemo(
    () => reverseTestOrder || !summaryTests ? summaryTests : [...summaryTests].reverse(),
    [reverseTestOrder, summaryTests]
  )
  const selectedTest = useMemo(
    () => visibleTests.find((test) => test.id === selectedTestId) ?? null,
    [selectedTestId, visibleTests]
  )
  const activeTestAiRun = useMemo(() => {
    if (!selectedTestId || !testAiGradingRun) return null
    return testAiGradingRun.test_id === selectedTestId ? testAiGradingRun : null
  }, [selectedTestId, testAiGradingRun])
  const activeTestAiRunId = activeTestAiRun?.id ?? null
  const hasActiveTestAiRun = isTestAiGradingRunActive(activeTestAiRun)
  const selectedTestWorkspace = useMemo(() => {
    if (!selectedTest) return null
    if (!selectedTestDraftSummary) return selectedTest

    return {
      ...selectedTest,
      title: selectedTestDraftSummary.title,
      show_results: selectedTestDraftSummary.show_results,
      stats: {
        ...selectedTest.stats,
        questions_count: selectedTestDraftSummary.questions_count,
      },
    }
  }, [selectedTest, selectedTestDraftSummary])
  const isDraftSelectedTest = selectedTestWorkspace?.status === 'draft'
  const paper = usePaperGradingDrafts(
    !isReadOnly && !isDraftSelectedTest && selectedWorkspaceTab === 'grading' ? selectedTest?.id ?? null : null,
    gradingStudents, testGradingPanelRefreshToken,
  )
  const [discardForScan, setDiscardForScan] = useState<string | null>(null)
  function openScans() {
    if (!selectedTest || isReadOnly) return
    if (paper.hasEdits()) setDiscardForScan(selectedTest.id)
    else setScanTest({ id: selectedTest.id, title: selectedTest.title })
  }
  const paperDraft = selectedStudentId ? paper.drafts.get(selectedStudentId) : undefined
  const draftSelectionTooltip = 'Publish the test first to select students.'
  const draftStudentActionsTooltip = 'Publish the test first to use student actions.'

  const sortedGradingStudents = useMemo(
    () =>
      [...gradingStudents].sort((a, b) => {
        const { column, direction, status } = gradingSortState
        const aNameParts = getSortableNameParts(a)
        const bNameParts = getSortableNameParts(b)
        if (column === 'first_name' || column === 'last_name') {
          return compareByNameFields(
            {
              firstName: aNameParts.firstName,
              lastName: aNameParts.lastName,
              id: a.email || a.student_id,
            },
            {
              firstName: bNameParts.firstName,
              lastName: bNameParts.lastName,
              id: b.email || b.student_id,
            },
            column,
            direction,
          )
        }
        if (column === 'status') {
          const statusGroupRank = compareTestGradingStatusGroups(a.status, b.status, status)
          if (statusGroupRank !== 0) return statusGroupRank
          return compareByNameFields(
            {
              firstName: aNameParts.firstName,
              lastName: aNameParts.lastName,
              id: a.email || a.student_id,
            },
            {
              firstName: bNameParts.firstName,
              lastName: bNameParts.lastName,
              id: b.email || b.student_id,
            },
            'last_name',
            'asc',
          )
        }
        if (column === 'access') {
          const aAccess = getEffectiveTestAccess(a, selectedTestWorkspace?.status)
          const bAccess = getEffectiveTestAccess(b, selectedTestWorkspace?.status)
          return applyDirection(aAccess.localeCompare(bAccess), direction)
        }
        if (column === 'score') {
          const aScore = a.points_possible > 0 ? a.points_earned / a.points_possible : -1
          const bScore = b.points_possible > 0 ? b.points_earned / b.points_possible : -1
          return applyDirection(aScore - bScore, direction)
        }
        if (column === 'last_activity') {
          const aActivity = a.last_activity_at ? new Date(a.last_activity_at).getTime() : 0
          const bActivity = b.last_activity_at ? new Date(b.last_activity_at).getTime() : 0
          return applyDirection(aActivity - bActivity, direction)
        }
        if (column === 'exits') {
          return applyDirection(getTestGradingExitCount(a) - getTestGradingExitCount(b), direction)
        }
        const aAway = a.focus_summary?.away_total_seconds ?? 0
        const bAway = b.focus_summary?.away_total_seconds ?? 0
        return applyDirection(aAway - bAway, direction)
      }),
    [gradingSortState, gradingStudents, selectedTestWorkspace?.status]
  )

  const gradingRowIds = useMemo(
    () => sortedGradingStudents.map((student) => student.student_id),
    [sortedGradingStudents]
  )
  const {
    selectedIds: batchSelectedIds,
    toggleSelect: toggleBatchSelectValue,
    toggleSelectAll: toggleBatchSelectAllValues,
    allSelected: batchAllSelected,
    someSelected: batchSelectionIndeterminate,
    clearSelection: clearBatchSelection,
    selectedCount: batchSelectedCount,
  } = useTableSelection(gradingRowIds)
  const batchSelectionGeneration = useRef(0)
  const gradingStartSelectionGeneration = useRef(0)
  const toggleBatchSelect = (id: string) => {
    batchSelectionGeneration.current += 1
    toggleBatchSelectValue(id)
  }
  const toggleBatchSelectAll = () => {
    batchSelectionGeneration.current += 1
    toggleBatchSelectAllValues()
  }
  const clearGradingStartSelection = () => {
    if (batchSelectionGeneration.current === gradingStartSelectionGeneration.current) clearBatchSelection()
  }
  const { columnWidths: gradingColumnWidths, setColumnWidth: setGradingColumnWidth } = useTableColumnWidths({
    storageKey: 'teacher-test-grading:v3',
    columns: TEST_GRADING_COLUMN_LIMITS,
  })

  const handleGradingSort = useCallback((column: TestGradingSortColumn) => {
    setGradingSortState((previous) => ({ ...toggleSort(previous, column), status: previous.status }))
  }, [])

  const handleGradingStatusGroupSort = useCallback(() => {
    setGradingSortState((previous) => {
      const currentIndex = TEST_GRADING_SORTABLE_STATUSES.indexOf(previous.status)
      const status = previous.column === 'status'
        ? TEST_GRADING_SORTABLE_STATUSES[(currentIndex + 1) % TEST_GRADING_SORTABLE_STATUSES.length]
        : previous.status
      return { column: 'status', direction: 'asc', status }
    })
  }, [])

  const gradingStatusCounts = useMemo(() => {
    const counts: Record<TestGradingStatusGroup, number> = { not_submitted: 0, submitted: 0, returned: 0 }
    for (const student of gradingStudents) {
      counts[getTestGradingStatusGroup(student.status)] += 1
    }
    return counts
  }, [gradingStudents])

  const batchSelectedStudents = useMemo(
    () => sortedGradingStudents.filter((student) => batchSelectedIds.has(student.student_id)),
    [batchSelectedIds, sortedGradingStudents]
  )
  const batchSelectedStudentIds = useMemo(
    () => batchSelectedStudents.map((student) => student.student_id),
    [batchSelectedStudents]
  )
  const batchSelectedSubmittedStudents = useMemo(
    () => batchSelectedStudents.filter((student) => student.status === 'submitted'),
    [batchSelectedStudents]
  )
  const batchSelectedSubmittedStudentIds = useMemo(
    () => batchSelectedSubmittedStudents.map((student) => student.student_id),
    [batchSelectedSubmittedStudents]
  )
  const batchSelectedSubmittedCount = batchSelectedSubmittedStudents.length
  const hasOpenGradingAccess = useMemo(
    () =>
      sortedGradingStudents.some(
        (student) => getEffectiveTestAccess(student, selectedTestWorkspace?.status) === 'open'
      ),
    [selectedTestWorkspace?.status, sortedGradingStudents]
  )
  const exitAlertStudent = useMemo(
    () =>
      exitAlertStudentId
        ? sortedGradingStudents.find((student) => student.student_id === exitAlertStudentId) ?? null
        : null,
    [exitAlertStudentId, sortedGradingStudents]
  )

  const clearUnreviewedExitForStudent = useCallback((studentId: string) => {
    setUnreviewedExitCounts((prev) => {
      if (!(studentId in prev)) return prev
      const next = { ...prev }
      delete next[studentId]
      return next
    })
    setExitAlertStudentId((prev) => (prev === studentId ? null : prev))
  }, [])

  useEffect(() => {
    if (previousClassroomIdRef.current === classroom.id) return

    previousClassroomIdRef.current = classroom.id
    setTestEditorInitialView('edit')
    setShowMarkdownTestPicker(false)
    latestCreateTestRequestIdRef.current += 1
    latestUnpublishRequestIdRef.current += 1
    latestGradingRequestIdRef.current += 1
    setTestEditMode(false)
    setIsReorderingTests(false)
    setIsCreatingTest(false)
    setShowEditModal(false)
    setNewlyCreatedTestId(null)
    setHasPendingMarkdownImport(false)
    setPendingDeleteTest(null)
    setIsDeletingTest(false)
    setStatusActionError('')
    setSelectedTestDraftSummary(null)
    setGradingStudents([])
    setUnreviewedExitCounts({})
    setExitAlertStudentId(null)
    setGradingQuestions([])
    setGradingServerTestStatus(null)
    setGradingServerTestId(null)
    setTestAiGradingRun(null)
    setGradingLoading(false)
    setGradingRefreshing(false)
    setGradingError('')
    setGradingInfo('')
    setTestGradingSaveState({ canSave: false, isSaving: false, status: 'idle', scopeKey: null })
    setIsBatchReturning(false)
    setIsBatchUnsubmitting(false)
    setIsBatchUpdatingAccess(false)
    setShowReturnConfirm(false)
    setShowUnsubmitConfirm(false)
    setPendingUnsubmitStudent(null)
    setShowCloseAccessConfirm(false)
    setPendingOpenAccessStudentIds(null)
    setPendingCloseAccessStudentIds(null)
    setShowBatchGradeModal(false)
    setPendingDeleteStudentAttemptIds(null)
    setIsDeletingStudentAttempt(false)
    setStatusUpdating(false)
    setCheckingPublication(false)
    setShowPublishConfirm(false)
    setShowUnpublishConfirm(false)
    setIsUnpublishing(false)
    setUnpublishError('')
    clearBatchSelection()
    clearTestWorkspace({ replace: true })
  }, [classroom.id, clearBatchSelection, clearTestWorkspace])

  const {
    scrollRef: gradingStudentTableScrollRef,
    preserveScrollPosition: preserveGradingStudentTableScrollPosition,
  } = useScrollPositionMemory<HTMLDivElement>({
    key: selectedTestId && selectedWorkspaceTab === 'grading'
      ? `${classroom.id}:${selectedTestId}:grading`
      : null,
    enabled: selectedWorkspaceTab === 'grading',
    restoreToken: [
      selectedStudentId ?? 'none',
      sortedGradingStudents.length,
      gradingLoading ? 'loading' : 'ready',
      gradingRefreshing ? 'refreshing' : 'idle',
    ].join(':'),
  })

  const selectGradingStudent = useCallback((studentId: string | null) => {
    preserveGradingStudentTableScrollPosition()
    setSelectedStudentId(studentId)
    if (!selectedTestId || selectedWorkspaceTab !== 'grading') return
    navigateTestWorkspace({
      testId: selectedTestId,
      mode: 'grading',
      studentId,
    })
  }, [
    navigateTestWorkspace,
    preserveGradingStudentTableScrollPosition,
    selectedTestId,
    setSelectedStudentId,
    selectedWorkspaceTab,
  ])

  const scrollToGradingStudent = useCallback((studentId: string) => {
    const scrollPane = gradingStudentTableScrollRef.current
    if (!scrollPane) return

    const row = Array.from(scrollPane.querySelectorAll('[data-test-grading-student-row-id]')).find(
      (node) => node.getAttribute('data-test-grading-student-row-id') === studentId
    )
    if (row instanceof HTMLElement && typeof row.scrollIntoView === 'function') {
      row.scrollIntoView({ block: 'center' })
    }
  }, [gradingStudentTableScrollRef])

  const handleGradingStudentSelect = useCallback((studentId: string) => {
    if (isDraftSelectedTest) return
    clearUnreviewedExitForStudent(studentId)
    selectGradingStudent(studentId)
  }, [clearUnreviewedExitForStudent, isDraftSelectedTest, selectGradingStudent])

  const handleExitAlertClick = useCallback(() => {
    if (!exitAlertStudentId || isDraftSelectedTest) return
    clearUnreviewedExitForStudent(exitAlertStudentId)
    selectGradingStudent(exitAlertStudentId)
    const scrollAfterSelect = () => {
      scrollToGradingStudent(exitAlertStudentId)
    }
    if (typeof window.requestAnimationFrame === 'function') {
      window.requestAnimationFrame(scrollAfterSelect)
      return
    }
    scrollAfterSelect()
  }, [clearUnreviewedExitForStudent, exitAlertStudentId, isDraftSelectedTest, scrollToGradingStudent, selectGradingStudent])

  const dismissExitAlert = useCallback(() => {
    setExitAlertStudentId(null)
  }, [])

  const recordGradingExitCountChanges = useCallback((
    testId: string,
    students: TestGradingStudentRow[]
  ) => {
    const nextCounts = new Map(
      students.map((student) => [student.student_id, getTestGradingExitCount(student)])
    )
    const previousSnapshot = gradingExitCountsRef.current

    if (previousSnapshot.testId !== testId || previousSnapshot.counts.size === 0) {
      gradingExitCountsRef.current = { testId, counts: nextCounts }
      setUnreviewedExitCounts({})
      setExitAlertStudentId(null)
      return
    }

    const increasedStudents = students.filter((student) => {
      const previousCount = previousSnapshot.counts.get(student.student_id) ?? 0
      const nextCount = nextCounts.get(student.student_id) ?? 0
      return nextCount > previousCount
    })

    gradingExitCountsRef.current = { testId, counts: nextCounts }

    setUnreviewedExitCounts((prev) => {
      const next: Record<string, number> = {}
      for (const [studentId, exitCount] of Object.entries(prev)) {
        if ((nextCounts.get(studentId) ?? 0) >= exitCount) {
          next[studentId] = exitCount
        }
      }
      for (const student of increasedStudents) {
        next[student.student_id] = nextCounts.get(student.student_id) ?? 0
      }
      return next
    })

    if (increasedStudents.length > 0) {
      setExitAlertStudentId((current) => {
        if (current && nextCounts.has(current)) return current
        return increasedStudents[0].student_id
      })
    }
  }, [])

  const batchAutoGradePreflight = useMemo(() => {
    const selectedCount = batchSelectedStudents.length
    const ungradedResponses = batchSelectedStudents.reduce(
      (sum, student) => sum + student.ungraded_open_responses,
      0
    )
    const gradedResponses = batchSelectedStudents.reduce(
      (sum, student) => sum + student.graded_open_responses,
      0
    )
    const codeQuestions = gradingQuestions.filter(
      (question) => question.questionType === 'open_response' && question.responseMonospace
    ).length
    const regularQuestions = gradingQuestions.filter(
      (question) => question.questionType === 'open_response' && !question.responseMonospace
    ).length

    return {
      selectedCount,
      ungradedResponses,
      gradedResponses,
      codeQuestions,
      regularQuestions,
      potentialAiSends: ungradedResponses,
    }
  }, [batchSelectedStudents, gradingQuestions])

  const applyTestSummaryPatch = useCallback((testId: string, update: AssessmentWorkspaceSummaryPatch) => {
    setTests((prev) =>
      prev.map((test) => (test.id === testId ? applyTestSummaryPatchToTest(test, update) : test))
    )
  }, [setTests])

  const applySelectedTestDraftSummary = useCallback(
    (update: AssessmentEditorSummaryUpdate) => {
      if (!selectedTestId) return

      setSelectedTestDraftSummary(update)
      applyTestSummaryPatch(selectedTestId, update)
    },
    [applyTestSummaryPatch, selectedTestId]
  )
  const handleSelectedTestDraftSummaryChange = useCallback((update: AssessmentEditorSummaryUpdate) => {
    if (selectedTestId) {
      applyTestSummaryPatch(selectedTestId, update)
    }
    setSelectedTestDraftSummary(update)
  }, [applyTestSummaryPatch, selectedTestId])

  const loadGradingRows = useCallback(async (options?: { preserveRows?: boolean; fresh?: boolean }) => {
    if (!selectedTestId) {
      setGradingStudents([])
      setGradingQuestions([])
      setGradingServerTestStatus(null)
      setGradingServerTestId(null)
      setTestAiGradingRun(null)
      setGradingRefreshing(false)
      gradingExitCountsRef.current = { testId: null, counts: new Map() }
      setUnreviewedExitCounts({})
      setExitAlertStudentId(null)
      return
    }

    const preserveRows = options?.preserveRows ?? false
    const requestedTestId = selectedTestId
    const selection = gradingSelectionRef.current
    if (!unpublishMountedRef.current || currentResultsReaderRef.current !== resultsReader
      || selection.workspaceState !== 'selected' || selection.selectedWorkspaceTab !== 'grading'
      || selection.selectedTestId !== requestedTestId) return
    const resultsUrl = `${apiBasePath}/${requestedTestId}/results`
    if (options?.fresh) resultsReader.invalidate(resultsUrl)
    const generation = resultsReader.generation(resultsUrl)
    const requestId = ++latestGradingRequestIdRef.current
    const isStaleRequest = (includeGeneration = true) => {
      const currentSelection = gradingSelectionRef.current
      return (
        latestGradingRequestIdRef.current !== requestId ||
        !unpublishMountedRef.current ||
        currentResultsReaderRef.current !== resultsReader ||
        (includeGeneration && resultsReader.generation(resultsUrl) !== generation) ||
        currentSelection.workspaceState !== 'selected' ||
        currentSelection.selectedWorkspaceTab !== 'grading' ||
        currentSelection.selectedTestId !== requestedTestId
      )
    }

    if (preserveRows) {
      setGradingRefreshing(true)
    } else {
      setGradingLoading(true)
    }
    setGradingError('')
    try {
      const response = await resultsReader.read(resultsUrl)
      const data = response.data as TeacherTestResultsPayload
      const ok = response.ok
      if (isStaleRequest()) return
      const results = readTeacherTestResultsFromPayload(data)
      if (!ok) throw new Error(results.error || 'Failed to load test results')
      const responseTest = readTestFromPayload<{ id: string }>(data)
      if (responseTest?.id !== requestedTestId) throw new Error('Failed to load test results')
      // The read cleared its own error at entry. Do not erase a newer mutation
      // or completed-run message that arrived while this refresh was pending.

      const nextStatus = results.testStatus
      setGradingServerTestStatus(nextStatus)
      setGradingServerTestId(requestedTestId)
      setTestAiGradingRun(results.activeAiGradingRun)
      if (nextStatus) {
        setTests((prev) =>
          prev.map((test) =>
            test.id === requestedTestId && test.status !== nextStatus ? { ...test, status: nextStatus } : test
          )
        )
      }
      const nextStudents = results.students
      recordGradingExitCountChanges(requestedTestId, nextStudents)
      setGradingStudents(nextStudents)
      setGradingQuestions(results.questions)
    } catch (error: any) {
      if (isStaleRequest()) return
      setGradingError(error.message || 'Failed to load test results')
      if (!preserveRows) {
        setGradingStudents([])
        setGradingQuestions([])
        setTestAiGradingRun(null)
      }
    } finally {
      // A mutation may invalidate data without starting another roster load.
      // Only the current caller may finish its own loading state.
      if (isStaleRequest(false)) return
      setGradingLoading(false)
      setGradingRefreshing(false)
    }
  }, [apiBasePath, recordGradingExitCountChanges, resultsReader, selectedTestId, setTests])

  useEffect(() => {
    onSelectTest?.(workspaceState === 'selected' ? selectedTestWorkspace : null)
  }, [onSelectTest, selectedTestWorkspace, workspaceState])

  gradingSelectionRef.current = { workspaceState, selectedWorkspaceTab, selectedTestId }

  useEffect(() => {
    if (!selectedTestId || !hasTestsSnapshot) return
    if (visibleTests.some((test) => test.id === selectedTestId)) return

    clearTestWorkspace({ replace: true })
    clearBatchSelection()
  }, [clearBatchSelection, clearTestWorkspace, hasTestsSnapshot, selectedTestId, visibleTests])

  useEffect(() => {
    latestUnpublishRequestIdRef.current += 1
    setShowUnpublishConfirm(false)
    setIsUnpublishing(false)
    setUnpublishError('')
    setSelectedTestDraftSummary(null)
    gradingExitCountsRef.current = { testId: selectedTestId, counts: new Map() }
    setUnreviewedExitCounts({})
    setExitAlertStudentId(null)
    setPendingUnsubmitStudent(null)
    setShowUnsubmitConfirm(false)
    setShowCloseAccessConfirm(false)
    setPendingOpenAccessStudentIds(null)
    setPendingCloseAccessStudentIds(null)
    setPendingDeleteStudentAttemptIds(null)
  }, [selectedTestId])

  useEffect(() => {
    if (selectedWorkspaceTab === 'grading') return
    latestUnpublishRequestIdRef.current += 1
    setShowUnpublishConfirm(false)
    setIsUnpublishing(false)
    setUnpublishError('')
  }, [selectedWorkspaceTab])

  useEffect(() => {
    if (!exitAlertStudentId) return
    if (gradingStudents.some((student) => student.student_id === exitAlertStudentId)) return
    setExitAlertStudentId(null)
  }, [exitAlertStudentId, gradingStudents])

  useEffect(() => {
    if (previousTestsTabClickTokenRef.current === testsTabClickToken) return
    previousTestsTabClickTokenRef.current = testsTabClickToken

    setTestEditMode(false)
    if (workspaceState !== 'selected') return

    clearTestWorkspace()
    setGradingError('')
    setGradingInfo('')
    clearBatchSelection()
  }, [clearBatchSelection, clearTestWorkspace, testsTabClickToken, workspaceState])

  useEffect(() => {
    if (!testEditMode) return

    function handleEscape(event: KeyboardEvent) {
      if (event.key !== 'Escape' || event.defaultPrevented) return
      const hasActiveOverlay = Array.from(document.querySelectorAll('[role="dialog"], [role="menu"]'))
        .some((overlay) => !overlay.closest('[hidden], [inert], [aria-hidden="true"]'))
      if (hasActiveOverlay) return
      const target = event.target
      if (
        target instanceof HTMLElement &&
        (target.isContentEditable ||
          target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.tagName === 'SELECT')
      ) {
        return
      }

      event.preventDefault()
      setTestEditMode(false)
    }

    // PointerSensor cancels at document without consuming Escape. Mark that
    // event before sensor cancellation so it cannot also exit list editing.
    function preserveModeDuringDragCancel(event: KeyboardEvent) {
      if (event.key === 'Escape' && testDragActiveRef.current) event.preventDefault()
    }

    window.addEventListener('keydown', preserveModeDuringDragCancel, true)
    window.addEventListener('keydown', handleEscape)
    return () => {
      testDragActiveRef.current = false
      window.removeEventListener('keydown', preserveModeDuringDragCancel, true)
      window.removeEventListener('keydown', handleEscape)
    }
  }, [testEditMode])

  useEffect(() => {
    if (workspaceState !== 'selected' || selectedWorkspaceTab !== 'grading') {
      setSelectedStudentId(null)
      setGradingStudents([])
      setGradingQuestions([])
      setGradingServerTestStatus(null)
      setGradingServerTestId(null)
      setGradingLoading(false)
      setGradingRefreshing(false)
      setTestAiGradingRun(null)
      gradingExitCountsRef.current = { testId: null, counts: new Map() }
      setUnreviewedExitCounts({})
      setExitAlertStudentId(null)
      clearBatchSelection()
      return
    }

    void loadGradingRows()
    return () => { latestGradingRequestIdRef.current += 1 }
  }, [clearBatchSelection, loadGradingRows, selectedWorkspaceTab, setSelectedStudentId, workspaceState])

  useEffect(() => {
    if (workspaceState !== 'selected' || selectedWorkspaceTab !== 'grading') return
    if (batchSelectedCount === 0 && !selectedStudentId) return

    function handleEscape(event: KeyboardEvent) {
      if (event.key !== 'Escape' || event.defaultPrevented) return
      if (document.querySelector('[role="dialog"]:not([aria-hidden="true"]), [role="menu"]:not([aria-hidden="true"])')) return

      const target = event.target
      if (target instanceof HTMLElement) {
        const tagName = target.tagName.toLowerCase()
        if (
          target.isContentEditable ||
          tagName === 'input' ||
          tagName === 'textarea' ||
          tagName === 'select'
        ) {
          return
        }
      }

      event.preventDefault()
      clearBatchSelection()
      if (selectedStudentId) {
        selectGradingStudent(null)
      }
    }

    window.addEventListener('keydown', handleEscape)
    return () => window.removeEventListener('keydown', handleEscape)
  }, [
    batchSelectedCount,
    clearBatchSelection,
    selectGradingStudent,
    selectedStudentId,
    selectedWorkspaceTab,
    workspaceState,
  ])

  useEffect(() => {
    if (workspaceState !== 'selected' || !selectedTestId) return
    if (selectedWorkspaceTab === 'grading' || !selectedStudentId) return

    navigateTestWorkspace(
      { testId: selectedTestId, mode: selectedWorkspaceTab, studentId: null },
      { replace: true },
    )
  }, [navigateTestWorkspace, selectedStudentId, selectedTestId, selectedWorkspaceTab, workspaceState])

  useEffect(() => {
    if (
      workspaceState !== 'selected' ||
      selectedWorkspaceTab !== 'grading' ||
      !selectedTestId ||
      !selectedStudentId ||
      gradingLoading ||
      gradingServerTestId !== selectedTestId
    ) {
      return
    }

    if (gradingStudents.some((student) => student.student_id === selectedStudentId)) return

    navigateTestWorkspace(
      { testId: selectedTestId, mode: 'grading', studentId: null },
      { replace: true },
    )
  }, [
    gradingLoading,
    gradingServerTestId,
    gradingStudents,
    navigateTestWorkspace,
    selectedStudentId,
    selectedTestId,
    selectedWorkspaceTab,
    workspaceState,
  ])

  useEffect(() => {
    if (workspaceState !== 'selected') {
      setHasPendingMarkdownImport(false)
    }
  }, [workspaceState])

  useEffect(() => {
    if (
      workspaceState !== 'selected' ||
      selectedWorkspaceTab !== 'grading' ||
      !selectedTestId ||
      gradingServerTestId !== selectedTestId ||
      !hasOpenGradingAccess
    ) {
      return
    }

    let intervalId: number | null = null
    let disposed = false
    let pollingInFlight = false

    const canPollNow = () => document.visibilityState === 'visible' && document.hasFocus()

    const stopPolling = () => {
      if (intervalId === null) return
      window.clearInterval(intervalId)
      intervalId = null
    }

    const pollNow = async () => {
      if (disposed || pollingInFlight || !canPollNow()) return
      pollingInFlight = true
      try {
        await loadGradingRows({ preserveRows: true })
      } finally {
        pollingInFlight = false
      }
    }

    const startPolling = () => {
      if (intervalId !== null || !canPollNow()) return
      intervalId = window.setInterval(() => {
        void pollNow()
      }, GRADING_POLL_INTERVAL_MS)
    }

    const handlePollingStateChange = () => {
      if (!canPollNow()) {
        stopPolling()
        return
      }

      startPolling()
      void pollNow()
    }

    startPolling()
    document.addEventListener('visibilitychange', handlePollingStateChange)
    window.addEventListener('focus', handlePollingStateChange)
    window.addEventListener('blur', handlePollingStateChange)

    return () => {
      disposed = true
      stopPolling()
      document.removeEventListener('visibilitychange', handlePollingStateChange)
      window.removeEventListener('focus', handlePollingStateChange)
      window.removeEventListener('blur', handlePollingStateChange)
    }
  }, [
    gradingServerTestId,
    hasOpenGradingAccess,
    loadGradingRows,
    selectedTestId,
    selectedWorkspaceTab,
    workspaceState,
  ])

  useEffect(() => {
    function handleGradingRowUpdate(event: Event) {
      if (workspaceState !== 'selected' || selectedWorkspaceTab !== 'grading' || !selectedTestId) return

      const detail = (event as CustomEvent<TeacherTestGradingRowUpdatedEventDetail>).detail
      if (!detail || detail.testId !== selectedTestId) return

      invalidateGradebookForClassroom(classroom.id)
      setGradingStudents((prev) =>
        prev.map((student) => {
          if (student.student_id !== detail.studentId) return student
          return {
            ...student,
            points_earned: detail.pointsEarned,
            points_possible: detail.pointsPossible,
            percent: detail.percent,
            graded_open_responses: detail.gradedOpenResponses,
            ungraded_open_responses: detail.ungradedOpenResponses,
          }
        })
      )
    }

    window.addEventListener(TEACHER_TEST_GRADING_ROW_UPDATED_EVENT, handleGradingRowUpdate)
    return () => window.removeEventListener(TEACHER_TEST_GRADING_ROW_UPDATED_EVENT, handleGradingRowUpdate)
  }, [classroom.id, selectedTestId, selectedWorkspaceTab, workspaceState])

  useEffect(() => {
    if (!onTestGradingContextChange) return

    if (workspaceState !== 'selected' || !selectedTestId || selectedWorkspaceTab === 'authoring') {
      onTestGradingContextChange({
        mode: 'authoring',
        testId: workspaceState === 'selected' ? selectedTestId : null,
        studentId: null,
        studentName: null,
      })
      return
    }

    const selectedStudent =
      gradingStudents.find((student) => student.student_id === selectedStudentId) || null
    onTestGradingContextChange({
      mode: 'grading',
      testId: selectedTestId,
      studentId: selectedStudent?.student_id || null,
      studentName: selectedStudent?.name || selectedStudent?.email || null,
    })
  }, [
    gradingStudents,
    onTestGradingContextChange,
    selectedStudentId,
    selectedTestId,
    selectedWorkspaceTab,
    workspaceState,
  ])

  useEffect(() => {
    if (
      workspaceState !== 'selected' ||
      selectedWorkspaceTab !== 'grading' ||
      !selectedTestId ||
      !activeTestAiRunId ||
      isDraftSelectedTest ||
      !hasActiveTestAiRun
    ) {
      return
    }

    setUnavailableTestAiPollKey(null)
    const pollKey = `${selectedTestId}:${activeTestAiRunId}`
    const pollClassroomId = classroom.id
    const pollTestId = selectedTestId
    const pollMode = testExperienceMode
    const isCurrentPollOwner = () => currentClassroomIdRef.current === pollClassroomId &&
      currentTestExperienceModeRef.current === pollMode &&
      gradingSelectionRef.current.workspaceState === 'selected' &&
      gradingSelectionRef.current.selectedWorkspaceTab === 'grading' &&
      gradingSelectionRef.current.selectedTestId === pollTestId
    return startAiGradingRunPolling({
      resource: 'test',
      resourceId: selectedTestId,
      runId: activeTestAiRunId,
      statusUrl: `${apiBasePath}/${selectedTestId}/auto-grade-runs/${activeTestAiRunId}`,
      onRun: run => { if (isCurrentPollOwner()) setTestAiGradingRun(run) },
      onUnavailable: () => {
        if (!isCurrentPollOwner()) return
        setUnavailableTestAiPollKey(pollKey)
        setGradingError('Grading status is unavailable. Reload this page to reconnect to the saved run.')
      },
    })
  }, [
    activeTestAiRunId,
    apiBasePath,
    classroom.id,
    hasActiveTestAiRun,
    isDraftSelectedTest,
    selectedTestId,
    selectedWorkspaceTab,
    testExperienceMode,
    workspaceState,
  ])

  useEffect(() => {
    if (!activeTestAiRun || hasActiveTestAiRun) return

    const handledKey = `${activeTestAiRun.id}:${activeTestAiRun.status}:${activeTestAiRun.processed_count}:${activeTestAiRun.failed_count}`
    if (handledCompletedRunKeysRef.current.has(handledKey)) return
    handledCompletedRunKeysRef.current.add(handledKey)

    const message = formatTestAiGradingRunMessage(activeTestAiRun)
    void loadGradingRows({ fresh: true })
    setTestGradingPanelRefreshToken((prev) => prev + 1)
    invalidateGradebookForClassroom(classroom.id)
    onTestGradingDataRefresh?.()

    if (message.error) {
      setGradingError(message.error)
      setGradingInfo('')
    } else {
      showMessage({ text: message.info, tone: 'info' })
      setGradingInfo('')
      setGradingError('')
    }
  }, [activeTestAiRun, classroom.id, hasActiveTestAiRun, loadGradingRows, onTestGradingDataRefresh, showMessage])

  function handleOpenTest(test: TestAssessmentWithStats) {
    navigateTestWorkspace({ testId: test.id, mode: 'grading', studentId: null })
    setGradingError('')
    setGradingInfo('')
    clearBatchSelection()
  }

  function handleOpenSavedTestPreview(preview: { testId: string; title: string }) {
    if (onRequestTestPreview) {
      onRequestTestPreview({ ...preview, gradebookCode: codes.get(preview.testId) })
      return
    }

    const previewWindow = window.open(
      `/classrooms/${classroom.id}/tests/${preview.testId}/preview`,
      '_blank',
    )
    previewWindow?.focus()
  }

  async function handleNewTest() {
    if (isCreatingTest || isReadOnly || loading) return

    const requestId = latestCreateTestRequestIdRef.current + 1
    latestCreateTestRequestIdRef.current = requestId
    const requestedClassroomId = classroom.id
    const isCurrentCreate = () => (
      latestCreateTestRequestIdRef.current === requestId &&
      currentClassroomIdRef.current === requestedClassroomId
    )

    setIsCreatingTest(true)
    setStatusActionError('')
    try {
      const response = await fetch(apiBasePath, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ classroom_id: requestedClassroomId }),
      })
      const data = await response.json().catch(() => ({}))
      if (!response.ok) {
        throw new Error(data.error || 'Failed to create test')
      }
      const createdTest = readTestFromPayload<TestAssessment>(data)
      if (!createdTest) {
        throw new Error('Failed to create test')
      }
      if (!isCurrentCreate()) return
      handleTestCreated(createdTest)
    } catch (error: any) {
      if (!isCurrentCreate()) return
      showMessage({ text: error?.message || 'Failed to create test', tone: 'warning' })
    } finally {
      if (isCurrentCreate()) {
        setIsCreatingTest(false)
      }
    }
  }

  function handleTestCreated(test: TestAssessment) {
    const createdTest = withDefaultTestStats(test)

    setHasPendingMarkdownImport(false)
    setSelectedTestDraftSummary(null)
    setNewlyCreatedTestId(createdTest.id)
    setTests((prev) => {
      const next = prev.filter((existing) => existing.id !== createdTest.id)
      return [createdTest, ...next]
    })
    navigateTestWorkspace({ testId: createdTest.id, mode: 'authoring', studentId: null }, { replace: true })
    setShowEditModal(true)
    window.dispatchEvent(
      new CustomEvent(TEACHER_TESTS_UPDATED_EVENT, { detail: { classroomId: classroom.id } })
    )
  }

  async function handleDeleteTest() {
    if (!pendingDeleteTest) return

    setIsDeletingTest(true)
    try {
      const response = await fetch(`${apiBasePath}/${pendingDeleteTest.id}`, { method: 'DELETE' })
      const data = await response.json().catch(() => ({}))
      if (!response.ok) {
        throw new Error(data.error || 'Failed to delete test')
      }

      setTests((prev) => prev.filter((test) => test.id !== pendingDeleteTest.id))
      setNewlyCreatedTestId((current) => current === pendingDeleteTest.id ? null : current)
      if (selectedTestId === pendingDeleteTest.id) {
        clearTestWorkspace({ replace: true })
      }
      setPendingDeleteTest(null)
      setShowEditModal(false)
      window.dispatchEvent(
        new CustomEvent(TEACHER_TESTS_UPDATED_EVENT, { detail: { classroomId: classroom.id } })
      )
      showMessage({ text: 'Deleted test', tone: 'info' })
    } catch (error: any) {
      setStatusActionError(error?.message || 'Failed to delete test')
    } finally {
      setIsDeletingTest(false)
    }
  }

  const handleTestDragEnd = useCallback(
    async (event: DragEndEvent) => {
      const { active, over } = event
      if (!over || active.id === over.id || isReorderingTests || isReadOnly || !testEditMode) return
      if (testExperienceMode === 'shared' && (!isSnapshotReady() || loading || !hasTestsSnapshot || testsLoadError || reorderPendingRef.current || visibleTests.length !== tests.length || tests.length > 1000)) {
        showMessage({ text: 'Failed to save test order', tone: 'warning' })
        return
      }

      const oldIndex = displayedTests.findIndex((test) => test.id === active.id)
      const newIndex = displayedTests.findIndex((test) => test.id === over.id)
      if (oldIndex === -1 || newIndex === -1) return

      const reorderedDisplay = arrayMove(displayedTests, oldIndex, newIndex)
      const reordered = reverseTestOrder ? reorderedDisplay : reorderedDisplay.reverse()
      const requestedClassroomId = classroom.id
      const requestedMode = testExperienceMode
      const requestId = ++reorderRequestIdRef.current
      const isCurrentRequest = () => unpublishMountedRef.current && reorderRequestIdRef.current === requestId
        && currentClassroomIdRef.current === requestedClassroomId && currentTestExperienceModeRef.current === requestedMode
      reorderPendingRef.current = true
      setTests(reordered.map((test, index) => ({ ...test, position: reordered.length - 1 - index })))
      setIsReorderingTests(true)
      try {
        const response = await fetch(`${apiBasePath}/${requestedMode === 'shared' ? 'reorder/atomic' : 'reorder'}`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            classroom_id: classroom.id,
            test_ids: reordered.map((test) => test.id),
          }),
        })
        const data = await response.json().catch(() => ({}))
        if (!response.ok) {
          throw new Error(data.error || 'Failed to save test order')
        }
        if (requestedMode === 'shared' && data.success !== true) throw new Error('Failed to save test order')
        if (!isCurrentRequest()) return

        window.dispatchEvent(
          new CustomEvent(TEACHER_TESTS_UPDATED_EVENT, { detail: { classroomId: classroom.id } })
        )
      } catch (error) {
        if (!isCurrentRequest()) return
        console.error('Failed to reorder tests:', error)
        showMessage({ text: 'Failed to save test order', tone: 'warning' })
        void loadTests()
      } finally {
        if (isCurrentRequest()) { reorderPendingRef.current = false; setIsReorderingTests(false) }
      }
    },
    [
      apiBasePath,
      classroom.id,
      isReadOnly,
      isReorderingTests,
      loadTests,
      setTests,
      showMessage,
      testEditMode,
      visibleTests,
      displayedTests,
      reverseTestOrder,
      testExperienceMode,
      loading,
      hasTestsSnapshot,
      testsLoadError,
      tests,
      isSnapshotReady,
    ]
  )

  const gradingBatch = useTestGradingBatchController({
    classroomId: classroom.id,
    testId: workspaceState === 'selected' && selectedWorkspaceTab === 'grading' ? selectedTestId : null,
    mode: testExperienceMode,
    onStart: () => { gradingStartSelectionGeneration.current = batchSelectionGeneration.current; setGradingError(''); setGradingInfo('') },
    onRun: (run, started, preserveSelection) => {
      setTestAiGradingRun(run)
      if (started) {
        if (!preserveSelection) clearGradingStartSelection()
        showMessage({ text: 'Grading started', tone: 'info' })
      }
    },
    onError: setGradingError,
    onNoop: async (summary, preserveSelection, isCurrent) => {
      const summaryParts: string[] = []
      if (summary.message) summaryParts.push(summary.message)
      if (Number(summary.skipped_unanswered_count ?? 0) > 0) {
        summaryParts.push(`${summary.skipped_unanswered_count} answer${summary.skipped_unanswered_count === 1 ? '' : 's'} unanswered`)
      }
      if (Number(summary.skipped_already_graded_count ?? 0) > 0) {
        summaryParts.push(`${summary.skipped_already_graded_count} answer${summary.skipped_already_graded_count === 1 ? '' : 's'} already graded`)
      }
      if (Number(summary.skipped_student_count ?? 0) > 0) {
        summaryParts.push(`${summary.skipped_student_count} student${summary.skipped_student_count === 1 ? '' : 's'} skipped`)
      }
      showMessage({ text: summaryParts.join(' • ') || 'No AI grading was needed', tone: 'info' })
      setGradingInfo('')
      if (!preserveSelection) clearGradingStartSelection()
      await loadGradingRows({ fresh: true })
      if (!isCurrent()) return
      setTestGradingPanelRefreshToken((prev) => prev + 1)
      invalidateGradebookForClassroom(classroom.id)
      onTestGradingDataRefresh?.()
    },
  })
  const isBatchAutoGrading = gradingBatch.running

  async function handleBatchReturn() {
    if (!selectedTestId || batchSelectedCount === 0) return

    setIsBatchReturning(true)
    setGradingError('')
    setGradingInfo('')
    try {
      const response = await fetch(`${apiBasePath}/${selectedTestId}/return`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          student_ids: Array.from(batchSelectedIds),
        }),
      })
      const data = await response.json()
      if (!response.ok) throw new Error(data.error || 'Return failed')

      const returnedCount = Number(data.returned_count ?? 0)
      const skippedCount = Number(data.skipped_count ?? 0)
      setGradingInfo(
        `Returned ${returnedCount} student${returnedCount === 1 ? '' : 's'}${skippedCount > 0 ? ` • ${skippedCount} skipped` : ''}`
      )

      clearBatchSelection()
      setShowReturnConfirm(false)
      if (data.test_closed) {
        await loadTests()
      }
      await loadGradingRows({ fresh: true })
      setTestGradingPanelRefreshToken((prev) => prev + 1)
      invalidateGradebookForClassroom(classroom.id)
      onTestGradingDataRefresh?.()
    } catch (error: any) {
      setGradingError(error.message || 'Return failed')
    } finally {
      setIsBatchReturning(false)
    }
  }

  async function handleBatchStudentAccess(
    state: 'open' | 'closed',
    options?: { studentIds?: string[]; preserveSelection?: boolean },
  ) {
    const targetStudentIds = options?.studentIds || Array.from(batchSelectedIds)
    if (!selectedTestId || targetStudentIds.length === 0) return
    const previousAccessByStudentId = new Map(
      gradingStudents
        .filter((student) => targetStudentIds.includes(student.student_id))
        .map((student) => [
          student.student_id,
          student.effective_access || (selectedTestWorkspace?.status === 'active' ? 'open' : 'closed'),
        ] as const)
    )

    setIsBatchUpdatingAccess(true)
    setGradingError('')
    setGradingInfo('')
    try {
      const response = await fetch(`${apiBasePath}/${selectedTestId}/student-access`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          student_ids: targetStudentIds,
          state,
        }),
      })
      const data = await response.json()
      if (!response.ok) throw new Error(data.error || 'Access update failed')

      const updatedCount = Number(data.updated_count ?? 0)
      const skippedCount = Number(data.skipped_count ?? 0)
      setGradingInfo(
        `${state === 'open' ? 'Opened' : 'Closed'} access for ${updatedCount} student${updatedCount === 1 ? '' : 's'}${skippedCount > 0 ? ` • ${skippedCount} skipped` : ''}`
      )
      if (updatedCount > 0) {
        setTests((prev) =>
          prev.map((test) => {
            if (test.id !== selectedTestId) return test

            const totalStudents = test.stats.total_students || gradingStudents.length || 0
            const fallbackOpenAccess = test.status === 'active' ? totalStudents : 0
            let openAccessCount =
              typeof test.stats.open_access === 'number' ? test.stats.open_access : fallbackOpenAccess

            for (const studentId of targetStudentIds) {
              const previousAccess = previousAccessByStudentId.get(studentId)
              if (!previousAccess || previousAccess === state) continue
              openAccessCount += state === 'open' ? 1 : -1
            }

            const clampedOpenAccessCount = Math.min(Math.max(openAccessCount, 0), totalStudents)
            return {
              ...test,
              stats: {
                ...test.stats,
                open_access: clampedOpenAccessCount,
                closed_access: Math.max(totalStudents - clampedOpenAccessCount, 0),
              },
            }
          })
        )
      }

      if (!options?.preserveSelection) {
        clearBatchSelection()
      }
      setShowCloseAccessConfirm(false)
      setPendingOpenAccessStudentIds(null)
      setPendingCloseAccessStudentIds(null)
      await loadGradingRows({ fresh: true })
      setTestGradingPanelRefreshToken((prev) => prev + 1)
      onTestGradingDataRefresh?.()
    } catch (error: any) {
      setGradingError(error.message || 'Access update failed')
    } finally {
      setIsBatchUpdatingAccess(false)
    }
  }

  async function handleBatchUnsubmit() {
    const targetStudentIds = pendingUnsubmitStudent
      ? [pendingUnsubmitStudent.student_id]
      : batchSelectedSubmittedStudentIds
    if (!selectedTestId || targetStudentIds.length === 0) return

    setIsBatchUnsubmitting(true)
    setUnsubmitError('')
    setGradingError('')
    setGradingInfo('')
    try {
      const response = await fetch(`/api/teacher/tests/${selectedTestId}/unsubmit`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ student_ids: targetStudentIds }),
      })
      const data = await response.json()
      if (!response.ok) {
        throw new Error(data.error || 'Unsubmit failed')
      }

      const unsubmittedCount = Number(data.unsubmitted_count || 0)
      const skippedCount = Number(data.skipped_count || 0)
      showMessage({
        text: `Marked ${unsubmittedCount} student${unsubmittedCount === 1 ? '' : 's'} unsubmitted${skippedCount > 0 ? ` • ${skippedCount} skipped` : ''}`,
        tone: 'info',
      })

      clearBatchSelection()
      setShowUnsubmitConfirm(false)
      setPendingUnsubmitStudent(null)
      await loadGradingRows({ fresh: true })
      setTestGradingPanelRefreshToken((prev) => prev + 1)
      invalidateGradebookForClassroom(classroom.id)
      onTestGradingDataRefresh?.()
    } catch (error: any) {
      setUnsubmitError(error.message || 'Unsubmit failed')
    } finally {
      setIsBatchUnsubmitting(false)
    }
  }

  async function handleDeleteSelectedStudentAttempts() {
    if (!selectedTestId || !pendingDeleteStudentAttemptIds || pendingDeleteStudentAttemptIds.length === 0) return

    const targetStudentIds = pendingDeleteStudentAttemptIds
    setIsDeletingStudentAttempt(true)
    setGradingError('')
    setGradingInfo('')
    try {
      const response = await fetch(`${apiBasePath}/${selectedTestId}/students/attempts/bulk-delete`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ student_ids: targetStudentIds }),
      })
      const data = await response.json()
      if (!response.ok) {
        throw new Error(data.error || 'Delete failed')
      }

      const deletedCount = Number(data.deleted_student_count ?? 0)
      setGradingInfo(`Deleted test work for ${deletedCount} student${deletedCount === 1 ? '' : 's'}`)
      if (selectedStudentId && targetStudentIds.includes(selectedStudentId)) {
        selectGradingStudent(null)
      }
      clearBatchSelection()
      setPendingDeleteStudentAttemptIds(null)
      await loadGradingRows({ fresh: true })
      setTestGradingPanelRefreshToken((prev) => prev + 1)
      invalidateGradebookForClassroom(classroom.id)
      onTestGradingDataRefresh?.()
    } catch (error: any) {
      setGradingError(error.message || 'Delete failed')
    } finally {
      setIsDeletingStudentAttempt(false)
    }
  }

  async function patchSelectedTest(payload: Record<string, unknown>) {
    if (!selectedTestId) return
    const requestedTestId = selectedTestId
    const requestedClassroomId = classroom.id
    const requestId = ++publicationRequestIdRef.current
    const isCurrentRequest = () => unpublishMountedRef.current && publicationRequestIdRef.current === requestId
      && currentClassroomIdRef.current === requestedClassroomId && currentTestExperienceModeRef.current === 'existing'
      && publicationSelectionRef.current === requestedTestId
    setStatusUpdating(true)
    setStatusActionError('')
    try {
      const response = await fetch(`${apiBasePath}/${selectedTestId}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      })
      const data = await response.json()
      if (!isCurrentRequest()) return
      if (!response.ok) {
        throw new Error(data.error || 'Failed to update test')
      }

      const responseTest = readTestFromPayload<TestAssessmentWithStats>(data)
      const nextStatus =
        responseTest?.status === 'draft' || responseTest?.status === 'active' || responseTest?.status === 'closed'
          ? responseTest.status
          : payload.status === 'draft' || payload.status === 'active' || payload.status === 'closed'
            ? payload.status
            : undefined

      applyTestSummaryPatch(selectedTestId, {
        status: nextStatus,
        title: typeof responseTest?.title === 'string' ? responseTest.title : undefined,
        show_results: typeof responseTest?.show_results === 'boolean' ? responseTest.show_results : undefined,
        questions_count:
          typeof responseTest?.stats?.questions_count === 'number' ? responseTest.stats.questions_count : undefined,
      })

      if (nextStatus) {
        setGradingServerTestStatus(nextStatus)
        setGradingServerTestId(selectedTestId)
      }
    } catch (error: any) {
      if (isCurrentRequest()) setStatusActionError(error?.message || 'Failed to update test')
    } finally {
      if (isCurrentRequest()) {
        setStatusUpdating(false)
        setPublicationDraftVersion(null)
        setShowPublishConfirm(false)
      }
    }
  }

  async function handleSelectedTestPublish() {
    if (statusUpdating || !selectedTestId) return
    if (publicationDraftVersion === null) {
      setStatusActionError('Reload the saved Test draft before publishing')
      return
    }
    if (testExperienceMode === 'existing') {
      await patchSelectedTest({ status: 'closed', draft_version: publicationDraftVersion })
      return
    }
    const requestedTestId = selectedTestId
    const requestedClassroomId = classroom.id
    const draftVersion = publicationDraftVersion
    const requestId = ++publicationRequestIdRef.current
    const isCurrentRequest = () => unpublishMountedRef.current && publicationRequestIdRef.current === requestId
      && currentClassroomIdRef.current === requestedClassroomId && currentTestExperienceModeRef.current === 'shared'
      && publicationSelectionRef.current === requestedTestId
    setStatusUpdating(true)
    setStatusActionError('')
    try {
      const response = await fetch(`${apiBasePath}/${requestedTestId}/publish`, {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ status: 'closed', draft_version: draftVersion }),
      })
      const data = await response.json().catch(() => ({}))
      if (!isCurrentRequest()) return
      if (!response.ok) throw new Error(data.error || 'Failed to update test')
      const saved = readTestFromPayload<TestAssessmentWithStats>(data)
      if (!saved || saved.id !== requestedTestId || saved.classroom_id !== requestedClassroomId || saved.status !== 'closed') {
        throw new Error('Could not verify the saved test. Refresh and try again.')
      }
      applyTestSummaryPatch(requestedTestId, { status: 'closed', title: saved.title, show_results: saved.show_results,
        questions_count: saved.stats?.questions_count })
      setGradingServerTestStatus('closed')
      setGradingServerTestId(requestedTestId)
      invalidateCachedJSON(`teacher-test-detail:${requestedTestId}`)
      invalidateCachedJSON(`teacher-tests:${requestedClassroomId}`)
    } catch (error: unknown) {
      if (isCurrentRequest()) setStatusActionError(error instanceof Error ? error.message : 'Failed to update test')
    } finally {
      if (isCurrentRequest()) { setStatusUpdating(false); setPublicationDraftVersion(null); setShowPublishConfirm(false) }
    }
  }

  async function handleSelectedTestUnpublish() {
    if (!selectedTestWorkspace || !canOfferUnpublish || isUnpublishing) return
    const requestedTestId = selectedTestWorkspace.id
    const requestedClassroomId = classroom.id
    const requestId = ++latestUnpublishRequestIdRef.current
    const isCurrentRequest = () => (
      unpublishMountedRef.current &&
      latestUnpublishRequestIdRef.current === requestId &&
      currentClassroomIdRef.current === requestedClassroomId &&
      gradingSelectionRef.current.workspaceState === 'selected' &&
      gradingSelectionRef.current.selectedTestId === requestedTestId
    )
    setIsUnpublishing(true)
    setUnpublishError('')
    try {
      const response = await fetch(`${apiBasePath}/${requestedTestId}/unpublish`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: '{}',
      })
      const data: unknown = await response.json().catch(() => ({}))
      if (!response.ok) {
        if (!isCurrentRequest()) return
        const message = data && typeof data === 'object' && typeof (data as { error?: unknown }).error === 'string'
          ? (data as { error: string }).error
          : 'Could not return this test to draft.'
        throw new Error(message)
      }
      const acknowledgement = readUnpublishAcknowledgement(data, requestedTestId, requestedClassroomId)
      if (!acknowledgement) throw new Error('Could not verify the saved test. Refresh and try again.')

      invalidateCachedJSON(`teacher-test-detail:${requestedTestId}`)
      invalidateCachedJSON(`teacher-tests:${requestedClassroomId}`)
      invalidateGradebookForClassroom(requestedClassroomId)
      window.dispatchEvent(new CustomEvent(TEACHER_TESTS_UPDATED_EVENT, { detail: { classroomId: requestedClassroomId } }))
      if (!isCurrentRequest()) return

      setTests((previous) => previous.map((test) => test.id === requestedTestId
        ? {
            ...test,
            ...acknowledgement.test,
            stats: { ...test.stats, responded: 0, submitted: 0, open_access: 0 },
          }
        : test))
      setSelectedTestDraftSummary(null)
      setGradingServerTestStatus('draft')
      setGradingServerTestId(requestedTestId)
      setGradingStudents([])
      setGradingQuestions([])
      clearBatchSelection()
      setSelectedStudentId(null)
      setShowUnpublishConfirm(false)
      handleCloseTestEditor()
      setStatusActionError('')
      showMessage({ text: 'Test returned to draft', tone: 'success' })
    } catch (error) {
      if (isCurrentRequest()) setUnpublishError(error instanceof Error ? error.message : 'Could not return this test to draft.')
    } finally {
      if (isCurrentRequest()) setIsUnpublishing(false)
    }
  }

  async function handleRequestSelectedTestPublish(): Promise<boolean> {
    if (!selectedTest || !selectedTestWorkspace || selectedTestWorkspace.status !== 'draft' || isReadOnly || statusUpdating || checkingPublication || hasPendingMarkdownImport) return false

    const publication = validateSelectedTestPublication(
      selectedTestWorkspace.title,
      selectedTestWorkspace.stats.questions_count || 0,
    )
    if (!publication.valid) {
      setStatusActionError(publication.error || 'Test cannot be published yet')
      return false
    }

    const requestedTestId = selectedTest.id
    const requestedClassroomId = classroom.id
    const requestedMode = testExperienceMode
    const requestId = ++publicationRequestIdRef.current
    const isCurrentRequest = () => unpublishMountedRef.current && publicationRequestIdRef.current === requestId
      && currentClassroomIdRef.current === requestedClassroomId && currentTestExperienceModeRef.current === requestedMode
      && publicationSelectionRef.current === requestedTestId
    setCheckingPublication(true)
    setStatusActionError('')
    try {
      const { ok, data } = await fetchJSONWithCache<{ ok: boolean; data: any }>(
        `teacher-test-detail:${selectedTest.id}`,
        async () => {
          const response = await fetch(`${apiBasePath}/${selectedTest.id}`)
          return { ok: response.ok, data: await response.json() }
        },
        0,
      )
      if (!isCurrentRequest()) return false
      if (!ok) {
        throw new Error(data.error || 'Failed to validate test')
      }

      const savedTest = readTestFromPayload<TestAssessment>(data)
      if (requestedMode === 'shared' && (!savedTest || savedTest.id !== requestedTestId
        || savedTest.classroom_id !== requestedClassroomId || savedTest.status !== 'draft')) {
        throw new Error('Could not verify the saved test. Refresh and try again.')
      }
      const questions = Array.isArray(data.questions) ? data.questions : []
      const testTitle = savedTest?.title || ''
      const draftVersion = Number(data.draft_version)
      if (!Number.isInteger(draftVersion) || draftVersion < 1) {
        setStatusActionError('Test draft version is unavailable. Reload and try again.')
        return false
      }
      if (questions.length < 1) {
        setStatusActionError('Test must have at least 1 question')
        return false
      }
      if (!testTitle.trim() || isGeneratedAssessmentTitle(testTitle)) {
        setStatusActionError('Add a title before publishing this Test')
        return false
      }

      for (let index = 0; index < questions.length; index += 1) {
        const validation = validateTestQuestionCreate(questions[index] as Record<string, unknown>)
        if (!validation.valid) {
          setStatusActionError(`Q${index + 1}: ${validation.error}`)
          return false
        }
      }

      setPublicationDraftVersion(draftVersion)
      setShowPublishConfirm(true)
      return true
    } catch (error: any) {
      if (!isCurrentRequest()) return false
      setStatusActionError(error?.message || 'Failed to validate test')
      return false
    } finally {
      if (isCurrentRequest()) setCheckingPublication(false)
    }
  }

  function validateSelectedTestPublication(title: string, questionCount: number): { valid: boolean; error?: string } {
    if (!title.trim() || isGeneratedAssessmentTitle(title)) {
      return { valid: false, error: 'Add a title before publishing this Test' }
    }
    if (questionCount < 1) {
      return { valid: false, error: 'Test must have at least 1 question' }
    }
    return { valid: true }
  }

  const isSelectedWorkspace = workspaceState === 'selected'
  const getEffectiveStudentAccess = useCallback((student: TestGradingStudentRow): 'open' | 'closed' => {
    return getEffectiveTestAccess(student, selectedTestWorkspace?.status)
  }, [selectedTestWorkspace?.status])
  const selectedOpenAccessCount = batchSelectedStudents.filter((student) => {
    return getEffectiveStudentAccess(student) === 'open'
  }).length
  const selectedUngradedCount = batchSelectedStudents.filter((student) => student.ungraded_open_responses > 0).length
  const returnWarning = selectedUngradedCount === 0
    ? ''
    : ` ${selectedUngradedCount} ${selectedUngradedCount === 1 ? 'student has' : 'students have'} ungraded work.`
  const allOpenAccessCount = sortedGradingStudents.filter((student) => {
    return getEffectiveStudentAccess(student) === 'open'
  }).length
  const allStudentIds = useMemo(
    () => sortedGradingStudents.map((student) => student.student_id),
    [sortedGradingStudents]
  )
  const openAccessConfirmCount = pendingOpenAccessStudentIds?.length ?? allStudentIds.length
  const closeAccessConfirmCount = pendingCloseAccessStudentIds?.length ?? allStudentIds.length
  const unsubmitConfirmTitle = pendingUnsubmitStudent
    ? `Mark ${pendingUnsubmitStudent.name || pendingUnsubmitStudent.email || 'this student'} unsubmitted?`
    : `Mark ${batchSelectedSubmittedCount} selected attempt${batchSelectedSubmittedCount === 1 ? '' : 's'} unsubmitted?`
  const areGlobalAccessActionsBusy =
    !selectedTestWorkspace ||
    isReadOnly ||
    isBatchAutoGrading ||
    isBatchReturning ||
    isBatchUnsubmitting ||
    isBatchUpdatingAccess
  const isOpenAllDisabled =
    areGlobalAccessActionsBusy ||
    (selectedTestWorkspace?.status === 'draft'
      ? true
      : allStudentIds.length === 0 || allOpenAccessCount === allStudentIds.length)
  const isCloseAllDisabled = areGlobalAccessActionsBusy || isDraftSelectedTest || allOpenAccessCount === 0

  function handleAllAccessAction(state: 'open' | 'closed') {
    if (!selectedTestWorkspace || isDraftSelectedTest) return
    setGradingError('')

    if (state === 'open') {
      if (selectedTestWorkspace.status === 'draft') return
      if (allStudentIds.length === 0) return
      setPendingOpenAccessStudentIds(allStudentIds)
      return
    }

    if (allStudentIds.length === 0) return
    setPendingCloseAccessStudentIds(allStudentIds)
    setShowCloseAccessConfirm(true)
  }

  function handleStudentAccessToggle(student: TestGradingStudentRow, effectiveAccess: 'open' | 'closed') {
    if (isDraftSelectedTest || isReadOnly || isCombinedTestActionsBusy) return
    void handleBatchStudentAccess(effectiveAccess === 'open' ? 'closed' : 'open', {
      studentIds: [student.student_id],
      preserveSelection: true,
    })
  }

  const isCombinedTestActionsBusy =
    hasActiveTestAiRun ||
    isBatchAutoGrading ||
    isBatchReturning ||
    isBatchUnsubmitting ||
    isBatchUpdatingAccess ||
    isDeletingStudentAttempt

  const canOfferUnpublish = selectedTestWorkspace?.status === 'closed'
  const isUnpublishUnavailable =
    isReadOnly ||
    !!selectedTestWorkspace?.questions_locked_at ||
    isUnpublishing ||
    statusUpdating ||
    checkingPublication ||
    isCombinedTestActionsBusy ||
    loading ||
    !hasTestsSnapshot ||
    gradingLoading ||
    gradingRefreshing ||
    !!gradingError ||
    gradingServerTestId !== selectedTestId ||
    gradingServerTestStatus !== 'closed' ||
    (selectedTestWorkspace?.stats.responded ?? 0) > 0 ||
    (selectedTestWorkspace?.stats.open_access ?? 0) > 0 ||
    sortedGradingStudents.some((student) => (
      student.status !== 'not_started' || getEffectiveStudentAccess(student) === 'open'
    ))

  // Authoring intentionally clears the grading workspace. Its conservative
  // preflight uses the list's irreversible first-attempt marker; the atomic
  // unpublish operation still verifies every retained-work condition.
  const isAuthoringUnpublishUnavailable =
    isReadOnly || isUnpublishing || statusUpdating || checkingPublication ||
    isCombinedTestActionsBusy || loading || !hasTestsSnapshot ||
    selectedTestWorkspace?.status !== 'closed' ||
    selectedTestWorkspace.questions_locked_at !== null ||
    (selectedTestWorkspace.stats.responded ?? 0) > 0 ||
    (selectedTestWorkspace.stats.open_access ?? 0) > 0

  const handleGradingTablePointerDown = useCallback(
    (event: ReactPointerEvent<HTMLDivElement>) => {
      if (!selectedStudentId) return

      const target = event.target
      if (!(target instanceof HTMLElement)) return
      if (target.closest('[data-test-grading-student-row]')) return

      selectGradingStudent(null)
    },
    [selectGradingStudent, selectedStudentId]
  )

  const isStatusGroupSortActive = gradingSortState.column === 'status'
  const statusSort = gradingSortState.status
  const nextStatusSort = isStatusGroupSortActive
    ? TEST_GRADING_SORTABLE_STATUSES[(TEST_GRADING_SORTABLE_STATUSES.indexOf(statusSort) + 1) % TEST_GRADING_SORTABLE_STATUSES.length]
    : statusSort

  const gradingTable = (
    <div
      className="flex h-full min-h-0 w-full flex-1 flex-col overflow-hidden"
      onPointerDownCapture={handleGradingTablePointerDown}
    >
      {exitAlertStudent ? (
        <div
          className="border-b border-warning bg-warning-bg px-3 py-2"
          aria-live="polite"
          data-testid="test-exit-detected-alert"
        >
          <div className="flex items-center justify-between gap-2">
            <button
              type="button"
              onClick={handleExitAlertClick}
              disabled={isDraftSelectedTest}
              className="inline-flex min-w-0 items-center gap-2 rounded-control px-2 py-1 text-sm font-semibold text-warning transition-colors hover:bg-surface/60 focus:outline-none focus-visible:ring-2 focus-visible:ring-warning disabled:cursor-default disabled:opacity-50"
            >
              <LogOut className="h-4 w-4 flex-shrink-0" aria-hidden="true" />
              <span>Exit detected</span>
            </button>
            <button
              type="button"
              onClick={dismissExitAlert}
              className="inline-flex h-7 w-7 flex-shrink-0 items-center justify-center rounded-control text-warning transition-colors hover:bg-surface/60 focus:outline-none focus-visible:ring-2 focus-visible:ring-warning"
              aria-label="Dismiss exit detected alert"
            >
              <X className="h-4 w-4" aria-hidden="true" />
            </button>
          </div>
        </div>
      ) : null}
      {gradingRefreshing ? (
        <RefreshingIndicator label="Refreshing grades" className="px-3 py-2" />
      ) : null}
      {gradingLoading && gradingStudents.length === 0 ? (
        <div className="flex justify-center py-10">
          <Spinner />
        </div>
      ) : gradingStudents.length === 0 ? (
        <EmptyState
          title="No student rows yet"
          description="Student attempts will appear here once learners begin the test."
          tone="muted"
        />
      ) : (
        <KeyboardNavigableTable
          ariaLabel="Test grading students"
          rowKeys={gradingRowIds}
          selectedKey={selectedStudentId}
          onSelectKey={handleGradingStudentSelect}
          getRowId={getTestGradingStudentRowId}
          className="flex min-h-0 w-full flex-1 flex-col rounded-none"
        >
          <TeacherWorkSurfaceTableFrame
            ref={gradingStudentTableScrollRef}
            className={cn('min-h-0 rounded-md scrollbar-hover scrollbar-stable', gradingTableStyles.frame)}
            data-testid="test-grading-student-scroll-pane"
            onScroll={preserveGradingStudentTableScrollPosition}
          >
          <DataTable density="tight" className={cn('table-fixed text-sm', gradingTableStyles.table)}>
            <colgroup>
              <col style={{ width: '44px' }} />
              <col className={gradingTableStyles.nameColumn} style={{ width: `${gradingColumnWidths.first}px` }} />
              <col className={gradingTableStyles.nameColumn} style={{ width: `${gradingColumnWidths.last}px` }} />
              <col style={{ width: `${gradingColumnWidths.access}px` }} />
              <col className={gradingTableStyles.secondaryColumn} style={{ width: `${gradingColumnWidths.score}px` }} />
              <col style={{ width: `${gradingColumnWidths.last_activity}px` }} />
              <col style={{ width: '64px' }} />
              <col className={gradingTableStyles.secondaryColumn} style={{ width: '64px' }} />
              <col className={gradingTableStyles.secondaryColumn} style={{ width: `${gradingColumnWidths.status}px` }} />
            </colgroup>
            <DataTableHead dividers={showGridlines} sticky>
              <DataTableRow>
                <TableSelectionHeaderCell
                  checked={batchAllSelected}
                  indeterminate={batchSelectionIndeterminate}
                  onChange={toggleBatchSelectAll}
                  ariaLabel="Select all students"
                  disabled={isDraftSelectedTest}
                  disabledTooltip={draftSelectionTooltip}
                />
                <SortableHeaderCell
                  label="First"
                  className={gradingTableStyles.nameColumn}
                  isActive={gradingSortState.column === 'first_name'}
                  direction={gradingSortState.direction}
                  onClick={() => handleGradingSort('first_name')}
                  buttonClassName="!px-2 !pr-5 sm:!px-3 sm:!pr-5"
                  resize={{
                    value: gradingColumnWidths.first,
                    min: TEST_GRADING_COLUMN_LIMITS.first.min,
                    max: TEST_GRADING_COLUMN_LIMITS.first.max,
                    onChange: (width) => setGradingColumnWidth('first', width),
                  }}
                />
                <SortableHeaderCell
                  label="Last"
                  className={gradingTableStyles.nameColumn}
                  isActive={gradingSortState.column === 'last_name'}
                  direction={gradingSortState.direction}
                  onClick={() => handleGradingSort('last_name')}
                  buttonClassName="!px-2 !pr-5 sm:!px-3 sm:!pr-5"
                  resize={{
                    value: gradingColumnWidths.last,
                    min: TEST_GRADING_COLUMN_LIMITS.last.min,
                    max: TEST_GRADING_COLUMN_LIMITS.last.max,
                    onChange: (width) => setGradingColumnWidth('last', width),
                  }}
                />
                <SortableHeaderCell
                  label="Access"
                  isActive={gradingSortState.column === 'access'}
                  direction={gradingSortState.direction}
                  onClick={() => handleGradingSort('access')}
                  buttonClassName="!px-1.5 !pr-4 sm:!px-3 sm:!pr-4"
                  resize={{
                    value: gradingColumnWidths.access,
                    min: TEST_GRADING_COLUMN_LIMITS.access.min,
                    max: TEST_GRADING_COLUMN_LIMITS.access.max,
                    onChange: (width) => setGradingColumnWidth('access', width),
                  }}
                />
                <SortableHeaderCell
                  label="Score"
                  isActive={gradingSortState.column === 'score'}
                  direction={gradingSortState.direction}
                  onClick={() => handleGradingSort('score')}
                  className={gradingTableStyles.secondaryColumn}
                  buttonClassName="!px-1.5 !pr-4 sm:!px-3 sm:!pr-4"
                  resize={{
                    value: gradingColumnWidths.score,
                    min: TEST_GRADING_COLUMN_LIMITS.score.min,
                    max: TEST_GRADING_COLUMN_LIMITS.score.max,
                    onChange: (width) => setGradingColumnWidth('score', width),
                  }}
                />
                <SortableHeaderCell
                  label="Seen"
                  isActive={gradingSortState.column === 'last_activity'}
                  direction={gradingSortState.direction}
                  onClick={() => handleGradingSort('last_activity')}
                  buttonClassName="!pr-5"
                  resize={{
                    value: gradingColumnWidths.last_activity,
                    min: TEST_GRADING_COLUMN_LIMITS.last_activity.min,
                    max: TEST_GRADING_COLUMN_LIMITS.last_activity.max,
                    onChange: (width) => setGradingColumnWidth('last_activity', width),
                  }}
                />
                <SortableHeaderCell
                  label="Exits"
                  isActive={gradingSortState.column === 'exits'}
                  direction={gradingSortState.direction}
                  onClick={() => handleGradingSort('exits')}
                  align="center"
                  buttonClassName="!px-1"
                />
                <SortableHeaderCell
                  label="Away"
                  isActive={gradingSortState.column === 'away'}
                  direction={gradingSortState.direction}
                  onClick={() => handleGradingSort('away')}
                  align="center"
                  className={gradingTableStyles.secondaryColumn}
                  buttonClassName="!px-1"
                />
                <DataTableHeaderCell
                  className={cn('group relative !p-0', gradingTableStyles.secondaryColumn)}
                  aria-label="Status"
                  aria-sort={isStatusGroupSortActive
                    ? statusSort === 'submitted' ? 'ascending' : 'other'
                    : 'none'}
                  style={{ width: `${gradingColumnWidths.status}px`, maxWidth: `${gradingColumnWidths.status}px` }}
                >
                  <div className="flex min-h-control items-center px-1 sm:px-2">
                    <TestGradingStatusSortChip
                      status={statusSort}
                      count={gradingStatusCounts[statusSort]}
                      active={isStatusGroupSortActive}
                      nextStatus={nextStatusSort}
                      onClick={handleGradingStatusGroupSort}
                    />
                  </div>
                  <ColumnResizeHandle
                    label="Status"
                    edge="left"
                    value={gradingColumnWidths.status}
                    min={TEST_GRADING_COLUMN_LIMITS.status.min}
                    max={TEST_GRADING_COLUMN_LIMITS.status.max}
                    onChange={(width) => setGradingColumnWidth('status', width)}
                  />
                </DataTableHeaderCell>
              </DataTableRow>
            </DataTableHead>
            <DataTableBody dividers={showGridlines}>
              {sortedGradingStudents.map((student) => {
                const isSelected = student.student_id === selectedStudentId
                const studentNameParts = getSortableNameParts(student)
                const scoreLabel =
                  student.status === 'not_started'
                    ? '—'
                    : student.ungraded_open_responses > 0
                      ? 'Ungraded'
                      : `${formatPoints(student.points_earned)}/${formatPoints(student.points_possible)}`
                const statusMeta = getTestGradingWorkStatusDisplay(student.status)
                const awayCount = student.focus_summary?.away_count ?? 0
                const awaySeconds = Math.max(
                  0,
                  Math.round(student.focus_summary?.away_total_seconds ?? 0)
                )
                const awayMinutes = Math.floor(awaySeconds / 60)
                const awayRemainder = awaySeconds % 60
                const awayLabel = `${awayMinutes}:${String(awayRemainder).padStart(2, '0')}`
                const routeExitAttempts = student.focus_summary?.route_exit_attempts ?? 0
                const windowUnmaximizeAttempts = student.focus_summary?.window_unmaximize_attempts ?? 0
                const exitsCount = getTestGradingExitCount(student)
                const formattedLastActivity = formatTorontoTime(student.last_activity_at)
                const effectiveAccess = getEffectiveTestAccess(student, selectedTestWorkspace?.status)
                const accessSource = student.access_source || 'test'
                const accessLabel = effectiveAccess === 'open' ? 'Open' : 'Closed'
                const accessTooltip =
                  accessSource === 'student'
                    ? `Access ${accessLabel.toLowerCase()} for this student`
                    : `Access ${accessLabel.toLowerCase()}, inherited from test status`
                const accessAriaLabel =
                  accessSource === 'student'
                    ? `Access ${accessLabel.toLowerCase()} for this student`
                    : `Access ${accessLabel.toLowerCase()}, inherited from test status`
                const studentLabel = student.name || student.email || 'student'
                const canToggleAccess =
                  !isDraftSelectedTest &&
                  !isReadOnly &&
                  !isCombinedTestActionsBusy
                const accessActionLabel =
                  effectiveAccess === 'open'
                    ? `Close access for ${studentLabel}`
                    : `Open access for ${studentLabel}`
                const accessActionTooltip =
                  effectiveAccess === 'open'
                    ? `Click to close access for ${studentLabel}.`
                    : selectedTestWorkspace?.status === 'draft'
                      ? 'Draft tests cannot be opened for students.'
                      : `Click to open access for ${studentLabel}.`
                const canUnsubmitStudent =
                  student.status === 'submitted' && !isDraftSelectedTest && !isReadOnly && !isCombinedTestActionsBusy
                const hasUnreviewedExit = unreviewedExitCounts[student.student_id] !== undefined
                const exitsClassName = exitsCount > 0
                  ? 'inline-flex min-w-6 cursor-help items-center justify-center rounded-badge border border-warning bg-warning-bg px-2 py-0.5 text-xs font-semibold text-warning'
                  : 'cursor-help text-text-muted'

                return (
                  <DataTableRow
                    key={student.student_id}
                    id={getTestGradingStudentRowId(student.student_id)}
                    tabIndex={-1}
                    data-test-grading-student-row=""
                    data-test-grading-student-row-id={student.student_id}
                    data-testid={`test-grading-student-row-${student.student_id}`}
                    aria-selected={isSelected}
                    className={[
                      isDraftSelectedTest ? 'cursor-default' : 'cursor-pointer transition-colors',
                      isSelected
                        ? 'border-l-2 border-l-primary bg-surface-selected shadow-sm'
                        : hasUnreviewedExit
                          ? 'border-l-2 border-l-warning bg-warning-bg hover:bg-warning-bg'
                          : 'hover:bg-surface-hover',
                    ].join(' ')}
                    style={
                      !isSelected && hasUnreviewedExit
                        ? {
                            boxShadow:
                              'inset 4px 0 0 var(--color-warning), inset 0 0 0 9999px color-mix(in srgb, var(--color-warning) 14%, transparent)',
                          }
                        : undefined
                    }
                    onClick={() => handleGradingStudentSelect(student.student_id)}
                  >
                    <TableSelectionCell
                      checked={batchSelectedIds.has(student.student_id)}
                      onChange={() => toggleBatchSelect(student.student_id)}
                      ariaLabel={`Select ${student.name || 'student'}`}
                      disabled={isDraftSelectedTest}
                      disabledTooltip={draftSelectionTooltip}
                      className="py-2"
                    />
                    <DataTableCell className="min-w-0 max-w-0 px-2 py-2 sm:px-3 lg:max-w-none">
                      {student.name ? <span className="sr-only">{student.name}</span> : null}
                      <span className="block truncate font-medium text-text-default" title={studentNameParts.firstName || undefined}>
                        {studentNameParts.firstName || '—'}
                      </span>
                      {paper.drafts.has(student.student_id) && (
                        <span className="block text-xs font-medium text-primary" title="Paper draft">
                          <ScanLine aria-hidden="true" className="h-4 w-4 sm:hidden" />
                          <span className="sr-only sm:not-sr-only sm:block sm:truncate">Paper draft</span>
                        </span>
                      )}
                    </DataTableCell>
                    <DataTableCell className="min-w-0 max-w-0 px-2 py-2 sm:px-3 lg:max-w-none">
                      <span className="block truncate font-medium text-text-default" title={studentNameParts.lastName || undefined}>
                        {studentNameParts.lastName || '—'}
                      </span>
                    </DataTableCell>
                    <DataTableCell className="px-2 py-2 sm:px-3">
                      <TestStudentAccessToggle
                        isOpen={effectiveAccess === 'open'}
                        disabled={!canToggleAccess}
                        ariaLabel={`${accessAriaLabel}. ${accessActionLabel}`}
                        tooltip={`${accessTooltip}. ${accessActionTooltip}`}
                        onToggle={() => handleStudentAccessToggle(student, effectiveAccess)}
                      />
                    </DataTableCell>
                    <DataTableCell className={cn('px-2 py-2 text-text-default sm:px-3', gradingTableStyles.secondaryColumn)}>
                      {scoreLabel === 'Ungraded' ? (
                        <Tooltip content="Open responses still need grading.">
                          <span className="cursor-help">{scoreLabel}</span>
                        </Tooltip>
                      ) : scoreLabel}
                    </DataTableCell>
                    <DataTableCell
                      className={[
                        'px-3 py-2 tabular-nums',
                        formattedLastActivity.isPm ? 'font-semibold text-text-default' : 'text-text-muted',
                      ].join(' ')}
                    >
                      <Tooltip content="Most recent recorded in-test activity time (Toronto).">
                        <span
                          className={[
                            'cursor-help',
                            formattedLastActivity.isPm ? 'font-semibold text-text-default' : 'text-text-muted',
                          ].join(' ')}
                        >
                          {formattedLastActivity.value}
                        </span>
                      </Tooltip>
                    </DataTableCell>
                    <DataTableCell className="px-3 py-2 text-xs tabular-nums">
                      <Tooltip
                        content={
                          <div className="space-y-0.5">
                            <p className="font-medium">Exits: {exitsCount}</p>
                            <p>Away/focus: {awayCount}</p>
                            <p>In-app exits: {routeExitAttempts}</p>
                            <p>Window exits: {windowUnmaximizeAttempts}</p>
                          </div>
                        }
                      >
                        <span
                          className={exitsClassName}
                          aria-label={`Exits ${exitsCount}. Away/focus ${awayCount}, in-app exits ${routeExitAttempts}, window/full-screen exits ${windowUnmaximizeAttempts}.`}
                        >
                          {exitsCount}
                        </span>
                      </Tooltip>
                    </DataTableCell>
                    <DataTableCell className={cn('px-3 py-2 text-xs text-text-muted tabular-nums', gradingTableStyles.secondaryColumn)}>
                      <Tooltip content={`Away from test route for ${awayLabel} total.`}>
                        <span
                          className="cursor-help"
                          aria-label={`Away time ${awayLabel}. Away from test route for ${awayLabel} total.`}
                        >
                          {awayLabel}
                        </span>
                      </Tooltip>
                    </DataTableCell>
                    <DataTableCell className={cn('px-2 py-2 sm:px-3', gradingTableStyles.secondaryColumn)}>
                      {student.status === 'submitted' ? (
                        <Tooltip content={canUnsubmitStudent ? `${statusMeta.label}. Click to unsubmit online work for ${studentLabel}.` : statusMeta.label}>
                          <button
                            type="button"
                            className="inline-flex min-w-5 cursor-pointer items-center justify-center rounded-control p-0.5 hover:bg-surface-hover disabled:cursor-not-allowed disabled:opacity-60"
                            aria-label={`Status ${statusMeta.label}. Mark ${studentLabel} unsubmitted`}
                            disabled={!canUnsubmitStudent}
                            onClick={(event) => {
                              event.stopPropagation()
                              setUnsubmitError('')
                              setPendingUnsubmitStudent(student)
                              setShowUnsubmitConfirm(true)
                            }}
                          >
                            <AssessmentStatusIndicator display={statusMeta} showLabel={false} />
                          </button>
                        </Tooltip>
                      ) : (
                        <Tooltip content={statusMeta.label}>
                          <span
                            className="inline-flex min-w-5 cursor-help items-center justify-center"
                            aria-label={`Status ${statusMeta.label}`}
                          >
                            <AssessmentStatusIndicator display={statusMeta} showLabel={false} />
                          </span>
                        </Tooltip>
                      )}
                    </DataTableCell>
                  </DataTableRow>
                )
              })}
            </DataTableBody>
          </DataTable>
          </TeacherWorkSurfaceTableFrame>
        </KeyboardNavigableTable>
      )}
    </div>
  )

  function openSelectedTestEditor(initialView: 'edit' | 'markdown' = 'edit') {
    if (!selectedTestWorkspace || isReadOnly) return
    setStatusActionError('')
    setTestEditorInitialView(initialView)
    navigateTestWorkspace({ testId: selectedTestWorkspace.id, mode: 'authoring', studentId: null })
    setHasPendingMarkdownImport(false)
    setShowEditModal(true)
  }

  const deleteTestAction: TeacherWorkSurfaceActionItem | null = selectedTestWorkspace ? {
    id: 'delete-test',
    label: 'Delete Test',
    icon: <Trash2 className="h-4 w-4" aria-hidden="true" />,
    onSelect: () => {
      if (onRequestDelete) {
        onRequestDelete()
        return
      }
      setPendingDeleteTest(selectedTestWorkspace)
    },
    disabled: isReadOnly || isCombinedTestActionsBusy,
    destructive: true,
  } : null

  const testUtilityActions: TeacherWorkSurfaceActionItem[] = selectedTestWorkspace && deleteTestAction ? [
    gridlinesAction,
    {
      id: 'edit-test',
      label: 'Edit Test',
      icon: <Pencil className="h-4 w-4" aria-hidden="true" />,
      onSelect: () => openSelectedTestEditor(),
      disabled: isReadOnly,
    },
    {
      id: 'edit-test-markdown',
      label: 'Edit Markdown',
      icon: <Code className="h-4 w-4" aria-hidden="true" />,
      onSelect: () => openSelectedTestEditor('markdown'),
      disabled: isReadOnly,
    },
    {
      id: 'print-test',
      label: 'Print test',
      icon: <Printer className="h-4 w-4" aria-hidden="true" />,
      onSelect: () => setPrintTest({ id: selectedTestWorkspace.id, title: selectedTestWorkspace.title }),
      disabled: isReadOnly || isDraftSelectedTest,
    },
    {
      id: 'scan-test',
      label: 'Scan answer sheets',
      icon: <ScanLine className="h-4 w-4" aria-hidden="true" />,
      onSelect: openScans,
      disabled: isReadOnly,
    },
    deleteTestAction,
  ] : []

  const workspaceModeStatus =
    activeTestGradingSaveScopeKey &&
    testGradingSaveState.scopeKey === activeTestGradingSaveScopeKey &&
    testGradingSaveState.status !== 'idle' ? (
      <span
        className={[
          'text-xs',
          testGradingSaveState.status === 'saved'
            ? 'font-medium text-success'
            : testGradingSaveState.status === 'saving'
              ? 'text-text-muted'
              : 'text-warning',
        ].join(' ')}
      >
        {testGradingSaveState.status === 'saved'
          ? 'Saved'
          : testGradingSaveState.status === 'saving'
            ? 'Saving...'
            : 'Unsaved'}
      </span>
    ) : null

  const areStudentActionsUnavailable = isDraftSelectedTest || isReadOnly || isCombinedTestActionsBusy
  const selectedStudentUtilityActions: Array<TeacherWorkSurfaceActionItem & { label: string }> = [
    {
      id: 'ai-grade-selected',
      label: `AI Grade ${batchSelectedCount} student${batchSelectedCount === 1 ? '' : 's'}`,
      icon: <Sparkles className="h-4 w-4" aria-hidden="true" />,
      disabled: areStudentActionsUnavailable,
      onSelect: () => setShowBatchGradeModal(true),
    },
    {
      id: 'unsubmit-selected',
      label: 'Unsubmit',
      icon: <RotateCcw className="h-4 w-4" aria-hidden="true" />,
      disabled: batchSelectedSubmittedCount === 0 || areStudentActionsUnavailable,
      onSelect: () => {
        setUnsubmitError('')
        setPendingUnsubmitStudent(null)
        setShowUnsubmitConfirm(true)
      },
    },
    {
      id: 'return-selected',
      label: 'Return',
      icon: <Reply className="h-4 w-4" aria-hidden="true" />,
      disabled: areStudentActionsUnavailable,
      onSelect: () => {
        if (selectedOpenAccessCount > 0) {
          setGradingError('Close selected students before returning')
          return
        }
        setShowReturnConfirm(true)
      },
    },
    {
      id: 'delete-work-selected',
      label: 'Delete Work',
      icon: <Trash2 className="h-4 w-4" aria-hidden="true" />,
      destructive: true,
      disabled: areStudentActionsUnavailable,
      onSelect: () => setPendingDeleteStudentAttemptIds(batchSelectedStudentIds),
    },
  ]

  const selectedTestControls = selectedTestWorkspace ? (
    <div
      data-testid="test-workspace-actionbar-center"
      className="flex min-w-0 flex-col items-center justify-center gap-2 sm:flex-row"
    >
      <TestPublicationControl
        test={selectedTestWorkspace}
        classroomId={classroom.id}
        apiBasePath={apiBasePath}
        onPublish={handleRequestSelectedTestPublish}
        onSaved={(saved) => applyTestSummaryPatch(saved.id, { test_date: saved.test_date })}
        onUnpublish={canOfferUnpublish ? () => { setUnpublishError(''); setShowUnpublishConfirm(true) } : undefined}
        canUnpublish={!isUnpublishUnavailable}
        allowFutureDate={selectedTestWorkspace.status === 'draft' || !isUnpublishUnavailable}
        disabled={isReadOnly || hasPendingMarkdownImport || checkingPublication || statusUpdating || isUnpublishing || isCombinedTestActionsBusy || (selectedTestWorkspace.status === 'draft' && (selectedTestWorkspace.stats.questions_count || 0) < 1)}
      />
      <div role="toolbar" aria-label="Test grading actions" className="flex max-w-full items-center justify-center gap-2">
        <TeacherWorkSurfaceActionCluster className="gap-0 overflow-hidden p-0">
          <span className="whitespace-nowrap pl-2 text-xs font-medium text-text-muted">
            <span className="lg:hidden">All</span>
            <span className="hidden lg:inline">Whole class</span>
          </span>
          <TeacherWorkSurfaceIconButton
            ariaLabel="Open All"
            tooltip="Open access for all students"
            icon={<Unlock className="h-4 w-4 text-success" aria-hidden="true" />}
            variant="ghost"
            className="rounded-r-none"
            disabled={isOpenAllDisabled}
            onClick={() => handleAllAccessAction('open')}
          />
          <TeacherWorkSurfaceIconButton
            ariaLabel="Close All"
            tooltip="Close access for all students"
            icon={<Lock className="h-4 w-4 text-danger" aria-hidden="true" />}
            variant="ghost"
            className="rounded-l-none border-l border-border"
            disabled={isCloseAllDisabled}
            onClick={() => handleAllAccessAction('closed')}
          />
        </TeacherWorkSurfaceActionCluster>
        <Tooltip content={draftStudentActionsTooltip} disabled={!isDraftSelectedTest}>
          <span
            role={isDraftSelectedTest ? 'note' : undefined}
            aria-label={isDraftSelectedTest ? draftStudentActionsTooltip : undefined}
            tabIndex={isDraftSelectedTest ? 0 : undefined}
            className="inline-flex rounded-control focus:outline-none focus-visible:ring-foundation focus-visible:ring-focus"
          >
            <TeacherWorkSurfaceMenuButton
              label={(
                <span className="inline-flex items-center gap-2 whitespace-nowrap">
                  <span>{batchSelectedCount > 0 ? `${batchSelectedCount} selected` : 'Student actions'}</span>
                  <ChevronDown className="h-4 w-4" aria-hidden="true" />
                </span>
              )}
              items={selectedStudentUtilityActions}
              disabled={batchSelectedCount === 0 || areStudentActionsUnavailable}
              variant="secondary"
              size="sm"
              className="w-36"
              menuPlacement="down"
              menuAlign="end"
              menuAriaLabel="Selected student actions"
              buttonProps={{
                'aria-label': batchSelectedCount > 0
                  ? `Student actions for ${batchSelectedCount} selected`
                  : 'Student actions (select students to enable)',
              }}
            />
          </span>
        </Tooltip>
      </div>
    </div>
  ) : null

  const selectedLabel = selectedTestWorkspace
    ? assessmentLabel(getDisplayAssessmentTitle(selectedTestWorkspace.title, 'Untitled Test'), codes.get(selectedTestWorkspace.id))
    : ''
  const selectedTestContext = selectedTestWorkspace ? (
    <div className="flex w-full min-w-0 items-center gap-2">
      <Button
        type="button"
        variant="ghost"
        size="sm"
        aria-label={`Edit ${selectedLabel}`}
        title={selectedLabel}
        disabled={isReadOnly}
        onClick={() => openSelectedTestEditor()}
        className="group/title h-11 min-h-11 min-w-11 flex-1 justify-start px-2 text-left text-lg font-medium text-text-default sm:text-xl"
      >
        <AssessmentTitle title={getDisplayAssessmentTitle(selectedTestWorkspace.title, 'Untitled Test')} code={codes.get(selectedTestWorkspace.id)} />
        {!isReadOnly && (
          <Pencil className="ml-auto h-4 w-4 shrink-0 text-text-muted opacity-0 transition-opacity duration-fast ease-standard group-hover/title:opacity-100 group-focus-visible/title:opacity-100 motion-reduce:transition-none" aria-hidden="true" />
        )}
      </Button>
      {workspaceModeStatus}
    </div>
  ) : workspaceModeStatus

  const selectedTestUtilities = deleteTestAction ? (
    <div className="flex items-center" data-testid="test-workspace-trailing-actions">
      <TeacherWorkSurfaceIconMenuButton
        ariaLabel="More actions"
        tooltip="More actions"
        variant="ghost"
        icon={<EllipsisVertical className="h-4 w-4" aria-hidden="true" />}
        items={testUtilityActions}
        menuAriaLabel="Test actions"
      />
    </div>
  ) : null

  const testGradingSaveAnnouncement =
    activeTestGradingSaveScopeKey && testGradingSaveState.scopeKey === activeTestGradingSaveScopeKey
      ? testGradingSaveState.status === 'saved'
        ? 'Grades saved'
        : testGradingSaveState.status === 'saving'
          ? 'Saving grades'
          : testGradingSaveState.status === 'unsaved'
            ? 'Unsaved grade changes'
            : ''
      : ''

  const testAiPollUnavailable = unavailableTestAiPollKey === `${selectedTestId}:${activeTestAiRunId}`
  const activeTestGradingMessage =
    workspaceState === 'selected' && selectedWorkspaceTab === 'grading'
      ? hasActiveTestAiRun && activeTestAiRun && !testAiPollUnavailable
        ? `Grading ${Math.min(activeTestAiRun.processed_count, activeTestAiRun.queued_response_count)} of ${activeTestAiRun.queued_response_count} answer${activeTestAiRun.queued_response_count === 1 ? '' : 's'}…`
        : isBatchAutoGrading
          ? 'Starting grading…'
          : isBatchReturning
            ? 'Returning work…'
            : isBatchUnsubmitting
              ? 'Unsubmitting attempts…'
            : isBatchUpdatingAccess
                ? 'Updating access…'
                : isDeletingStudentAttempt
                  ? 'Deleting student test…'
                  : ''
      : ''
  useOverlayMessage(!!activeTestGradingMessage, activeTestGradingMessage, { tone: 'loading' })

  useEffect(() => {
    if (!gradingInfo) return
    if (workspaceState === 'selected' && selectedWorkspaceTab === 'grading' && !activeTestGradingMessage) {
      showMessage({ text: gradingInfo, tone: 'info' })
    }
    setGradingInfo('')
  }, [
    activeTestGradingMessage,
    gradingInfo,
    selectedWorkspaceTab,
    showMessage,
    workspaceState,
  ])

  const primaryContent = workspaceState === 'selected' ? (
    <TeacherWorkSurfaceContextBar
      ariaLabel="Test grading controls"
      testId="test-grading-context-bar"
      className="py-2 sm:py-1"
      context={selectedTestContext}
      contextClassName="col-span-3 row-start-1 w-full max-w-full justify-self-stretch overflow-visible sm:col-span-1 sm:col-start-1 sm:row-start-1"
      primary={selectedTestControls}
      primaryClassName="col-start-2 row-start-2 sm:row-start-1"
      actions={selectedTestUtilities}
      trailingClassName="col-start-3 row-start-2 self-start overflow-visible sm:row-start-1 sm:self-center"
    />
  ) : (
    <TeacherWorkSurfaceContextBar
      ariaLabel="Test actions"
      actions={(
        <TeacherWorkSurfaceIconMenuButton
          ariaLabel="More actions"
          tooltip="More actions"
          icon={<EllipsisVertical className="h-4 w-4" aria-hidden="true" />}
          variant="ghost"
          menuAriaLabel="Tests list actions"
          items={[
            {
              id: 'reverse-test-order',
              label: 'Reverse order',
              icon: <ArrowDownUp className="h-4 w-4" aria-hidden="true" />,
              checked: reverseTestOrder,
              disabled: isReorderingTests,
              checkedRole: 'menuitemcheckbox',
              onSelect: () => setReverseTestOrder((prev) => !prev),
            },
            {
              id: 'edit-tests',
              label: 'Edit Tests',
              icon: <Pencil className="h-4 w-4" aria-hidden="true" />,
              checked: testEditMode,
              checkedRole: 'menuitemcheckbox',
              onSelect: () => setTestEditMode((prev) => !prev),
              disabled: isReadOnly,
            },
            {
              id: 'edit-tests-markdown',
              label: 'Edit Markdown',
              icon: <Code className="h-4 w-4" aria-hidden="true" />,
              onSelect: () => setShowMarkdownTestPicker(true),
              disabled: isReadOnly || !hasTestsSnapshot || visibleTests.length === 0,
            },
          ]}
        />
      )}
      trailingClassName="overflow-visible"
      primary={
        <TeacherWorkSurfaceActionCluster>
          <BlueprintDraftButton onClick={() => setIsBlueprintDraftOpen(true)} disabled={isReadOnly || loading} />
          <Button type="button" size="sm" aria-label="Create test" onClick={handleNewTest}
            loading={isCreatingTest} disabled={isReadOnly || loading}>
            {!isCreatingTest && <Plus className="h-4 w-4" aria-hidden="true" />}
            Create test
          </Button>
        </TeacherWorkSurfaceActionCluster>
      }
    />
  )

  const feedback = (
    <>
      {statusActionError
      && workspaceState === 'selected'
      && !showEditModal
      && selectedWorkspaceTab !== 'authoring' ? (
        <div className="rounded-md border border-danger bg-danger-bg px-3 py-2 text-sm text-danger">
          {statusActionError}
        </div>
      ) : null}
      {hasPendingMarkdownImport && workspaceState === 'selected' ? (
        <div className="rounded-md border border-warning bg-warning-bg px-3 py-2 text-sm text-warning">
          Apply or undo markdown changes before previewing or changing the test status.
        </div>
      ) : null}
      {gradingError && workspaceState === 'selected' && selectedWorkspaceTab === 'grading' ? (
        <div className="rounded-md border border-danger bg-danger-bg px-3 py-2 text-sm text-danger">
          {gradingError}
        </div>
      ) : null}
    </>
  )

  const testListContent = visibleTests.length === 0 ? (
    <EmptyState
      title="No tests yet"
      description="Create a test to get started."
      tone="muted"
      className="mx-auto w-full max-w-3xl"
    />
  ) : (
    <DndContext
      sensors={testSortSensors}
      collisionDetection={closestCenter}
      onDragStart={() => { testDragActiveRef.current = true }}
      onDragCancel={() => { testDragActiveRef.current = false }}
      onDragEnd={(event) => {
        testDragActiveRef.current = false
        void handleTestDragEnd(event)
      }}
    >
      <SortableContext
        items={displayedTests.map((test) => test.id)}
        strategy={verticalListSortingStrategy}
      >
        <TeacherWorkItemList className="space-y-2">
          {displayedTests.map((test) => (
            <TeacherTestCard
              key={test.id}
              today={today}
              test={test}
              gradebookCode={codes.get(test.id)}
              isReadOnly={isReadOnly}
              isDragDisabled={isReorderingTests}
              editMode={testEditMode}
              onSelect={() => handleOpenTest(test)}
              onRequestPreview={() => handleOpenSavedTestPreview({ testId: test.id, title: test.title })}
              onRequestDelete={() => setPendingDeleteTest(test)}
            />
          ))}
        </TeacherWorkItemList>
      </SortableContext>
    </DndContext>
  )

  const summaryContent = !hasTestsSnapshot && summaryTests && summaryTests.length > 0 ? (
    <div className="space-y-3">
      {testsLoadError ? (
        <div role="alert" className="flex flex-wrap items-center justify-between gap-3 rounded-md border border-danger bg-danger-bg px-3 py-2 text-sm text-danger">
          <span>Test statistics could not be loaded.</span>
          <Button type="button" variant="secondary" size="sm" onClick={handleRetryTests}>Retry</Button>
        </div>
      ) : <RefreshingIndicator label="Loading test statistics" />}
      <DndContext>
        <SortableContext items={(displayedSummaryTests ?? []).map(test => test.id)} strategy={verticalListSortingStrategy}>
          <TeacherWorkItemList className="space-y-2">
            {(displayedSummaryTests ?? []).map(test => (
              <TeacherTestCard key={test.id} today={today} test={test} gradebookCode={codes.get(test.id)} statsPending statsUnavailable={!!testsLoadError} isReadOnly editMode={false}
                onSelect={() => {}} onRequestPreview={() => handleOpenSavedTestPreview({ testId: test.id, title: test.title })}
                onRequestDelete={() => {}} />
            ))}
          </TeacherWorkItemList>
        </SortableContext>
      </DndContext>
    </div>
  ) : !hasTestsSnapshot ? (
    testsLoadError ? (
      <PageState
        kind="error"
        title="Tests unavailable"
        description="Pika couldn't load this classroom's tests. Nothing was changed."
        compact
        action={<Button type="button" onClick={handleRetryTests}>Retry</Button>}
      />
    ) : (
      <PageState kind="loading" title="Loading tests" compact />
    )
  ) : (
    <div className="space-y-3">
      {loading ? <RefreshingIndicator label="Refreshing tests" /> : null}
      {testsLoadError ? (
        <div
          role="alert"
          className="flex flex-wrap items-center justify-between gap-3 rounded-md border border-danger bg-danger-bg px-3 py-2 text-sm text-danger"
        >
          <span>Tests could not be refreshed. Showing the last loaded list.</span>
          <Button type="button" variant="secondary" size="sm" onClick={handleRetryTests}>
            Retry
          </Button>
        </div>
      ) : null}
      {testListContent}
    </div>
  )

  const gradingInspector = selectedTest && selectedStudentId && !isDraftSelectedTest ? (
    <>
      {/* Keep pending online edits and in-flight saves alive across paper selections. */}
      <div hidden={!!paperDraft}>
        <TestStudentGradingPanel
          testId={selectedTest.id}
          selectedStudentId={paperDraft ? null : selectedStudentId}
          apiBasePath={apiBasePath}
          refreshToken={testGradingPanelRefreshToken}
          resultsReader={resultsReader}
          onSaveStateChange={handleTestGradingSaveStateChange}
        />
      </div>
      {paperDraft && <PaperBookletReview
        key={paperDraft.key}
        inline
        draftSession={paperDraft.draftSession}
        base={`${apiBasePath}/${selectedTest.id}/paper/scans`}
        batchId={paperDraft.batchId}
        version={paperDraft.version}
        booklet={{ ...paperDraft, imported: false }}
        studentName={gradingStudents.find(row => row.student_id === selectedStudentId)?.name || 'Student'}
        onReload={() => refreshPaperGrades(selectedTest.id)}
        onImported={() => refreshPaperGrades(selectedTest.id)}
      />}
    </>
  ) : null
  const isTestEditorOpen = !!selectedTestWorkspace && (showEditModal || selectedWorkspaceTab === 'authoring')
  const handleCloseTestEditor = useCallback(() => {
    setNewlyCreatedTestId(null)
    setStatusActionError('')
    setShowEditModal(false)
    setTestEditorInitialView('edit')
    setHasPendingMarkdownImport(false)
    if (selectedTestId && selectedWorkspaceTab === 'authoring') {
      navigateTestWorkspace({ testId: selectedTestId, mode: 'grading', studentId: null }, { replace: true })
    }
  }, [navigateTestWorkspace, selectedTestId, selectedWorkspaceTab])
  const handleDiscardPristineTest = useCallback(async (
    draftVersion: number,
    testUpdatedAt: string,
  ): Promise<boolean> => {
    if (!selectedTestWorkspace || newlyCreatedTestId !== selectedTestWorkspace.id) return false

    try {
      const response = await fetch(`${apiBasePath}/${selectedTestWorkspace.id}/discard-pristine`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          expected_draft_version: draftVersion,
          expected_test_updated_at: testUpdatedAt,
        }),
      })
      const data = await response.json().catch(() => ({}))
      if (!response.ok) {
        throw new Error(data.error || 'Failed to discard empty Test')
      }

      setTests((prev) => data.discarded
        ? prev.filter((test) => test.id !== selectedTestWorkspace.id)
        : prev.map((test) => (
            test.id === selectedTestWorkspace.id && data.test
              ? withDefaultTestStats({ ...test, ...data.test })
              : test
          )))
      setNewlyCreatedTestId(null)
      setSelectedTestDraftSummary(null)
      setShowEditModal(false)
      setTestEditorInitialView('edit')
      setHasPendingMarkdownImport(false)
      clearTestWorkspace({ replace: true })
      window.dispatchEvent(
        new CustomEvent(TEACHER_TESTS_UPDATED_EVENT, { detail: { classroomId: classroom.id } })
      )
      return true
    } catch (error: any) {
      setStatusActionError(error?.message || 'Failed to discard empty Test')
      return false
    }
  }, [
    apiBasePath,
    classroom.id,
    clearTestWorkspace,
    newlyCreatedTestId,
    selectedTestWorkspace,
    setTests,
  ])

  function refreshPaperGrades(testId: string) {
    resultsReader.invalidate(`${apiBasePath}/${testId}/results`)
    setTestGradingPanelRefreshToken(previous => previous + 1)
    invalidateGradebookForClassroom(classroom.id)
    onTestGradingDataRefresh?.()
    if (selectedWorkspaceTab === 'grading') void loadGradingRows({ fresh: true, preserveRows: true })
  }

  const workspaceContent = !hasTestsSnapshot ? (
    testsLoadError ? (
      <PageState
        kind="error"
        title="Tests unavailable"
        description="Pika couldn't load this classroom's tests. Nothing was changed."
        compact
        action={<Button type="button" onClick={handleRetryTests}>Retry</Button>}
      />
    ) : (
      <PageState kind="loading" title="Loading tests" compact />
    )
  ) : !selectedTest ? (
    <div className="flex flex-1 justify-center py-12">
      <Spinner size="lg" />
    </div>
  ) : (
    <TeacherWorkspaceSplit
      className="flex-1"
      splitVariant="gapped"
      animateInspector
      primary={
        <div className="flex min-h-0 flex-1 flex-col">
          {!isReadOnly && !isDraftSelectedTest && !scanTest && !printTest && (
            <PaperReviewSetting key={selectedTest.id} testId={selectedTest.id} onAvailability={paper.onPaperAvailable} />
          )}
          {(paper.failed || paper.needsReview) && <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border px-3 py-2 text-sm text-text-default">
            {paper.failed ? <>Couldn’t load paper drafts.<Button size="sm" variant="ghost" onClick={paper.reload}>Retry</Button></>
              : <>Some scans need review.<Button size="sm" variant="ghost" onClick={openScans}>Review scans</Button></>}
          </div>}
          {gradingTable}
        </div>
      }
      inspector={gradingInspector ? (
        <TestWorkspacePaneFrame>
          <div
            className="h-full min-h-0 min-w-0 flex-1 overflow-x-hidden overflow-y-auto scrollbar-hover"
            data-testid="test-grading-inspector-scroll-pane"
          >
            {gradingInspector}
          </div>
        </TestWorkspacePaneFrame>
      ) : undefined}
      inspectorWidth={gradingInspectorWidth}
      inspectorCollapsed={false}
      onInspectorWidthChange={setGradingInspectorWidth}
      dividerLabel="Resize grading and student response panes"
      primaryClassName="flex min-h-0 flex-col rounded-lg bg-surface"
      inspectorClassName="flex min-h-0 flex-col rounded-lg bg-surface"
      minPrimaryPx={420}
      minInspectorPx={360}
    />
  )

  return (
    <>
      <span
        data-testid="teacher-test-grading-save-status"
        className="sr-only"
        aria-live="polite"
        aria-atomic="true"
      >
        {testGradingSaveAnnouncement}
      </span>
      <div
        ref={testsRegionRef}
        role="region"
        aria-label="Tests"
        tabIndex={-1}
        className="h-full min-h-0 focus:outline-none"
      >
        <TeacherWorkSurfaceShell
          state={workspaceState === 'selected' ? 'workspace' : 'summary'}
          primary={primaryContent}
          feedback={feedback}
          summary={summaryContent}
          workspace={workspaceContent}
          actionBarClassName={workspaceState === 'selected' ? 'relative z-local-menu pb-0' : undefined}
          contentClassName={workspaceState === 'selected' ? 'pt-1' : undefined}
          workspaceFrame="standalone"
          workspaceFrameClassName="workspace-entry min-h-[360px] border-0 bg-page"
        />
      </div>

      <DialogPanel
        isOpen={showMarkdownTestPicker && workspaceState === 'list' && !isReadOnly}
        onClose={() => setShowMarkdownTestPicker(false)}
        ariaLabelledBy="markdown-test-picker-title"
        maxWidth="max-w-lg"
        className="p-4"
      >
        <h2 id="markdown-test-picker-title" className="text-base font-semibold text-text-default">
          Edit test in Markdown
        </h2>
        <div className="mt-3 flex flex-col gap-2 overflow-y-auto">
          {visibleTests.map((test) => (
            <Button
              key={test.id}
              variant="secondary"
              className="justify-start whitespace-normal text-left"
              onClick={() => {
                if (isReadOnly) return
                setShowMarkdownTestPicker(false)
                setTestEditorInitialView('markdown')
                setHasPendingMarkdownImport(false)
                navigateTestWorkspace({ testId: test.id, mode: 'authoring', studentId: null })
                setShowEditModal(true)
              }}
            >
              <AssessmentTitle title={test.title} code={codes.get(test.id)} />
            </Button>
          ))}
        </div>
        <div className="mt-4 flex justify-end">
          <Button variant="secondary" onClick={() => setShowMarkdownTestPicker(false)}>Cancel</Button>
        </div>
      </DialogPanel>

      {printTest && selectedTestId === printTest.id && !isReadOnly && !isDraftSelectedTest && (
        <PrintTestDialog key={`${classroom.id}:${printTest.id}`} testId={printTest.id} title={printTest.title} initialCopies={Math.max(1, Math.min(100, selectedTestWorkspace?.stats.total_students || 1))} onClose={() => setPrintTest(null)} />
      )}

      <ConfirmDialog
        isOpen={!!discardForScan && discardForScan === selectedTest?.id}
        title="Discard unsaved paper grades?"
        description="Opening scan review discards unsaved paper corrections in this Test. Cancel to save them first."
        confirmLabel="Discard and open scans"
        confirmVariant="danger"
        onCancel={() => setDiscardForScan(null)}
        onConfirm={() => {
          setDiscardForScan(null)
          if (!selectedTest || selectedTest.id !== discardForScan || isReadOnly) return
          paper.discardEdits()
          setScanTest({ id: selectedTest.id, title: selectedTest.title })
        }}
      />
      {scanTest && selectedTestId === scanTest.id && !isReadOnly && (
        <PaperScanDialog key={`${classroom.id}:${scanTest.id}`} testId={scanTest.id} overlaps={paper.overlaps} title={scanTest.title} onClose={() => { setScanTest(null); paper.reload() }}
          onBatchImported={() => refreshPaperGrades(scanTest.id)}
          onImported={(studentId) => {
            refreshPaperGrades(scanTest.id)
            setScanTest(null)
            navigateTestWorkspace({ testId: scanTest.id, mode: 'grading', studentId })
          }} />
      )}

      <TeacherTestAuthoringDialog
        classroomName={classroom.title}
        isOpen={isTestEditorOpen}
        initialView={testEditorInitialView}
        test={selectedTestWorkspace}
        classroomId={classroom.id}
        apiBasePath={apiBasePath}
        hasPendingMarkdownImport={hasPendingMarkdownImport}
        publicationError={statusActionError}
        onClose={handleCloseTestEditor}
        onRequestDelete={!isReadOnly && selectedTestWorkspace ? () => { setStatusActionError(''); setPendingDeleteTest(selectedTestWorkspace) } : undefined}
        discardPristineOnClose={newlyCreatedTestId === selectedTestWorkspace?.id}
        onDiscardPristine={handleDiscardPristineTest}
        onDraftSummaryChange={handleSelectedTestDraftSummaryChange}
        onTestUpdate={(update) => {
          if (update) {
            applySelectedTestDraftSummary(update)
            return
          }
          void loadTests()
        }}
        onPendingMarkdownImportChange={setHasPendingMarkdownImport}
        onRequestPreview={handleOpenSavedTestPreview}
        onRequestPublish={handleRequestSelectedTestPublish}
        onTestDateSaved={(saved) => applyTestSummaryPatch(saved.id, { test_date: saved.test_date })}
        onRequestUnpublish={canOfferUnpublish ? () => { setUnpublishError(''); setShowUnpublishConfirm(true) } : undefined}
        canUnpublish={!isAuthoringUnpublishUnavailable}
      />

      <ConfirmDialog
        isOpen={showBatchGradeModal}
        title={`AI grade ${batchAutoGradePreflight.selectedCount} student${batchAutoGradePreflight.selectedCount === 1 ? '' : 's'}`}
        description="Saved work from unfinished attempts will be closed to editing before grading. This will overwrite existing grade, comments and teacher edits."
        confirmLabel="AI grade"
        confirmVariant="danger"
        isConfirmDisabled={isBatchAutoGrading || hasActiveTestAiRun}
        onCancel={() => setShowBatchGradeModal(false)}
        onConfirm={() => {
          setShowBatchGradeModal(false)
          void gradingBatch.start('all', batchSelectedStudentIds)
        }}
      />

      <ConfirmDialog
        isOpen={!!pendingDeleteTest}
        title="Delete test?"
        errorMessage={statusActionError || undefined}
        description="This permanently removes the test and responses."
        confirmLabel={isDeletingTest ? 'Deleting...' : 'Delete'}
        cancelLabel="Cancel"
        confirmVariant="danger"
        isConfirmDisabled={isDeletingTest}
        isCancelDisabled={isDeletingTest}
        onCancel={() => setPendingDeleteTest(null)}
        onConfirm={() => {
          void handleDeleteTest()
        }}
      />

      <ConfirmDialog
        isOpen={showPublishConfirm}
        title="Publish test?"
        description="Test will remain locked to students."
        confirmLabel={statusUpdating ? 'Publishing...' : 'Publish'}
        cancelLabel="Cancel"
        isConfirmDisabled={statusUpdating}
        isCancelDisabled={statusUpdating}
        onCancel={() => {
          setPublicationDraftVersion(null)
          setShowPublishConfirm(false)
        }}
        onConfirm={() => handleSelectedTestPublish()}
      />

      <ConfirmDialog
        isOpen={showUnpublishConfirm}
        title="Return test to draft?"
        description="Students will no longer see this test."
        confirmLabel={isUnpublishing ? 'Returning…' : 'Return to draft'}
        cancelLabel="Cancel"
        errorMessage={unpublishError}
        isConfirmDisabled={isUnpublishing}
        isCancelDisabled={isUnpublishing}
        onCancel={() => { if (!isUnpublishing) { setShowUnpublishConfirm(false); setUnpublishError('') } }}
        onConfirm={handleSelectedTestUnpublish}
      />

      <ConfirmDialog
        isOpen={showCloseAccessConfirm}
        title={`Close access for ${closeAccessConfirmCount} student(s)?`}
        description="Blocks access. Saved work stays available for grading."
        confirmLabel={isBatchUpdatingAccess ? 'Closing...' : 'Close Access'}
        cancelLabel="Cancel"
        errorMessage={gradingError || undefined}
        isConfirmDisabled={isBatchUpdatingAccess}
        isCancelDisabled={isBatchUpdatingAccess}
        onCancel={() => {
          setShowCloseAccessConfirm(false)
          setPendingCloseAccessStudentIds(null)
        }}
        onConfirm={() => {
          void handleBatchStudentAccess('closed', {
            studentIds: pendingCloseAccessStudentIds ?? allStudentIds,
          })
        }}
      />

      <ConfirmDialog
        isOpen={!!pendingOpenAccessStudentIds}
        title={`Open access for ${openAccessConfirmCount} student(s)?`}
        description="Allows students to start or continue. Submission state is unchanged."
        confirmLabel={isBatchUpdatingAccess ? 'Opening...' : 'Open Access'}
        cancelLabel="Cancel"
        errorMessage={gradingError || undefined}
        isConfirmDisabled={isBatchUpdatingAccess}
        isCancelDisabled={isBatchUpdatingAccess}
        onCancel={() => setPendingOpenAccessStudentIds(null)}
        onConfirm={() => {
          void handleBatchStudentAccess('open', {
            studentIds: pendingOpenAccessStudentIds ?? allStudentIds,
          })
        }}
      />

      <ConfirmDialog
        isOpen={showUnsubmitConfirm}
        title={unsubmitConfirmTitle}
        description="Unsubmit applies to online attempts only. It keeps draft answers and clears submitted status, return status, and finalized grades. Students keep their current access."
        errorMessage={unsubmitError}
        confirmLabel={isBatchUnsubmitting ? 'Unsubmitting...' : 'Mark Unsubmitted'}
        cancelLabel="Cancel"
        isConfirmDisabled={isBatchUnsubmitting}
        isCancelDisabled={isBatchUnsubmitting}
        onCancel={() => {
          setShowUnsubmitConfirm(false)
          setPendingUnsubmitStudent(null)
        }}
        onConfirm={() => {
          void handleBatchUnsubmit()
        }}
      />

      <ConfirmDialog
        isOpen={!!pendingDeleteStudentAttemptIds}
        title={`Delete ${pendingDeleteStudentAttemptIds?.length || 0} selected test work item${pendingDeleteStudentAttemptIds?.length === 1 ? '' : 's'}?`}
        description="Deletes answers, grades, and focus history. Access is unchanged."
        confirmLabel={isDeletingStudentAttempt ? 'Deleting...' : 'Delete Work'}
        confirmVariant="danger"
        cancelLabel="Cancel"
        isConfirmDisabled={isDeletingStudentAttempt}
        isCancelDisabled={isDeletingStudentAttempt}
        onCancel={() => setPendingDeleteStudentAttemptIds(null)}
        onConfirm={() => {
          void handleDeleteSelectedStudentAttempts()
        }}
      />

      <ClassroomBlueprintDraftDialog
        isOpen={isBlueprintDraftOpen}
        classroomId={classroom.id}
        target="tests"
        onClose={() => setIsBlueprintDraftOpen(false)}
        onCreated={({ test }) => {
          if (test) handleTestCreated(test)
        }}
      />

      <ConfirmDialog
        isOpen={showReturnConfirm}
        title={`Return work to ${batchSelectedCount} ${batchSelectedCount === 1 ? 'student' : 'students'}?`}
        description={`Students will see their results. They can’t edit or resubmit returned work.${returnWarning}`}
        confirmLabel={
          isBatchReturning
            ? 'Returning...'
            : 'Return'
        }
        cancelLabel="Cancel"
        isConfirmDisabled={isBatchReturning}
        isCancelDisabled={isBatchReturning}
        onCancel={() => setShowReturnConfirm(false)}
        onConfirm={() => {
          void handleBatchReturn()
        }}
      />
    </>
  )
}
