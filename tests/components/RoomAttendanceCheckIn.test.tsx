import { act, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, expect, it, vi } from 'vitest'
import { RoomAttendanceCheckIn } from '@/app/attendance/room/[roomId]/RoomAttendanceCheckIn'

const scan = {
  roomId: 'room1234567890123456',
  scanId: '30000000-0000-4000-8000-000000000003',
  mouse: <span data-testid="mouse" />,
}
const confirmed = {
  state: 'checked_in', title: 'You are checked in', description: 'Recorded.',
  studentId: '30000000-0000-4000-8000-000000000001',
  classroomId: '20000000-0000-4000-8000-000000000001',
  classroomName: 'ICS3U', occurrenceBinding: 'a'.repeat(32), attendanceStatus: 'present',
  classDate: '2026-10-19', recordedAt: '2026-10-19T17:31:00.000Z',
  serverNow: '2026-10-19T17:31:01.000Z', validUntil: '2026-10-20T04:00:00.000Z',
}

afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals() })

it('waits for explicit poster confirmation before sending a check-in', async () => {
  const fetcher = vi.fn().mockResolvedValue(Response.json({ results: [] }))
  vi.stubGlobal('fetch', fetcher)
  const user = userEvent.setup()
  render(<RoomAttendanceCheckIn {...scan} requireConfirmation />)
  expect(screen.getByRole('button', { name: 'Check in' })).toBeVisible()
  expect(fetcher).not.toHaveBeenCalled()
  await user.click(screen.getByRole('button', { name: 'Check in' }))
  await waitFor(() => expect(fetcher).toHaveBeenCalledTimes(1))
})

it('continues to automatically check in a live scan', async () => {
  const fetcher = vi.fn().mockResolvedValue(Response.json({ results: [] }))
  vi.stubGlobal('fetch', fetcher)
  render(<RoomAttendanceCheckIn {...scan} />)
  await waitFor(() => expect(fetcher).toHaveBeenCalledTimes(1))
})

it('shows the mouse while waiting and never links or shows a checkmark for a rejected scan', async () => {
  vi.useFakeTimers()
  let respond!: (response: Response) => void
  const fetcher = vi.fn(() => new Promise<Response>(resolve => { respond = resolve }))
  vi.stubGlobal('fetch', fetcher)
  render(<RoomAttendanceCheckIn {...scan} />)
  expect(screen.getByRole('heading', { name: 'Checking you in' })).toBeVisible()
  const status = screen.getByRole('status')
  expect(status).toHaveTextContent(/^Checking you in$/)
  expect(screen.queryByRole('progressbar')).toBeNull()
  expect(screen.getByTestId('mouse')).toBeVisible()
  expect(status.querySelector('.lucide-circle-check')).toBeNull()
  expect(screen.queryByRole('link')).toBeNull()
  act(() => { vi.advanceTimersByTime(14000) })
  expect(status).toHaveTextContent(/^Checking you in$/)
  expect(screen.getByTestId('mouse')).toBeVisible()
  expect(status.querySelector('.lucide-circle-check')).toBeNull()
  expect(screen.queryByRole('link')).toBeNull()
  expect(fetcher).toHaveBeenCalledTimes(1)
  await act(async () => respond(Response.json({ results: [{ state: 'closed', title: 'Check-in is closed', description: 'Ask your teacher.' }] })))
  expect(screen.getByRole('heading', { name: 'Check-in is closed' })).toBeVisible()
  expect(screen.queryByRole('progressbar')).toBeNull()
  act(() => { vi.advanceTimersByTime(10000) })
  expect(fetcher).toHaveBeenCalledTimes(1)
  expect(screen.queryByText('Checking you in')).toBeNull()
  expect(document.querySelector('.lucide-circle-check')).toBeNull()
  expect(screen.queryByRole('link')).toBeNull()
})

it('shows the checkmark, class and Toronto time as soon as check-in is confirmed', async () => {
  vi.useFakeTimers()
  vi.setSystemTime(new Date('2026-10-19T17:31:01.000Z'))
  vi.stubGlobal('fetch', vi.fn().mockResolvedValue(Response.json({ results: [confirmed] })))
  await act(async () => { render(<RoomAttendanceCheckIn {...scan} />) })
  expect(screen.getByText('You are checked in')).toBeVisible()
  expect(document.querySelector('.lucide-circle-check')).toBeInTheDocument()
  expect(screen.queryByText('Checking you in')).toBeNull()
  expect(screen.getByText('ICS3U')).toBeVisible()
  expect(screen.getByText('1:31 PM')).toHaveAttribute('datetime', confirmed.recordedAt)
  expect(screen.queryByRole('progressbar')).toBeNull()
  expect(screen.queryByText('Pika attendance')).toBeNull()
  expect(screen.queryByText('Back to classrooms')).toBeNull()
  expect(screen.getByRole('link', { name: 'Open ICS3U classroom' })).toHaveAttribute('href', `/classrooms/${confirmed.classroomId}?tab=today`)
  act(() => { window.dispatchEvent(new Event('pagehide')) })
  expect(screen.queryByRole('link')).toBeNull()
  expect(screen.getByRole('button', { name: 'Try again' })).toBeVisible()
})

it('keeps multiple confirmations separate and leaves a partial failure retryable', async () => {
  vi.useFakeTimers()
  vi.setSystemTime(new Date(confirmed.serverNow))
  const other = { ...confirmed, state: 'already_checked_in', classroomName: 'ICS4U', classroomId: '20000000-0000-4000-8000-000000000002' }
  const retry = { state: 'needs_staff', title: 'Could not confirm every class', description: 'Try again.' }
  vi.stubGlobal('fetch', vi.fn().mockResolvedValue(Response.json({ results: [confirmed, other, retry] })))
  await act(async () => { render(<RoomAttendanceCheckIn {...scan} />) })
  expect(screen.getAllByRole('link').map(link => link.getAttribute('href'))).toEqual([
    `/classrooms/${confirmed.classroomId}?tab=today`,
    `/classrooms/${other.classroomId}?tab=today`,
  ])
  expect(screen.getByRole('button', { name: 'Try again' })).toBeVisible()
})
