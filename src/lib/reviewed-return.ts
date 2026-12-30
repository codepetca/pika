import { assignmentReviewGroup } from './assignments'
import type { AssignmentDoc } from '@/types'

type Scores = Pick<AssignmentDoc, 'score_completion' | 'score_thinking' | 'score_workflow'>
type ReviewDoc = NonNullable<Parameters<typeof assignmentReviewGroup>[0]> & Partial<Scores> & { updated_at?: string | null }
export type ReturnDraft = Record<keyof Scores | 'feedback', string>
export type Recipient = { id: string; name: string; revision: string; total: number }

export function isInboxSubmission(doc: ReviewDoc | null) {
  const group = assignmentReviewGroup(doc)
  return group === 'review' || group === 'resubmitted'
}

export function returnRecipients<T extends { student_id: string; doc: ReviewDoc | null }>(
  rows: T[], name: (row: T) => string | null,
): Recipient[] {
  return rows.flatMap(row => {
    const doc = row.doc
    if (!doc?.updated_at || assignmentReviewGroup(doc) !== 'return' ||
      doc.score_completion == null || doc.score_thinking == null || doc.score_workflow == null) return []
    return [{
      id: row.student_id, name: name(row) || 'Student', revision: doc.updated_at,
      total: doc.score_completion + doc.score_thinking + doc.score_workflow,
    }]
  })
}

export function returnDraft(doc: AssignmentDoc): ReturnDraft {
  return {
    score_completion: String(doc.score_completion),
    score_thinking: String(doc.score_thinking),
    score_workflow: String(doc.score_workflow),
    // Only the actual teacher draft is published by Return.
    feedback: doc.teacher_feedback_draft ?? '',
  }
}

export function returnEdit(draft: ReturnDraft) {
  const { score_completion, score_thinking, score_workflow, feedback } = draft
  if (![score_completion, score_thinking, score_workflow].every(value => /^(10|[0-9])$/.test(value))) return null
  return {
    score_completion: Number(score_completion),
    score_thinking: Number(score_thinking),
    score_workflow: Number(score_workflow),
    feedback,
  }
}

export function reviewedReturnRequest(recipients: Recipient[], drafts: Record<string, ReturnDraft>) {
  const edited = recipients.filter(row => drafts[row.id])
  return {
    student_ids: recipients.map(row => row.id),
    revisions: Object.fromEntries(recipients.map(row => [row.id, row.revision])),
    ...(edited.length && { edits: Object.fromEntries(edited.map(row => [row.id, returnEdit(drafts[row.id])])) }),
  }
}
