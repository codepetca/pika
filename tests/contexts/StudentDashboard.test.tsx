import { fireEvent, render, screen } from '@testing-library/react'
import { afterEach, expect, it, vi } from 'vitest'
import { ClassDaysProvider, useClassDaysContext } from '@/contexts/ClassDaysContext'
import { StudentNotificationsProvider, useStudentNotifications } from '@/components/StudentNotificationsProvider'
import { invalidateCachedJSONMatching } from '@/lib/request-cache'
import { studentLessonKey } from '@/lib/student-dashboard-client'

function Consumer() {
  const days = useClassDaysContext()
  const notifications = useStudentNotifications()
  return <>
    <button onClick={days.refresh}>days {days.classDays.length}</button>
    <button onClick={notifications?.refresh}>tests {notifications?.activeTestsCount}</button>
    <button onClick={notifications?.markAnnouncementsRead}>unread {notifications?.unreadAnnouncementsCount}</button>
  </>
}

function providers(actor: string) {
  return <ClassDaysProvider classroomId="room" dashboardActorId={actor}>
    <StudentNotificationsProvider classroomId="room"><Consumer /></StudentNotificationsProvider>
  </ClassDaysProvider>
}

const notifications = { hasTodayEntry: true, unviewedAssignmentsCount: 0, activeTestsCount: 2 }
const snapshot = { schedule: { class_days: [{}] }, notifications }

afterEach(() => {
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
  invalidateCachedJSONMatching('')
})

it('combines initial misses, scopes reuse to one actor and keeps explicit refresh independent', async () => {
  const request = vi.fn(async () => Response.json(snapshot))
  vi.stubGlobal('fetch', request)
  const view = render(providers('first'))
  await screen.findByText('days 1')
  await screen.findByText('tests 2')
  expect(request).toHaveBeenCalledTimes(1)
  expect(request).toHaveBeenCalledWith('/api/student/classrooms/room/dashboard', {
    headers: { 'x-pika-expected-user': 'first' }, cache: 'no-store',
  })
  view.rerender(providers('second'))
  await screen.findByText('days 1')
  expect(request).toHaveBeenCalledTimes(2)
  expect(studentLessonKey('room', 'a', 'b', 'first')).not.toBe(studentLessonKey('room', 'a', 'b', 'second'))

  request.mockResolvedValueOnce(Response.json({ class_days: [{}, {}] }))
  fireEvent.click(screen.getByText('days 1'))
  await screen.findByText('days 2')
  expect(request).toHaveBeenLastCalledWith('/api/classrooms/room/class-days', { headers: { 'x-pika-expected-user': 'second' }, cache: 'no-store' })
  request.mockResolvedValueOnce(Response.json({ ...notifications, activeTestsCount: 1 }))
  fireEvent.click(screen.getByText('tests 2'))
  await screen.findByText('tests 1')
  expect(request).toHaveBeenLastCalledWith('/api/student/notifications?classroom_id=room', { headers: { 'x-pika-expected-user': 'second' }, cache: 'no-store' })
})

it('reuses the schedule at 30 seconds without extending notification freshness or the 60 second cap', async () => {
  const now = Date.now()
  const clock = vi.spyOn(Date, 'now').mockReturnValue(now)
  const request = vi.fn(async () => Response.json(snapshot))
  vi.stubGlobal('fetch', request)
  const first = render(providers('first'))
  await screen.findByText('days 1')
  first.unmount()
  clock.mockReturnValue(now + 30_000)
  request.mockResolvedValueOnce(Response.json(notifications))
  const second = render(providers('first'))
  await screen.findByText('tests 2')
  expect(request).toHaveBeenLastCalledWith('/api/student/notifications?classroom_id=room', { headers: { 'x-pika-expected-user': 'first' }, cache: 'no-store' })
  second.unmount()
  clock.mockReturnValue(now + 61_000)
  render(providers('first'))
  await screen.findByText('days 1')
  expect(request).toHaveBeenCalledTimes(3)
  expect(request).toHaveBeenLastCalledWith('/api/student/classrooms/room/dashboard', expect.anything())
})

it.each(['tests 0', 'unread 0'])('prevents late paired counts from undoing %s', async action => {
  let finish!: (response: Response) => void
  const request = vi.fn(() => new Promise<Response>(resolve => { finish = resolve }))
  vi.stubGlobal('fetch', request)
  render(providers('first'))
  await vi.waitFor(() => expect(request).toHaveBeenCalledTimes(1))
  request.mockResolvedValueOnce(Response.json({ ...notifications, activeTestsCount: 1 }))
  fireEvent.click(screen.getByText(action))
  await screen.findByText('tests 1')
  finish(Response.json({ ...snapshot, notifications: { ...notifications, unreadAnnouncementsCount: 3 } }))
  await screen.findByText('days 1')
  expect(screen.getByText('unread 0')).toBeTruthy()
  expect(screen.getByText('tests 1')).toBeTruthy()
})

it('retries only the stalled counts and leaves Daily ready', async () => {
  const request = vi.fn().mockResolvedValueOnce(Response.json({ ...snapshot, notifications: null }))
    .mockResolvedValueOnce(Response.json(notifications))
  vi.stubGlobal('fetch', request)
  render(providers('first'))
  await screen.findByText('days 1')
  await screen.findByText('tests 2')
  expect(request).toHaveBeenCalledTimes(2)
  expect(request).toHaveBeenLastCalledWith('/api/student/notifications?classroom_id=room', {
    headers: { 'x-pika-expected-user': 'first' }, cache: 'no-store',
  })
})
