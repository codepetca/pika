import { isValid, parseISO } from 'date-fns'
import { formatInTimeZone } from 'date-fns-tz'
import { assignmentCalendarDaysUntil, formatAssignmentTiming, formatDueDate, getAssignmentStatusLabel } from '@/lib/assignments'
import type { OrderedClassworkItem } from '@/lib/classwork-order'
import type { AssignmentWithStatus, ClassworkMaterial, StudentSurveyView } from '@/types'

export type StudentClassworkItem = OrderedClassworkItem<AssignmentWithStatus, ClassworkMaterial, StudentSurveyView>
export type ClassworkView = 'task' | 'newest'

export function parseAssignmentDate(value?: string | null): Date | null {
  if (!value || typeof value !== 'string') return null
  const date = parseISO(value)
  return isValid(date) && Number.isFinite(Date.parse(value)) ? date : null
}

function needsSubmission({ status }: AssignmentWithStatus) {
  return status === 'not_started' || status === 'in_progress' || status === 'in_progress_late'
}

// Start with the shared newest-first feed so equal deadlines keep their posting order.
export function studentClassworkSections(items: StudentClassworkItem[], view: ClassworkView) {
  if (view === 'newest') return [{ title: 'Newest first', items }]

  const tasks: { item: StudentClassworkItem; deadline: number }[] = []
  const materials: StudentClassworkItem[] = []
  const surveys: StudentClassworkItem[] = []
  const finished: StudentClassworkItem[] = []
  for (const item of items) {
    if (item.type === 'material') {
      materials.push(item)
    } else if (item.type === 'survey') {
      if (item.survey.status === 'active' && item.survey.student_status === 'not_started') {
        tasks.push({ item, deadline: Number.MAX_SAFE_INTEGER })
      } else {
        surveys.push(item)
      }
    } else if (needsSubmission(item.assignment)) {
      const deadline = parseAssignmentDate(item.assignment.due_at)?.getTime()
      tasks.push({ item, deadline: deadline ?? Number.MAX_SAFE_INTEGER })
    } else {
      finished.push(item)
    }
  }
  tasks.sort((a, b) => a.deadline - b.deadline)
  return [
    { title: 'To do', items: tasks.map(task => task.item) },
    { title: 'Materials', items: materials },
    { title: 'Surveys', items: surveys },
    { title: 'Submitted & returned', items: finished },
  ].filter(section => section.items.length > 0)
}

// The timing line already explains lateness, leaving the badge for progress.
export function studentClassworkStatus({ status }: AssignmentWithStatus, hasTiming: boolean) {
  if (status === 'in_progress_late') return getAssignmentStatusLabel('in_progress')
  if (status === 'submitted_late' && hasTiming) return 'Submitted'
  return getAssignmentStatusLabel(status)
}

export function studentClassworkTiming(assignment: AssignmentWithStatus, now: Date) {
  const { due_at: dueAt, doc } = assignment
  const due = parseAssignmentDate(dueAt)
  if (!due) return { label: 'Due date not set' }

  if (!needsSubmission(assignment)) {
    const submitted = parseAssignmentDate(doc?.submitted_at)
    if (!submitted || !doc?.submitted_at) return null
    const label = submitted <= due
      ? `On time · ${formatDueDate(doc.submitted_at)}`
      : formatAssignmentTiming(dueAt, doc)
    return { label, dateTime: doc.submitted_at }
  }

  const days = assignmentCalendarDaysUntil(due, now)
  const overdue = due < now
  const day = days === 0 ? 'today' : days === 1 ? 'tomorrow' : formatDueDate(dueAt)
  const prefix = overdue ? `Overdue · ${formatDueDate(dueAt)}` : `Due ${day}`
  const time = formatInTimeZone(due, 'America/Toronto', 'h:mm a')
  return { label: `${prefix}, ${time}`, dateTime: dueAt, urgent: overdue || days === 0 }
}
