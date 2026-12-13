begin;

-- Only opted-in tests need a row. Keep this outside the Test authoring and
-- archive payloads so copies and newly issued Tests always default to off.
create table private.paper_test_review_settings (
  test_id uuid primary key references public.tests(id) on delete cascade
);
alter table private.paper_test_review_settings enable row level security;
revoke all on table private.paper_test_review_settings from public, anon, authenticated, service_role;

create function public.paper_test_review_v1(
  p_actor_id uuid, p_test_id uuid, p_actor_mode text, p_audience text, p_enabled boolean default null,
  p_expected_attempt_id uuid default null, p_require_return boolean default false
) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  t public.tests;
  c public.classrooms;
  has_paper boolean;
  own_paper boolean;
  current_attempt_id uuid;
  released boolean;
  enabled boolean;
begin
  if p_actor_id is null or p_test_id is null or
     p_actor_mode is null or p_actor_mode not in ('existing', 'shared') or
     p_audience is null or p_audience not in ('teacher', 'student') or
     p_require_return is null or
     (p_audience = 'teacher' and (p_expected_attempt_id is not null or p_require_return)) or
     (p_audience = 'student' and p_enabled is not null) then
    raise exception using errcode = 'PT400', message = 'Invalid paper review request';
  end if;

  if p_enabled is not null then
    -- Lock the authority rows through commit. The Test row serializes opposite
    -- writes even when no settings row exists yet.
    select x.* into c from public.classrooms x join public.tests test on test.classroom_id = x.id
      where test.id = p_test_id and x.teacher_id = p_actor_id for share of x;
    select x.* into t from public.tests x where x.id = p_test_id and x.classroom_id = c.id for no key update;
    perform 1 from public.users where id = p_actor_id and (p_actor_mode = 'shared' or role = 'teacher') for share;
  else
    select * into t from public.tests where id = p_test_id;
    select * into c from public.classrooms where id = t.classroom_id;
    perform 1 from public.users where id = p_actor_id and (p_actor_mode = 'shared' or role = p_audience);
  end if;

  if not found or t.id is null or c.id is null or c.archived_at is not null or
     (p_audience = 'teacher' and c.teacher_id is distinct from p_actor_id) or
     (p_audience = 'student' and (c.teacher_id = p_actor_id or
       not exists (select 1 from public.classroom_enrollments where classroom_id = c.id and student_id = p_actor_id))) then
    raise exception using errcode = 'PT403', message = 'Paper review unavailable';
  end if;

  if p_audience = 'student' then
    -- Resolve the current attempt, its receipt and its release in one snapshot.
    -- A retired scan leaves the receipt, whereas deleting an attempt removes it.
    select a.id, receipt.attempt_id is not null, setting.test_id is not null,
      a.returned_at is not null and
        (current_test.status = 'closed' or (current_test.status = 'active' and availability.state = 'closed'))
      into current_attempt_id, own_paper, enabled, released
      from public.tests current_test
      left join public.test_attempts a on a.test_id = current_test.id and a.student_id = p_actor_id
      left join public.test_student_availability availability on availability.test_id = current_test.id
        and availability.student_id = p_actor_id
      left join private.test_paper_submissions receipt on receipt.attempt_id = a.id
        and receipt.test_id = current_test.id and receipt.student_id = p_actor_id
      left join private.paper_test_review_settings setting on setting.test_id = current_test.id
      where current_test.id = t.id and current_test.classroom_id = c.id;
    if (p_expected_attempt_id is not null and current_attempt_id is distinct from p_expected_attempt_id)
       or (p_require_return and (p_expected_attempt_id is null or released is distinct from true)) then
      raise exception using errcode = 'PT409', message = 'Test attempt or release changed';
    end if;
    if not found then
      raise exception using errcode = 'PT403', message = 'Paper review unavailable';
    end if;
    -- Online attempts retain the caller's existing Test authority and lifecycle.
    if not own_paper then
      return jsonb_build_object('mode', 'online');
    end if;
  end if;

  if t.blueprint_archived_at is not null or
     (p_audience = 'student' and c.feature_visibility->'tests' = 'false'::jsonb) then
    raise exception using errcode = 'PT403', message = 'Paper review unavailable';
  end if;
  if exists (select 1 from public.classroom_purge_fences where classroom_id = c.id) or
     exists (select 1 from public.student_purge_fences where classroom_id = c.id) or
     coalesce(public.is_classroom_archive_maintenance_mode('restore'), false) or
     coalesce(public.is_classroom_archive_maintenance_mode('compaction'), false) then
    raise exception using errcode = 'PT409', message = 'Classroom maintenance in progress';
  end if;

  if p_audience = 'student' then
    return jsonb_build_object('mode', case when enabled then 'review' else 'marks' end);
  end if;

  select exists (select 1 from private.paper_test_forms where test_id = t.id)
      or exists (select 1 from private.test_paper_submissions where test_id = t.id)
    into has_paper;
  if p_enabled is true then
    if not has_paper then
      raise exception using errcode = 'PT409', message = 'Paper review requires an issued form or paper submission';
    end if;
    insert into private.paper_test_review_settings (test_id) values (t.id) on conflict (test_id) do nothing;
  elsif p_enabled is false then
    delete from private.paper_test_review_settings where test_id = t.id;
  end if;

  select exists (select 1 from private.paper_test_review_settings where test_id = t.id) into enabled;
  return jsonb_build_object('enabled', enabled, 'has_paper', has_paper);
end;
$$;
revoke all on function public.paper_test_review_v1(uuid,uuid,text,text,boolean,uuid,boolean) from public, anon, authenticated;
grant execute on function public.paper_test_review_v1(uuid,uuid,text,text,boolean,uuid,boolean) to service_role;

create or replace function public.paper_test_submission_scan_v1(
  p_test_id uuid, p_student_id uuid, p_actor_id uuid, p_actor_mode text, p_audience text
) returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  t public.tests;
  c public.classrooms;
  a public.test_attempts;
  available text;
  binding jsonb;
begin
  if p_test_id is null or p_student_id is null or p_actor_id is null or
     p_audience is null or p_audience not in ('teacher','student') or
     p_actor_mode is null or p_actor_mode not in ('shared','existing') then
    raise exception using errcode='PT400', message='Invalid scan request';
  end if;
  select * into t from public.tests where id=p_test_id;
  select * into c from public.classrooms where id=t.classroom_id;
  if c.id is null or c.archived_at is not null or t.blueprint_archived_at is not null or
     not exists(select 1 from public.users where id=p_actor_id and (p_actor_mode='shared' or role=p_audience)) or
     not exists(select 1 from public.classroom_enrollments where classroom_id=c.id and student_id=p_student_id) or
     (p_audience='teacher' and p_actor_id<>c.teacher_id) or
     (p_audience='student' and (p_actor_id<>p_student_id or p_actor_id=c.teacher_id or
       c.feature_visibility->'tests' = 'false'::jsonb)) then
    raise exception using errcode='PT403', message='Scan unavailable';
  end if;
  if exists(select 1 from public.classroom_purge_fences where classroom_id=c.id) or
     exists(select 1 from public.student_purge_fences where classroom_id=c.id) or
     coalesce(public.is_classroom_archive_maintenance_mode('restore'),false) or
     coalesce(public.is_classroom_archive_maintenance_mode('compaction'),false) then
    raise exception using errcode='PT409', message='Classroom maintenance in progress';
  end if;
  select * into a from public.test_attempts where test_id=t.id and student_id=p_student_id;
  if p_audience='student' then
    select state into available from public.test_student_availability where test_id=t.id and student_id=p_student_id;
    -- Paper imports create submitted attempts. Apply both release paths from Test results:
    -- a closed Test or an individually closed student on an active Test.
    if not coalesce(a.is_submitted,false) or a.returned_at is null or
       (t.status <> 'closed' and (t.status <> 'active' or available is distinct from 'closed')) then
      raise exception using errcode='PT403', message='Scan unavailable';
    end if;
    if not exists (select 1 from private.paper_test_review_settings where test_id = t.id) then
      return null;
    end if;
  end if;
  select jsonb_build_object('attemptId',s.attempt_id,'sha256',b.sha256,
                            'storagePath',o.storage_path,'pageOrdinals',s.page_ordinals) into binding
    from private.test_paper_submissions s
    join private.paper_scan_batches b on b.id=s.batch_id and b.test_id=s.test_id
    join public.managed_storage_objects o on o.id=b.managed_object_id
      and o.classroom_id=c.id and o.resource_type='paper_scan_test' and o.resource_id=t.id
      and o.storage_bucket='paper-test-scans' and o.content_sha256=b.sha256 and o.status='ready'
    where s.test_id=t.id and s.student_id=p_student_id and s.attempt_id=a.id;
  if binding is not null and p_audience = 'student' then
    return binding || jsonb_build_object('reviewEnabled', true);
  end if;
  return binding;
end;
$$;
commit;
