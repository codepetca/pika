import { format, isValid, parseISO } from 'date-fns'
import { getTeacherTestListDisplayStatus } from '@/lib/assessments'
import type { TestAssessment, TestAssessmentWithStats } from '@/types'

type CardTest = Pick<TestAssessment, 'status' | 'test_date'> & { stats?: TestAssessmentWithStats['stats'] }

export function testAccessPresentation(open: number, total: number) {
  if (!open) return { label: 'Closed', tone: 'neutral' } as const
  return open === total
    ? { label: 'Open to all', tone: 'all' } as const
    : { label: `Open to ${open}`, tone: 'individual' } as const
}

export function getTeacherTestCardPresentation(test: CardTest, today: string, pending: boolean, unavailable: boolean) {
  const date = test.test_date && test.test_date > today ? parseISO(test.test_date) : null
  const futureDate = date && isValid(date) ? date : null
  const stats = test.stats
  const status = getTeacherTestListDisplayStatus(test)

  if (status === 'draft') return { label: 'Draft', tone: 'neutral', futureDate } as const
  if (pending || !stats) {
    return { label: unavailable ? 'Access unavailable' : 'Checking access', tone: 'neutral', futureDate } as const
  }

  const { total_students: total, open_access: open } = stats
  const submitted = stats.submitted ?? stats.responded
  // Publishing and granting access are separate. An early opening or prior work wins.
  if (futureDate && test.status === 'closed' && open === 0 && submitted === 0 && stats.responded === 0) {
    const pattern = test.test_date?.slice(0, 4) === today.slice(0, 4) ? 'MMM d' : 'MMM d, yyyy'
    return { label: `Publishes ${format(futureDate, pattern)}`, tone: 'scheduled', futureDate } as const
  }

  const counts = { submitted, total }
  if (status === 'closed') return { label: 'Closed', tone: 'neutral', futureDate, counts } as const
  if (open !== undefined && open > 0 && open <= total) {
    return { ...testAccessPresentation(open, total), futureDate, counts } as const
  }
  // Older responses may have no access breakdown. Never imply a verified class count.
  return { label: 'Open', tone: 'all', futureDate, counts } as const
}
