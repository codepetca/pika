-- Rollback-only roster transition on an owned disposable database.
\set ON_ERROR_STOP on
begin;
do $proof$
declare
  teacher uuid := gen_random_uuid();
  departed constant uuid := 'ab345000-0000-4000-8000-000000000001';
  remaining constant uuid := 'ab345000-0000-4000-8000-000000000002';
  classroom uuid := gen_random_uuid();
  test uuid := gen_random_uuid();
  question uuid := gen_random_uuid();
  form constant text := 'DEPARTED0345';
  digest constant text := repeat('5',64);
  source jsonb;
  layout jsonb;
  batch uuid;
  path text;
  result jsonb;
  decision_a jsonb := jsonb_build_object('kind','student','form',form,'booklet',1,'studentId',departed);
  decision_b jsonb := jsonb_build_object('kind','student','form',form,'booklet',2,'studentId',remaining);
  saved jsonb := jsonb_build_array(decision_a);
  rejected jsonb;
  input jsonb;
begin
  assert not has_function_privilege('service_role','private.paper_scan_intake_before_retirement_341(uuid,text,uuid,text,jsonb)','execute');
  insert into public.users(id,email,role) values(teacher,'owner-345@example.invalid','teacher'),
    (departed,'departed-345@example.invalid','student'),(remaining,'remaining-345@example.invalid','student');
  insert into public.student_profiles(user_id,first_name,last_name) values(departed,'First','Learner'),(remaining,'Second','Learner');
  insert into public.classrooms(id,teacher_id,title,class_code) values(classroom,teacher,'Synthetic roster change','PAPR345');
  insert into public.classroom_enrollments(classroom_id,student_id) values(classroom,departed),(classroom,remaining);
  insert into public.tests(id,classroom_id,title,created_by,status) values(test,classroom,'Synthetic paper test',teacher,'closed');
  insert into public.test_questions(id,test_id,position,question_text,question_type,options,correct_option,points)
    values(question,test,0,'Choose an answer','multiple_choice','["A","B"]',1,2);
  select jsonb_build_object('testId',t.id,'classroomId',classroom,'title',t.title,'sourceUpdatedAt',t.updated_at,
    'questions',jsonb_build_array(jsonb_build_object('id',coalesce(q.source_artifact_id,q.artifact_id,q.id),
    'questionType',q.question_type,'text',q.question_text,'options',q.options,'points',q.points,'correctOption',q.correct_option,
    'answerKey',q.answer_key,'sampleSolution',q.sample_solution,'responseMaxChars',q.response_max_chars,'responseMonospace',q.response_monospace)))
    into source from public.tests t join public.test_questions q on q.test_id=t.id where t.id=test;
  layout := jsonb_build_array(jsonb_build_object('page',1,'regions',jsonb_build_array(jsonb_build_object('questionId',source#>>'{questions,0,id}'))));
  assert public.issue_paper_test_form_v1(teacher,test,form,2,source,layout,'existing') = form;
  path := public.paper_scan_intake_v1(teacher,'existing',test,'prepare',jsonb_build_object('sha256',digest,'byteSize',100))->>'path';
  insert into storage.objects(bucket_id,name,metadata) values('paper-test-scans',path,'{"mimetype":"application/pdf","size":100}');
  result := public.paper_scan_intake_v1(teacher,'existing',test,'save',jsonb_build_object('sha256',digest,'storagePath',path,
    'pages',jsonb_build_array(jsonb_build_object('ordinal',1,'barcode','P1|'||form||'|001|1|1','name',null),
                             jsonb_build_object('ordinal',2,'barcode','P1|'||form||'|002|1|1','name',null))));
  batch := (result->>'id')::uuid;
  assert public.paper_scan_intake_v1(teacher,'existing',test,'update',
    jsonb_build_object('batchId',batch,'expectedVersion',1,'resolutions',saved))->>'version'='2';
  input := jsonb_build_object('studentId',departed,'version',2,
    'witness',jsonb_build_object('studentId',departed,'pageOrdinals',array[1],'roster',jsonb_build_array(
      jsonb_build_object('id',departed,'name','First Learner'),jsonb_build_object('id',remaining,'name','Second Learner'))),
    'answers',jsonb_build_array(jsonb_build_object('questionId',question,'selectedOption',1)));
  assert public.paper_test_booklet_import_v1(teacher,'existing',test,batch,form,1,'import',input)->>'studentId'=departed::text;
  assert public.return_test_attempts_checked_atomic(test,array[departed],teacher)->>'returned_count'='1';
  if to_regprocedure('public.paper_test_review_v1(uuid,uuid,text,text,boolean,uuid,boolean)') is not null then
    assert public.paper_test_review_v1(teacher,test,'existing','teacher',true)='{"enabled":true,"has_paper":true}'::jsonb;
  end if;
  assert public.paper_test_submission_scan_v1(test,departed,departed,'existing','student')->'pageOrdinals'='[1]'::jsonb;
  delete from public.classroom_enrollments where classroom_id=classroom and student_id=departed;
  begin
    perform public.paper_test_submission_scan_v1(test,departed,departed,'existing','student');
    raise exception 'Departed student retained scan access';
  exception when sqlstate 'PT403' then assert sqlerrm='Scan unavailable'; end;

  if to_regprocedure('public.paper_test_review_v1(uuid,uuid,text,text,boolean,uuid,boolean)') is not null then
    begin
      perform public.paper_test_review_v1(departed,test,'existing','student');
      raise exception 'Departed student retained paper review access';
    exception when sqlstate 'PT403' then null; end;
  end if;

  -- A previous decision alone cannot preserve a departed identity on an
  -- unimported booklet, even when that student has a receipt for another copy.
  begin
    insert into public.classroom_enrollments(classroom_id,student_id) values(classroom,departed);
    rejected := saved || jsonb_build_array(jsonb_set(decision_b,'{studentId}',to_jsonb(departed)));
    assert public.paper_scan_intake_v1(teacher,'existing',test,'update',
      jsonb_build_object('batchId',batch,'expectedVersion',2,'resolutions',rejected))->>'version'='3';
    delete from public.classroom_enrollments where classroom_id=classroom and student_id=departed;
    perform public.paper_scan_intake_v1(teacher,'existing',test,'update',
      jsonb_build_object('batchId',batch,'expectedVersion',3,'resolutions',rejected));
    raise exception 'Old decision without a matching receipt kept a departed student';
  exception when sqlstate 'PT409' then assert sqlerrm='Student is no longer in the classroom roster'; end;

  -- Adding an ineligible identity or changing/removing a saved identity must fail.
  for rejected in select value from jsonb_array_elements(jsonb_build_array(
    saved || jsonb_build_array(jsonb_set(decision_b,'{studentId}',to_jsonb(departed))),
    jsonb_build_array(jsonb_set(decision_a,'{studentId}',to_jsonb(remaining))),
    jsonb_build_array(jsonb_set(decision_a,'{booklet}','"1"'::jsonb)),
    '[]'::jsonb
  )) loop
    begin
      perform public.paper_scan_intake_v1(teacher,'existing',test,'update',
        jsonb_build_object('batchId',batch,'expectedVersion',2,'resolutions',rejected));
      raise exception 'Changed or new decision accepted for a departed student';
    exception when sqlstate 'PT409' then
      assert sqlerrm in ('Student is no longer in the classroom roster','paper_booklet_already_imported');
    end;
  end loop;

  result := public.paper_scan_intake_v1(teacher,'existing',test,'update',
    jsonb_build_object('batchId',batch,'expectedVersion',2,'resolutions',saved || jsonb_build_array(decision_b)));
  assert result->>'version'='3' and result->'resolutions'=saved || jsonb_build_array(decision_b);
  input := jsonb_build_object('studentId',remaining,'version',3,
    'witness',jsonb_build_object('studentId',remaining,'pageOrdinals',array[2],
      'roster',jsonb_build_array(jsonb_build_object('id',remaining,'name','Second Learner'))),
    'answers',input->'answers');
  assert public.paper_test_booklet_import_v1(teacher,'existing',test,batch,form,2,'import',input)->>'studentId'=remaining::text;
  assert (select count(*) from public.test_responses where test_id=test and score=2)=2;
  assert (select count(*) from private.test_paper_submissions where test_id=test and batch_id=batch)=2;
end;
$proof$;
rollback;
