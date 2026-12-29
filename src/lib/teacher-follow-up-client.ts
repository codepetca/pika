import type { FollowUpCommand } from '@/lib/validations/teacher-follow-up'

/** Fetch after Day renders; callers request details only when the panel opens. */
const pending = new Map<string, Promise<unknown>>()
export function followUpRequest<T>(teacherId: string, command?: FollowUpCommand): Promise<T> {
  const key = JSON.stringify([teacherId, command ?? null])
  const existing = pending.get(key)
  if (existing) return existing as Promise<T>
  const request = fetch('/api/teacher/today/follow-up', {
    method: command ? 'POST' : 'GET', cache: 'no-store',
    headers: { 'x-pika-teacher': teacherId, ...(command ? { 'content-type': 'application/json' } : {}) },
    ...(command ? { body: JSON.stringify(command) } : {}),
  }).then(async response => {
    const data: unknown = await response.json()
    if (!response.ok) throw new Error(typeof data === 'object' && data !== null && 'error' in data && typeof data.error === 'string' ? data.error : 'Follow-up unavailable')
    return data as T
  }).finally(() => { pending.delete(key) })
  pending.set(key, request)
  return request
}

/** Named client entry points; no polling. Identical in-flight requests share a promise. */
export function loadFollowUpSummary(teacherId: string) {
  return followUpRequest<import('@/lib/teacher-follow-up').FollowUpSummary>(teacherId)
}
export function loadFollowUpDetails(teacherId: string) {
  return followUpRequest<import('@/lib/teacher-follow-up').FollowUpDetails>(teacherId, { action: 'details' })
}
export function prepareFollowUp(teacherId: string, selection: import('@/lib/validations/teacher-follow-up').FollowUpSelection) {
  return followUpRequest<import('@/lib/teacher-follow-up').FollowUpPrepared>(teacherId, { action: 'prepare', selection })
}
