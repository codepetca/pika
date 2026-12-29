import { spawnSync } from 'node:child_process'
import { describe, expect, it } from 'vitest'
import { revisionUsage } from '@/lib/server/revision-usage'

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
