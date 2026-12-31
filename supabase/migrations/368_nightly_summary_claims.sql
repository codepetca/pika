begin;

-- One outstanding attempt per classroom and journal day. No journal text,
-- names, student identifiers or provider responses belong in this table.
create table private.nightly_summary_claims (
  classroom_id uuid not null references public.classrooms(id) on delete cascade,
  journal_date date not null,
  ticket uuid not null unique default gen_random_uuid(),
  claimed_at timestamptz not null default clock_timestamp(),
  started_at timestamptz,
  previous_id uuid,
  previous_at timestamptz,
  source_version bytea,
  primary key (classroom_id, journal_date),
  check ((previous_id is null) = (previous_at is null)),
  check ((started_at is null) = (source_version is null))
);
alter table private.nightly_summary_claims enable row level security;
revoke all on private.nightly_summary_claims from public, anon, authenticated, service_role;

create function public.claim_nightly_summary_v1(p_room uuid, p_day date, p_previous jsonb)
returns uuid language plpgsql security definer set search_path = ''
set lock_timeout = '500ms' as $$
declare
  token uuid;
  observed_id uuid := (p_previous->>'id')::uuid;
  observed_at timestamptz := (p_previous->>'generated_at')::timestamptz;
begin
  if p_day >= (clock_timestamp() at time zone 'America/Toronto')::date or
     (p_previous is distinct from '{}'::jsonb and (observed_id is null or observed_at is null))
  then return null; end if;

  insert into private.nightly_summary_claims as c (classroom_id,journal_date,previous_id,previous_at)
  values (p_room,p_day,observed_id,observed_at)
  on conflict (classroom_id,journal_date) do update
    set ticket=excluded.ticket, claimed_at=clock_timestamp(),
        previous_id=excluded.previous_id, previous_at=excluded.previous_at
    where c.started_at is null and c.claimed_at <= clock_timestamp()-interval '75 seconds'
  returning ticket into token;
  if token is null then return null; end if;

  -- Check after taking the slot, including when a peer finished while we waited.
  if not exists (select from public.classrooms c join public.class_days d on d.classroom_id=c.id
      where c.id=p_room and c.archived_at is null and p_day between c.start_date and c.end_date
      and d.date=p_day and d.is_class_day)
    or (select s.id from public.log_summaries s where s.classroom_id=p_room and s.date=p_day) is distinct from observed_id
    or (select s.generated_at from public.log_summaries s where s.classroom_id=p_room and s.date=p_day) is distinct from observed_at
  then
    delete from private.nightly_summary_claims where ticket=token;
    return null;
  end if;
  return token;
end $$;

-- Resolve the actual enrolled entry versions under the same eligibility
-- rules on both sides of the provider call. Never persist the entry map.
create function private.nightly_summary_versions(p_room uuid, p_day date)
returns jsonb language plpgsql set search_path = '' set timezone = 'UTC' as $$
declare
  versions jsonb;
begin
  -- Serialize with student purge and archive revision triggers only for the
  -- short RPC. Read source versions in a fresh statement after acquiring both.
  if not public.classroom_purge_try_lock(p_room) then return null; end if;
  perform 1 from public.classrooms where id=p_room for key share;
  if not found then return null; end if;
  perform 1 from public.classroom_archive_revisions where classroom_id=p_room for update;
  if not found or exists(select from public.student_purge_fences where classroom_id=p_room)
    then return null; end if;
  select jsonb_object_agg(e.id::text,e.updated_at) into versions
  from public.entries e
  join public.classrooms c on c.id=e.classroom_id
  where e.classroom_id=p_room and e.date=p_day
    and c.archived_at is null and p_day between c.start_date and c.end_date
    and exists (select from public.class_days d where d.classroom_id=c.id and d.date=p_day and d.is_class_day)
    and exists (select from public.classroom_enrollments m where m.classroom_id=c.id and m.student_id=e.student_id);
  -- NULL means validation was unavailable, including a busy operation lock.
  -- An empty map means we checked and found no eligible entries.
  return coalesce(versions,'{}'::jsonb);
end $$;
revoke all on function private.nightly_summary_versions(uuid,date) from public, anon, authenticated, service_role;

create function public.start_nightly_summary_v1(p_ticket uuid, p_versions jsonb)
returns boolean language plpgsql security definer set search_path = ''
set lock_timeout = '500ms' set timezone = 'UTC' as $$
declare
  job private.nightly_summary_claims%rowtype;
  versions jsonb;
begin
  select * into job from private.nightly_summary_claims
    where ticket=p_ticket and started_at is null for update;
  if not found then return false; end if;
  versions := private.nightly_summary_versions(job.classroom_id,job.journal_date);
  if versions is null or versions = '{}'::jsonb or jsonb_typeof(p_versions) is distinct from 'object'
    or versions is distinct from (
      select jsonb_object_agg(key,value::timestamptz) from jsonb_each_text(p_versions))
    or (select s.id from public.log_summaries s
        where s.classroom_id=job.classroom_id and s.date=job.journal_date) is distinct from job.previous_id
    or (select s.generated_at from public.log_summaries s
        where s.classroom_id=job.classroom_id and s.date=job.journal_date) is distinct from job.previous_at
  then return false; end if;

  -- After this transition, expiry alone can never authorize a second send.
  update private.nightly_summary_claims
    set started_at=clock_timestamp(), source_version=sha256(convert_to(versions::text,'UTF8'))
    where ticket=p_ticket and started_at is null and claimed_at > clock_timestamp()-interval '75 seconds';
  return found;
end $$;

create function public.save_nightly_summary_v1(p_ticket uuid, p_result jsonb)
returns boolean language plpgsql security definer set search_path = ''
set lock_timeout = '500ms' set timezone = 'UTC' as $$
declare
  job private.nightly_summary_claims%rowtype;
  versions jsonb;
  n integer;
  latest timestamptz;
  accepted boolean := false;
begin
  select * into job from private.nightly_summary_claims
    where ticket=p_ticket and started_at is not null for update;
  if not found then return false; end if;
  versions := private.nightly_summary_versions(job.classroom_id,job.journal_date);
  -- An unverified source may be identical. Keep the dispatched hold.
  if versions is null then return false; end if;
  if sha256(convert_to(versions::text,'UTF8')) = job.source_version then
    select count(*),max(value::timestamptz) into n,latest from jsonb_each_text(versions);
    -- Never overwrite a competing insert or recreate a deleted checkpoint.
    if job.previous_id is null then
      insert into public.log_summaries (classroom_id,date,summary_items,initials_map,
        entry_count,entries_updated_at,model,generated_at)
      values (job.classroom_id,job.journal_date,p_result->'summary_items',p_result->'initials_map',
        n,latest,p_result->>'model',clock_timestamp())
      on conflict (classroom_id,date) do nothing;
    else
      update public.log_summaries set summary_items=p_result->'summary_items',
          initials_map=p_result->'initials_map',entry_count=n,entries_updated_at=latest,
          model=p_result->>'model',generated_at=clock_timestamp()
        where classroom_id=job.classroom_id and date=job.journal_date
          and id=job.previous_id and generated_at=job.previous_at;
    end if;
    accepted := found;
  end if;
  -- A known response has settled, even if its source changed. A lost
  -- response never reaches this transaction and remains under review.
  delete from private.nightly_summary_claims where ticket=p_ticket;
  return accepted;
end $$;

revoke all on function public.claim_nightly_summary_v1(uuid,date,jsonb) from public, anon, authenticated;
revoke all on function public.start_nightly_summary_v1(uuid,jsonb) from public, anon, authenticated;
revoke all on function public.save_nightly_summary_v1(uuid,jsonb) from public, anon, authenticated;
grant execute on function public.claim_nightly_summary_v1(uuid,date,jsonb) to service_role;
grant execute on function public.start_nightly_summary_v1(uuid,jsonb) to service_role;
grant execute on function public.save_nightly_summary_v1(uuid,jsonb) to service_role;

commit;
