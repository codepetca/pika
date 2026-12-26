import { formatInTimeZone, fromZonedTime } from 'date-fns-tz'
import { CLASSROOM_CALENDAR_TIMEZONE as zone, getCalendarAssignmentDate } from '@/lib/calendar-items'
import { invalidateAssignmentLists } from '@/lib/calendar-assignments'
import { TEACHER_ASSIGNMENTS_UPDATED_EVENT, TEACHER_TESTS_UPDATED_EVENT } from '@/lib/events'
import { invalidateGradebookForClassroom } from '@/lib/gradebook-cache'
import { fetchJSON, invalidateCachedJSON } from '@/lib/request-cache'
import { getTodayInToronto } from '@/lib/timezone'
import { postDateSchema } from '@/lib/validations/post-date'
import type { CalendarAssignment, CalendarTest, TestAssessmentWithStats } from '@/types'

export type CalendarItem = CalendarAssignment | CalendarTest
export type CalendarMove = { item: CalendarItem; date: string; warning: string; next: CalendarItem }

export function itemDate(item: CalendarItem) {
  return ('due_at' in item ? getCalendarAssignmentDate(item) : item.test_date) ?? ''
}

export function moveDeadline(dueAt: string, date: string) {
  if (!postDateSchema.safeParse(date).success) throw new Error('Choose a valid day.')
  const pattern = "yyyy-MM-dd'T'HH:mm:ss.SSS"
  const local = date + 'T' + formatInTimeZone(dueAt, zone, 'HH:mm:ss.SSS')
  const instant = fromZonedTime(local, zone)
  if (formatInTimeZone(instant, zone, pattern) !== local) {
    throw new Error('That time does not exist on this day. Change the time in Classwork.')
  }
  return instant.toISOString()
}

const stale = 'This item changed. Check its current date and try again.'
type Overview = {
  assignment: CalendarAssignment & { classroom_id: string }
  students: { doc: { submitted_at: string | null } | null }[]
}

export async function checkCalendarMove(
  classroomId: string, item: CalendarItem, date: string, signal: AbortSignal,
): Promise<CalendarMove> {
  if (!postDateSchema.safeParse(date).success || date === itemDate(item)) throw new Error('Choose another day.')
  const options = { init: { signal, cache: 'no-store' as const }, errorMessage: 'Could not check the current date.' }
  const query = '?classroom_id=' + encodeURIComponent(classroomId)
  if (!('due_at' in item)) {
    const { tests } = await fetchJSON<{ tests: TestAssessmentWithStats[] }>('/api/teacher/tests' + query, options)
    const test = tests.find(row => row.id === item.id && row.classroom_id === classroomId)
    if (!test || test.test_date !== item.test_date || test.status !== item.status) throw new Error(stale)
    const today = getTodayInToronto()
    if (test.status === 'draft' && date < today) throw new Error('Choose today or later for a draft test.')
    if (date > today && test.status !== 'draft' && (test.status !== 'closed' || test.questions_locked_at !== null
      || test.stats?.responded !== 0 || test.stats.submitted !== 0 || test.stats.open_access !== 0)) {
      throw new Error('Tests with student activity or open access cannot move to a future day.')
    }
    return { item, date, next: { ...item, test_date: date }, warning: '' }
  }

  const due_at = moveDeadline(item.due_at, date)
  const before = Date.parse(item.due_at)
  const after = Date.parse(due_at)
  let current: CalendarAssignment | undefined
  let affected = 0
  // A real submission cannot cross a cutoff when both deadlines are in the future.
  if (!item.is_draft && Math.min(before, after) <= Date.now()) {
    const detail = await fetchJSON<Overview>('/api/teacher/assignments/' + encodeURIComponent(item.id), options)
    if (detail.assignment.classroom_id !== classroomId || detail.assignment.id !== item.id) throw new Error(stale)
    current = detail.assignment
    for (const { doc } of detail.students) {
      if (!doc?.submitted_at) continue
      const time = Date.parse(doc.submitted_at)
      if ((time > before) !== (time > after)) affected++
    }
  } else {
    const { assignments } = await fetchJSON<{ assignments: CalendarAssignment[] }>('/api/teacher/assignments' + query + '&calendar=1', options)
    current = assignments.find(row => row.id === item.id)
  }
  if (!current || Date.parse(current.due_at) !== before || current.is_draft !== item.is_draft) throw new Error(stale)
  const warning = affected
    ? `${affected} submission${affected === 1 ? '' : 's'} would be ${after < before ? 'late' : 'on time'}.`
    : !item.is_draft && after < before ? 'Students will have an earlier deadline.' : ''
  return { item, date, next: { ...item, due_at }, warning }
}

export function refreshCalendarItem(classroomId: string, item: CalendarItem, saved = false) {
  const assignment = 'due_at' in item
  if (assignment) {
    invalidateAssignmentLists('teacher', classroomId)
    invalidateGradebookForClassroom(classroomId)
  } else {
    invalidateCachedJSON(`teacher-tests:${classroomId}`)
    invalidateCachedJSON(`teacher-calendar-tests:${classroomId}`)
  }
  window.dispatchEvent(new CustomEvent(assignment ? TEACHER_ASSIGNMENTS_UPDATED_EVENT : TEACHER_TESTS_UPDATED_EVENT, {
    detail: { classroomId, moved: saved ? item : undefined },
  }))
}

export async function saveCalendarMove(classroomId: string, { next }: CalendarMove) {
  const assignment = 'due_at' in next
  const path = assignment ? 'assignments' : 'tests'
  const payload = assignment ? { due_at: next.due_at } : { test_date: next.test_date }
  const result = await fetchJSON<{ assignment?: Overview['assignment']; test?: CalendarTest & { classroom_id: string } }>(
    `/api/teacher/${path}/${encodeURIComponent(next.id)}`, {
      init: { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(payload) },
      errorMessage: 'Could not save the date.',
    },
  )
  const saved = assignment ? result.assignment : result.test
  if (!saved || saved.id !== next.id || saved.classroom_id !== classroomId ||
    (assignment ? Date.parse(result.assignment!.due_at) !== Date.parse(next.due_at) : result.test!.test_date !== next.test_date)) {
    throw new Error('Unable to verify the saved date. Check the calendar and try again.')
  }
}
