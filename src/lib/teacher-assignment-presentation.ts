import { addDays, format, parseISO } from 'date-fns'
import { formatDueDate } from '@/lib/assignments'
import { formatDateInToronto, formatShortDateInToronto } from '@/lib/timezone'
import type { AssignmentStats } from '@/types'

export function teacherAssignmentDueLabel(dueAt: string | null, today: string) {
  if (!dueAt) return { label: 'No due date' }
  const date = formatDateInToronto(new Date(dueAt))
  if (date === today) return { label: 'Due today' }
  if (date === format(addDays(parseISO(today), 1), 'yyyy-MM-dd')) return { label: 'Due tomorrow' }
  return { label: `Due ${formatDueDate(dueAt)}`, compact: `Due ${formatShortDateInToronto(dueAt)}` }
}

type Stage = { state: 'submitted' | 'resubmitted' | 'graded' | 'returned'; label: string }

export function teacherAssignmentCounts(stats: AssignmentStats | undefined, unavailable: boolean) {
  const stages: Stage[] = []
  if (!stats) return { stages, countLabel: unavailable ? 'Count unavailable' : 'Loading count' }
  const { progress } = stats
  if (!progress) return { stages, countLabel: `${stats.submitted} awaiting return` }

  if (progress.review) stages.push({ state: 'submitted', label: `${progress.review} to review` })
  if (progress.resubmitted) stages.push({ state: 'resubmitted', label: `${progress.resubmitted} resubmitted` })
  if (progress.ready) stages.push({ state: 'graded', label: `${progress.ready} to return` })
  if (progress.returned && !stages.length) stages.push({ state: 'returned', label: `${progress.returned} returned` })
  return { stages, countLabel: `${progress.submitted}/${stats.total_students} submitted` }
}
