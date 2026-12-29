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
