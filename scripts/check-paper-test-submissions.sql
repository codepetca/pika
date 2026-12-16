-- Rollback-only contract for an owned disposable local replay through 342 or later.
\set ON_ERROR_STOP on
begin;
insert into public.users(id,email,role) values
 ('ab341000-0000-4000-8000-000000000001','paper-mark-owner@example.invalid','teacher'),
 ('ab341000-0000-4000-8000-000000000002','paper-mark-peer@example.invalid','teacher'),
 ('ab341000-0000-4000-8000-000000000003','paper-mark-learner@example.invalid','student'),
 ('ab341000-0000-4000-8000-000000000004','paper-mark-learner2@example.invalid','student');
insert into public.student_profiles(user_id,first_name,last_name) values
 ('ab341000-0000-4000-8000-000000000003','First','Learner'),
 ('ab341000-0000-4000-8000-000000000004','Second','Learner');
insert into public.classrooms(id,teacher_id,title,class_code) values
 ('ab341000-0000-4000-8000-000000000010','ab341000-0000-4000-8000-000000000001','Paper import contract','MARK341');
insert into public.classroom_enrollments(classroom_id,student_id) values
 ('ab341000-0000-4000-8000-000000000010','ab341000-0000-4000-8000-000000000003'),
 ('ab341000-0000-4000-8000-000000000010','ab341000-0000-4000-8000-000000000004');
insert into public.tests(id,classroom_id,title,created_by,status,documents) values
 ('ab341000-0000-4000-8000-000000000020','ab341000-0000-4000-8000-000000000010','Paper import contract','ab341000-0000-4000-8000-000000000001','closed','[]');
insert into public.test_questions(id,test_id,position,question_text,question_type,options,correct_option,points) values
 ('ab341000-0000-4000-8000-000000000031','ab341000-0000-4000-8000-000000000020',0,'Choose an answer','multiple_choice','["A","B"]',1,2),
 ('ab341000-0000-4000-8000-000000000032','ab341000-0000-4000-8000-000000000020',1,'Choose again','multiple_choice','["A","B"]',0,1),
 ('ab341000-0000-4000-8000-000000000033','ab341000-0000-4000-8000-000000000020',2,'Write an answer','open_response','[]',null,4),
 ('ab341000-0000-4000-8000-000000000034','ab341000-0000-4000-8000-000000000020',3,'Write another answer','open_response','[]',null,3);
do $$
declare
 owner_id constant uuid:='ab341000-0000-4000-8000-000000000001';
 peer_id constant uuid:='ab341000-0000-4000-8000-000000000002';
 learner constant uuid:='ab341000-0000-4000-8000-000000000003';
 other_learner constant uuid:='ab341000-0000-4000-8000-000000000004';
 classroom constant uuid:='ab341000-0000-4000-8000-000000000010';
 tid constant uuid:='ab341000-0000-4000-8000-000000000020';
 form constant text:='PAPERFORM341';
 h constant text:=repeat('9',64);
 path text;
 batch uuid;
 other_batch uuid;
 attempt uuid;
 online_attempt uuid;
 online_response uuid;
 replacement_attempt uuid;
 purge_operation uuid;
 source jsonb;
 layout jsonb;
 sheet_pages jsonb;
 exact_students jsonb;
 decisions jsonb;
 input jsonb;
 result jsonb;
 lookup_key jsonb;
 writer_revision bigint;
 guarded_input jsonb;
 response_set text;
 printed_policy constant boolean:=to_regprocedure('public.paper_returned_questions_v1(uuid,text,uuid,uuid)') is not null;
 review_policy constant boolean:=to_regprocedure('public.paper_test_review_v1(uuid,uuid,text,text,boolean,uuid,boolean)') is not null;
begin
 assert not has_table_privilege('service_role','private.test_paper_submissions','select');
 assert not has_function_privilege('service_role','private.paper_scan_intake_before_retirement_341(uuid,text,uuid,text,jsonb)','execute');
 assert not has_function_privilege('anon','public.paper_scan_intake_v1(uuid,text,uuid,text,jsonb)','execute');
 assert not has_function_privilege('anon','public.paper_test_booklet_import_v1(uuid,text,uuid,uuid,text,integer,text,jsonb)','execute');
 assert not has_function_privilege('authenticated','public.paper_test_submission_scan_v1(uuid,uuid,uuid,text,text)','execute');

 if review_policy then
   assert has_function_privilege('service_role','public.paper_test_review_v1(uuid,uuid,text,text,boolean,uuid,boolean)','execute');
   assert not has_function_privilege('anon','public.paper_test_review_v1(uuid,uuid,text,text,boolean,uuid,boolean)','execute');
   assert not has_function_privilege('authenticated','public.paper_test_review_v1(uuid,uuid,text,text,boolean,uuid,boolean)','execute');
   assert not has_table_privilege('service_role','private.paper_test_review_settings','select');
   assert not has_table_privilege('service_role','private.paper_test_review_settings','insert');
   assert public.paper_test_review_v1(owner_id,tid,'existing','teacher')='{"enabled":false,"has_paper":false}'::jsonb;
   assert public.paper_test_review_v1(owner_id,tid,'existing','teacher',false)='{"enabled":false,"has_paper":false}'::jsonb;
   assert public.paper_test_review_v1(learner,tid,'existing','student')='{"mode":"online"}'::jsonb;
   begin
     insert into public.student_purge_operations (id,teacher_id,classroom_id,student_id,student_binding_sha256,request_sha256,source_revision)
       values (gen_random_uuid(),owner_id,classroom,learner,h,h,1) returning id into purge_operation;
     insert into public.student_purge_fences (classroom_id,student_id,operation_id,teacher_id)
       values (classroom,learner,purge_operation,owner_id);
     assert public.paper_test_review_v1(other_learner,tid,'shared','student')='{"mode":"online"}'::jsonb;
     assert public.paper_test_review_v1(other_learner,tid,'existing','student')='{"mode":"online"}'::jsonb;
     begin
       perform public.paper_test_review_v1(owner_id,tid,'shared','teacher');
       raise exception 'Pending student purge failed to fence teacher paper review';
     exception when sqlstate 'PT409' then assert sqlerrm='Classroom maintenance in progress'; end;
     raise sqlstate 'PT001';
   exception when sqlstate 'PT001' then null; end;
   begin
     perform public.paper_test_review_v1(owner_id,tid,'existing','teacher',true);
     raise exception 'Paper review enabled without any paper material';
   exception when sqlstate 'PT409' then null; end;
   begin
     perform public.paper_test_review_v1(peer_id,tid,'shared','teacher',true);
     raise exception 'Cross-owner paper review write succeeded';
   exception when sqlstate 'PT403' then null; end;
   begin
     perform public.paper_test_review_v1(peer_id,tid,'shared','student');
     raise exception 'Unenrolled account could read student paper review mode';
   exception when sqlstate 'PT403' then null; end;
   begin
     perform public.paper_test_review_v1(learner,tid,'existing','student',true);
     raise exception 'Student paper review write succeeded';
   exception when sqlstate 'PT400' then null; end;
 end if;

 update public.test_questions set answer_key='Original rubric' where test_id=tid and position=2;
 select jsonb_build_object('testId',t.id,'classroomId',t.classroom_id,'title',t.title,'sourceUpdatedAt',t.updated_at,
   'questions',(select jsonb_agg(jsonb_build_object('id',coalesce(q.source_artifact_id,q.artifact_id,q.id),
     'questionType',q.question_type,'text',q.question_text,'options',q.options,'points',q.points,
     'correctOption',q.correct_option,'answerKey',q.answer_key,'sampleSolution',q.sample_solution,
     'responseMaxChars',q.response_max_chars,'responseMonospace',q.response_monospace) order by q.position)
     from public.test_questions q where q.test_id=t.id))
 into source from public.tests t where t.id=tid;
 select jsonb_build_array(
   jsonb_build_object('page',1,'regions',jsonb_agg(jsonb_build_object('questionId',value->>'id')) filter(where position in (1,2))),
   jsonb_build_object('page',2,'regions',jsonb_agg(jsonb_build_object('questionId',value->>'id','kind','written',
     'x',45,'y',case when position=3 then 388 else 128 end,'width',522,'height',234,'lineCount',9,'firstLine',1)) filter(where position in (3,4))))
 into layout from jsonb_array_elements(source->'questions') with ordinality rows(value,position);
 assert public.issue_paper_test_form_v1(owner_id,tid,form,3,source,layout,'existing')=form;
 if review_policy then
   assert public.paper_test_review_v1(owner_id,tid,'shared','teacher')='{"enabled":false,"has_paper":true}'::jsonb;
   assert public.paper_test_review_v1(learner,tid,'shared','student')='{"mode":"online"}'::jsonb;
 end if;

 sheet_pages:=jsonb_build_array(
   jsonb_build_object('ordinal',1,'barcode','P1|'||form||'|001|2|2','name',null),
   jsonb_build_object('ordinal',2,'barcode','P1|'||form||'|002|1|2','name',null),
   jsonb_build_object('ordinal',3,'barcode','P1|'||form||'|001|1|2','name',null),
   jsonb_build_object('ordinal',4,'barcode','P1|'||form||'|002|2|2','name',null));
 result:=public.paper_scan_intake_v1(owner_id,'existing',tid,'prepare',jsonb_build_object('sha256',h,'byteSize',100));
 path:=result->>'path';
 insert into storage.objects(bucket_id,name,metadata) values('paper-test-scans',path,'{"mimetype":"application/pdf","size":100}');
 result:=public.paper_scan_intake_v1(owner_id,'existing',tid,'save',jsonb_build_object('sha256',h,'storagePath',path,'pages',sheet_pages));
 batch:=(result->>'id')::uuid;
 exact_students:=jsonb_build_array(jsonb_build_object('id',learner,'name','First Learner'),jsonb_build_object('id',other_learner,'name','Second Learner'));
 decisions:=jsonb_build_array(jsonb_build_object('kind','student','form',form,'booklet',1,'studentId',learner));
 result:=public.paper_scan_intake_v1(owner_id,'existing',tid,'update',
   jsonb_build_object('batchId',batch,'expectedVersion',1,'resolutions',decisions));
 assert result->>'version'='2';
 input:=jsonb_build_object('studentId',learner,'version',2,'witness',jsonb_build_object('studentId',learner,'pageOrdinals',array[3,1],'roster',exact_students),
   'answers','[
     {"questionId":"ab341000-0000-4000-8000-000000000031","selectedOption":1,"score":1},
     {"questionId":"ab341000-0000-4000-8000-000000000032","selectedOption":null},
     {"questionId":"ab341000-0000-4000-8000-000000000033","responseText":"  return n + 1","score":3.5,"feedback":"Correct approach"},
     {"questionId":"ab341000-0000-4000-8000-000000000034","responseText":"Needs teacher review"}
   ]'::jsonb);

 begin
   perform public.paper_test_booklet_import_v1(peer_id,'existing',tid,batch,form,1,'review');
   raise exception 'Cross-owner read succeeded';
 exception when sqlstate 'PT403' then null; end;
 begin
   update public.tests set blueprint_archived_at=clock_timestamp() where id=tid;
   perform public.paper_test_booklet_import_v1(owner_id,'existing',tid,batch,form,1,'review');
   raise exception 'Blueprint-archived Test allowed print review';
 exception when sqlstate 'PT403' then assert sqlerrm='paper_test_unavailable'; end;
 begin
   update public.tests set blueprint_archived_at=clock_timestamp() where id=tid;
   perform public.paper_test_booklet_import_v1(owner_id,'existing',tid,batch,form,1,'import',input);
   raise exception 'Blueprint-archived Test accepted import';
 exception when sqlstate 'PT403' then assert sqlerrm='paper_test_unavailable'; end;
 result:=public.paper_test_booklet_import_v1(owner_id,'existing',tid,batch,form,1,'review');
 assert jsonb_array_length(result->'questions')=4 and result::text not like '%correctOption%';
 assert result->'questions'->0->'pages'='[1]'::jsonb and result->'questions'->3->'pages'='[2]'::jsonb;
 if printed_policy then
   -- Both the review DTO and provider snapshot must use the issued form after editing.
   update public.tests set title='New title' where id=tid;
   update public.test_questions set question_text='New wording',options='["`A`","`B`"]' where test_id=tid and position=0;
   update public.test_questions set question_text='Edited writing prompt' where test_id=tid and position=2;
   result:=public.paper_test_booklet_import_v1(owner_id,'existing',tid,batch,form,1,'review');
   assert result->'questions'->0->>'question_text'='Choose an answer' and result->'questions'->0->'options'='["A","B"]'::jsonb;
   assert result->'questions'->2->>'question_text'='Write an answer' and result::text not like '%Original rubric%';
   begin
     update public.test_questions set answer_key='New rubric',points=6 where test_id=tid and position=2;
     result:=public.paper_writing_review_v1(owner_id,'existing',tid,batch,form,1,
       'ab341000-0000-4000-8000-000000000033',learner,2,'source');
     assert result->>'questionText'='Write an answer' and result->>'answerKey'='Original rubric'
       and result->>'testTitle'='Paper import contract' and (result->>'maxPoints')::numeric=4
       and jsonb_array_length(result->'regions')=1;
     -- Older migration replay targets predate read-only draft grading.
     if pg_get_functiondef('public.paper_writing_review_v1(uuid,text,uuid,uuid,text,integer,uuid,uuid,integer,text,jsonb)'::regprocedure)
         like '%choice_keys%' then
       assert public.paper_scan_intake_v1(owner_id,'existing',tid,'teacher_labels',jsonb_build_object('studentId',learner))
         = '{"paper":false}'::jsonb;
       begin
         perform public.paper_scan_intake_v1(peer_id,'existing',tid,'teacher_labels',jsonb_build_object('studentId',learner));
         raise exception 'Unrelated teacher resolved the submission source';
       exception when sqlstate 'PT403' then null; end;
       begin
         update public.tests set blueprint_archived_at=clock_timestamp() where id=tid;
         assert public.paper_scan_intake_v1(owner_id,'existing',tid,'teacher_labels',jsonb_build_object('studentId',learner))
           = '{"paper":false}'::jsonb;
         raise exception using errcode='PT000',message='restore active Test';
       exception when sqlstate 'PT000' then null; end;
       select last_value into writer_revision from public.managed_storage_writer_revision_seq;
       assert public.paper_scan_intake_v1(owner_id,'existing',tid,'grading_index')->'batches'->0->>'id'=batch::text;
       assert public.paper_scan_intake_v1(owner_id,'existing',tid,'grading_context')->'batches'->0->>'id'=batch::text;
       assert public.paper_scan_intake_v1(owner_id,'existing',tid,'grading_batch',jsonb_build_object('batchId',batch))->>'id'=batch::text;
       assert (select last_value from public.managed_storage_writer_revision_seq)=writer_revision;
       begin
         perform public.paper_scan_intake_v1(peer_id,'existing',tid,'grading_index');
         raise exception 'Other owner read grading roster';
       exception when sqlstate 'PT403' then null; end;
       lookup_key:=jsonb_build_object('fingerprint',repeat('a',64),'lease',gen_random_uuid(),'snapshot',result);
       update public.test_questions set correct_option=0 where test_id=tid and position=0;
       assert public.paper_writing_review_v1(owner_id,'existing',tid,batch,form,1,
         'ab341000-0000-4000-8000-000000000031',learner,2,'choice_keys')
         ='{"ab341000-0000-4000-8000-000000000031":1,"ab341000-0000-4000-8000-000000000032":0}'::jsonb;
       assert public.paper_writing_review_v1(owner_id,'existing',tid,batch,form,1,
         'ab341000-0000-4000-8000-000000000033',learner,2,'lookup',lookup_key)='{"missing":true}'::jsonb;
       assert not exists(select 1 from private.paper_writing_drafts where batch_id=batch);
       perform public.paper_writing_review_v1(owner_id,'existing',tid,batch,form,1,
         'ab341000-0000-4000-8000-000000000033',learner,2,'claim',lookup_key);
       assert public.paper_writing_review_v1(owner_id,'existing',tid,batch,form,1,
         'ab341000-0000-4000-8000-000000000033',learner,2,'lookup',lookup_key)='{"missing":true}'::jsonb;
       perform public.paper_writing_review_v1(owner_id,'existing',tid,batch,form,1,
         'ab341000-0000-4000-8000-000000000033',learner,2,'finish',lookup_key||'{"suggestion":{"score":3}}'::jsonb);
       assert public.paper_writing_review_v1(owner_id,'existing',tid,batch,form,1,
         'ab341000-0000-4000-8000-000000000033',learner,2,'lookup',lookup_key)='{"suggestion":{"score":3}}'::jsonb;
     end if;
     perform public.paper_test_booklet_import_v1(owner_id,'existing',tid,batch,form,1,'import',input);
     raise exception 'Incompatible grading change accepted';
   exception when sqlstate 'PT409' then assert sqlerrm='paper_form_stale'; end;
   begin
     update public.test_questions set correct_option=0 where test_id=tid and position=0;
     perform public.paper_test_booklet_import_v1(owner_id,'existing',tid,batch,form,1,'import',input);
     raise exception 'New answer key silently accepted';
   exception when sqlstate 'PT409' then assert sqlerrm='paper_form_stale'; end;
   begin
     update public.test_questions set options='["B","A"]' where test_id=tid and position=0;
     perform public.paper_test_booklet_import_v1(owner_id,'existing',tid,batch,form,1,'import',input);
     raise exception 'Reordered choices accepted';
   exception when sqlstate 'PT409' then assert sqlerrm='paper_form_stale'; end;
   begin
     update public.test_questions set position=10 where test_id=tid and position=0;
     perform public.paper_test_booklet_import_v1(owner_id,'existing',tid,batch,form,1,'review');
     raise exception 'Question mapping drift accepted';
   exception when sqlstate 'PT409' then assert sqlerrm='paper_form_stale'; end;
   assert not exists(select 1 from public.test_attempts where test_id=tid);
 else
   update public.test_questions set question_text='Changed' where test_id=tid and position=0;
   begin
     perform public.paper_test_booklet_import_v1(owner_id,'existing',tid,batch,form,1,'import',input);
     raise exception 'Stale form was used';
   exception when sqlstate 'PT409' then assert sqlerrm='paper_form_stale'; end;
   update public.test_questions set question_text='Choose an answer' where test_id=tid and position=0;
 end if;
 begin
   perform public.paper_test_booklet_import_v1(owner_id,'existing',tid,batch,form,1,'import',jsonb_set(input,'{version}','1'));
   raise exception 'Stale review was used';
 exception when sqlstate 'PT409' then assert sqlerrm='paper_review_stale'; end;
 begin
   update public.student_profiles set first_name=case when user_id=learner then 'Second' else 'First' end
     where user_id in (learner,other_learner);
   perform public.paper_test_booklet_import_v1(owner_id,'existing',tid,batch,form,1,'import',input);
   raise exception 'Name remap with unchanged scan version was used';
 exception when sqlstate 'PT409' then assert sqlerrm='paper_review_stale'; end;
 begin
   perform public.paper_test_booklet_import_v1(owner_id,'existing',tid,batch,form,1,'import',
     jsonb_set(input,'{witness,studentId}',to_jsonb(other_learner)));
   raise exception 'Resolved identity different from reviewed student was used';
 exception when sqlstate 'PT409' then assert sqlerrm='paper_student_match_changed'; end;
 begin
   perform public.paper_test_booklet_import_v1(owner_id,'existing',tid,batch,form,1,'import',input #- '{answers,1,selectedOption}');
   raise exception 'Unreviewed bubble was treated as an explicit blank';
 exception when sqlstate 'PT400' then assert sqlerrm='paper_invalid_answers'; end;
 begin
   perform public.paper_test_booklet_import_v1(owner_id,'existing',tid,batch,form,1,'import',jsonb_set(input,'{answers,2,score}','10'));
   raise exception 'Mark outside question points was accepted';
 exception when sqlstate 'PT400' then assert sqlerrm='paper_invalid_answers'; end;
 assert not exists(select 1 from public.test_attempts where test_id=tid);
 assert not exists(select 1 from public.test_responses where test_id=tid);

 if writer_revision is not null then
   guarded_input:=jsonb_build_object('batchId',batch,'form',form,'booklet',1,'submission',input,
     'batchVersions',jsonb_build_object(batch::text,2));
   -- Simulate another tab uploading this same booklet after server-side review.
   begin
     result:=public.paper_scan_intake_v1(owner_id,'existing',tid,'prepare',jsonb_build_object('sha256',repeat('8',64),'byteSize',100));
     path:=result->>'path';
     insert into storage.objects(bucket_id,name,metadata) values('paper-test-scans',path,'{"mimetype":"application/pdf","size":100}');
     result:=public.paper_scan_intake_v1(owner_id,'existing',tid,'save',jsonb_build_object('sha256',repeat('8',64),'storagePath',path,'pages',sheet_pages));
     begin
       perform public.paper_scan_intake_v1(owner_id,'existing',tid,'grading_import',guarded_input);
       raise exception 'Second upload was silently accepted';
     exception when sqlstate 'PT409' then assert sqlerrm='paper_review_stale'; end;
     assert not exists(select 1 from public.test_attempts where test_id=tid);
     assert not exists(select 1 from public.test_responses where test_id=tid);
     raise exception using errcode='PT000',message='discard competing upload';
   exception when sqlstate 'PT000' then null; end;
   result:=public.paper_scan_intake_v1(owner_id,'existing',tid,'grading_import',guarded_input);
 else
   result:=public.paper_test_booklet_import_v1(owner_id,'existing',tid,batch,form,1,'import',input);
 end if;
 attempt:=(result->>'attemptId')::uuid;
 if writer_revision is not null then
   select encode(sha256(convert_to(string_agg(id::text,',' order by id),'UTF8')),'hex') into response_set
     from public.test_responses where test_id=tid and student_id=learner;
   assert public.paper_scan_intake_v1(owner_id,'existing',tid,'teacher_labels',
     jsonb_build_object('studentId',learner,'responseSet',response_set))->>'attempt_id'=attempt::text;
   begin
     insert into public.test_attempts(test_id,student_id,is_submitted,submitted_at)
       values(tid,other_learner,true,clock_timestamp());
     insert into public.test_responses(test_id,question_id,student_id,selected_option)
       values(tid,'ab341000-0000-4000-8000-000000000031',other_learner,0) returning id into online_response;
     update public.classrooms set archived_at=clock_timestamp() where id=classroom;
     assert public.paper_scan_intake_v1(owner_id,'existing',tid,'teacher_labels',
       jsonb_build_object('studentId',other_learner,'responseSet',encode(sha256(convert_to(online_response::text,'UTF8')),'hex')))='{"paper":false}'::jsonb;
     begin
       perform public.paper_scan_intake_v1(peer_id,'existing',tid,'teacher_labels',jsonb_build_object('studentId',other_learner));
       raise exception 'Non-owner checked archived results';
     exception when sqlstate 'PT403' then null; end;
     begin
       perform public.paper_scan_intake_v1(owner_id,'existing',tid,'grading_index');
       raise exception 'Archived grading index exposed';
     exception when sqlstate 'PT403' then null; end;
     begin
       perform public.paper_scan_intake_v1(owner_id,'existing',tid,'teacher_labels',jsonb_build_object('studentId',learner));
       raise exception 'Archived paper receipt exposed';
     exception when sqlstate 'PT403' then null; end;
     raise exception using errcode='PT000',message='restore active Classroom';
   exception when sqlstate 'PT000' then null; end;
   begin
     perform public.paper_scan_intake_v1(owner_id,'existing',tid,'teacher_labels',
       jsonb_build_object('studentId',learner,'responseSet',encode(sha256(''::bytea),'hex')));
     raise exception 'Pre-import results paired with a new receipt';
   exception when sqlstate 'PT409' then assert sqlerrm='paper_results_changed'; end;
   begin
     delete from public.test_responses where test_id=tid and student_id=learner;
     delete from public.test_attempts where id=attempt;
     perform public.paper_scan_intake_v1(owner_id,'existing',tid,'teacher_labels',
       jsonb_build_object('studentId',learner,'responseSet',response_set));
     raise exception 'Deleted response set accepted';
   exception when sqlstate 'PT409' then assert sqlerrm='paper_results_changed'; end;
   begin
     update public.test_responses set id=gen_random_uuid() where test_id=tid and student_id=learner;
     perform public.paper_scan_intake_v1(owner_id,'existing',tid,'teacher_labels',
       jsonb_build_object('studentId',learner,'responseSet',response_set));
     raise exception 'Replacement response set accepted';
   exception when sqlstate 'PT409' then assert sqlerrm='paper_results_changed'; end;
 end if;
 if writer_revision is not null then
   assert public.paper_scan_intake_v1(owner_id,'existing',tid,'teacher_labels',
     jsonb_build_object('studentId',learner,'attemptId',attempt))->'questions'->0->>'question_text'='Choose an answer';
   begin
     update public.tests set blueprint_archived_at=clock_timestamp() where id=tid;
     perform public.paper_scan_intake_v1(owner_id,'existing',tid,'teacher_labels',jsonb_build_object('studentId',learner));
     raise exception 'Archived paper labels leaked';
   exception when sqlstate 'PT403' then null; end;
   begin
     perform public.paper_scan_intake_v1(owner_id,'existing',tid,'teacher_labels',
       jsonb_build_object('studentId',learner,'attemptId',gen_random_uuid()));
     raise exception 'Wrong receipt supplied preview labels';
   exception when sqlstate 'PT409' then null; end;
 end if;
 assert result->>'studentId'=learner::text and result->>'alreadyImported'='false',result::text;
 assert (select is_submitted and submitted_at is not null and returned_at is null from public.test_attempts where id=attempt);
 assert (select questions_locked_at is not null from public.tests where id=tid);
 assert not exists(select 1 from public.test_attempt_history where test_attempt_id=attempt);
 assert not exists(select 1 from public.test_focus_events where test_id=tid and student_id=learner);
 assert (select array_agg(r.score order by q.position) from public.test_responses r join public.test_questions q on q.id=r.question_id
   where r.test_id=tid and r.student_id=learner)=array[2,0,3.5,null]::numeric[];
 assert (select feedback='Correct approach' and response_text='  return n + 1' and graded_by=owner_id
   from public.test_responses where test_id=tid and student_id=learner and score=3.5);
 result:=public.paper_test_booklet_import_v1(owner_id,'existing',tid,batch,form,1,'import',input);
 assert result->>'attemptId'=attempt::text and result->>'alreadyImported'='true';
 begin
   perform public.paper_test_booklet_import_v1(owner_id,'existing',tid,batch,form,1,'import',
     jsonb_set(input,'{studentId}',to_jsonb(other_learner)));
   raise exception 'Changed reviewed student was accepted as an identical retry';
 exception when sqlstate 'PT409' then assert sqlerrm='paper_student_match_changed'; end;
 begin
   perform public.paper_test_booklet_import_v1(owner_id,'existing',tid,batch,form,1,'import',jsonb_set(input,'{answers,2,score}','2'));
   raise exception 'Changed retry overwrote a mark';
 exception when sqlstate 'PT409' then assert sqlerrm='paper_booklet_already_imported'; end;
 begin
   perform public.paper_scan_intake_v1(owner_id,'existing',tid,'update',
     jsonb_build_object('batchId',batch,'expectedVersion',2,'resolutions','[]'::jsonb));
   raise exception 'Imported identity was removed';
 exception when sqlstate 'PT409' then assert sqlerrm='paper_booklet_already_imported'; end;
 result:=public.paper_scan_intake_v1(owner_id,'existing',tid,'update',jsonb_build_object('batchId',batch,'expectedVersion',2,
   'resolutions',decisions||jsonb_build_array(jsonb_build_object('kind','student','form',form,'booklet',2,'studentId',other_learner))));
 assert result->>'version'='3' and result->'importedBooklets'->0->>'studentId'=learner::text;
 assert (public.paper_test_booklet_import_v1(owner_id,'existing',tid,batch,form,1,'import',input)->>'alreadyImported')='true';
 begin
   perform public.paper_scan_intake_v1(owner_id,'existing',tid,'delete',jsonb_build_object('batchId',batch));
   raise exception 'Imported batch was deleted';
 exception when sqlstate 'PT409' then assert sqlerrm='paper_batch_has_submissions'; end;

 -- A second upload containing the same issued booklet must not clone it.
 result:=public.paper_scan_intake_v1(owner_id,'existing',tid,'prepare',jsonb_build_object('sha256',repeat('8',64),'byteSize',100));
 path:=result->>'path';
 insert into storage.objects(bucket_id,name,metadata) values('paper-test-scans',path,'{"mimetype":"application/pdf","size":100}');
 result:=public.paper_scan_intake_v1(owner_id,'existing',tid,'save',jsonb_build_object('sha256',repeat('8',64),'storagePath',path,'pages',sheet_pages));
 other_batch:=(result->>'id')::uuid;
 if guarded_input is not null then
   assert public.paper_scan_intake_v1(owner_id,'existing',tid,'grading_import',guarded_input)->>'alreadyImported'='true';
 end if;
 begin
   perform public.paper_test_booklet_import_v1(owner_id,'existing',tid,other_batch,form,1,'import',input);
   raise exception 'Duplicate printed booklet was accepted';
 exception when sqlstate 'PT409' then assert sqlerrm='paper_booklet_already_imported'; end;

 insert into public.test_attempts(test_id,student_id) values(tid,other_learner) returning id into online_attempt;
 if review_policy then
   assert public.paper_test_review_v1(other_learner,tid,'shared','student',p_expected_attempt_id=>online_attempt)
     ='{"mode":"online"}'::jsonb;
   begin
     perform public.paper_test_review_v1(other_learner,tid,'existing','student',p_expected_attempt_id=>attempt);
     raise exception 'Another learner attempt satisfied the expected ID';
   exception when sqlstate 'PT409' then assert sqlerrm='Test attempt or release changed'; end;
   begin
     delete from public.test_attempts where id=online_attempt;
     begin
       perform public.paper_test_review_v1(other_learner,tid,'shared','student',p_expected_attempt_id=>online_attempt);
       raise exception 'Deleted attempt passed an expected ID check';
     exception when sqlstate 'PT409' then assert sqlerrm='Test attempt or release changed'; end;
     insert into public.test_attempts (test_id,student_id) values (tid,other_learner) returning id into replacement_attempt;
     assert replacement_attempt<>online_attempt;
     assert public.paper_test_review_v1(other_learner,tid,'existing','student',p_expected_attempt_id=>replacement_attempt)
       ='{"mode":"online"}'::jsonb;
     begin
       perform public.paper_test_review_v1(other_learner,tid,'existing','student',p_expected_attempt_id=>online_attempt);
       raise exception 'Replaced attempt passed an expected ID check';
     exception when sqlstate 'PT409' then assert sqlerrm='Test attempt or release changed'; end;
     raise sqlstate 'PT001';
   exception when sqlstate 'PT001' then null; end;
 end if;
 input:=jsonb_set(jsonb_set(jsonb_set(jsonb_set(input,'{version}','3'),'{witness,studentId}',to_jsonb(other_learner)),
   '{witness,pageOrdinals}','[2,4]'),'{studentId}',to_jsonb(other_learner));
 begin
   perform public.paper_test_booklet_import_v1(owner_id,'existing',tid,batch,form,2,'import',input);
   raise exception 'Existing online work was overwritten';
 exception when sqlstate 'PT409' then assert sqlerrm='paper_student_has_work'; end;
 assert (select not is_submitted and responses='{}'::jsonb from public.test_attempts where test_id=tid and student_id=other_learner);

 assert public.paper_test_submission_scan_v1(tid,learner,owner_id,'existing','teacher')->'pageOrdinals'='[3,1]'::jsonb;
 if review_policy then
   assert public.paper_test_review_v1(learner,tid,'existing','student')='{"mode":"marks"}'::jsonb;
   assert public.paper_test_review_v1(owner_id,tid,'existing','teacher',true)='{"enabled":true,"has_paper":true}'::jsonb;
   assert public.paper_test_review_v1(owner_id,tid,'shared','teacher',true)='{"enabled":true,"has_paper":true}'::jsonb;
   assert public.paper_test_review_v1(learner,tid,'shared','student',p_expected_attempt_id=>attempt)='{"mode":"review"}'::jsonb;
   assert public.paper_test_review_v1(other_learner,tid,'existing','student')='{"mode":"online"}'::jsonb;
   begin
     perform public.paper_test_review_v1(learner,tid,'shared','student',p_expected_attempt_id=>attempt,p_require_return=>true);
     raise exception 'Unreturned attempt satisfied the release check';
   exception when sqlstate 'PT409' then assert sqlerrm='Test attempt or release changed'; end;
   begin
     update public.classrooms set feature_visibility=jsonb_set(feature_visibility,'{tests}','false') where id=classroom;
     assert public.paper_test_review_v1(other_learner,tid,'existing','student')='{"mode":"online"}'::jsonb;
     perform public.paper_test_review_v1(learner,tid,'existing','student');
     raise exception 'Paper review was available with Tests hidden';
   exception when sqlstate 'PT403' then null; end;
 end if;
 begin
   perform public.paper_test_submission_scan_v1(tid,learner,learner,'existing','student');
   raise exception 'Unreturned scan was disclosed';
 exception when sqlstate 'PT403' then null; end;
 if printed_policy then
   assert not has_function_privilege('authenticated','public.paper_returned_questions_v1(uuid,text,uuid,uuid)','execute');
   begin
     perform public.paper_returned_questions_v1(learner,'existing',tid,attempt);
     raise exception 'Unreturned printed questions disclosed';
   exception when sqlstate 'PT409' then null; end;
 end if;
 assert public.return_test_attempts_checked_atomic(tid,array[learner],owner_id)->>'returned_count'='1';
 if printed_policy then
   result:=public.paper_returned_questions_v1(learner,'existing',tid,attempt);
   assert result->0->>'question_text'='Choose an answer' and result->0->'options'='["A","B"]'::jsonb;
   assert result->2->>'question_text'='Write an answer' and result::text not like '%Original rubric%';
   begin
     perform public.paper_returned_questions_v1(other_learner,'shared',tid,attempt);
     raise exception 'Another learner obtained this paper';
   exception when sqlstate 'PT409' then null; end;
   begin
     perform public.paper_test_review_v1(owner_id,tid,'existing','teacher',false);
     perform public.paper_returned_questions_v1(learner,'shared',tid,attempt);
     raise exception 'Printed questions disclosed after review closed';
   exception when sqlstate 'PT409' then null; end;
 end if;
 if review_policy then
   assert public.paper_test_review_v1(learner,tid,'existing','student',p_expected_attempt_id=>attempt,p_require_return=>true)
     ='{"mode":"review"}'::jsonb;
   begin
     perform public.paper_test_review_v1(learner,tid,'existing','student',p_require_return=>true);
     raise exception 'Release check without an expected attempt was accepted';
   exception when sqlstate 'PT409' then assert sqlerrm='Test attempt or release changed'; end;
   begin
     update public.test_attempts set returned_at=null where id=attempt;
     perform public.paper_test_review_v1(learner,tid,'shared','student',p_expected_attempt_id=>attempt,p_require_return=>true);
     raise exception 'Rescinded Return satisfied the release check';
   exception when sqlstate 'PT409' then assert sqlerrm='Test attempt or release changed'; end;
   begin
     update public.tests set status='active' where id=tid;
     insert into public.test_student_availability (test_id,student_id,state) values (tid,learner,'closed');
     assert public.paper_test_review_v1(learner,tid,'shared','student',p_expected_attempt_id=>attempt,p_require_return=>true)
       ='{"mode":"review"}'::jsonb;
     update public.test_student_availability set state='open' where test_id=tid and student_id=learner;
     perform public.paper_test_review_v1(learner,tid,'shared','student',p_expected_attempt_id=>attempt,p_require_return=>true);
     raise exception 'Reopened attempt satisfied the release check';
   exception when sqlstate 'PT409' then assert sqlerrm='Test attempt or release changed'; end;
   assert public.paper_test_submission_scan_v1(tid,learner,learner,'existing','student')->'reviewEnabled'='true'::jsonb;
   assert not (public.paper_test_submission_scan_v1(tid,learner,owner_id,'existing','teacher') ? 'reviewEnabled');
   assert public.paper_test_review_v1(owner_id,tid,'existing','teacher',false)='{"enabled":false,"has_paper":true}'::jsonb;
   assert public.paper_test_review_v1(owner_id,tid,'existing','teacher',false)='{"enabled":false,"has_paper":true}'::jsonb;
   assert public.paper_test_review_v1(learner,tid,'existing','student')='{"mode":"marks"}'::jsonb;
   assert public.paper_test_submission_scan_v1(tid,learner,learner,'existing','student') is null;
   assert public.paper_test_submission_scan_v1(tid,learner,owner_id,'existing','teacher')->'pageOrdinals'='[3,1]'::jsonb;
   assert public.paper_test_review_v1(owner_id,tid,'existing','teacher',true)='{"enabled":true,"has_paper":true}'::jsonb;
 end if;
 assert public.paper_test_submission_scan_v1(tid,learner,learner,'existing','student')->'pageOrdinals'='[3,1]'::jsonb;
 begin
   perform public.paper_test_submission_scan_v1(tid,learner,other_learner,'existing','student');
   raise exception 'Scan was disclosed to another learner';
 exception when sqlstate 'PT403' then null; end;

 -- An authorized removal retires the scans while preserving both learners' grades and returns.
 delete from public.test_attempts where test_id=tid and student_id=other_learner;
 result:=public.paper_test_booklet_import_v1(owner_id,'existing',tid,batch,form,2,'import',input);
 assert result->>'studentId'=other_learner::text;
 assert public.return_test_attempts_checked_atomic(tid,array[other_learner],owner_id)->>'returned_count'='1';
 begin
   perform public.paper_scan_intake_v1(peer_id,'existing',tid,'delete',
     jsonb_build_object('batchId',batch,'retireImported',true));
   raise exception 'Cross-owner scan retirement succeeded';
 exception when sqlstate 'PT403' then null; end;
 assert public.paper_test_submission_scan_v1(tid,other_learner,other_learner,'existing','student')->'pageOrdinals'='[2,4]'::jsonb;
 result:=public.paper_scan_intake_v1(owner_id,'existing',tid,'delete',jsonb_build_object('batchId',batch,'retireImported',true));
 assert result->>'deleted'='true' and not exists(select 1 from private.paper_scan_batches where id=batch);
 if writer_revision is not null then
   assert public.paper_scan_intake_v1(owner_id,'existing',tid,'teacher_labels',
     jsonb_build_object('studentId',learner))->'questions'->0->>'question_text'='Choose an answer';
   assert public.paper_scan_intake_v1(owner_id,'existing',tid,'teacher_labels',
     jsonb_build_object('studentId',learner))->>'page_count'='0';
 end if;
 assert (select count(*) from private.test_paper_submissions where test_id=tid and batch_id is null and page_ordinals is null)=2;
 if review_policy then
   assert public.paper_test_review_v1(learner,tid,'existing','student')='{"mode":"review"}'::jsonb;
   assert public.paper_test_review_v1(owner_id,tid,'existing','teacher',false)='{"enabled":false,"has_paper":true}'::jsonb;
   assert public.paper_test_review_v1(learner,tid,'existing','student')='{"mode":"marks"}'::jsonb;
   assert public.paper_test_review_v1(owner_id,tid,'existing','teacher',true)='{"enabled":true,"has_paper":true}'::jsonb;
 end if;
 assert (select count(*) from public.test_attempts where test_id=tid and returned_at is not null and is_submitted)=2;
 assert (select count(*) from public.test_responses where test_id=tid)=8;
 assert (select sum(score) from public.test_responses where test_id=tid and student_id=other_learner)=5.5;
 assert (select feedback='Correct approach' from public.test_responses where test_id=tid and student_id=other_learner and score=3.5);
 assert public.paper_test_submission_scan_v1(tid,learner,learner,'existing','student') is null;
 assert public.paper_test_submission_scan_v1(tid,other_learner,other_learner,'existing','student') is null;
 begin
   perform public.paper_test_booklet_import_v1(owner_id,'existing',tid,other_batch,form,2,'import',input);
   raise exception 'A retired printed booklet was accepted for reimport';
 exception when sqlstate 'PT409' then assert sqlerrm='paper_booklet_already_imported'; end;
 delete from public.test_responses where test_id=tid;
 delete from public.test_attempts where test_id=tid;
 begin
   update public.test_questions set points=points+1 where test_id=tid;
   raise exception 'Deleting paper work unlocked question structure';
 exception when sqlstate '55000' then assert sqlerrm like 'test_questions_locked:%'; end;
 delete from public.tests where id=tid;
 assert not exists(select 1 from private.test_paper_submissions where test_id=tid);
 assert not exists(select 1 from private.paper_scan_batches where test_id=tid);
 if review_policy then
   assert not exists(select 1 from private.paper_test_review_settings where test_id=tid);
 end if;
end $$;
set constraints all immediate;
do $$ begin
  assert exists(select 1 from public.managed_storage_objects where storage_bucket='paper-test-scans'
    and resource_id='ab341000-0000-4000-8000-000000000020' and content_sha256=repeat('9',64)
    and status='cleanup_pending');
end $$;
rollback;
