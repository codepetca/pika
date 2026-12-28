import { render, screen, fireEvent, waitFor } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { TeacherTodayAttendance } from '@/app/classrooms/TeacherTodayAttendance'

const roomId = '11111111-1111-4111-8111-111111111111'
const userId = '22222222-2222-4222-8222-222222222222'
const studentId = '33333333-3333-4333-8333-333333333333'
const mocks = vi.hoisted(() => ({ bara: vi.fn(), manual: vi.fn(), submit: vi.fn() }))
vi.mock('@/hooks/useTeacherAttendanceController', () => ({ useTeacherAttendanceController: mocks.bara }))
vi.mock('@/hooks/useTeacherManualAttendanceController', () => ({ useTeacherManualAttendanceController: mocks.manual }))
vi.mock('@/hooks/useDailyStudentSort', () => ({ useDailyStudentSort: () => ({ nameColumn: 'last_name' }) }))
vi.mock('@/app/classrooms/[classroomId]/TeacherAttendanceControls', () => ({
  SORTABLE_ATTENDANCE_STATUSES: ['present', 'late', 'absent'],
  AttendanceMarkButton: ({ studentName, status, onClick, disabled }: {studentName: string; status: string; onClick: () => void; disabled: boolean}) => <button disabled={disabled} onClick={onClick}>Mark {studentName} {status}</button>,
}))
vi.mock('@/ui', () => ({ Button: ({ children, ...props }: any) => <button {...props}>{children}</button>, IconButton: ({ label, ...props }: any) => <button aria-label={label} onClick={props.onClick} disabled={props.disabled}>Undo</button> }))

const roster = { classroomId: roomId, date: '2026-12-28', teacherId: userId, mode: 'manual', students: [
  { id: studentId, firstName: 'Alex', lastName: 'A', hasLog: false },
  { id: '44444444-4444-4444-8444-444444444444', firstName: 'Blair', lastName: 'B', hasLog: true },
] }
function renderAttendance(open = true, onState = vi.fn()) {
  return render(<TeacherTodayAttendance roomId={roomId} title="Room" date="2026-12-28" userId={userId} open={open} disabled={false} onOpen={vi.fn()} onState={onState}>{(summary, panel) => <>{summary}{panel}</>}</TeacherTodayAttendance>)
}
describe('Teacher Today attendance', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue({ ok: true, json: async () => roster }))
    mocks.bara.mockReturnValue({ studentsById: new Map(), pendingStudentIds: new Set(), blockedStudentIds: new Set(), submitMarks: mocks.submit })
    mocks.manual.mockReturnValue({ view: { classroomId: roomId, classDate: '2026-12-28' }, settings: { sourceMode: 'log' }, overridesByStudentId: new Map(), pendingStudentIds: new Set(), canMark: true, submitMarks: mocks.submit })
  })
  it('loads the scoped roster and displays only unmarked students without writing', async () => {
    renderAttendance()
    expect(await screen.findByText('Alex A')).toBeTruthy()
    expect(screen.queryByText('Blair B')).toBeNull()
    expect(fetch).toHaveBeenCalledWith(expect.stringContaining(`classroom_id=${roomId}&date=2026-12-28`), expect.objectContaining({ cache: 'no-store', headers: { 'X-Pika-Teacher': userId } }))
    expect(mocks.manual).toHaveBeenLastCalledWith(expect.objectContaining({ classroomId: roomId, selectedDate: '2026-12-28', enabled: true, visibleStudentIds: [studentId, roster.students[1].id] }))
    expect(mocks.submit).not.toHaveBeenCalled()
    fireEvent.click(screen.getByText('Mark Alex A present'))
    expect(mocks.submit).toHaveBeenCalledWith([studentId], 'present')
  })
  it('keeps marked rows for undo and blocks Done while pending', async () => {
    const pending = new Set<string>()
    mocks.manual.mockReturnValue({ view: { classroomId: roomId, classDate: '2026-12-28' }, settings: { sourceMode: 'log' }, overridesByStudentId: new Map(), pendingStudentIds: pending, canMark: true, submitMarks: mocks.submit })
    const result = renderAttendance()
    fireEvent.click(await screen.findByText('Mark Alex A present'))
    mocks.manual.mockReturnValue({ view: { classroomId: roomId, classDate: '2026-12-28' }, settings: { sourceMode: 'log' }, overridesByStudentId: new Map([[studentId, 'present']]), pendingStudentIds: new Set([studentId]), canMark: true, submitMarks: mocks.submit })
    result.rerender(<TeacherTodayAttendance roomId={roomId} title="Room" date="2026-12-28" userId={userId} open disabled={false} onOpen={vi.fn()} onState={vi.fn()}>{(s, p) => <>{s}{p}</>}</TeacherTodayAttendance>)
    expect(screen.getByText('Alex A')).toBeTruthy()
    expect((screen.getByText('Done') as HTMLButtonElement).disabled).toBe(true)
    mocks.manual.mockReturnValue({ view: { classroomId: roomId, classDate: '2026-12-28' }, settings: { sourceMode: 'log' }, overridesByStudentId: new Map([[studentId, 'present']]), pendingStudentIds: new Set(), canMark: true, submitMarks: mocks.submit })
    result.rerender(<TeacherTodayAttendance roomId={roomId} title="Room" date="2026-12-28" userId={userId} open disabled={false} onOpen={vi.fn()} onState={vi.fn()}>{(s, p) => <>{s}{p}</>}</TeacherTodayAttendance>)
    fireEvent.click(screen.getByLabelText('Undo override for Alex A'))
    expect(mocks.submit).toHaveBeenLastCalledWith([studentId], 'automatic')
  })
  it('rejects invalid roster data and does not report completion', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue({ ok: true, json: async () => ({ ...roster, teacherId: roomId }) }))
    const onState = vi.fn()
    renderAttendance(true, onState)
    expect(await screen.findByRole('alert')).toBeTruthy()
    await waitFor(() => expect(onState).toHaveBeenLastCalledWith(roomId, { complete: false, pending: false }))
    expect(mocks.submit).not.toHaveBeenCalled()
  })
  it('selects Bara and does not claim completion for a partial roster', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue({ ok: true, json: async () => ({ ...roster, mode: 'bara' }) }))
    mocks.bara.mockReturnValue({ view: { classroomId: roomId, classDate: '2026-12-28', sync: { state: 'ready' } }, attendanceReady: true, studentsById: new Map([[studentId, { status: 'present' }]]), pendingStudentIds: new Set(), blockedStudentIds: new Set(), submitMarks: mocks.submit })
    const onState = vi.fn()
    renderAttendance(true, onState)
    expect(await screen.findByRole('alert')).toBeTruthy()
    expect(mocks.bara).toHaveBeenLastCalledWith(expect.objectContaining({ classroom: { id: roomId, archived_at: null }, selectedDate: '2026-12-28', enabled: true }))
    expect(mocks.manual).toHaveBeenLastCalledWith(expect.objectContaining({ enabled: false }))
    expect(onState).toHaveBeenLastCalledWith(roomId, { complete: false, pending: false })
    expect(mocks.submit).not.toHaveBeenCalled()
  })

})
