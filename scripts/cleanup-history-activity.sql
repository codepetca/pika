-- Private operator report, one result for the last 14 complete Toronto days.
-- Read the scheduler ledger only. Manual runs never fill a scheduled gap.
begin read only;
set local statement_timeout = '5s';
set local lock_timeout = '1s';
set local timezone = 'America/Toronto';
set local datestyle = 'ISO, YMD';
set local row_security = off;

with days as (
  select current_date - n as day from generate_series(1, 14) as n
), runs as (
  select started_at::date as day, invocation_source, schedule, status,
    (metrics->>'expired_classrooms_scanned')::bigint as scanned,
    (metrics->>'assignment_history_deleted')::bigint as assignments,
    (metrics->>'test_history_deleted')::bigint as tests,
    (metrics->>'history_rows_deleted')::bigint as total
  from public.cleanup_history_cron_runs
  where started_at >= (current_date - 14)::timestamptz
    and started_at < current_date::timestamptz
    and job_name = 'cleanup-history'
), daily as (
  select days.day,
    count(*) filter (where invocation_source = 'manual') as manual_runs,
    count(*) filter (where invocation_source = 'vercel_cron') as scheduled_runs,
    count(*) filter (where invocation_source = 'vercel_cron'
      and schedule is distinct from '0 7 * * *') as wrong_schedule,
    count(*) filter (where invocation_source = 'vercel_cron' and status = 'failed') as failures,
    count(*) filter (where invocation_source = 'vercel_cron' and status = 'running') as running,
    count(*) filter (where invocation_source = 'vercel_cron' and status = 'skipped_overlap') as overlap_count,
    max(scanned) filter (where invocation_source = 'vercel_cron') as scanned,
    max(assignments) filter (where invocation_source = 'vercel_cron') as assignments,
    max(tests) filter (where invocation_source = 'vercel_cron') as tests,
    max(total) filter (where invocation_source = 'vercel_cron') as total
  from days left join runs using (day)
  group by days.day
), classified as (
  select *, case
    when scheduled_runs = 0 then 'missing'
    when scheduled_runs > 1 then 'multiple'
    when failures > 0 then 'failed'
    when running > 0 then 'running'
    when overlap_count > 0 then 'overlap'
    -- Match the ledger health check. A different cadence cannot establish coverage.
    when wrong_schedule > 0 then 'incomplete'
    when scanned is null or (assignments + tests = total) is not true
      or (scanned = 0 and total <> 0) then 'incomplete'
    when scanned = 0 then 'no_expired'
    when total = 0 then 'empty_scan'
    else 'removed'
  end as outcome
  from daily
)
select json_build_object(
  'version', 1,
  'through', current_date - 1,
  'days', json_agg(json_build_object(
    'day', day, 'outcome', outcome, 'scheduled', scheduled_runs, 'manual', manual_runs,
    'failed', failures, 'running', running, 'overlaps', overlap_count,
    'scanned', case when outcome in ('no_expired', 'empty_scan', 'removed') then scanned end,
    'assignments', case when outcome in ('no_expired', 'empty_scan', 'removed') then assignments end,
    'tests', case when outcome in ('no_expired', 'empty_scan', 'removed') then tests end
  ) order by day)
) as cleanup_history_activity
from classified;

rollback;
