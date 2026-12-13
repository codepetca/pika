// @vitest-environment node
import { NextRequest } from 'next/server'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { GET, PATCH } from '@/app/api/teacher/tests/[id]/paper/review/route'
import { ApiError } from '@/lib/api-error'

const { rpc, authorize } = vi.hoisted(() => ({ rpc: vi.fn(), authorize: vi.fn() }))
vi.mock('@/lib/supabase', () => ({ getServiceRoleClient: () => ({ rpc }) }))
vi.mock('@/lib/server/paper-test-source', () => ({ authorizePaperTestActor: authorize }))

const testId = '426c57e5-435a-4280-834a-aa056bb32562'
const ctx = { params: Promise.resolve({ id: testId }) }
const path = 'http://localhost/api/teacher/tests/' + testId + '/paper/review'
function patch(body: unknown) {
  return PATCH(new NextRequest(path, { method: 'PATCH', body: JSON.stringify(body),
    headers: { 'Content-Type': 'application/json' } }), ctx)
}

describe('teacher paper review setting', () => {
  beforeEach(() => {
    vi.resetAllMocks()
    authorize.mockResolvedValue({ actorMode: 'shared', actorId: 'owner-id' })
    rpc.mockResolvedValue({ data: { enabled: false, has_paper: true }, error: null })
  })

  it('reads the owner-specific setting without caching', async () => {
    const res = await GET(new NextRequest(path), ctx)
    expect(await res.json()).toEqual({ enabled: false, has_paper: true })
    expect(res.headers.get('cache-control')).toContain('no-store')
    expect(rpc).toHaveBeenCalledWith('paper_test_review_v1', {
      p_actor_id: 'owner-id', p_actor_mode: 'shared', p_test_id: testId, p_audience: 'teacher',
    })
  })

  it('only sets the explicit boolean, using the authenticated teacher', async () => {
    for (const body of [null, {}, { enabled: 'false' }, { enabled: true, actorId: 'other' }]) {
      expect((await patch(body)).status).toBe(400)
    }
    expect(rpc).not.toHaveBeenCalled()
    authorize.mockResolvedValue({ actorMode: 'existing', actorId: 'owner-id' })
    expect((await patch({ enabled: false })).status).toBe(200)
    expect(rpc).toHaveBeenCalledWith('paper_test_review_v1', {
      p_actor_id: 'owner-id', p_actor_mode: 'existing', p_test_id: testId, p_audience: 'teacher', p_enabled: false,
    })
  })

  it('rejects unauthorized, conflicting, or indeterminate updates', async () => {
    authorize.mockRejectedValueOnce(new ApiError(403, 'Forbidden'))
    expect((await patch({ enabled: true })).status).toBe(403)
    expect(rpc).not.toHaveBeenCalled()
    for (const [code, status] of [['PT403', 403], ['PT409', 409], ['other', 503]]) {
      rpc.mockResolvedValueOnce({ error: { code } })
      expect((await patch({ enabled: true })).status).toBe(status)
    }
    rpc.mockResolvedValueOnce({ data: { enabled: true } })
    expect((await patch({ enabled: true })).status).toBe(503)
  })
})
