import { addDays, format, parseISO, subDays } from 'date-fns'
import { formatInTimeZone } from 'date-fns-tz'
import { formatDueDate } from '@/lib/assignments'
import { formatDateInToronto } from '@/lib/timezone'
import type { AssignmentStats } from '@/types'

export function teacherAssignmentDueLabel(dueAt: string | null, today: string, now = Date.now()) {
  if (!dueAt) return { label: 'No due date', past: false }
  const date = formatDateInToronto(new Date(dueAt))
  const past = new Date(dueAt).getTime() < now
  const relative = date === today ? 'today'
    : date === format(addDays(parseISO(today), 1), 'yyyy-MM-dd') ? 'tomorrow'
    : date === format(subDays(parseISO(today), 1), 'yyyy-MM-dd') ? 'yesterday'
    : formatDueDate(dueAt)
  const time = formatInTimeZone(new Date(dueAt), 'America/Toronto', 'h:mm a')
  return { label: `${past ? 'Was due' : 'Due'} ${relative} at ${time}`, past }
}

export function teacherAssignmentCounts(stats: AssignmentStats | undefined, unavailable: boolean) {
  if (!stats) return { countLabel: unavailable ? 'Count unavailable' : 'Loading count', action: null }
  if (!stats.progress) return { countLabel: `${stats.submitted} awaiting return`, action: null }
  const review = stats.progress.review + stats.progress.resubmitted
  const ready = stats.progress.ready
  const action = review > 0 ? { type: 'inbox' as const, count: review, total: stats.total_students }
    : ready > 0 ? { type: 'return' as const, count: ready, total: stats.total_students } : null
  return { countLabel: '', action }
}
