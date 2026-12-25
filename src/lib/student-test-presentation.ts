import type { StudentTestView } from '@/types'

export type StudentTestSummary = Pick<StudentTestView,
  'title' | 'gradebook_code' | 'status' | 'student_status' | 'effective_access' | 'access_state' | 'test_date'
>

/** Presentation only: access and progress remain owned by the student API. */
export function getStudentTestPresentation(test: StudentTestSummary, today?: string) {
  const accessClosed = (test.effective_access ?? (test.status === 'closed' ? 'closed' : 'open')) === 'closed'
  if (test.student_status === 'can_view_results') {
    return { label: 'Returned', badgeClass: 'bg-info-bg text-info' } as const
  }
  if (test.student_status === 'responded') {
    return { label: 'Submitted', accessClosed, badgeClass: 'bg-surface-2 text-text-muted' } as const
  }
  if (!accessClosed) {
    return { label: 'Available', badgeClass: 'bg-success-bg text-success' } as const
  }
  // There is no class opening history. Describe current access only on publication day.
  if (today && test.test_date === today && test.status === 'closed' && test.access_state !== 'closed') {
    return { label: 'Not open' } as const
  }
  return { label: 'Closed', badgeClass: 'bg-surface-3 text-text-muted' } as const
}

/** Preserve the existing newest-first order within each priority. */
export function groupStudentTests<T extends StudentTestSummary>(visibleTests: T[], today: string) {
  type Row = { test: T; state: ReturnType<typeof getStudentTestPresentation> }
  const available: Row[] = []
  const waiting: Row[] = []
  const history: Row[] = []
  for (const test of visibleTests) {
    const row = { test, state: getStudentTestPresentation(test, today) }
    if (row.state.label === 'Available') available.push(row)
    else if (row.state.label === 'Not open') waiting.push(row)
    else history.push(row)
  }
  return [
    { title: 'Up next', rows: [...available, ...waiting] },
    { title: 'Test history', rows: history },
  ].filter(section => section.rows.length > 0)
}
