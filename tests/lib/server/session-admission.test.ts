import { createHash } from 'node:crypto'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { getServiceRoleClient } from '@/lib/supabase'
import { AuthenticationError, requireAuth } from '@/lib/auth'
import { withAdmissionRequestContext } from '@/lib/server/admission-request-context'
import { resolveAttendanceProtocolCompatibility, resolveClassroomExperienceAdmission } from '@/lib/server/classroom-experience-admission'
import { authorizeSharedClassroomDetailReadActor } from '@/lib/server/contextual-classroom-detail'

const mocks = vi.hoisted(() => ({
  rpc: vi.fn(), single: vi.fn(), session: vi.fn(), provider: vi.fn(), log: vi.fn(),
}))
vi.mock('next/headers', () => ({ cookies: async () => ({}) }))
vi.mock('iron-session', () => ({ getIronSession: mocks.session }))
vi.mock('@workos-inc/authkit-nextjs', () => ({ withAuth: mocks.provider }))
vi.mock('@/lib/server/diagnostics', () => ({ logServerError: mocks.log }))
vi.mock('@/lib/supabase', () => ({
  getServiceRoleClient: vi.fn(() => ({
    rpc: mocks.rpc,
    from: () => ({ select: () => ({ eq: () => ({ gt: () => ({ maybeSingle: mocks.single }) }) }) }),
  })),
}))

const actor = '00000000-0000-4000-8000-000000000101'
const other = '00000000-0000-4000-8000-000000000102'
const email = 'actor@example.invalid'
const manifest = 'a'.repeat(64)
const selector = 'PIKA_CLASSROOM_EXPERIENCE_ADMISSION'
const registry = { version: 2, source: 'registry', bootstrapManifestSha256: manifest }
const a = {
  version: 2, registry_revision: 1, actor_id: actor,
  bootstrap_manifest_sha256: manifest, admitted: true, bootstrap_member: false,
}
const s = { id: actor, v: 1, source: 'password', workos: null, expiry: '2100-01-01T00:00:00Z' }
const u = { id: actor, v: 1, email, role: 'student', workos: null }
const ok = (data: unknown) => ({ data, status: 200, error: null })
const read = () => withAdmissionRequestContext(() => authorizeSharedClassroomDetailReadActor())

describe('API session and classroom admission', () => {
  beforeEach(() => {
    vi.resetAllMocks()
    vi.stubEnv(selector, JSON.stringify(registry))
    vi.stubEnv('PIKA_SEPARATE_SESSION_READS', '0')
    vi.stubEnv('WORKOS_MAGIC_AUTH_PILOT', 'false')
    mocks.session.mockResolvedValue({ auth: { version: 3, token: 'synthetic' } })
    mocks.rpc.mockResolvedValue(ok({ s, u, a }))
    mocks.single.mockResolvedValue(ok({
      user_id: actor, credential_version: 1, auth_source: 'password', workos_user_id: null,
      users: { id: actor, role: 'student', email, workos_user_id: null, auth_credential_version: 1 },
    }))
  })
  afterEach(() => { vi.unstubAllEnvs() })

  it.each([{}, { auth: { version: 2, token: 'old' } }, { auth: { version: 3, token: '' } }])(
    'rejects a missing or invalid seal before either database read %#', async session => {
      mocks.session.mockResolvedValueOnce(session)
      await expect(read()).rejects.toBeInstanceOf(AuthenticationError)
      expect(getServiceRoleClient).not.toHaveBeenCalled()
    },
  )

  it('shares only the validated decision, preserving the narrower attendance cohort', async () => {
    await withAdmissionRequestContext(async () => {
      expect(await authorizeSharedClassroomDetailReadActor()).toMatchObject({ mode: 'shared', user: { id: actor } })
      expect(await resolveAttendanceProtocolCompatibility({ id: actor })).toEqual({ status: 'not-admitted' })
      expect(mocks.rpc).toHaveBeenCalledExactlyOnceWith('read_session_admission_v1', {
        p_token_hash: createHash('sha256').update('synthetic').digest('hex'), p_after: expect.any(String),
      })
      expect(mocks.single).not.toHaveBeenCalled()
    })
    mocks.rpc.mockResolvedValueOnce(ok({ s: null, u: null, a: null }))
    await expect(read()).rejects.toBeInstanceOf(AuthenticationError)
    expect(mocks.rpc).toHaveBeenCalledTimes(2)
  })

  it('does not reuse a session or overwrite a prior registry decision inside a request', async () => {
    mocks.rpc.mockResolvedValueOnce(ok({ ...a, admitted: false }))
    await withAdmissionRequestContext(async () => {
      expect(await resolveClassroomExperienceAdmission({ id: actor })).toEqual({ status: 'not-admitted' })
      expect(await authorizeSharedClassroomDetailReadActor()).toEqual({ mode: 'existing' })
      mocks.rpc.mockResolvedValueOnce(ok({ s: null, u: null, a: null }))
      await expect(authorizeSharedClassroomDetailReadActor()).rejects.toBeInstanceOf(AuthenticationError)
    })
  })

  it.each([
    { s, u: { ...u, id: other }, a },
    { s, u: { ...u, v: 2 }, a },
    { s: { ...s, expiry: '2000-01-01T00:00:00Z' }, u, a },
  ])('rejects an invalid session before sharing a decision %#', async data => {
    mocks.rpc.mockResolvedValueOnce(ok(data))
    await expect(read()).rejects.toBeInstanceOf(AuthenticationError)
  })

  it.each([
    { s, u, a: { ...a, actor_id: other } },
    { s, u, a: { ...a, bootstrap_manifest_sha256: 'b'.repeat(64) } },
    { s, u, a: { ...a, bootstrap_member: true, admitted: false } },
    { s, u, a: null }, { s, u }, { s, u: null, a }, { s, u, a, extra: true },
  ])('rejects invalid evidence without a legacy grant %#', async data => {
    mocks.rpc.mockResolvedValueOnce(ok(data))
    await expect(read()).rejects.toMatchObject({ statusCode: 503 })
    expect(mocks.single).not.toHaveBeenCalled()
  })

  it('requires a fresh matching verified external session', async () => {
    vi.stubEnv('WORKOS_MAGIC_AUTH_PILOT', 'true')
    mocks.rpc.mockResolvedValue(ok({ s: { ...s, source: 'workos', workos: 'ext' }, u: { ...u, workos: 'ext' }, a }))
    mocks.provider.mockResolvedValueOnce({ user: { id: 'ext', emailVerified: true, email } })
      .mockResolvedValueOnce({ user: { id: 'different', emailVerified: true, email } })
    expect(await read()).toMatchObject({ mode: 'shared' })
    await expect(read()).rejects.toBeInstanceOf(AuthenticationError)
  })

  it('uses both original reads only for the explicit missing RPC', async () => {
    mocks.rpc.mockResolvedValueOnce({ status: 404, data: null, error: {
      code: 'PGRST202', message: 'Could not find the function public.read_session_admission_v1(p_after, p_token_hash)',
    } }).mockResolvedValueOnce(ok(a))
    expect(await read()).toMatchObject({ mode: 'shared' })
    expect(mocks.single).toHaveBeenCalledOnce()
    expect(mocks.rpc).toHaveBeenLastCalledWith('read_classroom_experience_admission_v2', { p_actor_id: actor })
  })

  it('reports failures, denying access even if a session probe succeeds', async () => {
    mocks.rpc.mockResolvedValueOnce({ status: 404, data: null, error: { code: 'PGRST202', message: 'other function' } })
    await expect(read()).rejects.toMatchObject({ statusCode: 503 })
    expect(mocks.log).toHaveBeenCalledWith('auth.session', expect.anything())
    mocks.rpc.mockRejectedValueOnce(new Error('transport'))
    mocks.single.mockResolvedValueOnce(ok(null))
    await expect(read()).rejects.toBeInstanceOf(AuthenticationError)
  })

  it.each([
    [null, 'Could not find the function public.read_session_admission_v1_other()'],
    [null, undefined],
    [{}, 'Could not find the function public.read_session_admission_v1()'],
  ])('denies ambiguous missing-function responses %#', async (data, message) => {
    mocks.rpc.mockResolvedValueOnce({ status: 404, data, error: { code: 'PGRST202', message } })
    await expect(read()).rejects.toMatchObject({ statusCode: 503 })
    expect(mocks.rpc).toHaveBeenCalledOnce()
  })

  it.each(['SDK error', 'empty 204', 'rejection', 'timeout'])('does not sign out on a failed probe — %s', async failure => {
    mocks.rpc.mockRejectedValueOnce(new Error('transport'))
    if (failure === 'timeout') {
      vi.useFakeTimers()
      try {
        const transport = vi.fn((_request: RequestInfo | URL, init: RequestInit) =>
          new Promise<Response>((_, reject) => {
            init.signal?.addEventListener('abort', () => reject(new Error('aborted')), { once: true })
          }))
        vi.stubGlobal('fetch', transport)
        mocks.single.mockImplementationOnce(() => {
          const probe = vi.mocked(getServiceRoleClient).mock.calls.at(-1)?.[0]?.fetch
          if (!probe) throw new Error('Missing probe transport')
          return probe('https://example.invalid/', { method: 'GET' })
        })
        const rejection = expect(read()).rejects.toMatchObject({ statusCode: 503 })
        await vi.advanceTimersByTimeAsync(1_500)
        await rejection
        expect(transport).toHaveBeenCalledOnce()
        const init = transport.mock.calls[0][1]
        expect(init).toMatchObject({ method: 'GET', cache: 'no-store' })
        expect(init.signal?.aborted).toBe(true)
      } finally {
        vi.useRealTimers()
        vi.unstubAllGlobals()
      }
    } else {
      if (failure === 'rejection') mocks.single.mockRejectedValueOnce(new Error('transport'))
      else if (failure === 'empty 204') mocks.single.mockResolvedValueOnce({ data: null, status: 204, error: null })
      else mocks.single.mockResolvedValueOnce({ data: null, status: 503, error: { code: 'unavailable' } })
      await expect(read()).rejects.toMatchObject({ statusCode: 503 })
    }
    expect(mocks.single).toHaveBeenCalledOnce()
    expect(await read()).toMatchObject({ mode: 'shared' })
  })

  it('keeps ordinary authentication, legacy selectors and the rollback path separate', async () => {
    await withAdmissionRequestContext(() => requireAuth())
    vi.stubEnv(selector, JSON.stringify({ version: 1, admittedUserIds: [actor] }))
    expect(await read()).toMatchObject({ mode: 'shared' })
    vi.stubEnv(selector, '{')
    await expect(read()).rejects.toMatchObject({ statusCode: 503 })
    expect(mocks.rpc).not.toHaveBeenCalled()
    vi.stubEnv(selector, JSON.stringify(registry))
    vi.stubEnv('PIKA_SEPARATE_SESSION_READS', '1')
    mocks.rpc.mockResolvedValue(ok(a))
    expect(await read()).toMatchObject({ mode: 'shared' })
    expect(mocks.single).toHaveBeenCalledTimes(4)
    expect(mocks.rpc).toHaveBeenCalledExactlyOnceWith('read_classroom_experience_admission_v2', { p_actor_id: actor })
  })
})
