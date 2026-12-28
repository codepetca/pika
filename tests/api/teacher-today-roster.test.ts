import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { NextRequest } from 'next/server'

const teacherId = '00000000-0000-4000-8000-000000000001'
const classroomId = '00000000-0000-4000-8000-000000000002'
const studentId = '00000000-0000-4000-8000-000000000003'
const enrollmentId = '00000000-0000-4000-8000-000000000004'
const dayId = '00000000-0000-4000-8000-000000000005'
const entryId = '00000000-0000-4000-8000-000000000006'
const state = vi.hoisted(() => ({
  days: [] as any[], enrollments: [] as any[], rooms: [] as any[],
  access: 'disabled', calls: [] as Array<{ table: string; method: string; args: unknown[] }>,
}))
vi.mock('@/lib/server/contextual-teacher-daily-read', () => ({ authorizeTeacherDailyReadActor: async () => ({ mode: 'legacy', user: { id: '00000000-0000-4000-8000-000000000001', role: 'teacher' } }) }))
vi.mock('@/lib/server/teacher-today', () => ({ isTeacherTodayEnabled: () => process.env.PIKA_TEACHER_TODAY_ENABLED === 'true', loadAuthorizedTodayRooms: async () => ({ rooms: state.rooms, limited: false }) }))
vi.mock('@/lib/server/bara-attendance-scope', () => ({ getBaraAttendanceClassroomAccess: async () => ({ state: state.access }) }))
vi.mock('@/lib/supabase', () => ({ getServiceRoleClient: () => ({ from: (table: string) => {
  const result = { data: table === 'class_days' ? state.days : state.enrollments, error: null }
  const query: any = { then: (resolve: (value: unknown) => void) => resolve(result) }
  for (const method of ['select', 'eq', 'is', 'gt', 'order', 'limit']) query[method] = (...args: unknown[]) => {
    state.calls.push({ table, method, args })
    return query
  }
  return query
} }) }))
import { attendanceMembershipVersion } from '@/lib/server/attendance-membership-version'
import { GET } from '@/app/api/teacher/today/roster/route'

const date = '2026-12-28'
async function request(room = classroomId, requestedDate = date, header = teacherId) {
  return GET(new NextRequest(`http://localhost/api/teacher/today/roster?classroom_id=${room}&date=${requestedDate}`, { headers: { 'X-Pika-Teacher': header } }), { params: Promise.resolve({}) })
}
describe('today roster', () => {
  beforeEach(() => {
    vi.useFakeTimers().setSystemTime(new Date('2026-12-28T15:00:00Z'))
    vi.stubEnv('PIKA_TEACHER_TODAY_ENABLED', 'true')
    vi.stubEnv('PIKA_TEACHER_TIMETABLE_ENABLED', 'true')
    vi.stubEnv('PIKA_TEACHER_LIVE_PERIOD_ENABLED', 'true')
    state.access = 'disabled'
    state.calls = []
    state.rooms = [{ id: classroomId, feature_visibility: null }]
    const classroom = { id: classroomId, teacher_id: teacherId, archived_at: null }
    state.days = [{ id: dayId, classroom_id: classroomId, date, is_class_day: true, classroom }]
    state.enrollments = [{ id: enrollmentId, classroom_id: classroomId, student_id: studentId, classroom, learner: { id: studentId, email: 'student@example.test', profile: { user_id: studentId, first_name: 'A', last_name: 'Student' }, selected: [{ id: entryId, classroom_id: classroomId, student_id: studentId, date, text: ' example ' }] } }]
  })
  afterEach(() => { vi.useRealTimers(); vi.unstubAllEnvs() })
  it.each([false, true])('returns a minimal roster with mode for ready=%s', async ready => {
    state.access = ready ? 'ready' : 'disabled'
    const response = await request()
    expect(response.status).toBe(200)
    expect(response.headers.get('cache-control')).toContain('no-store')
    expect(await response.json()).toEqual({ classroomId, date, teacherId, mode: ready ? 'bara' : 'manual', ...(ready ? {} : { membershipVersion: attendanceMembershipVersion([{ student_id: studentId, id: enrollmentId }]) }), students: [{ id: studentId, ...(ready ? { enrollmentId } : {}), firstName: 'A', lastName: 'Student', hasLog: true }] })
  })
  it('changes the opaque manual binding after the same student reenrolls', async () => {
    const before = await (await request()).json()
    state.enrollments[0].id = '00000000-0000-4000-8000-000000000007'
    const after = await (await request()).json()
    expect(after.membershipVersion).not.toBe(before.membershipVersion)
    expect(after.students).toEqual(before.students)
    expect(JSON.stringify(after)).not.toContain(state.enrollments[0].id)
  })
  it('uses manual mode when attendance is hidden', async () => {
    state.access = 'not_configured'; state.rooms[0].feature_visibility = { attendance: false }
    expect((await (await request()).json()).mode).toBe('manual')
  })
  it('rejects disabled and mismatched accounts with no-store', async () => {
    process.env.PIKA_TEACHER_LIVE_PERIOD_ENABLED = 'false'
    const disabled = await request(); expect(disabled.status).toBe(404); expect(disabled.headers.get('cache-control')).toContain('no-store')
    process.env.PIKA_TEACHER_LIVE_PERIOD_ENABLED = 'true'
    process.env.PIKA_TEACHER_TIMETABLE_ENABLED = 'false'
    expect((await request()).status).toBe(404)
    process.env.PIKA_TEACHER_TIMETABLE_ENABLED = 'true'
    expect((await request(classroomId, date, studentId)).status).toBe(403)
  })
  it('fails closed when attendance access cannot be verified', async () => {
    state.access = 'not_configured'
    expect((await request()).status).toBe(503)
  })
  it('rejects stale dates, unknown rooms and unconfigured days', async () => {
    expect((await request(classroomId, '2026-12-27')).status).toBe(412)
    expect((await request(studentId)).status).toBe(404)
    state.days = []
    expect((await request()).status).toBe(404)
  })
  it('treats whitespace-only logs as incomplete', async () => {
    state.enrollments[0].learner.selected[0].text = '  '
    expect((await (await request()).json()).students[0].hasLog).toBe(false)
  })
  it('filters the embedded log by classroom and date and retains empty logs', async () => {
    state.enrollments[0].learner.selected = []
    const response = await request()
    expect((await response.json()).students[0].hasLog).toBe(false)
    expect(state.calls).toEqual(expect.arrayContaining([
      { table: 'classroom_enrollments', method: 'eq', args: ['learner.selected.classroom_id', classroomId] },
      { table: 'classroom_enrollments', method: 'eq', args: ['learner.selected.date', date] },
      { table: 'classroom_enrollments', method: 'limit', args: [2, { referencedTable: 'learner.selected' }] },
    ]))
  })
  it('rejects mismatched identities, profiles and malformed entry snapshots', async () => {
    state.enrollments[0].learner.id = teacherId
    expect((await request()).status).toBe(503)
    state.enrollments[0].learner.id = studentId
    state.enrollments[0].learner.profile.user_id = teacherId
    expect((await request()).status).toBe(503)
    state.enrollments[0].learner.profile.user_id = studentId
    state.enrollments[0].learner.selected[0].date = '2026-12-27'
    expect((await request()).status).toBe(503)
    state.enrollments[0].learner.selected = [state.enrollments[0].learner.selected[0], state.enrollments[0].learner.selected[0]]
    expect((await request()).status).toBe(503)
  })
  it('rejects duplicate and cross-room snapshots', async () => {
    state.enrollments.push(state.enrollments[0])
    expect((await request()).status).toBe(503)
    state.enrollments.pop(); state.enrollments[0].learner.selected[0].classroom_id = studentId
    expect((await request()).status).toBe(503)
  })
})
