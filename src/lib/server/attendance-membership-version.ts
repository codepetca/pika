import { createHash } from 'node:crypto'

export function attendanceMembershipVersion(rows: Array<{ student_id: string; id: string }>): string {
  const tuples = rows.map(row => [row.student_id.toLowerCase(), row.id.toLowerCase()]).sort((a, b) => a[0].localeCompare(b[0]) || a[1].localeCompare(b[1]))
  return createHash('sha256').update(JSON.stringify(tuples)).digest('hex')
}
