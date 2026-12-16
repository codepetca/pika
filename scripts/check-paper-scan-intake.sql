-- Rollback-only synthetic contract; use an owned disposable replay through340.
\set ON_ERROR_STOP on
begin;
-- Synthetic metadata only; the transaction rolls back. Actual file deletion
-- is separately exercised through Storage API in the end-to-end rehearsal.
set local storage.allow_delete_query='true';
insert into public.users(id,email,role) values
 ('ab350000-0000-4000-8000-000000000001','scan-owner@example.invalid','teacher'),
 ('ab350000-0000-4000-8000-000000000002','scan-other@example.invalid','teacher'),
 ('ab350000-0000-4000-8000-000000000003','scan-student@example.invalid','student'),
 ('ab350000-0000-4000-8000-000000000004','scan-outsider@example.invalid','student');
insert into public.classrooms(id,teacher_id,title,class_code) values
 ('ab350000-0000-4000-8000-000000000010','ab350000-0000-4000-8000-000000000001','Scan contract','SCAN350');
insert into public.classroom_enrollments(classroom_id,student_id) values
 ('ab350000-0000-4000-8000-000000000010','ab350000-0000-4000-8000-000000000003');
insert into public.tests(id,classroom_id,title,created_by,status,documents) values
 ('ab350000-0000-4000-8000-000000000020','ab350000-0000-4000-8000-000000000010','Scan contract','ab350000-0000-4000-8000-000000000001','closed','[]');
insert into private.paper_test_forms(form_code,test_id,copies,source,question_rows,answer_pages)
 values('SCANFORM0001','ab350000-0000-4000-8000-000000000020',2,'{"secretKey":"must-not-leave"}','{}','[{"page":1,"regions":[]},{"page":2,"regions":[]}]');
do $$
declare
 actor constant uuid:='ab350000-0000-4000-8000-000000000001';
 tid constant uuid:='ab350000-0000-4000-8000-000000000020';
 cid constant uuid:='ab350000-0000-4000-8000-000000000010';
 student constant uuid:='ab350000-0000-4000-8000-000000000003';
 r jsonb; b jsonb; b2 jsonb; object_id uuid; h text:=repeat('a',64); path text; expired_path text;
 pages jsonb:='[{"ordinal":1,"barcode":"P1|SCANFORM0001|001|2|2","name":"Synthetic Learner"},{"ordinal":2,"barcode":"P1|SCANFORM0001|001|1|2","name":null}]';
 decision jsonb;
begin
 assert not has_table_privilege('service_role','private.paper_scan_batches','select');
 assert not has_function_privilege('anon','public.paper_scan_intake_v1(uuid,text,uuid,text,jsonb)','execute');
 assert not has_function_privilege('authenticated','public.paper_scan_intake_v1(uuid,text,uuid,text,jsonb)','execute');
 assert (select public=false from storage.buckets where id='paper-test-scans');
 r:=public.paper_scan_intake_v1(actor,'existing',tid,'context');
 assert r->'forms'->0->>'code'='SCANFORM0001';
 assert r->'roster'->0->>'id'=student::text;
 assert r->'roster'->0->>'name'='';
 assert r->'roster'->0->>'label'='Unnamed student (scan-student@example.invalid)';
 assert r::text not like '%secretKey%' and r::text not like '%regions%';
 begin
   perform public.paper_scan_intake_v1('ab350000-0000-4000-8000-000000000002','existing',tid,'context');
   raise exception 'Cross-owner read accepted';
 exception when sqlstate 'PT403' then null; end;
 begin
   perform public.paper_scan_intake_v1(student,'shared',tid,'context');
   raise exception 'Student read accepted';
 exception when sqlstate 'PT403' then null; end;
 r:=public.paper_scan_intake_v1(actor,'existing',tid,'prepare',jsonb_build_object('sha256',h,'byteSize',100));
 path:=r->>'path'; assert path like tid::text||'/'||h||'/%'; assert r->>'uploaded'='false';
 assert public.paper_scan_intake_v1(actor,'existing',tid,'prepare',jsonb_build_object('sha256',h,'byteSize',100))=r;
 -- An interrupted reservation may expire without leaving a durable batch.
 expired_path:=path;
 update public.managed_storage_objects set reservation_expires_at=clock_timestamp()-interval '1 second'
   where storage_bucket='paper-test-scans' and storage_path=expired_path;
 r:=public.paper_scan_intake_v1(actor,'existing',tid,'prepare',jsonb_build_object('sha256',h,'byteSize',100));
 path:=r->>'path'; assert path<>expired_path and r->>'uploaded'='false';
 begin
   insert into storage.objects(bucket_id,name,metadata) values('paper-test-scans',expired_path,'{"mimetype":"application/pdf","size":100}');
   raise exception 'Expired upload reservation accepted';
 exception when raise_exception then
   if sqlerrm='Expired upload reservation accepted' then raise; end if;
 end;
 begin
   perform public.paper_scan_intake_v1(actor,'existing',tid,'save',jsonb_build_object('sha256',h,'storagePath',expired_path,'pages',pages));
   raise exception 'Replaced reservation accepted';
 exception when sqlstate 'PT409' then null; end;
 begin
   perform public.paper_scan_intake_v1(actor,'existing',tid,'save',jsonb_build_object('sha256',h,'storagePath',path,'pages',pages));
   raise exception 'Missing upload accepted';
 exception when sqlstate 'PT409' then null; end;
 insert into storage.objects(bucket_id,name,metadata) values('paper-test-scans',path,'{"mimetype":"application/pdf","size":100}');
 b:=public.paper_scan_intake_v1(actor,'existing',tid,'save',jsonb_build_object('sha256',h,'storagePath',path,'pages',pages));
 assert b->>'version'='1' and b->>'pageCount'='2' and b->>'storagePath'=path;
 r:=public.paper_scan_intake_v1(actor,'existing',tid,'context'); assert r::text not like '%storagePath%' and r::text not like '%'||path||'%';
 assert public.paper_scan_intake_v1(actor,'existing',tid,'save',jsonb_build_object('sha256',h,'pages','[]'::jsonb))=b;
 select managed_object_id into object_id from private.paper_scan_batches where id=(b->>'id')::uuid;
 assert public.managed_storage_object_is_referenced(object_id);
 begin
   update storage.objects set metadata=metadata||'{"changed":true}' where bucket_id='paper-test-scans' and name=path;
   raise exception 'Uploaded bytes were mutable';
 exception when raise_exception then
   if sqlerrm='Uploaded bytes were mutable' then raise; end if;
 end;
 begin
   delete from storage.objects where bucket_id='paper-test-scans' and name=path;
   raise exception 'Live PDF was deleted';
 exception when raise_exception then
   if sqlerrm='Live PDF was deleted' then raise; end if;
 end;
 begin
   insert into public.student_purge_fences(classroom_id,student_id,operation_id,teacher_id)
     values(cid,student,'ab350000-0000-4000-8000-000000000099',actor);
   raise exception 'Mixed-packet individual purge accepted';
 exception when sqlstate '55000' then
   assert sqlerrm='paper_scan_packets_require_removal_before_student_purge';
 end;
 decision:=jsonb_build_array(jsonb_build_object('kind','student','form','SCANFORM0001','booklet',1,'studentId',student));
 b2:=public.paper_scan_intake_v1(actor,'existing',tid,'update',jsonb_build_object('batchId',b->>'id','expectedVersion',1,'resolutions',decision));
 assert b2->>'version'='2';
 begin
   perform public.paper_scan_intake_v1(actor,'existing',tid,'update',jsonb_build_object('batchId',b->>'id','expectedVersion',1,'resolutions','[]'::jsonb));
   raise exception 'Lost-update protection failed';
 exception when sqlstate 'PT409' then null; end;
 begin
   perform public.paper_scan_intake_v1(actor,'existing',tid,'update',jsonb_build_object('batchId',b->>'id','expectedVersion',2,'resolutions',jsonb_build_array(jsonb_build_object('kind','student','form','SCANFORM0001','booklet',1,'studentId','ab350000-0000-4000-8000-000000000004'))));
   raise exception 'Outsider roster assignment accepted';
 exception when sqlstate 'PT409' then null; end;
 begin
   perform public.paper_scan_intake_v1(actor,'existing',tid,'update',jsonb_build_object('batchId',b->>'id','expectedVersion',2,'resolutions','[{"kind":"missing","form":"UNKNOWN00001","booklet":1,"page":1}]'::jsonb));
   raise exception 'Unissued form accepted';
 exception when sqlstate 'PT400' then null; end;
 insert into public.student_profiles(user_id,first_name,last_name) values
   (student,'Alex','Lee'),('ab350000-0000-4000-8000-000000000004','Alex','Lee');
 insert into public.classroom_enrollments(classroom_id,student_id) values(cid,'ab350000-0000-4000-8000-000000000004');
 r:=public.paper_scan_intake_v1(actor,'existing',tid,'context');
 assert (select count(*) from jsonb_array_elements(r->'roster') value where value->>'name'='Alex Lee' and value ? 'label')=2;
 b2:=public.paper_scan_intake_v1(actor,'existing',tid,'update',jsonb_build_object('batchId',b->>'id','expectedVersion',2,
   'resolutions','[{"kind":"discardBooklet","form":"SCANFORM0001","booklet":1}]'::jsonb));
 assert b2->>'version'='3' and b2->'resolutions'->0->>'kind'='discardBooklet';
 delete from public.classroom_enrollments where classroom_id=cid and student_id=student;
 r:=public.paper_scan_intake_v1(actor,'existing',tid,'batch',jsonb_build_object('batchId',b->>'id'));
 assert r->'resolutions'->0->>'kind'='discardBooklet';
 update public.users set role='student' where id=actor;
 begin
   perform public.paper_scan_intake_v1(actor,'existing',tid,'context'); raise exception 'Revoked teacher accepted';
 exception when sqlstate 'PT403' then null; end;
 perform public.paper_scan_intake_v1(actor,'shared',tid,'context');
 update public.users set role='teacher' where id=actor;
 update public.classrooms set archived_at=now() where id=cid;
 begin
   perform public.paper_scan_intake_v1(actor,'shared',tid,'batch',jsonb_build_object('batchId',b->>'id')); raise exception 'Archived batch exposed';
 exception when sqlstate 'PT403' then null; end;
 update public.classrooms set archived_at=null where id=cid;
 assert not exists(select 1 from public.test_attempts where test_id=tid);
 assert not exists(select 1 from public.test_responses where test_id=tid);
 r:=public.paper_scan_intake_v1(actor,'existing',tid,'delete',jsonb_build_object('batchId',b->>'id'));
 assert r->>'deleted'='true';
end $$;
set constraints all immediate;
do $$ begin
 assert not exists(select 1 from private.paper_scan_batches where test_id='ab350000-0000-4000-8000-000000000020');
 assert exists(select 1 from public.managed_storage_objects where storage_bucket='paper-test-scans' and resource_id='ab350000-0000-4000-8000-000000000020' and status='cleanup_pending');
end $$;
-- Only this rollback transaction enables the existing cleanup protocol.
update public.managed_storage_settings set mode='enforced',activated_at=now(),readiness_verified_at=now(),readiness_digest=repeat('f',64);
do $$
declare o public.managed_storage_objects; token uuid:=gen_random_uuid(); r jsonb; b jsonb; old_path text;
 actor constant uuid:='ab350000-0000-4000-8000-000000000001';
 tid constant uuid:='ab350000-0000-4000-8000-000000000020';
 h text:=repeat('a',64); new_path text;
begin
 select storage_path into old_path from public.managed_storage_objects where storage_bucket='paper-test-scans' and status='cleanup_pending';
 for o in select * from public.claim_managed_storage_cleanup(token,25,120) where storage_bucket='paper-test-scans' loop
   assert o.status='cleanup_processing';
   if o.storage_path=old_path then
     r:=public.paper_scan_intake_v1(actor,'existing',tid,'prepare',jsonb_build_object('sha256',h,'byteSize',100));
     assert r->>'path'<>old_path and r->>'uploaded'='false';
   end if;
   delete from storage.objects where bucket_id=o.storage_bucket and name=o.storage_path;
   assert public.complete_managed_storage_cleanup(o.id,token);
   assert exists(select 1 from public.managed_storage_objects where id=o.id and status='deleted');
 end loop;
 -- Tombstones stay durable; the same valid PDF gets a fresh immutable identity.
 r:=public.paper_scan_intake_v1(actor,'existing',tid,'prepare',jsonb_build_object('sha256',h,'byteSize',100));
 new_path:=r->>'path'; assert new_path<>old_path and r->>'uploaded'='false';
 insert into storage.objects(bucket_id,name,metadata) values('paper-test-scans',new_path,'{"mimetype":"application/pdf","size":100}');
 b:=public.paper_scan_intake_v1(actor,'existing',tid,'save',jsonb_build_object('sha256',h,'storagePath',new_path,
   'pages','[{"ordinal":1,"barcode":null,"name":null}]'::jsonb));
 assert b->>'storagePath'=new_path and b->>'sha256'=h;
 assert public.paper_scan_intake_v1(actor,'existing',tid,'save',jsonb_build_object('sha256',h,'storagePath',new_path,'pages','[]'::jsonb))=b;
 assert (select count(*) from private.paper_scan_batches where test_id=tid and sha256=h)=1;
end $$;
-- Existing impact prerequisites retain precedence; eligible students see the
-- shared-packet hold before confirmation instead of a failed begin operation.
do $$
declare base jsonb; impact jsonb;
 actor uuid:='ab350000-0000-4000-8000-000000000001';
 cid uuid:='ab350000-0000-4000-8000-000000000010';
 learner uuid:='ab350000-0000-4000-8000-000000000004';
begin
 base:=public.get_student_purge_inventory_before_paper_scans_340(actor,cid,learner);
 impact:=public.get_student_purge_inventory(actor,cid,learner);
 assert impact=base;
 update public.student_purge_settings set rollout_mode='enabled',canary_teacher_id=null,canary_classroom_id=null,canary_student_id=null;
 base:=public.get_student_purge_inventory_before_paper_scans_340(actor,cid,learner);
 assert base->>'deletion_available'='true',base::text;
 impact:=public.get_student_purge_inventory(actor,cid,learner);
 assert impact->>'deletion_available'='false' and impact->>'can_reserve_cleanup'='false';
 assert impact->>'unavailable_reason' like 'Remove paper scan batches%';
 assert impact->>'cleanup_unavailable_reason'=impact->>'unavailable_reason';
 assert impact->'resource_counts'=base->'resource_counts' and impact->'storage_counts'=base->'storage_counts';
end $$;

-- A normal whole-class purge owns live batches AND prior cleanup tombstones.
-- It must delete the bytes under its own exact lease while references remain,
-- then cascade private batch rows before deleting managed identities.
update public.classroom_purge_settings set rollout_mode='enabled',canary_teacher_id=null,canary_classroom_id=null;
update public.classrooms set archived_at=clock_timestamp() where id='ab350000-0000-4000-8000-000000000010';
do $$
declare impact jsonb; result jsonb; leased public.classroom_purge_objects;
 actor uuid:='ab350000-0000-4000-8000-000000000001';
 cid uuid:='ab350000-0000-4000-8000-000000000010';
 operation uuid:='ab350000-0000-4000-8000-000000000080'; token uuid:=gen_random_uuid();
begin
 impact:=public.get_hot_archived_classroom_purge_inventory(actor,cid);
 assert impact->>'deletion_available'='true',impact::text;
 result:=public.begin_hot_archived_classroom_purge(operation,actor,cid,repeat('e',64),impact);
 assert result->>'ok'='true',result::text;
 assert (select count(*) from public.classroom_purge_objects where operation_id=operation and storage_bucket='paper-test-scans')>=3;
 loop
   select * into leased from public.claim_classroom_purge_object(operation,actor,token,60);
   exit when leased.id is null;
   assert leased.storage_bucket='paper-test-scans';
   -- An expired lease or missing exact fence cannot authorize referenced bytes.
   if exists(select 1 from storage.objects where bucket_id=leased.storage_bucket and name=leased.storage_path) then
     update public.classroom_purge_objects set lease_expires_at=clock_timestamp()-interval '1 second' where id=leased.id;
     begin
       delete from storage.objects where bucket_id=leased.storage_bucket and name=leased.storage_path;
       raise exception 'Expired purge lease deleted a referenced scan';
     exception when raise_exception then
       if sqlerrm='Expired purge lease deleted a referenced scan' then raise; end if;
     end;
     update public.classroom_purge_objects set lease_expires_at=clock_timestamp()+interval '1 minute' where id=leased.id;
   end if;
   delete from storage.objects where bucket_id=leased.storage_bucket and name=leased.storage_path;
   assert public.complete_classroom_purge_object(leased.id,actor,token);
 end loop;
 result:=public.finalize_hot_archived_classroom_purge(operation,actor);
 assert result->>'operation_status'='completed',result::text;
 assert not exists(select 1 from public.classrooms where id=cid);
 assert not exists(select 1 from private.paper_scan_batches where test_id='ab350000-0000-4000-8000-000000000020');
 assert not exists(select 1 from private.paper_test_forms where test_id='ab350000-0000-4000-8000-000000000020');
 assert not exists(select 1 from public.managed_storage_objects where classroom_id=cid);
 assert exists(select 1 from public.users where id=actor);
end $$;
set constraints all immediate;
-- Cold recovery can outlive Test deletion while a scan awaits cleanup.
-- Reuse the existing cold-purge fixture's archive lineage with synthetic rows.
insert into public.classrooms(id,teacher_id,title,class_code) values
 ('ab350000-0000-4000-8000-000000000011','ab350000-0000-4000-8000-000000000001','Cold purge fixture','PSCOLD340');
insert into public.tests(id,classroom_id,title,created_by,status,documents) values
 ('ab350000-0000-4000-8000-000000000021','ab350000-0000-4000-8000-000000000011','Cold scan','ab350000-0000-4000-8000-000000000001','closed','[]');
insert into private.paper_test_forms(form_code,test_id,copies,source,question_rows,answer_pages) values
 ('SCANFORM0002','ab350000-0000-4000-8000-000000000021',1,'{}','{}','[{"page":1,"regions":[]}]');
do $$
declare r jsonb; path text;
begin
 r:=public.paper_scan_intake_v1('ab350000-0000-4000-8000-000000000001','existing','ab350000-0000-4000-8000-000000000021','prepare',jsonb_build_object('sha256',repeat('d',64),'byteSize',100));
 path:=r->>'path';
 insert into storage.objects(bucket_id,name,metadata) values('paper-test-scans',path,'{"mimetype":"application/pdf","size":100}');
 perform public.paper_scan_intake_v1('ab350000-0000-4000-8000-000000000001','existing','ab350000-0000-4000-8000-000000000021','save',jsonb_build_object('sha256',repeat('d',64),'storagePath',path,'pages','[{"ordinal":1,"barcode":null,"name":null}]'::jsonb));
 delete from public.tests where id='ab350000-0000-4000-8000-000000000021';
end $$;
set constraints all immediate;
do $$ begin perform public.begin_managed_storage_upload('ab350000-0000-4000-8000-000000000093','classroom-archives','paper-scan-purge/archive.tar.gz',
 'ab350000-0000-4000-8000-000000000011',null,null,'classroom_archive','ab350000-0000-4000-8000-000000000001',null,
 'classroom_archive_operation','ab350000-0000-4000-8000-000000000090','application/gzip',1); end $$;
insert into storage.objects(bucket_id,name) values('classroom-archives','paper-scan-purge/archive.tar.gz');
do $$ begin
 perform public.verify_managed_storage_upload('ab350000-0000-4000-8000-000000000093',repeat('a',64));
 perform public.managed_storage_mark_ready('ab350000-0000-4000-8000-000000000093');
end $$;
insert into public.classroom_archive_operations (
  id, teacher_id, classroom_id, operation_type, request_sha256, status,
  source_revision, source_schema_migration, source_app_commit, retention,
  archive_id, storage_bucket, storage_path, artifact_sha256, content_sha256,
  compressed_byte_size, uncompressed_byte_size, verification,
  snapshot_created_at, snapshot_expires_at, managed_object_id
) values (
  'ab350000-0000-4000-8000-000000000090',
  'ab350000-0000-4000-8000-000000000001',
  'ab350000-0000-4000-8000-000000000011',
  'export', repeat('1', 64), 'completed', 1, '122_cold_fixture', 'fixture',
  '{"mode":"teacher_managed","delete_after":null}'::jsonb,
  'ab350000-0000-4000-8000-000000000091', 'classroom-archives',
  'paper-scan-purge/archive.tar.gz', repeat('a', 64), repeat('b', 64),
  1, 1, '{}'::jsonb, clock_timestamp() - interval '2 minutes',
  clock_timestamp() - interval '1 minute',
  'ab350000-0000-4000-8000-000000000093'
);
insert into public.classroom_archives (
  id, operation_id, classroom_id, teacher_id, format, format_version,
  source_revision, source_schema_migration, source_app_commit, storage_bucket,
  storage_path, artifact_sha256, content_sha256, compressed_byte_size,
  uncompressed_byte_size, resource_counts, storage_object_counts, verification,
  retention, created_at, verified_at, managed_object_id
) values (
  'ab350000-0000-4000-8000-000000000091',
  'ab350000-0000-4000-8000-000000000090',
  'ab350000-0000-4000-8000-000000000011',
  'ab350000-0000-4000-8000-000000000001',
  'pika.classroom-archive', 1, 1, '122_cold_fixture', 'fixture',
  'classroom-archives', 'paper-scan-purge/archive.tar.gz', repeat('a', 64),
  repeat('b', 64), 1, 1, '{}'::jsonb, '{}'::jsonb, '{}'::jsonb,
  '{"mode":"teacher_managed","delete_after":null}'::jsonb,
  clock_timestamp() - interval '2 minutes',
  clock_timestamp() - interval '1 minute',
  'ab350000-0000-4000-8000-000000000093'
);
insert into public.classroom_cold_tombstones (
  classroom_id, teacher_id, archive_id, title, archived_at, compacted_at,
  source_revision
) values (
  'ab350000-0000-4000-8000-000000000011',
  'ab350000-0000-4000-8000-000000000001',
  'ab350000-0000-4000-8000-000000000091', 'Cold purge fixture',
  clock_timestamp() - interval '3 minutes',
  clock_timestamp() - interval '1 minute', 1
);
delete from public.classrooms where id='ab350000-0000-4000-8000-000000000011';
update public.cold_classroom_purge_settings set rollout_mode='enabled',canary_teacher_id=null,canary_classroom_id=null;
do $$
declare impact jsonb; result jsonb; leased public.classroom_purge_objects; token uuid:=gen_random_uuid();
 actor uuid:='ab350000-0000-4000-8000-000000000001'; cid uuid:='ab350000-0000-4000-8000-000000000011';
 archive uuid:='ab350000-0000-4000-8000-000000000091'; operation uuid:='ab350000-0000-4000-8000-000000000081';
begin
 impact:=public.get_cold_archived_classroom_purge_inventory(actor,cid,archive);
 assert impact->>'deletion_available'='true',impact::text;
 result:=public.begin_cold_archived_classroom_purge(operation,actor,cid,archive,repeat('c',64),impact);
 assert result->>'ok'='true',result::text;
 assert exists(select 1 from public.classroom_purge_objects where operation_id=operation and storage_bucket='paper-test-scans');
 loop
   select * into leased from public.claim_cold_classroom_purge_object(operation,actor,token,60);
   exit when leased.id is null;
   delete from storage.objects where bucket_id=leased.storage_bucket and name=leased.storage_path;
   assert public.complete_classroom_purge_object(leased.id,actor,token);
 end loop;
 result:=public.finalize_cold_archived_classroom_purge(operation,actor);
 assert result->>'operation_status'='completed',result::text;
 assert not exists(select 1 from public.managed_storage_objects where classroom_id=cid);
 assert not exists(select 1 from public.classroom_cold_tombstones where classroom_id=cid);
 assert exists(select 1 from public.users where id=actor);
end $$;
rollback;

-- Genuine automatic removal queue integration, entirely rolled back. No live
-- provider transport: only local reservation/lease RPCs and synthetic metadata.
begin;
set local statement_timeout='30s';
set local storage.allow_delete_query='true';
do $$ begin
 assert not exists(select 1 from vault.decrypted_secrets where name in
   ('pika_removed_student_cleanup_worker_url','pika_removed_student_cleanup_worker_secret')),
   'Automatic cleanup fixture requires no worker transport secrets';
 assert not has_function_privilege('anon','public.resolve_removed_student_cleanup_attempt_limit_v1(uuid,uuid,integer)','execute');
 assert not has_function_privilege('authenticated','public.resolve_removed_student_cleanup_attempt_limit_v1(uuid,uuid,integer)','execute');
end $$;
insert into public.users(id,email,role,workos_user_id) values
 ('ab370000-0000-4000-8000-000000000001','scan-auto-owner@example.invalid','teacher','user_scan_auto_owner'),
 ('ab370000-0000-4000-8000-000000000002','scan-auto-student@example.invalid','student','user_scan_auto_student');
insert into public.student_profiles(user_id,first_name,last_name) values('ab370000-0000-4000-8000-000000000002','Synthetic','Removal');
insert into public.classrooms(id,teacher_id,title,class_code) values
 ('ab370000-0000-4000-8000-000000000010','ab370000-0000-4000-8000-000000000001','Automatic paper hold','PSAUTO340');
insert into public.classroom_roster(id,classroom_id,email) values
 ('ab370000-0000-4000-8000-000000000020','ab370000-0000-4000-8000-000000000010','scan-auto-student@example.invalid');
update private.student_provider_cleanup_settings set enabled=true,live_enabled=true,automatic_enabled=true,
 eligible_after=clock_timestamp()-interval '1 second',pal_origin='https://pal.example.invalid',
 pal_integration_id='ab370000-0000-4000-8000-000000000040',bara_origin='https://bara.example.invalid',installation_ref='scan_auto_fixture' where singleton;
update private.removed_student_academic_settings set enabled=true where singleton;
update public.managed_storage_settings set mode='enforced',activated_at=clock_timestamp(),
 readiness_verified_at=clock_timestamp(),readiness_digest=repeat('e',64) where singleton;
insert into public.classroom_enrollments(id,classroom_id,student_id,created_at) values
 ('ab370000-0000-4000-8000-000000000030','ab370000-0000-4000-8000-000000000010','ab370000-0000-4000-8000-000000000002',clock_timestamp());
insert into public.attendance_roster_mappings(classroom_id) values('ab370000-0000-4000-8000-000000000010');
insert into public.attendance_principal_mappings(user_id) values('ab370000-0000-4000-8000-000000000001');
insert into public.attendance_participant_mappings(classroom_id,student_id) values
 ('ab370000-0000-4000-8000-000000000010','ab370000-0000-4000-8000-000000000002');
insert into public.tests(id,classroom_id,title,created_by,status,documents) values
 ('ab370000-0000-4000-8000-000000000050','ab370000-0000-4000-8000-000000000010','Automatic hold scan','ab370000-0000-4000-8000-000000000001','closed','[]');
insert into private.paper_test_forms(form_code,test_id,copies,source,question_rows,answer_pages) values
 ('AUTOSCAN0001','ab370000-0000-4000-8000-000000000050',1,'{}','{}','[{"page":1,"regions":[]}]');
create function pg_temp.add_automatic_scan_hold(p_digest text) returns uuid language plpgsql as $$
declare r jsonb; batch jsonb;
begin
 r:=public.paper_scan_intake_v1('ab370000-0000-4000-8000-000000000001','existing','ab370000-0000-4000-8000-000000000050','prepare',jsonb_build_object('sha256',p_digest,'byteSize',100));
 insert into storage.objects(bucket_id,name,metadata) values('paper-test-scans',r->>'path','{"mimetype":"application/pdf","size":100}');
 batch:=public.paper_scan_intake_v1('ab370000-0000-4000-8000-000000000001','existing','ab370000-0000-4000-8000-000000000050','save',jsonb_build_object('sha256',p_digest,'storagePath',r->>'path','pages','[{"ordinal":1,"barcode":null,"name":null}]'::jsonb));
 return (batch->>'id')::uuid;
end $$;
do $$ begin
 perform public.remove_classroom_students_preserving_data('ab370000-0000-4000-8000-000000000001',
   'ab370000-0000-4000-8000-000000000010',array['ab370000-0000-4000-8000-000000000020'::uuid]);
 assert exists(select 1 from private.removed_student_cleanup_jobs where generation_id='ab370000-0000-4000-8000-000000000030'
   and status='queued' and attempt_count=0), 'Real removal must enqueue the exact eligible generation';
end $$;
create temporary table automatic_scan_job_identity on commit drop as select id,operation_id
 from private.removed_student_cleanup_jobs where generation_id='ab370000-0000-4000-8000-000000000030';
-- A scan arrives after claim, immediately before automatic reserve. The real
-- fence rejects reserve, and the lease-checked hold release refunds its debit.
do $$
declare job jsonb; batch_id uuid; i integer; token uuid:=gen_random_uuid();
begin
 -- Only advance the synthetic job after proving its recovery hold.
 if public.claim_removed_student_cleanup_job(gen_random_uuid()) is not null then
   raise exception 'Cleanup claimed before recovery expired';
 end if;
 update private.removed_student_cleanup_jobs set next_attempt_at=clock_timestamp()-interval '1 second'
   where generation_id='ab370000-0000-4000-8000-000000000030' and status='queued' and attempt_count=0;
 job:=public.claim_removed_student_cleanup_job(token);
 assert job->>'attempt_count'='1';
 batch_id:=pg_temp.add_automatic_scan_hold(repeat('a',64));
 begin
   perform public.reserve_automatic_live_student_cleanup_v1((job->>'operation_id')::uuid,(job->>'teacher_id')::uuid,
     (job->>'classroom_id')::uuid,(job->>'student_id')::uuid,(job->>'generation_id')::uuid);
   raise exception 'Automatic reserve bypassed concurrent paper scan';
 exception when sqlstate '55000' then assert sqlerrm='paper_scan_packets_require_removal_before_student_purge'; end;
 assert not exists(select 1 from private.student_provider_cleanup_bindings where operation_id=(job->>'operation_id')::uuid);
 assert not exists(select 1 from public.student_purge_operations where id=(job->>'operation_id')::uuid);
 assert public.release_removed_student_cleanup_job((job->>'job_id')::uuid,token,false,'paper_scan_cleanup_pending',240);
 update private.removed_student_cleanup_jobs set next_attempt_at=clock_timestamp()-interval '1 second' where id=(job->>'job_id')::uuid;
 for i in 1..400 loop
   assert public.claim_removed_student_cleanup_job(gen_random_uuid()) is null;
 end loop;
 assert exists(select 1 from private.removed_student_cleanup_jobs where id=(job->>'job_id')::uuid
   and operation_id=(job->>'operation_id')::uuid and status='retry_wait' and attempt_count=0
   and last_error_code='paper_scan_cleanup_pending' and quarantined_at is null);
 perform public.paper_scan_intake_v1((job->>'teacher_id')::uuid,'existing','ab370000-0000-4000-8000-000000000050','delete',jsonb_build_object('batchId',batch_id));
end $$;
set constraints private.paper_scan_deleted immediate;
do $$
declare item public.managed_storage_objects; token uuid:=gen_random_uuid(); i integer;
begin
 -- Removing the batch alone is insufficient while its PDF awaits cleanup.
 for i in 1..100 loop assert public.claim_removed_student_cleanup_job(gen_random_uuid()) is null; end loop;
 for item in select * from public.claim_managed_storage_cleanup(token,25,120) where storage_bucket='paper-test-scans' loop
   delete from storage.objects where bucket_id=item.storage_bucket and name=item.storage_path;
   assert public.complete_managed_storage_cleanup(item.id,token);
 end loop;
end $$;
-- At the maximum-attempt boundary, the atomic decision must observe a scan
-- arriving after claim, refund the debit, and retain a recoverable same-job wait.
do $$
declare job jsonb; batch_id uuid; token uuid:=gen_random_uuid(); i integer;
begin
 job:=public.claim_removed_student_cleanup_job(token);
 assert job->>'attempt_count'='1';
 batch_id:=pg_temp.add_automatic_scan_hold(repeat('b',64));
 assert public.resolve_removed_student_cleanup_attempt_limit_v1((job->>'job_id')::uuid,token,1)='paper_scan_wait';
 assert exists(select 1 from private.removed_student_cleanup_jobs where id=(job->>'job_id')::uuid
   and status='retry_wait' and attempt_count=0 and quarantined_at is null);
 begin
   perform public.release_removed_student_cleanup_job((job->>'job_id')::uuid,token,false,'paper_scan_cleanup_pending',240);
   raise exception 'A stale hold release refunded twice';
 exception when serialization_failure then null; end;
 update private.removed_student_cleanup_jobs set next_attempt_at=clock_timestamp()-interval '1 second' where id=(job->>'job_id')::uuid;
 for i in 1..400 loop assert public.claim_removed_student_cleanup_job(gen_random_uuid()) is null; end loop;
 perform public.paper_scan_intake_v1((job->>'teacher_id')::uuid,'existing','ab370000-0000-4000-8000-000000000050','delete',jsonb_build_object('batchId',batch_id));
end $$;
set constraints private.paper_scan_deleted immediate;
do $$
declare item public.managed_storage_objects; job jsonb; binding jsonb; token uuid:=gen_random_uuid(); i integer;
begin
 for i in 1..100 loop assert public.claim_removed_student_cleanup_job(gen_random_uuid()) is null; end loop;
 for item in select * from public.claim_managed_storage_cleanup(token,25,120) where storage_bucket='paper-test-scans' loop
   delete from storage.objects where bucket_id=item.storage_bucket and name=item.storage_path;
   assert public.complete_managed_storage_cleanup(item.id,token);
 end loop;
 job:=public.claim_removed_student_cleanup_job(token);
 assert job->>'attempt_count'='1';
 assert (job->>'job_id')::uuid=(select id from automatic_scan_job_identity);
 assert (job->>'operation_id')::uuid=(select operation_id from automatic_scan_job_identity);
 assert job->>'generation_id'='ab370000-0000-4000-8000-000000000030';
 binding:=public.reserve_automatic_live_student_cleanup_v1((job->>'operation_id')::uuid,(job->>'teacher_id')::uuid,
   (job->>'classroom_id')::uuid,(job->>'student_id')::uuid,(job->>'generation_id')::uuid);
 assert binding->>'operation_id'=job->>'operation_id' and binding->>'pal_schema_version'='2';
 assert binding->'pal_receipt'='null'::jsonb and binding->'bara_receipt'='null'::jsonb;
 assert exists(select 1 from public.student_purge_fences where operation_id=(job->>'operation_id')::uuid);
 assert exists(select 1 from private.removed_student_cleanup_jobs where id=(job->>'job_id')::uuid
   and status='processing' and attempt_count=1 and quarantined_at is null);
 -- Once unblocked, the original exhausted-attempt policy remains terminal.
 assert public.resolve_removed_student_cleanup_attempt_limit_v1((job->>'job_id')::uuid,token,1)='quarantined';
 assert exists(select 1 from private.removed_student_cleanup_jobs where id=(job->>'job_id')::uuid
   and status='quarantined' and attempt_count=1 and quarantined_at is not null);
end $$;
rollback;
