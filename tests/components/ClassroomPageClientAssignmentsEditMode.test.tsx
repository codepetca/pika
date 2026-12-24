import { createStudentDashboard, StudentDashboardContext } from '@/lib/student-dashboard-client'
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { ClassroomPageClient } from '@/app/classrooms/[classroomId]/ClassroomPageClient'
import { MarkdownPreferenceProvider } from '@/contexts/MarkdownPreferenceContext'
import { ThemeProvider } from '@/contexts/ThemeContext'
import { BrowserTabProvider } from '@/components/BrowserTabBranding'
import type { Assignment, Classroom, LessonPlan } from '@/types'
import { DEFAULT_CLASSROOM_FEATURE_VISIBILITY } from '@/lib/classroom-feature-visibility'
import { useTeacherTestList } from '@/hooks/useTeacherTestList'
import {
  STUDENT_TEST_EXAM_MODE_CHANGE_EVENT,
  STUDENT_TEST_ROUTE_EXIT_ATTEMPT_EVENT,
} from '@/lib/events'

const realGradesOwner = vi.hoisted(() => ({ enabled: false }))
const realSurveyCache = vi.hoisted(() => ({ enabled: false }))
const realTestsCache = vi.hoisted(() => ({ enabled: false }))
const realTestsOwner = vi.hoisted(() => ({ enabled: false }))
const mockFetchJSONWithCache = vi.hoisted(() => vi.fn())
const mockInvalidateCachedJSON = vi.hoisted(() => vi.fn())
const mockPrefetchJSON = vi.hoisted(() => vi.fn())
const mockAssignmentsToMarkdown = vi.hoisted(() => vi.fn())
const mockTeacherAnnouncementsTabProps = vi.hoisted(() => vi.fn())
const retainedAnnouncementsOwner = vi.hoisted(() => ({ enabled: false }))
const mockTeacherTestsTabProps = vi.hoisted(() => vi.fn())
const mockTeacherClassroomViewProps = vi.hoisted(() => vi.fn())
const mockStudentTestsTabProps = vi.hoisted(() => vi.fn())
const mockStudentTodayTabProps = vi.hoisted(() => vi.fn())
const mockTeacherAttendanceTabProps = vi.hoisted(() => vi.fn())
const mockUseStudentAttendanceStatusView = vi.hoisted(() => vi.fn())
const mockLeftSidebarProps = vi.hoisted(() => vi.fn())
const mockAppShellProps = vi.hoisted(() => vi.fn())
const mockNavItemsProps = vi.hoisted(() => vi.fn())
const mockClassDaysProvider = vi.hoisted(() => vi.fn())
const mockClassDays = vi.hoisted(() => [
  { id: 'day-today', classroom_id: 'classroom-1', date: '2026-05-12', is_class_day: true, prompt_text: null },
  { id: 'day-last', classroom_id: 'classroom-1', date: '2026-05-11', is_class_day: true, prompt_text: null },
])

vi.mock('@/integrations/pal', () => ({
  StudentPalAmbientSurfaces: () => <div data-testid="pal-ambient-surfaces" />,
}))

vi.mock('@/app/classrooms/[classroomId]/TeacherClassroomView', () => ({
  TeacherClassroomView: (props: any) => {
    mockTeacherClassroomViewProps(props)
    const {
    onEditModeChange,
    onOpenMarkdownEditor,
    onSelectAssignment,
    onViewModeChange,
    showMarkdownEditorOption,
    } = props
    return (
    <div>
      <button type="button" onClick={() => onEditModeChange?.(true)}>
        Set assignment edit active
      </button>
      {showMarkdownEditorOption ? (
        <button type="button" onClick={onOpenMarkdownEditor}>
          Edit Markdown
        </button>
      ) : null}
      <button type="button" onClick={() => onEditModeChange?.(false)}>
        Set assignment edit inactive
      </button>
      <button
        type="button"
        onClick={() => {
          onViewModeChange?.('assignment')
          onSelectAssignment?.({ title: 'Assignment One', instructions: null })
        }}
      >
        Select assignment workspace
      </button>
    </div>
    )
  },
  TeacherAssignmentsMarkdownEditor: ({ markdownContent }: any) => (
    <div>Markdown editor: {markdownContent}</div>
  ),
}))

vi.mock('@/components/AppShell', () => ({
  AppShell: (props: any) => {
    mockAppShellProps(props)
    const { children, classrooms, constrainToViewport, currentClassroomId, pageTitle } = props
    const currentClassroom = classrooms?.find((c: any) => c.id === currentClassroomId)
    return (
      <div data-testid="app-shell" data-constrain-to-viewport={constrainToViewport || undefined}>
        <div data-testid="app-shell-page-title">{pageTitle}</div>
        <div data-testid="app-shell-classroom-theme">{currentClassroom?.themeColor}</div>
        {children}
      </div>
    )
  },
}))

vi.mock('@/components/layout', async () => {
  const React = await import('react')
  const LayoutContext = React.createContext<any>(null)

  function useLayoutContext() {
    const value = React.useContext(LayoutContext)
    if (!value) {
      throw new Error('layout context missing')
    }
    return value
  }

  return {
    ThreePanelProvider: ({ children, routeKey }: any) => {
      const [isRightOpen, setRightOpen] = React.useState(
        routeKey === 'today' || routeKey === 'assignments-teacher-list' || routeKey === 'calendar-teacher'
      )
      const [rightWidth, setRightWidth] = React.useState(320)
      const value = React.useMemo(
        () => ({
          isRightOpen,
          rightWidth,
          setRightOpen,
          setRightWidth,
        }),
        [isRightOpen, rightWidth],
      )

      return <LayoutContext.Provider value={value}>{children}</LayoutContext.Provider>
    },
    ThreePanelShell: ({ children }: any) => <div>{children}</div>,
    LeftSidebar: ({ children, ...props }: any) => {
      mockLeftSidebarProps(props)
      return <div data-testid="left-sidebar">{children}</div>
    },
    MainContent: ({ children, className }: any) => <main data-testid="main-content" className={className}>{children}</main>,
    NavItems: ({ onTabChange, onTabIntent, palEnabled, featureVisibility, ...props }: any) => {
      mockNavItemsProps({ onTabChange, onTabIntent, palEnabled, featureVisibility, ...props })
      return <nav>
        <button type="button" onMouseEnter={() => onTabIntent?.('assignments')}>
          Emit Classwork Intent
        </button>
        <button type="button" onClick={() => onTabChange('daily')}>
          Go Daily
        </button>
        {featureVisibility?.attendance !== false ? (
          <button type="button" onClick={() => onTabChange('attendance')}>
            Go Attendance
          </button>
        ) : null}
        {palEnabled ? (
          <button type="button" onClick={() => onTabChange('achievements')}>
            Go Achievements
          </button>
        ) : null}
        {featureVisibility?.classwork !== false ? (
          <button
            type="button"
            onMouseEnter={() => onTabIntent?.('assignments')}
            onClick={() => onTabChange('assignments')}
          >
            Go Classwork
          </button>
        ) : null}
        {featureVisibility?.student_grades ? (
          <button
            type="button"
            onFocus={() => onTabIntent?.('grades')}
            onMouseEnter={() => onTabIntent?.('grades')}
            onClick={() => onTabChange('grades')}
          >
            Go Grades
          </button>
        ) : null}
        {featureVisibility?.tests !== false ? (
          <button type="button" onMouseEnter={() => onTabIntent?.('tests')} onFocus={() => onTabIntent?.('tests')} onClick={() => onTabChange('tests')}>
            Go Tests
          </button>
        ) : null}
        <button type="button" onMouseEnter={() => onTabIntent?.('roster')} onFocus={() => onTabIntent?.('roster')} onClick={() => onTabChange('roster')}>
          Go Roster
        </button>
        <button
          type="button"
          onFocus={() => onTabIntent?.('announcements')}
          onClick={() => onTabChange('announcements')}
        >
          Go Announcements
        </button>
        <button type="button" onClick={() => onTabChange('resources')}>
          Go Course Guide
        </button>
      </nav>
    },
    RightSidebar: ({ children, headerActions, title }: any) => {
      const { isRightOpen, setRightOpen } = useLayoutContext()
      if (!isRightOpen) return null
      return (
        <aside aria-label={title || 'Right sidebar'}>
          <button type="button" onClick={() => setRightOpen(false)}>
            Close panel
          </button>
          {headerActions}
          {children}
        </aside>
      )
    },
    useLayoutInitialState: () => ({ leftSidebarExpanded: true }),
    useMobileDrawer: () => {
      const { setRightOpen } = useLayoutContext()
      return {
        openLeft: vi.fn(),
        openRight: () => setRightOpen(true),
        close: () => setRightOpen(false),
      }
    },
    useRightSidebar: () => {
      const { isRightOpen, setRightOpen, rightWidth, setRightWidth } = useLayoutContext()
      return {
        isOpen: isRightOpen,
        setOpen: setRightOpen,
        setWidth: setRightWidth,
        enabled: true,
        cssWidth: typeof rightWidth === 'number' ? `${rightWidth}px` : rightWidth,
        desktopAlwaysOpen: false,
      }
    },
  }
})

vi.mock('@/components/StudentNotificationsProvider', () => ({
  StudentNotificationsProvider: ({ children }: any) => <>{children}</>,
}))

vi.mock('@/components/StudentAttendanceStatus', () => ({
  useStudentAttendanceStatusView: (studentId: string) =>
    mockUseStudentAttendanceStatusView(studentId),
  StudentAttendanceStatus: () => <div data-testid="student-attendance-status">Checked in</div>,
}))

vi.mock('@/hooks/useClassDays', () => ({
  ClassDaysProvider: ({ children, ...props }: any) => {
    mockClassDaysProvider(props)
    if (props.dashboardActorId) {
      return <StudentDashboardContext.Provider value={createStudentDashboard(props.classroomId, props.dashboardActorId)}>
        {children}
      </StudentDashboardContext.Provider>
    }
    return <>{children}</>
  },
  useClassDaysContext: () => ({
    classDays: mockClassDays,
    error: null,
    hasLoadedSnapshot: true,
    isLoading: false,
    refresh: vi.fn(),
  }),
}))

vi.mock('@/lib/timezone', () => ({
  getTodayInToronto: () => '2026-05-12',
}))

vi.mock('@/ui', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/ui')>()
  return {
    ...actual,
    Button: ({ children, ...props }: any) => <button {...props}>{children}</button>,
    ConfirmDialog: () => null,
    DialogPanel: ({ isOpen, children, ariaLabelledBy, ...props }: any) => (
      ariaLabelledBy === 'assignments-markdown-dialog-title'
        ? <actual.DialogPanel isOpen={isOpen} ariaLabelledBy={ariaLabelledBy} {...props}>{children}</actual.DialogPanel>
        : isOpen ? (
        <div role="dialog" aria-labelledby={ariaLabelledBy}>
          {children}
        </div>
      ) : null
    ),
    TabContentTransition: ({ children, isActive }: any) => realGradesOwner.enabled || retainedAnnouncementsOwner.enabled
      ? <actual.TabContentTransition isActive={isActive}>{children}</actual.TabContentTransition>
      : (isActive ? <>{children}</> : null),
  }
})

vi.mock('@/lib/request-cache', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/lib/request-cache')>()
  return {
    ...actual,
    fetchJSONWithCache: (...args: Parameters<typeof actual.fetchJSONWithCache>) => realGradesOwner.enabled && args[0].startsWith('student-grades:')
      ? actual.fetchJSONWithCache(...args) : mockFetchJSONWithCache(...args),
    invalidateCachedJSON: (key: string) => (realGradesOwner.enabled && key.startsWith('student-grades:')) || (realTestsCache.enabled && key.startsWith('teacher-tests'))
      ? actual.invalidateCachedJSON(key) : mockInvalidateCachedJSON(key),
    prefetchJSON: (...args: Parameters<typeof actual.prefetchJSON>) => {
      mockPrefetchJSON(...args)
      if ((realGradesOwner.enabled && args[0].startsWith('student-grades:')) || (realSurveyCache.enabled && args[0].includes('-surveys:')) || (realTestsCache.enabled && args[0].startsWith('teacher-tests'))) actual.prefetchJSON(...args)
    },
  }
})

vi.mock('@/lib/assignment-markdown', () => ({
  assignmentsToMarkdown: (...args: any[]) => mockAssignmentsToMarkdown(...args),
  markdownToAssignments: vi.fn(() => ({ assignments: [], errors: [], warnings: [] })),
}))

vi.mock('@/lib/classroom-ux-metrics', () => ({
  markClassroomTabSwitchReady: vi.fn(),
  markClassroomTabSwitchStart: vi.fn(),
}))

vi.mock('@/components/editor', () => ({
  RichTextViewer: ({ content }: any) => (
    <div>
      {content?.content?.[0]?.content?.[0]?.text ?? 'Rich text'}
    </div>
  ),
}))

vi.mock('@/components/Spinner', () => ({
  Spinner: () => <div data-testid="spinner" />,
}))

vi.mock('@/components/TeacherTestPreviewPage', () => ({
  TeacherTestPreviewPage: () => null,
}))

vi.mock('@/app/classrooms/[classroomId]/StudentTodayTab', async () => {
  const React = await import('react')

  return {
    StudentTodayTab: ({ classroom, mobilePlan, onLessonPlanLoad, lessonPlanRequestVersion, ...props }: any) => {
      mockStudentTodayTabProps({ classroom, mobilePlan, onLessonPlanLoad, lessonPlanRequestVersion, ...props })
      React.useEffect(() => {
        if (classroom?.id !== 'classroom-1') return
        onLessonPlanLoad?.({
          id: 'today-plan',
          classroom_id: classroom.id,
          date: '2026-05-12',
          content: {
            type: 'doc',
            content: [
              {
                type: 'paragraph',
                content: [{ type: 'text', text: 'Today calendar entry' }],
              },
            ],
          },
          content_markdown: null,
          created_at: '2026-05-12T00:00:00Z',
          updated_at: '2026-05-12T00:00:00Z',
        }, classroom.id)
      }, [classroom?.id, lessonPlanRequestVersion, onLessonPlanLoad])

      return (
        <div data-testid="student-today-primary">
          <button type="button" onClick={() => props.onLessonPlanError?.(classroom.id)}>
            Emit today lesson plan error
          </button>
          <div data-testid="student-daily-plan" />
          {mobilePlan ? (
            <div data-testid="student-today-mobile-plan" className="lg:hidden">
              {mobilePlan}
            </div>
          ) : null}
        </div>
      )
    },
  }
})
vi.mock('@/app/classrooms/[classroomId]/StudentAssignmentsTab', () => ({
  StudentAssignmentsTab: () => <div />,
}))
vi.mock('@/app/classrooms/[classroomId]/TeacherAttendanceTab', () => ({
  TeacherAttendanceTab: (props: any) => {
    mockTeacherAttendanceTabProps(props)
    return <div data-testid="teacher-daily" />
  },
}))
vi.mock('@/app/classrooms/[classroomId]/TeacherRosterTab', () => ({
  TeacherRosterTab: () => <div />,
}))
vi.mock('@/app/classrooms/[classroomId]/TeacherGradebookTab', () => ({
  TeacherGradebookTab: () => <div />,
}))
vi.mock('@/app/classrooms/[classroomId]/TeacherSettingsTab', () => ({
  TeacherSettingsTab: ({ classroom, onClassroomUpdated }: any) => (
    <div>
      <button
        type="button"
        onClick={() => onClassroomUpdated?.({ ...classroom, title: 'Physics Updated', theme_color: 'teal' })}
      >
        Update classroom theme
      </button>
      <button
        type="button"
        onClick={() => onClassroomUpdated?.({
          ...classroom,
          feature_visibility: {
            ...DEFAULT_CLASSROOM_FEATURE_VISIBILITY,
            ...classroom.feature_visibility,
            tests: false,
          },
        })}
      >
        Hide Tests
      </button>
    </div>
  ),
}))
vi.mock('@/app/classrooms/[classroomId]/TeacherLessonCalendarTab', async () => {
  const React = await import('react')

  return {
    TeacherLessonCalendarTab: ({ onSidebarStateChange }: any) => {
      React.useEffect(() => {
        onSidebarStateChange?.({ bulkSaving: false, onSave: vi.fn() })
      }, [onSidebarStateChange])

      return <div />
    },
    TeacherLessonCalendarSidebar: () => <div />,
  }
})
vi.mock('@/app/classrooms/[classroomId]/StudentLessonCalendarTab', () => ({
  StudentLessonCalendarTab: () => <div />,
}))
vi.mock('@/app/classrooms/[classroomId]/TeacherClassResourcesSidebar', () => ({
  TeacherClassResourcesSidebar: () => <div />,
}))
vi.mock('@/app/classrooms/[classroomId]/TeacherResourcesTab', () => ({
  TeacherResourcesTab: () => <div />,
}))
vi.mock('@/app/classrooms/[classroomId]/StudentClassResourcesSidebar', () => ({
  StudentClassResourcesSidebar: () => <div />,
}))
vi.mock('@/app/classrooms/[classroomId]/StudentResourcesTab', () => ({
  StudentResourcesTab: () => <div />,
}))
vi.mock('@/app/classrooms/[classroomId]/TeacherAnnouncementsTab', () => ({
  TeacherAnnouncementsTab: (props: any) => {
    mockTeacherAnnouncementsTabProps(props)
    return <div data-testid="teacher-announcements-owner" data-active={String(props.isActive)} />
  },
}))
vi.mock('@/app/classrooms/[classroomId]/StudentAnnouncementsTab', () => ({
  StudentAnnouncementsTab: () => <div />,
}))
vi.mock('@/app/classrooms/[classroomId]/TeacherTestsTab', () => ({
  TeacherTestsTab: (props: any) => {
    mockTeacherTestsTabProps(props)
    if (realTestsOwner.enabled) return <RealTestsOwner classroomId={props.classroom.id} />
    return (
      <div>
        <button
          type="button"
          onClick={() => props.onSelectTest?.({ id: 'test-1', title: 'Test One' })}
        >
          Select test workspace
        </button>
      </div>
    )
  },
}))

function RealTestsOwner({ classroomId }: { classroomId: string }) {
  const { visibleTests } = useTeacherTestList({ classroomId, selectedTestId: null, selectedTestDraftSummary: null })
  return <div data-testid="real-tests-owner">{visibleTests.map(test => test.title).join(',')}</div>
}
vi.mock('@/app/classrooms/[classroomId]/StudentTestsTab', () => ({
  StudentTestsTab: (props: any) => {
    mockStudentTestsTabProps(props)
    return <div />
  },
}))
vi.mock('@/app/classrooms/[classroomId]/StudentAchievementsTab', () => ({
  StudentAchievementsTab: () => <div data-testid="student-achievements">native Pal</div>,
}))
vi.mock('@/components/StudentLogHistory', () => ({
  StudentLogHistory: () => <div />,
}))
vi.mock('@/app/classrooms/[classroomId]/LogSummary', () => ({
  LogSummary: () => <div />,
}))
vi.mock('@/components/PageLayout', () => ({
  PageDensityProvider: ({ children }: any) => <>{children}</>,
}))

const classroom: Classroom = {
  id: 'classroom-1',
  teacher_id: 'teacher-1',
  title: 'Physics',
  class_code: 'ABC123',
  theme_color: 'blue',
  term_label: null,
  allow_enrollment: true,
  start_date: null,
  end_date: null,
  lesson_plan_visibility: 'hidden',
  archived_at: null,
  created_at: '2026-01-01T00:00:00Z',
  updated_at: '2026-01-01T00:00:00Z',
}

function renderClient(options?: {
  testExperienceMode?: 'existing' | 'shared'
  classroom?: Classroom
  initialTab?: string
  initialSearchParams?: Record<string, string | undefined>
  attendanceAvailable?: boolean
  userId?: string
}) {
  const targetClassroom = options?.classroom ?? classroom
  const initialTab = options?.initialTab ?? 'assignments'
  const initialSearchParams = options?.initialSearchParams ?? { tab: initialTab }

  return render(
    <MarkdownPreferenceProvider>
      <ClassroomPageClient initialNow={Date.parse('2026-10-05T16:00:00Z')}
        classroom={targetClassroom}
        user={{ id: options?.userId ?? 'teacher-1', email: 'teacher@example.com', role: 'teacher' }}
        teacherClassrooms={[targetClassroom]}
        initialTab={initialTab}
        initialSearchParams={initialSearchParams}
        attendanceAvailable={options?.attendanceAvailable}
        testExperienceMode={options?.testExperienceMode}
      />
    </MarkdownPreferenceProvider>,
  )
}

function renderStudentClient(options?: {
  testExperienceMode?: 'existing' | 'shared'
  classroom?: Classroom
  initialTab?: string
  initialSearchParams?: Record<string, string | undefined>
  palEnabled?: boolean
  sessionRole?: 'student' | 'teacher'
  classroomRole?: 'student' | 'teacher'
}) {
  const targetClassroom = options?.classroom ?? classroom
  const initialTab = options?.initialTab ?? 'today'
  const initialSearchParams = options?.initialSearchParams ?? { tab: initialTab }

  return render(
    <MarkdownPreferenceProvider>
      <ClassroomPageClient initialNow={Date.parse('2026-10-05T16:00:00Z')}
        classroom={targetClassroom}
        user={{ id: 'student-1', email: 'student1@example.com', role: options?.sessionRole ?? 'student' }}
        classroomRole={options?.classroomRole}
        testExperienceMode={options?.testExperienceMode}
        teacherClassrooms={[]}
        initialTab={initialTab}
        initialSearchParams={initialSearchParams}
        palEnabled={options?.palEnabled}
      />
    </MarkdownPreferenceProvider>,
  )
}

describe('ClassroomPageClient assignment edit-mode markdown gating', () => {
  it.each(['teacher', 'student'] as const)('registers the active classroom for %s browser tabs', async (role) => {
    const view = render(
      <ThemeProvider>
        <BrowserTabProvider>
          <MarkdownPreferenceProvider>
            <ClassroomPageClient initialNow={Date.parse('2026-10-05T16:00:00Z')}
              classroom={classroom}
              user={{ id: `${role}-1`, email: `${role}@example.com`, role }}
              teacherClassrooms={role === 'teacher' ? [classroom] : []}
              initialTab={role === 'teacher' ? 'assignments' : 'today'}
            />
          </MarkdownPreferenceProvider>
        </BrowserTabProvider>
      </ThemeProvider>,
    )
    await waitFor(() => expect(document.title).toBe('Physics'))
    view.unmount()
  })

  beforeEach(() => {
    realGradesOwner.enabled = false
    realSurveyCache.enabled = false
    realTestsCache.enabled = false
    realTestsOwner.enabled = false
    retainedAnnouncementsOwner.enabled = false
    mockTeacherAnnouncementsTabProps.mockClear()
    window.localStorage.clear()
    window.history.replaceState({}, '', '/classrooms/classroom-1?tab=assignments')
    Object.defineProperty(window, 'scrollTo', {
      value: vi.fn(),
      writable: true,
    })
    mockFetchJSONWithCache.mockReset()
    mockInvalidateCachedJSON.mockReset()
    mockPrefetchJSON.mockReset()
    mockAssignmentsToMarkdown.mockReset()
    mockTeacherClassroomViewProps.mockReset()
    mockTeacherTestsTabProps.mockReset()
    mockStudentTestsTabProps.mockReset()
    mockStudentTodayTabProps.mockReset()
    mockTeacherAttendanceTabProps.mockReset()
    mockUseStudentAttendanceStatusView.mockReset()
    mockUseStudentAttendanceStatusView.mockReturnValue({
      view: {
        classrooms: [],
      },
      refreshing: false,
      now: new Date('2026-05-12T14:00:00.000Z'),
    })
    mockLeftSidebarProps.mockReset()
    mockAppShellProps.mockReset()
    mockClassDaysProvider.mockReset()
    mockNavItemsProps.mockReset()
    mockFetchJSONWithCache.mockResolvedValue({
      assignments: [
        {
          id: 'assignment-1',
          title: 'Assignment One',
          instructions_markdown: 'Instructions',
          rich_instructions: null,
        },
      ],
    })
    mockAssignmentsToMarkdown.mockReturnValue({
      markdown: '## Assignment One',
      hasRichContent: false,
    })
  })

  it('scopes teacher recovery to the signed-in user', () => {
    renderClient({ userId: 'signed-in-teacher' })
    expect(mockTeacherClassroomViewProps).toHaveBeenCalledWith(expect.objectContaining({
      recoveryUserId: 'signed-in-teacher',
      classroom,
    }))
  })

  it('passes committed activity to the cached Teacher Announcements tab through real classroom navigation', () => {
    retainedAnnouncementsOwner.enabled = true
    renderClient()
    expect(screen.queryByTestId('teacher-announcements-owner')).not.toBeInTheDocument()

    fireEvent.click(screen.getByRole('button', { name: 'Go Announcements' }))
    const retainedOwner = screen.getByTestId('teacher-announcements-owner')
    expect(mockTeacherAnnouncementsTabProps).toHaveBeenLastCalledWith(expect.objectContaining({ classroom, isActive: true }))
    expect(retainedOwner).toHaveAttribute('data-active', 'true')
    expect(window.location.search).toContain('tab=announcements')

    fireEvent.click(screen.getByRole('button', { name: 'Go Course Guide' }))
    expect(screen.getByTestId('teacher-announcements-owner')).toBe(retainedOwner)
    expect(mockTeacherAnnouncementsTabProps).toHaveBeenLastCalledWith(expect.objectContaining({ classroom, isActive: false }))
    expect(retainedOwner).toHaveAttribute('data-active', 'false')
    expect(window.location.search).toContain('tab=resources')

    fireEvent.click(screen.getByRole('button', { name: 'Go Announcements' }))
    expect(screen.getByTestId('teacher-announcements-owner')).toBe(retainedOwner)
    expect(mockTeacherAnnouncementsTabProps).toHaveBeenLastCalledWith(expect.objectContaining({ classroom, isActive: true }))
  })

  it('falls back to Daily without Attendance controls when server entitlement is unavailable', () => {
    renderClient({
      initialTab: 'attendance',
      initialSearchParams: { tab: 'attendance' },
      attendanceAvailable: false,
    })

    expect(screen.getByTestId('teacher-daily')).toBeInTheDocument()
    expect(mockTeacherAttendanceTabProps).toHaveBeenCalledWith(expect.objectContaining({
      attendanceEnabled: false,
      isActive: true,
    }))
  })

  it('enables Attendance controls inside Daily when entitlement and classroom setting are active', () => {
    renderClient({
      initialTab: 'daily',
      initialSearchParams: { tab: 'daily' },
      attendanceAvailable: true,
    })

    expect(mockTeacherAttendanceTabProps).toHaveBeenCalledWith(expect.objectContaining({
      attendanceEnabled: true,
      isActive: true,
    }))
  })

  it('puts the signed-in student attendance status in the Today plan section', async () => {
    window.history.replaceState({}, '', '/classrooms/classroom-1?tab=today')
    renderStudentClient({
      initialTab: 'today',
      initialSearchParams: { tab: 'today' },
    })

    await waitFor(() => {
      expect(mockStudentTodayTabProps).toHaveBeenCalledWith(expect.objectContaining({
        classroom,
        layout: 'pane',
      }))
      expect(mockUseStudentAttendanceStatusView).toHaveBeenCalledWith('student-1')
    })

    const mobileTodaySection = screen.getByRole('heading', { name: 'Today', level: 2 }).closest('section')
    const desktopTodaySection = screen.getByRole('heading', { name: 'Today', level: 3 }).closest('section')
    const primary = screen.getByTestId('student-today-primary')
    const dailyPlan = screen.getByTestId('student-daily-plan')

    expect(mobileTodaySection).toContainElement(screen.getAllByTestId('student-attendance-status')[0])
    expect(screen.getByTestId('student-today-mobile-plan')).toHaveClass('lg:hidden')
    expect(desktopTodaySection?.parentElement?.parentElement).toHaveClass('hidden', 'lg:block')
    expect(primary).toContainElement(mobileTodaySection)
    expect(dailyPlan.compareDocumentPosition(mobileTodaySection!)).toBe(Node.DOCUMENT_POSITION_FOLLOWING)
  })

  it('shows calendar assignments and announcements in both student date panels', async () => {
    window.history.replaceState({}, '', '/classrooms/classroom-1?tab=today')
    mockFetchJSONWithCache.mockImplementation((key: string) => {
      if (key.startsWith('student-today:last-class-plan:')) {
        return Promise.resolve({ lesson_plans: [] })
      }
      if (key === 'student-assignments:classroom-1:calendar') {
        return Promise.resolve({
          assignments: [
            { id: 'assignment-today', title: 'Today assignment', due_at: '2026-05-12T16:00:00.000Z' },
            { id: 'assignment-last', title: 'Last class assignment', due_at: '2026-05-11T16:00:00.000Z' },
          ],
        })
      }
      if (key === 'student-announcements:classroom-1') {
        return Promise.resolve({
          announcements: [
            {
              id: 'announcement-today',
              title: 'Today announcement',
              content: 'Today announcement content.',
              created_at: '2026-05-12T16:00:00.000Z',
              scheduled_for: null,
            },
            {
              id: 'announcement-last',
              title: 'Last class announcement',
              content: 'Last class announcement content.',
              created_at: '2026-05-11T16:00:00.000Z',
              scheduled_for: null,
            },
          ],
        })
      }
      return Promise.resolve({ assignments: [] })
    })

    renderStudentClient({
      initialTab: 'today',
      initialSearchParams: { tab: 'today' },
    })

    expect(await screen.findAllByText('Today announcement content.')).toHaveLength(2)
    expect(screen.getAllByText('Last class announcement content.')).toHaveLength(1)
    fireEvent.click(screen.getByRole('button', { name: 'Show previous class days' }))
    expect(screen.getAllByText('Last class announcement content.')).toHaveLength(2)
    expect(screen.getAllByRole('button', { name: 'Open assignment Today assignment' })).toHaveLength(2)
    expect(screen.getAllByRole('button', { name: 'Open assignment Last class assignment' })).toHaveLength(2)
    expect(screen.getAllByRole('button', { name: 'View all announcements' })).toHaveLength(4)
  })

  it('preserves successful calendar data and retries only the failed source', async () => {
    window.history.replaceState({}, '', '/classrooms/classroom-1?tab=today')
    const consoleError = vi.spyOn(console, 'error').mockImplementation(() => undefined)
    let announcementRequests = 0
    mockFetchJSONWithCache.mockImplementation((key: string) => {
      if (key.startsWith('student-today:last-class-plan:')) return Promise.resolve({ lesson_plans: [] })
      if (key === 'student-assignments:classroom-1:calendar') {
        return Promise.resolve({
          assignments: [
            { id: 'assignment-today', title: 'Available assignment', due_at: '2026-05-12T16:00:00.000Z' },
          ],
        })
      }
      if (key === 'student-announcements:classroom-1') {
        announcementRequests += 1
        return announcementRequests === 1
          ? Promise.reject(new Error('Announcements unavailable'))
          : Promise.resolve({
            announcements: [
              {
                id: 'announcement-today',
                title: 'Recovered announcement',
                content: 'Announcement loaded after retry.',
                created_at: '2026-05-12T16:00:00.000Z',
                scheduled_for: null,
              },
            ],
          })
      }
      return Promise.resolve({ assignments: [] })
    })

    renderStudentClient({ initialTab: 'today', initialSearchParams: { tab: 'today' } })

    expect(await screen.findAllByRole('button', { name: 'Open assignment Available assignment' })).toHaveLength(2)
    expect(screen.getAllByText('Some calendar information could not be loaded.')).toHaveLength(2)

    fireEvent.click(screen.getAllByRole('button', { name: 'Retry announcements' })[0])

    expect(await screen.findAllByText('Announcement loaded after retry.')).toHaveLength(2)
    expect(screen.queryByText('Some calendar information could not be loaded.')).not.toBeInTheDocument()
    expect(screen.getAllByRole('button', { name: 'Open assignment Available assignment' })).toHaveLength(2)
    expect(mockInvalidateCachedJSON).toHaveBeenCalledWith('student-announcements:classroom-1')
    consoleError.mockRestore()
  })

  it('shows and retries today lesson-plan failures while restoring focus', async () => {
    window.history.replaceState({}, '', '/classrooms/classroom-1?tab=today')
    renderStudentClient({ initialTab: 'today', initialSearchParams: { tab: 'today' } })

    fireEvent.click(screen.getByRole('button', { name: 'Emit today lesson plan error' }))
    const retryButton = screen.getAllByRole('button', { name: "Retry today's lesson plan" })[0]
    const returnRegion = retryButton.closest<HTMLElement>('[data-student-today-plan-region]')
    retryButton.focus()
    fireEvent.click(retryButton)

    await waitFor(() => {
      expect(screen.queryByRole('button', { name: "Retry today's lesson plan" })).not.toBeInTheDocument()
      expect(document.activeElement).toBe(returnRegion)
    })
    expect(mockInvalidateCachedJSON).toHaveBeenCalledWith(
      'student-lesson-plans:classroom-1:2026-05-12:2026-05-12',
    )
  })

  it.each(['existing', 'shared'] as const)('shows and retries %s last-class lesson-plan failures', async mode => {
    const keyForLesson = mode === 'shared'
      ? 'student-lesson-plans:classroom-1:2026-05-11:2026-05-11:student-1'
      : 'student-today:last-class-plan:classroom-1:2026-05-11'
    window.history.replaceState({}, '', '/classrooms/classroom-1?tab=today')
    const consoleError = vi.spyOn(console, 'error').mockImplementation(() => undefined)
    let lastClassRequests = 0
    mockFetchJSONWithCache.mockImplementation((key: string) => {
      if (key === keyForLesson) {
        lastClassRequests += 1
        return lastClassRequests === 1
          ? Promise.reject(new Error('Last class unavailable'))
          : Promise.resolve({
            lesson_plans: [{
              id: 'last-class-plan',
              classroom_id: 'classroom-1',
              date: '2026-05-11',
              content: {
                type: 'doc',
                content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Recovered last class plan' }] }],
              },
              content_markdown: null,
              created_at: '2026-05-11T00:00:00Z',
              updated_at: '2026-05-11T00:00:00Z',
            }],
          })
      }
      if (key === 'student-assignments:classroom-1:calendar') return Promise.resolve({ assignments: [] })
      if (key === 'student-announcements:classroom-1') return Promise.resolve({ announcements: [] })
      return Promise.resolve({ assignments: [] })
    })

    renderStudentClient({ testExperienceMode: mode, initialTab: 'today', initialSearchParams: { tab: 'today' } })

    fireEvent.click(screen.getByRole('button', { name: 'Show previous class days' }))
    const retryButton = (await screen.findAllByRole('button', { name: 'Retry last class lesson plan' }))[0]
    fireEvent.click(retryButton)

    expect(await screen.findAllByText('Recovered last class plan')).toHaveLength(2)
    expect(screen.queryByRole('button', { name: 'Retry last class lesson plan' })).not.toBeInTheDocument()
    expect(mockInvalidateCachedJSON).toHaveBeenCalledWith(
      keyForLesson,
    )
    consoleError.mockRestore()
  })

  it('keeps the last-class snapshot visible through a failed refresh and retry recovery', async () => {
    window.history.replaceState({}, '', '/classrooms/classroom-1?tab=today')
    const consoleError = vi.spyOn(console, 'error').mockImplementation(() => undefined)
    let rejectRefresh!: (reason?: unknown) => void
    let resolveRetry!: (value: { lesson_plans: LessonPlan[] }) => void
    const refreshRequest = new Promise<never>((_resolve, reject) => {
      rejectRefresh = reject
    })
    const retryRequest = new Promise<{ lesson_plans: LessonPlan[] }>((resolve) => {
      resolveRetry = resolve
    })
    let lastClassRequests = 0
    const plan = (text: string): LessonPlan => ({
      id: `last-class-${text}`,
      classroom_id: 'classroom-1',
      date: '2026-05-11',
      content: {
        type: 'doc',
        content: [{ type: 'paragraph', content: [{ type: 'text', text }] }],
      },
      content_markdown: null,
      created_at: '2026-05-11T00:00:00Z',
      updated_at: '2026-05-11T00:00:00Z',
    })
    mockFetchJSONWithCache.mockImplementation((key: string) => {
      if (key.startsWith('student-today:last-class-plan:')) {
        lastClassRequests += 1
        if (lastClassRequests === 1) return Promise.resolve({ lesson_plans: [plan('Saved last class plan')] })
        if (lastClassRequests === 2) return refreshRequest
        return retryRequest
      }
      if (key === 'student-assignments:classroom-1:calendar') return Promise.resolve({ assignments: [] })
      if (key === 'student-announcements:classroom-1') return Promise.resolve({ announcements: [] })
      return Promise.resolve({ assignments: [] })
    })

    renderStudentClient({ initialTab: 'today', initialSearchParams: { tab: 'today' } })
    fireEvent.click(screen.getByRole('button', { name: 'Show previous class days' }))
    expect(await screen.findAllByText('Saved last class plan')).toHaveLength(2)

    act(() => {
      window.history.replaceState({}, '', '/classrooms/classroom-1?tab=assignments')
      window.dispatchEvent(new PopStateEvent('popstate'))
    })
    act(() => {
      window.history.replaceState({}, '', '/classrooms/classroom-1?tab=today')
      window.dispatchEvent(new PopStateEvent('popstate'))
    })
    await waitFor(() => expect(lastClassRequests).toBe(2))
    fireEvent.click(screen.getByRole('button', { name: 'Show previous class days' }))
    expect(screen.getAllByText('Saved last class plan')).toHaveLength(2)

    await act(async () => rejectRefresh(new Error('Refresh failed')))
    const retryButton = (await screen.findAllByRole('button', { name: 'Retry last class lesson plan' }))[0]
    expect(screen.getAllByText('Saved last class plan')).toHaveLength(2)

    fireEvent.click(retryButton)
    expect(screen.getAllByText('Saved last class plan')).toHaveLength(2)
    await act(async () => resolveRetry({ lesson_plans: [plan('Recovered last class plan')] }))

    expect(await screen.findAllByText('Recovered last class plan')).toHaveLength(2)
    expect(screen.queryByText('Saved last class plan')).not.toBeInTheDocument()
    consoleError.mockRestore()
  })

  it('ignores stale calendar source responses after the classroom changes', async () => {
    window.history.replaceState({}, '', '/classrooms/classroom-1?tab=today')
    let resolveOldAssignments!: (value: { assignments: Assignment[] }) => void
    let resolveOldAnnouncements!: (value: { announcements: Announcement[] }) => void
    const oldAssignments = new Promise<{ assignments: Assignment[] }>((resolve) => {
      resolveOldAssignments = resolve
    })
    const oldAnnouncements = new Promise<{ announcements: Announcement[] }>((resolve) => {
      resolveOldAnnouncements = resolve
    })
    mockFetchJSONWithCache.mockImplementation((key: string) => {
      if (key === 'student-assignments:classroom-1:calendar') return oldAssignments
      if (key === 'student-announcements:classroom-1') return oldAnnouncements
      if (key === 'student-assignments:classroom-2:calendar') {
        return Promise.resolve({
          assignments: [
            { id: 'new-assignment', title: 'New classroom assignment', due_at: '2026-05-12T16:00:00.000Z' },
          ],
        })
      }
      if (key === 'student-announcements:classroom-2') return Promise.resolve({ announcements: [] })
      if (key.startsWith('student-today:last-class-plan:')) return Promise.resolve({ lesson_plans: [] })
      return Promise.resolve({ assignments: [] })
    })

    const view = renderStudentClient({ initialTab: 'today', initialSearchParams: { tab: 'today' } })
    const secondClassroom = { ...classroom, id: 'classroom-2', title: 'Chemistry' }
    window.history.replaceState({}, '', '/classrooms/classroom-2?tab=today')
    view.rerender(
      <MarkdownPreferenceProvider>
        <ClassroomPageClient initialNow={Date.parse('2026-10-05T16:00:00Z')}
          classroom={secondClassroom}
          user={{ id: 'student-1', email: 'student1@example.com', role: 'student' }}
          teacherClassrooms={[]}
          initialTab="today"
          initialSearchParams={{ tab: 'today' }}
        />
      </MarkdownPreferenceProvider>,
    )

    expect(await screen.findAllByRole('button', { name: 'Open assignment New classroom assignment' })).toHaveLength(2)

    resolveOldAssignments({
      assignments: [
        { id: 'old-assignment', title: 'Old classroom assignment', due_at: '2026-05-12T16:00:00.000Z' } as Assignment,
      ],
    })
    resolveOldAnnouncements({ announcements: [] })

    await act(async () => undefined)
    expect(screen.queryByRole('button', { name: 'Open assignment Old classroom assignment' })).not.toBeInTheDocument()
    expect(screen.getAllByRole('button', { name: 'Open assignment New classroom assignment' })).toHaveLength(2)
  })

  it('limits the classroom dashboard read to shared student experiences', () => {
    const teacher = renderClient({ testExperienceMode: 'shared' })
    expect(mockClassDaysProvider.mock.lastCall?.[0].dashboardActorId).toBeUndefined()
    teacher.unmount()
    const legacy = renderStudentClient({ testExperienceMode: 'existing' })
    expect(mockClassDaysProvider.mock.lastCall?.[0].dashboardActorId).toBeUndefined()
    legacy.unmount()
    renderStudentClient({ sessionRole: 'teacher', classroomRole: 'student', testExperienceMode: 'shared' })
    expect(mockClassDaysProvider.mock.lastCall?.[0].dashboardActorId).toBe('student-1')
  })

  it('keeps frequent checks during Tests loading and while exam state is active without a title', () => {
    window.history.replaceState({}, '', '/classrooms/classroom-1?tab=today')
    renderStudentClient({ initialTab: 'today' })
    expect(mockAppShellProps.mock.lastCall?.[0].isTestWorkspace).toBe(false)
    fireEvent.click(screen.getByRole('button', { name: 'Go Tests' }))
    expect(mockAppShellProps.mock.lastCall?.[0].isTestWorkspace).toBe(true)
    fireEvent.click(screen.getByRole('button', { name: 'Go Classwork' }))
    expect(mockAppShellProps.mock.lastCall?.[0].isTestWorkspace).toBe(false)
    act(() => {
      window.dispatchEvent(new CustomEvent(STUDENT_TEST_EXAM_MODE_CHANGE_EVENT, {
        detail: { active: true, classroomId: classroom.id },
      }))
    })
    expect(mockAppShellProps.mock.lastCall?.[0].isTestWorkspace).toBe(true)
  })

  it('keeps frequent checks when a route still points to a test outside the Tests tab', () => {
    window.history.replaceState({}, '', '/classrooms/classroom-1?tab=today&testId=test-1')
    renderStudentClient({ initialSearchParams: { tab: 'today', testId: 'test-1' } })
    expect(mockAppShellProps.mock.lastCall?.[0].isTestWorkspace).toBe(true)
  })

  it('renders the student Tests tab without a legacy assessment discriminator', async () => {
    renderStudentClient({
      initialTab: 'tests',
      initialSearchParams: { tab: 'tests' },
    })

    await waitFor(() => {
      expect(mockStudentTestsTabProps).toHaveBeenLastCalledWith({
        classroom,
        isActive: true,
        selectedTestId: null,
      })
    })
  })

  it('keeps the real session role while a classroom relationship selects the member experience', () => {
    window.history.replaceState({}, '', '/classrooms/classroom-1?tab=today')
    renderStudentClient({
      sessionRole: 'teacher',
      classroomRole: 'student',
      initialTab: 'today',
      initialSearchParams: { tab: 'today' },
    })

    expect(mockAppShellProps.mock.lastCall?.[0].user).toMatchObject({ role: 'teacher' })
    expect(mockNavItemsProps.mock.lastCall?.[0]).toMatchObject({ role: 'student' })
    expect(screen.getByTestId('student-today-primary')).toBeInTheDocument()
    expect(screen.queryByTestId('teacher-daily')).not.toBeInTheDocument()
  })

  it('removes mobile classroom navigation and blocks home exits during active student exam mode', async () => {
    window.history.replaceState({}, '', '/classrooms/classroom-1?tab=tests')
    renderStudentClient({
      initialTab: 'tests',
      initialSearchParams: { tab: 'tests' },
    })

    expect(screen.getByTestId('left-sidebar')).toBeInTheDocument()

    act(() => {
      window.dispatchEvent(new CustomEvent(STUDENT_TEST_EXAM_MODE_CHANGE_EVENT, {
        detail: {
          active: true,
          classroomId: classroom.id,
          testId: 'test-1',
          testTitle: 'Test One',
          exitsCount: 0,
          awayTotalSeconds: 0,
        },
      }))
    })

    await waitFor(() => {
      expect(screen.queryByTestId('left-sidebar')).not.toBeInTheDocument()
      expect(mockAppShellProps.mock.lastCall?.[0].onOpenSidebar).toBeUndefined()
    })

    const routeExitHandler = vi.fn()
    window.addEventListener(STUDENT_TEST_ROUTE_EXIT_ATTEMPT_EVENT, routeExitHandler)
    try {
      const onNavigateHome = mockAppShellProps.mock.lastCall?.[0].onNavigateHome
      expect(onNavigateHome('/classrooms')).toBe(false)
      expect(routeExitHandler).toHaveBeenCalledOnce()
      expect((routeExitHandler.mock.calls[0][0] as CustomEvent).detail).toMatchObject({
        classroomId: classroom.id,
        source: 'home_navigation',
        metadata: {
          blocked: true,
          target: 'home',
        },
      })
    } finally {
      window.removeEventListener(STUDENT_TEST_ROUTE_EXIT_ATTEMPT_EVENT, routeExitHandler)
    }
  })

  it('mounts the Pal achievements destination only when enabled for a student', async () => {
    renderStudentClient({
      initialTab: 'today',
      initialSearchParams: { tab: 'today' },
      palEnabled: true,
    })

    fireEvent.click(screen.getByRole('button', { name: 'Go Achievements' }))
    expect(await screen.findByTestId('student-achievements')).toHaveTextContent('native Pal')
  })

  it.each([
    [false, true, false],
    [true, false, false],
    [true, true, true],
  ])('gates Pal surfaces with achievements=%s and integration=%s', (achievements, palEnabled, visible) => {
    renderStudentClient({
      classroom: { ...classroom, feature_visibility: { ...DEFAULT_CLASSROOM_FEATURE_VISIBILITY, achievements } },
      palEnabled,
    })
    expect(Boolean(screen.queryByTestId('pal-ambient-surfaces'))).toBe(visible)
  })

  it('removes Pal surfaces immediately when navigating to a classroom with achievements disabled', () => {
    const view = renderStudentClient({ palEnabled: true })
    expect(screen.getByTestId('pal-ambient-surfaces')).toBeInTheDocument()
    view.rerender(
      <MarkdownPreferenceProvider>
        <ClassroomPageClient initialNow={Date.parse('2026-10-05T16:00:00Z')}
          classroom={{ ...classroom, id: 'classroom-2', feature_visibility: { ...DEFAULT_CLASSROOM_FEATURE_VISIBILITY, achievements: false } }}
          user={{ id: 'student-1', email: 'student1@example.com', role: 'student' }}
          teacherClassrooms={[]}
          initialTab="today"
          palEnabled
        />
      </MarkdownPreferenceProvider>,
    )
    expect(screen.queryByTestId('pal-ambient-surfaces')).not.toBeInTheDocument()
  })

  it('updates the app shell classroom theme when settings saves classroom changes', async () => {
    window.history.replaceState({}, '', '/classrooms/classroom-1?tab=settings')
    renderClient({ initialTab: 'settings', initialSearchParams: { tab: 'settings' } })

    expect(screen.getByTestId('app-shell-classroom-theme')).toHaveTextContent('blue')

    fireEvent.click(screen.getByRole('button', { name: 'Update classroom theme' }))

    await waitFor(() => {
      expect(screen.getByTestId('app-shell-classroom-theme')).toHaveTextContent('teal')
    })
  })

  it('updates the classroom navigation immediately when settings hides a feature', async () => {
    window.history.replaceState({}, '', '/classrooms/classroom-1?tab=settings')
    renderClient({ initialTab: 'settings', initialSearchParams: { tab: 'settings' } })

    expect(screen.getByRole('button', { name: 'Go Tests' })).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Hide Tests' }))

    await waitFor(() => {
      expect(screen.queryByRole('button', { name: 'Go Tests' })).not.toBeInTheDocument()
    })
  })

  it('replaces history when sidebar navigation changes first-level tabs', () => {
    renderClient()
    const replaceStateSpy = vi.spyOn(window.history, 'replaceState')
    const pushStateSpy = vi.spyOn(window.history, 'pushState')

    fireEvent.click(screen.getByRole('button', { name: 'Go Course Guide' }))

    expect(pushStateSpy).not.toHaveBeenCalled()
    expect(replaceStateSpy).toHaveBeenCalled()
    const lastReplaceCall = replaceStateSpy.mock.calls.at(-1)
    expect(lastReplaceCall?.[2]).toBe('/classrooms/classroom-1?tab=resources')
  })

  it('constrains the course guide workspace to the viewport without content padding', () => {
    window.history.replaceState({}, '', '/classrooms/classroom-1?tab=resources')
    renderClient({ initialTab: 'resources', initialSearchParams: { tab: 'resources' } })

    expect(screen.getByTestId('app-shell')).toHaveAttribute('data-constrain-to-viewport', 'true')
    expect(screen.getByTestId('main-content')).toHaveClass('px-0', 'pt-0', 'pb-0')
  })

  it('opens assignment markdown from the assignments FAB dropdown and closes it from the modal', async () => {
    renderClient()

    expect(screen.queryByText(/Markdown editor:/)).not.toBeInTheDocument()
    expect(mockFetchJSONWithCache).not.toHaveBeenCalled()

    fireEvent.click(screen.getByRole('button', { name: 'Edit Markdown' }))

    await waitFor(() => {
      expect(screen.getByText('Markdown editor: ## Assignment One')).toBeInTheDocument()
    })
    const editorDialog = screen.getByRole('dialog', { name: 'Edit Markdown' })
    const cornerClose = editorDialog.querySelector('[data-dialog-close] button')
    expect(cornerClose).toHaveAccessibleName('Close')
    expect(cornerClose?.parentElement).toHaveClass('right-3', 'top-3')
    expect(mockFetchJSONWithCache).toHaveBeenCalledTimes(1)

    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }))

    await waitFor(() => {
      expect(screen.queryByText(/Markdown editor:/)).not.toBeInTheDocument()
    })
  })

  it('closes the assignment bulk editor from its shared corner control', async () => {
    renderClient()
    fireEvent.click(screen.getByRole('button', { name: 'Edit Markdown' }))
    await screen.findByText('Markdown editor: ## Assignment One')
    const dialog = screen.getByRole('dialog', { name: 'Edit Markdown' })
    const close = dialog.querySelector<HTMLButtonElement>('[data-dialog-close] button')!
    expect(close).toHaveAccessibleName('Close')
    fireEvent.click(close)
    await waitFor(() => expect(screen.queryByRole('dialog', { name: 'Edit Markdown' })).not.toBeInTheDocument())
  })

  it('does not pin the selected assignment title in the app shell title slot', () => {
    renderClient()

    fireEvent.click(screen.getByRole('button', { name: 'Select assignment workspace' }))

    expect(screen.getByTestId('app-shell-page-title')).toBeEmptyDOMElement()
  })

  it('does not pin the assignments summary label in the app shell title slot', () => {
    renderClient()

    expect(screen.getByTestId('app-shell-page-title')).toBeEmptyDOMElement()
  })

  it('does not render a passive external sidebar for teacher assignment summary', () => {
    renderClient()

    expect(screen.queryByText('Use the assignment workspace to review student work.')).not.toBeInTheDocument()
    expect(screen.queryByRole('complementary')).not.toBeInTheDocument()
  })

  it('clears the assignments summary label while assignment edit mode is active', () => {
    renderClient()

    fireEvent.click(screen.getByRole('button', { name: 'Set assignment edit active' }))

    expect(screen.getByTestId('app-shell-page-title')).toBeEmptyDOMElement()
  })

  it('does not pin the daily label in the app shell title slot', () => {
    window.history.replaceState({}, '', '/classrooms/classroom-1?tab=daily')

    renderClient({ initialTab: 'daily', initialSearchParams: { tab: 'daily' } })

    expect(screen.getByTestId('app-shell-page-title')).toBeEmptyDOMElement()
  })

  it.each(['teacher', 'student'] as const)('constrains the %s calendar workspace on mobile and desktop', role => {
    window.history.replaceState({}, '', '/classrooms/classroom-1?tab=calendar')
    const options = { initialTab: 'calendar', initialSearchParams: { tab: 'calendar' } }
    if (role === 'teacher') renderClient(options)
    else renderStudentClient(options)
    expect(mockAppShellProps.mock.lastCall?.[0]).toMatchObject({
      constrainToViewport: true,
      constrainToViewportOnMobile: true,
    })
  })

  it('uses the accessible solid fill for the calendar sidebar save action', async () => {
    window.history.replaceState({}, '', '/classrooms/classroom-1?tab=calendar')

    renderClient({ initialTab: 'calendar', initialSearchParams: { tab: 'calendar' } })

    expect(await screen.findByRole('button', { name: 'Save' })).toHaveClass(
      'bg-primary-solid',
      'hover:bg-primary-solid-hover',
      'text-text-inverse'
    )
  })

  it('shows today and last class lesson plans in the student today sidebar', async () => {
    window.history.replaceState({}, '', '/classrooms/classroom-1?tab=today')
    mockFetchJSONWithCache.mockImplementation((key: string) => {
      if (key.startsWith('student-today:last-class-plan:')) {
        return Promise.resolve({
          lesson_plans: [
            {
              id: 'last-class-plan',
              classroom_id: 'classroom-1',
              date: '2026-05-11',
              content: {
                type: 'doc',
                content: [
                  {
                    type: 'paragraph',
                    content: [{ type: 'text', text: 'Last class calendar entry' }],
                  },
                ],
              },
              content_markdown: null,
              created_at: '2026-05-11T00:00:00Z',
              updated_at: '2026-05-11T00:00:00Z',
            },
          ],
        })
      }

      return Promise.resolve({ assignments: [] })
    })

    renderStudentClient({ initialTab: 'today', initialSearchParams: { tab: 'today' } })

    expect(await screen.findAllByRole('heading', { name: 'Today' })).toHaveLength(2)
    for (const heading of screen.getAllByRole('heading', { name: 'Today' })) {
      expect(heading.querySelector('time')).toHaveAttribute('datetime', '2026-05-12')
    }
    expect(screen.getAllByText('Today calendar entry')).toHaveLength(2)
    expect(screen.getByRole('heading', { name: 'Mon May 11', level: 3 })).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Show previous class days' }))
    expect(screen.getAllByText('Mon May 11')).toHaveLength(2)
    expect(await screen.findAllByText('Last class calendar entry')).toHaveLength(2)
  })

  it('wires the mobile classroom-list link through guarded home navigation', () => {
    renderClient()

    expect(mockLeftSidebarProps).toHaveBeenCalledWith(expect.objectContaining({
      exitMotion: 'opacity',
      mobileHomeHref: '/classrooms',
      onNavigateHome: expect.any(Function),
    }))
    const mobileNavigation = mockLeftSidebarProps.mock.lastCall?.[0].mobileChildren
    expect(mobileNavigation.props).toMatchObject({ expanded: true, role: 'teacher', classroomId: classroom.id })
    expect(mockNavItemsProps.mock.lastCall?.[0].expanded).toBeUndefined()
  })

  it('leaves missing student today and yesterday lesson plans blank after a classroom route change', async () => {
    const secondClassroom = { ...classroom, id: 'classroom-2', title: 'Chemistry' }
    window.history.replaceState({}, '', '/classrooms/classroom-1?tab=today')

    const view = renderStudentClient({ classroom, initialTab: 'today', initialSearchParams: { tab: 'today' } })

    expect(await screen.findAllByText('Today calendar entry')).toHaveLength(2)

    window.history.replaceState({}, '', '/classrooms/classroom-2?tab=today')
    view.rerender(
      <MarkdownPreferenceProvider>
        <ClassroomPageClient initialNow={Date.parse('2026-10-05T16:00:00Z')}
          classroom={secondClassroom}
          user={{ id: 'student-1', email: 'student1@example.com', role: 'student' }}
          teacherClassrooms={[]}
          initialTab="today"
          initialSearchParams={{ tab: 'today' }}
        />
      </MarkdownPreferenceProvider>,
    )

    expect(screen.queryByText('Today calendar entry')).not.toBeInTheDocument()
    expect(screen.queryByText('No lesson plan for today.')).not.toBeInTheDocument()
    expect(screen.queryByText('No lesson plan for yesterday.')).not.toBeInTheDocument()
  })

  it('falls back from the legacy quizzes tab to the default teacher tab', async () => {
    window.history.replaceState({}, '', '/classrooms/classroom-1?tab=quizzes&quizId=quiz-1')

    renderClient({
      initialTab: 'quizzes',
      initialSearchParams: { tab: 'quizzes', quizId: 'quiz-1' },
    })

    await waitFor(() => {
      const params = new URLSearchParams(window.location.search)
      expect(params.get('tab')).toBe('daily')
      expect(params.has('quizId')).toBe(false)
    })
    expect(screen.getByTestId('app-shell-page-title')).toBeEmptyDOMElement()
  })

  it('falls back from a hidden teacher feature and never mounts its workspace', async () => {
    const classroomWithoutTests = {
      ...classroom,
      feature_visibility: {
        ...DEFAULT_CLASSROOM_FEATURE_VISIBILITY,
        tests: false,
      },
    }
    window.history.replaceState({}, '', '/classrooms/classroom-1?tab=tests&testId=test-1')

    renderClient({
      classroom: classroomWithoutTests,
      initialTab: 'tests',
      initialSearchParams: { tab: 'tests', testId: 'test-1' },
    })

    await waitFor(() => {
      const params = new URLSearchParams(window.location.search)
      expect(params.get('tab')).toBe('daily')
      expect(params.has('testId')).toBe(false)
    })
    expect(mockTeacherTestsTabProps).not.toHaveBeenCalled()
  })

  it.each([401, 403, 404])('retires settled inactive Grades intent denial %s before activation with the real cache', async (status) => {
    const cache = await vi.importActual<typeof import('@/lib/request-cache')>('@/lib/request-cache')
    cache.invalidateCachedJSON('student-grades:classroom-1')
    realGradesOwner.enabled = true
    let now = Date.now()
    const clock = vi.spyOn(Date, 'now').mockImplementation(() => now)
    let resolveActivation!: (value: Response) => void
    const activation = new Promise<Response>((resolve) => { resolveActivation = resolve })
    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockImplementation((url) => {
      if (!String(url).endsWith('/grades')) return Promise.resolve(new Response('{}'))
      return Promise.reject(new Error('Unexpected Grades read'))
    })
    fetchSpy.mockResolvedValueOnce(new Response(JSON.stringify({
      currentPercent: 84,
      items: [{ id: 'a', kind: 'Classwork', title: 'Essay', earned: 8, possible: 10, percent: 80, included: true, href: '/essay' }],
    })))
    const view = renderStudentClient({
      initialTab: 'grades',
      classroom: { ...classroom, feature_visibility: { ...DEFAULT_CLASSROOM_FEATURE_VISIBILITY, student_grades: true } },
    })
    try {
      await screen.findByText('84%')
      fireEvent.click(screen.getByRole('button', { name: 'Go Course Guide' }))
      const locationBeforeIntent = window.location.href
      now += 30_001
      fetchSpy.mockResolvedValueOnce(new Response('Unavailable', { status }))
      const gradesButton = screen.getByRole('button', { name: 'Go Grades' })
      await act(async () => {
        if (status === 403) fireEvent.mouseEnter(gradesButton)
        gradesButton.focus()
      })
      expect(fetchSpy.mock.calls.filter(([url]) => String(url).endsWith('/grades'))).toHaveLength(2)
      expect(window.location.href).toBe(locationBeforeIntent)
      expect(gradesButton).toHaveFocus()
      const region = screen.getByRole('region', { name: 'Grades', hidden: true })
      expect(region.parentElement).toHaveAttribute('aria-hidden', 'true')
      expect(region.parentElement).toHaveAttribute('inert')
      expect(screen.queryByText('84%')).not.toBeInTheDocument()
      expect(screen.queryByText('Essay')).not.toBeInTheDocument()
      fetchSpy.mockReturnValueOnce(activation)
      fireEvent.click(gradesButton)
      expect(new URLSearchParams(window.location.search).get('tab')).toBe('grades')
      expect(region).toHaveAttribute('aria-busy', 'true')
      expect(screen.queryByText('84%')).not.toBeInTheDocument()
      await act(async () => { resolveActivation(new Response('Temporary outage', { status: 503 })) })
      expect(screen.getByText('Grades unavailable')).toBeVisible()
      expect(screen.queryByText('Essay')).not.toBeInTheDocument()
      expect(screen.queryByText(/Showing the last returned grades/)).not.toBeInTheDocument()
      expect(gradesButton).toHaveFocus()
      expect(fetchSpy.mock.calls.filter(([url]) => String(url).endsWith('/grades'))).toHaveLength(3)
    } finally {
      view.unmount()
      fetchSpy.mockRestore()
      clock.mockRestore()
      realGradesOwner.enabled = false
      cache.invalidateCachedJSON('student-grades:classroom-1')
    }
  })

  it.each([
    [401, false], [403, false], [404, false], [403, true],
  ])('preserves Grades intent denial status %s (JSON=%s) without navigating', async (status, jsonBody) => {
    window.history.replaceState({}, '', '/classrooms/classroom-1?tab=today')
    renderStudentClient({
      initialTab: 'today',
      classroom: { ...classroom, feature_visibility: { ...DEFAULT_CLASSROOM_FEATURE_VISIBILITY, student_grades: true } },
    })
    const locationBeforeIntent = window.location.href
    fireEvent.focus(screen.getByRole('button', { name: 'Go Grades' }))
    const prefetch = mockPrefetchJSON.mock.calls.find(([key]) => key === 'student-grades:classroom-1')
    expect(prefetch).toBeDefined()
    expect(prefetch![2]).toBe(30_000)
    expect(window.location.href).toBe(locationBeforeIntent)
    expect(screen.getByTestId('student-today-primary')).toBeInTheDocument()
    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockResolvedValue(new Response(
      jsonBody ? JSON.stringify({ error: 'Grades are unavailable' }) : 'Unavailable',
      { status, headers: { 'Content-Type': jsonBody ? 'application/json' : 'text/plain' } },
    ))
    try {
      await expect(prefetch![1]()).rejects.toMatchObject({
        name: 'ApiError', statusCode: status,
        message: jsonBody ? 'Grades are unavailable' : 'Failed to load grades',
      })
      expect(fetchSpy).toHaveBeenCalledWith('/api/student/classrooms/classroom-1/grades')
      expect(window.location.href).toBe(locationBeforeIntent)
    } finally {
      fetchSpy.mockRestore()
    }
  })

  it('prefetches teacher roster only on intent, preserving the normal cache contract', async () => {
    renderClient({ initialTab: 'announcements' })
    await new Promise((resolve) => setTimeout(resolve, 400))
    expect(mockPrefetchJSON.mock.calls.some(([key]) => String(key).startsWith('teacher-roster:'))).toBe(false)
    fireEvent.mouseEnter(screen.getByRole('button', { name: 'Go Roster' }))
    const prefetch = mockPrefetchJSON.mock.calls.find(([key]) => key === 'teacher-roster:classroom-1')
    expect(prefetch?.[2]).toBe(20_000)
    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockResolvedValue(new Response('{"roster":[]}'))
    try {
      await expect(prefetch![1]()).resolves.toEqual({ roster: [] })
      expect(fetchSpy).toHaveBeenCalledWith('/api/teacher/classrooms/classroom-1/roster')
    } finally { fetchSpy.mockRestore() }
  })

  it.each([{ saveData: true }, { effectiveType: '2g' }, { effectiveType: 'slow-2g' }])('skips roster intent on constrained connections: %o', (connection) => {
    Object.defineProperty(navigator, 'connection', { configurable: true, value: connection })
    try {
      renderClient({ initialTab: 'announcements' })
      fireEvent.mouseEnter(screen.getByRole('button', { name: 'Go Roster' }))
      expect(mockPrefetchJSON.mock.calls.some(([key]) => String(key).startsWith('teacher-roster:'))).toBe(false)
    } finally { delete (navigator as Navigator & { connection?: unknown }).connection }
  })

  it('does not prefetch a teacher roster for a student', () => {
    renderStudentClient({ initialTab: 'today' })
    fireEvent.mouseEnter(screen.getByRole('button', { name: 'Go Roster' }))
    expect(mockPrefetchJSON.mock.calls.some(([key]) => String(key).startsWith('teacher-roster:'))).toBe(false)
  })

  it('does not prefetch a hidden feature even when stale intent is emitted', async () => {
    const classroomWithoutClasswork = {
      ...classroom,
      feature_visibility: {
        ...DEFAULT_CLASSROOM_FEATURE_VISIBILITY,
        classwork: false,
      },
    }
    renderClient({
      classroom: classroomWithoutClasswork,
      initialTab: 'daily',
      initialSearchParams: { tab: 'daily' },
    })

    expect(screen.queryByRole('button', { name: 'Go Classwork' })).not.toBeInTheDocument()
    // A stale intent can still arrive from an already-open mobile drawer during the same tick.
    fireEvent.mouseEnter(screen.getByRole('button', { name: 'Emit Classwork Intent' }))
    await new Promise((resolve) => setTimeout(resolve, 400))

    expect(
      mockPrefetchJSON.mock.calls.some(([key]) => String(key).includes('assignments') || String(key).includes('-surveys:')),
    ).toBe(false)
  })

  it('prefetches student surveys on Classwork intent but not idle', async () => {
    renderStudentClient({ initialTab: 'today' })
    await new Promise((resolve) => setTimeout(resolve, 400))
    expect(mockPrefetchJSON).not.toHaveBeenCalled()

    fireEvent.mouseEnter(screen.getByRole('button', { name: 'Go Classwork' }))
    const prefetch = mockPrefetchJSON.mock.calls.find(([key]) => key === 'student-surveys:classroom-1')
    expect(prefetch?.[2]).toBe(20_000)
    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockResolvedValue(new Response('{"surveys":[]}'))
    try {
      await expect(prefetch![1]()).resolves.toEqual({ surveys: [] })
      expect(fetchSpy).toHaveBeenCalledWith('/api/student/surveys?classroom_id=classroom-1')
    } finally {
      fetchSpy.mockRestore()
    }
  })

  it.each(['student', 'teacher'])('defers full %s assignments on Calendar until Classwork intent', async role => {
    const idle = vi.fn((_callback: () => void) => 1)
    vi.stubGlobal('requestIdleCallback', idle)
    window.history.replaceState({}, '', '/classrooms/classroom-1?tab=calendar')
    const view = (role === 'teacher' ? renderClient : renderStudentClient)({ initialTab: 'calendar' })
    try {
      expect(idle).not.toHaveBeenCalled()
      const fullReads = () => mockPrefetchJSON.mock.calls.filter(([key]) => key === role + '-assignments:classroom-1')
      expect(fullReads()).toHaveLength(0)
      fireEvent.mouseEnter(screen.getByRole('button', { name: 'Go Classwork' }))
      expect(fullReads()).toHaveLength(1)
    } finally {
      view.unmount()
      vi.unstubAllGlobals()
    }
  })

  it('waits for Classwork hover and Announcements focus before fetching on Teacher Daily', async () => {
    const cache = await vi.importActual<typeof import('@/lib/request-cache')>('@/lib/request-cache')
    const assignments = '/api/teacher/assignments?classroom_id=classroom-1'
    const materials = '/api/teacher/classrooms/classroom-1/materials'
    const announcements = '/api/teacher/classrooms/classroom-1/announcements'
    const clearReads = () => {
      for (const resource of ['assignments', 'materials', 'announcements']) {
        cache.invalidateCachedJSON(`teacher-${resource}:classroom-1`)
      }
    }
    clearReads()
    const idle = vi.fn((_callback: () => void) => 1)
    vi.stubGlobal('requestIdleCallback', idle)
    const clock = vi.spyOn(Date, 'now').mockReturnValue(Date.now())
    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockImplementation(async () => Response.json({}))
    const requests = () => fetchSpy.mock.calls.map(([input]) => input)
    mockPrefetchJSON.mockImplementation(cache.prefetchJSON)
    window.history.replaceState({}, '', '/classrooms/classroom-1?tab=daily')
    const view = renderClient({ initialTab: 'daily' })
    try {
      expect(idle).not.toHaveBeenCalled()
      expect(requests()).toEqual([])
      fireEvent.mouseEnter(screen.getByRole('button', { name: 'Go Classwork' }))
      expect(requests()).toEqual([assignments, materials])
      fireEvent.focus(screen.getByRole('button', { name: 'Go Announcements' }))
      expect(requests()).toEqual([assignments, materials, announcements])

      await cache.fetchCachedJSON('teacher-materials:classroom-1', materials, { ttlMs: 20_000 })
      await cache.fetchCachedJSON('teacher-announcements:classroom-1', announcements, { ttlMs: 20_000 })
      expect(requests()).toHaveLength(3)
    } finally {
      view.unmount()
      clearReads()
      fetchSpy.mockRestore()
      clock.mockRestore()
      vi.unstubAllGlobals()
    }
  })

  it('lets the teacher Classwork loader start Survey reads in its summary and count phases', () => {
    renderClient({ initialTab: 'daily' })
    fireEvent.mouseEnter(screen.getByRole('button', { name: 'Go Classwork' }))
    expect(mockPrefetchJSON.mock.calls.some(([key]) => String(key).includes('teacher-surveys'))).toBe(false)
  })

  it.each([401, 403, 404])('preserves teacher Classwork and Announcements prefetch denial status %s', async (status) => {
    renderClient({ initialTab: 'daily' })
    fireEvent.mouseEnter(screen.getByRole('button', { name: 'Go Classwork' }))
    fireEvent.focus(screen.getByRole('button', { name: 'Go Announcements' }))
    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockResolvedValue(new Response('Denied', { status }))
    try {
      for (const resource of ['assignments', 'materials', 'announcements']) {
        const prefetch = mockPrefetchJSON.mock.calls.find(([key]) => key === `teacher-${resource}:classroom-1`)
        expect(prefetch?.[2]).toBe(20_000)
        await expect(prefetch![1]()).rejects.toMatchObject({ name: 'ApiError', statusCode: status })
      }
    } finally { fetchSpy.mockRestore() }
  })

  it.each([{ saveData: true }, { effectiveType: '2g' }, { effectiveType: 'slow-2g' }])('skips survey intent on constrained connections: %o', (connection) => {
    Object.defineProperty(navigator, 'connection', { configurable: true, value: connection })
    try {
      renderStudentClient({ initialTab: 'today' })
      fireEvent.mouseEnter(screen.getByRole('button', { name: 'Go Classwork' }))
      expect(mockPrefetchJSON.mock.calls.some(([key]) => String(key).includes('-surveys:'))).toBe(false)
    } finally {
      delete (navigator as Navigator & { connection?: unknown }).connection
    }
  })

  it.each(['today', 'tests'])('waits for Classwork intent before fetching student Materials from %s', async initialTab => {
    const cache = await vi.importActual<typeof import('@/lib/request-cache')>('@/lib/request-cache')
    const key = 'student-materials:classroom-1'
    const url = '/api/student/classrooms/classroom-1/materials'
    const materials = { materials: [] }
    const idle = vi.fn((_callback: () => void) => 1)
    vi.stubGlobal('requestIdleCallback', idle)
    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockImplementation(async () => Response.json(materials))
    const networkStarts = () => fetchSpy.mock.calls.filter(([input]) => input === url).length
    mockPrefetchJSON.mockImplementation((prefetchKey, fetcher, ttl) => {
      if (prefetchKey === key) cache.prefetchJSON(prefetchKey, fetcher, ttl)
    })
    cache.invalidateCachedJSON(key)
    window.history.replaceState({}, '', `/classrooms/classroom-1?tab=${initialTab}`)
    const view = renderStudentClient({ initialTab })
    try {
      expect(idle).not.toHaveBeenCalled()
      expect(networkStarts()).toBe(0)
      expect(mockPrefetchJSON).not.toHaveBeenCalled()
      fireEvent.mouseEnter(screen.getByRole('button', { name: 'Go Classwork' }))
      expect(mockPrefetchJSON.mock.calls.map(([key]) => key)).toContain('student-assignments:classroom-1')
      expect(networkStarts()).toBe(1)

      // The Classwork and Calendar owners read with this same key, URL, and TTL.
      await expect(cache.fetchCachedJSON(key, url, { ttlMs: 20_000 })).resolves.toEqual(materials)
      expect(networkStarts()).toBe(1)
    } finally {
      view.unmount()
      cache.invalidateCachedJSON(key)
      fetchSpy.mockRestore()
      vi.unstubAllGlobals()
    }
  })

  it('deduplicates repeated survey intent with an active Classwork read', async () => {
    const cache = await vi.importActual<typeof import('@/lib/request-cache')>('@/lib/request-cache')
    const key = 'student-surveys:classroom-1'
    cache.invalidateCachedJSON(key)
    realSurveyCache.enabled = true
    let resolveSurvey!: (response: Response) => void
    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockImplementation((url) => String(url).includes('/api/student/surveys?')
      ? new Promise<Response>(resolve => { resolveSurvey = resolve })
      : Promise.resolve(new Response('{}')))
    const view = renderStudentClient({ initialTab: 'today' })
    try {
      const button = screen.getByRole('button', { name: 'Go Classwork' })
      fireEvent.mouseEnter(button)
      fireEvent.focus(button)
      const activeFetcher = vi.fn(async () => ({ surveys: [{ id: 'unexpected' }] }))
      const activeRead = cache.fetchJSONWithCache(key, activeFetcher, 20_000)
      await act(async () => { resolveSurvey(new Response('{"surveys":[{"id":"survey-1"}]}')) })
      await expect(activeRead).resolves.toEqual({ surveys: [{ id: 'survey-1' }] })
      expect(activeFetcher).not.toHaveBeenCalled()
      expect(fetchSpy.mock.calls.filter(([url]) => String(url).includes('/api/student/surveys?'))).toHaveLength(1)
    } finally {
      view.unmount()
      fetchSpy.mockRestore()
      realSurveyCache.enabled = false
      cache.invalidateCachedJSON(key)
    }
  })

  it('shares only a pending teacher Tests intent and invalidates it before an update', async () => {
    const cache = await vi.importActual<typeof import('@/lib/request-cache')>('@/lib/request-cache')
    let key = ''
    realTestsCache.enabled = true
    let finish!: (response: Response) => void
    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockImplementation((url) => String(url).includes('/api/teacher/tests/summary?')
      ? new Promise<Response>(resolve => { finish = resolve }) : Promise.resolve(new Response('{}')))
    const view = renderClient({ initialTab: 'daily' })
    try {
      const button = screen.getByRole('button', { name: 'Go Tests' })
      fireEvent.mouseEnter(button)
      fireEvent.focus(button)
      key = mockPrefetchJSON.mock.calls.find(([value]) => String(value).startsWith('teacher-tests-summary:classroom-1:'))![0]
      const unexpected = vi.fn(async () => ({ tests: [] }))
      const pending = cache.fetchJSONWithCache(key, unexpected, 0)
      expect(unexpected).not.toHaveBeenCalled()
      expect(fetchSpy.mock.calls.filter(([url]) => String(url).includes('/api/teacher/tests/summary?'))).toHaveLength(1)
      window.dispatchEvent(new CustomEvent('pika:teacherTestsUpdated', { detail: { classroomId: 'classroom-1' } }))
      const fresh = vi.fn(async () => ({ tests: [{ id: 'fresh' }] }))
      const freshRead = cache.fetchJSONWithCache(key, fresh, 0)
      await act(async () => { finish(new Response('{"tests":[{"id":"old"}]}')) })
      await expect(pending).resolves.toEqual({ tests: [{ id: 'old' }] })
      await expect(freshRead).resolves.toEqual({ tests: [{ id: 'fresh' }] })
      expect(fresh).toHaveBeenCalledTimes(1)
      const after = vi.fn(async () => ({ tests: [] }))
      await cache.fetchJSONWithCache(key, after, 0)
      expect(after).toHaveBeenCalledTimes(1)
    } finally {
      view.unmount()
      fetchSpy.mockRestore()
      realTestsCache.enabled = false
      cache.invalidateCachedJSON(key)
    }
  })

  it('does not schedule idle prefetch when navigating to and from teacher Tests', () => {
    const idle = vi.fn(() => 1)
    vi.stubGlobal('requestIdleCallback', idle)
    try {
      window.history.replaceState({}, '', '/classrooms/classroom-1?tab=daily')
      renderClient({ initialTab: 'daily' })
      fireEvent.click(screen.getByRole('button', { name: 'Go Tests' }))
      expect(mockAppShellProps.mock.lastCall?.[0].isTestWorkspace).toBe(true)
      fireEvent.click(screen.getByRole('button', { name: 'Go Daily' }))
      expect(mockAppShellProps.mock.lastCall?.[0].isTestWorkspace).toBe(false)
      expect(idle).not.toHaveBeenCalled()
      expect(mockPrefetchJSON).not.toHaveBeenCalled()
    } finally {
      vi.unstubAllGlobals()
    }
  })

  it('invalidates a pending intent before the mounted Tests listener reloads', async () => {
    const cache = await vi.importActual<typeof import('@/lib/request-cache')>('@/lib/request-cache')
    const key = 'teacher-tests:classroom-1'
    cache.invalidateCachedJSON(key)
    realTestsCache.enabled = true
    realTestsOwner.enabled = true
    let finishOld!: (response: Response) => void
    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockImplementation((url) => {
      if (!String(url).includes('/api/teacher/tests?')) return Promise.resolve(new Response('{}'))
      const count = fetchSpy.mock.calls.filter(([input]) => String(input).includes('/api/teacher/tests?')).length
      return count === 1 ? new Promise<Response>(resolve => { finishOld = resolve })
        : Promise.resolve(new Response('{"tests":[{"id":"fresh","title":"Fresh"}]}'))
    })
    const view = renderClient({ initialTab: 'daily' })
    try {
      const button = screen.getByRole('button', { name: 'Go Tests' })
      fireEvent.mouseEnter(button)
      fireEvent.click(button)
      await waitFor(() => expect(screen.getByTestId('real-tests-owner')).toBeInTheDocument())
      expect(fetchSpy.mock.calls.filter(([url]) => String(url).includes('/api/teacher/tests?'))).toHaveLength(1)
      act(() => window.dispatchEvent(new CustomEvent('pika:teacherTestsUpdated', { detail: { classroomId: 'classroom-1' } })))
      await waitFor(() => expect(screen.getByTestId('real-tests-owner')).toHaveTextContent('Fresh'))
      await act(async () => { finishOld(new Response('{"tests":[{"id":"old","title":"Old"}]}')) })
      expect(screen.getByTestId('real-tests-owner')).toHaveTextContent('Fresh')
      expect(fetchSpy.mock.calls.filter(([url]) => String(url).includes('/api/teacher/tests?'))).toHaveLength(2)
    } finally {
      view.unmount()
      fetchSpy.mockRestore()
      realTestsCache.enabled = false
      realTestsOwner.enabled = false
      cache.invalidateCachedJSON(key)
    }
  })

  it.each([{ saveData: true }, { effectiveType: '2g' }, { effectiveType: 'slow-2g' }])('skips teacher Tests intent on constrained connections: %o', (connection) => {
    Object.defineProperty(navigator, 'connection', { configurable: true, value: connection })
    try {
      renderClient({ initialTab: 'daily' })
      fireEvent.mouseEnter(screen.getByRole('button', { name: 'Go Tests' }))
      expect(mockPrefetchJSON.mock.calls.some(([key]) => key === 'teacher-tests:classroom-1')).toBe(false)
    } finally {
      delete (navigator as Navigator & { connection?: unknown }).connection
    }
  })

  it('does not prefetch Tests for students or an already mounted teacher tab', () => {
    const student = renderStudentClient({ initialTab: 'today' })
    fireEvent.mouseEnter(screen.getByRole('button', { name: 'Go Tests' }))
    expect(mockPrefetchJSON.mock.calls.some(([key]) => key === 'teacher-tests:classroom-1')).toBe(false)
    student.unmount()
    renderClient({ initialTab: 'tests' })
    fireEvent.mouseEnter(screen.getByRole('button', { name: 'Go Tests' }))
    expect(mockPrefetchJSON.mock.calls.some(([key]) => key === 'teacher-tests:classroom-1')).toBe(false)
  })

  it('does not poison the next Tests read when intent fails or settles', async () => {
    const cache = await vi.importActual<typeof import('@/lib/request-cache')>('@/lib/request-cache')
    let key = ''
    realTestsCache.enabled = true
    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockImplementation((url) => Promise.resolve(
      new Response('{}', { status: String(url).includes('/api/teacher/tests/summary?') ? 500 : 200 }),
    ))
    const view = renderClient({ initialTab: 'daily' })
    try {
      fireEvent.mouseEnter(screen.getByRole('button', { name: 'Go Tests' }))
      key = mockPrefetchJSON.mock.calls.find(([value]) => String(value).startsWith('teacher-tests-summary:classroom-1:'))![0]
      await waitFor(() => expect(fetchSpy.mock.calls.filter(([url]) => String(url).includes('/api/teacher/tests/summary?'))).toHaveLength(1))
      // Allow the failed response and its cache cleanup to settle.
      await act(async () => { await new Promise(resolve => setTimeout(resolve, 0)) })
      const fresh = vi.fn(async () => ({ tests: [] }))
      await expect(cache.fetchJSONWithCache(key, fresh, 0)).resolves.toEqual({ tests: [] })
      expect(fresh).toHaveBeenCalledTimes(1)
    } finally {
      view.unmount()
      fetchSpy.mockRestore()
      realTestsCache.enabled = false
      cache.invalidateCachedJSON(key)
    }
  })

  it('reuses a completed Tests intent result for a later list read', async () => {
    const cache = await vi.importActual<typeof import('@/lib/request-cache')>('@/lib/request-cache')
    let key = ''
    realTestsCache.enabled = true
    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockResolvedValue(new Response('{"tests":[]}'))
    const view = renderClient({ initialTab: 'daily' })
    try {
      fireEvent.mouseEnter(screen.getByRole('button', { name: 'Go Tests' }))
      key = mockPrefetchJSON.mock.calls.find(([value]) => String(value).startsWith('teacher-tests-summary:classroom-1:'))![0]
      await act(async () => { await new Promise(resolve => setTimeout(resolve, 0)) })
      const read = vi.fn(async () => ({ tests: [] }))
      await cache.fetchJSONWithCache(key, read, 0)
      expect(fetchSpy.mock.calls.filter(([url]) => String(url).includes('/api/teacher/tests/summary?'))).toHaveLength(1)
      expect(read).not.toHaveBeenCalled()
    } finally {
      view.unmount()
      fetchSpy.mockRestore()
      realTestsCache.enabled = false
      cache.invalidateCachedJSON(key)
    }
  })

  it('retries a failed or expired Tests intent on a later navigation intent', async () => {
    const cache = await vi.importActual<typeof import('@/lib/request-cache')>('@/lib/request-cache')
    realTestsCache.enabled = true
    let now = Date.now()
    const clock = vi.spyOn(Date, 'now').mockImplementation(() => now)
    let requests = 0
    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockImplementation(async (url) => {
      if (String(url).includes('/api/teacher/tests/summary?')) {
        requests++
        return new Response('{"tests":[]}', { status: requests === 1 ? 500 : 200 })
      }
      return new Response('{}')
    })
    const view = renderClient({ initialTab: 'daily' })
    try {
      const button = screen.getByRole('button', { name: 'Go Tests' })
      fireEvent.mouseEnter(button)
      await act(async () => { await new Promise(resolve => setTimeout(resolve, 0)) })
      now += 600
      fireEvent.focus(button)
      await act(async () => { await new Promise(resolve => setTimeout(resolve, 0)) })
      expect(requests).toBe(2)
      now += 5001
      fireEvent.mouseEnter(button)
      await act(async () => { await new Promise(resolve => setTimeout(resolve, 0)) })
      expect(requests).toBe(3)
    } finally {
      view.unmount()
      cache.invalidateCachedJSONMatching('teacher-tests-summary:')
      fetchSpy.mockRestore()
      clock.mockRestore()
      realTestsCache.enabled = false
    }
  })

  it('retires a completed summary when its classroom view unmounts', async () => {
    const cache = await vi.importActual<typeof import('@/lib/request-cache')>('@/lib/request-cache')
    realTestsCache.enabled = true
    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockResolvedValue(new Response('{"tests":[{"title":"Private title"}]}'))
    const view = renderClient({ initialTab: 'daily' })
    try {
      fireEvent.mouseEnter(screen.getByRole('button', { name: 'Go Tests' }))
      const key = mockPrefetchJSON.mock.calls.find(([value]) => String(value).startsWith('teacher-tests-summary:classroom-1:'))![0]
      await act(async () => { await new Promise(resolve => setTimeout(resolve, 0)) })
      expect(cache.peekCachedJSON(key)).toBeDefined()
      view.unmount()
      expect(cache.peekCachedJSON(key)).toBeUndefined()
    } finally {
      view.unmount()
      fetchSpy.mockRestore()
      realTestsCache.enabled = false
      cache.invalidateCachedJSONMatching('teacher-tests-summary:')
    }
  })

  it('does not reuse a prefetched summary after the teacher identity changes', async () => {
    const cache = await vi.importActual<typeof import('@/lib/request-cache')>('@/lib/request-cache')
    realTestsCache.enabled = true
    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockResolvedValue(new Response('{"tests":[{"title":"Private title"}]}'))
    const view = renderClient({ initialTab: 'daily' })
    try {
      fireEvent.mouseEnter(screen.getByRole('button', { name: 'Go Tests' }))
      const oldKey = mockPrefetchJSON.mock.calls.find(([value]) => String(value).startsWith('teacher-tests-summary:classroom-1:'))![0]
      await act(async () => { await new Promise(resolve => setTimeout(resolve, 0)) })
      expect(cache.peekCachedJSON(oldKey)).toBeDefined()
      view.rerender(<MarkdownPreferenceProvider><ClassroomPageClient initialNow={Date.parse('2026-10-05T16:00:00Z')}
        classroom={classroom} user={{ id: 'teacher-2', email: 'other@example.com', role: 'teacher' }}
        teacherClassrooms={[classroom]} initialTab="daily" initialSearchParams={{ tab: 'daily' }} />
      </MarkdownPreferenceProvider>)
      expect(cache.peekCachedJSON(oldKey)).toBeUndefined()
      const props = mockTeacherTestsTabProps.mock.calls
      expect(props).toHaveLength(0)
    } finally {
      view.unmount()
      fetchSpy.mockRestore()
      realTestsCache.enabled = false
      cache.invalidateCachedJSONMatching('teacher-tests-summary:')
    }
  })

  it('falls back from the legacy quizzes tab to the default student tab', async () => {
    window.history.replaceState({}, '', '/classrooms/classroom-1?tab=quizzes&quizId=quiz-1')

    renderStudentClient({
      initialTab: 'quizzes',
      initialSearchParams: { tab: 'quizzes', quizId: 'quiz-1' },
    })

    await waitFor(() => {
      const params = new URLSearchParams(window.location.search)
      expect(params.get('tab')).toBe('today')
      expect(params.has('quizId')).toBe(false)
    })
  })

  it('falls back from a hidden student feature and never mounts its workspace', async () => {
    const classroomWithoutTests = {
      ...classroom,
      feature_visibility: {
        ...DEFAULT_CLASSROOM_FEATURE_VISIBILITY,
        tests: false,
      },
    }
    window.history.replaceState({}, '', '/classrooms/classroom-1?tab=tests&testId=test-1')

    renderStudentClient({
      classroom: classroomWithoutTests,
      initialTab: 'tests',
      initialSearchParams: { tab: 'tests', testId: 'test-1' },
    })

    await waitFor(() => {
      const params = new URLSearchParams(window.location.search)
      expect(params.get('tab')).toBe('today')
      expect(params.has('testId')).toBe(false)
    })
    expect(mockStudentTestsTabProps).not.toHaveBeenCalled()
  })

  it.each(['existing', 'shared'] as const)('passes %s Test mode through the actual inner classroom owner', (testExperienceMode) => {
    window.history.replaceState({}, '', '/classrooms/classroom-1?tab=tests')
    renderClient({ initialTab: 'tests', testExperienceMode })
    expect(mockTeacherTestsTabProps).toHaveBeenLastCalledWith(expect.objectContaining({ testExperienceMode }))
  })

  it('does not pin the tests summary label in the app shell title slot', () => {
    window.history.replaceState({}, '', '/classrooms/classroom-1?tab=tests')

    renderClient({ initialTab: 'tests', initialSearchParams: { tab: 'tests' } })

    expect(screen.getByTestId('app-shell-page-title')).toBeEmptyDOMElement()
  })

  it('does not pin the selected test title in the app shell title slot', () => {
    window.history.replaceState({}, '', '/classrooms/classroom-1?tab=tests&testId=test-1')

    renderClient({
      initialTab: 'tests',
      initialSearchParams: { tab: 'tests', testId: 'test-1' },
    })

    fireEvent.click(screen.getByRole('button', { name: 'Select test workspace' }))

    expect(screen.getByTestId('app-shell-page-title')).toBeEmptyDOMElement()
  })

  it('resets stale tests detail query params when the classroom route changes', async () => {
    const secondClassroom = { ...classroom, id: 'classroom-2', title: 'Chemistry' }
    window.history.replaceState(
      {},
      '',
      '/classrooms/classroom-1?tab=tests&testId=old-test&testMode=grading&testStudentId=old-student',
    )

    const view = renderClient({
      classroom,
      initialTab: 'tests',
      initialSearchParams: {
        tab: 'tests',
        testId: 'old-test',
        testMode: 'grading',
        testStudentId: 'old-student',
      },
    })

    await waitFor(() => {
      expect(mockTeacherTestsTabProps).toHaveBeenLastCalledWith(
        expect.objectContaining({
          classroom,
          selectedTestId: 'old-test',
          selectedTestMode: 'grading',
          selectedTestStudentId: 'old-student',
        }),
      )
    })

    mockTeacherTestsTabProps.mockClear()

    view.rerender(
      <MarkdownPreferenceProvider>
        <ClassroomPageClient initialNow={Date.parse('2026-10-05T16:00:00Z')}
          classroom={secondClassroom}
          user={{ id: 'teacher-1', email: 'teacher@example.com', role: 'teacher' }}
          teacherClassrooms={[secondClassroom]}
          initialTab="tests"
          initialSearchParams={{ tab: 'tests' }}
        />
      </MarkdownPreferenceProvider>,
    )

    expect(
      mockTeacherTestsTabProps.mock.calls.some(([props]) =>
        props.classroom?.id === secondClassroom.id &&
        (props.selectedTestId === 'old-test' ||
          props.selectedTestMode === 'grading' ||
          props.selectedTestStudentId === 'old-student')
      ),
    ).toBe(false)

    await waitFor(() => {
      expect(mockTeacherTestsTabProps).toHaveBeenLastCalledWith(
        expect.objectContaining({
          classroom: secondClassroom,
          selectedTestId: null,
          selectedTestMode: null,
          selectedTestStudentId: null,
        }),
      )
    })
  })

  it('does not open assignment markdown when assignment edit mode activates', async () => {
    renderClient()

    fireEvent.click(screen.getByRole('button', { name: 'Set assignment edit active' }))

    await new Promise((resolve) => setTimeout(resolve, 20))
    expect(screen.queryByText(/Markdown editor:/)).not.toBeInTheDocument()
    expect(mockFetchJSONWithCache).not.toHaveBeenCalled()
  })

  it('clears assignment edit and markdown mode when route navigation leaves assignments', async () => {
    renderClient()

    fireEvent.click(screen.getByRole('button', { name: 'Edit Markdown' }))

    await waitFor(() => {
      expect(screen.getByText('Markdown editor: ## Assignment One')).toBeInTheDocument()
    })

    window.history.pushState({}, '', '/classrooms/classroom-1?tab=resources')
    window.dispatchEvent(new Event('popstate'))

    await waitFor(() => {
      expect(screen.queryByText(/Markdown editor:/)).not.toBeInTheDocument()
    })
    expect(screen.queryByRole('button', { name: 'Set assignment edit active' })).not.toBeInTheDocument()
  })

  it('does not open assignment markdown when the global markdown setting is hidden', async () => {
    window.localStorage.setItem('pika_show_markdown', 'false')
    renderClient()

    await waitFor(() => {
      expect(screen.queryByRole('button', { name: 'Edit Markdown' })).not.toBeInTheDocument()
    })

    fireEvent.click(screen.getByRole('button', { name: 'Set assignment edit active' }))

    await new Promise((resolve) => setTimeout(resolve, 20))
    expect(mockFetchJSONWithCache).not.toHaveBeenCalled()
    expect(screen.queryByText(/Markdown editor:/)).not.toBeInTheDocument()
  })
})
