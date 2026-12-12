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
 r jsonb; b jsonb; b2 jsonb; object_id uuid; h text:=repeat('a',64); path text;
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
 path:=r->>'path'; assert path=tid::text||'/'||h||'.pdf'; assert r->>'uploaded'='false';
 assert public.paper_scan_intake_v1(actor,'existing',tid,'prepare',jsonb_build_object('sha256',h,'byteSize',100))=r;
 begin
   perform public.paper_scan_intake_v1(actor,'existing',tid,'save',jsonb_build_object('sha256',h,'pages',pages));
   raise exception 'Missing upload accepted';
 exception when sqlstate 'PT409' then null; end;
 insert into storage.objects(bucket_id,name,metadata) values('paper-test-scans',path,'{"mimetype":"application/pdf","size":100}');
 b:=public.paper_scan_intake_v1(actor,'existing',tid,'save',jsonb_build_object('sha256',h,'pages',pages));
 assert b->>'version'='1' and b->>'pageCount'='2';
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
declare o public.managed_storage_objects; token uuid:=gen_random_uuid();
begin
 select * into o from public.claim_managed_storage_cleanup(token,25,120) where storage_bucket='paper-test-scans';
 assert o.id is not null and o.status='cleanup_processing';
 delete from storage.objects where bucket_id=o.storage_bucket and name=o.storage_path;
 assert public.complete_managed_storage_cleanup(o.id,token);
 assert exists(select 1 from public.managed_storage_objects where id=o.id and status='deleted');
end $$;
rollback;
