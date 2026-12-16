'use client'

import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { GradingScanPage, MarkedScanViewer } from '@/components/MarkedScanViewer'
import { Spinner } from '@/components/Spinner'
import { Button } from '@/ui'
import { confirmOnlineOnly, loadPaperScanMetadata, type TeacherPaperMetadata } from '@/lib/paper-scan-metadata'
import { QuestionMarkdown } from '@/components/QuestionMarkdown'
import {
  MultipleChoiceOptionReview,
  normalizeMultipleChoiceOptionIndex,
} from '@/components/MultipleChoiceOptionReview'
import {
  TEACHER_TEST_GRADING_ROW_UPDATED_EVENT,
  type TeacherTestGradingRowUpdatedEventDetail,
} from '@/lib/events'
import { readTestFromPayload } from '@/lib/test-api-contract'
import { createTestResultsReader, type TestResultsReader } from '@/lib/test-results-reader'
import type { TestFocusSummary } from '@/types'

interface TestQuestionInfo {
  id: string
  question_text: string
  question_type: 'multiple_choice' | 'open_response'
  options: string[]
  correct_option: number | null
  points: number
  response_monospace?: boolean
}

type TestAnswerDetail = {
  response_id: string | null
  response_revision: number | null
  question_type: 'multiple_choice' | 'open_response'
  selected_option: number | null
  response_text: string | null
  score: number | null
  feedback: string | null
  graded_at: string | null
  is_draft?: boolean
}

type TestAnswersByQuestion = Record<string, TestAnswerDetail>

interface TestStudentRow {
  student_id: string
  name: string | null
  email: string
  status: 'not_started' | 'in_progress' | 'closed' | 'submitted' | 'returned'
  submitted_at: string | null
  last_activity_at: string | null
  points_earned: number
  points_possible: number
  percent: number | null
  graded_open_responses: number
  ungraded_open_responses: number
  answers: TestAnswersByQuestion
  focus_summary: TestFocusSummary | null
}

interface TestResultSummary {
  id: string
  title: string
}

interface TestResultsPayload {
  test: TestResultSummary
  questions: TestQuestionInfo[]
  students: TestStudentRow[]
}

type TestResultsResponsePayload = Omit<TestResultsPayload, 'test'> & {
  test?: TestResultSummary | null
}

interface GradeDraft {
  score: string
  feedback: string
  // Returned feedback is retained for grading; only the new composer text is editable.
  returnedFeedbackDraft?: string
}

interface SplitScoreInputProps {
  ariaLabel: string
  maxPoints: number
  value: string
  disabled?: boolean
  onChange: (value: string) => void
  onBlur: () => void
}

interface SaveState {
  canSave: boolean
  isSaving: boolean
  status: 'idle' | 'unsaved' | 'saving' | 'saved'
  testId: string
  studentId: string | null
}

interface StudentGradingMetrics {
  pointsEarned: number
  pointsPossible: number
  percent: number | null
  gradedOpenResponses: number
  ungradedOpenResponses: number
}

type ParsedScore =
  | { kind: 'empty' }
  | { kind: 'invalid' }
  | { kind: 'value'; value: number }

function normalizeFeedback(raw: string | null | undefined): string {
  return typeof raw === 'string' ? raw.trim() : ''
}

function parseScore(raw: string | null | undefined): ParsedScore {
  const trimmed = typeof raw === 'string' ? raw.trim() : ''
  if (!trimmed) return { kind: 'empty' }
  const parsed = Number(trimmed)
  if (!Number.isFinite(parsed)) return { kind: 'invalid' }
  return { kind: 'value', value: Math.round(parsed * 100) / 100 }
}

function areScoresEqual(left: string | undefined, right: string | undefined): boolean {
  const leftScore = parseScore(left)
  const rightScore = parseScore(right)
  return (
    leftScore.kind === rightScore.kind &&
    (leftScore.kind !== 'value' || leftScore.value === (rightScore as { value: number }).value)
  )
}

function areDraftsEqual(left: GradeDraft | undefined, right: GradeDraft | undefined): boolean {
  return areScoresEqual(left?.score, right?.score)
    && normalizeFeedback(left?.feedback) === normalizeFeedback(right?.feedback)
}

function rebaseGradeDraft(current: GradeDraft, previous: GradeDraft | undefined, fresh: GradeDraft): GradeDraft {
  const scoreChanged = !areScoresEqual(current.score, previous?.score)
  // Returned work has an append composer: an empty composer never edits sent feedback.
  const feedbackChanged = current.returnedFeedbackDraft !== undefined
    ? current.returnedFeedbackDraft.trim().length > 0
    : normalizeFeedback(current.feedback) !== normalizeFeedback(previous?.feedback)
  return {
    ...fresh,
    score: scoreChanged ? current.score : fresh.score,
    feedback: feedbackChanged ? current.feedback : fresh.feedback,
    ...(fresh.returnedFeedbackDraft !== undefined
      ? { returnedFeedbackDraft: feedbackChanged ? current.feedback : '' }
      : {}),
  }
}

function computeStudentGradingMetrics(
  status: TestStudentRow['status'],
  questions: TestQuestionInfo[],
  answers: TestAnswersByQuestion
): StudentGradingMetrics {
  const questionTypeById = new Map(questions.map((question) => [question.id, question.question_type]))
  const pointsPossible = questions.reduce((sum, question) => sum + Number(question.points || 0), 0)

  let pointsEarned = 0
  let gradedOpenResponses = 0
  let ungradedOpenResponses = 0

  for (const [questionId, answer] of Object.entries(answers)) {
    if (typeof answer.score === 'number') {
      pointsEarned += answer.score
    }

    if (questionTypeById.get(questionId) !== 'open_response') continue
    if (answer.is_draft || !answer.response_id) continue

    if (typeof answer.score === 'number') {
      gradedOpenResponses += 1
    } else {
      ungradedOpenResponses += 1
    }
  }

  return {
    pointsEarned,
    pointsPossible,
    percent: status === 'not_started' || pointsPossible <= 0
      ? null
      : (pointsEarned / pointsPossible) * 100,
    gradedOpenResponses,
    ungradedOpenResponses,
  }
}

function normalizeTestResultsPayload(data: TestResultsResponsePayload): TestResultsPayload {
  const test = readTestFromPayload<TestResultSummary>(data)
  if (!test) throw new Error('Failed to load test results')

  return {
    test,
    questions: data.questions,
    students: data.students,
  }
}

interface Props {
  testId: string
  selectedStudentId: string | null
  apiBasePath?: string
  refreshToken?: number
  resultsReader?: TestResultsReader
  onRegisterSaveHandler?: ((handler: (() => Promise<void>) | null) => void)
  onSaveStateChange?: ((state: SaveState) => void)
}

function formatPoints(value: number): string {
  return Number.isInteger(value) ? String(value) : value.toFixed(2)
}

function SplitScoreInput({
  ariaLabel,
  maxPoints,
  value,
  disabled = false,
  onChange,
  onBlur,
}: SplitScoreInputProps) {
  return (
    <div
      className={`flex h-9 overflow-hidden rounded-md border border-border ${
        disabled ? 'bg-surface-2' : 'bg-surface focus-within:ring-2 focus-within:ring-primary'
      }`}
    >
      <input
        type="number"
        min="0"
        max={String(maxPoints)}
        step="0.25"
        value={value}
        disabled={disabled}
        aria-label={ariaLabel}
        onChange={(event) => onChange(event.target.value)}
        onBlur={onBlur}
        className="min-w-0 flex-1 border-0 bg-transparent px-2 text-center text-sm text-text-default [appearance:textfield] [&::-webkit-inner-spin-button]:appearance-none [&::-webkit-outer-spin-button]:appearance-none focus:outline-none disabled:cursor-not-allowed"
      />
      <span className="flex min-w-8 items-center justify-center border-l border-border bg-surface-2 px-1.5 text-xs text-text-muted">
        {formatPoints(maxPoints)}
      </span>
    </div>
  )
}

const AUTOSAVE_DELAY_MS = 1200
const GRADE_BOX_HEIGHT_PX = 36

function buildGradeDrafts(payload: TestResultsPayload): Record<string, GradeDraft> {
  const drafts: Record<string, GradeDraft> = {}
  for (const student of payload.students || []) {
    for (const answer of Object.values(student.answers || {})) {
      if (answer.is_draft || !answer.response_id) continue
      drafts[answer.response_id] = {
        score: answer.score != null ? String(answer.score) : '',
        feedback: answer.feedback || '',
        ...(student.status === 'returned' ? { returnedFeedbackDraft: '' } : {}),
      }
    }
  }
  return drafts
}

export function TestStudentGradingPanel({
  testId,
  selectedStudentId,
  apiBasePath = '/api/teacher/tests',
  refreshToken = 0,
  resultsReader,
  onRegisterSaveHandler,
  onSaveStateChange,
}: Props) {
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [results, setResults] = useState<TestResultsPayload | null>(null)
  const [gradeDrafts, setGradeDrafts] = useState<Record<string, GradeDraft>>({})
  const [persistedDrafts, setPersistedDrafts] = useState<Record<string, GradeDraft>>({})
  const [savingAll, setSavingAll] = useState(false)
  const [savingStudentId, setSavingStudentId] = useState<string | null>(null)
  const [gradingError, setGradingError] = useState('')
  const [lastSavedStudentId, setLastSavedStudentId] = useState<string | null>(null)
  const [mutationRefreshToken, setMutationRefreshToken] = useState(0)
  const feedbackTextareaRefs = useRef<Record<string, HTMLTextAreaElement | null>>({})
  const conflictRetryCountRef = useRef(0)
  const ownResultsReader = useMemo(() => createTestResultsReader(), [])
  const reader = resultsReader ?? ownResultsReader
  const scope = useMemo(() => ({ apiBasePath, reader, testId }), [apiBasePath, reader, testId])
  const currentScopeRef = useRef(scope)
  currentScopeRef.current = scope
  const viewScope = useMemo(() => ({ scope, refreshToken, mutationRefreshToken }), [scope, refreshToken, mutationRefreshToken])
  const currentViewScopeRef = useRef(viewScope)
  currentViewScopeRef.current = viewScope
  const loadingViewScopeRef = useRef(viewScope)
  const loadRequestRef = useRef(0)
  const loadedScopeRef = useRef<object | null>(null)
  const latestDraftsRef = useRef({ gradeDrafts, persistedDrafts })
  latestDraftsRef.current = { gradeDrafts, persistedDrafts }
  const previousRefreshRef = useRef({ scope, refreshToken })
  const mountedRef = useRef(true)
  useEffect(() => {
    mountedRef.current = true
    return () => { mountedRef.current = false }
  }, [])
  useEffect(() => {
    setSavingAll(false)
    setSavingStudentId(null)
    setGradingError('')
    conflictRetryCountRef.current = 0
  }, [scope])

  useEffect(() => {
    const url = `${apiBasePath}/${testId}/results`
    // The workspace owns shared-reader mutation barriers. A standalone panel
    // owns its token boundary; StrictMode replay never advances it.
    if (!resultsReader && previousRefreshRef.current.scope === scope && previousRefreshRef.current.refreshToken !== refreshToken) {
      reader.invalidate(url)
    }
    previousRefreshRef.current = { scope, refreshToken }
    const requestId = ++loadRequestRef.current
    const generation = reader.generation(url)
    let disposed = false
    const isCurrent = (includeGeneration = true) => !disposed && currentViewScopeRef.current === viewScope
      && loadRequestRef.current === requestId && (!includeGeneration || reader.generation(url) === generation)
    loadingViewScopeRef.current = viewScope
    setLoading(true)
    setError('')
    async function load() {
      try {
        const response = await reader.read(url)
        if (!isCurrent()) return
        const data = response.data as TestResultsResponsePayload & { error?: string }
        if (!response.ok) throw new Error(data.error || 'Failed to load test results')
        const payload = normalizeTestResultsPayload(data)
        if (payload.test.id !== testId) throw new Error('Failed to load test results')
        setResults(payload)
        const nextDrafts = buildGradeDrafts(payload)
        const previous = latestDraftsRef.current
        if (loadedScopeRef.current === scope) {
          for (const [id, draft] of Object.entries(previous.gradeDrafts)) {
            if (nextDrafts[id]) {
              nextDrafts[id] = rebaseGradeDraft(draft, previous.persistedDrafts[id], nextDrafts[id])
            }
          }
        }
        setGradeDrafts(nextDrafts)
        setPersistedDrafts(buildGradeDrafts(payload))
        loadedScopeRef.current = scope
        setError('')
        setLastSavedStudentId(null)
        // Refreshes update read state, not mutation recovery. Keep a newer save
        // failure and its retry bound until an edit, save or scope change.
      } catch (loadError: any) {
        if (isCurrent()) setError(loadError.message || 'Failed to load test results')
      } finally {
        if (isCurrent(false)) setLoading(false)
      }
    }
    void load()
    return () => { disposed = true }
  }, [apiBasePath, reader, refreshToken, resultsReader, scope, testId, viewScope])

  const selectedStudent = useMemo(() => {
    if (!results || !selectedStudentId || loading || loadedScopeRef.current !== scope
      || loadingViewScopeRef.current !== viewScope) return null
    return results.students.find((student) => student.student_id === selectedStudentId) || null
  }, [loading, results, scope, selectedStudentId, viewScope])

  // Resolve the receipt only after its results arrive. A conflict refresh
  // can replace the responses without changing the selected roster row.
  // Check every status. Even an empty result can have been replaced by
  // a paper import since the roster was loaded.
  const responseIds = selectedStudent && Object.values(selectedStudent.answers)
    .flatMap(answer => answer.response_id ? [answer.response_id] : []).sort().join(',')
  const scanKey = selectedStudent && selectedStudentId && apiBasePath === '/api/teacher/tests'
    ? `${apiBasePath}/${encodeURIComponent(testId)}/students/${encodeURIComponent(selectedStudentId)}/paper?metadata=1` : null
  const [scanRetry, setScanRetry] = useState(0)
  const scanRequest = scanKey && selectedStudent && JSON.stringify([
    scanKey, refreshToken, scanRetry, selectedStudent.submitted_at,
    responseIds,
  ])
  const [loadedScan, setLoadedScan] = useState<{ key: string; scan: TeacherPaperMetadata | null; failed: boolean } | null>(null)
  // The first render after a student switch must not use the previous scan.
  const lookup = loadedScan?.key === scanRequest ? loadedScan : null
  const changedSubmission = lookup?.scan && 'changed' in lookup.scan
  const metadata = lookup?.scan && !('changed' in lookup.scan) ? lookup.scan : null
  const paperScan = metadata && !('retired' in metadata) ? metadata : null
  const [showPaper, setShowPaper] = useState(false)
  const [paperPage, setPaperPage] = useState(1)

  useEffect(() => {
    setLoadedScan(null)
    setShowPaper(false)
    setPaperPage(1)
    if (!scanKey || !scanRequest || responseIds === null) return
    let active = true
    void loadPaperScanMetadata(scanKey, true, responseIds)
      .then(scan => { if (active) setLoadedScan({ key: scanRequest, scan, failed: false }) })
      .catch(async () => {
        if (!active) return
        const onlineOnly = await confirmOnlineOnly(testId)
        if (active) setLoadedScan({ key: scanRequest, scan: null, failed: !onlineOnly })
      })
    return () => { active = false }
  }, [scanKey, scanRequest, testId, responseIds])

  const scanResults = useMemo(() => {
    if (!metadata || !selectedStudent || !results) return []
    const labels = metadata.questions
    if (!Array.isArray(labels) || labels.length !== results.questions.length ||
      results.questions.some((q, i) => labels[i]?.question_id !== q.id || !labels[i].question_text ||
        !Array.isArray(labels[i].options) || labels[i].options.length !== q.options.length)) return []
    return results.questions.map((question, i) => {
      const saved = selectedStudent.answers[question.id]
      return {
        ...question,
        ...labels[i],
        question_id: question.id,
        selected_option: saved?.selected_option ?? null,
        feedback: saved?.feedback ?? null,
        score: saved?.score ?? null,
        is_correct: question.question_type === 'multiple_choice' && question.correct_option !== null
          ? saved?.selected_option === question.correct_option : null,
      }
    })
  }, [metadata, results, selectedStudent])

  const checkingQuestions = !!scanRequest && !lookup
  const unverifiedQuestions = lookup?.failed || (!!metadata && !scanResults.length)
  const showWording = !checkingQuestions && !unverifiedQuestions

  const selectedGradableResponses = useMemo(() => {
    if (changedSubmission || !selectedStudent || !results) return [] as Array<{
      responseId: string
      responseRevision: number
      questionId: string
      maxPoints: number
      questionNumber: number
      questionType: 'multiple_choice' | 'open_response'
    }>

    return results.questions.flatMap((question, index) => {
      const answer = selectedStudent.answers[question.id]
      if (
        !answer ||
        answer.is_draft ||
        !answer.response_id ||
        !Number.isSafeInteger(answer.response_revision) ||
        Number(answer.response_revision) < 1
      ) return []

      return [{
        responseId: answer.response_id,
        responseRevision: Number(answer.response_revision),
        questionId: question.id,
        maxPoints: Number(question.points || 0),
        questionNumber: index + 1,
        questionType: question.question_type,
      }]
    })
  }, [changedSubmission, results, selectedStudent])

  const dirtyResponses = useMemo(() => {
    return selectedGradableResponses.filter((item) =>
      !areDraftsEqual(gradeDrafts[item.responseId], persistedDrafts[item.responseId])
    )
  }, [gradeDrafts, persistedDrafts, selectedGradableResponses])

  const dirtyValidationError = useMemo(() => {
    for (const item of dirtyResponses) {
      const draft = gradeDrafts[item.responseId]
      const score = parseScore(draft?.score)
      const feedback = normalizeFeedback(draft?.feedback)

      if (score.kind === 'invalid') {
        return `Q${item.questionNumber}: score must be a valid number`
      }
      if (score.kind === 'value' && (score.value < 0 || score.value > item.maxPoints)) {
        return `Q${item.questionNumber}: score must be between 0 and ${item.maxPoints}`
      }
      const hasCommentDraft = draft?.returnedFeedbackDraft === undefined
        ? feedback.length > 0
        : draft.returnedFeedbackDraft.trim().length > 0
      if (item.questionType === 'open_response' && score.kind === 'empty' && hasCommentDraft) {
        return `Q${item.questionNumber}: enter a score or clear feedback`
      }
    }
    return ''
  }, [dirtyResponses, gradeDrafts])

  function updateDraft(responseId: string, updates: Partial<GradeDraft>) {
    conflictRetryCountRef.current = 0
    setGradingError('')
    setGradeDrafts((prev) => {
      const draft: GradeDraft = {
        ...(prev[responseId] ?? { score: '', feedback: '' }),
        ...updates,
      }
      if (prev[responseId]?.returnedFeedbackDraft !== undefined && updates.feedback !== undefined) {
        draft.returnedFeedbackDraft = updates.feedback
        draft.feedback = updates.feedback.trim()
          ? updates.feedback
          : persistedDrafts[responseId]?.feedback ?? ''
      }
      return { ...prev, [responseId]: draft }
    })
  }

  function autoResizeFeedbackTextarea(textarea: HTMLTextAreaElement | null) {
    if (!textarea) return
    textarea.style.height = `${GRADE_BOX_HEIGHT_PX}px`
    if (!textarea.value) return
    const measuredHeight = textarea.scrollHeight
    const nextHeight =
      measuredHeight > GRADE_BOX_HEIGHT_PX + 2
        ? measuredHeight
        : GRADE_BOX_HEIGHT_PX
    textarea.style.height = `${nextHeight}px`
  }

  const saveAllGrades = useCallback(async () => {
    if (!selectedStudent || dirtyResponses.length === 0) return
    const isCurrentSave = () => mountedRef.current && currentScopeRef.current === scope
    const saveViewScope = currentViewScopeRef.current
    let invalidatedResults = false
    if (dirtyValidationError) {
      setGradingError(dirtyValidationError)
      return
    }

    setGradingError('')
    setSavingAll(true)
    setSavingStudentId(selectedStudent.student_id)
    setLastSavedStudentId(null)
    try {
      const canonicalDraftsByResponseId = new Map<string, GradeDraft>()
      const submittedDraftsByResponseId = new Map<string, GradeDraft>()
      const updatedAnswersByQuestionId = new Map<
        string,
        Pick<TestAnswerDetail, 'score' | 'feedback' | 'graded_at' | 'response_revision'>
      >()
      const gradesPayload: Array<Record<string, unknown>> = []

      for (const item of dirtyResponses) {
        const draft = gradeDrafts[item.responseId]
        submittedDraftsByResponseId.set(item.responseId, {
          score: draft?.score ?? '',
          feedback: draft?.feedback ?? '',
        })
        const score = parseScore(draft?.score)
        const normalizedFeedback = normalizeFeedback(draft?.feedback)
        if (score.kind === 'invalid') {
          throw new Error(`Q${item.questionNumber}: score must be a valid number`)
        }
        const payload =
          score.kind === 'empty'
            ? {
                question_id: item.questionId,
                response_id: item.responseId,
                expected_response_revision: item.responseRevision,
                clear_grade: true,
              }
            : item.questionType === 'open_response'
              ? {
                  question_id: item.questionId,
                  response_id: item.responseId,
                  expected_response_revision: item.responseRevision,
                  score: score.value,
                  feedback: normalizedFeedback,
                }
              : {
                  question_id: item.questionId,
                  response_id: item.responseId,
                  expected_response_revision: item.responseRevision,
                  score: score.value,
                }

        gradesPayload.push(payload)

        const savedScore =
          score.kind === 'value'
            ? score.value
            : null
        const savedFeedback =
          score.kind === 'empty'
            ? ''
            : item.questionType === 'open_response'
              ? normalizedFeedback
              : ''
        const savedGradedAt = score.kind === 'empty' ? null : new Date().toISOString()

        canonicalDraftsByResponseId.set(item.responseId, {
          score: savedScore == null ? '' : String(savedScore),
          feedback: savedFeedback,
        })
        updatedAnswersByQuestionId.set(item.questionId, {
          score: savedScore,
          feedback: item.questionType === 'open_response' ? savedFeedback || null : null,
          graded_at: savedGradedAt,
          response_revision: item.responseRevision,
        })
      }

      const res = await fetch(`${apiBasePath}/${testId}/students/${selectedStudent.student_id}/grades`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ grades: gradesPayload }),
      })
      const data = await res.json()
      if (!isCurrentSave()) return
      if (!res.ok && res.status === 409) {
        const shouldRetryAutomatically = conflictRetryCountRef.current === 0
        conflictRetryCountRef.current += 1
        const resultsUrl = `${apiBasePath}/${testId}/results`
        reader.invalidate(resultsUrl)
        invalidatedResults = true
        const generation = reader.generation(resultsUrl)
        loadRequestRef.current += 1
        const refreshResponse = await reader.read(resultsUrl)
        if (!isCurrentSave() || reader.generation(resultsUrl) !== generation) return
        const refreshData = refreshResponse.data as TestResultsResponsePayload & { error?: string }
        if (!refreshResponse.ok) {
          throw new Error(refreshData.error || 'Failed to reload grades after a conflict')
        }
        const refreshedResults = normalizeTestResultsPayload(
          refreshData as TestResultsResponsePayload,
        )
        if (refreshedResults.test.id !== testId) throw new Error('Failed to reload grades after a conflict')
        setError('')
        if (currentViewScopeRef.current === saveViewScope) setLoading(false)
        const refreshedDrafts = buildGradeDrafts(refreshedResults)
        setResults(refreshedResults)
        setPersistedDrafts(refreshedDrafts)
        setGradeDrafts((currentDrafts) => {
          const next = { ...refreshedDrafts }
          for (const [responseId, currentDraft] of Object.entries(currentDrafts)) {
            if (
              submittedDraftsByResponseId.has(responseId)
              || !areDraftsEqual(currentDraft, persistedDrafts[responseId])
            ) {
              next[responseId] = {
                ...currentDraft,
                ...(currentDraft.returnedFeedbackDraft !== undefined
                  && !currentDraft.returnedFeedbackDraft.trim()
                  ? { feedback: refreshedDrafts[responseId]?.feedback ?? '' }
                  : {}),
              }
            }
          }
          return next
        })
        setLastSavedStudentId(null)
        setGradingError(
          shouldRetryAutomatically
            ? ''
            : 'Grades changed again. Your edits are preserved; review them and try saving again.',
        )
        return
      }
      if (!res.ok) throw new Error(data.error || 'Failed to save grades')
      reader.invalidate(`${apiBasePath}/${testId}/results`)
      invalidatedResults = true
      loadRequestRef.current += 1
      if (currentViewScopeRef.current === saveViewScope) setLoading(false)

      const savedRevisionByResponseId = new Map<string, number>()
      if (Array.isArray(data.responses)) {
        for (const response of data.responses) {
          const responseId = typeof response?.id === 'string' ? response.id : ''
          const revision = response?.revision
          if (responseId && Number.isSafeInteger(revision) && revision >= 1) {
            savedRevisionByResponseId.set(responseId, revision)
          }
        }
      }
      for (const item of dirtyResponses) {
        const savedRevision = savedRevisionByResponseId.get(item.responseId)
        if (savedRevision === undefined) {
          throw new Error('Failed to refresh saved response revisions')
        }
        const answerUpdate = updatedAnswersByQuestionId.get(item.questionId)
        if (answerUpdate) answerUpdate.response_revision = savedRevision
      }

      if (canonicalDraftsByResponseId.size > 0) {
        setGradeDrafts((prev) => {
          const next = { ...prev }
          for (const [responseId, draft] of canonicalDraftsByResponseId) {
            const current = next[responseId]
            const submitted = submittedDraftsByResponseId.get(responseId)
            if (current?.returnedFeedbackDraft !== undefined) {
              const hasNewerComment = current.returnedFeedbackDraft.trim().length > 0
                && current.returnedFeedbackDraft !== submitted?.feedback
              next[responseId] = {
                score: current.score === submitted?.score ? draft.score : current.score,
                feedback: hasNewerComment ? current.feedback : draft.feedback,
                returnedFeedbackDraft: hasNewerComment ? current.returnedFeedbackDraft : '',
              }
            } else if (areDraftsEqual(current, submitted)) {
              next[responseId] = draft
            }
          }
          return next
        })
        setPersistedDrafts((prev) => {
          const next = { ...prev }
          for (const [responseId, draft] of canonicalDraftsByResponseId) {
            next[responseId] = draft
          }
          return next
        })
      }

      let rowUpdateDetail: TeacherTestGradingRowUpdatedEventDetail | null = null
      if (updatedAnswersByQuestionId.size > 0 && results) {
        const updatedAnswers: TestAnswersByQuestion = { ...selectedStudent.answers }
        let didUpdate = false
        for (const [questionId, answerUpdate] of updatedAnswersByQuestionId) {
          const current = updatedAnswers[questionId]
          if (!current) continue
          updatedAnswers[questionId] = {
            ...current,
            ...answerUpdate,
          }
          didUpdate = true
        }

        if (didUpdate) {
          const metrics = computeStudentGradingMetrics(selectedStudent.status, results.questions, updatedAnswers)
          rowUpdateDetail = {
            testId,
            studentId: selectedStudent.student_id,
            ...metrics,
          }

          setResults((prev) => {
            if (!prev) return prev
            return {
              ...prev,
              students: prev.students.map((student) => {
                if (student.student_id !== selectedStudent.student_id) return student
                return {
                  ...student,
                  answers: updatedAnswers,
                  points_earned: metrics.pointsEarned,
                  points_possible: metrics.pointsPossible,
                  percent: metrics.percent,
                  graded_open_responses: metrics.gradedOpenResponses,
                  ungraded_open_responses: metrics.ungradedOpenResponses,
                }
              }),
            }
          })
        }
      }

      if (rowUpdateDetail) {
        window.dispatchEvent(
          new CustomEvent<TeacherTestGradingRowUpdatedEventDetail>(
            TEACHER_TEST_GRADING_ROW_UPDATED_EVENT,
            { detail: rowUpdateDetail }
          )
        )
      }
      conflictRetryCountRef.current = 0
      setLastSavedStudentId(selectedStudent.student_id)
    } catch (saveError: any) {
      if (isCurrentSave()) setGradingError(saveError.message || 'Failed to save grades')
    } finally {
      if (isCurrentSave()) {
        setSavingAll(false)
        setSavingStudentId(null)
        if (currentViewScopeRef.current === saveViewScope) setLoading(false)
        else if (invalidatedResults) setMutationRefreshToken((previous) => previous + 1)
      }
    }
  }, [
    apiBasePath,
    dirtyResponses,
    dirtyValidationError,
    gradeDrafts,
    persistedDrafts,
    reader,
    scope,
    results,
    selectedStudent,
    testId,
  ])

  const flushAutosave = useCallback(() => {
    if (!selectedStudent || savingAll) return
    if (dirtyResponses.length === 0 || dirtyValidationError || gradingError) return
    void saveAllGrades()
  }, [dirtyResponses.length, dirtyValidationError, gradingError, saveAllGrades, savingAll, selectedStudent])

  useEffect(() => {
    if (!selectedStudent || savingAll) return
    if (dirtyResponses.length === 0 || dirtyValidationError || gradingError) return

    const timeoutId = window.setTimeout(() => {
      void saveAllGrades()
    }, AUTOSAVE_DELAY_MS)

    return () => {
      window.clearTimeout(timeoutId)
    }
  }, [
    dirtyResponses,
    dirtyValidationError,
    gradingError,
    saveAllGrades,
    savingAll,
    selectedStudent,
  ])

  useEffect(() => {
    if (!selectedStudent || !results) return
    for (const question of results.questions) {
      if (question.question_type !== 'open_response') continue
      const answer = selectedStudent.answers[question.id]
      if (!answer?.response_id || answer.is_draft) continue
      autoResizeFeedbackTextarea(feedbackTextareaRefs.current[answer.response_id])
    }
  }, [gradeDrafts, results, selectedStudent])

  useEffect(() => {
    onRegisterSaveHandler?.(selectedStudent ? saveAllGrades : null)
    return () => {
      onRegisterSaveHandler?.(null)
    }
  }, [onRegisterSaveHandler, saveAllGrades, selectedStudent])

  useEffect(() => {
    const statusStudentId = savingAll && savingStudentId
      ? savingStudentId
      : dirtyResponses.length > 0
        ? selectedStudent?.student_id ?? null
        : lastSavedStudentId
    const status: SaveState['status'] = savingAll
      ? 'saving'
      : dirtyResponses.length > 0
        ? 'unsaved'
        : lastSavedStudentId
          ? 'saved'
          : 'idle'

    onSaveStateChange?.({
      canSave: !!selectedStudent && dirtyResponses.length > 0 && !dirtyValidationError && !savingAll,
      isSaving: savingAll,
      status,
      testId,
      studentId: statusStudentId,
    })
  }, [
    dirtyResponses.length,
    dirtyValidationError,
    lastSavedStudentId,
    onSaveStateChange,
    savingAll,
    savingStudentId,
    selectedStudent,
    testId,
  ])

  if (changedSubmission) {
    return <div role="alert" className="space-y-2 p-4">
      <p className="text-sm text-warning">This submission changed while the results were loading.</p>
      <Button variant="secondary" onClick={() => {
        reader.invalidate(`${apiBasePath}/${testId}/results`)
        setMutationRefreshToken(n => n + 1)
      }}>Reload results</Button>
    </div>
  }

  if (loading || loadingViewScopeRef.current !== viewScope) {
    return (
      <div className="flex justify-center py-6">
        <Spinner />
      </div>
    )
  }

  if (error) {
    return <div className="p-4 text-sm text-danger">{error}</div>
  }

  if (!results) {
    return <div className="p-4 text-sm text-text-muted">No test data available.</div>
  }

  return (
    <div className="space-y-4 p-4">
      {gradingError && (
        <p className="rounded-md bg-danger-bg px-3 py-2 text-xs text-danger">{gradingError}</p>
      )}
      {dirtyValidationError && (
        <p className="rounded-md bg-danger-bg px-3 py-2 text-xs text-danger">{dirtyValidationError}</p>
      )}
      {!selectedStudent ? (
        <p className="text-sm text-text-muted">Select a student from the grading table to review responses.</p>
      ) : (
        <div className="space-y-4">
          {checkingQuestions && <p role="status" className="text-sm text-text-muted">Checking question wording…</p>}
          {unverifiedQuestions && <div role="alert" className="flex flex-wrap items-center gap-2 text-sm text-warning">
            Couldn’t verify the questions for this submission. Question text and choices are hidden.
            <Button variant="secondary" size="sm" onClick={() => setScanRetry(n => n + 1)}>Retry question lookup</Button>
          </div>}
          {paperScan && <div className="flex flex-wrap gap-2">
            <Button variant="secondary" aria-expanded={showPaper} aria-controls="paper-scan-preview" onClick={() => setShowPaper(open => !open)}>{showPaper ? 'Hide scanned answer sheets' : 'View scanned answer sheets'}</Button>
            {scanResults.length > 0 && <div className="hidden flex-wrap gap-2 lg:flex">
              <MarkedScanViewer key={paperScan.url} scan={paperScan} results={scanResults} teacher />
              <MarkedScanViewer key={paperScan.url + '-preview'} scan={paperScan} results={scanResults} preview />
            </div>}
          </div>}
          <div className="flex flex-wrap items-start gap-4">
          {paperScan && showPaper && <section id="paper-scan-preview" aria-label="Scanned answer sheets" className="min-w-0 flex-[1_1_270px] space-y-2 rounded-control border border-border p-3">
            <div className="flex flex-wrap items-center gap-2">
              <Button variant="secondary" disabled={paperPage <= 1} onClick={() => setPaperPage(page => page - 1)}>Previous page</Button>
              <span className="text-sm text-text-default" role="status">Page {paperPage} of {paperScan.page_count}</span>
              <Button variant="secondary" disabled={paperPage >= paperScan.page_count} onClick={() => setPaperPage(page => page + 1)}>Next page</Button>
            </div>
            <div className="flex flex-wrap gap-1">{Array.from({ length: paperScan.page_count }, (_, index) => <Button key={index} variant={paperPage === index + 1 ? 'primary' : 'ghost'} aria-pressed={paperPage === index + 1} onClick={() => setPaperPage(index + 1)}>Page {index + 1}</Button>)}</div>
            <a className="inline-flex min-h-11 items-center text-sm text-primary underline" href={`${paperScan.url}${paperScan.url.includes('?') ? '&' : '?'}page=${paperPage}`} target="_blank" rel="noreferrer">Open page {paperPage} in a new tab</a>
            {scanResults.length > 0 ? (
              <GradingScanPage url={`${paperScan.url}${paperScan.url.includes('?') ? '&' : '?'}page=${paperPage}`} number={paperPage} results={scanResults} />
            ) : (
              <iframe title={`Scanned answer sheet, page ${paperPage}`} src={`${paperScan.url}${paperScan.url.includes('?') ? '&' : '?'}page=${paperPage}#toolbar=0&navpanes=0&view=FitH`} className="aspect-[17/22] h-auto w-full rounded-control border border-border" />
            )}
          </section>}
          <div className="min-w-0 flex-[1_1_300px] space-y-4">
          {results.questions.map((liveQuestion, index) => {
            const question = scanResults[index] ?? liveQuestion
            const answer = selectedStudent.answers[question.id]
            const points = Number(question.points || 0)

            if (question.question_type === 'multiple_choice') {
              const responseId = answer?.response_id || null
              const isGradeEditable = !!responseId && !answer?.is_draft
              const selectedOption =
                normalizeMultipleChoiceOptionIndex(answer?.selected_option, question.options.length)

              return (
                <div key={question.id} className="space-y-2 py-1">
                  <p className="inline-flex items-center rounded bg-primary/10 pl-0 pr-2 py-1 text-sm font-bold text-primary">
                    Q{index + 1} MC
                    {answer?.is_draft ? ' · Draft' : ''}
                    {selectedOption == null ? ' · No answer' : ''}
                  </p>
                  {showWording && <QuestionMarkdown content={question.question_text} />}
                  <div className="grid grid-cols-[minmax(0,1fr)_76px] items-start gap-2">
                    {showWording ? <MultipleChoiceOptionReview
                      options={question.options}
                      selectedOption={selectedOption}
                      correctOption={question.correct_option}
                    /> : <span className="text-sm text-text-muted">{selectedOption === null ? 'No answer' : `Selected option ${selectedOption + 1}`}</span>}
                    <SplitScoreInput
                      ariaLabel={`Q${index + 1} score`}
                      maxPoints={points}
                      value={responseId ? (gradeDrafts[responseId]?.score ?? '') : ''}
                      disabled={!isGradeEditable}
                      onChange={(value) => {
                        if (!responseId) return
                        updateDraft(responseId, { score: value })
                      }}
                      onBlur={flushAutosave}
                    />
                  </div>
                  {!answer ? (
                    <p className="text-sm text-text-muted">No response submitted.</p>
                  ) : answer.is_draft || !responseId ? (
                    <p className="text-sm text-warning">
                      Draft response (autosaved, not submitted). Grading unlocks after submission.
                    </p>
                  ) : null}
                </div>
              )
            }

            const responseId = answer?.response_id || null
            const isGradeEditable = !!responseId && !answer?.is_draft

            return (
              <div key={question.id} className="space-y-2 py-1">
                <p className="inline-flex items-center rounded bg-primary/10 pl-0 pr-2 py-1 text-sm font-bold text-primary">
                  Q{index + 1} {question.response_monospace ? 'Code' : 'Open'}
                </p>
                {showWording && <QuestionMarkdown content={question.question_text} />}
                <div className="min-h-[64px] rounded-md bg-surface-2 px-2 py-2 text-sm text-text-default">
                  {question.response_monospace ? (
                    <pre className="max-w-full overflow-x-auto font-mono leading-6" style={{ tabSize: 4 }}>
                      {answer?.response_text || 'No response'}
                    </pre>
                  ) : (
                    <p className="whitespace-pre-wrap">{answer?.response_text || 'No response'}</p>
                  )}
                </div>

                {selectedStudent.status === 'returned' && answer?.feedback ? (
                  <p className="whitespace-pre-wrap text-sm text-text-muted">{answer.feedback}</p>
                ) : null}
                {!answer ? (
                  <p className="text-sm text-text-muted">No response submitted.</p>
                ) : answer.is_draft || !responseId ? (
                  <p className="text-sm text-warning">
                    Draft response (autosaved, not submitted). Grading unlocks after submission.
                  </p>
                ) : (
                  <div className="grid gap-2 grid-cols-[minmax(0,1fr)_76px]">
                    <textarea
                      ref={(element) => {
                        feedbackTextareaRefs.current[responseId!] = element
                        autoResizeFeedbackTextarea(element)
                      }}
                      value={gradeDrafts[responseId]?.returnedFeedbackDraft ?? gradeDrafts[responseId]?.feedback ?? ''}
                      onChange={(event) =>
                        {
                          updateDraft(responseId!, { feedback: event.target.value })
                          autoResizeFeedbackTextarea(event.currentTarget)
                        }
                      }
                      onBlur={flushAutosave}
                      rows={1}
                      className="h-9 w-full overflow-hidden resize-none rounded-md border border-border bg-surface px-3 py-1 text-base leading-tight text-text-default focus:outline-none focus:ring-2 focus:ring-primary"
                      placeholder="Leave a comment..."
                    />
                    <SplitScoreInput
                      ariaLabel={`Q${index + 1} score`}
                      maxPoints={points}
                      value={gradeDrafts[responseId]?.score ?? ''}
                      onChange={(value) => updateDraft(responseId!, { score: value })}
                      onBlur={flushAutosave}
                    />
                  </div>
                )}
              </div>
            )
          })}
          </div>
          </div>
        </div>
      )}
    </div>
  )
}
