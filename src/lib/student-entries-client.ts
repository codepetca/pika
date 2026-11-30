import type { Entry } from '@/types'
import { fetchJSON, fetchJSONWithCache, invalidateCachedJSON, invalidateCachedJSONMatching } from '@/lib/request-cache'
import { isStudentEntryInScope } from '@/lib/student-entry-history'

type StudentEntriesSelection = {
  limit?: number
  dates?: readonly string[]
}

const STUDENT_ENTRIES_CACHE_TTL_MS = 15_000

function getStudentEntriesCachePrefix(classroomId: string, studentId: string): string {
  return `student-entries:v2:${encodeURIComponent(classroomId)}:${encodeURIComponent(studentId)}:`
}

function getStudentEntriesSearch(classroomId: string, { limit, dates }: StudentEntriesSelection) {
  const params = new URLSearchParams({ classroom_id: classroomId })
  if (typeof limit === 'number') params.set('limit', String(limit))
  for (const date of dates?.slice().sort() ?? []) params.append('date', date)
  return params.toString()
}

export function fetchStudentEntriesForClassroom(
  classroomId: string,
  { studentId, ...selection }: StudentEntriesSelection & { studentId: string },
): Promise<Entry[]> {
  const dates = selection.dates ? new Set(selection.dates) : null
  if (dates?.size === 0) return Promise.reject(new Error('At least one Daily Log date is required'))
  const search = getStudentEntriesSearch(classroomId, selection)
  return fetchJSONWithCache(
    `${getStudentEntriesCachePrefix(classroomId, studentId)}${search}`,
    async () => {
      const data = await fetchJSON<unknown>(`/api/student/entries?${search}`, {
        init: { cache: 'no-store' },
        errorMessage: 'Failed to load entries',
      })
      if (!data || typeof data !== 'object' || !('entries' in data) || !Array.isArray(data.entries) ||
        !data.entries.every(entry => isStudentEntryInScope(entry, studentId, classroomId))) {
        throw new Error('Failed to load entries')
      }
      const entries = data.entries as Entry[]
      return dates ? entries.filter(entry => dates.has(entry.date)) : entries
    },
    STUDENT_ENTRIES_CACHE_TTL_MS,
  )
}

export function invalidateStudentEntriesForClassroom(classroomId: string, studentId: string, selection?: StudentEntriesSelection) {
  const prefix = getStudentEntriesCachePrefix(classroomId, studentId)
  if (selection) invalidateCachedJSON(`${prefix}${getStudentEntriesSearch(classroomId, selection)}`)
  else invalidateCachedJSONMatching(prefix)
}
