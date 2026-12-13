-- Run only on an owned disposable database replayed through 339. Rollback-only.
\set ON_ERROR_STOP on
begin;
insert into public.users (id,email,role) values
 ('ab340000-0000-4000-8000-000000000001','paper-proof-owner@example.invalid','teacher'),
 ('ab340000-0000-4000-8000-000000000002','paper-proof-other@example.invalid','teacher');
insert into public.classrooms (id,teacher_id,title,class_code) values
 ('ab340000-0000-4000-8000-000000000003','ab340000-0000-4000-8000-000000000001','Paper proof','PPF340');
insert into public.tests (id,classroom_id,title,created_by,status,documents) values
 ('ab340000-0000-4000-8000-000000000004','ab340000-0000-4000-8000-000000000003','Paper proof',
  'ab340000-0000-4000-8000-000000000001','closed','[]');
insert into public.test_questions (test_id,question_type,question_text,options,correct_option,points,position)
values ('ab340000-0000-4000-8000-000000000004','multiple_choice','Choose','["A","B"]',0,1,1);
do $$
declare
  tid constant uuid := 'ab340000-0000-4000-8000-000000000004';
  owner_id constant uuid := 'ab340000-0000-4000-8000-000000000001';
  cid constant uuid := 'ab340000-0000-4000-8000-000000000003';
  src jsonb;
  pages jsonb := '[{"page":1,"regions":[]}]';
begin
  select jsonb_build_object('testId',t.id,'classroomId',t.classroom_id,'sourceUpdatedAt',t.updated_at,'title',t.title,'references','[]'::jsonb,
    'questions',jsonb_agg(jsonb_build_object('id',coalesce(q.source_artifact_id,q.artifact_id,q.id),
      'questionType',q.question_type,'text',q.question_text,'options',q.options,'points',q.points,
      'correctOption',q.correct_option,'answerKey',q.answer_key,'sampleSolution',q.sample_solution,
      'responseMaxChars',q.response_max_chars,'responseMonospace',q.response_monospace) order by q.position,q.id))
    into src from public.tests t join public.test_questions q on q.test_id=t.id where t.id=tid group by t.id;
  assert not has_table_privilege('service_role','private.paper_test_forms','select');
  assert not has_function_privilege('authenticated','public.issue_paper_test_form_v1(uuid,uuid,text,integer,jsonb,jsonb,text)','execute');
  begin
    perform public.issue_paper_test_form_v1('ab340000-0000-4000-8000-000000000002',tid,'DENIEDTEST01',1,src,pages,'existing');
    raise exception 'Foreign owner accepted';
  exception when sqlstate 'PT403' then null; end;
  perform public.issue_paper_test_form_v1(owner_id,tid,'PAPERTEST001',1,src,pages,'existing');
  update public.users set role='student' where id=owner_id;
  begin
    perform public.issue_paper_test_form_v1(owner_id,tid,'DENIEDTEST02',1,src,pages,'existing');
    raise exception 'Revoked legacy teacher accepted';
  exception when sqlstate 'PT403' then null; end;
  perform public.issue_paper_test_form_v1(owner_id,tid,'SHAREDTEST01',1,src,pages,'shared');
  update public.users set role='teacher' where id=owner_id;
  begin
    insert into public.classroom_archive_operations (id,teacher_id,classroom_id,operation_type,request_sha256,status,
      source_revision,source_schema_migration,source_app_commit,retention,archive_id,storage_bucket,storage_path,
      artifact_sha256,content_sha256,compressed_byte_size,uncompressed_byte_size,snapshot_created_at,snapshot_expires_at)
    values (gen_random_uuid(),owner_id,cid,'compact',repeat('a',64),'snapshot_ready',1,'339','synthetic','{}',gen_random_uuid(),
      'classroom-archives','synthetic',repeat('a',64),repeat('b',64),1,1,now(),now()+interval '1 hour');
    raise exception 'Compaction accepted';
  exception when sqlstate '55000' then assert sqlerrm='paper_test_forms_prevent_compaction'; end;
  begin
    perform set_config('pika.classroom_archive_compaction','on',true);
    delete from public.tests where id=tid;
    raise exception 'Compaction cascade accepted';
  exception when sqlstate '55000' then assert sqlerrm='paper_test_forms_prevent_compaction'; end;
  assert exists(select 1 from public.tests where id=tid);
  assert exists(select 1 from private.paper_test_forms where form_code='PAPERTEST001');
  update public.classrooms set archived_at=now() where id=cid;
  assert exists(select 1 from private.paper_test_forms where form_code='PAPERTEST001');
  update public.classrooms set archived_at=null where id=cid;
  update public.test_questions set question_text='Changed' where test_id=tid;
  begin
    perform public.issue_paper_test_form_v1(owner_id,tid,'STALEFORM001',1,src,pages,'existing');
    raise exception 'Stale source accepted';
  exception when sqlstate 'PT409' then null; end;
  assert not exists(select 1 from public.test_attempts where test_id=tid);
  assert not exists(select 1 from public.test_responses where test_id=tid);
  -- Ordinary test deletion still removes its private forms.
  delete from public.tests where id=tid;
  assert not exists(select 1 from private.paper_test_forms where form_code='PAPERTEST001');
end $$;
rollback;
