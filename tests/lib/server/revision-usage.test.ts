import { spawnSync } from 'node:child_process'
import { describe, expect, it } from 'vitest'
import { parseRevisionInput, revisionUsage } from '@/lib/server/revision-usage'

const now = Date.parse('2026-12-29T16:00:00Z')
const observedAt = new Date(now).toISOString()
const budgets = { project: 1000, owner: 100, room: 70 }
const metric = (bytes: number, rows = 1) => ({
  rows, bytes, assignmentBytes: bytes / 2, snapshotBytes: bytes, submissionBytes: 0,
  recentBytes: bytes / 2, priorBytes: bytes / 2, missingRows: 0, invalidTimes: 0,
})
const report = {
  project: { all: metric(100, 2) },
  rooms: { rank1: metric(50), rank2: metric(50) },
  owners: { rank1: metric(100, 2) },
  plans: { trial_plus: metric(100, 2) },
  states: { archived: metric(50), currentOrRecent: metric(50) },
}
const input = { observedAt, historyRows: 2, report }
const cli = (value: string, args = ['1000', '100', '70']) =>
  spawnSync(process.execPath, ['--import', 'tsx', 'scripts/revision-usage.ts', ...args], {
    input: value, encoding: 'utf8', timeout: 10_000,
  })

describe('revision storage observation', () => {
  it('detects a shared owner limit when both rooms are below and one is archived', () => {
    expect(revisionUsage(input, budgets, now)).toMatchObject({
      project: 'below', review: true, gaps: [], rooms: { alerts: [] },
      owners: { alerts: [{ rank: 'rank1', status: 'reached', bytes: 100, assignmentBytes: 50, testBytes: 50 }] },
    })
  })
  it('checks the project independently and warns from exactly 80 percent', () => {
    expect(revisionUsage(input, { ...budgets, project: 125, owner: 126 }, now))
      .toMatchObject({ project: 'watch', owners: { alerts: [] }, review: true })
    expect(revisionUsage(input, { ...budgets, project: 126, owner: 126 }, now))
      .toMatchObject({ project: 'below', review: false })
    expect(revisionUsage(input, { ...budgets, room: 50 }, now))
      .toMatchObject({ rooms: { alerts: [{ rank: 'rank1', status: 'reached' }, { rank: 'rank2', status: 'reached' }] } })
  })
  it('never treats the combined remainder as a single owner or room', () => {
    const all = metric(600, 30)
    const ranks = Object.fromEntries(Array.from({ length: 10 }, (_, i) => ['rank' + (i + 1), metric(20)]))
    const group = { ...ranks, others: metric(400, 20) }
    const large = { observedAt, historyRows: 30, report: {
      project: { all }, owners: group, rooms: group, plans: { legacy_basic: all }, states: { undated: all },
    } }
    expect(revisionUsage(large, budgets, now)).toMatchObject({
      owners: { alerts: [], additionalAlertsPossible: false }, review: false,
    })
    expect(revisionUsage(large, { ...budgets, owner: 25 }, now))
      .toMatchObject({ owners: { additionalAlertsPossible: true }, review: true })
  })
  it('reports assignment and payload gaps separately from budget warnings', () => {
    const all = { ...metric(0, 2), missingRows: 2, invalidTimes: 1 }
    const group = { unattributed: all }
    expect(revisionUsage({ ...input, report: {
      project: { all }, rooms: group, owners: group, states: group, plans: group,
    } }, budgets, now)).toMatchObject({ review: true, gaps: ['missingPayload', 'invalidTimes', 'unattributed'] })
    expect(revisionUsage({ ...input, report: { ...report, plans: { unassigned: metric(100, 2) } } }, budgets, now))
      .toMatchObject({ gaps: ['missingPlan'] })
  })
  it('accepts an empty database and suppresses stale conclusions at 24 hours', () => {
    expect(revisionUsage({ observedAt, historyRows: 0, report: {} }, budgets, now))
      .toMatchObject({ status: 'empty', review: false })
    const stale = revisionUsage(input, budgets, now + 86_400_000)
    expect(stale).toMatchObject({ status: 'stale', review: true })
    expect(stale).not.toHaveProperty('owners')
    expect(() => revisionUsage(input, budgets, now - 1)).toThrow()
  })
  it.each([
    { ...input, report: {} },
    { ...input, historyRows: 1 },
    { ...input, report: { ...report, extra: 'private' } },
    { ...input, report: { ...report, owners: { rank2: metric(100, 2) } } },
    { ...input, report: { ...report, rooms: { rank1: metric(30), rank2: metric(70) } } },
    { ...input, report: { ...report, rooms: { rank1: metric(50), others: metric(50) } } },
    { ...input, report: { ...report, plans: { private: metric(100, 2) } } },
    { ...input, report: { ...report, plans: { legacy_pro: metric(80, 2) } } },
    { ...input, report: { ...report, rooms: { rank1: { ...metric(100, 2), priorBytes: 60 } } } },
  ])('rejects unknown fields, contradictory ranks or broken totals (%#)', bad => {
    expect(() => revisionUsage(bad, budgets, now)).toThrow()
  })
  it('rejects an invalid budget or clock', () => {
    for (const owner of [0, -1, 0.5, Infinity, Number.MAX_SAFE_INTEGER + 1]) {
      expect(() => revisionUsage(input, { ...budgets, owner }, now)).toThrow()
    }
    expect(() => revisionUsage(input, budgets, NaN)).toThrow()
  })
  it('maps operator input to success, warning and invalid without echoing raw evidence', () => {
    const fresh = JSON.stringify({ ...input, observedAt: new Date().toISOString() })
    expect(cli(fresh, ['1000', '200', '70']).status).toBe(0)
    expect(cli(fresh).status).toBe(1)
    for (const r of [
      cli(JSON.stringify({ ...input, private: 'sensitive' })), cli('sensitive'.repeat(5000)),
      cli(fresh, ['sensitive', '200', '70']), cli('bad sensitive'),
    ]) {
      expect(r.status).toBe(2)
      expect(r.stdout).toBe('')
      expect(r.stderr).not.toContain('sensitive')
    }
  }, 20_000)
})

describe('project revision trend', () => {
  const day = 86_400_000
  const limits = { project: 1000, owner: 1000, room: 1000 }
  function capture(bytes: number, age: number, assignmentBytes = bytes, missingRows = 0) {
    const time = new Date(now - age).toISOString()
    if (bytes === 0) return { observedAt: time, historyRows: 0, report: {} }
    const all = { ...metric(bytes, 2), assignmentBytes, recentBytes: 0, priorBytes: 0, missingRows }
    return { observedAt: time, historyRows: 2, report: {
      project: { all }, owners: { rank1: all }, rooms: { rank1: all },
      states: { archived: all }, plans: { billing_pro: all },
    } }
  }

  it('warns before 80% from net retained growth, even if one feature shrank', () => {
    const current = capture(700, 0, 600)
    const prior = capture(630, 7 * day, 500)
    expect(revisionUsage(current, limits, now)).toMatchObject({ review: false })
    const result = revisionUsage(current, limits, now, prior)
    expect(result).toMatchObject({
      project: 'below', review: true,
      trend: { status: 'within30Days', daysToBudget: 30, changeBytes: 70, assignmentChangeBytes: 100, testChangeBytes: -30 },
    })
    expect(result).not.toHaveProperty('trend.owners')
    expect(result).not.toHaveProperty('trend.rooms')
    expect(revisionUsage(current, limits, now, capture(631, 7 * day)))
      .toMatchObject({ review: false, trend: { status: 'beyond30Days' } })
  })

  it('rounds up only after comparing the full interval and keeps existing pressure', () => {
    expect(revisionUsage(capture(799, 0), limits, now, capture(599, 7 * day)))
      .toMatchObject({ review: true, trend: { status: 'within30Days', daysToBudget: 8 } })
    expect(revisionUsage(capture(1000, 0), limits, now, capture(1010, 7 * day)))
      .toMatchObject({ project: 'reached', review: true, trend: { status: 'reached', daysToBudget: 0 } })
    for (const bytes of [500, 510]) {
      const r = revisionUsage(capture(500, 0), limits, now, capture(bytes, 14 * day))
      expect(r).toMatchObject({ review: false, trend: { status: 'flatOrFalling' } })
      expect(r).not.toHaveProperty('trend.daysToBudget')
    }
  })

  it('suppresses extrapolation on empty or incomplete evidence and outside the sampling window', () => {
    const h = day / 24
    for (const age of [167 * h, 673 * h]) {
      expect(revisionUsage(capture(700, 0), limits, now, capture(300, age)))
        .toMatchObject({ trend: { status: 'within30Days' } })
    }
    for (const age of [167 * h - 1, 673 * h + 1]) {
      expect(revisionUsage(capture(700, 0), limits, now, capture(300, age)))
        .toMatchObject({ review: true, trend: { status: 'window' } })
    }
    for (const [current, prior] of [
      [capture(500, 0), capture(0, 7 * day)], [capture(0, 0), capture(300, 7 * day)],
      [capture(500, 0), capture(300, 7 * day, 200, 1)], [capture(500, 0, 400, 1), capture(300, 7 * day)],
    ]) {
      const r = revisionUsage(current, limits, now, prior)
      expect(r).toMatchObject({ review: true, trend: { status: 'incomplete' } })
      expect(r).not.toHaveProperty('trend.daysToBudget')
    }
  })

  it('validates both inputs, rejects out-of-order reports and suppresses stale trends', () => {
    const prior = capture(500, 7 * day)
    const current = capture(700, 0)
    for (const older of [current, { ...prior, historyRows: 5 }, { ...prior, private: 'hidden' }]) {
      expect(() => revisionUsage(current, limits, now, older)).toThrow()
    }
    expect(() => revisionUsage(prior, limits, now, current)).toThrow()
    expect(revisionUsage(current, limits, now + day, prior)).not.toHaveProperty('trend')
  })

  it('keeps the exact cutoff with large values and checks dates on both sides', () => {
    const scale = 8_000_000_000_000
    const big = { project: 1000 * scale, room: 1000 * scale, owner: 1000 * scale }
    const current = capture(700 * scale, 0)
    const prior = capture(630 * scale, 7 * day)
    expect(revisionUsage(current, big, now, prior)).toMatchObject({ review: true })
    expect(revisionUsage(current, { ...big, project: big.project + 1 }, now, prior)).toMatchObject({ review: false })
    const data = capture(700, 0)
    if (!data.report.project) throw new Error('Expected data')
    data.report.project.all.invalidTimes = 1
    expect(revisionUsage(data, limits, now, prior)).toMatchObject({ trend: { status: 'incomplete' } })
    expect(revisionUsage(current, big, now, { ...data, observedAt: prior.observedAt }))
      .toMatchObject({ review: true, trend: { status: 'incomplete' } })
  })

  it('bounds single exports and each line in a pair', () => {
    const pad = '{"x":"' + 'x'.repeat(32_761) + '"}'
    expect(() => parseRevisionInput(pad)).toThrow()
    expect(() => parseRevisionInput(pad + '\n{}')).toThrow()
    expect(() => parseRevisionInput('{}\n' + pad)).toThrow()
    expect(() => parseRevisionInput('{}\n{}\n{}')).toThrow()
    expect(() => parseRevisionInput(' '.repeat(65_536) + '{}')).toThrow()
  })

  it('handles either pretty-printed JSON or an ordered pair of SQL lines without leaking input', () => {
    const current = JSON.stringify({ ...capture(700, 0), observedAt: new Date().toISOString() })
    const older = JSON.stringify({ ...capture(500, 0), observedAt: new Date(Date.now() - 10 * day).toISOString() })
    const args = ['1000', '1000', '1000']
    expect(cli(JSON.stringify(JSON.parse(current), null, 2), args).status).toBe(0)
    const r = cli(older + '\r\n' + current + '\n', args)
    expect(r.status).toBe(1)
    expect(JSON.parse(r.stdout).trend.status).toBe('within30Days')
    for (const invalid of [current + '\n' + older, older + '\n' + current + '\n' + current, 'sensitive\n' + current]) {
      const bad = cli(invalid, args)
      expect(bad.status).toBe(2)
      expect(bad.stdout).toBe('')
      expect(bad.stderr).not.toContain('sensitive')
    }
  }, 20_000)
})

describe('history in classrooms past the end-date cutoff', () => {
  const pastTerm = {
    keptAssignmentRows: 1, keptAssignmentBytes: 10, otherAssignmentBytes: 15,
    testBytes: 25, testSubmitBytes: 5, reviewRows: 3, recentReviewRows: 1,
  }
  const group = { ...metric(50, 4), submissionBytes: 15 }
  const data = {
    observedAt, historyRows: 4, pastTerm,
    report: {
      project: { all: group }, rooms: { rank1: group }, owners: { rank1: group },
      plans: { legacy_basic: group }, states: { ended: group },
    },
  }
  it('flags recent work below all budgets and keeps test submissions inside test bytes', () => {
    expect(revisionUsage(data, budgets, now)).toMatchObject({ project: 'below', review: true, pastTerm })
    const older = { ...pastTerm, recentReviewRows: 0 }
    expect(revisionUsage({ ...data, pastTerm: older }, budgets, now)).toMatchObject({ pastTerm: older, review: false })
  })
  it('allows archived rooms on either side of the cutoff and keeps old exports usable', () => {
    const archived = { ...data, report: { ...data.report, states: { archived: group } } }
    expect(revisionUsage(archived, budgets, now)).toMatchObject({ pastTerm })
    const zero = Object.fromEntries(Object.keys(pastTerm).map(k => [k, 0]))
    expect(revisionUsage({ ...archived, pastTerm: zero }, budgets, now)).toMatchObject({ pastTerm: zero })
    expect(revisionUsage(input, budgets, now)).not.toHaveProperty('pastTerm')
    expect(revisionUsage(data, budgets, now + 86_400_000)).not.toHaveProperty('pastTerm')
  })
  it('requires separate rows for other assignments, test submits and other test revisions', () => {
    const twoRows = { ...pastTerm, reviewRows: 2, keptAssignmentRows: 2, recentReviewRows: 0 }
    expect(() => revisionUsage({ ...data, pastTerm: twoRows }, budgets, now)).toThrow()
  })
  it('rejects inconsistent end-date counts, partitions and extra fields', () => {
    for (const overrides of [
      { keptAssignmentBytes: 11 }, { testSubmitBytes: 26 }, { testSubmitBytes: 4 },
      { reviewRows: 1 }, { recentReviewRows: 4 }, { keptAssignmentRows: 0, reviewRows: 3 },
      { otherAssignmentBytes: 14 }, { testBytes: 26 }, { room: 'private-marker' },
    ]) expect(() => revisionUsage({ ...data, pastTerm: { ...pastTerm, ...overrides } }, budgets, now)).toThrow()
    const tooEarly = { ...data.report, states: { currentOrRecent: group } }
    expect(() => revisionUsage({ ...data, report: tooEarly }, budgets, now)).toThrow()
    expect(() => revisionUsage({ observedAt, historyRows: 0, report: {}, pastTerm }, budgets, now)).toThrow()
    const invalid = cli(JSON.stringify({ ...data, pastTerm: { ...pastTerm, room: 'private-marker' } }))
    expect(invalid.status).toBe(2)
    expect(invalid.stdout).toBe('')
    expect(invalid.stderr).not.toContain('private-marker')
  })
})
