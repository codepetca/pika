'use client'

import { AssessmentTitle } from '@/components/gradebook/AssessmentTitle'
import { useState, useEffect, useLayoutEffect, useRef, useCallback, useImperativeHandle, forwardRef, useMemo } from 'react'
import { useRouter } from 'next/navigation'
import { Button, SaveStatus, Tooltip } from '@/ui'
import { Card, ConfirmDialog, PageState } from '@/ui'
import { History } from 'lucide-react'
import { StudentAssignmentSection } from '@/components/StudentAssignmentSection'
import { Spinner } from '@/components/Spinner'
import { RichTextEditor, RichTextViewer } from '@/components/editor'
import { LimitedMarkdown } from '@/components/LimitedMarkdown'
import { ACTIONBAR_BUTTON_CLASSNAME, PageActionBar, PageContent, PageLayout } from '@/components/PageLayout'
import {
  formatAssignmentTiming,
  formatDueDate,
  calculateStudentAssignmentStatus,
  canUnsubmitAssignmentDoc,
  getAssignmentStatusLabel,
  getAssignmentStatusBadgeClass,
  hasAssignmentSubmissionContent,
} from '@/lib/assignments'
import {
  buildAssignmentHistoryPreview,
  type AssignmentHistoryChange,
} from '@/lib/assignment-doc-history'
import { isValidTiptapContent } from '@/lib/tiptap-content'
import { areJsonDocumentsEqual } from '@/lib/json-patch'
import { areSubmittedAssignmentContentsEqual } from '@/lib/assignment-doc-content'
import { fetchJSONWithCache } from '@/lib/request-cache'
import { ApiError } from '@/lib/api-error'
import { notifyImmediatePalDelivery } from '@/lib/pal-browser-events'
import { formatRelativeDateTimeInToronto } from '@/lib/timezone'
import {
  safeLocalGetJson,
  safeLocalRemove,
  safeLocalSetJson,
  safeSessionGetJson,
  safeSessionRemove,
  safeSessionSetJson,
} from '@/lib/client-storage'
import { formatInTimeZone } from 'date-fns-tz'
import { HistoryList } from '@/components/HistoryList'
import { useStudentNotifications } from '@/components/StudentNotificationsProvider'
import {
  StudentAssignmentSubmissionChecklist,
  type StudentAssignmentSubmissionChecklistHandle,
} from '@/components/StudentAssignmentSubmissionChecklist'
import {
  formatMissingAttachmentConfirmation,
  getSubmissionRequirementCompletion,
  isSubmissionArtifactPresent,
} from '@/lib/assignment-submission-requirements'
import type {
  Assignment,
  AssignmentDoc,
  AssignmentDocHistoryEntry,
  AssignmentFeedbackEntry,
  AssignmentSubmissionArtifact,
  AssignmentSubmissionRequirement,
  TiptapContent,
  UserGitHubIdentity,
} from '@/types'

export interface StudentAssignmentEditorHandle {
  submit: () => Promise<void>
  unsubmit: () => Promise<void>
  isSubmitted: boolean
  canSubmit: boolean
  canUnsubmit: boolean
  submitting: boolean
}

interface Props {
  classroomId: string
  assignmentId: string
  gradebookCode?: string
  variant?: 'standalone' | 'embedded'
  onExit?: () => void
  onStateChange?: (state: { hasOutstanding: boolean; isSubmitted: boolean; canSubmit: boolean; canUnsubmit: boolean; submitting: boolean }) => void
}

type AssignmentDocResponse = {
  assignment: Assignment
  doc: AssignmentDoc | null
  feedback_entries?: AssignmentFeedbackEntry[]
  submission_requirements?: AssignmentSubmissionRequirement[]
  submission_artifacts?: AssignmentSubmissionArtifact[]
  github_identity?: UserGitHubIdentity | null
  wasFirstView?: boolean
  student_id?: string
  pal_delivery?: string
}

type AssignmentDocHistoryResponse = {
  history?: AssignmentDocHistoryEntry[]
}

type SaveAttempt = {
  content: TiptapContent
  sessionId: string
  sequence: number
  metricSessionId: string
  expectedUpdatedAt: string
  trigger: 'autosave' | 'blur'
  pasteWordCount: number
  keystrokeCount: number
}

type AssignmentRecoveryDraft = {
  draft_id?: string
  generation?: number
  content?: TiptapContent
  base_revision?: string | null
  save_session_id?: string
  paste_word_count?: number
  keystroke_count?: number
  pending_save?: SaveAttempt
  saved_at?: string
}

const RECOVERY_DRAFT_MAX_AGE_MS = 30 * 24 * 60 * 60 * 1000
const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i
const MAX_PASTE_WORD_COUNT = 32_767
const MAX_KEYSTROKE_COUNT = 2_147_483_647

function compareRecoveryDrafts(a: AssignmentRecoveryDraft, b: AssignmentRecoveryDraft): number {
  const aTime = a.saved_at ? Date.parse(a.saved_at) : Number.NEGATIVE_INFINITY
  const bTime = b.saved_at ? Date.parse(b.saved_at) : Number.NEGATIVE_INFINITY
  const aGeneration = Number.isFinite(a.generation) ? a.generation! : aTime * 1_000
  const bGeneration = Number.isFinite(b.generation) ? b.generation! : bTime * 1_000
  if (aGeneration !== bGeneration) return aGeneration - bGeneration
  if (aTime !== bTime) return aTime - bTime
  return (a.draft_id ?? '').localeCompare(b.draft_id ?? '')
}

function isExpiredRecoveryDraft(draft: AssignmentRecoveryDraft): boolean {
  if (!draft.saved_at) return true
  const savedAt = Date.parse(draft.saved_at)
  return !Number.isFinite(savedAt) || Date.now() - savedAt > RECOVERY_DRAFT_MAX_AGE_MS
}

function saveAttemptBody(attempt: SaveAttempt) {
  return {
    content: attempt.content,
    trigger: attempt.trigger,
    paste_word_count: attempt.pasteWordCount,
    keystroke_count: attempt.keystrokeCount,
    save_session_id: attempt.sessionId,
    save_sequence: attempt.sequence,
    metric_session_id: attempt.metricSessionId,
    expected_updated_at: attempt.expectedUpdatedAt,
  }
}

function isSaveAttempt(value: unknown): value is SaveAttempt {
  if (!value || typeof value !== 'object') return false
  const attempt = value as Partial<SaveAttempt>
  return isValidTiptapContent(attempt.content)
    && typeof attempt.sessionId === 'string' && UUID_PATTERN.test(attempt.sessionId)
    && Number.isInteger(attempt.sequence) && (attempt.sequence ?? 0) > 0
    && typeof attempt.metricSessionId === 'string' && UUID_PATTERN.test(attempt.metricSessionId)
    && typeof attempt.expectedUpdatedAt === 'string' && Number.isFinite(Date.parse(attempt.expectedUpdatedAt))
    && (attempt.trigger === 'autosave' || attempt.trigger === 'blur')
    && Number.isInteger(attempt.pasteWordCount)
    && (attempt.pasteWordCount ?? -1) >= 0
    && (attempt.pasteWordCount ?? Number.POSITIVE_INFINITY) <= MAX_PASTE_WORD_COUNT
    && Number.isInteger(attempt.keystrokeCount)
    && (attempt.keystrokeCount ?? -1) >= 0
    && (attempt.keystrokeCount ?? Number.POSITIVE_INFINITY) <= MAX_KEYSTROKE_COUNT
}

function isAmbiguousSaveStatus(status: number): boolean {
  return status >= 500 || status === 408 || status === 425 || status === 429
}

async function fetchJsonWithTimeout<T = any>(
  input: RequestInfo | URL,
  init: RequestInit,
  timeoutMs: number,
  timeoutMessage: string,
): Promise<{ response: Response; payload: T }> {
  const controller = new AbortController()
  let timeoutId: ReturnType<typeof setTimeout> | null = null
  const timeout = new Promise<never>((_, reject) => {
    timeoutId = setTimeout(() => {
      controller.abort()
      reject(new Error(timeoutMessage))
    }, timeoutMs)
  })

  try {
    return await Promise.race([
      (async () => {
        const response = await fetch(input, { ...init, signal: controller.signal })
        const payload = await response.json() as T
        return { response, payload }
      })(),
      timeout,
    ])
  } finally {
    if (timeoutId) clearTimeout(timeoutId)
  }
}

export const StudentAssignmentEditor = forwardRef<StudentAssignmentEditorHandle, Props>(function StudentAssignmentEditor({
  classroomId,
  assignmentId,
  gradebookCode,
  variant = 'standalone',
  onExit,
  onStateChange,
}, ref) {
  const router = useRouter()
  const decrementUnviewedCount = useStudentNotifications()?.decrementUnviewedCount
  // Badge updates must never restart document loading or cancel a pending autosave.
  const decrementUnviewedRef = useRef(decrementUnviewedCount)
  useLayoutEffect(() => {
    decrementUnviewedRef.current = decrementUnviewedCount
  }, [decrementUnviewedCount])
  const isEmbedded = variant === 'embedded'

  const AUTOSAVE_DEBOUNCE_MS = 5000
  const AUTOSAVE_MIN_INTERVAL_MS = 15000
  const SAVE_REQUEST_TIMEOUT_MS = 15000
  const KEEPALIVE_BODY_LIMIT_BYTES = 60 * 1024

  const [assignment, setAssignment] = useState<Assignment | null>(null)
  const [doc, setDoc] = useState<AssignmentDoc | null>(null)
  const isSubmittedRef = useRef(false)
  isSubmittedRef.current = Boolean(doc?.is_submitted)
  const [feedbackEntries, setFeedbackEntries] = useState<AssignmentFeedbackEntry[]>([])
  const [submissionRequirements, setSubmissionRequirements] = useState<AssignmentSubmissionRequirement[]>([])
  const [submissionArtifacts, setSubmissionArtifacts] = useState<AssignmentSubmissionArtifact[]>([])
  const [githubIdentity, setGithubIdentity] = useState<UserGitHubIdentity | null>(null)
  const [content, setContent] = useState<TiptapContent>({ type: 'doc', content: [] })
  const [preservedRecoveryContent, setPreservedRecoveryContent] = useState<TiptapContent | null>(null)
  const preservedRecoveryContentRef = useRef<TiptapContent | null>(null)
  const [loading, setLoading] = useState(true)
  const [initialReadFailure, setInitialReadFailure] = useState<'retryable' | 'unavailable' | null>(null)
  const assignmentWorkRef = useRef<HTMLElement | null>(null)
  const initialReadRequestRef = useRef(0)
  const initialReadPendingRef = useRef(false)
  const initialReadOwnerRef = useRef(assignmentId)
  initialReadOwnerRef.current = assignmentId
  const [error, setError] = useState('')
  const [saveError, setSaveError] = useState('')
  const [historyEntries, setHistoryEntries] = useState<AssignmentDocHistoryEntry[]>([])
  const [historyLoading, setHistoryLoading] = useState(false)
  const [historyError, setHistoryError] = useState('')
  const [previewEntry, setPreviewEntry] = useState<AssignmentDocHistoryEntry | null>(null)
  const [previewContent, setPreviewContent] = useState<TiptapContent | null>(null)
  const [previewChange, setPreviewChange] = useState<AssignmentHistoryChange | null>(null)
  const [lockedEntryId, setLockedEntryId] = useState<string | null>(null)
  const [isHistoryOpen, setIsHistoryOpen] = useState(!isEmbedded)
  const [showRestoreModal, setShowRestoreModal] = useState(false)
  const [restoringId, setRestoringId] = useState<string | null>(null)
  const [missingAttachmentConfirmation, setMissingAttachmentConfirmation] = useState<{
    description: string
    requirementIds: string[]
  } | null>(null)

  // Save state
  const [saveStatus, setSaveStatus] = useState<'saved' | 'saving' | 'unsaved'>('saved')
  const [submitting, setSubmitting] = useState(false)
  const [hasPendingImageUpload, setHasPendingImageUpload] = useState(false)
  const hasPendingImageUploadRef = useRef(false)
  const saveTimeoutRef = useRef<NodeJS.Timeout | null>(null)
  const lastSavedContentRef = useRef<TiptapContent | null>(null)
  const lastSavedRevisionRef = useRef<string | null>(null)
  const throttledSaveTimeoutRef = useRef<NodeJS.Timeout | null>(null)
  const lastSaveAttemptAtRef = useRef(0)
  const pendingContentRef = useRef<TiptapContent | null>(null)
  const inFlightSaveRef = useRef<SaveAttempt | null>(null)
  const uncertainSaveRef = useRef<SaveAttempt | null>(null)
  const activeSaveControllerRef = useRef<AbortController | null>(null)
  // This identity must stay mount-local because sessionStorage can be cloned into another tab.
  const saveSessionIdRef = useRef(globalThis.crypto.randomUUID())
  const metricSessionIdRef = useRef(globalThis.crypto.randomUUID())
  const claimedRecoveryDraftRef = useRef<AssignmentRecoveryDraft | null>(null)
  const recoveryGenerationRef = useRef(0)
  const saveSequenceRef = useRef(0)
  const shouldReplayRecoveredSaveRef = useRef(false)
  const pageHiddenRef = useRef(false)
  const studentIdRef = useRef<string | null>(null)
  const draftBeforePreviewRef = useRef<TiptapContent | null>(null)
  const saveQueueRef = useRef<Promise<void>>(Promise.resolve())
  const isMountedRef = useRef(true)
  const submissionChecklistRef = useRef<StudentAssignmentSubmissionChecklistHandle | null>(null)

  const updatePreservedRecoveryContent = useCallback((nextContent: TiptapContent | null) => {
    preservedRecoveryContentRef.current = nextContent
    setPreservedRecoveryContent(nextContent)
  }, [])

  // Input tracking for authenticity
  const pasteWordCountRef = useRef(0)
  const keystrokeCountRef = useRef(0)

  const getDraftStorageKey = useCallback(() => {
    const studentId = studentIdRef.current
    return studentId ? `assignment-draft:${studentId}:${assignmentId}` : null
  }, [assignmentId])

  const nextSaveSequence = useCallback(() => {
    saveSequenceRef.current += 1
    return saveSequenceRef.current
  }, [])

  const readRecoveryDraft = useCallback(() => {
    const key = getDraftStorageKey()
    if (!key) return null

    let sessionDraft = safeSessionGetJson<AssignmentRecoveryDraft>(key)
    let durableDraft = safeLocalGetJson<AssignmentRecoveryDraft>(key)
    if (sessionDraft && isExpiredRecoveryDraft(sessionDraft)) {
      safeSessionRemove(key)
      sessionDraft = null
    }
    if (durableDraft && isExpiredRecoveryDraft(durableDraft)) {
      safeLocalRemove(key)
      durableDraft = null
    }

    const selected = sessionDraft && durableDraft
      ? (compareRecoveryDrafts(sessionDraft, durableDraft) >= 0 ? sessionDraft : durableDraft)
      : sessionDraft ?? durableDraft
    if (selected) {
      const selectedTime = selected.saved_at ? Date.parse(selected.saved_at) : 0
      recoveryGenerationRef.current = Math.max(
        recoveryGenerationRef.current,
        selected.generation ?? selectedTime * 1_000,
      )
    }
    claimedRecoveryDraftRef.current = selected
    return selected
  }, [getDraftStorageKey])

  const persistLocalDraft = useCallback((draft: TiptapContent, pendingSave?: SaveAttempt) => {
    const key = getDraftStorageKey()
    if (!key) return null
    const existingSession = safeSessionGetJson<AssignmentRecoveryDraft>(key)
    const existingDurable = safeLocalGetJson<AssignmentRecoveryDraft>(key)
    const monotonicNow = Math.floor(
      ((globalThis.performance?.timeOrigin ?? Date.now()) + (globalThis.performance?.now?.() ?? 0)) * 1_000
    )
    const nextGeneration = Math.max(
      monotonicNow,
      recoveryGenerationRef.current + 1,
      (existingSession?.generation ?? 0) + 1,
      (existingDurable?.generation ?? 0) + 1,
    )
    recoveryGenerationRef.current = nextGeneration
    const recoveryDraft: AssignmentRecoveryDraft = {
      draft_id: globalThis.crypto.randomUUID(),
      generation: nextGeneration,
      content: draft,
      base_revision: lastSavedRevisionRef.current,
      save_session_id: saveSessionIdRef.current,
      paste_word_count: pasteWordCountRef.current,
      keystroke_count: keystrokeCountRef.current,
      ...(pendingSave ? { pending_save: pendingSave } : {}),
      saved_at: new Date().toISOString(),
    }
    claimedRecoveryDraftRef.current = recoveryDraft
    const sessionSaved = existingSession && compareRecoveryDrafts(existingSession, recoveryDraft) > 0
      ? true
      : safeSessionSetJson(key, recoveryDraft)
    const durableSaved = existingDurable && compareRecoveryDrafts(existingDurable, recoveryDraft) > 0
      ? true
      : safeLocalSetJson(key, recoveryDraft)
    if (!sessionSaved && !durableSaved && isMountedRef.current) {
      setSaveError('This browser could not store a local recovery copy. Keep this tab open until saving succeeds.')
    }
    return recoveryDraft
  }, [getDraftStorageKey])

  const clearLocalDraft = useCallback((completedDraft?: AssignmentRecoveryDraft | null) => {
    const key = getDraftStorageKey()
    const claimedDraft = completedDraft ?? claimedRecoveryDraftRef.current
    if (key && claimedDraft) {
      const sessionDraft = safeSessionGetJson<AssignmentRecoveryDraft>(key)
      const durableDraft = safeLocalGetJson<AssignmentRecoveryDraft>(key)
      if (sessionDraft && compareRecoveryDrafts(sessionDraft, claimedDraft) <= 0) {
        safeSessionRemove(key)
      }
      if (durableDraft && compareRecoveryDrafts(durableDraft, claimedDraft) <= 0) {
        safeLocalRemove(key)
      }
    }
    if (
      !completedDraft
      || claimedRecoveryDraftRef.current?.draft_id === completedDraft.draft_id
    ) {
      claimedRecoveryDraftRef.current = null
    }
  }, [getDraftStorageKey])

  const loadAssignment = useCallback(async () => {
    const request = ++initialReadRequestRef.current
    initialReadPendingRef.current = true
    const ownsRequest = () => request === initialReadRequestRef.current
      && initialReadOwnerRef.current === assignmentId
    setLoading(true)
    setInitialReadFailure(null)
    setAssignment(null)
    setError('')
    setSaveError('')
    try {
      const data = await fetchJSONWithCache<AssignmentDocResponse>(
        `assignment-doc:${assignmentId}`,
        async () => {
          const response = await fetch(`/api/assignment-docs/${assignmentId}`)
          if (!response.ok) {
            // Preserve status even when an error response has no valid JSON body.
            throw new ApiError(response.status, 'Failed to load assignment')
          }

          return response.json()
        },
        0,
      )

      if (!ownsRequest()) return
      setAssignment(data.assignment)
      notifyImmediatePalDelivery(data.pal_delivery, classroomId)
      setDoc(data.doc)
      setFeedbackEntries(data.feedback_entries || [])
      setSubmissionRequirements(data.submission_requirements || [])
      setSubmissionArtifacts(data.submission_artifacts || [])
      setGithubIdentity(data.github_identity || null)
      studentIdRef.current = data.doc?.student_id ?? data.student_id ?? null
      const serverContent = data.doc?.content || { type: 'doc', content: [] }
      lastSavedRevisionRef.current = data.doc?.updated_at ?? null
      lastSavedContentRef.current = serverContent
      const localDraft = readRecoveryDraft()
      const recoveredContent = localDraft?.content
      pasteWordCountRef.current = Math.max(0, localDraft?.paste_word_count ?? 0)
      keystrokeCountRef.current = Math.max(0, localDraft?.keystroke_count ?? 0)
      const recoveredPendingSave = isSaveAttempt(localDraft?.pending_save)
        ? localDraft.pending_save
        : null
      uncertainSaveRef.current = recoveredPendingSave
      shouldReplayRecoveredSaveRef.current = false
      if (!data.doc?.is_submitted && recoveredContent && !areJsonDocumentsEqual(recoveredContent, serverContent)) {
        updatePreservedRecoveryContent(null)
        setContent(recoveredContent)
        pendingContentRef.current = recoveredContent
        setSaveStatus('unsaved')
        if (localDraft.base_revision !== lastSavedRevisionRef.current) {
          setSaveError('A local draft was recovered after the saved version changed. Review it before continuing.')
        }
      } else if (data.doc?.is_submitted && recoveredContent && !areJsonDocumentsEqual(recoveredContent, serverContent)) {
        updatePreservedRecoveryContent(recoveredContent)
        setContent(serverContent)
        pendingContentRef.current = serverContent
        setSaveStatus('saved')
        setSaveError(
          canUnsubmitAssignmentDoc(data.doc)
            ? 'A newer local draft is preserved in this browser. Unsubmit to restore and review it.'
            : 'A newer local draft is preserved below for review. This returned submission cannot be unsubmitted.'
        )
      } else {
        updatePreservedRecoveryContent(null)
        setContent(serverContent)
        pendingContentRef.current = serverContent
        if (!data.doc?.is_submitted && recoveredPendingSave) {
          shouldReplayRecoveredSaveRef.current = true
          setSaveStatus('unsaved')
          setSaveError('Confirming the last save from this browser...')
        } else {
          clearLocalDraft(localDraft)
        }
      }

      // Decrement notification count only if this was the first view (server confirmed)
      if (data.wasFirstView) {
        decrementUnviewedRef.current?.()
      }
    } catch (err: unknown) {
      if (!ownsRequest()) return
      const retryable = err instanceof TypeError
        || (err instanceof ApiError && err.statusCode >= 500)
      if (!(err instanceof ApiError) && !(err instanceof TypeError)) {
        console.error('Error loading assignment:', err)
      }
      setInitialReadFailure(retryable ? 'retryable' : 'unavailable')
      setError('Failed to load assignment')
    } finally {
      if (ownsRequest()) {
        initialReadPendingRef.current = false
        setLoading(false)
      }
    }
  }, [assignmentId, classroomId, clearLocalDraft, readRecoveryDraft, updatePreservedRecoveryContent])

  const retryInitialRead = () => {
    if (assignment || initialReadFailure !== 'retryable' || initialReadPendingRef.current) return
    assignmentWorkRef.current?.focus({ preventScroll: true })
    void loadAssignment()
  }

  const assignmentWorkProps = {
    ref: assignmentWorkRef,
    role: 'region',
    'aria-label': 'Assignment work',
    'aria-busy': loading || undefined,
    tabIndex: -1,
    className: 'min-w-0 min-h-0 h-full flex flex-col outline-none focus-visible:ring-foundation focus-visible:ring-focus focus-visible:ring-offset-foundation focus-visible:ring-offset-surface',
  } as const

  const applyUnsubmittedDoc = useCallback((nextDoc: AssignmentDoc) => {
    const serverContent = nextDoc.content || { type: 'doc', content: [] }
    setDoc(nextDoc)
    updatePreservedRecoveryContent(null)
    lastSavedContentRef.current = serverContent
    lastSavedRevisionRef.current = nextDoc.updated_at ?? null

    const recoveryDraft = readRecoveryDraft()
    if (recoveryDraft?.content && !areJsonDocumentsEqual(recoveryDraft.content, serverContent)) {
      setContent(recoveryDraft.content)
      pendingContentRef.current = recoveryDraft.content
      setSaveStatus('unsaved')
      setSaveError('Your preserved local draft was restored after unsubmit. Review it before saving.')
      return
    }

    setContent(serverContent)
    pendingContentRef.current = serverContent
    setSaveStatus('saved')
    setSaveError('')
    clearLocalDraft()
  }, [clearLocalDraft, readRecoveryDraft, updatePreservedRecoveryContent])

  const applySubmittedDoc = useCallback((
    nextDoc: AssignmentDoc,
    latestLocalContent: TiptapContent,
    source: 'current-tab' | 'other-tab',
  ) => {
    const serverContent = nextDoc.content || { type: 'doc', content: [] }
    const localContentToPreserve = preservedRecoveryContentRef.current ?? latestLocalContent
    const hasNewerLocalContent = !areSubmittedAssignmentContentsEqual(localContentToPreserve, serverContent, {
      origin: window.location.origin,
      publicStorageOrigin: process.env.NEXT_PUBLIC_SUPABASE_URL,
    })

    if (saveTimeoutRef.current) {
      clearTimeout(saveTimeoutRef.current)
      saveTimeoutRef.current = null
    }
    if (throttledSaveTimeoutRef.current) {
      clearTimeout(throttledSaveTimeoutRef.current)
      throttledSaveTimeoutRef.current = null
    }

    setDoc(nextDoc)
    setContent(serverContent)
    pendingContentRef.current = serverContent
    lastSavedContentRef.current = serverContent
    lastSavedRevisionRef.current = nextDoc.updated_at ?? lastSavedRevisionRef.current
    setSaveStatus('saved')

    if (!hasNewerLocalContent) {
      setSaveError('')
      updatePreservedRecoveryContent(null)
      clearLocalDraft()
      return
    }

    persistLocalDraft(localContentToPreserve)
    updatePreservedRecoveryContent(localContentToPreserve)
    setSaveError(
      source === 'other-tab'
        ? (
            canUnsubmitAssignmentDoc(nextDoc)
              ? 'Another tab submitted different work. Your local draft is preserved; unsubmit to review it.'
              : 'Another tab submitted different work. Your local draft is preserved below for review.'
          )
        : (
            canUnsubmitAssignmentDoc(nextDoc)
              ? 'Your assignment was submitted, but newer local edits arrived before submission completed. They are preserved; unsubmit to review them.'
              : 'Your assignment was submitted, but newer local edits arrived before submission completed. They are preserved below for review.'
          )
    )
  }, [clearLocalDraft, persistLocalDraft, updatePreservedRecoveryContent])

  const loadHistory = useCallback(async () => {
    setHistoryLoading(true)
    setHistoryError('')
    try {
      const data = await fetchJSONWithCache<AssignmentDocHistoryResponse>(
        `assignment-doc-history:${assignmentId}`,
        async () => {
          const response = await fetch(`/api/assignment-docs/${assignmentId}/history`)
          const data = await response.json()
          if (!response.ok) {
            throw new Error(data.error || 'Failed to load history')
          }
          return data
        },
        0,
      )
      setHistoryEntries(data.history || [])
    } catch (err: any) {
      setHistoryError(err.message || 'Failed to load history')
    } finally {
      setHistoryLoading(false)
    }
  }, [assignmentId])

  const refreshAfterRevisionConflict = useCallback(async (
    localDraft: TiptapContent,
    options?: { definitiveConflict?: boolean },
  ) => {
    try {
      const data = await fetchJSONWithCache<AssignmentDocResponse>(
        `assignment-doc:${assignmentId}`,
        async () => {
          const { response, payload } = await fetchJsonWithTimeout<AssignmentDocResponse>(
            `/api/assignment-docs/${assignmentId}`,
            {},
            SAVE_REQUEST_TIMEOUT_MS,
            'Reloading the saved assignment timed out.',
          )
          if (!response.ok) {
            throw new Error((payload as any).error || 'Failed to reload assignment')
          }
          return payload
        },
        0,
      )
      if (!data.doc) return false

      const serverContent = data.doc.content || { type: 'doc', content: [] }
      const draftToPreserve = preservedRecoveryContentRef.current
        ?? pendingContentRef.current
        ?? localDraft
      setDoc(data.doc)
      lastSavedContentRef.current = serverContent
      lastSavedRevisionRef.current = data.doc.updated_at ?? null
      const draftMatchesServer = areJsonDocumentsEqual(draftToPreserve, serverContent)
      const claimedDraft = claimedRecoveryDraftRef.current
      if (
        options?.definitiveConflict
        && draftMatchesServer
        && claimedDraft
        && claimedDraft.content
        && areJsonDocumentsEqual(claimedDraft.content, serverContent)
      ) {
        if (
          lastSavedRevisionRef.current
          && (pasteWordCountRef.current > 0 || keystrokeCountRef.current > 0)
        ) {
          const replacementAttempt: SaveAttempt = {
            content: draftToPreserve,
            sessionId: saveSessionIdRef.current,
            sequence: nextSaveSequence(),
            metricSessionId: claimedDraft.pending_save?.metricSessionId ?? metricSessionIdRef.current,
            expectedUpdatedAt: lastSavedRevisionRef.current,
            trigger: claimedDraft.pending_save?.trigger ?? 'autosave',
            pasteWordCount: pasteWordCountRef.current,
            keystrokeCount: keystrokeCountRef.current,
          }
          uncertainSaveRef.current = replacementAttempt
          persistLocalDraft(draftToPreserve, replacementAttempt)
        } else {
          clearLocalDraft(claimedDraft)
        }
      }
      if (data.doc.is_submitted) {
        if (!draftMatchesServer) {
          persistLocalDraft(draftToPreserve, uncertainSaveRef.current ?? undefined)
          updatePreservedRecoveryContent(draftToPreserve)
        }
        setContent(serverContent)
        pendingContentRef.current = serverContent
        setSaveStatus('saved')
        setSaveError(
          canUnsubmitAssignmentDoc(data.doc)
            ? 'This assignment was submitted in another tab. Unsubmit it before editing again.'
            : 'This assignment was submitted and returned while this tab had newer work. The preserved draft is available below for review.'
        )
        await loadHistory()
        return true
      }
      updatePreservedRecoveryContent(null)
      setContent(draftToPreserve)
      pendingContentRef.current = draftToPreserve
      if (!draftMatchesServer) {
        persistLocalDraft(draftToPreserve, uncertainSaveRef.current ?? undefined)
      }
      setSaveStatus(
        draftMatchesServer
          ? 'saved'
          : 'unsaved'
      )
      await loadHistory()
      return true
    } catch (refreshError) {
      console.error('Error refreshing assignment after revision conflict:', refreshError)
      return false
    }
  }, [
    SAVE_REQUEST_TIMEOUT_MS,
    assignmentId,
    clearLocalDraft,
    loadHistory,
    nextSaveSequence,
    persistLocalDraft,
    updatePreservedRecoveryContent,
  ])

  useEffect(() => {
    loadAssignment()
    loadHistory()
    return () => {
      initialReadRequestRef.current += 1
      if (saveTimeoutRef.current) {
        clearTimeout(saveTimeoutRef.current)
      }
      if (throttledSaveTimeoutRef.current) {
        clearTimeout(throttledSaveTimeoutRef.current)
      }
    }
  }, [loadAssignment, loadHistory])

  // Autosave with debouncing
  const saveContent = useCallback((
    newContent: TiptapContent,
    options?: { trigger?: 'autosave' | 'blur' }
  ) => {
    const savePromise = saveQueueRef.current.then(async () => {
      if (pageHiddenRef.current) return
      const hasPendingMetrics = pasteWordCountRef.current > 0 || keystrokeCountRef.current > 0
      if (
        lastSavedContentRef.current
        && areJsonDocumentsEqual(newContent, lastSavedContentRef.current)
        && !hasPendingMetrics
      ) {
        if (isMountedRef.current) {
          const pendingContent = pendingContentRef.current
          const hasNewerPendingContent = Boolean(
            pendingContent && !areJsonDocumentsEqual(pendingContent, newContent)
          )
          setSaveStatus(hasNewerPendingContent ? 'unsaved' : 'saved')
          if (!hasNewerPendingContent) setSaveError('')
        }
        return
      }

      if (isMountedRef.current) {
        setSaveStatus('saving')
        setSaveError('')
      }
      lastSaveAttemptAtRef.current = Date.now()
      const pasteWordCount = pasteWordCountRef.current
      const keystrokeCount = keystrokeCountRef.current
      const uncertainSave = uncertainSaveRef.current
      const isExactUncertainRetry = Boolean(
        uncertainSave
        && areJsonDocumentsEqual(uncertainSave.content, newContent)
        && uncertainSave.pasteWordCount === pasteWordCount
        && uncertainSave.keystrokeCount === keystrokeCount
      )
      const expectedUpdatedAt = lastSavedRevisionRef.current
      if (!expectedUpdatedAt) {
        throw new Error('The saved draft revision is unavailable. Reload this assignment before retrying.')
      }
      const saveAttempt: SaveAttempt = isExactUncertainRetry
        ? uncertainSave!
        : {
            content: newContent,
            sessionId: saveSessionIdRef.current,
            sequence: nextSaveSequence(),
            metricSessionId: uncertainSave?.metricSessionId ?? metricSessionIdRef.current,
            expectedUpdatedAt,
            trigger: options?.trigger ?? 'autosave',
            pasteWordCount,
            keystrokeCount,
          }
      const controller = new AbortController()
      let didTimeOut = false
      let hasDefinitiveResponse = false
      const timeoutId = setTimeout(() => {
        didTimeOut = true
        controller.abort()
      }, SAVE_REQUEST_TIMEOUT_MS)
      activeSaveControllerRef.current = controller
      inFlightSaveRef.current = saveAttempt
      const attemptRecoveryDraft = persistLocalDraft(newContent, saveAttempt)
      let reconciledAfterConflict = false

      try {
        const response = await fetch(`/api/assignment-docs/${assignmentId}`, {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(saveAttemptBody(saveAttempt)),
          signal: controller.signal,
        })

        hasDefinitiveResponse = response.ok || !isAmbiguousSaveStatus(response.status)
        const data = await response.json()

        if (!response.ok) {
          if (data.error_code === 'assignment_doc_save_replayed' && isExactUncertainRetry) {
            pasteWordCountRef.current = Math.max(
              0,
              pasteWordCountRef.current - saveAttempt.pasteWordCount
            )
            keystrokeCountRef.current = Math.max(
              0,
              keystrokeCountRef.current - saveAttempt.keystrokeCount
            )
            if (
              uncertainSaveRef.current?.sessionId === saveAttempt.sessionId
              && uncertainSaveRef.current.sequence === saveAttempt.sequence
            ) {
              uncertainSaveRef.current = null
            }
            metricSessionIdRef.current = globalThis.crypto.randomUUID()
            const refreshed = await refreshAfterRevisionConflict(newContent, { definitiveConflict: true })
            if (!refreshed) {
              throw new Error('The saved version could not be reloaded. Reload this assignment before retrying.')
            }
            reconciledAfterConflict = true
            if (
              !lastSavedContentRef.current
              || !areJsonDocumentsEqual(newContent, lastSavedContentRef.current)
            ) {
              throw new Error('A newer saved version exists. Review your preserved draft before retrying.')
            }
            clearLocalDraft(attemptRecoveryDraft)
            return
          }
          if (
            hasDefinitiveResponse
            && isExactUncertainRetry
            && uncertainSaveRef.current?.sessionId === saveAttempt.sessionId
            && uncertainSaveRef.current.sequence === saveAttempt.sequence
          ) {
            uncertainSaveRef.current = null
          }
          if (response.status === 409 || response.status === 403) {
            const refreshed = await refreshAfterRevisionConflict(newContent, { definitiveConflict: true })
            if (!refreshed) {
              throw new Error('The saved version could not be reloaded. Reload this assignment before retrying.')
            }
            reconciledAfterConflict = true
            if (response.status === 403) {
              throw new Error('This assignment was submitted in another tab. Your local draft is preserved for review.')
            }
          }
          throw new Error(data.error || 'Failed to save')
        }
        hasDefinitiveResponse = true

        const historyEntry = data.historyEntry as AssignmentDocHistoryEntry | null | undefined

        if (isMountedRef.current) {
          setDoc(data.doc)
          if (historyEntry) {
            setHistoryEntries(prev => {
              const existingIndex = prev.findIndex(entry => entry.id === historyEntry.id)
              const next = existingIndex === -1 ? [historyEntry, ...prev] : [...prev]

              if (existingIndex !== -1) {
                next[existingIndex] = historyEntry
              }

              return next.sort((a, b) => b.created_at.localeCompare(a.created_at))
            })
            setPreviewEntry(prev => (prev?.id === historyEntry.id ? historyEntry : prev))
          }
          const pendingContent = pendingContentRef.current
          setSaveStatus(
            pendingContent && !areJsonDocumentsEqual(pendingContent, newContent)
              ? 'unsaved'
              : 'saved'
          )
        }
        lastSavedContentRef.current = newContent
        lastSavedRevisionRef.current = data.doc?.updated_at ?? lastSavedRevisionRef.current
        if (
          uncertainSaveRef.current?.sessionId === uncertainSave?.sessionId
          && uncertainSaveRef.current?.sequence === uncertainSave?.sequence
        ) {
          uncertainSaveRef.current = null
        }
        pasteWordCountRef.current = Math.max(0, pasteWordCountRef.current - saveAttempt.pasteWordCount)
        keystrokeCountRef.current = Math.max(0, keystrokeCountRef.current - saveAttempt.keystrokeCount)
        metricSessionIdRef.current = globalThis.crypto.randomUUID()
        if (pendingContentRef.current && areJsonDocumentsEqual(pendingContentRef.current, newContent)) {
          clearLocalDraft(attemptRecoveryDraft)
        }
      } catch (err: any) {
        if (!hasDefinitiveResponse) {
          const currentUncertain = uncertainSaveRef.current
          if (
            !currentUncertain
            || currentUncertain.sessionId !== saveAttempt.sessionId
            || currentUncertain.sequence <= saveAttempt.sequence
          ) {
            uncertainSaveRef.current = saveAttempt
            persistLocalDraft(newContent, saveAttempt)
          }
        } else if (!reconciledAfterConflict && !isSubmittedRef.current) {
          persistLocalDraft(
            pendingContentRef.current ?? newContent,
            uncertainSaveRef.current ?? undefined,
          )
        }
        const saveError = didTimeOut
          ? new Error('Save timed out. Check your connection and try again.')
          : err
        console.error('Error saving:', saveError)
        if (isMountedRef.current) {
          setSaveStatus('unsaved')
          setSaveError(saveError.message || 'Failed to save')
        }
        throw saveError
      } finally {
        clearTimeout(timeoutId)
        if (activeSaveControllerRef.current === controller) {
          activeSaveControllerRef.current = null
        }
        if (
          inFlightSaveRef.current?.sessionId === saveAttempt.sessionId
          && inFlightSaveRef.current.sequence === saveAttempt.sequence
        ) {
          inFlightSaveRef.current = null
        }
      }
    })

    saveQueueRef.current = savePromise.catch(() => undefined)
    return savePromise
  }, [
    SAVE_REQUEST_TIMEOUT_MS,
    assignmentId,
    clearLocalDraft,
    nextSaveSequence,
    persistLocalDraft,
    refreshAfterRevisionConflict,
  ])

  useEffect(() => {
    if (
      loading
      || doc?.is_submitted
      || !shouldReplayRecoveredSaveRef.current
      || !uncertainSaveRef.current
    ) {
      return
    }

    shouldReplayRecoveredSaveRef.current = false
    const recoveredAttempt = uncertainSaveRef.current
    void saveContent(recoveredAttempt.content, { trigger: recoveredAttempt.trigger }).catch(() => undefined)
  }, [doc?.is_submitted, loading, saveContent])

  useEffect(() => {
    isMountedRef.current = true
    return () => {
      isMountedRef.current = false
      if (saveTimeoutRef.current) clearTimeout(saveTimeoutRef.current)
      if (throttledSaveTimeoutRef.current) clearTimeout(throttledSaveTimeoutRef.current)
      activeSaveControllerRef.current?.abort()

      const latest = pendingContentRef.current
      if (
        latest
        && !isSubmittedRef.current
        && (
          !lastSavedContentRef.current
          || !areJsonDocumentsEqual(latest, lastSavedContentRef.current)
          || pasteWordCountRef.current > 0
          || keystrokeCountRef.current > 0
        )
      ) {
        void saveContent(latest, { trigger: 'blur' }).catch(() => undefined)
      }
    }
  }, [saveContent])

  useEffect(() => {
    const handlePageHide = () => {
      pageHiddenRef.current = true
      const latest = pendingContentRef.current
      const inFlightSave = inFlightSaveRef.current
      const saveToSupersede = inFlightSave ?? uncertainSaveRef.current
      if (
        !latest
        || isSubmittedRef.current
        || (
          lastSavedContentRef.current
          && areJsonDocumentsEqual(latest, lastSavedContentRef.current)
          && (!inFlightSave || areJsonDocumentsEqual(inFlightSave.content, latest))
          && pasteWordCountRef.current === 0
          && keystrokeCountRef.current === 0
        )
      ) {
        return
      }

      const saveSequence = nextSaveSequence()
      const pagehidePasteWordCount = pasteWordCountRef.current
      const pagehideKeystrokeCount = keystrokeCountRef.current
      const expectedUpdatedAt = lastSavedRevisionRef.current
      if (!expectedUpdatedAt) {
        persistLocalDraft(latest, saveToSupersede ?? undefined)
        return
      }
      const pagehideAttempt: SaveAttempt = {
        content: latest,
        sessionId: saveSessionIdRef.current,
        sequence: saveSequence,
        metricSessionId: saveToSupersede?.metricSessionId ?? metricSessionIdRef.current,
        expectedUpdatedAt,
        trigger: 'blur',
        pasteWordCount: pagehidePasteWordCount,
        keystrokeCount: pagehideKeystrokeCount,
      }
      const body = JSON.stringify(saveAttemptBody(pagehideAttempt))
      activeSaveControllerRef.current?.abort()
      if (new TextEncoder().encode(body).byteLength > KEEPALIVE_BODY_LIMIT_BYTES) {
        persistLocalDraft(latest, saveToSupersede ?? undefined)
        return
      }

      uncertainSaveRef.current = pagehideAttempt
      const attemptRecoveryDraft = persistLocalDraft(latest, pagehideAttempt)
      void fetch(`/api/assignment-docs/${assignmentId}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        keepalive: true,
        body,
      }).then(async (response) => {
        if (!response.ok) return
        const data = await response.json()
        const responseRevision = data.doc?.updated_at
        if (typeof responseRevision !== 'string') return
        if (
          uncertainSaveRef.current?.sessionId !== pagehideAttempt.sessionId
          || uncertainSaveRef.current.sequence !== saveSequence
        ) {
          return
        }

        pasteWordCountRef.current = Math.max(
          0,
          pasteWordCountRef.current - pagehidePasteWordCount
        )
        keystrokeCountRef.current = Math.max(
          0,
          keystrokeCountRef.current - pagehideKeystrokeCount
        )
        metricSessionIdRef.current = globalThis.crypto.randomUUID()
        uncertainSaveRef.current = null
        if (
          !lastSavedRevisionRef.current
          || responseRevision >= lastSavedRevisionRef.current
        ) {
          lastSavedRevisionRef.current = responseRevision
          lastSavedContentRef.current = latest
        }
        if (
          pendingContentRef.current
          && areJsonDocumentsEqual(pendingContentRef.current, latest)
        ) {
          clearLocalDraft(attemptRecoveryDraft)
        }
      }).catch(() => undefined)
    }

    const handlePageShow = () => {
      pageHiddenRef.current = false
      const latest = pendingContentRef.current
      if (latest && !isSubmittedRef.current) {
        void refreshAfterRevisionConflict(latest).then((refreshed) => {
          if (!refreshed && isMountedRef.current) {
            setSaveError('The latest saved version could not be loaded. Reload this assignment before retrying.')
          }
        })
      }
    }

    window.addEventListener('pagehide', handlePageHide)
    window.addEventListener('pageshow', handlePageShow)
    return () => {
      window.removeEventListener('pagehide', handlePageHide)
      window.removeEventListener('pageshow', handlePageShow)
    }
  }, [
    KEEPALIVE_BODY_LIMIT_BYTES,
    assignmentId,
    clearLocalDraft,
    nextSaveSequence,
    persistLocalDraft,
    refreshAfterRevisionConflict,
  ])

  const scheduleSave = useCallback((
    newContent: TiptapContent,
    options?: { force?: boolean; trigger?: 'autosave' | 'blur' }
  ) => {
    pendingContentRef.current = newContent

    if (throttledSaveTimeoutRef.current) {
      clearTimeout(throttledSaveTimeoutRef.current)
      throttledSaveTimeoutRef.current = null
    }

    const now = Date.now()
    const msSinceLastAttempt = now - lastSaveAttemptAtRef.current

    if (options?.force || msSinceLastAttempt >= AUTOSAVE_MIN_INTERVAL_MS) {
      void saveContent(newContent, { trigger: options?.trigger }).catch(() => undefined)
      return
    }

    const waitMs = AUTOSAVE_MIN_INTERVAL_MS - msSinceLastAttempt
    throttledSaveTimeoutRef.current = setTimeout(() => {
      throttledSaveTimeoutRef.current = null
      const latest = pendingContentRef.current
      if (latest) {
        void saveContent(latest, { trigger: options?.trigger }).catch(() => undefined)
      }
    }, waitMs)
  }, [AUTOSAVE_MIN_INTERVAL_MS, saveContent])

  function handleContentChange(newContent: TiptapContent) {
    if (previewEntry) return
    setContent(newContent)
    setSaveStatus('unsaved')
    pendingContentRef.current = newContent
    persistLocalDraft(newContent, uncertainSaveRef.current ?? undefined)

    // Debounce save
    if (saveTimeoutRef.current) {
      clearTimeout(saveTimeoutRef.current)
    }

    saveTimeoutRef.current = setTimeout(() => {
      scheduleSave(newContent, { trigger: 'autosave' })
    }, AUTOSAVE_DEBOUNCE_MS)
  }

  function flushAutosave() {
    const latest = pendingContentRef.current ?? content
    if (
      !lastSavedContentRef.current
      || !areJsonDocumentsEqual(latest, lastSavedContentRef.current)
      || pasteWordCountRef.current > 0
      || keystrokeCountRef.current > 0
    ) {
      scheduleSave(latest, { force: true, trigger: 'blur' })
    }
  }

  const handleImageUploadPendingChange = useCallback((pending: boolean) => {
    hasPendingImageUploadRef.current = pending
    setHasPendingImageUpload(pending)
  }, [])

  const submitOwnerRef = useRef<{ assignmentId: string } | null>(null)
  useLayoutEffect(() => {
    const owner = { assignmentId }
    submitOwnerRef.current = owner
    return () => {
      submitOwnerRef.current = null
    }
  }, [assignmentId])

  const submitAssignment = useCallback(async (acknowledgedMissingAttachmentIds: string[]) => {
    const owner = submitOwnerRef.current
    const ownsSubmit = () => owner?.assignmentId === assignmentId && submitOwnerRef.current === owner
    if (!ownsSubmit()) return
    if (hasPendingImageUploadRef.current) {
      setError('Finish the image upload, retry it, or remove it before submitting.')
      return
    }
    setSubmitting(true)
    setError('')
    const submissionContent = pendingContentRef.current ?? content

    try {
      try {
        await saveContent(submissionContent, { trigger: 'autosave' })
      } catch (saveFailure: any) {
        if (!ownsSubmit()) return
        setSaveError(
          `Your latest changes could not be saved, so this assignment was not submitted. ${
            saveFailure?.message || 'Save failed.'
          } Try again.`
        )
        return
      }

      if (!ownsSubmit()) return
      const expectedUpdatedAt = lastSavedRevisionRef.current
      if (!expectedUpdatedAt) {
        setSaveError('Your saved draft revision could not be verified, so this assignment was not submitted. Try again.')
        return
      }

      let latestSubmissionArtifacts = submissionArtifacts
      try {
        const checklist = submissionChecklistRef.current
        if (submissionRequirements.length > 0 && !checklist) throw new Error('Reload the attachment checklist and try again.')
        if (checklist) latestSubmissionArtifacts = await checklist.savePendingArtifacts()
      } catch (artifactSaveFailure) {
        if (!ownsSubmit()) return
        setError(
          `Your latest attachment could not be saved, so this assignment was not submitted. ${
            artifactSaveFailure instanceof Error ? artifactSaveFailure.message : 'Save failed.'
          } Try again.`
        )
        return
      }

      if (!ownsSubmit()) return
      const latestCompletion = getSubmissionRequirementCompletion(
        submissionRequirements,
        latestSubmissionArtifacts
      )
      if (latestCompletion.blockingRequirementIds.length > 0) {
        setError('Fix the attachment marked “Fix needed” before submitting.')
        return
      }
      if (
        latestCompletion.missingRequiredRequirementIds.length > 0
        && !latestCompletion.missingRequiredRequirementIds.every(
          (requirementId) => acknowledgedMissingAttachmentIds.includes(requirementId)
        )
      ) {
        setMissingAttachmentConfirmation({
          description: formatMissingAttachmentConfirmation(
            submissionRequirements,
            latestCompletion.missingRequiredRequirementIds
          ),
          requirementIds: latestCompletion.missingRequiredRequirementIds,
        })
        return
      }

      const { response, payload: data } = await fetchJsonWithTimeout<any>(`/api/assignment-docs/${assignmentId}/submit`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          content: submissionContent,
          expected_updated_at: expectedUpdatedAt,
          allow_missing_attachments: acknowledgedMissingAttachmentIds.length > 0,
          acknowledged_missing_attachment_ids: acknowledgedMissingAttachmentIds,
        }),
      }, SAVE_REQUEST_TIMEOUT_MS, 'Submission timed out. Check your connection and try again.')

      if (!ownsSubmit()) return
      if (!response.ok) {
        if (
          response.status === 400
          && data.error_code === 'assignment_attachments_confirmation_required'
          && Array.isArray(data.missing_attachment_ids)
          && data.missing_attachment_ids.length > 0
        ) {
          setMissingAttachmentConfirmation({
            description: data.error,
            requirementIds: data.missing_attachment_ids,
          })
          return
        }
        if (response.status === 409) {
          const refreshed = await refreshAfterRevisionConflict(submissionContent, { definitiveConflict: true })
          if (!refreshed) {
            throw new Error('The saved version could not be reloaded. Reload this assignment before retrying.')
          }
        }
        throw new Error(data.error || 'Failed to submit')
      }

      notifyImmediatePalDelivery(data.pal_delivery, classroomId)

      applySubmittedDoc(
        data.doc,
        pendingContentRef.current ?? submissionContent,
        'current-tab',
      )
    } catch (err: any) {
      if (!ownsSubmit()) return
      console.error('Error submitting:', err)
      try {
        const { response: refreshResponse, payload: refreshData } = await fetchJsonWithTimeout<any>(
          `/api/assignment-docs/${assignmentId}`,
          { method: 'GET', cache: 'no-store' },
          SAVE_REQUEST_TIMEOUT_MS,
          'Submission status check timed out.'
        )
        if (!ownsSubmit()) return
        if (refreshResponse.ok && refreshData.doc?.is_submitted) {
          const submittedDoc = refreshData.doc as AssignmentDoc
          const latestLocalContent = pendingContentRef.current ?? submissionContent
          applySubmittedDoc(submittedDoc, latestLocalContent, 'other-tab')
          setError('')
          return
        }
      } catch (refreshError) {
        console.error('Error reconciling assignment after submit:', refreshError)
      }
      if (ownsSubmit()) setError(err.message || 'Failed to submit')
    } finally {
      if (ownsSubmit()) setSubmitting(false)
    }
  }, [
    SAVE_REQUEST_TIMEOUT_MS,
    applySubmittedDoc,
    assignmentId,
    content,
    refreshAfterRevisionConflict,
    saveContent,
    submissionArtifacts,
    submissionRequirements,
  ])

  const handleSubmit = useCallback(async () => {
    await submitAssignment([])
  }, [submitAssignment])

  const handleUnsubmit = useCallback(async () => {
    setSubmitting(true)

    try {
      const { response, payload: data } = await fetchJsonWithTimeout<any>(`/api/assignment-docs/${assignmentId}/unsubmit`, {
        method: 'POST'
      }, SAVE_REQUEST_TIMEOUT_MS, 'Unsubmit timed out. Check your connection and try again.')

      if (!response.ok) {
        throw new Error(data.error || 'Failed to unsubmit')
      }

      applyUnsubmittedDoc(data.doc)
      setError('')
    } catch (err: any) {
      console.error('Error unsubmitting:', err)
      try {
        const { response: refreshResponse, payload: refreshData } = await fetchJsonWithTimeout<any>(
          `/api/assignment-docs/${assignmentId}`,
          { method: 'GET', cache: 'no-store' },
          SAVE_REQUEST_TIMEOUT_MS,
          'Unsubmit status check timed out.'
        )
        if (refreshResponse.ok && refreshData.doc && !refreshData.doc.is_submitted) {
          applyUnsubmittedDoc(refreshData.doc)
          setError('')
          return
        }
      } catch (refreshError) {
        console.error('Error reconciling assignment after unsubmit:', refreshError)
      }
      setError(err.message || 'Failed to unsubmit')
    } finally {
      setSubmitting(false)
    }
  }, [SAVE_REQUEST_TIMEOUT_MS, applyUnsubmittedDoc, assignmentId])

  function updatePreview(entry: AssignmentDocHistoryEntry): boolean {
    if (!draftBeforePreviewRef.current) {
      draftBeforePreviewRef.current = JSON.parse(JSON.stringify(content)) as TiptapContent
    }
    // Reconstruct content for this entry (client-side, no API call)
    // API returns newest-first, but reconstruction needs oldest-first
    const oldestFirst = [...historyEntries].reverse()
    const preview = buildAssignmentHistoryPreview(oldestFirst, entry.id)

    if (preview) {
      setPreviewEntry(entry)
      setPreviewContent(preview.content)
      setPreviewChange(preview.change)
      return true
    }
    return false
  }

  function handlePreviewHover(entry: AssignmentDocHistoryEntry) {
    if (lockedEntryId) return
    updatePreview(entry)
  }

  function handlePreviewLock(entry: AssignmentDocHistoryEntry) {
    const success = updatePreview(entry)
    if (success) {
      setLockedEntryId(entry.id)
    }
  }

  function handleHistoryMouseLeave() {
    if (lockedEntryId) return
    handleExitPreview()
  }

  function handleHistoryToggle() {
    if (isHistoryOpen) {
      handleExitPreview()
    }
    setIsHistoryOpen(prev => !prev)
  }

  function handleExitPreview(options?: { restoreDraft?: boolean }) {
    const shouldRestore = options?.restoreDraft !== false
    if (shouldRestore && draftBeforePreviewRef.current) {
      const restoredDraft = draftBeforePreviewRef.current
      setContent(restoredDraft)
      pendingContentRef.current = restoredDraft
      setSaveStatus(
        lastSavedContentRef.current
        && areJsonDocumentsEqual(restoredDraft, lastSavedContentRef.current)
          ? 'saved'
          : 'unsaved'
      )
    }
    setPreviewEntry(null)
    setPreviewContent(null)
    setPreviewChange(null)
    setShowRestoreModal(false)
    setLockedEntryId(null)
    draftBeforePreviewRef.current = null
  }

  function handleRestoreClick() {
    if (!previewEntry || !lockedEntryId) return
    setShowRestoreModal(true)
  }

  async function confirmRestore() {
    if (!previewEntry) return

    setRestoringId(previewEntry.id)
    setHistoryError('')
    try {
      if (saveTimeoutRef.current) {
        clearTimeout(saveTimeoutRef.current)
        saveTimeoutRef.current = null
      }
      if (throttledSaveTimeoutRef.current) {
        clearTimeout(throttledSaveTimeoutRef.current)
        throttledSaveTimeoutRef.current = null
      }
      const pendingDraft = pendingContentRef.current
      if (
        pendingDraft
        && (
          !lastSavedContentRef.current
          || !areJsonDocumentsEqual(pendingDraft, lastSavedContentRef.current)
          || pasteWordCountRef.current > 0
          || keystrokeCountRef.current > 0
        )
      ) {
        await saveContent(pendingDraft, { trigger: 'blur' })
      } else {
        await saveQueueRef.current
      }

      const { response, payload: data } = await fetchJsonWithTimeout<any>(`/api/assignment-docs/${assignmentId}/restore`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ history_id: previewEntry.id })
      }, SAVE_REQUEST_TIMEOUT_MS, 'Restore timed out. Check your connection and try again.')
      if (!response.ok) {
        throw new Error(data.error || 'Failed to restore')
      }
      setDoc(data.doc)
      setContent(data.doc?.content || { type: 'doc', content: [] })
      pendingContentRef.current = data.doc?.content || { type: 'doc', content: [] }
      lastSavedContentRef.current = data.doc?.content || { type: 'doc', content: [] }
      lastSavedRevisionRef.current = data.doc?.updated_at ?? null
      pasteWordCountRef.current = 0
      keystrokeCountRef.current = 0
      setSaveStatus('saved')
      setSaveError('')
      clearLocalDraft()
      await loadHistory()
      handleExitPreview({ restoreDraft: false })
    } catch (err: any) {
      setHistoryError(err.message || 'Failed to restore')
    } finally {
      setRestoringId(null)
      setShowRestoreModal(false)
    }
  }

  // Compute state for imperative handle (before early returns)
  const submissionCompletion = useMemo(
    () => getSubmissionRequirementCompletion(submissionRequirements, submissionArtifacts),
    [submissionArtifacts, submissionRequirements]
  )
  const hasStructuredSubmissionArtifact = submissionArtifacts.some(isSubmissionArtifactPresent)
  const isSubmitted = doc?.is_submitted || false
  const canUnsubmit = canUnsubmitAssignmentDoc(doc)
  const canSubmit = (
    hasAssignmentSubmissionContent({ content })
    || hasStructuredSubmissionArtifact
    || submissionRequirements.length > 0
  ) && submissionCompletion.canSubmit && !previewEntry && !hasPendingImageUpload

  // Expose imperative handle for parent components
  useImperativeHandle(ref, () => ({
    submit: handleSubmit,
    unsubmit: handleUnsubmit,
    isSubmitted,
    canSubmit,
    canUnsubmit,
    submitting,
  }), [handleSubmit, handleUnsubmit, isSubmitted, canSubmit, canUnsubmit, submitting])

  const hasOutstanding = !assignment || submissionCompletion.completedRequiredCount < submissionCompletion.requiredCount
  // Notify parent of state changes
  useEffect(() => {
    onStateChange?.({ hasOutstanding, isSubmitted, canSubmit, canUnsubmit, submitting })
  }, [isSubmitted, canSubmit, canUnsubmit, submitting, hasOutstanding, onStateChange])

  if (loading) {
    return (
      <section {...assignmentWorkProps}>
        <PageState
          kind="loading"
          title="Loading assignment"
          compact={isEmbedded}
        />
      </section>
    )
  }

  if (initialReadFailure && !assignment) {
    const retryable = initialReadFailure === 'retryable'
    const exit = isEmbedded
      ? onExit ?? (() => router.push(`/classrooms/${classroomId}?tab=assignments`))
      : () => router.back()
    return (
      <section {...assignmentWorkProps}>
        <PageState
          kind={retryable ? 'error' : 'forbidden'}
          title={retryable ? "Assignment couldn't load" : 'Assignment unavailable'}
          description={retryable ? 'Try again to load this assignment.' : 'This assignment is unavailable.'}
          compact={isEmbedded}
          action={
            <div className="flex flex-wrap justify-center gap-2">
              {retryable && <Button onClick={retryInitialRead}>Try again</Button>}
              <Button variant="secondary" onClick={exit}>
                {isEmbedded ? 'Back to assignments' : 'Go back'}
              </Button>
            </div>
          }
        />
      </section>
    )
  }

  if (!assignment) {
    return null
  }

  const status = calculateStudentAssignmentStatus(assignment, doc)
  const isPreviewLocked = lockedEntryId !== null
  const hasCompletionScore = doc?.score_completion != null
  const hasThinkingScore = doc?.score_thinking != null
  const hasWorkflowScore = doc?.score_workflow != null
  const hasAnyScore = hasCompletionScore || hasThinkingScore || hasWorkflowScore
  const hasFullScoreSet = hasCompletionScore && hasThinkingScore && hasWorkflowScore
  const feedbackVisible = Boolean(doc?.feedback_returned_at || doc?.returned_at || feedbackEntries.length > 0)
  const displayedFeedbackEntries = feedbackEntries.length > 0
    ? feedbackEntries
    : (doc?.feedback?.trim() && doc.feedback_returned_at
        ? [{
            id: 'latest-feedback',
            assignment_id: assignmentId,
            student_id: doc.student_id,
            entry_kind: doc.returned_at ? 'grading_feedback' : 'teacher_feedback',
            author_type: 'teacher' as const,
            body: doc.feedback.trim(),
            returned_at: doc.feedback_returned_at,
            created_at: doc.feedback_returned_at,
            created_by: null,
          }]
        : [])

  const instructions = assignment.instructions_markdown ? (
    <LimitedMarkdown content={assignment.instructions_markdown} />
  ) : assignment.rich_instructions ? (
    <RichTextViewer content={assignment.rich_instructions} />
  ) : assignment.description ? (
    <p className="whitespace-pre-wrap text-sm text-text-muted">{assignment.description}</p>
  ) : null

  const editorContent = (
    <div className={isEmbedded ? 'flex flex-col gap-3 h-full min-h-0 overflow-y-auto pb-4' : 'flex flex-col gap-6 h-full min-h-0'}>
      {instructions && (isEmbedded ? (
        <StudentAssignmentSection title="Instructions">
          <div className="px-4 pb-4 pt-1">{instructions}</div>
        </StudentAssignmentSection>
      ) : (
        <Card tone="muted" padding="md">{instructions}</Card>
      ))}

      {submissionRequirements.length > 0 && (
        <StudentAssignmentSubmissionChecklist
          ref={submissionChecklistRef}
          assignmentId={assignmentId}
          studentId={studentIdRef.current}
          requirements={submissionRequirements}
          artifacts={submissionArtifacts}
          githubIdentity={githubIdentity}
          disabled={submitting}
          readOnly={isSubmitted || !!previewEntry}
          onArtifactsChange={setSubmissionArtifacts}
          onError={setError}
        />
      )}

      {/* Editor with History Column */}
      <div className={`flex flex-1 flex-col rounded-card bg-surface-panel shadow-sm ${isHistoryOpen ? 'min-h-96 md:min-h-72' : 'min-h-72'}`}>
        {/* Header */}
        <div className="shrink-0 pl-4 pr-1 border-b border-border">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="min-w-0 flex-auto text-sm font-medium text-text-muted">
              {isEmbedded ? (
                <h2 className="font-semibold text-text-default">Your response</h2>
              ) : (
                <AssessmentTitle title={assignment.title} code={gradebookCode} />
              )}
            </div>
            <div className="flex shrink-0 items-center gap-2">
              {isEmbedded && (isSubmitted || status === 'returned') ? (
                <span data-testid="assignment-status-badge" className={getAssignmentStatusBadgeClass(status)}>
                  {getAssignmentStatusLabel(status)}
                </span>
              ) : null}
              {(!isEmbedded || saveStatus !== 'saved' || hasAssignmentSubmissionContent({ content })) && (
                <SaveStatus data-testid="assignment-save-status" status={saveStatus} />
              )}
              <Tooltip content={isHistoryOpen ? 'Hide history' : 'Show history'}>
                <button
                  type="button"
                  onClick={handleHistoryToggle}
                  className="flex h-11 w-11 items-center justify-center rounded-md text-text-muted hover:bg-surface-hover focus-visible:ring-foundation focus-visible:ring-focus focus-visible:ring-inset"
                  aria-expanded={isHistoryOpen}
                  aria-label={isHistoryOpen ? 'Hide history' : 'Show history'}
                >
                  <History className="h-4 w-4" aria-hidden="true" />
                </button>
              </Tooltip>
            </div>
          </div>
        </div>

        {isHistoryOpen && (
          <section aria-label="Mobile version history" className="max-h-36 shrink-0 overflow-y-auto border-b border-border bg-page px-4 py-3 md:hidden">
            <h3 className="mb-2 text-sm font-medium text-text-muted">Version history</h3>
            {historyLoading ? (
              <div className="p-4 text-center">
                <Spinner size="sm" />
              </div>
            ) : historyError ? (
              <p role="alert" className="text-xs text-danger">{historyError}</p>
            ) : historyEntries.length === 0 ? (
              <p className="text-xs text-text-muted">No saves yet</p>
            ) : (
              <HistoryList
                entries={historyEntries}
                activeEntryId={previewEntry?.id ?? null}
                onEntryClick={handlePreviewLock}
                audience="student"
                showHeading={false}
                variant="mobile"
                hoverEnabled={!isPreviewLocked}
              />
            )}
            {isPreviewLocked && previewEntry && (
              <div className="pt-4 flex flex-col gap-2">
                {!isSubmitted && (
                  <Button onClick={handleRestoreClick} disabled={restoringId !== null}>
                    {restoringId ? 'Restoring...' : 'Restore'}
                  </Button>
                )}
                <Button onClick={() => handleExitPreview()} variant="secondary">
                  Cancel
                </Button>
              </div>
            )}
          </section>
        )}

        {/* Main Content Area: Editor + History Column */}
        <div className="flex flex-1 min-h-0 flex-col md:flex-row">
          {/* Editor */}
          <div className={`flex-1 min-h-0 border-b md:border-b-0 border-border flex flex-col ${isHistoryOpen ? 'md:border-r' : ''}`}>
            <div className={previewEntry ? 'ring-2 ring-warning rounded-lg flex-1 min-h-0' : 'flex-1 min-h-0'}>
              <RichTextEditor
                content={previewContent || content}
                historyPreviewMode={previewEntry ? (isPreviewLocked ? 'locked' : 'focused') : 'current'}
                historyPreviewChange={previewChange}
                onChange={handleContentChange}
                placeholder="Write your response here..."
                disabled={submitting || !!previewEntry}
                editable={!isSubmitted && !previewEntry}
                onBlur={flushAutosave}
                onPaste={(wordCount) => { pasteWordCountRef.current += wordCount }}
                onKeystroke={() => { keystrokeCountRef.current++ }}
                className="h-full"
                toolbarPreset="document"
                enableImageUpload
                assignmentDocId={doc?.id}
                onImageUploadPendingChange={handleImageUploadPendingChange}
              />
            </div>

            {(saveError || error) && (
              <div className="mt-4">
                {saveError && <p role="alert" className="text-sm text-danger">{saveError}</p>}
                {error && <p role="alert" className="text-sm text-danger">{error}</p>}
              </div>
            )}
          </div>

          {/* History Column (Desktop) */}
          {isHistoryOpen && (
            <div
              role="region"
              aria-label="Version history"
              className="hidden md:flex w-60 bg-page flex-col min-h-0"
              onMouseLeave={handleHistoryMouseLeave}
            >
              <div className="p-3 border-b border-border">
                <h3 className="text-xs font-semibold text-text-muted uppercase tracking-wide">
                  Version history
                </h3>
              </div>
              <div className="flex-1 min-h-0 overflow-y-auto">
                {historyLoading ? (
                  <div className="p-4 text-center">
                    <Spinner size="sm" />
                  </div>
                ) : historyError ? (
                  <div className="p-4">
                    <p role="alert" className="text-xs text-danger">{historyError}</p>
                  </div>
                ) : historyEntries.length === 0 ? (
                  <div className="p-4">
                    <p className="text-xs text-text-muted">No saves yet</p>
                  </div>
                ) : (
                  <HistoryList
                    entries={historyEntries}
                    activeEntryId={previewEntry?.id ?? null}
                    onEntryClick={handlePreviewLock}
                    onEntryHover={handlePreviewHover}
                    audience="student"
                    showHeading={false}
                    hoverEnabled={!isPreviewLocked}
                  />
                )}
              </div>
              {isPreviewLocked && previewEntry && (
                <div className="px-3 py-3 border-t border-border">
                  <div className="flex flex-col gap-2">
                    {!isSubmitted && (
                      <Button onClick={handleRestoreClick} disabled={restoringId !== null}>
                        {restoringId ? 'Restoring...' : 'Restore'}
                      </Button>
                    )}
                    <Button onClick={() => handleExitPreview()} variant="secondary">
                      Cancel
                    </Button>
                  </div>
                </div>
              )}
            </div>
          )}
        </div>

      </div>

      {isSubmitted && !canUnsubmit && preservedRecoveryContent && (
        <section
          aria-labelledby="preserved-assignment-draft-heading"
          className="border-y border-warning/40 bg-warning/10 px-4 py-4"
        >
          <h3 id="preserved-assignment-draft-heading" className="text-sm font-semibold text-text-default">
            Preserved local draft
          </h3>
          <p className="mt-1 text-sm text-text-muted">
            This work was newer than the submitted version. It is read-only because the assignment has been returned.
          </p>
          <div className="mt-3 rounded-md border border-border bg-surface-panel p-3">
            <RichTextViewer content={preservedRecoveryContent} />
          </div>
        </section>
      )}

      <ConfirmDialog
        isOpen={Boolean(missingAttachmentConfirmation)}
        title="Submit without attachments?"
        description={missingAttachmentConfirmation?.description}
        confirmLabel="Submit anyway"
        cancelLabel="Go back"
        isCancelDisabled={submitting}
        isConfirmDisabled={submitting}
        onCancel={() => setMissingAttachmentConfirmation(null)}
        onConfirm={async () => {
          const requirementIds = missingAttachmentConfirmation?.requirementIds ?? []
          setMissingAttachmentConfirmation(null)
          await submitAssignment(requirementIds)
        }}
      />

      <ConfirmDialog
        isOpen={showRestoreModal && Boolean(previewEntry)}
        title="Restore this version?"
        description={previewEntry
          ? `This will replace your current draft with the version saved on ${
              formatInTimeZone(new Date(previewEntry.created_at), 'America/Toronto', 'MMM d, yyyy')
            } at ${formatInTimeZone(new Date(previewEntry.created_at), 'America/Toronto', 'h:mm a')}.`
          : undefined}
        confirmLabel={restoringId ? 'Restoring...' : 'Restore'}
        isCancelDisabled={restoringId !== null}
        isConfirmDisabled={restoringId !== null}
        onCancel={() => setShowRestoreModal(false)}
        onConfirm={confirmRestore}
      />

      {/* Comments panel */}
      {feedbackVisible && (
        <div className="bg-surface rounded-lg shadow-sm border border-border p-4 space-y-3">
          <h3 className="text-sm font-semibold text-text-default">Comments</h3>
          <div className="grid gap-4 md:grid-cols-[minmax(0,1fr)_minmax(0,2fr)]">
            <div className="space-y-2 text-sm md:pr-4 md:border-r md:border-border">
              {doc?.returned_at && hasCompletionScore && (
                <div className="flex items-center justify-between gap-3">
                  <span className="text-text-muted">Completion</span>
                  <span className="inline-flex items-center gap-1 font-medium">
                    <span className="inline-flex items-center border border-border rounded-md px-2 py-1 text-base text-text-default">
                      {doc.score_completion}
                    </span>
                    <span className="text-xs text-text-muted">10</span>
                  </span>
                </div>
              )}
              {doc?.returned_at && hasThinkingScore && (
                <div className="flex items-center justify-between gap-3">
                  <span className="text-text-muted">Thinking</span>
                  <span className="inline-flex items-center gap-1 font-medium">
                    <span className="inline-flex items-center border border-border rounded-md px-2 py-1 text-base text-text-default">
                      {doc.score_thinking}
                    </span>
                    <span className="text-xs text-text-muted">10</span>
                  </span>
                </div>
              )}
              {doc?.returned_at && hasWorkflowScore && (
                <div className="flex items-center justify-between gap-3">
                  <span className="text-text-muted">Workflow</span>
                  <span className="inline-flex items-center gap-1 font-medium">
                    <span className="inline-flex items-center border border-border rounded-md px-2 py-1 text-base text-text-default">
                      {doc.score_workflow}
                    </span>
                    <span className="text-xs text-text-muted">10</span>
                  </span>
                </div>
              )}
              {doc?.returned_at && hasFullScoreSet && (
                <div className="grid grid-cols-[auto_1fr_auto] items-center gap-3 pt-1">
                  <span className="text-text-default font-medium">Total</span>
                  <div className="flex justify-center">
                    <span className="inline-flex items-center border border-border rounded-md px-3 py-1 text-xl font-semibold text-text-default">
                      {Math.round((((doc.score_completion ?? 0) + (doc.score_thinking ?? 0) + (doc.score_workflow ?? 0)) / 30) * 100)}%
                    </span>
                  </div>
                  <span className="inline-flex items-center gap-1 font-semibold">
                    <span className="inline-flex items-center border border-border rounded-md px-2 py-1 text-base text-text-default">
                      {(doc.score_completion ?? 0) + (doc.score_thinking ?? 0) + (doc.score_workflow ?? 0)}
                    </span>
                    <span className="text-xs text-text-muted">30</span>
                  </span>
                </div>
              )}
              {doc?.returned_at ? (
                !hasAnyScore && (
                  <div className="text-xs text-text-muted">No score assigned.</div>
                )
              ) : (
                <div className="text-xs text-text-muted">Grades will appear after your teacher returns them.</div>
              )}
            </div>
            <div className="space-y-3">
              {displayedFeedbackEntries.length > 0 ? (
                displayedFeedbackEntries.map((entry) => (
                  <div key={entry.id} className="rounded-md border border-border bg-page px-3 py-2">
                    <div className="mb-1 text-[11px] font-medium uppercase tracking-wide text-text-muted">
                      {entry.entry_kind === 'grading_feedback' ? 'Grade Return' : 'Returned Comments'} . {' '}
                      {formatRelativeDateTimeInToronto(entry.returned_at)}
                    </div>
                    <div className="text-sm text-text-default whitespace-pre-wrap">
                      {entry.body}
                    </div>
                  </div>
                ))
              ) : (
                <div className="text-sm text-text-default whitespace-pre-wrap">
                  {doc?.feedback?.trim() || 'No comments provided yet.'}
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Submission info */}
      {isSubmitted && doc?.submitted_at && (
        <div className="text-sm text-text-muted text-center">
          Submitted {formatRelativeDateTimeInToronto(doc.submitted_at)}
        </div>
      )}
    </div>
  )

  if (isEmbedded) {
    return <section {...assignmentWorkProps}>{editorContent}</section>
  }

  return (
    <section {...assignmentWorkProps}>
      <PageLayout className="h-full flex flex-col">
        <PageActionBar
          primary={
            <div className="flex items-start justify-between gap-3">
              <div className="min-w-0">
                <button
                  type="button"
                  className={ACTIONBAR_BUTTON_CLASSNAME}
                  onClick={() => router.push(`/classrooms/${classroomId}`)}
                >
                  Back to classroom
                </button>
                <div className="mt-2 text-sm font-medium text-text-default">
                  <AssessmentTitle title={assignment.title} code={gradebookCode} />
                </div>
                <div className="text-xs text-text-muted truncate">
                  Due: {formatDueDate(assignment.due_at)} • {formatAssignmentTiming(assignment.due_at, doc)}
                </div>
              </div>
              <div className="flex items-center gap-3">
                <span className={getAssignmentStatusBadgeClass(status)}>
                  {getAssignmentStatusLabel(status)}
                </span>
                {canUnsubmit ? (
                  <Button size="sm" onClick={handleUnsubmit} variant="secondary" disabled={submitting || !!previewEntry}>
                    {submitting ? 'Unsubmitting...' : 'Unsubmit'}
                  </Button>
                ) : !isSubmitted ? (
                  <Button size="sm" onClick={handleSubmit} disabled={submitting || !canSubmit}>
                    {submitting ? 'Submitting...' : 'Submit'}
                  </Button>
                ) : null}
              </div>
            </div>
          }
        />

        <PageContent className="flex-1 min-h-0">{editorContent}</PageContent>
      </PageLayout>
    </section>
  )
})
