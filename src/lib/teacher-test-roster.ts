import type { TestAssessment } from '@/types'
import type { TeacherTestGradingStudentRow as TestGradingStudentRow } from '@/lib/test-api-contract'
import { compareTestGradingStatusGroups, type TestGradingStatusSort } from '@/lib/test-grading-status-sort'
import { applyDirection, compareByNameFields } from '@/lib/table-sort'
import { getTestExitCount } from '@/lib/tests'

export type TestGradingSortColumn =
  | 'first_name'
  | 'last_name'
  | 'status'
  | 'access'
  | 'score'
  | 'last_activity'
  | 'exits'
  | 'away'

export interface TestRosterSort {
  column: TestGradingSortColumn
  direction: 'asc' | 'desc'
  status: TestGradingStatusSort
  initiallyOpen?: ReadonlySet<string>
}

function splitDisplayName(name: string | null): { firstName: string | null; lastName: string | null } {
  const trimmed = (name || '').trim()
  if (!trimmed) return { firstName: null, lastName: null }

  const parts = trimmed.split(/\s+/)
  if (parts.length === 1) return { firstName: parts[0], lastName: null }

  return {
    firstName: parts[0],
    lastName: parts.slice(1).join(' '),
  }
}

function getSortableNameParts(student: TestGradingStudentRow): { firstName: string | null; lastName: string | null } {
  const firstName = (student.first_name || '').trim()
  const lastName = (student.last_name || '').trim()
  if (firstName || lastName) {
    return {
      firstName: firstName || null,
      lastName: lastName || null,
    }
  }

  return splitDisplayName(student.name)
}

export function getEffectiveTestAccess(
  student: Pick<TestGradingStudentRow, 'effective_access'>,
  testStatus: TestAssessment['status'] | null | undefined,
): 'open' | 'closed' {
  return student.effective_access || (testStatus === 'active' ? 'open' : 'closed')
}

export function testStudentLabel(student: TestGradingStudentRow) {
  return student.name?.trim() || [student.first_name, student.last_name].filter(Boolean).join(' ').trim() || student.email || 'Student'
}

type TestStatus = TestAssessment['status'] | null | undefined

// Group make-ups once on entry. A live refresh or switch must not move a row under the pointer.
export function getInitialTestSort(rows: TestGradingStudentRow[], testStatus: TestStatus): TestRosterSort {
  const open = rows.filter(row => getEffectiveTestAccess(row, testStatus) === 'open')
  if (testStatus !== 'draft' && open.length && open.length < rows.length) {
    return { column: 'access', direction: 'desc', status: 'submitted', initiallyOpen: new Set(open.map(row => row.student_id)) }
  }
  return { column: 'last_name', direction: 'asc', status: 'submitted' }
}

export function sortTestRoster(rows: TestGradingStudentRow[], testStatus: TestStatus, sort: TestRosterSort) {
  const { column, direction, status, initiallyOpen } = sort
  const access = (student: TestGradingStudentRow) => Number(initiallyOpen
    ? initiallyOpen.has(student.student_id)
    : getEffectiveTestAccess(student, testStatus) === 'open')
  function compare(a: TestGradingStudentRow, b: TestGradingStudentRow) {
    switch (column) {
      case 'access': return access(a) - access(b)
      case 'status': return compareTestGradingStatusGroups(a.status, b.status, status)
      case 'score': {
        const ratio = (s: TestGradingStudentRow) => s.points_possible > 0 ? s.points_earned / s.points_possible : -1
        return ratio(a) - ratio(b)
      }
      case 'last_activity': return (a.last_activity_at ? Date.parse(a.last_activity_at) : 0) - (b.last_activity_at ? Date.parse(b.last_activity_at) : 0)
      case 'exits': return getTestExitCount(a.focus_summary) - getTestExitCount(b.focus_summary)
      case 'away': return (a.focus_summary?.away_total_seconds ?? 0) - (b.focus_summary?.away_total_seconds ?? 0)
      default: return 0
    }
  }
  return [...rows].sort((a, b) => applyDirection(compare(a, b), direction) || compareByNameFields(
    { ...getSortableNameParts(a), id: a.student_id },
    { ...getSortableNameParts(b), id: b.student_id },
    column === 'first_name' ? 'first_name' : 'last_name',
    'asc',
  ))
}
