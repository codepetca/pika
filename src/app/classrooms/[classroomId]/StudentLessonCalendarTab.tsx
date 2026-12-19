'use client'

import { fetchCalendarAssignments, invalidateAssignmentLists } from '@/lib/calendar-assignments'
import { dashboardRequest, studentLessonKey, StudentDashboardContext, STUDENT_SCHEDULE_TTL_MS } from '@/lib/student-dashboard-client'
import { useContext, useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react'
import { addMonths, addWeeks, endOfMonth, format, startOfMonth, subMonths, subWeeks } from 'date-fns'
import { CalendarActionBar } from '@/components/CalendarActionBar'
import { CalendarSourceErrors, type CalendarSourceFailure } from '@/components/CalendarSourceErrors'
import { LessonCalendar, CalendarViewMode } from '@/components/LessonCalendar'
import { PageContent, PageLayout } from '@/components/PageLayout'
import { useClassDaysContext } from '@/hooks/useClassDays'
import { readCookie, writeCookie } from '@/lib/cookies'
import { fetchCachedJSON, invalidateCachedJSON } from '@/lib/request-cache'
import { CLASSWORK_MATERIALS_UPDATED_EVENT } from '@/lib/events'
import { getCalendarTestDate } from '@/lib/calendar-items'
import { filterCalendarAnnouncements, filterCalendarMaterials } from '@/lib/calendar-post-visibility'
import { nowInToronto } from '@/lib/timezone'
import type { Classroom, LessonPlan, CalendarAssignment, Announcement, ClassworkMaterial, CalendarTest } from '@/types'
import { Button, PageState, RefreshingIndicator } from '@/ui'

interface Props {
  classroom: Classroom
  showTests?: boolean
  onNavigateToTests?: (testId: string) => void
  showClasswork?: boolean
  showAnnouncements?: boolean
  onNavigateToAssignments?: (assignmentId: string) => void
  onNavigateToMaterial?: (materialId: string) => void
  onNavigateToAnnouncements?: () => void
}

type StudentLessonPlansResponse = { lesson_plans?: LessonPlan[]; max_date?: string | null }
type StudentMaterialsResponse = { materials?: ClassworkMaterial[] }
type StudentAnnouncementsResponse = { announcements?: Announcement[] }

type CalendarSource = 'lessonPlans' | 'materials' | 'assignments' | 'announcements' | 'tests'
type CalendarRetrySource = CalendarSource | 'classDays'
type SourceStatus = {
  classroomId: string | null
  error: boolean
  hasLoadedSnapshot: boolean
  isLoading: boolean
}

const initialSourceStatus = (): Record<CalendarSource, SourceStatus> => ({
  lessonPlans: { classroomId: null, error: false, hasLoadedSnapshot: false, isLoading: true },
  materials: { classroomId: null, error: false, hasLoadedSnapshot: false, isLoading: true },
  assignments: { classroomId: null, error: false, hasLoadedSnapshot: false, isLoading: true },
  tests: { classroomId: null, error: false, hasLoadedSnapshot: false, isLoading: true },
  announcements: { classroomId: null, error: false, hasLoadedSnapshot: false, isLoading: true },
})

export function StudentLessonCalendarTab({
  classroom,
  showTests = true,
  onNavigateToTests = () => {},
  showClasswork = true,
  showAnnouncements = true,
  onNavigateToAssignments = () => {},
  onNavigateToMaterial = () => {},
  onNavigateToAnnouncements = () => {},
}: Props) {
  const dashboardActorId = useContext(StudentDashboardContext)?.actorId
  const [lessonPlans, setLessonPlans] = useState<LessonPlan[]>([])
  const [tests, setTests] = useState<CalendarTest[]>([])
  const [materials, setMaterials] = useState<ClassworkMaterial[]>([])
  const [assignments, setAssignments] = useState<CalendarAssignment[]>([])
  const [announcements, setAnnouncements] = useState<Announcement[]>([])
  const [sourceStatus, setSourceStatus] = useState(initialSourceStatus)
  const loadRequestIdsRef = useRef<Record<CalendarSource, number>>({
    lessonPlans: 0,
    tests: 0,
    materials: 0,
    assignments: 0,
    announcements: 0,
  })
  const currentClassroomIdRef = useRef(classroom.id)
  const retryingSourcesRef = useRef<Set<CalendarRetrySource>>(new Set())
  const calendarWorkspaceRef = useRef<HTMLDivElement>(null)
  const {
    classDays,
    error: classDaysError,
    hasLoadedSnapshot: hasClassDaysSnapshot,
    isLoading: classDaysLoading,
    refresh: refreshClassDays,
  } = useClassDaysContext()
  const [viewMode, setViewMode] = useState<CalendarViewMode>(() => {
    const saved = readCookie(`calendarViewMode:${classroom.id}`)
    return saved === 'list' || saved === 'week' ? 'list' : 'grid'
  })
  const handleViewModeChange = useCallback((mode: CalendarViewMode) => {
    setViewMode(mode)
    writeCookie(`calendarViewMode:${classroom.id}`, mode)
  }, [classroom.id])
  const [currentDate, setCurrentDate] = useState(nowInToronto)
  const [todayRequest, setTodayRequest] = useState(0)
  const [maxDate, setMaxDate] = useState<string | null | undefined>(undefined)

  // Always fetch the full term - switching views is then instant
  const fetchRange = {
    start: (classroom.start_date && classroom.end_date) ? classroom.start_date : format(startOfMonth(currentDate), 'yyyy-MM-dd'),
    end: (classroom.start_date && classroom.end_date) ? classroom.end_date : format(endOfMonth(currentDate), 'yyyy-MM-dd'),
  }

  useLayoutEffect(() => {
    currentClassroomIdRef.current = classroom.id
    loadRequestIdsRef.current.lessonPlans += 1
    loadRequestIdsRef.current.tests += 1
    setTests([])
    loadRequestIdsRef.current.materials += 1
    setMaterials([])
    loadRequestIdsRef.current.assignments += 1
    loadRequestIdsRef.current.announcements += 1
    setLessonPlans([])
    setAssignments([])
    setAnnouncements([])
    setMaxDate(undefined)
    retryingSourcesRef.current.clear()
    setSourceStatus(initialSourceStatus())
  }, [classroom.id])

  const loadLessonPlans = useCallback(async (force = false) => {
    const source: CalendarSource = 'lessonPlans'
    const requestedClassroomId = classroom.id
    const requestId = loadRequestIdsRef.current[source] + 1
    loadRequestIdsRef.current[source] = requestId
    const cacheKey = studentLessonKey(requestedClassroomId, fetchRange.start, fetchRange.end, dashboardActorId)
    if (force) invalidateCachedJSON(cacheKey)
    setSourceStatus((current) => ({
      ...current,
      [source]: {
        classroomId: requestedClassroomId,
        error: current[source].classroomId === requestedClassroomId && current[source].error,
        hasLoadedSnapshot: current[source].classroomId === requestedClassroomId && current[source].hasLoadedSnapshot,
        isLoading: true,
      },
    }))
    try {
      const data = await fetchCachedJSON<StudentLessonPlansResponse>(
        cacheKey,
        `/api/student/classrooms/${requestedClassroomId}/lesson-plans?start=${fetchRange.start}&end=${fetchRange.end}`,
        { init: dashboardRequest(dashboardActorId), ttlMs: dashboardActorId ? STUDENT_SCHEDULE_TTL_MS : 20_000, errorMessage: 'Failed to load lesson plans' },
      )
      if (loadRequestIdsRef.current[source] !== requestId || currentClassroomIdRef.current !== requestedClassroomId) return
      setLessonPlans(data.lesson_plans || [])
      setMaxDate(data.max_date)
      setSourceStatus((current) => ({
        ...current,
        [source]: { classroomId: requestedClassroomId, error: false, hasLoadedSnapshot: true, isLoading: false },
      }))
    } catch (err) {
      if (loadRequestIdsRef.current[source] !== requestId || currentClassroomIdRef.current !== requestedClassroomId) return
      console.error('Error loading lesson plans:', err)
      setSourceStatus((current) => ({
        ...current,
        [source]: { ...current[source], classroomId: requestedClassroomId, error: true, isLoading: false },
      }))
    }
  }, [dashboardActorId, classroom.id, fetchRange.end, fetchRange.start])

  const loadTests = useCallback(async (force = false) => {
    const source: CalendarSource = 'tests'
    const requestedClassroomId = classroom.id
    const requestId = loadRequestIdsRef.current[source] + 1
    loadRequestIdsRef.current[source] = requestId
    if (!showTests) {
      setTests([])
      setSourceStatus((current) => ({
        ...current,
        [source]: { classroomId: requestedClassroomId, error: false, hasLoadedSnapshot: true, isLoading: false },
      }))
      return
    }
    const cacheKey = `student-calendar-tests:${requestedClassroomId}`
    if (force) invalidateCachedJSON(cacheKey)
    setSourceStatus((current) => ({
      ...current,
      [source]: {
        classroomId: requestedClassroomId,
        error: current[source].classroomId === requestedClassroomId && current[source].error,
        hasLoadedSnapshot: current[source].classroomId === requestedClassroomId && current[source].hasLoadedSnapshot,
        isLoading: true,
      },
    }))
    try {
      const data = await fetchCachedJSON<{ tests?: CalendarTest[] }>(
        cacheKey,
        `/api/student/tests?classroom_id=${requestedClassroomId}&calendar=1`,
        { ttlMs: 0, errorMessage: 'Failed to load tests' },
      )
      if (loadRequestIdsRef.current[source] !== requestId || currentClassroomIdRef.current !== requestedClassroomId) return
      setTests(data.tests || [])
      setSourceStatus((current) => ({
        ...current,
        [source]: { classroomId: requestedClassroomId, error: false, hasLoadedSnapshot: true, isLoading: false },
      }))
    } catch (err) {
      if (loadRequestIdsRef.current[source] !== requestId || currentClassroomIdRef.current !== requestedClassroomId) return
      console.error('Error loading calendar tests:', err)
      setSourceStatus((current) => ({
        ...current,
        [source]: { ...current[source], classroomId: requestedClassroomId, error: true, isLoading: false },
      }))
    }
  }, [classroom.id, showTests])

  const loadMaterials = useCallback(async (force = false) => {
    const source: CalendarSource = 'materials'
    const requestedClassroomId = classroom.id
    const requestId = loadRequestIdsRef.current[source] + 1
    loadRequestIdsRef.current[source] = requestId
    if (!showClasswork) {
      setMaterials([])
      setSourceStatus((current) => ({
        ...current,
        [source]: { classroomId: requestedClassroomId, error: false, hasLoadedSnapshot: true, isLoading: false },
      }))
      return
    }
    const cacheKey = `student-materials:${requestedClassroomId}`
    if (force) invalidateCachedJSON(cacheKey)
    setSourceStatus((current) => ({
      ...current,
      [source]: {
        classroomId: requestedClassroomId,
        error: current[source].classroomId === requestedClassroomId && current[source].error,
        hasLoadedSnapshot: current[source].classroomId === requestedClassroomId && current[source].hasLoadedSnapshot,
        isLoading: true,
      },
    }))
    try {
      const data = await fetchCachedJSON<StudentMaterialsResponse>(
        cacheKey,
        `/api/student/classrooms/${requestedClassroomId}/materials`,
        { ttlMs: 20_000, errorMessage: 'Failed to load materials' },
      )
      if (loadRequestIdsRef.current[source] !== requestId || currentClassroomIdRef.current !== requestedClassroomId) return
      const now = Date.now()
      setMaterials((data.materials || []).filter(material => (
        !material.is_draft && (!material.released_at || new Date(material.released_at).getTime() <= now)
      )))
      setSourceStatus((current) => ({
        ...current,
        [source]: { classroomId: requestedClassroomId, error: false, hasLoadedSnapshot: true, isLoading: false },
      }))
    } catch (err) {
      if (loadRequestIdsRef.current[source] !== requestId || currentClassroomIdRef.current !== requestedClassroomId) return
      console.error('Error loading calendar materials:', err)
      setSourceStatus((current) => ({
        ...current,
        [source]: { ...current[source], classroomId: requestedClassroomId, error: true, isLoading: false },
      }))
    }
  }, [classroom.id, showClasswork])

  const loadAssignments = useCallback(async (force = false) => {
    const source: CalendarSource = 'assignments'
    const requestedClassroomId = classroom.id
    const requestId = loadRequestIdsRef.current[source] + 1
    loadRequestIdsRef.current[source] = requestId
    if (!showClasswork) {
      setAssignments([])
      setSourceStatus((current) => ({
        ...current,
        [source]: { classroomId: requestedClassroomId, error: false, hasLoadedSnapshot: true, isLoading: false },
      }))
      return
    }
    if (force) invalidateAssignmentLists('student', requestedClassroomId)
    setSourceStatus((current) => ({
      ...current,
      [source]: {
        classroomId: requestedClassroomId,
        error: current[source].classroomId === requestedClassroomId && current[source].error,
        hasLoadedSnapshot: current[source].classroomId === requestedClassroomId && current[source].hasLoadedSnapshot,
        isLoading: true,
      },
    }))
    try {
      const data = await fetchCalendarAssignments('student', requestedClassroomId)
      if (loadRequestIdsRef.current[source] !== requestId || currentClassroomIdRef.current !== requestedClassroomId) return
      setAssignments(data.assignments || [])
      setSourceStatus((current) => ({
        ...current,
        [source]: { classroomId: requestedClassroomId, error: false, hasLoadedSnapshot: true, isLoading: false },
      }))
    } catch (err) {
      if (loadRequestIdsRef.current[source] !== requestId || currentClassroomIdRef.current !== requestedClassroomId) return
      console.error('Error loading calendar assignments:', err)
      setSourceStatus((current) => ({
        ...current,
        [source]: { ...current[source], classroomId: requestedClassroomId, error: true, isLoading: false },
      }))
    }
  }, [classroom.id, showClasswork])

  const loadAnnouncements = useCallback(async (force = false) => {
    const source: CalendarSource = 'announcements'
    const requestedClassroomId = classroom.id
    const requestId = loadRequestIdsRef.current[source] + 1
    loadRequestIdsRef.current[source] = requestId
    if (!showAnnouncements) {
      setAnnouncements([])
      setSourceStatus((current) => ({
        ...current,
        [source]: { classroomId: requestedClassroomId, error: false, hasLoadedSnapshot: true, isLoading: false },
      }))
      return
    }
    const cacheKey = `student-announcements:${requestedClassroomId}`
    if (force) invalidateCachedJSON(cacheKey)
    setSourceStatus((current) => ({
      ...current,
      [source]: {
        classroomId: requestedClassroomId,
        error: current[source].classroomId === requestedClassroomId && current[source].error,
        hasLoadedSnapshot: current[source].classroomId === requestedClassroomId && current[source].hasLoadedSnapshot,
        isLoading: true,
      },
    }))
    try {
      const data = await fetchCachedJSON<StudentAnnouncementsResponse>(
        cacheKey,
        `/api/student/classrooms/${requestedClassroomId}/announcements`,
        { ttlMs: 20_000, errorMessage: 'Failed to load announcements' },
      )
      if (loadRequestIdsRef.current[source] !== requestId || currentClassroomIdRef.current !== requestedClassroomId) return
      setAnnouncements(data.announcements || [])
      setSourceStatus((current) => ({
        ...current,
        [source]: { classroomId: requestedClassroomId, error: false, hasLoadedSnapshot: true, isLoading: false },
      }))
    } catch (err) {
      if (loadRequestIdsRef.current[source] !== requestId || currentClassroomIdRef.current !== requestedClassroomId) return
      console.error('Error loading calendar announcements:', err)
      setSourceStatus((current) => ({
        ...current,
        [source]: { ...current[source], classroomId: requestedClassroomId, error: true, isLoading: false },
      }))
    }
  }, [classroom.id, showAnnouncements])

  useEffect(() => {
    void Promise.all([loadLessonPlans(), loadMaterials(), loadAssignments(), loadAnnouncements(), loadTests()])
  }, [loadAnnouncements, loadMaterials, loadAssignments, loadLessonPlans, loadTests])

  useEffect(() => {
    const handleMaterialsUpdated = (event: Event) => {
      const detail = (event as CustomEvent<{ classroomId?: string }>).detail
      if (!detail?.classroomId || detail.classroomId === classroom.id) void loadMaterials(true)
    }
    window.addEventListener(CLASSWORK_MATERIALS_UPDATED_EVENT, handleMaterialsUpdated)
    return () => window.removeEventListener(CLASSWORK_MATERIALS_UPDATED_EVENT, handleMaterialsUpdated)
  }, [classroom.id, loadMaterials])

  const lessonPlansStatus = sourceStatus.lessonPlans
  const testsStatus = sourceStatus.tests
  const materialsStatus = sourceStatus.materials
  const assignmentsStatus = sourceStatus.assignments
  const announcementsStatus = sourceStatus.announcements
  const currentLessonPlans = lessonPlansStatus.classroomId === classroom.id && lessonPlansStatus.hasLoadedSnapshot ? lessonPlans : []
  const currentTests = showTests && testsStatus.classroomId === classroom.id && testsStatus.hasLoadedSnapshot ? tests : []
  const postHorizon = lessonPlansStatus.classroomId === classroom.id
    && lessonPlansStatus.hasLoadedSnapshot && !lessonPlansStatus.error ? maxDate : undefined
  const currentMaterials = materialsStatus.classroomId === classroom.id && materialsStatus.hasLoadedSnapshot
    ? filterCalendarMaterials(materials, postHorizon) : []
  const currentAssignments = assignmentsStatus.classroomId === classroom.id && assignmentsStatus.hasLoadedSnapshot ? assignments : []
  const currentAnnouncements = announcementsStatus.classroomId === classroom.id && announcementsStatus.hasLoadedSnapshot
    ? filterCalendarAnnouncements(announcements, postHorizon) : []
  const localStatuses = [lessonPlansStatus, materialsStatus, assignmentsStatus, announcementsStatus, ...(showTests ? [testsStatus] : [])]
  const hasAnyLocalSnapshot = localStatuses.some((status) => (
    status.classroomId === classroom.id && status.hasLoadedSnapshot
  ))
  const hasAnySnapshot = hasAnyLocalSnapshot || hasClassDaysSnapshot
  const haveLocalSourcesInitialized = localStatuses.every((status) => status.classroomId === classroom.id)
  const isInitialLoading = !haveLocalSourcesInitialized || (
    !hasAnyLocalSnapshot && localStatuses.some((status) => status.isLoading)
  )
  const isRefreshing = localStatuses.some((status) => status.isLoading) || classDaysLoading
  const retryLessonPlans = useCallback(() => {
    retryingSourcesRef.current.add('lessonPlans')
    void loadLessonPlans(true)
  }, [loadLessonPlans])
  const retryTests = useCallback(() => {
    retryingSourcesRef.current.add('tests')
    void loadTests(true)
  }, [loadTests])
  const retryMaterials = useCallback(() => {
    retryingSourcesRef.current.add('materials')
    void loadMaterials(true)
  }, [loadMaterials])
  const retryAssignments = useCallback(() => {
    retryingSourcesRef.current.add('assignments')
    void loadAssignments(true)
  }, [loadAssignments])
  const retryAnnouncements = useCallback(() => {
    retryingSourcesRef.current.add('announcements')
    void loadAnnouncements(true)
  }, [loadAnnouncements])
  const retryClassDays = useCallback(() => {
    retryingSourcesRef.current.add('classDays')
    void refreshClassDays()
  }, [refreshClassDays])

  useEffect(() => {
    const statuses: Record<CalendarRetrySource, { error: boolean; isLoading: boolean }> = {
      lessonPlans: lessonPlansStatus,
      tests: testsStatus,
      materials: materialsStatus,
      assignments: assignmentsStatus,
      announcements: announcementsStatus,
      classDays: { error: Boolean(classDaysError), isLoading: classDaysLoading },
    }
    for (const source of retryingSourcesRef.current) {
      const status = statuses[source]
      if (status.isLoading) continue
      retryingSourcesRef.current.delete(source)
      if (!status.error) calendarWorkspaceRef.current?.focus()
    }
  }, [materialsStatus, testsStatus, announcementsStatus, assignmentsStatus, classDaysError, classDaysLoading, lessonPlansStatus])

  const failures: CalendarSourceFailure[] = []
  if (lessonPlansStatus.classroomId === classroom.id && lessonPlansStatus.error) {
    failures.push({ id: 'lesson-plans', label: 'lesson plans', isRetrying: lessonPlansStatus.isLoading, onRetry: retryLessonPlans })
  }
  if (materialsStatus.classroomId === classroom.id && materialsStatus.error) {
    failures.push({ id: 'materials', label: 'materials', isRetrying: materialsStatus.isLoading, onRetry: retryMaterials })
  }
  if (assignmentsStatus.classroomId === classroom.id && assignmentsStatus.error) {
    failures.push({ id: 'assignments', label: 'assignments', isRetrying: assignmentsStatus.isLoading, onRetry: retryAssignments })
  }
  if (announcementsStatus.classroomId === classroom.id && announcementsStatus.error) {
    failures.push({ id: 'announcements', label: 'announcements', isRetrying: announcementsStatus.isLoading, onRetry: retryAnnouncements })
  }
  if (showTests && testsStatus.classroomId === classroom.id && testsStatus.error) {
    failures.push({ id: 'tests', label: 'tests', isRetrying: testsStatus.isLoading, onRetry: retryTests })
  }
  if (classDaysError) {
    failures.push({ id: 'class-days', label: 'class days', isRetrying: classDaysLoading, onRetry: retryClassDays })
  }

  const retryAll = useCallback(() => {
    retryLessonPlans()
    retryTests()
    retryMaterials()
    retryAssignments()
    retryAnnouncements()
    retryClassDays()
  }, [retryMaterials, retryTests, retryAnnouncements, retryAssignments, retryClassDays, retryLessonPlans])

  // Handle assignment click - navigate to assignments tab with the assignment selected
  const handleAssignmentClick = useCallback(
    (assignment: CalendarAssignment) => {
      onNavigateToAssignments(assignment.id)
    },
    [onNavigateToAssignments]
  )

  // Handle announcement click - navigate to Announcements
  const handleAnnouncementClick = useCallback(() => {
    onNavigateToAnnouncements()
  }, [onNavigateToAnnouncements])

  const calendarMaxDate = maxDate ? currentTests.reduce<string | null>((latest, test) => {
    const date = getCalendarTestDate(test)
    return date && (!latest || date > latest) ? date : latest
  }, maxDate) : null

  // Lesson visibility remains owned by the server; permitted reminders extend navigation only.
  const handleDateChange = useCallback((newDate: Date) => {
    if (calendarMaxDate) {
      const newDateStr = format(startOfMonth(newDate), 'yyyy-MM-dd')
      if (newDateStr > calendarMaxDate) {
        // Don't allow navigation past max date
        return
      }
    }
    setCurrentDate(newDate)
  }, [calendarMaxDate])

  const handlePreviousDate = useCallback(() => handleDateChange(subMonths(currentDate, 1)), [currentDate, handleDateChange])
  const handleNextDate = useCallback(() => handleDateChange(addMonths(currentDate, 1)), [currentDate, handleDateChange])
  const handleToday = useCallback(() => {
    if (!classroom.start_date || !classroom.end_date) setCurrentDate(nowInToronto())
    setTodayRequest(value => value + 1)
  }, [classroom.start_date, classroom.end_date])

  if (!hasAnySnapshot && failures.length > 0) {
    return (
      <PageLayout bleedX={false}>
        <PageContent>
          <PageState
            kind="error"
            title="Calendar couldn't load"
            description="Pika couldn't load this classroom's calendar information. Nothing was changed."
            action={(
              <Button type="button" onClick={retryAll} disabled={isRefreshing}>
                {isRefreshing ? 'Retrying...' : 'Retry'}
              </Button>
            )}
          />
        </PageContent>
      </PageLayout>
    )
  }

  if (isInitialLoading) {
    return (
      <PageLayout bleedX={false}>
        <PageContent>
          <PageState kind="loading" title="Loading calendar" />
        </PageContent>
      </PageLayout>
    )
  }

  return (
    <PageLayout bleedX={false} className="min-h-0 flex-1">
      <CalendarActionBar
        className={`sticky top-0 z-sticky-table bg-page calendar-short:top-12 ${viewMode === 'list' ? 'mx-auto w-full max-w-standard' : ''}`}
        viewMode={viewMode}
        currentDate={currentDate}
        rangeStart={classroom.start_date}
        rangeEnd={classroom.end_date}
        onPrev={handlePreviousDate}
        onNext={handleNextDate}
        onToday={handleToday}
        onViewModeChange={handleViewModeChange}
      />
      <PageContent className="flex min-h-0 flex-1 flex-col px-0 pb-0 pt-2">
        <div ref={calendarWorkspaceRef} role="region" aria-label="Calendar workspace" tabIndex={-1} className="flex min-h-0 flex-1 flex-col outline-none">
          {isRefreshing ? <RefreshingIndicator label="Refreshing calendar" className="mb-2" /> : null}
          <CalendarSourceErrors failures={failures} />
          <div className="flex min-h-0 flex-1 flex-col rounded-lg bg-surface">
            <LessonCalendar
              classroom={classroom}
              lessonPlans={currentLessonPlans}
              tests={currentTests}
              onTestClick={test => onNavigateToTests(test.id)}
              materials={currentMaterials}
              assignments={currentAssignments}
              announcements={currentAnnouncements}
              classDays={classDays}
              viewMode={viewMode}
              todayRequest={todayRequest}
              initialSourcesLoading={isRefreshing}
              currentDate={currentDate}
              editable={false}
              showHeader={false}
              constrainToWorkspace
              agendaGutter="comfortable"
              onDateChange={handleDateChange}
              onViewModeChange={handleViewModeChange}
              onAssignmentClick={handleAssignmentClick}
              onMaterialClick={material => onNavigateToMaterial(material.id)}
              onAnnouncementClick={handleAnnouncementClick}
            />
          </div>
        </div>
      </PageContent>
    </PageLayout>
  )
}
