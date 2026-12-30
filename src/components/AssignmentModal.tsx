'use client'

import { ClassworkConflictDialog, useClassworkSaveConflict } from '@/components/creation/ClassworkSaveConflict'
import { isClassworkSaveConflict } from '@/lib/classwork-save-conflict'

import { useIsBreakpoint } from '@/hooks/use-is-breakpoint'
import { CloudCheck, Ellipsis, Settings, Trash2 } from 'lucide-react'
import { TeacherWorkSurfaceIconMenuButton, TeacherWorkSurfaceMenuButton } from '@/components/teacher-work-surface/TeacherWorkSurfaceActionCluster'
import { createContext, useContext, useEffect, useInsertionEffect, useMemo, useRef, useState, useCallback, type ComponentProps } from 'react'
import type { Assignment, ClassDay } from '@/types'
import { AssignmentForm } from '@/components/AssignmentForm'
import { AssignmentSharingRows } from '@/components/AssignmentSharing'
import { AssignmentSubmissionRequirementsEditor } from '@/components/AssignmentSubmissionRequirementsEditor'
import { CreationModalShell } from '@/components/creation/CreationModalShell'
import { AssignmentPreview, AssignmentPublishMenu } from '@/components/AssignmentDraftControls'
import { getAssignmentInstructionsMarkdown } from '@/lib/assignment-instructions'
import type { AssignmentSubmissionRequirementDraft } from '@/lib/assignment-submission-requirements'
import { fetchJSON } from '@/lib/request-cache'
import { ApiError } from '@/lib/api-error'
import { getRelativeDueDate } from '@/lib/assignment-relative-date'
import { Button, ConfirmDialog, DialogPanel, SaveStatus, SplitButton } from '@/ui'
import { ClassroomBlueprintDraftSource } from '@/components/ClassroomBlueprintDraftSource'
import { formatDateInToronto, getTodayInToronto, toTorontoEndOfDayIso, nowInToronto } from '@/lib/timezone'
import { format, isValid, parse } from 'date-fns'
import { addDaysToDateString } from '@/lib/date-string'
import { useAssignmentDateValidation } from '@/hooks/useAssignmentDateValidation'
import { ScheduleDateTimePicker } from '@/components/ScheduleDateTimePicker'
import { getTodayInSchedulingTimezone } from '@/lib/scheduling'
import { useAssignmentScheduling, type CreateSubmitAction } from '@/hooks/useAssignmentScheduling'
import { getFutureScheduledReleaseDueDateError } from '@/lib/assignment-schedule-validation'
import { getAssignmentOwnerScheduleLabel, getAssignmentScheduledReleaseAt, isAssignmentLive } from '@/lib/assignments'
import { type ShareContent } from '@/lib/assignment-sharing'
import { applySharedEdit, useAssignmentSharing, type AssignmentShareSource } from '@/hooks/useAssignmentSharing'

// This provider stays outside ModalLayer's outgoing presentation snapshot.
// Retained body props remain visual snapshots; context retires live descendants.
const AssignmentInteractionContext = createContext({ active: false, requirementsOwner: 0, publishInputOwner: () => () => {} })

type AssignmentEditorBodyProps = ComponentProps<typeof AssignmentForm> & {
  sourceClassroomId: string
  sourceArtifactId: string | undefined
  requirements: AssignmentSubmissionRequirementDraft[]
  onRequirementsChange: (next: AssignmentSubmissionRequirementDraft[]) => void
  requirementsDisabled: boolean
}

function AssignmentEditorBody({
  sourceClassroomId,
  sourceArtifactId,
  requirements,
  onRequirementsChange,
  requirementsDisabled,
  ...formProps
}: AssignmentEditorBodyProps) {
  const { active, requirementsOwner, publishInputOwner } = useContext(AssignmentInteractionContext)
  // Publish from inside the retained body: its insertion phase precedes the
  // ancestor ModalLayer's layout cleanup/focus return, even on physical removal.
  useInsertionEffect(publishInputOwner, [publishInputOwner])
  const sourceNote = (
    <ClassroomBlueprintDraftSource
      classroomId={sourceClassroomId}
      target="assignments"
      artifactId={sourceArtifactId}
      isOpen={active}
      retainOnClose
    />
  )
  return (
    <AssignmentForm
      {...formProps}
      sourceNote={formProps.draftRequirementCount !== undefined ? sourceNote : undefined}
      beforeFooter={active ? formProps.beforeFooter : undefined}
      classroomId={sourceClassroomId}
      interactionActive={active}
      extraFields={(
        <div className={formProps.draftRequirementCount !== undefined ? 'flex min-h-0 flex-col' : 'space-y-3'}>
          {formProps.draftRequirementCount === undefined && sourceNote}
          {/* External owner refresh retires its drag without remounting Tiptap. */}
          <AssignmentSubmissionRequirementsEditor
            key={requirementsOwner}
            inFooter={formProps.draftRequirementCount !== undefined}
            requirements={requirements}
            onChange={onRequirementsChange}
            disabled={requirementsDisabled}
            interactionActive={active}
          />
        </div>
      )}
    />
  )
}

function AssignmentActionButton({ interactionActive = true, ...props }: ComponentProps<typeof SplitButton>) {
  const { active } = useContext(AssignmentInteractionContext)
  return <SplitButton {...props} interactionActive={active && interactionActive} />
}

const AUTOSAVE_DEBOUNCE_MS = 3000
const AUTOSAVE_MIN_INTERVAL_MS = 10000
type AssignmentAuthoringContent = {
  title: string
  instructions_markdown: string
  due_at: string
  submission_requirements: AssignmentSubmissionRequirementDraft[]
}

type AssignmentEditorValues = {
  title: string
  instructionsMarkdown: string
  dueAt: string
  submissionRequirements: AssignmentSubmissionRequirementDraft[]
}

function authoringContent(values: AssignmentEditorValues): AssignmentAuthoringContent {
  return {
    title: values.title,
    instructions_markdown: values.instructionsMarkdown,
    due_at: toTorontoEndOfDayIso(values.dueAt),
    submission_requirements: values.submissionRequirements,
  }
}

function assignmentShareContent(values: Omit<AssignmentEditorValues, 'dueAt'>): ShareContent {
  return {
    title: values.title.trim(),
    instructions_markdown: values.instructionsMarkdown,
    submission_requirements: values.submissionRequirements,
  }
}

function shareContentKey(content: ShareContent): string {
  return JSON.stringify([content.title, content.instructions_markdown, serializeRequirementDrafts(content.submission_requirements)])
}

function getDisplayedAssignmentTitle(title: string): string {
  return /^Untitled(?:\b|\s*\()/.test(title)
    ? ''
    : title
}

function getAssignmentRequirementDrafts(assignment: Assignment | null | undefined): AssignmentSubmissionRequirementDraft[] {
  return (assignment?.submission_requirements || []).map((requirement) => ({
    id: requirement.id,
    type: requirement.type,
    label: requirement.label,
    instructions: requirement.instructions,
    required: requirement.required,
    position: requirement.position,
    validation_policy_json: requirement.validation_policy_json,
  }))
}

function serializeRequirementDrafts(requirements: AssignmentSubmissionRequirementDraft[]): string {
  return JSON.stringify(requirements.map((requirement, index) => ({
    id: requirement.id ?? null,
    type: requirement.type,
    label: requirement.label?.trim() || '',
    instructions: requirement.instructions?.trim() || '',
    required: requirement.required !== false,
    position: index,
    validation_policy_json: requirement.validation_policy_json ?? {},
  })))
}

function areAssignmentEditorValuesEqual(a: AssignmentEditorValues, b: AssignmentEditorValues): boolean {
  return a.title === b.title
    && a.instructionsMarkdown === b.instructionsMarkdown
    && a.dueAt === b.dueAt
    && serializeRequirementDrafts(a.submissionRequirements) === serializeRequirementDrafts(b.submissionRequirements)
}

function validateAssignmentValues(values: AssignmentEditorValues): string | null {
  if (!values.dueAt) return 'Due date is required.'

  const parsedDueAt = parse(values.dueAt, 'yyyy-MM-dd', new Date())
  if (!isValid(parsedDueAt) || format(parsedDueAt, 'yyyy-MM-dd') !== values.dueAt) {
    return 'Enter a valid due date.'
  }

  return null
}

const RELEASE_TITLE_ERROR = 'Add a title before posting or scheduling this assignment.'

function getScheduledAssignmentDueDateValidationMessage(
  assignment: Assignment | null,
  dueAt: string
): string | null {
  const scheduledAt = assignment && getAssignmentScheduledReleaseAt(assignment)
  if (!scheduledAt || !dueAt) return null

  try {
    return getFutureScheduledReleaseDueDateError({
      releaseAt: scheduledAt,
      dueAt: toTorontoEndOfDayIso(dueAt),
    })
  } catch {
    return null
  }
}

function validateAssignmentEditorValues(
  values: AssignmentEditorValues,
  assignment: Assignment | null
): string | null {
  return validateAssignmentValues(values)
    ?? getScheduledAssignmentDueDateValidationMessage(assignment, values.dueAt)
}

function getScheduleDueDateValidationMessage(scheduleIso: string, dueAt: string, isScheduleValid: boolean): string | null {
  if (!scheduleIso || !dueAt || !isScheduleValid) return null

  try {
    return getFutureScheduledReleaseDueDateError({
      releaseAt: scheduleIso,
      dueAt: toTorontoEndOfDayIso(dueAt),
    })
  } catch {
    return null
  }
}

interface AssignmentModalProps {
  classroomName?: string
  isOpen: boolean
  classroomId: string
  assignment?: Assignment | null // null/undefined for create mode
  instructionsMode?: 'visual' | 'markdown'
  classDays?: ClassDay[]
  classworkAuthoring?: boolean
  onClose: () => void
  onRequestDelete?: () => void
  onSuccess: (assignment: Assignment, options?: { closeModal?: boolean }) => void
}

export function AssignmentModal({ isOpen, classroomId, classroomName, assignment, instructionsMode = 'visual', classDays, classworkAuthoring = false, onClose, onRequestDelete, onSuccess }: AssignmentModalProps) {
  // Only a new logical open retires the old body's local editor/menu/history state.
  const [bodyLifetime, setBodyLifetime] = useState({ open: isOpen, key: 0 })
  if (bodyLifetime.open !== isOpen) {
    // Own-component derived state rolls back with an abandoned concurrent render.
    setBodyLifetime({ open: isOpen, key: bodyLifetime.key + (isOpen ? 1 : 0) })
  }
  const [requirementsOwner, setRequirementsOwner] = useState({ classroomId, assignment, generation: 0 })
  if (requirementsOwner.classroomId !== classroomId || requirementsOwner.assignment !== assignment) {
    // External refresh retires nested interaction owners. Abandoned renders
    // must not turn the legacy business session counter into a physical remount.
    setRequirementsOwner({ classroomId, assignment, generation: requirementsOwner.generation + 1 })
  }
  const committedInputOwnerRef = useRef({ isOpen, classroomId, assignment, lifetime: bodyLifetime.key })
  const publishInputOwner = useCallback(() => {
    const owner = { isOpen, classroomId, assignment, lifetime: bodyLifetime.key }
    committedInputOwnerRef.current = owner
    return () => {
      if (committedInputOwnerRef.current === owner) {
        committedInputOwnerRef.current = { ...owner, isOpen: false }
      }
    }
  }, [isOpen, classroomId, assignment, bodyLifetime.key])
  const titleInputRef = useRef<HTMLInputElement>(null)
  const titleFocusTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  const editorSessionRef = useRef(0)
  const editorOwnerRef = useRef({ isOpen, classroomId, assignment })
  if (editorOwnerRef.current.isOpen !== isOpen
    || editorOwnerRef.current.classroomId !== classroomId
    || editorOwnerRef.current.assignment !== assignment) {
    editorOwnerRef.current = { isOpen, classroomId, assignment }
    editorSessionRef.current += 1
  }
  const ownsSession = useCallback((session: number) => editorSessionRef.current === session, [])
  const createStartedSessionRef = useRef<number | null>(null)
  const titleFocusAllowedRef = useRef(false)
  const titleFocusOwner = useRef(requirementsOwner)

  const cancelTitleFocus = useCallback(() => {
    if (titleFocusTimeoutRef.current !== null) {
      clearTimeout(titleFocusTimeoutRef.current)
      titleFocusTimeoutRef.current = null
    }
  }, [])

  const scheduleTitleFocus = useCallback((session: number, select: boolean) => {
    if (editorSessionRef.current !== session || !titleFocusAllowedRef.current) return
    cancelTitleFocus()
    titleFocusTimeoutRef.current = setTimeout(() => {
      if (editorSessionRef.current !== session || !titleFocusAllowedRef.current) return
      titleFocusTimeoutRef.current = null
      // Initial focus belongs to the panel only until the teacher picks a control.
      const input = titleInputRef.current
      if (!input || document.activeElement !== input.closest('[role="dialog"]')) return
      input.focus()
      if (select) input.select()
    }, 100)
  }, [cancelTitleFocus])

  // The current assignment being edited (created on first save in create mode)
  const [currentAssignment, setAssignmentState] = useState<Assignment | null>(null)
  const currentAssignmentRef = useRef<Assignment | null>(null)
  const setCurrentAssignment = useCallback((value: Assignment | null) => {
    currentAssignmentRef.current = value
    setAssignmentState(value)
  }, [])
  const authoringUrl = `/api/teacher/classrooms/${classroomId}/classwork-authoring/assignment`
  const [editRevision, setEditRevision] = useState<string | null>(null)
  const editRevisionRef = useRef<string | null>(null)
  const sourceRevisionRef = useRef<string | null>(null)
  const { conflict, confirming, setConfirming, confirmIfConflicted, resetConflict } = useClassworkSaveConflict()
  const [loadingEditDraft, setLoadingEditDraft] = useState(false)
  const [editDraftUnavailable, setEditDraftUnavailable] = useState(false)
  const [staleEditDraft, setStaleEditDraft] = useState(false)
  const [confirmDiscardEdit, setConfirmDiscardEdit] = useState(false)
  const [retryEditDraft, setRetryEditDraft] = useState(0)
  const creationAttempt = useRef<{ requestId: string; values: AssignmentEditorValues } | null>(null)
  const editAttempt = useRef<{ requestId: string; values: AssignmentEditorValues } | null>(null)
  const publishedValues = useRef<AssignmentEditorValues | null>(null)
  const finishInProgress = useRef(false)

  const [title, setTitle] = useState('')
  const [instructionsMarkdown, setInstructionsMarkdown] = useState('')
  const [markdownWarning, setMarkdownWarning] = useState<string | null>(null)
  const [saving, setSaving] = useState(false)
  const [creating, setCreating] = useState(false)
  const [discarding, setDiscarding] = useState(false)
  const [closeConfirmOpen, setCloseConfirmOpen] = useState(false)
  const initialEditorValuesRef = useRef<AssignmentEditorValues | null>(null)
  const [previewOwner, setPreviewOwner] = useState<typeof requirementsOwner | null>(null)
  const showInstructionsPreview = previewOwner === requirementsOwner
  const [submissionRequirements, setSubmissionRequirements] = useState<AssignmentSubmissionRequirementDraft[]>([])
  const [shareSource, setShareSource] = useState<(AssignmentShareSource & { owner: typeof requirementsOwner }) | null>(null)
  const activeShareSource = isOpen && !staleEditDraft && shareSource?.owner === requirementsOwner ? shareSource : null
  const afterShareContent = useMemo(() => assignmentShareContent({ title, instructionsMarkdown, submissionRequirements }),
    [title, instructionsMarkdown, submissionRequirements])
  const sharing = useAssignmentSharing(activeShareSource, afterShareContent)
  const selectedShares = sharing.rows.flatMap(({ target, selected }) => selected ? [{ target, content: selected }] : [])

  const defaultDueAt = addDaysToDateString(getTodayInToronto(), 1)
  const { dueAt, error, updateDueDate, setDueAt, setError } = useAssignmentDateValidation(defaultDueAt)

  // Autosave state
  const [saveStatus, setSaveStatus] = useState<'saved' | 'saving' | 'unsaved'>('saved')
  const saveTimeoutRef = useRef<NodeJS.Timeout | null>(null)
  const throttledSaveTimeoutRef = useRef<NodeJS.Timeout | null>(null)
  const lastSaveAtRef = useRef<number>(0)
  const lastSavedValuesRef = useRef<AssignmentEditorValues | null>(null)
  const pendingValuesRef = useRef<AssignmentEditorValues | null>(null)
  const initialCreateValuesRef = useRef<AssignmentEditorValues | null>(null)
  const activeSaveRef = useRef<{
    session: number
    values: AssignmentEditorValues
    savedValues: AssignmentEditorValues | null
    promise: Promise<Assignment | null>
  } | null>(null)

  const isCreateMode = !assignment

  const buildEditorValues = useCallback((overrides?: Partial<AssignmentEditorValues>): AssignmentEditorValues => ({
    title,
    instructionsMarkdown,
    dueAt,
    submissionRequirements,
    ...overrides,
  }), [dueAt, instructionsMarkdown, submissionRequirements, title])

  const scheduling = useAssignmentScheduling({
    editorSessionRef,
    currentAssignment,
    isCreateMode,
    creating,
    saving,
    flushPendingChanges,
    closeOnScheduleChange: classworkAuthoring,
    onAssignmentChange: setCurrentAssignment,
    onSuccess,
    onClose,
    onError: setError,
  })

  const {
    scheduleDate, setScheduleDate,
    scheduleTime, setScheduleTime,
    showPostNowConfirm, setShowPostNowConfirm,
    showRevertToDraftConfirm, setShowRevertToDraftConfirm,
    showCreateScheduleModal, setShowCreateScheduleModal,
    releasing, scheduleConflict,
    isDraft, isScheduled, isLive,
    scheduleIso, isScheduleValid,
    effectivePrimaryAction, primaryLabel, splitOptions,
    resetForAssignment,
    formatReleaseDate,
    postAssignmentNow, scheduleAssignmentRelease,
    revertAssignmentToDraft, clearScheduledRelease,
    openScheduleModalWithSave, handleActionSelection, triggerPrimaryAction,
  } = scheduling

  const editorDisabled = scheduleConflict || saving || releasing || creating || loadingEditDraft || editDraftUnavailable || staleEditDraft
  titleFocusAllowedRef.current = isOpen && !showInstructionsPreview
    && !showCreateScheduleModal && !showPostNowConfirm && !showRevertToDraftConfirm

  useEffect(() => {
    const session = ++editorSessionRef.current
    cancelTitleFocus()
    setPreviewOwner(null)
    setSaving(false)
    setCreating(false)
    setDiscarding(false)
    activeSaveRef.current = null
    creationAttempt.current = null
    editAttempt.current = null
    editRevisionRef.current = null
    sourceRevisionRef.current = null
    setShareSource(null)
    setEditRevision(null)
    publishedValues.current = null
    finishInProgress.current = false
    resetConflict()
    setLoadingEditDraft(false)
    setEditDraftUnavailable(false)
    setStaleEditDraft(false)
    setConfirmDiscardEdit(false)
    pendingValuesRef.current = null
    lastSaveAtRef.current = 0
    resetForAssignment(assignment)
    if (!isOpen) {
      return
    }

    // Reset state when modal opens
    setCloseConfirmOpen(false)
    setError('')

    if (assignment) {
      // Edit mode: populate from existing assignment
      const nextTitle = getDisplayedAssignmentTitle(assignment.title)
      const resolvedInstructions = getAssignmentInstructionsMarkdown(assignment)
      const nextInstructionsMarkdown = resolvedInstructions.markdown
      const nextDueAt = formatDateInToronto(new Date(assignment.due_at))
      const nextRequirements = getAssignmentRequirementDrafts(assignment)

      setCurrentAssignment(assignment)
      setTitle(nextTitle)
      setInstructionsMarkdown(nextInstructionsMarkdown)
      setSubmissionRequirements(nextRequirements)
      setMarkdownWarning(
        resolvedInstructions.hasLossyConversion
          ? resolvedInstructions.warnings.join(' ')
          : null
      )
      setDueAt(nextDueAt)
      lastSavedValuesRef.current = {
        title: nextTitle,
        instructionsMarkdown: nextInstructionsMarkdown,
        dueAt: nextDueAt,
        submissionRequirements: nextRequirements,
      }
      initialEditorValuesRef.current = lastSavedValuesRef.current
      publishedValues.current = lastSavedValuesRef.current
      if (classworkAuthoring) {
        setLoadingEditDraft(true)
        void fetchJSON<{
          item: Assignment
          sourceRevision: string
          draft: { revision: string; content: AssignmentAuthoringContent; stale?: boolean } | null
        }>(
          `${authoringUrl}/${assignment.id}`, { errorMessage: 'Unable to load saved assignment edits' },
        ).then(({ item, draft, sourceRevision }) => {
          if (!ownsSession(session)) return
          const instructions = getAssignmentInstructionsMarkdown(item)
          const source = {
            title: getDisplayedAssignmentTitle(item.title),
            instructionsMarkdown: instructions.markdown,
            dueAt: formatDateInToronto(new Date(item.due_at)),
            submissionRequirements: getAssignmentRequirementDrafts(item),
          }
          const values = draft ? {
            title: draft.content.title,
            instructionsMarkdown: draft.content.instructions_markdown,
            dueAt: formatDateInToronto(new Date(draft.content.due_at)),
            submissionRequirements: draft.content.submission_requirements,
          } : source
          setCurrentAssignment(item)
          sourceRevisionRef.current = sourceRevision
          publishedValues.current = source
          editRevisionRef.current = draft?.revision ?? null
          setEditRevision(editRevisionRef.current)
          setStaleEditDraft(draft?.stale === true)
          if (!draft?.stale && isAssignmentLive(item) && item.source_artifact_id && item.source_blueprint_version_id) {
            setShareSource({ id: item.id, revision: sourceRevision, owner: requirementsOwner, content: assignmentShareContent(source) })
          }
          if (draft?.stale) setError('The posted assignment changed after this draft was saved.')
          setTitle(values.title)
          setInstructionsMarkdown(values.instructionsMarkdown)
          setSubmissionRequirements(values.submissionRequirements)
          setDueAt(values.dueAt)
          setMarkdownWarning(draft || !instructions.hasLossyConversion ? null : instructions.warnings.join(' '))
          lastSavedValuesRef.current = values
          // Start the delay only after loading, when the title can receive focus.
          if (!draft?.stale) scheduleTitleFocus(session, true)
        }).catch((cause: unknown) => {
          if (!ownsSession(session)) return
          setEditDraftUnavailable(true)
          setError(cause instanceof Error ? cause.message : 'Unable to load saved assignment edits')
        }).finally(() => {
          if (ownsSession(session)) setLoadingEditDraft(false)
        })
      }
      initialCreateValuesRef.current = null
      setSaveStatus('saved')
    } else {
      // Create mode: immediately create a draft
      setCurrentAssignment(null)
      setTitle('')
      setInstructionsMarkdown('')
      setSubmissionRequirements([])
      setMarkdownWarning(null)
      setDueAt(defaultDueAt)
      const initialValues = {
        title: '',
        instructionsMarkdown: '',
        dueAt: defaultDueAt,
        submissionRequirements: [],
      }
      initialEditorValuesRef.current = initialValues
      initialCreateValuesRef.current = initialValues
      lastSavedValuesRef.current = classworkAuthoring ? initialValues : null
      setSaveStatus(classworkAuthoring ? 'saved' : 'saving')
      setCreating(!classworkAuthoring)
    }

    pendingValuesRef.current = null

    // A refreshed assignment can reuse the old controls, or remove a focused
    // drag handle. Reset once so a later choice within this session wins.
    if (titleFocusOwner.current !== requirementsOwner) {
      titleFocusOwner.current = requirementsOwner
      const panel = titleInputRef.current?.closest<HTMLElement>('[role="dialog"]')
      if (panel && (panel.contains(document.activeElement) || document.activeElement === document.body)) {
        panel.focus({ preventScroll: true })
      }
    }
    if (!assignment || !classworkAuthoring) scheduleTitleFocus(session, !!assignment)

    // Cleanup timeouts on close/change
    return () => {
      if (editorSessionRef.current === session) editorSessionRef.current += 1
      cancelTitleFocus()
      if (saveTimeoutRef.current) {
        clearTimeout(saveTimeoutRef.current)
        saveTimeoutRef.current = null
      }
      if (throttledSaveTimeoutRef.current) {
        clearTimeout(throttledSaveTimeoutRef.current)
        throttledSaveTimeoutRef.current = null
      }
    }
  }, [
    assignment,
    authoringUrl,
    classroomId,
    classworkAuthoring,
    cancelTitleFocus,
    defaultDueAt,
    isOpen,
    ownsSession,
    resetForAssignment,
    resetConflict,
    retryEditDraft,
    requirementsOwner,
    scheduleTitleFocus,
    setCurrentAssignment,
    setDueAt,
    setError,
  ])

  // Get only the fields that changed compared to last saved values
  const getChangedFields = useCallback((values: AssignmentEditorValues, saved = lastSavedValuesRef.current) => {
    if (!saved) return null

    const changes: Record<string, unknown> = {}
    if (values.title !== saved.title) changes.title = values.title
    if (values.dueAt !== saved.dueAt) changes.due_at = toTorontoEndOfDayIso(values.dueAt)
    if (values.instructionsMarkdown !== saved.instructionsMarkdown) {
      changes.instructions_markdown = values.instructionsMarkdown
    }
    if (serializeRequirementDrafts(values.submissionRequirements) !== serializeRequirementDrafts(saved.submissionRequirements)) {
      changes.submission_requirements = values.submissionRequirements
    }

    return Object.keys(changes).length > 0 ? changes : null
  }, [])

  // Create a new assignment
  const createAssignment = useCallback(async (
    values: AssignmentEditorValues,
    session: number
  ): Promise<Assignment | null> => {
    try {
      if (classworkAuthoring) {
        const attempt = creationAttempt.current ?? { requestId: crypto.randomUUID(), values }
        creationAttempt.current = attempt
        const data = await fetchJSON<{ item: Assignment; sourceRevision: string }>(`${authoringUrl}/new`, {
          init: {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ requestId: attempt.requestId, content: authoringContent(attempt.values) }),
          },
          errorMessage: 'Failed to create assignment',
        })
        if (ownsSession(session)) sourceRevisionRef.current = data.sourceRevision
        return data.item
      }
      const response = await fetch('/api/teacher/assignments', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          classroom_id: classroomId,
          title: values.title.trim() || `Untitled (${format(nowInToronto(), 'yyyy-MM-dd HH:mm:ss')})`,
          instructions_markdown: values.instructionsMarkdown,
          due_at: toTorontoEndOfDayIso(values.dueAt),
          submission_requirements: values.submissionRequirements,
        }),
      })

      const data = await response.json()
      if (!response.ok) {
        throw new Error(data.error || 'Failed to create assignment')
      }

      if (!data.assignment) {
        throw new Error('Invalid response: missing assignment data')
      }

      return data.assignment
    } catch (err: any) {
      if (ownsSession(session)) {
        if (classworkAuthoring && err instanceof ApiError && isClassworkSaveConflict(err.statusCode, err.message)) conflict.current = true
        if (err instanceof ApiError && (err.statusCode === 400 || err.statusCode === 413)) {
          creationAttempt.current = null
        }
        setError(err.message || 'Failed to create assignment')
      }
      return null
    }
  }, [authoringUrl, classroomId, classworkAuthoring, conflict, ownsSession, setError])

  // Automatically create draft when modal opens in create mode
  useEffect(() => {
    if (!isOpen || assignment || !creating) return
    const session = editorSessionRef.current
    if (createStartedSessionRef.current === session) return
    createStartedSessionRef.current = session

    const createDraft = async () => {
      const initialValues = { title: '', instructionsMarkdown: '', dueAt: defaultDueAt, submissionRequirements: [] }
      const newAssignment = await createAssignment(initialValues, session)
      if (!ownsSession(session)) return
      setCreating(false)

      if (newAssignment) {
        const resolvedInstructions = getAssignmentInstructionsMarkdown(newAssignment)
        const nextTitle = getDisplayedAssignmentTitle(newAssignment.title)
        const nextRequirements = getAssignmentRequirementDrafts(newAssignment)
        setCurrentAssignment(newAssignment)
        setTitle(nextTitle)
        setInstructionsMarkdown(resolvedInstructions.markdown)
        setSubmissionRequirements(nextRequirements)
        setMarkdownWarning(
          resolvedInstructions.hasLossyConversion
            ? resolvedInstructions.warnings.join(' ')
            : null
        )
        const assignmentDueAt = formatDateInToronto(new Date(newAssignment.due_at))
        setDueAt(assignmentDueAt)
        lastSavedValuesRef.current = {
          title: nextTitle,
          instructionsMarkdown: resolvedInstructions.markdown,
          dueAt: assignmentDueAt,
          submissionRequirements: nextRequirements,
        }
        initialCreateValuesRef.current = {
          title: nextTitle,
          instructionsMarkdown: resolvedInstructions.markdown,
          dueAt: assignmentDueAt,
          submissionRequirements: nextRequirements,
        }
        initialEditorValuesRef.current = initialCreateValuesRef.current
        setSaveStatus('saved')

        // Focus and select title after creation
        scheduleTitleFocus(session, true)
      } else {
        // Creation failed - close modal (error is already set by createAssignment)
        onClose()
      }
    }

    void createDraft()
  }, [assignment, classroomId, creating, createAssignment, defaultDueAt, isOpen, onClose, ownsSession, scheduleTitleFocus, setCurrentAssignment, setDueAt])

  // Save changes to the server (create or update)
  const saveChanges = useCallback(async (
    values: AssignmentEditorValues,
    options?: { closeAfter?: boolean },
    owner?: { session: number; savedValues: AssignmentEditorValues | null }
  ): Promise<Assignment | null> => {
    if (conflict.current) return null
    const session = owner?.session ?? editorSessionRef.current
    const target = classworkAuthoring && ownsSession(session) ? currentAssignmentRef.current : currentAssignment
    const validationError = validateAssignmentEditorValues(values, target)
    if (validationError) {
      if (ownsSession(session)) {
        setError(validationError)
        setSaveStatus('unsaved')
      }
      return null
    }

    if (ownsSession(session)) {
      setSaveStatus('saving')
      lastSaveAtRef.current = Date.now()
    }

    try {
      let savedAssignment = target
      if (classworkAuthoring && target) {
        if (!ownsSession(session)) return null
        const saveAsDraft = target.is_draft && !editRevisionRef.current
        const baseline = saveAsDraft ? owner?.savedValues ?? lastSavedValuesRef.current : publishedValues.current
        if (editAttempt.current || !lastSavedValuesRef.current || !areAssignmentEditorValuesEqual(lastSavedValuesRef.current, values)) {
          const attempt = editAttempt.current ?? { requestId: crypto.randomUUID(), values }
          editAttempt.current = attempt
          const content = {
            ...authoringContent(attempt.values),
            fields: Object.keys(getChangedFields(attempt.values, baseline) ?? {}),
          }
          const data = await fetchJSON<{
            draft: { revision: string } | null
            item?: Assignment
            sourceRevision?: string
          }>(`${authoringUrl}/${target.id}`, {
            init: {
              method: 'PUT',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({
                content,
                requestId: attempt.requestId,
                expectedRevision: editRevisionRef.current,
                expectedSourceRevision: sourceRevisionRef.current,
                saveAsDraft,
              }),
            },
            errorMessage: 'Failed to save assignment edits',
          })
          if (!ownsSession(session)) return data.item ?? target
          editRevisionRef.current = data.draft?.revision ?? null
          setEditRevision(editRevisionRef.current)
          editAttempt.current = null
          lastSavedValuesRef.current = attempt.values
          if (data.item && data.sourceRevision) {
            savedAssignment = data.item
            sourceRevisionRef.current = data.sourceRevision
            setCurrentAssignment(data.item)
            const latest = pendingValuesRef.current ?? values
            if (areAssignmentEditorValuesEqual(latest, attempt.values)) {
              const requirements = getAssignmentRequirementDrafts(data.item)
              lastSavedValuesRef.current = { ...attempt.values, submissionRequirements: requirements }
              setSubmissionRequirements(requirements)
            }
          }
          if (!areAssignmentEditorValuesEqual(attempt.values, values)) {
            // Recover a preceding request before submitting any newer input.
            pendingValuesRef.current ??= values
            setSaveStatus('unsaved')
            return savedAssignment
          }
        }
        if (!pendingValuesRef.current || areAssignmentEditorValuesEqual(pendingValuesRef.current, values)) {
          pendingValuesRef.current = null
          setSaveStatus('saved')
        }
        return savedAssignment
      }

      if (!target) {
        if (classworkAuthoring && !getChangedFields(values, lastSavedValuesRef.current)) return null
        // Create mode: create the assignment first
        savedAssignment = await createAssignment(values, session)
        if (!ownsSession(session)) {
          if (savedAssignment && options?.closeAfter) onSuccess(savedAssignment, { closeModal: false })
          return savedAssignment
        }
        if (!savedAssignment) {
          setSaveStatus('unsaved')
          return null
        }
        setCurrentAssignment(savedAssignment)
        const createdValues = creationAttempt.current?.values ?? values
        lastSavedValuesRef.current = {
          ...createdValues,
          submissionRequirements: getAssignmentRequirementDrafts(savedAssignment),
        }
        if (classworkAuthoring) {
          const latest = pendingValuesRef.current ?? values
          if (!areAssignmentEditorValuesEqual(latest, createdValues)) {
            setSaveStatus('unsaved')
            return savedAssignment
          }
          setSubmissionRequirements(lastSavedValuesRef.current.submissionRequirements)
        }
      } else {
        // Edit mode: update existing assignment
        const changedFields = owner ? getChangedFields(values, owner.savedValues) : getChangedFields(values)
        if (!changedFields) {
          if (ownsSession(session)) {
            if (classworkAuthoring && pendingValuesRef.current && areAssignmentEditorValuesEqual(pendingValuesRef.current, values)) {
              pendingValuesRef.current = null
            }
            setSaveStatus(pendingValuesRef.current && classworkAuthoring ? 'unsaved' : 'saved')
          }
          if (options?.closeAfter) {
            if (ownsSession(session)) {
              onSuccess(target)
              onClose()
            } else {
              onSuccess(target, { closeModal: false })
            }
          }
          return target
        }

        const response = await fetch(`/api/teacher/assignments/${target.id}`, {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(changedFields),
        })
        const data = await response.json()
        if (!response.ok) {
          throw new Error(data.error || 'Failed to update assignment')
        }

        if (!data.assignment) {
          throw new Error('Invalid response: missing assignment data')
        }

        const updatedAssignment = data.assignment as Assignment
        // A content-only save returns canonical fields. Keep the observed
        // generation until an owner read or scheduling operation reconciles it.
        if (updatedAssignment.is_draft && updatedAssignment.release_schedule === undefined) {
          updatedAssignment.release_schedule = target.release_schedule
        }
        savedAssignment = updatedAssignment
        if (!ownsSession(session)) {
          if (options?.closeAfter) onSuccess(updatedAssignment, { closeModal: false })
          return updatedAssignment
        }
        const latestPendingValues = pendingValuesRef.current
        if (latestPendingValues && !areAssignmentEditorValuesEqual(latestPendingValues, values)) {
          return savedAssignment
        }

        const resolvedInstructions = getAssignmentInstructionsMarkdown(updatedAssignment)
        const updatedRequirements = getAssignmentRequirementDrafts(updatedAssignment)
        setCurrentAssignment(updatedAssignment)
        setSubmissionRequirements(updatedRequirements)
        setMarkdownWarning(
          resolvedInstructions.hasLossyConversion
            ? resolvedInstructions.warnings.join(' ')
            : null
        )
        lastSavedValuesRef.current = {
          title: values.title,
          instructionsMarkdown: resolvedInstructions.markdown,
          dueAt: values.dueAt,
          submissionRequirements: updatedRequirements,
        }
      }

      pendingValuesRef.current = null
      setSaveStatus('saved')

      // Only notify parent and close when explicitly requested (manual save)
      // Autosaves should happen silently in the background
      if (options?.closeAfter) {
        onSuccess(savedAssignment!)
        onClose()
      }
      return savedAssignment
    } catch (err: any) {
      if (ownsSession(session)) {
        if (classworkAuthoring && err instanceof ApiError && isClassworkSaveConflict(err.statusCode, err.message)) conflict.current = true
        if (err instanceof ApiError && (err.statusCode === 400 || err.statusCode === 413)) {
          editAttempt.current = null
        }
        setError(err.message || 'Failed to save assignment')
        setSaveStatus('unsaved')
      }
      return null
    }
  }, [authoringUrl, classworkAuthoring, conflict, currentAssignment, createAssignment, getChangedFields, onClose, onSuccess, ownsSession, setCurrentAssignment, setError])

  const startSaveChanges = useCallback((
    values: AssignmentEditorValues,
    options?: { closeAfter?: boolean },
    savedValues: AssignmentEditorValues | null = lastSavedValuesRef.current
  ) => {
    const session = editorSessionRef.current
    const previousSave = activeSaveRef.current
    // Blur flushes must account for the write already in flight, including reverts.
    const promise: Promise<Assignment | null> = previousSave?.session === session
      ? previousSave.promise.then((savedAssignment) => {
          activeSave.savedValues = classworkAuthoring && ownsSession(session)
            ? lastSavedValuesRef.current
            : savedAssignment ? previousSave.values : previousSave.savedValues
          return saveChanges(values, options, { session, savedValues: activeSave.savedValues })
        })
      : saveChanges(values, options, { session, savedValues })
    const activeSave = { session, values, savedValues, promise }
    activeSaveRef.current = activeSave
    void promise.finally(() => {
      if (activeSaveRef.current === activeSave) {
        activeSaveRef.current = null
      }
    })
    return promise
  }, [classworkAuthoring, ownsSession, saveChanges])

  const scheduleSave = useCallback((
    values: AssignmentEditorValues,
    options?: { force?: boolean }
  ) => {
    const session = editorSessionRef.current
    pendingValuesRef.current = values

    if (throttledSaveTimeoutRef.current) {
      clearTimeout(throttledSaveTimeoutRef.current)
      throttledSaveTimeoutRef.current = null
    }

    const now = Date.now()
    const msSinceLastSave = now - lastSaveAtRef.current

    if (options?.force || msSinceLastSave >= AUTOSAVE_MIN_INTERVAL_MS) {
      void startSaveChanges(values)
      return
    }

    const waitMs = AUTOSAVE_MIN_INTERVAL_MS - msSinceLastSave
    throttledSaveTimeoutRef.current = setTimeout(() => {
      if (!ownsSession(session)) return
      throttledSaveTimeoutRef.current = null
      const latest = pendingValuesRef.current
      if (latest) {
        void startSaveChanges(latest)
      }
    }, waitMs)
  }, [ownsSession, startSaveChanges])

  const scheduleAutosave = useCallback((values: AssignmentEditorValues) => {
    const session = editorSessionRef.current
    if (classworkAuthoring && !currentAssignmentRef.current && !activeSaveRef.current && !creationAttempt.current
      && !values.title.trim() && !values.instructionsMarkdown.trim()
      && !values.submissionRequirements.length && values.dueAt === lastSavedValuesRef.current?.dueAt) {
      pendingValuesRef.current = null
      if (saveTimeoutRef.current) clearTimeout(saveTimeoutRef.current)
      saveTimeoutRef.current = null
      setSaveStatus('saved')
      return
    }
    pendingValuesRef.current = values
    setSaveStatus('unsaved')

    if (saveTimeoutRef.current) {
      clearTimeout(saveTimeoutRef.current)
    }

    saveTimeoutRef.current = setTimeout(() => {
      if (!ownsSession(session)) return
      saveTimeoutRef.current = null
      scheduleSave(values)
    }, AUTOSAVE_DEBOUNCE_MS)
  }, [classworkAuthoring, ownsSession, scheduleSave])

  function handleTitleChange(newTitle: string) {
    if (finishInProgress.current || title === newTitle) return
    sharing.resetSelections()
    setTitle(newTitle)
    if (newTitle.trim() && error === RELEASE_TITLE_ERROR) {
      setError('')
    }
    scheduleAutosave(buildEditorValues({ title: newTitle }))
  }

  function handleInstructionsMarkdownChange(newInstructionsMarkdown: string) {
    if (finishInProgress.current || instructionsMarkdown === newInstructionsMarkdown) return
    sharing.resetSelections()
    setInstructionsMarkdown(newInstructionsMarkdown)
    scheduleAutosave(buildEditorValues({ instructionsMarkdown: newInstructionsMarkdown }))
  }

  function handleDueAtChange(newDueAt: string) {
    if (editorDisabled || finishInProgress.current) return
    updateDueDate(newDueAt)
    const validationError = validateAssignmentEditorValues(
      buildEditorValues({ dueAt: newDueAt }),
      currentAssignment
    )
    if (validationError) {
      setError(validationError)
    }
    scheduleAutosave(buildEditorValues({ dueAt: newDueAt }))
  }

  function handleSubmissionRequirementsChange(nextRequirements: AssignmentSubmissionRequirementDraft[]) {
    if (finishInProgress.current) return
    if (serializeRequirementDrafts(nextRequirements) !== serializeRequirementDrafts(submissionRequirements)) sharing.resetSelections()
    setSubmissionRequirements(nextRequirements)
    scheduleAutosave(buildEditorValues({ submissionRequirements: nextRequirements }))
  }

  function flushAutosave() {
    if (saveStatus === 'unsaved' && pendingValuesRef.current) {
      if (saveTimeoutRef.current) {
        clearTimeout(saveTimeoutRef.current)
        saveTimeoutRef.current = null
      }
      scheduleSave(pendingValuesRef.current, { force: true })
    }
  }

  // Helper to clear pending timeouts and save any unsaved changes
  async function flushPendingChanges(): Promise<void> {
    const session = editorSessionRef.current
    if (saveTimeoutRef.current) {
      clearTimeout(saveTimeoutRef.current)
      saveTimeoutRef.current = null
    }
    if (throttledSaveTimeoutRef.current) {
      clearTimeout(throttledSaveTimeoutRef.current)
      throttledSaveTimeoutRef.current = null
    }

    if (classworkAuthoring) {
      const active = activeSaveRef.current
      if (active?.session === session) await active.promise
      if (!ownsSession(session)) return
      // Wait for the in-flight write, then flush the latest values. A replayed
      // response can restore the preceding revision before a newer save.
      for (let attempt = 0; pendingValuesRef.current && attempt < 2; attempt += 1) {
        const result = await startSaveChanges(pendingValuesRef.current)
        if (!ownsSession(session)) return
        if (!result) throw new Error('Unable to save assignment changes. Try again.')
      }
      if (pendingValuesRef.current) throw new Error('Assignment changes are still pending. Try again.')
      return
    }

    if ((saveStatus === 'unsaved' || pendingValuesRef.current) && currentAssignment) {
      const valuesToSave = pendingValuesRef.current ?? buildEditorValues()
      const validationError = validateAssignmentEditorValues(valuesToSave, currentAssignment)
      if (validationError) {
        setError(validationError)
        setSaveStatus('unsaved')
        throw new Error(validationError)
      }

      const changedFields = getChangedFields(valuesToSave)

      if (changedFields) {
        const response = await fetch(`/api/teacher/assignments/${currentAssignment.id}`, {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(changedFields),
        })
        if (!response.ok) {
          const data = await response.json()
          throw new Error(data.error || 'Failed to save changes')
        }
        if (!ownsSession(session)) return
        const latestPendingValues = pendingValuesRef.current
        if (latestPendingValues && !areAssignmentEditorValuesEqual(latestPendingValues, valuesToSave)) return
        lastSavedValuesRef.current = { ...valuesToSave }
      }
      pendingValuesRef.current = null
      setSaveStatus('saved')
    }
  }

  async function saveDraftAndClose() {
    if (classworkAuthoring) {
      await finishClassworkEditor()
      return
    }
    if (saving || releasing) return
    const session = editorSessionRef.current
    if (saveTimeoutRef.current) {
      clearTimeout(saveTimeoutRef.current)
      saveTimeoutRef.current = null
    }
    if (throttledSaveTimeoutRef.current) {
      clearTimeout(throttledSaveTimeoutRef.current)
      throttledSaveTimeoutRef.current = null
    }
    setSaving(true)
    let valuesToSave = pendingValuesRef.current ?? buildEditorValues()
    let savedValues = lastSavedValuesRef.current
    const activeSave = activeSaveRef.current
    if (activeSave && activeSave.session === session) {
      const savedAssignment = await activeSave.promise
      if (!ownsSession(session)) {
        if (savedAssignment && areAssignmentEditorValuesEqual(activeSave.values, valuesToSave)) {
          onSuccess(savedAssignment, { closeModal: false })
        } else {
          // A completed autosave may have persisted values the manual save reverted.
          await saveChanges(valuesToSave, { closeAfter: true }, {
            session,
            savedValues: savedAssignment ? activeSave.values : activeSave.savedValues,
          })
        }
        return
      }
      const latestValues = pendingValuesRef.current ?? buildEditorValues()
      if (
        savedAssignment
        && areAssignmentEditorValuesEqual(activeSave.values, latestValues)
      ) {
        pendingValuesRef.current = null
        onSuccess(savedAssignment)
        onClose()
        setSaving(false)
        return
      }
      // The response may leave newer input untouched, so carry its persisted baseline.
      savedValues = savedAssignment ? activeSave.values : activeSave.savedValues
      valuesToSave = latestValues
    }

    pendingValuesRef.current = null
    await startSaveChanges(valuesToSave, { closeAfter: true }, savedValues)
    if (ownsSession(session)) setSaving(false)
  }

  function ensureTitleBeforeRelease(): boolean {
    if (title.trim()) return true

    setError(RELEASE_TITLE_ERROR)
    titleInputRef.current?.focus()
    return false
  }

  // Wrapper: hook handles post/schedule/revert; component handles 'draft' already-a-draft case
  async function handleTriggerPrimaryAction(action: CreateSubmitAction = effectivePrimaryAction) {
    if (editorDisabled || finishInProgress.current) return
    if (action === 'draft' && currentAssignment?.is_draft) {
      await saveDraftAndClose()
      return
    }

    if ((action === 'post' || action === 'schedule') && !ensureTitleBeforeRelease()) {
      return
    }

    await triggerPrimaryAction(action)
  }

  function handleSplitActionSelection(action: CreateSubmitAction) {
    if (editorDisabled || finishInProgress.current) return
    if ((action === 'post' || action === 'schedule') && !ensureTitleBeforeRelease()) {
      return
    }
    handleActionSelection(action)
  }

  async function finishClassworkEditor(apply = false) {
    if (!apply && confirmIfConflicted()) return
    if (finishInProgress.current || releasing || (apply && (staleEditDraft || !ensureTitleBeforeRelease()))) return
    const session = editorSessionRef.current
    const targets = apply ? selectedShares : []
    finishInProgress.current = true
    setSaving(true)
    setError('')
    try {
      await flushPendingChanges()
      if (!ownsSession(session)) return
      let result = currentAssignmentRef.current
      if (apply && result && editRevisionRef.current) {
        let item: Assignment
        if (targets.length) {
          const savedValues = lastSavedValuesRef.current
          if (!activeShareSource || result.id !== activeShareSource.id || sourceRevisionRef.current !== activeShareSource.revision
            || !savedValues || shareContentKey(assignmentShareContent(savedValues)) !== shareContentKey(afterShareContent)) {
            sharing.resetSelections()
            throw new Error('The saved edits changed. Review the related sections again.')
          }
          item = await applySharedEdit(activeShareSource, classroomId, editRevisionRef.current, afterShareContent, savedValues.dueAt, targets)
        } else {
          const response = await fetchJSON<{ item: Assignment }>(`${authoringUrl}/${result.id}`, {
            init: {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({ revision: editRevisionRef.current }),
            },
            errorMessage: 'Unable to apply assignment changes',
          })
          item = response.item
        }
        if (!ownsSession(session)) {
          onSuccess(item, { closeModal: false })
          return
        }
        result = item
      }
      if (result) onSuccess(result)
      onClose()
    } catch (cause: unknown) {
      if (!ownsSession(session)) return
      if (!apply && confirmIfConflicted()) return
      if (targets.length && cause instanceof ApiError && cause.statusCode === 409) sharing.refresh()
      setError(cause instanceof Error ? cause.message : 'Unable to save assignment changes')
    } finally {
      if (ownsSession(session)) {
        finishInProgress.current = false
        setSaving(false)
      }
    }
  }

  async function discardSavedEdits() {
    const item = currentAssignmentRef.current
    const revision = editRevisionRef.current
    if (!item || !revision || finishInProgress.current) return
    const session = editorSessionRef.current
    finishInProgress.current = true
    setSaving(true)
    try {
      const { item: updated } = await fetchJSON<{ item: Assignment }>(`${authoringUrl}/${item.id}`, {
        init: {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ revision, discard: true }),
        },
        errorMessage: 'Unable to discard saved assignment edits',
      })
      if (!ownsSession(session)) return
      onSuccess(updated)
      onClose()
    } catch (cause: unknown) {
      if (ownsSession(session)) setError(cause instanceof Error ? cause.message : 'Unable to discard saved assignment edits')
    } finally {
      if (ownsSession(session)) {
        finishInProgress.current = false
        setSaving(false)
        setConfirmDiscardEdit(false)
      }
    }
  }

  async function handleClose() {
    if (creating || saving || releasing || discarding) return
    const session = editorSessionRef.current

    setPreviewOwner(null)

    if (saveTimeoutRef.current) {
      clearTimeout(saveTimeoutRef.current)
      saveTimeoutRef.current = null
    }
    if (throttledSaveTimeoutRef.current) {
      clearTimeout(throttledSaveTimeoutRef.current)
      throttledSaveTimeoutRef.current = null
    }

    const valuesToClose = pendingValuesRef.current ?? buildEditorValues()
    const initialCreateValues = initialCreateValuesRef.current
    if (
      isCreateMode
      && currentAssignment
      && initialCreateValues
      && areAssignmentEditorValuesEqual(valuesToClose, initialCreateValues)
    ) {
      setDiscarding(true)
      try {
        const response = await fetch(`/api/teacher/assignments/${currentAssignment.id}/discard-pristine`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ expected_updated_at: currentAssignment.updated_at }),
        })
        const data = await response.json().catch(() => ({}))
        if (!response.ok) {
          throw new Error(data.error || 'Failed to discard empty assignment')
        }
        if (data.discarded) {
          if (ownsSession(session)) onClose()
        } else {
          const preservedAssignment = data.assignment ?? currentAssignment
          if (ownsSession(session)) {
            onSuccess(preservedAssignment)
            onClose()
          } else {
            onSuccess(preservedAssignment, { closeModal: false })
          }
        }
      } catch (closeError: any) {
        if (ownsSession(session)) setError(closeError?.message || 'Failed to discard empty assignment')
      } finally {
        if (ownsSession(session)) setDiscarding(false)
      }
      return
    }

    // If there are unsaved changes, save before closing
    if (saveStatus === 'unsaved' || pendingValuesRef.current) {
      await saveChanges(valuesToClose, { closeAfter: true })
    } else {
      if (currentAssignment) {
        onSuccess(currentAssignment)
      }
      onClose()
    }
  }

  // Guard captured inputs against the committed body, not speculative renders.
  // Initiated save/release/discard continuations keep their existing ownership rules.
  const inputLifetime = bodyLifetime.key
  function activeInput<Args extends unknown[]>(callback: (...args: Args) => void) {
    return (...args: Args) => {
      const owner = committedInputOwnerRef.current
      if (!owner.isOpen || owner.classroomId !== classroomId || owner.assignment !== assignment
        || owner.lifetime !== inputLifetime) return
      callback(...args)
    }
  }

  // Modal title
  const modalTitle = creating
    ? 'Creating Draft...'
    : !currentAssignment
      ? 'New Assignment'
      : currentAssignment.is_draft
        ? 'Edit Draft'
        : isScheduled
          ? 'Edit Scheduled Assignment'
          : 'Edit Assignment'
  const relativeDueDate = getRelativeDueDate(dueAt, classDays)
  const scheduleContextLabel = relativeDueDate ? `Due ${relativeDueDate.text}` : null
  const scheduledAt = currentAssignment && getAssignmentScheduledReleaseAt(currentAssignment)
  const scheduleLabel = currentAssignment && getAssignmentOwnerScheduleLabel(currentAssignment)
  const scheduleContextTone = relativeDueDate
    ? relativeDueDate.isPast
      ? 'warning'
      : 'primary'
    : 'muted'
  const scheduleDueDateValidationMessage = getScheduleDueDateValidationMessage(scheduleIso, dueAt, isScheduleValid)
  const draftLayout = classworkAuthoring && isDraft && !isScheduled && !staleEditDraft
  const sharedLayout = Boolean(sharing.preview?.targets.length)
  // Choose the editor tree before input is enabled. Preview and refresh only change the footer.
  const compactLayout = draftLayout || Boolean(activeShareSource)
  const sourceSection = sharing.preview?.section
  const sourcePeriod = sourceSection?.match(/^P\d+(?=\s|$)/i)?.[0]
  const currentSection = sourcePeriod && !sharing.preview?.targets.some(({ section }) => section.startsWith(`${sourcePeriod} `) || section === sourcePeriod)
    ? sourcePeriod : sourceSection && sourceSection.length <= 14 ? sourceSection : 'this section'
  const applyLabel = !sharedLayout ? 'Apply changes'
    : selectedShares.length === 1 ? 'Apply to both'
      : selectedShares.length > 1 ? `Apply to ${selectedShares.length + 1} sections` : `Apply to ${currentSection}`
  const mobile = useIsBreakpoint('max', 640)
  const menuActive = isOpen && !showInstructionsPreview && !showCreateScheduleModal && !showPostNowConfirm && !showRevertToDraftConfirm
  const deleteItems = onRequestDelete ? [{
    id: 'delete', label: 'Delete assignment', icon: <Trash2 className="h-4 w-4" aria-hidden="true" />,
    destructive: true, onSelect: activeInput(onRequestDelete),
  }] : []

  return (
    <AssignmentInteractionContext.Provider value={{ active: isOpen, requirementsOwner: requirementsOwner.generation, publishInputOwner }}>
      <CreationModalShell
        isOpen={isOpen}
        exitMotion="opacity"
        onClose={() => {
          if (showInstructionsPreview) {
            setPreviewOwner(null)
            return
          }
          if (classworkAuthoring) {
            void finishClassworkEditor()
          } else if (initialEditorValuesRef.current && !areAssignmentEditorValuesEqual(buildEditorValues(), initialEditorValuesRef.current)) {
            setCloseConfirmOpen(true)
          } else {
            void handleClose()
          }
        }}
        title={modalTitle}
        titleId="assignment-modal-title"
        closeLabel="Close assignment modal"
        closeDisabled={creating || saving || releasing || discarding || loadingEditDraft}
        maxWidth={compactLayout ? '!max-w-4xl' : '!max-w-6xl'}
        panelClassName="!p-0"
        tall
        contentClassName="!overflow-hidden !p-0"
      >
        <AssignmentEditorBody
          key={bodyLifetime.key}
          sourceClassroomId={classroomId}
          classroomName={classroomName}
          sourceArtifactId={assignment?.id}
          draftRequirementCount={compactLayout ? submissionRequirements.length : undefined}
          requirements={submissionRequirements}
          onRequirementsChange={activeInput(handleSubmissionRequirementsChange)}
          requirementsDisabled={editorDisabled}
          fillHeight
          desktopSplit={!compactLayout}
          beforeFooter={activeShareSource && sharedLayout ? (
            <AssignmentSharingRows key={requirementsOwner.generation} source={activeShareSource}
              after={afterShareContent} rows={sharing.rows} disabled={editorDisabled}
              onOpenReview={cancelTitleFocus} onSelect={activeInput(sharing.select)}
              focusFallback={() => titleInputRef.current} />
          ) : undefined}
          title={title}
          instructionsMarkdown={instructionsMarkdown}
          instructionsMode={instructionsMode}
          dueAt={dueAt}
          classDays={classDays}
          onTitleChange={activeInput(handleTitleChange)}
          onInstructionsMarkdownChange={activeInput(handleInstructionsMarkdownChange)}
          onInstructionsConversionWarningChange={activeInput(setMarkdownWarning)}
          onDueAtChange={activeInput(handleDueAtChange)}
          settingsAction={assignment && onRequestDelete && compactLayout ? (
            <TeacherWorkSurfaceIconMenuButton
              key={requirementsOwner.generation}
              ariaLabel="More assignment actions" icon={<Ellipsis className="h-4 w-4" aria-hidden="true" />}
              className="h-11 w-11" disabled={editorDisabled || discarding}
              interactionActive={menuActive} menuAlign="end" items={deleteItems}
            />
          ) : assignment && onRequestDelete ? (
            <TeacherWorkSurfaceMenuButton
              label={<><Settings className="h-4 w-4" aria-hidden="true" /> Settings</>}
              variant="secondary" className="w-full" menuAriaLabel="Assignment settings" menuPlacement="up" menuAlign="end"
              disabled={editorDisabled || discarding}
              interactionActive={menuActive}
              items={deleteItems}
            />
          ) : undefined}
          onPreviewInstructions={activeInput(() => {
            cancelTitleFocus()
            setPreviewOwner(requirementsOwner)
          })}
          saveStatusContent={(
            <div className="flex flex-wrap items-center justify-end gap-1">
              {sharedLayout && !loadingEditDraft && saveStatus === 'saved' ? (
                <span role="status" className="flex items-center gap-1.5 text-xs text-text-muted">
                  <CloudCheck className="size-4" aria-hidden="true" />
                  <span className="sr-only sm:not-sr-only">{editRevision ? 'Draft saved' : 'Saved'}</span>
                </span>
              ) : <SaveStatus presentation={compactLayout && !mobile ? 'text' : 'indicator'}
                status={loadingEditDraft ? 'saving' : editDraftUnavailable ? 'error' : saveStatus}
                className={!draftLayout && saveStatus === 'saved' ? 'text-text-muted' : undefined} />}
              {editDraftUnavailable ? <Button variant="secondary" size="sm" onClick={() => setRetryEditDraft((value) => value + 1)}>Retry</Button> : null}
              {classworkAuthoring && !editDraftUnavailable && !conflict.current && error && saveStatus === 'unsaved' ? (
                <Button variant="secondary" size="sm" onClick={() => { setError(''); flushAutosave() }}>Retry</Button>
              ) : null}
            </div>
          )}
          disabled={editorDisabled}
          error={scheduleConflict ? `${error} Close and reopen the assignment to check its current release status.` : error}
          titleInputRef={titleInputRef}
          onBlur={activeInput(flushAutosave)}
          markdownWarning={markdownWarning}
          statusContent={scheduleLabel || scheduledAt ? (
            <span className="text-xs font-medium text-warning">
              {scheduleLabel === 'Scheduled' ? null : scheduleLabel}
              {scheduleLabel === 'Release pending' && scheduledAt ? ' · ' : null}
              {scheduledAt ? formatReleaseDate(scheduledAt) : null}
            </span>
          ) : undefined}
          topRowActions={
            draftLayout ? (
              <AssignmentPublishMenu
                key={requirementsOwner.generation}
                disabled={editorDisabled || !currentAssignment}
                active={menuActive}
                onSelect={activeInput((action: 'post' | 'schedule') => { void handleTriggerPrimaryAction(action) })}
              />
            ) : staleEditDraft ? (
              <Button variant="secondary" className="w-full" disabled={saving} onClick={() => setConfirmDiscardEdit(true)}>
                Discard saved edits
              </Button>
            ) : classworkAuthoring && currentAssignment && !isDraft && (!isScheduled || editRevision || saveStatus !== 'saved') ? (
              <Button className={sharedLayout ? 'min-h-11 shrink-0' : 'w-full'} size={sharedLayout ? 'sm' : 'md'}
                onClick={activeInput(() => { void finishClassworkEditor(true) })}
                disabled={editorDisabled || (!editRevision && saveStatus === 'saved')}>
                {applyLabel}
              </Button>
            ) : currentAssignment && !isLive ? (
              <div className="flex w-full items-end">
                <AssignmentActionButton
                  key={requirementsOwner.generation}
                  exitMotion="opacity"
                  interactionActive={!showInstructionsPreview && !showCreateScheduleModal && !showPostNowConfirm && !showRevertToDraftConfirm}
                  label={primaryLabel}
                  onPrimaryClick={() => {
                    void handleTriggerPrimaryAction()
                  }}
                  variant="primary"
                  size="md"
                  disabled={editorDisabled || !currentAssignment}
                  className="w-full shadow-sm"
                  toggleAriaLabel="Choose assignment action"
                  menuPlacement="up"
                  primaryButtonProps={{
                    className: 'flex-1 justify-center font-semibold',
                  }}
                  options={splitOptions.map((option) => ({
                    ...option,
                    onSelect: () => handleSplitActionSelection(option.id as CreateSubmitAction),
                  }))}
                />
              </div>
            ) : null
          }
        />
      </CreationModalShell>

      <AssignmentPreview
        open={isOpen && showInstructionsPreview}
        onClose={() => setPreviewOwner(null)}
        title={title}
        instructions={instructionsMarkdown}
        dueAt={dueAt}
        requirements={submissionRequirements}
        showDetails={classworkAuthoring}
        subtitle={isLive ? title.trim() || undefined : undefined}
      />

      <DialogPanel
        isOpen={isOpen && showCreateScheduleModal}
        onClose={() => {
          if (releasing) return
          setShowCreateScheduleModal(false)
        }}
        maxWidth="max-w-sm"
        className="p-4"
        ariaLabelledBy="assignment-create-schedule-title"
      >
        <h3 id="assignment-create-schedule-title" className="text-sm font-semibold text-text-default mb-2">
          Schedule Release
        </h3>
        <ScheduleDateTimePicker
          date={scheduleDate}
          time={scheduleTime}
          minDate={getTodayInSchedulingTimezone()}
          isFutureValid={isScheduleValid}
          validationMessage={scheduleDueDateValidationMessage}
          onDateChange={setScheduleDate}
          onTimeChange={setScheduleTime}
          onCancel={
            isScheduled
              ? () => {
                  void clearScheduledRelease()
                }
              : undefined
          }
          onConfirm={() => {
            if (!ensureTitleBeforeRelease()) return
            void scheduleAssignmentRelease({ closeAfter: isScheduled })
          }}
          confirmLabel={releasing ? 'Scheduling...' : isScheduled ? 'Save schedule' : 'Schedule'}
          cancelLabel="Cancel schedule"
          cancelVariant="danger"
          dateLabel="Date"
          timeLabel="Time"
          showHeader={false}
          showTimezoneLabel={false}
          contextLabel={scheduleContextLabel}
          contextTone={scheduleContextTone}
          className="border-0 bg-transparent p-0 shadow-none"
        />
      </DialogPanel>

      <ConfirmDialog
        isOpen={isOpen && confirmDiscardEdit}
        title="Discard saved edits?"
        description="This removes the private draft."
        confirmLabel="Discard saved edits"
        confirmVariant="danger"
        isConfirmDisabled={saving}
        isCancelDisabled={saving}
        onCancel={() => setConfirmDiscardEdit(false)}
        onConfirm={discardSavedEdits}
      />

      <ClassworkConflictDialog open={isOpen && confirming} onCancel={() => setConfirming(false)}
        onDiscard={() => { setConfirming(false); onClose() }} />
      <ConfirmDialog
        isOpen={isOpen && closeConfirmOpen}
        title="Close assignment?"
        description="Your changes will be saved before closing."
        confirmLabel="Save and close"
        cancelLabel="Keep editing"
        onCancel={() => setCloseConfirmOpen(false)}
        onConfirm={() => { setCloseConfirmOpen(false); void handleClose() }}
      />

      <ConfirmDialog
        isOpen={isOpen && showPostNowConfirm}
        title={draftLayout ? 'Publish assignment to students?' : 'Post assignment to students?'}
        description="Students will be able to access this assignment immediately. Once live, it cannot be reverted to draft."
        confirmLabel={draftLayout ? (releasing ? 'Publishing...' : 'Publish') : (releasing ? 'Posting...' : 'Post')}
        cancelLabel="Cancel"
        isConfirmDisabled={releasing}
        isCancelDisabled={releasing}
        onCancel={() => setShowPostNowConfirm(false)}
        onConfirm={() => {
          if (!ensureTitleBeforeRelease()) return
          void postAssignmentNow()
        }}
      />

      <ConfirmDialog
        isOpen={isOpen && showRevertToDraftConfirm}
        title="Revert to draft?"
        description="Students will no longer be able to see this assignment until you post or schedule it again."
        confirmLabel={releasing ? 'Reverting...' : 'Revert'}
        cancelLabel="Cancel"
        isConfirmDisabled={releasing}
        isCancelDisabled={releasing}
        onCancel={() => setShowRevertToDraftConfirm(false)}
        onConfirm={revertAssignmentToDraft}
      />
    </AssignmentInteractionContext.Provider>
  )
}
