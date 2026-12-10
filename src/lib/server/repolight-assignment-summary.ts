import { formatDayInZone } from '@/lib/contracts/repolight/engine/time'
import { makeRepositoryTarget, normalizeGitHubLogin } from '@/lib/contracts/repolight/engine/repo'
import type { PublicRepositoryBundle, PublicRepositoryRequest, ScopeAnalysis } from '@/lib/contracts/repolight/report/bundle-contract'
import { repoLightLargeChangeCommit } from '@/lib/repolight-comment-summary'
import type { RepoLightAssignmentSummary } from '@/lib/validations/repolight'
import { activityHistogram } from './repolight-activity-histogram'
import { repoLightAssignmentPeriod } from './assignment-repolight-source'

// Legacy 1.1.0 matched the complete stored message against these exact labels.
const genericSubject = /^(?:update(?:s| files?)?|fix(?:es| bugs?)?|changes?|work|wip|progress|done|final|polish|stuff|test|initial commit)[.!\s]*$/i

/** Uses the fingerprint-bound assignment source and the selected linked account only. */
export function assignmentSummary(bundle: PublicRepositoryBundle, request: PublicRepositoryRequest, assignment: { released_at: string | null; due_at: string | null; created_at?: string | null; late_submitted_at?: string | null }, confirmedSchedule = false): RepoLightAssignmentSummary | null {
  const login = request.githubUsername && normalizeGitHubLogin(request.githubUsername)
  const selection = bundle.selection
  if (!login || selection.status !== 'matched' || selection.requestedGithubLogin !== login) return null
  const selected = bundle.contributors.find(entry => entry.contributor.id === selection.contributorId && entry.contributor.kind === 'github_account' && entry.contributor.githubLogin === login)
  if (!selected) return null
  const scopeKey = `contributor:${selected.contributor.id}`
  const unavailable = (reason:string) => ({ scopeKey, rulesVersion:'1.1.0' as const, text:`Assignment commit metrics are unavailable because ${reason}. There is not enough information to calculate these metrics.` })
  const requestedRepo = makeRepositoryTarget(request.repositoryUrl, request.branch)
  const reportedRepo = makeRepositoryTarget(bundle.context.repository.url, bundle.context.repository.branch)
  const sameList = (a:string[], b:string[]) => JSON.stringify([...new Set(a)].sort()) === JSON.stringify([...new Set(b)].sort())
  if (!requestedRepo || !reportedRepo || requestedRepo.owner.toLowerCase() !== reportedRepo.owner.toLowerCase() || requestedRepo.name.toLowerCase() !== reportedRepo.name.toLowerCase()
    || (request.branch && request.branch !== bundle.context.repository.branch)
    || (request.baselineReviewed !== (bundle.context.baseline.status === 'applied'))
    || !sameList(request.exclusions.commitShas,bundle.context.exclusions.commitShas)
    || !sameList(request.exclusions.pathPrefixes,bundle.context.exclusions.pathPrefixes)
    || !sameList(request.exclusions.botLogins,bundle.context.exclusions.botLogins)) return unavailable('the report settings do not match the requested settings')
  const assignmentWindow = repoLightAssignmentPeriod(assignment, assignment.created_at)
  if (!assignmentWindow) return unavailable('assignment dates are unavailable or invalid')
  const {startFromCreation} = assignmentWindow
  const start = Date.parse(assignmentWindow.period.startAt), end = Date.parse(assignmentWindow.period.endAt)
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
  const historyIncomplete = facts.coverage.history !== 'complete'
  const baselineUnreviewed = bundle.context.baseline.status !== 'applied'
  const futureDated = commits.length < inAssignment.length
  const limitations = [historyIncomplete ? 'incomplete history' : null,
    baselineUnreviewed ? 'an unreviewed starter baseline' : null,
    bundle.context.exclusions.pathPrefixes.length && facts.coverage.files !== 'complete' ? 'incomplete file evidence for exclusions' : null,
    undated ? 'undated commits' : null,
    futureDated ? 'author dates after the snapshot' : null].filter(Boolean)
  const complete = limitations.length === 0 && facts.metrics.commits.status === 'available'
  const finished = captured >= end
  const daily = new Map<string, number>()
  for (const commit of commits) {
    const day = formatDayInZone(commit.authoredAt!, period.timezone)
    daily.set(day, (daily.get(day) ?? 0) + 1)
  }

  // An unreviewed baseline and uncertain file exclusions can only narrow the observed commits.
  const histogramInput = {start, end, captured, timezone:period.timezone, daily, startFromCreation}
  const activity = activityHistogram({...histogramInput, complete:!historyIncomplete && !undated && !futureDated})
  const legacyActivity = activityHistogram({...histogramInput, complete}, 'legacy')
  const lateCutoff = assignment.late_submitted_at == null ? Infinity : Date.parse(assignment.late_submitted_at)
  if (Number.isNaN(lateCutoff)) return unavailable('the late submission date is invalid')
  const lateCommits = facts.commits.filter(commit => {
    const at = commit.authoredAt ? Date.parse(commit.authoredAt) : NaN
    return at >= end && at < Date.parse(period.endAt) && at <= captured && at <= lateCutoff
  })
  const futureLate = facts.commits.some(commit => {
    const at = commit.authoredAt ? Date.parse(commit.authoredAt) : NaN
    return at >= end && at < Date.parse(period.endAt) && at > captured && at <= lateCutoff
  })
  const lateDaily = new Map<string, number>()
  for (const commit of lateCommits) {
    const day = formatDayInZone(commit.authoredAt!, period.timezone)
    lateDaily.set(day, (lateDaily.get(day) ?? 0) + 1)
  }
  const lateActivity = lateCommits.length ? activityHistogram({
    start:end, end:Math.max(...lateCommits.map(commit => Date.parse(commit.authoredAt!))) + 1,
    captured, timezone:period.timezone, daily:lateDaily,
    complete:!historyIncomplete && !undated && !futureLate, showMarkers:false,
  }) : null
  const observed = complete && finished ? '' : ' observed'
  const count = `${commits.length}${observed} commit${commits.length === 1 ? '' : 's'} across ${daily.size} day${daily.size === 1 ? '' : 's'}`
  const bullets = [count]
  const finalQuarterStart = end - (end - start) / 4
  const inFinalQuarter = commits.filter(commit => Date.parse(commit.authoredAt!) >= finalQuarterStart).length

  if (commits.length) {
    const first = Math.min(...commits.map(commit => Date.parse(commit.authoredAt!)))
    bullets.push(`First${observed} checkpoint ${checkpointTiming(first - start)}`)
    if (finished && !undated) {
      bullets.push(`${inFinalQuarter} of ${commits.length}${observed} commits (${Math.round(inFinalQuarter / commits.length * 100)}%) in the final quarter`)
    }
  }
  if (activity.through) bullets.push(`Activity through ${activity.through}`)

  const coverage = limitations.length ? `Provisional · ${limitations.join(', ')}.` : null
  // RepoLight's rules use the full contributor scope. The assignment must cover it before using those rules.
  const wholeContributorScope = commits.length === facts.commits.length
  const subjectEvidence = wholeContributorScope && facts.coverage.history === 'complete' && !undated &&
    (!bundle.context.exclusions.pathPrefixes.length || facts.coverage.files === 'complete')
  const ruleFeedback = selected.analysis.ruleFeedback
  let subjects = subjectEvidence && ruleFeedback.summary.messageCount === commits.length ? ruleFeedback.summary : null
  if (subjects && ruleFeedback.rulesVersion === '1.1.0' && commits.some(commit => commit.message.includes('\n'))) {
    subjects = { ...subjects, genericMessageCount: commits.filter(commit => genericSubject.test(commit.message.split('\n', 1)[0].trim())).length }
  }
  const projectDates = confirmedSchedule && request.scheduledProjectDates && bundle.context.scheduledProjectDates &&
    sameList(request.scheduledProjectDates, bundle.context.scheduledProjectDates) &&
    Date.parse(period.startAt) === start && Date.parse(period.endAt) === end
    ? new Set(request.scheduledProjectDates).size : 0
  const feedback = learningFeedback({
    timing: complete && finished
      ? { commits: commits.length, inFinalQuarter }
      : null,
    analysis: complete && finished && wholeContributorScope ? selected.analysis : null,
    subjects,
    projectDates,
  })

  const timeline = [...daily].map(([date, commitCount]) => ({date, commitCount})).sort((a,b) => a.date.localeCompare(b.date))
  const commentText = (points: string[], histogram: typeof activity) => {
    const legend = histogram.hasUnknown || lateActivity?.hasUnknown ? '? means activity is unknown for that interval.' : null
    const late = lateActivity ? `After the deadline (observed commits):\n${lateActivity.text}${futureLate ? '\nAuthor dates after the snapshot are excluded.' : ''}` : null
    return [points.map(bullet => `• ${bullet}`).join('\n'), histogram.text, late, [coverage, legend].filter(Boolean).join(' '), feedback].filter(Boolean).join('\n\n')
  }
  return {
    scopeKey, rulesVersion:'1.1.0', timeline, timelineComplete:complete && finished,
    text: commentText(bullets, activity),
    legacyText: commentText(startFromCreation ? bullets : bullets.map(bullet => bullet.replace(/ (after|at) the start$/, ' $1 release')), legacyActivity),
  }
}

function learningFeedback({timing, analysis, subjects, projectDates}: {
  timing: {commits: number; inFinalQuarter: number} | null
  analysis: ScopeAnalysis | null
  subjects: ScopeAnalysis['ruleFeedback']['summary'] | null
  projectDates: number
}) {
  const notes: {priority: number; text: string}[] = []
  const ruleFeedback = analysis?.ruleFeedback
  const observations = ruleFeedback?.observations ?? []
  const timingNotes: typeof notes = []
  if (timing && timing.commits >= 4 && timing.inFinalQuarter * 2 > timing.commits) {
    timingNotes.push({
      priority: timing.inFinalQuarter * 4 >= timing.commits * 3 ? 90 : 70,
      text: 'Record a small working checkpoint earlier in the project.',
    })
  }

  if (subjects) {
    const { genericMessageCount, messageCount } = subjects
    if (genericMessageCount > 0 && genericMessageCount <= messageCount &&
      (genericMessageCount >= 2 || messageCount === 1) && genericMessageCount * 4 >= messageCount) {
      const share = genericMessageCount / messageCount
      const priority = messageCount === 1 ? 25 : share === 1 ? 100 : share >= 0.5 ? 80 : 45
      notes.push({
        priority,
        text: `Name the feature or fix in each commit message. ${genericMessageCount} of ${messageCount} subjects (${Math.round(share * 100)}%) matched generic labels.`,
      })
    }
  }
  if (analysis && ruleFeedback?.rulesVersion === '1.2.0' && repoLightLargeChangeCommit(analysis)) {
    notes.push({priority: 50, text: 'Break large changes into smaller commits you can test one at a time.'})
  }

  const scheduledGap = ruleFeedback?.summary.longestScheduledGap ?? 0
  if (ruleFeedback?.rulesVersion === '1.2.0' && projectDates >= 5 && scheduledGap >= 2 &&
    scheduledGap <= projectDates && scheduledGap * 4 >= projectDates &&
    observations.some(rule => rule.ruleId === 'scheduled-gap' && rule.kind === 'review_question')) {
    const gapShare = scheduledGap / projectDates
    timingNotes.push({
      priority: gapShare >= 0.5 ? 75 : 60,
      text: `Choose checkpoints on planned project days. The longest gap covered ${scheduledGap} of ${projectDates} project days (${Math.round(gapShare * 100)}%).`,
    })
  }
  const [timingNote] = timingNotes.sort((first, second) => second.priority - first.priority)
  if (timingNote) notes.push(timingNote)
  if (!notes.length) notes.push({priority: 0, text: 'Record a separate checkpoint after you test a feature.'})

  const rankedTips = notes.sort((first, second) => second.priority - first.priority).slice(0, 5)
  return ['Learning notes:', ...rankedTips.map(note => `• ${note.text}`)].join('\n')
}

function checkpointTiming(elapsed: number) {
  if (elapsed === 0) return 'at the start'
  if (elapsed < 60_000) return 'less than 1m after the start'
  const minutes = Math.floor(elapsed / 60_000)
  const time = [Math.floor(minutes / 1440), Math.floor(minutes / 60) % 24, minutes % 60]
  const duration = time.map((amount, index) => amount ? `${amount}${['d', 'h', 'm'][index]}` : '').filter(Boolean).join(' ')
  return `${duration} after the start`
}
