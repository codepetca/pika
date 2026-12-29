import { beforeEach, describe, expect, it, vi } from 'vitest'

const mocks = vi.hoisted(() => ({ authorize: vi.fn(), preflight: vi.fn(), load: vi.fn(), save: vi.fn() }))
vi.mock('@/lib/server/contextual-lesson-plan-mutation', () => ({ authorizeContextualLessonPlanMutationActor: mocks.authorize, preflightContextualLessonPlanMutation: mocks.preflight }))
vi.mock('@/lib/server/lesson-sharing', () => ({ loadLessonShareTargets: mocks.load, writeSharedLesson: mocks.save }))
import { POST, PUT } from '@/app/api/teacher/lesson-sharing/route'

const actor = '11111111-1111-4111-8111-111111111111'
const source = { classroom_id: '22222222-2222-4222-8222-222222222222', id: '33333333-3333-4333-8333-333333333333', date: '2030-01-02', updated_at: '2030-01-01T12:00:00Z', source_artifact_id: '44444444-4444-4444-8444-444444444444', source_blueprint_version_id: '55555555-5555-4555-8555-555555555555' }
const target = { classroom_id: '66666666-6666-4666-8666-666666666666', id: '77777777-7777-4777-8777-777777777777', date: '2030-01-03', updated_at: '2030-01-01T12:00:00Z' }
const body = { source, target, content_markdown: 'Updated', mutation: { client_id: '88888888-8888-4888-8888-888888888888', sequence: 1 } }
function request(method: string, value: unknown, header = actor) { return new Request('http://localhost/api/teacher/lesson-sharing', { method, headers: { 'content-type': 'application/json', 'x-pika-teacher': header }, body: JSON.stringify(value) }) as never }
beforeEach(() => { vi.clearAllMocks(); mocks.authorize.mockResolvedValue({ user: { id: actor, role: 'teacher' } }); mocks.preflight.mockResolvedValue({ actorId: actor }); mocks.load.mockResolvedValue([]); mocks.save.mockResolvedValue({ ...target, title: 'Room', markdown: 'Updated' }) })
describe('shared lessons API', () => {
  it('requires matching teacher identity and preflights the source', async () => {
    expect((await POST(request('POST', { source }, target.id))).status).toBe(403)
    const response = await POST(request('POST', { source }))
    expect(response.status).toBe(200)
    expect(response.headers.get('cache-control')).toContain('no-store')
    expect(mocks.preflight).toHaveBeenCalledWith({ actorId: actor, params: { id: source.classroom_id, date: source.date } })
  })
  it('preflights both sides and delegates one guarded write', async () => {
    const response = await PUT(request('PUT', body))
    expect(response.status).toBe(200)
    expect(mocks.preflight).toHaveBeenCalledTimes(2)
    expect(mocks.save).toHaveBeenCalledWith(actor, body)
  })
  it('rejects students, invalid input and same room', async () => {
    mocks.authorize.mockResolvedValue({ user: { id: actor, role: 'student' } })
    expect((await POST(request('POST', { source }))).status).toBe(403)
    mocks.authorize.mockResolvedValue({ user: { id: actor, role: 'teacher' } })
    expect((await PUT(request('PUT', { ...body, content_markdown: ' ' }))).status).toBe(400)
    expect((await PUT(request('PUT', { ...body, target: { ...target, classroom_id: source.classroom_id } }))).status).toBe(400)
    expect(mocks.save).not.toHaveBeenCalled()
  })
})
