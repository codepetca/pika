import { sessionMatchesExpectedUser } from '@/lib/client-auth'
import type { UserRole } from '@/types'

type SessionExpectation = {
  expectedUserId?: string
  expectedRole?: UserRole
  isCurrent: () => boolean
}

async function fetchSession(expected?: SessionExpectation) {
  const response = await fetch('/api/auth/me', { cache: 'no-store' })
  const data = await response.json().catch(() => null) as {
    user?: { id?: string; role?: UserRole }
  } | null
  const user = data?.user
  const matches = sessionMatchesExpectedUser(user, expected?.expectedUserId, expected?.expectedRole)
  return {
    status: response.status,
    ok: response.ok,
    matches,
    userId: response.ok && matches && typeof user?.id === 'string' ? user.id : null,
  }
}

// A watcher always starts a fresh lookup. Only list reads started later in the
// same synchronous batch may join it. Never retain a settled identity.
let batch: { lookup: ReturnType<typeof fetchSession>; expected?: SessionExpectation } | null = null

export function startFreshSessionCheck(expected?: SessionExpectation) {
  const lookup = fetchSession(expected)
  batch = { lookup, expected }
  queueMicrotask(() => {
    if (batch?.lookup === lookup) batch = null
  })
  return lookup
}

export async function getCurrentUserId(): Promise<string | null> {
  const current = batch
  if (!current || current.expected?.isCurrent() === false) {
    return (await startFreshSessionCheck()).userId
  }

  const { userId } = await current.lookup
  // Blur, a hidden page, or a changed watcher can invalidate a pending check.
  return current.expected?.isCurrent() === false ? null : userId
}
