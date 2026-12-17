type OrderedAssessment = { id: string; position: number; title: string }

export function comparePositionThenTitle(a: OrderedAssessment, b: OrderedAssessment): number {
  return a.position - b.position || a.title.localeCompare(b.title) || a.id.localeCompare(b.id)
}

export function assessmentCode(prefix: 'A' | 'T' | 'G', index: number): string {
  return `${prefix}${index + 1}`
}

/** Rank only assignments, before reversing, mixing in materials or filtering by release. */
export function assignmentCodes(assignments: readonly OrderedAssessment[]): Map<string, string> {
  return new Map([...assignments].sort(comparePositionThenTitle)
    .map((assignment, index) => [assignment.id, assessmentCode('A', index)]))
}

// Only the old "A12: Title" convention. Keep titles such as "A4 paper" intact.
export function stripAssignmentPrefix(title: string): string {
  return title.replace(/^\s*(?:A[0-9]+:\s*)+(?=\S)/i, '') || title
}

export function assignmentLabel(title: string, code?: string): string {
  return code ? `${code}: ${stripAssignmentPrefix(title)}` : title
}
