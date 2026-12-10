import { describe, expect, it } from 'vitest'
import { publicRepositoryBundleSchema, publicRepositoryRequestSchema } from '@/lib/contracts/repolight/report/bundle-contract'
import { repoLightReportReplySchema } from '@/lib/validations/repolight'
import { calculateScopeFacts } from '@/lib/contracts/repolight/report/calculations'
import { formatDayInZone } from '@/lib/contracts/repolight/engine/time'
import { assignmentSummary } from '@/lib/server/repolight-assignment-summary'
import wire from './fixture.json'

function fixture() {
  const bundle = publicRepositoryBundleSchema.parse(structuredClone(wire.bundle))
  bundle.selection = { status:'matched', requestedGithubLogin:'sample-student', contributorId:'github-sample-student', notice:null }
  const request = publicRepositoryRequestSchema.parse({ ...wire.envelope.request, githubUsername:'sample-student' })
  const assignment = { released_at:bundle.context.period.startAt, due_at:bundle.context.period.endAt }
  bundle.context.snapshot.capturedAt = '2026-10-17T05:00:00Z'
  return { bundle, request, assignment }
}

const messageTip = (count = 4, total = 12) =>
  `• Name the feature or fix in each commit message. ${count} of ${total} subjects (${Math.round(count / total * 100)}%) matched generic labels.`

describe('assignment summary', () => {
  it('keeps assignment markers and timeline separate from late observed activity', () => {
    const f = fixture()
    const facts = f.bundle.contributors[0].analysis.facts
    const original = facts.commits[0]
    f.bundle.context.period.endAt = f.request.period.endAt = '2026-10-21T04:00:00Z'
    f.bundle.context.snapshot.capturedAt = '2026-10-20T15:00:00Z'
    facts.commits = [
      {...original, authoredAt:'2026-10-17T04:00:00Z'},
      {...original, authoredAt:'2026-10-19T15:00:00Z'},
      {...original, authoredAt:'2026-10-20T16:00:00Z'},
    ]
    facts.coverage.history = 'partial'
    const summary = assignmentSummary(f.bundle, f.request, {...f.assignment,late_submitted_at:'2026-10-20T17:00:00Z'})!
    expect(summary.timeline).toEqual([])
    expect(summary.text).toContain('0 observed commits across 0 days')
    expect(summary.text).toMatch(/^Oct 15–16.* \. Due Oct 17$/m)
    expect(summary.text).toContain('After the deadline (observed commits):')
    expect(summary.text).toMatch(/^Oct 17.*1$/m)
    expect(summary.text).toMatch(/^Oct 18\s+\?$/m)
    expect(summary.text).toMatch(/^Oct 19.*1$/m)
    expect(summary.text).toContain('Author dates after the snapshot are excluded.')
    expect(summary.text).toContain('? means activity is unknown')
    expect(summary.legacyText).toContain('Oct 17 · due')
    expect(summary.legacyText).toContain('After the deadline (observed commits):')
    expect(summary.text).not.toContain('matched generic labels')
  })
  it('omits the late section when no observed commit falls inside the report period', () => {
    const f = fixture()
    const facts = f.bundle.contributors[0].analysis.facts
    facts.commits = [{...facts.commits[0], authoredAt:f.assignment.due_at}]
    const summary = assignmentSummary(f.bundle, f.request, f.assignment)!
    expect(summary.text).not.toContain('After the deadline')
    expect(summary.legacyText).not.toContain('After the deadline')
  })
  it('shows a late-only submission without inventing in-window activity', () => {
    const f = fixture()
    const facts = f.bundle.contributors[0].analysis.facts
    f.bundle.context.period.endAt = f.request.period.endAt = '2026-10-19T04:00:00Z'
    f.bundle.context.snapshot.capturedAt = '2026-10-18T20:00:00Z'
    facts.commits = [{...facts.commits[0], authoredAt:'2026-10-18T15:00:00Z'}]
    const summary = assignmentSummary(f.bundle, f.request, {...f.assignment,late_submitted_at:'2026-10-18T16:00:00Z'})!
    expect(summary.text).toContain('0 commits across 0 days')
    expect(summary.text).toMatch(/After the deadline \(observed commits\):[\s\S]*Oct 18.*1/)
    expect(summary.timeline).toEqual([])
    expect(summary.text).not.toContain('matched generic labels')
  })
  it('keeps later commits out of the comment without a recorded late submission', () => {
    const f = fixture()
    f.bundle.context.period.endAt = f.request.period.endAt = '2026-10-19T04:00:00Z'
    f.bundle.context.snapshot.capturedAt = '2026-10-19T04:00:00Z'
    const commits = f.bundle.contributors[0].analysis.facts.commits
    commits.push({...commits[0],authoredAt:'2026-10-18T15:00:00Z'})
    const summary = assignmentSummary(f.bundle, f.request, f.assignment)!
    expect(summary.text).toContain('12 commits across 6 days')
    expect(summary.text).not.toContain('After the deadline')
  })

  it('caps late commits at the exact submission instant without changing the assignment window', () => {
    const f = fixture()
    const facts = f.bundle.contributors[0].analysis.facts
    f.bundle.context.period.endAt = f.request.period.endAt = '2026-10-19T04:00:00Z'
    f.bundle.context.snapshot.capturedAt = '2026-10-19T04:00:00Z'
    facts.commits = [
      {...facts.commits[0], authoredAt:'2026-10-16T12:00:00Z'},
      {...facts.commits[1], authoredAt:'2026-10-18T15:00:00Z'},
      {...facts.commits[2], authoredAt:'2026-10-18T15:00:00.001Z'},
    ]
    const summary = assignmentSummary(f.bundle, f.request, {...f.assignment,late_submitted_at:'2026-10-18T15:00:00Z'})!
    expect(summary.text).toContain('1 commit across 1 day')
    expect(summary.text).toMatch(/After the deadline \(observed commits\):[\s\S]*Oct 18.*1/)
    expect(summary.timeline).toEqual([{date:'2026-10-16',commitCount:1}])
  })
  it('uses the matched account and assignment dates, not repository totals', () => {
    const f = fixture()
    const result = assignmentSummary(f.bundle, f.request, f.assignment)!
    expect(result.scopeKey).toBe('contributor:github-sample-student')
    expect(result.text).toContain('• 12 commits across 6 days')
    expect(result.text).toContain('• First checkpoint 9h 22m after the start')
    expect(result.text).toContain('• 5 of 12 commits (42%) in the final quarter')
    expect(result.text).toMatch(/^Oct 5–6.* \. Start$/m)
    expect(result.text).toMatch(/^Oct 15–16.* \. Due Oct 17$/m)
    expect(result.legacyText).toContain('• First checkpoint 9h 22m after release')
    expect(result.legacyText).toContain('Oct 5 · release')
    expect(result.legacyText).toContain('Oct 17 · due')
    expect(result.text).toMatch(/^Oct 9–10\s+0$/m)
    expect(result.text.split('Learning notes:\n')[1]?.split('\n')).toEqual([
      messageTip(),
    ])
  })
  it('ranks supported changes and omits suggestions outside the matched assignment evidence', () => {
    const f = fixture()
    const { facts, ruleFeedback } = f.bundle.contributors[0].analysis
    ruleFeedback.rulesVersion = '1.2.0'
    ruleFeedback.observations.push({
      id:'rule-large-change', ruleId:'large-change', kind:'review_question', text:'Raw walkthrough prompt.',
      evidence:[{commitSha:facts.commits[0].sha,path:null}],
    })
    expect(assignmentSummary(f.bundle,f.request,f.assignment)?.text.split('Learning notes:\n')[1]?.split('\n')).toEqual([
      '• Break large changes into smaller commits you can test one at a time.',
      messageTip(),
    ])
    facts.coverage.files = 'partial'
    expect(assignmentSummary(f.bundle,f.request,f.assignment)?.text).not.toContain('Break large changes')
    f.assignment.released_at = '2026-10-06T04:00:00Z'
    expect(assignmentSummary(f.bundle,f.request,f.assignment)?.text.split('Learning notes:\n')[1]).toBe(
      '• Record a separate checkpoint after you test a feature.',
    )
  })
  it('leaves a stored legacy lockfile observation out of student coaching', () => {
    const f = fixture()
    const analysis = f.bundle.contributors[0].analysis
    const commit = analysis.facts.commits[0]
    commit.additions = 280
    commit.files = [{path:'pnpm-lock.yaml',status:'modified',additions:280,deletions:0}]
    analysis.ruleFeedback.observations.push({
      id:'rule-large-change', ruleId:'large-change', kind:'review_question', text:'Legacy large-change observation.',
      evidence:[{commitSha:commit.sha,path:'pnpm-lock.yaml'}],
    })
    const summary = assignmentSummary(f.bundle,f.request,f.assignment)
    expect(summary?.text).not.toContain('Break large changes')
    expect(analysis.ruleFeedback.observations).toContainEqual(expect.objectContaining({ruleId:'large-change'}))
  })
  it('puts consistently generic commit messages first and ranks less frequent cases below deadline concentration', () => {
    const f = fixture()
    const { facts, ruleFeedback } = f.bundle.contributors[0].analysis
    facts.commits = facts.commits.map((commit, index) => ({
      ...commit, authoredAt:index < 9 ? '2026-10-16T12:00:00Z' : '2026-10-10T12:00:00Z',
    }))
    ruleFeedback.summary.genericMessageCount = facts.commits.length
    const notes = () => assignmentSummary(f.bundle,f.request,f.assignment)?.text.split('Learning notes:\n')[1]?.split('\n')
    expect(notes()).toEqual([
      messageTip(12, 12),
      '• Record a small working checkpoint earlier in the project.',
    ])
    ruleFeedback.summary.genericMessageCount = 4
    expect(notes()).toEqual([
      '• Record a small working checkpoint earlier in the project.',
      messageTip(),
    ])
  })
  it('only uses a versioned scheduled gap for confirmed dates matching the report and assignment', () => {
    const f = fixture()
    const { facts, ruleFeedback } = f.bundle.contributors[0].analysis
    ruleFeedback.rulesVersion = '1.2.0'
    ruleFeedback.summary.longestScheduledGap = 5
    ruleFeedback.observations.push({
      id:'rule-scheduled-gap', ruleId:'scheduled-gap', kind:'review_question', text:'Raw schedule observation.',
      evidence:[{commitSha:facts.commits[0].sha,path:null}],
    })
    const notes = (confirmed = true) => assignmentSummary(f.bundle,f.request,f.assignment,confirmed)?.text.split('Learning notes:\n')[1]?.split('\n')
    expect(notes()).toEqual([
      '• Choose checkpoints on planned project days. The longest gap covered 5 of 9 project days (56%).',
      messageTip(),
    ])
    expect(notes(false)).toEqual([messageTip()])
    const dates = f.bundle.context.scheduledProjectDates
    f.bundle.context.scheduledProjectDates = []
    expect(notes()).toEqual([messageTip()])
    f.bundle.context.scheduledProjectDates = dates
    f.assignment.released_at = new Date(Date.parse(f.assignment.released_at) + 1).toISOString()
    expect(notes()).toEqual([messageTip()])

    f.assignment.released_at = f.request.period.startAt
    facts.commits = facts.commits.map((commit,index) => ({...commit,
      authoredAt:index < 9 ? '2026-10-16T12:00:00Z' : '2026-10-10T12:00:00Z'}))
    expect(notes()).toEqual([
      '• Record a small working checkpoint earlier in the project.',
      messageTip(),
    ])
  })
  it('coaches on observed subjects with the default unreviewed baseline, without widening the commit scope', () => {
    const f = fixture()
    f.bundle.context.baseline = {status:'not_supplied',reference:null}
    f.request.baselineReviewed = false
    f.bundle.contributors[0].analysis.facts.metrics.commits.status = 'partial'
    const result = assignmentSummary(f.bundle,f.request,f.assignment)
    expect(result?.timelineComplete).toBe(false)
    expect(result?.text).toMatch(/^Oct 9–10\s+0$/m)
    expect(result?.text).not.toContain('? means activity')
    expect(result?.text).toContain('unreviewed starter baseline')
    expect(result?.legacyText).toMatch(/^Oct 9–10\s+\?$/m)
    expect(result?.text).toContain(messageTip())
    f.bundle.contributors[0].analysis.facts.coverage.history = 'partial'
    const incomplete = assignmentSummary(f.bundle,f.request,f.assignment)?.text
    expect(incomplete).toMatch(/^Oct 9–10\s+\?$/m)
    expect(incomplete).toContain('? means activity')
    f.assignment.released_at = '2026-10-09T04:00:00Z'
    expect(assignmentSummary(f.bundle,f.request,f.assignment)?.text).not.toContain('matched generic labels')
  })
  it('accepts a full 366-day elapsed assignment spanning 368 Toronto dates', () => {
    const f = fixture()
    const start = Date.parse('2025-03-09T04:30:00Z')
    const end = start + 366 * 86400000
    f.assignment = {released_at:new Date(start).toISOString(),due_at:new Date(end).toISOString()}
    f.bundle.context.period = {startAt:f.assignment.released_at,endAt:f.assignment.due_at,timezone:'America/Toronto'}
    f.request.period = f.bundle.context.period
    f.bundle.context.snapshot.capturedAt = f.assignment.due_at
    const days = new Map<string,string>()
    const addDay = (instant: number) => {
      const timestamp = new Date(instant).toISOString()
      days.set(formatDayInZone(timestamp,'America/Toronto'),timestamp)
    }
    addDay(start)
    const firstNoon = Date.parse('2025-03-09T16:00:00Z')
    for (let day = 0; day < 366; day++) addDay(firstNoon + day * 86400000)
    addDay(end - 1)
    expect(days.size).toBe(368)
    const facts = f.bundle.contributors[0].analysis.facts
    facts.commits = [...days.values()].map((authoredAt,index) => {
      const sha = index.toString(16).padStart(40,'0')
      return {...facts.commits[0],sha,url:`${f.bundle.context.repository.url}/commit/${sha}`,authoredAt}
    })
    f.bundle.context.scheduledProjectDates = null
    f.request.scheduledProjectDates = null
    const calculated = calculateScopeFacts({...f.bundle.context,repositoryUrl:f.bundle.context.repository.url,branch:f.bundle.context.repository.branch,coverage:f.bundle.collectionCoverage,events:[]},facts.commits)
    f.bundle.contributors[0].analysis.facts = calculated
    f.bundle.overview.facts = calculated
    f.bundle.contributors[0].analysis.ruleFeedback.observations = []
    f.bundle.overview.ruleFeedback.observations = []
    const summary = assignmentSummary(f.bundle,f.request,f.assignment)!
    expect(summary.timeline).toHaveLength(368)
    const run = {id:'00000001-1111-4111-8111-111111111111',status:'completed',sourceCurrent:true,canAdvance:false,canImport:true,reportAvailable:true,errorCode:null,nextRetryAt:null}
    const report = {run,report:{reportDigest:'a'.repeat(64),bundle:f.bundle,assignmentSummary:summary}}
    expect(repoLightReportReplySchema.parse(report)).toBeDefined()
    expect(repoLightReportReplySchema.safeParse({...report,report:{...report.report,assignmentSummary:{...summary,timeline:[...summary.timeline!,summary.timeline![0]]}}}).success).toBe(false)
  })
  it('gives checkpoint advice only for reliable concentrated evidence', () => {
    const f = fixture(); const facts = f.bundle.contributors[0].analysis.facts
    facts.commits = facts.commits.map((commit, index) => ({...commit, authoredAt:index < 7 ? '2026-10-16T12:00:00Z' : '2026-10-10T12:00:00Z'}))
    expect(assignmentSummary(f.bundle,f.request,f.assignment)!.text).toContain('Record a small working checkpoint earlier')
    facts.coverage.history = 'partial'
    const provisional = assignmentSummary(f.bundle,f.request,f.assignment)!.text
    expect(provisional).toContain('Provisional')
    expect(provisional).not.toContain('Record a small working checkpoint earlier')
    expect(provisional).not.toMatch(/review the exclusions|descriptive commit messages/i)
    facts.coverage.history = 'complete'
    facts.commits = facts.commits.slice(0,3)
    expect(assignmentSummary(f.bundle,f.request,f.assignment)!.text).not.toContain('Record a small working checkpoint earlier')
  })
  it('never attributes an unmatched, unrequested, or mismatched account', () => {
    const f = fixture()
    expect(assignmentSummary(f.bundle, {...f.request, githubUsername:'other'}, f.assignment)).toBeNull()
    f.bundle.selection = { status:'not_found', requestedGithubLogin:'missing', contributorId:null, notice:'No match.' }
    expect(assignmentSummary(f.bundle, f.request, f.assignment)).toBeNull()
  })
  it('does not infer dates from a generic period or permit a narrower override', () => {
    const f = fixture()
    expect(assignmentSummary(f.bundle, f.request, {released_at:null,due_at:null})!.text).toContain('assignment dates are unavailable')
    expect(assignmentSummary(f.bundle, f.request, {released_at:null,due_at:null})!.timeline).toBeUndefined()
    expect(assignmentSummary(f.bundle, f.request, {released_at:'2026-01-01T00:00:00Z',due_at:f.assignment.due_at})!.text).toContain('analysis period does not cover')
    expect(assignmentSummary(f.bundle, f.request, {released_at:f.assignment.due_at,due_at:f.assignment.released_at})!.text).toContain('assignment dates are unavailable')
  })

  it('labels the assignment-created start and clips older reports to the effective window', () => {
    const f = fixture()
    const assignment = {released_at:null, due_at:f.assignment.due_at, created_at:'2026-10-08T04:00:00Z'}
    const result = assignmentSummary(f.bundle, f.request, assignment)!
    expect(result.text).toMatch(/^Oct 8–9.* \. Start \(created\)$/m)
    expect(result.text).toContain('• 9 commits across 4 days')
    expect(result.legacyText).toContain('Oct 8 · start (created)')
    expect(result.legacyText).not.toContain('after release')
    expect(assignmentSummary(f.bundle,f.request,{...assignment,created_at:'2026-10-04T04:00:00Z'})?.text).toContain('does not cover the assignment')
  })
  it('marks incomplete evidence and early snapshots as provisional without inventing a share for undated commits', () => {
    const f = fixture(); const facts = f.bundle.contributors[0].analysis.facts
    facts.coverage.history = 'partial'; facts.activity.undatedCommitCount = 1; facts.commits[0].authoredAt = null
    f.bundle.context.snapshot.capturedAt = f.assignment.released_at
    f.bundle.context.baseline.status = 'not_supplied'
    f.request.baselineReviewed = false
    const text = assignmentSummary(f.bundle, f.request, f.assignment)!.text
    expect(text).toContain('Provisional'); expect(text).toContain('undated')
    expect(text).toContain('Activity through Oct 5'); expect(text).toContain('starter baseline')
    expect(text).not.toContain('final quarter')
    expect(text).not.toContain('Record a small working checkpoint earlier')
  })
  it('clamps the final window and uses half-open instants through DST', () => {
    const f = fixture(); const facts = f.bundle.contributors[0].analysis.facts
    f.assignment = {released_at:'2026-11-01T05:30:00Z',due_at:'2026-11-01T07:30:00Z'}
    f.bundle.context.period = {startAt:f.assignment.released_at,endAt:f.assignment.due_at,timezone:'America/Toronto'}
    f.request.period = f.bundle.context.period
    f.bundle.context.snapshot.capturedAt = '2026-11-01T08:00:00Z'
    facts.commits = [ {...facts.commits[0],authoredAt:f.assignment.released_at}, {...facts.commits[1],authoredAt:f.assignment.due_at} ]
    const text = assignmentSummary(f.bundle, f.request, f.assignment)!.text
    expect(text).toContain('1 commit across 1 day')
    expect(text).toContain('• First checkpoint at the start')
    expect(text).toContain('0 of 1 commits (0%) in the final quarter')
    expect(text).not.toContain('Record a small working checkpoint earlier')
  })
  it('uses a six-hour jam’s last 90 elapsed minutes even across midnight', () => {
    const f = fixture()
    f.assignment = {released_at:'2026-10-16T23:00:00Z',due_at:'2026-10-17T05:00:00Z'}
    f.request.period = f.bundle.context.period = {
      startAt:f.assignment.released_at,endAt:f.assignment.due_at,timezone:'America/Toronto',
    }
    const facts = f.bundle.contributors[0].analysis.facts
    facts.commits = [
      '2026-10-16T23:15:00Z', '2026-10-17T03:30:00Z', '2026-10-17T04:00:00Z',
      '2026-10-17T04:59:59Z', '2026-10-17T05:00:00Z',
    ].map((authoredAt,index) => ({...facts.commits[index],authoredAt}))
    expect(assignmentSummary(f.bundle,f.request,f.assignment)?.text).toContain('3 of 4 commits (75%) in the final quarter')
    expect(assignmentSummary(f.bundle,f.request,f.assignment)?.text).toContain('Record a small working checkpoint earlier')
    f.bundle.context.snapshot.capturedAt = '2026-10-17T04:30:00Z'
    const inProgress = assignmentSummary(f.bundle,f.request,f.assignment)?.text
    expect(inProgress).not.toContain('final quarter')
    expect(inProgress).not.toContain('Record a small working checkpoint earlier')
  })
  it('filters to the assignment and counts the final-quarter start but not the deadline', () => {
    const f = fixture(); const facts = f.bundle.contributors[0].analysis.facts
    f.assignment = {released_at:'2026-10-10T04:00:00Z',due_at:'2026-10-15T04:00:00Z'}
    const at = (index:number, authoredAt:string) => ({...facts.commits[index],authoredAt})
    facts.commits = [at(0,'2026-10-09T04:00:00Z'),at(1,'2026-10-10T04:00:00Z'),at(2,'2026-10-13T22:00:00Z'),at(3,'2026-10-15T04:00:00Z')]
    const result = assignmentSummary(f.bundle, f.request, f.assignment)!
    expect(result.text).toContain('2 commits across 2 days'); expect(result.text).toContain('1 of 2 commits (50%)')
    expect(result.timeline).toEqual([{date:'2026-10-10',commitCount:1},{date:'2026-10-13',commitCount:1}])
    expect(result.timelineComplete).toBe(true)
    f.bundle.context.snapshot.capturedAt = f.assignment.released_at
    expect(assignmentSummary(f.bundle, f.request, f.assignment)!.timelineComplete).toBe(false)
  })
  it('distinguishes empty and unavailable history and rejects mismatched report settings', () => {
    const f = fixture(); const facts = f.bundle.contributors[0].analysis.facts
    facts.commits = []
    const empty = assignmentSummary(f.bundle, f.request, f.assignment)!.text
    expect(empty).toContain('0 commits across 0 days')
    expect(empty).not.toContain('First checkpoint')
    facts.metrics.commits.status = 'unavailable'
    expect(assignmentSummary(f.bundle, f.request, f.assignment)!.text).toContain('commit history is unavailable')
    f.request.exclusions.commitShas = ['a'.repeat(40)]
    expect(assignmentSummary(f.bundle, f.request, f.assignment)!.text).toContain('report settings do not match')
  })
  it('leaves empty bars blank and shows only the real date for the final shorter interval', () => {
    const f = fixture()
    f.assignment.due_at = '2026-10-16T04:00:00Z'
    const text = assignmentSummary(f.bundle, f.request, f.assignment)!.text
    expect(text).toMatch(/^Oct 9–10\s+0$/m)
    expect(text).toMatch(/^Oct 15\s+██\s+2  \. Due Oct 16$/m)
    expect(text).not.toContain('partial bin')
  })
  it('distinguishes completed, unknown and future bins and excludes future-dated commits', () => {
    const f = fixture()
    f.bundle.context.snapshot.capturedAt = '2026-10-11T14:00:00Z'
    const summary = assignmentSummary(f.bundle, f.request, f.assignment)!
    expect(summary.timeline?.map(point => point.date)).toEqual(['2026-10-05','2026-10-06','2026-10-08'])
    expect(summary.text).toContain('Activity through Oct 11')
    expect(summary.text).toMatch(/^Oct 11–12\s+\?$/m)
    expect(summary.text).toMatch(/^Oct 13–14\s+Upcoming$/m)
    expect(summary.text).toContain('author dates after the snapshot')
  })
})
