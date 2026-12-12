-- Deliver only the pages confirmed for one current enrolment and attempt.
-- The application never discloses this internal locator or signs the batch for a learner.
begin;
create function public.paper_test_submission_scan_v1(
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
  end if;
  select jsonb_build_object('attemptId',s.attempt_id,'sha256',b.sha256,
                            'storagePath',o.storage_path,'pageOrdinals',s.page_ordinals) into binding
    from private.test_paper_submissions s
    join private.paper_scan_batches b on b.id=s.batch_id and b.test_id=s.test_id
    join public.managed_storage_objects o on o.id=b.managed_object_id
      and o.classroom_id=c.id and o.resource_type='paper_scan_test' and o.resource_id=t.id
      and o.storage_bucket='paper-test-scans' and o.content_sha256=b.sha256 and o.status='ready'
    where s.test_id=t.id and s.student_id=p_student_id and s.attempt_id=a.id;
  return binding;
end;
$$;
revoke all on function public.paper_test_submission_scan_v1(uuid,uuid,uuid,text,text) from public,anon,authenticated;
grant execute on function public.paper_test_submission_scan_v1(uuid,uuid,uuid,text,text) to service_role;
commit;
