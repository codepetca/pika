-- Teacher-only Follow up. No historical inference, email delivery, or changes to marks.
begin;

create table public.teacher_follow_up_drafts (
  id uuid primary key default gen_random_uuid(),
  teacher_id uuid not null references public.users(id) on delete cascade,
  revision uuid not null,
  enrollment_ids uuid[] not null check (
    cardinality(enrollment_ids) between 1 and 300 and array_ndims(enrollment_ids) = 1
    and array_position(enrollment_ids, null) is null
  ),
  payload jsonb not null check (jsonb_typeof(payload) = 'object' and octet_length(payload::text) <= 65536),
  updated_at timestamptz not null default now()
);
create index teacher_follow_up_drafts_owner on public.teacher_follow_up_drafts(teacher_id,updated_at desc);
create index teacher_follow_up_drafts_targets on public.teacher_follow_up_drafts using gin(enrollment_ids);
alter table public.teacher_follow_up_drafts enable row level security;
revoke all on table public.teacher_follow_up_drafts from public,anon,authenticated,service_role;
grant select,insert,update,delete on table public.teacher_follow_up_drafts to service_role;

-- No message content or addresses in contact history. Each confirmation is one batch.
-- A compound primary key containing both foreign keys would make PostgREST
-- infer a second enrollment-to-user join and break existing roster embeds.
create table public.teacher_follow_up_contacts (
  id uuid primary key default gen_random_uuid(),
  teacher_id uuid not null references public.users(id) on delete cascade,
  enrollment_id uuid not null references public.classroom_enrollments(id) on delete cascade,
  batch_id uuid not null,
  audience text not null check (audience in ('student','guardian')),
  contacted_at timestamptz not null default now(),
  unique (teacher_id,batch_id,enrollment_id)
);
create index teacher_follow_up_contacts_recent on public.teacher_follow_up_contacts(enrollment_id,teacher_id,contacted_at desc);
alter table public.teacher_follow_up_contacts enable row level security;
revoke all on table public.teacher_follow_up_contacts from public,anon,authenticated,service_role;
grant select,insert,delete on table public.teacher_follow_up_contacts to service_role;

-- Serialize target checks with enrollment removal. A draft has one indivisible body,
-- so remove the entire draft if any intended enrollment is permanently removed.
create function private.guard_follow_up_targets_v1() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  targets uuid[];
  matches integer;
begin
  if tg_table_name = 'teacher_follow_up_contacts' then
    targets := array[new.enrollment_id];
  else
    targets := new.enrollment_ids;
  end if;
  perform 1 from public.classroom_enrollments e
    join public.classrooms c on c.id=e.classroom_id
    join public.users u on u.id=e.student_id
    where e.id=any(targets) and c.teacher_id=new.teacher_id and c.archived_at is null
      and u.role='student' and e.student_id<>new.teacher_id
    order by e.id for share of e,c;
  get diagnostics matches = row_count;
  if matches<>cardinality(targets) then
    raise exception using errcode='PT409',message='follow_up_targets_changed';
  end if;
  return new;
end;
$$;
revoke all on function private.guard_follow_up_targets_v1() from public,anon,authenticated,service_role;
create trigger follow_up_check_draft before insert or update on public.teacher_follow_up_drafts
  for each row execute function private.guard_follow_up_targets_v1();
create trigger follow_up_check_contact before insert on public.teacher_follow_up_contacts
  for each row execute function private.guard_follow_up_targets_v1();

create function private.remove_enrollment_follow_up_v1() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  delete from public.teacher_follow_up_drafts where enrollment_ids @> array[old.id];
  return old;
end;
$$;
revoke all on function private.remove_enrollment_follow_up_v1() from public,anon,authenticated,service_role;
create trigger follow_up_remove_drafts after delete on public.classroom_enrollments
  for each row execute function private.remove_enrollment_follow_up_v1();

-- Publication alone also leaves a test closed. Record actual access by enrollment
-- at open time so a selected sitting never marks every other student as absent.
create table public.teacher_follow_up_test_access (
  id uuid primary key default gen_random_uuid(),
  test_id uuid not null references public.tests(id) on delete cascade,
  enrollment_id uuid not null references public.classroom_enrollments(id) on delete cascade,
  unique(test_id,enrollment_id)
);
create index teacher_follow_up_test_access_enrollment on public.teacher_follow_up_test_access(enrollment_id);
alter table public.teacher_follow_up_test_access enable row level security;
revoke all on table public.teacher_follow_up_test_access from public,anon,authenticated,service_role;
grant select on table public.teacher_follow_up_test_access to service_role;

create function private.remember_follow_up_test_access_v1() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if tg_table_name = 'tests' then
    if new.status='draft' then
      delete from public.teacher_follow_up_test_access where test_id=new.id;
    else
      insert into public.teacher_follow_up_test_access(test_id,enrollment_id)
        select new.id,e.id from public.classroom_enrollments e
        where e.classroom_id=new.classroom_id and not exists (
          select 1 from public.test_student_availability a
          where a.test_id=new.id and a.student_id=e.student_id and a.state='closed')
        on conflict do nothing;
    end if;
  elsif tg_table_name = 'classroom_enrollments' then
    -- Joining an already-open sitting gives the new enrollment access too.
    insert into public.teacher_follow_up_test_access(test_id,enrollment_id)
      select t.id,new.id from public.tests t
      join public.classrooms c on c.id=t.classroom_id and c.archived_at is null
      left join public.test_student_availability a on a.test_id=t.id and a.student_id=new.student_id
      where t.classroom_id=new.classroom_id and t.status<>'draft' and t.blueprint_archived_at is null
        and coalesce(a.state,case when t.status='active' then 'open' else 'closed' end)='open'
      on conflict do nothing;
  else
    insert into public.teacher_follow_up_test_access(test_id,enrollment_id)
      select t.id,e.id from public.tests t
      join public.classroom_enrollments e on e.classroom_id=t.classroom_id
      where t.id=new.test_id and t.status<>'draft' and e.student_id=new.student_id
      on conflict do nothing;
  end if;
  return new;
end;
$$;
revoke all on function private.remember_follow_up_test_access_v1() from public,anon,authenticated,service_role;
-- In particular do not record draft -> active -> closed inside publication.
create trigger follow_up_class_access after update of status on public.tests
  for each row when ((old.status='closed' and new.status='active') or new.status='draft')
  execute function private.remember_follow_up_test_access_v1();
create trigger follow_up_selected_access after insert or update of state on public.test_student_availability
  for each row when (new.state='open') execute function private.remember_follow_up_test_access_v1();

create trigger follow_up_join_access after insert on public.classroom_enrollments
  for each row execute function private.remember_follow_up_test_access_v1();

-- Lock the exact reviewed revision and consume it with the contact writes.
-- The service derives the batch from teacher, draft and revision. A retry after
-- a lost response can acknowledge the committed batch without recreating it.
create function public.teacher_follow_up_mark_v1(
  p_teacher_id uuid, p_draft_id uuid, p_revision uuid, p_batch_id uuid
) returns boolean language plpgsql volatile security invoker set search_path=''
set statement_timeout='5s' set lock_timeout='1s' as $$
declare
  targets uuid[];
  recipient_kind text;
begin
  select d.enrollment_ids,d.payload#>>'{selection,audience}'
    into targets,recipient_kind from public.teacher_follow_up_drafts d
    where d.teacher_id=p_teacher_id and d.id=p_draft_id and d.revision=p_revision
    for update;
  if not found then
    return exists(select 1 from public.teacher_follow_up_contacts h
      where h.teacher_id=p_teacher_id and h.batch_id=p_batch_id);
  end if;
  if recipient_kind is null or recipient_kind not in ('guardian','student') or
     (recipient_kind='guardian' and cardinality(targets)<>1) then return false; end if;
  insert into public.teacher_follow_up_contacts(teacher_id,enrollment_id,batch_id,audience)
    select p_teacher_id,target,p_batch_id,recipient_kind from unnest(targets) as target order by target;
  delete from public.teacher_follow_up_drafts d
    where d.teacher_id=p_teacher_id and d.id=p_draft_id and d.revision=p_revision;
  if not found then raise exception using errcode='PT409',message='follow_up_revision_changed'; end if;
  return true;
end;
$$;
revoke all on function public.teacher_follow_up_mark_v1(uuid,uuid,uuid,uuid) from public,anon,authenticated,service_role;
grant execute on function public.teacher_follow_up_mark_v1(uuid,uuid,uuid,uuid) to service_role;

-- Service-only bounded roster facts. Never read answers, document content or files.
create function public.teacher_follow_up_facts_v1(p_teacher_id uuid, p_classroom_ids uuid[])
returns jsonb language plpgsql stable security invoker set search_path=''
set statement_timeout='8s' set lock_timeout='1s' as $$
declare
  result jsonb;
begin
  if p_teacher_id is null or p_classroom_ids is null or cardinality(p_classroom_ids)>50 or
     not exists(select 1 from public.users where id=p_teacher_id and role='teacher') or
     (select count(*) from public.classrooms where id=any(p_classroom_ids)
       and teacher_id=p_teacher_id and archived_at is null)<>cardinality(p_classroom_ids) then
    raise exception using errcode='PT403',message='follow_up_unavailable';
  end if;
  if (select count(*) from public.classroom_enrollments where classroom_id=any(p_classroom_ids))>3000 then
    raise exception using errcode='PT503',message='follow_up_limit';
  end if;
  select coalesce(jsonb_agg(jsonb_build_object(
    'enrollment_id',e.id, 'classroom_id',e.classroom_id, 'student_id',e.student_id,
    'first_name',p.first_name, 'last_name',p.last_name, 'email',u.email,
    'guardians',coalesce((
      select jsonb_agg(jsonb_build_object('roster_id',r.id,'counselor_email',r.counselor_email) order by r.id)
      from public.classroom_roster_student_bindings b join public.classroom_roster r
        on r.id=b.roster_id and r.classroom_id=b.classroom_id
      where b.classroom_id=e.classroom_id and b.student_id=e.student_id and r.removed_at is null
    ),'[]'::jsonb),
    'missing',coalesce((
      select jsonb_agg(jsonb_build_object('id',a.id,'title',a.title,'due_at',a.due_at) order by a.due_at desc,a.id)
      from public.assignments a where a.classroom_id=e.classroom_id and not a.is_draft
        and a.blueprint_archived_at is null and (a.released_at is null or a.released_at<=now())
        and a.due_at<now() and e.created_at<=a.due_at
        and not exists(select 1 from public.assignment_docs d
          where d.assignment_id=a.id and d.student_id=e.student_id
            and (d.is_submitted or d.graded_at is not null or d.returned_at is not null
              or d.teacher_cleared_at is not null))
    ),'[]'::jsonb),
    'missed',coalesce((
      select jsonb_agg(jsonb_build_object('id',t.id,'title',t.title) order by t.title,t.id)
      from public.teacher_follow_up_test_access f join public.tests t on t.id=f.test_id
      left join public.test_student_availability v on v.test_id=t.id and v.student_id=e.student_id
      where f.enrollment_id=e.id and t.classroom_id=e.classroom_id and t.blueprint_archived_at is null
        and t.status<>'draft' and coalesce(v.state,case when t.status='active' then 'open' else 'closed' end)='closed'
        and not exists(select 1 from public.test_attempts a where a.test_id=t.id and a.student_id=e.student_id)
        and not exists(select 1 from public.test_responses a where a.test_id=t.id and a.student_id=e.student_id)
    ),'[]'::jsonb),
    'last_contact',(
      select jsonb_build_object('contacted_at',h.contacted_at,'audience',h.audience)
      from public.teacher_follow_up_contacts h where h.teacher_id=p_teacher_id and h.enrollment_id=e.id
      order by h.contacted_at desc,h.batch_id limit 1)
  ) order by e.id),'[]'::jsonb) into result
  from public.classroom_enrollments e join public.users u on u.id=e.student_id
  left join public.student_profiles p on p.user_id=e.student_id
  where e.classroom_id=any(p_classroom_ids) and e.student_id<>p_teacher_id and u.role='student';
  if octet_length(result::text)>8388608 then
    raise exception using errcode='PT503',message='follow_up_limit';
  end if;
  return result;
end;
$$;
revoke all on function public.teacher_follow_up_facts_v1(uuid,uuid[]) from public,anon,authenticated,service_role;
grant execute on function public.teacher_follow_up_facts_v1(uuid,uuid[]) to service_role;
commit;
