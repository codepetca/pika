begin;

-- The observation belongs to one live claim. A later takeover changes the
-- lease. Finishing, releasing and expiring drafts keep their existing rules.
alter table private.paper_writing_drafts add column observed_lease uuid;

-- One row per participating classroom owner and one shared row (null).
-- No pupil, classroom, test, answer or provider details in this rollup.
create table private.paper_usage_windows (
  teacher_id uuid references public.users(id) on delete cascade,
  local_day date not null,
  suggestions bigint not null check (suggestions > 0),
  unique nulls not distinct (teacher_id)
);
alter table private.paper_usage_windows enable row level security;
revoke all on private.paper_usage_windows from public, anon, authenticated, service_role;
create index paper_usage_windows_day on private.paper_usage_windows(local_day);

create function public.observe_paper_usage_v1(
  p_test_id uuid, p_batch_id uuid, p_version integer, p_fingerprint text, p_lease uuid
) returns jsonb language plpgsql security definer set search_path = ''
set lock_timeout = '250ms' as $$
declare
  sponsor uuid;
  observed uuid;
  today date;
  owner_count bigint;
  shared_count bigint;
begin
  -- Only the stable key claimed by the authorized review service is submitted.
  -- Never accept a sponsor, cost, time or bucket supplied by the caller.
  select c.teacher_id, d.observed_lease into sponsor, observed
    from private.paper_writing_drafts d
    join private.paper_scan_batches b on b.id=d.batch_id
    join public.tests t on t.id=b.test_id
    join public.classrooms c on c.id=t.classroom_id
    where d.batch_id=p_batch_id and d.fingerprint=p_fingerprint
      and d.lease=p_lease and d.suggestion is null
      and d.started_at >= clock_timestamp() - interval '6 minutes'
      and b.version=p_version and b.test_id=p_test_id and c.archived_at is null
    for update of d;
  if sponsor is null then
    raise exception using errcode='PT409',message='paper_usage_stale';
  end if;
  if observed=p_lease then
    return jsonb_build_object('recorded',false);
  end if;

  -- Serialize the two counters across workers. Read the day after waiting
  -- so a late request cannot roll a newer window backwards.
  perform pg_catalog.pg_advisory_xact_lock(364, 1);
  today := (clock_timestamp() at time zone 'America/Toronto')::date;
  update private.paper_writing_drafts set observed_lease=p_lease
    where batch_id=p_batch_id and fingerprint=p_fingerprint and lease=p_lease;

  with counts as (
    insert into private.paper_usage_windows as w(teacher_id,local_day,suggestions)
      values (sponsor,today,1),(null,today,1)
    on conflict (teacher_id) do update set local_day=excluded.local_day,
      suggestions=case when w.local_day=today then w.suggestions+1 else 1 end
    where w.local_day<=today
    returning teacher_id,suggestions
  )
  select max(suggestions) filter(where teacher_id is not null),
         max(suggestions) filter(where teacher_id is null)
    into owner_count,shared_count from counts;
  if owner_count is null or shared_count is null then
    raise exception using errcode='PT409',message='paper_usage_clock';
  end if;

  -- Bound maintenance on the request path. No scheduled scan of classrooms.
  delete from private.paper_usage_windows where teacher_id in (
    select teacher_id from private.paper_usage_windows
    where local_day<today order by local_day limit 32
  );
  return jsonb_build_object('recorded',true,'ownerCount',owner_count,'sharedCount',shared_count);
end;
$$;
revoke all on function public.observe_paper_usage_v1(uuid,uuid,integer,text,uuid)
  from public, anon, authenticated, service_role;
grant execute on function public.observe_paper_usage_v1(uuid,uuid,integer,text,uuid) to service_role;
comment on function public.observe_paper_usage_v1(uuid,uuid,integer,text,uuid)
  is 'Observe fresh paper suggestion claims across rooms. Never authorizes access, spending or provider dispatch.';

commit;
