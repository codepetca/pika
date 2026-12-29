import { TooltipProvider } from '@/ui'
import * as sharing from '@/lib/lesson-sharing-client'
import { forwardRef, useImperativeHandle, type ReactNode } from 'react'
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { TeacherWeekSchedule } from '@/app/classrooms/TeacherWeekSchedule'
import type { TeacherWeek, TeacherWeekDay } from '@/lib/teacher-week'

vi.mock('@/lib/lesson-sharing-client', async importOriginal => ({
  ...(await importOriginal<typeof import('@/lib/lesson-sharing-client')>()),
  previewLessonSharing: vi.fn(), writeLessonSharing: vi.fn(),
}))

const { open, captured, timetable } = vi.hoisted(() => ({ open: vi.fn(), captured: vi.fn(), timetable: { config: null as any } }))
vi.mock('@/hooks/use-teacher-timetable', () => ({ useTeacherTimetable: () => timetable }))
vi.mock('@/components/CalendarMoves', () => ({
  CalendarMoves: forwardRef(function MockMoves({ children, rooms }: { children: ReactNode; rooms: unknown }, ref) {
    captured(rooms)
    useImperativeHandle(ref, () => ({ open }))
    return <div>{children}</div>
  }),
  CalendarDayTarget: ({ children, ...props }: React.ComponentProps<'div'>) => <div {...props}>{children}</div>,
}))
vi.mock('@/components/TeacherCalendarChip', () => ({ TeacherCalendarChip: ({ item, onClick }: { item: { title: string }; onClick: () => void }) => <button onClick={onClick}>{item.title}</button> }))

const day = (date: string, extra: Partial<TeacherWeekDay> = {}): TeacherWeekDay => ({ date, classDay: true, lesson: null, assignments: [], tests: [], ...extra })
const item = { id: 'test', title: 'Synthetic test', status: 'draft' as const, test_date: '2026-12-28' }
const data: TeacherWeek = { start: '2026-12-27', partial: false, limited: false, rooms: [
  { id: 'one', title: 'Course A', theme: 'blue', tabs: ['calendar'], start_date: '2026-12-01', end_date: '2027-01-31', partial: false, days: [day('2026-12-28', { lesson: 'First line\nSecond line', tests: [item] }), day('2026-12-29'), day('2027-01-02', { classDay: false, tests: [item] })] },
  { id: 'two', title: 'Course B', theme: 'rose', tabs: ['calendar'], start_date: null, end_date: null, partial: true, days: [day('2026-12-28')] },
] }
const props = { data, userId: 'teacher', today: '2026-12-28', showWeekends: false, account: false, periodsEnabled: false, onLesson: vi.fn() }

beforeEach(() => {
  vi.clearAllMocks()
  timetable.config = null
  window.matchMedia = vi.fn().mockReturnValue({ matches: true, addEventListener: vi.fn(), removeEventListener: vi.fn() })
})

describe('TeacherWeekSchedule', () => {
  it('returns focus to the new opener after rotating and to the source after Keep original', async () => {
    const media = { matches: true, addEventListener: vi.fn(), removeEventListener: vi.fn() }
    window.matchMedia = vi.fn().mockReturnValue(media)
    const source = { id: 'lesson', classroom_id: 'one', date: props.today, updated_at: 'v1', source_artifact_id: 'a', source_blueprint_version_id: 'b' }
    const target = { id: 'other', classroom_id: 'two', title: 'Course B', date: '2026-12-29', updated_at: 'v2', markdown: 'Different' }
    vi.mocked(sharing.previewLessonSharing).mockResolvedValue([target])
    const share = { offer: { source, before: 'First', after: 'Second' }, onChange: vi.fn(), onEmpty: vi.fn() }
    render(<TooltipProvider><TeacherWeekSchedule {...props} share={share} /></TooltipProvider>)
    await userEvent.click(await screen.findByRole('button', { name: /^Compare changes — / }))
    act(() => { media.matches = false; media.addEventListener.mock.calls[0][1]() })
    await userEvent.keyboard('{Escape}')
    const compare = screen.getByRole('button', { name: /^Compare changes — / })
    await waitFor(() => expect(compare).toHaveFocus())
    await userEvent.keyboard('{Enter}')
    await userEvent.click(screen.getByRole('button', { name: 'Keep original' }))
    await waitFor(() => expect(screen.getAllByRole('link', { name: 'Course A' })[0]).toHaveFocus())
  })

  it.each(['pending rotation', 'stale revision'])('finds a usable focus target after %s', async scenario => {
    const media = { matches: true, addEventListener: vi.fn(), removeEventListener: vi.fn() }
    window.matchMedia = vi.fn().mockReturnValue(media)
    const source = { id: 'lesson', classroom_id: 'one', date: props.today, updated_at: 'v1', source_artifact_id: 'a', source_blueprint_version_id: 'b' }
    const target = { id: 'other', classroom_id: 'two', title: 'Course B', date: '2026-12-29', updated_at: 'v2', markdown: 'Different' }
    vi.mocked(sharing.previewLessonSharing).mockResolvedValue([target])
    let resolve!: (value: typeof target) => void
    let reject!: (cause: Error) => void
    vi.mocked(sharing.writeLessonSharing).mockReturnValue(new Promise((done, fail) => { resolve = done; reject = fail }))
    const share = { offer: { source, before: 'First', after: 'Second' }, onChange: vi.fn(), onEmpty: vi.fn() }
    render(<TooltipProvider><TeacherWeekSchedule {...props} share={share} /></TooltipProvider>)
    await userEvent.click(await screen.findByRole('button', { name: /^Compare changes — Course B/ }))
    fireEvent.change(screen.getByRole('textbox'), { target: { value: 'New text' } })
    await userEvent.click(screen.getByRole('button', { name: 'Update lesson' }))
    if (scenario === 'pending rotation') {
      act(() => { media.matches = false; media.addEventListener.mock.calls[0][1]() })
      await act(async () => { resolve({ ...target, updated_at: 'v3', markdown: 'New text' }) })
      await waitFor(() => expect(screen.getByRole('button', { name: /^Undo — Course B/ })).toHaveFocus())
    } else {
      await act(async () => { reject(new Error('Re-open the lesson to continue.')) })
      await userEvent.keyboard('{Escape}')
      await waitFor(() => expect(screen.getAllByRole('link', { name: 'Course A' })[0]).toHaveFocus())
    }
  })

  it('keeps a comparison draft and Undo across layout changes with one lookup', async () => {
    const media = { matches: true, addEventListener: vi.fn(), removeEventListener: vi.fn() }
    window.matchMedia = vi.fn().mockReturnValue(media)
    const resize = (desktop: boolean) => act(() => {
      media.matches = desktop
      media.addEventListener.mock.calls[0][1]()
    })
    const source = { id: 'lesson', classroom_id: 'one', date: props.today, updated_at: 'v1', source_artifact_id: 'a', source_blueprint_version_id: 'b' }
    const target = { id: 'other', classroom_id: 'two', title: 'Course B', date: '2026-12-29', updated_at: 'v2', markdown: 'Different' }
    const saved = { ...target, updated_at: 'v3', markdown: 'Revised' }
    vi.mocked(sharing.previewLessonSharing).mockResolvedValue([target])
    vi.mocked(sharing.writeLessonSharing).mockResolvedValue(saved)
    const share = { offer: { source, before: 'First', after: 'Second' }, onChange: vi.fn(), onEmpty: vi.fn() }
    render(<TooltipProvider><TeacherWeekSchedule {...props} share={share} /></TooltipProvider>)
    fireEvent.click(await screen.findByRole('button', { name: /^Compare changes — / }))
    fireEvent.change(screen.getByRole('textbox'), { target: { value: saved.markdown } })
    resize(false)
    expect(screen.getByRole('textbox')).toHaveValue(saved.markdown)
    fireEvent.click(screen.getByRole('button', { name: 'Update lesson' }))
    await screen.findByRole('button', { name: /^Undo — / })
    resize(true)
    fireEvent.click(screen.getByRole('button', { name: /^Undo — / }))
    expect(sharing.writeLessonSharing).toHaveBeenLastCalledWith(props.userId, source, saved, target.markdown)
    expect(sharing.previewLessonSharing).toHaveBeenCalledTimes(1)
    await act(async () => {})
    expect(share.onChange).toHaveBeenCalledTimes(2)
  })

  it('keeps classroom rows distinct, guards partial lessons and preserves item identity', async () => {
    render(<TeacherWeekSchedule {...props} />)
    const firstWeek = screen.getByRole('region', { name: 'This week' })
    expect(within(firstWeek).getByText('Course A')).toBeInTheDocument()
    expect(within(firstWeek).getByText('Course B')).toBeInTheDocument()
    expect(screen.queryByText('Second line')).not.toBeInTheDocument()
    await userEvent.click(within(firstWeek).getByRole('button', { name: 'First line' }))
    expect(props.onLesson).toHaveBeenCalledWith(data.rooms[0], data.rooms[0].days[0])
    expect(within(firstWeek).getAllByRole('button', { name: '+ Add lesson' })).toHaveLength(1)
    await userEvent.click(within(firstWeek).getAllByRole('button', { name: 'Synthetic test' })[0])
    expect(open).toHaveBeenCalledWith(item)
    expect(captured.mock.lastCall?.[0][0].items[0]).toBe(item)
    expect(within(firstWeek).getByText('Sat')).toBeInTheDocument()
    expect(within(firstWeek).queryByText('Sun')).not.toBeInTheDocument()
  })
  it('uses relative labels only for the actual weeks and regular hours in the future', () => {
    timetable.config = { periods: [{ name: 'Period 3', roomIds: ['one'], regular: { start: '09:00', end: '10:00' }, short: { start: '09:00', end: '09:30' } }], override: { date: '2026-12-28', schedule: 'short' } }
    render(<TeacherWeekSchedule {...props} periodsEnabled data={{ ...data, rooms: [{ ...data.rooms[0], title: 'Period 3 Course A' }] }} />)
    const current = screen.getByRole('region', { name: 'This week' })
    const next = screen.getByRole('region', { name: 'Next week' })
    expect(within(current).getByText('Period 3 Course A')).toBeInTheDocument()
    expect(within(current).getByText(/9:00.*10:00/)).toBeInTheDocument()
    expect(within(next).getByText(/9:00.*10:00/)).toBeInTheDocument()
  })
  it('avoids repeating a numbered period already abbreviated in the classroom title', () => {
    timetable.config = { periods: [{ name: 'Period 3', roomIds: ['one'], regular: { start: '09:00', end: '10:00' } }] }
    render(<TeacherWeekSchedule {...props} periodsEnabled data={{ ...data, rooms: [{ ...data.rooms[0], title: 'P3 Course' }] }} />)
    const current = screen.getByRole('region', { name: 'This week' })
    expect(within(current).getByText('P3 Course')).toBeInTheDocument()
    expect(within(current).getByText(/9:00.*10:00/)).toBeInTheDocument()
    expect(within(current).queryByText('Period 3 P3 Course')).not.toBeInTheDocument()
  })
  it('keeps equal-start period groups together on desktop and mobile and labels mobile rooms', () => {
    timetable.config = { periods: [
      { name: 'Period 3', roomIds: ['one', 'three'], regular: { start: '09:00', end: '10:00' } },
      { name: 'Period 4', roomIds: ['two'], regular: { start: '09:00', end: '10:00' } },
    ] }
    const grouped = { ...data, rooms: [data.rooms[0], data.rooms[1], { ...data.rooms[0], id: 'three', title: 'P3 Sample' }, { ...data.rooms[0], id: 'four', title: 'Unassigned' }] }
    const { unmount } = render(<TeacherWeekSchedule {...props} periodsEnabled data={grouped} />)
    const current = screen.getByRole('region', { name: 'This week' })
    expect(within(current).getAllByRole('link').map(link => link.textContent)).toEqual(['Period 3 Course A', 'P3 Sample', 'Period 4 Course B', 'Unassigned'])
    unmount()
    window.matchMedia = vi.fn().mockReturnValue({ matches: false, addEventListener: vi.fn(), removeEventListener: vi.fn() })
    render(<TeacherWeekSchedule {...props} periodsEnabled data={grouped} />)
    const today = screen.getByRole('region', { name: 'Mon Dec 28' })
    expect(within(today).getAllByRole('link').map(link => link.textContent)).toEqual(['Period 3 Course A', 'P3 Sample', 'Period 4 Course B', 'Unassigned'])
  })
  it('combines empty mobile weekend dates into one compact heading', () => {
    window.matchMedia = vi.fn().mockReturnValue({ matches: false, addEventListener: vi.fn(), removeEventListener: vi.fn() })
    render(<TeacherWeekSchedule {...props} showWeekends data={{ ...data, rooms: [] }} />)
    expect(screen.getByText('Sat 2 | Sun 3')).toBeInTheDocument()
    expect(screen.queryByText('Sat | Sun')).not.toBeInTheDocument()
  })
  it('labels an unrelated selected week with dates', () => {
    render(<TeacherWeekSchedule {...props} data={{ ...data, start: '2027-01-10' }} />)
    expect(screen.queryByRole('region', { name: 'This week' })).not.toBeInTheDocument()
    expect(screen.queryByRole('region', { name: 'Next week' })).not.toBeInTheDocument()
  })
  it('uses real next-day arithmetic and full weekday names outside the current window', () => {
    window.matchMedia = vi.fn().mockReturnValue({ matches: false, addEventListener: vi.fn(), removeEventListener: vi.fn() })
    const { rerender } = render(<TeacherWeekSchedule {...props} showWeekends data={{ ...data, start: '2027-01-10', rooms: [] }} />)
    expect(screen.queryByText('Tomorrow')).not.toBeInTheDocument()
    expect(screen.getAllByText('Monday').length).toBeGreaterThan(0)
    rerender(<TeacherWeekSchedule {...props} today="2026-12-26" showWeekends data={{ ...data, rooms: [] }} />)
    expect(screen.getByText('Tomorrow')).toBeInTheDocument()
  })
  it('renders one mobile agenda and prevents edits for partial data', () => {
    window.matchMedia = vi.fn().mockReturnValue({ matches: false, addEventListener: vi.fn(), removeEventListener: vi.fn() })
    render(<TeacherWeekSchedule {...props} data={{ ...data, partial: true }} />)
    expect(screen.getByText('Today')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'First line' })).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: '+ Add lesson' })).not.toBeInTheDocument()
    expect(screen.queryByRole('region', { name: 'This week' })).not.toBeInTheDocument()
  })
})
