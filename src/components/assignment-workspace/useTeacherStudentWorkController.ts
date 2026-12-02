'use client'

import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import {
  buildAssignmentHistoryPreview,
  type AssignmentHistoryChange,
} from '@/lib/assignment-doc-history'
import { readCookie, writeCookie } from '@/lib/cookies'
import { TEACHER_GRADE_UPDATED_EVENT, type TeacherGradeUpdatedEventDetail } from '@/lib/events'
import { fetchJSON } from '@/lib/request-cache'
import { useDelayedBusy } from '@/hooks/useDelayedBusy'
import type {
  AssignmentDoc,
  AssignmentDocHistoryEntry,
  AssignmentFeedbackEntry,
  TiptapContent,
} from '@/types'
import type { InspectorSectionId, StudentWorkData } from './types'

export type RepositoryFeedbackAcknowledgement = Pick<AssignmentDoc, 'id' | 'assignment_id' | 'student_id' | 'updated_at' | 'teacher_feedback_draft' | 'teacher_feedback_draft_updated_at'>
export interface RepositoryFeedbackImportSession {
  expectedDocUpdatedAt: string
  savedDraft: string
  hasUnstoredDraftText: boolean
  accept: (doc: RepositoryFeedbackAcknowledgement) => void
  finish: () => void
}

type GradeSaveMode = 'draft' | 'graded'
type WorkReadState = 'pending' | 'ready' | 'transient' | 'unavailable' | 'conflict'

class StudentWorkReadError extends Error {
  constructor(readonly transient: boolean) {
    super('Failed to load student work')
  }
}

async function fetchStudentWork(url: string): Promise<StudentWorkData> {
  try {
    const response = await fetch(url, undefined)
    if (!response.ok) {
      throw new StudentWorkReadError(response.status >= 500 && response.status <= 599)
    }
    // A connection can fail after headers arrive while the body is still downloading.
    return await response.json()
  } catch (error) {
    if (error instanceof TypeError) throw new StudentWorkReadError(true)
    throw error
  }
}

const SECTION_ORDER: InspectorSectionId[] = ['history', 'repository', 'grades', 'comments']
const DEFAULT_EXPANDED_SECTIONS: InspectorSectionId[] = ['grades', 'comments']
const DEFAULT_VISIBLE_SECTIONS: InspectorSectionId[] = SECTION_ORDER
const INSPECTOR_SECTIONS_COOKIE_PREFIX = 'pika_teacher_student_work_sections'
const INSPECTOR_VISIBLE_SECTIONS_COOKIE_PREFIX = 'pika_teacher_student_work_visible_sections'
const GRADE_AUTOSAVE_DELAY_MS = 900
const DRAFT_AUTOSAVED_NOTICE_MS = 2500

function getInspectorSectionsCookieName(classroomId: string) {
  return `${INSPECTOR_SECTIONS_COOKIE_PREFIX}:${classroomId}`
}

function getInspectorVisibleSectionsCookieName(classroomId: string) {
  return `${INSPECTOR_VISIBLE_SECTIONS_COOKIE_PREFIX}:${classroomId}`
}

function parseExpandedSections(rawValue: string | null | undefined): InspectorSectionId[] {
  if (!rawValue) return DEFAULT_EXPANDED_SECTIONS

  const parts = rawValue
    .split(',')
    .map((value) => value.trim())
    .filter(Boolean)

  if (parts.length === 0) return DEFAULT_EXPANDED_SECTIONS

  const valid = new Set<InspectorSectionId>(SECTION_ORDER)
  const nextSections: InspectorSectionId[] = []

  for (const part of parts) {
    if (!valid.has(part as InspectorSectionId)) {
      return DEFAULT_EXPANDED_SECTIONS
    }
    const section = part as InspectorSectionId
    if (!nextSections.includes(section)) {
      nextSections.push(section)
    }
  }

  return SECTION_ORDER.filter((section) => nextSections.includes(section))
}

function serializeExpandedSections(sections: InspectorSectionId[]): string {
  return SECTION_ORDER.filter((section) => sections.includes(section)).join(',')
}

function parseVisibleSections(rawValue: string | null | undefined): InspectorSectionId[] {
  if (rawValue == null) return DEFAULT_VISIBLE_SECTIONS
  if (rawValue.trim() === '') return []

  const parts = rawValue
    .split(',')
    .map((value) => value.trim())
    .filter(Boolean)

  const valid = new Set<InspectorSectionId>(SECTION_ORDER)
  const nextSections: InspectorSectionId[] = []

  for (const part of parts) {
    if (!valid.has(part as InspectorSectionId)) {
      return DEFAULT_VISIBLE_SECTIONS
    }
    const section = part as InspectorSectionId
    if (!nextSections.includes(section)) {
      nextSections.push(section)
    }
  }

  return SECTION_ORDER.filter((section) => nextSections.includes(section))
}

function serializeVisibleSections(sections: InspectorSectionId[]): string {
  return SECTION_ORDER.filter((section) => sections.includes(section)).join(',')
}

function parseOptionalTimestamp(value: string | null | undefined) {
  if (!value) return null
  const parsed = Date.parse(value)
  return Number.isFinite(parsed) ? parsed : null
}

function isFreshAiFeedbackSuggestion({
  draftUpdatedAt,
  suggestionUpdatedAt,
}: {
  draftUpdatedAt: string | null | undefined
  suggestionUpdatedAt: string | null | undefined
}) {
  const draftTime = parseOptionalTimestamp(draftUpdatedAt)
  const suggestionTime = parseOptionalTimestamp(suggestionUpdatedAt)

  if (draftTime === null || suggestionTime === null) return true

  return draftTime <= suggestionTime
}

function mergeFeedbackDraft(
  baseDraft: string | null | undefined,
  aiSuggestion: string | null | undefined,
  timestamps?: {
    draftUpdatedAt: string | null | undefined
    suggestionUpdatedAt: string | null | undefined
  },
) {
  const base = (baseDraft ?? '').trim()
  const suggestion = (aiSuggestion ?? '').trim()

  if (!suggestion) return { value: baseDraft ?? '', hasFreshAI: false }
  if (timestamps && !isFreshAiFeedbackSuggestion(timestamps)) {
    return { value: baseDraft ?? '', hasFreshAI: false }
  }
  if (!base) return { value: suggestion, hasFreshAI: true }
  if (base.includes(suggestion)) return { value: baseDraft ?? base, hasFreshAI: false }

  return { value: `${suggestion}\n\n${base}`, hasFreshAI: true }
}

function getInitialGradeSaveMode(doc: AssignmentDoc | null | undefined): GradeSaveMode {
  if (doc?.graded_at) return 'graded'
  return doc?.teacher_feedback_draft_updated_at ? 'draft' : 'graded'
}

function buildGradeSnapshot({
  scoreCompletion,
  scoreThinking,
  scoreWorkflow,
  feedbackDraft,
  mode,
}: {
  scoreCompletion: string
  scoreThinking: string
  scoreWorkflow: string
  feedbackDraft: string
  mode: GradeSaveMode
}) {
  return JSON.stringify({
    scoreCompletion,
    scoreThinking,
    scoreWorkflow,
    feedbackDraft,
    mode,
  })
}

function parseGradeInputs({
  scoreCompletion,
  scoreThinking,
  scoreWorkflow,
}: {
  scoreCompletion: string
  scoreThinking: string
  scoreWorkflow: string
}) {
  const sc = Number(scoreCompletion)
  const st = Number(scoreThinking)
  const sw = Number(scoreWorkflow)
  const values = [sc, st, sw]

  return {
    isValid: values.every((value) => Number.isInteger(value) && value >= 0 && value <= 10),
    scoreCompletion: sc,
    scoreThinking: st,
    scoreWorkflow: sw,
  }
}

function serializeDraftGradeInputs({
  scoreCompletion,
  scoreThinking,
  scoreWorkflow,
}: {
  scoreCompletion: string
  scoreThinking: string
  scoreWorkflow: string
}) {
  const normalize = (value: string) => {
    const trimmed = value.trim()
    if (!trimmed) return null
    const parsed = Number(trimmed)
    return Number.isInteger(parsed) && parsed >= 0 && parsed <= 10 ? parsed : null
  }

  return {
    scoreCompletion: normalize(scoreCompletion),
    scoreThinking: normalize(scoreThinking),
    scoreWorkflow: normalize(scoreWorkflow),
  }
}

export interface TeacherStudentWorkController {
  data: StudentWorkData | null
  error: string
  loading: boolean
  readState: WorkReadState
  hasMatchingOwner: boolean
  writesPaused: boolean
  retryStudentWork: () => Promise<StudentWorkData | null>
  showInitialSpinner: boolean
  historyEntries: AssignmentDocHistoryEntry[]
  historyLoading: boolean
  historyError: string
  previewEntry: AssignmentDocHistoryEntry | null
  previewContent: TiptapContent | null
  previewChange: AssignmentHistoryChange | null
  isPreviewLocked: boolean
  scoreCompletion: string
  scoreThinking: string
  scoreWorkflow: string
  feedbackDraft: string
  hasFreshAIDraft: boolean
  gradeMode: GradeSaveMode
  gradeSaving: boolean
  showDraftAutosavedNotice: boolean
  gradeError: string
  autoGrading: boolean
  feedbackReturning: boolean
  repositoryImporting: boolean
  canImportRepositoryFeedback: boolean
  beginRepositoryFeedbackImport: () => RepositoryFeedbackImportSession
  feedbackEntries: AssignmentFeedbackEntry[]
  totalScore: number
  totalPercent: number
  expandedSections: InspectorSectionId[]
  visibleSections: InspectorSectionId[]
  setScoreCompletion: (value: string) => void
  setScoreThinking: (value: string) => void
  setScoreWorkflow: (value: string) => void
  setFeedbackDraft: (value: string) => void
  handlePreviewHover: (entry: AssignmentDocHistoryEntry) => void
  handlePreviewLock: (entry: AssignmentDocHistoryEntry) => void
  handleExitPreview: () => void
  handleHistoryMouseLeave: () => void
  handleAIDraftAcknowledge: () => void
  toggleSection: (section: InspectorSectionId) => void
  collapseAllSections: () => void
  toggleSectionVisibility: (section: InspectorSectionId) => void
  handleAutoGrade: () => Promise<void>
  handleReturnFeedback: () => Promise<void>
  handleSetGradeMode: (mode: GradeSaveMode) => Promise<void>
}

export function useTeacherStudentWorkController({
  classroomId,
  assignmentId,
  studentId,
  refreshKey = 0,
  onLoadingStateChange,
  mutationsDisabled = false,
  onGradePersistenceStateChange,
}: {
  classroomId: string
  assignmentId: string
  studentId: string
  refreshKey?: number
  onLoadingStateChange?: (loading: boolean) => void
  mutationsDisabled?: boolean
  onGradePersistenceStateChange?: (state: {
    hasPendingChanges: boolean
    isSaving: boolean
  }) => void
}): TeacherStudentWorkController {
  const owner = JSON.stringify([classroomId, assignmentId, studentId])
  const ownerRef = useRef(owner)
  const ownerEpochRef = useRef(0)
  if (ownerRef.current !== owner) {
    ownerRef.current = owner
    ownerEpochRef.current += 1
  }
  const loadedOwnerRef = useRef<string | null>(null)
  const [loadedOwner, setLoadedOwner] = useState<string | null>(null)
  const [readState, setReadState] = useState<WorkReadState>('pending')
  const [readOwner, setReadOwner] = useState(owner)
  const readBlockedRef = useRef(true)
  const confirmedRevisionRef = useRef<string | null>(null)
  const mutationRef = useRef<{ owner: string; epoch: number; promise: Promise<void>; finish: () => void } | null>(null)
  const beginMutation = useCallback(() => {
    let finish!: () => void
    const promise = new Promise<void>((resolve) => { finish = resolve })
    const mutation = { owner: ownerRef.current, epoch: ownerEpochRef.current, promise, finish }
    mutationRef.current = mutation
    return () => {
      if (mutationRef.current === mutation) mutationRef.current = null
      finish()
    }
  }, [])
  const studentLoadRequestIdRef = useRef(0)
  const historyLoadRequestIdRef = useRef(0)
  const lastSavedGradeSnapshotRef = useRef('')
  const gradeAutosaveTimeoutRef = useRef<number | null>(null)
  const draftAutosavedTimeoutRef = useRef<number | null>(null)
  const [data, setData] = useState<StudentWorkData | null>(null)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')

  const [historyEntries, setHistoryEntries] = useState<AssignmentDocHistoryEntry[]>([])
  const [historyLoading, setHistoryLoading] = useState(false)
  const [historyError, setHistoryError] = useState('')
  const [previewEntry, setPreviewEntry] = useState<AssignmentDocHistoryEntry | null>(null)
  const [previewContent, setPreviewContent] = useState<TiptapContent | null>(null)
  const [previewChange, setPreviewChange] = useState<AssignmentHistoryChange | null>(null)
  const [lockedEntryId, setLockedEntryId] = useState<string | null>(null)

  const [scoreCompletion, setScoreCompletion] = useState('')
  const [scoreThinking, setScoreThinking] = useState('')
  const [scoreWorkflow, setScoreWorkflow] = useState('')
  const [feedbackDraft, setFeedbackDraft] = useState('')
  const [hasFreshAIDraft, setHasFreshAIDraft] = useState(false)
  const [gradeMode, setGradeMode] = useState<GradeSaveMode>('graded')
  const [gradeSaving, setGradeSaving] = useState(false)
  const [showDraftAutosavedNotice, setShowDraftAutosavedNotice] = useState(false)
  const [gradeError, setGradeError] = useState('')
  const [autoGrading, setAutoGrading] = useState(false)
  const [feedbackReturning, setFeedbackReturning] = useState(false)
  const [repositoryImportOwner, setRepositoryImportOwner] = useState<string | null>(null)
  const repositoryImporting = repositoryImportOwner === `${owner}:${ownerEpochRef.current}`
  const [expandedSections, setExpandedSections] = useState<InspectorSectionId[]>(() =>
    parseExpandedSections(readCookie(getInspectorSectionsCookieName(classroomId))),
  )
  const [visibleSections, setVisibleSections] = useState<InspectorSectionId[]>(() =>
    parseVisibleSections(readCookie(getInspectorVisibleSectionsCookieName(classroomId))),
  )
  const liveSnapshotRef = useRef('')
  liveSnapshotRef.current = buildGradeSnapshot({ scoreCompletion, scoreThinking, scoreWorkflow, feedbackDraft, mode: gradeMode })
  const hasMatchingOwner = loadedOwner === owner
  const activeReadState = readOwner === owner ? readState : 'pending'
  const writesPaused = !hasMatchingOwner || activeReadState !== 'ready'
  const canDispatch = useCallback(() => (
    loadedOwnerRef.current === ownerRef.current && !readBlockedRef.current
      && !(mutationRef.current?.owner === ownerRef.current && mutationRef.current.epoch === ownerEpochRef.current)
  ), [])
  const showInitialSpinner = useDelayedBusy(loading && !data)

  useEffect(() => () => {
    ownerEpochRef.current += 1
    studentLoadRequestIdRef.current += 1
    loadedOwnerRef.current = null
  }, [])

  useEffect(() => {
    setExpandedSections(parseExpandedSections(readCookie(getInspectorSectionsCookieName(classroomId))))
    setVisibleSections(parseVisibleSections(readCookie(getInspectorVisibleSectionsCookieName(classroomId))))
  }, [classroomId])

  const persistExpandedSections = useCallback(
    (sections: InspectorSectionId[]) => {
      writeCookie(
        getInspectorSectionsCookieName(classroomId),
        serializeExpandedSections(sections),
      )
    },
    [classroomId],
  )

  const toggleSection = useCallback(
    (section: InspectorSectionId) => {
      setExpandedSections((current) => {
        const next = current.includes(section)
          ? current.filter((value) => value !== section)
          : SECTION_ORDER.filter((value) => value === section || current.includes(value))
        persistExpandedSections(next)
        return next
      })
    },
    [persistExpandedSections],
  )

  const collapseAllSections = useCallback(() => {
    const next: InspectorSectionId[] = []
    persistExpandedSections(next)
    setExpandedSections(next)
  }, [persistExpandedSections])

  const persistVisibleSections = useCallback(
    (sections: InspectorSectionId[]) => {
      writeCookie(
        getInspectorVisibleSectionsCookieName(classroomId),
        serializeVisibleSections(sections),
      )
    },
    [classroomId],
  )

  const toggleSectionVisibility = useCallback(
    (section: InspectorSectionId) => {
      setVisibleSections((current) => {
        const next = current.includes(section)
          ? current.filter((value) => value !== section)
          : SECTION_ORDER.filter((value) => value === section || current.includes(value))
        persistVisibleSections(next)
        return next
      })
    },
    [persistVisibleSections],
  )

  const clearDraftAutosavedNotice = useCallback(() => {
    if (draftAutosavedTimeoutRef.current) {
      window.clearTimeout(draftAutosavedTimeoutRef.current)
      draftAutosavedTimeoutRef.current = null
    }
    setShowDraftAutosavedNotice(false)
  }, [])

  const flashDraftAutosavedNotice = useCallback(() => {
    if (draftAutosavedTimeoutRef.current) {
      window.clearTimeout(draftAutosavedTimeoutRef.current)
    }
    setShowDraftAutosavedNotice(true)
    draftAutosavedTimeoutRef.current = window.setTimeout(() => {
      draftAutosavedTimeoutRef.current = null
      setShowDraftAutosavedNotice(false)
    }, DRAFT_AUTOSAVED_NOTICE_MS)
  }, [])

  const dispatchGradeUpdated = useCallback(
    (doc: AssignmentDoc | null) => {
      const detail: TeacherGradeUpdatedEventDetail = {
        assignmentId,
        studentId,
        doc,
      }
      window.dispatchEvent(
        new CustomEvent<TeacherGradeUpdatedEventDetail>(TEACHER_GRADE_UPDATED_EVENT, { detail }),
      )
    },
    [assignmentId, studentId],
  )

  const updatePreview = useCallback(
    (entry: AssignmentDocHistoryEntry): boolean => {
      const oldestFirst = [...historyEntries].reverse()
      const preview = buildAssignmentHistoryPreview(oldestFirst, entry.id)

      if (!preview) return false

      setPreviewEntry(entry)
      setPreviewContent(preview.content)
      setPreviewChange(preview.change)
      return true
    },
    [historyEntries],
  )

  const handlePreviewHover = useCallback(
    (entry: AssignmentDocHistoryEntry) => {
      if (lockedEntryId) return
      updatePreview(entry)
    },
    [lockedEntryId, updatePreview],
  )

  const handlePreviewLock = useCallback(
    (entry: AssignmentDocHistoryEntry) => {
      const success = updatePreview(entry)
      if (success) {
        setLockedEntryId(entry.id)
      }
    },
    [updatePreview],
  )

  const handleExitPreview = useCallback(() => {
    setPreviewEntry(null)
    setPreviewContent(null)
    setPreviewChange(null)
    setLockedEntryId(null)
  }, [])

  const handleHistoryMouseLeave = useCallback(() => {
    if (lockedEntryId) return
    handleExitPreview()
  }, [handleExitPreview, lockedEntryId])

  const populateGradeForm = useCallback((doc: AssignmentDoc | null, mergeBaseDraft?: string | null) => {
    clearDraftAutosavedNotice()
    confirmedRevisionRef.current = doc?.updated_at ?? null
    if (!doc) {
      setScoreCompletion('')
      setScoreThinking('')
      setScoreWorkflow('')
      setFeedbackDraft('')
      setHasFreshAIDraft(false)
      setGradeMode('graded')
      lastSavedGradeSnapshotRef.current = buildGradeSnapshot({
        scoreCompletion: '',
        scoreThinking: '',
        scoreWorkflow: '',
        feedbackDraft: '',
        mode: 'graded',
      })
      return
    }

    const nextScoreCompletion = doc.score_completion?.toString() ?? ''
    const nextScoreThinking = doc.score_thinking?.toString() ?? ''
    const nextScoreWorkflow = doc.score_workflow?.toString() ?? ''
    const baseDraft = mergeBaseDraft ?? doc.teacher_feedback_draft
      ?? (doc.feedback_returned_at || doc.returned_at ? '' : doc.feedback ?? '')
    const mergedDraft = mergeFeedbackDraft(baseDraft, doc.ai_feedback_suggestion, {
      draftUpdatedAt: doc.teacher_feedback_draft_updated_at,
      suggestionUpdatedAt: doc.ai_feedback_suggested_at,
    })

    setScoreCompletion(nextScoreCompletion)
    setScoreThinking(nextScoreThinking)
    setScoreWorkflow(nextScoreWorkflow)
    setFeedbackDraft(mergedDraft.value)
    setHasFreshAIDraft(mergedDraft.hasFreshAI)
    setGradeMode(getInitialGradeSaveMode(doc))
    lastSavedGradeSnapshotRef.current = buildGradeSnapshot({
      scoreCompletion: nextScoreCompletion,
      scoreThinking: nextScoreThinking,
      scoreWorkflow: nextScoreWorkflow,
      feedbackDraft: mergedDraft.value,
      mode: getInitialGradeSaveMode(doc),
    })
  }, [clearDraftAutosavedNotice])

  const loadStudentWork = useCallback(
    async (options?: { mergeFeedbackIntoDraftFrom?: string | null; afterMutation?: boolean }): Promise<StudentWorkData | null> => {
      const requestId = ++studentLoadRequestIdRef.current
      const epoch = ownerEpochRef.current
      const isCurrent = () => requestId === studentLoadRequestIdRef.current
        && owner === ownerRef.current && epoch === ownerEpochRef.current
      readBlockedRef.current = true
      if (gradeAutosaveTimeoutRef.current) {
        window.clearTimeout(gradeAutosaveTimeoutRef.current)
        gradeAutosaveTimeoutRef.current = null
      }
      if (loadedOwnerRef.current !== owner) {
        setGradeSaving(false)
        setFeedbackReturning(false)
        setAutoGrading(false)
      }
      setReadOwner(owner)
      setReadState('pending')
      setLoading(true)
      setError('')
      setGradeError('')
      handleExitPreview()

      try {
        // A refresh must observe the server acknowledgement, never optimistic data.
        if (!options?.afterMutation) {
          while (mutationRef.current?.owner === owner && mutationRef.current.epoch === epoch) {
            await mutationRef.current.promise
          }
        }
        if (!isCurrent()) return null
        const result = await fetchStudentWork(
          `/api/teacher/assignments/${assignmentId}/students/${studentId}`,
        )
        if (!isCurrent()) return null

        const sameOwner = loadedOwnerRef.current === owner
        const dirty = liveSnapshotRef.current !== lastSavedGradeSnapshotRef.current
        if (sameOwner && dirty && !options?.afterMutation) {
          if ((result.doc?.updated_at ?? null) !== confirmedRevisionRef.current) {
            setReadState('conflict')
            return null
          }
          // Keep the live form and its acknowledged snapshot, including edits made during GET.
          setData(result)
        } else {
          setData(result)
          populateGradeForm(result.doc, options?.mergeFeedbackIntoDraftFrom)
        }
        loadedOwnerRef.current = owner
        setLoadedOwner(owner)
        readBlockedRef.current = false
        setReadState('ready')
        return result
      } catch (err: unknown) {
        if (!isCurrent()) return null
        const transient = err instanceof StudentWorkReadError && err.transient
        setReadState(transient ? 'transient' : 'unavailable')
        setError(transient ? 'Could not load student work' : 'Student work unavailable')
        return null
      } finally {
        if (isCurrent()) setLoading(false)
      }
    },
    [assignmentId, handleExitPreview, owner, populateGradeForm, studentId],
  )

  useEffect(() => {
    void loadStudentWork()
    return () => {
      studentLoadRequestIdRef.current += 1
    }
  }, [loadStudentWork, refreshKey])

  useEffect(() => {
    const requestId = ++historyLoadRequestIdRef.current
    setHistoryLoading(true)
    setHistoryError('')

    async function loadHistory() {
      try {
        const result = await fetchJSON<{ history?: AssignmentDocHistoryEntry[] }>(
          `/api/assignment-docs/${assignmentId}/history?student_id=${studentId}`,
          { errorMessage: 'Failed to load history' },
        )
        if (requestId !== historyLoadRequestIdRef.current) return
        setHistoryEntries(result.history || [])
      } catch (err: any) {
        if (requestId !== historyLoadRequestIdRef.current) return
        setHistoryError(err.message || 'Failed to load history')
      } finally {
        if (requestId === historyLoadRequestIdRef.current) {
          setHistoryLoading(false)
        }
      }
    }

    void loadHistory()
  }, [assignmentId, studentId])

  useEffect(() => {
    onLoadingStateChange?.(loading && !!data)
  }, [data, loading, onLoadingStateChange])

  useEffect(() => {
    return () => {
      if (draftAutosavedTimeoutRef.current) {
        window.clearTimeout(draftAutosavedTimeoutRef.current)
      }
      if (gradeAutosaveTimeoutRef.current) {
        window.clearTimeout(gradeAutosaveTimeoutRef.current)
      }
      onLoadingStateChange?.(false)
    }
  }, [onLoadingStateChange])

  const persistGrade = useCallback(
    async (selectedSaveMode: GradeSaveMode, options?: { source?: 'autosave' | 'manual' }) => {
      if (!data || mutationsDisabled || feedbackReturning || !canDispatch()) return

      const parsedScores = parseGradeInputs({
        scoreCompletion,
        scoreThinking,
        scoreWorkflow,
      })
      const serializedDraftScores = serializeDraftGradeInputs({
        scoreCompletion,
        scoreThinking,
        scoreWorkflow,
      })
      const isValidForSelectedMode =
        selectedSaveMode === 'draft'
          ? true
          : parsedScores.isValid

      if (!isValidForSelectedMode) {
        if (options?.source !== 'autosave') {
          setGradeError('Scores must be integers 0–10')
        }
        return
      }

      const sc = selectedSaveMode === 'draft' ? serializedDraftScores.scoreCompletion : parsedScores.scoreCompletion
      const st = selectedSaveMode === 'draft' ? serializedDraftScores.scoreThinking : parsedScores.scoreThinking
      const sw = selectedSaveMode === 'draft' ? serializedDraftScores.scoreWorkflow : parsedScores.scoreWorkflow
      const nextSnapshot = buildGradeSnapshot({
        scoreCompletion,
        scoreThinking,
        scoreWorkflow,
        feedbackDraft,
        mode: selectedSaveMode,
      })
      const previousSavedSnapshot = lastSavedGradeSnapshotRef.current

      const epoch = ownerEpochRef.current
      const finishMutation = beginMutation()
      const isCurrent = () => ownerRef.current === owner && ownerEpochRef.current === epoch
      setGradeSaving(true)
      setGradeError('')
      const previousDoc = data.doc
      const optimisticDoc: AssignmentDoc = {
        ...(previousDoc || {
          id: '',
          assignment_id: assignmentId,
          student_id: studentId,
          content: { type: 'doc', content: [] },
          repo_url: null,
          github_username: null,
          is_submitted: false,
          submitted_at: null,
          viewed_at: null,
          score_completion: null,
          score_thinking: null,
          score_workflow: null,
          feedback: null,
          teacher_feedback_draft: null,
          teacher_feedback_draft_updated_at: null,
          feedback_returned_at: null,
          ai_feedback_suggestion: null,
          ai_feedback_suggested_at: null,
          ai_feedback_model: null,
          teacher_cleared_at: null,
          graded_at: null,
          graded_by: null,
          returned_at: null,
          authenticity_score: null,
          authenticity_flags: null,
          created_at: new Date().toISOString(),
          updated_at: new Date().toISOString(),
        }),
        score_completion: sc,
        score_thinking: st,
        score_workflow: sw,
        teacher_feedback_draft: feedbackDraft,
        teacher_feedback_draft_updated_at: new Date().toISOString(),
        graded_at:
          selectedSaveMode === 'graded'
            ? previousDoc?.graded_at || new Date().toISOString()
            : null,
        graded_by:
          selectedSaveMode === 'graded'
            ? previousDoc?.graded_by || 'teacher'
            : null,
        updated_at: new Date().toISOString(),
      }
      setData((current) => (current ? { ...current, doc: optimisticDoc } : current))

      try {
        const response = await fetch(`/api/teacher/assignments/${assignmentId}/grade`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
              student_id: studentId,
              score_completion: sc,
              score_thinking: st,
            score_workflow: sw,
            feedback: feedbackDraft,
            save_mode: selectedSaveMode,
            expected_doc_updated_at: confirmedRevisionRef.current,
          }),
        })
        const result = await response.json()
        if (!isCurrent()) return
        if (!response.ok) throw new Error(result.error || 'Failed to save grade')
        confirmedRevisionRef.current = result.doc?.updated_at ?? null
        lastSavedGradeSnapshotRef.current = nextSnapshot
        setData((current) => (current ? { ...current, doc: result.doc } : current))
        setGradeMode(getInitialGradeSaveMode(result.doc))
        dispatchGradeUpdated(result.doc)
        if (selectedSaveMode === 'draft') {
          flashDraftAutosavedNotice()
        } else {
          clearDraftAutosavedNotice()
        }
      } catch (err: any) {
        if (!isCurrent()) return
        lastSavedGradeSnapshotRef.current = previousSavedSnapshot
        setData((current) => (current ? { ...current, doc: previousDoc } : current))
        setGradeError(err.message || 'Failed to save grade')
      } finally {
        finishMutation()
        if (isCurrent()) setGradeSaving(false)
      }
    },
    [
      assignmentId,
      beginMutation,
      canDispatch,
      owner,
      data,
      dispatchGradeUpdated,
      clearDraftAutosavedNotice,
      feedbackDraft,
      flashDraftAutosavedNotice,
      feedbackReturning,
      mutationsDisabled,
      scoreCompletion,
      scoreThinking,
      scoreWorkflow,
      studentId,
    ],
  )

  useEffect(() => {
    if (!data || gradeSaving || feedbackReturning || mutationsDisabled || writesPaused || autoGrading || repositoryImporting) return

    const selectedSaveMode = gradeMode
    const nextSnapshot = buildGradeSnapshot({
      scoreCompletion,
      scoreThinking,
      scoreWorkflow,
      feedbackDraft,
      mode: selectedSaveMode,
    })

    if (nextSnapshot === lastSavedGradeSnapshotRef.current) {
      return
    }

    if (
      selectedSaveMode === 'graded'
      && !parseGradeInputs({
        scoreCompletion,
        scoreThinking,
        scoreWorkflow,
      }).isValid
    ) {
      return
    }

    const timeoutId = window.setTimeout(() => {
      gradeAutosaveTimeoutRef.current = null
      void persistGrade(selectedSaveMode, { source: 'autosave' })
    }, GRADE_AUTOSAVE_DELAY_MS)
    gradeAutosaveTimeoutRef.current = timeoutId

    return () => {
      window.clearTimeout(timeoutId)
      if (gradeAutosaveTimeoutRef.current === timeoutId) {
        gradeAutosaveTimeoutRef.current = null
      }
    }
  }, [autoGrading, data, feedbackDraft, feedbackReturning, gradeMode, gradeSaving, mutationsDisabled, persistGrade, repositoryImporting, scoreCompletion, scoreThinking, scoreWorkflow, writesPaused])

  useEffect(() => {
    if (!mutationsDisabled || !gradeAutosaveTimeoutRef.current) return
    window.clearTimeout(gradeAutosaveTimeoutRef.current)
    gradeAutosaveTimeoutRef.current = null
  }, [mutationsDisabled])

  const updateScoreCompletion = useCallback((value: string) => {
    setGradeError('')
    clearDraftAutosavedNotice()
    setScoreCompletion(value)
  }, [clearDraftAutosavedNotice])

  const updateScoreThinking = useCallback((value: string) => {
    setGradeError('')
    clearDraftAutosavedNotice()
    setScoreThinking(value)
  }, [clearDraftAutosavedNotice])

  const updateScoreWorkflow = useCallback((value: string) => {
    setGradeError('')
    clearDraftAutosavedNotice()
    setScoreWorkflow(value)
  }, [clearDraftAutosavedNotice])

  const updateFeedbackDraft = useCallback((value: string) => {
    setGradeError('')
    clearDraftAutosavedNotice()
    setFeedbackDraft(value)
  }, [clearDraftAutosavedNotice])

  const handleSetGradeMode = useCallback(
    async (selectedSaveMode: GradeSaveMode) => {
      if (gradeSaving || feedbackReturning || mutationsDisabled || !canDispatch()) return
      setGradeMode(selectedSaveMode)
      await persistGrade(selectedSaveMode, { source: 'manual' })
    },
    [canDispatch, feedbackReturning, gradeSaving, mutationsDisabled, persistGrade],
  )

  const handleAutoGrade = useCallback(async () => {
    if (!data || gradeSaving || feedbackReturning || mutationsDisabled || !canDispatch()) return

    const epoch = ownerEpochRef.current
    const finishMutation = beginMutation()
    const isCurrent = () => ownerRef.current === owner && ownerEpochRef.current === epoch
    setAutoGrading(true)
    setGradeError('')
    try {
      const response = await fetch(`/api/teacher/assignments/${assignmentId}/auto-grade`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ student_ids: [studentId] }),
      })
      const result = await response.json()
      if (!isCurrent()) return
      if (!response.ok) throw new Error(result.error || 'Auto-grade failed')
      if (result.errors?.length) {
        setGradeError(result.errors.join(', '))
        return
      }
      if ((result.graded_count ?? 0) === 0) {
        setGradeError('No gradable content found — the submission may be empty')
        return
      }
      const refreshed = await loadStudentWork({
        mergeFeedbackIntoDraftFrom: feedbackDraft.trim() ? feedbackDraft : null,
        afterMutation: true,
      })
      if (isCurrent()) dispatchGradeUpdated(refreshed?.doc ?? null)
    } catch (err: any) {
      if (isCurrent()) setGradeError(err.message || 'Auto-grade failed')
    } finally {
      finishMutation()
      if (isCurrent()) setAutoGrading(false)
    }
  }, [assignmentId, beginMutation, canDispatch, owner, data, dispatchGradeUpdated, feedbackDraft, feedbackReturning, gradeSaving, loadStudentWork, mutationsDisabled, studentId])

  const handleReturnFeedback = useCallback(async () => {
    if (!data || gradeSaving || feedbackReturning || mutationsDisabled || !canDispatch()) return

    const trimmed = feedbackDraft.trim()
    if (!trimmed) {
      setGradeError('Comment draft is required before returning comments')
      return
    }

    if (gradeAutosaveTimeoutRef.current) {
      window.clearTimeout(gradeAutosaveTimeoutRef.current)
      gradeAutosaveTimeoutRef.current = null
    }
    const epoch = ownerEpochRef.current
    const finishMutation = beginMutation()
    const isCurrent = () => ownerRef.current === owner && ownerEpochRef.current === epoch
    setFeedbackReturning(true)
    setGradeError('')
    try {
      const response = await fetch(`/api/teacher/assignments/${assignmentId}/feedback-return`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          student_id: studentId,
          feedback: trimmed,
          expected_doc_updated_at: confirmedRevisionRef.current,
        }),
      })
      const result = await response.json()
      if (!isCurrent()) return
      if (!response.ok) throw new Error(result.error || 'Failed to return comments')

      setData((current) =>
        current
          ? {
              ...current,
              doc: result.doc,
              feedback_entries: [...current.feedback_entries, result.entry],
            }
          : current,
      )
      populateGradeForm(result.doc, '')
      dispatchGradeUpdated(result.doc)
    } catch (err: any) {
      if (isCurrent()) setGradeError(err.message || 'Failed to return comments')
    } finally {
      finishMutation()
      if (isCurrent()) setFeedbackReturning(false)
    }
  }, [
    assignmentId,
    beginMutation,
    canDispatch,
    owner,
    data,
    dispatchGradeUpdated,
    feedbackDraft,
    feedbackReturning,
    gradeSaving,
    mutationsDisabled,
    populateGradeForm,
    studentId,
  ])

  const feedbackEntries = data?.feedback_entries || []

  const totalScore = useMemo(() => {
    const sc = Number(scoreCompletion) || 0
    const st = Number(scoreThinking) || 0
    const sw = Number(scoreWorkflow) || 0
    return sc + st + sw
  }, [scoreCompletion, scoreThinking, scoreWorkflow])

  const totalPercent = useMemo(() => Math.round((totalScore / 30) * 100), [totalScore])
  const hasPendingGradeChanges = useMemo(() => {
    if (!data) return false
    return buildGradeSnapshot({
      scoreCompletion,
      scoreThinking,
      scoreWorkflow,
      feedbackDraft,
      mode: gradeMode,
    }) !== lastSavedGradeSnapshotRef.current
  }, [data, feedbackDraft, gradeMode, scoreCompletion, scoreThinking, scoreWorkflow])

  const canImportRepositoryFeedback = Boolean(data?.doc && !data.doc.returned_at && !data.doc.feedback_returned_at && !hasPendingGradeChanges && !gradeSaving && !feedbackReturning && !autoGrading && !repositoryImporting && !mutationsDisabled && !writesPaused)

  const beginRepositoryFeedbackImport = useCallback((): RepositoryFeedbackImportSession => {
    if (!data?.doc || !canDispatch() || gradeSaving || feedbackReturning || autoGrading || mutationsDisabled || data.doc.returned_at || data.doc.feedback_returned_at || liveSnapshotRef.current !== lastSavedGradeSnapshotRef.current || !confirmedRevisionRef.current) {
      throw new Error('Wait for your draft to save before adding feedback. Returned or changed work must be reviewed first.')
    }
    const epoch = ownerEpochRef.current
    const snapshot = liveSnapshotRef.current
    const revision = confirmedRevisionRef.current
    const savedDraft = data.doc.teacher_feedback_draft ?? ''
    const token = `${owner}:${epoch}`
    const finishMutation = beginMutation()
    if (gradeAutosaveTimeoutRef.current) {window.clearTimeout(gradeAutosaveTimeoutRef.current);gradeAutosaveTimeoutRef.current = null}
    setRepositoryImportOwner(token)
    return {
      expectedDocUpdatedAt:revision,
      savedDraft,
      hasUnstoredDraftText:feedbackDraft !== savedDraft,
      accept(doc) {
        if (ownerRef.current !== owner || ownerEpochRef.current !== epoch || loadedOwnerRef.current !== owner || readBlockedRef.current || confirmedRevisionRef.current !== revision || liveSnapshotRef.current !== snapshot || lastSavedGradeSnapshotRef.current !== snapshot || doc.id !== data.doc!.id || doc.assignment_id !== assignmentId || doc.student_id !== studentId || typeof doc.teacher_feedback_draft !== 'string') {
          throw new Error('Student work changed while feedback was added. Your local draft is kept. Refresh and reconcile before continuing.')
        }
        confirmedRevisionRef.current = doc.updated_at
        setData(current => current?.doc ? {...current,doc:{...current.doc,...doc}} : current)
        setFeedbackDraft(doc.teacher_feedback_draft)
        setHasFreshAIDraft(false)
        lastSavedGradeSnapshotRef.current = buildGradeSnapshot({scoreCompletion,scoreThinking,scoreWorkflow,feedbackDraft:doc.teacher_feedback_draft,mode:gradeMode})
      },
      finish() {finishMutation();setRepositoryImportOwner(current => current === token ? null : current)},
    }
  }, [assignmentId,autoGrading,beginMutation,canDispatch,data,feedbackDraft,feedbackReturning,gradeMode,gradeSaving,mutationsDisabled,owner,scoreCompletion,scoreThinking,scoreWorkflow,studentId])

  useEffect(() => {
    onGradePersistenceStateChange?.({
      hasPendingChanges: hasPendingGradeChanges,
      isSaving: gradeSaving || feedbackReturning || autoGrading || repositoryImporting,
    })
  }, [autoGrading, feedbackReturning, gradeSaving, hasPendingGradeChanges, onGradePersistenceStateChange, repositoryImporting])

  useEffect(() => {
    return () => onGradePersistenceStateChange?.({ hasPendingChanges: false, isSaving: false })
  }, [onGradePersistenceStateChange])

  return {
    data,
    error: readOwner === owner ? error : '',
    loading: loading || readOwner !== owner,
    readState: activeReadState,
    hasMatchingOwner,
    writesPaused,
    retryStudentWork: loadStudentWork,
    showInitialSpinner,
    historyEntries,
    historyLoading,
    historyError,
    previewEntry,
    previewContent,
    previewChange,
    isPreviewLocked: lockedEntryId !== null,
    scoreCompletion,
    scoreThinking,
    scoreWorkflow,
    feedbackDraft,
    hasFreshAIDraft,
    gradeMode,
    gradeSaving,
    showDraftAutosavedNotice,
    gradeError,
    autoGrading,
    feedbackReturning,
    repositoryImporting,
    canImportRepositoryFeedback,
    beginRepositoryFeedbackImport,
    feedbackEntries,
    totalScore,
    totalPercent,
    expandedSections,
    visibleSections,
    setScoreCompletion: updateScoreCompletion,
    setScoreThinking: updateScoreThinking,
    setScoreWorkflow: updateScoreWorkflow,
    setFeedbackDraft: updateFeedbackDraft,
    handlePreviewHover,
    handlePreviewLock,
    handleExitPreview,
    handleHistoryMouseLeave,
    handleAIDraftAcknowledge: () => setHasFreshAIDraft(false),
    toggleSection,
    collapseAllSections,
    toggleSectionVisibility,
    handleAutoGrade,
    handleReturnFeedback,
    handleSetGradeMode,
  }
}
