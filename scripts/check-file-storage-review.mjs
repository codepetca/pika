// Render synthetic checks as read-only SQL. Use the installed column types,
// without creating fixtures in the storage schema or reading existing rows.
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'

const source = readFileSync(new URL('./file-storage-review.sql', import.meta.url), 'utf8')
const relations = ['storage.objects', 'public.managed_storage_objects', 'public.classrooms', 'public.classroom_cold_tombstones']
const fixtureName = relation => relation.replace('.', '_')
const query = source.replace(/\b(?:storage|public)\.\w+/g, relation => {
  assert.ok(relations.includes(relation), relation)
  return fixtureName(relation)
})
const id = n => '11111111-1111-4111-8111-' + String(n).padStart(12, '0')
const all = { objects: 0, knownBytes: 0, missingSizes: 0, sizeDifferences: 0, pendingCleanupBytes: 0 }
const one = knownBytes => ({ ...all, objects: 1, knownBytes })

function test(label, [objects, managed, rooms, cold], expected) {
  const tables = [objects, managed, rooms, cold]
  const fixtures = relations.map((relation, i) =>
    `${fixtureName(relation)} as (select * from jsonb_populate_recordset(null::${relation}, '${JSON.stringify(tables[i])}'::jsonb))`)
  assert.ok(query.includes('with observed as (') && query.endsWith('from summary;\nrollback;\n'))
  const body = query.replace('with observed as (', `with ${fixtures.join(',\n')}, observed as (`)
    .replace('from summary;\nrollback;\n', 'from summary')
  const at = body.lastIndexOf('select jsonb_build_object(')
  assert.ok(at > 0)
  console.log(`-- ${label}
${body.slice(0, at)} , result(doc) as (${body.slice(at)})
select 1 / case when doc - 'observedAt' = '${JSON.stringify(expected)}'::jsonb
  and (doc->>'observedAt')::timestamptz = statement_timestamp() then 1 else 0 end from result;
rollback;`)
}

const empty = { project: all, buckets: {}, scope: {}, stage: {}, owners: {}, rooms: {}, readyWithoutObject: 0 }
test('empty', [[], [], [], []], empty)

const rooms = [
  { id: id(1), teacher_id: id(101) },
  { id: id(2), teacher_id: id(101), archived_at: '2026-01-01T00:00:00Z' },
  { id: id(4), teacher_id: id(104) },
]
const cold = [{ classroom_id: id(3), teacher_id: id(101) }, { classroom_id: id(4), teacher_id: id(105) }]
const file = (n, size, bucket = 'submission-images') => ({
  id: id(n), name: 'private/path-' + n, bucket_id: bucket, metadata: { size, extra: 'private' },
})
const binding = (f, room, status = 'ready') => ({
  id: f.id, storage_bucket: f.bucket_id, storage_path: f.name, status,
  classroom_id: room ? id(room) : null, created_by_user_id: id(999),
  verified_at: status === 'reserved' ? null : '2026-01-01T00:00:00Z',
})
const files = [file(1, 10), file(2, '20', 'paper-test-scans'), file(3, 30, 'classroom-archives')]
const managed = [binding(files[0], 1), binding(files[1], 2, 'cleanup_pending'), binding(files[2], 3, 'cleanup_processing')]
const active = one(10)
const archived = { ...one(20), pendingCleanupBytes: 20 }
const compacted = { ...one(30), pendingCleanupBytes: 30 }
const total = { ...all, objects: 3, knownBytes: 60, pendingCleanupBytes: 50 }
test('combine one owner across archived, cold and unarchived rooms', [files, managed, rooms, cold], {
  project: total, readyWithoutObject: 0,
  buckets: { submissionImages: active, paperScans: archived, archives: compacted },
  scope: { unarchived: active, archived, cold: compacted },
  stage: { ready: active, cleanup_pending: archived, cleanup_processing: compacted },
  owners: { rank1: total }, rooms: { rank1: compacted, rank2: archived, rank3: active },
})

const f = file(12, 40, 'private-bucket')
const m = binding(f, 1)
for (const [scope, stage, row] of [
  ['noBinding', 'untracked', null],
  ['removedBinding', 'deleted', { ...m, status: 'deleted' }],
  ['unverified', 'reserved', { ...m, status: 'reserved' }],
  ['unverified', 'unknown', { ...m, status: 'private-future-state' }],
  ['ambiguous', 'ready', binding(f, 4)],
  ['noClassroom', 'ready', binding(f, 5)],
  ['provisional', 'ready', { ...binding(f), provisional_owner_id: id(5) }],
  ['blueprint', 'ready', { ...binding(f), course_blueprint_id: id(6) }],
  ['sizeMismatch', 'ready', { ...m, byte_size: 11 }],
]) {
  const detail = { ...one(40), sizeDifferences: scope === 'sizeMismatch' ? 1 : 0 }
  test(scope + ' ' + stage, [[f], row ? [row] : [], rooms, cold], {
    project: detail, readyWithoutObject: 0, buckets: { other: detail }, scope: { [scope]: detail },
    stage: { [stage]: detail }, owners: { unattributed: detail }, rooms: { unattributed: detail },
  })
}
// Expired reservations can enter either cleanup stage without verification.
for (const stage of ['cleanup_pending', 'cleanup_processing']) {
  const pending = { ...one(40), pendingCleanupBytes: 40 }
  test('unverified ' + stage, [[f], [{ ...m, status: stage, verified_at: null }], rooms, cold], {
    project: pending, readyWithoutObject: 0, buckets: { other: pending }, scope: { unverified: pending },
    stage: { [stage]: pending }, owners: { unattributed: pending }, rooms: { unattributed: pending },
  })
}
test('same path in different bucket cannot bind', [[f], [{ ...m, storage_bucket: 'different' }], rooms, cold], {
  project: one(40), readyWithoutObject: 1, buckets: { other: one(40) }, scope: { noBinding: one(40) },
  stage: { untracked: one(40) }, owners: { unattributed: one(40) }, rooms: { unattributed: one(40) },
})
test('ready without physical metadata', [[], [m, binding(file(13, 20), 1, 'deleted')], rooms, cold],
  { ...empty, readyWithoutObject: 1 })

const sizes = [undefined, null, -1, '1e99', '1.5', '99999999999999999', 0]
const invalid = sizes.map((size, i) => file(30 + i, size, 'assignment-artifacts'))
const unknown = { ...all, missingSizes: 6, objects: 7 }
test('unknown sizes never borrow recorded bytes', [invalid, invalid.map(o => ({ ...binding(o, 1, 'verified'), byte_size: 0 })), rooms, cold], {
  project: unknown, readyWithoutObject: 0, buckets: { assignmentFiles: unknown }, scope: { unarchived: unknown },
  stage: { verified: unknown }, owners: { rank1: unknown }, rooms: { rank1: unknown },
})

const many = Array.from({ length: 12 }, (_, i) => file(i + 1, i + 1, 'test-documents'))
const ranks = Object.fromEntries(many.slice(0, 10).map((_, i) => ['rank' + (i + 1), one(12 - i)]))
ranks.others = { ...all, objects: 2, knownBytes: 3 }
const sum = { ...all, objects: 12, knownBytes: 78 }
test('reconcile overflow without exposing stable IDs', [
  many, many.map(o => binding(o, Number(o.metadata.size))), many.map(o => ({ id: o.id, teacher_id: o.id })), [],
], { project: sum, buckets: { testDocumentsAndImages: sum }, scope: { unarchived: sum }, stage: { ready: sum },
  owners: ranks, rooms: ranks, readyWithoutObject: 0 })

const batch = [file(51, 7), file(52, 8), file(53, null), file(54, 10), file(55, 12)]
const pending = { ...all, objects: 3, knownBytes: 15, missingSizes: 1, pendingCleanupBytes: 15 }
const firstRoom = { ...pending, objects: 4, knownBytes: 25 }
const combined = { ...firstRoom, objects: 5, knownBytes: 37 }
test('count every file when a room has repeated and mixed stages', [
  batch, batch.map((o, i) => binding(o, i === 4 ? 2 : 1, i < 3 ? 'cleanup_pending' : 'ready')), rooms, cold,
], {
  project: combined, readyWithoutObject: 0, buckets: { submissionImages: combined },
  scope: { unarchived: firstRoom, archived: one(12) },
  stage: { cleanup_pending: pending, ready: { ...all, objects: 2, knownBytes: 22 } },
  owners: { rank1: combined }, rooms: { rank1: firstRoom, rank2: one(12) },
})
