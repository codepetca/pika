import { fireEvent, render, screen, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { ReactNode } from 'react'
import { TeacherToday } from '@/app/classrooms/TeacherToday'
import { TooltipProvider } from '@/ui'
import type { TeacherTodayRoom } from '@/lib/server/teacher-today'

vi.mock('next/navigation', () => ({ useRouter: () => ({ refresh: vi.fn() }) }))
vi.mock('@/hooks/use-toronto-today', () => ({ useTorontoToday: () => '2026-12-27' }))
const timetable = vi.hoisted(() => ({ saving: false, error: null as string | null, missing: false, reload: vi.fn(), canOpen: vi.fn(() => true) }))
vi.mock('@/hooks/use-teacher-timetable', () => ({ useTeacherTimetable: () => ({
  config: { periods: [
    { name: 'Period 3', roomIds: timetable.missing ? ['a', 'missing'] : ['a', 'b'], regular: { start: '11:00', end: '13:00' }, short: null },
    { name: 'Period 5', roomIds: ['c'], regular: { start: '14:00', end: '15:00' }, short: null },
  ], override: null }, loaded: true, saving: timetable.saving, error: timetable.error, canOpen: timetable.canOpen, reload: timetable.reload, clearSaveError: vi.fn(),
}) }))
vi.mock('@/app/classrooms/TeacherTodayAttendance', () => ({ TeacherTodayAttendance: ({ title, open, disabled, onOpen, children }: { title: string; open: boolean; disabled: boolean; onOpen: () => void; children: (summary: ReactNode, panel: ReactNode) => ReactNode }) => children(open || disabled ? null : <button onClick={onOpen}>Summary {title}</button>, open ? <p>Roster {title}</p> : null) }))
vi.mock('@/app/classrooms/TeacherTodayLesson', () => ({ TeacherTodayLesson: ({ title, editing, disabled, onEditingChange, children }: { title: string; editing: boolean; disabled: boolean; onEditingChange: (value: boolean) => void; children: ReactNode }) => editing ? <button onClick={() => onEditingChange(false)}>Close editor {title}</button> : <>{children}<button disabled={disabled} onClick={() => onEditingChange(true)}>Edit lesson for {title}</button></> }))

const room = (id: string, title: string): TeacherTodayRoom => ({ id, title, theme: 'blue', tabs: ['daily', 'calendar'], classDay: true, lesson: `Lesson ${title}`, assignments: [], tests: [], partial: false, limited: false, unavailable: [] })
const data = { date: '2026-12-27', rooms: [room('a', 'Algebra'), room('b', 'Geometry'), room('c', 'Science')], partial: false, limited: false, unavailable: false }
const show = (liveEnabled = true, accountTimetable = true) => render(<TooltipProvider><TeacherToday data={data} userId="teacher" periodsEnabled accountTimetable={accountTimetable} liveEnabled={liveEnabled} /></TooltipProvider>)
beforeEach(() => { vi.setSystemTime(new Date('2026-12-27T17:00:00Z')); timetable.saving = false; timetable.error = null; timetable.missing = false; timetable.reload.mockReset(); timetable.canOpen.mockReset().mockReturnValue(true) })
afterEach(() => { vi.useRealTimers() })

describe('Teacher Today live period', () => {
  it('keeps ordinary cards when either live gate is off', () => {
    const view = show(false)
    expect(screen.queryByRole('button', { name: 'Attendance' })).not.toBeInTheDocument()
    view.unmount()
    show(true, false)
    expect(screen.queryByRole('button', { name: 'Attendance' })).not.toBeInTheDocument()
  })
  it('opens separate rosters, retains Daily links, and collapses future work', () => {
    show()
    const future = screen.getByText('Science', { selector: 'summary span.font-semibold' }).closest('details')!
    expect(future).not.toHaveAttribute('open')
    fireEvent.click(screen.getByRole('button', { name: 'Attendance' }))
    expect(screen.getByText('Roster Algebra')).toBeInTheDocument()
    expect(screen.getByText('Roster Geometry')).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Daily for Algebra' })).toBeInTheDocument()
    expect(screen.queryByText('Lesson Algebra')).not.toBeInTheDocument()
    expect(screen.getByRole('button', { name: /Regular/ })).toBeDisabled()
    fireEvent.click(screen.getByRole('button', { name: 'Done' }))
    expect(screen.getByText('Lesson Algebra')).toBeInTheDocument()
    fireEvent.click(within(future).getByText('Science', { selector: 'summary span.font-semibold' }))
    expect(future).toHaveAttribute('open')
  })
  it('offers lesson editing only for an available existing Calendar lesson', () => {
    const noLesson = { ...room('a', 'Algebra'), lesson: null }
    const noCalendar = { ...room('b', 'Geometry'), tabs: ['daily'] }
    render(<TooltipProvider><TeacherToday data={{ ...data, rooms: [noLesson, noCalendar, data.rooms[2]] }} userId="teacher" periodsEnabled accountTimetable liveEnabled /></TooltipProvider>)
    expect(screen.queryByRole('button', { name: /Edit lesson for/ })).not.toBeInTheDocument()
  })
  it('holds the schedule switch while a lesson editor is open', () => {
    show()
    fireEvent.click(screen.getByRole('button', { name: 'Edit lesson for Algebra' }))
    expect(screen.getByRole('button', { name: /Regular/ })).toBeDisabled()
    expect(screen.getByRole('button', { name: 'Attendance' })).toBeDisabled()
    fireEvent.click(screen.getByRole('button', { name: 'Close editor Algebra' }))
    expect(screen.getByRole('button', { name: /Regular/ })).not.toBeDisabled()
  })
  it.each(['unavailable', 'conflict'])('blocks timetable recovery while an action is open (%s)', error => {
    timetable.error = error
    show()
    fireEvent.click(screen.getByRole('button', { name: 'Edit lesson for Algebra' }))
    const recovery = screen.getByRole('button', { name: error === 'conflict' ? 'Reload latest' : 'Retry' })
    expect(recovery).toBeDisabled()
    fireEvent.click(recovery)
    expect(timetable.reload).not.toHaveBeenCalled()
    expect(screen.getByRole('button', { name: 'Close editor Algebra' })).toBeInTheDocument()
  })
  it('blocks live entry while timetable recovery is in flight and while its dialog is open', () => {
    timetable.saving = true
    const view = show()
    expect(screen.getByRole('button', { name: 'Attendance' })).toBeDisabled()
    expect(screen.getByRole('button', { name: 'Edit lesson for Algebra' })).toBeDisabled()
    expect(screen.queryByRole('button', { name: 'Summary Algebra' })).not.toBeInTheDocument()
    timetable.saving = false
    view.rerender(<TooltipProvider><TeacherToday data={data} userId="teacher" periodsEnabled accountTimetable liveEnabled /></TooltipProvider>)
    const attendance = screen.getByRole('button', { name: 'Attendance' })
    const pencil = screen.getByRole('button', { name: 'Edit lesson for Algebra' })
    fireEvent.click(screen.getByRole('button', { name: /Regular/ }))
    expect(attendance).toBeDisabled()
    expect(pencil).toBeDisabled()
  })
  it('suppresses live controls for missing assigned rooms and preserves an open editor', () => {
    const view = show()
    fireEvent.click(screen.getByRole('button', { name: 'Edit lesson for Algebra' }))
    timetable.missing = true
    view.rerender(<TooltipProvider><TeacherToday data={data} userId="teacher" periodsEnabled accountTimetable liveEnabled /></TooltipProvider>)
    expect(screen.getByRole('button', { name: 'Close editor Algebra' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Refresh Today' })).toBeDisabled()
    fireEvent.click(screen.getByRole('button', { name: 'Close editor Algebra' }))
    expect(screen.queryByRole('button', { name: 'Attendance' })).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /Edit lesson for/ })).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /Summary/ })).not.toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Daily for Algebra' })).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Daily for Geometry' })).toBeInTheDocument()
  })
})
