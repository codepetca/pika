import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { IronSession } from 'iron-session'
import type { SessionData } from '@/types'

const database = vi.hoisted(() => ({ maybeSingle: vi.fn(), gt: vi.fn() }))
const session: Partial<IronSession<SessionData>> = {
  auth: { token: 'opaque-session-token', version: 3 },
  save: vi.fn(),
  destroy: vi.fn(),
}

vi.mock('iron-session', () => ({ getIronSession: vi.fn(async () => session) }))
vi.mock('next/headers', () => ({ cookies: vi.fn(async () => new Map()) }))
vi.mock('@/lib/server/pal-signals', () => ({ recordPalAuthenticatedSession: vi.fn() }))
vi.mock('@/lib/supabase', () => ({
  getServiceRoleClient: vi.fn(() => ({
    from: vi.fn(() => ({
      select: vi.fn(() => ({ eq: vi.fn(() => ({ gt: database.gt })) })),
    })),
  })),
}))

// Keep the actual auth resolver and HTTP wrapper in this regression boundary.
import { GET } from '@/app/api/auth/me/route'
import { NextRequest } from 'next/server'

function currentSessionRow() {
  return {
    user_id: 'teacher-1',
    auth_source: 'password',
    workos_user_id: null,
    credential_version: 1,
    expires_at: '2027-01-01T00:00:00.000Z',
    users: {
      id: 'teacher-1',
      email: 'teacher@yrdsb.ca',
      role: 'teacher',
      workos_user_id: null,
      auth_credential_version: 1,
    },
  }
}

function getMe() {
  return GET(new NextRequest('http://localhost/api/auth/me'), { params: Promise.resolve({}) })
}

describe('GET /api/auth/me session lookup boundary', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    vi.stubEnv('WORKOS_MAGIC_AUTH_PILOT', 'false')
    session.auth = { token: 'opaque-session-token', version: 3 }
    database.gt.mockReturnValue({ maybeSingle: database.maybeSingle })
    database.maybeSingle.mockResolvedValue({ data: currentSessionRow(), error: null, status: 200 })
  })

  afterEach(() => { vi.unstubAllEnvs() })

  it.each(['SDK error', 'rejected request'])('returns safe uncached 503 for %s and recovers with the same cookie', async (failure) => {
    const privateError = 'private database endpoint and query details'
    if (failure === 'SDK error') {
      database.maybeSingle.mockResolvedValueOnce({ data: null, error: { message: privateError }, status: 503 })
    } else {
      database.maybeSingle.mockRejectedValueOnce(new Error(privateError))
    }

    const unavailable = await getMe()
    expect(unavailable.status).toBe(503)
    expect(unavailable.headers.get('Cache-Control')).toBe('private, no-store')
    expect(await unavailable.json()).toEqual({ error: 'Unable to verify session' })
    expect(unavailable.headers.get('Set-Cookie')).toBeNull()
    expect(session.destroy).not.toHaveBeenCalled()

    const recovered = await getMe()
    expect(recovered.status).toBe(200)
    expect(recovered.headers.get('Cache-Control')).toBe('private, no-store')
    expect(await recovered.json()).toEqual({
      user: { id: 'teacher-1', email: 'teacher@yrdsb.ca', role: 'teacher' },
    })
    expect(database.maybeSingle).toHaveBeenCalledTimes(2)
  })

  it.each([503, 204])('returns 503 when the SDK has incomplete lookup status %s without an error object', async status => {
    database.maybeSingle.mockResolvedValueOnce({ data: null, error: null, status })
    const unavailable = await getMe()
    expect(unavailable.status).toBe(503)
    expect(unavailable.headers.get('Cache-Control')).toBe('private, no-store')
    expect(await unavailable.json()).toEqual({ error: 'Unable to verify session' })
    expect((await getMe()).status).toBe(200)
  })

  it('returns 401 without a lookup when no valid sealed token exists', async () => {
    session.auth = undefined
    const response = await getMe()
    expect(response.status).toBe(401)
    expect(response.headers.get('Cache-Control')).toBe('private, no-store')
    expect(database.maybeSingle).not.toHaveBeenCalled()
  })

  it('returns 401 for absent, expired, or revoked session rows', async () => {
    database.maybeSingle.mockResolvedValue({ data: null, error: null, status: 200 })
    const response = await getMe()
    expect(response.status).toBe(401)
    expect(response.headers.get('Cache-Control')).toBe('private, no-store')
    expect(await response.json()).toEqual({ error: 'Not authenticated' })
    expect(database.gt).toHaveBeenCalledWith('expires_at', expect.any(String))
  })

  it('returns 401 when credentials changed even if the session row remains', async () => {
    const row = currentSessionRow()
    row.users.auth_credential_version = 2
    database.maybeSingle.mockResolvedValue({ data: row, error: null, status: 200 })
    const response = await getMe()
    expect(response.status).toBe(401)
    expect(response.headers.get('Cache-Control')).toBe('private, no-store')
  })
})
