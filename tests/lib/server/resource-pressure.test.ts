import { describe, expect, it } from 'vitest'
import { reportPressure } from '@/lib/server/resource-pressure'

const now = Date.parse('2026-11-15T12:00:00Z')
const observation = { observedAt: '2026-11-15T12:00:00Z', usedBytes: 70, limitBytes: 100 }
const cycle = { start: '2026-11-01T00:00:00Z', end: '2026-12-01T00:00:00Z' }

describe('resource pressure', () => {
  it('separates missing, zero, stale and invalid evidence', () => {
    expect(reportPressure(null, now)).toEqual({ status: 'unknown' })
    expect(reportPressure({ ...observation, usedBytes: 0 }, now).status).toBe('normal')
    expect(reportPressure(observation, now + 86400001)).toEqual({ status: 'stale' })
    for (const change of [{ usedBytes: -1 }, { limitBytes: 0 }, { email: 'private' },
      { observedAt: 'yesterday' }, { usedBytes: 1.1 }, { observedAt: '2026-11-16T00:00:00Z' }]) {
      expect(reportPressure({ ...observation, ...change }, now)).toEqual({ status: 'invalid' })
    }
  })
  it.each([[49, 'normal'], [50, 'watch'], [70, 'watch'], [80, 'review'],
    [90, 'high'], [95, 'critical'], [120, 'critical']])('reports %i%% without taking action', (usedBytes, status) => {
    expect(reportPressure({ ...observation, usedBytes }, now)).toEqual({ status, percent: usedBytes })
  })
  it('forecasts cycle use at measurement time, never extrapolating stored bytes', () => {
    expect(reportPressure({ ...observation, cycle }, now + 3600000)).toEqual({
      status: 'review', percent: 70, projectedPercent: 144.8,
    })
    expect(reportPressure(observation, now)).not.toHaveProperty('projectedPercent')
  })
  it('avoids projecting the first day, expired or contradictory periods', () => {
    const sample = { ...observation, cycle }
    expect(reportPressure({ ...sample, cycle: { ...cycle, start: '2026-11-15T00:00:00Z' } }, now))
      .not.toHaveProperty('projectedPercent')
    expect(reportPressure({ ...sample, cycle: { ...cycle, start: cycle.end } }, now).status).toBe('invalid')
    expect(reportPressure({ ...sample, cycle: { ...cycle, end: '2026-11-16T00:00:00Z' } }, now + 43200000))
      .toEqual({ status: 'stale' })
  })
})

describe('recent transfer pace', () => {
  const day = 86_400_000
  const iso = (days: number) => new Date(now + days * day).toISOString()
  const sample = {
    observedAt: iso(0), usedBytes: 40, limitBytes: 100,
    cycle: { start: iso(-20), end: iso(10) },
    previous: { observedAt: iso(-1), usedBytes: 32 },
  }
  it('catches a recent rise after a quiet start and reports both rates independently', () => {
    expect(reportPressure(sample, now)).toEqual({
      status: 'review', percent: 40, projectedPercent: 60,
      recent: { elapsedMs: day, changeBytes: 8, projectedPercent: 120 },
    })
    expect(reportPressure({ ...sample, previous: { ...sample.previous, usedBytes: 34 } }, now))
      .toMatchObject({ status: 'review', recent: { projectedPercent: 100 } })
    expect(reportPressure({ ...sample, previous: { ...sample.previous, usedBytes: 35 } }, now))
      .toMatchObject({ status: 'normal', recent: { projectedPercent: 90 } })
  })
  it('keeps full-cycle and current warnings even when recent use is flat', () => {
    for (const [usedBytes, status] of [[70, 'review'], [90, 'high'], [95, 'critical']] as const) {
      expect(reportPressure({ ...sample, usedBytes, previous: { ...sample.previous, usedBytes } }, now))
        .toMatchObject({ status, recent: { changeBytes: 0, projectedPercent: usedBytes } })
    }
  })
  it('measures short bursts without projecting, suppresses stale evidence and allows a cycle-start reading', () => {
    const early = reportPressure({ ...sample, previous: { observedAt: iso(-0.5), usedBytes: 0 } }, now)
    expect(early).toEqual({
      status: 'normal', percent: 40, projectedPercent: 60, recent: { elapsedMs: day / 2, changeBytes: 40 },
    })
    expect(reportPressure({ ...sample, previous: { observedAt: iso(-20), usedBytes: 0 } }, now))
      .toMatchObject({ status: 'normal', recent: { projectedPercent: 60 } })
    expect(reportPressure(sample, now + day)).toEqual({ status: 'stale' })
    expect(reportPressure(sample, now + day * 11)).toEqual({ status: 'stale' })
  })
  it('rejects cross-cycle, reversed, decreasing, private and stock comparisons', () => {
    for (const previous of [
      { observedAt: iso(-21), usedBytes: 31 }, { observedAt: iso(0), usedBytes: 31 },
      { observedAt: iso(0.1), usedBytes: 31 }, { observedAt: iso(-1), usedBytes: 41 },
      { ...sample.previous, private: 'sensitive' },
    ]) expect(reportPressure({ ...sample, previous }, now)).toEqual({ status: 'invalid' })
    expect(reportPressure({ ...sample, cycle: undefined }, now)).toEqual({ status: 'invalid' })
  })
  it('checks the exact reset boundary before rounding very large usage', () => {
    const scale = 80_000_000_000_000
    const exact = {
      ...sample, limitBytes: 100 * scale, usedBytes: 40 * scale,
      previous: { observedAt: iso(-1), usedBytes: 34 * scale },
    }
    expect(reportPressure(exact, now)).toMatchObject({ status: 'review' })
    expect(reportPressure({ ...exact, limitBytes: exact.limitBytes + 1 }, now)).toMatchObject({ status: 'normal' })
  })
})
