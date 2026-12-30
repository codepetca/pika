import { act, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { TeacherTodayWeek } from '@/app/classrooms/TeacherTodayWeek'
import { TeacherToday } from '@/app/classrooms/TeacherToday'
import { TEACHER_ASSIGNMENTS_UPDATED_EVENT, TEACHER_TESTS_UPDATED_EVENT } from '@/lib/events'
import { TooltipProvider } from '@/ui'

vi.mock('@/hooks/useTeacherWeekends', async () => {
  const React = await import('react')
  return { useTeacherWeekends: () => { const [showWeekends, set] = React.useState(false); return { showWeekends, toggleWeekends: () => set(!showWeekends) } } }
})
vi.mock('@/app/classrooms/TeacherWeekSchedule', () => ({ TeacherWeekSchedule: ({ data, showWeekends, onLesson, onMoveBusyChange }: any) => <div><span>Schedule {data.start} {showWeekends ? 'weekends' : 'weekdays'}</span><button onClick={() => onLesson({ id: 'room' }, { date: data.start })}>Edit lesson</button><button onClick={() => onMoveBusyChange(true)}>Start move</button><button onClick={() => onMoveBusyChange(false)}>Finish move</button></div> }))
vi.mock('@/app/classrooms/TeacherWeekLesson', () => ({ TeacherWeekLesson: ({ onClose }: any) => <button onClick={() => onClose(true)}>Save lesson</button> }))
const router = vi.hoisted(() => ({ refresh: vi.fn() }))
vi.mock('next/navigation', () => ({ useRouter: () => router }))
vi.mock('@/hooks/use-toronto-today', () => ({ useTorontoToday: () => '2026-02-10' }))
vi.mock('@/app/classrooms/TeacherTodayPeriods', () => ({ TeacherTodayPeriods: ({ viewControl, onDialogChange }: any) => <div>{viewControl}<button onClick={() => onDialogChange(true)}>Open period draft</button><button onClick={() => onDialogChange(false)}>Close period draft</button></div> }))

const week = (start: string) => ({ start, rooms: [{ id: 'room', partial: false, days: [] }], partial: false, limited: false })
const response = (start: string) => ({ ok: true, json: async () => week(start) })
const show = () => render(<TooltipProvider><TeacherTodayWeek userId="teacher" today="2026-02-10" account={false} periodsEnabled={false} onDay={vi.fn()} /></TooltipProvider>)
afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks() })

describe('Teacher Today week', () => {
  it('prevents navigation during a move and restores it afterwards', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(response('2026-02-08')))
    const onDay = vi.fn()
    render(<TooltipProvider><TeacherTodayWeek userId="teacher" today="2026-02-10" account={false} periodsEnabled={false} onDay={onDay} /></TooltipProvider>)
    await screen.findByText('Schedule 2026-02-08 weekdays')
    const buttons = ['Day', 'Today', 'Previous week', 'Next week', 'Jump to Tue Feb 10'].map(name => screen.getByRole('button', { name, exact: true }))
    fireEvent.click(screen.getByText('Start move'))
    buttons.forEach(button => { expect(button).toBeDisabled(); fireEvent.click(button) })
    expect(onDay).not.toHaveBeenCalled()
    expect(screen.getByText('Schedule 2026-02-08 weekdays')).toBeInTheDocument()
    fireEvent.click(screen.getByText('Finish move'))
    buttons.forEach(button => expect(button).toBeEnabled())
    fireEvent.click(buttons[0])
    expect(onDay).toHaveBeenCalledOnce()
  })
  it.each([false, true])('switches from Day and refreshes on return (periods %s)', async periodsEnabled => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(response('2026-02-08')))
    router.refresh.mockClear()
    render(<TooltipProvider><TeacherToday data={{ date: '2026-02-10', rooms: [{ id: 'room', title: 'Synthetic classroom', theme: 'blue', tabs: ['daily', 'calendar'], classDay: true, lesson: 'Synthetic lesson', assignments: [], tests: [], partial: false, limited: false, unavailable: [] }], partial: false, limited: false, unavailable: false }} userId="teacher" periodsEnabled={periodsEnabled} /></TooltipProvider>)
    if (periodsEnabled) {
      fireEvent.click(screen.getByText('Open period draft'))
      expect(screen.getByRole('button', { name: 'Week' })).toBeDisabled()
      fireEvent.click(screen.getByText('Close period draft'))
    }
    if (!periodsEnabled) expect(screen.getByText('Synthetic lesson')).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Week' }))
    await screen.findByText('Schedule 2026-02-08 weekdays')
    fireEvent.click(screen.getByRole('button', { name: 'Day' }))
    expect(router.refresh).toHaveBeenCalled()
  })
  it('loads Sunday, navigates, toggles weekends and refreshes after lesson save', async () => {
    const fetcher = vi.fn(async (url: string) => response(new URL(url, 'https://example.test').searchParams.get('start')!))
    vi.stubGlobal('fetch', fetcher)
    show()
    expect(await screen.findByText('Schedule 2026-02-08 weekdays')).toBeInTheDocument()
    expect(fetcher).toHaveBeenCalledWith('/api/teacher/today/week?start=2026-02-08', expect.objectContaining({ headers: { 'x-pika-teacher': 'teacher' }, cache: 'no-store' }))
    fireEvent.click(screen.getByRole('button', { name: 'More' }))
    fireEvent.keyDown(screen.getByRole('menuitemcheckbox', { name: 'Show empty weekends' }), { key: 'Escape' })
    expect(screen.queryByRole('menuitemcheckbox', { name: 'Show empty weekends' })).not.toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'More' }))
    fireEvent.click(screen.getByRole('menuitemcheckbox', { name: 'Show empty weekends' }))
    expect(screen.getByText('Schedule 2026-02-08 weekends')).toBeInTheDocument()
    fireEvent.click(screen.getByLabelText('Next week'))
    expect(await screen.findByText('Schedule 2026-02-15 weekends')).toBeInTheDocument()
    fireEvent.click(screen.getByText('Edit lesson'))
    expect(screen.getByRole('button', { name: 'Day' })).toBeDisabled()
    const calls = fetcher.mock.calls.length
    fireEvent.click(screen.getByText('Save lesson'))
    await waitFor(() => expect(fetcher).toHaveBeenCalledTimes(calls + 1))
    fireEvent.click(screen.getByRole('button', { name: 'Today', exact: true }))
    expect(await screen.findByText('Schedule 2026-02-08 weekends')).toBeInTheDocument()
  })

  it('ignores stale responses and refreshes on assignment and test events', async () => {
    let resolveFirst!: (value: ReturnType<typeof response>) => void
    const fetcher = vi.fn().mockImplementationOnce(() => new Promise(resolve => { resolveFirst = resolve })).mockImplementation((url: string) => Promise.resolve(response(new URL(url, 'https://example.test').searchParams.get('start')!)))
    vi.stubGlobal('fetch', fetcher)
    show()
    fireEvent.click(screen.getByLabelText('Next week'))
    expect(await screen.findByText('Schedule 2026-02-15 weekdays')).toBeInTheDocument()
    await act(async () => { resolveFirst(response('2026-02-08')) })
    expect(screen.getByText('Schedule 2026-02-15 weekdays')).toBeInTheDocument()
    act(() => window.dispatchEvent(new Event(TEACHER_ASSIGNMENTS_UPDATED_EVENT)))
    await waitFor(() => expect(fetcher).toHaveBeenCalledTimes(3))
    act(() => window.dispatchEvent(new Event(TEACHER_TESTS_UPDATED_EVENT)))
    await waitFor(() => expect(fetcher).toHaveBeenCalledTimes(4))
  })

  it('offers retry after a failed load', async () => {
    const fetcher = vi.fn().mockRejectedValueOnce(new Error('offline')).mockResolvedValue(response('2026-02-08'))
    vi.stubGlobal('fetch', fetcher)
    show()
    fireEvent.click(await screen.findByRole('button', { name: 'Retry' }))
    expect(await screen.findByText('Schedule 2026-02-08 weekdays')).toBeInTheDocument()
  })
})
