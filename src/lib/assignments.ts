import { Assignment, AssignmentDoc, AssignmentStatus, AssignmentStats, TiptapContent } from '@/types'
import type { TableRow } from '@/types/database'
import type { Json } from '@/types/database.generated'
import { isEmpty } from '@/lib/tiptap-content'
import { formatInTimeZone } from 'date-fns-tz'

type AssignmentStatDoc = Pick<AssignmentDoc, 'is_submitted' | 'submitted_at' | 'returned_at' | 'teacher_cleared_at'>
type AssignmentRubricDoc = {
  score_completion?: number | null
  score_thinking?: number | null
  score_workflow?: number | null
}
type AssignmentReturnDoc = {
  is_submitted?: boolean | null
  submitted_at?: string | null
  returned_at?: string | null
  teacher_cleared_at?: string | null
}
type AssignmentStatusDoc = AssignmentReturnDoc & Pick<AssignmentDoc, 'graded_at'>

export type AssignmentRubricState = 'blank' | 'partial' | 'complete'
export type AssignmentReleaseState = 'draft' | 'scheduled' | 'live'
export type AssignmentReleaseInput = {
  is_draft: boolean
  released_at: string | null
}

function getComparableTime(date: Date): number {
  const time = date.getTime()
  return Number.isNaN(time) ? Date.now() : time
}

export function getAssignmentReleaseState(
  input: AssignmentReleaseInput,
  now: Date = new Date()
): AssignmentReleaseState {
  if (input.is_draft) return 'draft'
  if (!input.released_at) return 'live'

  const releaseTime = new Date(input.released_at).getTime()
  if (Number.isNaN(releaseTime)) return 'scheduled'

  return releaseTime > getComparableTime(now) ? 'scheduled' : 'live'
}

export function isAssignmentVisibleToStudents(
  input: AssignmentReleaseInput,
  now: Date = new Date()
): boolean {
  return getAssignmentReleaseState(input, now) === 'live'
}

export function isAssignmentScheduledForFuture(
  input: AssignmentReleaseInput,
  now: Date = new Date()
): boolean {
  return getAssignmentReleaseState(input, now) === 'scheduled'
}

export function getAssignmentScheduledReleaseAt(
  assignment: Pick<Assignment, 'is_draft' | 'released_at' | 'release_schedule'>,
): string | null {
  if (assignment.is_draft && assignment.release_schedule?.state === 'pending') {
    return assignment.release_schedule.scheduled_for
  }
  return isAssignmentScheduledForFuture(assignment) ? assignment.released_at : null
}

export function getAssignmentOwnerScheduleLabel(
  assignment: Pick<Assignment, 'is_draft' | 'release_schedule'>,
  now = Date.now(),
): 'Scheduled' | 'Release pending' | 'Release missed' | null {
  const schedule = assignment.release_schedule
  if (!assignment.is_draft || !schedule) return null
  if (schedule.state === 'suppressed') return 'Release missed'
  return Date.parse(schedule.scheduled_for) <= now ? 'Release pending' : 'Scheduled'
}

export function isAssignmentLive(
  input: AssignmentReleaseInput,
  now: Date = new Date()
): boolean {
  return getAssignmentReleaseState(input, now) === 'live'
}

export function getAssignmentFullReturnAt(
  doc: Pick<AssignmentReturnDoc, 'teacher_cleared_at' | 'returned_at'>
): string | null {
  const timestamps = [doc.teacher_cleared_at, doc.returned_at].filter((value): value is string => typeof value === 'string')
  if (timestamps.length === 0) return null

  return timestamps.reduce((latest, current) =>
    new Date(current).getTime() > new Date(latest).getTime() ? current : latest
  )
}

export function getAssignmentRubricState(
  doc: AssignmentRubricDoc | null | undefined
): AssignmentRubricState | null {
  if (!doc) return null

  const filledCount = [
    doc.score_completion,
    doc.score_thinking,
    doc.score_workflow,
  ].filter((value) => value !== null && value !== undefined).length

  if (filledCount === 0) return 'blank'
  if (filledCount === 3) return 'complete'
  return 'partial'
}

export function isAssignmentReturnable(
  doc: AssignmentRubricDoc | null | undefined
): boolean {
  const rubricState = getAssignmentRubricState(doc)
  return rubricState === 'blank' || rubricState === 'complete'
}

export function hasAssignmentSubmissionContent(input: {
  content: TiptapContent
}): boolean {
  return !isEmpty(input.content)
}

export function isAssignmentAlreadyReturnedWithoutResubmission(
  doc: AssignmentReturnDoc | null | undefined
): boolean {
  if (!doc) return false

  const fullReturnAt = getAssignmentFullReturnAt(doc)
  if (!fullReturnAt) return false
  if (!doc.is_submitted || !doc.submitted_at) return true

  return new Date(doc.submitted_at).getTime() <= new Date(fullReturnAt).getTime()
}

export function canUnsubmitAssignmentDoc(
  doc: AssignmentReturnDoc | null | undefined
): boolean {
  if (!doc?.is_submitted) return false

  const fullReturnAt = getAssignmentFullReturnAt(doc)
  if (!fullReturnAt) return true
  if (!doc.submitted_at) return false

  return new Date(doc.submitted_at).getTime() > new Date(fullReturnAt).getTime()
}

/**
 * Calculate the status of an assignment for a student
 *
 * Status logic (checked in order):
 * - no assignment_docs row: "not_started"
 * - full return set AND is_submitted AND submitted_at > full return: "resubmitted"
 * - returned_at set: "returned"
 * - graded_at set (returned_at null): "graded"
 * - is_submitted = false && now <= due_at: "in_progress"
 * - is_submitted = false && now > due_at: "in_progress_late"
 * - is_submitted = true && submitted_at <= due_at: "submitted_on_time"
 * - is_submitted = true && submitted_at > due_at: "submitted_late"
 */
function calculateAssignmentStatusForAudience(
  assignment: Assignment,
  doc: AssignmentStatusDoc | null | undefined,
  includeUnreturnedGradeState: boolean,
): AssignmentStatus {
  const now = new Date()
  const dueAt = new Date(assignment.due_at)

  // No doc exists - not started
  if (!doc) {
    return 'not_started'
  }

  const fullReturnAt = getAssignmentFullReturnAt(doc)

  // Resubmitted: fully returned, then student submitted again
  if (fullReturnAt && doc.is_submitted && doc.submitted_at) {
    const submittedAt = new Date(doc.submitted_at)
    const returnedAt = new Date(fullReturnAt)
    if (submittedAt > returnedAt) {
      return 'resubmitted'
    }
  }

  // Returned with final grades/results visible
  if (doc.returned_at) {
    return 'returned'
  }

  // Graded but not yet returned
  if (includeUnreturnedGradeState && doc.graded_at) {
    return 'graded'
  }

  // Doc exists but not submitted
  if (!doc.is_submitted) {
    return now <= dueAt ? 'in_progress' : 'in_progress_late'
  }

  // Doc is submitted - check if on time or late
  if (doc.submitted_at) {
    const submittedAt = new Date(doc.submitted_at)
    return submittedAt <= dueAt ? 'submitted_on_time' : 'submitted_late'
  }

  // Fallback (shouldn't happen - submitted but no submitted_at)
  return 'submitted_on_time'
}

export function calculateAssignmentStatus(
  assignment: Assignment,
  doc: AssignmentDoc | null | undefined
): AssignmentStatus {
  return calculateAssignmentStatusForAudience(assignment, doc, true)
}

/**
 * Calculate the status that a student is allowed to see.
 * Internal grading progress stays private until the teacher returns the work.
 */
export function calculateStudentAssignmentStatus(
  assignment: Assignment,
  doc: AssignmentStatusDoc | null | undefined
): AssignmentStatus {
  return calculateAssignmentStatusForAudience(assignment, doc, false)
}

export function isAssignmentAwaitingReturn(doc: AssignmentStatDoc): boolean {
  if (!doc.is_submitted) return false
  if (!doc.submitted_at) return true
  const clearedAt = getAssignmentFullReturnAt(doc)
  if (!clearedAt) return true
  return new Date(doc.submitted_at).getTime() > new Date(clearedAt).getTime()
}

export function calculateAssignmentStats(
  dueAtIso: string,
  docs: AssignmentStatDoc[],
  totalStudents: number
): AssignmentStats {
  const dueAtMs = new Date(dueAtIso).getTime()
  let submitted = 0
  let late = 0

  for (const doc of docs) {
    if (doc.submitted_at && new Date(doc.submitted_at).getTime() > dueAtMs) {
      late += 1
    }
    if (!isAssignmentAwaitingReturn(doc)) continue
    submitted += 1
  }

  return {
    total_students: totalStudents,
    submitted,
    late,
  }
}

/**
 * Get human-readable label for assignment status
 */
export function getAssignmentStatusLabel(status: AssignmentStatus): string {
  switch (status) {
    case 'not_started':
      return 'Not started'
    case 'in_progress':
      return 'In progress'
    case 'in_progress_late':
      return 'In progress (late)'
    case 'submitted_on_time':
      return 'Submitted'
    case 'submitted_late':
      return 'Submitted (late)'
    case 'graded':
      return 'Graded'
    case 'returned':
      return 'Returned'
    case 'resubmitted':
      return 'Resubmitted'
    default:
      return 'Unknown'
  }
}

/**
 * Get badge styling classes for assignment status
 */
export function getAssignmentStatusBadgeClass(status: AssignmentStatus): string {
  const baseClassName = 'inline-flex shrink-0 items-center rounded-badge px-2.5 py-1 text-xs font-semibold'
  const toneClasses: Record<AssignmentStatus, string> = {
    not_started: 'bg-surface-2 text-text-muted',
    in_progress: 'bg-warning-bg text-warning',
    in_progress_late: 'bg-warning-bg text-warning',
    submitted_on_time: 'bg-success-bg text-success',
    submitted_late: 'bg-warning-bg text-warning',
    graded: 'bg-success-bg text-success',
    returned: 'bg-info-bg text-primary',
    resubmitted: 'bg-warning-bg text-warning',
  }

  return `${baseClassName} ${toneClasses[status] ?? toneClasses.not_started}`
}

/**
 * Get icon color class for assignment status indicator.
 * Used for the colored status icons in the student table.
 */
export function getAssignmentStatusIconClass(status: AssignmentStatus): string {
  const classes: Record<AssignmentStatus, string> = {
    not_started: 'text-text-muted',
    in_progress: 'text-warning',
    in_progress_late: 'text-warning',
    submitted_on_time: 'text-success',
    submitted_late: 'text-success',
    graded: 'text-success',
    returned: 'text-primary',
    resubmitted: 'text-warning',
  }

  return classes[status] ?? classes.not_started
}

/**
 * Detect whether a submitted doc has draft grading data saved
 * (scores present but not marked graded yet).
 */
export function hasDraftSavedGrade(
  doc: Pick<AssignmentDoc, 'graded_at' | 'score_completion' | 'score_thinking' | 'score_workflow'> | null | undefined
): boolean {
  if (!doc || doc.graded_at) return false

  return doc.score_completion !== null
    || doc.score_thinking !== null
    || doc.score_workflow !== null
}

/**
 * Format a due date for display
 * Example: "Tue Dec 16"
 */
export function formatDueDate(dueAt: string): string {
  return formatInTimeZone(new Date(dueAt), 'America/Toronto', 'EEE MMM d')
}

/**
 * Check if an assignment is past due
 */
export function isPastDue(dueAt: string): boolean {
  return new Date() > new Date(dueAt)
}

/**
 * Format relative time (e.g., "Due in 2 days", "Due 3 hours ago")
 */
export function formatRelativeDueDate(dueAt: string): string {
  const now = new Date()
  const due = new Date(dueAt)
  const diffMs = due.getTime() - now.getTime()
  const diffMins = Math.round(diffMs / 60000)
  const diffHours = Math.round(diffMs / 3600000)
  const diffDays = Math.round(diffMs / 86400000)

  if (diffMs > 0) {
    // Future
    if (diffDays > 1) return `Due in ${diffDays} days`
    if (diffDays === 1) return 'Due tomorrow'
    if (diffHours > 1) return `Due in ${diffHours} hours`
    if (diffHours === 1) return 'Due in 1 hour'
    if (diffMins > 1) return `Due in ${diffMins} minutes`
    return 'Due now'
  } else {
    // Past
    const absDays = Math.abs(diffDays)
    const absHours = Math.abs(diffHours)
    const absMins = Math.abs(diffMins)

    if (absDays > 1) return `${absDays} days overdue`
    if (absDays === 1) return '1 day overdue'
    if (absHours > 1) return `${absHours} hours overdue`
    if (absHours === 1) return '1 hour overdue'
    if (absMins > 1) return `${absMins} minutes overdue`
    return 'Just passed'
  }
}

type AssignmentTimingDoc = Pick<AssignmentDoc, 'is_submitted' | 'submitted_at'>

function formatLateSubmissionDuration(diffMs: number): string {
  const diffMins = Math.round(diffMs / 60000)
  const diffHours = Math.round(diffMs / 3600000)
  const diffDays = Math.round(diffMs / 86400000)

  if (diffDays > 1) return `${diffDays} days late`
  if (diffDays === 1) return '1 day late'
  if (diffHours > 1) return `${diffHours} hours late`
  if (diffHours === 1) return '1 hour late'
  if (diffMins > 1) return `${diffMins} minutes late`
  return 'just after due'
}

/**
 * Format student-facing assignment timing.
 *
 * Work without a submission timestamp keeps counting relative to the due date.
 * Once a submission exists, timing is frozen at submitted_at so overdue text
 * does not keep increasing after submit or teacher return.
 */
export function formatAssignmentTiming(
  dueAt: string,
  doc: AssignmentTimingDoc | null | undefined
): string {
  if (!doc) {
    return formatRelativeDueDate(dueAt)
  }

  if (!doc.submitted_at) {
    return doc.is_submitted ? 'Submitted' : formatRelativeDueDate(dueAt)
  }

  const due = new Date(dueAt)
  const submitted = new Date(doc.submitted_at)
  const diffMs = submitted.getTime() - due.getTime()

  if (diffMs <= 0) {
    return 'Submitted on time'
  }

  return `Submitted ${formatLateSubmissionDuration(diffMs)}`
}

// Legacy row, RPC and statement-bound reads can supply different subsets of these fields.
type AssignmentDocRow = TableRow<'assignment_docs'>
type StudentAssignmentDocSource = Pick<AssignmentDocRow, 'id'> & Partial<Pick<AssignmentDocRow,
  'assignment_id' | 'student_id' | 'content_legacy' | 'repo_url' | 'github_username' |
  'is_submitted' | 'submitted_at' | 'viewed_at' | 'teacher_cleared_at' | 'created_at' | 'updated_at' |
  'save_sequence' | 'save_session_id' | 'returned_at' | 'feedback_returned_at' | 'feedback' |
  'score_completion' | 'score_thinking' | 'score_workflow' | 'graded_at' | 'graded_by' | 'authenticity_score'
> & {
  content: AssignmentDocRow['content'] | Json
  authenticity_flags: AssignmentDocRow['authenticity_flags'] | Json
}>

/** Explicit learner response projection. A feedback-only return releases feedback independently of grades. */
export function sanitizeDocForStudent(doc: StudentAssignmentDocSource) {
  const returnedAt = typeof doc.returned_at === 'string' ? doc.returned_at || null : null
  const feedbackReturnedAt = typeof doc.feedback_returned_at === 'string' ? doc.feedback_returned_at || null : null

  return {
    id: doc.id,
    assignment_id: doc.assignment_id,
    student_id: doc.student_id,
    content: doc.content,
    content_legacy: doc.content_legacy,
    repo_url: doc.repo_url,
    github_username: doc.github_username,
    is_submitted: doc.is_submitted,
    submitted_at: doc.submitted_at,
    viewed_at: doc.viewed_at,
    teacher_cleared_at: doc.teacher_cleared_at,
    created_at: doc.created_at,
    updated_at: doc.updated_at,
    save_sequence: doc.save_sequence,
    save_session_id: doc.save_session_id,
    returned_at: returnedAt,
    feedback_returned_at: doc.feedback_returned_at === undefined ? undefined : feedbackReturnedAt,
    score_completion: returnedAt ? doc.score_completion ?? null : null,
    score_thinking: returnedAt ? doc.score_thinking ?? null : null,
    score_workflow: returnedAt ? doc.score_workflow ?? null : null,
    graded_at: returnedAt ? doc.graded_at ?? null : null,
    graded_by: returnedAt ? doc.graded_by ?? null : null,
    authenticity_score: returnedAt ? doc.authenticity_score ?? null : null,
    authenticity_flags: returnedAt ? doc.authenticity_flags ?? null : null,
    feedback: returnedAt || feedbackReturnedAt ? doc.feedback ?? null : null,
  }
}
