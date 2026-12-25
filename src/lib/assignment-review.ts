import { assignmentReviewGroup, getAssignmentFullReturnAt } from './assignments'

export type ReviewGroup = 'review' | 'resubmitted' | 'return' | 'all' | 'batch'

type ReviewRow = {
  student_id: string
  doc: (NonNullable<Parameters<typeof assignmentReviewGroup>[0]> & {
    ai_gradable?: boolean
    updated_at?: string | null
  }) | null
}

export function groupAssignmentRows<T extends ReviewRow>(rows: T[], lastBatch: ReadonlySet<string> | null) {
  const groups: Record<ReviewGroup, T[]> = { review: [], resubmitted: [], return: [], all: rows, batch: [] }
  for (const row of rows) {
    const group = assignmentReviewGroup(row.doc)
    if (group) groups[group].push(row)
    if (lastBatch?.has(row.student_id)) groups.batch.push(row)
  }
  return groups
}

// Freeze both membership and revisions. A newly eligible student must never
// join a batch between opening the confirmation and starting the run.
export function reviewTargets<T extends ReviewRow>(rows: T[], name: (row: T) => string | null) {
  const revisions: Record<string, string> = {}
  const names: string[] = []
  let overwrite = false
  let visible = false
  for (const row of rows) {
    const doc = row.doc
    if (!doc?.ai_gradable || !doc.updated_at) continue
    if (!doc.is_submitted && !(doc.submitted_at && getAssignmentFullReturnAt(doc))) continue
    revisions[row.student_id] = doc.updated_at
    names.push(name(row) ?? 'Student')
    overwrite ||= !!doc.graded_at || !!getAssignmentFullReturnAt(doc)
    visible ||= !!doc.returned_at
  }
  return { revisions, names, overwrite, visible, excluded: rows.length - names.length }
}
