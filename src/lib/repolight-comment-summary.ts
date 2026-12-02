import type { ScopeAnalysis } from '@/lib/contracts/repolight/report/bundle-contract'
import type { RepoLightAssignmentSummary, RepoLightReportReply } from '@/lib/validations/repolight'

/** A repository overview can remain useful for review without being student-specific feedback. */
export function repoLightCommentSummary(report: RepoLightReportReply['report'], assignmentTitle?: string) {
  const { assignmentSummary, bundle: { selection } } = report
  if (!assignmentSummary || selection.status !== 'matched' ||
      assignmentSummary.scopeKey !== `contributor:${selection.contributorId}`) {
    return { summary: null, reason: 'A current matching student summary is unavailable.' }
  }
  if (assignmentSummary.text.startsWith('Assignment commit metrics are unavailable because ')) {
    return { summary: null, reason: 'Assignment metrics are unavailable.' }
  }
  return { summary: {...assignmentSummary, text: formatRepoLightAssignmentComment(assignmentSummary.text, assignmentTitle)}, reason: null }
}

export function formatRepoLightAssignmentComment(text: string, assignmentTitle?: string) {
  const title = assignmentTitle?.replace(/\s+/g, ' ').trim()
  return title ? `${title}\n\n${text}` : text
}

/** Require whole comment boundaries even when the generated summary spans paragraphs. */
export function hasRepoLightCommentBlock(draft: string, summary: string) {
  const block = (value: string) => `\n\n${value.trim().replace(/\r\n/g, '\n').replace(/\n(?:[ \t]*\n)+/g, '\n\n')}\n\n`
  return block(draft).includes(block(summary))
}

export function repoLightWalkthroughCommit(summary: RepoLightAssignmentSummary | null, analysis: ScopeAnalysis) {
  // The service's large-change rule compares the whole contributor scope.
  // Only use it when every included commit is within this assignment.
  if (!summary?.timelineComplete ||
    summary.timeline?.reduce((count, day) => count + day.commitCount, 0) !== analysis.facts.commits.length) return
  return repoLightLargeChangeCommit(analysis)
}

export function repoLightLargeChangeCommit(analysis: ScopeAnalysis) {
  if (analysis.facts.coverage.files !== 'complete') return
  const evidence = analysis.ruleFeedback.observations.find(rule => rule.ruleId === 'large-change' && rule.kind === 'review_question')?.evidence[0]
  return evidence && analysis.facts.commits.find(commit => commit.sha === evidence.commitSha)
}
