import React from 'react'
// Missing-check-in label containment and reduced-motion scrolling are verified
// in the "Daily scroll containment" browser cases in e2e/experience-matrix.spec.ts.
import { afterEach, describe, expect, it, vi } from 'vitest'
import { act, cleanup, fireEvent, render as renderUi, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { TeacherAttendanceTab } from '@/app/classrooms/[classroomId]/TeacherAttendanceTab'
import type { TeacherAttendanceView } from '@/lib/teacher-attendance'
import { invalidateCachedJSONMatching } from '@/lib/request-cache'
import type { TeacherAttendancePolicy } from '@/lib/teacher-attendance-policy'
import type { ManualAttendanceView } from '@/lib/manual-attendance'
import { AppMessageProvider, TooltipProvider } from '@/ui'
import type { Classroom, Entry } from '@/types'

function render(ui: React.ReactElement) {
  return renderUi(ui, { wrapper: TooltipProvider })
}

const todayMock = vi.hoisted(() => ({
  today: '2026-05-06',
}))

const appMessageMock = vi.hoisted(() => ({
  showMessage: vi.fn(),
  clearMessage: vi.fn(),
}))

const logSummaryMock = vi.hoisted(() => ({
  available: true,
  deferAvailabilityForDate: null as string | null,
  studentNames: [] as string[],
}))

vi.mock('@/lib/timezone', () => ({
  getTodayInToronto: () => todayMock.today,
}))

const classDaysMock = vi.hoisted(() => ({
  defaultClassDays: [
    {
      id: 'day-1',
      classroom_id: 'classroom-1',
      date: '2026-05-05',
      prompt_text: null,
      is_class_day: true,
    },
    {
      id: 'day-2',
      classroom_id: 'classroom-1',
      date: '2026-05-06',
      prompt_text: null,
      is_class_day: true,
    },
  ],
  classDays: [
    {
      id: 'day-1',
      classroom_id: 'classroom-1',
      date: '2026-05-05',
      prompt_text: null,
      is_class_day: true,
    },
    {
      id: 'day-2',
      classroom_id: 'classroom-1',
      date: '2026-05-06',
      prompt_text: null,
      is_class_day: true,
    },
  ],
  error: null as string | null,
  hasLoadedSnapshot: true,
  isLoading: false,
  refresh: vi.fn(),
}))

vi.mock('@/hooks/useClassDays', () => ({
  useClassDaysContext: () => ({
    classDays: classDaysMock.classDays,
    error: classDaysMock.error,
    hasLoadedSnapshot: classDaysMock.hasLoadedSnapshot,
    isLoading: classDaysMock.isLoading,
    refresh: classDaysMock.refresh,
  }),
}))

vi.mock('@/components/StudentLogHistory', () => ({
  StudentLogHistory: ({ studentId }: { studentId: string }) => (
    <div data-testid="student-log-history">History for {studentId}</div>
  ),
}))

vi.mock('@/app/classrooms/[classroomId]/LogSummary', () => ({
  LogSummary: ({ date, firstNames, onStudentClick, onAvailabilityChange }: {
    firstNames?: Record<string, string>
    date: string
    onStudentClick?: (name: string) => void
    onAvailabilityChange?: (available: boolean) => void
  }) => {
    React.useEffect(() => {
      if (date === logSummaryMock.deferAvailabilityForDate) return
      onAvailabilityChange?.(logSummaryMock.available)
    }, [date, onAvailabilityChange])

    return <div data-testid="class-log-summary" data-first-names={JSON.stringify(firstNames)}>
      Cached class summary
      {logSummaryMock.studentNames.map((name) => (
        <button key={name} type="button" onClick={() => onStudentClick?.(name)}>
          Jump to {name}
        </button>
      ))}
    </div>
  },
}))

vi.mock('@/ui', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/ui')>()
  return {
    ...actual,
    useAppMessage: () => appMessageMock,
    Tooltip: ({ children }: { children: React.ReactNode }) => <>{children}</>,
    RefreshingIndicator: () => <div data-testid="refreshing-indicator" />,
  }
})

const classroom: Classroom = {
  id: 'classroom-1',
  teacher_id: 'teacher-1',
  title: 'Daily Test Classroom',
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

const secondClassroom: Classroom = {
  ...classroom,
  id: 'classroom-2',
  title: 'Second Classroom',
  class_code: 'DEF456',
}

function entry(overrides: Partial<Entry>): Entry {
  return {
    id: 'entry-1',
    student_id: 'student-1',
    classroom_id: 'classroom-1',
    date: '2026-05-05',
    text: 'Today I worked carefully.',
    rich_content: null,
    version: 1,
    minutes_reported: null,
    mood: null,
    created_at: '2026-05-05T12:00:00.000Z',
    updated_at: '2026-05-05T12:00:00.000Z',
    on_time: true,
    ...overrides,
  }
}

const longLogText =
  'Today I worked on my persuasive letter about bike lanes and revised my thesis after getting peer feedback from my table group.'

function mockJson(data: unknown, ok = true) {
  return Promise.resolve({ ok, json: () => Promise.resolve(data) }) as any
}

function deferred<T>() {
  let resolve!: (value: T) => void
  let reject!: (reason?: unknown) => void
  const promise = new Promise<T>((promiseResolve, promiseReject) => {
    resolve = promiseResolve
    reject = promiseReject
  })
  return { promise, resolve, reject }
}

function mockLogsFetch(secondLastName = 'Test') {
  const fetchMock = vi.fn((input: RequestInfo | URL) => {
    const url = String(input)
    if (url.startsWith('/api/teacher/logs?')) {
      return mockJson({
        logs: [
          {
            student_id: 'student-1',
            student_email: 'student1@example.com',
            student_first_name: 'Student1',
            student_last_name: 'Test',
            entry: entry({ text: longLogText }),
            history_preview: [],
          },
          {
            student_id: 'student-2',
            student_email: 'student2@example.com',
            student_first_name: 'Student2',
            student_last_name: secondLastName,
            entry: null,
            history_preview: [],
          },
        ],
      })
    }
    throw new Error(`Unhandled fetch: ${url}`)
  })
  vi.stubGlobal('fetch', fetchMock)
  return fetchMock
}

function combinedAttendanceView(
  overrides: Partial<TeacherAttendanceView> = {},
): TeacherAttendanceView {
  return {
    classroomId: classroom.id,
    classDate: '2026-05-06',
    integration: 'ready',
    session: {
      state: 'open',
      opensAt: '2026-05-05T12:45:00.000Z',
      closesAt: '2026-05-05T14:00:00.000Z',
      sessionStartsAt: '2026-05-05T13:00:00.000Z',
      sessionEndsAt: '2026-05-05T14:00:00.000Z',
      presentThroughAt: '2026-05-05T13:10:00.000Z',
      absentAt: '2026-05-05T14:00:00.000Z',
      revision: 4,
      pendingCommand: false,
      commandFailed: false,
    },
    sync: { state: 'current', confirmedAt: '2026-05-05T13:16:00.000Z' },
    students: [
      {
        studentId: 'student-1',
        firstName: 'Student1',
        lastName: 'Test',
        status: 'present',
        source: 'student_qr',
        checkedInAt: '2026-05-05T13:15:00.000Z',
        revision: 2,
        hasQrCheckIn: true,
        hasManualOverride: false,
        pendingCommand: false,
        commandFailed: false,
      },
      {
        studentId: 'student-2',
        firstName: 'Student2',
        lastName: 'Test',
        status: 'absent',
        source: 'system',
        checkedInAt: null,
        revision: 1,
        hasQrCheckIn: false,
        hasManualOverride: false,
        pendingCommand: false,
        commandFailed: false,
      },
    ],
    ...overrides,
  }
}

function mockCombinedFetch(attendanceView = combinedAttendanceView()) {
  const fetchMock = vi.fn((input: RequestInfo | URL) => {
    const url = String(input)
    if (url.startsWith('/api/teacher/logs?')) {
      return mockJson({
        logs: [
          {
            student_id: 'student-1',
            student_email: 'student1@example.com',
            student_first_name: 'Student1',
            student_last_name: 'Test',
            entry: entry({ text: longLogText }),
            history_preview: [],
          },
          {
            student_id: 'student-2',
            student_email: 'student2@example.com',
            student_first_name: 'Student2',
            student_last_name: 'Test',
            entry: null,
            history_preview: [],
          },
        ],
      })
    }
    if (url.startsWith('/api/teacher/attendance/session?')) {
      return mockJson(attendanceView)
    }
    if (url.startsWith('/api/teacher/attendance/policy?')) {
      return mockJson({ policy: classroomPolicy() })
    }
    if (url.startsWith('/api/teacher/attendance/classroom-qr?')) {
      return mockJson({
        entryPath: `/attendance/classroom/${'a'.repeat(43)}`,
        generation: 1,
        rotatedAt: '2026-05-05T12:00:00.000Z',
      })
    }
    throw new Error(`Unhandled fetch: ${url}`)
  })
  vi.stubGlobal('fetch', fetchMock)
  return fetchMock
}

function classroomPolicy(): TeacherAttendancePolicy {
  return {
    classroomId: classroom.id, timezone: 'America/Toronto',
    sessionStartsLocal: '14:00', sessionEndsLocal: '15:00', sessionEndDayOffset: 0,
    entryOpensMinutesBefore: 10, presentGraceMinutes: 5,
    entryClosesMinutesBeforeEnd: 10, absentMinutesBeforeEnd: 0,
    enabled: true, revision: 1, updatedAt: '2026-05-05T12:00:00Z',
  }
}

function mockCombinedCommandFetch() {
  let attendance = combinedAttendanceView()
  const fetchMock = vi.fn((input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input)
    if (url.startsWith('/api/teacher/logs?')) {
      return mockJson({
        logs: attendance.students.map((student, index) => ({
          student_id: student.studentId,
          student_email: `${student.studentId}@example.com`,
          student_first_name: student.firstName,
          student_last_name: student.lastName,
          entry: index === 0 ? entry({ student_id: student.studentId, text: longLogText }) : null,
          history_preview: [],
        })),
      })
    }
    if (url.startsWith('/api/teacher/attendance/session?')) {
      return mockJson(attendance)
    }
    if (url === '/api/teacher/attendance/marks' && init?.method === 'POST') {
      const body = JSON.parse(String(init.body)) as {
        marks: Array<{ student_id: string; status: 'automatic' | 'present' | 'late' | 'absent' }>
      }
      attendance = {
        ...attendance,
        students: attendance.students.map((student) => {
          const mark = body.marks.find((candidate) => candidate.student_id === student.studentId)
          if (!mark) return student
          return {
            ...student,
            status: mark.status === 'automatic' ? 'present' : mark.status,
            source: mark.status === 'automatic' ? 'student_qr' : 'staff',
            revision: (student.revision ?? 0) + 1,
            hasManualOverride: mark.status !== 'automatic',
          }
        }),
      }
      return mockJson({ outcome: 'applied', appliedCount: body.marks.length })
    }
    if (url === '/api/teacher/attendance/session' && init?.method === 'POST') {
      const body = JSON.parse(String(init.body)) as { command: 'open' | 'close' }
      attendance = {
        ...attendance,
        session: {
          ...attendance.session,
          state: body.command === 'open' ? 'open' : 'closed',
          revision: (attendance.session.revision ?? 0) + 1,
        },
      }
      return mockJson({ outcome: 'applied' })
    }
    if (url.startsWith('/api/teacher/attendance/qr?')) {
      return mockJson({
        entryPath: `/attendance/check-in/${'a'.repeat(80)}`,
        expiresAt: '2099-05-05T14:00:00.000Z',
        revision: 4,
      })
    }
    if (url.startsWith('/api/teacher/attendance/classroom-qr?')) {
      return mockJson({
        entryPath: `/attendance/classroom/${'a'.repeat(43)}`,
        generation: 1,
        rotatedAt: '2026-05-05T12:00:00.000Z',
      })
    }
    throw new Error(`Unhandled fetch: ${url}`)
  })
  vi.stubGlobal('fetch', fetchMock)
  return fetchMock
}

function mockManualAttendanceFetch(startsAt = '09:00', endsAt = '10:00') {
  let view: ManualAttendanceView = {
    classroomId: classroom.id,
    classDate: '2026-05-06',
    settings: {
      sourceMode: 'log' as const,
      sessionStartsLocal: startsAt,
      sessionEndsLocal: endsAt,
      revision: 3,
    },
    overrides: [{ studentId: 'student-2', status: 'late' as const }],
  }
  const fetchMock = vi.fn((input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input)
    if (url.startsWith('/api/teacher/logs?')) {
      return mockJson({
        logs: [
          {
            student_id: 'student-1',
            student_email: 'student1@example.com',
            student_first_name: 'Student1',
            student_last_name: 'Test',
            entry: entry({ student_id: 'student-1', text: longLogText }),
            history_preview: [],
          },
          {
            student_id: 'student-2',
            student_email: 'student2@example.com',
            student_first_name: 'Student2',
            student_last_name: 'Test',
            entry: null,
            history_preview: [],
          },
        ],
      })
    }
    if (url.startsWith('/api/teacher/manual-attendance?')) return mockJson(view)
    if (url === '/api/teacher/manual-attendance' && init?.method === 'POST') {
      const body = JSON.parse(String(init.body)) as {
        student_ids: string[]
        status: 'automatic' | 'present' | 'late' | 'absent'
      }
      const next = new Map(view.overrides.map((override) => [override.studentId, override.status]))
      body.student_ids.forEach((studentId) => {
        if (body.status === 'automatic') next.delete(studentId)
        else next.set(studentId, body.status)
      })
      view = {
        ...view,
        overrides: [...next].map(([studentId, status]) => ({ studentId, status })),
      }
      return mockJson({ savedCount: body.student_ids.length })
    }
    if (url === '/api/teacher/manual-attendance' && init?.method === 'PUT') {
      const body = JSON.parse(String(init.body)) as {
        source_mode: 'log' | 'manual'
        expected_revision: number
        session_starts_local: string | null
        session_ends_local: string | null
      }
      view = {
        ...view,
        settings: {
          sourceMode: body.source_mode,
          sessionStartsLocal: body.session_starts_local,
          sessionEndsLocal: body.session_ends_local,
          revision: body.expected_revision + 1,
        },
      }
      return mockJson({ settings: view.settings })
    }
    throw new Error(`Unhandled fetch: ${url}`)
  })
  vi.stubGlobal('fetch', fetchMock)
  return fetchMock
}

function mockManyLogsFetch(count = 30) {
  const fetchMock = vi.fn((input: RequestInfo | URL) => {
    const url = String(input)
    if (url.startsWith('/api/teacher/logs?')) {
      return mockJson({
        logs: Array.from({ length: count }, (_, index) => {
          const number = String(index + 1).padStart(2, '0')
          const studentId = `student-${number}`
          return {
            student_id: studentId,
            student_email: `${studentId}@example.com`,
            student_first_name: `Student${number}`,
            student_last_name: 'Test',
            entry: index % 2 === 0 ? entry({ id: `entry-${number}`, student_id: studentId }) : null,
            history_preview: [],
          }
        }),
      })
    }
    throw new Error(`Unhandled fetch: ${url}`)
  })
  vi.stubGlobal('fetch', fetchMock)
  return fetchMock
}

// Long-table viewport and gesture containment are covered in the experience matrix browser suite.
describe('TeacherAttendanceTab', () => {
  afterEach(() => {
    cleanup()
    invalidateCachedJSONMatching('teacher-attendance-policy:')
    vi.useRealTimers()
    window.localStorage.clear()
    todayMock.today = '2026-05-06'
    classDaysMock.classDays = [...classDaysMock.defaultClassDays]
    classDaysMock.error = null
    classDaysMock.hasLoadedSnapshot = true
    classDaysMock.isLoading = false
    classDaysMock.refresh.mockReset()
    appMessageMock.showMessage.mockReset()
    appMessageMock.clearMessage.mockReset()
    logSummaryMock.available = true
    logSummaryMock.deferAvailabilityForDate = null
    logSummaryMock.studentNames = []
    vi.unstubAllGlobals()
  })

  it('defaults student gridlines off and toggles them through More actions', async () => {
    mockCombinedFetch()
    const { container } = render(<TooltipProvider><AppMessageProvider>
      <TeacherAttendanceTab classroom={classroom} attendanceEnabled />
    </AppMessageProvider></TooltipProvider>)
    await screen.findByRole('button', { name: 'Select Daily date' })
    const body = container.querySelector('tbody')!
    expect(body).not.toHaveClass('divide-y')
    fireEvent.click(screen.getByRole('button', { name: 'More actions' }))
    const toggle = screen.getByRole('menuitemcheckbox', { name: 'Show gridlines' })
    expect(toggle).toHaveAttribute('aria-checked', 'false')
    fireEvent.click(toggle)
    expect(body).toHaveClass('divide-y')
    fireEvent.click(screen.getByRole('button', { name: 'More actions' }))
    expect(screen.getByRole('menuitemcheckbox', { name: 'Show gridlines' })).toHaveAttribute('aria-checked', 'true')
    fireEvent.click(screen.getByRole('menuitemcheckbox', { name: 'Show gridlines' }))
    expect(body).not.toHaveClass('divide-y')
  })

  it('shows the selected date occurrence hours and falls back to regular hours when unavailable', async () => {
    const fetchMock = mockCombinedFetch()
    const original = fetchMock.getMockImplementation()!
    fetchMock.mockImplementation((input) => {
      const url = String(input)
      if (url.startsWith('/api/teacher/attendance/session?')) {
        const date = new URL(url, 'http://localhost').searchParams.get('date')
        const session = combinedAttendanceView().session
        return mockJson(combinedAttendanceView({ classDate: date!, session: date === '2026-05-07'
          ? { ...session, sessionStartsAt: '2026-05-07T15:00:00Z', sessionEndsAt: '2026-05-07T16:00:00Z' }
          : date === '2026-05-08' ? { ...session, sessionStartsAt: null, sessionEndsAt: null } : session }))
      }
      return original(input)
    })
    render(<TooltipProvider><AppMessageProvider>
      <TeacherAttendanceTab classroom={classroom} attendanceEnabled />
    </AppMessageProvider></TooltipProvider>)
    expect(await screen.findByRole('button', { name: 'Attendance hours, 9:00 AM to 10:00 AM' })).toHaveTextContent('9:00 AM - 10:00 AM')
    fireEvent.click(screen.getByRole('button', { name: 'Next day' }))
    expect(await screen.findByRole('button', { name: 'Attendance hours, 11:00 AM to 12:00 PM' })).toHaveTextContent('11:00 AM - 12:00 PM')
    fireEvent.click(screen.getByRole('button', { name: 'Next day' }))
    expect(await screen.findByRole('button', { name: 'Attendance hours, 2:00 PM to 3:00 PM' })).toHaveTextContent('2:00 PM - 3:00 PM')
    expect(fetchMock.mock.calls.filter(([url]) => String(url).startsWith('/api/teacher/attendance/policy?'))).toHaveLength(1)
  })

  it('matches the Daily action-bar background when saved hours are not confirmed open', async () => {
    mockCombinedFetch(combinedAttendanceView({
      session: {
        ...combinedAttendanceView().session,
        state: 'scheduled',
      },
    }))
    render(<TooltipProvider><AppMessageProvider>
      <TeacherAttendanceTab classroom={classroom} attendanceEnabled />
    </AppMessageProvider></TooltipProvider>)

    const hours = await screen.findByRole('button', { name: 'Attendance hours, 9:00 AM to 10:00 AM' })
    expect(hours).toHaveClass('bg-surface')
    expect(hours).not.toHaveClass('bg-success-bg', 'text-success')
  })

  it('keeps saved hours neutral when an open session is stale', async () => {
    mockCombinedFetch(combinedAttendanceView({
      sync: { state: 'stale', confirmedAt: '2026-05-05T13:16:00.000Z' },
    }))
    render(<TooltipProvider><AppMessageProvider>
      <TeacherAttendanceTab classroom={classroom} attendanceEnabled />
    </AppMessageProvider></TooltipProvider>)

    const hours = await screen.findByRole('button', { name: 'Attendance hours, 9:00 AM to 10:00 AM' })
    expect(hours).toHaveClass('bg-surface')
    expect(hours).not.toHaveClass('bg-success-bg', 'text-success')
  })

  it('shows a policy read failure as unavailable, not as unset hours', async () => {
    const base = combinedAttendanceView()
    const fetchMock = mockCombinedFetch(combinedAttendanceView({ session: { ...base.session, sessionStartsAt: null, sessionEndsAt: null } }))
    const original = fetchMock.getMockImplementation()!
    fetchMock.mockImplementation((input) => String(input).startsWith('/api/teacher/attendance/policy?')
      ? mockJson({ error: 'Unavailable' }, false) : original(input))
    render(<TooltipProvider><AppMessageProvider>
      <TeacherAttendanceTab classroom={classroom} attendanceEnabled />
    </AppMessageProvider></TooltipProvider>)
    expect(await screen.findByRole('button', { name: 'Attendance hours unavailable' })).toBeEnabled()
    expect(screen.getByRole('alert')).toHaveTextContent('Attendance hours could not be loaded')
    expect(screen.queryByRole('button', { name: 'Set attendance hours' })).not.toBeInTheDocument()
  })

  it('preserves the archived read-only occurrence display without calling the active-policy API', async () => {
    const fetchMock = mockCombinedFetch()
    render(<TooltipProvider><AppMessageProvider>
      <TeacherAttendanceTab classroom={{ ...classroom, archived_at: '2026-05-06T12:00:00Z' }} attendanceEnabled />
    </AppMessageProvider></TooltipProvider>)
    expect(await screen.findByText('9:00 AM - 10:00 AM')).toBeVisible()
    expect(fetchMock.mock.calls.some(([url]) => String(url).startsWith('/api/teacher/attendance/policy?'))).toBe(false)
    expect(screen.queryByText(/Attendance hours could not be loaded/)).not.toBeInTheDocument()
  })

  it('shows a full-width table with a truncated day-log column when no student is selected', async () => {
    mockLogsFetch()

    render(<TeacherAttendanceTab classroom={classroom} />)

    const logText = await screen.findByText(longLogText)
    const logHeader = screen.getAllByRole('columnheader', { name: 'Log' }).at(-1)!
    const logSortButton = within(logHeader).getByRole('button', { name: 'Log' })
    const logLabel = within(logSortButton).getByText('Log')

    expect(logHeader).toHaveAttribute('aria-sort', 'none')
    expect(logLabel.nextElementSibling?.tagName).toBe('svg')
    expect(within(logHeader).queryByLabelText(/complete|empty/i)).not.toBeInTheDocument()
    expect(screen.queryByRole('columnheader', { name: 'Status' })).not.toBeInTheDocument()
    expect(screen.getByRole('region', { name: 'Attendance students' })).toHaveAttribute(
      'aria-keyshortcuts',
      'ArrowUp ArrowDown Home End Escape',
    )
    expect(logText).toHaveClass('truncate')
    expect(logText).toHaveAttribute('title', longLogText)
    expect(screen.getByText('Student1 Test').closest('td')).toHaveClass('!pl-2', '!pr-0')
    expect(screen.getByLabelText('Complete')).toBeInTheDocument()
    const missing = screen.getAllByText('No log for this date')
    expect(missing).toHaveLength(2)
    for (const label of missing) {
      expect(label).toHaveClass('sr-only')
      expect(label.closest('td')).not.toHaveTextContent('—')
    }
    expect(screen.getByTestId('class-log-summary')).toBeVisible()
    expect(screen.queryByRole('heading', { name: 'Class Log Summary' })).not.toBeInTheDocument()
    expect(screen.queryByRole('separator', { name: 'Resize class log summary' })).not.toBeInTheDocument()
    expect(screen.queryByRole('separator', { name: 'Resize Daily panes' })).not.toBeInTheDocument()

    const studentResize = screen.getByRole('separator', { name: 'Resize Student column' })
    expect(studentResize).toHaveAttribute('aria-valuemin', '120')
    expect(studentResize).toHaveAttribute('aria-valuemax', '320')
    fireEvent.keyDown(studentResize, { key: 'Home' })
    expect(studentResize).toHaveAttribute('aria-valuenow', '120')
    expect(screen.queryByRole('columnheader', { name: 'ID' })).not.toBeInTheDocument()

    const tableRegion = screen.getByRole('region', { name: 'Attendance students' })
    tableRegion.focus()
    fireEvent.keyDown(tableRegion, { key: 'ArrowDown' })
    const selectedRow = screen.getByRole('row', { name: /Student1 Test/ })
    expect(selectedRow).toHaveAttribute('id', 'attendance-student-row-student-1')
    expect(selectedRow).toHaveAttribute('aria-selected', 'true')
    await waitFor(() => {
      expect(selectedRow).toHaveFocus()
    })
  })

  it('keeps the Daily-only state to its date selector, ID menu, and existing log table', async () => {
    mockLogsFetch()

    render(<TeacherAttendanceTab classroom={classroom} attendanceEnabled={false} />)

    await screen.findAllByRole('columnheader', { name: /^Log/ })
    expect(screen.getByRole('button', { name: 'Select Daily date' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'More actions' })).toBeInTheDocument()
    expect(screen.queryByRole('columnheader', { name: 'Time of scan' })).not.toBeInTheDocument()
    expect(screen.queryByRole('checkbox')).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /Student actions/ })).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Refresh attendance' })).not.toBeInTheDocument()
  })

  it('restores the preferred name field when hiding a sorted ID column', async () => {
    window.localStorage.setItem('teacher-daily:show-id', 'true')
    mockLogsFetch()
    const user = userEvent.setup()
    render(<TooltipProvider><TeacherAttendanceTab classroom={classroom} /></TooltipProvider>)

    expect(await screen.findByRole('columnheader', { name: 'ID' })).toBeInTheDocument()
    expect(window.localStorage.getItem('teacher-daily:show-id')).toBe('true')
    expect(screen.getAllByText('student1')[0].closest('td')).toHaveTextContent('Student1 Test')
    await user.click(screen.getByRole('button', { name: 'More actions' }))
    expect(screen.queryByText('Sort by')).not.toBeInTheDocument()
    expect(screen.queryByRole('menuitemradio', { name: /First name|Last name/ })).not.toBeInTheDocument()
    await user.keyboard('{Escape}')
    await user.click(screen.getByRole('button', { name: 'Last name, Sort by first name' }))
    await user.click(screen.getByRole('button', { name: 'ID' }))
    await user.click(screen.getByRole('button', { name: 'More actions' }))
    await user.click(screen.getByRole('menuitem', { name: 'Hide ID column' }))
    expect(screen.getByRole('columnheader', { name: /^First name/ })).toHaveAttribute('aria-sort', 'ascending')
  })

  it('alternates A–Z fields and remembers the teacher’s choice across classes and temporary sorts', async () => {
    mockLogsFetch('Adams')
    const user = userEvent.setup()
    const daily = (teacherId: string, course = classroom) => (
      <TooltipProvider><TeacherAttendanceTab classroom={course} teacherId={teacherId} /></TooltipProvider>
    )
    const { unmount } = render(daily('teacher-a'))
    const student = await screen.findByRole('button', { name: 'Last name, Sort by first name' })
    expect(screen.getAllByRole('row')[1]).toHaveTextContent('Student2 Adams')
    await user.click(student)
    expect(student).toHaveAccessibleName('First name, Sort by last name')
    expect(student.closest('th')).toHaveAttribute('aria-sort', 'ascending')
    expect(screen.getAllByRole('row')[1]).toHaveTextContent('Student1 Test')
    await user.keyboard('{Enter}')
    expect(student).toHaveAccessibleName('Last name, Sort by first name')
    expect(student.closest('th')).toHaveAttribute('aria-sort', 'ascending')
    expect(screen.getAllByRole('row')[1]).toHaveTextContent('Student2 Adams')
    await user.click(student)
    await user.click(screen.getAllByRole('button', { name: 'Log' })[0])
    expect(student).toHaveAccessibleName('First name, Restore alphabetical order')
    await user.click(student)
    expect(student.closest('th')).toHaveAttribute('aria-sort', 'ascending')
    expect(screen.getAllByRole('row')[1]).toHaveTextContent('Student1 Test')
    await user.click(screen.getAllByRole('button', { name: 'Log' })[0])
    unmount()

    const { rerender } = render(daily('teacher-b', secondClassroom))
    expect(await screen.findByRole('columnheader', { name: /^Last name/ })).toHaveAttribute('aria-sort', 'ascending')
    rerender(daily('teacher-a', secondClassroom))
    expect(await screen.findByRole('columnheader', { name: /^First name/ })).toHaveAttribute('aria-sort', 'ascending')
    expect(screen.getAllByRole('row')[1]).toHaveTextContent('Student1 Test')
  })

  it.each([
    ['first_name', 'First name', 'Student1 Test'],
    ['last_name', 'Last name', 'Student2 Adams'],
    ['log', 'Last name', 'Student2 Adams'],
  ])('ignores a saved reverse direction for %s', async (column, label, firstStudent) => {
    window.localStorage.setItem('teacher-daily:name-sort:teacher-1', JSON.stringify({ column, direction: 'desc' }))
    mockLogsFetch('Adams')
    render(<TooltipProvider><TeacherAttendanceTab classroom={classroom} /></TooltipProvider>)
    const header = await screen.findByRole('columnheader', { name: new RegExp('^' + label) })
    expect(header).toHaveAttribute('aria-sort', 'ascending')
    expect(screen.getAllByRole('row')[1]).toHaveTextContent(firstStudent)
  })

  it('keeps cross-noon hours compact while exposing the full range', async () => {
    mockManualAttendanceFetch('11:30', '12:30')
    render(<TooltipProvider><AppMessageProvider><TeacherAttendanceTab classroom={classroom} manualAttendanceEnabled /></AppMessageProvider></TooltipProvider>)
    const time = await screen.findByRole('button', { name: 'Edit attendance time, manual attendance, 11:30 AM - 12:30 PM' })
    expect(time).toHaveAttribute('title', 'Attendance time, 11:30 AM - 12:30 PM')
    expect(within(time).getByText('11:30 AM - 12:30 PM')).toHaveClass('hidden', 'sm:inline')
    expect(time).toHaveTextContent(/^11:30 AM - 12:30 PM$/)
  })

  it('uses Pika-owned manual attendance and completed logs without QR controls', async () => {
    const fetchMock = mockManualAttendanceFetch()
    const user = userEvent.setup()

    render(
      <TooltipProvider>
        <AppMessageProvider>
          <TeacherAttendanceTab classroom={classroom} manualAttendanceEnabled />
        </AppMessageProvider>
      </TooltipProvider>,
    )

    expect(await screen.findByRole('button', { name: 'Mark Student1 Test present' }))
      .toHaveAttribute('aria-pressed', 'true')
    expect(screen.getByRole('button', { name: 'Mark Student2 Test late' }))
      .toHaveAttribute('aria-pressed', 'true')
    expect(screen.getByRole('button', { name: 'Undo override for Student2 Test' }))
      .toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Mark Student1 Test present' }))
      .toHaveClass('h-11', 'min-h-11', 'w-11', 'min-w-11')
    expect(screen.getByRole('button', { name: 'Undo override for Student2 Test' }))
      .toHaveClass('h-11', 'min-h-11', 'w-11', 'min-w-11')
    expect(screen.queryByRole('button', { name: 'Show attendance QR' })).not.toBeInTheDocument()
    expect(screen.queryByRole('columnheader', { name: 'Time of scan' })).not.toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Edit attendance time, manual attendance, 9:00 - 10:00 AM' }))
      .toHaveTextContent('9:00 - 10:00 AM')

    await user.click(screen.getByRole('button', { name: 'Mark Student2 Test absent' }))
    await waitFor(() => {
      expect(screen.getByRole('button', { name: 'Mark Student2 Test absent' }))
        .toHaveAttribute('aria-pressed', 'true')
    })
    const markCall = fetchMock.mock.calls.find(([input, init]) => (
      String(input) === '/api/teacher/manual-attendance' && init?.method === 'POST'
    ))
    expect(JSON.parse(String(markCall?.[1]?.body))).toEqual({
      classroom_id: classroom.id,
      date: '2026-05-06',
      student_ids: ['student-2'],
      status: 'absent',
    })

    await user.click(screen.getByRole('button', { name: 'More actions' }))
    expect(screen.getByRole('menuitemcheckbox', { name: /Attendance from log/ }))
      .toHaveAttribute('aria-checked', 'true')
    expect(screen.queryByText('Manual marking')).not.toBeInTheDocument()
    expect(screen.getByRole('menuitem', { name: /Edit time/ })).toBeInTheDocument()
    expect(screen.getByRole('menuitem', { name: /Edit attendance/ })).toBeInTheDocument()
  })

  it('disables manual settings during a mark save while keeping row corrections available', async () => {
    const fetchMock = mockManualAttendanceFetch()
    const baseFetch = fetchMock.getMockImplementation()!
    const saving = deferred<Response>()
    fetchMock.mockImplementation((input, init) => {
      if (String(input) === '/api/teacher/manual-attendance' && init?.method === 'POST') return saving.promise
      return baseFetch(input, init)
    })
    const user = userEvent.setup()
    render(<TooltipProvider><AppMessageProvider>
      <TeacherAttendanceTab classroom={classroom} manualAttendanceEnabled />
    </AppMessageProvider></TooltipProvider>)
    await user.click(await screen.findByRole('button', { name: 'Mark Student2 Test absent' }))
    expect(screen.getByRole('button', { name: 'Mark Student1 Test absent' })).toBeEnabled()
    expect(screen.getByRole('button', { name: 'Mark Student2 Test present' })).toBeEnabled()
    expect(screen.getByRole('button', { name: 'Edit attendance time, manual attendance, 9:00 - 10:00 AM' })).toBeDisabled()
    await user.click(screen.getByRole('button', { name: 'More actions' }))
    expect(screen.getByRole('menuitemcheckbox', { name: /Attendance from log/ })).toBeDisabled()
    expect(screen.getByRole('menuitem', { name: /Edit time/ })).toBeDisabled()
    expect(screen.getByRole('menuitem', { name: /Edit attendance/ })).toBeEnabled()
    await act(async () => { saving.resolve(await mockJson({ savedCount: 1 })) })
    await waitFor(() => expect(screen.getByRole('menuitemcheckbox', { name: /Attendance from log/ }))
      .toBeEnabled())
    await user.click(screen.getByRole('menuitemcheckbox', { name: /Attendance from log/ }))
    await waitFor(() => expect(fetchMock.mock.calls.some(([, init]) => init?.method === 'PUT')).toBe(true))
  })

  it('blocks passive attendance times longer than 12 hours', async () => {
    mockManualAttendanceFetch()
    const user = userEvent.setup()

    render(
      <TooltipProvider>
        <AppMessageProvider>
          <TeacherAttendanceTab classroom={classroom} manualAttendanceEnabled />
        </AppMessageProvider>
      </TooltipProvider>,
    )

    await screen.findByRole('button', { name: 'Edit attendance time, manual attendance, 9:00 - 10:00 AM' })
    await user.click(screen.getByRole('button', { name: 'More actions' }))
    await user.click(screen.getByRole('menuitem', { name: /Edit time/ }))

    const starts = screen.getByLabelText('Starts')
    const ends = screen.getByLabelText('Ends')
    await user.clear(starts)
    await user.type(starts, '07:00')
    await user.clear(ends)
    await user.type(ends, '20:00')

    expect(screen.getByText('Maximum is 12 hours.')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Save time' })).toBeDisabled()

    await user.clear(starts)
    await user.type(starts, '08:00')
    expect(screen.queryByText('Maximum is 12 hours.')).not.toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Save time' })).toBeEnabled()
  })

  it('opens the Daily More menu from the keyboard and restores trigger focus on close', async () => {
    mockLogsFetch()
    const user = userEvent.setup()

    render(<TeacherAttendanceTab classroom={classroom} attendanceEnabled={false} />)

    const trigger = await screen.findByRole('button', { name: 'More actions' })
    trigger.focus()
    await user.keyboard('{Enter}')
    expect(screen.getByRole('menuitem', { name: 'Show ID column' })).toHaveFocus()

    await user.keyboard('{Escape}')
    expect(screen.queryByRole('menuitem', { name: 'Show ID column' })).not.toBeInTheDocument()
    await waitFor(() => {
      expect(screen.getByRole('button', { name: 'More actions' })).toHaveFocus()
    })
  })

  it('dismisses the selected log workspace before opening the Daily More menu', async () => {
    mockLogsFetch()
    const user = userEvent.setup()

    render(<TeacherAttendanceTab classroom={classroom} attendanceEnabled={false} />)

    await user.click(await screen.findByRole('cell', { name: /^Student1 Test/ }))
    expect(await screen.findByTestId('student-log-history')).toHaveTextContent('History for student-1')

    const trigger = screen.getByRole('button', { name: 'More actions' })
    await user.click(trigger)
    expect(screen.getByRole('menuitem', { name: 'Show ID column' })).toHaveFocus()
    expect(screen.queryByTestId('student-log-history')).not.toBeInTheDocument()

    await user.keyboard('{Escape}')

    expect(screen.queryByRole('menuitem', { name: 'Show ID column' })).not.toBeInTheDocument()
    expect(screen.getAllByRole('columnheader', { name: /^Log/ }).at(-1)!).toBeInTheDocument()
    await waitFor(() => {
      expect(screen.getByRole('button', { name: 'More actions' })).toHaveFocus()
    })
  })

  it('adds authoritative attendance controls and columns while preserving logs and fully hiding ID', async () => {
    mockCombinedFetch()
    const user = userEvent.setup()

    render(
      <TooltipProvider>
        <AppMessageProvider>
          <TeacherAttendanceTab classroom={classroom} attendanceEnabled />
        </AppMessageProvider>
      </TooltipProvider>,
    )

    const scanHeader = await screen.findByRole('columnheader', { name: 'Time of scan' })
    const logHeader = screen.getAllByRole('columnheader', { name: /^Log/ }).at(-1)!
    const presentHeader = screen.getByRole('columnheader', { name: /present/i })
    const scanSort = within(scanHeader).getByRole('button', { name: 'Time of scan' })
    expect(scanSort).not.toHaveTextContent('Time of scan')
    expect(scanSort.querySelector('svg')).toBeInTheDocument()
    expect(scanHeader.cellIndex).toBe(logHeader.cellIndex + 1)
    expect(presentHeader.cellIndex).toBeLessThan(logHeader.cellIndex)
    await user.hover(scanSort)
    expect(await screen.findByRole('tooltip')).toHaveTextContent('Time of scan')
    await user.unhover(scanSort)
    expect(screen.getByRole('columnheader', { name: /^Last name/ }).closest('thead')).toHaveClass(
      'sticky',
      'top-0',
    )
    expect(screen.getByText(longLogText)).toHaveAttribute('title', longLogText)
    expect(screen.getByRole('button', { name: 'Show attendance QR' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Show attendance QR' })).toBeEnabled()
    expect(screen.queryByRole('button', { name: 'Refresh attendance' })).not.toBeInTheDocument()
    const presentSort = screen.getByRole('button', { name: 'Sort Present first, 1 student' })
    expect(presentSort).toBeInTheDocument()
    expect(presentSort.querySelector('svg')).not.toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Sort Absent first, 1 student' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Mark Student1 Test late' })).toBeEnabled()
    expect(screen.queryByRole('checkbox')).not.toBeInTheDocument()

    await user.click(screen.getByRole('button', { name: 'More actions' }))
    expect(screen.queryByRole('menuitemcheckbox', { name: /Close attendance|Open attendance/ })).not.toBeInTheDocument()
    expect(screen.getByRole('menuitem', { name: /Edit attendance/ })).toBeInTheDocument()
    await user.keyboard('{Escape}')

    await user.click(screen.getByRole('button', { name: 'More actions' }))
    await user.click(screen.getByRole('menuitem', { name: 'Show ID column' }))
    expect(screen.getByRole('columnheader', { name: 'ID' })).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'More actions' }))
    await user.click(screen.getByRole('menuitem', { name: 'Hide ID column' }))

    expect(screen.queryByRole('columnheader', { name: 'ID' })).not.toBeInTheDocument()
    expect(screen.queryByRole('separator', { name: 'Resize ID column' })).not.toBeInTheDocument()
    expect(window.localStorage.getItem('teacher-daily:show-id')).toBe('false')
  })

  it('keeps the attendance header above the adjacent marks', async () => {
    mockCombinedFetch()
    render(<TooltipProvider><AppMessageProvider><TeacherAttendanceTab classroom={classroom} attendanceEnabled /></AppMessageProvider></TooltipProvider>)
    const presentHeader = await screen.findByRole('columnheader', { name: /present/i })
    expect(presentHeader.closest('thead')).toHaveClass('sticky', 'top-0', 'z-sticky-table')
    expect(screen.getByRole('button', { name: 'Mark Student1 Test late' }).closest('td')).not.toHaveClass('sticky')
  })

  it('keeps manual corrections available while QR is not yet open', async () => {
    mockCombinedFetch(combinedAttendanceView({
      session: {
        ...combinedAttendanceView().session,
        state: 'scheduled',
      },
    }))

    render(
      <TooltipProvider>
        <AppMessageProvider>
          <TeacherAttendanceTab classroom={classroom} attendanceEnabled />
        </AppMessageProvider>
      </TooltipProvider>,
    )

    expect(await screen.findByRole('columnheader', { name: 'Time of scan' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Show attendance QR' })).toBeDisabled()
    expect(screen.queryByRole('checkbox')).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /Student actions/ })).not.toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Mark Student1 Test present' })).toBeEnabled()
    expect(screen.getByRole('button', { name: 'Mark Student1 Test late' })).toBeEnabled()
    expect(screen.getByRole('button', { name: 'Mark Student1 Test absent' })).toBeEnabled()
  })

  it.each(['closed', 'cancelled'] as const)(
    'keeps row and class-wide corrections available for a %s attendance session',
    async (state) => {
      mockCombinedFetch(combinedAttendanceView({
        session: {
          ...combinedAttendanceView().session,
          state,
        },
      }))
      const user = userEvent.setup()
      render(
        <TooltipProvider>
          <AppMessageProvider>
            <TeacherAttendanceTab classroom={classroom} attendanceEnabled />
          </AppMessageProvider>
        </TooltipProvider>,
      )

      expect(await screen.findByRole('button', { name: 'Show attendance QR' })).toBeDisabled()
      expect(screen.getByRole('button', { name: 'Mark Student1 Test late' })).toBeEnabled()
      expect(screen.queryByRole('checkbox')).not.toBeInTheDocument()
      await user.click(screen.getByRole('button', { name: 'More actions' }))
      expect(screen.getByRole('menuitem', { name: /Edit attendance/ })).toBeEnabled()
    },
  )

  it('hides and restores the relative date from Daily More actions', async () => {
    mockLogsFetch()
    const user = userEvent.setup()

    const view = render(<TeacherAttendanceTab classroom={classroom} attendanceEnabled={false} />)

    const dateButton = await screen.findByRole('button', { name: 'Select Daily date' })
    expect(dateButton).toHaveTextContent('Wed May 6Today')

    await user.click(screen.getByRole('button', { name: 'More actions' }))
    await user.click(screen.getByRole('menuitem', { name: 'Hide relative date' }))

    expect(dateButton).toHaveTextContent('Wed May 6')
    expect(within(dateButton).queryByText('Today')).not.toBeInTheDocument()
    expect(dateButton.querySelector('[aria-hidden="true"]')).toBeNull()
    expect(dateButton).not.toHaveClass('flex-col')
    expect(window.localStorage.getItem('teacher-daily:show-relative-date')).toBe('false')

    view.unmount()
    render(<TeacherAttendanceTab classroom={classroom} attendanceEnabled={false} />)

    const restoredDateButton = await screen.findByRole('button', { name: 'Select Daily date' })
    await waitFor(() => {
      expect(within(restoredDateButton).queryByText('Today')).not.toBeInTheDocument()
    })
    expect(restoredDateButton.querySelector('[aria-hidden="true"]')).toBeNull()
    expect(restoredDateButton).not.toHaveClass('flex-col')

    await user.click(screen.getByRole('button', { name: 'More actions' }))
    await user.click(screen.getByRole('menuitem', { name: 'Show relative date' }))

    expect(restoredDateButton).toHaveTextContent('Wed May 6Today')
    expect(window.localStorage.getItem('teacher-daily:show-relative-date')).toBe('true')
  })

  it('stacks QR override recovery inside the compact attendance status column', async () => {
    const base = combinedAttendanceView()
    const fetchMock = vi.fn((input: RequestInfo | URL) => {
      const url = String(input)
      if (url.startsWith('/api/teacher/logs?')) {
        return mockJson({
          logs: base.students.map((student) => ({
            student_id: student.studentId,
            student_email: `${student.studentId}@example.com`,
            student_first_name: student.firstName,
            student_last_name: student.lastName,
            entry: null,
            history_preview: [],
          })),
        })
      }
      if (url.startsWith('/api/teacher/attendance/session?')) {
        return mockJson({
          ...base,
          students: base.students.map((student, index) => index === 0 ? {
            ...student,
            status: 'late',
            source: 'staff',
            hasQrCheckIn: true,
            hasManualOverride: true,
          } : student),
        })
      }
      throw new Error(`Unhandled fetch: ${url}`)
    })
    vi.stubGlobal('fetch', fetchMock)

    render(
      <TooltipProvider>
        <AppMessageProvider>
          <TeacherAttendanceTab classroom={classroom} attendanceEnabled />
        </AppMessageProvider>
      </TooltipProvider>,
    )

    const late = await screen.findByRole('button', { name: 'Mark Student1 Test late' })
    const undo = screen.getByRole('button', {
      name: 'Undo override for Student1 Test',
    })
    expect(late).toHaveAttribute('aria-pressed', 'true')
    expect(undo).toBeInTheDocument()
    expect(document.querySelectorAll('colgroup col')).toHaveLength(8)
  })

  it('restores automatic attendance before the undo request completes', async () => {
    const base = combinedAttendanceView()
    const overridden = {
      ...base,
      students: base.students.map((student, index) => index === 0 ? {
        ...student,
        status: 'absent' as const,
        source: 'staff' as const,
        hasManualOverride: true,
      } : student),
    }
    let resolvePost!: (value: Response) => void
    const post = new Promise<Response>((resolve) => { resolvePost = resolve })
    let overrideActive = true
    const fetchMock = vi.fn((input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input)
      if (url.startsWith('/api/teacher/logs?')) {
        return mockJson({
          logs: base.students.map((student) => ({
            student_id: student.studentId,
            student_email: `${student.studentId}@example.com`,
            student_first_name: student.firstName,
            student_last_name: student.lastName,
            entry: null,
            history_preview: [],
          })),
        })
      }
      if (url.startsWith('/api/teacher/attendance/session?')) {
        return mockJson(overrideActive ? overridden : base)
      }
      if (url === '/api/teacher/attendance/marks' && init?.method === 'POST') {
        overrideActive = false
        return post
      }
      throw new Error(`Unhandled fetch: ${url}`)
    })
    vi.stubGlobal('fetch', fetchMock)
    const user = userEvent.setup()

    render(
      <TooltipProvider>
        <AppMessageProvider>
          <TeacherAttendanceTab classroom={classroom} attendanceEnabled />
        </AppMessageProvider>
      </TooltipProvider>,
    )

    const undo = await screen.findByRole('button', { name: 'Undo override for Student1 Test' })
    await user.click(undo)

    expect(screen.queryByRole('button', { name: 'Undo override for Student1 Test' }))
      .not.toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Mark Student1 Test late' }))
      .toHaveAttribute('aria-pressed', 'true')

    await act(async () => {
      resolvePost(new Response(JSON.stringify({ outcome: 'applied', appliedCount: 1 }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      }))
      await Promise.resolve()
      await Promise.resolve()
    })
  })

  it('keeps the entitled Attendance table stable while a date projection is not configured', async () => {
    const user = userEvent.setup()
    const fetchMock = vi.fn((input: RequestInfo | URL) => {
      const url = String(input)
      if (url.startsWith('/api/teacher/logs?')) {
        return mockJson({
          logs: [{
            student_id: 'student-1',
            student_email: 'student1@example.com',
            student_first_name: 'Student1',
            student_last_name: 'Test',
            entry: entry({ text: longLogText }),
            history_preview: [],
          }],
        })
      }
      if (url.startsWith('/api/teacher/attendance/session?')) {
        return mockJson(combinedAttendanceView({
          integration: 'not_configured',
          session: {
            ...combinedAttendanceView().session,
            state: 'not_scheduled',
            opensAt: null,
            closesAt: null,
            sessionStartsAt: null,
            sessionEndsAt: null,
            presentThroughAt: null,
            absentAt: null,
            revision: null,
          },
        }))
      }
      if (url.startsWith('/api/teacher/attendance/policy?')) {
        return mockJson({ policy: null })
      }
      if (url === '/api/teacher/attendance/rooms') return mockJson({ shared_catalog: true, rooms: [{ room_id: 'room-1', label: 'Room 1', can_manage: false, paired: true }], default_room_id: 'room-1', meeting: null })
      if (url.startsWith('/api/teacher/attendance/schedules?')) return mockJson({ schedules: [], selectedId: null })
      throw new Error(`Unhandled fetch: ${url}`)
    })
    vi.stubGlobal('fetch', fetchMock)

    render(
      <TooltipProvider>
        <AppMessageProvider>
          <TeacherAttendanceTab classroom={classroom} attendanceEnabled roomAttendanceAvailable />
        </AppMessageProvider>
      </TooltipProvider>,
    )

    expect(await screen.findByRole('columnheader', { name: 'Time of scan' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: /Sort Present first/ })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: /Sort Late first/ })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: /Sort Absent first/ })).toBeInTheDocument()
    expect(screen.queryByRole('checkbox')).not.toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Show attendance QR' })).toBeDisabled()
    expect(screen.queryByRole('button', { name: /Student actions/ })).not.toBeInTheDocument()
    const timingTrigger = within(screen.getByRole('alert')).getByRole('button', { name: 'Set attendance hours' })
    expect(timingTrigger).toBeEnabled()
    expect(screen.getByRole('alert')).toHaveTextContent(
      'Attendance hours are not configured. Daily logs remain available.',
    )

    await user.click(screen.getByRole('button', { name: 'More actions' }))
    expect(screen.queryByRole('menuitem', { name: 'Attendance rooms' })).not.toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'More actions' }))
    await user.click(timingTrigger)
    expect(await screen.findByRole('heading', { name: 'Attendance hours' })).toBeInTheDocument()
    await user.click(await screen.findByRole('button', { name: /^Location/ }))
    expect(await screen.findByRole('option', { name: 'Room 1' })).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Back' }))
    await user.click(await screen.findByRole('button', { name: 'Set up hours' }))
    expect(screen.getByLabelText('Session starts*')).toHaveValue('09:00')
  })

  it('dismisses the selected log workspace before opening the attendance batch dialog', async () => {
    mockCombinedFetch()
    const user = userEvent.setup()

    render(
      <TooltipProvider>
        <AppMessageProvider>
          <TeacherAttendanceTab classroom={classroom} attendanceEnabled />
        </AppMessageProvider>
      </TooltipProvider>,
    )

    await user.click(await screen.findByRole('cell', { name: /^Student1 Test/ }))
    expect(await screen.findByTestId('student-log-history')).toHaveTextContent('History for student-1')
    const trigger = screen.getByRole('button', { name: 'More actions' })
    await user.click(trigger)
    await user.click(screen.getByRole('menuitem', { name: /Edit attendance/ }))
    expect(screen.getByRole('dialog', { name: 'Edit attendance' })).toBeInTheDocument()
    expect(screen.queryByTestId('student-log-history')).not.toBeInTheDocument()

    await user.keyboard('{Escape}')

    expect(screen.queryByRole('dialog', { name: 'Edit attendance' })).not.toBeInTheDocument()
    expect(screen.getAllByRole('columnheader', { name: /^Log/ }).at(-1)!).toBeInTheDocument()
  })

  it('sends row corrections without offering a session override', async () => {
    const fetchMock = mockCombinedCommandFetch()
    const user = userEvent.setup()

    render(
      <TooltipProvider>
        <AppMessageProvider>
          <TeacherAttendanceTab classroom={classroom} attendanceEnabled />
        </AppMessageProvider>
      </TooltipProvider>,
    )

    await user.click(await screen.findByRole('button', { name: 'Mark Student1 Test late' }))

    await waitFor(() => {
      expect(screen.getByRole('button', { name: 'Mark Student1 Test late' }))
        .toHaveAttribute('aria-pressed', 'true')
    })

    const marksCall = fetchMock.mock.calls.find(([input]) => String(input) === '/api/teacher/attendance/marks')
    expect(marksCall?.[1]).toMatchObject({ method: 'POST' })
    expect(JSON.parse(String(marksCall?.[1]?.body))).toMatchObject({
      classroom_id: classroom.id,
      date: '2026-05-06',
      marks: [{
        student_id: 'student-1',
        status: 'late',
        reason_code: 'staff_correction',
      }],
    })

    await user.click(screen.getByRole('button', { name: 'More actions' }))
    expect(screen.queryByRole('menuitemcheckbox', { name: /Close attendance|Open attendance/ })).not.toBeInTheDocument()
    expect(fetchMock.mock.calls.some(([input, init]) => String(input) === '/api/teacher/attendance/session' && init?.method === 'POST')).toBe(false)
  })

  it('reconciles a committed mark in the background while keeping controls responsive', async () => {
    let attendanceReadCount = 0
    const initialAttendance = combinedAttendanceView()
    const confirmedAttendance = combinedAttendanceView({
      students: initialAttendance.students.map((student) => student.studentId === 'student-1'
        ? {
            ...student,
            status: 'late',
            source: 'staff',
            revision: (student.revision ?? 0) + 1,
            hasManualOverride: true,
          }
        : student),
    })
    const fetchMock = vi.fn((input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input)
      if (url.startsWith('/api/teacher/logs?')) {
        return mockJson({
          logs: initialAttendance.students.map((student, index) => ({
            student_id: student.studentId,
            student_email: `${student.studentId}@example.com`,
            student_first_name: student.firstName,
            student_last_name: student.lastName,
            entry: index === 0 ? entry({ student_id: student.studentId, text: longLogText }) : null,
            history_preview: [],
          })),
        })
      }
      if (url.startsWith('/api/teacher/attendance/session?')) {
        attendanceReadCount += 1
        return mockJson(attendanceReadCount >= 4 ? confirmedAttendance : initialAttendance)
      }
      if (url === '/api/teacher/attendance/marks' && init?.method === 'POST') {
        return mockJson({ outcome: 'applied', appliedCount: 1 })
      }
      throw new Error(`Unhandled fetch: ${url}`)
    })
    vi.stubGlobal('fetch', fetchMock)

    render(
      <TooltipProvider>
        <AppMessageProvider>
          <TeacherAttendanceTab classroom={classroom} attendanceEnabled />
        </AppMessageProvider>
      </TooltipProvider>,
    )

    const initialLateButton = await screen.findByRole('button', { name: 'Mark Student1 Test late' })
    vi.useFakeTimers()

    await act(async () => {
      fireEvent.click(initialLateButton)
      await Promise.resolve()
      await Promise.resolve()
    })
    expect(screen.getByRole('button', { name: 'Mark Student1 Test late' }))
      .toHaveAttribute('aria-pressed', 'true')
    expect(screen.getByRole('button', { name: 'Undo override for Student1 Test' }))
      .toBeInTheDocument()
    await act(async () => {
      await vi.advanceTimersByTimeAsync(5_250)
    })

    const waitingLateButton = screen.getByRole('button', { name: 'Mark Student1 Test late' })
    expect(attendanceReadCount).toBe(3)
    expect(waitingLateButton).toBeEnabled()
    expect(waitingLateButton).toHaveAttribute('aria-pressed', 'true')
    expect(appMessageMock.showMessage).toHaveBeenCalledWith({
      text: '1 student marked late',
      tone: 'info',
    })

    await act(async () => {
      await vi.advanceTimersByTimeAsync(3_000)
    })

    const confirmedLateButton = screen.getByRole('button', { name: 'Mark Student1 Test late' })
    expect(attendanceReadCount).toBe(4)
    expect(confirmedLateButton).toBeEnabled()
    expect(confirmedLateButton).toHaveAttribute('aria-pressed', 'true')
    expect(appMessageMock.showMessage).toHaveBeenCalledWith({
      text: '1 student marked late',
      tone: 'info',
    })
  })

  it('keeps QR disabled and offers no session override while a command is pending', async () => {
    const base = combinedAttendanceView()
    const pendingView = combinedAttendanceView({
      session: { ...base.session, pendingCommand: true },
      sync: { ...base.sync, state: 'pending' },
    })
    const fetchMock = vi.fn((input: RequestInfo | URL) => {
      const url = String(input)
      if (url.startsWith('/api/teacher/logs?')) {
        return mockJson({
          logs: base.students.map((student) => ({
            student_id: student.studentId,
            student_email: `${student.studentId}@example.com`,
            student_first_name: student.firstName,
            student_last_name: student.lastName,
            entry: null,
            history_preview: [],
          })),
        })
      }
      if (url.startsWith('/api/teacher/attendance/session?')) return mockJson(pendingView)
      throw new Error(`Unhandled fetch: ${url}`)
    })
    vi.stubGlobal('fetch', fetchMock)

    render(
      <TooltipProvider>
        <AppMessageProvider>
          <TeacherAttendanceTab classroom={classroom} attendanceEnabled />
        </AppMessageProvider>
      </TooltipProvider>,
    )

    fireEvent.click(await screen.findByRole('button', { name: 'More actions' }))
    expect(screen.queryByRole('menuitemcheckbox', { name: /Close attendance|Open attendance/ })).not.toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Show attendance QR' })).toBeDisabled()
    expect(fetchMock.mock.calls.filter(([, init]) => init?.method === 'POST')).toHaveLength(0)
  })

  it('loads the Pika-owned QR presentation from the combined Daily action bar', async () => {
    mockCombinedCommandFetch()
    const user = userEvent.setup()

    render(
      <TooltipProvider>
        <AppMessageProvider>
          <TeacherAttendanceTab classroom={classroom} attendanceEnabled />
        </AppMessageProvider>
      </TooltipProvider>,
    )

    await user.click(await screen.findByRole('button', { name: 'Show attendance QR' }))

    const dialog = await screen.findByRole('dialog', { name: 'Check in for attendance' })
    const qr = within(dialog).getByLabelText('Student attendance check-in QR code')
    expect(qr).toBeInTheDocument()
    expect(qr).toHaveClass('aspect-square', 'w-[min(80vw,70vh)]', 'shrink-0', 'max-w-full')
    expect(within(dialog).getByText('Scan to check in through Pika')).toBeInTheDocument()
    expect(within(dialog).getByRole('button', { name: 'Copy link' })).toBeInTheDocument()
    expect(within(dialog).getAllByRole('button', { name: 'Close' })[0]).toHaveFocus()

    await user.keyboard('{Escape}')
    expect(screen.queryByRole('dialog', { name: 'Check in for attendance' })).not.toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Show attendance QR' })).toHaveFocus()
  })

  it.each([false, true])('uses the unified classroom poster when rollout availability is %s', async (available) => {
    mockCombinedCommandFetch()
    const user = userEvent.setup()
    render(<TooltipProvider><AppMessageProvider>
      <TeacherAttendanceTab classroom={classroom} attendanceEnabled classroomQrAvailable={available} />
    </AppMessageProvider></TooltipProvider>)
    await screen.findByRole('columnheader', { name: 'Time of scan' })
    const qrButton = screen.getByRole('button', { name: available ? 'Check in for attendance' : 'Show attendance QR' })
    expect(qrButton).toBeInTheDocument()
    if (available) {
      await user.click(qrButton)
      const dialog = await screen.findByRole('dialog', { name: 'Check in for attendance' })
      await user.click(within(dialog).getByRole('button', { name: 'Poster settings' }))
      const settingsMenu = screen.getByRole('menu', { name: 'Poster settings' })
      expect(within(settingsMenu).getByRole('menuitem', { name: 'Print poster' })).toBeVisible()
      expect(within(settingsMenu).getByRole('menuitem', { name: 'Download SVG' })).toBeVisible()
      expect(within(settingsMenu).getByRole('menuitem', { name: 'Rotate QR' })).toBeVisible()
      await user.keyboard('{Escape}')
      await user.click(within(dialog).getByRole('button', { name: 'Close' }))
    }
    await user.click(screen.getByRole('button', { name: 'More actions' }))
    expect(screen.queryByRole('menuitem', { name: 'Check in for attendance poster' })).not.toBeInTheDocument()
    await user.keyboard('{Escape}')
    expect(screen.getByRole('button', { name: 'More actions' })).toHaveFocus()
  })

  it.each(['scheduled', 'closed'] as const)(
    'keeps the unified classroom poster available while attendance is %s',
    async (state) => {
      mockCombinedFetch(combinedAttendanceView({
        session: { ...combinedAttendanceView().session, state },
      }))
      const user = userEvent.setup()
      render(<TooltipProvider><AppMessageProvider>
        <TeacherAttendanceTab classroom={classroom} attendanceEnabled classroomQrAvailable />
      </AppMessageProvider></TooltipProvider>)

      const qrButton = await screen.findByRole('button', { name: 'Check in for attendance' })
      expect(qrButton).toBeEnabled()
      await user.click(qrButton)
      const dialog = await screen.findByRole('dialog', { name: 'Check in for attendance' })
      expect(await within(dialog).findByLabelText(`${classroom.title} check in for attendance QR code`)).toBeVisible()
    },
  )

  it('keeps class-wide Attendance actions in the More actions batch dialog', async () => {
    const fetchMock = mockCombinedCommandFetch()
    const user = userEvent.setup()

    render(
      <TooltipProvider>
        <AppMessageProvider>
          <TeacherAttendanceTab classroom={classroom} attendanceEnabled />
        </AppMessageProvider>
      </TooltipProvider>,
    )

    await screen.findByRole('columnheader', { name: 'Time of scan' })
    expect(screen.queryByRole('checkbox')).not.toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'More actions' }))
    await user.click(screen.getByRole('menuitem', { name: /Edit attendance/ }))
    await user.click(screen.getByRole('button', { name: 'Mark all absent' }))

    await waitFor(() => expect(
      fetchMock.mock.calls.some(([input]) => String(input) === '/api/teacher/attendance/marks'),
    ).toBe(true))
    const marksCall = fetchMock.mock.calls.find(([input]) => String(input) === '/api/teacher/attendance/marks')
    expect(JSON.parse(String(marksCall?.[1]?.body)).marks).toEqual([
      {
        student_id: 'student-1',
        status: 'absent',
        reason_code: 'staff_correction',
      },
      {
        student_id: 'student-2',
        status: 'absent',
        reason_code: 'staff_correction',
      },
    ])
  })

  it('limits class-wide batch marks to students rendered by Daily logs', async () => {
    let attendance = combinedAttendanceView()
    const fetchMock = vi.fn((input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input)
      if (url.startsWith('/api/teacher/logs?')) {
        const visibleStudent = attendance.students[0]
        return mockJson({
          logs: [{
            student_id: visibleStudent.studentId,
            student_email: `${visibleStudent.studentId}@example.com`,
            student_first_name: visibleStudent.firstName,
            student_last_name: visibleStudent.lastName,
            entry: null,
            history_preview: [],
          }],
        })
      }
      if (url.startsWith('/api/teacher/attendance/session?')) return mockJson(attendance)
      if (url === '/api/teacher/attendance/marks' && init?.method === 'POST') {
        const body = JSON.parse(String(init.body)) as {
          marks: Array<{ student_id: string; status: 'present' | 'late' | 'absent' | 'automatic' }>
        }
        attendance = {
          ...attendance,
          students: attendance.students.map((student) => {
            const mark = body.marks.find((candidate) => candidate.student_id === student.studentId)
            return mark ? {
              ...student,
              status: mark.status === 'automatic' ? 'present' : mark.status,
              revision: (student.revision ?? 0) + 1,
            } : student
          }),
        }
        return mockJson({ outcome: 'applied', appliedCount: body.marks.length })
      }
      throw new Error(`Unhandled fetch: ${url}`)
    })
    vi.stubGlobal('fetch', fetchMock)
    const user = userEvent.setup()

    render(
      <TooltipProvider>
        <AppMessageProvider>
          <TeacherAttendanceTab classroom={classroom} attendanceEnabled />
        </AppMessageProvider>
      </TooltipProvider>,
    )

    await screen.findByRole('button', { name: 'Mark Student1 Test present' })
    expect(screen.queryByRole('button', { name: 'Mark Student2 Test present' })).not.toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'More actions' }))
    await user.click(screen.getByRole('menuitem', { name: /Edit attendance/ }))
    await user.click(screen.getByRole('button', { name: 'Mark all absent' }))

    await waitFor(() => {
      expect(fetchMock.mock.calls.some(([input]) => String(input) === '/api/teacher/attendance/marks')).toBe(true)
    })
    const marksCall = fetchMock.mock.calls.find(([input]) => String(input) === '/api/teacher/attendance/marks')
    expect(JSON.parse(String(marksCall?.[1]?.body)).marks).toEqual([{
      student_id: 'student-1',
      status: 'absent',
      reason_code: 'staff_correction',
    }])
  })

  it('sorts the Log column by completed and empty status', async () => {
    const user = userEvent.setup()
    const fetchMock = vi.fn((input: RequestInfo | URL) => {
      const url = String(input)
      if (url.startsWith('/api/teacher/logs?')) {
        return mockJson({
          logs: [
            {
              student_id: 'student-incomplete',
              student_email: 'incomplete@example.com',
              student_first_name: 'Alex',
              student_last_name: 'Alpha',
              entry: null,
              history_preview: [],
            },
            {
              student_id: 'student-complete',
              student_email: 'complete@example.com',
              student_first_name: 'Zoe',
              student_last_name: 'Zulu',
              entry: entry({ id: 'entry-complete', student_id: 'student-complete' }),
              history_preview: [],
            },
          ],
        })
      }
      throw new Error(`Unhandled fetch: ${url}`)
    })
    vi.stubGlobal('fetch', fetchMock)

    render(<TeacherAttendanceTab classroom={classroom} />)

    const logSortButton = (await screen.findAllByRole('button', { name: 'Log' })).at(-1)!

    logSortButton.focus()
    expect(logSortButton).toHaveFocus()
    await user.keyboard('{Enter}')
    expect(screen.getAllByRole('columnheader', { name: 'Log' }).at(-1)!).toHaveAttribute(
      'aria-sort',
      'ascending',
    )
    expect(screen.getAllByRole('row')[1]).toHaveTextContent('Zulu')

    await user.keyboard(' ')
    expect(screen.getAllByRole('columnheader', { name: 'Log' }).at(-1)!).toHaveAttribute(
      'aria-sort',
      'descending',
    )
    expect(screen.getAllByRole('row')[1]).toHaveTextContent('Alpha')
  })

  it('resizes Daily identity columns by pointer and clamps them to their minimum width', async () => {
    mockLogsFetch()

    render(<TeacherAttendanceTab classroom={classroom} />)

    const firstColumnResize = await screen.findByRole('separator', {
      name: 'Resize Student column',
    })

    const pointerDown = new Event('pointerdown', { bubbles: true })
    Object.defineProperty(pointerDown, 'clientX', { value: 100 })
    fireEvent(firstColumnResize, pointerDown)
    const pointerMove = new Event('pointermove', { bubbles: true })
    Object.defineProperty(pointerMove, 'clientX', { value: 40 })
    window.dispatchEvent(pointerMove)
    window.dispatchEvent(new Event('pointerup', { bubbles: true }))

    await waitFor(() => {
      expect(firstColumnResize).toHaveAttribute('aria-valuenow', '148')
    })
    expect(document.body.style.cursor).toBe('')
  })

  it('shows a retryable error instead of prior-date or empty-roster data after a failed read', async () => {
    classDaysMock.classDays = [
      ...classDaysMock.defaultClassDays,
      {
        id: 'day-2',
        classroom_id: 'classroom-1',
        date: '2026-05-06',
        prompt_text: null,
        is_class_day: true,
      },
    ]
    const consoleError = vi.spyOn(console, 'error').mockImplementation(() => undefined)
    const retryRequest = deferred<any>()
    const fetchMock = vi.fn()
      .mockResolvedValueOnce(await mockJson({
        logs: [{
          student_id: 'student-1',
          student_email: 'student1@example.com',
          student_first_name: 'Student1',
          student_last_name: 'Test',
          entry: entry({ text: longLogText }),
          history_preview: [],
        }],
      }))
      .mockResolvedValueOnce(await mockJson({ error: 'Attendance unavailable' }, false))
      .mockImplementationOnce(() => retryRequest.promise)
    vi.stubGlobal('fetch', fetchMock)

    render(<TeacherAttendanceTab classroom={classroom} />)

    expect(await screen.findByText(longLogText)).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Previous day' }))

    await waitFor(() => {
      expect(screen.queryByText(longLogText)).not.toBeInTheDocument()
    })
    expect(screen.queryByText('Student1')).not.toBeInTheDocument()
    expect(screen.getByRole('alert')).toHaveTextContent('Attendance unavailable')
    expect(screen.queryByText('No students enrolled')).not.toBeInTheDocument()

    fireEvent.click(screen.getByRole('button', { name: 'Try again' }))

    await waitFor(() => {
      expect(fetchMock).toHaveBeenCalledTimes(3)
    })
    expect(screen.queryByText('No students enrolled')).not.toBeInTheDocument()

    await act(async () => {
      retryRequest.resolve(await mockJson({ logs: [] }))
    })

    expect(await screen.findByText('No students enrolled')).toBeInTheDocument()
    expect(screen.queryByRole('alert')).not.toBeInTheDocument()
    consoleError.mockRestore()
  })

  it('shows a retryable schedule error instead of treating failed class days as a non-class day', async () => {
    classDaysMock.classDays = []
    classDaysMock.error = 'The class schedule could not be loaded.'
    classDaysMock.hasLoadedSnapshot = false
    const fetchMock = vi.fn()
    vi.stubGlobal('fetch', fetchMock)

    render(<TeacherAttendanceTab classroom={classroom} />)

    expect(await screen.findByRole('alert')).toHaveTextContent('Class schedule unavailable')
    expect(screen.queryByText('Not a class day')).not.toBeInTheDocument()
    expect(fetchMock).not.toHaveBeenCalled()

    fireEvent.click(screen.getByRole('button', { name: 'Try again' }))
    expect(classDaysMock.refresh).toHaveBeenCalledOnce()
  })

  it('keeps the attendance table visible when a schedule refresh fails', async () => {
    const fetchMock = mockLogsFetch()
    const view = render(<TeacherAttendanceTab classroom={classroom} />)

    expect(await screen.findByText(longLogText)).toBeInTheDocument()

    classDaysMock.error = 'The class schedule could not be loaded.'
    classDaysMock.hasLoadedSnapshot = true
    view.rerender(<TeacherAttendanceTab classroom={classroom} />)

    expect(await screen.findByRole('alert')).toHaveTextContent(
      'The latest class schedule could not be loaded.'
    )
    expect(screen.getByText(longLogText)).toBeInTheDocument()
    expect(screen.queryByText('Class schedule unavailable')).not.toBeInTheDocument()
    expect(fetchMock).toHaveBeenCalledTimes(1)
  })

  it('defaults a fresh Daily view to Toronto today and preserves deliberate previous-date navigation', async () => {
    mockLogsFetch()
    const onDateChange = vi.fn()
    const view = render(
      <TeacherAttendanceTab classroom={classroom} onDateChange={onDateChange} />,
    )

    const dateButton = await screen.findByRole('button', { name: 'Select Daily date' })
    await waitFor(() => {
      expect(dateButton).toHaveTextContent('Wed May 6Today')
      expect(onDateChange).toHaveBeenLastCalledWith('2026-05-06')
    })

    fireEvent.click(screen.getByRole('button', { name: 'Previous day' }))

    await waitFor(() => {
      expect(dateButton).toHaveTextContent('Tue May 5Yesterday')
      expect(onDateChange).toHaveBeenLastCalledWith('2026-05-05')
    })

    view.rerender(
      <TeacherAttendanceTab classroom={classroom} onDateChange={onDateChange} />,
    )
    todayMock.today = '2026-05-07'
    fireEvent.focus(window)

    await waitFor(() => {
      expect(dateButton).toHaveTextContent('Tue May 52 days ago')
      expect(onDateChange).toHaveBeenLastCalledWith('2026-05-05')
    })

    view.unmount()
    render(<TeacherAttendanceTab classroom={classroom} onDateChange={onDateChange} />)

    await waitFor(() => {
      expect(screen.getByRole('button', { name: 'Select Daily date' })).toHaveTextContent(
        'Thu May 7Today',
      )
      expect(onDateChange).toHaveBeenLastCalledWith('2026-05-07')
    })
  })

  it('moves between days from the attendance-style date selector', async () => {
    const fetchMock = mockLogsFetch()
    const onDateChange = vi.fn()

    render(<TeacherAttendanceTab classroom={classroom} onDateChange={onDateChange} />)

    await screen.findAllByRole('columnheader', { name: /^Log/ })

    const contextBar = screen.getByRole('region', { name: 'Daily controls' })
    const scrollPane = screen.getByTestId('daily-student-scroll-pane')
    const workspaceFrame = scrollPane.closest('.rounded-none')
    expect(contextBar).toHaveClass('grid', 'relative', 'z-floating')
    expect(scrollPane).toHaveClass('rounded-lg')
    expect(workspaceFrame).toHaveClass('rounded-none', 'border-0', 'bg-page')
    expect(screen.getAllByRole('columnheader', { name: /^Log/ }).at(-1)!.closest('thead')).toHaveClass('bg-surface-3')
    const previousButton = screen.getByRole('button', { name: 'Previous day' })
    const nextButton = screen.getByRole('button', { name: 'Next day' })
    expect(screen.getByRole('button', { name: 'Select Daily date' })).toHaveTextContent('Wed May 6Today')

    fireEvent.click(previousButton)

    await waitFor(() => {
      expect(onDateChange).toHaveBeenLastCalledWith('2026-05-05')
    })
    expect(screen.getByRole('button', { name: 'Select Daily date' })).toHaveTextContent('Tue May 5Yesterday')

    fireEvent.click(nextButton)

    await waitFor(() => {
      expect(onDateChange).toHaveBeenLastCalledWith('2026-05-06')
    })
    expect(screen.getByRole('button', { name: 'Select Daily date' })).toHaveTextContent('Wed May 6Today')
    await waitFor(() => {
      expect(fetchMock).toHaveBeenCalledTimes(3)
    })
  })

  it('omits the relative date label for forward Daily dates', async () => {
    classDaysMock.classDays = [
      ...classDaysMock.defaultClassDays,
      {
        id: 'day-2',
        classroom_id: 'classroom-1',
        date: '2026-05-06',
        prompt_text: null,
        is_class_day: true,
      },
    ]
    mockLogsFetch()

    render(<TeacherAttendanceTab classroom={classroom} />)

    await screen.findAllByRole('columnheader', { name: /^Log/ })
    fireEvent.click(screen.getByRole('button', { name: 'Next day' }))

    const contextBar = screen.getByRole('region', { name: 'Daily controls' })
    await waitFor(() => {
      expect(screen.getByRole('button', { name: 'Select Daily date' })).toHaveTextContent('Thu May 7')
    })
    const dateButton = screen.getByRole('button', { name: 'Select Daily date' })
    expect(within(dateButton).queryByText('Today')).not.toBeInTheDocument()
    expect(within(dateButton).queryByText(/ago$/)).not.toBeInTheDocument()
  })

  it('shows previous and next arrows around the Daily date picker', async () => {
    mockLogsFetch()

    render(<TeacherAttendanceTab classroom={classroom} />)

    await screen.findAllByRole('columnheader', { name: /^Log/ })

    expect(screen.getByRole('button', { name: 'Select Daily date' })).toHaveTextContent('Wed May 6')
    expect(screen.getByRole('button', { name: 'Previous day' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Next day' })).toBeInTheDocument()
  })

  it('hides the class log summary card when no generated summary is available', async () => {
    logSummaryMock.available = false
    mockLogsFetch()

    const { container } = render(<TeacherAttendanceTab classroom={classroom} />)

    expect((await screen.findAllByRole('columnheader', { name: /^Log/ })).at(-1)).toBeInTheDocument()
    expect(screen.queryByRole('region', { name: 'Class Log Summary' })).not.toBeInTheDocument()
    expect(container.querySelector('section[aria-label="Class Log Summary"]'))
      .toHaveAttribute('hidden')
    expect(container.querySelector('section[aria-label="Class Log Summary"]'))
      .toHaveClass('!hidden')
    expect(screen.getByTestId('class-log-summary')).not.toBeVisible()
  })

  it('keeps a previously ready summary hidden until its date is confirmed again', async () => {
    mockLogsFetch()

    const { container } = render(<TeacherAttendanceTab classroom={classroom} />)

    expect(await screen.findByRole('region', { name: 'Class Log Summary' })).toBeVisible()

    logSummaryMock.available = false
    fireEvent.click(screen.getByRole('button', { name: 'Previous day' }))
    await waitFor(() => {
      expect(screen.queryByRole('region', { name: 'Class Log Summary' })).not.toBeInTheDocument()
    })

    logSummaryMock.deferAvailabilityForDate = '2026-05-06'
    fireEvent.click(screen.getByRole('button', { name: 'Next day' }))

    await waitFor(() => {
      expect(screen.getByRole('button', { name: 'Select Daily date' })).toHaveTextContent('Wed May 6')
    })
    expect(container.querySelector('section[aria-label="Class Log Summary"]'))
      .toHaveAttribute('hidden')
    expect(screen.queryByRole('region', { name: 'Class Log Summary' })).not.toBeInTheDocument()
  })

  it('keeps day navigation deterministic after the Toronto date rolls over', async () => {
    classDaysMock.classDays = [
      ...classDaysMock.defaultClassDays,
      {
        id: 'day-2',
        classroom_id: 'classroom-1',
        date: '2026-05-06',
        prompt_text: null,
        is_class_day: true,
      },
    ]
    const onDateChange = vi.fn()
    mockLogsFetch()

    render(<TeacherAttendanceTab classroom={classroom} onDateChange={onDateChange} />)

    await screen.findAllByRole('columnheader', { name: /^Log/ })
    expect(screen.getByRole('button', { name: 'Select Daily date' })).toHaveTextContent('Wed May 6')

    todayMock.today = '2026-05-07'
    fireEvent.click(screen.getByRole('button', { name: 'Previous day' }))

    await waitFor(() => {
      expect(onDateChange).toHaveBeenLastCalledWith('2026-05-05')
    })
    expect(screen.getByRole('button', { name: 'Select Daily date' })).toHaveTextContent('Tue May 5')

    fireEvent.click(screen.getByRole('button', { name: 'Next day' }))

    await waitFor(() => {
      expect(onDateChange).toHaveBeenLastCalledWith('2026-05-06')
    })
    expect(screen.getByRole('button', { name: 'Select Daily date' })).toHaveTextContent('Wed May 6')
  })

  it('sizes the class log summary to its content without a duplicate heading or resize control', async () => {
    mockLogsFetch()

    render(<TeacherAttendanceTab classroom={classroom} />)

    const panel = await screen.findByRole('region', { name: 'Class Log Summary' })
    const summary = screen.getByTestId('class-log-summary')

    expect(panel).toHaveClass('min-h-0', 'shrink-0', 'rounded-lg', 'bg-surface')
    expect(panel.style.height).toBe('')
    expect(panel.style.minHeight).toBe('')
    expect(panel).not.toHaveClass('min-h-[140px]', 'h-10', 'min-h-10')
    expect(panel.parentElement?.parentElement?.parentElement).toHaveClass('min-w-0')
    expect(summary).toHaveAttribute('data-first-names', JSON.stringify({ 'Student1 Test': 'Student1', 'Student2 Test': 'Student2' }))
    expect(summary).toBeVisible()
    expect(screen.queryByRole('heading', { name: 'Class Log Summary' })).not.toBeInTheDocument()
    expect(screen.queryByRole('separator', { name: 'Resize class log summary' })).not.toBeInTheDocument()
  })

  it('leaves summary disclosure to the child when the parent pane is double clicked', async () => {
    mockLogsFetch()

    render(<TeacherAttendanceTab classroom={classroom} />)

    const panel = await screen.findByRole('region', { name: 'Class Log Summary' })
    const summary = screen.getByTestId('class-log-summary')

    fireEvent.doubleClick(panel)

    expect(screen.getByTestId('class-log-summary')).toBe(summary)
    expect(summary).toBeVisible()
    expect(panel.style.height).toBe('')
  })

  it('jumps from a summary name to its row, retaining the compact summary and the new scroll position', async () => {
    let latestAnimationFrame: FrameRequestCallback | null = null
    vi.spyOn(window, 'requestAnimationFrame').mockImplementation((callback) => {
      latestAnimationFrame = callback
      return 1
    })
    vi.spyOn(window, 'cancelAnimationFrame').mockImplementation(() => {})
    logSummaryMock.studentNames = ['Student25 Test', 'Missing Student']
    mockManyLogsFetch()
    const onSelectEntry = vi.fn()
    render(<TeacherAttendanceTab classroom={classroom} onSelectEntry={onSelectEntry} />)
    const row = (await screen.findByRole('cell', { name: 'Student25 Test', exact: true })).closest('tr')!
    const pane = screen.getByTestId('daily-student-scroll-pane')
    const summary = screen.getByTestId('class-log-summary')
    const focus = vi.spyOn(row, 'focus')
    const scroll = vi.fn(() => { pane.scrollTop = 520 })
    Object.defineProperty(row, 'scrollIntoView', { configurable: true, value: scroll })
    onSelectEntry.mockClear()

    fireEvent.click(screen.getByRole('button', { name: 'Jump to Student25 Test' }))

    expect(row).toHaveFocus()
    expect(focus).toHaveBeenCalledWith({ preventScroll: true })
    expect(scroll).toHaveBeenCalledWith({ behavior: 'auto', block: 'center', inline: 'nearest' })
    expect(row).toHaveAttribute('aria-selected', 'true')
    expect(row).toHaveClass('bg-info-bg', 'hover:bg-info-bg-hover')
    expect(screen.queryByTestId('student-log-history')).not.toBeInTheDocument()
    expect(screen.queryByRole('separator', { name: 'Resize Daily panes' })).not.toBeInTheDocument()
    expect(summary).toBeVisible()
    expect(screen.getByTestId('class-log-summary')).toBe(summary)
    expect(onSelectEntry).not.toHaveBeenCalled()

    pane.scrollTop = 0
    act(() => { latestAnimationFrame?.(0) })
    expect(pane.scrollTop).toBe(520)
    fireEvent.click(screen.getByRole('button', { name: 'Jump to Student25 Test' }))
    expect(scroll).toHaveBeenCalledTimes(2)
    fireEvent.click(screen.getByRole('button', { name: 'Jump to Missing Student' }))
    expect(scroll).toHaveBeenCalledTimes(2)
    expect(row).toHaveAttribute('aria-selected', 'true')
    expect(onSelectEntry).not.toHaveBeenCalled()
  })

  it('matches the full summary name when students share a first name', async () => {
    logSummaryMock.studentNames = ['Alex Baker']
    vi.stubGlobal('fetch', vi.fn(() => mockJson({ logs: [
      { student_id: 'alex-1', student_email: 'alex1@example.com', student_first_name: 'Alex', student_last_name: 'Adams', entry: null, history_preview: [] },
      { student_id: 'alex-2', student_email: 'alex2@example.com', student_first_name: 'Alex', student_last_name: 'Baker', entry: null, history_preview: [] },
    ] })))
    render(<TeacherAttendanceTab classroom={classroom} />)
    const target = (await screen.findByRole('cell', { name: 'Alex Baker', exact: true })).closest('tr')!
    const other = screen.getByRole('cell', { name: 'Alex Adams', exact: true }).closest('tr')!
    const scroll = vi.fn()
    Object.defineProperty(target, 'scrollIntoView', { configurable: true, value: scroll })

    fireEvent.click(screen.getByRole('button', { name: 'Jump to Alex Baker' }))

    expect(target).toHaveFocus()
    expect(target).toHaveAttribute('aria-selected', 'true')
    expect(other).toHaveAttribute('aria-selected', 'false')
    expect(scroll).toHaveBeenCalledOnce()
    expect(screen.getByTestId('class-log-summary')).toBeVisible()
  })

  it('lets a row click supersede the summary highlight without restoring it after inspection', async () => {
    logSummaryMock.studentNames = ['Student1 Test']
    mockLogsFetch()
    render(<TeacherAttendanceTab classroom={classroom} />)
    const highlighted = (await screen.findByRole('cell', { name: /^Student1 Test/ })).closest('tr')!
    Object.defineProperty(highlighted, 'scrollIntoView', { configurable: true, value: vi.fn() })
    fireEvent.click(screen.getByRole('button', { name: 'Jump to Student1 Test' }))
    fireEvent.click(screen.getByRole('cell', { name: 'Student2 Test', exact: true }))
    expect(await screen.findByTestId('student-log-history')).toHaveTextContent('History for student-2')
    expect(highlighted).toHaveAttribute('aria-selected', 'false')
    fireEvent.keyDown(window, { key: 'Escape' })
    expect(highlighted).toHaveAttribute('aria-selected', 'false')
    expect(screen.getByTestId('class-log-summary')).toBeVisible()
  })

  it('continues table keyboard navigation from the summary-highlighted row', async () => {
    logSummaryMock.studentNames = ['Student1 Test']
    mockLogsFetch()
    render(<TeacherAttendanceTab classroom={classroom} />)
    const highlighted = (await screen.findByRole('cell', { name: /^Student1 Test/ })).closest('tr')!
    Object.defineProperty(highlighted, 'scrollIntoView', { configurable: true, value: vi.fn() })
    fireEvent.click(screen.getByRole('button', { name: 'Jump to Student1 Test' }))
    fireEvent.keyDown(highlighted, { key: 'ArrowDown' })
    expect(await screen.findByTestId('student-log-history')).toHaveTextContent('History for student-2')
    expect(screen.getByRole('cell', { name: 'Student2 Test', exact: true }).closest('tr'))
      .toHaveAttribute('aria-selected', 'true')
    expect(highlighted).toHaveAttribute('aria-selected', 'false')
  })

  it.each(['Escape', 'outside click', 'date change', 'classroom change'])(
    'clears the summary row highlight on %s', async (action) => {
      logSummaryMock.studentNames = ['Student1 Test']
      mockLogsFetch()
      const onSelectEntry = vi.fn()
      const view = render(<TeacherAttendanceTab classroom={classroom} onSelectEntry={onSelectEntry} />)
      const row = (await screen.findByRole('cell', { name: /^Student1 Test/ })).closest('tr')!
      Object.defineProperty(row, 'scrollIntoView', { configurable: true, value: vi.fn() })
      fireEvent.click(screen.getByRole('button', { name: 'Jump to Student1 Test' }))
      onSelectEntry.mockClear()
      if (action === 'Escape') fireEvent.keyDown(row, { key: 'Escape' })
      if (action === 'outside click') fireEvent.pointerDown(document.body)
      if (action === 'date change') fireEvent.click(screen.getByRole('button', { name: 'Previous day' }))
      if (action === 'classroom change') view.rerender(<TeacherAttendanceTab classroom={secondClassroom} onSelectEntry={onSelectEntry} />)
      await waitFor(() => {
        expect(screen.getByRole('cell', { name: /^Student1 Test/ }).closest('tr'))
          .toHaveAttribute('aria-selected', 'false')
      })
      expect(screen.queryByTestId('student-log-history')).not.toBeInTheDocument()
      if (action === 'Escape') {
        expect(screen.getByRole('region', { name: 'Attendance students' })).toHaveFocus()
        expect(onSelectEntry).not.toHaveBeenCalled()
      }
      if (action === 'outside click') expect(onSelectEntry).not.toHaveBeenCalled()
    },
  )

  it('returns to the full-width log table after deselecting a selected student', async () => {
    mockLogsFetch()

    render(<TeacherAttendanceTab classroom={classroom} />)

    const studentCell = await screen.findByRole('cell', { name: /^Student1 Test/ })
    fireEvent.click(studentCell)

    expect(await screen.findByTestId('student-log-history')).toHaveTextContent('History for student-1')
    expect(within(screen.getByRole('cell', { name: /^Student1 Test/ })).getByText('Student1 Test')).toHaveClass('whitespace-normal')
    expect(screen.getByRole('separator', { name: 'Resize Daily panes' })).toBeInTheDocument()
    expect(screen.getAllByRole('columnheader', { name: 'Log' }).at(-1)!).toHaveAttribute('aria-sort', 'none')
    expect(screen.getByTestId('class-log-summary').closest('section')).toHaveAttribute('aria-hidden', 'true')

    fireEvent.click(screen.getByRole('cell', { name: /^Student1 Test/ }))

    await waitFor(() => {
      expect(screen.queryByRole('separator', { name: 'Resize Daily panes' })).not.toBeInTheDocument()
    })
    expect(screen.getAllByRole('columnheader', { name: /^Log/ }).at(-1)!).toBeInTheDocument()
    expect(screen.getByTestId('class-log-summary')).toBeInTheDocument()
  })

  it('restores the student table scroll position after opening a selected Daily workspace', async () => {
    let latestAnimationFrame: FrameRequestCallback | null = null
    vi.spyOn(window, 'requestAnimationFrame').mockImplementation((callback) => {
      latestAnimationFrame = callback
      return 1
    })
    vi.spyOn(window, 'cancelAnimationFrame').mockImplementation(() => {})
    mockManyLogsFetch()

    render(<TeacherAttendanceTab classroom={classroom} />)

    await screen.findByRole('cell', { name: 'Student25 Test', exact: true })

    const scrollPane = screen.getByTestId('daily-student-scroll-pane') as HTMLDivElement
    scrollPane.scrollTop = 520
    fireEvent.scroll(scrollPane)

    fireEvent.click(screen.getByRole('cell', { name: 'Student25 Test', exact: true }))

    expect(await screen.findByTestId('student-log-history')).toHaveTextContent('History for student-25')

    const selectedScrollPane = screen.getByTestId('daily-student-scroll-pane') as HTMLDivElement
    selectedScrollPane.scrollTop = 0
    act(() => {
      latestAnimationFrame?.(0)
    })

    expect(selectedScrollPane.scrollTop).toBe(520)
  })

  it('deselects with Escape when the mounted user menu is hidden, but lets an open menu handle Escape', async () => {
    mockLogsFetch()

    render(<>
      <div role="menu" aria-label="User menu" aria-hidden="true" />
      <TeacherAttendanceTab classroom={classroom} />
    </>)

    fireEvent.click(await screen.findByRole('cell', { name: /^Student1 Test/ }))

    expect(await screen.findByTestId('student-log-history')).toHaveTextContent('History for student-1')
    expect(screen.getByRole('separator', { name: 'Resize Daily panes' })).toBeInTheDocument()

    const userMenu = screen.getByRole('menu', { hidden: true })
    userMenu.setAttribute('aria-hidden', 'false')
    fireEvent.keyDown(window, { key: 'Escape' })
    expect(screen.getByTestId('student-log-history')).toHaveTextContent('History for student-1')
    userMenu.setAttribute('aria-hidden', 'true')
    fireEvent.keyDown(window, { key: 'Escape' })

    await waitFor(() => {
      expect(screen.queryByRole('separator', { name: 'Resize Daily panes' })).not.toBeInTheDocument()
    })
    expect(screen.getAllByRole('columnheader', { name: /^Log/ }).at(-1)!).toBeInTheDocument()
    expect(screen.getByRole('region', { name: 'Attendance students' })).toHaveFocus()
  })

  it('deselects the selected student when clicking outside the selected workspace', async () => {
    mockLogsFetch()

    render(<TeacherAttendanceTab classroom={classroom} />)

    fireEvent.click(await screen.findByRole('cell', { name: /^Student1 Test/ }))

    const historyPane = await screen.findByTestId('student-log-history')
    expect(historyPane).toHaveTextContent('History for student-1')

    fireEvent.pointerDown(historyPane)
    expect(screen.getByRole('separator', { name: 'Resize Daily panes' })).toBeInTheDocument()

    fireEvent.pointerDown(document.body)

    await waitFor(() => {
      expect(screen.queryByRole('separator', { name: 'Resize Daily panes' })).not.toBeInTheDocument()
    })
    expect(screen.getAllByRole('columnheader', { name: /^Log/ }).at(-1)!).toBeInTheDocument()
  })

  it('deselects the selected student when using Daily controls outside the student table', async () => {
    mockLogsFetch()

    render(<TeacherAttendanceTab classroom={classroom} />)

    fireEvent.click(await screen.findByRole('cell', { name: /^Student1 Test/ }))

    expect(await screen.findByTestId('student-log-history')).toHaveTextContent('History for student-1')

    fireEvent.pointerDown(screen.getByRole('button', { name: 'Previous day' }))

    await waitFor(() => {
      expect(screen.queryByRole('separator', { name: 'Resize Daily panes' })).not.toBeInTheDocument()
    })
    expect(screen.getAllByRole('columnheader', { name: /^Log/ }).at(-1)!).toBeInTheDocument()
  })

  it('keeps the same table, focused row and summary mounted across inspection changes', async () => {
    mockLogsFetch()
    render(<TeacherAttendanceTab classroom={classroom} />)
    const cell = await screen.findByRole('cell', { name: /^Student1 Test/ })
    const row = cell.closest('tr')!
    const scrollPane = screen.getByTestId('daily-student-scroll-pane')
    const summary = screen.getByTestId('class-log-summary')
    row.focus()
    fireEvent.click(cell)
    expect(await screen.findByTestId('student-log-history')).toHaveTextContent('History for student-1')
    expect(screen.getByTestId('daily-student-scroll-pane')).toBe(scrollPane)
    expect(screen.getByRole('row', { name: /Student1 Test/ })).toBe(row)
    expect(row).toHaveFocus()
    expect(summary.closest('section')).toHaveAttribute('aria-hidden', 'true')
    expect(summary.closest('section')).toHaveAttribute('inert')
    expect(summary).not.toBeVisible()
    fireEvent.click(screen.getByRole('cell', { name: 'Student2 Test', exact: true }))
    expect(screen.getByTestId('daily-student-scroll-pane')).toBe(scrollPane)
    expect(screen.getByTestId('student-log-history')).toHaveTextContent('History for student-2')
    fireEvent.pointerDown(document.body)
    expect(screen.getByTestId('daily-student-scroll-pane')).toBe(scrollPane)
    expect(screen.getByTestId('class-log-summary')).toBe(summary)
    expect(summary.closest('section')).not.toHaveAttribute('inert')
    expect(summary).toBeVisible()
  })

  it('preserves the selected student when the same date refreshes on reactivation', async () => {
    const fetchMock = mockLogsFetch()
    const view = render(<TeacherAttendanceTab classroom={classroom} isActive />)
    fireEvent.click(await screen.findByRole('cell', { name: /^Student1 Test/ }))
    expect(await screen.findByTestId('student-log-history')).toHaveTextContent('History for student-1')
    view.rerender(<TeacherAttendanceTab classroom={classroom} isActive={false} />)
    view.rerender(<TeacherAttendanceTab classroom={classroom} isActive />)
    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(2))
    await waitFor(() => expect(screen.queryByTestId('refreshing-indicator')).not.toBeInTheDocument())
    expect(screen.getByTestId('student-log-history')).toHaveTextContent('History for student-1')
    expect(screen.getByRole('row', { name: /Student1 Test/ })).toHaveAttribute('aria-selected', 'true')
  })

  it('clears selection if the selected student is absent from a refreshed roster', async () => {
    const fetchMock = mockLogsFetch()
    const view = render(<TeacherAttendanceTab classroom={classroom} isActive />)
    fireEvent.click(await screen.findByRole('cell', { name: /^Student1 Test/ }))
    expect(await screen.findByTestId('student-log-history')).toBeInTheDocument()
    fetchMock.mockImplementation(() => mockJson({ logs: [] }))
    view.rerender(<TeacherAttendanceTab classroom={classroom} isActive={false} />)
    view.rerender(<TeacherAttendanceTab classroom={classroom} isActive />)
    await waitFor(() => expect(screen.queryByTestId('student-log-history')).not.toBeInTheDocument())
    expect(screen.queryByRole('separator', { name: 'Resize Daily panes' })).not.toBeInTheDocument()
  })

  it('ignores an older classroom log request after switching classrooms', async () => {
    const firstRequest = deferred<any>()
    classDaysMock.classDays = [
      {
        id: 'day-1',
        classroom_id: 'classroom-1',
        date: '2026-05-06',
        prompt_text: null,
        is_class_day: true,
      },
    ]

    const fetchMock = vi.fn((input: RequestInfo | URL) => {
      const url = String(input)
      if (url === '/api/teacher/logs?classroom_id=classroom-1&date=2026-05-06') {
        return firstRequest.promise
      }
      if (url === '/api/teacher/logs?classroom_id=classroom-2&date=2026-05-06') {
        return mockJson({
          logs: [
            {
              student_id: 'student-2',
              student_email: 'student2@example.com',
              student_first_name: 'Second',
              student_last_name: 'Student',
              entry: entry({ id: 'entry-2', student_id: 'student-2', classroom_id: 'classroom-2', date: '2026-05-06' }),
              history_preview: [],
            },
          ],
        })
      }
      throw new Error(`Unhandled fetch: ${url}`)
    })
    vi.stubGlobal('fetch', fetchMock)

    const { rerender } = render(<TeacherAttendanceTab classroom={classroom} />)

    classDaysMock.classDays = [
      {
        id: 'day-2',
        classroom_id: 'classroom-2',
        date: '2026-05-06',
        prompt_text: null,
        is_class_day: true,
      },
    ]

    rerender(<TeacherAttendanceTab classroom={secondClassroom} />)

    expect(await screen.findByRole('cell', { name: 'Second Student', exact: true })).toBeInTheDocument()
    expect(screen.queryByRole('cell', { name: /^Student1 Test/ })).not.toBeInTheDocument()

    firstRequest.resolve(await mockJson({
      logs: [
        {
          student_id: 'student-1',
          student_email: 'student1@example.com',
          student_first_name: 'Student1',
          student_last_name: 'Test',
          entry: entry({ text: longLogText }),
          history_preview: [],
        },
      ],
    }))

    await waitFor(() => {
      expect(screen.queryByRole('cell', { name: /^Student1 Test/ })).not.toBeInTheDocument()
    })
    expect(screen.getByRole('cell', { name: 'Second Student', exact: true })).toBeInTheDocument()
  })
})
