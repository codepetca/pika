import { act, render, screen, fireEvent, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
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

const roster = { classroomId: roomId, date: '2026-12-28', teacherId: userId, mode: 'manual', membershipVersion: 'test-version', students: [
  { id: studentId, enrollmentId: '55555555-5555-4555-8555-555555555555', firstName: 'Alex', lastName: 'A', hasLog: false },
  { id: '44444444-4444-4444-8444-444444444444', enrollmentId: '66666666-6666-4666-8666-666666666666', firstName: 'Blair', lastName: 'B', hasLog: true },
] }
function renderAttendance(open = true, onState = vi.fn(), split = false) {
  return render(<TeacherTodayAttendance split={split} roomId={roomId} title="Room" date="2026-12-28" userId={userId} open={open} disabled={false} onOpen={vi.fn()} onState={onState}>{(summary, panel) => <>{summary}{panel}</>}</TeacherTodayAttendance>)
}
describe('Teacher Today attendance', () => {
  beforeEach(() => {
    vi.useFakeTimers({ shouldAdvanceTime: true })
    vi.setSystemTime(new Date('2026-12-28T17:00:00Z'))
    vi.clearAllMocks()
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue({ ok: true, json: async () => roster }))
    mocks.bara.mockReturnValue({ studentsById: new Map(), pendingStudentIds: new Set(), blockedStudentIds: new Set(), submitMarks: mocks.submit })
    mocks.manual.mockReturnValue({ view: { classroomId: roomId, classDate: '2026-12-28', membershipVersion: 'test-version' }, settings: { sourceMode: 'log' }, overridesByStudentId: new Map(), pendingStudentIds: new Set(), canMark: true, submitMarks: mocks.submit })
  })
  afterEach(() => vi.useRealTimers())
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
  it('keeps marked rows for undo while pending and leaves Done to the parent', async () => {
    const pending = new Set<string>()
    mocks.manual.mockReturnValue({ view: { classroomId: roomId, classDate: '2026-12-28', membershipVersion: 'test-version' }, settings: { sourceMode: 'log' }, overridesByStudentId: new Map(), pendingStudentIds: pending, canMark: true, submitMarks: mocks.submit })
    const result = renderAttendance()
    fireEvent.click(await screen.findByText('Mark Alex A present'))
    mocks.manual.mockReturnValue({ view: { classroomId: roomId, classDate: '2026-12-28', membershipVersion: 'test-version' }, settings: { sourceMode: 'log' }, overridesByStudentId: new Map([[studentId, 'present']]), pendingStudentIds: new Set([studentId]), canMark: true, submitMarks: mocks.submit })
    result.rerender(<TeacherTodayAttendance roomId={roomId} title="Room" date="2026-12-28" userId={userId} open disabled={false} onOpen={vi.fn()} onState={vi.fn()}>{(s, p) => <>{s}{p}</>}</TeacherTodayAttendance>)
    expect(screen.getByText('Alex A')).toBeTruthy()
    expect(screen.queryByText('Done')).toBeNull()
    expect(screen.getByText('Attendance pending')).toBeTruthy()
    mocks.manual.mockReturnValue({ view: { classroomId: roomId, classDate: '2026-12-28', membershipVersion: 'test-version' }, settings: { sourceMode: 'log' }, overridesByStudentId: new Map([[studentId, 'present']]), pendingStudentIds: new Set(), canMark: true, submitMarks: mocks.submit })
    result.rerender(<TeacherTodayAttendance roomId={roomId} title="Room" date="2026-12-28" userId={userId} open disabled={false} onOpen={vi.fn()} onState={vi.fn()}>{(s, p) => <>{s}{p}</>}</TeacherTodayAttendance>)
    fireEvent.click(screen.getByLabelText('Undo override for Alex A'))
    expect(mocks.submit).toHaveBeenLastCalledWith([studentId], 'automatic')
  })
  it('rejects invalid roster data and does not report completion', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue({ ok: true, json: async () => ({ ...roster, teacherId: roomId }) }))
    const onState = vi.fn()
    renderAttendance(true, onState)
    expect(await screen.findByRole('status')).toBeTruthy()
    await waitFor(() => expect(onState).toHaveBeenLastCalledWith(roomId, { complete: false, pending: false }))
    expect(mocks.submit).not.toHaveBeenCalled()
  })
  it('selects Bara and does not claim completion for a partial roster', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue({ ok: true, json: async () => ({ ...roster, mode: 'bara' }) }))
    mocks.bara.mockReturnValue({ view: { classroomId: roomId, classDate: '2026-12-28', sync: { state: 'current' } }, attendanceReady: true, studentsById: new Map([[studentId, { studentId, status: 'present' }]]), pendingStudentIds: new Set(), blockedStudentIds: new Set(), submitMarks: mocks.submit })
    const onState = vi.fn()
    renderAttendance(true, onState, true)
    expect(await screen.findByRole('status')).toBeTruthy()
    expect(mocks.bara).toHaveBeenLastCalledWith(expect.objectContaining({ classroom: { id: roomId, archived_at: null }, selectedDate: '2026-12-28', enabled: true }))
    expect(mocks.manual).toHaveBeenLastCalledWith(expect.objectContaining({ enabled: false }))
    expect(onState).toHaveBeenLastCalledWith(roomId, { complete: false, pending: false, progress: 'Unavailable' })
    expect(mocks.submit).not.toHaveBeenCalled()
  })

  it('returns the confirmed partial summary after closing', async () => {
    const result = renderAttendance()
    fireEvent.click(await screen.findByText('Mark Alex A present'))
    result.rerender(<TeacherTodayAttendance roomId={roomId} title="Room" date="2026-12-28" userId={userId} open={false} disabled={false} onOpen={vi.fn()} onState={vi.fn()}>{(s, p) => <>{s}{p}</>}</TeacherTodayAttendance>)
    expect(await screen.findByLabelText('Room: 1 unmarked')).toBeTruthy()
  })
  it('does not report success for unconfirmed marks or blocked Bara students', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue({ ok: true, json: async () => ({ ...roster, mode: 'bara' }) }))
    const state = vi.fn()
    mocks.bara.mockReturnValue({
      view: { classroomId: roomId, classDate: '2026-12-28', sync: { state: 'current' } },
      attendanceReady: true, studentsById: new Map(roster.students.map(student => [student.id, { studentId: student.id, status: 'present' }])),
      pendingStudentIds: new Set(), blockedStudentIds: new Set([studentId]), hasUnconfirmedMarks: true,
      submitMarks: mocks.submit,
    })
    renderAttendance(false, state)
    expect(await screen.findByLabelText('Room: Attendance pending')).toBeTruthy()
    expect(screen.queryByText('All marked')).toBeNull()
    expect(state).toHaveBeenLastCalledWith(roomId, { complete: false, pending: false })
  })

  it('shows a confirmed Bara summary after closing with some students unmarked', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue({ ok: true, json: async () => ({ ...roster, mode: 'bara' }) }))
    mocks.bara.mockReturnValue({
      view: { classroomId: roomId, classDate: '2026-12-28', sync: { state: 'current' }, students: roster.students.map(student => ({ studentId: student.id })) },
      attendanceReady: true, studentsById: new Map([[studentId, { studentId, status: 'unmarked' }], [roster.students[1].id, { studentId: roster.students[1].id, status: 'present' }]]),
      pendingStudentIds: new Set(), blockedStudentIds: new Set(), submitMarks: mocks.submit,
    })
    renderAttendance(false)
    expect(await screen.findByLabelText('Room: 1 unmarked')).toBeTruthy()
  })
  it('hides names after a failed roster refresh and retries both reads', async () => {
    const loadView = vi.fn()
    mocks.manual.mockReturnValue({
      view: { classroomId: roomId, classDate: '2026-12-28', membershipVersion: 'test-version' }, settings: { sourceMode: 'log' },
      overridesByStudentId: new Map(), pendingStudentIds: new Set(), canMark: true, loadView, submitMarks: mocks.submit,
    })
    renderAttendance()
    expect(await screen.findByText('Alex A')).toBeTruthy()
    vi.mocked(fetch).mockRejectedValueOnce(new Error('offline'))
    fireEvent(document, new Event('visibilitychange'))
    expect(await screen.findByText('Retry')).toBeTruthy()
    expect(screen.queryByText('Alex A')).toBeNull()
    fireEvent.click(screen.getByText('Retry'))
    expect(await screen.findByText('Alex A')).toBeTruthy()
    expect(loadView).toHaveBeenCalledWith(true)
  })
  it('shows an empty verified roster', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue({ ok: true, json: async () => ({ ...roster, students: [] }) }))
    renderAttendance()
    expect(await screen.findByText('No students')).toBeTruthy()
  })

  it('keeps names hidden throughout a slow retry after a denied roster', async () => {
    const loadView = vi.fn().mockResolvedValue(null)
    mocks.manual.mockReturnValue({ view: { classroomId: roomId, classDate: '2026-12-28', membershipVersion: 'test-version' }, settings: { sourceMode: 'log' }, overridesByStudentId: new Map(), pendingStudentIds: new Set(), canMark: true, loadView, submitMarks: mocks.submit })
    renderAttendance()
    expect(await screen.findByText('Alex A')).toBeTruthy()
    vi.mocked(fetch).mockResolvedValueOnce({ ok: false } as Response)
    fireEvent(document, new Event('visibilitychange'))
    expect(await screen.findByText('Retry')).toBeTruthy()
    let resolve!: (value: any) => void
    vi.mocked(fetch).mockImplementationOnce(() => new Promise(r => { resolve = r }))
    fireEvent.click(screen.getByText('Retry'))
    expect(screen.queryByText('Alex A')).toBeNull()
    resolve({ ok: true, json: async () => roster })
    expect(await screen.findByText('Alex A')).toBeTruthy()
  })
  it('blocks marks and offers retry when Bara contains an extra student', async () => {
    vi.mocked(fetch).mockResolvedValue({ ok: true, json: async () => ({ ...roster, mode: 'bara' }) } as Response)
    const students = [...roster.students.map(student => ({ studentId: student.id, status: 'unmarked' })), { studentId: 'extra', status: 'unmarked' }]
    mocks.bara.mockReturnValue({ view: { classroomId: roomId, classDate: '2026-12-28', sync: { state: 'current' }, students }, attendanceReady: true, canMark: true, studentsById: new Map(students.map(student => [student.studentId, student])), pendingStudentIds: new Set(), blockedStudentIds: new Set(), loadView: vi.fn(), submitMarks: mocks.submit })
    renderAttendance()
    expect(await screen.findByText('Retry')).toBeTruthy()
    expect(screen.queryByText('Mark Alex A present')).toBeNull()
  })
  it('blocks marks while Daily refreshes', async () => {
    mocks.manual.mockReturnValue({ view: { classroomId: roomId, classDate: '2026-12-28', membershipVersion: 'test-version' }, refreshing: true, settings: { sourceMode: 'log' }, overridesByStudentId: new Map(), pendingStudentIds: new Set(), canMark: true, submitMarks: mocks.submit })
    renderAttendance()
    expect(await screen.findByText('Mark Alex A present')).toBeDisabled()
  })

  it('revalidates lingering unconfirmed manual marks after writes drain and retries without posting', async () => {
    let finish!: () => void
    mocks.submit.mockImplementationOnce(() => new Promise<void>(resolve => { finish = resolve }))
    const loadView = vi.fn().mockResolvedValue(null)
    const base = { view: { classroomId: roomId, classDate: '2026-12-28', membershipVersion: 'test-version' }, settings: { sourceMode: 'log' }, overridesByStudentId: new Map(), pendingStudentIds: new Set<string>(), canMark: true, loadView, submitMarks: mocks.submit }
    mocks.manual.mockReturnValue(base)
    const result = renderAttendance()
    fireEvent.click(await screen.findByText('Mark Alex A present'))
    mocks.manual.mockReturnValue({ ...base, hasUnconfirmedMarks: true })
    finish()
    await waitFor(() => expect(loadView).toHaveBeenCalledWith(true))
    result.rerender(<TeacherTodayAttendance roomId={roomId} title="Room" date="2026-12-28" userId={userId} open disabled={false} onOpen={vi.fn()} onState={vi.fn()}>{(s, p) => <>{s}{p}</>}</TeacherTodayAttendance>)
    fireEvent.click(await screen.findByText('Retry'))
    expect(mocks.submit).toHaveBeenCalledTimes(1)
  })

  it('waits for the refreshed roster before reporting the final manual mark complete', async () => {
    let finish!: () => void
    let releaseRoster!: (value: any) => void
    vi.mocked(fetch).mockResolvedValueOnce({ ok: true, json: async () => roster } as Response)
      .mockImplementationOnce(() => new Promise(resolve => { releaseRoster = resolve }))
    mocks.submit.mockImplementationOnce(() => new Promise<void>(resolve => { finish = resolve }))
    const base = { view: { classroomId: roomId, classDate: '2026-12-28', membershipVersion: 'test-version' }, settings: { sourceMode: 'log' }, overridesByStudentId: new Map(), pendingStudentIds: new Set<string>(), canMark: true, loadView: vi.fn(), submitMarks: mocks.submit }
    mocks.manual.mockReturnValue(base)
    const onState = vi.fn()
    renderAttendance(true, onState)
    fireEvent.click(await screen.findByText('Mark Alex A present'))
    expect(mocks.submit).toHaveBeenCalledTimes(1)
    mocks.manual.mockReturnValue({ ...base, overridesByStudentId: new Map([[studentId, 'present']]) })
    await act(async () => { finish() })
    await waitFor(() => expect(releaseRoster).toBeDefined())
    expect(onState.mock.calls.some(([, state]) => state.complete)).toBe(false)
    await act(async () => { releaseRoster({ ok: true, json: async () => roster }) })
    await waitFor(() => expect(onState).toHaveBeenLastCalledWith(roomId, { complete: true, pending: false }))
    expect(mocks.submit).toHaveBeenCalledTimes(1)
  })

  it('keeps a denied roster hidden when a second write triggers a background retry', async () => {
    let finishA!: () => void
    let finishB!: () => void
    let deny!: (value: any) => void
    let approve!: (value: any) => void
    const bothUnmarked = { ...roster, students: roster.students.map(student => ({ ...student, hasLog: false })) }
    vi.mocked(fetch).mockResolvedValueOnce({ ok: true, json: async () => bothUnmarked } as Response)
      .mockImplementationOnce(() => new Promise(resolve => { deny = resolve }))
      .mockImplementationOnce(() => new Promise(resolve => { approve = resolve }))
    mocks.submit.mockImplementationOnce(() => new Promise<void>(resolve => { finishA = resolve }))
      .mockImplementationOnce(() => new Promise<void>(resolve => { finishB = resolve }))
    const onState = vi.fn()
    const result = renderAttendance(true, onState)
    fireEvent.click(await screen.findByText('Mark Alex A present'))
    await act(async () => { finishA() })
    await waitFor(() => expect(deny).toBeDefined())
    expect(onState).toHaveBeenLastCalledWith(roomId, { complete: false, pending: false })
    // A verified roster still permits a second mark during a background refresh.
    fireEvent.click(screen.getByText('Mark Blair B present'))
    expect(mocks.submit).toHaveBeenCalledTimes(2)
    await act(async () => { deny({ ok: false }) })
    expect(screen.queryByText('Alex A')).toBeNull()
    mocks.manual.mockReturnValue({ view: { classroomId: roomId, classDate: '2026-12-28', membershipVersion: 'test-version' }, settings: { sourceMode: 'log' }, overridesByStudentId: new Map(roster.students.map(student => [student.id, 'present'])), pendingStudentIds: new Set(), canMark: true, submitMarks: mocks.submit })
    await act(async () => { finishB() })
    await waitFor(() => expect(approve).toBeDefined())
    expect(screen.queryByText('Alex A')).toBeNull()
    expect(screen.queryByText('Blair B')).toBeNull()
    expect(screen.queryByText('All marked')).toBeNull()
    expect(onState).toHaveBeenLastCalledWith(roomId, { complete: false, pending: false })
    await act(async () => { approve({ ok: true, json: async () => bothUnmarked }) })
    await waitFor(() => expect(onState).toHaveBeenLastCalledWith(roomId, { complete: true, pending: false }))
    result.unmount()
  })

  it('hides manual statuses and permits retry when the same student has a new enrollment', async () => {
    const loadView = vi.fn().mockResolvedValue(null)
    const base = { view: { classroomId: roomId, classDate: '2026-12-28', membershipVersion: 'old-version' }, settings: { sourceMode: 'manual' }, overridesByStudentId: new Map([[studentId, 'present']]), pendingStudentIds: new Set(), canMark: true, loadView, submitMarks: mocks.submit }
    mocks.manual.mockReturnValue(base)
    const onState = vi.fn()
    const result = renderAttendance(true, onState)
    expect(await screen.findByText('Retry')).toBeTruthy()
    expect(screen.queryByText('Alex A')).toBeNull()
    expect(onState).toHaveBeenLastCalledWith(roomId, { complete: false, pending: false })
    fireEvent.click(screen.getByText('Retry'))
    expect(loadView).toHaveBeenCalledWith(true)
    mocks.manual.mockReturnValue({ ...base, view: { ...base.view, membershipVersion: 'test-version' } })
    result.rerender(<TeacherTodayAttendance roomId={roomId} title="Room" date="2026-12-28" userId={userId} open disabled={false} onOpen={vi.fn()} onState={onState}>{(s, p) => <>{s}{p}</>}</TeacherTodayAttendance>)
    expect(await screen.findByText('Blair B')).toBeTruthy()
    fireEvent.click(screen.getByText('Mark Blair B present'))
    expect(mocks.submit).toHaveBeenCalledWith([roster.students[1].id], 'present')
  })

  it('checks Bara enrollment generations only for membership-aware views', async () => {
    vi.mocked(fetch).mockResolvedValue({ ok: true, json: async () => ({ ...roster, mode: 'bara' }) } as Response)
    const students = roster.students.map(student => ({ studentId: student.id, status: 'unmarked', membershipGenerationId: student.enrollmentId }))
    const base = { view: { classroomId: roomId, classDate: '2026-12-28', sync: { state: 'current' }, membershipAware: true, students: [{ ...students[0], membershipGenerationId: '77777777-7777-4777-8777-777777777777' }, students[1]] }, attendanceReady: true, canMark: true, studentsById: new Map(students.map(student => [student.studentId, student])), pendingStudentIds: new Set(), blockedStudentIds: new Set(), loadView: vi.fn(), submitMarks: mocks.submit }
    mocks.bara.mockReturnValue(base)
    const onState = vi.fn()
    const result = renderAttendance(true, onState)
    expect(await screen.findByText('Retry')).toBeTruthy()
    expect(screen.queryByText('Alex A')).toBeNull()
    expect(onState).toHaveBeenLastCalledWith(roomId, { complete: false, pending: false })
    fireEvent.click(screen.getByText('Retry'))
    expect(base.loadView).toHaveBeenCalledWith(true)
    mocks.bara.mockReturnValue({ ...base, view: { ...base.view, students } })
    result.rerender(<TeacherTodayAttendance roomId={roomId} title="Room" date="2026-12-28" userId={userId} open disabled={false} onOpen={vi.fn()} onState={onState}>{(s, p) => <>{s}{p}</>}</TeacherTodayAttendance>)
    fireEvent.click(await screen.findByText('Mark Alex A present'))
    expect(mocks.submit).toHaveBeenCalledWith([studentId], 'present')
  })

  it('rejects a mark immediately after Toronto midnight', async () => {
    renderAttendance()
    const button = await screen.findByText('Mark Alex A present')
    vi.setSystemTime(new Date('2026-12-29T05:00:00Z'))
    fireEvent.click(button)
    expect(mocks.submit).not.toHaveBeenCalled()
  })
  it('disables Bara marks when the view is stale', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue({ ok: true, json: async () => ({ ...roster, mode: 'bara' }) }))
    mocks.bara.mockReturnValue({ view: { classroomId: roomId, classDate: '2026-12-28', sync: { state: 'stale' } },
      attendanceReady: true, hasUnconfirmedView: true, canMark: true,
      studentsById: new Map(roster.students.map(student => [student.id, { studentId: student.id, status: 'unmarked' }])),
      pendingStudentIds: new Set(), blockedStudentIds: new Set(), submitMarks: mocks.submit })
    renderAttendance()
    expect(await screen.findByText('Retry')).toBeTruthy()
    expect(mocks.submit).not.toHaveBeenCalled()
  })

})
