import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { TeacherToday } from '@/app/classrooms/TeacherToday'
import { TeacherTodayPeriods } from '@/app/classrooms/TeacherTodayPeriods'
import { TeacherHomeSwitcher } from '@/app/classrooms/TeacherHomeSwitcher'
import { TooltipProvider } from '@/ui'
import type { TeacherToday as TodayData, TeacherTodayRoom } from '@/lib/server/teacher-today'

const router = vi.hoisted(() => ({ refresh: vi.fn() }))
const clock = vi.hoisted(() => ({ today: '2026-12-27' }))
vi.mock('next/navigation', () => ({ useRouter: () => router }))
vi.mock('@/hooks/use-toronto-today', () => ({ useTorontoToday: () => clock.today }))
vi.mock('@/lib/teacher-follow-up-client', () => ({ loadFollowUpSummary: vi.fn().mockResolvedValue({ count: 0, drafts: [] }) }))
vi.mock('@/app/classrooms/TeacherFollowUp', () => ({ TeacherFollowUp: ({ onClose }: { onClose: () => void }) => <button onClick={onClose}>Close follow up</button> }))

const userId = '11111111-1111-4111-8111-111111111111'
const roomId = '22222222-2222-4222-8222-222222222222'
const room = (overrides: Partial<TeacherTodayRoom> = {}): TeacherTodayRoom => ({
  id: roomId, title: 'Algebra', theme: 'blue', tabs: ['daily', 'assignments', 'tests', 'calendar'],
  classDay: true, lesson: 'Synthetic lesson', assignments: [], tests: [], partial: false, limited: false, unavailable: [], ...overrides,
})
const data = (rooms: TeacherTodayRoom[], extra: Partial<TodayData> = {}): TodayData => ({ date: '2026-12-27', rooms, partial: false, limited: false, unavailable: false, ...extra })
const show = (value: TodayData) => render(<TooltipProvider><TeacherToday data={value} userId={userId} /></TooltipProvider>)

beforeEach(() => { vi.setSystemTime(new Date('2026-12-27T17:00:00Z')) })
afterEach(() => {
  vi.useRealTimers()
  clock.today = '2026-12-27'
  localStorage.clear()
  document.cookie = `pika-teacher-home-${userId}=; Path=/; Max-Age=0`
  document.cookie = 'pika-teacher-home-other=; Path=/; Max-Age=0'
  window.history.replaceState({}, '', '/')
})

describe('Teacher Today', () => {
  it('orders class days first, links to exact items, and discloses remaining items', () => {
    show(data([
      room({ id: '33333333-3333-4333-8333-333333333333', title: 'Quiet', classDay: false, lesson: null }),
      room({ assignments: [{ id: 'a/b', title: 'Assignment', due_at: '2026-12-27T17:00:00Z', draft: true }, { id: 'second', title: 'Second', due_at: '2026-12-27T18:00:00Z', draft: false }], tests: [{ id: 'test id', title: 'Test', status: 'open' }] }),
    ]))
    const sections = document.querySelectorAll('section')
    expect(within(sections[0]).getByRole('link', { name: 'Algebra' })).toBeInTheDocument()
    expect(screen.getByRole('link', { name: /Assignment Due 12:00 PM Draft/ })).toHaveAttribute('href', `/classrooms/${roomId}?tab=assignments&assignmentId=a%2Fb`)
    expect(screen.getByRole('link', { name: 'Daily for Algebra' })).toHaveAttribute('href', `/classrooms/${roomId}?tab=daily`)
    const disclosure = screen.getByText('More (1)').closest('details')!
    expect(disclosure).not.toHaveAttribute('open')
    fireEvent.click(within(disclosure).getByText('More (1)'))
    expect(disclosure).toHaveAttribute('open')
    expect(within(disclosure).getByRole('link', { name: 'Test Open' })).toHaveAttribute('href', `/classrooms/${roomId}?tab=tests&testId=test%20id`)
  })

  it('opens a named lesson in Calendar and offers a Daily shortcut', () => {
    show(data([room()]))
    expect(screen.getByRole('link', { name: 'Synthetic lesson' })).toHaveAttribute('href', `/classrooms/${roomId}?tab=calendar`)
    expect(screen.getByRole('link', { name: 'Daily for Algebra' })).toHaveAttribute('href', `/classrooms/${roomId}?tab=daily`)
    expect(screen.queryByRole('link', { name: 'Calendar for Algebra' })).not.toBeInTheDocument()
  })

  it('keeps the Daily row and Calendar shortcut when there is no lesson', () => {
    show(data([room({ lesson: null })]))
    expect(screen.getByRole('link', { name: 'Daily · No lesson planned' })).toHaveAttribute('href', `/classrooms/${roomId}?tab=daily`)
    expect(screen.getByRole('link', { name: 'Calendar for Algebra' })).toHaveAttribute('href', `/classrooms/${roomId}?tab=calendar`)
  })

  it('opens Daily when Calendar is unavailable', () => {
    show(data([room({ tabs: ['daily', 'assignments', 'tests'] })]))
    expect(screen.getByRole('link', { name: 'Daily · Synthetic lesson' })).toHaveAttribute('href', `/classrooms/${roomId}?tab=daily`)
    expect(screen.queryByRole('link', { name: 'Calendar for Algebra' })).not.toBeInTheDocument()
    expect(document.querySelector('a[href$="?tab=calendar"]')).not.toBeInTheDocument()
  })

  it('keeps full long labels accessible while limiting their visible lines', () => {
    const title = 'LongTitle'.repeat(30)
    const lesson = 'LongLesson'.repeat(30)
    const assignment = 'LongAssignment'.repeat(30)
    show(data([room({ title, lesson, assignments: [{ id: 'a', title: assignment, due_at: '2026-12-27T17:00:00Z', draft: true }] })]))
    for (const text of [title, lesson, assignment]) {
      expect(screen.getByText(text)).toHaveClass('line-clamp-2', 'break-words')
      expect(screen.getByText(text).closest('a')).toHaveAccessibleName(expect.stringContaining(text))
    }
  })

  it('resumes only an available saved tab and falls back to daily', () => {
    localStorage.setItem(`pika:teacher-tab:${userId}:${roomId}`, 'tests')
    show(data([room()]))
    const link = screen.getByRole('link', { name: 'Algebra' })
    expect(link).toHaveAttribute('href', `/classrooms/${roomId}?tab=tests`)
    localStorage.setItem(`pika:teacher-tab:${userId}:${roomId}`, 'settings')
    fireEvent.mouseDown(link)
    expect(link).toHaveAttribute('href', `/classrooms/${roomId}?tab=daily`)
  })

  it('defers the Toronto midnight refresh while Follow up is open', async () => {
    router.refresh.mockClear()
    const view = render(<TooltipProvider><TeacherToday data={data([room()])} userId={userId} followUpEnabled /></TooltipProvider>)
    fireEvent.click(screen.getByRole('button', { name: /Follow up/ }))
    vi.setSystemTime(new Date('2026-12-28T05:01:00Z'))
    clock.today = '2026-12-28'
    view.rerender(<TooltipProvider><TeacherToday data={data([room()])} userId={userId} followUpEnabled /></TooltipProvider>)
    fireEvent(document, new Event('visibilitychange'))
    expect(router.refresh).not.toHaveBeenCalled()
    fireEvent.click(screen.getByRole('button', { name: 'Close follow up' }))
    await waitFor(() => expect(router.refresh).toHaveBeenCalled())
  })

  it('shows the dated snapshot during clock skew and retries refresh only a bounded number of times', () => {
    vi.useFakeTimers()
    router.refresh.mockClear()
    const view = show(data([room()], { date: '2026-12-26' }))
    expect(screen.getByRole('link', { name: 'Algebra' })).toBeInTheDocument()
    expect(router.refresh).toHaveBeenCalledTimes(1)
    act(() => vi.advanceTimersByTime(180_000))
    expect(router.refresh).toHaveBeenCalledTimes(4)
    view.unmount()
    vi.useRealTimers()
  })

  it('distinguishes empty from incomplete data and preserves long accessible names', () => {
    const { rerender } = show(data([]))
    expect(screen.getByText('No classrooms yet')).toBeInTheDocument()
    rerender(<TooltipProvider><TeacherToday data={data([], { limited: true })} userId={userId} /></TooltipProvider>)
    expect(screen.queryByText('No classrooms yet')).not.toBeInTheDocument()
    expect(screen.getByRole('status')).toHaveTextContent('classrooms or items may be missing')
    const long = 'Synthetic'.repeat(40)
    rerender(<TooltipProvider><TeacherToday data={data([room({ title: long, lesson: long, partial: true, unavailable: ['plans'] })], { partial: true })} userId={userId} /></TooltipProvider>)
    expect(screen.getByRole('link', { name: long })).toHaveTextContent(long)
    expect(screen.getByText('Daily · Lesson unavailable')).toBeInTheDocument()
    expect(screen.getByRole('status')).toBeInTheDocument()
  })
})

describe('Teacher home switcher', () => {
  it('labels the selected control and saves only an explicit view for that user', () => {
    document.cookie = 'pika-teacher-home-other=classrooms; Path=/'
    window.history.replaceState({}, '', '/classrooms?view=today')
    render(<TeacherHomeSwitcher userId={userId} view="today" />)
    expect(screen.getByRole('button', { name: 'Today' })).toHaveAttribute('aria-pressed', 'true')
    expect(screen.getByRole('button', { name: 'Classrooms' })).toHaveAttribute('aria-pressed', 'false')
    expect(document.cookie).not.toContain(`pika-teacher-home-${userId}=`)
    fireEvent.click(screen.getByRole('button', { name: 'Today' }))
    expect(document.cookie).toContain(`pika-teacher-home-${userId}=today`)
    expect(document.cookie).toContain('pika-teacher-home-other=classrooms')
  })

  it('saves a changed selection when activated', () => {
    render(<TeacherHomeSwitcher userId={userId} view="today" />)
    const navigationWarning = vi.spyOn(console, 'error').mockImplementation(() => {})
    fireEvent.click(screen.getByRole('button', { name: 'Classrooms' }))
    expect(document.cookie).toContain(`pika-teacher-home-${userId}=classrooms`)
    navigationWarning.mockRestore()
  })

  it.each(['/classrooms?view=today&tab=daily', '/classrooms?view=today&view=today', '/classrooms?tab=daily'])('ignores ordinary or ambiguous query %s', url => {
    window.history.replaceState({}, '', url)
    render(<TeacherHomeSwitcher userId={userId} view="today" />)
    expect(document.cookie).not.toContain(`pika-teacher-home-${userId}=`)
  })
})

describe('device periods preview', () => {
  it('sets up a split period and preserves each classroom action', () => {
    const otherId = '33333333-3333-4333-8333-333333333333'
    render(<TooltipProvider><TeacherToday data={data([room(), room({ id: otherId, title: 'Geometry' })])} userId={userId} periodsEnabled /></TooltipProvider>)
    fireEvent.click(screen.getByRole('button', { name: 'Set periods' }))
    fireEvent.change(screen.getByLabelText('Period name'), { target: { value: 'P3' } })
    fireEvent.change(screen.getByLabelText('Start'), { target: { value: '10:15' } })
    fireEvent.change(screen.getByLabelText('End'), { target: { value: '11:30' } })
    fireEvent.click(screen.getByLabelText('Algebra'))
    fireEvent.click(screen.getByLabelText('Geometry'))
    fireEvent.click(screen.getByRole('button', { name: 'Save periods' }))
    expect(screen.getByRole('heading', { name: /P3/ })).toHaveTextContent('10:15 – 11:30 AM')
    expect(screen.getByRole('link', { name: 'Daily for Algebra' })).toHaveAttribute('href', `/classrooms/${roomId}?tab=daily`)
    expect(screen.getByRole('link', { name: 'Daily for Geometry' })).toHaveAttribute('href', `/classrooms/${otherId}?tab=daily`)
    expect(localStorage.getItem(`pika:teacher-periods:${userId}`)).not.toContain('Algebra')
    fireEvent.click(screen.getByRole('button', { name: 'Regular' }))
    expect(screen.getByRole('dialog', { name: 'Teaching periods' })).toBeVisible()
    expect(screen.getByText(/All scheduled classes/)).toBeVisible()
    expect(screen.getByText('Attendance hours stay the same.')).toBeVisible()
    fireEvent.click(screen.getByRole('button', { name: 'Short day' }))
    expect(screen.getByRole('button', { name: 'Apply for today' })).toBeDisabled()
    fireEvent.click(screen.getByRole('button', { name: 'Edit periods' }))
    fireEvent.click(screen.getByLabelText('Set short day hours'))
    fireEvent.change(screen.getByLabelText('Short day start'), { target: { value: '09:00' } })
    fireEvent.change(screen.getByLabelText('Short day end'), { target: { value: '09:30' } })
    fireEvent.click(screen.getByRole('button', { name: 'Save periods' }))
    fireEvent.click(screen.getByRole('button', { name: 'Regular' }))
    fireEvent.click(screen.getByRole('button', { name: 'Short day' }))
    fireEvent.click(screen.getByRole('button', { name: 'Apply for today' }))
    expect(screen.getByRole('button', { name: 'Short day' })).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Algebra' })).toBeInTheDocument()
  })

  it('preserves invalid drafts, edits one period at a time, and removes all periods', () => {
    const otherId = '33333333-3333-4333-8333-333333333333'
    render(<TooltipProvider><TeacherToday data={data([room(), room({ id: otherId, title: 'Geometry' })])} userId={userId} periodsEnabled /></TooltipProvider>)
    fireEvent.click(screen.getByRole('button', { name: 'Set periods' }))
    fireEvent.change(screen.getByLabelText('Period name'), { target: { value: 'Period 3' } })
    fireEvent.click(screen.getByRole('button', { name: 'Save periods' }))
    expect(screen.getByRole('alert')).toBeInTheDocument()
    expect(screen.getByLabelText('Period name')).toHaveValue('Period 3')
    fireEvent.change(screen.getByLabelText('Start'), { target: { value: '10:15' } })
    fireEvent.change(screen.getByLabelText('End'), { target: { value: '11:30' } })
    fireEvent.click(screen.getByLabelText('Algebra'))
    fireEvent.click(screen.getByRole('button', { name: 'Add period' }))
    expect(screen.getByRole('button', { name: /Period 3.*10:15/ })).toBeInTheDocument()
    expect(screen.queryByLabelText('Algebra')).not.toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Remove period' }))
    fireEvent.click(screen.getByRole('button', { name: 'Save periods' }))
    fireEvent.click(screen.getByRole('button', { name: 'Regular' }))
    fireEvent.click(screen.getByRole('button', { name: 'Edit periods' }))
    fireEvent.click(screen.getByRole('button', { name: 'Remove period' }))
    fireEvent.click(screen.getByRole('button', { name: 'Save periods' }))
    expect(screen.getByRole('button', { name: 'Set periods' })).toBeInTheDocument()
    expect(localStorage.getItem(`pika:teacher-periods:${userId}`)).toBeNull()
  })

  it('falls back from an ineligible saved short day and preserves it when editing', () => {
    const otherId = '33333333-3333-4333-8333-333333333333'
    const saved = { periods: [
      { name: 'Off', roomIds: [roomId], regular: { start: '09:00', end: '10:00' }, short: { start: '09:00', end: '09:30' } },
      { name: 'On', roomIds: [otherId], regular: { start: '10:00', end: '11:00' }, short: null },
    ], override: { date: '2026-12-27', schedule: 'short' } }
    localStorage.setItem(`pika:teacher-periods:${userId}`, JSON.stringify(saved))
    render(<TooltipProvider><TeacherToday data={data([room({ classDay: false }), room({ id: otherId, title: 'Geometry' })])} userId={userId} periodsEnabled /></TooltipProvider>)
    expect(screen.getByRole('heading', { name: /On/ })).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Algebra' })).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Regular' }))
    fireEvent.click(screen.getByRole('button', { name: 'Short day' }))
    expect(screen.getByText('No periods with short day hours meet today.')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Apply for today' })).toBeDisabled()
    fireEvent.click(screen.getByRole('button', { name: 'Edit periods' }))
    fireEvent.click(screen.getByRole('button', { name: 'Save periods' }))
    expect(JSON.parse(localStorage.getItem(`pika:teacher-periods:${userId}`)!).override).toEqual(saved.override)
  })

  it.each(['missing', 'unknown'] as const)('preserves short day through %s room data, a rename, and recovery', state => {
    const otherId = '33333333-3333-4333-8333-333333333333'
    const saved = { periods: [
      { name: 'Short', roomIds: [roomId], regular: { start: '09:00', end: '10:00' }, short: { start: '09:00', end: '09:30' } },
      { name: 'Other', roomIds: [otherId], regular: { start: '10:00', end: '11:00' }, short: null },
    ], override: { date: '2026-12-27', schedule: 'short' } }
    localStorage.setItem(`pika:teacher-periods:${userId}`, JSON.stringify(saved))
    const other = room({ id: otherId, title: 'Geometry' })
    const rooms = state === 'missing' ? [other] : [room({ classDay: 'unknown' }), other]
    const view = render(<TooltipProvider><TeacherToday data={data(rooms, { partial: true })} userId={userId} periodsEnabled /></TooltipProvider>)
    fireEvent.click(screen.getByRole('button', { name: 'Regular' }))
    fireEvent.click(screen.getByRole('button', { name: 'Edit periods' }))
    fireEvent.click(screen.getByRole('button', { name: /Other/ }))
    fireEvent.change(screen.getByLabelText('Period name'), { target: { value: 'Renamed' } })
    fireEvent.click(screen.getByRole('button', { name: 'Save periods' }))
    expect(JSON.parse(localStorage.getItem(`pika:teacher-periods:${userId}`)!).override).toEqual(saved.override)
    expect(screen.getByRole('button', { name: 'Regular' })).toBeInTheDocument()
    view.rerender(<TooltipProvider><TeacherToday data={data([room(), other])} userId={userId} periodsEnabled /></TooltipProvider>)
    expect(screen.getByRole('button', { name: 'Short day' })).toBeInTheDocument()
    expect(screen.getByRole('heading', { name: /Short/ })).toHaveTextContent('9:00 – 9:30 AM')
  })

  it('clears a saved short day when all short hours are removed', () => {
    const saved = { periods: [
      { name: 'First', roomIds: [roomId], regular: { start: '09:00', end: '10:00' }, short: { start: '09:00', end: '09:30' } },
    ], override: { date: '2026-12-27', schedule: 'short' } }
    localStorage.setItem(`pika:teacher-periods:${userId}`, JSON.stringify(saved))
    render(<TooltipProvider><TeacherToday data={data([room()])} userId={userId} periodsEnabled /></TooltipProvider>)
    fireEvent.click(screen.getByRole('button', { name: 'Short day' }))
    fireEvent.click(screen.getByRole('button', { name: 'Edit periods' }))
    fireEvent.click(screen.getByLabelText('Set short day hours'))
    fireEvent.click(screen.getByRole('button', { name: 'Save periods' }))
    expect(JSON.parse(localStorage.getItem(`pika:teacher-periods:${userId}`)!).override).toBeNull()
    expect(screen.getByRole('button', { name: 'Regular' })).toBeInTheDocument()
  })

  it('moves focus through editing, back, and escape', () => {
    const saved = { periods: [
      { name: 'First', roomIds: [roomId], regular: { start: '09:00', end: '10:00' }, short: null },
      { name: 'Second', roomIds: ['33333333-3333-4333-8333-333333333333'], regular: { start: '10:00', end: '11:00' }, short: null },
    ], override: null }
    localStorage.setItem(`pika:teacher-periods:${userId}`, JSON.stringify(saved))
    render(<TooltipProvider><TeacherToday data={data([room(), room({ id: saved.periods[1].roomIds[0], title: 'Geometry' })])} userId={userId} periodsEnabled /></TooltipProvider>)
    const trigger = screen.getByRole('button', { name: 'Regular' })
    trigger.focus()
    fireEvent.click(trigger)
    fireEvent.click(screen.getByRole('button', { name: 'Edit periods' }))
    expect(screen.getByLabelText('Period name')).toHaveFocus()
    fireEvent.click(screen.getByRole('button', { name: /Second/ }))
    expect(screen.getByLabelText('Period name')).toHaveFocus()
    fireEvent.click(screen.getByRole('button', { name: 'Add period' }))
    expect(screen.getByLabelText('Period name')).toHaveFocus()
    fireEvent.click(screen.getByRole('button', { name: 'Remove period' }))
    expect(screen.getByLabelText('Period name')).toHaveValue('Second')
    expect(screen.getByLabelText('Period name')).toHaveFocus()
    fireEvent.click(screen.getByRole('button', { name: /First/ }))
    fireEvent.click(screen.getByRole('button', { name: 'Remove period' }))
    expect(screen.getByLabelText('Period name')).toHaveValue('Second')
    expect(screen.getByLabelText('Period name')).toHaveFocus()
    fireEvent.click(screen.getByRole('button', { name: 'Remove period' }))
    expect(screen.getByRole('button', { name: 'Add period' })).toHaveFocus()
    fireEvent.click(screen.getByRole('button', { name: 'Back' }))
    expect(screen.getByRole('button', { name: 'Edit periods' })).toHaveFocus()
    fireEvent.keyDown(document, { key: 'Escape' })
    expect(trigger).toHaveFocus()
  })

  it('updates at real minute boundaries and resynchronizes after visibility changes', () => {
    vi.useFakeTimers()
    vi.setSystemTime(new Date('2026-12-27T14:59:50Z'))
    localStorage.setItem(`pika:teacher-periods:${userId}`, JSON.stringify({ periods: [{ name: 'First', roomIds: [roomId], regular: { start: '10:00', end: '11:00' }, short: null }], override: null }))
    const view = render(<TooltipProvider><TeacherTodayPeriods userId={userId} date="2026-12-27" rooms={[room()]} renderRoom={item => <span key={item.id}>{item.title}</span>} /></TooltipProvider>)
    expect(screen.getByText('Up next')).toBeInTheDocument()
    act(() => vi.advanceTimersByTime(10_000))
    expect(screen.getByText('Now')).toBeInTheDocument()
    act(() => { vi.setSystemTime(new Date('2026-12-27T16:00:15Z')); fireEvent(document, new Event('visibilitychange')) })
    expect(screen.queryByText('Now')).not.toBeInTheDocument()
    view.unmount()
    expect(vi.getTimerCount()).toBe(0)
    vi.useRealTimers()
  })

  it('hides period setup when disabled or there are no authorized classrooms', () => {
    const view = show(data([room()]))
    expect(screen.queryByRole('button', { name: 'Set periods' })).not.toBeInTheDocument()
    view.rerender(<TooltipProvider><TeacherToday data={data([])} userId={userId} periodsEnabled /></TooltipProvider>)
    expect(screen.queryByRole('button', { name: 'Set periods' })).not.toBeInTheDocument()
  })

})

describe('account periods', () => {
  const revision = 'a'.repeat(64)
  const newerRevision = 'b'.repeat(64)
  const schedule = (name: string) => ({ periods: [{ name, roomIds: [roomId], regular: { start: '09:00', end: '10:00' }, short: null }], override: null })
  const response = (value: unknown, status = 200) => ({ ok: status === 200, status, json: async () => value })
  const openEditor = async () => {
    fireEvent.click(await screen.findByRole('button', { name: 'Regular' }))
    fireEvent.click(screen.getByRole('button', { name: 'Edit periods' }))
  }
  afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks() })

  it('blocks the launcher during a delayed retry and edits the latest revision', async () => {
    let finish!: (value: ReturnType<typeof response>) => void
    const fetcher = vi.fn().mockResolvedValueOnce(response({ revision, config: schedule('Original') }))
      .mockResolvedValueOnce(response({}, 503))
      .mockImplementationOnce(() => new Promise(resolve => { finish = resolve }))
      .mockResolvedValueOnce(response({ revision: newerRevision, config: schedule('Edited latest') }))
    vi.stubGlobal('fetch', fetcher)
    render(<TooltipProvider><TeacherTodayPeriods userId={userId} date="2026-12-27" rooms={[room()]} account renderRoom={item => <span key={item.id}>{item.title}</span>} /></TooltipProvider>)
    await screen.findByRole('button', { name: 'Regular' })
    fireEvent(document, new Event('visibilitychange'))
    await screen.findByText('Timetable unavailable.')
    fireEvent.click(screen.getByRole('button', { name: 'Retry' }))
    expect(screen.getByRole('button', { name: 'Regular' })).toBeDisabled()
    fireEvent.click(screen.getByRole('button', { name: 'Regular' }))
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    await act(async () => finish(response({ revision: newerRevision, config: schedule('Other edit') })))
    await openEditor()
    expect(screen.getByLabelText('Period name')).toHaveValue('Other edit')
    fireEvent.change(screen.getByLabelText('Period name'), { target: { value: 'Edited latest' } })
    fireEvent.click(screen.getByRole('button', { name: 'Save periods' }))
    await waitFor(() => expect(fetcher).toHaveBeenCalledTimes(4))
    expect(JSON.parse(fetcher.mock.calls[3][1].body).revision).toBe(newerRevision)
  })

  it('sends only the apply action and treats a stale day separately', async () => {
    const fetcher = vi.fn().mockResolvedValueOnce(response({ revision, config: schedule('Original') }))
      .mockResolvedValueOnce(response({}, 412))
    vi.stubGlobal('fetch', fetcher)
    render(<TooltipProvider><TeacherTodayPeriods userId={userId} date="2026-12-27" rooms={[room()]} account renderRoom={item => <span key={item.id}>{item.title}</span>} /></TooltipProvider>)
    fireEvent.click(await screen.findByRole('button', { name: 'Regular' }))
    fireEvent.click(screen.getByRole('button', { name: 'Apply for today' }))
    await screen.findByText('The day has changed. Close to refresh.')
    expect(JSON.parse(fetcher.mock.calls[1][1].body)).toEqual({ action: 'apply', revision, date: '2026-12-27', schedule: 'regular' })
    expect(screen.queryByText('Schedule changed on another device.')).not.toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Apply for today' })).toBeDisabled()
  })

  it('retries a full edit after a 412 with the same revision and a fresh Toronto date', async () => {
    const fetcher = vi.fn().mockResolvedValueOnce(response({ revision, config: schedule('Original') }))
      .mockResolvedValueOnce(response({}, 412)).mockResolvedValueOnce(response({}, 412))
      .mockResolvedValueOnce(response({ revision: newerRevision, config: schedule('Edited') }))
    vi.stubGlobal('fetch', fetcher)
    render(<TooltipProvider><TeacherTodayPeriods userId={userId} date="2026-12-27" rooms={[room()]} account renderRoom={item => <span key={item.id}>{item.title}</span>} /></TooltipProvider>)
    fireEvent.click(await screen.findByRole('button', { name: 'Regular' }))
    fireEvent.click(screen.getByRole('button', { name: 'Apply for today' }))
    await screen.findByText('The day has changed. Close to refresh.')
    expect(screen.getByRole('button', { name: 'Apply for today' })).toBeDisabled()
    fireEvent.click(screen.getByRole('button', { name: 'Edit periods' }))
    fireEvent.change(screen.getByLabelText('Period name'), { target: { value: 'Edited' } })
    fireEvent.click(screen.getByRole('button', { name: 'Save periods' }))
    await screen.findByText('Could not save. Try again.')
    expect(screen.getByLabelText('Period name')).toHaveValue('Edited')
    fireEvent.click(screen.getByRole('button', { name: 'Back' }))
    expect(screen.getByRole('button', { name: 'Apply for today' })).toBeDisabled()
    fireEvent.click(screen.getByRole('button', { name: 'Edit periods' }))
    fireEvent.change(screen.getByLabelText('Period name'), { target: { value: 'Edited' } })
    vi.setSystemTime(new Date('2026-12-28T05:01:00Z'))
    fireEvent.click(screen.getByRole('button', { name: 'Save periods' }))
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())
    expect(JSON.parse(fetcher.mock.calls[2][1].body)).toEqual({ revision, config: schedule('Edited'), date: '2026-12-27' })
    expect(JSON.parse(fetcher.mock.calls[3][1].body)).toEqual({ revision, config: schedule('Edited'), date: '2026-12-28' })
  })

  it('blocks writes when foreground data includes a room absent from page props', async () => {
    const missingId = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb'
    const updated = { ...schedule('Original'), periods: [{ ...schedule('Original').periods[0], roomIds: [roomId, missingId] }] }
    const fetcher = vi.fn().mockResolvedValueOnce(response({ revision, config: schedule('Original') }))
      .mockResolvedValueOnce(response({ revision: newerRevision, config: updated }))
    vi.stubGlobal('fetch', fetcher)
    const renderPeriods = (rooms: TeacherTodayRoom[]) => <TooltipProvider><TeacherTodayPeriods userId={userId} date="2026-12-27" rooms={rooms} account renderRoom={item => <span key={item.id}>{item.title}</span>} /></TooltipProvider>
    const view = render(renderPeriods([room()]))
    await screen.findByRole('button', { name: 'Regular' })
    fireEvent(document, new Event('visibilitychange'))
    expect(await screen.findByText('Classrooms changed.')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Regular' })).toBeDisabled()
    expect(screen.getByRole('button', { name: 'Refresh Today' })).toBeEnabled()
    expect(fetcher).toHaveBeenCalledTimes(2)
    view.rerender(renderPeriods([room(), room({ id: missingId.toUpperCase(), title: 'Geometry' })]))
    expect(screen.queryByText('Classrooms changed.')).not.toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Regular' })).toBeEnabled()
    expect(fetcher).toHaveBeenCalledTimes(2)
  })

  it('keeps an editor through midnight, saves hours for the new day and then refreshes', async () => {
    const initial = { ...schedule('Original'), override: { date: '2026-12-27', schedule: 'regular' } }
    const fetcher = vi.fn().mockResolvedValueOnce(response({ revision, config: initial }))
      .mockResolvedValueOnce(response({ revision: newerRevision, config: schedule('Edited') }))
    vi.stubGlobal('fetch', fetcher)
    router.refresh.mockClear()
    const view = render(<TooltipProvider><TeacherToday data={data([room()])} userId={userId} periodsEnabled accountTimetable /></TooltipProvider>)
    await openEditor()
    fireEvent.change(screen.getByLabelText('Period name'), { target: { value: 'Edited' } })
    vi.setSystemTime(new Date('2026-12-28T05:01:00Z'))
    clock.today = '2026-12-28'
    view.rerender(<TooltipProvider><TeacherToday data={data([room()])} userId={userId} periodsEnabled accountTimetable /></TooltipProvider>)
    fireEvent(document, new Event('visibilitychange'))
    expect(router.refresh).not.toHaveBeenCalled()
    expect(screen.getByLabelText('Period name')).toHaveValue('Edited')
    fireEvent.click(screen.getByRole('button', { name: 'Save periods' }))
    await waitFor(() => expect(router.refresh).toHaveBeenCalled())
    expect(JSON.parse(fetcher.mock.calls[1][1].body)).toEqual({ revision, config: schedule('Edited'), date: '2026-12-28' })
  })

  it('disables yesterday’s apply at midnight while the chooser stays open', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(response({ revision, config: schedule('Original') })))
    render(<TooltipProvider><TeacherTodayPeriods userId={userId} date="2026-12-27" rooms={[room()]} account renderRoom={item => <span key={item.id}>{item.title}</span>} /></TooltipProvider>)
    fireEvent.click(await screen.findByRole('button', { name: 'Regular' }))
    vi.setSystemTime(new Date('2026-12-28T05:01:00Z'))
    fireEvent(document, new Event('visibilitychange'))
    expect(screen.getByText('The day has changed. Close to refresh.')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Apply for today' })).toBeDisabled()
  })

  it.each([schedule('Other device'), null])('discards a conflicted draft only after successful reload (%s)', async latest => {
    const fetcher = vi.fn().mockResolvedValueOnce(response({ revision, config: schedule('Original') }))
      .mockResolvedValueOnce(response({}, 409)).mockResolvedValueOnce(response({}, 503))
      .mockResolvedValueOnce(response({ revision: newerRevision, config: latest }))
    vi.stubGlobal('fetch', fetcher)
    render(<TooltipProvider><TeacherTodayPeriods userId={userId} date="2026-12-27" rooms={[room()]} account renderRoom={item => <span key={item.id}>{item.title}</span>} /></TooltipProvider>)
    await openEditor()
    fireEvent.change(screen.getByLabelText('Period name'), { target: { value: 'Stale draft' } })
    fireEvent(document, new Event('visibilitychange'))
    expect(screen.getByLabelText('Period name')).toHaveValue('Stale draft')
    fireEvent.click(screen.getByRole('button', { name: 'Save periods' }))
    expect(await screen.findByText('Schedule changed on another device.')).toBeInTheDocument()
    expect(JSON.parse(fetcher.mock.calls[1][1].body).revision).toBe(revision)
    expect(screen.queryByRole('button', { name: 'Save periods' })).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Back' })).not.toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Reload latest' }))
    await waitFor(() => expect(fetcher).toHaveBeenCalledTimes(3))
    await waitFor(() => expect(screen.getByRole('button', { name: 'Reload latest' })).toBeEnabled())
    expect(screen.getByLabelText('Period name')).toHaveValue('Stale draft')
    expect(screen.queryByRole('button', { name: 'Save periods' })).not.toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Reload latest' }))
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())
    if (latest) {
      await openEditor()
      expect(screen.getByLabelText('Period name')).toHaveValue('Other device')
    } else {
      fireEvent.click(screen.getByRole('button', { name: 'Set periods' }))
      expect(screen.getByLabelText('Period name')).toHaveValue('')
    }
    expect(fetcher).toHaveBeenCalledTimes(4)
  })

  it('retries an offline save with the same revision and clears its error on cancel', async () => {
    const fetcher = vi.fn().mockResolvedValueOnce(response({ revision, config: schedule('Original') }))
      .mockRejectedValueOnce(new Error('offline')).mockResolvedValueOnce(response({ revision: newerRevision, config: schedule('Edited') }))
      .mockRejectedValueOnce(new Error('offline'))
    vi.stubGlobal('fetch', fetcher)
    render(<TooltipProvider><TeacherTodayPeriods userId={userId} date="2026-12-27" rooms={[room()]} account renderRoom={item => <span key={item.id}>{item.title}</span>} /></TooltipProvider>)
    await openEditor()
    fireEvent.change(screen.getByLabelText('Period name'), { target: { value: 'Edited' } })
    fireEvent.click(screen.getByRole('button', { name: 'Save periods' }))
    expect(await screen.findByText('Could not save. Try again.')).toBeInTheDocument()
    expect(screen.getByLabelText('Period name')).toHaveValue('Edited')
    fireEvent.click(screen.getByRole('button', { name: 'Save periods' }))
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())
    expect(JSON.parse(fetcher.mock.calls[1][1].body).revision).toBe(revision)
    expect(JSON.parse(fetcher.mock.calls[2][1].body).revision).toBe(revision)
    await openEditor()
    fireEvent.click(screen.getByRole('button', { name: 'Save periods' }))
    await screen.findByText('Could not save. Try again.')
    fireEvent.keyDown(document, { key: 'Escape' })
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())
    expect(screen.queryByText('Timetable unavailable.')).not.toBeInTheDocument()
  })
  it('keeps an unavailable agenda usable and retries without touching device periods', async () => {
    const key = `pika:teacher-periods:${userId}`
    localStorage.setItem(key, 'device only')
    const fetcher = vi.fn().mockResolvedValueOnce({ ok: false, status: 503, json: async () => ({}) }).mockResolvedValueOnce({ ok: true, json: async () => ({ revision: null, config: null }) })
    vi.stubGlobal('fetch', fetcher)
    const view = render(<TooltipProvider><TeacherToday data={data([room()])} userId={userId} periodsEnabled accountTimetable /></TooltipProvider>)
    expect(await screen.findByText('Timetable unavailable.')).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Algebra' })).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Retry' }))
    expect(await screen.findByRole('button', { name: 'Set periods' })).toBeEnabled()
    fireEvent.click(screen.getByRole('button', { name: 'Set periods' }))
    expect(screen.queryByText('On this device')).not.toBeInTheDocument()
    expect(localStorage.getItem(key)).toBe('device only')
    view.unmount()
    vi.unstubAllGlobals()
  })
})
