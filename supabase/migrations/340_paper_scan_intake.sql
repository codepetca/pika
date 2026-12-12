-- Teacher-only staging. This never creates attempts, responses, scores or returns.
begin;
insert into storage.buckets (id,name,public,file_size_limit,allowed_mime_types)
values ('paper-test-scans','paper-test-scans',false,52428800,array['application/pdf']);
-- No browser policies: signed upload tokens and short-lived delivery are issued
-- only by Pika after current Test ownership authorization.
alter table public.managed_storage_objects drop constraint managed_storage_objects_storage_bucket_check;
alter table public.managed_storage_objects add constraint managed_storage_objects_storage_bucket_check check (storage_bucket in (
  'assignment-artifacts','submission-images','test-documents','classroom-archives','gradex-analytics-extracts','paper-test-scans'
));
alter table public.managed_storage_objects drop constraint managed_storage_objects_check4;
alter table public.managed_storage_objects add constraint managed_storage_objects_check4 check (
  (storage_bucket='classroom-archives' and purpose='classroom_archive')
  or (storage_bucket='gradex-analytics-extracts' and purpose='gradex_extract')
  or (storage_bucket in ('assignment-artifacts','submission-images','test-documents') and purpose not in ('classroom_archive','gradex_extract'))
  or (storage_bucket='paper-test-scans' and purpose='teacher_test_material' and classroom_id is not null
    and resource_type='paper_scan_test' and resource_id is not null and data_subject_user_id is null
    and content_type='application/pdf' and byte_size between 1 and 52428800)
);
-- Classroom deletion owns every managed identity, including historical scan
-- tombstones. Both hot and cold workers use this same exact-object ledger.
alter table public.classroom_purge_objects drop constraint classroom_purge_objects_storage_bucket_check;
alter table public.classroom_purge_objects add constraint classroom_purge_objects_storage_bucket_check check (storage_bucket in (
  'assignment-artifacts','submission-images','test-documents','classroom-archives','gradex-analytics-extracts','paper-test-scans'
));

create index managed_paper_scan_reservations_idx on public.managed_storage_objects(resource_id,content_sha256,created_at desc)
  where storage_bucket='paper-test-scans' and status in ('reserved','verified');

create table private.paper_scan_batches (
  id uuid primary key default gen_random_uuid(),
  test_id uuid not null references public.tests(id) on delete cascade,
  managed_object_id uuid not null unique references public.managed_storage_objects(id) on delete restrict,
  sha256 text not null check (sha256 ~ '^[a-f0-9]{64}$'),
  pages jsonb not null check (jsonb_typeof(pages)='array' and jsonb_array_length(pages) between 1 and 600 and octet_length(pages::text)<=250000),
  resolutions jsonb not null default '[]' check (jsonb_typeof(resolutions)='array' and jsonb_array_length(resolutions)<=2400 and octet_length(resolutions::text)<=500000),
  version integer not null default 1 check (version>0),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique(test_id,sha256)
);
alter table private.paper_scan_batches enable row level security;
revoke all on private.paper_scan_batches from public,anon,authenticated,service_role;

create or replace function public.managed_storage_object_is_referenced(p_object_id uuid)
returns boolean language sql stable security definer set search_path='' as $$
  select exists(select 1 from public.assignment_submission_artifacts where managed_object_id=p_object_id)
    or exists(select 1 from public.managed_storage_json_references where managed_object_id=p_object_id)
    or exists(select 1 from public.teacher_authoring_image_references where managed_object_id=p_object_id)
    or exists(select 1 from public.classroom_archives where managed_object_id=p_object_id)
    or exists(select 1 from public.classroom_archive_restore_expected_objects expected
      join public.classroom_archive_operations operation on operation.id=expected.operation_id
      where expected.managed_object_id=p_object_id and operation.status='snapshot_ready' and operation.snapshot_expires_at>clock_timestamp())
    or exists(select 1 from public.classroom_gradex_extracts where managed_object_id=p_object_id)
    or exists(select 1 from private.paper_scan_batches where managed_object_id=p_object_id)
$$;
revoke all on function public.managed_storage_object_is_referenced(uuid) from public,anon,authenticated;
grant execute on function public.managed_storage_object_is_referenced(uuid) to service_role;

create function private.paper_scan_deleted_v1() returns trigger
language plpgsql security definer set search_path='' as $$
begin
  perform public.queue_managed_storage_cleanup(old.managed_object_id,'paper_scan_batch_deleted');
  return old;
end;
$$;
create constraint trigger paper_scan_deleted after delete on private.paper_scan_batches
  deferrable initially deferred for each row execute function private.paper_scan_deleted_v1();

-- Shared packets cannot be selectively erased during an individual purge.
-- Explicit teacher batch removal queues whole-PDF deletion first.
create function private.paper_scan_blocks_student_purge_v1(p_classroom_id uuid) returns boolean
language sql stable security definer set search_path='' as $$
 select exists(select 1 from private.paper_scan_batches b join public.tests t on t.id=b.test_id where t.classroom_id=p_classroom_id)
   or exists(select 1 from public.managed_storage_objects o where o.classroom_id=p_classroom_id
     and o.storage_bucket='paper-test-scans' and o.status<>'deleted')
$$;

-- Existing queue gates and lease/identity retention remain unchanged. Known
-- scan holds are excluded before a claim can charge the attempt budget.
create or replace function public.claim_removed_student_cleanup_job(p_lease_token uuid)
returns jsonb language plpgsql security definer set search_path='' as $$
declare v_job private.removed_student_cleanup_jobs;
begin
  if p_lease_token is null then
    raise exception using errcode='22023',message='removed_student_cleanup_lease_required';
  end if;
  perform 1 from private.student_provider_cleanup_settings
    where singleton and automatic_enabled and enabled and live_enabled for share;
  if not found then
    raise exception using errcode='55000',message='removed_student_cleanup_disabled';
  end if;
  perform 1 from private.removed_student_academic_settings
    where singleton and enabled for share;
  if not found then
    raise exception using errcode='55000',message='removed_student_cleanup_academic_disabled';
  end if;
  perform 1 from public.managed_storage_settings
    where singleton and mode='enforced' for share;
  if not found then
    raise exception using errcode='55000',message='removed_student_cleanup_storage_not_enforced';
  end if;
  select * into v_job from private.removed_student_cleanup_jobs job
  where ((job.status in ('queued','retry_wait') and job.next_attempt_at<=clock_timestamp())
     or (job.status='processing' and job.lease_expires_at<=clock_timestamp()))
    and not private.paper_scan_blocks_student_purge_v1(job.classroom_id)
  order by job.next_attempt_at,job.created_at,job.id
  for update skip locked limit 1;
  if not found then return null; end if;
  update private.removed_student_cleanup_jobs set
    status='processing',lease_token=p_lease_token,
    lease_expires_at=clock_timestamp()+interval '2 minutes',
    attempt_count=attempt_count+1,updated_at=clock_timestamp()
  where id=v_job.id returning * into v_job;
  return jsonb_build_object(
    'job_id',v_job.id,'operation_id',v_job.operation_id,
    'teacher_id',v_job.teacher_id,'classroom_id',v_job.classroom_id,
    'student_id',v_job.student_id,'generation_id',v_job.generation_id,
    'attempt_count',v_job.attempt_count);
end;
$$;

create or replace function public.release_removed_student_cleanup_job(
  p_job_id uuid,p_lease_token uuid,p_completed boolean,
  p_error_code text default null,p_retry_delay_seconds integer default 300)
returns boolean language plpgsql security definer set search_path='' as $$
declare v_job private.removed_student_cleanup_jobs;
begin
  if p_job_id is null or p_lease_token is null or p_completed is null
    or (p_error_code is not null and p_error_code !~ '^[a-z0-9_]{1,64}$')
    or p_retry_delay_seconds<30 or p_retry_delay_seconds>3600 then
    raise exception using errcode='22023',message='removed_student_cleanup_release_invalid';
  end if;
  select * into v_job from private.removed_student_cleanup_jobs
    where id=p_job_id for update;
  if not found or v_job.status<>'processing' or v_job.lease_token<>p_lease_token
    or v_job.lease_expires_at<=clock_timestamp() then
    raise exception using errcode='40001',message='removed_student_cleanup_lease_stale';
  end if;
  if p_completed then
    update private.removed_student_cleanup_jobs set
      status='completed',teacher_id=null,classroom_id=null,student_id=null,generation_id=null,lease_token=null,
      lease_expires_at=null,last_error_code=null,completed_at=clock_timestamp(),quarantined_at=null,
      updated_at=clock_timestamp() where id=p_job_id;
  elsif p_error_code='paper_scan_cleanup_pending' then
    -- A failed reserve never reached provider transport. Keep the stable job
    -- and exact lease check, but refund this scan-blocked claim's budget debit.
    update private.removed_student_cleanup_jobs set
      status='retry_wait',lease_token=null,lease_expires_at=null,quarantined_at=null,
      attempt_count=greatest(attempt_count-1,0),last_error_code=p_error_code,
      next_attempt_at=clock_timestamp()+make_interval(secs=>p_retry_delay_seconds),
      updated_at=clock_timestamp() where id=p_job_id;
  elsif p_error_code='cleanup_quarantined' then
    update private.removed_student_cleanup_jobs set
      status='quarantined',lease_token=null,lease_expires_at=null,
      last_error_code=p_error_code,quarantined_at=clock_timestamp(),updated_at=clock_timestamp()
    where id=p_job_id;
  else
    update private.removed_student_cleanup_jobs set
      status='retry_wait',lease_token=null,lease_expires_at=null,quarantined_at=null,
      last_error_code=coalesce(p_error_code,'cleanup_pending'),
      next_attempt_at=clock_timestamp()+make_interval(secs=>p_retry_delay_seconds),
      updated_at=clock_timestamp() where id=p_job_id;
  end if;
  return true;
end;
$$;

-- Ordinary claims add no round trip. Only the worker's exhausted-attempt
-- boundary uses this atomic decision: a concurrent scan is a refunded wait,
-- while an unblocked exhausted job keeps the existing terminal quarantine.
create function public.resolve_removed_student_cleanup_attempt_limit_v1(
 p_job_id uuid,p_lease_token uuid,p_max_attempts integer
) returns text language plpgsql security definer set search_path='' as $$
declare v_classroom_id uuid; v_job private.removed_student_cleanup_jobs;
begin
 if p_job_id is null or p_lease_token is null or p_max_attempts is null or p_max_attempts not between 1 and 100000 then
   raise exception using errcode='22023',message='removed_student_cleanup_attempt_limit_invalid'; end if;
 select classroom_id into v_classroom_id from private.removed_student_cleanup_jobs where id=p_job_id;
 -- Match scan intake's classroom serialization before taking the queue row.
 perform 1 from public.classrooms where id=v_classroom_id for update;
 select * into v_job from private.removed_student_cleanup_jobs where id=p_job_id for update;
 if not found or v_job.status<>'processing' or v_job.lease_token<>p_lease_token
   or v_job.lease_expires_at<=clock_timestamp() or v_job.classroom_id is distinct from v_classroom_id then
   raise exception using errcode='40001',message='removed_student_cleanup_lease_stale'; end if;
 if v_job.attempt_count<p_max_attempts then
   raise exception using errcode='22023',message='removed_student_cleanup_attempt_limit_not_reached'; end if;
 if private.paper_scan_blocks_student_purge_v1(v_job.classroom_id) then
   perform public.release_removed_student_cleanup_job(p_job_id,p_lease_token,false,'paper_scan_cleanup_pending',240);
   return 'paper_scan_wait';
 end if;
 perform public.release_removed_student_cleanup_job(p_job_id,p_lease_token,false,'cleanup_quarantined',240);
 return 'quarantined';
end;
$$;
revoke all on function public.resolve_removed_student_cleanup_attempt_limit_v1(uuid,uuid,integer) from public,anon,authenticated;
grant execute on function public.resolve_removed_student_cleanup_attempt_limit_v1(uuid,uuid,integer) to service_role;

-- Preserve every existing ownership, provider, attendance and rollout decision,
-- including the293 cleanup-admission projection. Add the shared-packet hold only
-- after the current prerequisite computation would otherwise permit progress.
alter function public.get_student_purge_inventory(uuid,uuid,uuid) rename to get_student_purge_inventory_before_paper_scans_340;
create function public.get_student_purge_inventory(p_teacher_id uuid,p_classroom_id uuid,p_student_id uuid) returns jsonb
language plpgsql security definer set search_path='' as $$
declare original jsonb;
begin
 original:=public.get_student_purge_inventory_before_paper_scans_340(p_teacher_id,p_classroom_id,p_student_id);
 if original->>'ok'='true' and (coalesce((original->>'deletion_available')::boolean,false)
     or coalesce((original->>'can_reserve_cleanup')::boolean,false))
   and private.paper_scan_blocks_student_purge_v1(p_classroom_id) then
   return original||jsonb_build_object('deletion_available',false,'can_reserve_cleanup',false,
     'unavailable_reason','Remove paper scan batches and let unfinished uploads expire and file cleanup finish before permanently deleting a student.',
     'cleanup_unavailable_reason','Remove paper scan batches and let unfinished uploads expire and file cleanup finish before permanently deleting a student.');
 end if;
 return original;
end;
$$;
revoke all on function public.get_student_purge_inventory_before_paper_scans_340(uuid,uuid,uuid) from public,anon,authenticated,service_role;
revoke all on function public.get_student_purge_inventory(uuid,uuid,uuid) from public,anon,authenticated;
grant execute on function public.get_student_purge_inventory(uuid,uuid,uuid) to service_role;

create function private.paper_scan_student_purge_guard_v1() returns trigger
language plpgsql security definer set search_path='' as $$
begin
  perform 1 from public.classrooms where id=new.classroom_id for update;
  if private.paper_scan_blocks_student_purge_v1(new.classroom_id) then
    raise exception using errcode='55000',message='paper_scan_packets_require_removal_before_student_purge';
  end if;
  return new;
end;
$$;
create trigger paper_scan_student_purge_guard before insert on public.student_purge_fences
  for each row execute function private.paper_scan_student_purge_guard_v1();

-- Bucket-specific immutable write guard. Generic managed cleanup remains the
-- sole deletion authority; cancelled/interrupted reservations are swept there.
create function private.paper_scan_object_guard_v1() returns trigger
language plpgsql security definer set search_path='' as $$
declare o public.managed_storage_objects;
begin
  if (case when tg_op='DELETE' then old.bucket_id else new.bucket_id end)<>'paper-test-scans' then
    if tg_op='UPDATE' and old.bucket_id='paper-test-scans' then raise exception 'paper_scan_object_immutable'; end if;
    return case when tg_op='DELETE' then old else new end;
  end if;
  perform public.lock_managed_storage_protocol();
  select * into o from public.managed_storage_objects where storage_bucket='paper-test-scans'
    and storage_path=case when tg_op='DELETE' then old.name else new.name end for update;
  perform public.managed_storage_exact_lock('paper-test-scans',case when tg_op='DELETE' then old.name else new.name end);
  if o.id is null then raise exception 'paper_scan_reservation_required'; end if;
  if tg_op='DELETE' then
    -- A whole-class purge may destroy a shared packet while it is referenced.
    -- The live, teacher-bound fence and exact object lease are the authority;
    -- a bare operation id or generic cleanup status can never authorize this.
    if exists(select 1 from public.classroom_purge_objects p
      join public.classroom_purge_operations op on op.id=p.operation_id
      where p.managed_storage_object_id=o.id and p.storage_bucket=old.bucket_id and p.storage_path=old.name
        and p.storage_path_sha256=public.managed_storage_identity_sha256(old.bucket_id,old.name)
        and p.status='processing' and p.lease_token is not null and p.lease_expires_at>clock_timestamp()
        and op.classroom_id=o.classroom_id and op.status in ('deleting_objects','failed')
        and ((op.purge_scope='hot_classroom' and exists(select 1 from public.classroom_purge_fences f
          where f.operation_id=op.id and f.classroom_id=op.classroom_id and f.teacher_id=op.teacher_id))
        or (op.purge_scope='cold_classroom' and exists(select 1 from public.cold_classroom_purge_fences f
          where f.operation_id=op.id and f.classroom_id=op.classroom_id and f.teacher_id=op.teacher_id)))) then
      return old;
    end if;
    if o.status<>'cleanup_processing' or public.managed_storage_object_is_referenced(o.id) then raise exception 'paper_scan_cleanup_authority_required'; end if;
    return old;
  end if;
  if tg_op='UPDATE' then raise exception 'paper_scan_object_immutable'; end if;
  if o.status<>'reserved' or o.reservation_expires_at<=clock_timestamp() then raise exception 'paper_scan_reservation_expired'; end if;
  return new;
end;
$$;
create trigger paper_scan_object_guard before insert or update or delete on storage.objects
  for each row execute function private.paper_scan_object_guard_v1();

create function private.paper_scan_batch_json_v1(b private.paper_scan_batches) returns jsonb
language sql stable set search_path='' as $$
 select jsonb_build_object('id',b.id,'sha256',b.sha256,'pageCount',jsonb_array_length(b.pages),
   'version',b.version,'createdAt',b.created_at,'updatedAt',b.updated_at,'pages',b.pages,'resolutions',b.resolutions,
   'storagePath',(select storage_path from public.managed_storage_objects where id=b.managed_object_id))
$$;

-- One service-only transaction boundary. Read DTOs contain no answer keys,
-- printed source snapshots, region maps, or storage credentials.
create function public.paper_scan_intake_v1(p_actor_id uuid,p_actor_mode text,p_test_id uuid,p_operation text,p_input jsonb default '{}')
returns jsonb language plpgsql security definer set search_path='' as $$
declare
 t public.tests; c public.classrooms; b private.paper_scan_batches; o public.managed_storage_objects;
 h text; path text; object_id uuid; n integer; item jsonb; f private.paper_test_forms; version_value integer;
begin
 if p_actor_id is null or p_actor_mode is null or p_actor_mode not in ('existing','shared') or p_test_id is null
   or p_operation is null or p_operation not in ('context','batch','prepare','save','update','delete')
   or jsonb_typeof(p_input) is distinct from 'object' or octet_length(p_input::text)>800000 then
   raise exception using errcode='PT400',message='Invalid scan request';
 end if;
 perform public.lock_managed_storage_protocol();
 select x.* into t from public.tests x where x.id=p_test_id for share;
 select x.* into c from public.classrooms x where x.id=t.classroom_id for share;
 if t.id is null or c.teacher_id is distinct from p_actor_id or c.archived_at is not null then
   raise exception using errcode='PT403',message='Test unavailable'; end if;
 perform 1 from public.users where id=p_actor_id and (p_actor_mode='shared' or role='teacher') for share;
 if not found then raise exception using errcode='PT403',message='Test unavailable'; end if;
 if exists(select 1 from public.student_purge_fences where classroom_id=c.id)
   or exists(select 1 from public.classroom_purge_fences where classroom_id=c.id)
   or coalesce(public.is_classroom_archive_maintenance_mode('restore'),false)
   or coalesce(public.is_classroom_archive_maintenance_mode('compaction'),false) then
   raise exception using errcode='PT409',message='Classroom maintenance in progress'; end if;
 if p_operation='context' then
   return jsonb_build_object('forms',coalesce((select jsonb_agg(jsonb_build_object('code',form_code,'copies',copies,'pageCount',jsonb_array_length(answer_pages)) order by issued_at,form_code) from private.paper_test_forms where test_id=t.id),'[]'::jsonb),
     'roster',coalesce((select jsonb_agg(jsonb_strip_nulls(jsonb_build_object('id',r.student_id,'name',r.name,
       'label',case when r.name='' or r.same_name_count>1 then coalesce(nullif(r.name,''),'Unnamed student')||' ('||r.email||')' else null end)) order by r.student_id)
       from (select e.student_id,u.email,btrim(regexp_replace(concat_ws(' ',p.first_name,p.last_name),'\s+',' ','g')) as name,
         count(*) over(partition by lower(regexp_replace(btrim(concat_ws(' ',p.first_name,p.last_name)),'\s+',' ','g'))) as same_name_count
         from public.classroom_enrollments e join public.users u on u.id=e.student_id
         left join public.student_profiles p on p.user_id=e.student_id where e.classroom_id=c.id) r),'[]'::jsonb),
     'batches',coalesce((select jsonb_agg(jsonb_build_object('id',x.id,'sha256',x.sha256,'pageCount',jsonb_array_length(x.pages),
       'version',x.version,'createdAt',x.created_at,'updatedAt',x.updated_at) order by x.created_at,x.id)
       from private.paper_scan_batches x where x.test_id=t.id),'[]'::jsonb));
 end if;
 if p_operation in ('batch','update','delete') then
   select * into b from private.paper_scan_batches where test_id=t.id and id=(p_input->>'batchId')::uuid for update;
   if not found then raise exception using errcode='PT404',message='Scan batch unavailable'; end if;
   if p_operation='batch' then return private.paper_scan_batch_json_v1(b); end if;
   if p_operation='delete' then
     delete from private.paper_scan_batches where id=b.id;
     return jsonb_build_object('deleted',true);
   end if;
 end if;
 if p_operation in ('prepare','save') then
   h:=p_input->>'sha256';
   if h is null or h!~'^[a-f0-9]{64}$' then raise exception using errcode='PT400',message='Invalid PDF digest'; end if;
   if not exists(select 1 from private.paper_test_forms where test_id=t.id) then raise exception using errcode='PT409',message='Print a Test form before importing scans'; end if;
   -- Serialize this Test/digest independently of the immutable storage path.
   -- A cleanup tombstone or expired lease must never poison future uploads.
   perform pg_advisory_xact_lock(hashtextextended('paper_scan:'||t.id::text||':'||h,0));
   select * into b from private.paper_scan_batches where test_id=t.id and sha256=h;
   if found then
     if p_operation='save' then return private.paper_scan_batch_json_v1(b); end if;
     select * into o from public.managed_storage_objects where id=b.managed_object_id for update;
   else
     select * into o from public.managed_storage_objects where storage_bucket='paper-test-scans'
       and classroom_id=c.id and resource_type='paper_scan_test' and resource_id=t.id and content_sha256=h
       and status in ('reserved','verified') and reservation_expires_at>clock_timestamp()
       order by created_at desc,id desc limit 1 for update;
   end if;
   if p_operation='prepare' then
     n:=(p_input->>'byteSize')::integer;
     if n is null or n not between 1 and 52428800 then raise exception using errcode='PT400',message='Invalid PDF size'; end if;
     if o.id is null then
       object_id:=gen_random_uuid(); path:=t.id::text||'/'||h||'/'||object_id::text||'.pdf';
       select * into o from public.begin_managed_storage_upload(object_id,'paper-test-scans',path,c.id,null,null,
         'teacher_test_material',p_actor_id,null,'paper_scan_test',t.id,'application/pdf',n);
       update public.managed_storage_objects set content_sha256=h where id=o.id returning * into o;
     end if;
     if o.classroom_id is distinct from c.id or o.resource_id is distinct from t.id or o.content_sha256 is distinct from h
       or o.byte_size is distinct from n or o.status not in ('reserved','verified','ready') then
       raise exception using errcode='PT409',message='Scan upload unavailable'; end if;
     return jsonb_build_object('path',o.storage_path,'uploaded',exists(select 1 from storage.objects where bucket_id='paper-test-scans' and name=o.storage_path));
   end if;
   path:=p_input->>'storagePath';
   if o.id is null or path is null or path is distinct from o.storage_path
     or path is distinct from t.id::text||'/'||h||'/'||o.id::text||'.pdf'
     or o.classroom_id is distinct from c.id or o.resource_id is distinct from t.id or o.content_sha256 is distinct from h
     or o.status not in ('reserved','verified') or o.reservation_expires_at<=clock_timestamp() then
     raise exception using errcode='PT409',message='Scan upload unavailable'; end if;
   if jsonb_typeof(p_input->'pages') is distinct from 'array' then raise exception using errcode='PT400',message='Invalid page evidence'; end if;
   n:=jsonb_array_length(p_input->'pages');
   if n not between 1 and 600 or octet_length((p_input->'pages')::text)>250000 then raise exception using errcode='PT400',message='Invalid page evidence'; end if;
   for item in select value from jsonb_array_elements(p_input->'pages') loop
     if jsonb_typeof(item) is distinct from 'object' or item->>'ordinal' is null or (item->>'ordinal')::integer not between 1 and n
       or length(coalesce(item->>'barcode',''))>120 or length(coalesce(item->>'name',''))>200
       or item - array['ordinal','barcode','name'] <> '{}'::jsonb then raise exception using errcode='PT400',message='Invalid page evidence'; end if;
   end loop;
   if (select count(distinct value->>'ordinal') from jsonb_array_elements(p_input->'pages'))<>n then raise exception using errcode='PT400',message='Duplicate page ordinal'; end if;
   if not exists(select 1 from storage.objects where bucket_id='paper-test-scans' and name=path and metadata->>'mimetype'='application/pdf'
     and (metadata->>'size')::bigint=o.byte_size) then raise exception using errcode='PT409',message='Upload is incomplete'; end if;
   perform public.verify_managed_storage_upload(o.id,h);
   insert into private.paper_scan_batches(test_id,managed_object_id,sha256,pages) values(t.id,o.id,h,p_input->'pages') returning * into b;
   perform public.managed_storage_mark_ready(o.id);
   return private.paper_scan_batch_json_v1(b);
 end if;
 version_value:=(p_input->>'expectedVersion')::integer;
 if version_value is null or version_value<>b.version then raise exception using errcode='PT409',message='Scan review changed. Reload before saving.'; end if;
 if jsonb_typeof(p_input->'resolutions') is distinct from 'array' then raise exception using errcode='PT400',message='Invalid scan resolutions'; end if;
 if jsonb_array_length(p_input->'resolutions')>2400 or octet_length((p_input->'resolutions')::text)>500000 then raise exception using errcode='PT400',message='Invalid scan resolutions'; end if;
 for item in select value from jsonb_array_elements(p_input->'resolutions') loop
   if jsonb_typeof(item) is distinct from 'object' or item->>'kind' is null or item->>'kind' not in ('student','duplicate','missing','locate','exclude','discardBooklet') then raise exception using errcode='PT400',message='Invalid scan resolution'; end if;
   if (item->>'kind'='student' and item-array['kind','form','booklet','studentId']<>'{}'::jsonb)
     or (item->>'kind'='duplicate' and item-array['kind','form','booklet','page','ordinal']<>'{}'::jsonb)
     or (item->>'kind'='missing' and item-array['kind','form','booklet','page']<>'{}'::jsonb)
     or (item->>'kind'='locate' and item-array['kind','form','booklet','page','ordinal']<>'{}'::jsonb)
     or (item->>'kind'='exclude' and item-array['kind','ordinal']<>'{}'::jsonb)
     or (item->>'kind'='discardBooklet' and item-array['kind','form','booklet']<>'{}'::jsonb) then
     raise exception using errcode='PT400',message='Unknown scan resolution field'; end if;
   if item->>'kind' in ('duplicate','locate','exclude') and (item->>'ordinal' is null or (item->>'ordinal')::integer not between 1 and jsonb_array_length(b.pages)) then raise exception using errcode='PT400',message='Invalid scan ordinal'; end if;
   if item->>'kind'<>'exclude' then
     select * into f from private.paper_test_forms where test_id=t.id and form_code=item->>'form' for share;
     if not found or item->>'booklet' is null or item->>'booklet' !~ '^[0-9]{1,3}$' or (item->>'booklet')::integer not between 1 and f.copies then raise exception using errcode='PT400',message='Unknown issued booklet'; end if;
     if item->>'kind' not in ('student','discardBooklet') and (item->>'page' is null or (item->>'page')::integer not between 1 and jsonb_array_length(f.answer_pages)) then raise exception using errcode='PT400',message='Invalid booklet page'; end if;
     if item->>'kind'='student' then
       perform 1 from public.classroom_enrollments where classroom_id=c.id and student_id=(item->>'studentId')::uuid for share;
       if not found then raise exception using errcode='PT409',message='Student is no longer in the classroom roster'; end if;
     end if;
   end if;
 end loop;
 update private.paper_scan_batches set resolutions=p_input->'resolutions',version=version+1,updated_at=now() where id=b.id returning * into b;
 return private.paper_scan_batch_json_v1(b);
exception when invalid_text_representation or numeric_value_out_of_range then
 raise exception using errcode='PT400',message='Invalid scan value';
end;
$$;
revoke all on function private.paper_scan_deleted_v1(),private.paper_scan_blocks_student_purge_v1(uuid),private.paper_scan_student_purge_guard_v1(),private.paper_scan_object_guard_v1(),private.paper_scan_batch_json_v1(private.paper_scan_batches) from public,anon,authenticated,service_role;
revoke all on function public.paper_scan_intake_v1(uuid,text,uuid,text,jsonb) from public,anon,authenticated;
grant execute on function public.paper_scan_intake_v1(uuid,text,uuid,text,jsonb) to service_role;
commit;
