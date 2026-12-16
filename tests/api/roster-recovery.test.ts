import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { NextRequest } from 'next/server'
import { AuthenticationError, AuthorizationError, requireAuth, requireRole } from '@/lib/auth'
import { getServiceRoleClient } from '@/lib/supabase'
import { GET, POST } from '@/app/api/teacher/classrooms/[id]/roster/recovery/route'
import type { AuthenticatedUser } from '@/types'

vi.mock('@/lib/auth', async original => ({
  ...await original<typeof import('@/lib/auth')>(), requireAuth: vi.fn(), requireRole: vi.fn(),
}))
vi.mock('@/lib/supabase', () => ({ getServiceRoleClient: vi.fn() }))

const actor = '11111111-1111-4111-8111-111111111111'
const classroom = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'
const scope = { actor_id: actor, classroom_id: classroom }
const selection = {
  roster_id: 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',
  generation_id: 'cccccccc-cccc-4ccc-8ccc-cccccccccccc',
}
const removed = {
  ...selection, first_name: 'Test', last_name: 'Learner',
  removed_at: '2026-10-20T14:15:00+00:00', expires_at: '2026-11-19T15:15:00+00:00',
}
const context = { params: Promise.resolve({ id: classroom }) }
const get = () => GET(new NextRequest('http://localhost/recovery'), context)
const post = (body: unknown = selection) => POST(new NextRequest('http://localhost/recovery', {
  method: 'POST', headers: { origin: 'http://localhost', 'content-type': 'application/json' }, body: JSON.stringify(body),
}), context)
const rpc = vi.fn()
const owner = { id: actor, role: 'teacher', email: 'owner@example.test' } as AuthenticatedUser

describe('classroom roster recovery', () => {
  beforeEach(() => {
    vi.resetAllMocks()
    vi.stubEnv('PIKA_CLASSROOM_EXPERIENCE_ADMISSION', undefined)
    vi.mocked(requireRole).mockResolvedValue(owner)
    vi.mocked(getServiceRoleClient).mockReturnValue({ rpc } as unknown as ReturnType<typeof getServiceRoleClient>)
  })
  afterEach(() => vi.unstubAllEnvs())

  it('rejects a cross-origin recovery before calling the database', async () => {
    const response = await POST(new NextRequest('http://localhost/recovery', {
      method: 'POST', headers: { origin: 'https://unrelated.invalid' }, body: JSON.stringify(selection),
    }), context)
    expect(response.status).toBe(403)
    expect(rpc).not.toHaveBeenCalled()
  })

  it('lists the owner’s eligible roster rows with a deadline and no account identifiers', async () => {
    rpc.mockResolvedValue({ data: { ...scope, students: [removed] }, error: null })
    const response = await get()
    expect(requireRole).toHaveBeenCalledWith('teacher')
    expect(rpc).toHaveBeenCalledExactlyOnceWith('list_recoverable_students_v1', {
      p_actor_id: actor, p_classroom_id: classroom,
    })
    expect(response.headers.get('Cache-Control')).toContain('no-store')
    expect(await response.json()).toEqual({ students: [removed] })
  })

  it('passes the authenticated shared actor and the exact removal to the owner transaction', async () => {
    vi.stubEnv('PIKA_CLASSROOM_EXPERIENCE_ADMISSION', JSON.stringify({ version: 1, admittedUserIds: [actor] }))
    vi.mocked(requireAuth).mockResolvedValue({ ...owner, role: 'student' })
    rpc.mockResolvedValue({ data: { ...scope, ...selection, restored: true }, error: null })
    const response = await post()
    expect(requireRole).not.toHaveBeenCalled()
    expect(rpc).toHaveBeenCalledExactlyOnceWith('restore_classroom_student_v1', {
      p_actor_id: actor, p_classroom_id: classroom,
      p_roster_id: selection.roster_id, p_generation_id: selection.generation_id,
    })
    expect(await response.json()).toEqual({ success: true })
  })

  it('rejects unauthorized readers and writers before accessing recovery records', async () => {
    vi.mocked(requireRole).mockRejectedValueOnce(new AuthenticationError()).mockRejectedValueOnce(new AuthorizationError())
    expect((await get()).status).toBe(401)
    expect((await post()).status).toBe(403)
    expect(rpc).not.toHaveBeenCalled()
  })

  it.each([{}, { ...selection, actor_id: actor }, { ...selection, generation_id: null }, { ...selection, force: true }])(
    'rejects invalid selectors and extra authority %j', async body => {
      expect((await post(body)).status).toBe(400)
      expect(rpc).not.toHaveBeenCalled()
    })
  it.each([['42501', 403], ['PT409', 409], ['55000', 409], ['PGRST202', 503]])(
    'handles %s without disclosing database details or falling back', async (code, status) => {
      rpc.mockResolvedValue({ data: null, error: { code, message: 'private database details' } })
      const response = await post()
      expect(response.status).toBe(status)
      expect(response.headers.get('Cache-Control')).toContain('no-store')
      expect(await response.text()).not.toContain('private database details')
      expect(rpc).toHaveBeenCalledTimes(1)
    })
  it('rejects crossed scopes, repeated rows and stale transaction receipts', async () => {
    rpc.mockResolvedValueOnce({ data: { ...scope, actor_id: classroom, students: [removed] }, error: null })
      .mockResolvedValueOnce({ data: { ...scope, students: [removed, removed] }, error: null })
      .mockResolvedValueOnce({ data: { ...scope, ...selection, generation_id: actor, restored: true }, error: null })
    expect((await get()).status).toBe(503)
    expect((await get()).status).toBe(503)
    expect((await post()).status).toBe(503)
  })
  it('never retries a failed transport after a possible commit', async () => {
    rpc.mockRejectedValue(new Error('timeout'))
    expect((await post()).status).toBe(503)
    expect(rpc).toHaveBeenCalledTimes(1)
  })
})
