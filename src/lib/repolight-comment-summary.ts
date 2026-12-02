import type { RepoLightReportReply } from '@/lib/validations/repolight'

/** A repository overview can remain useful for review without being student-specific feedback. */
export function repoLightCommentSummary(report: RepoLightReportReply['report']) {
  const { assignmentSummary, bundle: { selection } } = report
  if (!assignmentSummary || selection.status !== 'matched' ||
      assignmentSummary.scopeKey !== `contributor:${selection.contributorId}`) {
    return { summary: null, reason: 'A current matching student summary is unavailable.' }
  }
  if (assignmentSummary.text.startsWith('Assignment commit metrics are unavailable because ')) {
    return { summary: null, reason: 'Assignment metrics are unavailable.' }
  }
  return { summary: assignmentSummary, reason: null }
}
