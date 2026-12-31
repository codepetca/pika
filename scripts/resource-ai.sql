-- Private operator snapshot of retained work, never a billing ledger.
-- No content, account identifiers, provider names or model strings in output.
begin read only;
set local statement_timeout = '8s';
set local lock_timeout = '1s';
set local timezone = 'America/Toronto';
set local row_security = off;

with test_batches as (
  -- First collapse only identical evidence on the same test. Count those
  -- variants per request before DISTINCT ON keeps one row per request ID.
  -- If variants disagree, every row is inconsistent. Only the exclusion
  -- count uses that row, so it never matters which copy survives.
  select distinct on (r.request_id) t.classroom_id, r.requests, r.usage,
         count(*) over (partition by r.request_id) = 1
           and r.copies <= r.batch_size
           and r.request_id is not null as consistent
    from (
      select test_id, count(*) as copies,
             (ai_grading_provenance->>'batchSize')::numeric as batch_size,
             (ai_grading_provenance->>'providerRequestCount')::numeric as requests,
             ai_grading_provenance->'tokenUsage' as usage,
             ai_grading_provenance->>'gradingRequestId' as request_id
        from public.test_responses
        where ai_grading_provenance is not null
        group by test_id, ai_grading_provenance
    ) r join public.tests t on t.id = r.test_id
), grades as (
  select a.classroom_id, 'assignment' as kind,
         (d.ai_grading_provenance->>'providerRequestCount')::numeric as requests,
         d.ai_grading_provenance->'tokenUsage' as usage
    from public.assignment_docs d join public.assignments a on a.id = d.assignment_id
    where d.ai_grading_provenance is not null
  union all
  select classroom_id, 'test', requests, usage from test_batches where consistent
), usage_fields as (
  select classroom_id, kind, requests,
         (usage->>'inputTokens')::numeric as inputs,
         (usage->>'outputTokens')::numeric as outputs,
         (usage->>'totalTokens')::numeric as tokens
    from grades
), tasks as (
  select a.classroom_id, 'assignment' as kind, i.attempt_count
    from public.assignment_ai_grading_run_items i join public.assignments a on a.id = i.assignment_id
  union all
  select t.classroom_id, 'test', i.attempt_count
    from public.test_ai_grading_run_items i join public.tests t on t.id = i.test_id
), counters as (
  select classroom_id, kind || 'Requests' as metric, sum(requests) as n
    from usage_fields group by classroom_id, kind
  union all
  select classroom_id, kind || 'KnownTokens', sum(tokens)
    from usage_fields where requests > 0 and inputs + outputs = tokens group by classroom_id, kind
  union all
  select classroom_id, kind || 'UnknownUsage', count(*)
    from usage_fields where requests > 0 and (inputs + outputs = tokens) is not true group by classroom_id, kind
  union all
  select classroom_id, kind || 'Items', count(*) from tasks group by classroom_id, kind
  union all
  select classroom_id, kind || 'ExtraAttempts', sum(greatest(0, attempt_count - 1))
    from tasks group by classroom_id, kind
  union all
  select classroom_id, 'summaries', count(*) from public.log_summaries group by classroom_id
  union all
  select t.classroom_id, 'paperDrafts', count(*)
    from private.paper_writing_drafts d join private.paper_scan_batches b on b.id = d.batch_id
    join public.tests t on t.id = b.test_id
    where d.suggestion is not null group by t.classroom_id
), ranked as (
  select c.id, row_number() over (order by
      coalesce(sum(n) filter (where metric in ('assignmentRequests', 'testRequests')), 0) desc,
      coalesce(sum(n) filter (where metric in ('paperDrafts', 'summaries')), 0) desc,
      c.id) as position
    from counters m join public.classrooms c on c.id = m.classroom_id
    group by c.id
), grouped as (
  select case when grouping(r.position) = 1 then 'total'
              when r.position is null then 'unattributed'
              when r.position > 10 then 'remaining'
              else 'rank' || r.position end as bucket,
         m.metric, sum(m.n) as n
    from counters m left join ranked r on r.id = m.classroom_id
    group by grouping sets ((r.position, m.metric), (m.metric))
), combined as (
  select bucket, metric, sum(n) as n from grouped group by bucket, metric
), reports as (
  select bucket, jsonb_object_agg(metric, n) as metrics from combined group by bucket
)
select jsonb_build_object(
  'observedAt', statement_timestamp(),
  'excludedTestRequests', (select count(*) from test_batches where consistent is not true),
  'representedClassrooms', (select count(*) from ranked),
  'retained', coalesce((select jsonb_object_agg(bucket, metrics) from reports), '{}'::jsonb)
);
rollback;
