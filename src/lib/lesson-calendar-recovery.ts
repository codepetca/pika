import { safeLocalGetJson, safeLocalRemove, safeLocalSetJson } from '@/lib/client-storage'
import { normalizeLessonPlanMarkdown } from '@/lib/lesson-plan-content'

export type CalendarRecoveryDraft = {
  id: string
  date: string | null
  content: string
  submitted: boolean
}

type StoredCalendarRecoveryDraft = CalendarRecoveryDraft & { savedAt: number }

export type BulkLessonSaveExpected = {
  plans: ReadonlyArray<{ date: string; content_markdown: string }>
  clearCount: number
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

function recoveryRecordKey(scope: string, date: string | null, id: string): string {
  return `${calendarRecoveryDraftKey(scope, date)}:${encodeURIComponent(id)}`
}

function readDraft(key: string): StoredCalendarRecoveryDraft | null {
  const stored = safeLocalGetJson<Partial<StoredCalendarRecoveryDraft>>(key)
  if (
    typeof stored?.id !== 'string' || typeof stored.content !== 'string' ||
    typeof stored.submitted !== 'boolean' || typeof stored.savedAt !== 'number' ||
    !(stored.date === null || (typeof stored.date === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(stored.date)))
  ) return null
  if (Date.now() - stored.savedAt > RECOVERY_MAX_AGE_MS) {
    safeLocalRemove(key)
    return null
  }
  return { id: stored.id, date: stored.date, content: stored.content, submitted: stored.submitted, savedAt: stored.savedAt }
}

export function readCalendarRecoveryDrafts(scope: string): CalendarRecoveryDraft[] {
  if (typeof window === 'undefined') return []
  try {
    const keys = Object.keys(window.localStorage).filter(key => key.startsWith(scope))
    return keys.flatMap(key => {
      const draft = readDraft(key)
      return draft && (key === recoveryRecordKey(scope, draft.date, draft.id) ||
        key === calendarRecoveryDraftKey(scope, draft.date)) ? [draft] : []
    })
      .sort((left, right) => (left.date ?? 'markdown').localeCompare(right.date ?? 'markdown') || right.savedAt - left.savedAt)
      .map(({ id, date, content, submitted }) => ({ id, date, content, submitted }))
  } catch {
    return []
  }
}

export function writeCalendarRecoveryDraft(scope: string, draft: CalendarRecoveryDraft, supersededId?: string): boolean {
  const saved = safeLocalSetJson(recoveryRecordKey(scope, draft.date, draft.id), { ...draft, savedAt: Date.now() })
  if (saved && supersededId && supersededId !== draft.id) {
    clearCalendarRecoveryDraft(scope, draft.date, supersededId)
  }
  return saved
}

export function clearCalendarRecoveryDraft(scope: string, date: string | null, id: string): boolean {
  const key = recoveryRecordKey(scope, date, id)
  const legacyKey = calendarRecoveryDraftKey(scope, date)
  const removesRecord = readDraft(key)?.id === id
  const removesLegacyRecord = readDraft(legacyKey)?.id === id
  if (removesRecord) safeLocalRemove(key)
  if (removesLegacyRecord) safeLocalRemove(legacyKey)
  return removesRecord || removesLegacyRecord
}

export function confirmsInlineLessonSave(payload: unknown, content: string): boolean {
  if (!payload || typeof payload !== 'object') return false
  const { applied, lesson_plan: plan } = payload as { applied?: boolean; lesson_plan?: { content_markdown?: string } | null }
  if (applied === true) return true
  const expected = normalizeLessonPlanMarkdown(content)
  return expected.trim() === ''
    ? plan === null
    : typeof plan?.content_markdown === 'string' && normalizeLessonPlanMarkdown(plan.content_markdown) === expected
}

export function confirmsBulkLessonSave(payload: unknown, { plans, clearCount }: BulkLessonSaveExpected): boolean {
  if (!payload || typeof payload !== 'object') return false
  const { updated, cleared, lesson_plans: currentPlans } = payload as {
    updated?: number
    cleared?: number
    lesson_plans?: Array<{ date: string; content_markdown?: string }>
  }
  if (cleared !== clearCount) return false
  if (updated === plans.length) return true
  // The response includes current rows for replayed upserts, but no rows for replayed clears.
  if (!Array.isArray(currentPlans)) return false
  const currentByDate = new Map(currentPlans.map(plan => [plan?.date, plan?.content_markdown]))
  return plans.every(plan => {
    const current = currentByDate.get(plan.date)
    return typeof current === 'string' && normalizeLessonPlanMarkdown(current) === plan.content_markdown
  })
}

/** Reserve the fetch group's shared budget only for actual page-exit requests. */
export function sendCalendarKeepalive(
  url: string, body: string, mutationId: string, onSuccess: (payload: unknown) => void,
): Promise<void> | undefined {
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
    // Keep the reservation until the acknowledgement has been read or the body cancelled.
    if (response.ok) onSuccess(await response.json())
    else await response.body?.cancel()
  }).finally(() => {
    keepaliveInFlight.delete(requestKey)
    keepaliveBytesInFlight -= bytes
  })
}
