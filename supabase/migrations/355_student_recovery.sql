-- Explicit owner recovery only. Never reopen a membership or provider generation.
begin;
set local lock_timeout='5s';

create function private.student_recovery_expires_at_v1(p_removed_at timestamptz)
returns timestamptz language sql immutable strict set search_path='' as $$
  select ((p_removed_at at time zone 'America/Toronto') + interval '30 days') at time zone 'America/Toronto';
$$;
revoke all on function private.student_recovery_expires_at_v1(timestamptz) from public,anon,authenticated,service_role;

-- Exact row snapshots, visible only during the owning restore transaction.
-- A caller-set GUC can never authorize clearing a deny record.
create table private.student_recovery_mutations (
  transaction_id bigint primary key,
  old_roster jsonb not null,
  new_roster jsonb not null
);
alter table private.student_recovery_mutations enable row level security;
revoke all on private.student_recovery_mutations from public,anon,authenticated,service_role;

create function private.student_recovery_roster_write_allowed_v1(p_old jsonb,p_new jsonb)
returns boolean language sql volatile security definer set search_path='' as $$
  select exists(select 1 from private.student_recovery_mutations m
    where m.transaction_id=txid_current() and m.old_roster=p_old
      and m.new_roster=(p_new-'updated_at')
      and p_old->>'removed_at' is not null and p_new->>'removed_at' is null);
$$;
revoke all on function private.student_recovery_roster_write_allowed_v1(jsonb,jsonb) from public,anon,authenticated,service_role;

-- Delay new automatic admissions without changing eligibility, provider identity,
-- queue claims, activation gates, or the paper-scan exclusions in migration340.
create function private.delay_student_cleanup_for_recovery_v1()
returns trigger language plpgsql security definer set search_path='' as $$
declare v_removed timestamptz;
begin
  select removed_at into v_removed from public.classroom_roster
    where classroom_id=new.classroom_id and removed_student_id=new.student_id
      and removed_enrollment_id=new.generation_id and removed_at is not null;
  if v_removed is not null then
    new.next_attempt_at:=greatest(new.next_attempt_at,private.student_recovery_expires_at_v1(v_removed));
  end if;
  return new;
end;
$$;
revoke all on function private.delay_student_cleanup_for_recovery_v1() from public,anon,authenticated,service_role;
create trigger delay_student_cleanup_for_recovery_v1 before insert on private.removed_student_cleanup_jobs
  for each row execute function private.delay_student_cleanup_for_recovery_v1();

-- Preserve leases, attempt evidence, quarantine and all past-window jobs. This
-- only postpones untouched queued work whose recovery period is still open.
update private.removed_student_cleanup_jobs j
set next_attempt_at=greatest(j.next_attempt_at,private.student_recovery_expires_at_v1(r.removed_at))
from public.classroom_roster r
where j.classroom_id=r.classroom_id and j.student_id=r.removed_student_id
  and j.generation_id=r.removed_enrollment_id and j.status='queued'
  and j.attempt_count=0 and j.lease_token is null and j.lease_expires_at is null
  and r.removed_at<=clock_timestamp()
  and private.student_recovery_expires_at_v1(r.removed_at)>clock_timestamp()
  and not exists(select 1 from public.student_purge_operations o where o.id=j.operation_id)
  and not exists(select 1 from private.student_provider_cleanup_bindings b where b.generation_id=j.generation_id);

create function private.student_recovery_classroom_v1(p_actor_id uuid,p_classroom_id uuid)
returns void language plpgsql security definer set search_path='' as $$
begin
  if not private.valid_material_owner_write_uuid_v1(p_actor_id)
    or not private.valid_material_owner_write_uuid_v1(p_classroom_id) then
    raise exception using errcode='22023',message='Invalid student recovery request';
  end if;
  if current_setting('transaction_isolation')<>'read committed' then
    raise exception using errcode='PT409',message='Student recovery unavailable';
  end if;
  perform private.try_lock_classroom_membership_change(p_classroom_id);
  perform public.guard_classroom_purge_lifecycle(p_classroom_id);
  perform 1 from public.classrooms where id=p_classroom_id and teacher_id=p_actor_id and archived_at is null for update nowait;
  if not found then raise exception using errcode='42501',message='Class recovery forbidden'; end if;
  if public.classroom_purge_conflict(p_classroom_id) is not null
    or exists(select 1 from public.classroom_cold_tombstones where classroom_id=p_classroom_id)
    or exists(select 1 from public.classroom_archive_operations where classroom_id=p_classroom_id
      and status<>'completed' and (status<>'failed' or coalesce(retryable,false)))
    or exists(select 1 from public.student_purge_fences where classroom_id=p_classroom_id)
    or exists(select 1 from public.attendance_decommission_operations where classroom_id=p_classroom_id)
    or coalesce(public.is_classroom_archive_maintenance_mode('restore'),false)
    or coalesce(public.is_classroom_archive_maintenance_mode('compaction'),false) then
    raise exception using errcode='PT409',message='Student recovery unavailable';
  end if;
end;
$$;
revoke all on function private.student_recovery_classroom_v1(uuid,uuid) from public,anon,authenticated,service_role;

-- Caller holds the class lock. Each row is locked before evidence is evaluated;
-- worker claims lock the same job, so restore either wins or rejects its attempt.
create function private.student_recovery_eligible_v1(p_actor_id uuid,p_classroom_id uuid,p_roster_id uuid,p_generation_id uuid)
returns boolean language plpgsql security definer set search_path='' as $$
declare r public.classroom_roster;
  j private.removed_student_cleanup_jobs; v_scope text;
begin
  select * into r from public.classroom_roster where id=p_roster_id and classroom_id=p_classroom_id for update nowait;
  if not found or r.removed_at is null or r.removed_enrollment_id is distinct from p_generation_id
    or r.removed_at>clock_timestamp() or private.student_recovery_expires_at_v1(r.removed_at)<=clock_timestamp()
    or r.removed_student_id=p_actor_id or r.removed_enrolled_at is null
    or r.retained_manual_attendance_marks is null then return false; end if;
  perform private.try_lock_classroom_membership_change(p_classroom_id,r.removed_student_id);
  -- Do not use a retained address after an account-email change or reassignment.
  -- Lock the bound account and every currently matching account before checking.
  perform 1 from public.users where id=r.removed_student_id
    or lower(btrim(email))=lower(btrim(r.email)) order by id for share nowait;
  if not exists(select 1 from public.users where id=r.removed_student_id
      and lower(btrim(email))=lower(btrim(r.email)))
    or exists(select 1 from public.users where id<>r.removed_student_id
      and lower(btrim(email))=lower(btrim(r.email))) then return false; end if;
  perform 1 from public.classroom_roster_student_bindings where roster_id=r.id
    and classroom_id=p_classroom_id and student_id=r.removed_student_id for share nowait;
  if not found then return false; end if;
  if exists(select 1 from public.classroom_enrollments where classroom_id=p_classroom_id and student_id=r.removed_student_id)
    or exists(select 1 from public.classroom_roster_student_bindings where classroom_id=p_classroom_id
      and student_id=r.removed_student_id and roster_id<>r.id)
    or exists(select 1 from public.classroom_roster other left join public.users u on u.id=r.removed_student_id
      where other.classroom_id=p_classroom_id and other.id<>r.id
        and (other.removed_student_id=r.removed_student_id
          or lower(btrim(other.email))=lower(btrim(r.email))
          or lower(btrim(other.email))=lower(btrim(u.email)))) then return false; end if;
  v_scope:=private.pal_membership_scope(p_classroom_id,r.removed_student_id);
  perform 1 from private.pal_membership_generations where generation_id=p_generation_id
    and scope_digest=v_scope and state='removed' for update nowait;
  if not found then return false; end if;
  if exists(select 1 from private.student_provider_cleanup_bindings where generation_id=p_generation_id or scope_digest=v_scope)
    or exists(select 1 from public.student_purge_operations where classroom_id=p_classroom_id and student_id=r.removed_student_id)
    or exists(select 1 from public.student_purge_fences where classroom_id=p_classroom_id and student_id=r.removed_student_id)
    or exists(select 1 from private.removed_student_cleanup_jobs where classroom_id=p_classroom_id
      and student_id=r.removed_student_id and generation_id is distinct from p_generation_id)
    -- Erasing/erased RepoLight subjects cannot be restored. Active subjects tied
    -- to the closed enrollment require a separate provider lifecycle design.
    or exists(select 1 from private.repolight_subject_bindings where classroom_id=p_classroom_id and student_id=r.removed_student_id)
    or exists(select 1 from private.pal_membership_generations where scope_digest=v_scope and state='active') then return false; end if;
  select * into j from private.removed_student_cleanup_jobs where generation_id=p_generation_id for update nowait;
  -- A job records the removal-time owner. Classroom ownership was locked and
  -- checked above. Never delegate to a former owner or run the old job.
  if found and (j.teacher_id is null or j.classroom_id is distinct from p_classroom_id
    or j.student_id is distinct from r.removed_student_id or j.attempt_count<>0
    or j.lease_token is not null or j.lease_expires_at is not null
    or not (j.status='queued' or (j.status='quarantined' and j.last_error_code='cleanup_eligibility_missing'))
    or exists(select 1 from public.student_purge_operations where id=j.operation_id)) then return false; end if;
  -- Native attendance cleanup requires receipts for every old participant
  -- (283). Rotating one here would strand the earlier, unerased reference.
  if r.retained_attendance_participant_active is not null
    or exists(select 1 from public.attendance_participant_mappings
      where classroom_id=p_classroom_id and student_id=r.removed_student_id)
    or exists(select 1 from private.attendance_membership_generations where generation_id=p_generation_id or scope_digest=v_scope)
    or exists(select 1 from private.attendance_participant_associations where scope_digest=v_scope) then return false; end if;
  return true;
end;
$$;
revoke all on function private.student_recovery_eligible_v1(uuid,uuid,uuid,uuid) from public,anon,authenticated,service_role;

create function public.list_recoverable_students_v1(p_actor_id uuid,p_classroom_id uuid)
returns jsonb language plpgsql security definer set search_path='' set statement_timeout='10s' as $$
declare r public.classroom_roster; v_students jsonb:='[]'::jsonb;
begin
  perform private.student_recovery_classroom_v1(p_actor_id,p_classroom_id);
  for r in select * from public.classroom_roster where classroom_id=p_classroom_id and removed_at is not null order by id loop
    if private.student_recovery_eligible_v1(p_actor_id,p_classroom_id,r.id,r.removed_enrollment_id) then
      v_students:=v_students||jsonb_build_array(jsonb_build_object('roster_id',r.id,'generation_id',r.removed_enrollment_id,
        'first_name',r.first_name,'last_name',r.last_name,'removed_at',r.removed_at,
        'expires_at',private.student_recovery_expires_at_v1(r.removed_at)));
    end if;
  end loop;
  return jsonb_build_object('actor_id',p_actor_id,'classroom_id',p_classroom_id,'students',v_students);
exception when sqlstate '40001' or sqlstate '40P01' or sqlstate '55P03' or sqlstate '55000' then
  raise exception using errcode='PT409',message='Student recovery busy';
end;
$$;
revoke all on function public.list_recoverable_students_v1(uuid,uuid) from public,anon,authenticated;
grant execute on function public.list_recoverable_students_v1(uuid,uuid) to service_role;

create function public.restore_classroom_student_v1(p_actor_id uuid,p_classroom_id uuid,p_roster_id uuid,p_generation_id uuid)
returns jsonb language plpgsql security definer set search_path='' set statement_timeout='10s' as $$
declare r public.classroom_roster; v_expected jsonb; v_persisted jsonb; v_enrollment uuid:=gen_random_uuid(); v_job_id uuid; v_count integer;
  v_new_roster uuid:=gen_random_uuid(); v_binding public.classroom_roster_student_bindings;
begin
  if not private.valid_material_owner_write_uuid_v1(p_roster_id) or not private.valid_material_owner_write_uuid_v1(p_generation_id) then
    raise exception using errcode='22023',message='Invalid student recovery request';
  end if;
  perform private.student_recovery_classroom_v1(p_actor_id,p_classroom_id);
  if not private.student_recovery_eligible_v1(p_actor_id,p_classroom_id,p_roster_id,p_generation_id) then
    raise exception using errcode='PT409',message='Student recovery unavailable';
  end if;
  select * into strict r from public.classroom_roster where id=p_roster_id;
  select id into v_job_id from private.removed_student_cleanup_jobs where generation_id=p_generation_id;
  -- Both removal routes select by roster UUID. Retire that selector along
  -- with the enrollment so stale confirmations cannot revoke restored access.
  -- The binding FK is immediate. Move the locked row with its original timestamp.
  delete from public.classroom_roster_student_bindings where roster_id=p_roster_id
    and classroom_id=p_classroom_id and student_id=r.removed_student_id returning * into strict v_binding;
  v_expected:=(to_jsonb(r)-'updated_at')||jsonb_build_object('id',v_new_roster,'removed_at',null,'removed_student_id',null,
    'removed_enrollment_id',null,'removed_enrolled_at',null,'retained_manual_attendance_marks',null,
    'retained_attendance_participant_active',null);
  insert into private.student_recovery_mutations values(txid_current(),to_jsonb(r),v_expected);
  update public.classroom_roster set id=v_new_roster,removed_at=null,removed_student_id=null,removed_enrollment_id=null,
    removed_enrolled_at=null,retained_manual_attendance_marks=null,retained_attendance_participant_active=null
    where id=p_roster_id returning to_jsonb(classroom_roster)-'updated_at' into v_persisted;
  if v_persisted is distinct from v_expected then raise exception using errcode='PT409',message='Roster recovery changed'; end if;
  delete from private.student_recovery_mutations where transaction_id=txid_current();
  insert into public.classroom_roster_student_bindings(roster_id,classroom_id,student_id,created_at)
    values(v_new_roster,v_binding.classroom_id,v_binding.student_id,v_binding.created_at);
  insert into public.classroom_enrollments(id,classroom_id,student_id,manual_attendance_marks)
    values(v_enrollment,p_classroom_id,r.removed_student_id,r.retained_manual_attendance_marks);
  if not exists(select 1 from public.classroom_enrollments where id=v_enrollment and classroom_id=p_classroom_id
      and student_id=r.removed_student_id and manual_attendance_marks=r.retained_manual_attendance_marks)
    or not exists(select 1 from private.pal_membership_generations where generation_id=v_enrollment and state='active'
      and scope_digest=private.pal_membership_scope(p_classroom_id,r.removed_student_id)) then
    raise exception using errcode='PT409',message='Enrollment recovery changed';
  end if;
  update private.removed_student_cleanup_jobs set status='completed',teacher_id=null,classroom_id=null,student_id=null,
    generation_id=null,lease_token=null,lease_expires_at=null,last_error_code=null,quarantined_at=null,
    completed_at=clock_timestamp(),updated_at=clock_timestamp() where generation_id=p_generation_id
      and id=v_job_id and attempt_count=0 and lease_token is null and lease_expires_at is null
      and (status='queued' or (status='quarantined' and last_error_code='cleanup_eligibility_missing'));
  get diagnostics v_count=row_count;
  if v_count<>(case when v_job_id is null then 0 else 1 end)
    or (v_job_id is not null and not exists(select 1 from private.removed_student_cleanup_jobs
      where id=v_job_id and status='completed' and completed_at is not null and teacher_id is null
        and classroom_id is null and student_id is null and generation_id is null
        and lease_token is null and lease_expires_at is null and last_error_code is null and quarantined_at is null))
    or exists(select 1 from private.removed_student_cleanup_jobs where generation_id=p_generation_id) then
    raise exception using errcode='PT409',message='Cleanup retirement changed';
  end if;
  select to_jsonb(persisted)-'updated_at' into v_persisted from public.classroom_roster persisted where id=v_new_roster;
  if v_persisted is distinct from v_expected
    or private.student_recovery_expires_at_v1(r.removed_at)<=clock_timestamp()
    or exists(select 1 from public.classroom_roster where id=p_roster_id)
    or exists(select 1 from public.classroom_roster_student_bindings where roster_id=p_roster_id)
    or not exists(select 1 from public.classroom_roster_student_bindings b where b.roster_id=v_new_roster
      and (to_jsonb(b)-'roster_id')=(to_jsonb(v_binding)-'roster_id'))
    or not exists(select 1 from public.classrooms where id=p_classroom_id and teacher_id=p_actor_id and archived_at is null)
    or not exists(select 1 from private.pal_membership_generations where generation_id=p_generation_id and state='removed') then
    raise exception using errcode='PT409',message='Closed membership changed';
  end if;
  return jsonb_build_object('actor_id',p_actor_id,'classroom_id',p_classroom_id,'roster_id',p_roster_id,
    'generation_id',p_generation_id,'restored',true);
exception when sqlstate '40001' or sqlstate '40P01' or sqlstate '55P03' or sqlstate '55000' then
  raise exception using errcode='PT409',message='Student recovery busy';
end;
$$;
revoke all on function public.restore_classroom_student_v1(uuid,uuid,uuid,uuid) from public,anon,authenticated;
grant execute on function public.restore_classroom_student_v1(uuid,uuid,uuid,uuid) to service_role;

create or replace function private.guard_final_student_roster_write()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if tg_op='UPDATE' and private.student_recovery_roster_write_allowed_v1(to_jsonb(old),to_jsonb(new)) then return new; end if;
  if tg_op='UPDATE' and private.removed_academic_delete_allowed(tg_table_name,to_jsonb(old),to_jsonb(new)) then return new; end if;
  perform private.try_lock_classroom_membership_change(new.classroom_id);

  -- A re-add/upsert must not edit or clear the deny record. Whole-class archive
  -- restoration recreates tombstones with INSERT, retaining this same boundary.
  if tg_op = 'UPDATE' and old.removed_at is not null then
    raise exception using errcode = '55000', message = 'student_class_data_pending_purge';
  end if;

  -- The removal transaction and archive replay may write a retained identity.
  if new.removed_at is not null then
    return new;
  end if;

  -- Older two-call re-adds can leave an unbound invitation beside a retained
  -- identity. Replay that existing archive state regardless of row order;
  -- this does not restore enrollment or permit edits to a retained row.
  if tg_op = 'INSERT' and public.is_classroom_archive_maintenance_mode('restore') then
    return new;
  end if;

  if exists (
    select 1
    from public.classroom_roster as removed
    join public.users as student on student.id = removed.removed_student_id
    where removed.classroom_id = new.classroom_id
      and removed.removed_at is not null
      and (
        lower(btrim(removed.email)) = lower(btrim(new.email))
        or lower(btrim(student.email)) = lower(btrim(new.email))
      )
  ) then
    raise exception using errcode = '55000', message = 'student_class_data_pending_purge';
  end if;
  return new;
end;
$$;
revoke all on function private.guard_final_student_roster_write() from public,anon,authenticated,service_role;

comment on function public.restore_classroom_student_v1(uuid,uuid,uuid,uuid) is
  'Explicit current-owner recovery within 30 Toronto calendar days. Creates a fresh membership; old provider history stays closed. No deletion is reversed.';
comment on column public.classroom_roster.removed_at is
  'Access revoked; exact retained membership may be explicitly recovered within 30 Toronto calendar days before any cleanup attempt. Ordinary add/import/join remain denied.';
commit;
