-- Operator only. Run with psql -XqAt -v ON_ERROR_STOP=1. No classroom identifiers leave Postgres.
begin read only;
set local statement_timeout = '8s';
set local lock_timeout = '1s';
set local timezone = 'UTC';
set local row_security = off;

with files as (
  select case bucket_id
    when 'submission-images' then 'submissionImages'
    when 'paper-test-scans' then 'paperScans'
    when 'test-documents' then 'testDocuments'
    when 'classroom-archives' then 'archives'
    else 'other' end as category,
    case when metadata->>'size' ~ '^[0-9]{1,16}$' then (metadata->>'size')::bigint end as bytes
  from storage.objects
), totals as (
  select category, count(*) as objects, count(*) - count(bytes) as missing,
    coalesce(sum(bytes), 0) as known_bytes from files group by category
)
select json_build_object(
  'observedAt', now(),
  'databaseBytes', pg_database_size(current_database()),
  'tableBytes', json_build_object(
    'assignmentHistory', pg_total_relation_size('public.assignment_doc_history'),
    'testHistory', pg_total_relation_size('public.test_attempt_history'),
    'archiveStaging', pg_total_relation_size('public.classroom_archive_restore_staging'),
    'attendanceInbox', pg_total_relation_size('public.attendance_integration_inbox')
  ),
  'files', coalesce((select json_object_agg(category, json_build_object(
    'objects', objects, 'missing', missing, 'knownBytes', known_bytes
  )) from totals), '{}'::json),
  'classrooms', (select json_build_object(
    'archived', count(*) filter (where archived_at is not null),
    'unarchived', count(*) filter (where archived_at is null),
    'withoutEnd', count(*) filter (where archived_at is null and end_date is null),
    'endedOver30Days', count(*) filter (where archived_at is null and
      end_date < (now() at time zone 'America/Toronto')::date - 30)
  ) from public.classrooms)
);
rollback;
