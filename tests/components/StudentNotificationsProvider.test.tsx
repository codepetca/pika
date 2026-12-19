import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { render, waitFor, act } from '@testing-library/react'
import {
  StudentNotificationsProvider,
  useStudentNotifications,
} from '@/components/StudentNotificationsProvider'
import { invalidateCachedJSONMatching } from '@/lib/request-cache'
import { DEFAULT_CLASSROOM_FEATURE_VISIBILITY } from '@/lib/classroom-feature-visibility'

function notificationFetchCalls(fetchMock: ReturnType<typeof vi.fn>) {
  return fetchMock.mock.calls.filter(
    ([url]: [string]) => typeof url === 'string' && url.includes('/api/student/notifications')
  )
}

describe('StudentNotificationsProvider', () => {
  let fetchMock: ReturnType<typeof vi.fn>

  function mockNotificationsResponse() {
    fetchMock.mockResolvedValueOnce({
      ok: true,
      json: async () => ({
        hasTodayEntry: true,
        unviewedAssignmentsCount: 0,
        activeTestsCount: 0,
        unreadAnnouncementsCount: 0,
      }),
    })
  }

  function NotificationProbe() {
    const notifications = useStudentNotifications()
    return (
      <button
        type="button"
        onClick={() => notifications?.decrementActiveTestsCount()}
      >
        tests:{notifications?.activeTestsCount ?? 0}
      </button>
    )
  }

  function RefreshProbe() {
    const notifications = useStudentNotifications()
    return (
      <button type="button" onClick={() => void notifications?.refresh()}>
        tests:{notifications?.activeTestsCount ?? 0}
      </button>
    )
  }

  beforeEach(() => {
    fetchMock = vi.fn()
    vi.stubGlobal('fetch', fetchMock)
  })

  afterEach(() => {
    invalidateCachedJSONMatching('student-notifications:')
    vi.unstubAllGlobals()
    vi.restoreAllMocks()
  })

  it('fetches notifications once on mount', async () => {
    mockNotificationsResponse()
    render(
      <StudentNotificationsProvider classroomId="c1">
        <div />
      </StudentNotificationsProvider>
    )

    await waitFor(() => {
      expect(notificationFetchCalls(fetchMock)).toHaveLength(1)
    })
  })

  it('deduplicates simultaneous same-classroom notification reads', async () => {
    let resolveFetch: (value: Response) => void = () => {}
    fetchMock.mockReturnValueOnce(
      new Promise<Response>((resolve) => {
        resolveFetch = resolve
      }),
    )

    render(
      <>
        <StudentNotificationsProvider classroomId="c1">
          <div />
        </StudentNotificationsProvider>
        <StudentNotificationsProvider classroomId="c1">
          <div />
        </StudentNotificationsProvider>
      </>
    )

    await waitFor(() => {
      expect(notificationFetchCalls(fetchMock)).toHaveLength(1)
    })

    await act(async () => {
      resolveFetch({
        ok: true,
        json: async () => ({
          hasTodayEntry: true,
          unviewedAssignmentsCount: 0,
          activeTestsCount: 0,
          unreadAnnouncementsCount: 0,
        }),
      } as Response)
    })
  })

  it('bypasses cached notifications on explicit refresh', async () => {
    fetchMock
      .mockResolvedValueOnce({
        ok: true,
        json: async () => ({
          hasTodayEntry: true,
          unviewedAssignmentsCount: 0,
          activeTestsCount: 2,
          unreadAnnouncementsCount: 0,
        }),
      })
      .mockResolvedValueOnce({
        ok: true,
        json: async () => ({
          hasTodayEntry: true,
          unviewedAssignmentsCount: 0,
          activeTestsCount: 1,
          unreadAnnouncementsCount: 0,
        }),
      })

    render(
      <StudentNotificationsProvider classroomId="c1">
        <RefreshProbe />
      </StudentNotificationsProvider>
    )

    await waitFor(() => {
      expect(document.body).toHaveTextContent('tests:2')
    })

    await act(async () => {
      document.querySelector('button')?.dispatchEvent(
        new MouseEvent('click', { bubbles: true })
      )
    })

    await waitFor(() => {
      expect(notificationFetchCalls(fetchMock)).toHaveLength(2)
      expect(document.body).toHaveTextContent('tests:1')
    })
  })

  it('refreshes on focus at most once per two minutes, including after the cache expires', async () => {
    const start = Date.now()
    const clock = vi.spyOn(Date, 'now').mockReturnValue(start)
    mockNotificationsResponse()
    mockNotificationsResponse()
    await act(async () => {
      render(
        <StudentNotificationsProvider classroomId="c1">
          <div />
        </StudentNotificationsProvider>
      )
    })

    const focusAt = async (elapsedMs: number) => {
      clock.mockReturnValue(start + elapsedMs)
      await act(async () => { window.dispatchEvent(new Event('focus')) })
    }
    await focusAt(0)
    await focusAt(31_000)
    await focusAt(119_999)
    expect(notificationFetchCalls(fetchMock)).toHaveLength(1)
    await focusAt(120_000)
    expect(notificationFetchCalls(fetchMock)).toHaveLength(2)
    await focusAt(239_999)
    expect(notificationFetchCalls(fetchMock)).toHaveLength(2)
  })

  it('limits failed focus retries while letting an explicit refresh recover immediately', async () => {
    const start = Date.now()
    const clock = vi.spyOn(Date, 'now').mockReturnValue(start)
    const logged = vi.spyOn(console, 'error').mockImplementation(() => {})
    mockNotificationsResponse()
    fetchMock.mockRejectedValueOnce(new Error('offline'))
    mockNotificationsResponse()
    const view = render(
      <StudentNotificationsProvider classroomId="c1">
        <RefreshProbe />
      </StudentNotificationsProvider>
    )
    await act(async () => {})
    clock.mockReturnValue(start + 120_000)
    await act(async () => { window.dispatchEvent(new Event('focus')) })
    expect(logged).toHaveBeenCalledOnce()
    clock.mockReturnValue(start + 150_000)
    await act(async () => { window.dispatchEvent(new Event('focus')) })
    expect(notificationFetchCalls(fetchMock)).toHaveLength(2)
    await act(async () => { view.getByRole('button').click() })
    expect(notificationFetchCalls(fetchMock)).toHaveLength(3)
  })

  it('decrements one active test notification after a submission', async () => {
    fetchMock.mockResolvedValueOnce({
      ok: true,
      json: async () => ({
        hasTodayEntry: true,
        unviewedAssignmentsCount: 0,
        activeTestsCount: 2,
        unreadAnnouncementsCount: 0,
      }),
    })

    render(
      <StudentNotificationsProvider classroomId="c1">
        <NotificationProbe />
      </StudentNotificationsProvider>
    )

    await waitFor(() => {
      expect(document.body).toHaveTextContent('tests:2')
    })

    act(() => {
      document.querySelector('button')?.dispatchEvent(
        new MouseEvent('click', { bubbles: true })
      )
    })

    expect(document.body).toHaveTextContent('tests:1')
  })

  it('suppresses counts for features hidden by the classroom', async () => {
    fetchMock.mockResolvedValueOnce({
      ok: true,
      json: async () => ({
        hasTodayEntry: true,
        unviewedAssignmentsCount: 4,
        activeTestsCount: 3,
        unreadAnnouncementsCount: 2,
      }),
    })

    render(
      <StudentNotificationsProvider
        classroomId="c1"
        featureVisibility={{ ...DEFAULT_CLASSROOM_FEATURE_VISIBILITY, tests: false }}
      >
        <NotificationProbe />
      </StudentNotificationsProvider>,
    )

    await waitFor(() => {
      expect(document.body).toHaveTextContent('tests:0')
      expect(notificationFetchCalls(fetchMock)).toHaveLength(1)
    })
  })

  it('invalidates cached notifications after local count updates', async () => {
    fetchMock.mockResolvedValueOnce({
      ok: true,
      json: async () => ({
        hasTodayEntry: true,
        unviewedAssignmentsCount: 0,
        activeTestsCount: 2,
        unreadAnnouncementsCount: 0,
      }),
    })

    const { unmount } = render(
      <StudentNotificationsProvider classroomId="c1">
        <NotificationProbe />
      </StudentNotificationsProvider>
    )

    await waitFor(() => {
      expect(document.body).toHaveTextContent('tests:2')
    })

    act(() => {
      document.querySelector('button')?.dispatchEvent(
        new MouseEvent('click', { bubbles: true })
      )
    })

    expect(document.body).toHaveTextContent('tests:1')
    unmount()

    fetchMock.mockResolvedValueOnce({
      ok: true,
      json: async () => ({
        hasTodayEntry: true,
        unviewedAssignmentsCount: 0,
        activeTestsCount: 1,
        unreadAnnouncementsCount: 0,
      }),
    })

    render(
      <StudentNotificationsProvider classroomId="c1">
        <NotificationProbe />
      </StudentNotificationsProvider>
    )

    await waitFor(() => {
      expect(notificationFetchCalls(fetchMock)).toHaveLength(2)
      expect(document.body).toHaveTextContent('tests:1')
    })
  })
})
