-- Private operator report. Measure retained JSON column bytes on the source
-- rows. Never project the values, keys, document IDs or author identities.
begin read only;
set local statement_timeout = '5s';
set local lock_timeout = '1s';
set local timezone = 'America/Toronto';
set local row_security = off;

with history as (
  select a.classroom_id, true as assignment, h.created_at, h.trigger = 'submit' as submitted,
         coalesce(pg_column_size(h.patch), 0)::bigint as patch_bytes,
         coalesce(pg_column_size(h.snapshot), 0)::bigint as snapshot_bytes
    from public.assignment_doc_history h
    left join public.assignment_docs d on d.id = h.assignment_doc_id
    left join public.assignments a on a.id = d.assignment_id
  union all
  select t.classroom_id, false, h.created_at, h.trigger = 'submit',
         coalesce(pg_column_size(h.patch), 0)::bigint,
         coalesce(pg_column_size(h.snapshot), 0)::bigint
    from public.test_attempt_history h
    left join public.test_attempts a on a.id = h.test_attempt_id
    left join public.tests t on t.id = a.test_id
), rooms as (
  select classroom_id, count(*) as rows,
         sum(bytes) as bytes, sum(snapshot_bytes) as snapshots,
         sum(case when assignment then bytes else 0 end) as assignments,
         sum(case when submitted then bytes else 0 end) as submissions,
         sum(case when created_at >= current_date - 7 and created_at < current_date then bytes else 0 end) as recent,
         sum(case when created_at >= current_date - 14 and created_at < current_date - 7 then bytes else 0 end) as prior,
         count(*) filter (where assignment and submitted) as kept_rows,
         sum(case when assignment and submitted then bytes else 0 end) as kept_bytes,
         count(*) filter (where not (assignment and submitted)
           and created_at >= statement_timestamp() - interval '168 hours'
           and created_at <= statement_timestamp()) as recent_review,
         count(*) filter (where bytes = 0) as missing,
         count(*) filter (where created_at is null or created_at > statement_timestamp()) as bad_times
    from (select *, patch_bytes + snapshot_bytes as bytes from history) as revisions
    group by classroom_id
), scoped as (
  select r.*, c.id as room_id, c.teacher_id, c.end_date,
         case when c.id is null then 'unattributed'
              when c.archived_at is not null then 'archived'
              when c.end_date is null then 'undated'
              when c.end_date < current_date - 30 then 'ended' else 'currentOrRecent' end as state,
         -- Stored assignment only. Never turn a legacy key into a public price or plan.
         case when c.teacher_id is null then 'unattributed'
              when p.subject_user_id is null then 'unassigned'
              when p.management_source in ('legacy', 'trial', 'billing')
               and p.plan_key in ('free', 'basic', 'plus', 'pro')
                then p.management_source || '_' || p.plan_key
              else 'unknown' end as plan
    from rooms r left join public.classrooms c on c.id = r.classroom_id
    left join public.account_plans p on p.subject_user_id = c.teacher_id
), past_term as (
  -- The end-date filter also covers archives. The assignment submit
  -- exception does not apply to test history. Count only, never delete.
  select jsonb_build_object(
    'keptAssignmentRows', coalesce(sum(kept_rows), 0),
    'keptAssignmentBytes', coalesce(sum(kept_bytes), 0),
    'otherAssignmentBytes', coalesce(sum(assignments - kept_bytes), 0),
    'testBytes', coalesce(sum(bytes - assignments), 0),
    'testSubmitBytes', coalesce(sum(submissions - kept_bytes), 0),
    'reviewRows', coalesce(sum(rows - kept_rows), 0),
    'recentReviewRows', coalesce(sum(recent_review), 0)
  ) as metrics from scoped where end_date < current_date - 30
), room_ranks as (
  select room_id, row_number() over (order by bytes desc, room_id) as pos
    from scoped where room_id is not null
), owner_ranks as (
  -- A new or archived classroom must not reset the owner's retained usage.
  select teacher_id, row_number() over (order by sum(bytes) desc, teacher_id) as pos
    from scoped where teacher_id is not null group by teacher_id
), buckets as (
  select s.*, b.dimension, b.bucket
    from scoped s
    left join room_ranks r on r.room_id = s.room_id
    left join owner_ranks o on o.teacher_id = s.teacher_id
    cross join lateral (values
      ('project', 'all'), ('states', s.state), ('plans', s.plan),
      ('rooms', case when r.pos is null then 'unattributed' when r.pos <= 10 then 'rank' || r.pos else 'others' end),
      ('owners', case when o.pos is null then 'unattributed' when o.pos <= 10 then 'rank' || o.pos else 'others' end)
    ) b(dimension, bucket)
), counts as (
  select dimension, bucket, jsonb_build_object(
    'rows', sum(rows), 'bytes', sum(bytes), 'assignmentBytes', sum(assignments),
    'snapshotBytes', sum(snapshots), 'submissionBytes', sum(submissions),
    'recentBytes', sum(recent), 'priorBytes', sum(prior),
    'missingRows', sum(missing), 'invalidTimes', sum(bad_times)
  ) as metrics from buckets group by dimension, bucket
), reports as (
  select dimension, jsonb_object_agg(bucket, metrics) as groups from counts group by dimension
)
select jsonb_build_object(
  'observedAt', statement_timestamp(),
  'pastTerm', (select metrics from past_term),
  'historyRows', (select coalesce(sum(rows), 0) from rooms),
  'report', coalesce(jsonb_object_agg(dimension, groups), '{}'::jsonb)
) from reports;
rollback;
