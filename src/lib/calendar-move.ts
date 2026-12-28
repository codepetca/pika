import { formatInTimeZone, fromZonedTime } from 'date-fns-tz'
import { CLASSROOM_CALENDAR_TIMEZONE as zone, getCalendarAssignmentDate } from '@/lib/calendar-items'
import { invalidateAssignmentLists } from '@/lib/calendar-assignments'
import { TEACHER_ASSIGNMENTS_UPDATED_EVENT, TEACHER_TESTS_UPDATED_EVENT } from '@/lib/events'
import { invalidateGradebookForClassroom } from '@/lib/gradebook-cache'
import { fetchJSON, invalidateCachedJSON } from '@/lib/request-cache'
import { getTodayInToronto } from '@/lib/timezone'
import { postDateSchema } from '@/lib/validations/post-date'
import { calendarMoveResult } from '@/lib/validations/calendar-move'
import { ApiError } from '@/lib/api-error'
import type { CalendarAssignment, CalendarTest } from '@/types'

export type CalendarItem = CalendarAssignment | CalendarTest
export type CalendarMove = { item: CalendarItem; date: string; warning: string; affected: number; canUndo: boolean; next: CalendarItem }

export function itemDate(item: CalendarItem) {
  return ('due_at' in item ? getCalendarAssignmentDate(item) : item.test_date) ?? ''
}

export function calendarMoveChoices(items: CalendarItem[], today = getTodayInToronto()) {
  const dated = items.map(item => ({ item, date: itemDate(item) })).filter(row => row.date)
  // Tests have a day but no time. List them before deadlines on the same day.
  const time = (item: CalendarItem) => 'due_at' in item ? Date.parse(item.due_at) : Number.MIN_SAFE_INTEGER
  const order = (a: typeof dated[number], b: typeof dated[number]) =>
    a.date.localeCompare(b.date) || time(a.item) - time(b.item)
  return {
    upcoming: dated.filter(row => row.date >= today).sort(order),
    earlier: dated.filter(row => row.date < today).sort((a, b) => order(b, a)),
  }
}

export function moveDeadline(dueAt: string, date: string) {
  if (!postDateSchema.safeParse(date).success) throw new Error('Choose a valid day.')
  const pattern = "yyyy-MM-dd'T'HH:mm:ss.SSS"
  const local = date + 'T' + formatInTimeZone(dueAt, zone, 'HH:mm:ss.SSS')
  const instant = fromZonedTime(local, zone)
  if (formatInTimeZone(instant, zone, pattern) !== local) {
    throw new Error('That time does not exist on this day. Change the time in Classwork.')
  }
  // Preserve PostgreSQL sub-millisecond precision as well as the wall clock.
  const fraction = dueAt.match(/\.([0-9]{4,6})/)?.[1]
  return fraction ? instant.toISOString().replace(/\.\d{3}Z$/, '.' + fraction + 'Z') : instant.toISOString()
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

export function canUndoDate(item: CalendarItem, start?: string, end?: string) {
  const date = itemDate(item)
  if (!date || (start && date < start) || (end && date > end)) return false
  if ('due_at' in item) return true
  if (item.status === 'draft') return date >= getTodayInToronto()
  return item.status !== 'active' || date <= getTodayInToronto()
}

function valueOf(item: CalendarItem) {
  return 'due_at' in item ? item.due_at : item.test_date
}

// Date.parse normalizes offsets but discards the last three PostgreSQL digits.
export function sameDeadline(a: string, b: string) {
  const fraction = (value: string) => (value.match(/\.(\d+)/)?.[1] ?? '').padEnd(6, '0')
  return Date.parse(a) === Date.parse(b) && fraction(a) === fraction(b)
}

async function reconcile(classroomId: string, item: CalendarItem, next: CalendarItem) {
  const path = 'due_at' in item ? 'assignments' : 'tests'
  const list = await fetchJSON<{ assignments?: CalendarAssignment[]; tests?: CalendarTest[] }>(
    `/api/teacher/${path}?classroom_id=${encodeURIComponent(classroomId)}&calendar=1`, { init: { cache: 'no-store' } },
  ).catch(() => null)
  const current = list?.[path]?.find(row => row.id === item.id)
  if (current && 'due_at' in current && 'due_at' in next) {
    return sameDeadline(current.due_at, next.due_at) && current.is_draft === next.is_draft
  }
  return current && 'status' in current && 'status' in next && current.status === next.status && current.test_date === next.test_date
}

export async function saveCalendarMove(
  classroomId: string, item: CalendarItem, date: string, confirmedCount = -1, restore?: CalendarItem,
): Promise<CalendarMove> {
  if (!postDateSchema.safeParse(date).success || date === itemDate(item)) throw new Error('Choose another day.')
  if ('status' in item && item.status === 'draft' && date < getTodayInToronto()) {
    throw new Error('Choose today or later for a draft test.')
  }
  const next = restore ?? ('due_at' in item ? { ...item, due_at: moveDeadline(item.due_at, date) } : { ...item, test_date: date })
  const body = {
    classroomId, id: item.id, expected: valueOf(item), next: valueOf(next),
    ...('due_at' in item ? { kind: 'assignment', status: item.is_draft ? 'draft' : 'published', confirmedCount }
      : { kind: 'test', status: item.status }),
  }
  // A calendar read cannot prove that a future test has no individual access.
  let canUndo = 'due_at' in item || item.status === 'draft' || itemDate(item) <= getTodayInToronto()
  try {
    const result = calendarMoveResult.parse(await fetchJSON<unknown>('/api/teacher/calendar/move', {
      init: { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) },
      errorMessage: 'Could not move this item.',
    }))
    if (!result.applied && 'due_at' in item && 'due_at' in next) {
      const { affected } = result
      const earlier = Date.parse(next.due_at) < Date.parse(item.due_at)
      const warning = affected
        ? `${affected} submission${affected === 1 ? '' : 's'} would be ${earlier ? 'late' : 'on time'}.`
        : earlier ? 'Students will have an earlier deadline.' : 'No submissions would change status.'
      return { item, date, next, warning, affected, canUndo: false }
    }
    if (!result.applied || result.id !== item.id || result.date !== body.next) throw new Error()
    canUndo = result.canUndo
  } catch (error) {
    if (error instanceof ApiError && error.statusCode < 500) throw error
    // Never replay an uncertain write. Only acknowledge a matching authoritative read.
    if (!await reconcile(classroomId, item, next)) throw new Error('Could not confirm the change. Check the current date.')
  }
  return { item, date, next, warning: '', affected: 0, canUndo }
}
