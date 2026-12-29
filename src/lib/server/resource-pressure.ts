import { z } from 'zod'

const day = 86_400_000
const timestamp = z.iso.datetime({ offset: true }).transform(value => Date.parse(value)).pipe(z.number().finite())
const measurement = z.strictObject({
  observedAt: timestamp,
  usedBytes: z.int().nonnegative(),
  limitBytes: z.int().positive(),
  cycle: z.strictObject({ start: timestamp, end: timestamp }).optional(),
})

const round = (value: number) => Math.round(value * 10) / 10

/** Advisory only. A stock (stored bytes) has no cycle or rate projection. */
export function reportPressure(input: unknown, now: number) {
  if (input == null) return { status: 'unknown' } as const
  const parsed = measurement.safeParse(input)
  if (!parsed.success || !Number.isFinite(now)) return { status: 'invalid' } as const
  const { observedAt, usedBytes, limitBytes, cycle } = parsed.data
  if (observedAt > now || (cycle && (observedAt < cycle.start || observedAt >= cycle.end))) {
    return { status: 'invalid' } as const
  }
  if (now - observedAt > day || (cycle && now >= cycle.end)) return { status: 'stale' } as const

  const percent = 100 * usedBytes / limitBytes
  const projected = cycle && observedAt - cycle.start >= day
    ? percent * (cycle.end - cycle.start) / (observedAt - cycle.start)
    : undefined
  let status = 'normal'
  if (percent >= 95) status = 'critical'
  else if (percent >= 90) status = 'high'
  else if (percent >= 80 || (projected !== undefined && projected >= 100)) status = 'review'
  else if (percent >= 50) status = 'watch'
  return { status, percent: round(percent), ...(projected === undefined ? {} : { projectedPercent: round(projected) }) }
}
