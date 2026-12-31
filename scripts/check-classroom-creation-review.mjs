// Emit read-only SQL with synthetic rows and the actual table types.
// Compare the complete JSON shape so additional fields require explicit review.
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'

const source = readFileSync(new URL('./classroom-creation-review.sql', import.meta.url), 'utf8')
const ordinary = 'classroom_creation_operations'
const blueprint = 'course_blueprint_operations'
const relations = ['classrooms', ordinary, blueprint, 'classroom_cold_tombstones']
assert.deepEqual(new Set(source.match(/\bpublic\.\w+/g)), new Set(relations.map(name => 'public.' + name)))
const id = n => '00000000-0000-4000-8000-' + String(n).padStart(12, '0')
const creator = id(100)
const other = id(101)
const start = '2026-03-01T00:00:00-05:00'
const end = '2026-03-30T09:00:00-04:00'
const earlier = '2026-02-28T23:59:59.999999-05:00'
const room = (n, archived = false, teacher = creator, created = start) => ({
  id: id(n), teacher_id: teacher, created_at: created, archived_at: archived ? start : null,
})
const create = (n, time = start, actor = creator) => ({
  subject_user_id: actor, classroom_id: n ? id(n) : null, completed_at: time,
})
const instantiate = (n, status = 'completed', type = 'instantiate', time = start) => ({
  teacher_id: creator, result_classroom_id: id(n), completed_at: time, status, operation_type: type,
})

function check(label, { rooms = [], operations = [], blueprints = [], cold = [], creations, inventory, unknown = 0, conflicts = 0 } = {}) {
  const expected = {
    fromInclusive: start, untilExclusive: end, unknownCompletionTime: unknown, conflictingRooms: conflicts, restores: null,
    creations: {
      ordinary: 0, blueprint: 0, creators: 0, repeatCreators: 0, mostByOneCreator: 0,
      repeatCreatorsWithArchivedResults: 0, archivedWithCreator: 0, differentOwner: 0, unlinked: 0,
      ...creations,
    },
    inventory: {
      owners: 0, rooms: 0, storedArchives: 0, createdInWindow: 0, createdWithoutWindowReceipt: 0, archived: 0,
      mostByOneOwner: 0, multipleRoomsAtMostOneUnarchived: 0, ...inventory,
    },
  }
  const fixtures = relations.map((name, i) => {
    const data = JSON.stringify([rooms, operations, blueprints, cold][i])
    return name + " as (select * from jsonb_populate_recordset(null::public." + name + ", '" + data + "'))"
  })
  const query = source.replaceAll('statement_timestamp()', "'" + end + "'::timestamptz")
    .replaceAll(/\bpublic\.(\w+)/g, '$1')
    .replace('with bounds as (', 'with ' + fixtures.join(',\n') + ', result as (with bounds as (')
    .replace('from bounds;\nrollback;', "from bounds) select 1 / case when (select report from result) = '" +
      JSON.stringify(expected) + "'::jsonb then 1 else 0 end as passed;\nrollback;")
  assert.ok(query.includes('as passed;'))
  console.log('-- ' + label + '\n' + query)
}

check('empty')
check('four creations by one owner, one unarchived, one from a blueprint', {
  rooms: [room(1), room(2, true), room(3, true), room(4, true)],
  operations: [create(1), create(2), create(3)], blueprints: [instantiate(4)],
  creations: { ordinary: 3, blueprint: 1, creators: 1, repeatCreators: 1, mostByOneCreator: 4,
    repeatCreatorsWithArchivedResults: 1, archivedWithCreator: 3 },
  inventory: { owners: 1, rooms: 4, createdInWindow: 4, archived: 3, mostByOneOwner: 4,
    multipleRoomsAtMostOneUnarchived: 1 },
})
check('transfer, missing targets, unrelated archive and two creators', {
  rooms: [room(1, true, other), room(2, false, other), room(3, true, creator, earlier)],
  operations: [create(1), create(2, start, other), create(null)], blueprints: [instantiate(4)],
  creations: { ordinary: 3, blueprint: 1, creators: 2, repeatCreators: 1, mostByOneCreator: 3,
    differentOwner: 1, unlinked: 2 },
  inventory: { owners: 2, rooms: 3, createdInWindow: 2, archived: 2, mostByOneOwner: 2,
    multipleRoomsAtMostOneUnarchived: 1 },
})
check('Toronto cutoff across spring clock change and incomplete receipts', {
  rooms: [room(1), room(2), room(3, false, creator, earlier)],
  operations: [create(1, earlier), create(2, end)],
  blueprints: [instantiate(1, 'running'), instantiate(1, 'failed'), instantiate(1, 'completed', 'capture'),
    instantiate(1, 'completed', 'import'), instantiate(2, 'completed', 'instantiate', null)],
  unknown: 1,
  inventory: { owners: 1, rooms: 3, createdInWindow: 2, createdWithoutWindowReceipt: 2, mostByOneOwner: 3 },
})
check('a repeated result link cannot multiply inventory or hide a missing receipt', {
  rooms: [room(1, true), room(2, true)], operations: [create(1), create(1)],
  creations: { ordinary: 2, creators: 1, repeatCreators: 1, mostByOneCreator: 2,
    repeatCreatorsWithArchivedResults: 1, archivedWithCreator: 2 },
  inventory: { owners: 1, rooms: 2, createdInWindow: 2, createdWithoutWindowReceipt: 1, archived: 2,
    mostByOneOwner: 2, multipleRoomsAtMostOneUnarchived: 1 },
})

const stored = n => ({ classroom_id: id(n), teacher_id: creator, archived_at: start, created_at: start })
check('stored archives remain owned but compaction time is not creation time', {
  rooms: [room(1)], operations: [create(1), create(null)], blueprints: [instantiate(2)],
  cold: [stored(2), stored(3)],
  creations: { ordinary: 2, blueprint: 1, creators: 1, repeatCreators: 1, mostByOneCreator: 3,
    repeatCreatorsWithArchivedResults: 1, archivedWithCreator: 1, unlinked: 1 },
  inventory: { owners: 1, rooms: 3, storedArchives: 2, createdInWindow: 1, archived: 2,
    mostByOneOwner: 3, multipleRoomsAtMostOneUnarchived: 1 },
})
check('conflicting records never double count a classroom or assign it to either owner', {
  rooms: [room(1, false, other)], operations: [create(1)], cold: [stored(1)], conflicts: 1,
  creations: { ordinary: 1, creators: 1, mostByOneCreator: 1, unlinked: 1 },
})
