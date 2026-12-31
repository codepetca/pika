'use client'

import { TeacherFollowUp } from '../TeacherFollowUp'

import { rememberTeacherClassroomTab } from '@/lib/teacher-today'

import { fetchCalendarAssignments, invalidateAssignmentLists } from '@/lib/calendar-assignments'
import { dashboardRequest, studentLessonKey, StudentDashboardContext, STUDENT_SCHEDULE_TTL_MS } from '@/lib/student-dashboard-client'
import { useContext, useCallback, useEffect, useId, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { format, parseISO } from 'date-fns'
import { CalendarDays, ChevronDown, ChevronUp } from 'lucide-react'
import { PikaDailyDoodle } from '@/components/PikaLogo'
import { AppShell } from '@/components/AppShell'
import { ClassroomTabBranding } from '@/components/BrowserTabBranding'
import { TeacherClassroomView, TeacherAssignmentsMarkdownEditor, type AssignmentViewMode } from './TeacherClassroomView'
import { assignmentsToMarkdown, markdownToAssignments } from '@/lib/assignment-markdown'
import { StudentTodayTab } from './StudentTodayTab'
import { StudentPreviousClassCards } from './StudentPreviousClassCards'
import { AttendanceScanButton, StudentAttendanceScanner, type AttendanceScannerPilot } from '../StudentAttendanceScanner'
import { StudentAssignmentsTab } from './StudentAssignmentsTab'
import { TeacherAttendanceTab } from './TeacherAttendanceTab'
import { TeacherRosterTab } from './TeacherRosterTab'
import { TeacherGradebookTab } from './TeacherGradebookTab'
import { TeacherSettingsTab } from './TeacherSettingsTab'
import { TeacherLessonCalendarTab, TeacherLessonCalendarSidebar, CalendarSidebarState } from './TeacherLessonCalendarTab'
import { StudentLessonCalendarTab } from './StudentLessonCalendarTab'
import { TeacherResourcesTab } from './TeacherResourcesTab'
import { StudentResourcesTab } from './StudentResourcesTab'
import { TeacherAnnouncementsTab } from './TeacherAnnouncementsTab'
import { StudentAnnouncementsTab } from './StudentAnnouncementsTab'
import { TeacherTestsTab } from './TeacherTestsTab'
import { TeacherBlueprintTab } from './TeacherBlueprintTab'
import { StudentTestsTab } from './StudentTestsTab'
import { StudentGradesTab, type StudentGradesReadHandle } from './StudentGradesTab'
import { StudentPalAmbientSurfaces } from '@/integrations/pal'
import { StudentAchievementsTab } from './StudentAchievementsTab'
import { StudentCalendarDateContent } from '@/components/StudentCalendarDateContent'
import { CalendarSourceErrors, type CalendarSourceFailure } from '@/components/CalendarSourceErrors'
import { StudentNotificationsProvider } from '@/components/StudentNotificationsProvider'
import {
  StudentAttendanceStatus,
  useStudentAttendanceStatusView,
} from '@/components/StudentAttendanceStatus'
import type { StudentAttendanceClassroomState } from '@/lib/validations/student-attendance'
import { ClassDaysProvider, useClassDaysContext } from '@/hooks/useClassDays'
import { getMostRecentClassDayBefore, getPreviousClassDates } from '@/lib/class-days'
import {
  ThreePanelProvider,
  ThreePanelShell,
  LeftSidebar,
  RightSidebar,
  MainContent,
  NavItems,
  useLayoutInitialState,
  useMobileDrawer,
  useRightSidebar,
} from '@/components/layout'
import { getRouteKeyFromTab } from '@/lib/layout-config'
import { notifyPikaLocationChange } from '@/lib/browser-navigation'
import { RichTextViewer } from '@/components/editor'
import { LimitedMarkdown } from '@/components/LimitedMarkdown'
import { Spinner } from '@/components/Spinner'
import {
  STUDENT_TEST_EXAM_MODE_CHANGE_EVENT,
  STUDENT_TEST_ROUTE_EXIT_ATTEMPT_EVENT,
  TEACHER_ASSIGNMENTS_UPDATED_EVENT,
  TEACHER_TESTS_UPDATED_EVENT,
} from '@/lib/events'
import { TeacherTestPreviewPage } from '@/components/TeacherTestPreviewPage'
import { TeacherWorkspaceSplit } from '@/components/teacher-work-surface/TeacherWorkspaceSplit'
import { Button, ConfirmDialog, DialogPanel, TabContentTransition } from '@/ui'
import { PageDensityProvider } from '@/components/PageLayout'
import { useMarkdownPreference } from '@/contexts/MarkdownPreferenceContext'
import { ApiError } from '@/lib/api-error'
import { fetchJSONWithCache, invalidateCachedJSON, prefetchJSON } from '@/lib/request-cache'
import { fetchTeacherRoster } from '@/lib/teacher-roster-read'
import { markClassroomTabSwitchReady, markClassroomTabSwitchStart } from '@/lib/classroom-ux-metrics'
import { getCalendarAnnouncementDate, getCalendarAssignmentDate } from '@/lib/calendar-items'
import { getTodayInToronto } from '@/lib/timezone'
import { useTorontoToday } from '@/hooks/use-toronto-today'
import type {
  Classroom,
  LessonPlan,
  TiptapContent,
  Assignment,
  CalendarAssignment,
  Announcement,
  TestAssessmentWithStats,
} from '@/types'
import {
  getAvailableClassroomTabs,
  isClassroomFeatureEffectivelyEnabled,
  normalizeClassroomFeatureVisibility,
  type ClassroomFeatureVisibility,
} from '@/lib/classroom-feature-visibility'
import {
  clearBlueprintClassroomOverflow,
  readBlueprintClassroomOverflow,
} from '@/lib/blueprint-classroom-handoff'

interface UserInfo {
  id: string
  email: string
  role: 'student' | 'teacher'
  first_name?: string | null
  last_name?: string | null
}

interface SelectedAssignmentInstructions {
  title: string
  instructions: TiptapContent | string | null
}

interface ClassroomPageClientProps {
  teacherTodayEnabled?: boolean
  followUpEnabled?: boolean
  initialNow: number
  classroom: Classroom
  user: UserInfo
  classroomRole?: UserInfo['role']
  teacherClassrooms: Classroom[]
  initialTab?: string
  initialSearchParams?: Record<string, string | undefined>
  palEnabled?: boolean
  attendanceAvailable?: boolean
  attendanceScannerPilot?: AttendanceScannerPilot
  classroomQrAvailable?: boolean
  roomAttendanceAvailable?: boolean
  testExperienceMode?: 'existing' | 'shared'
}

type UpdateSearchOptions = {
  replace?: boolean
}

type UpdateSearchParamsFn = (
  updater: (params: URLSearchParams) => void,
  options?: UpdateSearchOptions
) => void

interface StudentTestExamModeDetail {
  classroomId?: string
  active?: boolean
  testId?: string | null
  testTitle?: string | null
  gradebookCode?: string
  exitsCount?: number
  awayTotalSeconds?: number
}

interface PendingExamNavigation {
  targetLabel: string
  source: string
  nextTab: string | null
  navigate: () => void
}

interface StudentCalendarSources {
  classroomId: string
  assignments: CalendarAssignment[]
  announcements: Announcement[]
}

type StudentCalendarSource = 'todayLessonPlan' | 'lastClassLessonPlan' | 'assignments' | 'announcements'

interface StudentCalendarSourceStatus {
  classroomId: string | null
  error: boolean
  hasLoadedSnapshot: boolean
  isLoading: boolean
}

const initialStudentCalendarSourceStatus = (): Record<StudentCalendarSource, StudentCalendarSourceStatus> => ({
  todayLessonPlan: { classroomId: null, error: false, hasLoadedSnapshot: false, isLoading: true },
  lastClassLessonPlan: { classroomId: null, error: false, hasLoadedSnapshot: false, isLoading: true },
  assignments: { classroomId: null, error: false, hasLoadedSnapshot: false, isLoading: true },
  announcements: { classroomId: null, error: false, hasLoadedSnapshot: false, isLoading: true },
})

function buildInitialQueryString(
  initialSearchParams: Record<string, string | undefined> | undefined,
  initialTab: string | undefined,
) {
  const initial = new URLSearchParams()
  for (const [key, value] of Object.entries(initialSearchParams || {})) {
    if (value) initial.set(key, value)
  }
  if (!initial.get('tab') && initialTab) {
    initial.set('tab', initialTab)
  }
  return initial.toString()
}

export function ClassroomPageClient({
  teacherTodayEnabled = false,
  followUpEnabled = false,
  initialNow,
  classroom,
  user,
  classroomRole,
  teacherClassrooms,
  initialTab,
  initialSearchParams,
  palEnabled = false,
  attendanceAvailable = true,
  attendanceScannerPilot,
  classroomQrAvailable = false,
  roomAttendanceAvailable = false,
  testExperienceMode = 'existing',
}: ClassroomPageClientProps) {
  const { leftSidebarExpanded } = useLayoutInitialState()
  const [clientClassroom, setClientClassroom] = useState(classroom)
  const [clientTeacherClassrooms, setClientTeacherClassrooms] = useState(teacherClassrooms)

  const experienceRole = classroomRole ?? user.role
  const isTeacher = experienceRole === 'teacher'
  const palAvailable = palEnabled
  const effectiveClassroom = clientClassroom.id === classroom.id ? clientClassroom : classroom
  const featureVisibility = useMemo(
    () => {
      const preference = normalizeClassroomFeatureVisibility(
        effectiveClassroom.feature_visibility,
      )
      return {
        ...preference,
        attendance: attendanceAvailable && preference.attendance,
      }
    },
    [attendanceAvailable, effectiveClassroom.feature_visibility],
  )
  const isArchived = isTeacher && !!effectiveClassroom.archived_at
  const basePath = `/classrooms/${effectiveClassroom.id}`
  const defaultTab = isTeacher ? 'daily' : 'today'
  const validTabs = useMemo(
    () => getAvailableClassroomTabs(experienceRole, featureVisibility, palAvailable),
    [experienceRole, featureVisibility, palAvailable],
  )

  const initialQueryString = buildInitialQueryString(initialSearchParams, initialTab)
  const routeQueryKey = `${effectiveClassroom.id}\n${initialQueryString}`
  const [queryString, setQueryString] = useState(initialQueryString)
  const queryStringRef = useRef(queryString)
  const routeQueryKeyRef = useRef(routeQueryKey)
  const effectiveQueryString =
    routeQueryKeyRef.current === routeQueryKey ? queryString : initialQueryString
  queryStringRef.current = effectiveQueryString

  useEffect(() => {
    queryStringRef.current = effectiveQueryString
  }, [effectiveQueryString])

  useEffect(() => {
    setClientClassroom(classroom)
  }, [classroom])

  useEffect(() => {
    setClientTeacherClassrooms(teacherClassrooms)
  }, [teacherClassrooms])

  const handleClassroomUpdated = useCallback((updatedClassroom: Classroom) => {
    setClientClassroom((current) => (
      current.id === updatedClassroom.id ? { ...current, ...updatedClassroom } : current
    ))
    setClientTeacherClassrooms((current) => (
      current.some((c) => c.id === updatedClassroom.id)
        ? current.map((c) => (c.id === updatedClassroom.id ? { ...c, ...updatedClassroom } : c))
        : current
    ))
  }, [])

  useEffect(() => {
    routeQueryKeyRef.current = routeQueryKey
    queryStringRef.current = initialQueryString
    setQueryString(initialQueryString)
  }, [initialQueryString, routeQueryKey])

  useEffect(() => {
    const syncFromLocation = () => {
      const fromLocation = new URLSearchParams(window.location.search)
      const next = fromLocation.toString()
      queryStringRef.current = next
      setQueryString(next)
    }
    syncFromLocation()
    window.addEventListener('popstate', syncFromLocation)
    return () => window.removeEventListener('popstate', syncFromLocation)
  }, [])

  const updateSearchParams = useCallback<UpdateSearchParamsFn>(
    (updater, options = {}) => {
      const params = new URLSearchParams(queryStringRef.current)
      updater(params)
      const next = params.toString()
      if (next === queryStringRef.current) return

      const nextUrl = next ? `${basePath}?${next}` : basePath
      const nextState = window.history.state ? { ...window.history.state } : {}
      if (options.replace) {
        window.history.replaceState(nextState, '', nextUrl)
      } else {
        window.history.pushState(nextState, '', nextUrl)
      }
      notifyPikaLocationChange()
      queryStringRef.current = next
      setQueryString(next)
    },
    [basePath]
  )

  const activeSearchParams = useMemo(() => new URLSearchParams(effectiveQueryString), [effectiveQueryString])
  const tab = activeSearchParams.get('tab')
  const activeTab = (validTabs as readonly string[]).includes(tab ?? '') ? (tab as string) : defaultTab

  useEffect(() => {
    if ((validTabs as readonly string[]).includes(tab ?? '')) return
    updateSearchParams((params) => {
      params.set('tab', defaultTab)
      params.delete('assignmentId')
      params.delete('materialId')
      params.delete('surveyId')
      params.delete('assignmentStudentId')
      params.delete('quizId')
      params.delete('testId')
      params.delete('testMode')
      params.delete('testStudentId')
      params.delete('section')
      params.delete('gradebookSection')
    }, { replace: true })
  }, [defaultTab, tab, updateSearchParams, validTabs])

  useEffect(() => {
    if (!teacherTodayEnabled || !isTeacher || user.role !== 'teacher' || !validTabs.includes(activeTab as typeof validTabs[number])) return
    try { rememberTeacherClassroomTab(window.localStorage, user.id, effectiveClassroom.id, activeTab) } catch { /* Storage is optional. */ }
  }, [teacherTodayEnabled, isTeacher, user.id, user.role, effectiveClassroom.id, activeTab, validTabs])

  // Determine route key for layout config
  const routeKey = getRouteKeyFromTab(activeTab, experienceRole)

  const classroomPage = (
    <ThreePanelProvider
      routeKey={routeKey}
      initialLeftExpanded={leftSidebarExpanded}
    >
      <ClassDaysProvider
        classroomId={effectiveClassroom.id}
        dashboardActorId={experienceRole === 'student' && testExperienceMode === 'shared' ? user.id : undefined}
      >
        <ClassroomPageContent
          initialNow={initialNow}
          teacherTodayEnabled={teacherTodayEnabled}
          followUpEnabled={followUpEnabled}
          classroom={effectiveClassroom}
          user={user}
          classroomRole={experienceRole}
          testExperienceMode={testExperienceMode}
          teacherClassrooms={clientTeacherClassrooms}
          activeTab={activeTab}
          isArchived={isArchived}
          searchParams={activeSearchParams}
          updateSearchParams={updateSearchParams}
          onClassroomUpdated={handleClassroomUpdated}
          palEnabled={palAvailable}
          availableTabs={validTabs}
          featureVisibility={featureVisibility}
          attendanceScannerPilot={attendanceScannerPilot}
          classroomQrAvailable={classroomQrAvailable}
          roomAttendanceAvailable={roomAttendanceAvailable}
        />
      </ClassDaysProvider>
    </ThreePanelProvider>
  )

  return (
    <>
      <ClassroomTabBranding classroom={effectiveClassroom} />
      {classroomPage}
      {!isTeacher && isClassroomFeatureEffectivelyEnabled(featureVisibility, 'achievements', palAvailable) ? (
        <StudentPalAmbientSurfaces key={effectiveClassroom.id} scopeKey={effectiveClassroom.id} />
      ) : null}
    </>
  )
}

function StudentTodayPlanSidebar({
  mobileHistory,
  attendanceState,
  attendanceRefreshing,
  attendanceNow,
  todayDate,
  todayLessonPlan,
  lastClassLessonPlan,
  lastClassDate,
  lastClassLoading,
  lastClassHasSnapshot,
  todayAssignments,
  todayAnnouncements,
  lastClassAssignments,
  lastClassAnnouncements,
  calendarFailures,
  calendarRefreshing,
  onAssignmentClick,
  onAnnouncementClick,
}: {
  mobileHistory?: {
    classroomId: string
    dates: string[]
    assignments: CalendarAssignment[]
    announcements: Announcement[]
  }
  attendanceState: StudentAttendanceClassroomState | undefined
  attendanceRefreshing: boolean
  attendanceNow: Date
  todayDate: string
  todayLessonPlan: LessonPlan | null
  lastClassLessonPlan: LessonPlan | null
  lastClassDate: string | null
  lastClassLoading: boolean
  lastClassHasSnapshot: boolean
  todayAssignments: CalendarAssignment[]
  todayAnnouncements: Announcement[]
  lastClassAssignments: CalendarAssignment[]
  lastClassAnnouncements: Announcement[]
  calendarFailures: CalendarSourceFailure[]
  calendarRefreshing: boolean
  onAssignmentClick: (assignment: CalendarAssignment) => void
  onAnnouncementClick: () => void
}) {
  const historyId = mobileHistory ? `student-previous-class-days-${mobileHistory.classroomId}` : undefined
  const [previousDaysOpen, setPreviousDaysOpen] = useState(false)
  const mobileCalendar = Boolean(mobileHistory)
  const hasPreviousDays = Boolean(mobileHistory?.dates.length)
  const matchingLatestPlan = lastClassLessonPlan?.classroom_id === mobileHistory?.classroomId
    && lastClassLessonPlan?.date === mobileHistory?.dates[0]
    ? lastClassLessonPlan
    : null
  const DateHeading = mobileCalendar ? 'h2' : 'h3'
  const visibleFailures = mobileCalendar && !previousDaysOpen
    ? calendarFailures.filter(failure => failure.id !== 'last-class-lesson-plan')
    : calendarFailures

  return (
    <div
      data-student-today-plan-region
      tabIndex={-1}
      className={mobileCalendar
        ? `flex min-h-0 flex-col ${previousDaysOpen ? 'gap-0' : 'gap-2'}`
        : 'flex h-full min-h-0 flex-col'}
    >
      {calendarRefreshing ? (
        <div role="status" className={`flex items-center gap-2 text-sm text-text-muted${mobileCalendar ? '' : ' px-4 pt-4'}`}>
          <Spinner size="sm" />
          <span>Refreshing calendar information</span>
        </div>
      ) : null}
      {visibleFailures.length > 0 ? (
        <div className={mobileCalendar ? undefined : 'px-4 pt-4'}>
          <CalendarSourceErrors failures={visibleFailures} />
        </div>
      ) : null}
      <section className={mobileCalendar
        ? `flex flex-col gap-1 rounded-lg bg-surface-selected px-6 pt-4 ${hasPreviousDays ? 'pb-2' : 'pb-4'}`
        : 'flex min-h-0 flex-1 flex-col gap-3 p-4'}>
        <div className="flex items-center justify-between gap-2">
          <DateHeading className={mobileCalendar ? 'text-sm font-semibold text-primary' : 'text-sm font-semibold text-text-default'}>
            <time dateTime={todayDate} aria-current="date">Today</time>
          </DateHeading>
          <PikaDailyDoodle today={todayDate} />
        </div>
        <StudentAttendanceStatus
          state={attendanceState}
          refreshing={attendanceRefreshing}
          now={attendanceNow}
          variant="banner"
        />
        <StudentCalendarDateContent
          lessonPlan={todayLessonPlan}
          assignments={todayAssignments}
          announcements={todayAnnouncements}
          onAssignmentClick={onAssignmentClick}
          onAnnouncementClick={onAnnouncementClick}
        />
        {hasPreviousDays && (
          <div className="flex justify-center">
            <Button
              type="button"
              variant="ghost"
              className="min-h-11 max-w-full whitespace-normal px-2 text-sm"
              aria-expanded={previousDaysOpen}
              aria-controls={historyId}
              onClick={() => setPreviousDaysOpen(open => !open)}
            >
              {previousDaysOpen ? 'Hide previous class days' : 'Show previous class days'}
              {previousDaysOpen ? <ChevronUp className="h-4 w-4" aria-hidden="true" /> : <ChevronDown className="h-4 w-4" aria-hidden="true" />}
            </Button>
          </div>
        )}
      </section>

      {mobileHistory ? (
        hasPreviousDays && (
          <div id={historyId} hidden={!previousDaysOpen}>
            {previousDaysOpen && (
              <StudentPreviousClassCards
                key={`${mobileHistory.classroomId}:${mobileHistory.dates.join(',')}`}
                {...mobileHistory}
                latestPlan={matchingLatestPlan}
                latestLoading={lastClassLoading && !lastClassHasSnapshot}
                onAssignmentClick={onAssignmentClick}
                onAnnouncementClick={onAnnouncementClick}
              />
            )}
          </div>
        )
      ) : (
        <section className="flex min-h-0 flex-1 flex-col gap-3 p-4">
          {lastClassDate && (
            <h3 className="text-sm font-semibold text-text-default">
              <time dateTime={lastClassDate}>{format(parseISO(lastClassDate), 'EEE MMM d')}</time>
            </h3>
          )}
          {!lastClassDate ? (
            <p className="text-sm text-text-muted">
              No previous class day yet.
            </p>
          ) : lastClassLoading && !lastClassHasSnapshot ? (
            <div className="flex min-h-0 flex-1 items-center justify-center">
              <Spinner />
            </div>
          ) : (
            <StudentCalendarDateContent
              lessonPlan={lastClassLessonPlan}
              assignments={lastClassAssignments}
              announcements={lastClassAnnouncements}
              onAssignmentClick={onAssignmentClick}
              onAnnouncementClick={onAnnouncementClick}
            />
          )}
        </section>
      )}
    </div>
  )
}

function StudentTodayWorkspace({
  classroom,
  studentId,
  isActive,
  attendanceScannerPilot,
  todayDate,
  todayLessonPlan,
  lastClassLessonPlan,
  lastClassDate,
  lastClassLoading,
  lastClassHasSnapshot,
  calendarAssignments,
  calendarAnnouncements,
  calendarFailures,
  calendarRefreshing,
  onAssignmentClick,
  onAnnouncementClick,
  onLessonPlanLoad,
  onLessonPlanLoading,
  onLessonPlanError,
  lessonPlanRequestVersion,
}: {
  classroom: Classroom
  studentId: string
  isActive: boolean
  attendanceScannerPilot?: AttendanceScannerPilot
  todayDate: string
  todayLessonPlan: LessonPlan | null
  lastClassLessonPlan: LessonPlan | null
  lastClassDate: string | null
  lastClassLoading: boolean
  lastClassHasSnapshot: boolean
  calendarAssignments: CalendarAssignment[]
  calendarAnnouncements: Announcement[]
  calendarFailures: CalendarSourceFailure[]
  calendarRefreshing: boolean
  onAssignmentClick: (assignment: CalendarAssignment) => void
  onAnnouncementClick: () => void
  onLessonPlanLoad: (plan: LessonPlan | null, classroomId: string) => void
  onLessonPlanLoading: (classroomId: string) => void
  onLessonPlanError: (classroomId: string) => void
  lessonPlanRequestVersion: number
}) {
  const [planPaneWidth, setPlanPaneWidth] = useState(34)
  const { classDays } = useClassDaysContext()
  const previousClassDates = useMemo(() => getPreviousClassDates(classDays, todayDate, 5), [classDays, todayDate])
  const { view: attendanceView, refreshing: attendanceRefreshing, now: attendanceNow } =
    useStudentAttendanceStatusView(studentId, isActive)
  const attendanceState = attendanceView?.classrooms.find(
    (item) => item.classroomId === classroom.id,
  )
  const todayAssignments = calendarAssignments.filter(
    (assignment) => getCalendarAssignmentDate(assignment) === todayDate,
  )
  const todayAnnouncements = calendarAnnouncements.filter(
    (announcement) => getCalendarAnnouncementDate(announcement) === todayDate,
  )
  const lastClassAssignments = lastClassDate
    ? calendarAssignments.filter((assignment) => getCalendarAssignmentDate(assignment) === lastClassDate)
    : []
  const lastClassAnnouncements = lastClassDate
    ? calendarAnnouncements.filter((announcement) => getCalendarAnnouncementDate(announcement) === lastClassDate)
    : []
  return (
    <StudentAttendanceScanner
      pilot={attendanceScannerPilot}
      classroomIds={isActive ? [classroom.id] : []}
      view={attendanceView}
      now={attendanceNow}
      surface="daily"
    >
      {scanAction => {
        const onScan = scanAction(classroom.id)
        const planProps = {
          attendanceState: onScan ? undefined : attendanceState,
          attendanceRefreshing,
          attendanceNow,
          todayDate,
          todayLessonPlan,
          lastClassLessonPlan,
          lastClassDate,
          lastClassLoading,
          lastClassHasSnapshot,
          todayAssignments,
          todayAnnouncements,
          lastClassAssignments,
          lastClassAnnouncements,
          calendarFailures,
          calendarRefreshing,
          onAssignmentClick,
          onAnnouncementClick,
        }
        return (
          <>
            {onScan && (
              <div className="mt-2 shrink-0">
                <AttendanceScanButton classroomTitle={classroom.title} onScan={onScan} fullWidth />
              </div>
            )}
            <TeacherWorkspaceSplit
              className="flex-1 pt-2"
              splitVariant="gapped"
              primaryClassName="min-h-0"
              inspectorClassName="hidden min-h-0 rounded-lg bg-surface lg:block"
              inspectorCollapsed={false}
              inspectorWidth={planPaneWidth}
              minInspectorPx={300}
              minPrimaryPx={480}
              minInspectorPercent={28}
              maxInspectorPercent={46}
              onInspectorWidthChange={setPlanPaneWidth}
              dividerLabel="Resize today and plan panes"
              primary={
                <StudentTodayTab
                  classroom={classroom}
                  studentId={studentId}
                  layout="pane"
                  mobilePlan={
                    <StudentTodayPlanSidebar
                      key={classroom.id}
                      {...planProps}
                      mobileHistory={{
                        classroomId: classroom.id,
                        dates: previousClassDates,
                        assignments: calendarAssignments,
                        announcements: calendarAnnouncements,
                      }}
                    />
                  }
                  onLessonPlanLoad={onLessonPlanLoad}
                  onLessonPlanLoading={onLessonPlanLoading}
                  onLessonPlanError={onLessonPlanError}
                  lessonPlanRequestVersion={lessonPlanRequestVersion}
                />
              }
              inspector={<StudentTodayPlanSidebar {...planProps} />}
            />
          </>
        )
      }}
    </StudentAttendanceScanner>
  )
}

// Separate component to access ThreePanelProvider context
function ClassroomPageContent({
  teacherTodayEnabled,
  followUpEnabled,
  initialNow,
  classroom,
  user,
  classroomRole,
  testExperienceMode,
  teacherClassrooms,
  activeTab,
  isArchived,
  searchParams,
  updateSearchParams,
  onClassroomUpdated,
  palEnabled,
  availableTabs,
  featureVisibility,
  attendanceScannerPilot,
  classroomQrAvailable,
  roomAttendanceAvailable,
}: {
  initialNow: number
  teacherTodayEnabled: boolean
  followUpEnabled: boolean
  classroom: Classroom
  user: UserInfo
  classroomRole: UserInfo['role']
  testExperienceMode: 'existing' | 'shared'
  teacherClassrooms: Classroom[]
  activeTab: string
  isArchived: boolean
  searchParams: URLSearchParams
  updateSearchParams: UpdateSearchParamsFn
  onClassroomUpdated: (classroom: Classroom) => void
  palEnabled: boolean
  availableTabs: readonly string[]
  featureVisibility: ClassroomFeatureVisibility
  attendanceScannerPilot?: AttendanceScannerPilot
  classroomQrAvailable: boolean
  roomAttendanceAvailable: boolean
}) {
  const currentTorontoDate = useTorontoToday()
  const dashboardActorId = useContext(StudentDashboardContext)?.actorId
  const { openLeft, close: closeMobileDrawer } = useMobileDrawer()
  const { setWidth: setRightSidebarWidth, isOpen: isRightSidebarOpen, setOpen: setRightSidebarOpen } = useRightSidebar()
  const {
    classDays,
    error: classDaysError,
    hasLoadedSnapshot: hasLoadedClassDays,
  } = useClassDaysContext()
  const { showMarkdown } = useMarkdownPreference()
  const isTeacher = classroomRole === 'teacher'
  const assignmentIdParam = searchParams.get('assignmentId')
  const materialIdParam = activeTab === 'assignments' ? searchParams.get('materialId') : null
  const surveyIdParam = activeTab === 'assignments' ? searchParams.get('surveyId') : null
  const assignmentStudentIdParam = searchParams.get('assignmentStudentId')
  const testIdParam = activeTab === 'tests' ? searchParams.get('testId') : null
  const rawTestModeParam = searchParams.get('testMode')
  const testModeParam =
    activeTab === 'tests' && (rawTestModeParam === 'authoring' || rawTestModeParam === 'grading')
      ? rawTestModeParam
      : null
  const testStudentIdParam = activeTab === 'tests' ? searchParams.get('testStudentId') : null
  const sectionParam = searchParams.get('section')
  const gradebookSectionParam = searchParams.get('gradebookSection')
  const reviewClassDaysAfterCreation = searchParams.get('reviewClassDays') === '1'
  const [followUpOpen, setFollowUpOpen] = useState(false)
  const [blueprintOverflowLessonTemplates, setBlueprintOverflowLessonTemplates] = useState<string[]>([])
  const [mountedTabs, setMountedTabs] = useState<Record<string, boolean>>(() => ({
    [activeTab]: true,
  }))
  const mountedTabsRef = useRef(mountedTabs)
  mountedTabsRef.current = mountedTabs
  const studentGradesReadRef = useRef<StudentGradesReadHandle>(null)
  const lastTabIntentRef = useRef<Record<string, number>>({})
  const prefetchedTeacherTestsRef = useRef(new Set<string>())
  const testsPrefetchInstance = useId()
  const testsSummaryCacheKey = `teacher-tests-summary:${classroom.id}:${user.id}:${testsPrefetchInstance}`
  const scrollPositionsRef = useRef<Record<string, number>>({})
  const prevActiveTabRef = useRef(activeTab)
  const [studentTestExamMode, setStudentTestExamMode] = useState<{
    active: boolean
    testId: string | null
    testTitle: string | null
    gradebookCode?: string
    exitsCount: number
    awayTotalSeconds: number
  }>({
    active: false,
    testId: null,
    testTitle: null,
    exitsCount: 0,
    awayTotalSeconds: 0,
  })
  const hideLeftRailForExamMode = !isTeacher && activeTab === 'tests' && studentTestExamMode.active
  const classDaysNeedSetup =
    hasLoadedClassDays &&
    !classDaysError &&
    classDays.length === 0
  const isViewingClassDaysSettings = activeTab === 'settings' && sectionParam === 'class-days'
  const showClassDaysSetupPrompt =
    isTeacher &&
    !isArchived &&
    !isViewingClassDaysSettings &&
    (classDaysNeedSetup || reviewClassDaysAfterCreation)

  useEffect(() => {
    setBlueprintOverflowLessonTemplates(
      reviewClassDaysAfterCreation
        ? readBlueprintClassroomOverflow(classroom.id)
        : [],
    )
  }, [classroom.id, reviewClassDaysAfterCreation])

  const logStudentTestRouteExitAttempt = useCallback((
    source: string,
    metadata?: Record<string, unknown>,
    options?: { dedupe?: boolean }
  ) => {
    if (isTeacher) return
    window.dispatchEvent(
      new CustomEvent(STUDENT_TEST_ROUTE_EXIT_ATTEMPT_EVENT, {
        detail: {
          classroomId: classroom.id,
          source,
          metadata: metadata || null,
          dedupe: options?.dedupe === true,
        },
      })
    )
  }, [classroom.id, isTeacher])

  const requestExamModeNavigation = useCallback((pending: PendingExamNavigation) => {
    const examModeActive =
      !isTeacher &&
      activeTab === 'tests' &&
      studentTestExamMode.active

    const leavingTestsRoute = pending.nextTab == null || pending.nextTab !== 'tests'
    if (!examModeActive || !leavingTestsRoute) {
      pending.navigate()
      return true
    }

    logStudentTestRouteExitAttempt(pending.source, {
      blocked: true,
      target: pending.targetLabel,
      next_tab: pending.nextTab,
    })
    return false
  }, [activeTab, isTeacher, logStudentTestRouteExitAttempt, studentTestExamMode.active])

  const navigateInClassroom = useCallback<UpdateSearchParamsFn>(
    (updater, options) => {
      const previewParams = new URLSearchParams(searchParams.toString())
      updater(previewParams)
      const nextTab = previewParams.get('tab') ?? activeTab

      requestExamModeNavigation({
        targetLabel: `${nextTab} tab`,
        source: 'tab_navigation',
        nextTab,
        navigate: () => {
          updateSearchParams((params) => {
            updater(params)
          }, options)
        },
      })
    },
    [activeTab, requestExamModeNavigation, searchParams, updateSearchParams]
  )

  useEffect(() => {
    if (!isTeacher || activeTab !== 'tests') return

    const hasInvalidMode =
      rawTestModeParam !== null && rawTestModeParam !== 'authoring' && rawTestModeParam !== 'grading'
    const hasDanglingMode = !testIdParam && rawTestModeParam !== null
    const hasDanglingStudent =
      testStudentIdParam !== null && (!testIdParam || testModeParam !== 'grading')

    if (!hasInvalidMode && !hasDanglingMode && !hasDanglingStudent) return

    navigateInClassroom((params) => {
      if (!testIdParam) {
        params.delete('testMode')
        params.delete('testStudentId')
        return
      }

      if (hasInvalidMode) {
        params.delete('testMode')
      }
      if (testModeParam !== 'grading') {
        params.delete('testStudentId')
      }
    }, { replace: true })
  }, [
    activeTab,
    isTeacher,
    navigateInClassroom,
    rawTestModeParam,
    testIdParam,
    testModeParam,
    testStudentIdParam,
  ])

  useEffect(() => {
    if (isTeacher) return

    const handleExamModeChange = (event: Event) => {
      const detail = (event as CustomEvent<StudentTestExamModeDetail>).detail
      if (detail?.classroomId && detail.classroomId !== classroom.id) return
      setStudentTestExamMode({
        active: detail?.active === true,
        testId: detail?.testId || null,
        gradebookCode: detail?.active === true ? detail.gradebookCode : undefined,
        testTitle: detail?.active === true ? (detail?.testTitle || null) : null,
        exitsCount: detail?.active === true ? Math.max(0, Number(detail?.exitsCount || 0)) : 0,
        awayTotalSeconds:
          detail?.active === true ? Math.max(0, Number(detail?.awayTotalSeconds || 0)) : 0,
      })
    }

    window.addEventListener(STUDENT_TEST_EXAM_MODE_CHANGE_EVENT, handleExamModeChange)
    return () => {
      window.removeEventListener(STUDENT_TEST_EXAM_MODE_CHANGE_EVENT, handleExamModeChange)
    }
  }, [classroom.id, isTeacher])

  useEffect(() => {
    if (!hideLeftRailForExamMode) return
    closeMobileDrawer()
  }, [closeMobileDrawer, hideLeftRailForExamMode])

  const handleHomeNavigationAttempt = useCallback((href: string) => {
    return requestExamModeNavigation({
      targetLabel: 'home',
      source: 'home_navigation',
      nextTab: null,
      navigate: () => {
        window.location.assign(href)
      },
    })
  }, [requestExamModeNavigation])

  useEffect(() => {
    setMountedTabs((previous) => {
      const next = Object.fromEntries(
        Object.entries(previous).filter(([tab]) => availableTabs.includes(tab)),
      )
      if (next[activeTab]) return next
      return { ...next, [activeTab]: true }
    })
  }, [activeTab, availableTabs])

  useLayoutEffect(() => {
    if (isTeacher || activeTab !== 'grades') return
    const rememberGradesScroll = () => {
      scrollPositionsRef.current.grades = window.scrollY
    }
    window.addEventListener('scroll', rememberGradesScroll, { passive: true })
    return () => window.removeEventListener('scroll', rememberGradesScroll)
  }, [activeTab, isTeacher])

  useEffect(() => {
    const previousTab = prevActiveTabRef.current
    if (isTeacher || previousTab !== 'grades') {
      scrollPositionsRef.current[previousTab] = window.scrollY
    }
    prevActiveTabRef.current = activeTab
    const nextScrollTop = scrollPositionsRef.current[activeTab] ?? 0
    window.scrollTo({ top: nextScrollTop, left: 0, behavior: 'auto' })
  }, [activeTab, isTeacher])

  // State for selected assignment instructions (assignments tab)
  const [selectedAssignment, setSelectedAssignment] = useState<SelectedAssignmentInstructions | null>(null)

  // State for today's lesson plan (student today tab)
  const [todayLessonPlanState, setTodayLessonPlanState] = useState<{
    classroomId: string
    date: string
    plan: LessonPlan | null
  }>({ classroomId: classroom.id, date: currentTorontoDate, plan: null })
  const todayLessonPlan = (
    todayLessonPlanState.classroomId === classroom.id &&
    todayLessonPlanState.date === currentTorontoDate
  )
    ? todayLessonPlanState.plan
    : null
  const [lastClassLessonPlan, setLastClassLessonPlan] = useState<LessonPlan | null>(null)
  const [lastClassLessonPlanDate, setLastClassLessonPlanDate] = useState<string | null>(null)
  const [lastClassLessonPlanLoading, setLastClassLessonPlanLoading] = useState(false)
  const [todayLessonPlanRequestVersion, setTodayLessonPlanRequestVersion] = useState(0)
  const [lastClassLessonPlanRequestVersion, setLastClassLessonPlanRequestVersion] = useState(0)
  const lastClassLessonPlanSnapshotKeyRef = useRef<string | null>(null)
  const [studentCalendarSources, setStudentCalendarSources] = useState<StudentCalendarSources>({
    classroomId: classroom.id,
    assignments: [],
    announcements: [],
  })
  const [studentCalendarSourceStatus, setStudentCalendarSourceStatus] = useState(
    initialStudentCalendarSourceStatus,
  )
  const studentCalendarRequestIdsRef = useRef<Record<StudentCalendarSource, number>>({
    todayLessonPlan: 0,
    lastClassLessonPlan: 0,
    assignments: 0,
    announcements: 0,
  })
  const studentCalendarClassroomIdRef = useRef(classroom.id)
  const retryingStudentCalendarSourcesRef = useRef<Set<StudentCalendarSource>>(new Set())
  const studentCalendarRetryFocusRef = useRef<HTMLElement | null>(null)
  studentCalendarClassroomIdRef.current = classroom.id

  useEffect(() => {
    setStudentCalendarSourceStatus((current) => ({
      ...current,
      todayLessonPlan: {
        classroomId: classroom.id,
        error: false,
        hasLoadedSnapshot: false,
        isLoading: true,
      },
    }))
  }, [classroom.id, currentTorontoDate])

  // State for calendar sidebar (teacher calendar tab)
  const [calendarSidebarState, setCalendarSidebarState] = useState<CalendarSidebarState | null>(null)

  // State for selected test (teacher tests tab)
  const [selectedTest, setSelectedTest] = useState<TestAssessmentWithStats | null>(null)
  const [pendingAssessmentDelete, setPendingAssessmentDelete] = useState<{
    test: TestAssessmentWithStats
    responsesCount: number
  } | null>(null)
  const [isDeletingAssessment, setIsDeletingAssessment] = useState(false)
  const [teacherTestPreview, setTeacherTestPreview] = useState<{
    testId: string
    title: string | null
    gradebookCode?: string
  } | null>(null)
  const [testsTabClickToken, setTestsTabClickToken] = useState(0)

  const handleSelectTest = useCallback((test: TestAssessmentWithStats | null) => {
    setSelectedTest(test)
  }, [])

  useEffect(() => {
    if (activeTab === 'tests') {
      setSelectedTest(null)
    }
  }, [activeTab])

  useEffect(() => {
    if (activeTab !== 'tests') {
      setTeacherTestPreview(null)
    }
  }, [activeTab])

  useEffect(() => {
    if (!teacherTestPreview) return
    if (!selectedTest) return
    if (selectedTest.id === teacherTestPreview.testId) return
    setTeacherTestPreview(null)
  }, [selectedTest, teacherTestPreview])

  // State for markdown editing (teacher assignments tab - summary view only)
  const [assignmentViewMode, setAssignmentViewMode] = useState<AssignmentViewMode>('summary')
  const [assignmentEditMode, setAssignmentEditMode] = useState(false)
  const [isAssignmentMarkdownDialogOpen, setIsAssignmentMarkdownDialogOpen] = useState(false)
  const [markdownContent, setMarkdownContent] = useState('')
  const [markdownError, setMarkdownError] = useState<string | null>(null)
  const [markdownWarning, setMarkdownWarning] = useState<string | null>(null)
  const [warningsAcknowledged, setWarningsAcknowledged] = useState(false)
  const [bulkSaving, setBulkSaving] = useState(false)
  const [markdownLoading, setMarkdownLoading] = useState(false)
  const [hasRichContent, setHasRichContent] = useState(false)
  const [assignmentsCache, setAssignmentsCache] = useState<Assignment[]>([])

  // Track previous states for detecting transitions
  const abortControllerRef = useRef<AbortController | null>(null)
  const markdownStaleRef = useRef(true) // Start stale so first open loads

  const handleSelectAssignment = useCallback((assignment: SelectedAssignmentInstructions | null) => {
    setSelectedAssignment(assignment)
  }, [])

  const handleSetLessonPlan = useCallback((plan: LessonPlan | null, loadedClassroomId: string) => {
    if (loadedClassroomId !== classroom.id) return
    setTodayLessonPlanState({ classroomId: loadedClassroomId, date: currentTorontoDate, plan })
    setStudentCalendarSourceStatus((current) => ({
      ...current,
      todayLessonPlan: {
        classroomId: loadedClassroomId,
        error: false,
        hasLoadedSnapshot: true,
        isLoading: false,
      },
    }))
  }, [classroom.id, currentTorontoDate])

  const handleTodayLessonPlanLoading = useCallback((loadedClassroomId: string) => {
    if (loadedClassroomId !== classroom.id) return
    setStudentCalendarSourceStatus((current) => ({
      ...current,
      todayLessonPlan: {
        classroomId: loadedClassroomId,
        error: current.todayLessonPlan.classroomId === loadedClassroomId && current.todayLessonPlan.error,
        hasLoadedSnapshot: current.todayLessonPlan.classroomId === loadedClassroomId && current.todayLessonPlan.hasLoadedSnapshot,
        isLoading: true,
      },
    }))
  }, [classroom.id])

  const handleTodayLessonPlanError = useCallback((loadedClassroomId: string) => {
    if (loadedClassroomId !== classroom.id) return
    setStudentCalendarSourceStatus((current) => ({
      ...current,
      todayLessonPlan: {
        ...current.todayLessonPlan,
        classroomId: loadedClassroomId,
        error: true,
        isLoading: false,
      },
    }))
  }, [classroom.id])

  const handleStudentCalendarAssignmentClick = useCallback((assignment: CalendarAssignment) => {
    navigateInClassroom((params) => {
      params.set('tab', 'assignments')
      params.set('assignmentId', assignment.id)
      params.delete('assignmentStudentId')
      params.delete('materialId')
      params.delete('surveyId')
    })
  }, [navigateInClassroom])

  const handleStudentCalendarAnnouncementClick = useCallback(() => {
    navigateInClassroom((params) => {
      params.set('tab', 'announcements')
      params.delete('section')
      params.delete('assignmentId')
      params.delete('materialId')
      params.delete('surveyId')
    })
  }, [navigateInClassroom])

  useEffect(() => {
    if (isTeacher || activeTab !== 'today') return

    const source: StudentCalendarSource = 'lastClassLessonPlan'
    const requestedClassroomId = classroom.id
    const requestId = studentCalendarRequestIdsRef.current[source] + 1
    studentCalendarRequestIdsRef.current[source] = requestId
    const lastClassDate = getMostRecentClassDayBefore(classDays, currentTorontoDate)
    setLastClassLessonPlanDate(lastClassDate)

    if (!lastClassDate) {
      setLastClassLessonPlan(null)
      setLastClassLessonPlanLoading(false)
      setStudentCalendarSourceStatus((current) => ({
        ...current,
        [source]: { classroomId: requestedClassroomId, error: false, hasLoadedSnapshot: true, isLoading: false },
      }))
      return
    }

    const snapshotKey = `${requestedClassroomId}:${lastClassDate}`
    const hasCurrentSnapshot = lastClassLessonPlanSnapshotKeyRef.current === snapshotKey
    if (!hasCurrentSnapshot) setLastClassLessonPlan(null)
    let cancelled = false
    setLastClassLessonPlanLoading(true)
    setStudentCalendarSourceStatus((current) => ({
      ...current,
      [source]: {
        classroomId: requestedClassroomId,
        error: retryingStudentCalendarSourcesRef.current.has(source) && current[source].error,
        hasLoadedSnapshot: hasCurrentSnapshot,
        isLoading: true,
      },
    }))
    fetchJSONWithCache<{ lesson_plans?: LessonPlan[]; lessonPlans?: LessonPlan[] }>(
      dashboardActorId
        ? studentLessonKey(requestedClassroomId, lastClassDate, lastClassDate, dashboardActorId)
        : `student-today:last-class-plan:${requestedClassroomId}:${lastClassDate}`,
      async () => {
        const response = await fetch(
          `/api/student/classrooms/${requestedClassroomId}/lesson-plans?start=${lastClassDate}&end=${lastClassDate}`,
          dashboardRequest(dashboardActorId),
        )
        if (!response.ok) throw new Error('Failed to load last class lesson plan')
        return response.json()
      },
      dashboardActorId ? STUDENT_SCHEDULE_TTL_MS : 30_000
    )
      .then((data) => {
        if (
          cancelled ||
          studentCalendarRequestIdsRef.current[source] !== requestId ||
          studentCalendarClassroomIdRef.current !== requestedClassroomId
        ) return
        const plans = data.lesson_plans || data.lessonPlans || []
        setLastClassLessonPlan(plans.find(plan => plan.date === lastClassDate) || null)
        lastClassLessonPlanSnapshotKeyRef.current = snapshotKey
        setLastClassLessonPlanLoading(false)
        setStudentCalendarSourceStatus((current) => ({
          ...current,
          [source]: { classroomId: requestedClassroomId, error: false, hasLoadedSnapshot: true, isLoading: false },
        }))
      })
      .catch((error) => {
        if (
          cancelled ||
          studentCalendarRequestIdsRef.current[source] !== requestId ||
          studentCalendarClassroomIdRef.current !== requestedClassroomId
        ) return
        console.error('Error loading last class lesson plan:', error)
        setLastClassLessonPlanLoading(false)
        setStudentCalendarSourceStatus((current) => ({
          ...current,
          [source]: { ...current[source], classroomId: requestedClassroomId, error: true, isLoading: false },
        }))
      })

    return () => {
      cancelled = true
    }
  }, [activeTab, classDays, classroom.id, currentTorontoDate, dashboardActorId, isTeacher, lastClassLessonPlanRequestVersion])

  const showStudentCalendarAssignments = availableTabs.includes('assignments')
  const showStudentCalendarAnnouncements = availableTabs.includes('announcements')

  const loadStudentCalendarAssignments = useCallback(async (force = false) => {
    const source: StudentCalendarSource = 'assignments'
    const requestedClassroomId = classroom.id
    const requestId = studentCalendarRequestIdsRef.current[source] + 1
    studentCalendarRequestIdsRef.current[source] = requestId

    if (!showStudentCalendarAssignments) {
      setStudentCalendarSources((current) => ({
        classroomId: requestedClassroomId,
        assignments: [],
        announcements: current.classroomId === requestedClassroomId ? current.announcements : [],
      }))
      setStudentCalendarSourceStatus((current) => ({
        ...current,
        [source]: { classroomId: requestedClassroomId, error: false, hasLoadedSnapshot: true, isLoading: false },
      }))
      return
    }

    if (force) invalidateAssignmentLists('student', requestedClassroomId)
    setStudentCalendarSourceStatus((current) => ({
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
      if (
        studentCalendarRequestIdsRef.current[source] !== requestId ||
        studentCalendarClassroomIdRef.current !== requestedClassroomId
      ) return
      setStudentCalendarSources((current) => ({
        classroomId: requestedClassroomId,
        assignments: data.assignments || [],
        announcements: current.classroomId === requestedClassroomId ? current.announcements : [],
      }))
      setStudentCalendarSourceStatus((current) => ({
        ...current,
        [source]: { classroomId: requestedClassroomId, error: false, hasLoadedSnapshot: true, isLoading: false },
      }))
    } catch (error) {
      if (
        studentCalendarRequestIdsRef.current[source] !== requestId ||
        studentCalendarClassroomIdRef.current !== requestedClassroomId
      ) return
      console.error('Error loading calendar assignments for Daily:', error)
      setStudentCalendarSourceStatus((current) => ({
        ...current,
        [source]: { ...current[source], classroomId: requestedClassroomId, error: true, isLoading: false },
      }))
    }
  }, [classroom.id, showStudentCalendarAssignments])

  const loadStudentCalendarAnnouncements = useCallback(async (force = false) => {
    const source: StudentCalendarSource = 'announcements'
    const requestedClassroomId = classroom.id
    const requestId = studentCalendarRequestIdsRef.current[source] + 1
    studentCalendarRequestIdsRef.current[source] = requestId

    if (!showStudentCalendarAnnouncements) {
      setStudentCalendarSources((current) => ({
        classroomId: requestedClassroomId,
        assignments: current.classroomId === requestedClassroomId ? current.assignments : [],
        announcements: [],
      }))
      setStudentCalendarSourceStatus((current) => ({
        ...current,
        [source]: { classroomId: requestedClassroomId, error: false, hasLoadedSnapshot: true, isLoading: false },
      }))
      return
    }

    const cacheKey = `student-announcements:${requestedClassroomId}`
    if (force) invalidateCachedJSON(cacheKey)
    setStudentCalendarSourceStatus((current) => ({
      ...current,
      [source]: {
        classroomId: requestedClassroomId,
        error: current[source].classroomId === requestedClassroomId && current[source].error,
        hasLoadedSnapshot: current[source].classroomId === requestedClassroomId && current[source].hasLoadedSnapshot,
        isLoading: true,
      },
    }))

    try {
      const data = await fetchJSONWithCache<{ announcements?: Announcement[] }>(
        cacheKey,
        async () => {
          const response = await fetch(`/api/student/classrooms/${requestedClassroomId}/announcements`)
          if (!response.ok) throw new Error('Failed to load calendar announcements')
          return response.json()
        },
        20_000,
      )
      if (
        studentCalendarRequestIdsRef.current[source] !== requestId ||
        studentCalendarClassroomIdRef.current !== requestedClassroomId
      ) return
      setStudentCalendarSources((current) => ({
        classroomId: requestedClassroomId,
        assignments: current.classroomId === requestedClassroomId ? current.assignments : [],
        announcements: data.announcements || [],
      }))
      setStudentCalendarSourceStatus((current) => ({
        ...current,
        [source]: { classroomId: requestedClassroomId, error: false, hasLoadedSnapshot: true, isLoading: false },
      }))
    } catch (error) {
      if (
        studentCalendarRequestIdsRef.current[source] !== requestId ||
        studentCalendarClassroomIdRef.current !== requestedClassroomId
      ) return
      console.error('Error loading calendar announcements for Daily:', error)
      setStudentCalendarSourceStatus((current) => ({
        ...current,
        [source]: { ...current[source], classroomId: requestedClassroomId, error: true, isLoading: false },
      }))
    }
  }, [classroom.id, showStudentCalendarAnnouncements])

  useEffect(() => {
    if (isTeacher || activeTab !== 'today') return
    void Promise.all([
      loadStudentCalendarAssignments(),
      loadStudentCalendarAnnouncements(),
    ])
  }, [activeTab, isTeacher, loadStudentCalendarAnnouncements, loadStudentCalendarAssignments])

  const startStudentCalendarRetry = useCallback((
    source: StudentCalendarSource,
    retry: () => void,
  ) => {
    const activeElement = document.activeElement
    studentCalendarRetryFocusRef.current = activeElement instanceof HTMLElement
      ? activeElement.closest<HTMLElement>('[data-student-today-plan-region]')
      : null
    retryingStudentCalendarSourcesRef.current.add(source)
    setStudentCalendarSourceStatus((current) => ({
      ...current,
      [source]: { ...current[source], error: true, isLoading: true },
    }))
    retry()
  }, [])

  const retryTodayLessonPlan = useCallback(() => {
    invalidateCachedJSON(
      studentLessonKey(classroom.id, currentTorontoDate, currentTorontoDate, dashboardActorId),
    )
    setTodayLessonPlanRequestVersion((version) => version + 1)
  }, [dashboardActorId, classroom.id, currentTorontoDate])

  const retryLastClassLessonPlan = useCallback(() => {
    if (!lastClassLessonPlanDate) return
    invalidateCachedJSON(
      dashboardActorId
        ? studentLessonKey(classroom.id, lastClassLessonPlanDate, lastClassLessonPlanDate, dashboardActorId)
        : `student-today:last-class-plan:${classroom.id}:${lastClassLessonPlanDate}`,
    )
    setLastClassLessonPlanRequestVersion((version) => version + 1)
  }, [classroom.id, dashboardActorId, lastClassLessonPlanDate])

  useEffect(() => {
    for (const source of retryingStudentCalendarSourcesRef.current) {
      const status = studentCalendarSourceStatus[source]
      if (status.isLoading) continue
      retryingStudentCalendarSourcesRef.current.delete(source)
      if (!status.error) {
        window.requestAnimationFrame(() => studentCalendarRetryFocusRef.current?.focus())
      }
    }
  }, [studentCalendarSourceStatus])

  const handleViewModeChange = useCallback((mode: AssignmentViewMode) => {
    setAssignmentViewMode(mode)
    if (mode === 'assignment') {
      setAssignmentEditMode(false)
      setIsAssignmentMarkdownDialogOpen(false)
      // Abort any in-flight markdown load to prevent it from re-enabling markdown mode
      abortControllerRef.current?.abort()
    }
  }, [])

  // Load assignments and generate markdown content
  const loadAssignmentsMarkdown = useCallback(async () => {
    if (abortControllerRef.current) {
      abortControllerRef.current.abort()
    }
    const abortController = new AbortController()
    abortControllerRef.current = abortController

    setMarkdownError(null)
    setMarkdownWarning(null)
    setWarningsAcknowledged(false)
    setMarkdownLoading(true)

    try {
      const data = await fetchJSONWithCache<{ assignments?: Assignment[] }>(
        `teacher-assignments:${classroom.id}`,
        async () => {
          const res = await fetch(`/api/teacher/assignments?classroom_id=${classroom.id}`, {
            signal: abortController.signal,
          })
          if (!res.ok) throw new Error('Failed to load assignments')
          return res.json()
        },
        20_000,
      )
      const assignments = (data.assignments || []) as Assignment[]
      setAssignmentsCache(assignments)

      const result = assignmentsToMarkdown(assignments)
      setMarkdownContent(result.markdown)
      setHasRichContent(result.hasRichContent)
      markdownStaleRef.current = false
    } catch (err) {
      if (err instanceof Error && err.name === 'AbortError') {
        return
      }
      console.error('Error fetching assignments:', err)
      setMarkdownError('Failed to load assignments')
    } finally {
      setMarkdownLoading(false)
    }
  }, [classroom.id])

  const closeAssignmentsMarkdownDialog = useCallback(() => {
    setIsAssignmentMarkdownDialogOpen(false)
  }, [])

  const openAssignmentsMarkdownDialog = useCallback(() => {
    if (!showMarkdown || assignmentViewMode !== 'summary') return

    setIsAssignmentMarkdownDialogOpen(true)
    if (markdownStaleRef.current || !markdownContent) {
      void loadAssignmentsMarkdown()
    }
  }, [
    assignmentViewMode,
    loadAssignmentsMarkdown,
    markdownContent,
    showMarkdown,
  ])

  const handleAssignmentsEditModeChange = useCallback((active: boolean) => {
    setAssignmentEditMode(active)
  }, [])

  useEffect(() => {
    if (!isTeacher || activeTab === 'assignments') return

    if (assignmentEditMode) {
      setAssignmentEditMode(false)
    }
    if (isAssignmentMarkdownDialogOpen) {
      setIsAssignmentMarkdownDialogOpen(false)
    }
    if (assignmentEditMode || isAssignmentMarkdownDialogOpen) {
      abortControllerRef.current?.abort()
    }
  }, [
    activeTab,
    assignmentEditMode,
    isAssignmentMarkdownDialogOpen,
    isTeacher,
  ])

  useEffect(() => {
    if (!isTeacher || activeTab !== 'assignments') return
    if (showMarkdown && assignmentViewMode === 'summary') return

    if (isAssignmentMarkdownDialogOpen) {
      setIsAssignmentMarkdownDialogOpen(false)
    }
    abortControllerRef.current?.abort()
  }, [
    activeTab,
    assignmentViewMode,
    isAssignmentMarkdownDialogOpen,
    isTeacher,
    showMarkdown,
  ])

  // Refresh markdown when assignments are updated
  useEffect(() => {
    if (!showMarkdown || !isTeacher || activeTab !== 'assignments' || assignmentViewMode !== 'summary' || !isAssignmentMarkdownDialogOpen) return

    const handleAssignmentsUpdated = () => {
      markdownStaleRef.current = true
      loadAssignmentsMarkdown()
    }

    window.addEventListener(TEACHER_ASSIGNMENTS_UPDATED_EVENT, handleAssignmentsUpdated)
    return () => {
      window.removeEventListener(TEACHER_ASSIGNMENTS_UPDATED_EVENT, handleAssignmentsUpdated)
    }
  }, [showMarkdown, isTeacher, activeTab, assignmentViewMode, isAssignmentMarkdownDialogOpen, loadAssignmentsMarkdown])

  const handleMarkdownContentChange = useCallback((content: string) => {
    setMarkdownContent(content)
    setMarkdownError(null)
    setMarkdownWarning(null)
    setWarningsAcknowledged(false)
  }, [])

  const handleMarkdownSave = useCallback(async (options?: { ignoreWarnings?: boolean }) => {
    setMarkdownError(null)
    setBulkSaving(true)

    try {
      const result = markdownToAssignments(markdownContent, assignmentsCache)

      if (result.errors.length > 0) {
        setMarkdownError(result.errors.join('\n'))
        setBulkSaving(false)
        return
      }

      if (result.warnings.length > 0 && !warningsAcknowledged && !options?.ignoreWarnings) {
        setMarkdownWarning(result.warnings.join('\n'))
        setBulkSaving(false)
        return
      }

      const res = await fetch('/api/teacher/assignments/bulk', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          classroom_id: classroom.id,
          assignments: result.assignments,
        }),
      })

      if (!res.ok) {
        const data = await res.json()
        setMarkdownError(data.errors?.join('\n') || data.error || 'Failed to save')
        setBulkSaving(false)
        return
      }

      invalidateAssignmentLists('teacher', classroom.id)
      markdownStaleRef.current = true
      setIsAssignmentMarkdownDialogOpen(false)
      setMarkdownWarning(null)
      setWarningsAcknowledged(false)

      window.dispatchEvent(
        new CustomEvent(TEACHER_ASSIGNMENTS_UPDATED_EVENT, {
          detail: { classroomId: classroom.id },
        })
      )
    } catch (err) {
      console.error('Error saving assignments:', err)
      setMarkdownError('Failed to save assignments')
    } finally {
      setBulkSaving(false)
    }
  }, [markdownContent, assignmentsCache, classroom.id, warningsAcknowledged])

  useEffect(() => {
    if (isTeacher && activeTab === 'assignments') {
      setRightSidebarWidth('50%')
    }
  }, [
    isTeacher,
    activeTab,
    setRightSidebarWidth,
  ])

  useEffect(() => {
    if (!isTeacher || activeTab !== 'assignments') return
    if (assignmentViewMode !== 'assignment') return
    setIsAssignmentMarkdownDialogOpen(false)
    setRightSidebarOpen(false)
    closeMobileDrawer()
  }, [
    isTeacher,
    activeTab,
    assignmentViewMode,
    setRightSidebarOpen,
    closeMobileDrawer,
  ])

  useEffect(() => {
    if (activeTab === 'roster') {
      setRightSidebarOpen(false)
    }
  }, [activeTab, setRightSidebarOpen])

  // Invalidate before the mounted list and calendar listeners reload, including
  // when the Tests tab has not mounted yet and only an intent read is pending.
  useEffect(() => {
    if (!isTeacher) return
    const invalidateTests = (event: Event) => {
      const detail = (event as CustomEvent<{ classroomId?: string }>).detail
      if (detail?.classroomId === classroom.id) {
        invalidateCachedJSON(`teacher-tests:${classroom.id}`)
        invalidateCachedJSON(`teacher-tests-summary:${classroom.id}`)
        invalidateCachedJSON(testsSummaryCacheKey)
      }
    }
    window.addEventListener(TEACHER_TESTS_UPDATED_EVENT, invalidateTests, true)
    return () => {
      window.removeEventListener(TEACHER_TESTS_UPDATED_EVENT, invalidateTests, true)
      invalidateCachedJSON(testsSummaryCacheKey)
    }
  }, [classroom.id, isTeacher, testsSummaryCacheKey])

  const prefetchTabData = useCallback((tab: string) => {
    if (!availableTabs.includes(tab)) return
    const now = Date.now()
    const lastIntentAt = lastTabIntentRef.current[tab] || 0
    if (now - lastIntentAt < 500) return
    lastTabIntentRef.current[tab] = now

    const runPrefetch = () => {
      if (tab === 'roster' && isTeacher && !mountedTabsRef.current.roster) {
        const connection = (navigator as Navigator & { connection?: { saveData?: boolean; effectiveType?: string } }).connection
        if (!connection?.saveData && connection?.effectiveType !== 'slow-2g' && connection?.effectiveType !== '2g') {
          prefetchJSON(`teacher-roster:${classroom.id}`, () => fetchTeacherRoster(classroom.id), 20_000)
        }
      }
      if (tab === 'tests' && isTeacher && !mountedTabsRef.current.tests && (testExperienceMode === 'existing' || !prefetchedTeacherTestsRef.current.has(classroom.id))) {
        const connection = (navigator as Navigator & { connection?: { saveData?: boolean; effectiveType?: string } }).connection
        if (!connection?.saveData && connection?.effectiveType !== 'slow-2g' && connection?.effectiveType !== '2g') {
          if (testExperienceMode !== 'existing') prefetchedTeacherTestsRef.current.add(classroom.id)
          const query = new URLSearchParams({ classroom_id: classroom.id })
          const summary = testExperienceMode === 'existing'
          prefetchJSON(summary ? testsSummaryCacheKey : `teacher-tests:${classroom.id}`, async () => {
            const response = await fetch(`/api/teacher/tests${summary ? '/summary' : ''}?${query.toString()}`)
            if (!response.ok) throw new ApiError(response.status, 'Prefetch failed')
            return response.json()
          }, summary ? 5_000 : 0)
        }
      }
      if (tab === 'assignments') {
        const role = isTeacher ? 'teacher' : 'student'
        prefetchJSON(
          `${role}-assignments:${classroom.id}`,
          async () => {
            const response = await fetch(`/api/${role}/assignments?classroom_id=${classroom.id}`)
            if (!response.ok) throw new ApiError(response.status, 'Prefetch failed')
            return response.json()
          },
          20_000,
        )
        prefetchJSON(
          `${role}-materials:${classroom.id}`,
          async () => {
            const response = await fetch(`/api/${role}/classrooms/${classroom.id}/materials`)
            if (!response.ok) throw new ApiError(response.status, 'Prefetch failed')
            return response.json()
          },
          20_000,
        )
      }

      if (tab === 'announcements') {
        if (isTeacher) {
          prefetchJSON(
            `teacher-announcements:${classroom.id}`,
            async () => {
              const response = await fetch(`/api/teacher/classrooms/${classroom.id}/announcements`)
              if (!response.ok) throw new ApiError(response.status, 'Prefetch failed')
              return response.json()
            },
            20_000,
          )
        } else {
          prefetchJSON(
            `student-announcements:${classroom.id}`,
            async () => {
              const response = await fetch(`/api/student/classrooms/${classroom.id}/announcements`)
              if (!response.ok) throw new ApiError(response.status, 'Prefetch failed')
              return response.json()
            },
            20_000,
          )
        }
      }

      if (tab === 'grades' && !isTeacher) {
        const gradesOwner = studentGradesReadRef.current
        if (gradesOwner?.classroomId === classroom.id) {
          gradesOwner.prefetch()
          return
        }
        prefetchJSON(
          `student-grades:${classroom.id}`,
          async () => {
            const response = await fetch(`/api/student/classrooms/${classroom.id}/grades`)
            if (!response.ok) {
              const json = await response.json().catch(() => null)
              throw new ApiError(response.status, typeof json?.error === 'string' && json.error.trim() ? json.error : 'Failed to load grades')
            }
            return response.json()
          },
          30_000,
        )
      }
    }

    runPrefetch()
  }, [availableTabs, classroom.id, isTeacher, testExperienceMode, testsSummaryCacheKey])

  const handleTabIntent = useCallback((tab: string) => {
    prefetchTabData(tab)
    // Teacher Survey summaries coordinate the first card render. A full
    // prefetch would compete for the Survey read fence while loading counts.
    if (tab !== 'assignments' || isTeacher || !availableTabs.includes(tab)) return
    const connection = (navigator as Navigator & {
      connection?: { saveData?: boolean; effectiveType?: string }
    }).connection
    if (connection?.saveData || connection?.effectiveType === 'slow-2g' || connection?.effectiveType === '2g') return

    prefetchJSON(
      `student-surveys:${classroom.id}`,
      async () => {
        const response = await fetch(`/api/student/surveys?classroom_id=${classroom.id}`)
        if (!response.ok) throw new ApiError(response.status, 'Prefetch failed')
        return response.json()
      },
      20_000,
    )
  }, [availableTabs, classroom.id, isTeacher, prefetchTabData])

  const handleTabChange = useCallback(
    (tab: string) => {
      if (tab === 'tests') {
        setTestsTabClickToken((prev) => prev + 1)
      }
      markClassroomTabSwitchStart(tab)
      navigateInClassroom((params) => {
        params.set('tab', tab)
        if (tab !== 'assignments') {
          params.delete('assignmentId')
          params.delete('materialId')
          params.delete('surveyId')
          params.delete('assignmentStudentId')
        }
        if (tab !== 'settings') {
          params.delete('section')
        }
        if (tab !== 'tests' || activeTab === 'tests') {
          params.delete('testId')
          params.delete('testMode')
          params.delete('testStudentId')
        }
        params.delete('quizId')
      }, { replace: true })
      window.requestAnimationFrame(() => {
        markClassroomTabSwitchReady(tab)
      })
    },
    [activeTab, navigateInClassroom]
  )

  useEffect(() => {
    const rafId = window.requestAnimationFrame(() => {
      markClassroomTabSwitchReady(activeTab)
    })
    return () => window.cancelAnimationFrame(rafId)
  }, [activeTab])

  const isAssessmentTab = activeTab === 'tests'
  const assessmentLabel = 'test'
  const assessmentApiBasePath = '/api/teacher/tests'
  const pendingAssessmentLabel = 'test'
  const examHeaderData = useMemo(() => {
    if (
      isTeacher ||
      activeTab !== 'tests' ||
      !studentTestExamMode.active ||
      !studentTestExamMode.testTitle
    ) {
      return null
    }

    return {
      testTitle: studentTestExamMode.testTitle,
      gradebookCode: studentTestExamMode.gradebookCode,
      exitsCount: studentTestExamMode.exitsCount,
      awayTotalSeconds: studentTestExamMode.awayTotalSeconds,
    }
  }, [
    activeTab,
    isTeacher,
    studentTestExamMode.active,
    studentTestExamMode.awayTotalSeconds,
    studentTestExamMode.exitsCount,
    studentTestExamMode.testTitle,
    studentTestExamMode.gradebookCode,
  ])
  const pageDensity = isTeacher ? 'teacher' : 'student'
  const currentStudentCalendarSources = studentCalendarSources.classroomId === classroom.id
    ? studentCalendarSources
    : { assignments: [], announcements: [] }
  const currentStudentCalendarStatuses = (
    ['todayLessonPlan', 'lastClassLessonPlan', 'assignments', 'announcements'] as const
  ).map(
    (source) => studentCalendarSourceStatus[source],
  )
  const studentCalendarRefreshing = currentStudentCalendarStatuses.some(
    (status) => status.classroomId === classroom.id && status.isLoading,
  )
  const studentCalendarFailures: CalendarSourceFailure[] = []
  const todayLessonPlanStatus = studentCalendarSourceStatus.todayLessonPlan
  if (todayLessonPlanStatus.classroomId === classroom.id && todayLessonPlanStatus.error) {
    studentCalendarFailures.push({
      id: 'today-lesson-plan',
      label: "today's lesson plan",
      isRetrying: todayLessonPlanStatus.isLoading,
      onRetry: () => startStudentCalendarRetry('todayLessonPlan', retryTodayLessonPlan),
    })
  }
  const lastClassLessonPlanStatus = studentCalendarSourceStatus.lastClassLessonPlan
  if (lastClassLessonPlanStatus.classroomId === classroom.id && lastClassLessonPlanStatus.error) {
    studentCalendarFailures.push({
      id: 'last-class-lesson-plan',
      label: 'last class lesson plan',
      isRetrying: lastClassLessonPlanStatus.isLoading,
      onRetry: () => startStudentCalendarRetry('lastClassLessonPlan', retryLastClassLessonPlan),
    })
  }
  const assignmentsCalendarStatus = studentCalendarSourceStatus.assignments
  if (assignmentsCalendarStatus.classroomId === classroom.id && assignmentsCalendarStatus.error) {
    studentCalendarFailures.push({
      id: 'assignments',
      label: 'assignments',
      isRetrying: assignmentsCalendarStatus.isLoading,
      onRetry: () => startStudentCalendarRetry(
        'assignments',
        () => { void loadStudentCalendarAssignments(true) },
      ),
    })
  }
  const announcementsCalendarStatus = studentCalendarSourceStatus.announcements
  if (announcementsCalendarStatus.classroomId === classroom.id && announcementsCalendarStatus.error) {
    studentCalendarFailures.push({
      id: 'announcements',
      label: 'announcements',
      isRetrying: announcementsCalendarStatus.isLoading,
      onRetry: () => startStudentCalendarRetry(
        'announcements',
        () => { void loadStudentCalendarAnnouncements(true) },
      ),
    })
  }
  const mainContentClassName =
    activeTab === 'calendar' || activeTab === 'achievements' || activeTab === 'resources'
      ? 'px-0 pt-0 pb-0'
      : activeTab === 'tests'
        ? 'pb-0'
        : ''
  const hasTeacherStudentTableWorkspace =
    isTeacher &&
    (
      activeTab === 'daily' ||
      activeTab === 'roster' ||
      (activeTab === 'gradebook' && gradebookSectionParam !== 'settings') ||
      (activeTab === 'assignments' && !!assignmentIdParam) ||
      (activeTab === 'tests' && !!testIdParam && testModeParam === 'grading')
    )
  const hasTeacherViewportGrid = isTeacher && activeTab === 'gradebook'
  const studentAssignmentOpen = !isTeacher && activeTab === 'assignments' && !!assignmentIdParam
  const hasConstrainedWorkspace =
    studentAssignmentOpen ||
    hasTeacherStudentTableWorkspace ||
    hasTeacherViewportGrid ||
    activeTab === 'resources' ||
    activeTab === 'calendar' ||
    (!isTeacher && activeTab === 'today')

  async function handleRequestAssessmentDelete() {
    if (!selectedTest) return

    try {
      const data = await fetchJSONWithCache<{ stats?: { responded?: number } }>(
        `teacher-assessment-results:${assessmentLabel}:${selectedTest.id}`,
        async () => {
          const res = await fetch(`${assessmentApiBasePath}/${selectedTest.id}/results`)
          if (!res.ok) throw new Error('Failed to load assessment results')
          return res.json()
        },
        0,
      )
      setPendingAssessmentDelete({
        test: selectedTest,
        responsesCount: Number(data?.stats?.responded || 0),
      })
    } catch {
      setPendingAssessmentDelete({
        test: selectedTest,
        responsesCount: Number(selectedTest.stats.responded || 0),
      })
    }
  }

  async function handleConfirmAssessmentDelete() {
    if (!pendingAssessmentDelete) return

    const deleteApiBasePath = '/api/teacher/tests'
    const deleteLabel = 'test'

    setIsDeletingAssessment(true)
    try {
      const res = await fetch(`${deleteApiBasePath}/${pendingAssessmentDelete.test.id}`, { method: 'DELETE' })
      if (!res.ok) {
        const data = await res.json()
        throw new Error(data.error || `Failed to delete ${deleteLabel}`)
      }

      setSelectedTest(null)
      navigateInClassroom((params) => {
        params.delete('testId')
        params.delete('testMode')
        params.delete('testStudentId')
        params.delete('quizId')
      }, { replace: true })
      window.dispatchEvent(
        new CustomEvent(TEACHER_TESTS_UPDATED_EVENT, { detail: { classroomId: classroom.id } })
      )
      setPendingAssessmentDelete(null)
    } catch (error) {
      console.error(`Error deleting ${deleteLabel}:`, error)
    } finally {
      setIsDeletingAssessment(false)
    }
  }

  const classroomNavigation = (expanded?: boolean) => (
    <NavItems
      expanded={expanded}
      onFollowUp={followUpEnabled && !isArchived && ['roster', 'gradebook', 'assignments', 'tests'].includes(activeTab) ? () => setFollowUpOpen(true) : undefined}
      classroomId={classroom.id}
      role={classroomRole}
      activeTab={activeTab}
      onTabChange={handleTabChange}
      onTabIntent={handleTabIntent}
      updateSearchParams={navigateInClassroom}
      palEnabled={palEnabled}
      featureVisibility={featureVisibility}
    />
  )

  const content = (
    <AppShell
      initialNow={initialNow}
      user={user}
      classrooms={
        isTeacher
          ? teacherClassrooms.map((c) => ({
              id: c.id,
              title: c.title,
              code: c.class_code,
              themeColor: c.theme_color,
            }))
          : [
              {
                id: classroom.id,
                title: classroom.title,
                code: classroom.class_code,
                themeColor: classroom.theme_color,
              },
            ]
      }
      currentClassroomId={classroom.id}
      onOpenSidebar={hideLeftRailForExamMode ? undefined : openLeft}
      onNavigateHome={handleHomeNavigationAttempt}
      teacherTodayShortcut={teacherTodayEnabled && isTeacher && user.role === 'teacher'}
      mainClassName="max-w-none px-0 py-0"
      constrainToViewport={hasConstrainedWorkspace}
      allowShortViewportOverflow={activeTab === 'calendar'}
      constrainToViewportOnMobile={studentAssignmentOpen || activeTab === 'calendar' || (hasTeacherStudentTableWorkspace && activeTab !== 'gradebook')}
      isTestWorkspace={isAssessmentTab || studentTestExamMode.active || searchParams.has('testId')}
      examModeHeader={examHeaderData}
      pageTitle={undefined}
    >
      {followUpOpen && <TeacherFollowUp key={`${user.id}:${classroom.id}`} userId={user.id} initialClassroomId={classroom.id} onClose={() => setFollowUpOpen(false)} />}
      <ThreePanelShell leftWidthOverride={hideLeftRailForExamMode ? 0 : undefined}>
        {hideLeftRailForExamMode ? (
          <div aria-hidden="true" className="hidden lg:block" />
        ) : (
          <LeftSidebar
            exitMotion="opacity"
            mobileChildren={classroomNavigation(true)}
            mobileHomeHref={teacherTodayEnabled && user.role === 'teacher' ? '/classrooms?view=classrooms' : '/classrooms'}
            nativeMobileHomeLink={teacherTodayEnabled && isTeacher && user.role === 'teacher'}
            onNavigateHome={teacherTodayEnabled && isTeacher && user.role === 'teacher' ? undefined : handleHomeNavigationAttempt}
          >
            {classroomNavigation()}
          </LeftSidebar>
        )}

        <MainContent density={pageDensity} className={mainContentClassName}>
          <PageDensityProvider density={pageDensity}>
            {isArchived && (
              <div className="mb-3 rounded-md border border-warning bg-warning-bg px-3 py-2 text-sm text-warning">
                This classroom is archived and read-only. Unarchive it to make changes and give students access again.
              </div>
            )}

            {showClassDaysSetupPrompt ? (
              <div
                role="status"
                className="mb-3 flex flex-col gap-3 rounded-md border border-warning bg-warning-bg px-4 py-3 sm:flex-row sm:items-center sm:justify-between"
              >
                <div className="flex min-w-0 items-start gap-3">
                  <CalendarDays className="mt-0.5 h-5 w-5 shrink-0 text-warning" aria-hidden="true" />
                  <div>
                    <p className="font-semibold text-text-default">
                      {classDaysNeedSetup ? 'Set up class days' : 'Review class days'}
                    </p>
                    {blueprintOverflowLessonTemplates.length > 0 ? (
                      <>
                        <p className="mt-0.5 text-sm text-text-muted">
                          {blueprintOverflowLessonTemplates.length} blueprint lesson {blueprintOverflowLessonTemplates.length === 1 ? 'plan was' : 'plans were'} not scheduled. Add class days or schedule manually:
                        </p>
                        <ul className="mt-1 list-disc pl-5 text-sm text-text-muted">
                          {blueprintOverflowLessonTemplates.map((lessonTitle, index) => (
                            <li key={`${lessonTitle}-${index}`}>{lessonTitle}</li>
                          ))}
                        </ul>
                      </>
                    ) : (
                      <p className="mt-0.5 text-sm text-text-muted">
                        {classDaysNeedSetup
                          ? 'Choose your first and last class days so Pika can build the classroom calendar.'
                          : 'Review holidays, PA days, and other non-class days.'}
                      </p>
                    )}
                  </div>
                </div>
                <Button
                  type="button"
                  size="sm"
                  className="shrink-0"
                  onClick={() => {
                    clearBlueprintClassroomOverflow(classroom.id)
                    setBlueprintOverflowLessonTemplates([])
                    navigateInClassroom((params) => {
                      params.set('tab', 'settings')
                      params.set('section', 'class-days')
                      params.delete('reviewClassDays')
                    })
                  }}
                >
                  {classDaysNeedSetup ? 'Set up now' : 'Review now'}
                </Button>
              </div>
            ) : null}

            <div className="flex min-h-0 flex-1 flex-col">
              {isTeacher ? (
                <>
                  {mountedTabs.daily && (
                    <TabContentTransition isActive={activeTab === 'daily'}>
                      <TeacherAttendanceTab
                        teacherId={user.id}
                        classroom={classroom}
                        isActive={activeTab === 'daily'}
                        attendanceEnabled={featureVisibility.attendance}
                        classroomQrAvailable={classroomQrAvailable}
                        roomAttendanceAvailable={roomAttendanceAvailable}
                        manualAttendanceEnabled={!featureVisibility.attendance}
                      />
                    </TabContentTransition>
                  )}
                  {mountedTabs.gradebook && (
                    <TabContentTransition isActive={activeTab === 'gradebook'}>
                      <TeacherGradebookTab
                        classroom={classroom}
                        isActive={activeTab === 'gradebook'}
                        onClassroomUpdated={onClassroomUpdated}
                        sectionParam={gradebookSectionParam}
                        onSectionChange={(section) =>
                          navigateInClassroom((params) => {
                            params.set('tab', 'gradebook')
                            params.set('gradebookSection', section)
                          })
                        }
                      />
                    </TabContentTransition>
                  )}
                  {mountedTabs.assignments && (
                    <TabContentTransition isActive={activeTab === 'assignments'}>
                      <TeacherClassroomView
                        canAiGrade={user.role === 'teacher'}
                        classroom={classroom}
                        recoveryUserId={user.id}
                        onSelectAssignment={handleSelectAssignment}
                        onViewModeChange={handleViewModeChange}
                        onEditModeChange={handleAssignmentsEditModeChange}
                        onOpenMarkdownEditor={openAssignmentsMarkdownDialog}
                        showMarkdownEditorOption={showMarkdown && assignmentViewMode === 'summary'}
                        isActive={activeTab === 'assignments'}
                        selectedAssignmentId={assignmentIdParam}
                        selectedMaterialId={materialIdParam}
                        selectedSurveyId={surveyIdParam}
                        selectedAssignmentStudentId={assignmentStudentIdParam}
                        updateSearchParams={navigateInClassroom}
                      />
                    </TabContentTransition>
                  )}
                  {mountedTabs.tests && (
                    <TabContentTransition isActive={activeTab === 'tests'}>
                      <TeacherTestsTab
                        key={user.id}
                        testExperienceMode={testExperienceMode}
                        summaryCacheKey={testsSummaryCacheKey}
                        classroom={classroom}
                        testsTabClickToken={testsTabClickToken}
                        selectedTestId={testIdParam}
                        selectedTestMode={testModeParam}
                        selectedTestStudentId={testStudentIdParam}
                        updateSearchParams={navigateInClassroom}
                        onSelectTest={handleSelectTest}
                        onRequestTestPreview={setTeacherTestPreview}
                        onRequestDelete={() => {
                          void handleRequestAssessmentDelete()
                        }}
                      />
                    </TabContentTransition>
                  )}
                  {mountedTabs.blueprint && (
                    <TabContentTransition isActive={activeTab === 'blueprint'}>
                      <TeacherBlueprintTab
                        classroom={classroom}
                        isActive={activeTab === 'blueprint'}
                        sectionParam={sectionParam}
                        onSectionChange={(section) =>
                          navigateInClassroom((params) => {
                            params.set('tab', 'blueprint')
                            params.set('section', section)
                          })
                        }
                      />
                    </TabContentTransition>
                  )}
                  {mountedTabs.calendar && (
                    <TabContentTransition isActive={activeTab === 'calendar'}>
                      <TeacherLessonCalendarTab
                        isActive={activeTab === 'calendar'}
                        classroom={classroom}
                        showClasswork={availableTabs.includes('assignments')}
                        showAnnouncements={availableTabs.includes('announcements')}
                        showTests={availableTabs.includes('tests')}
                        onNavigateToTests={(testId) => navigateInClassroom((params) => {
                          params.set('tab', 'tests')
                          params.set('testId', testId)
                          params.delete('testMode')
                          params.delete('testStudentId')
                          params.delete('assignmentId')
                          params.delete('assignmentStudentId')
                        })}
                        onSidebarStateChange={setCalendarSidebarState}
                        onNavigateToAssignments={(assignmentId) =>
                          navigateInClassroom((params) => {
                            params.set('tab', 'assignments')
                            if (assignmentId) {
                              params.set('assignmentId', assignmentId)
                            } else {
                              params.delete('assignmentId')
                            }
                            params.delete('assignmentStudentId')
                            params.delete('materialId')
                            params.delete('surveyId')
                          })
                        }
                        onNavigateToMaterial={(materialId) =>
                          navigateInClassroom((params) => {
                            params.set('tab', 'assignments')
                            params.set('materialId', materialId)
                            params.delete('assignmentId')
                            params.delete('assignmentStudentId')
                            params.delete('surveyId')
                          })
                        }
                        onNavigateToAnnouncements={() =>
                          navigateInClassroom((params) => {
                            params.set('tab', 'announcements')
                            params.delete('section')
                            params.delete('assignmentId')
                            params.delete('materialId')
                            params.delete('surveyId')
                            params.delete('assignmentStudentId')
                          })
                        }
                      />
                    </TabContentTransition>
                  )}
                  {mountedTabs.resources && (
                    <TabContentTransition isActive={activeTab === 'resources'}>
                      <TeacherResourcesTab
                        classroom={classroom}
                        onClassroomUpdated={onClassroomUpdated}
                      />
                    </TabContentTransition>
                  )}
                  {mountedTabs.announcements && (
                    <TabContentTransition isActive={activeTab === 'announcements'}>
                      <TeacherAnnouncementsTab classroom={classroom} isActive={activeTab === 'announcements'} />
                    </TabContentTransition>
                  )}
                  {mountedTabs.roster && (
                    <TabContentTransition isActive={activeTab === 'roster'}>
                      <TeacherRosterTab classroom={classroom} />
                    </TabContentTransition>
                  )}
                  {mountedTabs.settings && (
                    <TabContentTransition isActive={activeTab === 'settings'}>
                      <TeacherSettingsTab
                        classroom={classroom}
                        palEnabled={palEnabled}
                        sectionParam={sectionParam}
                        onClassroomUpdated={onClassroomUpdated}
                        onSectionChange={(section) =>
                          navigateInClassroom((params) => {
                            params.set('tab', 'settings')
                            params.set('section', section)
                          })
                        }
                      />
                    </TabContentTransition>
                  )}
                </>
              ) : (
                <>
                  {mountedTabs.today && (
                    <TabContentTransition isActive={activeTab === 'today'}>
                      <StudentTodayWorkspace
                        classroom={classroom}
                        studentId={user.id}
                        isActive={activeTab === 'today'}
                        attendanceScannerPilot={isArchived ? undefined : attendanceScannerPilot}
                        todayDate={currentTorontoDate}
                        todayLessonPlan={todayLessonPlan}
                        lastClassLessonPlan={lastClassLessonPlan}
                        lastClassDate={lastClassLessonPlanDate}
                        lastClassLoading={lastClassLessonPlanLoading}
                        lastClassHasSnapshot={
                          lastClassLessonPlanStatus.classroomId === classroom.id &&
                          lastClassLessonPlanStatus.hasLoadedSnapshot
                        }
                        calendarAssignments={currentStudentCalendarSources.assignments}
                        calendarAnnouncements={currentStudentCalendarSources.announcements}
                        calendarFailures={studentCalendarFailures}
                        calendarRefreshing={studentCalendarRefreshing}
                        onAssignmentClick={handleStudentCalendarAssignmentClick}
                        onAnnouncementClick={handleStudentCalendarAnnouncementClick}
                        onLessonPlanLoad={handleSetLessonPlan}
                        onLessonPlanLoading={handleTodayLessonPlanLoading}
                        onLessonPlanError={handleTodayLessonPlanError}
                        lessonPlanRequestVersion={todayLessonPlanRequestVersion}
                      />
                    </TabContentTransition>
                  )}
                  {mountedTabs.achievements && (
                    <TabContentTransition isActive={activeTab === 'achievements'}>
                      <StudentAchievementsTab />
                    </TabContentTransition>
                  )}
                  {mountedTabs.assignments && (
                    <TabContentTransition isActive={activeTab === 'assignments'}>
                      <StudentAssignmentsTab
                        key={user.id}
                        studentId={user.id}
                        classroom={classroom}
                        selectedAssignmentId={assignmentIdParam}
                        selectedMaterialId={materialIdParam}
                        selectedSurveyId={surveyIdParam}
                        isActive={activeTab === 'assignments'}
                        updateSearchParams={navigateInClassroom}
                      />
                    </TabContentTransition>
                  )}
                  {mountedTabs.tests && (
                    <TabContentTransition isActive={activeTab === 'tests'}>
                      <StudentTestsTab classroom={classroom} isActive={activeTab === 'tests'} selectedTestId={testIdParam} />
                    </TabContentTransition>
                  )}
                  {mountedTabs.grades && (
                    <TabContentTransition isActive={activeTab === 'grades'}>
                      <StudentGradesTab ref={studentGradesReadRef} classroom={classroom} isActive={activeTab === 'grades'} />
                    </TabContentTransition>
                  )}
                  {mountedTabs.calendar && (
                    <TabContentTransition isActive={activeTab === 'calendar'}>
                      <StudentLessonCalendarTab
                        classroom={classroom}
                        showClasswork={availableTabs.includes('assignments')}
                        showAnnouncements={availableTabs.includes('announcements')}
                        showTests={availableTabs.includes('tests')}
                        onNavigateToTests={(testId) => navigateInClassroom((params) => {
                          params.set('tab', 'tests')
                          params.set('testId', testId)
                          params.delete('testMode')
                          params.delete('testStudentId')
                          params.delete('assignmentId')
                          params.delete('assignmentStudentId')
                        })}
                        onNavigateToAssignments={(assignmentId) =>
                          navigateInClassroom((params) => {
                            params.set('tab', 'assignments')
                            if (assignmentId) {
                              params.set('assignmentId', assignmentId)
                            } else {
                              params.delete('assignmentId')
                            }
                            params.delete('assignmentStudentId')
                            params.delete('materialId')
                            params.delete('surveyId')
                          })
                        }
                        onNavigateToMaterial={(materialId) =>
                          navigateInClassroom((params) => {
                            params.set('tab', 'assignments')
                            params.set('materialId', materialId)
                            params.delete('assignmentId')
                            params.delete('assignmentStudentId')
                            params.delete('surveyId')
                          })
                        }
                        onNavigateToAnnouncements={() =>
                          navigateInClassroom((params) => {
                            params.set('tab', 'announcements')
                            params.delete('section')
                            params.delete('assignmentId')
                            params.delete('materialId')
                            params.delete('surveyId')
                          })
                        }
                      />
                    </TabContentTransition>
                  )}
                  {mountedTabs.resources && (
                    <TabContentTransition isActive={activeTab === 'resources'}>
                      <StudentResourcesTab classroom={classroom} />
                    </TabContentTransition>
                  )}
                  {mountedTabs.announcements && (
                    <TabContentTransition isActive={activeTab === 'announcements'}>
                      <StudentAnnouncementsTab classroom={classroom} />
                    </TabContentTransition>
                  )}
                </>
              )}
            </div>
          </PageDensityProvider>
        </MainContent>

        {(!isTeacher && activeTab === 'today') || (isTeacher && activeTab === 'assignments') ? null : (
        <RightSidebar
          hideDesktopHeader={false}
          minimalMobileHeader={false}
          title={
            isTeacher && activeTab === 'calendar' && calendarSidebarState
              ? 'Calendar'
              : isTeacher && isAssessmentTab
              ? ''
              : activeTab === 'assignments'
              ? (selectedAssignment?.title || 'Instructions')
              : 'Details'
          }
          headerActions={
            isTeacher && activeTab === 'calendar' && calendarSidebarState ? (
              <button
                type="button"
                onClick={calendarSidebarState.onSave}
                disabled={calendarSidebarState.bulkSaving}
                className="px-2 py-1 text-xs rounded bg-primary-solid text-text-inverse hover:bg-primary-solid-hover disabled:opacity-50"
              >
                {calendarSidebarState.bulkSaving ? 'Saving...' : 'Save'}
              </button>
            ) : undefined
          }
        >
          {isTeacher && activeTab === 'calendar' && calendarSidebarState ? (
            <TeacherLessonCalendarSidebar {...calendarSidebarState} />
          ) : isTeacher && isAssessmentTab ? (
            null
          ) : activeTab === 'assignments' ? (
            <div>
              {selectedAssignment ? (
                selectedAssignment.instructions ? (
                  typeof selectedAssignment.instructions === 'string' ? (
                    <LimitedMarkdown content={selectedAssignment.instructions} />
                  ) : (
                    <RichTextViewer content={selectedAssignment.instructions} />
                  )
                ) : (
                  <p className="text-sm text-text-muted">
                    No instructions provided.
                  </p>
                )
              ) : (
                <p className="text-sm text-text-muted">
                  Select an assignment to view instructions.
                </p>
              )}
            </div>
          ) : (
            <div className="p-4 text-sm text-text-muted">
              Inspector panel content will be added in a future update.
            </div>
          )}
        </RightSidebar>
        )}
      </ThreePanelShell>

      <DialogPanel
        isOpen={showMarkdown && isTeacher && activeTab === 'assignments' && isAssignmentMarkdownDialogOpen}
        onClose={() => {
          if (!bulkSaving) closeAssignmentsMarkdownDialog()
        }}
        closeDisabled={bulkSaving}
        maxWidth="max-w-5xl"
        className="h-[85vh] overflow-hidden p-0"
        viewportPaddingClassName="p-2 sm:p-4"
        ariaLabelledBy="assignments-markdown-dialog-title"
      >
        <div className="flex flex-shrink-0 items-center justify-between gap-3 px-4 py-3 pr-16">
          <div className="min-w-0">
            <h2 id="assignments-markdown-dialog-title" className="text-base font-semibold text-text-default">
              Edit Markdown
            </h2>
            <p className="truncate text-xs text-text-muted">Assignments</p>
          </div>
          <div className="flex flex-shrink-0 items-center gap-2">
            <Button
              type="button"
              variant="secondary"
              size="sm"
              onClick={closeAssignmentsMarkdownDialog}
              disabled={bulkSaving}
            >
              Cancel
            </Button>
            {markdownWarning && !warningsAcknowledged ? (
              <Button
                type="button"
                variant="primary"
                size="sm"
                onClick={() => {
                  setWarningsAcknowledged(true)
                  void handleMarkdownSave({ ignoreWarnings: true })
                }}
                disabled={bulkSaving || markdownLoading}
              >
                {bulkSaving ? 'Saving...' : 'Save Anyway'}
              </Button>
            ) : (
              <Button
                type="button"
                variant="primary"
                size="sm"
                onClick={() => {
                  void handleMarkdownSave()
                }}
                disabled={bulkSaving || markdownLoading}
              >
                {bulkSaving ? 'Saving...' : 'Save'}
              </Button>
            )}
          </div>
        </div>
        <div className="min-h-0 flex-1">
          {markdownLoading ? (
            <div className="flex h-full items-center justify-center">
              <Spinner />
            </div>
          ) : (
            <TeacherAssignmentsMarkdownEditor
              markdownContent={markdownContent}
              markdownError={markdownError}
              markdownWarning={markdownWarning}
              hasRichContent={hasRichContent}
              bulkSaving={bulkSaving}
              onMarkdownChange={handleMarkdownContentChange}
              onSave={() => {
                void handleMarkdownSave()
              }}
            />
          )}
        </div>
      </DialogPanel>

      <ConfirmDialog
        isOpen={!!pendingAssessmentDelete}
        title={`Delete ${pendingAssessmentLabel}?`}
        description={
          pendingAssessmentDelete && pendingAssessmentDelete.responsesCount > 0
            ? `This ${pendingAssessmentLabel} has ${pendingAssessmentDelete.responsesCount} response${pendingAssessmentDelete.responsesCount === 1 ? '' : 's'}. Deleting it will permanently remove all student responses.`
            : 'This action cannot be undone.'
        }
        confirmLabel={isDeletingAssessment ? 'Deleting...' : 'Delete'}
        cancelLabel="Cancel"
        confirmVariant="danger"
        isConfirmDisabled={isDeletingAssessment}
        isCancelDisabled={isDeletingAssessment}
        onCancel={() => setPendingAssessmentDelete(null)}
        onConfirm={() => {
          void handleConfirmAssessmentDelete()
        }}
      />

      {isTeacher && activeTab === 'tests' && teacherTestPreview ? (
        <TeacherTestPreviewPage
          classroomId={classroom.id}
          testId={teacherTestPreview.testId}
          gradebookCode={teacherTestPreview.gradebookCode}
          embedded
          listenForUpdates
          onClose={() => {
            setTeacherTestPreview(null)
          }}
        />
      ) : null}

    </AppShell>
  )

  if (!isTeacher) {
    return (
      <StudentNotificationsProvider
        classroomId={classroom.id}
        featureVisibility={classroom.feature_visibility}
      >
        {content}
      </StudentNotificationsProvider>
    )
  }

  return content
}
