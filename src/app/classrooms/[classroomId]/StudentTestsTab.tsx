'use client'

import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { ChevronLeft, ClockAlert, LogOut, Maximize } from 'lucide-react'
import {
  ExamDocumentWorkspace,
  type ExamDocumentItem,
} from '@/components/ExamDocumentWorkspace'
import { useStudentNotifications } from '@/components/StudentNotificationsProvider'
import { Spinner } from '@/components/Spinner'
import {
  getTestExitCount,
  mergeTestFocusSummaries,
} from '@/lib/tests'
import { blockExamBrowserFind } from '@/lib/exam-mode-browser-find'
import { observeExamDocuments } from '@/lib/exam-mode-documents'
import type { OnClassroomTabContentSettled } from '@/lib/classroom-ux-metrics'
import { fetchJSONWithCache, invalidateCachedJSON } from '@/lib/request-cache'
import { StudentTestForm } from '@/components/StudentTestForm'
import { StudentTestResults } from '@/components/StudentTestResults'
import { Button, Card, ConfirmDialog, PageContent, PageHeading, PageLayout, PageStack, PageState } from '@/ui'
import { StudentTestListItem } from '@/components/StudentTestListItem'
import { getStudentTestPresentation } from '@/lib/student-test-presentation'
import { readTestFromPayload, readTestsFromPayload } from '@/lib/test-api-contract'
import { isTestScheduledForFuture, listVisibleStudentTests } from '@/lib/test-scheduling'
import { getTodayInToronto, toTorontoStartOfDayIso } from '@/lib/timezone'
import { addDaysToDateString } from '@/lib/date-string'
import {
  STUDENT_TEST_EXAM_MODE_CHANGE_EVENT,
  STUDENT_TEST_ROUTE_EXIT_ATTEMPT_EVENT,
} from '@/lib/events'
import { getTestDocumentImageType, isPdfTestDocument, normalizeTestDocuments } from '@/lib/test-documents'
import {
  createExamIncidentState,
  EXAM_FOCUS_LOSS_GRACE_MS,
  reduceExamIncident,
  type ExamIncidentEffect,
  type ExamIncidentEvent,
  type ExamIncidentState,
} from '@/lib/exam-mode-incidents'
import type {
  Classroom,
  TestFocusSummary,
  TestAssessmentQuestion,
  StudentTestStatus,
  StudentTestView,
  TestResponseDraftValue,
} from '@/types'

interface Props {
  classroom: Classroom
  studentId?: string
  isActive?: boolean
  onContentSettled?: OnClassroomTabContentSettled
  selectedTestId?: string | null
}

interface RouteExitAttemptDetail {
  classroomId?: string
  source?: string
  metadata?: Record<string, unknown> | null
  dedupe?: boolean
}

interface RemoteClosureNotice {
  title: string
  description: string
}

interface StudentTestSessionStatusSummary {
  id: string
  status: 'draft' | 'active' | 'closed'
  assessment_type: 'test'
  student_status: StudentTestStatus
  returned_at: string | null
}

interface StudentTestSessionStatusResponse {
  test?: StudentTestSessionStatusSummary
  student_status: StudentTestStatus
  returned_at: string | null
  can_continue: boolean
  message: string | null
}

interface StudentTestListResponse {
  tests?: StudentTestView[]
}

interface StudentTestDetailResponse {
  draft_revision?: number | null
  test?: StudentTestView
  questions?: TestAssessmentQuestion[]
  student_responses?: Record<string, number | TestResponseDraftValue>
  student_status?: StudentTestStatus
  focus_summary?: TestFocusSummary | null
}

type FullscreenCapableElement = HTMLElement & {
  requestFullscreen?: () => Promise<void>
}

function formatDuration(totalSeconds: number): string {
  const safe = Math.max(0, Math.round(totalSeconds))
  if (safe < 60) return `${safe}s`
  if (safe < 3600) return `${Math.floor(safe / 60)}m`
  return `${Math.floor(safe / 3600)}h`
}

function createFocusSessionId(): string {
  return `focus_${Date.now()}_${Math.random().toString(36).slice(2, 10)}`
}

function createExamTelemetryId(prefix: 'incident' | 'event'): string {
  const randomId = typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
    ? crypto.randomUUID()
    : `${Date.now()}_${Math.random().toString(36).slice(2, 10)}`
  return `${prefix}_${randomId}`
}

function formatPointsTotal(points: number): string {
  const rounded = Math.round(points * 100) / 100
  const formatted = Number.isInteger(rounded)
    ? String(rounded)
    : rounded.toFixed(2).replace(/0+$/, '').replace(/\.$/, '')
  const unit = Math.abs(rounded) === 1 ? 'pt' : 'pts'
  return `${formatted} ${unit} total`
}

function formatTestOverviewLabel(questions: TestAssessmentQuestion[]): string {
  const questionCount = questions.length
  const totalPoints = questions.reduce((sum, question) => {
    const points = Number(question.points ?? 0)
    return Number.isFinite(points) ? sum + points : sum
  }, 0)
  const questionLabel = `${questionCount} question${questionCount === 1 ? '' : 's'}`
  return `${questionLabel} · ${formatPointsTotal(totalPoints)}`
}

function isFullscreenActive(): boolean {
  return typeof document !== 'undefined' && Boolean(document.fullscreenElement)
}

function isFullscreenApiSupported(): boolean {
  if (typeof document === 'undefined') return false
  const fullscreenElement = document.documentElement as FullscreenCapableElement
  return typeof fullscreenElement?.requestFullscreen === 'function'
}

function isMobileBrowserWithoutFullscreen(): boolean {
  if (typeof window === 'undefined' || typeof document === 'undefined') return false
  if (isFullscreenApiSupported()) return false

  const maxTouchPoints = window.navigator?.maxTouchPoints ?? 0
  const hasCoarsePointer =
    typeof window.matchMedia === 'function' && window.matchMedia('(pointer: coarse)').matches
  const hasTouchInput = maxTouchPoints > 0 || hasCoarsePointer
  const compactViewport = Math.min(window.innerWidth, window.innerHeight) <= 1024

  return hasTouchInput && compactViewport
}

const EXAM_WINDOW_COMPLIANCE_GRACE_MS = 750
const SESSION_STATUS_EVENT_BURST_MS = 750
const EXAM_FOCUS_EVENT_QUEUE_TIMEOUT_MS = 4_000
const EXAM_WINDOW_MIN_WIDTH_RATIO = 0.92
const EXAM_WINDOW_MIN_HEIGHT_RATIO = 0.88
const EXAM_LOCK_OVERLAY_ENABLED = true
const EXAM_FORM_INTERACTION_RESIZE_SUPPRESSION_MS = 1500
const DOCS_EXIT_SUPPRESSION_WINDOW_MS = 1200
const UNSUPPRESSED_ROUTE_EXIT_SOURCES = new Set([
  'tab_navigation',
  'home_navigation',
])
const EXAM_LIFECYCLE_EXIT_SOURCES = new Set([
  'beforeunload',
  'pagehide',
  'component_unmount',
])

type ExamWindowComplianceSnapshot = {
  isFullscreen: boolean
  isCompliant: boolean
  widthRatio: number
  heightRatio: number
  innerWidth: number
  innerHeight: number
  availWidth: number
  availHeight: number
}

function getExamWindowComplianceSnapshot(): ExamWindowComplianceSnapshot {
  if (typeof window === 'undefined' || typeof document === 'undefined') {
    return {
      isFullscreen: false,
      isCompliant: true,
      widthRatio: 1,
      heightRatio: 1,
      innerWidth: 0,
      innerHeight: 0,
      availWidth: 0,
      availHeight: 0,
    }
  }

  const isFullscreen = isFullscreenActive()
  const innerWidth = window.innerWidth
  const innerHeight = window.innerHeight
  const availWidth = window.screen?.availWidth || innerWidth
  const availHeight = window.screen?.availHeight || innerHeight
  const widthRatio = availWidth > 0 ? innerWidth / availWidth : 1
  const heightRatio = availHeight > 0 ? innerHeight / availHeight : 1
  const mobileFullscreenFallback = isMobileBrowserWithoutFullscreen()

  return {
    isFullscreen,
    isCompliant:
      isFullscreen ||
      mobileFullscreenFallback ||
      (widthRatio >= EXAM_WINDOW_MIN_WIDTH_RATIO && heightRatio >= EXAM_WINDOW_MIN_HEIGHT_RATIO),
    widthRatio,
    heightRatio,
    innerWidth,
    innerHeight,
    availWidth,
    availHeight,
  }
}

function settleFocusEventWithinQueueTimeout(request: Promise<void>): Promise<void> {
  return new Promise((resolve) => {
    let settled = false
    const timeoutId = window.setTimeout(() => {
      settled = true
      resolve()
    }, EXAM_FOCUS_EVENT_QUEUE_TIMEOUT_MS)

    const finish = () => {
      if (settled) return
      settled = true
      window.clearTimeout(timeoutId)
      resolve()
    }
    request.then(finish, finish)
  })
}

function extractAllowedDocLinks(questions: TestAssessmentQuestion[]): ExamDocumentItem[] {
  const markdownLinkPattern = /\[([^\]]+)\]\((https?:\/\/[^\s)]+)\)/g
  const plainUrlPattern = /\bhttps?:\/\/[^\s)]+/g
  const linksByUrl = new Map<string, ExamDocumentItem>()

  for (const question of questions) {
    const text = question.question_text || ''

    for (const match of text.matchAll(markdownLinkPattern)) {
      const title = (match[1] || '').trim()
      const url = (match[2] || '').trim()
      if (!url || linksByUrl.has(url)) continue
      linksByUrl.set(url, { id: url, title: title || url, source: 'link', url })
    }

    for (const match of text.matchAll(plainUrlPattern)) {
      const url = (match[0] || '').trim()
      if (!url || linksByUrl.has(url)) continue
      linksByUrl.set(url, { id: url, title: url, source: 'link', url })
    }
  }

  return Array.from(linksByUrl.values())
}

function getRemoteClosureDescription(
  studentStatus: StudentTestStatus | 'unavailable',
  message?: string | null
): string {
  if (message?.trim()) return message
  if (studentStatus === 'can_view_results') {
    return 'Your current work has been submitted. Results are now available from the tests list.'
  }
  if (studentStatus === 'responded') {
    return 'Your current work has been submitted.'
  }
  return 'This test is no longer available.'
}

export function StudentTestsTab({
  classroom,
  studentId,
  isActive = true,
  onContentSettled,
  selectedTestId: requestedTestId = null,
}: Props) {
  const notifications = useStudentNotifications()
  const [tests, setTests] = useState<StudentTestView[]>([])
  const [loading, setLoading] = useState(true)
  const [loadedTestsScope, setLoadedTestsScope] = useState<string | null>(null)
  const [listErrorState, setListErrorState] = useState<{ scope: string; message: string } | null>(null)
  const [selectedTestId, setSelectedTestId] = useState<string | null>(null)
  const [focusSummary, setFocusSummary] = useState<TestFocusSummary | null>(null)
  const [selectedTest, setSelectedTest] = useState<{
    test: StudentTestView
    questions: TestAssessmentQuestion[]
    draftRevision?: number | null
    studentResponses: Record<string, number | TestResponseDraftValue>
  } | null>(null)
  const [startedTestId, setStartedTestId] = useState<string | null>(null)
  const [loadingTest, setLoadingTest] = useState(false)
  const [startingTestId, setStartingTestId] = useState<string | null>(null)
  const [startError, setStartError] = useState('')
  const [detailError, setDetailError] = useState(false)
  const [showStartTestConfirm, setShowStartTestConfirm] = useState(false)
  const [pendingStartTestId, setPendingStartTestId] = useState<string | null>(null)
  const [isFullscreen, setIsFullscreen] = useState(false)
  const [isWindowCompliantNow, setIsWindowCompliantNow] = useState(true)
  const [isWindowCompliantStable, setIsWindowCompliantStable] = useState(true)
  const [activeDoc, setActiveDoc] = useState<ExamDocumentItem | null>(null)
  const [remoteClosureNotice, setRemoteClosureNotice] = useState<RemoteClosureNotice | null>(null)
  const [submissionReceiptTestId, setSubmissionReceiptTestId] = useState<string | null>(null)
  const selectedTestIdRef = useRef<string | null>(null)
  const focusSessionIdRef = useRef<string | null>(null)
  const focusEventQueueRef = useRef<{
    sessionId: string | null
    tail: Promise<void>
  }>({ sessionId: null, tail: Promise.resolve() })
  const examIncidentStateRef = useRef<ExamIncidentState>(createExamIncidentState())
  const pendingBlurTimeoutRef = useRef<number | null>(null)
  const focusEnabledRef = useRef(false)
  const fullscreenActiveRef = useRef(false)
  const isWindowCompliantStableRef = useRef(true)
  const nonCompliantWindowTelemetryLoggedRef = useRef(false)
  const pendingNonCompliantTimeoutRef = useRef<number | null>(null)
  const pendingNonCompliantSourceRef = useRef<'fullscreen_exit' | 'window_resize' | null>(null)
  const lastRouteExitRef = useRef<{ source: string; loggedAtMs: number } | null>(null)
  const lastWindowSignalRef = useRef<{ source: string; loggedAtMs: number } | null>(null)
  const lastExamFormInteractionAtRef = useRef(0)
  const docsInteractionSuppressionUntilRef = useRef(0)
  const sessionStatusInFlightRef = useRef(false)
  const submissionInFlightRef = useRef(false)
  const sessionGenerationRef = useRef(0)
  const deferredAvailabilityCheckRef = useRef(false)
  const listRequestIdRef = useRef(0)
  const detailRequestIdRef = useRef(0)
  const testsRegionRef = useRef<HTMLDivElement>(null)
  const detailBackRef = useRef<HTMLButtonElement>(null)
  const listItemRefs = useRef(new Map<string, HTMLButtonElement>())
  const returnFocusTestIdRef = useRef<string | null>(null)
  const currentScopeRef = useRef({ classroomId: classroom.id })
  const apiBasePath = '/api/student/tests'
  const currentTestsScope = classroom.id
  const hasCurrentTestsSnapshot = loadedTestsScope === currentTestsScope
  const [today, setToday] = useState(getTodayInToronto)
  const [scheduledSelectionId, setScheduledSelectionId] = useState<string | null>(null)
  const visibleTests = useMemo(
    () => hasCurrentTestsSnapshot ? listVisibleStudentTests(tests, today) : [],
    [hasCurrentTestsSnapshot, tests, today],
  )
  const scheduledSelection = hasCurrentTestsSnapshot
    ? tests.find(test => test.id === scheduledSelectionId && isTestScheduledForFuture(test, today))
    : undefined
  const listError = listErrorState?.scope === currentTestsScope ? listErrorState.message : null
  currentScopeRef.current = { classroomId: classroom.id }
  useEffect(() => {
    const refreshDay = () => setToday(getTodayInToronto())
    const nextDay = toTorontoStartOfDayIso(addDaysToDateString(today, 1))
    const timeout = window.setTimeout(refreshDay, Math.max(1, Date.parse(nextDay) - Date.now()))
    window.addEventListener('focus', refreshDay)
    document.addEventListener('visibilitychange', refreshDay)
    return () => {
      window.clearTimeout(timeout)
      window.removeEventListener('focus', refreshDay)
      document.removeEventListener('visibilitychange', refreshDay)
    }
  }, [today])
  const focusEnabled = useMemo(() => {
    if (!selectedTest) return false
    const hasSubmitted = selectedTest.test.student_status !== 'not_started'
    const hasStarted = startedTestId === selectedTest.test.id
    return isActive && !hasSubmitted && hasStarted
  }, [isActive, selectedTest, startedTestId])
  const allowedDocs = useMemo(() => {
    const teacherManagedDocs = normalizeTestDocuments(selectedTest?.test?.documents).map((doc) => {
      const snapshotUrl =
        doc.source === 'link' && selectedTest?.test?.id && doc.snapshot_path
          ? `/api/student/tests/${selectedTest.test.id}/documents/${doc.id}/snapshot`
          : undefined
      const uploadUrl =
        doc.source === 'upload' && selectedTest?.test?.id && doc.storage_path
          ? `/api/student/tests/${selectedTest.test.id}/documents/${doc.id}/file`
          : undefined

      return {
        id: doc.id,
        title: doc.title,
        source: doc.source,
        url: doc.source === 'link' ? snapshotUrl : uploadUrl,
        content: doc.content,
        imageType: getTestDocumentImageType(doc),
        isPdf: isPdfTestDocument(doc),
      }
    })
    if (teacherManagedDocs.length > 0) return teacherManagedDocs
    return extractAllowedDocLinks(selectedTest?.questions || [])
  }, [selectedTest?.questions, selectedTest?.test?.documents, selectedTest?.test?.id])

  useEffect(() => {
    setActiveDoc((previous) => {
      if (!previous) return null
      return allowedDocs.some((doc) => doc.id === previous.id) ? previous : null
    })
  }, [allowedDocs])

  useEffect(() => {
    selectedTestIdRef.current = selectedTestId
  }, [selectedTestId])

  useEffect(() => {
    isWindowCompliantStableRef.current = isWindowCompliantStable
  }, [isWindowCompliantStable])

  const clearPendingNonCompliantTimeout = useCallback(() => {
    if (pendingNonCompliantTimeoutRef.current !== null) {
      window.clearTimeout(pendingNonCompliantTimeoutRef.current)
      pendingNonCompliantTimeoutRef.current = null
    }
    pendingNonCompliantSourceRef.current = null
  }, [])

  const clearPendingBlurTimeout = useCallback(() => {
    if (pendingBlurTimeoutRef.current !== null) {
      window.clearTimeout(pendingBlurTimeoutRef.current)
      pendingBlurTimeoutRef.current = null
    }
  }, [])

  useEffect(() => {
    focusEnabledRef.current = focusEnabled
    if (!focusEnabled) {
      clearPendingNonCompliantTimeout()
      clearPendingBlurTimeout()
      lastRouteExitRef.current = null
      lastWindowSignalRef.current = null
      nonCompliantWindowTelemetryLoggedRef.current = false
      lastExamFormInteractionAtRef.current = 0
      docsInteractionSuppressionUntilRef.current = 0
    }
  }, [clearPendingBlurTimeout, clearPendingNonCompliantTimeout, focusEnabled])

  useEffect(() => {
    const snapshot = getExamWindowComplianceSnapshot()
    fullscreenActiveRef.current = snapshot.isFullscreen
    setIsFullscreen(snapshot.isFullscreen)
    setIsWindowCompliantNow(snapshot.isCompliant)
    setIsWindowCompliantStable(snapshot.isCompliant)
  }, [])

  useEffect(() => {
    return () => {
      clearPendingNonCompliantTimeout()
      clearPendingBlurTimeout()
    }
  }, [clearPendingBlurTimeout, clearPendingNonCompliantTimeout])

  const loadTests = useCallback(async (options: { forceRefresh?: boolean } = {}) => {
    const classroomId = classroom.id
    const basePath = apiBasePath
    const requestScope = classroomId
    const cacheKey = `student-tests:${classroomId}`
    const requestId = listRequestIdRef.current + 1
    listRequestIdRef.current = requestId
    if (options.forceRefresh) {
      invalidateCachedJSON(cacheKey)
    }
    setLoading(true)
    setListErrorState((current) => current?.scope === requestScope ? null : current)
    try {
      const query = new URLSearchParams({ classroom_id: classroomId })
      const data = await fetchJSONWithCache<StudentTestListResponse>(
        cacheKey,
        async () => {
          const res = await fetch(`${basePath}?${query.toString()}`)
          const payload = await res.json().catch(() => null) as StudentTestListResponse & { error?: string } | null
          if (!res.ok) {
            throw new Error(payload?.error || 'Failed to load tests')
          }
          return payload ?? {}
        },
        0,
      )
      if (
        listRequestIdRef.current !== requestId ||
        currentScopeRef.current.classroomId !== classroomId
      ) {
        return
      }
      setTests(readTestsFromPayload(data))
      setLoadedTestsScope(requestScope)
      setListErrorState(null)
    } catch (err) {
      if (
        listRequestIdRef.current === requestId &&
        currentScopeRef.current.classroomId === classroomId
      ) {
        console.error('Error loading tests:', err)
        setListErrorState({
          scope: requestScope,
          message: err instanceof Error ? err.message : 'Failed to load tests',
        })
      }
    } finally {
      if (
        listRequestIdRef.current === requestId &&
        currentScopeRef.current.classroomId === classroomId
      ) {
        setLoading(false)
      }
    }
  }, [apiBasePath, classroom.id])

  const retryTests = useCallback(() => {
    testsRegionRef.current?.focus()
    void loadTests({ forceRefresh: true })
  }, [loadTests])

  useEffect(() => {
    loadTests()
  }, [loadTests])

  useEffect(() => {
    sessionGenerationRef.current += 1
    submissionInFlightRef.current = false
    deferredAvailabilityCheckRef.current = false
    detailRequestIdRef.current += 1
    setScheduledSelectionId(null)
    selectedTestIdRef.current = null
    setSelectedTestId(null)
    setSelectedTest(null)
    setDetailError(false)
    returnFocusTestIdRef.current = null
    setFocusSummary(null)
    setStartedTestId(null)
    setShowStartTestConfirm(false)
    setPendingStartTestId(null)
    setActiveDoc(null)
    setRemoteClosureNotice(null)
  }, [classroom.id])

  const handleRemoteTestClosure = useCallback((options?: {
    studentStatus?: StudentTestStatus
    message?: string | null
  }) => {
    clearPendingNonCompliantTimeout()
    const nextStudentStatus = options?.studentStatus ?? 'responded'
    setSelectedTest((current) => {
      if (!current) return current
      return {
        ...current,
        test: {
          ...current.test,
          status: 'closed',
          student_status: nextStudentStatus,
        },
      }
    })
    setStartedTestId(null)
    setShowStartTestConfirm(false)
    setPendingStartTestId(null)
    setActiveDoc(null)
    setRemoteClosureNotice({
      title: 'This test is closed.',
      description: getRemoteClosureDescription(nextStudentStatus, options?.message),
    })
    focusSessionIdRef.current = null
    examIncidentStateRef.current = createExamIncidentState()
    clearPendingBlurTimeout()
    lastRouteExitRef.current = null
    lastWindowSignalRef.current = null
  }, [clearPendingBlurTimeout, clearPendingNonCompliantTimeout])

  async function handleSelectTest(testId: string) {
    sessionGenerationRef.current += 1
    submissionInFlightRef.current = false
    deferredAvailabilityCheckRef.current = false
    setSubmissionReceiptTestId(null)
    const scheduled = tests.find(test => test.id === testId && isTestScheduledForFuture(test, getTodayInToronto()))
    if (scheduled) {
      detailRequestIdRef.current += 1
      selectedTestIdRef.current = null
      setSelectedTestId(null)
      setSelectedTest(null)
      setLoadingTest(false)
      setDetailError(false)
      setScheduledSelectionId(testId)
      return
    }
    setScheduledSelectionId(null)
    const classroomId = classroom.id
    const basePath = apiBasePath
    const requestId = detailRequestIdRef.current + 1
    detailRequestIdRef.current = requestId
    selectedTestIdRef.current = testId
    setSelectedTestId(testId)
    setLoadingTest(true)
    setDetailError(false)
    setStartError('')
    setStartingTestId(null)
    setActiveDoc(null)
    setRemoteClosureNotice(null)
    focusSessionIdRef.current = createFocusSessionId()
    examIncidentStateRef.current = createExamIncidentState()
    clearPendingBlurTimeout()
    lastRouteExitRef.current = null
    lastWindowSignalRef.current = null
    docsInteractionSuppressionUntilRef.current = 0

    try {
      // Bypass fetchJSONWithCache for selected detail freshness; request ids guard stale responses.
      const res = await fetch(`${basePath}/${testId}`)
      const data = await res.json() as StudentTestDetailResponse
      if (
        detailRequestIdRef.current !== requestId ||
        selectedTestIdRef.current !== testId ||
        currentScopeRef.current.classroomId !== classroomId
      ) {
        return
      }
      if (!res.ok) throw new Error('Failed to load test')
      const responseTest = readTestFromPayload<StudentTestView>(data)
      const listTest = tests.find((test) => test.id === testId)
      const nextTest = responseTest ?? listTest
      if (!nextTest) throw new Error('Test not found')
      const studentStatus = data.student_status ?? responseTest?.student_status ?? listTest?.student_status ?? 'not_started'
      setSelectedTest({
        test: { ...nextTest, student_status: studentStatus },
        questions: data.questions || [],
        studentResponses: data.student_responses || {},
        draftRevision: data.draft_revision,
      })
      setFocusSummary((data.focus_summary as TestFocusSummary | null) || null)
      return true
    } catch (err) {
      if (
        detailRequestIdRef.current === requestId &&
        selectedTestIdRef.current === testId &&
        currentScopeRef.current.classroomId === classroomId
      ) {
        console.error('Error loading test:', err)
        setDetailError(true)
      }
    } finally {
      if (
        detailRequestIdRef.current === requestId &&
        selectedTestIdRef.current === testId &&
        currentScopeRef.current.classroomId === classroomId
      ) {
        setLoadingTest(false)
      }
    }
  }

  const selectRequestedTestRef = useRef(handleSelectTest)
  selectRequestedTestRef.current = handleSelectTest
  const appliedRequestedTestRef = useRef<string | null>(null)
  useEffect(() => {
    if (!requestedTestId) {
      appliedRequestedTestRef.current = null
      return
    }
    const requestKey = `${classroom.id}:${requestedTestId}`
    if (!isActive || focusEnabled || loadedTestsScope !== classroom.id || loading
      || appliedRequestedTestRef.current === requestKey) return
    // Resolve only from the classroom's permitted list; selecting detail never starts a test.
    if (!tests.some(test => test.id === requestedTestId)) return
    appliedRequestedTestRef.current = requestKey
    void selectRequestedTestRef.current(requestedTestId)
  }, [classroom.id, requestedTestId, isActive, focusEnabled, loadedTestsScope, loading, tests])

  const revalidateActiveTestSession = useCallback(async () => {
    if (!focusEnabledRef.current || submissionInFlightRef.current) return
    if (typeof document !== 'undefined' && document.visibilityState !== 'visible') return

    const testId = selectedTestIdRef.current
    const generation = sessionGenerationRef.current
    if (!testId || sessionStatusInFlightRef.current) return

    sessionStatusInFlightRef.current = true
    try {
      // Bypass fetchJSONWithCache for active exam session freshness.
      const res = await fetch(`${apiBasePath}/${testId}/session-status`, {
        cache: 'no-store',
      })
      const data = await res.json().catch(() => ({}))

      if (selectedTestIdRef.current !== testId || !focusEnabledRef.current || submissionInFlightRef.current || sessionGenerationRef.current !== generation) return

      if (res.status === 404) {
        handleRemoteTestClosure({ message: 'This test is no longer available.' })
        return
      }

      if (!res.ok) {
        console.error('Error checking student test session status:', data?.error || res.status)
        return
      }

      const sessionStatus = data as StudentTestSessionStatusResponse
      if (sessionStatus.can_continue) return

      handleRemoteTestClosure({
        studentStatus: sessionStatus.student_status,
        message: sessionStatus.message,
      })
    } catch (err) {
      console.error('Error checking student test session status:', err)
    } finally {
      sessionStatusInFlightRef.current = false
    }
  }, [apiBasePath, handleRemoteTestClosure])

  const handleAvailabilityLoss = useCallback(() => {
    if (submissionInFlightRef.current) {
      deferredAvailabilityCheckRef.current = true
      return
    }
    void revalidateActiveTestSession()
  }, [revalidateActiveTestSession])

  const handleSubmissionStateChange = useCallback((active: boolean) => {
    if (active) sessionGenerationRef.current += 1
    submissionInFlightRef.current = active
    if (!active && deferredAvailabilityCheckRef.current) {
      deferredAvailabilityCheckRef.current = false
      void revalidateActiveTestSession()
    }
  }, [revalidateActiveTestSession])

  const postFocusEvent = useCallback(async (
    eventType: 'away_start' | 'away_end' | 'route_exit_attempt' | 'window_unmaximize_attempt',
    metadata?: Record<string, unknown>,
    options?: {
      testId?: string | null
      sessionId?: string | null
      updateSummary?: boolean
      incidentId?: string
      occurredAtMs?: number
    }
  ) => {
    const testId = options?.testId ?? selectedTestIdRef.current
    const sessionId = options?.sessionId ?? focusSessionIdRef.current

    if (!testId || !sessionId) return

    try {
      const res = await fetch(`${apiBasePath}/${testId}/focus-events`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          event_type: eventType,
          session_id: sessionId,
          ...(options?.incidentId
            ? {
                incident_id: options.incidentId,
                client_event_id: createExamTelemetryId('event'),
                client_occurred_at: new Date(options.occurredAtMs ?? Date.now()).toISOString(),
              }
            : {}),
          metadata: metadata || null,
        }),
        keepalive: true,
      })

      if (options?.updateSummary === false) return

      const data = await res.json().catch(() => ({}))
      if (
        res.ok &&
        data?.focus_summary &&
        selectedTestIdRef.current === testId &&
        focusSessionIdRef.current === sessionId
      ) {
        setFocusSummary((current) => mergeTestFocusSummaries(
          current,
          data.focus_summary as TestFocusSummary
        ))
      }
    } catch (err) {
      console.error('Error posting test focus event:', err)
    }
  }, [apiBasePath])

  const enqueueFocusEvent = useCallback((
    eventType: 'away_start' | 'away_end' | 'route_exit_attempt' | 'window_unmaximize_attempt',
    metadata?: Record<string, unknown>,
    options?: {
      testId?: string | null
      sessionId?: string | null
      updateSummary?: boolean
      incidentId?: string
      occurredAtMs?: number
    }
  ) => {
    const testId = options?.testId ?? selectedTestIdRef.current
    const sessionId = options?.sessionId ?? focusSessionIdRef.current
    if (!testId || !sessionId) return

    if (options?.updateSummary === false) {
      void postFocusEvent(eventType, metadata, { ...options, testId, sessionId })
      return
    }

    if (focusEventQueueRef.current.sessionId !== sessionId) {
      focusEventQueueRef.current = { sessionId, tail: Promise.resolve() }
    }

    const queue = focusEventQueueRef.current
    const send = () => settleFocusEventWithinQueueTimeout(
      postFocusEvent(eventType, metadata, { ...options, testId, sessionId })
    )
    queue.tail = queue.tail.then(
      send,
      send
    )
  }, [postFocusEvent])

  const applyExamIncidentEvent = useCallback((
    event: ExamIncidentEvent,
    options?: {
      metadata?: Record<string, unknown>
      updateSummary?: boolean
    }
  ): ExamIncidentEffect[] => {
    const transition = reduceExamIncident(examIncidentStateRef.current, event)
    examIncidentStateRef.current = transition.state

    for (const effect of transition.effects) {
      const commonOptions = {
        incidentId: effect.incidentId,
        occurredAtMs: effect.occurredAtMs,
        updateSummary: options?.updateSummary,
      }

      if (effect.type === 'away_start') {
        enqueueFocusEvent('away_start', { source: effect.source }, commonOptions)
      } else if (effect.type === 'away_end') {
        enqueueFocusEvent(
          'away_end',
          { source: effect.source, duration_ms: effect.durationMs },
          commonOptions
        )
      } else if (effect.type === 'window_exit') {
        enqueueFocusEvent(
          'window_unmaximize_attempt',
          { source: effect.source, ...(options?.metadata || {}) },
          commonOptions
        )
      } else {
        enqueueFocusEvent(
          'route_exit_attempt',
          { source: effect.source, ...(options?.metadata || {}) },
          commonOptions
        )
      }
    }

    return transition.effects
  }, [enqueueFocusEvent])

  const markAllowedDocInteraction = useCallback(() => {
    if (!focusEnabledRef.current) return
    docsInteractionSuppressionUntilRef.current = Date.now() + DOCS_EXIT_SUPPRESSION_WINDOW_MS
  }, [])

  const markExamFormInteraction = useCallback(() => {
    if (!focusEnabledRef.current) return
    lastExamFormInteractionAtRef.current = Date.now()
  }, [])

  const shouldSuppressForDocInteraction = useCallback((source?: string) => {
    if (!focusEnabledRef.current) return false
    if (source && UNSUPPRESSED_ROUTE_EXIT_SOURCES.has(source)) return false
    return Date.now() <= docsInteractionSuppressionUntilRef.current
  }, [])

  const handleTextDocPointerUp = useCallback(() => {
    const selectedText = window.getSelection?.()?.toString().trim()
    if (selectedText) {
      markAllowedDocInteraction()
    }
  }, [markAllowedDocInteraction])

  const logRouteExitAttempt = useCallback((
    source: string,
    metadata?: Record<string, unknown>,
    options?: {
      dedupe?: boolean
      updateSummary?: boolean
    }
  ) => {
    if (shouldSuppressForDocInteraction(source)) {
      return
    }
    const now = Date.now()
    if (
      options?.dedupe &&
      lastRouteExitRef.current &&
      lastRouteExitRef.current.source === source &&
      now - lastRouteExitRef.current.loggedAtMs < 1200
    ) {
      return
    }
    lastRouteExitRef.current = { source, loggedAtMs: now }
    applyExamIncidentEvent(
      EXAM_LIFECYCLE_EXIT_SOURCES.has(source)
        ? {
            type: 'lifecycle_exit',
            atMs: now,
            incidentId: createExamTelemetryId('incident'),
            source,
          }
        : {
            type: 'route_exit',
            atMs: now,
            incidentId: createExamTelemetryId('incident'),
            source,
          },
      { metadata, updateSummary: options?.updateSummary }
    )
  }, [applyExamIncidentEvent, shouldSuppressForDocInteraction])

  const logWindowUnmaximizeAttempt = useCallback((
    source: string,
    metadata?: Record<string, unknown>,
    options?: {
      dedupe?: boolean
      dedupeWindowMs?: number
      updateSummary?: boolean
    }
  ) => {
    if (shouldSuppressForDocInteraction()) {
      return false
    }
    const now = Date.now()
    const dedupeWindowMs = options?.dedupeWindowMs ?? 1200
    if (
      options?.dedupe &&
      lastWindowSignalRef.current &&
      lastWindowSignalRef.current.source === source &&
      now - lastWindowSignalRef.current.loggedAtMs < dedupeWindowMs
    ) {
      return false
    }
    lastWindowSignalRef.current = { source, loggedAtMs: now }
    applyExamIncidentEvent(
      {
        type: 'window_noncompliant',
        atMs: now,
        incidentId: createExamTelemetryId('incident'),
        source: source === 'fullscreen_exit' ? 'fullscreen_exit' : 'window_resize',
      },
      { metadata, updateSummary: options?.updateSummary }
    )
    return true
  }, [applyExamIncidentEvent, shouldSuppressForDocInteraction])

  const applyWindowComplianceSnapshot = useCallback((snapshot: ExamWindowComplianceSnapshot) => {
    fullscreenActiveRef.current = snapshot.isFullscreen
    setIsFullscreen(snapshot.isFullscreen)
    setIsWindowCompliantNow(snapshot.isCompliant)
    if (snapshot.isCompliant) {
      nonCompliantWindowTelemetryLoggedRef.current = false
      lastWindowSignalRef.current = null
    }
  }, [])

  const confirmNonCompliantWindow = useCallback((
    source: 'fullscreen_exit' | 'window_resize',
    snapshot: ExamWindowComplianceSnapshot
  ) => {
    setIsWindowCompliantStable(false)
    if (nonCompliantWindowTelemetryLoggedRef.current) return

    const baseMetadata = {
      width_ratio: Number(snapshot.widthRatio.toFixed(3)),
      height_ratio: Number(snapshot.heightRatio.toFixed(3)),
      inner_width: snapshot.innerWidth,
      inner_height: snapshot.innerHeight,
      avail_width: snapshot.availWidth,
      avail_height: snapshot.availHeight,
    }

    if (source === 'window_resize') {
      const logged = logWindowUnmaximizeAttempt(
        'window_resize',
        baseMetadata,
        { dedupe: true, dedupeWindowMs: 3000, updateSummary: true }
      )
      if (logged) nonCompliantWindowTelemetryLoggedRef.current = true
      return
    }

    const logged = logWindowUnmaximizeAttempt(
      'fullscreen_exit',
      {
        trigger: 'fullscreenchange',
        ...baseMetadata,
      },
      { dedupe: true, updateSummary: true }
    )
    if (logged) nonCompliantWindowTelemetryLoggedRef.current = true
  }, [logWindowUnmaximizeAttempt])

  const updateWindowCompliance = useCallback((
    source: 'fullscreen_exit' | 'window_resize'
  ) => {
    const snapshot = getExamWindowComplianceSnapshot()
    applyWindowComplianceSnapshot(snapshot)

    if (snapshot.isCompliant) {
      clearPendingNonCompliantTimeout()
      setIsWindowCompliantStable(true)
      return snapshot
    }

    const now = Date.now()
    const resizeFollowedExamInteraction =
      source === 'window_resize' &&
      isWindowCompliantStableRef.current &&
      now - lastExamFormInteractionAtRef.current <= EXAM_FORM_INTERACTION_RESIZE_SUPPRESSION_MS

    if (resizeFollowedExamInteraction) {
      clearPendingNonCompliantTimeout()
      setIsWindowCompliantStable(true)
      pendingNonCompliantSourceRef.current = source
      pendingNonCompliantTimeoutRef.current = window.setTimeout(() => {
        pendingNonCompliantTimeoutRef.current = null
        const confirmedSource = pendingNonCompliantSourceRef.current
        pendingNonCompliantSourceRef.current = null
        const confirmedSnapshot = getExamWindowComplianceSnapshot()
        applyWindowComplianceSnapshot(confirmedSnapshot)

        if (confirmedSnapshot.isCompliant) {
          setIsWindowCompliantStable(true)
          return
        }

        if (confirmedSource) {
          confirmNonCompliantWindow(confirmedSource, confirmedSnapshot)
        }
      }, EXAM_FORM_INTERACTION_RESIZE_SUPPRESSION_MS)
      return snapshot
    }

    clearPendingNonCompliantTimeout()
    pendingNonCompliantSourceRef.current = source
    pendingNonCompliantTimeoutRef.current = window.setTimeout(() => {
      pendingNonCompliantTimeoutRef.current = null
      const confirmedSource = pendingNonCompliantSourceRef.current
      pendingNonCompliantSourceRef.current = null
      const confirmedSnapshot = getExamWindowComplianceSnapshot()
      applyWindowComplianceSnapshot(confirmedSnapshot)

      if (confirmedSnapshot.isCompliant) {
        setIsWindowCompliantStable(true)
        return
      }

      if (confirmedSource) {
        confirmNonCompliantWindow(confirmedSource, confirmedSnapshot)
      }
    }, EXAM_WINDOW_COMPLIANCE_GRACE_MS)

    return snapshot
  }, [
    applyWindowComplianceSnapshot,
    clearPendingNonCompliantTimeout,
    confirmNonCompliantWindow,
  ])

  const scheduleInitialWindowComplianceCheck = useCallback(() => {
    clearPendingNonCompliantTimeout()
    pendingNonCompliantTimeoutRef.current = window.setTimeout(() => {
      pendingNonCompliantTimeoutRef.current = null
      const snapshot = getExamWindowComplianceSnapshot()
      applyWindowComplianceSnapshot(snapshot)
      setIsWindowCompliantStable(snapshot.isCompliant)
    }, EXAM_WINDOW_COMPLIANCE_GRACE_MS)
  }, [applyWindowComplianceSnapshot, clearPendingNonCompliantTimeout])

  const requestExamFullscreen = useCallback(async (_source: string) => {
    const fullscreenElement = document.documentElement as FullscreenCapableElement
    if (!fullscreenElement?.requestFullscreen) {
      const snapshot = getExamWindowComplianceSnapshot()
      applyWindowComplianceSnapshot(snapshot)
      if (snapshot.isCompliant) {
        clearPendingNonCompliantTimeout()
        setIsWindowCompliantStable(true)
      }
      return
    }

    if (isFullscreenActive()) {
      const snapshot = getExamWindowComplianceSnapshot()
      applyWindowComplianceSnapshot(snapshot)
      clearPendingNonCompliantTimeout()
      setIsWindowCompliantStable(true)
      return
    }

    try {
      await fullscreenElement.requestFullscreen()
      const snapshot = getExamWindowComplianceSnapshot()
      applyWindowComplianceSnapshot(snapshot)
      clearPendingNonCompliantTimeout()
      setIsWindowCompliantStable(snapshot.isCompliant)
    } catch {
      const snapshot = getExamWindowComplianceSnapshot()
      applyWindowComplianceSnapshot(snapshot)
      if (snapshot.isCompliant) {
        clearPendingNonCompliantTimeout()
        setIsWindowCompliantStable(true)
      }
    }
  }, [
    applyWindowComplianceSnapshot,
    clearPendingNonCompliantTimeout,
  ])

  const performBackToAssessmentList = useCallback(() => {
    sessionGenerationRef.current += 1
    submissionInFlightRef.current = false
    deferredAvailabilityCheckRef.current = false
    returnFocusTestIdRef.current = selectedTestIdRef.current
    setDetailError(false)
    detailRequestIdRef.current += 1
    clearPendingNonCompliantTimeout()
    selectedTestIdRef.current = null
    setSelectedTestId(null)
    setSelectedTest(null)
    setStartedTestId(null)
    setFocusSummary(null)
    setShowStartTestConfirm(false)
    setPendingStartTestId(null)
    setActiveDoc(null)
    setRemoteClosureNotice(null)
    const snapshot = getExamWindowComplianceSnapshot()
    applyWindowComplianceSnapshot(snapshot)
    setIsWindowCompliantStable(snapshot.isCompliant)
    focusSessionIdRef.current = null
    examIncidentStateRef.current = createExamIncidentState()
    clearPendingBlurTimeout()
    lastRouteExitRef.current = null
    lastWindowSignalRef.current = null
    docsInteractionSuppressionUntilRef.current = 0
    loadTests({ forceRefresh: true }) // Refresh list to get updated status
  }, [applyWindowComplianceSnapshot, clearPendingBlurTimeout, clearPendingNonCompliantTimeout, loadTests])

  function handleBack() {
    performBackToAssessmentList()
  }

  function handleTestSubmitted() {
    submissionInFlightRef.current = false
    focusEnabledRef.current = false
    setSubmissionReceiptTestId(selectedTestIdRef.current)
    setRemoteClosureNotice(null)
    setStartedTestId(null)
    setSelectedTest(current => current ? { ...current, test: { ...current.test, student_status: 'responded' } } : current)
    notifications?.decrementActiveTestsCount()
    void loadTests({ forceRefresh: true })

  }

  function handleRequestStartTest(testId: string) {
    setStartError('')
    setPendingStartTestId(testId)
    setShowStartTestConfirm(true)
  }

  function handleCancelStartTest() {
    setShowStartTestConfirm(false)
    setPendingStartTestId(null)
  }

  async function handleConfirmStartTest() {
    const testId = pendingStartTestId
    if (!testId) return
    setShowStartTestConfirm(false)
    setPendingStartTestId(null)
    const scope = currentScopeRef.current
    const requestId = detailRequestIdRef.current
    setStartingTestId(testId)
    setStartError('')
    // Begin the durable Start request before fullscreen signals can enqueue
    // telemetry. Fullscreen is still requested within the confirmation gesture.
    const startRequest = fetch(`${apiBasePath}/${testId}/start`, { method: 'POST' })
    const fullscreenRequest = requestExamFullscreen('start_test_confirm')
    try {
      const response = await startRequest
      const data = await response.json() as { questions?: TestAssessmentQuestion[]; attempt?: { responses: Record<string, TestResponseDraftValue>; draft_revision: number } }
      if ((currentScopeRef.current.classroomId !== scope.classroomId) || selectedTestIdRef.current !== testId || detailRequestIdRef.current !== requestId) return
      if (!response.ok) {
        const message = typeof (data as { error?: unknown }).error === 'string'
          ? String((data as { error: string }).error)
          : 'Unable to start this test. Please try again.'
        throw new Error(message)
      }
      // The RPC returns the post-lock question snapshot, so the student never
      // answers a structure loaded before a simultaneous teacher save.
      setSelectedTest((current) => current && current.test.id === testId
        ? { ...current, questions: data.questions ?? current.questions, studentResponses: data.attempt?.responses ?? current.studentResponses, draftRevision: data.attempt?.draft_revision }
        : current)
      setStartingTestId(null)
    } catch (error) {
      if ((currentScopeRef.current.classroomId === scope.classroomId) && selectedTestIdRef.current === testId && detailRequestIdRef.current === requestId) {
        setStartingTestId(null)
        setStartError(error instanceof Error ? error.message : 'Unable to start this test. Please try again.')
      }
      return
    }
    setStartedTestId(testId)
    focusEnabledRef.current = true
    focusSessionIdRef.current = createFocusSessionId()
    examIncidentStateRef.current = createExamIncidentState()
    clearPendingBlurTimeout()
    lastRouteExitRef.current = null
    lastWindowSignalRef.current = null
    docsInteractionSuppressionUntilRef.current = 0
    await fullscreenRequest
    const complianceSnapshot = getExamWindowComplianceSnapshot()
    applyWindowComplianceSnapshot(complianceSnapshot)
    if (complianceSnapshot.isCompliant) {
      clearPendingNonCompliantTimeout()
      setIsWindowCompliantStable(true)
    } else {
      setIsWindowCompliantStable(false)
    }
  }

  useEffect(() => {
    const exitsCount = getTestExitCount(focusSummary)
    const awayTotalSeconds = Math.max(0, focusSummary?.away_total_seconds ?? 0)

    window.dispatchEvent(
      new CustomEvent(STUDENT_TEST_EXAM_MODE_CHANGE_EVENT, {
        detail: {
          classroomId: classroom.id,
          active: focusEnabled,
          testId: focusEnabled ? selectedTestIdRef.current : null,
          testTitle: focusEnabled ? selectedTest?.test.title || null : null,
          exitsCount: focusEnabled ? exitsCount : 0,
          awayTotalSeconds: focusEnabled ? awayTotalSeconds : 0,
        },
      })
    )

    return () => {
      window.dispatchEvent(
        new CustomEvent(STUDENT_TEST_EXAM_MODE_CHANGE_EVENT, {
          detail: {
            classroomId: classroom.id,
            active: false,
            testId: null,
            testTitle: null,
            exitsCount: 0,
            awayTotalSeconds: 0,
          },
        })
      )
    }
  }, [classroom.id, focusEnabled, focusSummary, selectedTest?.test.title])

  useEffect(() => {
    const handleRouteExitAttemptEvent = (event: Event) => {
      if (!focusEnabledRef.current) return
      const detail = (event as CustomEvent<RouteExitAttemptDetail>).detail
      if (detail?.classroomId && detail.classroomId !== classroom.id) return
      logRouteExitAttempt(
        detail?.source || 'in_app_navigation',
        detail?.metadata || undefined,
        { dedupe: detail?.dedupe === true }
      )
    }

    window.addEventListener(STUDENT_TEST_ROUTE_EXIT_ATTEMPT_EVENT, handleRouteExitAttemptEvent)
    return () => {
      window.removeEventListener(STUDENT_TEST_ROUTE_EXIT_ATTEMPT_EVENT, handleRouteExitAttemptEvent)
    }
  }, [classroom.id, logRouteExitAttempt])

  useEffect(() => {
    if (!focusEnabled) return

    let lastEventCheckAt = Number.NEGATIVE_INFINITY

    const intervalId = window.setInterval(() => {
      void revalidateActiveTestSession()
    }, 30_000)

    const handleSessionActivity = () => {
      if (document.visibilityState !== 'visible' || sessionStatusInFlightRef.current) return
      const now = performance.now()
      if (now - lastEventCheckAt < SESSION_STATUS_EVENT_BURST_MS) return
      lastEventCheckAt = now
      void revalidateActiveTestSession()
    }

    const handleBeforeUnload = (event: BeforeUnloadEvent) => {
      logRouteExitAttempt(
        'beforeunload',
        { blocked: true },
        { dedupe: true, updateSummary: false }
      )
      event.preventDefault()
      event.returnValue = ''
    }

    const handlePageHide = () => {
      logRouteExitAttempt(
        'pagehide',
        undefined,
        { dedupe: true, updateSummary: false }
      )
    }

    document.addEventListener('visibilitychange', handleSessionActivity)
    window.addEventListener('focus', handleSessionActivity)
    window.addEventListener('beforeunload', handleBeforeUnload)
    window.addEventListener('pagehide', handlePageHide)
    return () => {
      window.clearInterval(intervalId)
      document.removeEventListener('visibilitychange', handleSessionActivity)
      window.removeEventListener('focus', handleSessionActivity)
      window.removeEventListener('beforeunload', handleBeforeUnload)
      window.removeEventListener('pagehide', handlePageHide)
    }
  }, [classroom.id, focusEnabled, logRouteExitAttempt, revalidateActiveTestSession, selectedTestId])

  useEffect(() => {
    if (!focusEnabled) {
      clearPendingNonCompliantTimeout()
      const snapshot = getExamWindowComplianceSnapshot()
      applyWindowComplianceSnapshot(snapshot)
      setIsWindowCompliantStable(snapshot.isCompliant)
      return
    }

    const initialSnapshot = getExamWindowComplianceSnapshot()
    applyWindowComplianceSnapshot(initialSnapshot)
    setIsWindowCompliantStable(true)
    if (!initialSnapshot.isFullscreen) {
      void requestExamFullscreen('exam_mode_start')
    }
    if (!initialSnapshot.isCompliant) {
      scheduleInitialWindowComplianceCheck()
    }

    const handleFullscreenChange = () => {
      void updateWindowCompliance('fullscreen_exit')
    }

    const handleResize = () => {
      void updateWindowCompliance('window_resize')
    }

    document.addEventListener('fullscreenchange', handleFullscreenChange)
    window.addEventListener('resize', handleResize)
    return () => {
      clearPendingNonCompliantTimeout()
      document.removeEventListener('fullscreenchange', handleFullscreenChange)
      window.removeEventListener('resize', handleResize)
    }
  }, [
    applyWindowComplianceSnapshot,
    clearPendingNonCompliantTimeout,
    focusEnabled,
    requestExamFullscreen,
    scheduleInitialWindowComplianceCheck,
    updateWindowCompliance,
  ])

  useEffect(() => {
    if (!focusEnabled) return

    return blockExamBrowserFind(window)
  }, [focusEnabled])

  useEffect(() => {
    if (!focusEnabled) return

    const handleBlur = () => {
      // Moving between the exam and its reference frames keeps focus inside the page.
      if (document.hasFocus()) return
      if (shouldSuppressForDocInteraction()) return
      clearPendingBlurTimeout()
      applyExamIncidentEvent({ type: 'blur', atMs: Date.now() })
      pendingBlurTimeoutRef.current = window.setTimeout(() => {
        pendingBlurTimeoutRef.current = null
        applyExamIncidentEvent({
          type: 'blur_timeout',
          atMs: Date.now(),
          incidentId: createExamTelemetryId('incident'),
        })
      }, EXAM_FOCUS_LOSS_GRACE_MS)
    }

    const handleFocus = () => {
      clearPendingBlurTimeout()
      applyExamIncidentEvent({
        type: 'focus',
        atMs: Date.now(),
        incidentId: createExamTelemetryId('incident'),
      })
    }

    const handleVisibilityChange = () => {
      if (document.visibilityState === 'hidden') {
        clearPendingBlurTimeout()
        applyExamIncidentEvent({
          type: 'visibility_hidden',
          atMs: Date.now(),
          incidentId: createExamTelemetryId('incident'),
        })
      } else if (document.visibilityState === 'visible') {
        clearPendingBlurTimeout()
        applyExamIncidentEvent({ type: 'visibility_visible', atMs: Date.now() })
      }
    }

    document.addEventListener('visibilitychange', handleVisibilityChange)
    const stopObservingFocus = observeExamDocuments(window, targetWindow => {
      targetWindow.addEventListener('blur', handleBlur)
      targetWindow.addEventListener('focus', handleFocus)
      return () => {
        targetWindow.removeEventListener('blur', handleBlur)
        targetWindow.removeEventListener('focus', handleFocus)
      }
    }, testsRegionRef.current ?? undefined)

    return () => {
      clearPendingBlurTimeout()
      document.removeEventListener('visibilitychange', handleVisibilityChange)
      stopObservingFocus()
      applyExamIncidentEvent(
        { type: 'reset', atMs: Date.now() },
        { updateSummary: false }
      )
    }
  }, [
    applyExamIncidentEvent,
    clearPendingBlurTimeout,
    focusEnabled,
    shouldSuppressForDocInteraction,
  ])

  useEffect(() => {
    return () => {
      if (!focusEnabledRef.current) return
      logRouteExitAttempt(
        'component_unmount',
        undefined,
        { dedupe: true, updateSummary: false }
      )
    }
  }, [logRouteExitAttempt])

  useEffect(() => {
    if (!isActive) return
    if (selectedTestId === null && returnFocusTestIdRef.current) {
      const item = listItemRefs.current.get(returnFocusTestIdRef.current)
      if (item && !item.disabled) item.focus()
      else testsRegionRef.current?.focus()
      returnFocusTestIdRef.current = null
    } else if (selectedTestId && !focusEnabled) {
      detailBackRef.current?.focus()
    }
  }, [selectedTestId, loadingTest, focusEnabled, isActive])

  const renderAssessmentList = (showSelectionState: boolean) => (
    <PageStack>
      {visibleTests.map((test) => (
        <StudentTestListItem
          key={test.id}
          ref={(element) => {
            if (element) listItemRefs.current.set(test.id, element)
            else listItemRefs.current.delete(test.id)
          }}
          test={test}
          selected={showSelectionState && selectedTestId === test.id}
          onClick={() => { void handleSelectTest(test.id) }}
        />
      ))}
    </PageStack>
  )

  const hasSelectedTest = selectedTestId !== null && selectedTest !== null
  useEffect(() => {
    if (!isActive) return
    if (selectedTestId && (loadingTest || detailError || hasSelectedTest)) {
      if (!hasCurrentTestsSnapshot || loadingTest) return
      onContentSettled?.(detailError ? 'error' : 'data')
      return
    }
    if (scheduledSelection) {
      onContentSettled?.('data')
      return
    }
    if (loading) return
    if (listError) onContentSettled?.('error')
    else if (hasCurrentTestsSnapshot) onContentSettled?.(visibleTests.length > 0 ? 'data' : 'empty')
  }, [detailError, hasCurrentTestsSnapshot, hasSelectedTest, isActive, listError, loading, loadingTest, onContentSettled, scheduledSelection, selectedTestId, visibleTests.length])

  const hasResponded = hasSelectedTest && selectedTest.test.student_status !== 'not_started'
  const requiresStart =
    hasSelectedTest &&
    selectedTest.test.student_status === 'not_started' &&
    startedTestId !== selectedTest.test.id

  const isViewingResults =
    hasSelectedTest &&
    hasResponded &&
    selectedTest.test.student_status === 'can_view_results'
  const showCurrentTestInfoPanel = hasSelectedTest && focusEnabled
  const awayDurationLabel = formatDuration(focusSummary?.away_total_seconds ?? 0)
  const exitsCount = getTestExitCount(focusSummary)
  const awayCount = focusSummary?.away_count ?? 0
  const routeExitAttempts = focusSummary?.route_exit_attempts ?? 0
  const windowUnmaximizeAttempts = focusSummary?.window_unmaximize_attempts ?? 0
  const showNotMaximizedWarning =
    EXAM_LOCK_OVERLAY_ENABLED && showCurrentTestInfoPanel && !isWindowCompliantStable
    const selectedTestTitle = hasSelectedTest ? selectedTest.test.title : ''
    const selectedTestPanelTitle = isViewingResults
      ? `${selectedTestTitle} Results`
      : selectedTestTitle
    const selectedTestOverviewLabel = hasSelectedTest
      ? formatTestOverviewLabel(selectedTest.questions)
      : null
    const showSplitExamShell =
      hasSelectedTest &&
      !requiresStart &&
      !hasResponded &&
      showCurrentTestInfoPanel

    return (
      <PageLayout className="relative h-full flex flex-col">
        {showNotMaximizedWarning && (
          <div
            aria-hidden="true"
            className="pointer-events-none fixed inset-0 z-[60] border-[10px] border-warning bg-warning-bg"
          />
        )}
        {showNotMaximizedWarning && (
          <div
            aria-hidden="true"
            data-testid="exam-content-obscurer"
            className="pointer-events-none fixed inset-0 z-[62] bg-warning-bg"
          />
        )}
        {showNotMaximizedWarning && (
          <div
            aria-hidden="true"
            data-testid="exam-interaction-blocker"
            className="fixed inset-0 z-[64] cursor-not-allowed"
          />
        )}
        {showNotMaximizedWarning && (
          <div className="pointer-events-none fixed inset-0 z-[65] flex items-center justify-center px-4">
            <div className="pointer-events-auto rounded-xl border border-warning bg-surface p-4 shadow-xl">
              <p className="mb-3 text-center text-sm font-medium text-warning">
                Window must be maximized in exam mode.
              </p>
              <Button
                type="button"
                size="lg"
                className="w-full gap-2"
                onClick={() => {
                  void requestExamFullscreen('center_overlay_maximize')
                }}
              >
                <Maximize className="h-5 w-5" />
                <span>Maximize Window</span>
              </Button>
            </div>
          </div>
        )}

        <PageContent className={showSplitExamShell ? 'flex-1 min-h-0 px-0 pt-1' : 'flex-1 min-h-0'}>
          {hasCurrentTestsSnapshot && loading ? (
            <span role="status" className="sr-only">Refreshing tests</span>
          ) : null}
          <div
            ref={testsRegionRef}
            role="region"
            aria-label="Tests"
            tabIndex={-1}
            aria-hidden={showNotMaximizedWarning}
            className={`mx-auto h-full w-full focus:outline-none ${
              showSplitExamShell || !hasSelectedTest ? 'max-w-none' : 'max-w-3xl'
            }`}
            style={showNotMaximizedWarning ? { visibility: 'hidden' } : undefined}
          >
            {showSplitExamShell ? (
                <ExamDocumentWorkspace
                  className="lg:h-[calc(100dvh-3rem)] lg:min-h-0"
                  resetKey={selectedTestId!}
                  activeDocument={activeDoc}
                  documents={allowedDocs}
                  onOpenDocument={setActiveDoc}
                  onCloseDocument={() => setActiveDoc(null)}
                  onDocumentInteraction={markAllowedDocInteraction}
                  onTextDocumentKeyUp={handleTextDocPointerUp}
                  onTextDocumentMouseUp={handleTextDocPointerUp}
                  splitTestId="student-test-split-container"
                  documentsPaneTestId="student-test-documents-pane"
                  documentOpenIconTestId="student-test-document-open-icon"
                  documentListFooter={(
                    <div className="flex flex-wrap items-center gap-2 text-sm text-text-muted">
                      <span
                        className="inline-flex items-center gap-1.5 rounded-md bg-surface-2 px-2 py-1 tabular-nums"
                        aria-label={`Exits ${exitsCount}. Away/focus ${awayCount}, in-app exits ${routeExitAttempts}, window/full-screen exits ${windowUnmaximizeAttempts}.`}
                      >
                        <LogOut className="h-4 w-4" />
                        <span>{exitsCount}</span>
                      </span>
                      <span
                        className="inline-flex items-center gap-1.5 rounded-md bg-surface-2 px-2 py-1 tabular-nums"
                        aria-label={`Away time ${awayDurationLabel}.`}
                      >
                        <ClockAlert className="h-4 w-4" />
                        <span>{awayDurationLabel}</span>
                      </span>
                    </div>
                  )}
                  questionsPane={(
                  <section
                    data-testid="student-test-detail-pane"
                    className={`rounded-xl bg-surface p-3 sm:p-4 ${
                      showCurrentTestInfoPanel
                        ? 'h-full min-h-0 overflow-y-auto scrollbar-hover'
                        : 'lg:h-full'
                    } ${
                      showNotMaximizedWarning ? 'border border-warning bg-warning-bg/20' : ''
                    }`}
                    onPointerDownCapture={markExamFormInteraction}
                    onKeyDownCapture={markExamFormInteraction}
                  >
                    {selectedTestId && loadingTest ? (
                      <div className="flex justify-center py-12">
                        <Spinner size="lg" />
                      </div>
                    ) : hasSelectedTest ? (
                      <div className="space-y-4">
                        <div className="space-y-1">
                          <h2 className="text-xl font-bold text-text-default">{selectedTestPanelTitle}</h2>
                          {selectedTestOverviewLabel ? (
                            <p className="text-sm text-text-muted">{selectedTestOverviewLabel}</p>
                          ) : null}
                        </div>

                        {remoteClosureNotice ? (
                          <div className="rounded-xl border border-warning bg-warning-bg/20 p-4">
                            <div className="space-y-3">
                              <p className="text-base font-semibold text-text-default">
                                {remoteClosureNotice.title}
                              </p>
                              <p className="text-sm text-text-muted">
                                {remoteClosureNotice.description}
                              </p>
                              <Button
                                type="button"
                                className="w-full sm:w-auto"
                                onClick={performBackToAssessmentList}
                              >
                                Return to tests
                              </Button>
                            </div>
                          </div>
                        ) : requiresStart ? (
                          <Button
                            type="button"
                            className="w-full sm:w-auto"
                            onClick={() => handleRequestStartTest(selectedTest.test.id)}
                          >
                            Start the Test
                          </Button>
                        ) : hasResponded && selectedTest.test.student_status === 'can_view_results' ? (
                          <StudentTestResults
                            testId={selectedTestId!}
                            apiBasePath={apiBasePath}
                            showSubmissionBanner={false}
                          />
                        ) : hasResponded ? (
                          <div className="p-4 bg-success-bg rounded-lg text-center">
                            <p role="status" className="text-success font-medium">{submissionReceiptTestId === selectedTestId ? 'Submitted successfully — your answers were saved.' : 'Response Submitted'}</p>
                            {selectedTest.test.status !== 'closed' ? (
                              <p className="text-sm text-text-muted mt-1">
                                Results will be available after this test is closed and returned by your teacher.
                              </p>
                            ) : (
                              <p className="text-sm text-text-muted mt-1">
                                Results will be available after your teacher returns this test.
                              </p>
                            )}
                          </div>
                        ) : (
                          <StudentTestForm
                            key={studentId}
                            studentId={studentId}
                            testId={selectedTestId!}
                            questions={selectedTest.questions}
                            initialResponses={selectedTest.studentResponses}
                            initialDraftRevision={selectedTest.draftRevision}
                            enableDraftAutosave
                            isInteractionLocked={showNotMaximizedWarning}
                            apiBasePath={apiBasePath}
                            onAvailabilityLoss={handleAvailabilityLoss}
                            onSubmissionStateChange={handleSubmissionStateChange}
                            onSubmitted={handleTestSubmitted}
                          />
                        )}

                        {!showCurrentTestInfoPanel && (
                          <div className="flex flex-wrap items-center gap-2 border-t border-border pt-2 text-sm text-text-muted">
                            <span
                              className="inline-flex items-center gap-1.5 rounded-md bg-surface-2 px-2 py-1 tabular-nums"
                              aria-label={`Exits ${exitsCount}. Away/focus ${awayCount}, in-app exits ${routeExitAttempts}, window/full-screen exits ${windowUnmaximizeAttempts}.`}
                            >
                              <LogOut className="h-4 w-4" />
                              <span>{exitsCount}</span>
                            </span>
                            <span
                              className="inline-flex items-center gap-1.5 rounded-md bg-surface-2 px-2 py-1 tabular-nums"
                              aria-label={`Away time ${awayDurationLabel}.`}
                            >
                              <ClockAlert className="h-4 w-4" />
                              <span>{awayDurationLabel}</span>
                            </span>
                          </div>
                        )}
                      </div>
                    ) : (
                      <div className="flex h-full min-h-[240px] items-center justify-center rounded-lg border border-dashed border-border bg-surface-2 px-4 text-center">
                        <p className="text-sm text-text-muted">
                          Select a test from the list to view and complete it.
                        </p>
                      </div>
                    )}
                  </section>
                  )}
                />
            ) : selectedTestId && (loadingTest || detailError) ? (
                <div>
                  <Button ref={detailBackRef} type="button" variant="ghost" size="sm" onClick={handleBack} className="mb-4">
                    <ChevronLeft className="h-4 w-4" aria-hidden="true" />
                    Back to tests
                  </Button>
                  {detailError ? (
                    <PageState
                      kind="error"
                      title="Test unavailable"
                      description="Pika couldn't load this test. Try again or return to the list."
                      action={<Button type="button" onClick={() => { void handleSelectTest(selectedTestId) }}>Retry</Button>}
                    />
                  ) : <PageState kind="loading" title="Loading test" />}
                </div>
            ) : scheduledSelection ? (
                <PageState
                  kind="empty"
                  title={scheduledSelection.title}
                  description={`This test is scheduled for ${scheduledSelection.test_date}. Your teacher will open access.`}
                  action={<Button type="button" onClick={() => setScheduledSelectionId(null)}>Back to tests</Button>}
                />
            ) : !hasSelectedTest ? (
                !hasCurrentTestsSnapshot ? (
                  listError ? (
                    <PageState
                      kind="error"
                      title="Tests unavailable"
                      description="Pika couldn't load this classroom's tests. Nothing was changed."
                      action={<Button type="button" onClick={retryTests}>Retry</Button>}
                    />
                  ) : (
                    <PageState kind="loading" title="Loading tests" />
                  )
                ) : (
                  <div className="space-y-3">
                    {listError ? (
                      <div
                        role="alert"
                        className="flex flex-wrap items-center justify-between gap-3 rounded-md border border-danger bg-danger-bg px-3 py-2 text-sm text-danger"
                      >
                        <span>Tests could not be refreshed. Showing the last loaded list.</span>
                        <Button type="button" variant="secondary" size="sm" onClick={retryTests}>
                          Retry
                        </Button>
                      </div>
                    ) : null}
                    {visibleTests.length === 0 ? (
                      <PageState
                        kind="empty"
                        title="No tests available."
                        description="When your teacher publishes a test, it will show up here."
                      />
                    ) : (
                      <div className="min-w-0 h-full flex flex-col max-w-none">
                        {renderAssessmentList(false)}
                      </div>
                    )}
                  </div>
                )
            ) : (
                <div className="min-w-0">
                  <Button
                    ref={detailBackRef}
                    type="button"
                    variant="ghost"
                    size="sm"
                    onClick={handleBack}
                    className="mb-4"
                  >
                    <ChevronLeft className="h-4 w-4" aria-hidden="true" />
                    Back to tests
                  </Button>

                  <div className="mb-4 flex flex-wrap items-start justify-between gap-3">
                    <div className="min-w-0">
                      <PageHeading
                        level="h2"
                        title={<span className="block whitespace-normal break-words">{selectedTestPanelTitle}</span>}
                      />
                      {selectedTestOverviewLabel ? (
                        <p className="mt-1 text-sm text-text-muted">{selectedTestOverviewLabel}</p>
                      ) : null}
                      {allowedDocs.length > 0 && requiresStart ? (
                        <p className="mt-1 text-sm text-text-muted">
                          {allowedDocs.length} reference document{allowedDocs.length === 1 ? '' : 's'} will be available during the test.
                        </p>
                      ) : null}
                    </div>
                    <span className={`shrink-0 rounded-badge px-2.5 py-1 text-xs font-semibold ${getStudentTestPresentation(selectedTest.test).badgeClass}`}>
                      {getStudentTestPresentation(selectedTest.test).label}
                    </span>
                  </div>

                  {remoteClosureNotice ? (
                    <div className="rounded-xl border border-warning bg-warning-bg/20 p-4">
                      <div className="space-y-3">
                        <p className="text-base font-semibold text-text-default">
                          {remoteClosureNotice.title}
                        </p>
                        <p className="text-sm text-text-muted">
                          {remoteClosureNotice.description}
                        </p>
                        <Button
                          type="button"
                          className="w-full sm:w-auto"
                          onClick={performBackToAssessmentList}
                        >
                          Return to tests
                        </Button>
                      </div>
                    </div>
                  ) : requiresStart ? (
                    <div className="rounded-card bg-surface-panel p-5 shadow-elevated">
                      <p className="text-sm text-text-muted">
                        Review the test details, then start when you are ready.
                      </p>
                      {startError ? <p role="alert" className="mt-3 text-sm text-danger">{startError}</p> : null}
                      <div className="mt-4">
                        <Button
                          type="button"
                          className="w-full sm:w-auto"
                          disabled={startingTestId === selectedTest.test.id}
                          onClick={() => handleRequestStartTest(selectedTest.test.id)}
                        >
                          {startingTestId === selectedTest.test.id ? 'Starting…' : startError ? 'Try Start Again' : 'Start the Test'}
                        </Button>
                      </div>
                    </div>
                  ) : hasResponded && selectedTest.test.student_status === 'can_view_results' ? (
                    <StudentTestResults
                      testId={selectedTestId!}
                      apiBasePath={apiBasePath}
                      showSubmissionBanner={false}
                    />
                  ) : hasResponded ? (
                    <Card tone="muted" padding="md">
                      <p role="status" className="font-medium text-success">{submissionReceiptTestId === selectedTestId ? 'Submitted successfully — your answers were saved.' : 'Response Submitted'}</p>
                      {selectedTest.test.status !== 'closed' ? (
                        <p className="mt-1 text-sm text-text-muted">
                          Results will be available after this test is closed and returned by your teacher.
                        </p>
                      ) : (
                        <p className="mt-1 text-sm text-text-muted">
                          Results will be available after your teacher returns this test.
                        </p>
                      )}
                    </Card>
                  ) : (
                    <StudentTestForm
                      key={studentId}
                      studentId={studentId}
                      testId={selectedTestId!}
                      questions={selectedTest.questions}
                      initialResponses={selectedTest.studentResponses}
                            initialDraftRevision={selectedTest.draftRevision}
                      enableDraftAutosave
                      isInteractionLocked={showNotMaximizedWarning}
                      apiBasePath={apiBasePath}
                      onSubmissionStateChange={handleSubmissionStateChange}
                      onSubmitted={handleTestSubmitted}
                    />
                  )}
                </div>
            )}
          </div>
        </PageContent>

        <ConfirmDialog
          isOpen={showStartTestConfirm}
          title="Start this test?"
          description="Exam mode will start and test window must remain maximized."
          confirmLabel="Start test"
          cancelLabel="Cancel"
          onCancel={handleCancelStartTest}
          onConfirm={handleConfirmStartTest}
        />
      </PageLayout>
    )
}
