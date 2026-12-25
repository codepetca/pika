import { hasGradableAssignmentSubmission, isBlankAssignmentSubmission } from '@/lib/ai-grading'
import type { AssignmentArtifact } from '@/lib/assignment-artifacts'
import { parseContentField } from '@/lib/tiptap-content'

/** Match durable-run preflight without sending student content to the browser. */
export function isAssignmentAiGradable(content: unknown, artifacts: AssignmentArtifact[]): boolean {
  const parsed = parseContentField(content)
  return hasGradableAssignmentSubmission(parsed, artifacts) && !isBlankAssignmentSubmission(parsed, artifacts)
}
