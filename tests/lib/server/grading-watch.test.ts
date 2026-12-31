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
    expect(gradingWatch({ ...sample, queues: { tests: { ...batch, outsideMeter: 35, touchedOutsideMeter: 35 }, assignments: empty } }, undefined, now))
      .toMatchObject({ gaps: ['tests.outsideMeter'], signals: [], review: true })
  })
  it('reviews older unmetered work even with no new items, without double counting overlapping windows', () => {
    const older = { ...batch, created: 0, touchedOutsideMeter: 1 }
    expect(assess(older)).toMatchObject({ review: true, gaps: ['assignments.outsideMeter'], signals: [] })
    expect(assess({ ...batch, outsideMeter: 1, touchedOutsideMeter: 1 }))
      .toMatchObject({ gaps: ['assignments.outsideMeter'] })
    expect(gradingWatch({ ...sample, queues: { assignments: empty, tests: { ...older, touchedOutsideMeter: 35 } } }, undefined, now))
      .toMatchObject({ gaps: ['tests.outsideMeter'], review: true })
    expect(() => assess({ ...older, touchedOutsideMeter: 36 })).toThrow()
  })
  it('distinguishes classroom reach and cumulative owner pressure from the same peak', () => {
    const assignments = { ...repeated, attempts: 10, repeatedTargets: 2, repeatedClassrooms: 1 }
    const peak = { ...ledger, limitedOwners: 8, peakBasisPoints: 9500 }
    for (const ownersAtOrAbove of [{ review: 1, high: 1, critical: 1 }, { review: 8, high: 5, critical: 3 }]) {
      expect(gradingWatch({ ...sample, queues: { assignments, tests: empty },
        ledger: { ...peak, ownersAtOrAbove } }, undefined, now)).toMatchObject({
        pressure: 'critical', signals: ['assignments.repeatWork', 'ledger.quotaPressure'],
        queues: { assignments: { repeatedTargets: 2, repeatedClassrooms: 1 } },
        ledger: { ownersAtOrAbove },
      })
    }
  })
  it('does not infer reach from older reports and suppresses it when stale', () => {
    const old = assess(repeated)
    expect(old).not.toHaveProperty('queues.assignments.repeatedClassrooms')
    expect(old).not.toHaveProperty('ledger.ownersAtOrAbove')
    expect(gradingWatch({ ...sample, observedAt: ago(15),
      ledger: { ...ledger, ownersAtOrAbove: { review: 0, high: 0, critical: 0 } } }, undefined, now))
      .toEqual({ observedAt: ago(15), status: 'stale', review: true })
  })
  it('distinguishes a single owner across both queues from unrelated classrooms', () => {
    const twoRooms = { ...repeated, attempts: 10, repeatedTargets: 2, repeatedClassrooms: 2 }
    const queues = { assignments: twoRooms, tests: { ...twoRooms, outsideMeter: 2, touchedOutsideMeter: 2 } }
    for (const [classrooms, owners, peakClassroomsPerOwner] of [[2, 1, 2], [3, 2, 2], [4, 4, 1]]) {
      const repeatReach = { classrooms, owners, peakClassroomsPerOwner }
      expect(gradingWatch({ ...sample, queues, repeatReach }, { ...sample, observedAt: ago(2) }, now)).toMatchObject({
        repeatReach, signals: ['assignments.repeatWork', 'tests.repeatWork'], pressure: 'normal',
      })
    }
    expect(gradingWatch({ ...sample, queues }, undefined, now)).not.toHaveProperty('repeatReach')
  })
  it('reports no repeated owners only from a measured zero and suppresses stale reach', () => {
    const queues = { assignments: { ...batch, repeatedClassrooms: 0 }, tests: { ...empty, repeatedClassrooms: 0 } }
    const repeatReach = { classrooms: 0, owners: 0, peakClassroomsPerOwner: 0 }
    const measured = { ...sample, queues, repeatReach }
    expect(gradingWatch(measured, undefined, now)).toMatchObject({ repeatReach, review: false })
    expect(gradingWatch({ ...measured, observedAt: ago(15) }, undefined, now)).not.toHaveProperty('repeatReach')
    expect(() => gradingWatch({ ...sample, repeatReach }, undefined, now)).toThrow()
  })
  it('rejects impossible classroom unions, owner counts and concentrations', () => {
    const group = { ...repeated, touchedItems: 4, attempts: 20, repeatedTargets: 4, repeatedClassrooms: 4 }
    const queues = { assignments: group, tests: { ...group, outsideMeter: 2, touchedOutsideMeter: 4 } }
    for (const [classrooms, owners, peakClassroomsPerOwner] of [
      [3, 1, 3], [9, 1, 9], [4, 0, 0], [4, 5, 1], [4, 2, 4], [5, 2, 2], [5, 2, 0],
    ]) {
      const repeatReach = { classrooms, owners, peakClassroomsPerOwner }
      expect(() => gradingWatch({ ...sample, queues, repeatReach }, undefined, now)).toThrow()
    }
  })
  it('rejects inconsistent counts before they can hide a coverage gap or a repeated target', () => {
    for (const invalid of [
      { ...batch, repeatedClassrooms: 1 },
      { ...repeated, repeatedClassrooms: 0 },
      { ...repeated, repeatedClassrooms: 2 },
      { ...empty, touchedItems: 1, attempts: 5, peakAttemptsPerTarget: 4 },
      { ...repeated, attempts: 11, peakAttemptsPerTarget: 7, repeatedTargets: 2 },
      { ...repeated, attempts: 10, peakAttemptsPerTarget: 5 },
    ]) expect(() => assess(invalid)).toThrow()
    for (const tests of [batch, { ...batch, outsideMeter: 35 }]) {
      expect(() => gradingWatch({ ...sample, queues: { assignments: empty, tests } }, undefined, now)).toThrow()
    }
  })
  it('checks cumulative counts against the number of limited owners and the exact peak', () => {
    const check = (peakBasisPoints: number | null, review: number, high: number, critical: number) =>
      gradingWatch({ ...sample, ledger: { ...ledger, limitedOwners: peakBasisPoints === null ? 0 : 4,
        peakBasisPoints, ownersAtOrAbove: { review, high, critical } } }, undefined, now)
    expect(check(null, 0, 0, 0)).toMatchObject({ pressure: 'unknown' })
    expect(check(7999, 0, 0, 0)).toMatchObject({ review: false })
    expect(check(8000, 4, 0, 0)).toMatchObject({ pressure: 'review' })
    expect(check(9000, 3, 1, 0)).toMatchObject({ pressure: 'high' })
    expect(() => check(null, 1, 0, 0)).toThrow()
    expect(() => check(7999, 1, 0, 0)).toThrow()
    expect(() => check(8000, 0, 0, 0)).toThrow()
    expect(() => check(8999, 2, 1, 0)).toThrow()
    expect(() => check(9500, 4, 2, 3)).toThrow()
    expect(() => check(9500, 1, 2, 1)).toThrow()
    expect(() => check(9500, 5, 1, 1)).toThrow()
    expect(() => check(9500, 4, 2, 0)).toThrow()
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
      JSON.stringify({ ...live, repeatReach: { teacher_id: 'private-marker' } }), 'private-marker'.repeat(2000), JSON.stringify(live) + '\nprivate-marker\n{}']) {
      const result = run(input)
      expect(result.status).toBe(2)
      expect(result.stdout).toBe('')
      expect(result.stderr).not.toContain('private-marker')
    }
  })
})
