'use client'

import { useTorontoToday } from '@/hooks/use-toronto-today'

import { AssessmentTitle } from '@/components/gradebook/AssessmentTitle'
import { assignmentCodes, assessmentLabel } from '@/lib/assignment-labels'
import { invalidateAssignmentLists } from '@/lib/calendar-assignments'
import { ClassworkConflictDialog, useClassworkSaveConflict } from '@/components/creation/ClassworkSaveConflict'
import { isClassworkSaveConflict } from '@/lib/classwork-save-conflict'

import { ClassworkTypeIcon } from '@/components/ClassworkTypeIcon'
import { useStudentTableGridlines } from '@/hooks/useStudentTableGridlines'
import { usePersistentBoolean } from '@/hooks/usePersistentBoolean'

import { startAiGradingRunPolling } from '@/lib/ai-grading-run-poll'
import { useRepoLightBatchController } from '@/hooks/useRepoLightBatchController'
import type { AssignmentGradeApplyTarget } from '@/lib/validations/assignment-grading'
import { repoLightContextReplySchema, type RepoLightContextReply } from '@/lib/validations/repolight'

import { useCallback, useMemo, useState, useEffect, useId, useRef, type MouseEvent } from 'react'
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
  useSortable,
  verticalListSortingStrategy,
} from '@dnd-kit/sortable'
import { CSS } from '@dnd-kit/utilities'
import {
  ArrowDownUp,
  ChevronDown,
  Code,
  Copy,
  EllipsisVertical,
  GripVertical,
  Lock,
  Pencil,
  Plus,
  Reply,
  Sparkles,
  Trash2,
  Unlock,
} from 'lucide-react'
import { CircularProgress, Button, ConfirmDialog, DialogPanel, PageState, RefreshingIndicator, SplitButton, TableSelectionCheckbox, Tooltip, useAppMessage, useOverlayMessage } from '@/ui'
import { MaterialCreationDialog } from '@/components/materials/MaterialCreationDialog'
import { getMaterialMarkdownDraft } from '@/lib/material-markdown'
import { postDateInputSchema } from '@/lib/validations/post-date'
import { isGeneratedAssessmentTitle } from '@/lib/assessment-titles'
import { AssignmentWorkspaceViewToggle } from '@/components/assignment-workspace/AssignmentWorkspaceViewToggle'
import { useTableSelection } from '@/hooks/useTableSelection'
import { Spinner } from '@/components/Spinner'
import { AssignmentPreview } from '@/components/AssignmentDraftControls'
import { getAssignmentInstructionsMarkdown } from '@/lib/assignment-instructions'
import { formatDateInToronto } from '@/lib/timezone'
import { AssignmentModal } from '@/components/AssignmentModal'
import { BlueprintDraftButton } from './BlueprintDraftButton'
import { ClassroomBlueprintDraftDialog } from '@/components/ClassroomBlueprintDraftDialog'
import { isInboxSubmission } from '@/lib/reviewed-return'
import { AssignmentReturnReviewDialog } from '@/components/assignment-workspace/AssignmentReturnReviewDialog'
import { SortableAssignmentCard } from '@/components/SortableAssignmentCard'
import { SortableSurveyCard } from '@/components/surveys/SortableSurveyCard'
import { CreationModalShell } from '@/components/creation/CreationModalShell'
import { SurveySnapshotWorkspace } from '@/components/surveys/TeacherSurveyWorkspace'
import { TeacherSurveyResultsPane } from '@/components/surveys/TeacherSurveyResultsPane'
import { ASSIGNMENT_GRADING_BATCH_LIMIT } from '@/lib/assignment-grading-limits'
import { groupAssignmentRows, reviewTargets, type ReviewGroup } from '@/lib/assignment-review'
import {
  ReviewActions,
  ReviewGradeDialog,
  ReviewGroupMenu,
  ReviewPager,
  type ReviewConfirmation,
} from '@/components/assignment-workspace/AssignmentReviewControls'
import {
  TeacherAssignmentStudentTable,
  type TeacherAssignmentStudentRow,
} from '@/components/assignment-workspace/TeacherAssignmentStudentTable'
import {
  TeacherStudentWorkPanel,
  type TeacherAssignmentGradePersistenceState,
  type TeacherAssignmentWorkReadState,
  type TeacherAssignmentGradeTemplate,
} from '@/components/TeacherStudentWorkPanel'
import { TeacherWorkSurfaceContextBar } from '@/components/teacher-work-surface/TeacherWorkSurfaceContextBar'
import {
  TeacherWorkSurfaceActionCluster,
  TeacherWorkSurfaceIconMenuButton,
  TeacherWorkSurfaceMenuButton,
  type TeacherWorkSurfaceActionItem,
} from '@/components/teacher-work-surface/TeacherWorkSurfaceActionCluster'
import { TeacherWorkSurfaceShell } from '@/components/teacher-work-surface/TeacherWorkSurfaceShell'
import { TeacherWorkspaceSplit } from '@/components/teacher-work-surface/TeacherWorkspaceSplit'
import { TeacherWorkItemList } from '@/components/teacher-work-surface/TeacherWorkItemList'
import { TeacherWorkItemCardFrame } from '@/components/teacher-work-surface/TeacherWorkItemCardFrame'
import {
} from '@/components/PageLayout'
import {
  calculateAssignmentStatus,
  getAssignmentRubricState,
  isAssignmentScheduledForFuture,
  isAssignmentAlreadyReturnedWithoutResubmission,
} from '@/lib/assignments'
import { useAssignmentGradingLayout } from '@/hooks/use-assignment-grading-layout'
import { useScrollPositionMemory } from '@/hooks/useScrollPositionMemory'
import {
  ASSIGNMENT_GRADING_LAYOUT,
  getAssignmentSplitPaneViewSessionKey,
  getAssignmentWorkspaceStudentCookieName,
  getDefaultAssignmentSplitPaneView,
  parseAssignmentSplitPaneView,
  parseAssignmentWorkspaceStudentId,
  type AssignmentSplitPaneView,
  type AssignmentWorkspaceMode,
} from '@/lib/assignment-grading-layout'
import { buildOrderedClassworkItems } from '@/lib/classwork-order'
import { invalidateClassworkLists, saveCreatedClassworkPlacement } from '@/lib/created-classwork-placement'
import type {
  Classroom,
  Assignment,
  AssignmentAiGradingRunSummary,
  AssignmentStats,
  AssignmentStatus,
  ClassworkMaterial,
  Survey,
  SurveyWithStats,
  TiptapContent,
} from '@/types'
import {
  TEACHER_ASSIGNMENTS_SELECTION_EVENT,
  TEACHER_ASSIGNMENTS_UPDATED_EVENT,
  TEACHER_GRADE_UPDATED_EVENT,
  type TeacherGradeUpdatedEventDetail,
} from '@/lib/events'
import { applyDirection, compareByNameFields, toggleSort as toggleSortState } from '@/lib/table-sort'
import type { SortDirection } from '@/lib/table-sort'
import { fetchCachedJSON, fetchJSON, fetchJSONWithCache, invalidateCachedJSON, invalidateCachedJSONMatching, peekCachedJSON, peekPendingCachedJSON, primeCachedJSON, beginCachedJSONRead, endCachedJSONRead } from '@/lib/request-cache'
import { ApiError } from '@/lib/api-error'
import { useClassDays } from '@/hooks/useClassDays'
import { CLASSWORK_MATERIALS_UPDATED_EVENT } from '@/lib/events'
import { isScheduleIsoInFuture } from '@/lib/scheduling'
import { formatInTimeZone } from 'date-fns-tz'
import { invalidateGradebookForClassroom } from '@/lib/gradebook-cache'
import { readCookie, writeCookie } from '@/lib/cookies'
import { safeSessionGetJson, safeSessionSetJson } from '@/lib/client-storage'

interface AssignmentWithStats extends Assignment {
  stats?: AssignmentStats
}

type TeacherAssignmentsResponse = {
  assignments?: AssignmentWithStats[]
}

type TeacherMaterialsResponse = {
  materials?: ClassworkMaterial[]
}

type TeacherSurveysResponse = {
  surveys?: SurveyWithStats[]
}

type TeacherAssignmentSelection =
  | { mode: 'summary' }
  | { mode: 'assignment'; assignmentId: string }
  | { mode: 'survey'; surveyId: string }

type StudentSubmissionRow = TeacherAssignmentStudentRow
type GradeSelectedUpdatedDoc = NonNullable<StudentSubmissionRow['doc']> & {
  student_id: string
  updated_at?: string | null
}
type GradeCopyDialog = {
  ownerKey: string
  recipients: ReadonlySet<string>
  grade: boolean
  comment: boolean
  error: string
}

const gradeCopyLabel: Record<AssignmentGradeApplyTarget, string> = {
  grade: 'grade',
  comments: 'comment',
  'grade-and-comments': 'grade and comment',
}

type UpdateSearchParamsFn = (
  updater: (params: URLSearchParams) => void,
  options?: { replace?: boolean },
) => void

export type AssignmentViewMode = 'summary' | 'assignment'

const EMPTY_DOC: TiptapContent = { type: 'doc', content: [] }
const REPO_BATCH_DESCRIPTION = 'RepoLight adds an individual, rule-based summary to each eligible student’s private comment draft. No comments are sent and grades do not change. Keep this page open while analysis runs.'

function formatRepoLightReset(resetsAt: string) {
  return formatInTimeZone(resetsAt, 'America/Toronto', "EEE, MMM d 'at' h:mm a zzz")
}


interface Props {
  canAiGrade?: boolean
  classroom: Classroom
  recoveryUserId?: string
  onSelectAssignment?: (assignment: { title: string; instructions: TiptapContent | string | null } | null) => void
  onViewModeChange?: (mode: AssignmentViewMode) => void
  onEditModeChange?: (active: boolean) => void
  onOpenMarkdownEditor?: () => void
  showMarkdownEditorOption?: boolean
  isActive?: boolean
  selectedAssignmentId?: string | null
  selectedMaterialId?: string | null
  selectedSurveyId?: string | null
  selectedAssignmentStudentId?: string | null
  updateSearchParams?: UpdateSearchParamsFn
}

function isScheduledAssignment(assignment: Assignment): boolean {
  return isAssignmentScheduledForFuture(assignment)
}

function MetricBar({ value }: { value: number }) {
  const percentage = Math.max(0, Math.min(100, Math.round(value * 100)))
  return (
    <div className="h-2 w-full rounded-full bg-surface-2">
      <div
        className="h-full rounded-full bg-primary transition-[width]"
        style={{ width: `${percentage}%` }}
      />
    </div>
  )
}

function TeacherMaterialCard({
  material,
  isReadOnly,
  editMode,
  isDragDisabled,
  pending,
  onOpen,
  onDelete,
}: {
  material: ClassworkMaterial
  isReadOnly: boolean
  editMode: boolean
  isDragDisabled: boolean
  pending: boolean
  onOpen: () => void
  onDelete: () => void
}) {
  const showEditActions = editMode && !isReadOnly
  const {
    attributes,
    listeners,
    setNodeRef,
    transform,
    transition,
    isDragging,
  } = useSortable({ id: material.id, disabled: isReadOnly || isDragDisabled || !editMode })

  const style = {
    transform: CSS.Transform.toString(transform),
    transition: isDragging ? undefined : transition,
  }

  return (
    <TeacherWorkItemCardFrame
      ref={setNodeRef}
      style={style}
      onClick={pending ? undefined : onOpen}
      tone={material.is_draft ? 'muted' : 'default'}
      interactive={material.is_draft}
      dragging={isDragging}
      dragTone="neutral"
      className={[
        'cursor-pointer',
        material.is_draft
          ? ''
          : isDragging
            ? 'bg-info-bg'
            : 'bg-info-bg transition hover:-translate-y-px hover:bg-info-bg-hover hover:shadow-panel',
      ].join(' ')}
    >
      <div
        className={[
          'grid items-center gap-3',
          showEditActions
            ? 'grid-cols-[auto_minmax(0,1fr)_auto]'
            : 'grid-cols-[minmax(0,1fr)]',
        ].join(' ')}
      >
        {showEditActions && (
          <button
            type="button"
            className={[
              'p-1 -ml-1 touch-none transition-colors',
              isDragDisabled
                ? 'text-text-muted cursor-default'
                : 'text-text-muted hover:text-text-default cursor-grab active:cursor-grabbing',
            ].join(' ')}
            {...attributes}
            {...listeners}
            aria-label="Drag to reorder material"
            disabled={isDragDisabled}
            onClick={(event) => event.stopPropagation()}
          >
            <GripVertical className="h-5 w-5" aria-hidden="true" />
          </button>
        )}

        <button
          type="button"
          onClick={(event) => {
            event.stopPropagation()
            onOpen()
          }}
          className="grid min-w-0 grid-cols-[minmax(0,1fr)_auto] items-center gap-3 text-left"
          aria-label={`Open ${material.title}`}
          disabled={pending}
        >
          <span className="min-w-0">
            <span className="min-w-0">
              <span
                className={[
                  'flex items-center gap-2 font-medium',
                  material.is_draft ? 'text-text-muted' : 'text-text-default',
                ].join(' ')}
              >
                <ClassworkTypeIcon type="material" /><span className="truncate">{material.title}</span>
              </span>
              <span className="block text-xs text-primary">Material{!material.is_draft && material.released_at && isScheduleIsoInFuture(material.released_at) ? ` · ${formatInTimeZone(material.released_at, 'America/Toronto', 'EEE MMM d, h:mm a')}` : ''}</span>
            </span>
          </span>

          <span className="whitespace-nowrap px-2 text-center">
            {material.is_draft ? (
              <span className="inline-flex items-center rounded-badge bg-surface-3 px-2.5 py-1 text-xs font-semibold text-text-muted">
                Draft
              </span>
            ) : (
              <span className="inline-flex items-center rounded-badge bg-info-bg px-2.5 py-1 text-xs font-semibold text-primary">
                {material.released_at && isScheduleIsoInFuture(material.released_at) ? 'Scheduled' : 'Posted'}
              </span>
            )}
          </span>
        </button>

        {showEditActions && (
          <Tooltip content="Delete material">
            <Button
              variant="ghost"
              size="sm"
              className="p-1.5 text-danger hover:bg-danger-bg"
              aria-label={`Delete ${material.title}`}
              disabled={isReadOnly}
              onClick={(event) => {
                event.stopPropagation()
                onDelete()
              }}
            >
              <Trash2 className="h-4 w-4" aria-hidden="true" />
            </Button>
          </Tooltip>
        )}
      </div>
    </TeacherWorkItemCardFrame>
  )
}

function TeacherMaterialDialog({
  classroom,
  recoveryUserId,
  material,
  isOpen,
  onClose,
  onSaved,
  onRequestDelete,
}: {
  classroom: Classroom
  recoveryUserId?: string
  material: ClassworkMaterial | null
  isOpen: boolean
  onClose: () => void
  onSaved: (material: ClassworkMaterial) => void
  onRequestDelete: (material: ClassworkMaterial) => void
}) {
  return isOpen ? <TeacherMaterialEditor key={`${recoveryUserId ?? ''}:${classroom.id}:${material?.id ?? 'new'}`} classroom={classroom} recoveryUserId={recoveryUserId} material={material} onClose={onClose} onSaved={onSaved} onRequestDelete={onRequestDelete} /> : null
}

function TeacherMaterialEditor({ classroom, recoveryUserId, material, onClose, onSaved, onRequestDelete }: {
  classroom: Classroom
  recoveryUserId?: string
  material: ClassworkMaterial | null
  onClose: () => void
  onSaved: (material: ClassworkMaterial) => void
  onRequestDelete: (material: ClassworkMaterial) => void
}) {
  const materialId = material?.id
  const initialDate = material?.posted_on ?? (material && !material.is_draft && (material.released_at || material.created_at)
    ? formatInTimeZone(material.released_at || material.created_at, 'America/Toronto', 'yyyy-MM-dd')
    : formatInTimeZone(new Date(), 'America/Toronto', 'yyyy-MM-dd'))
  type Snapshot = { title: string; content: TiptapContent; posted_on: string }
  const initial: Snapshot = { title: material?.is_draft && isGeneratedAssessmentTitle(material.title) ? '' : material?.title || '', content: material?.content || EMPTY_DOC, posted_on: initialDate }
  const [title, setTitle] = useState(initial.title)
  const [content, setContent] = useState(initial.content)
  const [postDate, setPostDate] = useState(initial.posted_on)
  const [item, setItem] = useState(material)
  const [loading, setLoading] = useState(!!material && !classroom.archived_at)
  const [loadFailed, setLoadFailed] = useState(false)
  const { conflict, confirming, setConfirming, confirmIfConflicted } = useClassworkSaveConflict()
  const [draftStale, setDraftStale] = useState(false)
  const [confirmDiscard, setConfirmDiscard] = useState(false)
  const [loadAttempt, setLoadAttempt] = useState(0)
  const [busy, setBusy] = useState(false)
  const [status, setStatus] = useState<'saved' | 'saving' | 'unsaved' | 'error'>('saved')
  const [error, setError] = useState<string | null>(null)
  const [recoveryNotice, setRecoveryNotice] = useState<string | null>(null)
  const itemRef = useRef(material)
  const latest = useRef(initial)
  const saved = useRef(JSON.stringify(initial))
  const revision = useRef<string | null>(null)
  const sourceRevision = useRef<string | null>(null)
  const inFlight = useRef<Promise<void> | null>(null)
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null)
  const pending = useRef<{ snapshot: string; requestId: string } | null>(null)
  const mounted = useRef(true)
  const recoveryChecked = useRef(false)
  const recoveryRecord = useRef<{ key: string; bytes: string } | null>(null)
  const recoveryConflict = useRef<{ key: string; bytes: string } | null>(null)
  const [recoveryOwner] = useState(() => crypto.randomUUID())
  const recoveryPrefix = recoveryUserId ? `pika:material-recovery:${recoveryUserId}:${classroom.id}:` : null
  const isReadOnly = !!classroom.archived_at
  const base = `/api/teacher/classrooms/${classroom.id}/classwork-authoring/material`

  function updateRecovery() {
    if (isReadOnly || !recoveryPrefix || !recoveryChecked.current) return
    const previous = recoveryRecord.current
    try {
      // A response from an old editor must leave a replacement entry intact.
      if (previous && sessionStorage.getItem(previous.key) !== previous.bytes) return
      if (!pending.current && JSON.stringify(latest.current) === saved.current) {
        if (previous) {
          sessionStorage.removeItem(previous.key)
          recoveryRecord.current = null
          if (mounted.current) setRecoveryNotice(null)
        }
        return
      }
      const key = recoveryPrefix + (itemRef.current?.id ?? 'new')
      if (key !== previous?.key) {
        const occupied = sessionStorage.getItem(key)
        if (occupied !== null) {
          const conflict = recoveryConflict.current
          if (conflict?.key !== key || conflict.bytes !== occupied) return
          // Leave the conflicted copy available while reopening the current slot
          // for fresh edits based on the verified source.
          sessionStorage.setItem(`${key}:previous:${recoveryOwner}`, occupied)
        }
      }
      const bytes = JSON.stringify({
        owner: recoveryOwner,
        version: itemRef.current?.updated_at ?? 'new',
        sourceRevision: sourceRevision.current,
        draftRevision: revision.current,
        title: latest.current.title,
        content: latest.current.content,
        postDate: latest.current.posted_on,
        // If creation committed but its response was lost, retry with the same ID.
        creation: itemRef.current ? null : pending.current,
      })
      sessionStorage.setItem(key, bytes)
      if (previous && previous.key !== key) sessionStorage.removeItem(previous.key)
      recoveryRecord.current = { key, bytes }
      recoveryConflict.current = null
    } catch {
      if (mounted.current) setRecoveryNotice('Local recovery is unavailable. Save your changes before closing.')
    }
  }

  function restoreRecovery(stale: boolean) {
    if (isReadOnly || !recoveryPrefix) return
    if (recoveryChecked.current) {
      if (recoveryRecord.current && !timer.current && (pending.current || JSON.stringify(latest.current) !== saved.current)) changed({})
      return
    }
    recoveryChecked.current = true
    const key = recoveryPrefix + (itemRef.current?.id ?? 'new')
    try {
      const raw = sessionStorage.getItem(key)
      if (raw === null) return
      recoveryConflict.current = { key, bytes: raw }
      const local = JSON.parse(raw)
      const matchesBaseline = 'sourceRevision' in local
        ? local.sourceRevision === sourceRevision.current && local.draftRevision === revision.current
        : revision.current === null && local.version === (itemRef.current?.updated_at ?? 'new')
      if (stale || !matchesBaseline) {
        setRecoveryNotice('A previous local edit could not be restored because this material has changed. It remains in this browser tab.')
        return
      }
      if (typeof local.title !== 'string' || !local.content || local.content.type !== 'doc' || typeof local.postDate !== 'string') {
        setRecoveryNotice('A previous local edit could not be read. It remains in this browser tab.')
        return
      }
      const restored: Snapshot = { title: local.title, content: local.content, posted_on: local.postDate }
      if (!itemRef.current && typeof local.creation?.requestId === 'string' && typeof local.creation.snapshot === 'string') {
        pending.current = { requestId: local.creation.requestId, snapshot: local.creation.snapshot }
      }
      recoveryRecord.current = { key, bytes: raw }
      recoveryConflict.current = null
      setTitle(restored.title); setContent(restored.content); setPostDate(restored.posted_on)
      setRecoveryNotice('Recovered an earlier edit from this browser tab. It will be saved as a draft.')
      changed(restored)
    } catch {
      setRecoveryNotice('A previous local edit could not be read. It remains in this browser tab.')
    }
  }

  useEffect(() => {
    mounted.current = true
    return () => {
      mounted.current = false
      if (timer.current) clearTimeout(timer.current)
      timer.current = null
    }
  }, [])

  useEffect(() => {
    if (!materialId || isReadOnly) {
      setLoading(false)
      restoreRecovery(false)
      return
    }
    let cancelled = false
    void fetchJSON<{ item: ClassworkMaterial; draft: { content: Snapshot; revision: string; stale?: boolean } | null; sourceRevision: string }>(
      `${base}/${materialId}`, { init: { cache: 'no-store' }, errorMessage: 'Failed to load material draft' },
    ).then((data) => {
      if (cancelled) return
      if (!data.item || !/^[a-f0-9]{64}$/.test(data.sourceRevision)) throw new Error('Could not verify material draft')
      const authoritative = data.item
      const sourceDate = authoritative.posted_on ?? formatInTimeZone(authoritative.released_at || authoritative.created_at, 'America/Toronto', 'yyyy-MM-dd')
      const source: Snapshot = { title: authoritative.is_draft && isGeneratedAssessmentTitle(authoritative.title) ? '' : authoritative.title, content: authoritative.content, posted_on: sourceDate }
      const draft = data.draft?.content ?? source
      itemRef.current = authoritative
      sourceRevision.current = data.sourceRevision
      revision.current = data.draft?.revision ?? null
      setDraftStale(data.draft?.stale === true)
      latest.current = draft
      saved.current = JSON.stringify(draft)
      setItem(authoritative); setTitle(draft.title); setContent(draft.content); setPostDate(draft.posted_on)
      setLoadFailed(false); setError(null)
      restoreRecovery(data.draft?.stale === true)
    }).catch((err) => { if (!cancelled) { setLoadFailed(true); setError(err instanceof Error ? err.message : 'Failed to load material draft') } })
      .finally(() => { if (!cancelled) setLoading(false) })
    return () => { cancelled = true }
    // Restore only once per mounted material after its authoritative read.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [base, isReadOnly, materialId, loadAttempt])

  async function flush(): Promise<void> {
    if (conflict.current) throw new Error('Reopen this material to continue editing.')
    if (timer.current) { clearTimeout(timer.current); timer.current = null }
    if (inFlight.current) { await inFlight.current; return flush() }
    if (!pending.current && JSON.stringify(latest.current) === saved.current) return
    if (!postDateInputSchema.safeParse(latest.current.posted_on).success) throw new Error('Choose a valid calendar date.')
    if (!itemRef.current && !pending.current && !latest.current.title.trim()
      && !getMaterialMarkdownDraft(latest.current.content).markdown.trim()
      && latest.current.posted_on === initial.posted_on) return
    if (!pending.current) pending.current = { snapshot: JSON.stringify(latest.current), requestId: crypto.randomUUID() }
    const { snapshot, requestId } = pending.current
    if (!itemRef.current) updateRecovery()
    const work = (async () => {
      if (mounted.current) { setStatus('saving'); setError(null) }
      const currentItem = itemRef.current
      const draftContent = JSON.parse(snapshot) as Snapshot
      let url: string
      let method: string
      let body: unknown
      if (!currentItem) {
        url = `${base}/new`; method = 'POST'; body = { requestId, content: draftContent }
      } else {
        url = `${base}/${currentItem.id}`; method = 'PUT'
        body = { expectedRevision: revision.current, expectedSourceRevision: sourceRevision.current, requestId, content: draftContent,
          ...(currentItem.is_draft ? { saveAsDraft: true } : {}) }
      }
      const response = await fetch(url, { method, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) })
      const data = await response.json().catch(() => ({}))
      if (!response.ok) {
        if (response.status === 400 || response.status === 413) {
          pending.current = null
          updateRecovery()
        }
        if (isClassworkSaveConflict(response.status, data.error)) conflict.current = true
        throw new Error(data.error || 'Failed to save material')
      }
      if (!currentItem) { itemRef.current = data.item; sourceRevision.current = data.sourceRevision; if (mounted.current) setItem(data.item) }
      else if (!currentItem.is_draft) revision.current = data.draft.revision
      else { itemRef.current = data.item; sourceRevision.current = data.sourceRevision; if (mounted.current) setItem(data.item) }
      saved.current = snapshot
      pending.current = null
      updateRecovery()
    })()
    inFlight.current = work
    try { await work } finally { inFlight.current = null }
    if (JSON.stringify(latest.current) !== saved.current) return flush()
    if (mounted.current) setStatus('saved')
  }

  function changed(patch: Partial<Snapshot>) {
    latest.current = { ...latest.current, ...patch }
    updateRecovery()
    setStatus('unsaved')
    if (timer.current) clearTimeout(timer.current)
    timer.current = setTimeout(() => { void flush().catch((err) => {
      if (mounted.current) { setStatus('error'); setError(err instanceof Error ? err.message : 'Failed to save material') }
    }) }, 600)
  }

  async function close() {
    if (loading || confirmIfConflicted()) return
    setBusy(true)
    try {
      await flush()
      if (!mounted.current) return
      if (itemRef.current) onSaved(itemRef.current)
      else onClose()
    } catch (err) {
      setStatus('error')
      setError(err instanceof Error ? err.message : 'Failed to save material')
      confirmIfConflicted()
    }
    finally { if (mounted.current) setBusy(false) }
  }

  async function saveMaterial(nextDraft: boolean, scheduledFor?: string | null, postedOn?: string) {
    if (!latest.current.title.trim()) { setError('Title is required'); return }
    setBusy(true)
    try {
      if (postedOn !== undefined && postedOn !== latest.current.posted_on) changed({ posted_on: postedOn })
      await flush()
      const currentItem = itemRef.current
      if (!currentItem) return
      let response: Response
      if (!currentItem.is_draft && scheduledFor !== undefined && revision.current) {
        throw new Error('Apply changes before changing the schedule.')
      }
      if (!currentItem.is_draft && scheduledFor === undefined && revision.current) {
        response = await fetch(`${base}/${currentItem.id}`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ revision: revision.current }) })
        const applied = await response.json().catch(() => ({}))
        if (!response.ok) throw new Error(applied.error || 'Failed to apply changes')
        revision.current = null
        itemRef.current = applied.item
        if (mounted.current) onSaved(applied.item as ClassworkMaterial)
        return
      }
      if (!currentItem.is_draft && scheduledFor === undefined) { if (mounted.current) onClose(); return }
      response = await fetch(`${base}/${currentItem.id}`, {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ expectedSourceRevision: sourceRevision.current, publication: {
          is_draft: nextDraft, ...(scheduledFor !== undefined ? { scheduled_for: scheduledFor } : {}),
        } }),
      })
      const data = await response.json().catch(() => ({}))
      if (!response.ok) throw new Error(data.error || 'Failed to save material')
      if (mounted.current) onSaved(data.item as ClassworkMaterial)
    } catch (err) { setStatus('error'); setError(err instanceof Error ? err.message : 'Failed to save material') }
    finally { if (mounted.current) setBusy(false) }
  }

  async function discardSavedEdits() {
    const currentItem = itemRef.current
    if (!currentItem || !revision.current) return
    setBusy(true); setError(null)
    try {
      const response = await fetch(`${base}/${currentItem.id}`, {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ revision: revision.current, discard: true }),
      })
      const data = await response.json().catch(() => ({}))
      if (!response.ok) throw new Error(data.error || 'Failed to discard saved edits')
      if (mounted.current) { setConfirmDiscard(false); onSaved(data.item as ClassworkMaterial) }
    } catch (err) { if (mounted.current) setError(err instanceof Error ? err.message : 'Failed to discard saved edits') }
    finally { if (mounted.current) setBusy(false) }
  }

  return (
    <>
    <MaterialCreationDialog
      classroomId={classroom.id} classroomName={classroom.title} isOpen
      isExisting={!!item} isDraft={item?.is_draft ?? true} postedOn={postDate}
      releasedAt={item?.released_at} createdAt={item?.created_at}
      readOnly={isReadOnly || loadFailed || draftStale} saving={busy || loading} error={error} notice={recoveryNotice} autosave saveStatus={status}
      title={title} content={content}
      onTitleChange={(value) => { setTitle(value); changed({ title: value }) }}
      onContentChange={(value) => { setContent(value); changed({ content: value }) }}
      onPostDateChange={(value) => { setPostDate(value); changed({ posted_on: value }) }}
      onSave={(asDraft, scheduledFor, postedOn) => { void saveMaterial(asDraft, scheduledFor, postedOn) }}
      onClose={() => { void close() }}
      onRetry={loadFailed ? () => { setLoading(true); setLoadFailed(false); setError(null); setLoadAttempt((value) => value + 1) } : undefined}
      onDiscardSavedEdits={draftStale && !isReadOnly ? () => setConfirmDiscard(true) : undefined}
      onDelete={item && !isReadOnly && !draftStale ? () => onRequestDelete(item) : undefined}
    />
    <ClassworkConflictDialog open={confirming} onCancel={() => setConfirming(false)}
      onDiscard={() => {
        const record = recoveryRecord.current
        try {
          if (record && sessionStorage.getItem(record.key) === record.bytes) sessionStorage.removeItem(record.key)
        } catch { /* Browser storage may be unavailable. */ }
        onClose()
      }} />
    <ConfirmDialog isOpen={confirmDiscard} title="Discard saved edits?"
      description="This removes the private draft."
      confirmLabel="Discard saved edits" confirmVariant="danger" isConfirmDisabled={busy} isCancelDisabled={busy}
      onCancel={() => setConfirmDiscard(false)} onConfirm={() => { void discardSavedEdits() }} />
    </>
  )
}

function getStudentDisplayName(row: StudentSubmissionRow | null): string | null {
  if (!row) return null
  const fullName = [row.student_first_name, row.student_last_name].filter(Boolean).join(' ').trim()
  return fullName || row.student_email || null
}

function getBatchReturnEligibility(
  doc: StudentSubmissionRow['doc']
): 'missing' | 'blocked' | 'already_returned' | 'returnable' {
  if (!doc) return 'missing'
  if (getAssignmentRubricState(doc) === 'partial') return 'blocked'
  if (isAssignmentAlreadyReturnedWithoutResubmission(doc)) return 'already_returned'
  return 'returnable'
}

function isAssignmentAiGradingRunActive(run: AssignmentAiGradingRunSummary | null): boolean {
  return !!run && (run.status === 'queued' || run.status === 'running')
}

function isGradeSelectedScoreValueValid(value: string, allowBlank: boolean): boolean {
  const trimmed = value.trim()
  if (!trimmed) return allowBlank
  const parsed = Number(trimmed)
  return Number.isInteger(parsed) && parsed >= 0 && parsed <= 10
}

function isGradeSelectedTemplateValid(template: TeacherAssignmentGradeTemplate | null): boolean {
  if (!template) return false

  const allowBlank = template.gradeMode === 'draft'
  return [
    template.scoreCompletion,
    template.scoreThinking,
    template.scoreWorkflow,
  ].every((value) => isGradeSelectedScoreValueValid(value, allowBlank))
}

function formatGradeSelectedScorePreview(value: string): string {
  const trimmed = value.trim()
  return trimmed || '—'
}

function CopyCommentPreview({ comment }: { comment: string }) {
  return (
    <div
      role="textbox"
      aria-label="Comment to copy"
      aria-readonly="true"
      className="min-h-24 whitespace-pre-wrap break-words rounded-md border border-border bg-surface-2 px-3 py-2 text-sm text-text-default"
    >
      {comment || <span className="text-text-muted">No comment</span>}
    </div>
  )
}

function CopyGradePreview({ template }: { template: TeacherAssignmentGradeTemplate }) {
  const scores = [
    { label: 'Completion', value: formatGradeSelectedScorePreview(template.scoreCompletion) },
    { label: 'Thinking', value: formatGradeSelectedScorePreview(template.scoreThinking) },
    { label: 'Workflow', value: formatGradeSelectedScorePreview(template.scoreWorkflow) },
  ]
  const totalScore = [template.scoreCompletion, template.scoreThinking, template.scoreWorkflow]
    .reduce((total, value) => total + (Number(value) || 0), 0)
  const totalPercent = Math.round((totalScore / 30) * 100)

  return (
    <div role="group" aria-label="Grade to copy" className="space-y-2 rounded-md border border-border bg-surface-2 p-3">
      {scores.map((score) => (
        <div key={score.label} className="grid grid-cols-[1fr_auto] items-center gap-3">
          <span className="text-xs font-medium text-text-muted">{score.label}</span>
          <div className="grid h-8 grid-cols-[1fr_auto] overflow-hidden rounded border border-border bg-surface">
            <span className="flex min-w-11 items-center justify-center px-2 text-sm font-semibold tabular-nums text-text-default">
              {score.value}
            </span>
            <span className="flex min-w-8 items-center justify-center border-l border-border bg-surface-hover px-1.5 text-xs font-medium tabular-nums text-text-muted">
              10
            </span>
          </div>
        </div>
      ))}
      <div className="grid grid-cols-[1fr_auto] items-center gap-3 border-t border-border pt-2">
        <span className="text-xs font-semibold text-text-default">Final grade</span>
        <div className="flex items-center gap-2 text-sm font-semibold tabular-nums text-text-default">
          <span>{totalScore}/30</span>
          <span className="text-text-muted">{totalPercent}%</span>
          <span className="rounded-full bg-surface-hover px-2 py-0.5 text-xs font-medium text-text-muted">
            {template.gradeMode === 'graded' ? 'Final' : 'Draft'}
          </span>
        </div>
      </div>
    </div>
  )
}

function summarizeAssignmentAiGradingErrors(run: AssignmentAiGradingRunSummary): string {
  const uniqueMessages: string[] = []
  const seen = new Set<string>()

  for (const sample of run.error_samples) {
    const message = sample.message.trim()
    if (!message || seen.has(message)) continue
    seen.add(message)
    uniqueMessages.push(message)
  }

  if (uniqueMessages.length === 0) return ''

  return uniqueMessages
    .slice(0, 3)
    .join(' · ')
}

function formatAssignmentAiGradingRunMessage(run: AssignmentAiGradingRunSummary): {
  info: string
  error: string
} {
  const summaryParts: string[] = []

  if (run.completed_count > 0) {
    summaryParts.push(`Graded ${run.completed_count}`)
  }
  const missingCount = run.skipped_empty_count + run.skipped_missing_count
  if (missingCount > 0) {
    summaryParts.push(`${missingCount} missing`)
  }
  if (run.failed_count > 0) {
    summaryParts.push(`${run.failed_count} failed`)
  }

  const summary = summaryParts.length > 0
    ? summaryParts.join(' • ')
    : 'No grading changes were needed'
  const errorSummary = summarizeAssignmentAiGradingErrors(run)

  if (run.status === 'completed_with_errors' || run.status === 'failed') {
    return {
      info: '',
      error: errorSummary ? `${summary}\n${errorSummary}` : summary,
    }
  }

  return {
    info: summary,
    error: '',
  }
}

export function TeacherClassroomView({
  canAiGrade = true,
  classroom,
  recoveryUserId,
  onSelectAssignment,
  onViewModeChange,
  onEditModeChange,
  onOpenMarkdownEditor,
  showMarkdownEditorOption = false,
  isActive = true,
  selectedAssignmentId: selectedAssignmentIdProp,
  selectedMaterialId,
  selectedSurveyId: selectedSurveyIdProp,
  selectedAssignmentStudentId,
  updateSearchParams,
}: Props) {
  const classworkToday = useTorontoToday()
  const [classworkNow, setClassworkNow] = useState(Date.now)
  const [inbox, setInbox] = useState<{ classroom: string; assignment: string; ids?: Set<string> } | null>(null)
  const [returnId, setReturnId] = useState<string | null>(null)
  const isReadOnly = !!classroom.archived_at
  const isUrlSelectionControlled =
    selectedAssignmentIdProp !== undefined || selectedSurveyIdProp !== undefined

  const [assignments, setAssignments] = useState<AssignmentWithStats[]>([])
  const [previewAssignments, setPreviewAssignments] = useState<Assignment[]>([])
  const [previewSurveys, setPreviewSurveys] = useState<Survey[]>([])
  const [materials, setMaterials] = useState<ClassworkMaterial[]>([])
  const [surveys, setSurveys] = useState<SurveyWithStats[]>([])
  const [loadedClassroomId, setLoadedClassroomId] = useState<string | null>(null)
  const [completeClasswork, setCompleteClasswork] = useState(false)
  const completeClassworkRef = useRef(false)
  const classDays = useClassDays(classroom.id)
  const [loading, setLoading] = useState(true)
  const [hasLoadedOnce, setHasLoadedOnce] = useState(false)
  const [classworkLoadError, setClassworkLoadError] = useState(false)
  const [isCreateModalOpen, setIsCreateModalOpen] = useState(false)
  const [isBlueprintDraftOpen, setIsBlueprintDraftOpen] = useState(false)
  const [isMaterialModalOpen, setIsMaterialModalOpen] = useState(false)
  const materialUrlOwnerRef = useRef<string | null>(null)
  const surveyCloseRef = useRef<(() => Promise<void>) | null>(null)
  const [surveyCloseDisabled, setSurveyCloseDisabled] = useState(false)
  const [editMaterial, setEditMaterial] = useState<ClassworkMaterial | null>(null)
  const [pendingMaterialDelete, setPendingMaterialDelete] = useState<ClassworkMaterial | null>(null)
  const [isDeletingMaterial, setIsDeletingMaterial] = useState(false)
  const [pendingSurveyDelete, setPendingSurveyDelete] = useState<SurveyWithStats | null>(null)
  const [isDeletingSurvey, setIsDeletingSurvey] = useState(false)
  const [surveyActionBusy, setSurveyActionBusy] = useState(false)
  const [selection, setSelection] = useState<TeacherAssignmentSelection>({ mode: 'summary' })
  const [surveyModalId, setSurveyModalId] = useState<string | null>(null)
  const [isReordering, setIsReordering] = useState(false)
  const [assignmentEditMode, setAssignmentEditMode] = useState(false)
  const [reverseClassworkOrder, setReverseClassworkOrder] = usePersistentBoolean('teacher-classwork:reverse-order:v1', false)
  const classworkDragActiveRef = useRef(false)

  const sensors = useSensors(
    useSensor(PointerSensor, {
      activationConstraint: {
        distance: 3,
      },
    }),
    useSensor(KeyboardSensor, {
      coordinateGetter: sortableKeyboardCoordinates,
    })
  )

  const [selectedAssignmentData, setSelectedAssignmentData] = useState<{
    assignment: Assignment
    students: StudentSubmissionRow[]
  } | null>(null)
  const [unavailableAssignmentAiPollKey, setUnavailableAssignmentAiPollKey] = useState<string | null>(null)
  const [assignmentAiGradingRun, setAssignmentAiGradingRun] = useState<AssignmentAiGradingRunSummary | null>(null)
  const [selectedAssignmentLoading, setSelectedAssignmentLoading] = useState(false)
  const [selectedAssignmentError, setSelectedAssignmentError] = useState<string>('')

  const [{ column: sortColumn, direction: sortDirection }, setSortState] = useState<{
    column: 'first' | 'last' | 'status'
    direction: SortDirection
  }>({ column: 'last', direction: 'asc' })

  const [pendingDelete, setPendingDelete] = useState<{ id: string; title: string } | null>(null)
  const [isDeleting, setIsDeleting] = useState(false)
  const deleteOperationIdsRef = useRef(new Map<string,string>())
  const deleteGenerationRef = useRef(0)
  const pendingDeleteRef = useRef(pendingDelete)
  pendingDeleteRef.current = pendingDelete
  const [deleteCleanupPending,setDeleteCleanupPending] = useState<{classroomId:string;assignmentId:string} | null>(null)
  const [deleteFailure,setDeleteFailure] = useState<{scope:string;message:string} | null>(null)
  useEffect(() => {
    setPendingDelete(null)
    setIsDeleting(false)
    return () => {deleteGenerationRef.current += 1}
  },[classroom.id])

  const { showGridlines, gridlinesAction } = useStudentTableGridlines()
  const [selectedStudentId, setSelectedStudentId] = useState<string | null>(null)
  const [individualHeaderMeta, setIndividualHeaderMeta] = useState<{
    studentName: string
    characterCount: number
  } | null>(null)
  const [splitPaneViewState, setSplitPaneViewState] = useState<{
    key: string | null
    view: AssignmentSplitPaneView
  }>({
    key: null,
    view: getDefaultAssignmentSplitPaneView(),
  })
  const [editAssignment, setEditAssignment] = useState<Assignment | null>(null)
  const [assignmentInstructionsMode, setAssignmentInstructionsMode] = useState<'visual' | 'markdown'>('visual')
  const [error, setError] = useState('')
  const [info, setInfo] = useState('')
  const [workspaceLoading, setWorkspaceLoading] = useState(false)
  const classworkRegionRef = useRef<HTMLDivElement | null>(null)
  const workspaceContainerRef = useRef<HTMLDivElement | null>(null)
  const defaultedWorkspaceKeyRef = useRef<string | null>(null)
  const syncedStudentUrlKeyRef = useRef<string | null>(null)
  const [workspaceWidth, setWorkspaceWidth] = useState(0)

  // Batch grading state
  const [isAutoGrading, setIsAutoGrading] = useState(false)
  const [isGradeSelectedSaving, setIsGradeSelectedSaving] = useState(false)
  const [isReturning, setIsReturning] = useState(false)
  const [batchProgressCount, setBatchProgressCount] = useState(0)
  const [showReturnConfirm, setShowReturnConfirm] = useState(false)
  const [showBatchAutoGradeConfirm, setShowBatchAutoGradeConfirm] = useState(false)
  const [repoBatchConfirmOwner, setRepoBatchConfirmOwner] = useState<string | null>(null)
  const [repoApproval, setRepoApproval] = useState<{ key: string; ready: boolean } | null>(null)
  const [repoBatchQuota, setRepoBatchQuota] = useState<{ key: string; quota: NonNullable<RepoLightContextReply['quota']> } | null>(null)
  const repoBatchTitleId = useId()
  const repoBatchFooterRef = useRef<HTMLButtonElement>(null)
  const [gradeCopyDialog, setGradeCopyDialog] = useState<GradeCopyDialog | null>(null)
  const gradeSelectedConfirmTitleId = useId()
  const [isGradeCopyHighlighted, setIsGradeCopyHighlighted] = useState(false)
  const [gradeSelectedTemplate, setGradeSelectedTemplate] =
    useState<TeacherAssignmentGradeTemplate | null>(null)
  const [gradeSelectedRefreshCounter, setGradeSelectedRefreshCounter] = useState(0)
  const [workspaceWorkReadState, setWorkspaceWorkReadState] = useState<TeacherAssignmentWorkReadState | null>(null)
  const [workspaceGradePersistence, setWorkspaceGradePersistence] =
    useState<TeacherAssignmentGradePersistenceState>({ hasPendingChanges: false, isSaving: false })
  const [classPaneRestoreCounter, setClassPaneRestoreCounter] = useState(0)
  const [refreshCounter, setRefreshCounter] = useState(0)
  const tableContainerRef = useRef<HTMLDivElement>(null)
  const selectedAssignmentSnapshotRef = useRef(selectedAssignmentData)
  selectedAssignmentSnapshotRef.current = selectedAssignmentData
  const loadRequestIdRef = useRef(0)
  const surveyEditDuringRead = useRef<number | null>(null)
  const currentClassroomIdRef = useRef(classroom.id)
  const wasActiveRef = useRef(isActive)
  const [pendingGradeRefresh, setPendingGradeRefresh] = useState<string | null>(null)
  const handledCompletedRunKeysRef = useRef<Set<string>>(new Set())
  currentClassroomIdRef.current = classroom.id
  const hasCurrentClassroomData = loadedClassroomId === classroom.id
  const currentAssignments = useMemo(
    () => (hasCurrentClassroomData ? assignments : []),
    [assignments, hasCurrentClassroomData],
  )
  const currentMaterials = useMemo(
    () => (hasCurrentClassroomData ? materials : []),
    [hasCurrentClassroomData, materials],
  )
  const currentSurveys = useMemo(
    () => (hasCurrentClassroomData ? surveys : []),
    [hasCurrentClassroomData, surveys],
  )
  const { showMessage } = useAppMessage()
  const {
    layout: assignmentGradingLayout,
    updateModeLayout,
  } = useAssignmentGradingLayout(classroom.id, workspaceWidth)

  const loadAssignments = useCallback(async () => {
    const requestId = loadRequestIdRef.current + 1
    loadRequestIdRef.current = requestId
    setLoading(true)
    setClassworkLoadError(false)
    const assignmentVersion = beginCachedJSONRead(`teacher-assignments:${classroom.id}`)
    const materialVersion = beginCachedJSONRead(`teacher-materials:${classroom.id}`)
    const surveyVersion = beginCachedJSONRead(`teacher-surveys:${classroom.id}`)
    const changed = () => !assignmentVersion.valid || !materialVersion.valid || !surveyVersion.valid
    const isCurrent = () =>
      loadRequestIdRef.current === requestId && currentClassroomIdRef.current === classroom.id
    const canUpdatePreview = () => !changed() && !completeClassworkRef.current && isCurrent()
    const observe = <T,>(promise: Promise<T>) => promise.catch((err: unknown) => {
      if (loadRequestIdRef.current === requestId && currentClassroomIdRef.current === classroom.id &&
          err instanceof ApiError && [401, 403, 404].includes(err.statusCode)) {
        setAssignments([]); setMaterials([]); setSurveys([])
        setPreviewAssignments([]); setPreviewSurveys([])
        setLoadedClassroomId(null)
        completeClassworkRef.current = false
        setCompleteClasswork(false)
        setHasLoadedOnce(true)
        setClassworkLoadError(true)
        setLoading(false)
        invalidateAssignmentLists('teacher', classroom.id)
        invalidateCachedJSON(`teacher-materials:${classroom.id}`)
        invalidateCachedJSON(`teacher-surveys:${classroom.id}`)
      }
      throw err
    })
    async function readList<TPreview, TFull extends TPreview>(
      version: typeof assignmentVersion,
      url: string,
      errorMessage: string,
    ): Promise<{ preview: TPreview; loadFull: () => Promise<TFull> }> {
      const options = { errorMessage, ttlMs: 20_000 }
      const loadFull = () => {
        if (!version.valid || !isCurrent()) throw new Error('Classwork changed while loading')
        return fetchCachedJSON<TFull>(version.key, url, options)
      }
      const cached = peekCachedJSON<TFull>(version.key)
      if (cached) return { preview: cached, loadFull: async () => cached }

      const pending = peekPendingCachedJSON<TFull>(version.key)
      if (pending && completeClassworkRef.current) {
        const data = await pending
        return { preview: data, loadFull: async () => data }
      }

      let preview: (TPreview & { summary_only?: boolean }) | undefined
      try {
        preview = await fetchJSON(`${url}&summary=1`, { errorMessage })
      } catch (error) {
        if (error instanceof ApiError && [401, 403, 404].includes(error.statusCode)) throw error
      }
      if (!version.valid || !isCurrent()) throw new Error('Classwork changed while loading')
      if (preview?.summary_only) return { preview, loadFull }

      // Some readers can return the complete response to the summary request.
      const data = preview ? preview as TFull : await loadFull()
      if (preview) primeCachedJSON(version.key, data, options.ttlMs, version)
      return { preview: data, loadFull: async () => data }
    }

    try {
      const [assignmentList, materialsData, surveyList] = await Promise.all([
        observe(readList<{ assignments?: Assignment[] }, TeacherAssignmentsResponse>(
          assignmentVersion, `/api/teacher/assignments?classroom_id=${classroom.id}`, 'Failed to load assignments',
        )),
        observe(fetchCachedJSON<TeacherMaterialsResponse>(
          materialVersion.key, `/api/teacher/classrooms/${classroom.id}/materials`,
          { errorMessage: 'Failed to load materials', ttlMs: 20_000 },
        )),
        observe(readList<{ surveys?: Survey[] }, TeacherSurveysResponse>(
          surveyVersion, `/api/teacher/surveys?classroom_id=${classroom.id}`, 'Failed to load surveys',
        )),
      ])
      if (!isCurrent()) return
      if (changed()) throw new Error('Classwork changed while loading')

      // A single snapshot keeps cards from appearing in response order.
      if (canUpdatePreview()) {
        setPreviewAssignments(assignmentList.preview.assignments || [])
        setMaterials(materialsData.materials || [])
        setPreviewSurveys(surveyList.preview.surveys || [])
        setLoadedClassroomId(classroom.id)
      }

      const [assignmentsResult, surveysResult] = await Promise.allSettled([
        observe(assignmentList.loadFull()).then((data) => {
          if (canUpdatePreview()) {
            const stats = new Map(data.assignments?.map((assignment) => [assignment.id, assignment.stats]))
            setPreviewAssignments((items) => items.map((item) => ({ ...item, stats: stats.get(item.id) })))
          }
          return data
        }),
        observe(surveyList.loadFull()).then((data) => {
          if (canUpdatePreview()) {
            const stats = new Map(data.surveys?.map((survey) => [survey.id, survey.stats]))
            setPreviewSurveys((items) => items.map((item) => ({ ...item, stats: stats.get(item.id) })))
          }
          return data
        }),
      ])
      if (!isCurrent()) return
      if (changed()) throw new Error('Classwork changed while loading')
      if (assignmentsResult.status === 'rejected') throw assignmentsResult.reason
      if (surveysResult.status === 'rejected') throw surveysResult.reason
      const assignmentsData = assignmentsResult.value
      const surveysData = surveysResult.value
      setAssignments(assignmentsData.assignments || [])
      setMaterials(materialsData.materials || [])
      setSurveys(surveysData.surveys || [])
      setLoadedClassroomId(classroom.id)
      completeClassworkRef.current = true
      setCompleteClasswork(true)
      setHasLoadedOnce(true)
      setClassworkLoadError(false)
      window.dispatchEvent(
        new CustomEvent(TEACHER_ASSIGNMENTS_UPDATED_EVENT, {
          detail: { classroomId: classroom.id },
        })
      )
    } catch (err) {
      if (loadRequestIdRef.current !== requestId || currentClassroomIdRef.current !== classroom.id) return
      // Coalesce edits that invalidated the placement refresh. Never retry revoked access.
      if (completeClassworkRef.current && !surveyVersion.valid && surveyEditDuringRead.current === requestId) {
        void loadAssignments()
        return
      }
      if (changed() && !completeClassworkRef.current) {
        setPreviewAssignments([]); setPreviewSurveys([]); setMaterials([])
        setLoadedClassroomId(null)
      }
      // A non-authorization failure cannot replace the last successful snapshot.
      setHasLoadedOnce(true)
      setClassworkLoadError(true)
      console.error('Error loading assignments:', err)
    } finally {
      endCachedJSONRead(assignmentVersion)
      endCachedJSONRead(materialVersion)
      endCachedJSONRead(surveyVersion)
      if (loadRequestIdRef.current === requestId && currentClassroomIdRef.current === classroom.id) {
        setLoading(false)
      }
    }
  }, [classroom.id])

  useEffect(() => {
    loadRequestIdRef.current += 1
    setPendingGradeRefresh(null)
    setAssignments([])
    setPreviewAssignments([])
    setPreviewSurveys([])
    setMaterials([])
    setSurveys([])
    setAssignmentInstructionsMode('visual')
    setLoadedClassroomId(null)
    completeClassworkRef.current = false
    setCompleteClasswork(false)
    setHasLoadedOnce(false)
    setClassworkLoadError(false)
    setSelection({ mode: 'summary' })
    setEditAssignment(null)
    setEditMaterial(null)
    setIsMaterialModalOpen(false)
    setPendingMaterialDelete(null)
    setPendingSurveyDelete(null)
    setSurveyModalId(null)
    setSelectedAssignmentData(null)
    setAssignmentAiGradingRun(null)
    setSelectedAssignmentError('')
    setSelectedAssignmentLoading(false)
  }, [classroom.id])

  useEffect(() => {
    loadAssignments()
  }, [loadAssignments])

  const retryLoadAssignments = useCallback((event: MouseEvent<HTMLButtonElement>) => {
    // Retry can disappear as soon as loading starts; keep keyboard focus in Classwork.
    if (event.currentTarget === document.activeElement) {
      classworkRegionRef.current?.focus({ preventScroll: true })
    }
    invalidateAssignmentLists('teacher', classroom.id)
    invalidateCachedJSON(`teacher-materials:${classroom.id}`)
    invalidateCachedJSON(`teacher-surveys:${classroom.id}`)
    void loadAssignments()
  }, [classroom.id, loadAssignments])

  useEffect(() => {
    if (completeClasswork) return
    setIsMaterialModalOpen(false)
    setEditMaterial(null)
    materialUrlOwnerRef.current = null
  }, [completeClasswork])

  useEffect(() => {
    const owner = isActive && selectedMaterialId ? `${classroom.id}:${selectedMaterialId}` : null
    if (materialUrlOwnerRef.current && (materialUrlOwnerRef.current !== owner || !completeClasswork)) {
      setIsMaterialModalOpen(false)
      setEditMaterial(null)
      materialUrlOwnerRef.current = null
    }
    if (!owner || !completeClasswork || loadedClassroomId !== classroom.id) return
    const selected = materials.find((item) => item.id === selectedMaterialId)
    if (selected) {
      materialUrlOwnerRef.current = owner
      setEditMaterial(selected)
      setIsMaterialModalOpen(true)
    }
  }, [classroom.id, isActive, completeClasswork, loadedClassroomId, materials, selectedMaterialId])

  const clearMaterialSelection = useCallback(() => {
    updateSearchParams?.((params) => { params.delete('materialId') }, { replace: true })
  }, [updateSearchParams])

  const positionedCreationKeysRef = useRef(new Set<string>())
  const positionCreatedClasswork = useCallback(async (type: 'assignment' | 'material' | 'survey', id: string) => {
    const key = `${classroom.id}:${type}:${id}`
    if (positionedCreationKeysRef.current.has(key)) {
      invalidateClassworkLists(classroom.id)
      if (currentClassroomIdRef.current === classroom.id) void loadAssignments()
      return
    }
    positionedCreationKeysRef.current.add(key)
    try {
      await saveCreatedClassworkPlacement(classroom.id, { type, id })
    } catch {
      if (currentClassroomIdRef.current === classroom.id) {
        showMessage({ text: 'Classwork was created, but its position could not be saved. Drag it into place.', tone: 'warning' })
      }
    } finally {
      if (currentClassroomIdRef.current === classroom.id) void loadAssignments()
    }
  }, [classroom.id, loadAssignments, showMessage])

  const handleMaterialSaved = useCallback((material: ClassworkMaterial) => {
    invalidateCachedJSON(`teacher-materials:${classroom.id}`)
    invalidateCachedJSON(`student-materials:${classroom.id}`)
    setMaterials((current) => {
      const exists = current.some((item) => item.id === material.id)
      return exists
        ? current.map((item) => (item.id === material.id ? material : item))
        : [material, ...current]
    })
    setEditMaterial(null)
    setIsMaterialModalOpen(false)
    clearMaterialSelection()
    window.dispatchEvent(new CustomEvent(CLASSWORK_MATERIALS_UPDATED_EVENT, { detail: { classroomId: classroom.id } }))
    if (!editMaterial) {
      void positionCreatedClasswork('material', material.id)
    }
  }, [classroom.id, editMaterial, positionCreatedClasswork, clearMaterialSelection])

  const createSurveyDraft = () => {
    if (!isReadOnly) setSurveyModalId('new')
  }

  const openSurveyModal = useCallback((surveyId: string) => {
    setSurveyModalId(surveyId)
  }, [])

  const closeSurveyModal = useCallback((options?: { replace?: boolean }) => {
    setSurveyModalId(null)
    if (selection.mode === 'survey') return
    updateSearchParams?.((params) => {
      params.set('tab', 'assignments')
      params.delete('surveyId')
    }, { replace: options?.replace })
  }, [selection.mode, updateSearchParams])

  const deleteMaterial = useCallback(async () => {
    if (!pendingMaterialDelete) return
    setIsDeletingMaterial(true)
    try {
      const response = await fetch(`/api/teacher/classrooms/${classroom.id}/materials/${pendingMaterialDelete.id}`, {
        method: 'DELETE',
      })
      const data = await response.json().catch(() => ({}))
      if (!response.ok) throw new Error(data.error || 'Failed to delete material')
      invalidateCachedJSON(`teacher-materials:${classroom.id}`)
      invalidateCachedJSON(`student-materials:${classroom.id}`)
      setMaterials((current) => current.filter((material) => material.id !== pendingMaterialDelete.id))
      clearMaterialSelection()
      window.dispatchEvent(new CustomEvent(CLASSWORK_MATERIALS_UPDATED_EVENT, { detail: { classroomId: classroom.id } }))
      setPendingMaterialDelete(null)
      setEditMaterial(null)
      setIsMaterialModalOpen(false)
      showMessage({ text: 'Material deleted.', tone: 'success' })
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to delete material')
    } finally {
      setIsDeletingMaterial(false)
    }
  }, [classroom.id, pendingMaterialDelete, showMessage, clearMaterialSelection])

  const deleteSurvey = useCallback(async () => {
    if (!pendingSurveyDelete) return
    setIsDeletingSurvey(true)
    try {
      const response = await fetch(`/api/teacher/surveys/${pendingSurveyDelete.id}`, {
        method: 'DELETE',
      })
      const data = await response.json().catch(() => ({}))
      if (!response.ok) throw new Error(data.error || 'Failed to delete survey')
      invalidateCachedJSON(`teacher-surveys:${classroom.id}`)
      invalidateCachedJSON(`student-surveys:${classroom.id}`)
      setSurveys((current) => current.filter((survey) => survey.id !== pendingSurveyDelete.id))
      if (surveyModalId === pendingSurveyDelete.id) {
        closeSurveyModal({ replace: true })
      }
      if (selection.mode === 'survey' && selection.surveyId === pendingSurveyDelete.id) {
        writeCookie(`teacherAssignmentsSelection:${classroom.id}`, 'summary')
        setSelection({ mode: 'summary' })
        updateSearchParams?.((params) => {
          params.set('tab', 'assignments')
          params.delete('assignmentId')
          params.delete('surveyId')
          params.delete('assignmentStudentId')
        }, { replace: true })
      }
      setPendingSurveyDelete(null)
      showMessage({ text: 'Survey deleted.', tone: 'success' })
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to delete survey')
    } finally {
      setIsDeletingSurvey(false)
    }
  }, [classroom.id, closeSurveyModal, pendingSurveyDelete, selection, showMessage, surveyModalId, updateSearchParams])

  useEffect(() => {
    // Coalesce grade saves while the teacher is working in the roster.
    const returningToList = isActive && selection.mode === 'summary' && pendingGradeRefresh === classroom.id
    if (returningToList) {
      setPendingGradeRefresh(null)
      invalidateAssignmentLists('teacher', classroom.id)
    }
    if (returningToList || (isActive && !wasActiveRef.current && hasLoadedOnce)) {
      void loadAssignments()
      // Reactivation is an intentional freshness read, independent of list metadata changes.
      if (hasCurrentClassroomData && selection.mode === 'assignment' &&
        selectedAssignmentData?.assignment.id === selection.assignmentId &&
        selectedAssignmentData.assignment.classroom_id === classroom.id) {
        setRefreshCounter((count) => count + 1)
      }
    }
    wasActiveRef.current = isActive
  }, [classroom.id, hasCurrentClassroomData, hasLoadedOnce, isActive, loadAssignments, pendingGradeRefresh, selectedAssignmentData, selection])

  useEffect(() => {
    const node = workspaceContainerRef.current
    if (!node || typeof ResizeObserver === 'undefined') return

    const observer = new ResizeObserver((entries) => {
      const nextWidth = entries[0]?.contentRect.width ?? 0
      setWorkspaceWidth((current) => (Math.abs(current - nextWidth) < 1 ? current : nextWidth))
    })

    observer.observe(node)
    return () => observer.disconnect()
  }, [completeClasswork, selection.mode, selectedStudentId, splitPaneViewState.view])

  const classworkItems = useMemo(
    () => completeClasswork
      ? buildOrderedClassworkItems(currentAssignments, currentMaterials, currentSurveys)
      : buildOrderedClassworkItems(previewAssignments, currentMaterials, previewSurveys),
    [completeClasswork, currentAssignments, currentMaterials, currentSurveys, previewAssignments, previewSurveys],
  )

  const codes = useMemo(
    () => assignmentCodes(completeClasswork ? currentAssignments : previewAssignments),
    [completeClasswork, currentAssignments, previewAssignments],
  )
  const displayedClassworkItems = useMemo(
    () => reverseClassworkOrder ? [...classworkItems].reverse() : classworkItems,
    [classworkItems, reverseClassworkOrder],
  )

  const handleDragEnd = useCallback(
    async (event: DragEndEvent) => {
      const { active, over } = event
      if (!over || active.id === over.id || isReordering || isReadOnly || !assignmentEditMode || !completeClasswork) return

      const completeItems = buildOrderedClassworkItems(currentAssignments, currentMaterials, currentSurveys)
      const oldIndex = completeItems.findIndex((item) => item.id === active.id)
      const newIndex = completeItems.findIndex((item) => item.id === over.id)

      if (oldIndex === -1 || newIndex === -1) return

      // Optimistically update local state
      const reordered = arrayMove(completeItems, oldIndex, newIndex)
      setAssignments(
        reordered.flatMap((item, position) => (
          item.type === 'assignment'
            ? [{ ...item.assignment, position }]
            : []
        )),
      )
      setMaterials(
        reordered.flatMap((item, position) => (
          item.type === 'material'
            ? [{ ...item.material, position }]
            : []
        )),
      )
      setSurveys(
        reordered.flatMap((item, position) => (
          item.type === 'survey'
            ? [{ ...item.survey, position }]
            : []
        )),
      )

      // Persist to server
      setIsReordering(true)
      try {
        const response = await fetch(`/api/teacher/classrooms/${classroom.id}/classwork/reorder`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            items: reordered.map((item) => ({ type: item.type, id: item.id })),
          }),
        })
        if (!response.ok) {
          const data = await response.json().catch(() => ({}))
          throw new Error(data.error || 'Failed to save classwork order')
        }
        invalidateAssignmentLists('teacher', classroom.id)
        invalidateCachedJSON(`teacher-materials:${classroom.id}`)
        invalidateCachedJSON(`teacher-surveys:${classroom.id}`)
        invalidateAssignmentLists('student', classroom.id)
        invalidateCachedJSON(`student-materials:${classroom.id}`)
        invalidateCachedJSON(`student-surveys:${classroom.id}`)
        // Notify sidebar to refresh
        window.dispatchEvent(
          new CustomEvent(TEACHER_ASSIGNMENTS_UPDATED_EVENT, {
            detail: { classroomId: classroom.id },
          })
        )
      } catch (err) {
        console.error('Failed to reorder classwork:', err)
        setError('Failed to save classwork order. Please try again.')
        // Reload to restore server state on error
        loadAssignments()
      } finally {
        setIsReordering(false)
      }
    },
    [assignmentEditMode, classroom.id, currentAssignments, currentMaterials, currentSurveys, completeClasswork, isReordering, isReadOnly, loadAssignments]
  )

  useEffect(() => {
    if (isUrlSelectionControlled) return
    // A current snapshot remains authoritative for navigation during warm reads.
    if (!hasCurrentClassroomData || !completeClasswork) return
    const cookieName = `teacherAssignmentsSelection:${classroom.id}`
    const value = readCookie(cookieName)
    if (!value || value === 'summary') {
      setSelection({ mode: 'summary' })
      return
    }
    if (value.startsWith('survey:')) {
      const surveyId = value.slice('survey:'.length)
      const survey = currentSurveys.find((item) => item.id === surveyId)
      setSelection(survey ? { mode: 'survey', surveyId } : { mode: 'summary' })
      return
    }
    const assignment = currentAssignments.find((a) => a.id === value)
    if (!assignment) {
      setSelection({ mode: 'summary' })
      return
    }
    // Unreleased assignments open in a dialog, with a preview for archived classrooms.
    if (assignment.is_draft || isScheduledAssignment(assignment)) {
      setEditAssignment(assignment)
      setSelection({ mode: 'summary' })
    } else {
      setSelection({ mode: 'assignment', assignmentId: value })
    }
  }, [classroom.id, currentAssignments, currentSurveys, completeClasswork, hasCurrentClassroomData, isUrlSelectionControlled, loading])

  useEffect(() => {
    if (!isUrlSelectionControlled) return
    // A current snapshot remains authoritative for navigation during warm reads.
    if (!hasCurrentClassroomData || !completeClasswork) return

    const cookieName = `teacherAssignmentsSelection:${classroom.id}`
    if (selectedSurveyIdProp) {
      const survey = currentSurveys.find((item) => item.id === selectedSurveyIdProp)
      if (survey) {
        writeCookie(cookieName, `survey:${selectedSurveyIdProp}`)
        setSelection({ mode: 'survey', surveyId: selectedSurveyIdProp })
        setSurveyModalId((current) => (current && current !== selectedSurveyIdProp ? null : current))
      } else {
        writeCookie(cookieName, 'summary')
        setSelection({ mode: 'summary' })
        setSurveyModalId(null)
      }
      return
    }

    const value = selectedAssignmentIdProp
    if (!value || value === 'summary') {
      writeCookie(cookieName, 'summary')
      setSelection({ mode: 'summary' })
      return
    }

    const assignment = currentAssignments.find((a) => a.id === value)
    if (!assignment) {
      writeCookie(cookieName, 'summary')
      setSelection({ mode: 'summary' })
      return
    }

    // Unreleased assignments open in a dialog, with a preview for archived classrooms.
    if (assignment.is_draft || isScheduledAssignment(assignment)) {
      setEditAssignment(assignment)
      writeCookie(cookieName, 'summary')
      setSelection({ mode: 'summary' })
      updateSearchParams?.((params) => {
        params.set('tab', 'assignments')
        params.delete('assignmentId')
        params.delete('surveyId')
        params.delete('assignmentStudentId')
      }, { replace: true })
    } else {
      writeCookie(cookieName, value)
      setSelection({ mode: 'assignment', assignmentId: value })
    }
  }, [classroom.id, currentAssignments, currentSurveys, completeClasswork, hasCurrentClassroomData, isUrlSelectionControlled, loading, selectedAssignmentIdProp, selectedSurveyIdProp, updateSearchParams])

  useEffect(() => {
    function onSelectionEvent(e: Event) {
      if (isUrlSelectionControlled) return
      const event = e as CustomEvent<{ classroomId?: string; value?: string }>
      if (!event.detail) return
      if (event.detail.classroomId !== classroom.id) return

      const value = event.detail.value
      if (!value || value === 'summary') {
        setSelection({ mode: 'summary' })
        return
      }
      const assignment = currentAssignments.find((a) => a.id === value)
      if (!assignment) {
        setSelection({ mode: 'summary' })
        return
      }
      // Unreleased assignments open in a dialog, with a preview for archived classrooms.
      if (assignment.is_draft || isScheduledAssignment(assignment)) {
        setEditAssignment(assignment)
        setSelection({ mode: 'summary' })
      } else {
        setSelection({ mode: 'assignment', assignmentId: value })
      }
    }

    window.addEventListener(TEACHER_ASSIGNMENTS_SELECTION_EVENT, onSelectionEvent)
    return () => window.removeEventListener(TEACHER_ASSIGNMENTS_SELECTION_EVENT, onSelectionEvent)
  }, [classroom.id, currentAssignments, isUrlSelectionControlled])

  const selectedAssignmentSummary = useMemo(() => {
    if (selection.mode !== 'assignment') return null
    return currentAssignments.find((item) => item.id === selection.assignmentId) ?? null
  }, [currentAssignments, selection])
  const selectedTitle = selectedAssignmentSummary
    ? assessmentLabel(selectedAssignmentSummary.title, codes.get(selectedAssignmentSummary.id))
    : undefined
  const selectedAssignmentIdentity = selection.mode === 'assignment' ? selection.assignmentId : null
  useEffect(() => {
    if (!isActive || selection.mode !== 'summary') return
    // A single timer covers every visible card, including deadlines later today.
    let timer: number | undefined
    function updateClock() {
      const now = Date.now()
      setClassworkNow(now)
      const next = Math.min(...currentAssignments.map(row => Date.parse(row.due_at)).filter(time => time >= now))
      if (Number.isFinite(next)) timer = window.setTimeout(updateClock, Math.min(86400000, next - now + 1))
    }
    updateClock()
    return () => window.clearTimeout(timer)
  }, [isActive, selection.mode, currentAssignments])

  const selectedAssignmentBelongsToCurrentClassroom =
    selection.mode === 'assignment' &&
    hasCurrentClassroomData &&
    selectedAssignmentSummary?.classroom_id === classroom.id

  useEffect(() => {
    if (!selectedAssignmentIdentity || !selectedAssignmentBelongsToCurrentClassroom) {
      setSelectedAssignmentData(null)
      setAssignmentAiGradingRun(null)
      setSelectedAssignmentError('')
      setSelectedAssignmentLoading(false)
      return
    }

    const assignmentId = selectedAssignmentIdentity
    const classroomId = classroom.id
    const snapshot = selectedAssignmentSnapshotRef.current
    const hasOwnedSnapshot = snapshot?.assignment.id === assignmentId &&
      snapshot.assignment.classroom_id === classroomId
    let ignore = false

    async function loadSelectedAssignment() {
      setSelectedAssignmentLoading(true)
      setSelectedAssignmentError('')
      if (!hasOwnedSnapshot) {
        setSelectedAssignmentData(null)
        setAssignmentAiGradingRun(null)
      }
      try {
        const data = await fetchJSONWithCache(
          `teacher-assignment-detail:${assignmentId}:${refreshCounter}`,
          async () => {
            const response = await fetch(`/api/teacher/assignments/${assignmentId}`)
            const payload = await response.json()
            if (!response.ok) {
              throw new Error(payload.error || 'Failed to load assignment')
            }
            return payload
          },
          2_000,
        )

        if (ignore || currentClassroomIdRef.current !== classroomId) return

        setSelectedAssignmentData({
          assignment: data.assignment,
          students: (data.students || []) as StudentSubmissionRow[],
        })
        setAssignmentAiGradingRun((data.active_ai_grading_run as AssignmentAiGradingRunSummary | null) ?? null)
      } catch (err: any) {
        if (ignore || currentClassroomIdRef.current !== classroomId) return
        setSelectedAssignmentError(err.message || 'Failed to load assignment')
        // Warm failures preserve this owner's successful student rows and active run.
        if (!hasOwnedSnapshot) {
          setSelectedAssignmentData(null)
          setAssignmentAiGradingRun(null)
        }
      } finally {
        if (!ignore && currentClassroomIdRef.current === classroomId) {
          setSelectedAssignmentLoading(false)
        }
      }
    }

    loadSelectedAssignment()
    return () => {
      ignore = true
    }
  }, [classroom.id, refreshCounter, selectedAssignmentBelongsToCurrentClassroom, selectedAssignmentIdentity])

  useEffect(() => {
    if (selection.mode !== 'assignment') {
      setSelectedStudentId(null)
      setWorkspaceLoading(false)
      return
    }
  }, [selection])

  const activeSelectedAssignmentData = useMemo(() => {
    if (selection.mode !== 'assignment' || !selectedAssignmentBelongsToCurrentClassroom || !selectedAssignmentData) {
      return null
    }
    if (selectedAssignmentData.assignment.classroom_id !== classroom.id) return null
    return selectedAssignmentData.assignment.id === selection.assignmentId
      ? selectedAssignmentData
      : null
  }, [classroom.id, selectedAssignmentBelongsToCurrentClassroom, selectedAssignmentData, selection])

  const selectedAssignmentColdLoading = selectedAssignmentLoading && !activeSelectedAssignmentData
  const retrySelectedAssignment = useCallback((event: MouseEvent<HTMLButtonElement>) => {
    if (event.currentTarget === document.activeElement) {
      classworkRegionRef.current?.focus({ preventScroll: true })
    }
    setRefreshCounter((count) => count + 1)
  }, [])

  const activeAssignmentAiRun = useMemo(() => {
    if (selection.mode !== 'assignment' || !selectedAssignmentBelongsToCurrentClassroom || !assignmentAiGradingRun) {
      return null
    }
    return assignmentAiGradingRun.assignment_id === selection.assignmentId
      ? assignmentAiGradingRun
      : null
  }, [assignmentAiGradingRun, selectedAssignmentBelongsToCurrentClassroom, selection])
  const activeAssignmentAiRunId = activeAssignmentAiRun?.id ?? null
  const hasActiveAssignmentAiRun = isAssignmentAiGradingRunActive(activeAssignmentAiRun)

  // Notify parent about selected assignment for sidebar
  useEffect(() => {
    if (selection.mode === 'summary') {
      onSelectAssignment?.(null)
    } else if (activeSelectedAssignmentData) {
      const { assignment } = activeSelectedAssignmentData
      onSelectAssignment?.({
        title: assessmentLabel(assignment.title, codes.get(assignment.id)),
        instructions: assignment.instructions_markdown || assignment.rich_instructions || assignment.description,
      })
    } else if (selectedAssignmentSummary && selectedTitle !== undefined) {
      onSelectAssignment?.({
        title: selectedTitle,
        instructions:
          selectedAssignmentSummary.instructions_markdown ||
          selectedAssignmentSummary.rich_instructions ||
          selectedAssignmentSummary.description,
      })
    } else {
      onSelectAssignment?.(null)
    }
  }, [activeSelectedAssignmentData, onSelectAssignment, selectedAssignmentSummary, selection.mode, codes, selectedTitle])

  // Notify parent of view mode changes
  useEffect(() => {
    onViewModeChange?.(selection.mode === 'assignment' ? 'assignment' : 'summary')
  }, [selection.mode, onViewModeChange])

  useEffect(() => {
    onEditModeChange?.(assignmentEditMode)
  }, [assignmentEditMode, onEditModeChange])

  useEffect(() => {
    return () => {
      onEditModeChange?.(false)
    }
  }, [onEditModeChange])

  useEffect(() => {
    setAssignmentEditMode(false)
  }, [classroom.id])

  useEffect(() => {
    if (isActive && !isReadOnly) return
    setAssignmentEditMode(false)
  }, [isActive, isReadOnly])

  useEffect(() => {
    if (!assignmentEditMode) return

    function handleKeyDown(event: KeyboardEvent) {
      if (event.key !== 'Escape' || event.defaultPrevented) return
      const hasActiveOverlay = Array.from(document.querySelectorAll('[role="dialog"], [role="menu"]'))
        .some((overlay) => !overlay.closest('[hidden], [inert], [aria-hidden="true"]'))
      if (hasActiveOverlay) return
      const target = event.target
      if (
        target instanceof HTMLElement &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.tagName === 'SELECT' ||
          target.isContentEditable)
      ) {
        return
      }

      event.preventDefault()
      setAssignmentEditMode(false)
    }

    // PointerSensor cancels at document without consuming Escape. Mark that
    // event before sensor cancellation so it cannot also exit list editing.
    function preserveModeDuringDragCancel(event: KeyboardEvent) {
      if (event.key === 'Escape' && classworkDragActiveRef.current) event.preventDefault()
    }

    window.addEventListener('keydown', preserveModeDuringDragCancel, true)
    window.addEventListener('keydown', handleKeyDown)
    return () => {
      classworkDragActiveRef.current = false
      window.removeEventListener('keydown', preserveModeDuringDragCancel, true)
      window.removeEventListener('keydown', handleKeyDown)
    }
  }, [assignmentEditMode])

  function handleCreateSuccess(created: Assignment) {
    if (currentClassroomIdRef.current !== classroom.id) {
      invalidateAssignmentLists('teacher', classroom.id)
      void positionCreatedClasswork('assignment', created.id)
      return
    }
    // Optimistically add the new assignment to the list
    setAssignments((prev) => {
      const existing = prev.find((item) => item.id === created.id)
      return existing
        ? prev.map((item) => item.id === created.id ? { ...item, ...created } : item)
        : [...prev, created]
    })
    void positionCreatedClasswork('assignment', created.id)
  }

  function handleEditSuccess(updated: Assignment) {
    invalidateAssignmentLists('teacher', classroom.id)
    if (currentClassroomIdRef.current !== classroom.id) return
    // Optimistically update the assignment in the list
    setAssignments((prev) =>
      prev.map((assignment) =>
        assignment.id === updated.id ? { ...assignment, ...updated } : assignment
      )
    )
    // Update selected assignment if it's the one being edited
    setSelectedAssignmentData((prev) => {
      if (!prev || prev.assignment.id !== updated.id) return prev
      return { ...prev, assignment: updated }
    })
    // Reload to ensure consistency
    loadAssignments()
  }

  const closeAssignmentModal = useCallback(() => {
    setAssignmentInstructionsMode('visual')
    setEditAssignment(null)
    setIsCreateModalOpen(false)
  }, [])

  const setSelectionAndPersist = useCallback((
    next: TeacherAssignmentSelection,
    options: { updateUrl?: boolean; replace?: boolean } = {},
  ) => {
    const cookieName = `teacherAssignmentsSelection:${classroom.id}`
    const cookieValue =
      next.mode === 'summary'
        ? 'summary'
        : next.mode === 'assignment'
          ? next.assignmentId
          : `survey:${next.surveyId}`
    writeCookie(cookieName, cookieValue)
    setSelection(next)
    if (options.updateUrl === false || !updateSearchParams) return

    updateSearchParams((params) => {
      params.set('tab', 'assignments')
      if (next.mode === 'assignment') {
        params.set('assignmentId', next.assignmentId)
      } else {
        params.delete('assignmentId')
      }
      if (next.mode === 'survey') {
        params.set('surveyId', next.surveyId)
      } else {
        params.delete('surveyId')
      }
      params.delete('assignmentStudentId')
    }, { replace: options.replace })
  }, [classroom.id, updateSearchParams])

  const setSelectedStudentAndNavigate = useCallback((
    studentId: string | null,
    options: { updateUrl?: boolean; replace?: boolean } = {},
  ) => {
    setSelectedStudentId(studentId)
    setGradeCopyDialog(null)
    if (options.updateUrl === false || !updateSearchParams || selection.mode !== 'assignment') return

    updateSearchParams((params) => {
      params.set('tab', 'assignments')
      params.set('assignmentId', selection.assignmentId)
      if (studentId) {
        params.set('assignmentStudentId', studentId)
      } else {
        params.delete('assignmentStudentId')
      }
    }, { replace: options.replace })
  }, [selection, updateSearchParams])

  const sortedStudents = useMemo(() => {
    if (!selectedAssignmentData) return []
    const rows = [...selectedAssignmentData.students]
    if (sortColumn === 'status') {
      const submittedStatuses = new Set<AssignmentStatus>([
        'submitted_on_time', 'submitted_late', 'graded', 'returned', 'resubmitted',
      ])
      rows.sort((a, b) => {
        const rankA = submittedStatuses.has(a.status) ? 0 : 1
        const rankB = submittedStatuses.has(b.status) ? 0 : 1
        const cmp = rankA - rankB
        if (cmp !== 0) return applyDirection(cmp, sortDirection)
        return compareByNameFields(
          { firstName: a.student_first_name, lastName: a.student_last_name, id: a.student_email },
          { firstName: b.student_first_name, lastName: b.student_last_name, id: b.student_email },
          'last_name',
          sortDirection
        )
      })
    } else {
      const nameColumn = sortColumn === 'first' ? 'first_name' as const : 'last_name' as const
      rows.sort((a, b) =>
        compareByNameFields(
          { firstName: a.student_first_name, lastName: a.student_last_name, id: a.student_email },
          { firstName: b.student_first_name, lastName: b.student_last_name, id: b.student_email },
          nameColumn,
          sortDirection
        )
      )
    }
    return rows
  }, [selectedAssignmentData, sortColumn, sortDirection])

  const inboxScope = inbox && inbox.assignment === selectedAssignmentIdentity &&
    inbox.classroom === classroom.id && !isReadOnly ? inbox : null
  useEffect(() => {
    if (!inboxScope) setInbox(null)
  }, [inboxScope])

  // Keep the first roster stable while grades save. Only work still awaiting
  // a mark is eligible for an AI grading request.
  const currentStudentRows = useMemo(() => {
    if (!activeSelectedAssignmentData) return []
    if (!inboxScope) return sortedStudents
    return sortedStudents.filter(row => inboxScope.ids?.has(row.student_id) ?? isInboxSubmission(row.doc))
  }, [activeSelectedAssignmentData, sortedStudents, inboxScope])

  const studentRowIds = useMemo(() => currentStudentRows.map((s) => s.student_id), [currentStudentRows])
  const dueAtMs = useMemo(
    () => (activeSelectedAssignmentData ? new Date(activeSelectedAssignmentData.assignment.due_at).getTime() : 0),
    [activeSelectedAssignmentData],
  )
  const selectedAssignmentKey =
    selection.mode === 'assignment' ? selection.assignmentId : null
  const selectedStudentRow = useMemo(() => {
    if (!selectedStudentId) return null
    return currentStudentRows.find((student) => student.student_id === selectedStudentId) ?? null
  }, [currentStudentRows, selectedStudentId])
  const activeSelectedStudentId = selectedStudentRow?.student_id ?? null
  const selectedAssignmentId = selectedAssignmentBelongsToCurrentClassroom ? selection.assignmentId : null
  const splitPaneViewSessionKey = selectedAssignmentId
    ? getAssignmentSplitPaneViewSessionKey(classroom.id, selectedAssignmentId)
    : null
  const splitPaneView = inboxScope ? 'students-grading' : splitPaneViewState.key === splitPaneViewSessionKey
    ? splitPaneViewState.view
    : getDefaultAssignmentSplitPaneView()

  const isIndividualStudentView = splitPaneView === 'content-grading'
  const [reviewGroup, setReviewGroup] = useState<ReviewGroup>('all')
  const [reviewConfirm, setReviewConfirm] = useState<ReviewConfirmation | null>(null)
  const [lastBatch, setLastBatch] = useState<Set<string> | null>(null)
  const pendingBatch = useRef<{ run: string; ids: Set<string> } | null>(null)
  const reviewOwner = JSON.stringify([classroom.id, selectedAssignmentId])
  const currentReviewOwner = useRef(reviewOwner)
  currentReviewOwner.current = reviewOwner
  useEffect(() => {
    setReviewGroup('all')
    setReviewConfirm(null)
    setShowBatchAutoGradeConfirm(false)
    setLastBatch(null)
    pendingBatch.current = null
  }, [reviewOwner])

  const reviewGroups = useMemo(() => groupAssignmentRows(currentStudentRows, lastBatch), [currentStudentRows, lastBatch])
  const rosterGroup = reviewGroups.review.length ? 'review'
    : reviewGroups.resubmitted.length ? 'resubmitted'
    : reviewGroups.batch.length ? 'batch' : 'return'
  // Keep the open paper on screen after a save. Only the live group can
  // receive a batch action, even while the teacher finishes feedback.
  const navigationRows = useMemo(() => {
    const members = reviewGroups[reviewGroup]
    if (!selectedStudentRow || members.includes(selectedStudentRow)) return members
    const included = new Set([...members, selectedStudentRow])
    return currentStudentRows.filter(row => included.has(row))
  }, [reviewGroup, reviewGroups, selectedStudentRow, currentStudentRows])
  const selectedStudentIndex = navigationRows.findIndex(row => row === selectedStudentRow)
  const compactReview = workspaceWidth > 0 && workspaceWidth < 700
  const narrowReview = workspaceWidth > 0 && workspaceWidth < 350
  const {
    selectedIds: tableSelectedIds,
    toggleSelect: batchToggleSelect,
    toggleSelectAll: batchToggleSelectAll,
    allSelected: batchAllSelected,
    someSelected: batchSomeSelected,
    clearSelection: batchClearSelection,
    setSelection: batchSetSelection,
  } = useTableSelection(studentRowIds)
  const batchSelectedIds = useMemo(
    () => isIndividualStudentView
      ? new Set(activeSelectedStudentId ? [activeSelectedStudentId] : [])
      : tableSelectedIds,
    [activeSelectedStudentId, isIndividualStudentView, tableSelectedIds],
  )
  const actionGroup = inboxScope ? 'all' : isIndividualStudentView ? reviewGroup : rosterGroup
  const actionRows = reviewGroups[actionGroup]
  const targets = useMemo(() => reviewTargets(inboxScope
    ? actionRows.filter(row => tableSelectedIds.has(row.student_id) && isInboxSubmission(row.doc))
    : actionRows, getStudentDisplayName), [actionRows, inboxScope, tableSelectedIds])
  const batchSelectedCount = batchSelectedIds.size
  const gradeCopyOwnerKey = JSON.stringify([classroom.id, selectedAssignmentId, selectedStudentId])
  const activeGradeCopyDialog = gradeCopyDialog?.ownerKey === gradeCopyOwnerKey &&
    gradeCopyDialog.recipients === batchSelectedIds
    ? gradeCopyDialog
    : null
  useEffect(() => {
    if (gradeCopyDialog && !activeGradeCopyDialog) setGradeCopyDialog(null)
  }, [gradeCopyDialog, activeGradeCopyDialog])
  const repoBatchOwner = JSON.stringify([recoveryUserId, classroom.id, selectedAssignmentId])
  const showRepoBatchConfirm = repoBatchConfirmOwner === repoBatchOwner
  useEffect(() => { setRepoBatchConfirmOwner(null) }, [repoBatchOwner])
  const repoApprovalStudentId = [...batchSelectedIds][0] ?? null
  const repoApprovalKey = JSON.stringify([repoBatchOwner, repoApprovalStudentId])

  useEffect(() => {
    if (!selectedAssignmentId || !repoApprovalStudentId) { setRepoApproval(null); return }
    const controller = new AbortController()
    const url = `/api/teacher/assignments/${selectedAssignmentId}/students/${repoApprovalStudentId}/repolight/runs`
    setRepoApproval(null)
    void fetchJSONWithCache(`repolight-batch-access:${repoApprovalKey}`, async () => {
      const response = await fetch(url, { signal: controller.signal, cache: 'no-store' })
      if (!response.ok) throw new Error('Repository analysis unavailable')
      return repoLightContextReplySchema.parse(await response.json())
    }, 0).then(context => {
      if (!controller.signal.aborted) setRepoApproval({ key: repoApprovalKey, ready: context.state === 'ready' })
    }).catch(() => {
      if (!controller.signal.aborted) setRepoApproval({ key: repoApprovalKey, ready: false })
    })
    return () => controller.abort()
  }, [repoApprovalKey, repoApprovalStudentId, selectedAssignmentId])

  useEffect(() => {
    setRepoBatchQuota(null)
    if (!showRepoBatchConfirm || !selectedAssignmentId || !repoApprovalStudentId) return
    const controller = new AbortController()
    const url = `/api/teacher/assignments/${selectedAssignmentId}/students/${repoApprovalStudentId}/repolight/runs?quota=1`
    void fetchJSONWithCache(`repolight-batch-quota:${repoApprovalKey}`, async () => {
      const response = await fetch(url, { cache: 'no-store', signal: controller.signal })
      if (!response.ok) throw new Error('Repository allowance unavailable')
      return repoLightContextReplySchema.parse(await response.json())
    }, 0).then(context => {
      if (!controller.signal.aborted && context.state === 'ready' && context.quota) {
        setRepoBatchQuota({ key: repoApprovalKey, quota: context.quota })
      }
    }).catch(() => { /* The server still enforces the allowance on analysis. */ })
    return () => controller.abort()
  }, [repoApprovalKey, repoApprovalStudentId, selectedAssignmentId, showRepoBatchConfirm])

  const repoBatch = useRepoLightBatchController({
    actorId: recoveryUserId,
    classroomId: classroom.id,
    assignmentId: selectedAssignmentId,
    assignmentTitle: selectedAssignmentSummary?.title,
    onError: setError,
    onComplete: () => {
      setPendingGradeRefresh(classroom.id)
      setRefreshCounter(count => count + 1)
      setGradeSelectedRefreshCounter(count => count + 1)
    },
  })
  const { open: repoBatchOpen, running: repoBatchRunning, progress: repoBatchProgress, results: repoBatchResults, names: repoBatchNames } = repoBatch
  const repoDeferredCount = repoBatch.checkpoint?.students.length ?? 0
  const repoQuota = repoBatchQuota?.key === repoApprovalKey ? repoBatchQuota.quota : null
  const repoConfirmDescription = repoQuota
    ? `${REPO_BATCH_DESCRIPTION}\n\n${repoQuota.remaining} of ${repoQuota.limit} daily analyses remaining. Resets ${formatRepoLightReset(repoQuota.resetsAt)}.${batchSelectedCount > repoQuota.remaining ? ' Current saved reports can still be used.' : ''}`
    : REPO_BATCH_DESCRIPTION
  const repoBatchRoster = useMemo(() => currentStudentRows.map(row => ({
    studentId: row.student_id,
    expectedDocUpdatedAt: row.doc?.updated_at ?? null,
    name: [row.student_first_name, row.student_last_name].filter(Boolean).join(' ') || row.student_email,
  })), [currentStudentRows])

  const handleGradeTemplateChange = useCallback((template: TeacherAssignmentGradeTemplate | null) => {
    setGradeSelectedTemplate(template)
  }, [])
  const handleGradePersistenceStateChange = useCallback((state: TeacherAssignmentGradePersistenceState) => {
    setWorkspaceGradePersistence(state)
  }, [])

  useEffect(() => {
    if (selection.mode !== 'assignment') return
    setSelectedStudentId(null)
    setWorkspaceLoading(false)
    setWorkspaceGradePersistence({ hasPendingChanges: false, isSaving: false })
    batchClearSelection()
  }, [batchClearSelection, selectedAssignmentKey, selection.mode])

  const batchSelectedReturnSummary = useMemo(() => {
    let returnableCount = 0
    let blockedCount = 0
    let missingCount = 0
    let alreadyReturnedCount = 0

    for (const student of currentStudentRows) {
      if (!batchSelectedIds.has(student.student_id)) continue

      switch (getBatchReturnEligibility(student.doc)) {
        case 'returnable':
          returnableCount += 1
          break
        case 'blocked':
          blockedCount += 1
          break
        case 'missing':
          missingCount += 1
          break
        case 'already_returned':
          alreadyReturnedCount += 1
          break
      }
    }

    return { returnableCount, blockedCount, missingCount, alreadyReturnedCount }
  }, [batchSelectedIds, currentStudentRows])

  useEffect(() => {
    if (!info) return
    showMessage({ text: info, tone: 'info' })
    setInfo('')
  }, [info, showMessage])

  useEffect(() => {
    if (!selectedAssignmentKey || !activeAssignmentAiRunId || !hasActiveAssignmentAiRun) return

    setUnavailableAssignmentAiPollKey(null)
    const pollKey = `${selectedAssignmentKey}:${activeAssignmentAiRunId}`
    return startAiGradingRunPolling({
      resource: 'assignment',
      resourceId: selectedAssignmentKey,
      runId: activeAssignmentAiRunId,
      statusUrl: `/api/teacher/assignments/${selectedAssignmentKey}/auto-grade-runs/${activeAssignmentAiRunId}`,
      onRun: setAssignmentAiGradingRun,
      onUnavailable: () => {
        setUnavailableAssignmentAiPollKey(pollKey)
        setError('Grading status is unavailable. Reload this page to reconnect to the saved run.')
      },
    })
  }, [activeAssignmentAiRunId, classroom.id, hasActiveAssignmentAiRun, selectedAssignmentKey])

  useEffect(() => {
    if (!activeAssignmentAiRun || hasActiveAssignmentAiRun) return

    const handledKey = `${activeAssignmentAiRun.id}:${activeAssignmentAiRun.status}:${activeAssignmentAiRun.processed_count}:${activeAssignmentAiRun.failed_count}`
    if (handledCompletedRunKeysRef.current.has(handledKey)) return
    handledCompletedRunKeysRef.current.add(handledKey)

    setPendingGradeRefresh(classroom.id)
    const message = formatAssignmentAiGradingRunMessage(activeAssignmentAiRun)
    const batch = pendingBatch.current
    if (batch?.run === activeAssignmentAiRun.id) {
      pendingBatch.current = null
      if (activeAssignmentAiRun.completed_count === batch.ids.size) {
        setLastBatch(batch.ids)
        if (selectedStudentId && batch.ids.has(selectedStudentId)) setReviewGroup('batch')
      }
    }
    setRefreshCounter((count) => count + 1)
    if (selectedStudentId) {
      setGradeSelectedRefreshCounter((count) => count + 1)
    }

    if (message.error) {
      setError(message.error)
      setInfo('')
    } else {
      setInfo(message.info)
      setError('')
    }
  }, [activeAssignmentAiRun, classroom.id, hasActiveAssignmentAiRun, selectedStudentId])

  async function handleBatchAutoGrade(confirmation?: ReviewConfirmation) {
    if (!canAiGrade || !activeSelectedAssignmentData || selectedStudentActionsBusy) return
    if (confirmation && (confirmation.owner !== reviewOwner || groupGradeDisabled)) return
    const ids = confirmation ? Object.keys(confirmation.targets.revisions) : Array.from(batchSelectedIds)
    if (!ids.length || ids.length > ASSIGNMENT_GRADING_BATCH_LIMIT) return
    setBatchProgressCount(ids.length)
    setIsAutoGrading(true)
    setError('')
    setInfo('')
    try {
      const res = await fetch(`/api/teacher/assignments/${activeSelectedAssignmentData.assignment.id}/auto-grade`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          student_ids: ids,
          ...(confirmation && {
            review_group: confirmation.group === 'batch' ? 'all' : confirmation.group,
            revisions: confirmation.targets.revisions,
          }),
        }),
      })
      const data = await res.json()
      if (currentReviewOwner.current !== reviewOwner) return
      if (res.status === 202 && data.run) {
        pendingBatch.current = confirmation ? { run: data.run.id, ids: new Set(ids) } : null
        setLastBatch(null)
        if (reviewGroup === 'batch') setReviewGroup('all')
        setAssignmentAiGradingRun(data.run as AssignmentAiGradingRunSummary)
        if (!confirmation && !isIndividualStudentView) batchClearSelection()
        return
      }
      if (res.status === 409 && data.run) {
        setAssignmentAiGradingRun(data.run as AssignmentAiGradingRunSummary)
        throw new Error(data.error || 'Another grading run is already active')
      }
      if (confirmation && res.status === 409) setRefreshCounter(c => c + 1)
      if (!res.ok) throw new Error(data.error || 'Auto-grade failed')
      const total = (data.graded_count ?? 0) + (data.skipped_count ?? 0)
      if (data.graded_count === 0) {
        setError('No gradable content found — submissions may be empty')
      } else if (data.skipped_count > 0) {
        setInfo(`Graded ${data.graded_count} of ${total} • ${data.skipped_count} skipped`)
        setError('')
      }
      if (!confirmation && !isIndividualStudentView) batchClearSelection()
      // Reload assignment data to refresh statuses/grades
      setRefreshCounter((c) => c + 1)
      if (selectedStudentId) {
        setGradeSelectedRefreshCounter((c) => c + 1)
      }
    } catch (err: any) {
      if (currentReviewOwner.current === reviewOwner) setError(err.message || 'Auto-grade failed')
    } finally {
      setIsAutoGrading(false)
    }
  }

  async function handleBatchReturn() {
    if (!selectedAssignmentData || batchSelectedCount === 0 || selectedStudentActionsBusy) return
    if (workspaceGradePersistence.hasPendingChanges || workspaceGradePersistence.isSaving) {
      setError('Wait for the current grade to finish saving before returning work')
      return
    }
    setBatchProgressCount(batchSelectedCount)
    setIsReturning(true)
    setError('')
    setInfo('')
    try {
      const res = await fetch(`/api/teacher/assignments/${selectedAssignmentData.assignment.id}/return`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ student_ids: Array.from(batchSelectedIds) }),
      })
      const data = await res.json()
      if (!res.ok) throw new Error(data.error || 'Return failed')
      const returnedCount = Number(data.returned_count ?? 0)
      const clearedCount = Number(data.cleared_count ?? returnedCount)
      const createdCount = Number(data.created_count ?? 0)
      const blockedCount = Number(data.blocked_count ?? 0)
      const alreadyReturnedCount = Number(data.already_returned_count ?? 0)
      const missingCount = Number(data.missing_count ?? 0)
      const returnedStudentIds = Array.isArray(data.returned_student_ids)
        ? data.returned_student_ids.filter((value: unknown): value is string => typeof value === 'string')
        : []
      const alreadyReturnedStudentIds = Array.isArray(data.already_returned_student_ids)
        ? data.already_returned_student_ids.filter((value: unknown): value is string => typeof value === 'string')
        : []
      const completedStudentIds = new Set([...returnedStudentIds, ...alreadyReturnedStudentIds])
      const remainingSelectedIds = Array.from(batchSelectedIds).filter(
        (studentId) => !completedStudentIds.has(studentId)
      )
      if (!isIndividualStudentView && remainingSelectedIds.length > 0) {
        batchSetSelection(remainingSelectedIds)
      } else if (!isIndividualStudentView) {
        batchClearSelection()
      }

      const updatedCount = Math.max(0, returnedCount - createdCount)
      const summaryParts: string[] = []
      if (updatedCount > 0) {
        summaryParts.push(`Returned ${updatedCount}`)
      }
      if (createdCount > 0) {
        summaryParts.push(`Created ${createdCount} zero-grade return${createdCount === 1 ? '' : 's'}`)
      }
      if (alreadyReturnedCount > 0) {
        summaryParts.push(`Skipped ${alreadyReturnedCount} already returned`)
      }
      if (blockedCount > 0) {
        summaryParts.push(`Blocked ${blockedCount} partial-rubric draft${blockedCount === 1 ? '' : 's'}`)
      }
      if (missingCount > 0) {
        summaryParts.push(`${missingCount} unavailable`)
      }
      if (returnedCount === 0 && clearedCount > 0) {
        summaryParts.push(`Cleared ${clearedCount}`)
      }
      setInfo(summaryParts.join(' • '))
      setShowReturnConfirm(false)
      if (activeSelectedStudentId && completedStudentIds.has(activeSelectedStudentId)) {
        setGradeSelectedRefreshCounter((count) => count + 1)
      }
      invalidateAssignmentLists('teacher', classroom.id)
      setPendingGradeRefresh(null)
      await loadAssignments()
      // Reload assignment detail data to refresh statuses/grades
      setRefreshCounter((c) => c + 1)
    } catch (err: any) {
      setError(err.message || 'Return failed')
    } finally {
      setIsReturning(false)
    }
  }

  async function handleGradeSelected(applyTarget: AssignmentGradeApplyTarget) {
    const assignmentData = activeSelectedAssignmentData
    const template = activeGradeSelectedTemplate
    if (!assignmentData || !template || !activeGradeCopyDialog || isGradeCopyConfirmDisabled) return

    const copyGrade = applyTarget !== 'comments'
    const copyComment = applyTarget !== 'grade'
    const studentIds = Array.from(activeGradeCopyDialog.recipients)
    const copyTargetLabel = gradeCopyLabel[applyTarget]
    const expectedDocUpdatedAtByStudent = Object.fromEntries(
      studentIds.map((studentId) => {
        const student = assignmentData.students.find((row) => row.student_id === studentId)
        return [studentId, student?.doc?.updated_at ?? null]
      }),
    )
    setBatchProgressCount(studentIds.length)
    setIsGradeSelectedSaving(true)
    setError('')
    setInfo('')
    setGradeCopyDialog((dialog) => dialog && { ...dialog, error: '' })
    try {
      const res = await fetch(`/api/teacher/assignments/${assignmentData.assignment.id}/grade-selected`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          student_ids: studentIds,
          expected_doc_updated_at_by_student: expectedDocUpdatedAtByStudent,
          apply_target: applyTarget,
          ...(copyGrade
            ? {
                score_completion: template.scoreCompletion,
                score_thinking: template.scoreThinking,
                score_workflow: template.scoreWorkflow,
                save_mode: template.gradeMode,
              }
            : {}),
          ...(copyComment ? { feedback: template.feedbackDraft } : {}),
        }),
      })
      const data = await res.json()
      if (!res.ok) throw new Error(data.error || `Failed to copy ${copyTargetLabel}`)

      const updatedDocs: GradeSelectedUpdatedDoc[] = Array.isArray(data.docs)
        ? data.docs.filter((doc: unknown): doc is GradeSelectedUpdatedDoc =>
            !!doc && typeof doc === 'object' && typeof (doc as { student_id?: unknown }).student_id === 'string'
          )
        : []
      const docsByStudentId = new Map<string, GradeSelectedUpdatedDoc>(
        updatedDocs.map((doc) => [doc.student_id, doc])
      )

      if (docsByStudentId.size > 0) {
        setSelectedAssignmentData((prev) => {
          if (!prev || prev.assignment.id !== assignmentData.assignment.id) return prev

          const nextStudents = prev.students.map((student) => {
            const updatedDoc = docsByStudentId.get(student.student_id)
            if (!updatedDoc) return student

            return {
              ...student,
              doc: {
                ...(student.doc ?? {}),
                ...updatedDoc,
              },
              status: calculateAssignmentStatus(prev.assignment, updatedDoc as any),
              student_updated_at: updatedDoc.updated_at ?? student.student_updated_at,
            }
          })

          return { ...prev, students: nextStudents }
        })
      }

      const updatedCount = Number(data.updated_count ?? docsByStudentId.size)
      if (updatedCount > 0) setPendingGradeRefresh(classroom.id)
      setInfo(`Copied ${copyTargetLabel} to ${updatedCount} selected student${updatedCount === 1 ? '' : 's'}`)
      setGradeCopyDialog(null)

      if (activeSelectedStudentId && docsByStudentId.has(activeSelectedStudentId)) {
        setGradeSelectedRefreshCounter((count) => count + 1)
      }
    } catch (err) {
      const message = err instanceof Error ? err.message : `Failed to copy ${copyTargetLabel}`
      setGradeCopyDialog((dialog) => dialog && { ...dialog, error: message })
    } finally {
      setIsGradeSelectedSaving(false)
    }
  }


  useEffect(() => {
    const nextView = splitPaneViewSessionKey
      ? parseAssignmentSplitPaneView(safeSessionGetJson<unknown>(splitPaneViewSessionKey))
      : getDefaultAssignmentSplitPaneView()
    setSplitPaneViewState({
      key: splitPaneViewSessionKey,
      view: nextView,
    })
  }, [splitPaneViewSessionKey])

  const setPersistedSplitPaneView = useCallback((
    next:
      | AssignmentSplitPaneView
      | ((current: AssignmentSplitPaneView) => AssignmentSplitPaneView),
  ) => {
    setSplitPaneViewState((current) => {
      const currentView = current.key === splitPaneViewSessionKey
        ? current.view
        : getDefaultAssignmentSplitPaneView()
      const nextView = typeof next === 'function' ? next(currentView) : next

      if (splitPaneViewSessionKey) {
        safeSessionSetJson(splitPaneViewSessionKey, nextView)
      }

      return {
        key: splitPaneViewSessionKey,
        view: nextView,
      }
    })
  }, [splitPaneViewSessionKey])

  const selectedSurveyId = selection.mode === 'survey' ? selection.surveyId : null
  const selectedSurvey = useMemo(() => {
    if (!selectedSurveyId) return null
    return currentSurveys.find((survey) => survey.id === selectedSurveyId) ?? null
  }, [currentSurveys, selectedSurveyId])

  const patchSelectedSurvey = useCallback(async (update: Record<string, unknown>) => {
    if (!selectedSurveyId) return
    setSurveyActionBusy(true)
    setError('')
    try {
      const response = await fetch(`/api/teacher/surveys/${selectedSurveyId}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(update),
      })
      const data = await response.json()
      if (!response.ok) throw new Error(data.error || 'Failed to update survey')
      setSurveys((current) =>
        current.map((survey) =>
          survey.id === selectedSurveyId ? { ...survey, ...data.survey } : survey
        )
      )
      invalidateCachedJSON(`teacher-surveys:${classroom.id}`)
      invalidateCachedJSON(`student-surveys:${classroom.id}`)
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to update survey')
    } finally {
      setSurveyActionBusy(false)
    }
  }, [classroom.id, selectedSurveyId])

  const {
    scrollRef: classPaneScrollRef,
    preserveScrollPosition: preserveClassPaneScrollPosition,
  } = useScrollPositionMemory<HTMLDivElement>({
    key: selectedAssignmentId,
    enabled: splitPaneView !== 'content-grading' && !selectedAssignmentColdLoading,
    storageKey: selectedAssignmentId
      ? `teacher-assignment-student-scroll:${classroom.id}:${selectedAssignmentId}`
      : null,
    restoreToken: [
      activeSelectedStudentId ?? 'none',
      currentStudentRows.length,
      selectedAssignmentColdLoading ? 'loading' : 'ready',
      classPaneRestoreCounter,
    ].join(':'),
  })

  const queueClassPaneScrollRestore = useCallback(() => {
    preserveClassPaneScrollPosition()
    setClassPaneRestoreCounter((count) => count + 1)
  }, [preserveClassPaneScrollPosition])

  const handleGoPrevStudent = useCallback(() => {
    if (selectedStudentIndex <= 0) return
    setSelectedStudentAndNavigate(navigationRows[selectedStudentIndex - 1].student_id)
  }, [navigationRows, selectedStudentIndex, setSelectedStudentAndNavigate])

  const handleGoNextStudent = useCallback(() => {
    if (selectedStudentIndex === -1 || selectedStudentIndex >= navigationRows.length - 1) return
    setSelectedStudentAndNavigate(navigationRows[selectedStudentIndex + 1].student_id)
  }, [navigationRows, selectedStudentIndex, setSelectedStudentAndNavigate])

  useEffect(() => {
    if (!isUrlSelectionControlled) return
    if (selection.mode !== 'assignment') {
      syncedStudentUrlKeyRef.current = null
      return
    }

    const nextStudentId = parseAssignmentWorkspaceStudentId(selectedAssignmentStudentId ?? null)
    const syncKey = `${selection.assignmentId}:${nextStudentId ?? 'none'}`
    if (syncedStudentUrlKeyRef.current === syncKey) return

    if (nextStudentId && !currentStudentRows.some((student) => student.student_id === nextStudentId)) {
      if (selectedAssignmentLoading || currentStudentRows.length === 0) return
      syncedStudentUrlKeyRef.current = syncKey
      defaultedWorkspaceKeyRef.current = null
      setSelectedStudentId(null)
      updateSearchParams?.((params) => {
        params.delete('assignmentStudentId')
      }, { replace: true })
      return
    }

    syncedStudentUrlKeyRef.current = syncKey
    defaultedWorkspaceKeyRef.current = null
    if (nextStudentId && nextStudentId !== selectedStudentId) setReviewGroup('all')
    setSelectedStudentId(nextStudentId)
  }, [
    selectedStudentId,
    currentStudentRows,
    isUrlSelectionControlled,
    selectedAssignmentLoading,
    selectedAssignmentStudentId,
    selection,
    updateSearchParams,
  ])

  useEffect(() => {
    if (selection.mode !== 'assignment' || !activeSelectedStudentId) return
    writeCookie(
      getAssignmentWorkspaceStudentCookieName(classroom.id, selection.assignmentId),
      activeSelectedStudentId,
    )
  }, [activeSelectedStudentId, classroom.id, selection])

  useEffect(() => {
    if (!selectedStudentId) return
    if (currentStudentRows.some((student) => student.student_id === selectedStudentId)) return
    setSelectedStudentId(null)
  }, [currentStudentRows, selectedStudentId])

  useEffect(() => {
    if (selection.mode === 'assignment') return
    defaultedWorkspaceKeyRef.current = null
  }, [selection.mode])

  const resolveDetailsStudentId = useCallback(() => {
    if (selection.mode !== 'assignment') return null

    if (selectedStudentId && currentStudentRows.some((student) => student.student_id === selectedStudentId)) {
      return selectedStudentId
    }

    const remembered = parseAssignmentWorkspaceStudentId(
      readCookie(
        getAssignmentWorkspaceStudentCookieName(classroom.id, selection.assignmentId),
      ),
    )

    if (remembered && currentStudentRows.some((student) => student.student_id === remembered)) {
      return remembered
    }

    return currentStudentRows[0]?.student_id ?? null
  }, [classroom.id, currentStudentRows, selectedStudentId, selection])

  const handleSelectSplitPaneView = useCallback((nextView: AssignmentSplitPaneView) => {
    if (nextView !== 'students-grading') {
      const nextStudentId = resolveDetailsStudentId()
      if (!nextStudentId) return
      setIndividualHeaderMeta(null)
      setSelectedStudentAndNavigate(nextStudentId, { replace: true })
    }

    if (nextView === 'students-grading') batchClearSelection()
    setReviewGroup('all')
    setPersistedSplitPaneView(nextView)
  }, [
    batchClearSelection,
    resolveDetailsStudentId,
    setPersistedSplitPaneView,
    setSelectedStudentAndNavigate,
  ])

  useEffect(() => {
    if (selection.mode !== 'assignment') return
    if (!activeSelectedAssignmentData || selectedAssignmentLoading) return
    if (inboxScope) {
      if (inboxScope.ids) return
      if (!studentRowIds.length) {
        setInfo('No submissions are waiting for a mark.')
        setInbox(null)
        return
      }
      setInbox({ ...inboxScope, ids: new Set(studentRowIds) })
      batchSetSelection(studentRowIds)
      defaultedWorkspaceKeyRef.current = selection.assignmentId
      setSelectedStudentAndNavigate(studentRowIds[0], { replace: true })
      return
    }
    const workspaceKey = selection.assignmentId
    if (defaultedWorkspaceKeyRef.current === workspaceKey) return

    if (activeSelectedStudentId) {
      defaultedWorkspaceKeyRef.current = workspaceKey
      return
    }

    const nextStudentId = resolveDetailsStudentId()
    if (nextStudentId) {
      defaultedWorkspaceKeyRef.current = workspaceKey
      setSelectedStudentAndNavigate(nextStudentId, { replace: true })
    }
  }, [
    activeSelectedAssignmentData,
    activeSelectedStudentId,
    batchSetSelection,
    inboxScope,
    studentRowIds,
    resolveDetailsStudentId,
    selectedAssignmentLoading,
    setSelectedStudentAndNavigate,
    selection,
  ])

  useEffect(() => {
    if (selection.mode !== 'assignment') {
      setIndividualHeaderMeta(null)
    }
  }, [selection.mode])

  useEffect(() => {
    setIndividualHeaderMeta(null)
  }, [selectedAssignmentKey])

  // Apply sidebar grade saves to the current row without forcing a table reload.
  useEffect(() => {
    function onGradeUpdated(event: Event) {
      const customEvent = event as CustomEvent<TeacherGradeUpdatedEventDetail>
      const detail = customEvent.detail
      if (!detail?.assignmentId || !detail?.studentId) return
      invalidateGradebookForClassroom(classroom.id)
      setPendingGradeRefresh(classroom.id)
      if (!detail.doc) return
      const updatedDoc = detail.doc
      queueClassPaneScrollRestore()

      setSelectedAssignmentData((prev) => {
        if (!prev || prev.assignment.id !== detail.assignmentId) return prev

        let didUpdate = false
        const nextStudents = prev.students.map((student) => {
          if (student.student_id !== detail.studentId) return student
          didUpdate = true
          return {
            ...student,
            doc: {
              ...student.doc,
              ...updatedDoc,
            },
            status: calculateAssignmentStatus(prev.assignment, updatedDoc),
            student_updated_at: updatedDoc.updated_at ?? student.student_updated_at,
          }
        })

        return didUpdate ? { ...prev, students: nextStudents } : prev
      })
    }

    window.addEventListener(TEACHER_GRADE_UPDATED_EVENT, onGradeUpdated)
    return () => window.removeEventListener(TEACHER_GRADE_UPDATED_EVENT, onGradeUpdated)
  }, [classroom.id, queueClassPaneScrollRestore])

  function toggleSort(column: 'first' | 'last' | 'status') {
    setSortState((prev) => toggleSortState(prev, column))
  }

  async function deleteAssignment() {
    if (!pendingDelete || isDeleting) return
    const target = pendingDelete
    const scope = `${classroom.id}:${target.id}`
    const generation = ++deleteGenerationRef.current
    const isCurrent = () => deleteGenerationRef.current === generation && currentClassroomIdRef.current === classroom.id && pendingDeleteRef.current?.id === target.id
    const operationId = deleteOperationIdsRef.current.get(scope) || crypto.randomUUID()
    deleteOperationIdsRef.current.set(scope,operationId)
    setDeleteFailure(null)
    setError('')
    setIsDeleting(true)
    try {
      const response = await fetch(`/api/teacher/assignments/${target.id}`, {method:'DELETE',headers:{'Content-Type':'application/json'},body:JSON.stringify({operationId})})
      const data = await response.json().catch(() => ({}))
      if (!isCurrent()) return
      if (data.errorCode === 'repolight_cleanup_pending') {
        if (typeof data.operationId !== 'string' || !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(data.operationId)) throw new Error('Cleanup progress could not be verified. Retry deletion to check its saved request.')
        deleteOperationIdsRef.current.set(scope,data.operationId)
        setDeleteCleanupPending({classroomId:classroom.id,assignmentId:target.id})
        return
      }
      if (!response.ok || data.success !== true) throw new Error(data.error || 'Failed to delete assignment')
      deleteOperationIdsRef.current.delete(scope)
      setDeleteCleanupPending(null)
      setPendingDelete(null)
      if (editAssignment?.id === target.id) closeAssignmentModal()
      invalidateAssignmentLists('teacher', classroom.id)
      await loadAssignments()
      if (selection.mode === 'assignment' && selection.assignmentId === target.id) setSelectionAndPersist({mode:'summary'})
    } catch (err: unknown) {
      if (isCurrent()) {
        const message = err instanceof Error ? err.message : 'Failed to delete assignment'
        setDeleteFailure({scope,message})
        setError(message)
      }
    } finally {
      if (deleteGenerationRef.current === generation && currentClassroomIdRef.current === classroom.id) setIsDeleting(false)
    }
  }

  const canEditAssignment =
    selection.mode === 'assignment' && !!activeSelectedAssignmentData && !selectedAssignmentLoading && !isReadOnly
  const selectedStudentDisplayName =
    getStudentDisplayName(selectedStudentRow) ?? individualHeaderMeta?.studentName
  const individualCharacterCountLabel =
    selectedStudentDisplayName
      ? individualHeaderMeta
        ? `${individualHeaderMeta.characterCount} chars`
        : 'Loading…'
      : null
  const activeWorkspaceMode: AssignmentWorkspaceMode = splitPaneView === 'content-grading' ? 'details' : 'overview'
  const activeWorkspaceLayout = assignmentGradingLayout[activeWorkspaceMode]
  const highlightedInspectorSections = isGradeCopyHighlighted ? (['grades'] as const) : undefined
  const canCycleSplitPaneView =
    selection.mode === 'assignment' &&
    !selectedAssignmentLoading &&
    currentStudentRows.length > 0
  const workspaceGradeBusy = workspaceGradePersistence.hasPendingChanges || workspaceGradePersistence.isSaving
  const individualActionsReady = !workspaceLoading &&
    gradeSelectedTemplate?.assignmentId === selectedAssignmentId &&
    gradeSelectedTemplate?.studentId === activeSelectedStudentId
  const workspaceWorkReadPaused = !!activeSelectedStudentId && (
    workspaceWorkReadState?.classroomId !== classroom.id ||
    workspaceWorkReadState?.assignmentId !== selectedAssignmentId ||
    workspaceWorkReadState?.studentId !== activeSelectedStudentId ||
    workspaceWorkReadState.writesPaused
  )
  const workspaceActionsBusy =
    isAutoGrading || repoBatchRunning ||
    isGradeSelectedSaving ||
    hasActiveAssignmentAiRun ||
    isReturning ||
    workspaceGradeBusy ||
    isReadOnly
  const selectedStudentActionsBusy = workspaceActionsBusy || workspaceWorkReadPaused ||
    (isIndividualStudentView && !individualActionsReady)
  const hasReturnableSelection =
    batchSelectedReturnSummary.returnableCount + batchSelectedReturnSummary.missingCount > 0
  const isReturnDisabled =
    workspaceWorkReadPaused || isReturning || isGradeSelectedSaving || workspaceGradeBusy || hasActiveAssignmentAiRun || isReadOnly || batchSelectedCount === 0 || !hasReturnableSelection
  const activeGradeSelectedTemplate =
    gradeSelectedTemplate?.assignmentId === selectedAssignmentId &&
    gradeSelectedTemplate.studentId === activeSelectedStudentId &&
    gradeSelectedTemplate.studentId === selectedStudentId
      ? gradeSelectedTemplate
      : null
  const gradeSelectedTemplateIsValid = isGradeSelectedTemplateValid(activeGradeSelectedTemplate)
  const isGradeCopyDisabled =
    selectedStudentActionsBusy || batchSelectedCount === 0 || !activeGradeSelectedTemplate
  const gradeCopyTarget: AssignmentGradeApplyTarget | null = activeGradeCopyDialog?.grade
    ? activeGradeCopyDialog.comment ? 'grade-and-comments' : 'grade'
    : activeGradeCopyDialog?.comment ? 'comments' : null
  const isGradeCopyConfirmDisabled =
    isGradeCopyDisabled || !gradeCopyTarget || (activeGradeCopyDialog?.grade && !gradeSelectedTemplateIsValid)
  const assignmentAiPollUnavailable = unavailableAssignmentAiPollKey === `${selectedAssignmentKey}:${activeAssignmentAiRunId}`
  const showAssignmentAiRunOverlay = isAutoGrading || (hasActiveAssignmentAiRun && !assignmentAiPollUnavailable)
  const assignmentAiRunOverlayLabel = hasActiveAssignmentAiRun && activeAssignmentAiRun
    ? `Grading ${Math.min(activeAssignmentAiRun.processed_count, activeAssignmentAiRun.requested_count)} of ${activeAssignmentAiRun.requested_count} students…`
    : `Starting grading for ${batchProgressCount} student${batchProgressCount === 1 ? '' : 's'}…`
  const gradeSelectedSavingLabel =
    gradeCopyTarget ? `Copying ${gradeCopyLabel[gradeCopyTarget]}` : 'Copying'
  const activeWorkMessage = showAssignmentAiRunOverlay
    ? assignmentAiRunOverlayLabel
    : isReturning
      ? `Returning to ${batchProgressCount} student${batchProgressCount === 1 ? '' : 's'}…`
      : isGradeSelectedSaving
        ? `${gradeSelectedSavingLabel} to ${batchProgressCount} student${batchProgressCount === 1 ? '' : 's'}…`
        : ''
  useOverlayMessage(!!activeWorkMessage, activeWorkMessage, { tone: 'loading' })

  const studentBusyOverlay = activeWorkMessage ? (
    <div className="absolute inset-0 z-10 rounded-md bg-surface/30" aria-hidden="true" />
  ) : null

  const studentTable = (
    <TeacherAssignmentStudentTable
      showGridlines={showGridlines}
      rows={currentStudentRows}
      selectedStudentId={activeSelectedStudentId}
      onSelectStudent={(studentId) => {
        queueClassPaneScrollRestore()
        setIndividualHeaderMeta(null)
        setSelectedStudentAndNavigate(studentId)
      }}
      onDeselectStudent={() => {}}
      tableRef={tableContainerRef}
      selectedIds={batchSelectedIds}
      onToggleSelect={batchToggleSelect}
      onToggleSelectAll={batchToggleSelectAll}
      allSelected={batchAllSelected}
      someSelected={batchSomeSelected}
      sortColumn={sortColumn}
      sortDirection={sortDirection}
      onToggleSort={toggleSort}
      dueAtMs={dueAtMs}
      density={activeSelectedStudentId ? 'tight' : 'compact'}
      loading={selectedAssignmentColdLoading || (selection.mode === 'assignment' && !activeSelectedAssignmentData && !selectedAssignmentError)}
      error={activeSelectedAssignmentData ? '' : selectedAssignmentError}
      busyOverlay={studentBusyOverlay}
    />
  )

  const classPane = (
    <div
      ref={classPaneScrollRef}
      className="h-full min-h-0 overflow-auto overscroll-y-contain scrollbar-hover scrollbar-stable"
      data-testid="assignment-student-scroll-pane"
      onScroll={preserveClassPaneScrollPosition}
    >
      {studentTable}
    </div>
  )

  const openSelectedAssignmentEditor = (mode: 'visual' | 'markdown' = 'visual') => {
    if (activeSelectedAssignmentData && canEditAssignment) {
      setAssignmentInstructionsMode(mode)
      setEditAssignment(activeSelectedAssignmentData.assignment)
    }
  }

  async function handleRepoBatch() {
    if (!selectedAssignmentId || selectedStudentActionsBusy || repoDeferredCount || batchSelectedCount === 0 || repoApproval?.key !== repoApprovalKey || !repoApproval.ready) return
    setRepoBatchConfirmOwner(null)
    await repoBatch.start(repoBatchRoster.filter(row => batchSelectedIds.has(row.studentId)))
  }

  const assignmentLayoutToggle = (
    <AssignmentWorkspaceViewToggle
      view={splitPaneView}
      onChange={handleSelectSplitPaneView}
      disabled={!canCycleSplitPaneView}
    />
  )

  const selectedStudentActions: TeacherWorkSurfaceActionItem[] = [
    ...(canAiGrade ? [{
      id: 'ai-grade-selected',
      label: isIndividualStudentView
        ? `AI Grade ${selectedStudentDisplayName ?? 'student'}`
        : `AI Grade ${batchSelectedCount} student${batchSelectedCount === 1 ? '' : 's'}`,
      icon: <Sparkles className="h-4 w-4" aria-hidden="true" />,
      onSelect: () => setShowBatchAutoGradeConfirm(true),
      disabled: selectedStudentActionsBusy,
    }] : []),
    ...(!repoDeferredCount && repoApproval?.key === repoApprovalKey && repoApproval.ready ? [{
      id: 'repolight-analyze-selected',
      label: `Analyze repo${batchSelectedCount === 1 ? '' : 's'} for ${batchSelectedCount} student${batchSelectedCount === 1 ? '' : 's'}`,
      icon: <Code className="h-4 w-4" aria-hidden="true" />,
      onSelect: () => setRepoBatchConfirmOwner(repoBatchOwner),
      disabled: selectedStudentActionsBusy || batchSelectedCount > 100,
    }] : []),
    ...(isIndividualStudentView ? [] : [{
      id: 'grade-selected',
      label: `Copy grade to ${batchSelectedCount} selected`,
      icon: <Copy className="h-4 w-4" aria-hidden="true" />,
      onHoverChange: setIsGradeCopyHighlighted,
      onSelect: () => {
        setIsGradeCopyHighlighted(false)
        setGradeCopyDialog({
          ownerKey: gradeCopyOwnerKey,
          recipients: batchSelectedIds,
          grade: gradeSelectedTemplateIsValid,
          comment: false,
          error: '',
        })
      },
      disabled: isGradeCopyDisabled,
    }]),
    {
      id: 'return-selected',
      label: 'Return',
      icon: <Reply className="h-4 w-4" aria-hidden="true" />,
      onSelect: () => setShowReturnConfirm(true),
      disabled: isReturnDisabled,
    },
  ]

  const assignmentUtilityActions: TeacherWorkSurfaceActionItem[] = activeSelectedAssignmentData ? [
    gridlinesAction,
    ...(repoDeferredCount ? [{
      id: 'repolight-review-deferred',
      label: 'Review deferred repository analysis',
      icon: <Code className="h-4 w-4" aria-hidden="true" />,
      onSelect: () => repoBatch.reviewDeferred(repoBatchRoster),
      disabled: repoBatchRunning,
    }] : []),
    {
      id: 'edit-assignment-markdown',
      label: 'Edit Markdown',
      icon: <Code className="h-4 w-4" aria-hidden="true" />,
      onSelect: () => openSelectedAssignmentEditor('markdown'),
      disabled: !canEditAssignment,
    },
    {
      id: 'edit-assignment',
      label: 'Edit Assignment',
      icon: <Pencil className="h-4 w-4" aria-hidden="true" />,
      onSelect: () => openSelectedAssignmentEditor(),
      disabled: !canEditAssignment,
    },
    {
      id: 'delete-assignment',
      label: 'Delete Assignment',
      icon: <Trash2 className="h-4 w-4" aria-hidden="true" />,
      onSelect: () => {
        setPendingDelete({
          id: activeSelectedAssignmentData.assignment.id,
          title: selectedTitle ?? activeSelectedAssignmentData.assignment.title,
        })
      },
      disabled: selectedAssignmentLoading || isReadOnly || isDeleting,
      destructive: true,
    },
  ] : []

  function chooseReviewGroup(group: ReviewGroup, start = false) {
    const rows = reviewGroups[group]
    if (!rows.length) return
    const next = !start && selectedStudentRow && rows.includes(selectedStudentRow) ? selectedStudentRow : rows[0]
    if (start) {
      queueClassPaneScrollRestore()
      setPersistedSplitPaneView('content-grading')
    }
    setReviewGroup(group)
    if (next !== selectedStudentRow || start) {
      setIndividualHeaderMeta(null)
      setSelectedStudentAndNavigate(next.student_id)
    }
  }

  const groupGradeDisabled = selectedStudentActionsBusy || selectedAssignmentLoading || !!selectedAssignmentError ||
    !targets.names.length || !!(reviewConfirm && (reviewConfirm.owner !== reviewOwner ||
      reviewConfirm.group !== actionGroup || reviewConfirm.targets !== targets))
  const confirmedCount = reviewConfirm?.owner === reviewOwner
    ? reviewConfirm.targets.names.length
    : showBatchAutoGradeConfirm ? batchSelectedCount : 0
  const exceedsGradingLimit = confirmedCount > ASSIGNMENT_GRADING_BATCH_LIMIT
  const studentMenu = (
    <TeacherWorkSurfaceMenuButton
      label={(
        <>
          <span className="truncate">{isIndividualStudentView
            ? selectedStudentDisplayName ?? 'Student actions'
            : batchSelectedCount > 0 ? `${batchSelectedCount} selected` : 'Student actions'}</span>
          <ChevronDown className="h-4 w-4 shrink-0" aria-hidden="true" />
        </>
      )}
      items={selectedStudentActions}
      disabled={batchSelectedCount === 0 || selectedStudentActionsBusy}
      variant={isIndividualStudentView ? 'ghost' : 'secondary'}
      className={isIndividualStudentView ? 'min-w-0 max-w-full px-1 font-semibold' : undefined}
      size="sm"
      menuPlacement="down"
      menuAlign={isIndividualStudentView ? 'start' : 'center'}
      menuAriaLabel="Selected student assignment actions"
      buttonProps={{
        'aria-label': isIndividualStudentView && selectedStudentDisplayName
          ? `Student actions for ${selectedStudentDisplayName}`
          : batchSelectedCount > 0
          ? `Student actions for ${batchSelectedCount} selected`
          : 'Student actions (select students to enable)',
      }}
    />
  )
  const pager = (
    <ReviewPager disabled={workspaceGradeBusy} index={selectedStudentIndex} count={navigationRows.length}
      onPrevious={handleGoPrevStudent} onNext={handleGoNextStudent} />
  )
  const selectedStudentControls = (
    <div className="-my-1 flex min-w-0 items-center justify-between gap-1 [&>div:first-child]:min-w-0">
      {studentMenu}
      {compactReview ? pager : individualCharacterCountLabel && (
        <div className="shrink-0 text-xs text-text-muted" aria-label={individualCharacterCountLabel}>
          {individualCharacterCountLabel}
        </div>
      )}
    </div>
  )

  const workspaceStatus = workspaceLoading ? (
    <div aria-live="polite" className="inline-flex items-center text-text-muted">
      <CircularProgress className="h-4 w-4" />
      <span className="sr-only">Updating assignment workspace</span>
    </div>
  ) : null

  const assignmentWorkspaceControls = selection.mode === 'assignment' ? (
    <div
      data-testid="assignment-workspace-actionbar-center"
      className="flex min-w-0 items-center justify-center gap-2"
    >
      <div role="toolbar" aria-label="Assignment grading actions" className="flex max-w-full items-center justify-center gap-1 sm:gap-2">
        {inboxScope ? (
          <Button size="sm" variant="surface" disabled={workspaceGradeBusy} onClick={() => {
            batchClearSelection()
            setInbox(null)
            setReviewGroup('all')
            setPersistedSplitPaneView('students-grading')
          }}>All students</Button>
        ) : (
          <TeacherWorkSurfaceActionCluster>
            {assignmentLayoutToggle}
          </TeacherWorkSurfaceActionCluster>
        )}
        {isIndividualStudentView && (
          <>
            <ReviewGroupMenu narrow={narrowReview} disabled={workspaceGradeBusy} group={reviewGroup} groups={reviewGroups} onChoose={chooseReviewGroup} />
            {!compactReview && pager}
          </>
        )}
        {!inboxScope && !isIndividualStudentView && (batchSelectedCount || !actionRows.length) ? studentMenu : (
          <ReviewActions
            narrow={narrowReview}
            aiCount={!canAiGrade || isReadOnly || (!isIndividualStudentView && (actionGroup === 'return' || actionGroup === 'batch'))
              ? 0 : targets.names.length}
            reviewDisabled={workspaceGradeBusy || !canCycleSplitPaneView}
            reviewCount={actionRows.length}
            disabled={groupGradeDisabled}
            onGrade={() => setReviewConfirm({ owner: reviewOwner, group: actionGroup, targets, inbox: !!inboxScope })}
            onReview={inboxScope || isIndividualStudentView ? undefined : () => chooseReviewGroup(rosterGroup, true)}
          />
        )}
      </div>
    </div>
  ) : null

  const assignmentWorkspaceUtilities = assignmentUtilityActions.length > 0 ? (
    <div className="flex items-center" data-testid="assignment-workspace-trailing-actions">
      <TeacherWorkSurfaceIconMenuButton
        ariaLabel="More actions"
        tooltip="More actions"
        variant="ghost"
        icon={<EllipsisVertical className="h-4 w-4" aria-hidden="true" />}
        items={assignmentUtilityActions}
        menuAriaLabel="Assignment actions"
      />
    </div>
  ) : null

  const selectedSurveyControls = selectedSurvey ? (
    <div
      data-testid="survey-workspace-actionbar-center"
      className="flex min-w-0 items-center justify-center gap-1.5"
    >
      <Tooltip
        content={
          selectedSurvey.status === 'active'
              ? 'Close poll'
              : 'Open poll'
        }
      >
        <span className="inline-flex">
          <SplitButton
            label={
              <span className="inline-flex items-center gap-2 whitespace-nowrap">
                {selectedSurvey.status === 'active' ? (
                  <Unlock className="h-4 w-4" aria-hidden="true" />
                ) : (
                  <Lock className="h-4 w-4" aria-hidden="true" />
                )}
                <span>{selectedSurvey.status === 'active' ? 'Close poll' : 'Open poll'}</span>
              </span>
            }
            onPrimaryClick={() => {
              if (selectedSurvey.status === 'draft') openSurveyModal(selectedSurvey.id)
              else void patchSelectedSurvey({ status: selectedSurvey.status === 'active' ? 'closed' : 'active' })
            }}
            options={[
              {
                id: 'open-poll',
                label: 'Open poll',
                checked: selectedSurvey.status === 'active',
                onSelect: () => {
                  if (selectedSurvey.status === 'draft') openSurveyModal(selectedSurvey.id)
                  else void patchSelectedSurvey({ status: 'active' })
                },
                disabled:
                  isReadOnly ||
                  surveyActionBusy ||
                  isDeletingSurvey ||
                  selectedSurvey.status === 'active',
              },
              {
                id: 'close-poll',
                label: 'Close poll',
                checked: selectedSurvey.status !== 'active',
                onSelect: () => {
                  void patchSelectedSurvey({ status: 'closed' })
                },
                disabled:
                  isReadOnly ||
                  surveyActionBusy ||
                  isDeletingSurvey ||
                  selectedSurvey.status !== 'active',
              },
              {
                id: 'show-results',
                label: 'Show results',
                checked: selectedSurvey.show_results,
                onSelect: () => {
                  void patchSelectedSurvey({ show_results: true })
                },
                disabled: isReadOnly || surveyActionBusy || isDeletingSurvey || selectedSurvey.show_results,
              },
              {
                id: 'hide-results',
                label: 'Hide results',
                checked: !selectedSurvey.show_results,
                onSelect: () => {
                  void patchSelectedSurvey({ show_results: false })
                },
                disabled: isReadOnly || surveyActionBusy || isDeletingSurvey || !selectedSurvey.show_results,
              },
              {
                id: 'edit-survey',
                label: (
                  <span className="inline-flex items-center gap-2 whitespace-nowrap">
                    <Pencil className="h-4 w-4" aria-hidden="true" />
                    <span>Edit survey</span>
                  </span>
                ),
                onSelect: () => {
                  openSurveyModal(selectedSurvey.id)
                },
                disabled: isReadOnly || surveyActionBusy || isDeletingSurvey,
                dividerBefore: true,
              },
            ]}
            size="sm"
            variant="secondary"
            disabled={
              isReadOnly ||
              surveyActionBusy ||
              isDeletingSurvey
            }
            className="inline-flex"
            toggleAriaLabel="More survey actions"
            menuPlacement="down"
            primaryButtonProps={{
              'aria-label': selectedSurvey.status === 'active' ? 'Close poll' : 'Open poll',
              'aria-pressed': selectedSurvey.status === 'active',
              disabled:
                isReadOnly ||
                surveyActionBusy ||
                isDeletingSurvey,
            }}
          />
        </span>
      </Tooltip>
    </div>
  ) : null

  const classworkCreateActions: TeacherWorkSurfaceActionItem[] = [
    {
      id: 'assignment',
      label: 'Assignment',
      icon: <ClassworkTypeIcon type="assignment" />,
      onSelect: () => setIsCreateModalOpen(true),
      disabled: isReadOnly || !completeClasswork,
    },
    {
      id: 'material',
      label: 'Material',
      icon: <ClassworkTypeIcon type="material" />,
      onSelect: () => {
        setEditMaterial(null)
        setIsMaterialModalOpen(true)
      },
      disabled: isReadOnly || !completeClasswork,
    },
    {
      id: 'survey',
      label: 'Survey',
      icon: <ClassworkTypeIcon type="survey" />,
      onSelect: () => { void createSurveyDraft() },
      disabled: isReadOnly || !completeClasswork,
    },
  ]

  const classworkUtilityActions: TeacherWorkSurfaceActionItem[] = [
    {
      id: 'reverse-classwork-order',
      label: 'Reverse order',
      icon: <ArrowDownUp className="h-4 w-4" aria-hidden="true" />,
      checked: reverseClassworkOrder,
      onSelect: () => setReverseClassworkOrder((current) => !current),
      disabled: isReordering,
    },
    {
      id: 'organize-classwork',
      label: 'Edit classwork',
      icon: <Pencil className="h-4 w-4" aria-hidden="true" />,
      checked: assignmentEditMode,
      onSelect: () => setAssignmentEditMode(!assignmentEditMode),
      disabled: isReadOnly || !completeClasswork,
    },
    ...(showMarkdownEditorOption && onOpenMarkdownEditor ? [{
      id: 'edit-markdown',
      label: 'Edit all assignments in Markdown',
      icon: <Code className="h-4 w-4" aria-hidden="true" />,
      onSelect: onOpenMarkdownEditor,
      disabled: isReadOnly || !completeClasswork,
    }] : []),
  ]

  const classworkSummaryUtilities = (
    <div className="flex items-center" data-testid="assignment-summary-trailing-actions">
      <TeacherWorkSurfaceIconMenuButton
        ariaLabel="More actions"
        tooltip="More actions"
        variant="ghost"
        icon={<EllipsisVertical className="h-4 w-4" aria-hidden="true" />}
        items={classworkUtilityActions}
        menuAriaLabel="Classwork actions"
      />
    </div>
  )

  const primaryButtons =
    selection.mode === 'summary' ? (
      <TeacherWorkSurfaceContextBar
        ariaLabel="Classwork actions"
        testId="assignment-summary-actionbar-center"
        reserveActionSpace
        primary={
          <TeacherWorkSurfaceActionCluster>
            <BlueprintDraftButton onClick={() => setIsBlueprintDraftOpen(true)} disabled={isReadOnly || !completeClasswork} />
            <TeacherWorkSurfaceMenuButton
              label={<><Plus className="h-4 w-4" aria-hidden="true" />New classwork</>}
              buttonProps={{ 'aria-label': 'New classwork' }}
              variant="primary"
              items={classworkCreateActions}
              disabled={isReadOnly || !completeClasswork}
              menuAriaLabel="New classwork"
              menuPlacement="down"
              menuAlign="end"
              menuClassName="w-56 sm:w-64"
            />
          </TeacherWorkSurfaceActionCluster>
        }
        actions={classworkSummaryUtilities}
        trailingClassName="overflow-visible"
      />
    ) : (
      <TeacherWorkSurfaceContextBar
        ariaLabel={selection.mode === 'survey' ? 'Survey actions' : 'Assignment actions'}
        className={selection.mode === 'assignment' ? 'gap-y-0 px-0 pt-0 pb-1 sm:py-1 sm:grid-cols-[minmax(0,1fr)_auto_44px] sm:px-0 xl:grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)] xl:px-3' : undefined}
        context={selection.mode === 'assignment' ? (
          <div className="flex w-full min-w-0 items-center gap-2">
            {selectedAssignmentSummary ? (
              <Button
                type="button"
                variant="ghost"
                size="sm"
                aria-label={`Edit ${selectedTitle}`}
                title={selectedTitle}
                disabled={isReadOnly}
                aria-disabled={!canEditAssignment || undefined}
                onClick={() => openSelectedAssignmentEditor()}
                className="group/title h-11 min-h-11 min-w-11 flex-1 justify-start px-2 text-left text-lg font-medium text-text-default aria-disabled:cursor-not-allowed aria-disabled:opacity-50 sm:text-xl"
              >
                <AssessmentTitle title={selectedAssignmentSummary.title} code={codes.get(selectedAssignmentSummary.id)} />
                {canEditAssignment && (
                  <Pencil className="ml-auto h-4 w-4 shrink-0 text-text-muted opacity-0 transition-opacity duration-fast ease-standard group-hover/title:opacity-100 group-focus-visible/title:opacity-100 motion-reduce:transition-none" aria-hidden="true" />
                )}
              </Button>
            ) : null}
            {workspaceStatus}
          </div>
        ) : null}
        contextClassName={selection.mode === 'assignment' ? 'col-span-3 col-start-1 row-start-1 w-full max-w-full justify-self-stretch overflow-visible pr-11 sm:pr-0 sm:col-span-1 sm:col-start-1 sm:row-start-1' : undefined}
        primary={selection.mode === 'survey' ? selectedSurveyControls : assignmentWorkspaceControls}
        primaryClassName={selection.mode === 'assignment' ? 'col-span-3 col-start-1 row-start-2 sm:col-span-1 sm:col-start-2 sm:row-start-1' : undefined}
        actions={selection.mode === 'assignment' ? assignmentWorkspaceUtilities : null}
        trailingClassName={selection.mode === 'assignment' ? 'col-start-3 row-start-1 overflow-visible' : 'overflow-visible'}
      />
    )

  const feedback = (
    <>
      {activeSelectedAssignmentData && selectedAssignmentLoading ? <RefreshingIndicator label="Refreshing assignment" /> : null}
      {activeSelectedAssignmentData && selectedAssignmentError ? (
        <div role="alert" className="flex flex-wrap items-center justify-between gap-3 rounded-md border border-danger bg-danger-bg px-3 py-2 text-sm text-danger">
          <span>Assignment could not be refreshed. Showing the last loaded student work.</span>
          <Button type="button" variant="secondary" size="sm" aria-label="Retry assignment" onClick={retrySelectedAssignment}>Retry</Button>
        </div>
      ) : null}
      {hasCurrentClassroomData && completeClasswork && loading ? <RefreshingIndicator label="Refreshing classwork" /> : null}
      {hasCurrentClassroomData && classworkLoadError && (completeClasswork || classworkItems.length > 0) ? (
        <div role="alert" className="flex flex-wrap items-center justify-between gap-3 rounded-md border border-danger bg-danger-bg px-3 py-2 text-sm text-danger">
          <span>{completeClasswork ? 'Classwork could not be refreshed. Showing the last loaded classwork.' : 'Some classwork details could not load. Retry to finish loading.'}</span>
          <Button type="button" variant="secondary" size="sm" onClick={retryLoadAssignments}>Retry</Button>
        </div>
      ) : null}
      {error && (
        <div className="rounded-md border border-danger bg-danger-bg px-3 py-2 text-sm text-danger">
          {error}
        </div>
      )}
    </>
  )

  const summaryContent = !hasCurrentClassroomData && (loading || !hasLoadedOnce) ? (
    <PageState kind="loading" title="Loading classwork" />
  ) : !hasCurrentClassroomData && classworkLoadError ? (
    <PageState
      kind="error"
      title="Classwork couldn't load"
      description="Pika couldn't load this classroom's classwork. Nothing was changed."
      action={<Button onClick={retryLoadAssignments}>Retry</Button>}
    />
  ) : classworkItems.length === 0 && !completeClasswork && loading ? (
    <PageState kind="loading" title="Loading classwork" />
  ) : classworkItems.length === 0 && !completeClasswork && classworkLoadError ? (
    <PageState kind="error" title="Classwork couldn't load" description="Pika couldn't load this classroom's classwork. Nothing was changed." action={<Button onClick={retryLoadAssignments}>Retry</Button>} />
  ) : classworkItems.length === 0 ? (
    <PageState
      kind="empty"
      title="No classwork yet"
      description={isReadOnly ? 'This classroom has no classwork.' : 'Create an assignment, material, or survey to get started.'}
    />
  ) : (
    <TeacherWorkItemList className="space-y-2">
      <DndContext
        sensors={sensors}
        collisionDetection={closestCenter}
        onDragStart={() => { classworkDragActiveRef.current = true }}
        onDragCancel={() => { classworkDragActiveRef.current = false }}
        onDragEnd={(event) => {
          classworkDragActiveRef.current = false
          void handleDragEnd(event)
        }}
      >
        <SortableContext
          items={displayedClassworkItems.map((item) => item.id)}
          strategy={verticalListSortingStrategy}
        >
          {displayedClassworkItems.map((item) => {
            if (item.type === 'material') {
              const material = item.material
              return (
                <TeacherMaterialCard
                  key={material.id}
                  material={material}
                  pending={!completeClasswork}
                  isReadOnly={isReadOnly || !completeClasswork}
                  isDragDisabled={isReordering || !completeClasswork}
                  editMode={assignmentEditMode}
                  onOpen={() => {
                    if (!completeClasswork) return
                    setEditMaterial(material)
                    setIsMaterialModalOpen(true)
                  }}
                  onDelete={() => setPendingMaterialDelete(material)}
                />
              )
            }

            if (item.type === 'survey') {
              const survey = item.survey
              return (
                <SortableSurveyCard
                  key={survey.id}
                  survey={survey}
                  pending={!completeClasswork}
                  countsUnavailable={classworkLoadError}
                  isReadOnly={isReadOnly || !completeClasswork}
                  isDragDisabled={isReordering || !completeClasswork}
                  editMode={assignmentEditMode}
                  onOpen={() => { if (completeClasswork) setSelectionAndPersist({ mode: 'survey', surveyId: survey.id }) }}
                  onDelete={() => { const full = currentSurveys.find(item => item.id === survey.id); if (full) setPendingSurveyDelete(full) }}
                />
              )
            }

            const assignment = item.assignment
            return (
              <SortableAssignmentCard
                key={assignment.id}
                assignment={assignment}
                today={classworkToday}
                now={classworkNow}
                onShortcut={isReadOnly || assignmentEditMode || !completeClasswork ? undefined : action => {
                  if (action === 'return') {
                    setReturnId(assignment.id)
                    return
                  }
                  invalidateCachedJSONMatching(`teacher-assignment-detail:${assignment.id}:`)
                  setInbox({ classroom: classroom.id, assignment: assignment.id })
                  setSelectionAndPersist({ mode: 'assignment', assignmentId: assignment.id })
                }}
                code={codes.get(assignment.id)}
                pending={!completeClasswork}
                countsUnavailable={classworkLoadError}
                isReadOnly={isReadOnly || !completeClasswork}
                isDragDisabled={isReordering || !completeClasswork}
                editMode={assignmentEditMode}
                onOpen={() => {
                  if (!completeClasswork) return
                  if (assignment.is_draft || isScheduledAssignment(assignment)) {
                    setEditAssignment(assignment)
                  } else {
                    setSelectionAndPersist({ mode: 'assignment', assignmentId: assignment.id })
                  }
                }}
                onEdit={() => { if (completeClasswork) setEditAssignment(assignment) }}
                onDelete={() => setPendingDelete({ id: assignment.id, title: assessmentLabel(assignment.title, codes.get(assignment.id)) })}
              />
            )
          })}
        </SortableContext>
      </DndContext>
    </TeacherWorkItemList>
  )

  const selectedStudentWork = selectedAssignmentId && activeSelectedStudentId ? (
    <TeacherStudentWorkPanel
      classroomId={classroom.id}
      assignmentId={selectedAssignmentId}
      studentId={activeSelectedStudentId}
      mode="workspace"
      showInboxWork={!!inboxScope}
      workspaceInspectorOnly={splitPaneView !== 'content-grading'}
      classPane={classPane}
      splitPaneView={splitPaneView}
      studentHeader={selectedStudentControls}
      inspectorCollapsed={false}
      inspectorWidth={activeWorkspaceLayout.inspectorWidth}
      refreshKey={gradeSelectedRefreshCounter}
      highlightedInspectorSections={highlightedInspectorSections}
      totalWidth={workspaceWidth}
      onLayoutChange={(next) => updateModeLayout(activeWorkspaceMode, next)}
      onLoadingStateChange={setWorkspaceLoading}
      onWorkReadStateChange={setWorkspaceWorkReadState}
      inspectorEditMode={assignmentEditMode}
      onDetailsMetaChange={setIndividualHeaderMeta}
      onGradeTemplateChange={handleGradeTemplateChange}
      mutationsDisabled={isReturning || isGradeSelectedSaving || repoBatchRunning || isAutoGrading || hasActiveAssignmentAiRun}
      onGradePersistenceStateChange={handleGradePersistenceStateChange}
    />
  ) : null
  const assignmentPrimary = activeSelectedStudentId ? classPane : selectedAssignmentColdLoading || (!activeSelectedAssignmentData && !selectedAssignmentError) ? (
    <div className="flex flex-1 items-center justify-center py-12">
      <Spinner />
    </div>
  ) : selectedAssignmentError && !activeSelectedAssignmentData ? (
    <PageState kind="error" title="Assignment couldn't load" description={selectedAssignmentError}
      action={<Button type="button" aria-label="Retry assignment" onClick={retrySelectedAssignment}>Retry</Button>} />
  ) : (
    classPane
  )
  const workspaceContent = selectedSurvey ? (
    <TeacherSurveyResultsPane survey={selectedSurvey} />
  ) : selectedAssignmentId == null ? null : (
    <TeacherWorkspaceSplit
      splitVariant="gapped"
      animateInspector
      primaryCollapsed={!!activeSelectedStudentId && splitPaneView === 'content-grading'}
      primary={assignmentPrimary}
      inspector={selectedStudentWork}
      inspectorCollapsed={false}
      inspectorWidth={activeWorkspaceLayout.inspectorWidth}
      onInspectorWidthChange={(inspectorWidth) => updateModeLayout(activeWorkspaceMode, {
        ...activeWorkspaceLayout,
        inspectorWidth,
        inspectorCollapsed: false,
      })}
      minPrimaryPx={ASSIGNMENT_GRADING_LAYOUT.overviewPrimaryMinPx}
      minInspectorPx={ASSIGNMENT_GRADING_LAYOUT.inspectorMinPx}
      primaryClassName="min-h-0 rounded-lg bg-surface"
      inspectorClassName="min-h-0 rounded-lg bg-surface"
      dividerLabel="Resize students and grading panes"
    />
  )

  return (
    <>
      <div ref={classworkRegionRef} role="region" aria-label="Classwork" tabIndex={-1} className="h-full min-h-0 outline-none focus-visible:ring-foundation focus-visible:ring-focus focus-visible:ring-offset-foundation focus-visible:ring-offset-surface">
        <TeacherWorkSurfaceShell
          state={selection.mode === 'summary' || !completeClasswork ? 'summary' : 'workspace'}
          primary={primaryButtons}
          actions={[]}
          trailing={undefined}
          feedback={feedback}
          summary={summaryContent}
          workspace={workspaceContent}
          workspaceFrame="standalone"
          workspaceFrameClassName={`${selectedSurvey ? '' : 'workspace-entry'}${selectedSurvey || activeSelectedStudentId ? ' border-0 bg-page' : ''}`}
          workspaceRef={workspaceContainerRef}
        />
      </div>

      {returnId && !isReadOnly &&
        currentAssignments.some(row => row.id === returnId && row.classroom_id === classroom.id) && (
        <AssignmentReturnReviewDialog
          key={returnId}
          visible={isActive && completeClasswork && selection.mode === 'summary'}
          assignmentId={returnId}
          classroomId={classroom.id}
          onClose={() => setReturnId(null)}
          onReturned={count => {
            invalidateAssignmentLists('teacher', classroom.id)
            invalidateAssignmentLists('student', classroom.id)
            invalidateCachedJSONMatching(`teacher-assignment-detail:${returnId}:`)
            invalidateGradebookForClassroom(classroom.id)
            if (currentClassroomIdRef.current !== classroom.id) return
            setReturnId(id => id === returnId ? null : id)
            // The final return removes its opener. Keep focus inside Classwork.
            setInfo(`Returned work to ${count} ${count === 1 ? 'student' : 'students'}.`)
            void loadAssignments().then(() => {
              requestAnimationFrame(() => {
                if (document.activeElement === document.body) classworkRegionRef.current?.focus({ preventScroll: true })
              })
            })
          }}
        />
      )}

      {exceedsGradingLimit && (
        <ConfirmDialog
          isOpen
          title={`Choose up to ${ASSIGNMENT_GRADING_BATCH_LIMIT} students`}
          description="Select a smaller group from the roster to grade with AI."
          confirmLabel="Roster"
          onCancel={() => {
            setReviewConfirm(null)
            setShowBatchAutoGradeConfirm(false)
          }}
          onConfirm={() => {
            setReviewConfirm(null)
            setShowBatchAutoGradeConfirm(false)
            if (isIndividualStudentView) handleSelectSplitPaneView('students-grading')
          }}
        />
      )}

      {!exceedsGradingLimit && reviewConfirm?.owner === reviewOwner && (
        <ReviewGradeDialog
          confirmation={reviewConfirm}
          disabled={groupGradeDisabled}
          onCancel={() => setReviewConfirm(null)}
          onConfirm={() => {
            setReviewConfirm(null)
            void handleBatchAutoGrade(reviewConfirm)
          }}
        />
      )}

      <ConfirmDialog
        isOpen={showBatchAutoGradeConfirm && !exceedsGradingLimit}
        title={isIndividualStudentView
          ? `AI grade ${selectedStudentDisplayName ?? 'student'}?`
          : `AI grade ${batchSelectedCount} student${batchSelectedCount === 1 ? '' : 's'}`}
        description={currentStudentRows.some(row => batchSelectedIds.has(row.student_id) && row.doc?.returned_at)
          ? 'This will overwrite existing grade, comments and teacher edits. Students may see changes to previously returned grades immediately.'
          : 'This will overwrite existing grade, comments and teacher edits.'}
        confirmLabel="AI grade"
        confirmVariant="danger"
        isConfirmDisabled={selectedStudentActionsBusy || batchSelectedCount === 0}
        onCancel={() => setShowBatchAutoGradeConfirm(false)}
        onConfirm={() => {
          if (selectedStudentActionsBusy || batchSelectedCount === 0) return
          setShowBatchAutoGradeConfirm(false)
          void handleBatchAutoGrade()
        }}
      />

      <ConfirmDialog
        isOpen={showRepoBatchConfirm}
        title={`Analyze repos for ${batchSelectedCount} student${batchSelectedCount === 1 ? '' : 's'}?`}
        description={repoConfirmDescription}
        confirmLabel="Analyze repos"
        isConfirmDisabled={selectedStudentActionsBusy || !!repoDeferredCount || batchSelectedCount === 0 || batchSelectedCount > 100 || repoApproval?.key !== repoApprovalKey || !repoApproval.ready}
        onCancel={() => setRepoBatchConfirmOwner(null)}
        onConfirm={() => { void handleRepoBatch() }}
      />

      <DialogPanel isOpen={repoBatchOpen} onClose={repoBatch.close} closeDisabled={repoBatchRunning} maxWidth="max-w-lg" ariaLabelledBy={repoBatchTitleId}>
        <h2 id={repoBatchTitleId} className="shrink-0 text-base font-semibold text-text-default">Repository analysis</h2>
        <div className="mt-3 min-h-0 overflow-y-auto" aria-live="polite">
          {repoBatchRunning && repoBatchProgress && <p className="text-sm text-text-muted">{repoBatchProgress.phase === 'finished' ? 'Finishing' : repoBatchProgress.phase === 'checking' ? 'Checking' : repoBatchProgress.phase === 'analyzing' ? 'Analyzing' : 'Adding feedback for'} {repoBatchNames[repoBatchProgress.studentId] || 'student'} ({repoBatchProgress.index + 1} of {repoBatchProgress.total}). Keep this page open.</p>}
          {!repoBatchRunning && repoDeferredCount > 0 && (
            <>
              <p className="text-sm text-text-muted">
                <strong className="font-medium text-text-default">{repoDeferredCount} {repoDeferredCount === 1 ? 'student' : 'students'} deferred.</strong>
                {repoBatch.checkpoint?.quotaResetsAt && ` Daily analyses reset ${formatRepoLightReset(repoBatch.checkpoint.quotaResetsAt)}.`}
              </p>
              {!repoBatch.checkpointStored && <p className="mt-2 text-sm text-text-muted">Keep this tab open to resume. This browser couldn’t save the selection.</p>}
            </>
          )}
          {!repoBatchRunning && <p className="mt-2 text-sm text-text-muted">Review the comment drafts before sending. Check any uncertain requests in the student&apos;s Repository view.</p>}
          <ul className="mt-3 space-y-2 text-sm">
            {repoBatchResults.map(result => <li key={result.studentId}><span className="font-medium text-text-default">{repoBatchNames[result.studentId] || 'Student'}</span><span className="text-text-muted"> — {result.reason}</span></li>)}
          </ul>
        </div>
        <div className="mt-4 flex flex-wrap justify-end gap-control">
          <Button ref={repoBatchFooterRef} type="button" variant="secondary" onClick={() => repoBatchRunning ? repoBatch.stop() : repoBatch.close()}>{repoBatchRunning ? 'Stop' : 'Close'}</Button>
          {!repoBatchRunning && repoDeferredCount > 0 && (
            <Button type="button" disabled={workspaceActionsBusy || selectedAssignmentLoading} onClick={() => {
              repoBatchFooterRef.current?.focus()
              void repoBatch.resume(repoBatchRoster)
            }}>Resume deferred rows</Button>
          )}
        </div>
      </DialogPanel>


      <ConfirmDialog
        isOpen={!!pendingMaterialDelete}
        title="Delete material?"
        description={pendingMaterialDelete ? `${pendingMaterialDelete.title}\n\nThis cannot be undone.` : undefined}
        confirmLabel={isDeletingMaterial ? 'Deleting...' : 'Delete'}
        cancelLabel="Cancel"
        confirmVariant="danger"
        isConfirmDisabled={isDeletingMaterial}
        isCancelDisabled={isDeletingMaterial}
        onCancel={() => (isDeletingMaterial ? null : setPendingMaterialDelete(null))}
        onConfirm={() => {
          void deleteMaterial()
        }}
      />

      <ConfirmDialog
        isOpen={!!pendingSurveyDelete}
        title="Delete survey?"
        description={pendingSurveyDelete ? `${pendingSurveyDelete.title}\n\nThis cannot be undone.` : undefined}
        confirmLabel={isDeletingSurvey ? 'Deleting...' : 'Delete'}
        cancelLabel="Cancel"
        confirmVariant="danger"
        isConfirmDisabled={isDeletingSurvey}
        isCancelDisabled={isDeletingSurvey}
        onCancel={() => (isDeletingSurvey ? null : setPendingSurveyDelete(null))}
        onConfirm={() => {
          void deleteSurvey()
        }}
      />


      <DialogPanel
        isOpen={!!activeGradeCopyDialog && !!activeGradeSelectedTemplate}
        onClose={() => setGradeCopyDialog(null)}
        closeDisabled={isGradeSelectedSaving}
        maxWidth="max-w-sm"
        ariaLabelledBy={gradeSelectedConfirmTitleId}
      >
        <h2 id={gradeSelectedConfirmTitleId} className="text-base font-semibold text-text-default">
          {`Copy grade to ${batchSelectedCount} selected student${batchSelectedCount === 1 ? '' : 's'}`}
        </h2>
        <fieldset className="flex shrink-0 gap-4">
          <legend className="sr-only">Fields to copy</legend>
          <label className="inline-flex min-h-control items-center gap-2 text-sm text-text-default">
            <TableSelectionCheckbox
              ariaLabel="Grade"
              checked={activeGradeCopyDialog?.grade ?? false}
              disabled={isGradeSelectedSaving || !gradeSelectedTemplateIsValid}
              onChange={(grade) => setGradeCopyDialog((fields) => fields && { ...fields, grade })}
            />
            Grade
          </label>
          <label className="inline-flex min-h-control items-center gap-2 text-sm text-text-default">
            <TableSelectionCheckbox
              ariaLabel="Comment"
              checked={activeGradeCopyDialog?.comment ?? false}
              disabled={isGradeSelectedSaving}
              onChange={(comment) => setGradeCopyDialog((fields) => fields && { ...fields, comment })}
            />
            Comment
          </label>
        </fieldset>
        {activeGradeSelectedTemplate && gradeCopyTarget && (
          <div
            role="region"
            aria-label="Copy preview"
            tabIndex={0}
            className="min-h-0 space-y-3 overflow-y-auto rounded-md focus:outline-none focus-visible:ring-foundation focus-visible:ring-focus focus-visible:ring-offset-foundation focus-visible:ring-offset-surface"
          >
            {activeGradeCopyDialog?.grade && <CopyGradePreview template={activeGradeSelectedTemplate} />}
            {activeGradeCopyDialog?.comment && <CopyCommentPreview comment={activeGradeSelectedTemplate.feedbackDraft} />}
          </div>
        )}
        {activeGradeCopyDialog?.error && (
          <p role="alert" className="mt-3 shrink-0 break-words text-sm text-danger">
            {activeGradeCopyDialog.error}
          </p>
        )}
        <div className="mt-4 flex shrink-0 gap-2">
          <Button
            type="button"
            variant="secondary"
            className="flex-1"
            disabled={isGradeSelectedSaving}
            onClick={() => setGradeCopyDialog(null)}
          >
            Cancel
          </Button>
          <Button
            type="button"
            className="flex-1"
            disabled={isGradeCopyConfirmDisabled}
            onClick={() => {
              if (!gradeCopyTarget || isGradeCopyConfirmDisabled) return
              void handleGradeSelected(gradeCopyTarget)
            }}
          >
            {isGradeSelectedSaving ? 'Copying...' : 'Copy'}
          </Button>
        </div>
      </DialogPanel>

      <ConfirmDialog
        isOpen={showReturnConfirm}
        title={isIndividualStudentView
          ? `Return work to ${selectedStudentDisplayName ?? 'student'}?`
          : `Return work to ${batchSelectedCount} selected student(s)?`}
        description={`Returning will mark ${batchSelectedReturnSummary.returnableCount} existing student document(s) as returned now, even if the work was never submitted. ${batchSelectedReturnSummary.missingCount > 0 ? `${batchSelectedReturnSummary.missingCount} selected student(s) have no work yet; Pika will create returned 0/0/0 documents for them without marking them submitted. ` : ''}${batchSelectedReturnSummary.alreadyReturnedCount > 0 ? `${batchSelectedReturnSummary.alreadyReturnedCount} selected student(s) were already returned and will be skipped. ` : ''}${batchSelectedReturnSummary.blockedCount > 0 ? `${batchSelectedReturnSummary.blockedCount} selected student(s) have partial rubric drafts and must be completed or cleared before return.` : ''}`.trim()}
        confirmLabel={isReturning ? 'Returning...' : 'Return'}
        cancelLabel="Cancel"
        isConfirmDisabled={isReturnDisabled}
        isCancelDisabled={isReturning}
        onCancel={() => (isReturning ? null : setShowReturnConfirm(false))}
        onConfirm={handleBatchReturn}
      />

      {isReadOnly ? (
        editAssignment?.classroom_id === classroom.id && (
          <AssignmentPreview
            open
            onClose={closeAssignmentModal}
            title={editAssignment.title}
            instructions={getAssignmentInstructionsMarkdown(editAssignment).markdown}
            dueAt={formatDateInToronto(new Date(editAssignment.due_at))}
            requirements={editAssignment.submission_requirements ?? []}
            showDetails
          />
        )
      ) : (
        <AssignmentModal
          classworkAuthoring
          isOpen={isCreateModalOpen || !!editAssignment}
          classroomId={classroom.id}
          assignment={editAssignment}
          classroomName={classroom.title}
          instructionsMode={assignmentInstructionsMode}
          classDays={classDays}
          onClose={closeAssignmentModal}
          onRequestDelete={editAssignment ? () => setPendingDelete({ id: editAssignment.id, title: editAssignment.title }) : undefined}
          onSuccess={(assignment, options) => {
            if (editAssignment) {
              handleEditSuccess(assignment)
            } else {
              handleCreateSuccess(assignment)
            }
            if (options?.closeModal === false || currentClassroomIdRef.current !== classroom.id) {
              return
            }
            closeAssignmentModal()
          }}
        />
      )}

      <ConfirmDialog
        isOpen={!!pendingDelete}
        title="Delete assignment?"
        errorMessage={pendingDelete && deleteFailure?.scope === `${classroom.id}:${pendingDelete.id}` ? deleteFailure.message : undefined}
        description={pendingDelete ? `${pendingDelete.title}\n\n${deleteCleanupPending?.classroomId === classroom.id && deleteCleanupPending.assignmentId === pendingDelete.id ? 'Repository-report cleanup is pending. The assignment has not been deleted. Retry deletion to continue the same saved request.\n\n' : ''}This cannot be undone.` : undefined}
        confirmLabel={isDeleting ? 'Deleting...' : deleteCleanupPending?.classroomId === classroom.id && deleteCleanupPending.assignmentId === pendingDelete?.id ? 'Retry deletion' : 'Delete'}
        cancelLabel="Cancel"
        confirmVariant="danger"
        isConfirmDisabled={isDeleting}
        isCancelDisabled={isDeleting}
        onCancel={() => (isDeleting ? null : setPendingDelete(null))}
        onConfirm={deleteAssignment}
      />


      <ClassroomBlueprintDraftDialog
        isOpen={isBlueprintDraftOpen}
        classroomId={classroom.id}
        target="assignments"
        onClose={() => setIsBlueprintDraftOpen(false)}
        onCreated={({ assignment }) => {
          if (assignment) {
            handleCreateSuccess(assignment)
            setEditAssignment(assignment)
            setAssignmentInstructionsMode('markdown')
          }
        }}
      />

      <TeacherMaterialDialog
        recoveryUserId={recoveryUserId}
        key={`${classroom.id}:${editMaterial?.id ?? 'new'}`}
        classroom={classroom}
        material={editMaterial}
        isOpen={isMaterialModalOpen}
        onClose={() => {
          setIsMaterialModalOpen(false)
          setEditMaterial(null)
          clearMaterialSelection()
        }}
        onSaved={handleMaterialSaved}
        onRequestDelete={setPendingMaterialDelete}
      />

      <CreationModalShell
        isOpen={!!surveyModalId}
        onClose={() => { void surveyCloseRef.current?.() }}
        title="Edit survey"
        titleId="survey-workspace-dialog-title"
        closeLabel="Close survey editor"
        closeDisabled={surveyCloseDisabled}
        maxWidth="!max-w-6xl"
        panelClassName="!p-0"
        contentClassName="!overflow-hidden !p-0"
        tall
      >
        {surveyModalId ? (
          <SurveySnapshotWorkspace
            key={surveyModalId}
            classroomId={classroom.id}
            surveyId={surveyModalId === 'new' ? null : surveyModalId}
            classroomName={classroom.title}
            isReadOnly={isReadOnly}
            onBack={() => closeSurveyModal()}
            onCloseReady={(close) => { surveyCloseRef.current = close }}
            onCloseDisabledChange={setSurveyCloseDisabled}
            onSurveyCreated={(survey) => {
              if (currentClassroomIdRef.current !== classroom.id) return
              setSurveys((current) => [...current, { ...survey, stats: { total_students: 0, responded: 0, questions_count: survey.questions?.length ?? 0 } }])
              invalidateCachedJSON(`teacher-surveys:${classroom.id}`)
              void positionCreatedClasswork('survey', survey.id)
            }}
            onSurveyDeleted={(surveyId) => {
              setSurveys((current) => current.filter((survey) => survey.id !== surveyId))
              invalidateCachedJSON(`teacher-surveys:${classroom.id}`)
              invalidateCachedJSON(`student-surveys:${classroom.id}`)
            }}
            onSurveyUpdated={(updatedSurvey) => {
              if (currentClassroomIdRef.current !== classroom.id) return
              surveyEditDuringRead.current = loadRequestIdRef.current
              setSurveys((current) =>
                current.map((survey) =>
                  survey.id === updatedSurvey.id
                    ? { ...survey, ...updatedSurvey, stats: { ...survey.stats, questions_count: updatedSurvey.questions?.length ?? survey.stats.questions_count } }
                    : survey
                )
              )
              invalidateCachedJSON(`teacher-surveys:${classroom.id}`)
              invalidateCachedJSON(`student-surveys:${classroom.id}`)
            }}
          />
        ) : null}
      </CreationModalShell>

    </>
  )
}

export function TeacherAssignmentsMarkdownEditor({
  markdownContent,
  markdownError,
  markdownWarning,
  hasRichContent,
  bulkSaving,
  onMarkdownChange,
  onSave,
}: {
  markdownContent: string
  markdownError: string | null
  markdownWarning: string | null
  hasRichContent: boolean
  bulkSaving: boolean
  onMarkdownChange: (content: string) => void
  onSave: () => void
}) {
  // Cmd+S / Ctrl+S to save
  const handleKeyDown = (e: React.KeyboardEvent) => {
    if ((e.metaKey || e.ctrlKey) && e.key === 's') {
      e.preventDefault()
      if (!bulkSaving) {
        onSave()
      }
    }
  }

  return (
    <div className="flex flex-col h-full">
      {hasRichContent && (
        <div className="mx-3 mt-3 p-2 rounded bg-warning-bg text-sm text-warning">
          Some legacy assignments were converted from rich text and may have simplified formatting.
        </div>
      )}

      {markdownWarning && (
        <div className="mx-3 mt-3 p-2 rounded bg-warning-bg text-sm text-warning whitespace-pre-wrap">
          <strong>Warning:</strong> {markdownWarning}
        </div>
      )}

      {markdownError && (
        <div className="mx-3 mt-3 p-2 rounded bg-danger-bg text-sm text-danger whitespace-pre-wrap">
          {markdownError}
        </div>
      )}

      <textarea
        aria-label="Assignments markdown"
        value={markdownContent}
        onChange={(e) => onMarkdownChange(e.target.value)}
        onKeyDown={handleKeyDown}
        className="flex-1 w-full p-3 font-mono text-sm bg-surface text-text-default resize-none border-0 focus:ring-0 focus:outline-none"
      />
    </div>
  )
}
