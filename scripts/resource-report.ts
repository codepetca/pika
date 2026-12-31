import { readFileSync } from 'node:fs'
import { z } from 'zod'
import { reportPressure } from '../src/lib/server/resource-pressure'

const count = z.int().nonnegative()
const bytes = count
const timestamp = z.iso.datetime({ offset: true })
const fileGroup = z.strictObject({ objects: count, missing: count, knownBytes: bytes })
  .refine(group => group.missing <= group.objects)
  .refine(group => group.missing < group.objects || group.knownBytes === 0)
const snapshot = z.strictObject({
  observedAt: timestamp,
  databaseBytes: z.int().positive(),
  tableBytes: z.strictObject({
    assignmentHistory: bytes, testHistory: bytes, archiveStaging: bytes, attendanceInbox: bytes,
  }),
  files: z.partialRecord(z.enum(['submissionImages', 'paperScans', 'testDocuments', 'archives', 'other']), fileGroup),
  classrooms: z.strictObject({ archived: count, unarchived: count, withoutEnd: count, endedOver30Days: count })
    .refine(group => group.withoutEnd + group.endedOver30Days <= group.unarchived),
}).refine(data => Object.values(data.tableBytes).reduce((sum, size) => sum + size, 0) <= data.databaseBytes)
  .refine(data => Number.isSafeInteger(Object.values(data.files).reduce((sum, group) => sum + group.objects, 0)))
const transfer = z.strictObject({
  observedAt: timestamp, usedBytes: bytes, limitBytes: z.int().positive(),
  previous: z.strictObject({ observedAt: timestamp, usedBytes: bytes }).optional(),
  cycle: z.strictObject({ start: timestamp, end: timestamp }),
})
const settings = z.strictObject({
  databaseLimitBytes: z.int().positive(),
  storageLimitBytes: z.int().positive(),
  uncached: transfer.optional(),
  cached: transfer.optional(),
})

try {
  if (process.argv.length !== 3) throw new Error()
  const limits = settings.parse(JSON.parse(readFileSync(process.argv[2], 'utf8')))
  const data = snapshot.parse(JSON.parse(readFileSync(0, 'utf8')))
  const now = Date.now()
  const { observedAt } = data
  const groups = Object.values(data.files)
  const missing = groups.some(group => group.missing > 0)
  const knownBytes = bytes.parse(groups.reduce((sum, group) => sum + group.knownBytes, 0))
  const measuredFiles = reportPressure({ observedAt, usedBytes: knownBytes, limitBytes: limits.storageLimitBytes }, now)
  // Missing sizes can only increase the total. Keep it unknown, but retain
  // warnings already justified by fresh measured bytes alone.
  const minimumStatus = ['review', 'high', 'critical'].includes(measuredFiles.status)
    ? measuredFiles.status
    : undefined
  const pressure = {
    database: reportPressure({ observedAt, usedBytes: data.databaseBytes, limitBytes: limits.databaseLimitBytes }, now),
    projectFilesAgainstSharedLimit: missing ? { status: 'unknown', minimumStatus } : measuredFiles,
    organizationUncached: reportPressure(limits.uncached, now),
    organizationCached: reportPressure(limits.cached, now),
  }
  const transferWindow = (value?: z.infer<typeof transfer>) => value
    ? { observedAt: value.observedAt, cycle: value.cycle, previousObservedAt: value.previous?.observedAt }
    : null
  console.log(JSON.stringify({
    project: data,
    projectFileBytesKnown: knownBytes,
    pressure,
    transferWindows: {
      organizationUncached: transferWindow(limits.uncached),
      organizationCached: transferWindow(limits.cached),
    },
  }, null, 2))
  if (Object.values(pressure).some(metric => metric.status === 'invalid')) process.exitCode = 2
  else if (Object.values(pressure).some(metric => !['normal', 'watch'].includes(metric.status))) process.exitCode = 1
} catch {
  // Never echo paths, raw JSON, validation errors or database output.
  console.error('Expected a limits file argument and an aggregate resource snapshot on stdin.')
  process.exitCode = 2
}
