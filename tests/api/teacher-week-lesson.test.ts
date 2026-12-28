import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { NextRequest } from 'next/server'
import { ApiError } from '@/lib/api-error'

const state = vi.hoisted(() => ({ rpc: vi.fn(), preflight: vi.fn(), enabled: true, role: 'teacher' }))
vi.mock('@/lib/server/contextual-lesson-plan-mutation', () => ({
  authorizeContextualLessonPlanMutationActor: async () => ({ user: { id: '00000000-0000-4000-8000-000000000001', role: state.role } }),
  preflightContextualLessonPlanMutation: state.preflight,
}))
vi.mock('@/lib/server/teacher-today', () => ({ isTeacherTodayEnabled: () => state.enabled }))
vi.mock('@/lib/supabase', () => ({ getServiceRoleClient: () => ({ rpc: state.rpc }) }))
import { PUT } from '@/app/api/teacher/today/week/lesson/route'

const actor = '00000000-0000-4000-8000-000000000001'
const room = '00000000-0000-4000-8000-000000000002'
const id = '00000000-0000-4000-8000-000000000003'
const date = '2026-12-28'
const revision = '2026-12-28T12:00:00.123456Z'
const input = { classroom_id: room, date, expected_id: id, expected_updated_at: revision, content_markdown: 'Synthetic lesson', mutation: { client_id: actor, sequence: 1 } }
const row = { id, classroom_id: room, date, content: { type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Synthetic lesson' }] }] }, content_markdown: 'Synthetic lesson', artifact_id: actor, source_artifact_id: null, source_blueprint_version_id: null, blueprint_archived_at: null, created_at: revision, updated_at: revision }
async function request(body: unknown = input, header: string | null = actor) {
  return PUT(new NextRequest('http://localhost/api/teacher/today/week/lesson', { method: 'PUT', headers: { 'Content-Type': 'application/json', ...(header ? { 'X-Pika-Teacher': header } : {}) }, body: JSON.stringify(body) }), { params: Promise.resolve({}) })
}
describe('conditional Week lesson save', () => {
  beforeEach(() => {
    vi.useFakeTimers().setSystemTime(new Date('2026-12-28T15:00:00Z'))
    vi.stubEnv('PIKA_TEACHER_TIMETABLE_ENABLED', 'true'); vi.stubEnv('PIKA_TEACHER_LIVE_PERIOD_ENABLED', 'true')
    state.enabled = true; state.role = 'teacher'; state.rpc.mockReset(); state.preflight.mockReset()
    state.preflight.mockResolvedValue({ actorId: actor, classroomId: room, date })
    state.rpc.mockResolvedValue({ data: { applied: true, lesson_plan: row }, error: null })
  })
  afterEach(() => { vi.useRealTimers(); vi.unstubAllEnvs() })
  it('sends the original revision to the service RPC', async () => {
    const response = await request()
    expect(response.status).toBe(200); expect(response.headers.get('cache-control')).toContain('no-store')
    expect(state.rpc).toHaveBeenCalledWith('save_week_lesson_for_owner_v1', expect.objectContaining({ p_actor_id: actor, p_expected_id: id, p_expected_updated_at: revision, p_classroom_id: room, p_sequence: 1 }))
  })
  it('creates without sending expected fields and accepts a new identity', async () => {
    const { expected_id: _id, expected_updated_at: _revision, ...create } = input
    const response = await request(create)
    expect(response.status).toBe(200)
    const args = state.rpc.mock.calls[0][1]
    expect(args).not.toHaveProperty('p_expected_id')
    expect(args).not.toHaveProperty('p_expected_updated_at')
  })
  it('requires both revision fields together and rejects students', async () => {
    const { expected_id: _id, ...missingId } = input
    const { expected_updated_at: _revision, ...missingRevision } = input
    expect((await request(missingId)).status).toBe(400)
    expect((await request(missingRevision)).status).toBe(400)
    state.role = 'student'
    expect((await request()).status).toBe(403)
    expect(state.rpc).not.toHaveBeenCalled()
  })
  it('does not depend on timetable or live-period flags', async () => {
    vi.stubEnv('PIKA_TEACHER_TIMETABLE_ENABLED', 'false')
    vi.stubEnv('PIKA_TEACHER_LIVE_PERIOD_ENABLED', 'false')
    expect((await request()).status).toBe(200)
  })
  it('returns unapplied responses without claiming success', async () => {
    state.rpc.mockResolvedValue({ data: { applied: false, lesson_plan: null }, error: null })
    expect(await (await request()).json()).toEqual({ applied: false, lesson_plan: null })
  })
  it.each([['PT409', 409], ['40001', 409], ['42501', 403], ['P0002', 404], ['22023', 400], ['other', 503]])('maps RPC error %s', async (code, status) => {
    state.rpc.mockResolvedValue({ data: null, error: { code } })
    expect((await request()).status).toBe(status)
  })
  it('fails closed on malformed or mismatched results and thrown RPCs', async () => {
    state.rpc.mockResolvedValueOnce({ data: { applied: true, lesson_plan: { ...row, id: actor } }, error: null }).mockResolvedValueOnce({ data: {}, error: null }).mockRejectedValueOnce(new Error('failed'))
    expect((await request()).status).toBe(503); expect((await request()).status).toBe(503); expect((await request()).status).toBe(503)
  })
  it('enforces gates, ownership, strict input and nonblank content before RPC', async () => {
    state.enabled = false; expect((await request()).status).toBe(404); state.enabled = true
    expect((await request(input, null)).status).toBe(403)
    expect((await request(input, 'invalid')).status).toBe(403)
    expect((await request(input, room)).status).toBe(403)
    expect((await request({ ...input, content_markdown: '  ' })).status).toBe(400)
    expect((await request({ ...input, expected_updated_at: 'bad' })).status).toBe(400)
    expect((await request({ ...input, extra: true })).status).toBe(400)
    state.preflight.mockRejectedValueOnce(new ApiError(403, 'Forbidden'))
    expect((await request()).status).toBe(403)
    expect(state.rpc).not.toHaveBeenCalled()
  })
})
