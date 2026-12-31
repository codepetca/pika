import { z } from 'zod'

const count = z.int().nonnegative()
const queue = z.strictObject({
  created: count,
  comparison: count,
  outsideMeter: count,
  touchedOutsideMeter: count.optional(),
  touchedItems: count,
  attempts: count,
  peakAttemptsPerTarget: count,
  repeatedTargets: count,
  repeatedClassrooms: count.optional(),
}).refine(q => q.outsideMeter <= q.created
  && (q.touchedOutsideMeter === undefined || q.touchedOutsideMeter <= q.touchedItems)
  && q.peakAttemptsPerTarget <= q.attempts
  && (q.attempts === 0 || (q.touchedItems > 0 && q.peakAttemptsPerTarget > 0))
  && q.repeatedTargets <= q.touchedItems
  && (q.peakAttemptsPerTarget >= 5) === (q.repeatedTargets > 0)
  && (q.repeatedClassrooms === undefined || (q.repeatedClassrooms <= q.repeatedTargets
    && (q.repeatedClassrooms > 0) === (q.repeatedTargets > 0))))
  .refine(q => {
    // One target reached the peak. Each other repeated target has at least
    // five attempts. Each remaining item can contribute at most four.
    const peak = BigInt(q.peakAttemptsPerTarget)
    const repeated = BigInt(q.repeatedTargets)
    const others = BigInt(q.touchedItems) - repeated
    const min = peak + BigInt(Math.max(0, q.repeatedTargets - 1)) * BigInt(5)
    const max = peak * repeated + BigInt(Math.min(4, q.peakAttemptsPerTarget)) * others
    return BigInt(q.attempts) >= min && BigInt(q.attempts) <= max
  })

// A test item cannot be covered by the assignment worker contract.
const tests = queue.refine(q => q.outsideMeter === q.created
  && (q.touchedOutsideMeter === undefined || q.touchedOutsideMeter === q.touchedItems))

const snapshot = z.strictObject({
  observedAt: z.iso.datetime({ offset: true }).transform(s => Date.parse(s)).pipe(z.number().finite()),
  queues: z.strictObject({ assignments: queue, tests }),
  repeatReach: z.strictObject({
    classrooms: count,
    owners: count,
    peakClassroomsPerOwner: count,
  }).optional(),
  ledger: z.strictObject({
    limitedOwners: count,
    uncappedOwners: count,
    zeroLimitWithUsage: count,
    expiredHolds: count,
    holdsWithoutEntitlement: count.optional(),
    peakBasisPoints: count.nullable(),
    ownersAtOrAbove: z.strictObject({ review: count, high: count, critical: count }).optional(),
  }).refine(l => (l.limitedOwners === 0) === (l.peakBasisPoints === null))
    .refine(l => {
      if (!l.ownersAtOrAbove) return true
      const { review, high, critical } = l.ownersAtOrAbove
      const peak = l.peakBasisPoints ?? 0
      return review <= l.limitedOwners && high <= review && critical <= high
        && (review > 0) === (peak >= 8000)
        && (high > 0) === (peak >= 9000)
        && (critical > 0) === (peak >= 9500)
    }),
}).refine(({ queues, repeatReach }) => {
  if (!repeatReach) return true
  const a = queues.assignments.repeatedClassrooms
  const t = queues.tests.repeatedClassrooms
  if (a === undefined || t === undefined) return false
  const { classrooms, owners, peakClassroomsPerOwner: peak } = repeatReach
  // The same room can contribute to both queues. Each counted owner has
  // at least one room, and one owner has exactly the reported peak.
  if (classrooms < Math.max(a, t) || classrooms - a > t) return false
  if (classrooms === 0) return owners === 0 && peak === 0
  return owners > 0 && peak > 0 && peak <= classrooms - (owners - 1)
    && BigInt(peak) * BigInt(owners) >= BigInt(classrooms)
})

const minute = 60_000

function evaluate(input: z.infer<typeof snapshot>) {
  const { queues, ledger } = input
  const signals: string[] = []
  const gaps: string[] = []
  // Earlier exports cover new items but cannot rule out older retry work or
  // live reservations left behind by changes in entitlement.
  if (ledger.holdsWithoutEntitlement === undefined
      || queues.assignments.touchedOutsideMeter === undefined
      || queues.tests.touchedOutsideMeter === undefined) gaps.push('coverage.incomplete')
  for (const feature of ['assignments', 'tests'] as const) {
    const q = queues[feature]
    // A large first class with no meaningful baseline is not a spike.
    if (q.comparison >= 10 && q.created >= 100 && q.created >= 3 * q.comparison) {
      signals.push(feature + '.volumeChange')
    }
    if (q.repeatedTargets > 0) signals.push(feature + '.repeatWork')
    if (q.outsideMeter > 0 || q.touchedOutsideMeter) gaps.push(feature + '.outsideMeter')
  }

  const peak = ledger.peakBasisPoints
  const pressure = peak === null ? 'unknown'
    : peak >= 9500 ? 'critical'
    : peak >= 9000 ? 'high'
    : peak >= 8000 ? 'review'
    : peak >= 5000 ? 'watch' : 'normal'
  if (peak === null) gaps.push('ledger.noPositiveLimits')
  else if (peak >= 8000) signals.push('ledger.quotaPressure')
  if (ledger.zeroLimitWithUsage) signals.push('ledger.zeroLimitWithUsage')
  if (ledger.expiredHolds) signals.push('ledger.expiredHolds')
  if (ledger.uncappedOwners) gaps.push('ledger.uncappedOwners')
  if (ledger.holdsWithoutEntitlement) gaps.push('ledger.holdsWithoutEntitlement')
  return { signals, gaps, pressure }
}

/** Local operator review only. Neither queue counters nor reservations are provider bills. */
export function gradingWatch(current: unknown, previous: unknown, now: number) {
  const latest = snapshot.parse(current)
  const prior = previous === undefined ? undefined : snapshot.parse(previous)
  if (!Number.isFinite(now) || latest.observedAt > now || (prior && prior.observedAt >= latest.observedAt)) {
    throw new Error('Invalid snapshot ordering')
  }
  const observedAt = new Date(latest.observedAt).toISOString()
  if (now - latest.observedAt >= 15 * minute) {
    return { observedAt, status: 'stale', review: true } as const
  }
  const result = evaluate(latest)
  const before = prior && latest.observedAt - prior.observedAt <= 60 * minute ? evaluate(prior) : null
  const changes = before ? {
    newSignals: result.signals.filter(code => !before.signals.includes(code)),
    noLongerObserved: before.signals.filter(code => !result.signals.includes(code)),
    previousPressure: before.pressure,
  } : null

  return {
    observedAt, status: 'fresh',
    review: result.signals.length > 0 || result.gaps.length > 0,
    ...result, changes, queues: latest.queues, ledger: latest.ledger,
    ...(latest.repeatReach && { repeatReach: latest.repeatReach }),
  } as const
}
