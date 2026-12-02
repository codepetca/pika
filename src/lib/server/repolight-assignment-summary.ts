import { formatDayInZone } from '@/lib/contracts/repolight/engine/time'
import { makeRepositoryTarget, normalizeGitHubLogin } from '@/lib/contracts/repolight/engine/repo'
import type { PublicRepositoryBundle, PublicRepositoryRequest } from '@/lib/contracts/repolight/report/bundle-contract'
import { repoLightLargeChangeCommit } from '@/lib/repolight-comment-summary'
import type { RepoLightAssignmentSummary } from '@/lib/validations/repolight'
import { activityHistogram } from './repolight-activity-histogram'

/** Uses the fingerprint-bound assignment source and the selected linked account only. */
export function assignmentSummary(bundle: PublicRepositoryBundle, request: PublicRepositoryRequest, assignment: { released_at: string | null; due_at: string | null }): RepoLightAssignmentSummary | null {
  const login = request.githubUsername && normalizeGitHubLogin(request.githubUsername)
  const selection = bundle.selection
  if (!login || selection.status !== 'matched' || selection.requestedGithubLogin !== login) return null
  const selected = bundle.contributors.find(entry => entry.contributor.id === selection.contributorId && entry.contributor.kind === 'github_account' && entry.contributor.githubLogin === login)
  if (!selected) return null
  const scopeKey = `contributor:${selected.contributor.id}`
  const unavailable = (reason:string) => ({ scopeKey, rulesVersion:'1.0.0' as const, text:`Assignment commit metrics are unavailable because ${reason}. There is not enough information to calculate these metrics.` })
  const requestedRepo = makeRepositoryTarget(request.repositoryUrl, request.branch)
  const reportedRepo = makeRepositoryTarget(bundle.context.repository.url, bundle.context.repository.branch)
  const sameList = (a:string[], b:string[]) => JSON.stringify([...new Set(a)].sort()) === JSON.stringify([...new Set(b)].sort())
  if (!requestedRepo || !reportedRepo || requestedRepo.owner.toLowerCase() !== reportedRepo.owner.toLowerCase() || requestedRepo.name.toLowerCase() !== reportedRepo.name.toLowerCase()
    || (request.branch && request.branch !== bundle.context.repository.branch)
    || (request.baselineReviewed !== (bundle.context.baseline.status === 'applied'))
    || !sameList(request.exclusions.commitShas,bundle.context.exclusions.commitShas)
    || !sameList(request.exclusions.pathPrefixes,bundle.context.exclusions.pathPrefixes)
    || !sameList(request.exclusions.botLogins,bundle.context.exclusions.botLogins)) return unavailable('the report settings do not match the requested settings')
  const start = Date.parse(assignment.released_at ?? ''), end = Date.parse(assignment.due_at ?? '')
  if (!Number.isFinite(start) || !Number.isFinite(end) || start >= end) return unavailable('assignment dates are unavailable or invalid')
  const period = bundle.context.period
  if (period.timezone !== request.period.timezone || Date.parse(period.startAt) !== Date.parse(request.period.startAt) || Date.parse(period.endAt) !== Date.parse(request.period.endAt)) return unavailable('the report period does not match the requested period')
  if (Date.parse(period.startAt) > start || Date.parse(period.endAt) < end) return unavailable('the analysis period does not cover the assignment')
  const facts = selected.analysis.facts
  if (facts.metrics.commits.status === 'unavailable') return unavailable('commit history is unavailable')
  const undated = facts.activity.undatedCommitCount > 0
  const captured = Date.parse(bundle.context.snapshot.capturedAt)
  const inAssignment = facts.commits.filter(commit => commit.authoredAt && Date.parse(commit.authoredAt) >= start && Date.parse(commit.authoredAt) < end)
  const commits = inAssignment.filter(commit => Date.parse(commit.authoredAt!) <= captured)
  const limitations = [facts.coverage.history !== 'complete' ? 'incomplete history' : null,
    bundle.context.baseline.status !== 'applied' ? 'an unreviewed starter baseline' : null,
    bundle.context.exclusions.pathPrefixes.length && facts.coverage.files !== 'complete' ? 'incomplete file evidence for exclusions' : null,
    undated ? 'undated commits' : null,
    commits.length < inAssignment.length ? 'author dates after the snapshot' : null].filter(Boolean)
  const complete = limitations.length === 0 && facts.metrics.commits.status === 'available'
  const finished = captured >= end
  const daily = new Map<string, number>()
  for (const commit of commits) {
    const day = formatDayInZone(commit.authoredAt!, period.timezone)
    daily.set(day, (daily.get(day) ?? 0) + 1)
  }

  const activity = activityHistogram({start, end, captured, timezone:period.timezone, daily, complete})
  const observed = complete && finished ? '' : ' observed'
  const count = `${commits.length}${observed} commit${commits.length === 1 ? '' : 's'} across ${daily.size} day${daily.size === 1 ? '' : 's'}`
  const bullets = [count]
  const hasFinalWindow = end - start > 86_400_000
  const inFinalWindow = commits.filter(commit => Date.parse(commit.authoredAt!) >= end - 86_400_000).length

  if (commits.length) {
    const first = Math.min(...commits.map(commit => Date.parse(commit.authoredAt!)))
    bullets.push(`First${observed} checkpoint ${checkpointTiming(first - start)}`)
    if (finished && hasFinalWindow && !undated) {
      bullets.push(`${inFinalWindow} of ${commits.length}${observed} commits (${Math.round(inFinalWindow / commits.length * 100)}%) in the final 24 hours`)
    }
  }
  if (activity.through) bullets.push(`Activity through ${activity.through}`)

  const coverage = limitations.length ? `Provisional · ${limitations.join(', ')}.` : null
  const legend = activity.hasUnknown ? '? means activity is unknown for that interval.' : null
  let checkpointAdvice = 'Record a separate checkpoint after you test a feature.'
  if (complete && finished && hasFinalWindow) {
    if (commits.length >= 4 && inFinalWindow * 2 >= commits.length) {
      checkpointAdvice = 'Record a small working checkpoint earlier in the next project.'
    } else if (daily.size <= 1) {
      checkpointAdvice = 'Save separate checkpoints when a feature first works and after you test it.'
    }
  }

  const learningNotes = [checkpointAdvice]
  // RepoLight's rules use the full contributor scope. The assignment must cover it before using those rules.
  if (complete && finished && commits.length === facts.commits.length) {
    if (selected.analysis.ruleFeedback.observations.some(rule => rule.ruleId === 'generic-messages' && rule.kind === 'improvement')) {
      learningNotes.push('Name the feature or fix in each commit message.')
    }
    if (repoLightLargeChangeCommit(selected.analysis)) {
      learningNotes.push('Break large changes into smaller commits you can test one at a time.')
    }
  }
  const feedback = ['Learning notes:', ...learningNotes.map(note => `• ${note}`)].join('\n')

  const timeline = [...daily].map(([date, commitCount]) => ({date, commitCount})).sort((a,b) => a.date.localeCompare(b.date))
  return {
    scopeKey, rulesVersion:'1.0.0', timeline, timelineComplete:complete && finished,
    text: [bullets.map(bullet => `• ${bullet}`).join('\n'), activity.text, [coverage, legend].filter(Boolean).join(' '), feedback].filter(Boolean).join('\n\n'),
  }
}

function checkpointTiming(elapsed: number) {
  if (elapsed === 0) return 'at release'
  if (elapsed < 60_000) return 'less than 1m after release'
  const minutes = Math.floor(elapsed / 60_000)
  const time = [Math.floor(minutes / 1440), Math.floor(minutes / 60) % 24, minutes % 60]
  const duration = time.map((amount, index) => amount ? `${amount}${['d', 'h', 'm'][index]}` : '').filter(Boolean).join(' ')
  return `${duration} after release`
}
