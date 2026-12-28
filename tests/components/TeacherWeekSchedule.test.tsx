import { forwardRef, useImperativeHandle, type ReactNode } from 'react'
import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { TeacherWeekSchedule } from '@/app/classrooms/TeacherWeekSchedule'
import type { TeacherWeek, TeacherWeekDay } from '@/lib/teacher-week'

const { open, captured } = vi.hoisted(() => ({ open: vi.fn(), captured: vi.fn() }))
vi.mock('@/hooks/use-teacher-timetable', () => ({ useTeacherTimetable: () => ({ config: null }) }))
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
  window.matchMedia = vi.fn().mockReturnValue({ matches: true, addEventListener: vi.fn(), removeEventListener: vi.fn() })
})

describe('TeacherWeekSchedule', () => {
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
  it('renders one mobile agenda and prevents edits for partial data', () => {
    window.matchMedia = vi.fn().mockReturnValue({ matches: false, addEventListener: vi.fn(), removeEventListener: vi.fn() })
    render(<TeacherWeekSchedule {...props} data={{ ...data, partial: true }} />)
    expect(screen.getByText('Today')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'First line' })).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: '+ Add lesson' })).not.toBeInTheDocument()
    expect(screen.queryByRole('region', { name: 'This week' })).not.toBeInTheDocument()
  })
})
