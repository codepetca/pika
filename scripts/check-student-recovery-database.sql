-- Synthetic regression fixture. Run only against an isolated migrated disposable DB.
-- All settings and data changes roll back; no cleanup worker or provider calls run.
\set ON_ERROR_STOP on
begin;
set local lock_timeout='3s';
set local statement_timeout='30s';

do $$ begin
  if has_function_privilege('anon','public.list_recoverable_students_v1(uuid,uuid)','execute')
    or has_function_privilege('authenticated','public.restore_classroom_student_v1(uuid,uuid,uuid,uuid)','execute')
    or not has_function_privilege('service_role','public.restore_classroom_student_v1(uuid,uuid,uuid,uuid)','execute') then
    raise exception 'Recovery RPC privileges incorrect';
  end if;
  -- The elapsed duration differs across both Toronto DST transitions.
  if private.student_recovery_expires_at_v1('2026-02-20 17:00:00+00') <> '2026-03-22 16:00:00+00'::timestamptz
    or private.student_recovery_expires_at_v1('2026-10-20 16:00:00+00') <> '2026-11-19 17:00:00+00'::timestamptz
    or private.student_recovery_expires_at_v1(clock_timestamp()-interval '31 days') >= clock_timestamp() then
    raise exception 'Toronto expiry calculation or expired boundary incorrect';
  end if;
end $$;
insert into public.users(id,email,role) values
('c2990000-0000-4000-8000-000000000001','owner-299@example.invalid','teacher'),
('c2990000-0000-4000-8000-000000000002','other-299@example.invalid','teacher'),
('c2990000-0000-4000-8000-000000000003','student-299@example.invalid','student'),
('c2990000-0000-4000-8000-000000000004','expired-299@example.invalid','student');
insert into public.classrooms(id,teacher_id,title,class_code,allow_enrollment,join_policy)
values('c2990000-0000-4000-8000-000000000010','c2990000-0000-4000-8000-000000000001','Recovery fixture','C299REC',true,'roster');
insert into public.classroom_roster(id,classroom_id,email,first_name,last_name,join_source)
values('c2990000-0000-4000-8000-000000000011','c2990000-0000-4000-8000-000000000010','student-299@example.invalid','Synthetic','Student','manual');
update private.student_provider_cleanup_settings set enabled=true,live_enabled=true,automatic_enabled=true,
 eligible_after=clock_timestamp()-interval '1 day',pal_origin='https://pal.example.invalid',
 pal_integration_id='c2990000-0000-4000-8000-000000000040',bara_origin='https://bara.example.invalid',installation_ref='synthetic_299' where singleton;
insert into public.classroom_enrollments(id,classroom_id,student_id,manual_attendance_marks)
values('c2990000-0000-4000-8000-000000000012','c2990000-0000-4000-8000-000000000010','c2990000-0000-4000-8000-000000000003','{"2026-09-02":"late"}');
insert into public.entries(id,student_id,classroom_id,date,text,on_time)
values('c2990000-0000-4000-8000-000000000013','c2990000-0000-4000-8000-000000000003','c2990000-0000-4000-8000-000000000010','2026-09-02','Retained work',true);
insert into public.gradebook_items(id,classroom_id,title,points_possible,gradebook_weight,include_in_final,created_by)
values('c2990000-0000-4000-8000-000000000014','c2990000-0000-4000-8000-000000000010','Retained mark',10,10,true,'c2990000-0000-4000-8000-000000000001');
insert into public.gradebook_item_scores(id,classroom_id,item_id,student_id,earned,returned_at)
values('c2990000-0000-4000-8000-000000000015','c2990000-0000-4000-8000-000000000010','c2990000-0000-4000-8000-000000000014','c2990000-0000-4000-8000-000000000003',8,clock_timestamp());
select public.remove_classroom_students_preserving_data('c2990000-0000-4000-8000-000000000001','c2990000-0000-4000-8000-000000000010',array['c2990000-0000-4000-8000-000000000011'::uuid]);


-- Archive-style insertion exercises an expired retained identity without mutating a deny record.
insert into public.classroom_roster(id,classroom_id,email,first_name,last_name,removed_at,removed_student_id,removed_enrollment_id,removed_enrolled_at,retained_manual_attendance_marks)
values('c2990000-0000-4000-8000-000000000021','c2990000-0000-4000-8000-000000000010','expired-299@example.invalid','Expired','Student',clock_timestamp()-interval '31 days','c2990000-0000-4000-8000-000000000004','c2990000-0000-4000-8000-000000000022',clock_timestamp()-interval '60 days','{}');
do $$
declare v_owner_id constant uuid := 'c2990000-0000-4000-8000-000000000001';
 v_class_id constant uuid := 'c2990000-0000-4000-8000-000000000010';
 v_roster_id constant uuid := 'c2990000-0000-4000-8000-000000000011';
 v_generation_id constant uuid := 'c2990000-0000-4000-8000-000000000012';
 v_student_id constant uuid := 'c2990000-0000-4000-8000-000000000003';
 v_listing jsonb; v_result jsonb; v_rejected boolean; v_new_generation uuid; v_job_id uuid; v_new_roster uuid;
 v_new_owner constant uuid:='c2990000-0000-4000-8000-000000000002';
 v_no_job boolean; v_bound_at timestamptz;
begin
 if exists(select 1 from public.classroom_enrollments e where e.classroom_id=v_class_id and e.student_id=v_student_id)
   or not exists(select 1 from public.users where id=v_student_id)
   or not exists(select 1 from public.entries where id='c2990000-0000-4000-8000-000000000013')
   or not exists(select 1 from public.gradebook_item_scores where id='c2990000-0000-4000-8000-000000000015' and earned=8) then
   raise exception 'Removal failed to revoke enrollment or preserve account/work';
 end if;
 v_listing:=public.list_recoverable_students_v1(v_owner_id,v_class_id);
 if v_listing->>'actor_id'<>v_owner_id::text or v_listing->>'classroom_id'<>v_class_id::text
   or not exists(select 1 from jsonb_array_elements(v_listing->'students') s where s->>'roster_id'=v_roster_id::text and s->>'generation_id'=v_generation_id::text
     and (s->>'expires_at')::timestamptz = (((s->>'removed_at')::timestamptz at time zone 'America/Toronto') + interval '30 days') at time zone 'America/Toronto') then
   raise exception 'Recovery v_listing or Toronto calendar expiry incorrect: %',v_listing;
 end if;
 v_rejected:=false; begin perform public.restore_classroom_student_v1(v_owner_id,v_class_id,'c2990000-0000-4000-8000-000000000021','c2990000-0000-4000-8000-000000000022'); exception when sqlstate 'PT409' then v_rejected:=true; end;
 if not v_rejected then raise exception 'Expired removal restored'; end if;
 v_rejected:=false; begin perform public.restore_classroom_student_v1('c2990000-0000-4000-8000-000000000002',v_class_id,v_roster_id,v_generation_id); exception when sqlstate '42501' then v_rejected:=true; end;
 if not v_rejected then raise exception 'Wrong owner restored'; end if;
 v_rejected:=false; begin perform public.restore_classroom_student_v1(v_owner_id,v_class_id,v_roster_id,gen_random_uuid()); exception when sqlstate 'PT409' then v_rejected:=true; end;
 if not v_rejected then raise exception 'Stale generation restored'; end if;
 v_rejected:=false; begin insert into public.classroom_enrollments(classroom_id,student_id) values(v_class_id,v_student_id); exception when sqlstate '55000' then v_rejected:=true; end;
 if not v_rejected then raise exception 'Direct re-add bypassed recovery guard'; end if;
 begin
   update public.users set email='changed-299@example.invalid' where id=v_student_id;
   if jsonb_array_length(public.list_recoverable_students_v1(v_owner_id,v_class_id)->'students')<>0 then
     raise exception 'Account change did not remove eligibility';
   end if;
   perform public.restore_classroom_student_v1(v_owner_id,v_class_id,v_roster_id,v_generation_id);
   raise exception 'Account change allowed recovery';
 exception when sqlstate 'PT409' then null;
 end;
 -- A manual-class removal without provider generation is quarantined but remains recoverable.
 if not exists(select 1 from private.removed_student_cleanup_jobs j where j.generation_id='c2990000-0000-4000-8000-000000000012'::uuid
   and j.status='quarantined' and j.attempt_count=0 and j.last_error_code='cleanup_eligibility_missing') then
   raise exception 'Expected unattempted missing-eligibility quarantine';
 end if;
 if not exists(select 1 from private.removed_student_cleanup_jobs j
   join public.classroom_roster r on r.removed_enrollment_id=j.generation_id
   where j.generation_id=v_generation_id and j.next_attempt_at >= private.student_recovery_expires_at_v1(r.removed_at)) then
   raise exception 'Cleanup can run before recovery expiry';
 end if;
 select j.id into v_job_id from private.removed_student_cleanup_jobs j where j.generation_id='c2990000-0000-4000-8000-000000000012'::uuid;
 update private.removed_student_cleanup_jobs j set attempt_count=1 where j.generation_id='c2990000-0000-4000-8000-000000000012'::uuid;
 v_rejected:=false; begin perform public.restore_classroom_student_v1(v_owner_id,v_class_id,v_roster_id,v_generation_id); exception when sqlstate 'PT409' then v_rejected:=true; end;
 if not v_rejected then raise exception 'Attempted cleanup restored'; end if;
 update private.removed_student_cleanup_jobs j set attempt_count=0 where j.generation_id='c2990000-0000-4000-8000-000000000012'::uuid;
 -- Exercise transfer both with the original untouched job and without an
 -- automatic job. Each scenario rolls back to the same original removal.
 foreach v_no_job in array array[false,true] loop
   begin
     if v_no_job then delete from private.removed_student_cleanup_jobs where id=v_job_id; end if;
     update public.classrooms set teacher_id=v_new_owner where id=v_class_id;
     begin
       perform public.list_recoverable_students_v1(v_owner_id,v_class_id);
       raise exception 'Former owner listed recoverable identities';
     exception when sqlstate '42501' then null; end;
     begin
       perform public.restore_classroom_student_v1(v_owner_id,v_class_id,v_roster_id,v_generation_id);
       raise exception 'Former owner restored a membership';
     exception when sqlstate '42501' then null; end;
     if jsonb_array_length(public.list_recoverable_students_v1(v_new_owner,v_class_id)->'students')<>1 then
       raise exception 'Current owner could not list the retained membership';
     end if;
     perform public.restore_classroom_student_v1(v_new_owner,v_class_id,v_roster_id,v_generation_id);
     if exists(select 1 from private.removed_student_cleanup_jobs where generation_id=v_generation_id) then
       raise exception 'Transferred job still targets a recovered student';
     end if;
     raise exception using errcode='Z0354',message='Roll back transfer fixture';
   exception when sqlstate 'Z0354' then null; end;
 end loop;
 select created_at into strict v_bound_at from public.classroom_roster_student_bindings where roster_id=v_roster_id;
 v_result:=public.restore_classroom_student_v1(v_owner_id,v_class_id,v_roster_id,v_generation_id);
 if v_result->>'actor_id'<>v_owner_id::text or v_result->>'classroom_id'<>v_class_id::text or v_result->>'roster_id'<>v_roster_id::text or v_result->>'generation_id'<>v_generation_id::text or v_result->>'restored'<>'true' then raise exception 'Unexpected restore v_result: %',v_result; end if;
 if not exists(select 1 from private.removed_student_cleanup_jobs j where j.id=v_job_id and j.status='completed' and j.generation_id is null) then raise exception 'Recovery did not retire cleanup job'; end if;
 select id into v_new_generation from public.classroom_enrollments e where e.classroom_id=v_class_id and e.student_id=v_student_id;
 if v_new_generation is null or v_new_generation=v_generation_id or not exists(select 1 from public.entries where id='c2990000-0000-4000-8000-000000000013') or not exists(select 1 from public.gradebook_item_scores where id='c2990000-0000-4000-8000-000000000015' and earned=8) or not exists(select 1 from public.classroom_enrollments e where e.id=v_new_generation and e.manual_attendance_marks='{"2026-09-02":"late"}'::jsonb) then raise exception 'Restore lost work or did not create fresh enrollment'; end if;
 v_rejected:=false; begin perform public.restore_classroom_student_v1(v_owner_id,v_class_id,v_roster_id,v_generation_id); exception when sqlstate 'PT409' then v_rejected:=true; end;
 if not v_rejected then raise exception 'Repeated restore accepted'; end if;
 select roster_id into strict v_new_roster from public.classroom_roster_student_bindings
   where student_id=v_student_id and classroom_id=v_class_id and created_at=v_bound_at;
 if v_new_roster=v_roster_id then raise exception 'Reused stale roster selector'; end if;
 begin
   perform public.remove_classroom_students_preserving_data(v_owner_id,v_class_id,array[v_roster_id]);
   raise exception 'Stale teacher removal succeeded';
 exception when sqlstate '22023' then null; end;
 begin
   perform public.remove_classroom_students_for_owner_v1(v_owner_id,v_class_id,array[v_roster_id]);
   raise exception 'Stale contextual removal succeeded';
 exception when sqlstate 'PT409' then null; end;
 if not exists(select 1 from public.classroom_enrollments where id=v_new_generation) then
   raise exception 'Stale removal revoked the recovered enrollment';
 end if;
 perform public.remove_classroom_students_for_owner_v1(v_owner_id,v_class_id,array[v_new_roster]);
 begin
   perform public.restore_classroom_student_v1(v_owner_id,v_class_id,v_new_roster,v_generation_id);
   raise exception 'Old generation accepted for current roster';
 exception when sqlstate 'PT409' then null; end;
 perform public.restore_classroom_student_v1(v_owner_id,v_class_id,v_new_roster,v_new_generation);
end $$;
rollback;
