type OrderedAssessment = { id: string; position: number; title: string }

export function comparePositionThenTitle(a: OrderedAssessment, b: OrderedAssessment): number {
  return a.position - b.position || a.title.localeCompare(b.title) || a.id.localeCompare(b.id)
}

export function assessmentCode(prefix: 'A' | 'T' | 'X', index: number): string {
  return `${prefix}${index + 1}`
}

// Rank each type before reversing, mixing in materials or filtering by release.
function codesFor(prefix: 'A' | 'T', rows: readonly OrderedAssessment[]): Map<string, string> {
  return new Map([...rows].sort(comparePositionThenTitle)
    .map((row, index) => [row.id, assessmentCode(prefix, index)]))
}

export function assignmentCodes(assignments: readonly OrderedAssessment[]) {
  return codesFor('A', assignments)
}

export function testCodes(tests: readonly (OrderedAssessment & { gradebook_title?: string })[]) {
  return codesFor('T', tests.map(test => test.gradebook_title === undefined
    ? test
    : { ...test, title: test.gradebook_title }))
}

// Keep stored titles intact, including meaningful text such as "A4 paper".
export function stripAssignmentPrefix(title: string): string {
  return title.replace(/^\s*(?:A[0-9]+:\s*)+(?=\S)/i, '') || title
}

export function assessmentTitle(title: string, code?: string): string {
  if (code?.startsWith('A')) return stripAssignmentPrefix(title)
  if (code?.startsWith('T')) return title.replace(/^\s*(?:T[0-9]+:\s*)+(?=\S)/i, '')
  return title
}

// For text-only contexts such as accessible names and confirmations.
export function assessmentLabel(title: string, code?: string): string {
  return code ? `${code} ${assessmentTitle(title, code)}` : title
}
