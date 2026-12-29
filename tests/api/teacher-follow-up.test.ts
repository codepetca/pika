import { afterEach, describe, expect, it, vi } from 'vitest'
import { NextRequest } from 'next/server'
import { GET, POST } from '@/app/api/teacher/today/follow-up/route'
const actor = { id: '11111111-1111-4111-8111-111111111111', role: 'teacher' }
vi.mock('@/lib/auth', () => ({ requireRole: vi.fn(async () => actor) }))
vi.mock('@/lib/supabase', () => ({ getServiceRoleClient: vi.fn(() => ({})) }))
vi.mock('@/lib/server/teacher-today', () => ({ isTeacherTodayEnabled: () => true }))
vi.mock('@/lib/server/teacher-follow-up', async importOriginal => ({
  ...await importOriginal<typeof import('@/lib/server/teacher-follow-up')>(),
  readFollowUpSummary: vi.fn(async () => ({ count: 0, drafts: [] })),
  runFollowUpCommand: vi.fn(async () => ({ enrollments: [] })),
}))
vi.mock('@/lib/server/diagnostics', () => ({ logServerError: vi.fn(() => 'synthetic') }))
const context = { params: Promise.resolve({}) }
afterEach(() => vi.unstubAllEnvs())
describe('follow-up API', () => {
  it('enforces the account header and private no-store on success and errors', async () => {
    vi.stubEnv('PIKA_TEACHER_FOLLOW_UP_ENABLED', 'true')
    const ok = await GET(new NextRequest('http://localhost/api/teacher/today/follow-up', { headers: { 'x-pika-teacher': actor.id } }), context)
    const denied = await GET(new NextRequest('http://localhost/api/teacher/today/follow-up'), context)
    expect(ok.status).toBe(200)
    expect(denied.status).toBe(403)
    expect(ok.headers.get('cache-control')).toBe('private, no-store')
    expect(denied.headers.get('cache-control')).toBe('private, no-store')
  })
  it('rejects wrong content type, oversized and unexpected fields', async () => {
    vi.stubEnv('PIKA_TEACHER_FOLLOW_UP_ENABLED', 'true')
    const request = (body: string, type = 'application/json') => new NextRequest('http://localhost/api/teacher/today/follow-up', { method: 'POST', headers: { 'x-pika-teacher': actor.id, 'content-type': type }, body })
    expect((await POST(request('{}', 'text/plain'), context)).status).toBe(415)
    expect((await POST(request(' '.repeat(65537)), context)).status).toBe(413)
    expect((await POST(request('{"action":"details","teacherId":"other"}'), context)).status).toBe(400)
    expect((await POST(request('{"action":"details"}'), context)).status).toBe(200)
    const query = new NextRequest('http://localhost/api/teacher/today/follow-up?unexpected=1', { method: 'POST', headers: { 'x-pika-teacher': actor.id, 'content-type': 'application/json' }, body: '{"action":"details"}' })
    const rejected = await POST(query, context)
    expect(rejected.status).toBe(400)
    expect(rejected.headers.get('cache-control')).toBe('private, no-store')
  })
})
