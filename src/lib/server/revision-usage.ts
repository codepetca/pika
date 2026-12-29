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

const snapshot = z.strictObject({
  observedAt: z.iso.datetime({ offset: true }).transform(value => Date.parse(value)).pipe(z.number().finite()),
  historyRows: count,
  report: z.union([report, z.strictObject({})]),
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

/** Trusted operator input only. Recorded assignments describe neither current access nor billing. */
export function revisionUsage(input: unknown, budgets: unknown, now: number) {
  const { observedAt, historyRows, report: data } = snapshot.parse(input)
  const thresholds = limits.parse(budgets)
  if (!Number.isFinite(now) || observedAt > now
      || ('project' in data ? data.project.all.rows !== historyRows : historyRows !== 0)) {
    throw new Error('Invalid revision snapshot')
  }
  const base = { observedAt: new Date(observedAt).toISOString(), thresholds }
  if (now - observedAt >= 86_400_000) return { ...base, status: 'stale', review: true } as const
  if (!('project' in data)) return { ...base, status: 'empty', review: false } as const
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
  return {
    ...base, status: 'current', project, owners, rooms, gaps,
    total: { ...total, testBytes: total.bytes - total.assignmentBytes },
    review: gaps.length > 0 || project !== 'below' || owners.alerts.length > 0 || rooms.alerts.length > 0,
  } as const
}
