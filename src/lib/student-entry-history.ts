import type { Entry } from '@/types'
import { safeSessionGetJson, safeSessionRemove, safeSessionRemoveMatching, safeSessionSetJson } from '@/lib/client-storage'

interface StudentEntryHistoryScope {
  studentId: string
  classroomId: string
  limit: number
}

export function getStudentEntryHistoryCacheKey({ studentId, classroomId, limit }: StudentEntryHistoryScope) {
  return `pika_student_entry_history:v2:${encodeURIComponent(studentId)}:${encodeURIComponent(classroomId)}:${limit}`
}

export function isStudentEntryInScope(entry: unknown, studentId: string, classroomId: string): entry is Entry {
  if (!entry || typeof entry !== 'object') return false
  const row = entry as Partial<Entry>
  return row.student_id === studentId && row.classroom_id === classroomId &&
    typeof row.id === 'string' && typeof row.date === 'string'
}

export function readStudentEntryHistory(scope: StudentEntryHistoryScope): Entry[] | null {
  const key = getStudentEntryHistoryCacheKey(scope)
  const entries = safeSessionGetJson<unknown>(key)
  if (Array.isArray(entries) && entries.every(entry => isStudentEntryInScope(entry, scope.studentId, scope.classroomId))) {
    return entries
  }
  safeSessionRemove(key)
  return null
}

export function discardLegacyStudentEntryHistory() {
  safeSessionRemoveMatching(key => /^pika_student_entry_history:[^:]+:\d+$/.test(key))
}

export function writeStudentEntryHistory(
  scope: StudentEntryHistoryScope,
  entries: Entry[],
  refreshedDates: ReadonlySet<string>,
) {
  // A partial read can arrive before the schedule. Retain other owned rows
  // so newly relevant class dates remain available during an offline retry.
  const previous = entries.length < scope.limit ? readStudentEntryHistory(scope) ?? [] : []
  const retained = previous.filter(entry => !refreshedDates.has(entry.date))
  const next = [...entries, ...retained].slice(0, scope.limit)
  safeSessionSetJson(getStudentEntryHistoryCacheKey(scope), next)
}

export function getEntryPreview(text: string, maxChars = 150) {
  const normalized = text.trim().replace(/\s+/g, ' ')
  if (normalized.length <= maxChars) return normalized
  return `${normalized.slice(0, maxChars).trimEnd()}…`
}

export function upsertEntryIntoHistory(
  entries: Entry[],
  entry: Entry,
  limit: number
) {
  const filtered = entries.filter(
    e => e.id !== entry.id && e.date !== entry.date
  )
  return [entry, ...filtered]
    .sort((a, b) => b.date.localeCompare(a.date))
    .slice(0, limit)
}
