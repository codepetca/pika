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
