import { describe, expect, it } from 'vitest'
import { spawnSync } from 'node:child_process'
import { gradingWatch } from '@/lib/server/grading-watch'

const now = Date.parse('2026-11-19T16:00:00Z')
const ago = (minutes: number) => new Date(now - minutes * 60_000).toISOString()
const empty = { created: 0, comparison: 0, outsideMeter: 0, touchedOutsideMeter: 0, touchedItems: 0,
  attempts: 0, peakAttemptsPerTarget: 0, repeatedTargets: 0 }
const batch = { ...empty, created: 35, touchedItems: 35, attempts: 35, peakAttemptsPerTarget: 1 }
const repeated = { ...empty, created: 2, touchedItems: 2, attempts: 5, peakAttemptsPerTarget: 5, repeatedTargets: 1 }
const ledger = { limitedOwners: 1, uncappedOwners: 0, zeroLimitWithUsage: 0, expiredHolds: 0, holdsWithoutEntitlement: 0, peakBasisPoints: 100 }
const sample = { observedAt: ago(1), queues: { assignments: batch, tests: empty }, ledger }
const assess = (assignments: typeof batch) => gradingWatch({ ...sample, queues: { assignments, tests: empty } }, undefined, now)

describe('operator grading watch', () => {
  it('separates a full class from repeated attempts at one target', () => {
    expect(assess(batch)).toMatchObject({ signals: [], review: false })
    expect(assess(repeated)).toMatchObject({ signals: ['assignments.repeatWork'], review: true })
  })
  it('keeps an unmetered queue visible even when there is no repeat warning', () => {
    expect(gradingWatch({ ...sample, queues: { tests: { ...batch, outsideMeter: 35 }, assignments: empty } }, undefined, now))
      .toMatchObject({ gaps: ['tests.outsideMeter'], signals: [], review: true })
  })
  it('reviews older unmetered work even with no new items, without double counting overlapping windows', () => {
    const older = { ...batch, created: 0, touchedOutsideMeter: 1 }
    expect(assess(older)).toMatchObject({ review: true, gaps: ['assignments.outsideMeter'], signals: [] })
    expect(assess({ ...batch, outsideMeter: 1, touchedOutsideMeter: 1 }))
      .toMatchObject({ gaps: ['assignments.outsideMeter'] })
    expect(gradingWatch({ ...sample, queues: { assignments: empty, tests: older } }, undefined, now))
      .toMatchObject({ gaps: ['tests.outsideMeter'], review: true })
    expect(() => assess({ ...older, touchedOutsideMeter: 36 })).toThrow()
  })
  it('reports an unmatched live hold even if the measured owners have headroom', () => {
    const unmatched = { ...sample, ledger: { ...ledger, holdsWithoutEntitlement: 2 } }
    expect(gradingWatch(unmatched, undefined, now)).toMatchObject({
      pressure: 'normal', review: true, gaps: ['ledger.holdsWithoutEntitlement'], signals: [],
    })
    expect(() => gradingWatch({ ...sample, ledger: { ...ledger, holdsWithoutEntitlement: -1 } }, undefined, now)).toThrow()
  })
  it('keeps older snapshots reviewable without mistaking missing counters for zero', () => {
    const legacy = { ...sample, queues: { assignments: { ...batch, touchedOutsideMeter: undefined }, tests: empty },
      ledger: { ...ledger, holdsWithoutEntitlement: undefined } }
    for (const partial of [legacy, { ...sample, ledger: legacy.ledger }, { ...sample, queues: legacy.queues }]) {
      expect(gradingWatch(partial, undefined, now)).toMatchObject({ review: true, gaps: ['coverage.incomplete'] })
    }
    expect(gradingWatch({ ...legacy, observedAt: ago(15) }, undefined, now)).toEqual({
      observedAt: ago(15), status: 'stale', review: true,
    })
  })
  it('qualifies a volume comparison independently of repeat warnings', () => {
    expect(assess({ ...empty, created: 105, comparison: 35 })).toMatchObject({ signals: ['assignments.volumeChange'] })
    for (const [created, comparison] of [[104, 35], [400, 0], [400, 9], [99, 10]]) {
      expect(assess({ ...empty, created, comparison })).toMatchObject({ signals: [] })
    }
  })
  it.each([
    [0, 'normal', false], [5000, 'watch', false], [7999, 'watch', false], [8000, 'review', true],
    [9000, 'high', true], [9500, 'critical', true], [10500, 'critical', true],
  ])('uses unrounded quota thresholds at %i basis points', (peakBasisPoints, pressure, review) => {
    expect(gradingWatch({ ...sample, ledger: { ...ledger, peakBasisPoints } }, undefined, now))
      .toMatchObject({ pressure, review })
  })
  it('distinguishes expired reservations, zero quotas and missing limits', () => {
    expect(gradingWatch({ ...sample, ledger: { limitedOwners: 0, peakBasisPoints: null,
      uncappedOwners: 1, zeroLimitWithUsage: 2, expiredHolds: 3, holdsWithoutEntitlement: 0 } }, undefined, now))
      .toMatchObject({ signals: ['ledger.zeroLimitWithUsage', 'ledger.expiredHolds'],
        gaps: ['ledger.noPositiveLimits', 'ledger.uncappedOwners'], review: true, pressure: 'unknown' })
  })
  it('compares snapshots without claiming an incident is resolved', () => {
    const prior = { ...sample, observedAt: ago(10), ledger: { ...ledger, peakBasisPoints: 9100 } }
    expect(gradingWatch({ ...sample, queues: { assignments: repeated, tests: empty } }, prior, now))
      .toMatchObject({ changes: { newSignals: ['assignments.repeatWork'], noLongerObserved: ['ledger.quotaPressure'], previousPressure: 'high' } })
    expect(gradingWatch(sample, prior, now)).toMatchObject({ review: false, changes: { noLongerObserved: ['ledger.quotaPressure'] } })
    expect(gradingWatch(sample, { ...prior, observedAt: ago(62) }, now)).toMatchObject({ changes: null })
  })
  it('never reports stale evidence as clear or compares clock regressions', () => {
    expect(gradingWatch({ ...sample, observedAt: ago(15) }, undefined, now))
      .toEqual({ observedAt: ago(15), status: 'stale', review: true })
    expect(() => gradingWatch(sample, sample, now)).toThrow()
    expect(() => gradingWatch({ ...sample, observedAt: ago(-1) }, undefined, now)).toThrow()
  })
  it('rejects malformed, partial and inconsistent evidence', () => {
    for (const invalid of [{}, { ...sample, observedAt: 'private' }, { ...sample, ledger: { ...ledger, peakBasisPoints: null } },
      { ...sample, queues: { assignments: empty } }, { ...sample, queues: { assignments: batch, tests: { ...empty, attempts: -1 } } }]) {
      expect(() => gradingWatch(invalid, undefined, now)).toThrow()
    }
    expect(() => assess({ ...batch, outsideMeter: 36 })).toThrow()
    expect(() => assess({ ...repeated, repeatedTargets: 0 })).toThrow()
  })
})

describe('grading watch CLI', () => {
  const live = { ...sample, observedAt: new Date(Date.now() - 60_000).toISOString() }
  const run = (input: string) => spawnSync(process.execPath, ['--import', 'tsx', 'scripts/grading-watch.ts'], {
    input, encoding: 'utf8', timeout: 10_000,
  })
  it('uses exit 0 and 1 for current and reviewable reports', () => {
    expect(run(JSON.stringify(live)).status).toBe(0)
    const high = { ...live, observedAt: new Date().toISOString(), ledger: { ...ledger, peakBasisPoints: 9200 } }
    const result = run([live, high].map(x => JSON.stringify(x)).join('\n'))
    expect(result.status).toBe(1)
    expect(JSON.parse(result.stdout)).toMatchObject({ pressure: 'high', changes: { newSignals: ['ledger.quotaPressure'] } })
  })
  it('exits for review on incomplete or uncovered snapshots, even at low pressure', () => {
    for (const holdsWithoutEntitlement of [undefined, 1]) {
      const result = run(JSON.stringify({ ...live, ledger: { ...ledger, holdsWithoutEntitlement } }))
      expect(result.status).toBe(1)
      expect(JSON.parse(result.stdout)).toMatchObject({ pressure: 'normal', review: true })
    }
  })
  it('never echoes unexpected input or metadata in errors', () => {
    for (const input of ['private-marker', JSON.stringify({ ...live, ledger: { ...ledger, email: 'private-marker' } }),
      'private-marker'.repeat(2000), JSON.stringify(live) + '\nprivate-marker\n{}']) {
      const result = run(input)
      expect(result.status).toBe(2)
      expect(result.stdout).toBe('')
      expect(result.stderr).not.toContain('private-marker')
    }
  })
})
