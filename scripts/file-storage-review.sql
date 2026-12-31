-- On-demand operator report. See docs/guidance/file-storage-review.md.
begin read only;
set local statement_timeout = '5s';
set local lock_timeout = '1s';
set local row_security = off;
set local search_path = pg_catalog;
set local timezone = 'UTC';

-- Reject accidental use from a normal application connection. This script
-- neither installs a privileged function nor changes any underlying grants.
do $$
begin
  if current_user in ('anon', 'authenticated', 'service_role', 'authenticator') then
    raise insufficient_privilege using message = 'Use a dedicated operator connection';
  end if;
end
$$;

-- One object per bucket/path on both sides. Preserve missing physical rows
-- for the separate coverage count, never as bytes in the physical inventory.
with observed as (
  select o.id is not null as present, m.id is not null as tracked,
    case when o.metadata->>'size' ~ '^[0-9]{1,16}$' then (o.metadata->>'size')::bigint end as bytes,
    case o.bucket_id
      when 'submission-images' then 'submissionImages'
      when 'assignment-artifacts' then 'assignmentFiles'
      when 'test-documents' then 'testDocumentsAndImages'
      when 'paper-test-scans' then 'paperScans'
      when 'classroom-archives' then 'archives'
      when 'gradex-analytics-extracts' then 'analytics'
      else 'other' end as bucket_group,
    m.classroom_id, m.byte_size, m.verified_at,
    m.course_blueprint_id is not null as blueprint,
    m.provisional_owner_id is not null as provisional,
    case when m.id is null then 'untracked'
         when m.status in ('ready','deleted','verified','reserved','cleanup_pending','cleanup_processing')
           then m.status
         else 'unknown' end as stage
  from storage.objects o full join public.managed_storage_objects m
    on o.bucket_id = m.storage_bucket and o.name = m.storage_path
), classified as (
  select o.*, coalesce(c.teacher_id, t.teacher_id) as candidate,
    case
      when not tracked then 'noBinding'
      when stage = 'deleted' then 'removedBinding'
      -- Cleanup can claim an expired reservation without validating the upload.
      when stage in ('reserved','unknown') or verified_at is null then 'unverified'
      when bytes <> byte_size then 'sizeMismatch'
      when provisional then 'provisional'
      when blueprint then 'blueprint'
      when c.id is not null and t.classroom_id is not null then 'ambiguous'
      when c.id is not null and c.archived_at is not null then 'archived'
      when c.id is not null then 'unarchived'
      when t.classroom_id is not null then 'cold'
      else 'noClassroom' end as scope
  from observed o
  left join public.classrooms c on c.id = o.classroom_id
  left join public.classroom_cold_tombstones t on t.classroom_id = o.classroom_id
  where o.present
), scoped as (
  select bucket_group, stage, scope, bytes, bytes <> byte_size as different,
    case when scope in ('unarchived','archived','cold') then candidate end as owner_id,
    case when scope in ('unarchived','archived','cold') then classroom_id end as room_id
  from classified
), file_groups as (
  -- Combine files with identical reporting dimensions before ranking and
  -- expanding into six breakdowns. Keep unknown sizes separate from zero.
  select bucket_group, stage, scope, owner_id, room_id,
    count(*) as objects, sum(coalesce(bytes,0)) as known_bytes,
    count(*) filter (where bytes is null) as missing_sizes,
    count(*) filter (where different) as size_differences
  from scoped
  group by bucket_group, stage, scope, owner_id, room_id
), owners as (
  select owner_id, row_number() over (order by sum(known_bytes) desc, owner_id) as pos
  from file_groups where owner_id is not null group by owner_id
), rooms as (
  select room_id, row_number() over (order by sum(known_bytes) desc, room_id) as pos
  from file_groups where room_id is not null group by room_id
), measures as (
  select d.dimension, d.bucket, jsonb_build_object(
    'objects', sum(s.objects),
    'knownBytes', sum(s.known_bytes),
    'missingSizes', sum(s.missing_sizes),
    'sizeDifferences', sum(s.size_differences),
    'pendingCleanupBytes', sum(case when stage in ('cleanup_pending','cleanup_processing')
      then s.known_bytes else 0 end)
  ) as totals
  from file_groups s
  left join owners o on o.owner_id = s.owner_id
  left join rooms r on r.room_id = s.room_id
  cross join lateral (values
    ('project','all'), ('buckets',s.bucket_group), ('scope',s.scope), ('stage',s.stage),
    ('owners',case when o.pos is null then 'unattributed' when o.pos <= 10 then 'rank'||o.pos else 'others' end),
    ('rooms',case when r.pos is null then 'unattributed' when r.pos <= 10 then 'rank'||r.pos else 'others' end)
  ) d(dimension,bucket)
  group by d.dimension, d.bucket
), dimensions as (
  select dimension, jsonb_object_agg(bucket, totals) as buckets
  from measures group by dimension
), summary as (
  select jsonb_object_agg(dimension, buckets) as report from dimensions
)
select jsonb_build_object(
  'observedAt', statement_timestamp(),
  'project', coalesce(report->'project'->'all',
    '{"objects":0,"knownBytes":0,"missingSizes":0,"sizeDifferences":0,"pendingCleanupBytes":0}'::jsonb),
  'readyWithoutObject', (select count(*) from observed where not present and stage = 'ready'),
  'buckets', coalesce(report->'buckets','{}'::jsonb),
  'scope', coalesce(report->'scope','{}'::jsonb),
  'stage', coalesce(report->'stage','{}'::jsonb),
  'owners', coalesce(report->'owners','{}'::jsonb),
  'rooms', coalesce(report->'rooms','{}'::jsonb)
) from summary;
rollback;
