import { z } from 'zod'
import { ApiError } from '@/lib/api-error'
import { getServiceRoleClient } from '@/lib/supabase'
import { hasAdmissionRequestContext } from '@/lib/server/admission-request-context'
import { classroomExperienceRegistryBootstrapManifest } from '@/lib/server/classroom-experience-admission'
import { logServerError } from '@/lib/server/diagnostics'

// Migration 353 keeps both identities and credential versions so the same
// session validator can check the bindings on either side of rollout.
const id = z.string().uuid()
const version = z.number().int().positive().max(Number.MAX_SAFE_INTEGER)
const mapping = z.string().min(1).nullable()
const envelope = z.union([
  z.object({ s: z.null(), u: z.null(), a: z.null() }).strict(),
  z.object({
    s: z.object({
      id, v: version, source: z.enum(['password', 'workos']), workos: mapping,
      expiry: z.string().datetime({ offset: true }),
    }).strict(),
    u: z.object({
      id, v: version, email: z.string(), role: z.enum(['student', 'teacher']), workos: mapping,
    }).strict(),
    // Validate this separately against the authenticated user and manifest.
    a: z.unknown(),
  }).strict(),
])

export function sessionAdmissionManifest(): string | null {
  if (!hasAdmissionRequestContext() || process.env.PIKA_SEPARATE_SESSION_READS === '1') return null
  try {
    return classroomExperienceRegistryBootstrapManifest()
  } catch {
    // Keep authentication before the existing admission configuration error.
    return null
  }
}

export async function readSessionAdmission(tokenHash: string) {
  const after = new Date().toISOString()
  const client = getServiceRoleClient({
    fetch: (request, init) => fetch(request, {
      ...init, cache: 'no-store', signal: AbortSignal.timeout(5_000),
    }),
  })
  const response = await client.rpc('read_session_admission_v1', {
    p_token_hash: tokenHash, p_after: after,
  }).then(result => result, (error: unknown) => {
    logServerError('auth.session', error)
    return null
  })
  if (!response) return { kind: 'failure' } as const
  if (response.status === 404 && response.data === null && response.error?.code === 'PGRST202'
    && typeof response.error.message === 'string'
    && response.error.message.startsWith('Could not find the function public.read_session_admission_v1(')) {
    return { kind: 'missing' } as const
  }
  if (response.status !== 200 || response.error) {
    logServerError('auth.session', response.error)
    return { kind: 'failure' } as const
  }
  const parsed = envelope.safeParse(response.data)
  if (!parsed.success) {
    logServerError('auth.session', new Error('Invalid session response'))
    throw new ApiError(503, 'Session lookup unavailable')
  }
  const { s, u, a } = parsed.data
  if (!s || Date.parse(s.expiry) <= Date.parse(after)) return { kind: 'invalid' } as const
  return {
    kind: 'found',
    admission: a,
    session: {
      user_id: s.id, credential_version: s.v, auth_source: s.source, workos_user_id: s.workos,
      users: {
        id: u.id, email: u.email, role: u.role, workos_user_id: u.workos, auth_credential_version: u.v,
      },
    },
  } as const
}
