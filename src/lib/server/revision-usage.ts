import { z } from 'zod'

const count = z.int().nonnegative()
const fields = z.strictObject({
  rows: count.positive(),
  bytes: count,
  assignmentBytes: count,
  snapshotBytes: count,
  submissionBytes: count,
  recentBytes: count,
  priorBytes: count,
  missingRows: count,
  invalidTimes: count,
})
type Metrics = z.infer<typeof fields>
const keys = Object.keys(fields.shape) as (keyof Metrics)[]
const metrics = fields.refine(m => m.missingRows <= m.rows && m.invalidTimes <= m.rows
  && m.assignmentBytes <= m.bytes && m.snapshotBytes <= m.bytes && m.submissionBytes <= m.bytes
  && m.recentBytes + m.priorBytes <= m.bytes && (m.bytes === 0) === (m.missingRows === m.rows))

const ranks = ['rank1', 'rank2', 'rank3', 'rank4', 'rank5', 'rank6', 'rank7', 'rank8', 'rank9', 'rank10'] as const
const ranked = z.partialRecord(z.enum([...ranks, 'others', 'unattributed']), metrics)
  .refine(group => {
    let previous = Infinity
    for (const rank of ranks) {
      const current = group[rank]?.bytes ?? -1
      if (current > previous) return false
      previous = current
    }
    return !group.others || previous >= 0
  })
const plans = z.enum([
  'unattributed', 'unassigned', 'unknown',
  'legacy_free', 'legacy_basic', 'legacy_plus', 'legacy_pro',
  'trial_free', 'trial_basic', 'trial_plus', 'trial_pro',
  'billing_free', 'billing_basic', 'billing_plus', 'billing_pro',
])
const report = z.strictObject({
  project: z.strictObject({ all: metrics }),
  rooms: ranked,
  owners: ranked,
  plans: z.partialRecord(plans, metrics),
  states: z.partialRecord(z.enum(['archived', 'ended', 'undated', 'currentOrRecent', 'unattributed']), metrics),
}).refine(({ project, ...groups }) => Object.values(groups).every(group =>
  keys.every(key => Object.values(group).reduce((sum, m) => sum + m[key], 0) === project.all[key])))

const pastTerm = z.strictObject({
  keptAssignmentRows: count, keptAssignmentBytes: count, otherAssignmentBytes: count,
  testBytes: count, testSubmitBytes: count, reviewRows: count, recentReviewRows: count,
})

const snapshot = z.strictObject({
  observedAt: z.iso.datetime({ offset: true }).transform(value => Date.parse(value)).pipe(z.number().finite()),
  historyRows: count,
  pastTerm: pastTerm.optional(),
  report: z.union([report, z.strictObject({})]),
}).refine(({ report, pastTerm: p }) => {
  if (!p) return true // Older queries did not measure this subset.
  const states = 'states' in report ? report.states : {}
  // All ended rooms qualify, plus the subset of archives past the cutoff.
  const within = (value: number, metric: (m: Metrics) => number) => {
    const min = states.ended ? metric(states.ended) : 0
    const extra = states.archived ? metric(states.archived) : 0
    return Number.isSafeInteger(value) && value >= min && value - min <= extra
  }
  const assignments = p.keptAssignmentBytes + p.otherAssignmentBytes
  const submitted = p.keptAssignmentBytes + p.testSubmitBytes
  // A revision belongs to exactly one of these three categories.
  const nonempty = [p.otherAssignmentBytes, p.testSubmitBytes, p.testBytes - p.testSubmitBytes]
    .filter(bytes => bytes > 0).length
  return within(p.keptAssignmentRows + p.reviewRows, m => m.rows)
    && within(assignments, m => m.assignmentBytes)
    && within(p.testBytes, m => m.bytes - m.assignmentBytes)
    && within(submitted, m => m.submissionBytes)
    && within(assignments + p.testBytes - submitted, m => m.bytes - m.submissionBytes)
    && p.testSubmitBytes <= p.testBytes && p.recentReviewRows <= p.reviewRows
    && (p.keptAssignmentRows > 0 || p.keptAssignmentBytes === 0)
    && p.reviewRows >= nonempty
})
const limits = z.strictObject({ project: count.positive(), owner: count.positive(), room: count.positive() })

function pressure(bytes: number, limit: number) {
  // Compare before rounding. Only advisory thresholds, never a write decision.
  if (bytes >= limit) return 'reached'
  if (BigInt(bytes) * BigInt(5) >= BigInt(limit) * BigInt(4)) return 'watch'
  return 'below'
}

function leaders(group: z.infer<typeof ranked>, limit: number) {
  // The remainder combines many sponsors. It must never trigger a single-owner warning.
  const alerts = ranks.flatMap(rank => {
    const m = group[rank]
    if (!m) return []
    const status = pressure(m.bytes, limit)
    return status === 'below' ? [] : [{
      rank, status, bytes: m.bytes, assignmentBytes: m.assignmentBytes,
      testBytes: m.bytes - m.assignmentBytes, recentBytes: m.recentBytes, priorBytes: m.priorBytes,
    }]
  })
  return { alerts, additionalAlertsPossible: Boolean(group.others) && alerts.length === ranks.length }
}

const day = 86_400_000
const hour = 3_600_000

function readSnapshot(input: unknown) {
  const { observedAt, historyRows, report: data, pastTerm } = snapshot.parse(input)
  if (('project' in data ? data.project.all.rows : 0) !== historyRows) {
    throw new Error('Invalid revision snapshot')
  }
  return { observedAt, pastTerm, data: 'project' in data ? data : null }
}

// Compare only project totals. Rank 1 can be a different owner in every export.
function compare(current: ReturnType<typeof readSnapshot>, previous: ReturnType<typeof readSnapshot>, limit: number) {
  const elapsedMs = current.observedAt - previous.observedAt
  if (elapsedMs <= 0) throw new Error('Invalid observation order')
  const latest = current.data?.project.all
  const prior = previous.data?.project.all
  if (!latest || !prior || latest.missingRows || prior.missingRows || latest.invalidTimes || prior.invalidTimes) {
    return { status: 'incomplete' } as const
  }
  // Allow a Toronto daylight-saving transition in a one-to-four-week interval.
  if (elapsedMs < 7 * day - hour || elapsedMs > 28 * day + hour) return { status: 'window' } as const

  const changeBytes = latest.bytes - prior.bytes
  const assignmentChangeBytes = latest.assignmentBytes - prior.assignmentBytes
  const net = { elapsedMs, changeBytes, assignmentChangeBytes, testChangeBytes: changeBytes - assignmentChangeBytes }
  if (latest.bytes >= limit) return { ...net, status: 'reached', daysToBudget: 0 } as const
  if (changeBytes <= 0) return { ...net, status: 'flatOrFalling' } as const

  // Keep the threshold exact, even when bytes times milliseconds exceed safe integers.
  const remaining = BigInt(limit - latest.bytes) * BigInt(elapsedMs)
  const daily = BigInt(changeBytes) * BigInt(day)
  if (remaining > BigInt(30) * daily) return { ...net, status: 'beyond30Days' } as const
  return { ...net, status: 'within30Days', daysToBudget: Number((remaining + daily - BigInt(1)) / daily) } as const
}

/** Accept the original single JSON export or two single-line SQL results, older first. */
export function parseRevisionInput(text: string): { current: unknown, previous?: unknown } {
  if (text.length > 65_536) throw new Error('Input too large')
  const lines = text.trim().split(/\r?\n/)
  if (lines.length === 2 && lines.every(line => line.trim().startsWith('{') && line.trim().endsWith('}'))) {
    if (lines.some(line => line.length > 32_768)) throw new Error('Snapshot too large')
    return { previous: JSON.parse(lines[0]), current: JSON.parse(lines[1]) }
  }
  if (text.length > 32_768) throw new Error('Snapshot too large')
  return { current: JSON.parse(text) }
}

/** Trusted operator input only. Recorded assignments describe neither current access nor billing. */
export function revisionUsage(input: unknown, budgets: unknown, now: number, previous?: unknown) {
  const current = readSnapshot(input)
  const { observedAt, data } = current
  const thresholds = limits.parse(budgets)
  if (!Number.isFinite(now) || observedAt > now) throw new Error('Invalid observation time')
  const trend = previous === undefined ? undefined : compare(current, readSnapshot(previous), thresholds.project)
  const base = { observedAt: new Date(observedAt).toISOString(), thresholds }
  if (now - observedAt >= day) return { ...base, status: 'stale', review: true } as const
  const trendReview = trend?.status === 'within30Days' || trend?.status === 'incomplete' || trend?.status === 'window'
  if (!data) return { ...base, status: 'empty', ...(trend && { trend }), review: trendReview } as const
  const total = data.project.all
  const project = pressure(total.bytes, thresholds.project)
  const owners = leaders(data.owners, thresholds.owner)
  const rooms = leaders(data.rooms, thresholds.room)
  const gaps: string[] = []
  if (total.missingRows) gaps.push('missingPayload')
  if (total.invalidTimes) gaps.push('invalidTimes')
  if (data.owners.unattributed || data.rooms.unattributed || data.plans.unattributed || data.states.unattributed) {
    gaps.push('unattributed')
  }
  if (data.plans.unassigned || data.plans.unknown) gaps.push('missingPlan')
  const recentWork = Boolean(current.pastTerm?.recentReviewRows)
  return {
    ...base, status: 'current', project, owners, rooms, gaps, ...(trend && { trend }),
    ...(current.pastTerm && { pastTerm: current.pastTerm }),
    total: { ...total, testBytes: total.bytes - total.assignmentBytes },
    review: recentWork || trendReview || gaps.length > 0 || project !== 'below'
      || owners.alerts.length > 0 || rooms.alerts.length > 0,
  } as const
}
