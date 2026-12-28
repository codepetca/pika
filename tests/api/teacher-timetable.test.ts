import { afterEach, describe, expect, it, vi } from 'vitest'
import { NextRequest } from 'next/server'
import { GET, PUT } from '@/app/api/teacher/today/timetable/route'

const actor = { id: '11111111-1111-4111-8111-111111111111', role: 'teacher' }
vi.mock('@/lib/auth', () => ({ requireRole: vi.fn(async () => actor) }))
vi.mock('@/lib/supabase', () => ({ getServiceRoleClient: vi.fn(() => ({})) }))
vi.mock('@/lib/server/teacher-today', () => ({ isTeacherTodayEnabled: () => process.env.PIKA_TEACHER_TODAY_ENABLED === 'true', loadAuthorizedTodayRooms: vi.fn() }))
vi.mock('@/lib/server/teacher-timetable', async (importOriginal) => ({
  ...await importOriginal<typeof import('@/lib/server/teacher-timetable')>(),
  readTeacherTimetable: vi.fn(async () => ({ revision: null, config: null })),
  writeTeacherTimetable: vi.fn(async () => ({ revision: 'a'.repeat(64), config: null })),
}))
vi.mock('@/lib/server/diagnostics', () => ({ logServerError: vi.fn(() => 'synthetic') }))
const context = { params: Promise.resolve({}) }
afterEach(() => vi.unstubAllEnvs())
describe('timetable route', () => {
  it('returns successful responses with no-store', async () => {
    vi.stubEnv('PIKA_TEACHER_TODAY_ENABLED', 'true'); vi.stubEnv('PIKA_TEACHER_TIMETABLE_ENABLED', 'true')
    const headers = { 'x-pika-teacher': actor.id, 'content-type': 'application/json' }
    const responses = [
      await GET(new NextRequest('http://localhost/api/teacher/today/timetable', { headers }), context),
      await PUT(new NextRequest('http://localhost/api/teacher/today/timetable', { method: 'PUT', headers, body: JSON.stringify({ revision: 'a'.repeat(64), config: null, date: '2026-12-27' }) }), context),
    ]
    for (const response of responses) {
      expect(response.status).toBe(200)
      expect(response.headers.get('cache-control')).toBe('no-store')
    }
    expect(await responses[0].json()).toEqual({ revision: null, config: null })
    expect(await responses[1].json()).toEqual({ revision: 'a'.repeat(64), config: null })
  })
  it('gates both endpoints and returns no-store errors', async () => {
    vi.stubEnv('PIKA_TEACHER_TODAY_ENABLED', 'true'); vi.stubEnv('PIKA_TEACHER_TIMETABLE_ENABLED', 'true')
    for (const method of [GET, PUT]) {
      const response = await method(new NextRequest('http://localhost/api/teacher/today/timetable', { method: method === GET ? 'GET' : 'PUT' }), context)
      expect(response.status).toBe(403)
      expect(response.headers.get('cache-control')).toBe('no-store')
    }
    vi.stubEnv('PIKA_TEACHER_TIMETABLE_ENABLED', 'false')
    const disabled = await GET(new NextRequest('http://localhost/api/teacher/today/timetable', { headers: { 'x-pika-teacher': actor.id } }), context)
    expect(disabled.status).toBe(404)
  })
  it('rejects invalid media type and malformed payloads', async () => {
    vi.stubEnv('PIKA_TEACHER_TODAY_ENABLED', 'true'); vi.stubEnv('PIKA_TEACHER_TIMETABLE_ENABLED', 'true')
    const request = (body: string, type: string) => new NextRequest('http://localhost/api/teacher/today/timetable', { method: 'PUT', headers: { 'x-pika-teacher': actor.id, 'content-type': type }, body })
    expect((await PUT(request('{}', 'text/plain'), context)).status).toBe(415)
    expect((await PUT(request('{', 'application/json'), context)).status).toBe(400)
    expect((await PUT(request('{"revision":null,"config":null,"date":"2026-12-27","extra":true}', 'application/json'), context)).status).toBe(400)
  })
})
