import { invalidateAssignmentLists } from '@/lib/calendar-assignments'
import * as timezone from '@/lib/timezone'
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { render, screen, waitFor, act, fireEvent } from '@testing-library/react'
import { StudentLessonCalendarTab } from '@/app/classrooms/[classroomId]/StudentLessonCalendarTab'
import { createMockClassroom } from '../helpers/mocks'
import { fetchJSONWithCache, invalidateCachedJSON } from '@/lib/request-cache'
import { AppMessageProvider, TooltipProvider } from '@/ui'
import type { ReactNode } from 'react'

const classDaysState = vi.hoisted(() => ({
  classDays: [],
  error: null as string | null,
  hasLoadedSnapshot: true,
  isLoading: false,
  refresh: vi.fn(async () => {}),
}))

vi.mock('next/navigation', () => ({
  useRouter: () => ({ push: vi.fn() }),
}))

vi.mock('@/hooks/useClassDays', () => ({
  useClassDaysContext: () => classDaysState,
}))

vi.mock('@/lib/cookies', () => ({
  readCookie: () => 'week',
  writeCookie: vi.fn(),
}))

vi.mock('@/components/LessonCalendar', () => ({
  LessonCalendar: ({ lessonPlans, assignments, materials = [], onMaterialClick, announcements, tests = [], currentDate, onDateChange, initialSourcesLoading }: any) => (
    <div
      data-testid="lesson-calendar"
      data-initial-sources-loading={String(initialSourcesLoading)}
      data-current-date={currentDate.toISOString().slice(0, 10)}
      data-lesson-count={lessonPlans.length}
      data-assignment-count={assignments.length}
      data-material-ids={materials.map((material: { id: string }) => material.id).join(',')}
      data-test-count={tests.length}
      data-test-ids={tests.map((test: { id: string }) => test.id).join(',')}
      data-announcement-count={announcements.length}
      data-lesson-ids={lessonPlans.map((lesson: { id: string }) => lesson.id).join(',')}
      data-assignment-ids={assignments.map((assignment: { id: string }) => assignment.id).join(',')}
      data-announcement-ids={announcements.map((announcement: { id: string }) => announcement.id).join(',')}
    >{materials.map((material: any) => <button key={material.id} onClick={() => onMaterialClick(material)}>Open {material.id}</button>)}<button onClick={() => onDateChange(new Date(2025, 2, 2, 12))}>Navigate future reminder</button></div>
  ),
  CalendarViewMode: {},
}))

function Wrapper({ children }: { children: ReactNode }) {
  return <AppMessageProvider><TooltipProvider>{children}</TooltipProvider></AppMessageProvider>
}

describe('StudentLessonCalendarTab', () => {
  const classroom = createMockClassroom({
    start_date: '2025-01-01',
    end_date: '2025-06-30',
  })
  const secondClassroom = createMockClassroom({
    id: 'classroom-2',
    start_date: '2025-01-01',
    end_date: '2025-06-30',
  })
  let fetchMock: ReturnType<typeof vi.fn>

  beforeEach(() => {
    invalidateCachedJSON(`student-lesson-plans:${classroom.id}:2025-01-01:2025-06-30`)
    invalidateCachedJSON(`student-calendar-tests:${classroom.id}`)
    invalidateCachedJSON(`student-materials:${classroom.id}`)
    invalidateAssignmentLists('student', classroom.id)
    invalidateCachedJSON(`student-announcements:${classroom.id}`)
    invalidateCachedJSON(`student-lesson-plans:${secondClassroom.id}:2025-01-01:2025-06-30`)
    invalidateCachedJSON(`student-calendar-tests:${secondClassroom.id}`)
    invalidateCachedJSON(`student-materials:${secondClassroom.id}`)
    invalidateAssignmentLists('student', secondClassroom.id)
    invalidateCachedJSON(`student-announcements:${secondClassroom.id}`)
    classDaysState.classDays = []
    classDaysState.error = null
    classDaysState.hasLoadedSnapshot = true
    classDaysState.isLoading = false
    classDaysState.refresh.mockClear()
    fetchMock = vi.fn()
    vi.stubGlobal('fetch', fetchMock)
  })

  afterEach(() => {
    invalidateCachedJSON(`student-lesson-plans:${classroom.id}:2025-01-01:2025-06-30`)
    invalidateCachedJSON(`student-calendar-tests:${classroom.id}`)
    invalidateCachedJSON(`student-materials:${classroom.id}`)
    invalidateAssignmentLists('student', classroom.id)
    invalidateCachedJSON(`student-announcements:${classroom.id}`)
    invalidateCachedJSON(`student-lesson-plans:${secondClassroom.id}:2025-01-01:2025-06-30`)
    invalidateCachedJSON(`student-calendar-tests:${secondClassroom.id}`)
    invalidateCachedJSON(`student-materials:${secondClassroom.id}`)
    invalidateAssignmentLists('student', secondClassroom.id)
    invalidateCachedJSON(`student-announcements:${secondClassroom.id}`)
    vi.unstubAllGlobals()
    vi.restoreAllMocks()
  })

  it.each([
    [null, null], ['2026-01-01', null], [null, '2026-12-31'],
  ])('navigates and fetches prior months with incomplete dates (%s, %s)', async (start_date, end_date) => {
    let now = new Date(2026, 9, 15, 12)
    vi.spyOn(timezone, 'nowInToronto').mockImplementation(() => now)
    const incomplete = { ...classroom, id: `incomplete-Student-${start_date}-${end_date}`, start_date, end_date }
    fetchMock.mockImplementation(async (url: string) => ({ ok: true, json: async () => ({
      lesson_plans: String(url).includes('2026-09-01') ? [{ id: 'prior-lesson', classroom_id: incomplete.id, date: '2026-09-15', content_markdown: 'Previous lesson' }] : [],
      assignments: [], materials: [], announcements: [], tests: [], max_date: null,
    }) }))
    render(<StudentLessonCalendarTab showTests={false} classroom={incomplete} />, { wrapper: Wrapper })
    await screen.findByTestId('lesson-calendar')
    fireEvent.click(screen.getByRole('button', { name: 'Previous month' }))
    await waitFor(() => expect(fetchMock.mock.calls.some(([url]) => String(url).includes('start=2026-09-01') && String(url).includes('end=2026-09-30'))).toBe(true))
    await waitFor(() => expect(screen.getByTestId('lesson-calendar')).toHaveAttribute('data-lesson-count', '1'))
    expect(screen.getByTestId('lesson-calendar')).toHaveAttribute('data-current-date', '2026-09-15')
    now = new Date(2026, 10, 2, 12)
    fireEvent.click(screen.getByRole('button', { name: 'Today' }))
    await waitFor(() => expect(screen.getByTestId('lesson-calendar')).toHaveAttribute('data-current-date', '2026-11-02'))
    await waitFor(() => expect(fetchMock.mock.calls.some(([url]) => String(url).includes('start=2026-11-01') && String(url).includes('end=2026-11-30'))).toBe(true))
  })

  it('allows a partially visible future month but blocks the following month', async () => {
    vi.spyOn(timezone, 'nowInToronto').mockReturnValue(new Date(2026, 9, 30, 12))
    const incomplete = { ...classroom, id: 'student-partial-month', start_date: null, end_date: null }
    fetchMock.mockImplementation(async (url: string) => ({ ok: true, json: async () => ({
      lesson_plans: String(url).includes('start=2026-11-01') ? [{ id: 'visible-november-lesson' }] : [],
      max_date: '2026-11-07', assignments: [], materials: [], announcements: [], tests: [],
    }) }))
    render(<StudentLessonCalendarTab showTests={false} classroom={incomplete} />, { wrapper: Wrapper })
    await screen.findByTestId('lesson-calendar')
    expect(screen.getByRole('status')).toHaveTextContent('October 2026')
    fireEvent.click(screen.getByRole('button', { name: 'Next month' }))
    await waitFor(() => expect(screen.getByTestId('lesson-calendar')).toHaveAttribute('data-current-date', '2026-11-30'))
    expect(screen.getByRole('status')).toHaveTextContent('November 2026')
    await waitFor(() => expect(screen.getByTestId('lesson-calendar')).toHaveAttribute('data-lesson-ids', 'visible-november-lesson'))
    fireEvent.click(screen.getByRole('button', { name: 'Next month' }))
    expect(screen.getByTestId('lesson-calendar')).toHaveAttribute('data-current-date', '2026-11-30')
    expect(fetchMock.mock.calls.some(([url]) => String(url).includes('start=2026-12-01'))).toBe(false)
  })

  it('switches student List and Grid without refetching term data', async () => {
    fetchMock.mockResolvedValue({ ok: true, json: async () => ({ lesson_plans: [], max_date: null, assignments: [], announcements: [] }) })
    render(<StudentLessonCalendarTab showTests={false} classroom={classroom} />, { wrapper: Wrapper })
    await screen.findByTestId('lesson-calendar')
    const list = screen.getByRole('button', { name: 'List', exact: true })
    expect(list.closest('.sticky')?.querySelector('[aria-live]')).toBeNull()
    expect(list).toHaveAttribute('aria-pressed', 'true')
    expect(screen.getByRole('button', { name: 'Today' })).toBeInTheDocument()
    const readCount = fetchMock.mock.calls.length
    list.focus()
    fireEvent.keyDown(list, { key: 'ArrowRight' })
    expect(screen.getByRole('button', { name: 'Grid', exact: true })).toHaveAttribute('aria-pressed', 'true')
    fireEvent.click(list)
    expect(list).toHaveAttribute('aria-pressed', 'true')
    expect(fetchMock).toHaveBeenCalledTimes(readCount)
  })

  it('exposes refresh status and forwards source settlement to the student calendar', async () => {
    classDaysState.isLoading = true
    fetchMock.mockResolvedValue({ ok: true, json: async () => ({ lesson_plans: [], assignments: [], materials: [], announcements: [] }) })
    const view = render(<StudentLessonCalendarTab showTests={false} classroom={classroom} />, { wrapper: Wrapper })
    const calendar = await screen.findByTestId('lesson-calendar')
    await waitFor(() => expect(calendar).toHaveAttribute('data-initial-sources-loading', 'true'))
    expect(screen.getByText('Refreshing calendar')).toBeInTheDocument()
    classDaysState.isLoading = false
    view.rerender(<StudentLessonCalendarTab showTests={false} classroom={classroom} />)
    await waitFor(() => expect(calendar).toHaveAttribute('data-initial-sources-loading', 'false'))
    expect(screen.queryByText('Refreshing calendar')).not.toBeInTheDocument()
    expect(screen.getByRole('region', { name: 'Calendar workspace' })).toBeInTheDocument()
  })

  it('fires all 4 API calls in parallel via Promise.all (#306)', async () => {
    // Track the order calls were initiated
    const callOrder: string[] = []
    let resolveAll: (() => void)[] = []

    fetchMock.mockImplementation((url: string) => {
      callOrder.push(url)
      return new Promise((resolve) => {
        resolveAll.push(() =>
          resolve({
            ok: true,
            json: async () => {
              if (url.includes('lesson-plans')) return { lesson_plans: [] }
              if (url.includes('assignments')) return { assignments: [] }
              if (url.includes('announcements')) return { announcements: [] }
              return {}
            },
          })
        )
      })
    })

    render(<StudentLessonCalendarTab showTests={false} classroom={classroom} />, { wrapper: Wrapper })

    // All 4 fetches should be initiated before any resolve
    await waitFor(() => {
      expect(callOrder).toHaveLength(4)
    })

    expect(callOrder.some((u) => u.includes('lesson-plans'))).toBe(true)
    expect(callOrder.some((u) => u.includes('assignments'))).toBe(true)
    expect(callOrder.some((u) => u.includes('announcements'))).toBe(true)
    expect(callOrder.some((u) => u.includes('materials'))).toBe(true)

    // Resolve all fetches and flush resulting state updates.
    await act(async () => {
      resolveAll.forEach((resolve) => resolve())
      await Promise.resolve()
    })
  })

  it('fetches each enabled source once', async () => {
    fetchMock.mockResolvedValue({
      ok: true,
      json: async () => ({ lesson_plans: [], max_date: null, assignments: [], announcements: [] }),
    })

    render(<StudentLessonCalendarTab showTests={false} classroom={classroom} />, { wrapper: Wrapper })

    await waitFor(() => {
      expect(fetchMock).toHaveBeenCalledTimes(4)
    })

    // Wait a tick — no additional calls should fire
    await new Promise((r) => setTimeout(r, 50))
    expect(fetchMock).toHaveBeenCalledTimes(4)
  })

  it('does not fetch or display classroom features hidden from students', async () => {
    fetchMock.mockResolvedValue({
      ok: true,
      json: async () => ({ lesson_plans: [], max_date: null }),
    })

    render(
      <StudentLessonCalendarTab showTests={false}
        classroom={classroom}
        showClasswork={false}
        showAnnouncements={false}
      />,
      { wrapper: Wrapper },
    )

    await waitFor(() => {
      expect(screen.getByTestId('lesson-calendar')).toBeInTheDocument()
    })
    expect(fetchMock).toHaveBeenCalledTimes(1)
    expect(String(fetchMock.mock.calls[0]?.[0])).toContain('/lesson-plans')
    expect(screen.getByTestId('lesson-calendar')).toHaveAttribute('data-assignment-count', '0')
    expect(screen.getByTestId('lesson-calendar')).toHaveAttribute('data-announcement-count', '0')
  })

  it('reuses calendar data cache keys on remount', async () => {
    fetchMock.mockImplementation(async (url: string) => ({
      ok: true,
      json: async () => {
        if (url.includes('lesson-plans')) return { lesson_plans: [{ id: 'lesson-1' }], max_date: null }
        if (url.includes('assignments')) return { assignments: [{ id: 'assignment-1' }] }
        if (url.includes('announcements')) return { announcements: [{ id: 'announcement-1', created_at: '2025-01-01T12:00:00Z' }] }
        return {}
      },
    }))

    const first = render(<StudentLessonCalendarTab showTests={false} classroom={classroom} />, { wrapper: Wrapper })

    await waitFor(() => {
      expect(fetchMock).toHaveBeenCalledTimes(4)
    })
    await waitFor(() => {
      expect(screen.getByTestId('lesson-calendar')).toHaveAttribute('data-lesson-count', '1')
      expect(screen.getByTestId('lesson-calendar')).toHaveAttribute('data-assignment-count', '1')
      expect(screen.getByTestId('lesson-calendar')).toHaveAttribute('data-announcement-count', '1')
    })

    first.unmount()
    render(<StudentLessonCalendarTab showTests={false} classroom={classroom} />, { wrapper: Wrapper })

    await waitFor(() => {
      expect(screen.getByTestId('lesson-calendar')).toHaveAttribute('data-lesson-count', '1')
      expect(screen.getByTestId('lesson-calendar')).toHaveAttribute('data-assignment-count', '1')
      expect(screen.getByTestId('lesson-calendar')).toHaveAttribute('data-announcement-count', '1')
    })
    expect(fetchMock).toHaveBeenCalledTimes(4)

    const urls = fetchMock.mock.calls.map(([url]) => String(url))
    expect(urls.filter((url) => url.includes('lesson-plans'))).toHaveLength(1)
    expect(urls.filter((url) => url.includes('/assignments'))).toEqual([
      `/api/student/assignments?classroom_id=${classroom.id}&calendar=1`,
    ])
    expect(urls.filter((url) => url.includes('announcements'))).toHaveLength(1)
  })

  it('keeps lesson plans visible when ancillary calendar reads fail', async () => {
    fetchMock.mockImplementation(async (url: string) => {
      if (url.includes('assignments')) {
        return {
          ok: false,
          json: async () => ({ error: 'Failed' }),
        }
      }

      return {
        ok: true,
        json: async () => {
          if (url.includes('lesson-plans')) return { lesson_plans: [{ id: 'lesson-1' }], max_date: null }
          if (url.includes('announcements')) return { announcements: [{ id: 'announcement-1', created_at: '2025-01-01T12:00:00Z' }] }
          return {}
        },
      }
    })

    render(<StudentLessonCalendarTab showTests={false} classroom={classroom} />, { wrapper: Wrapper })

    await waitFor(() => {
      expect(screen.getByTestId('lesson-calendar')).toHaveAttribute('data-lesson-count', '1')
      expect(screen.getByTestId('lesson-calendar')).toHaveAttribute('data-assignment-count', '0')
      expect(screen.getByTestId('lesson-calendar')).toHaveAttribute('data-announcement-count', '1')
    })
    expect(screen.getByRole('alert')).toHaveTextContent('Some calendar information could not be loaded')
    expect(screen.getByRole('button', { name: 'Retry assignments' })).toBeInTheDocument()
    expect(fetchMock).toHaveBeenCalledTimes(4)
  })

  it('retries only the failed calendar source and adds its recovered data', async () => {
    let assignmentReads = 0
    let resolveAssignmentRetry!: (value: any) => void
    const assignmentRetry = new Promise<any>((resolve) => {
      resolveAssignmentRetry = resolve
    })
    fetchMock.mockImplementation((url: string) => {
      if (url.includes('assignments')) {
        assignmentReads += 1
        if (assignmentReads === 1) {
          return Promise.resolve({ ok: false, json: async () => ({ error: 'Failed' }) })
        }
        return assignmentRetry
      }
      return Promise.resolve({
        ok: true,
        json: async () => url.includes('lesson-plans')
          ? { lesson_plans: [{ id: 'lesson-1' }], max_date: null }
          : { announcements: [{ id: 'announcement-1', created_at: '2025-01-01T12:00:00Z' }] },
      })
    })

    render(<StudentLessonCalendarTab showTests={false} classroom={classroom} />, { wrapper: Wrapper })

    const retryButton = await screen.findByRole('button', { name: 'Retry assignments' })
    await waitFor(() => {
      expect(screen.getByTestId('lesson-calendar')).toHaveAttribute('data-lesson-count', '1')
      expect(screen.getByTestId('lesson-calendar')).toHaveAttribute('data-announcement-count', '1')
    })
    retryButton.focus()
    fireEvent.click(retryButton)

    expect(await screen.findByRole('button', { name: 'Retrying assignments' })).toBeDisabled()
    expect(document.activeElement).toBe(retryButton)

    await act(async () => {
      resolveAssignmentRetry({ ok: true, json: async () => ({ assignments: [{ id: 'assignment-1' }] }) })
      await assignmentRetry
    })

    await waitFor(() => {
      expect(screen.getByTestId('lesson-calendar')).toHaveAttribute('data-assignment-count', '1')
      expect(document.activeElement).toBe(screen.getByRole('region', { name: 'Calendar workspace' }))
    })
    expect(screen.queryByRole('button', { name: 'Retry assignments' })).not.toBeInTheDocument()
    expect(fetchMock).toHaveBeenCalledTimes(5)
    expect(assignmentReads).toBe(2)
  })

  it('keeps a retained class-day retry focused until failure or recovery settles', async () => {
    classDaysState.error = 'The class schedule could not be loaded.'
    fetchMock.mockImplementation(async (url: string) => ({
      ok: true,
      json: async () => {
        if (url.includes('lesson-plans')) return { lesson_plans: [{ id: 'lesson-1' }], max_date: null }
        if (url.includes('assignments')) return { assignments: [] }
        if (url.includes('announcements')) return { announcements: [] }
        return {}
      },
    }))

    const view = render(<StudentLessonCalendarTab showTests={false} classroom={classroom} />, { wrapper: Wrapper })
    const retryButton = await screen.findByRole('button', { name: 'Retry class days' })
    retryButton.focus()
    fireEvent.click(retryButton)

    classDaysState.isLoading = true
    view.rerender(<StudentLessonCalendarTab showTests={false} classroom={classroom} />)
    expect(screen.getByRole('button', { name: 'Retrying class days' })).toBeDisabled()
    expect(document.activeElement).toBe(retryButton)

    classDaysState.isLoading = false
    view.rerender(<StudentLessonCalendarTab showTests={false} classroom={classroom} />)
    expect(screen.getByRole('button', { name: 'Retry class days' })).toBeInTheDocument()
    expect(document.activeElement).toBe(retryButton)

    fireEvent.click(retryButton)
    classDaysState.isLoading = true
    view.rerender(<StudentLessonCalendarTab showTests={false} classroom={classroom} />)
    classDaysState.isLoading = false
    classDaysState.error = null
    view.rerender(<StudentLessonCalendarTab showTests={false} classroom={classroom} />)

    await waitFor(() => {
      expect(document.activeElement).toBe(screen.getByRole('region', { name: 'Calendar workspace' }))
    })
  })

  it('shows a retryable cold error when no calendar source loads', async () => {
    classDaysState.error = 'The class schedule could not be loaded.'
    classDaysState.hasLoadedSnapshot = false
    fetchMock.mockResolvedValue({ ok: false, json: async () => ({ error: 'Failed' }) })

    render(<StudentLessonCalendarTab showTests={false} classroom={classroom} />, { wrapper: Wrapper })

    expect(await screen.findByRole('heading', { name: "Calendar couldn't load" })).toBeInTheDocument()
    expect(screen.queryByTestId('lesson-calendar')).not.toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Retry' }))
    expect(classDaysState.refresh).toHaveBeenCalledTimes(1)
  })

  it('does not carry retry focus intent into another classroom', async () => {
    let resolveFirstClassroomRetry!: (value: any) => void
    const firstClassroomRetry = new Promise<any>((resolve) => {
      resolveFirstClassroomRetry = resolve
    })
    let firstClassroomAssignmentReads = 0

    fetchMock.mockImplementation((url: string) => {
      if (url.includes(`classroom_id=${classroom.id}`)) {
        firstClassroomAssignmentReads += 1
        if (firstClassroomAssignmentReads === 1) {
          return Promise.resolve({ ok: false, json: async () => ({ error: 'Failed' }) })
        }
        return firstClassroomRetry
      }
      if (url.includes('lesson-plans')) {
        const lessonId = url.includes(secondClassroom.id) ? 'classroom-2-lesson' : 'classroom-1-lesson'
        return Promise.resolve({ ok: true, json: async () => ({ lesson_plans: [{ id: lessonId }] }) })
      }
      if (url.includes('assignments')) {
        return Promise.resolve({ ok: true, json: async () => ({ assignments: [{ id: 'classroom-2-assignment' }] }) })
      }
      if (url.includes('announcements')) return Promise.resolve({ ok: true, json: async () => ({ announcements: [] }) })
      throw new Error(`Unhandled fetch: ${url}`)
    })

    const view = render(<StudentLessonCalendarTab showTests={false} classroom={classroom} />, { wrapper: Wrapper })
    const retryButton = await screen.findByRole('button', { name: 'Retry assignments' })
    retryButton.focus()
    fireEvent.click(retryButton)
    expect(await screen.findByRole('button', { name: 'Retrying assignments' })).toBeDisabled()

    view.rerender(<StudentLessonCalendarTab showTests={false} classroom={secondClassroom} />)
    await waitFor(() => {
      expect(screen.getByTestId('lesson-calendar')).toHaveAttribute('data-lesson-ids', 'classroom-2-lesson')
    })
    expect(document.activeElement).not.toBe(screen.getByRole('region', { name: 'Calendar workspace' }))

    resolveFirstClassroomRetry({ ok: true, json: async () => ({ assignments: [] }) })
  })

  it('ignores late calendar responses after switching classrooms', async () => {
    type PendingFetch = {
      url: string
      resolve: (value: { ok: boolean; json: () => Promise<Record<string, unknown>> }) => void
    }
    const pending: PendingFetch[] = []

    fetchMock.mockImplementation((url: string) => (
      new Promise((resolve) => {
        pending.push({ url, resolve: resolve as PendingFetch['resolve'] })
      })
    ))

    function payloadFor(url: string, classroomId: string) {
      if (url.includes('lesson-plans')) {
        return { lesson_plans: [{ id: `${classroomId}-lesson` }], max_date: '2025-06-30' }
      }
      if (url.includes('assignments')) {
        return { assignments: [{ id: `${classroomId}-assignment` }] }
      }
      if (url.includes('materials')) return { materials: [{ id: `${classroomId}-material`, is_draft: false, released_at: null, created_at: '2025-01-01T12:00:00Z' }] }
      if (url.includes('announcements')) {
        return { announcements: [{ id: `${classroomId}-announcement`, created_at: '2025-01-01T12:00:00Z' }] }
      }
      return {}
    }

    async function resolveClassroom(classroomId: string) {
      await act(async () => {
        pending
          .filter((request) => request.url.includes(classroomId))
          .forEach((request) => {
            request.resolve({
              ok: true,
              json: async () => payloadFor(request.url, classroomId),
            })
          })
        await Promise.resolve()
      })
    }

    const view = render(<StudentLessonCalendarTab showTests={false} classroom={classroom} />, { wrapper: Wrapper })

    await waitFor(() => {
      expect(fetchMock).toHaveBeenCalledTimes(4)
    })

    view.rerender(<StudentLessonCalendarTab showTests={false} classroom={secondClassroom} />)

    await waitFor(() => {
      expect(fetchMock).toHaveBeenCalledTimes(8)
    })

    await resolveClassroom(classroom.id)

    expect(screen.queryByTestId('lesson-calendar')).not.toBeInTheDocument()

    await resolveClassroom(secondClassroom.id)

    await waitFor(() => {
      const calendar = screen.getByTestId('lesson-calendar')
      expect(calendar).toHaveAttribute('data-lesson-ids', 'classroom-2-lesson')
      expect(calendar).toHaveAttribute('data-material-ids', 'classroom-2-material')
      expect(calendar).toHaveAttribute('data-assignment-ids', 'classroom-2-assignment')
      expect(calendar).toHaveAttribute('data-announcement-ids', 'classroom-2-announcement')
    })
  })
  it('retains future closed Test reminders on Calendar and reports a retryable source failure', async () => {
    let testReads = 0
    fetchMock.mockImplementation(async (url: string) => {
      if (url.includes('/tests?')) {
        testReads += 1
        return testReads === 1
          ? { ok: false, json: async () => ({ error: 'Unavailable' }) }
          : { ok: true, json: async () => ({ tests: [{ id: 'dated-test', title: 'Dated', test_date: '9999-03-01', status: 'closed', student_status: 'not_started' }] }) }
      }
      return { ok: true, json: async () => ({ lesson_plans: [], max_date: null, assignments: [], announcements: [] }) }
    })
    render(<StudentLessonCalendarTab classroom={classroom} showTests />, { wrapper: Wrapper })
    expect(await screen.findByRole('button', { name: 'Retry tests' })).toBeInTheDocument()
    expect(screen.getByTestId('lesson-calendar')).toHaveAttribute('data-test-count', '0')
    fireEvent.click(screen.getByRole('button', { name: 'Retry tests' }))
    await waitFor(() => expect(screen.getByTestId('lesson-calendar')).toHaveAttribute('data-test-ids', 'dated-test'))
    expect(testReads).toBe(2)
  })

  it('isolates late test list responses from a previous classroom', async () => {
    let resolveFirst!: (value: any) => void
    fetchMock.mockImplementation((url: string) => {
      if (url.includes(`/tests?classroom_id=${classroom.id}`)) return new Promise(resolve => { resolveFirst = resolve })
      return Promise.resolve({ ok: true, json: async () => ({ lesson_plans: [], max_date: null, assignments: [], announcements: [], tests: [{ id: 'second-test' }] }) })
    })
    const view = render(<StudentLessonCalendarTab classroom={classroom} showTests />, { wrapper: Wrapper })
    await waitFor(() => expect(resolveFirst).toBeTypeOf('function'))
    view.rerender(<StudentLessonCalendarTab classroom={secondClassroom} showTests />)
    await waitFor(() => expect(screen.getByTestId('lesson-calendar')).toHaveAttribute('data-test-ids', 'second-test'))
    await act(async () => { resolveFirst({ ok: true, json: async () => ({ tests: [{ id: 'old-test' }] }) }) })
    expect(screen.getByTestId('lesson-calendar')).toHaveAttribute('data-test-ids', 'second-test')
  })

  it('shares only pending calendar reads and keeps full Tests requests independent', async () => {
    let resolveTests!: (response: { ok: boolean; json: () => Promise<unknown> }) => void
    fetchMock.mockImplementation((url: string) => {
      if (url.includes(`/tests?classroom_id=${classroom.id}`)) {
        return new Promise(resolve => { resolveTests = resolve })
      }
      return Promise.resolve({ ok: true, json: async () => ({ lesson_plans: [], max_date: null, assignments: [], announcements: [] }) })
    })
    render(<StudentLessonCalendarTab classroom={classroom} showTests />, { wrapper: Wrapper })
    await waitFor(() => expect(resolveTests).toBeTypeOf('function'))

    const nextFetcher = vi.fn(async () => ({ tests: [{ id: 'fresh-test' }] }))
    expect(fetchMock.mock.calls.some(([url]) => String(url).includes('/tests?classroom_id=' + classroom.id + '&calendar=1'))).toBe(true)
    const fullList = vi.fn(async () => ({ tests: [{ id: 'full-list' }] }))
    await expect(fetchJSONWithCache(`student-tests:${classroom.id}`, fullList, 0)).resolves.toEqual({ tests: [{ id: 'full-list' }] })
    expect(fullList).toHaveBeenCalledTimes(1)
    const sharedRead = fetchJSONWithCache(`student-calendar-tests:${classroom.id}`, nextFetcher, 0)
    await act(async () => {
      resolveTests({ ok: true, json: async () => ({ tests: [{ id: 'calendar-test' }] }) })
      await expect(sharedRead).resolves.toEqual({ tests: [{ id: 'calendar-test' }] })
    })
    expect(screen.getByTestId('lesson-calendar')).toHaveAttribute('data-test-ids', 'calendar-test')
    expect(nextFetcher).not.toHaveBeenCalled()

    await expect(fetchJSONWithCache(`student-calendar-tests:${classroom.id}`, nextFetcher, 0))
      .resolves.toEqual({ tests: [{ id: 'fresh-test' }] })
    expect(nextFetcher).toHaveBeenCalledTimes(1)
  })
  it.each([true, false])('allows future reminder navigation only with the permitted Tests source (%s)', async (showTests) => {
    fetchMock.mockResolvedValue({ ok: true, json: async () => ({
      lesson_plans: [{ id: 'permitted-lesson' }], max_date: '2025-01-05',
      tests: [{ id: 'future-test', test_date: '2025-03-08' }], assignments: [], announcements: [],
    }) })
    render(<StudentLessonCalendarTab classroom={classroom} showTests={showTests} />, { wrapper: Wrapper })
    const calendar = await screen.findByTestId('lesson-calendar')
    const initialDate = calendar.getAttribute('data-current-date')
    fireEvent.click(screen.getByRole('button', { name: 'Navigate future reminder' }))
    expect(calendar).toHaveAttribute('data-current-date', showTests ? '2025-03-02' : initialDate)
    expect(calendar).toHaveAttribute('data-lesson-ids', 'permitted-lesson')
    expect(fetchMock.mock.calls.filter(([url]) => String(url).includes('/lesson-plans'))).toHaveLength(1)
    expect(fetchMock.mock.calls.filter(([url]) => String(url).includes('/tests?'))).toHaveLength(showTests ? 1 : 0)
  })

  it('loads materials as an independent retryable source and opens the exact material', async () => {
    let materialReads = 0
    // ClassroomPageClient consumes this exact-material callback; the browser verification
    // also follows it through tab=assignments&materialId to the production destination.
    const onNavigateToMaterial = vi.fn()
    fetchMock.mockImplementation(async (url: string) => {
      if (url.includes('/materials')) {
        materialReads += 1
        if (materialReads === 1) return { ok: false, status: 500, json: async () => ({ error: 'Unavailable' }) }
        return { ok: true, json: async () => ({ materials: [{ id: 'reading', is_draft: false, released_at: '2025-01-01T12:00:00Z' }, { id: 'future', is_draft: false, released_at: '2099-01-01T12:00:00Z' }, { id: 'draft', is_draft: true, released_at: null }] }) }
      }
      return { ok: true, json: async () => ({ lesson_plans: [], max_date: null, assignments: [], announcements: [] }) }
    })
    render(<StudentLessonCalendarTab showTests={false} classroom={classroom} onNavigateToMaterial={onNavigateToMaterial} />, { wrapper: Wrapper })
    await screen.findByRole('button', { name: 'Retry materials' })
    expect(screen.getByTestId('lesson-calendar')).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Retry materials' }))
    fireEvent.click(await screen.findByRole('button', { name: 'Open reading' }))
    expect(onNavigateToMaterial).toHaveBeenCalledWith('reading')
    expect(screen.getByTestId('lesson-calendar')).toHaveAttribute('data-material-ids', 'reading')
    expect(materialReads).toBe(2)
  })

  it('refreshes materials only for the current classroom update event', async () => {
    let reads = 0
    fetchMock.mockImplementation(async (url: string) => {
      if (url.includes('/materials')) return { ok: true, json: async () => ({ materials: [{ id: `material-${++reads}`, is_draft: false, released_at: null, created_at: '2025-01-01T12:00:00Z' }] }) }
      return { ok: true, json: async () => ({ lesson_plans: [], max_date: null, assignments: [], announcements: [] }) }
    })
    render(<StudentLessonCalendarTab classroom={classroom} showTests={false} />, { wrapper: Wrapper })
    await waitFor(() => expect(screen.getByTestId('lesson-calendar')).toHaveAttribute('data-material-ids', 'material-1'))
    act(() => window.dispatchEvent(new CustomEvent('pika:classworkMaterialsUpdated', { detail: { classroomId: 'other' } })))
    expect(reads).toBe(1)
    act(() => window.dispatchEvent(new CustomEvent('pika:classworkMaterialsUpdated', { detail: { classroomId: classroom.id } })))
    await waitFor(() => expect(screen.getByTestId('lesson-calendar')).toHaveAttribute('data-material-ids', 'material-2'))
  })

  it.each(['List', 'Grid'])('limits published post placement in %s without extending it for Test reminders', async (mode) => {
    const announcement = { is_draft: false, published_at: '2025-01-01T12:00:00Z', scheduled_for: null, created_at: '2025-01-01T12:00:00Z' }
    const material = { is_draft: false, released_at: '2025-01-01T12:00:00Z', created_at: '2025-01-01T12:00:00Z' }
    fetchMock.mockImplementation(async (url: string) => ({ ok: true, json: async () => {
      if (url.includes('lesson-plans')) return { lesson_plans: [], max_date: '2090-01-06' }
      if (url.includes('/tests?')) return { tests: [{ id: 'future-test', test_date: '2091-01-01' }] }
      if (url.includes('/announcements')) return { announcements: [
        { ...announcement, id: 'within', posted_on: '2090-01-06' },
        { ...announcement, id: 'beyond', posted_on: '2090-01-07' },
        { ...announcement, id: 'scheduled', posted_on: '2090-01-05', scheduled_for: '2099-01-01T12:00:00Z' },
      ] }
      if (url.includes('/materials')) return { materials: [
        { ...material, id: 'within', posted_on: '2090-01-06' },
        { ...material, id: 'beyond', posted_on: '2090-01-07' },
        { ...material, id: 'scheduled', posted_on: '2090-01-05', released_at: '2099-01-01T12:00:00Z' },
      ] }
      return { assignments: [] }
    } }))
    render(<StudentLessonCalendarTab classroom={classroom} />, { wrapper: Wrapper })
    await waitFor(() => expect(screen.getByTestId('lesson-calendar')).toHaveAttribute('data-test-ids', 'future-test'))
    fireEvent.click(screen.getByRole('button', { name: mode, exact: true }))
    expect(screen.getByTestId('lesson-calendar')).toHaveAttribute('data-announcement-ids', 'within')
    expect(screen.getByTestId('lesson-calendar')).toHaveAttribute('data-material-ids', 'within')
  })

  it('withholds posts while the horizon is pending or failed and restores them after retry', async () => {
    let resolveHorizon!: (value: any) => void
    let horizonReads = 0
    fetchMock.mockImplementation((url: string) => {
      if (url.includes('lesson-plans')) {
        horizonReads += 1
        if (horizonReads === 1) return new Promise(resolve => { resolveHorizon = resolve })
        return Promise.resolve({ ok: true, json: async () => ({ lesson_plans: [], max_date: null }) })
      }
      return Promise.resolve({ ok: true, json: async () => ({
        announcements: [{ id: 'published', created_at: '2025-01-01T12:00:00Z' }],
        materials: [{ id: 'published', is_draft: false, released_at: null, created_at: '2025-01-01T12:00:00Z' }],
        assignments: [],
      }) })
    })
    render(<StudentLessonCalendarTab classroom={classroom} showTests={false} />, { wrapper: Wrapper })
    await screen.findByTestId('lesson-calendar')
    expect(screen.getByTestId('lesson-calendar')).toHaveAttribute('data-announcement-ids', '')
    expect(screen.getByTestId('lesson-calendar')).toHaveAttribute('data-material-ids', '')
    await act(async () => { resolveHorizon({ ok: false, json: async () => ({ error: 'Unavailable' }) }) })
    const retry = await screen.findByRole('button', { name: 'Retry lesson plans' })
    expect(screen.getByTestId('lesson-calendar')).toHaveAttribute('data-announcement-ids', '')
    expect(screen.getByTestId('lesson-calendar')).toHaveAttribute('data-material-ids', '')
    fireEvent.click(retry)
    await waitFor(() => expect(screen.getByTestId('lesson-calendar')).toHaveAttribute('data-material-ids', 'published'))
    expect(screen.getByTestId('lesson-calendar')).toHaveAttribute('data-announcement-ids', 'published')
  })

  it('does not mistake a missing horizon field for unrestricted visibility', async () => {
    fetchMock.mockResolvedValue({ ok: true, json: async () => ({
      lesson_plans: [], assignments: [],
      announcements: [{ id: 'published', created_at: '2025-01-01T12:00:00Z' }],
      materials: [{ id: 'published', is_draft: false, released_at: null, created_at: '2025-01-01T12:00:00Z' }],
    }) })
    render(<StudentLessonCalendarTab classroom={classroom} showTests={false} />, { wrapper: Wrapper })
    await screen.findByTestId('lesson-calendar')
    expect(screen.getByTestId('lesson-calendar')).toHaveAttribute('data-announcement-ids', '')
    expect(screen.getByTestId('lesson-calendar')).toHaveAttribute('data-material-ids', '')
  })

})
