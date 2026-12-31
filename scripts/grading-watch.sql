-- Operator-only snapshot. Group work inside Postgres. Never export identities.
begin read only;
set local statement_timeout = '8s';
set local lock_timeout = '1s';
set local timezone = 'UTC';
set local row_security = off;

with bounds as (
  select statement_timestamp() as at_time
), items as (
  select 'assignments' as feature, i.assignment_id as task, i.student_id as target,
         i.created_at, i.updated_at, i.attempt_count, r.worker_contract_version = 1 as metered
    from public.assignment_ai_grading_run_items i
    join public.assignment_ai_grading_runs r on r.id = i.run_id
  union all
  select 'tests', i.test_id, i.response_id, i.created_at, i.updated_at, i.attempt_count, false
    from public.test_ai_grading_run_items i
), cohorts as (
  select feature, task, target, attempt_count, metered,
         created_at >= at_time - interval '1 hour' and created_at < at_time as recent,
         created_at >= at_time - interval '169 hours' and created_at < at_time - interval '168 hours' as prior,
         updated_at >= at_time - interval '1 hour' and updated_at < at_time as touched
    from items cross join bounds
    where (created_at >= at_time - interval '1 hour' and created_at < at_time)
       or (created_at >= at_time - interval '169 hours' and created_at < at_time - interval '168 hours')
       or (updated_at >= at_time - interval '1 hour' and updated_at < at_time)
), per_target as (
  select feature, task, target,
         count(*) filter (where recent) as created,
         count(*) filter (where prior) as comparison,
         count(*) filter (where recent and metered is not true) as outside_meter,
         count(*) filter (where touched) as touched_items,
         count(*) filter (where touched and metered is not true) as touched_outside_meter,
         sum(attempt_count) filter (where touched) as attempts
    from cohorts group by feature, task, target
), per_task as (
  -- Count attempts per target before collapsing them. Only tasks with a
  -- repeated target need a classroom lookup. Pool the rest in one null group.
  select feature, case when attempts >= 5 then task end as repeated_task,
         sum(created) as created, sum(comparison) as comparison,
         sum(outside_meter) as outside_meter, sum(touched_items) as touched_items,
         sum(touched_outside_meter) as touched_outside_meter,
         sum(attempts) as attempts, max(attempts) as peak,
         count(*) filter (where attempts >= 5) as repeats
    from per_target
   group by feature, case when attempts >= 5 then task end
), task_rooms as (
  select p.*, coalesce(a.classroom_id, t.classroom_id) as room_id
    from per_task p
    left join public.assignments a on a.id = case when p.feature = 'assignments' then p.repeated_task end
    left join public.tests t on t.id = case when p.feature = 'tests' then p.repeated_task end
), owner_counts as (
  -- One current owner per room. Deduplicate across both queues before
  -- counting rooms per owner. Never join this grouping to the quota ledger.
  select count(*) as rooms
    from (select distinct room_id from task_rooms where repeats > 0) r
    join public.classrooms c on c.id = r.room_id
   group by c.teacher_id
), reach as (
  select jsonb_build_object(
    'classrooms', coalesce(sum(rooms), 0),
    'owners', count(*),
    'peakClassroomsPerOwner', coalesce(max(rooms), 0)
  ) as metrics from owner_counts
), queues as (
  select f.feature, jsonb_build_object(
    'created', coalesce(sum(created), 0),
    'comparison', coalesce(sum(comparison), 0),
    'outsideMeter', coalesce(sum(outside_meter), 0),
    'touchedOutsideMeter', coalesce(sum(touched_outside_meter), 0),
    'touchedItems', coalesce(sum(touched_items), 0),
    'attempts', coalesce(sum(attempts), 0),
    'peakAttemptsPerTarget', coalesce(max(peak), 0),
    'repeatedTargets', coalesce(sum(repeats), 0),
    'repeatedClassrooms', count(distinct p.room_id)
  ) as metrics
    from (values ('assignments'), ('tests')) f(feature)
    left join task_rooms p using (feature)
   group by f.feature
), reserved as (
  -- Mirror the live admission calculation across entitlement revisions.
  -- Expired holds are reported separately. Observation never releases them.
  select subject_user_id,
    sum(units) filter (where status = 'settled' or (status = 'reserved' and expires_at > at_time)) as used,
    count(*) filter (where status = 'reserved' and expires_at > at_time) as open_holds,
    count(*) filter (where status = 'reserved' and expires_at <= at_time) as expired
  from public.feature_usage_reservations cross join bounds
  where feature_key = 'grading.ai' group by subject_user_id
), eligible as (
  select subject_user_id, quota_limit
    from public.effective_feature_entitlements cross join bounds
    where feature_key = 'grading.ai' and enabled and starts_at <= at_time
      and (expires_at is null or expires_at > at_time)
), owners as (
  select e.subject_user_id is not null as active, e.quota_limit,
         r.open_holds, coalesce(r.used,0) as used, coalesce(r.expired,0) as expired,
         floor(10000::numeric * coalesce(r.used,0) / nullif(e.quota_limit,0)) as basis_points
    from eligible e full join reserved r using (subject_user_id)
), ledger as (
  select jsonb_build_object(
    'limitedOwners', count(*) filter (where quota_limit > 0),
    'uncappedOwners', count(*) filter (where active and quota_limit is null),
    'zeroLimitWithUsage', count(*) filter (where quota_limit = 0 and used > 0),
    'holdsWithoutEntitlement', coalesce(sum(open_holds) filter (where not active),0),
    'expiredHolds', coalesce(sum(expired),0),
    'peakBasisPoints', max(basis_points),
    'ownersAtOrAbove', jsonb_build_object(
      'review', count(*) filter (where basis_points >= 8000),
      'high', count(*) filter (where basis_points >= 9000),
      'critical', count(*) filter (where basis_points >= 9500)
    )
  ) as metrics from owners
)
select jsonb_build_object('observedAt', at_time, 'ledger', ledger.metrics,
  'repeatReach', reach.metrics,
  'queues', (select jsonb_object_agg(feature,metrics) from queues))
from bounds cross join ledger cross join reach;
rollback;
