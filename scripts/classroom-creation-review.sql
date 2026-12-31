-- Aggregate only. Run from a fresh, authorized operator connection.
-- See docs/guidance/classroom-creation-review.md for interpretation and gaps.
begin read only;
set local statement_timeout = '5s';
set local lock_timeout = '1s';
set local timezone = 'America/Toronto';
set local row_security = off;
set local search_path = pg_catalog;

with bounds as (
  select (statement_timestamp()::date - 29)::timestamptz as start_at,
         statement_timestamp() as end_at
),
-- Each successful operation survives a replay without another insert.
-- Keep the creator even when a room changes hands or its link is removed.
receipts as (
  select subject_user_id as creator, classroom_id, completed_at, false as blueprint
  from public.classroom_creation_operations
  union all
  select teacher_id, result_classroom_id, completed_at, true
  from public.course_blueprint_operations
  where operation_type = 'instantiate' and status = 'completed'
),
recent as (
  select r.creator, r.blueprint, c.id as retained_id, c.archived_at is not null as archived,
         c.teacher_id <> r.creator as other_owner
  from receipts r cross join bounds b
  left join public.classrooms c on c.id = r.classroom_id
  where r.completed_at >= b.start_at and r.completed_at < b.end_at
),
creators as (
  select creator, count(*) as creations, count(*) filter (where blueprint) as blueprints,
         count(*) filter (where retained_id is null) as unlinked,
         count(*) filter (where other_owner) as transferred,
         count(*) filter (where archived and not other_owner) as archived_here
  from recent group by creator
),
-- Count current inventory once per classroom, independent of receipt coverage.
inventory as (
  select c.teacher_id, c.archived_at, c.created_at >= start_at and c.created_at < end_at as recent_room,
         linked.retained_id is null as unmatched
  from public.classrooms c cross join bounds
  left join (select distinct retained_id from recent) linked on linked.retained_id = c.id
),
owners as (
  select teacher_id, count(*) as rooms,
         count(*) filter (where archived_at is null) as unarchived,
         count(*) filter (where recent_room) as built_recently,
         count(*) filter (where recent_room and unmatched) as unmatched_recent
  from inventory group by teacher_id
)
select jsonb_build_object(
  'fromInclusive', start_at, 'untilExclusive', end_at,
  'creations', (select jsonb_build_object(
    'ordinary', coalesce(sum(creations - blueprints), 0),
    'blueprint', coalesce(sum(blueprints), 0),
    'creators', count(*),
    'repeatCreators', count(*) filter (where creations >= 2),
    'mostByOneCreator', coalesce(max(creations), 0),
    'repeatCreatorsWithArchivedResults', count(*) filter (where creations >= 2 and archived_here > 0),
    'archivedWithCreator', coalesce(sum(archived_here), 0),
    'differentOwner', coalesce(sum(transferred), 0),
    'unlinked', coalesce(sum(unlinked), 0)
  ) from creators),
  'inventory', (select jsonb_build_object(
    'owners', count(*),
    'rooms', coalesce(sum(rooms), 0),
    'createdInWindow', coalesce(sum(built_recently), 0),
    'createdWithoutWindowReceipt', coalesce(sum(unmatched_recent), 0),
    'archived', coalesce(sum(rooms - unarchived), 0),
    'mostByOneOwner', coalesce(max(rooms), 0),
    'multipleRoomsAtMostOneUnarchived', count(*) filter (where rooms > 1 and unarchived <= 1)
  ) from owners),
  -- Ordinary receipts require completed_at. Missing blueprint times cannot be dated.
  'unknownCompletionTime', (select count(*) from public.course_blueprint_operations
    where operation_type = 'instantiate' and status = 'completed' and completed_at is null),
  'restores', null
) as report
from bounds;
rollback;
