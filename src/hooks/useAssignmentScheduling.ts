'use client'

import { useCallback, useEffect, useRef, useState } from 'react'
import {
  combineScheduleDateTimeToIso,
  DEFAULT_SCHEDULE_TIME,
  getDefaultScheduleDateInSchedulingTimezone,
  isScheduleIsoInFuture,
  parseScheduleIsoToParts,
} from '@/lib/scheduling'
import { getAssignmentScheduledReleaseAt, isAssignmentLive } from '@/lib/assignments'
import type { Assignment } from '@/types'

export type CreateSubmitAction = 'post' | 'schedule' | 'draft'

interface SplitOption {
  id: string
  label: string
  onSelect: () => void
  disabled?: boolean
}

interface UseAssignmentSchedulingOptions {
  /** External editor lifetime; internal assignment updates retain this session. */
  editorSessionRef?: React.RefObject<number>
  currentAssignment: Assignment | null
  isCreateMode: boolean
  closeOnScheduleChange?: boolean
  creating: boolean
  saving: boolean
  /** Flush any pending autosave before performing a release operation. */
  flushPendingChanges: () => Promise<void>
  /** Update the component's currentAssignment state after a release operation. */
  onAssignmentChange: (assignment: Assignment) => void
  onSuccess: (assignment: Assignment, options?: { closeModal?: boolean }) => void
  onClose: () => void
  onError: (msg: string) => void
}

export interface UseAssignmentSchedulingReturn {
  scheduleDate: string
  setScheduleDate: React.Dispatch<React.SetStateAction<string>>
  scheduleTime: string
  setScheduleTime: React.Dispatch<React.SetStateAction<string>>
  primaryAction: CreateSubmitAction
  setPrimaryAction: React.Dispatch<React.SetStateAction<CreateSubmitAction>>
  showPostNowConfirm: boolean
  setShowPostNowConfirm: React.Dispatch<React.SetStateAction<boolean>>
  showRevertToDraftConfirm: boolean
  setShowRevertToDraftConfirm: React.Dispatch<React.SetStateAction<boolean>>
  showCreateScheduleModal: boolean
  setShowCreateScheduleModal: React.Dispatch<React.SetStateAction<boolean>>
  releasing: boolean
  scheduleConflict: boolean
  /** Derived status flags */
  isDraft: boolean
  isScheduled: boolean
  isLive: boolean
  scheduleIso: string
  isScheduleValid: boolean
  effectivePrimaryAction: CreateSubmitAction
  primaryLabel: string
  splitOptions: SplitOption[]
  /** Reset all scheduling state when the modal opens for a new/existing assignment. */
  resetForAssignment: (assignment?: Assignment | null) => void
  formatReleaseDate: (iso: string) => string
  postAssignmentNow: (options?: { closeAfter?: boolean }) => Promise<void>
  scheduleAssignmentRelease: (options?: { closeAfter?: boolean }) => Promise<void>
  revertAssignmentToDraft: () => Promise<void>
  clearScheduledRelease: () => Promise<void>
  syncScheduleInputsFromAssignment: () => void
  openScheduleModalWithSave: () => Promise<void>
  handleActionSelection: (action: CreateSubmitAction) => void
  triggerPrimaryAction: (action?: CreateSubmitAction) => Promise<void>
}

/**
 * Manages the release/scheduling lifecycle for assignments in AssignmentModal.
 *
 * Extracted from AssignmentModal to isolate the "post / schedule / revert to draft"
 * concern from the autosave concern.
 *
 * @example
 * ```tsx
 * const scheduling = useAssignmentScheduling({
 *   currentAssignment,
 *   isCreateMode,
 *   creating,
 *   saving,
 *   flushPendingChanges,
 *   onAssignmentChange: setCurrentAssignment,
 *   onSuccess,
 *   onClose,
 *   onError: setError,
 * })
 * ```
 */
export function useAssignmentScheduling({
  editorSessionRef,
  currentAssignment,
  isCreateMode,
  closeOnScheduleChange = false,
  creating,
  saving,
  flushPendingChanges,
  onAssignmentChange,
  onSuccess,
  onClose,
  onError,
}: UseAssignmentSchedulingOptions): UseAssignmentSchedulingReturn {
  const schedulingSessionRef = useRef(0)
  useEffect(() => () => { schedulingSessionRef.current += 1 }, [])
  const ownsSession = useCallback((session: number, editorSession: number | null | undefined) => (
    schedulingSessionRef.current === session && editorSessionRef?.current === editorSession
  ), [editorSessionRef])
  const [scheduleDate, setScheduleDate] = useState(getDefaultScheduleDateInSchedulingTimezone)
  const [scheduleTime, setScheduleTime] = useState(DEFAULT_SCHEDULE_TIME)
  const [primaryAction, setPrimaryAction] = useState<CreateSubmitAction>('post')
  const [showPostNowConfirm, setShowPostNowConfirm] = useState(false)
  const [showRevertToDraftConfirm, setShowRevertToDraftConfirm] = useState(false)
  const [showCreateScheduleModal, setShowCreateScheduleModal] = useState(false)
  const [releasing, setReleasing] = useState(false)
  const [scheduleConflict, setScheduleConflict] = useState(false)

  const refreshAfterScheduleConflict = useCallback(async (
    assignmentId: string,
    session: number,
    editorSession: number | null | undefined,
  ) => {
    if (!ownsSession(session, editorSession)) return
    if (closeOnScheduleChange) {
      // The failed release did not authorize another edit against this baseline.
      // Keep the failure visible until the teacher closes and reloads the item.
      setShowCreateScheduleModal(false)
      setScheduleConflict(true)
    }
    const refreshed = await fetch(`/api/teacher/assignments/${assignmentId}`, { cache: 'no-store' })
      .then(async (response) => response.ok ? await response.json() as { assignment?: Assignment } : null)
      .catch(() => null)
    const assignment = refreshed?.assignment
    if (assignment?.id !== assignmentId || !ownsSession(session, editorSession)) return
    onAssignmentChange(assignment)
    setShowCreateScheduleModal(false)
    if (!closeOnScheduleChange && !isCreateMode) onSuccess(assignment, { closeModal: false })
  }, [closeOnScheduleChange, isCreateMode, onAssignmentChange, onSuccess, ownsSession])

  // Derived status flags
  const isDraft = !currentAssignment || currentAssignment.is_draft
  const isScheduled = !!currentAssignment && !!getAssignmentScheduledReleaseAt(currentAssignment)
  const isLive = !!currentAssignment && isAssignmentLive(currentAssignment)
  const scheduleIso = scheduleDate ? combineScheduleDateTimeToIso(scheduleDate, scheduleTime) : ''
  const isScheduleValid = scheduleIso ? isScheduleIsoInFuture(scheduleIso) : false
  const effectivePrimaryAction: CreateSubmitAction = isScheduled ? 'schedule' : primaryAction
  const primaryLabel =
    effectivePrimaryAction === 'post'
      ? releasing
        ? 'Posting...'
        : 'Post'
      : effectivePrimaryAction === 'schedule'
        ? releasing
          ? 'Scheduling...'
          : 'Schedule'
        : saving
          ? 'Saving...'
          : 'Draft'
  const splitOptions: SplitOption[] = isScheduled || isLive
    ? []
    : [
        { id: 'post', label: 'Post', onSelect: () => handleActionSelection('post') },
        { id: 'schedule', label: 'Schedule', onSelect: () => handleActionSelection('schedule') },
        { id: 'draft', label: 'Draft', onSelect: () => handleActionSelection('draft'), disabled: isLive },
      ].filter((option) => option.id !== effectivePrimaryAction)

  /** Reset scheduling UI to initial state when the modal opens. */
  const resetForAssignment = useCallback((assignment?: Assignment | null) => {
    schedulingSessionRef.current += 1
    setScheduleConflict(false)
    setShowPostNowConfirm(false)
    setShowRevertToDraftConfirm(false)
    setShowCreateScheduleModal(false)
    setReleasing(false)

    const scheduledAt = assignment && getAssignmentScheduledReleaseAt(assignment)
    if (scheduledAt) {
      const scheduled = parseScheduleIsoToParts(scheduledAt)
      setScheduleDate(scheduled.date)
      setScheduleTime(scheduled.time)
      setPrimaryAction('schedule')
    } else {
      setScheduleDate(getDefaultScheduleDateInSchedulingTimezone())
      setScheduleTime(DEFAULT_SCHEDULE_TIME)
      setPrimaryAction('post')
    }
  }, [])

  function formatReleaseDate(iso: string): string {
    return new Date(iso)
      .toLocaleString('en-US', {
        timeZone: 'America/Toronto',
        weekday: 'short',
        month: 'short',
        day: 'numeric',
        hour: 'numeric',
        minute: '2-digit',
      })
      .replace(/^([A-Za-z]{3}),\s/, '$1 ')
  }

  function syncScheduleInputsFromAssignment() {
    const scheduledAt = currentAssignment && getAssignmentScheduledReleaseAt(currentAssignment)
    if (scheduledAt) {
      const parsed = parseScheduleIsoToParts(scheduledAt)
      setScheduleDate(parsed.date)
      setScheduleTime(parsed.time)
    } else {
      setScheduleDate(getDefaultScheduleDateInSchedulingTimezone())
      setScheduleTime(DEFAULT_SCHEDULE_TIME)
    }
  }

  const postAssignmentNow = useCallback(
    async (options?: { closeAfter?: boolean }) => {
      if (releasing) return
      const assignmentToRelease = currentAssignment
      if (!assignmentToRelease) return
      if (isAssignmentLive(assignmentToRelease)) return

      const session = schedulingSessionRef.current
      const editorSession = editorSessionRef?.current

      onError('')
      setReleasing(true)
      try {
        await flushPendingChanges()

        const intentId = assignmentToRelease.release_schedule?.id
        const response = assignmentToRelease.is_draft
          ? await fetch(`/api/teacher/assignments/${assignmentToRelease.id}/release`, intentId ? {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({ expected_intent_id: intentId }),
            } : { method: 'POST' })
          : await fetch(`/api/teacher/assignments/${assignmentToRelease.id}`, {
              method: 'PATCH',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({ released_at: null }),
            })
        const data = await response.json()
        if (response.status === 409) await refreshAfterScheduleConflict(assignmentToRelease.id, session, editorSession)
        if (!response.ok) throw new Error(data.error || 'Failed to post assignment')

        const updated = data.assignment as Assignment
        if (!ownsSession(session, editorSession)) {
          if (!isCreateMode || (options?.closeAfter ?? true)) onSuccess(updated, { closeModal: false })
          return
        }
        onAssignmentChange(updated)
        if (!isCreateMode || (options?.closeAfter ?? true)) onSuccess(updated)
        if (options?.closeAfter ?? true) onClose()
      } catch (err: unknown) {
        if (ownsSession(session, editorSession)) onError(err instanceof Error ? err.message : 'Failed to post assignment')
      } finally {
        if (ownsSession(session, editorSession)) {
          setReleasing(false)
          setShowPostNowConfirm(false)
        }
      }
    },
    [currentAssignment, editorSessionRef, flushPendingChanges, isCreateMode, onAssignmentChange, onClose, onError, onSuccess, ownsSession, refreshAfterScheduleConflict, releasing]
  )

  const scheduleAssignmentRelease = useCallback(
    async (options?: { closeAfter?: boolean }) => {
      if (releasing) return
      const assignmentToSchedule = currentAssignment
      if (!assignmentToSchedule || !scheduleDate) return
      if (isAssignmentLive(assignmentToSchedule)) return

      const session = schedulingSessionRef.current
      const editorSession = editorSessionRef?.current

      const releaseIso = combineScheduleDateTimeToIso(scheduleDate, scheduleTime)
      if (!isScheduleIsoInFuture(releaseIso)) {
        onError('Release time must be in the future')
        return
      }

      onError('')
      setReleasing(true)
      try {
        await flushPendingChanges()

        const response = assignmentToSchedule.is_draft
          ? await fetch(`/api/teacher/assignments/${assignmentToSchedule.id}/release`, {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({ release_at: releaseIso, expected_intent_id: assignmentToSchedule.release_schedule?.id }),
            })
          : await fetch(`/api/teacher/assignments/${assignmentToSchedule.id}`, {
              method: 'PATCH',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({ released_at: releaseIso }),
            })
        const data = await response.json()
        if (response.status === 409) await refreshAfterScheduleConflict(assignmentToSchedule.id, session, editorSession)
        if (!response.ok) throw new Error(data.error || 'Failed to schedule assignment')

        const updated = data.assignment as Assignment
        if (!ownsSession(session, editorSession)) {
          if (!isCreateMode) onSuccess(updated, { closeModal: false })
          return
        }
        onAssignmentChange(updated)
        if (!isCreateMode || closeOnScheduleChange) onSuccess(updated)
        setShowCreateScheduleModal(false)
        setPrimaryAction('schedule')
        if (closeOnScheduleChange || options?.closeAfter) onClose()
      } catch (err: unknown) {
        if (ownsSession(session, editorSession)) onError(err instanceof Error ? err.message : 'Failed to schedule assignment')
      } finally {
        if (ownsSession(session, editorSession)) setReleasing(false)
      }
    },
    [
      currentAssignment,
      editorSessionRef,
      flushPendingChanges,
      isCreateMode,
      closeOnScheduleChange,
      onAssignmentChange,
      onClose,
      onError,
      onSuccess,
      ownsSession,
      refreshAfterScheduleConflict,
      releasing,
      scheduleDate,
      scheduleTime,
    ]
  )

  const revertAssignmentToDraft = useCallback(async () => {
    if (releasing) return
    const assignmentToUpdate = currentAssignment
    if (!assignmentToUpdate || assignmentToUpdate.is_draft) return
    if (isAssignmentLive(assignmentToUpdate)) return

    const session = schedulingSessionRef.current
    const editorSession = editorSessionRef?.current

    onError('')
    setReleasing(true)
    try {
      await flushPendingChanges()
      const response = await fetch(`/api/teacher/assignments/${assignmentToUpdate.id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ is_draft: true, released_at: null }),
      })
      const data = await response.json()
      if (!response.ok) throw new Error(data.error || 'Failed to revert assignment to draft')

      const updated = data.assignment as Assignment
      if (!ownsSession(session, editorSession)) {
        onSuccess(updated, { closeModal: false })
        return
      }
      onAssignmentChange(updated)
      onSuccess(updated)
      setPrimaryAction('post')
      setShowRevertToDraftConfirm(false)
    } catch (err: unknown) {
      if (ownsSession(session, editorSession)) onError(err instanceof Error ? err.message : 'Failed to revert assignment to draft')
    } finally {
      if (ownsSession(session, editorSession)) setReleasing(false)
    }
  }, [currentAssignment, editorSessionRef, flushPendingChanges, onAssignmentChange, onError, onSuccess, ownsSession, releasing])

  const clearScheduledRelease = useCallback(async () => {
    if (releasing) return
    const assignmentToUpdate = currentAssignment
    if (!assignmentToUpdate || !isScheduled) return

    const session = schedulingSessionRef.current
    const editorSession = editorSessionRef?.current

    onError('')
    setReleasing(true)
    try {
      await flushPendingChanges()
      const intentId = assignmentToUpdate.release_schedule?.id
      const assignmentPath = `/api/teacher/assignments/${assignmentToUpdate.id}`
      const response = await fetch(intentId ? `${assignmentPath}/release` : assignmentPath, {
        method: intentId ? 'DELETE' : 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(intentId ? { expected_intent_id: intentId } : { is_draft: true, released_at: null }),
      })
      const data = await response.json()
      if (response.status === 409) await refreshAfterScheduleConflict(assignmentToUpdate.id, session, editorSession)
      if (!response.ok) throw new Error(data.error || 'Failed to clear scheduled release')

      const updated = data.assignment as Assignment
      if (!ownsSession(session, editorSession)) {
        if (!isCreateMode) onSuccess(updated, { closeModal: false })
        return
      }
      onAssignmentChange(updated)
      if (closeOnScheduleChange) {
        setShowCreateScheduleModal(false)
        onSuccess(updated)
        onClose()
        return
      }
      if (!isCreateMode) onSuccess(updated, { closeModal: false })
      // Keep modal open after clearing so the user can immediately re-schedule.
      // Unlike revertAssignmentToDraft, primaryAction stays 'schedule' so the user
      // can pick a new time without an extra click.
      setPrimaryAction('schedule')
      setShowCreateScheduleModal(false)
    } catch (err: unknown) {
      if (ownsSession(session, editorSession)) onError(err instanceof Error ? err.message : 'Failed to clear scheduled release')
    } finally {
      if (ownsSession(session, editorSession)) setReleasing(false)
    }
  }, [closeOnScheduleChange, currentAssignment, editorSessionRef, flushPendingChanges, isCreateMode, isScheduled, onAssignmentChange, onClose, onError, onSuccess, ownsSession, refreshAfterScheduleConflict, releasing])

  const openScheduleModalWithSave = useCallback(async () => {
    if (!currentAssignment || saving || releasing || creating) return
    if (isAssignmentLive(currentAssignment)) return
    const session = schedulingSessionRef.current
    const editorSession = editorSessionRef?.current
    try {
      await flushPendingChanges()
      if (!ownsSession(session, editorSession)) return
      syncScheduleInputsFromAssignment()
      setShowCreateScheduleModal(true)
    } catch (err: unknown) {
      if (ownsSession(session, editorSession)) onError(err instanceof Error ? err.message : 'Failed to save changes')
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [currentAssignment, creating, editorSessionRef, flushPendingChanges, onError, ownsSession, releasing, saving])

  function handleActionSelection(action: CreateSubmitAction) {
    setPrimaryAction(action)
    if (action === 'schedule') {
      void openScheduleModalWithSave()
    }
  }

  const triggerPrimaryAction = useCallback(
    async (action: CreateSubmitAction = primaryAction) => {
      if (!currentAssignment || creating || saving || releasing) return
      if (isAssignmentLive(currentAssignment)) return

      if (action === 'post') {
        setShowPostNowConfirm(true)
        return
      }

      if (action === 'schedule') {
        await openScheduleModalWithSave()
        return
      }

      // 'draft' action
      if (!currentAssignment.is_draft) {
        setShowRevertToDraftConfirm(true)
        return
      }

      // Already a draft — handled by the component (saveDraftAndClose)
    },
    [creating, currentAssignment, openScheduleModalWithSave, primaryAction, releasing, saving]
  )

  return {
    scheduleDate,
    setScheduleDate,
    scheduleTime,
    setScheduleTime,
    primaryAction,
    setPrimaryAction,
    showPostNowConfirm,
    setShowPostNowConfirm,
    showRevertToDraftConfirm,
    setShowRevertToDraftConfirm,
    showCreateScheduleModal,
    setShowCreateScheduleModal,
    releasing,
    scheduleConflict,
    isDraft,
    isScheduled,
    isLive,
    scheduleIso,
    isScheduleValid,
    effectivePrimaryAction,
    primaryLabel,
    splitOptions,
    resetForAssignment,
    formatReleaseDate,
    postAssignmentNow,
    scheduleAssignmentRelease,
    revertAssignmentToDraft,
    clearScheduledRelease,
    syncScheduleInputsFromAssignment,
    openScheduleModalWithSave,
    handleActionSelection,
    triggerPrimaryAction,
  }
}
