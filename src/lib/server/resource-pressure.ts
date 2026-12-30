import { z } from 'zod'

const day = 86_400_000
const timestamp = z.iso.datetime({ offset: true }).transform(value => Date.parse(value)).pipe(z.number().finite())
const measurement = z.strictObject({
  observedAt: timestamp,
  usedBytes: z.int().nonnegative(),
  limitBytes: z.int().positive(),
  previous: z.strictObject({ observedAt: timestamp, usedBytes: z.int().nonnegative() }).optional(),
  cycle: z.strictObject({ start: timestamp, end: timestamp }).optional(),
})

// Decisions use integer cross-products. Display rounding must never move a threshold.
function projection(used: number, limit: number, change: number, elapsed: number, remaining: number) {
  const projected = BigInt(used) * BigInt(elapsed) + BigInt(change) * BigInt(remaining)
  const budget = BigInt(limit) * BigInt(elapsed)
  return { reachesLimit: projected >= budget, percent: round(100 * Number(projected) / Number(budget)) }
}

const round = (value: number) => Math.round(value * 10) / 10

/** Advisory only. A stock (stored bytes) has no cycle or rate projection. */
export function reportPressure(input: unknown, now: number) {
  if (input == null) return { status: 'unknown' } as const
  const parsed = measurement.safeParse(input)
  if (!parsed.success || !Number.isFinite(now)) return { status: 'invalid' } as const
  const { observedAt, usedBytes, limitBytes, cycle, previous } = parsed.data
  if (observedAt > now || (cycle && (observedAt < cycle.start || observedAt >= cycle.end))) {
    return { status: 'invalid' } as const
  }
  if (previous && (!cycle || previous.observedAt < cycle.start ||
      previous.observedAt >= observedAt || previous.usedBytes > usedBytes)) {
    return { status: 'invalid' } as const
  }
  if (now - observedAt >= day || (cycle && now >= cycle.end)) return { status: 'stale' } as const

  const average = cycle && observedAt - cycle.start >= day
    ? projection(usedBytes, limitBytes, usedBytes, observedAt - cycle.start, cycle.end - observedAt)
    : undefined
  const delta = previous && {
    elapsedMs: observedAt - previous.observedAt,
    changeBytes: usedBytes - previous.usedBytes,
  }
  const recent = cycle && delta && delta.elapsedMs >= day
    ? projection(usedBytes, limitBytes, delta.changeBytes, delta.elapsedMs, cycle.end - observedAt)
    : undefined

  const atLeast = (level: number) => BigInt(usedBytes) * BigInt(100) >= BigInt(level) * BigInt(limitBytes)
  let status = 'normal'
  if (atLeast(95)) status = 'critical'
  else if (atLeast(90)) status = 'high'
  else if (atLeast(80) || average?.reachesLimit || recent?.reachesLimit) status = 'review'
  else if (atLeast(50)) status = 'watch'
  return {
    status,
    percent: round(100 * usedBytes / limitBytes),
    ...(average && { projectedPercent: average.percent }),
    ...(delta && { recent: { ...delta, ...(recent && { projectedPercent: recent.percent }) } }),
  }
}
