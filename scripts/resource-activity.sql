-- Private operator diagnostic. Count retained events over two full Toronto weeks
-- ending at today's local midnight. A rank is meaningful within this result only.
begin read only;
set local statement_timeout = '8s';
set local lock_timeout = '1s';
set local timezone = 'America/Toronto';
set local row_security = off;

with bounds as (
  select (current_date - 14)::timestamptz as first_day,
         (current_date - 7)::timestamptz as middle_day,
         current_date::timestamptz as end_day
), events as (
  select a.classroom_id, h.created_at as at_time, 'assignment' as kind
    from public.assignment_doc_history h
    join public.assignment_docs d on d.id = h.assignment_doc_id
    join public.assignments a on a.id = d.assignment_id
  union all
  select t.classroom_id, h.created_at, 'test'
    from public.test_attempt_history h
    join public.test_attempts a on a.id = h.test_attempt_id
    join public.tests t on t.id = a.test_id
  union all
  select classroom_id, created_at, 'entry' from public.entries
  union all
  select t.classroom_id, f.created_at, 'focus'
    from public.test_focus_events f join public.tests t on t.id = f.test_id
), counts as (
  select e.classroom_id, grouping(e.classroom_id) as is_total, e.at_time >= b.middle_day as recent,
         count(*) filter (where kind = 'assignment') as assignment_count,
         count(*) filter (where kind = 'test') as test_count,
         count(*) filter (where kind = 'entry') as entry_count,
         count(*) filter (where kind = 'focus') as focus_count,
         count(*) as records
    from events e cross join bounds b
    where e.at_time >= b.first_day and e.at_time < b.end_day
    group by grouping sets ((e.classroom_id, e.at_time >= b.middle_day), (e.at_time >= b.middle_day))
), pairs as (
  select classroom_id, is_total, sum(records) filter (where recent) as recent_records,
         jsonb_object_agg(case when recent then 'current' else 'previous' end, jsonb_build_object(
           'assignmentRevisions', assignment_count, 'testRevisions', test_count,
           'entries', entry_count, 'focusEvents', focus_count
         )) as weeks
    from counts group by classroom_id, is_total
), defaults as (
  select jsonb_build_object('assignmentRevisions', 0, 'testRevisions', 0, 'entries', 0, 'focusEvents', 0) as zero
), empty_periods as (
  select jsonb_build_object('previous', zero, 'current', zero) as weeks from defaults
), leaders as (
  select p.recent_records, p.classroom_id, d.weeks || p.weeks ||
         jsonb_build_object('archived', c.archived_at is not null) as summary
    from pairs p join public.classrooms c on c.id = p.classroom_id
    cross join empty_periods d
    where p.recent_records > 0
    order by p.recent_records desc, p.classroom_id limit 10
)
select jsonb_build_object(
  'previousStart', b.first_day, 'currentStart', b.middle_day, 'endExclusive', b.end_day,
  'classrooms', (select count(*) from public.classrooms),
  'activeInSample', (select count(*) from pairs where classroom_id is not null and recent_records > 0),
  'totals', d.weeks || coalesce((select weeks from pairs where is_total = 1), '{}'::jsonb),
  'unattributed', d.weeks || coalesce((select weeks from pairs where is_total = 0 and classroom_id is null), '{}'::jsonb),
  'leaders', coalesce((select jsonb_agg(summary order by recent_records desc, classroom_id) from leaders), '[]'::jsonb)
) from bounds b cross join empty_periods d;
rollback;
