import { afterAll, describe, expect, it } from 'vitest'
import { spawnSync } from 'node:child_process'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

const folder = mkdtempSync(join(tmpdir(), 'resource-report-'))
afterAll(() => rmSync(folder, { recursive: true, force: true }))
const now = Date.now()
const observedAt = new Date(now - 60_000).toISOString()
const cycle = {
  start: new Date(now - 8 * 86400000).toISOString(),
  end: new Date(now + 22 * 86400000).toISOString(),
}
const transfer = { observedAt, cycle, usedBytes: 1, limitBytes: 100 }
const limits = { databaseLimitBytes: 1000, storageLimitBytes: 100, cached: transfer, uncached: transfer }
const sample = {
  observedAt, databaseBytes: 100,
  tableBytes: { assignmentHistory: 20, testHistory: 2, archiveStaging: 5, attendanceInbox: 8 },
  files: { other: { objects: 1, missing: 0, knownBytes: 20 } },
  classrooms: { archived: 0, unarchived: 3, withoutEnd: 1, endedOver30Days: 1 },
}
function run(data: unknown, config: unknown = limits) {
  const path = join(folder, 'limits.json')
  writeFileSync(path, JSON.stringify(config))
  return spawnSync(process.execPath, ['--import', 'tsx', 'scripts/resource-report.ts', path], {
    input: JSON.stringify(data), encoding: 'utf8',
  })
}

describe('offline operator report', () => {
  it('accepts only the aggregate contract and keeps shared storage distinct', () => {
    const result = run(sample)
    expect(result.status).toBe(0)
    expect(JSON.parse(result.stdout).pressure.projectFilesAgainstSharedLimit).toEqual({ status: 'normal', percent: 20 })
  })
  it.each([
    { databaseBytes: 0, tableBytes: { assignmentHistory: 0, testHistory: 0, archiveStaging: 0, attendanceInbox: 0 } },
    { databaseBytes: 34 },
    { files: {
      archives: { objects: Number.MAX_SAFE_INTEGER, missing: 0, knownBytes: 0 },
      other: { objects: 1, missing: 0, knownBytes: 0 },
    } },
    { classrooms: { ...sample.classrooms, endedOver30Days: 3 } },
    { files: { other: { objects: 0, missing: 0, knownBytes: 20 } } },
    { files: { other: { objects: 1, missing: 1, knownBytes: 20 } } },
    { files: {
      archives: { objects: 1, missing: 0, knownBytes: Number.MAX_SAFE_INTEGER },
      other: { objects: 1, missing: 0, knownBytes: 1 },
    } },
  ])('rejects inconsistent counts and unsafe totals before printing a report', overrides => {
    const result = run({ ...sample, ...overrides })
    expect(result.status).toBe(2)
    expect(result.stdout).toBe('')
    expect(result.stderr).not.toContain('knownBytes')
  })
  it('accepts empty files and disjoint classroom counts covering every open class', () => {
    const result = run({
      ...sample,
      databaseBytes: 35,
      classrooms: { ...sample.classrooms, endedOver30Days: 2 },
      files: { other: { objects: 1, missing: 0, knownBytes: 0 } },
    })
    expect(result.status).toBe(0)
    expect(JSON.parse(result.stdout).projectFileBytesKnown).toBe(0)
  })
  it('signals an incomplete report when transfer or file sizes are missing', () => {
    const result = run({ ...sample, files: { other: { objects: 2, missing: 1, knownBytes: 20 } } },
      { ...limits, cached: undefined, uncached: { ...transfer, usedBytes: 60 } })
    expect(result.status).toBe(1)
    expect(JSON.parse(result.stdout).pressure).toMatchObject({
      projectFilesAgainstSharedLimit: { status: 'unknown' },
      organizationCached: { status: 'unknown' },
      organizationUncached: { status: 'review' },
    })
  })
  it.each([
    [79999, undefined], [80000, 'review'], [89999, 'review'],
    [90000, 'high'], [94999, 'high'], [95000, 'critical'], [110000, 'critical'],
  ] as const)('retains a provable warning with %i known bytes and one missing size', (knownBytes, minimumStatus) => {
    const files = {
      archives: { objects: 1, missing: 0, knownBytes: 70000 },
      other: { objects: 2, missing: 1, knownBytes: knownBytes - 70000 },
    }
    const result = run({ ...sample, files }, { ...limits, storageLimitBytes: 100000 })
    expect(result.status).toBe(1)
    const report = JSON.parse(result.stdout)
    expect(report.projectFileBytesKnown).toBe(knownBytes)
    expect(report.pressure.projectFilesAgainstSharedLimit).toStrictEqual(
      minimumStatus ? { status: 'unknown', minimumStatus } : { status: 'unknown' },
    )
    expect(report.pressure.database.status).toBe('normal')
  })
  it('does not turn stale partial file totals into current alerts', () => {
    const files = { other: { objects: 2, missing: 1, knownBytes: 99 } }
    const result = run({ ...sample, files, observedAt: new Date(now - 86400000).toISOString() })
    expect(result.status).toBe(1)
    expect(JSON.parse(result.stdout).pressure.projectFilesAgainstSharedLimit).toStrictEqual({ status: 'unknown' })
  })
  it.each([
    { ...transfer, observedAt: 'sensitive-marker' },
    { ...transfer, cycle: { ...cycle, start: 'sensitive-marker' } },
    { ...transfer, cycle: { ...cycle, end: 'sensitive-marker' } },
  ])('rejects malformed transfer dates before printing any input', invalid => {
    const result = run(sample, { ...limits, uncached: invalid })
    expect(result.status).toBe(2)
    expect(result.stdout).toBe('')
    expect(result.stderr).not.toContain('sensitive-marker')
  })
  it('rejects unapproved keys without echoing input', () => {
    const result = run({ ...sample, files: { 'sensitive-marker': sample.files.other } })
    expect(result.status).toBe(2)
    expect(result.stdout).toBe('')
    expect(result.stderr).not.toContain('sensitive-marker')
  })
})

describe('transfer comparison in the operator report', () => {
  const previous = {
    observedAt: new Date(Date.parse(observedAt) - 86_400_000).toISOString(), usedBytes: 5,
  }
  const recent = { ...transfer, usedBytes: 10, previous }
  it('warns on only the affected meter and records the comparison window', () => {
    const r = run(sample, { ...limits, uncached: recent })
    expect(r.status).toBe(1)
    const parsed = JSON.parse(r.stdout)
    expect(parsed.pressure.organizationUncached).toMatchObject({ status: 'review', recent: { changeBytes: 5 } })
    expect(parsed.transferWindows.organizationUncached.previousObservedAt).toBe(previous.observedAt)
    expect(parsed.pressure.organizationCached).toMatchObject({ status: 'normal' })
    expect(parsed.pressure.organizationCached).not.toHaveProperty('recent')
  })
  it('rejects an invalid earlier timestamp without echoing it', () => {
    const r = run(sample, { ...limits, cached: { ...recent, previous: { ...previous, observedAt: 'sensitive-marker' } } })
    expect(r.status).toBe(2)
    expect(r.stdout).toBe('')
    expect(r.stderr).not.toContain('sensitive-marker')
  })
})
