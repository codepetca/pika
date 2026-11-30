import { safeLocalGetJson, safeLocalRemove, safeLocalSetJson } from '@/lib/client-storage'

export type CalendarRecoveryDraft = {
  id: string
  date: string | null
  content: string
  submitted: boolean
}

const RECOVERY_MAX_AGE_MS = 30 * 24 * 60 * 60 * 1000
const KEEPALIVE_BYTE_LIMIT = 64 * 1024
const keepaliveInFlight = new Set<string>()
let keepaliveBytesInFlight = 0

export function calendarRecoveryScope(userId: string, classroomId: string): string {
  return `pika:lesson-calendar-recovery:v1:${encodeURIComponent(userId)}:${encodeURIComponent(classroomId)}:`
}

export function calendarRecoveryDraftKey(scope: string, date: string | null): string {
  return `${scope}${date ?? 'markdown'}`
}

function readDraft(key: string): CalendarRecoveryDraft | null {
  const stored = safeLocalGetJson<Partial<CalendarRecoveryDraft> & { savedAt?: number }>(key)
  if (
    typeof stored?.id !== 'string' || typeof stored.content !== 'string' ||
    typeof stored.submitted !== 'boolean' || typeof stored.savedAt !== 'number' ||
    !(stored.date === null || (typeof stored.date === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(stored.date)))
  ) return null
  if (Date.now() - stored.savedAt > RECOVERY_MAX_AGE_MS) {
    safeLocalRemove(key)
    return null
  }
  return { id: stored.id, date: stored.date, content: stored.content, submitted: stored.submitted }
}

export function readCalendarRecoveryDrafts(scope: string): CalendarRecoveryDraft[] {
  if (typeof window === 'undefined') return []
  try {
    const keys = Object.keys(window.localStorage).filter(key => key.startsWith(scope)).sort()
    return keys.flatMap(key => {
      const draft = readDraft(key)
      return draft && key === calendarRecoveryDraftKey(scope, draft.date) ? [draft] : []
    })
  } catch {
    return []
  }
}

export function writeCalendarRecoveryDraft(scope: string, draft: CalendarRecoveryDraft): boolean {
  return safeLocalSetJson(calendarRecoveryDraftKey(scope, draft.date), { ...draft, savedAt: Date.now() })
}

export function clearCalendarRecoveryDraft(scope: string, date: string | null, id: string): boolean {
  const key = calendarRecoveryDraftKey(scope, date)
  if (readDraft(key)?.id !== id) return false
  safeLocalRemove(key)
  return true
}

/** Reserve the fetch group's shared budget only for actual page-exit requests. */
export function sendCalendarKeepalive(url: string, body: string, mutationId: string): Promise<Response> | undefined {
  const bytes = new TextEncoder().encode(body).byteLength
  const requestKey = `${url}:${mutationId}`
  if (keepaliveInFlight.has(requestKey) || bytes + keepaliveBytesInFlight > KEEPALIVE_BYTE_LIMIT) return

  keepaliveInFlight.add(requestKey)
  keepaliveBytesInFlight += bytes
  return fetch(url, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body,
    keepalive: true,
  }).then(async response => {
    // Only the status is needed. Keep the reservation until the body is cancelled.
    await response.body?.cancel()
    return response
  }).finally(() => {
    keepaliveInFlight.delete(requestKey)
    keepaliveBytesInFlight -= bytes
  })
}
