import { fetchJSON, fetchJSONWithCache, invalidateCachedJSON, peekCachedJSON, peekPendingCachedJSON } from '@/lib/request-cache'
import type { CalendarAssignment } from '@/types'

type Role = 'teacher' | 'student'
type CalendarList = { assignments?: CalendarAssignment[] }

export function fetchCalendarAssignments(role: Role, classroomId: string): Promise<CalendarList> {
  // Reuse Classwork reads in one direction only. Never extend their TTL or seed
  // the editor with a partial assignment.
  const key = `${role}-assignments:${classroomId}`
  const full = peekCachedJSON<CalendarList>(key)
  if (full) return Promise.resolve(full)
  return peekPendingCachedJSON<CalendarList>(key) ?? fetchJSONWithCache<CalendarList>(
    `${key}:calendar`,
    () => fetchJSON<CalendarList>(`/api/${role}/assignments?classroom_id=${classroomId}&calendar=1`, {
      errorMessage: 'Failed to load assignments',
    }),
    20_000,
  )
}

export function invalidateAssignmentLists(role: Role, classroomId: string) {
  const key = `${role}-assignments:${classroomId}`
  invalidateCachedJSON(key)
  invalidateCachedJSON(`${key}:calendar`)
}
