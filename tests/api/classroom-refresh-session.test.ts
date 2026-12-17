import { NextRequest } from 'next/server'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { AUTH_SESSION_VERSION } from '@/lib/auth-session-policy'
import { GET as attendance } from '@/app/api/student/attendance/status/route'
import { GET as items } from '@/app/api/student/classrooms/[id]/gradebook-items/route'
import { GET as grades } from '@/app/api/student/classrooms/[id]/grades/route'
import { GET as studentSurveys } from '@/app/api/student/surveys/route'
import { POST as respond } from '@/app/api/student/surveys/[id]/respond/route'
import { GET as teacherSurveys } from '@/app/api/teacher/surveys/route'
import { GET as surveyDetail } from '@/app/api/teacher/surveys/[id]/route'
import { POST as saveItem } from '@/app/api/teacher/gradebook/items/route'
import { GET as entries } from '@/app/api/student/entries/route'
import { GET as notifications } from '@/app/api/student/notifications/route'
import { GET as testSession } from '@/app/api/student/tests/[id]/session-status/route'
import { POST as startTest } from '@/app/api/student/tests/[id]/start/route'
import { GET as teacherAttendance } from '@/app/api/teacher/attendance/session/route'
import { POST as marks } from '@/app/api/teacher/attendance/marks/route'
import { GET as logs } from '@/app/api/teacher/logs/route'
import { GET as summary } from '@/app/api/teacher/log-summary/route'
import { GET as history } from '@/app/api/teacher/student-history/route'
import { GET as results } from '@/app/api/teacher/tests/[id]/results/route'
import { POST as returnTest } from '@/app/api/teacher/tests/[id]/return/route'

const db = vi.hoisted(() => ({ rpc: vi.fn(), from: vi.fn(), readSession: vi.fn() }))
vi.mock('next/headers', () => ({ cookies: async () => ({}) }))
vi.mock('iron-session', () => ({ getIronSession: async () => ({ auth: { version: AUTH_SESSION_VERSION, token: 'synthetic' } }) }))
vi.mock('@/lib/supabase', () => ({ getServiceRoleClient: () => db }))

const actor = '11111111-1111-4111-8111-111111111111'
const classroom = '22222222-2222-4222-8222-222222222222'
const id = '33333333-3333-4333-8333-333333333333'
const manifest = 'a'.repeat(64)
const session = {
  s: { id: actor, v: 1, source: 'password', workos: null, expiry: '2100-01-01T00:00:00Z' },
  u: { id: actor, v: 1, email: 'student@example.invalid', role: 'student', workos: null },
  a: { version: 2, registry_revision: 1, actor_id: actor, bootstrap_manifest_sha256: manifest, admitted: true, bootstrap_member: false },
}
const ok = (data: unknown) => ({ status: 200, data, error: null })
const original = {
  user_id: actor, credential_version: 1, auth_source: 'password', workos_user_id: null,
  users: { id: actor, role: 'student', email: session.u.email, workos_user_id: null, auth_credential_version: 1 },
}
const registry = 'read_classroom_experience_admission_v2'
const combined = 'read_session_admission_v1'
const query = `?classroom_id=${classroom}&date=2026-12-16`
const classworkRoutes = [
  { path: `teacher/surveys?classroom_id=${classroom}&summary=1`, get: teacherSurveys, resource: 'get_survey_summaries_for_owner_v1', status: 403 },
  { path: `teacher/surveys?classroom_id=${classroom}`, get: teacherSurveys, resource: 'get_surveys_for_owner_v1', status: 403 },
  { path: `student/surveys?classroom_id=${classroom}`, get: studentSurveys, resource: 'get_surveys_for_member_v1', status: 403 },
  { path: `student/classrooms/${id}/gradebook-items`, get: items, resource: 'get_gradebook_for_member_v1', status: 403 },
]
const routes = [
  ...classworkRoutes,
  { path: 'student/attendance/status', get: attendance, resource: 'read_attendance_membership_status_v1', status: 503 },
  { path: `student/entries?classroom_id=${classroom}`, get: entries, resource: 'classrooms', status: 404 },
  { path: `student/notifications?classroom_id=${classroom}`, get: notifications, resource: 'read_student_notification_counts_v1', status: 403 },
  { path: `student/tests/${id}/session-status`, get: testSession, resource: 'read_test_session_for_member_v1', status: 403 },
  { path: `teacher/attendance/session${query}`, get: teacherAttendance, resource: 'read_attendance_membership_session_for_owner_v1', status: 503 },
  { path: `teacher/logs${query}`, get: logs, resource: 'classrooms', status: 404 },
  { path: `teacher/log-summary${query}`, get: summary, resource: 'classrooms', status: 404 },
  { path: `teacher/tests/${id}/results`, get: results, resource: 'test_owner_workflow_v1', status: 403 },
]

describe('classroom refresh authorization', () => {
  beforeEach(() => {
    vi.resetAllMocks()
    vi.stubEnv('PIKA_CLASSROOM_EXPERIENCE_ADMISSION', JSON.stringify({
      version: 2, source: 'registry', bootstrapManifestSha256: manifest,
    }))
    vi.stubEnv('PIKA_SEPARATE_SESSION_READS', '0')
    vi.stubEnv('WORKOS_MAGIC_AUTH_PILOT', 'false')
    db.readSession.mockResolvedValue(ok(original))
    db.from.mockImplementation(table => {
      const builder = {
        select: () => builder,
        eq: () => builder,
        gt: () => builder,
        maybeSingle: table === 'auth_sessions' ? db.readSession : async () => ok(null),
      }
      return builder
    })
    db.rpc.mockImplementation(name => {
      if (name === combined) return Promise.resolve(ok(session))
      if (name === registry) return Promise.resolve(ok(session.a))
      // Admission alone must never grant resource access.
      const denied = { status: 403, data: null, error: { code: 'PT403', message: 'private' } }
      if (name.startsWith('get_survey')) return Promise.resolve(denied)
      if (name === 'get_gradebook_for_member_v1') return { abortSignal: () => denied }
      if (name === 'read_test_session_for_member_v1') return { abortSignal: () => ok({
        version: 1, actor_id: actor, test_id: id, classroom_id: classroom, outcome: 'forbidden', projection: null,
      }) }
      if (name === 'read_student_notification_counts_v1') return { abortSignal: () => ok({ ok: false, status: 403 }) }
      return { abortSignal: () => ({ data: null, error: { code: 'PT403', message: 'private' } }) }
    })
  })
  afterEach(() => vi.unstubAllEnvs())

  it.each(routes)('checks the resource and detects revocation on the next GET $path', async ({ path, get, resource, status }) => {
    const refresh = () => get(new NextRequest(`http://localhost/api/${path}`), { params: Promise.resolve({ id }) })
    const response = await refresh()
    expect(response.status).toBe(status)
    expect(db.rpc.mock.calls.map(([name]) => name)).toEqual(resource === 'classrooms' ? [combined] : [combined, resource])
    expect(db.from.mock.calls).toEqual(resource === 'classrooms' ? [['classrooms']] : [])

    vi.clearAllMocks()
    db.rpc.mockResolvedValueOnce(ok({ s: null, u: null, a: null }))
    expect((await refresh()).status).toBe(401)
    expect(db.rpc).toHaveBeenCalledExactlyOnceWith(combined, expect.anything())
    expect(db.from).not.toHaveBeenCalled()
  })

  it('fails closed on a lost lookup even if the separate session probe succeeds', async () => {
    db.rpc.mockRejectedValueOnce(new Error('transport'))
    const request = new NextRequest(`http://localhost/api/student/tests/${id}/session-status`)
    const response = await testSession(request, { params: Promise.resolve({ id }) })
    expect(response.status).toBe(503)
    expect(await response.json()).toEqual({ error: 'Session lookup unavailable' })
    expect(db.rpc).toHaveBeenCalledExactlyOnceWith(combined, expect.anything())
    expect(db.readSession).toHaveBeenCalledOnce()
  })

  it('restores the separate session and registry reads on rollback', async () => {
    vi.stubEnv('PIKA_SEPARATE_SESSION_READS', '1')
    const request = new NextRequest(`http://localhost/api/student/tests/${id}/session-status`)
    expect((await testSession(request, { params: Promise.resolve({ id }) })).status).toBe(403)
    expect(db.from).toHaveBeenCalledExactlyOnceWith('auth_sessions')
    expect(db.rpc.mock.calls.map(([name]) => name)).toEqual([registry, 'read_test_session_for_member_v1'])
  })

  it.each(classworkRoutes)('preserves the resource check on rollback for $path', async ({ get, resource, path }) => {
    vi.stubEnv('PIKA_SEPARATE_SESSION_READS', '1')
    const response = await get(new NextRequest(`http://localhost/api/${path}`), { params: Promise.resolve({ id }) })
    expect(response.status).toBe(403)
    expect(await response.json()).toEqual({ error: 'Forbidden' })
    expect(db.from).toHaveBeenCalledExactlyOnceWith('auth_sessions')
    expect(db.rpc.mock.calls.map(([name]) => name)).toEqual([registry, resource])
    expect(db.rpc.mock.calls[1][1]).toMatchObject({
      p_actor_id: actor, ...(get === items ? { p_classroom_id: id, p_view: 'items' } : { p_classroom_id: classroom }),
    })
  })

  it.each([history, startTest, marks, returnTest, grades, surveyDetail, respond, saveItem])('keeps unrelated reads and mutations on their original lookup %#', async route => {
    db.readSession.mockResolvedValueOnce(ok(null))
    const response = await route(new NextRequest('http://localhost/api', { method: [history, grades, surveyDetail].includes(route) ? 'GET' : 'POST' }),
      { params: Promise.resolve({ id }) })
    expect(response.status).toBe(401)
    expect(db.from).toHaveBeenCalledExactlyOnceWith('auth_sessions')
    expect(db.rpc).not.toHaveBeenCalled()
  })
})
