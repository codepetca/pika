-- Rollback-only verification for a disposable replay through migration 343.
\set ON_ERROR_STOP on
begin;
do $$
declare
  teacher uuid := gen_random_uuid();
  paper_student uuid := gen_random_uuid();
  online_student uuid := gen_random_uuid();
  classroom uuid := gen_random_uuid();
  test uuid := gen_random_uuid();
  question uuid := gen_random_uuid();
  paper_attempt uuid := gen_random_uuid();
  online_attempt uuid := gen_random_uuid();
  batch uuid;
  path text;
  form constant text := 'UNSUBMIT0343';
  digest constant text := repeat('1', 64);
  result jsonb;
  selected uuid[];
  expected_test jsonb;
  plan jsonb;
  payload jsonb;
begin
  assert not has_function_privilege('service_role', 'private.prevent_paper_test_unsubmit_v1()', 'execute');
  insert into public.users(id,email,role) values
    (teacher,'owner-343@example.invalid','teacher'),
    (paper_student,'paper-343@example.invalid','student'),
    (online_student,'online-343@example.invalid','student');
  insert into public.classrooms(id,teacher_id,title,class_code) values(classroom,teacher,'Synthetic Unsubmit','PAPR343');
  insert into public.classroom_enrollments(classroom_id,student_id) values(classroom,paper_student),(classroom,online_student);
  insert into public.tests(id,classroom_id,title,created_by,status) values(test,classroom,'Mixed delivery',teacher,'closed');
  insert into public.test_questions(id,test_id,position,question_text,question_type,options,points)
    values(question,test,0,'Write an answer','open_response','[]',2);
  insert into private.paper_test_forms(form_code,test_id,copies,source,question_rows,answer_pages)
    values(form,test,1,'{}','[]','[]');
  result := public.paper_scan_intake_v1(teacher,'existing',test,'prepare',jsonb_build_object('sha256',digest,'byteSize',100));
  path := result->>'path';
  insert into storage.objects(bucket_id,name,metadata) values('paper-test-scans',path,'{"mimetype":"application/pdf","size":100}');
  result := public.paper_scan_intake_v1(teacher,'existing',test,'save',jsonb_build_object(
    'sha256',digest,'storagePath',path,'pages',jsonb_build_array(jsonb_build_object('ordinal',1,'barcode',null,'name',null))));
  batch := (result->>'id')::uuid;

  insert into public.test_attempts(id,test_id,student_id,is_submitted,submitted_at,responses) values
    (paper_attempt,test,paper_student,true,now(),'{}'),
    (online_attempt,test,online_student,true,now(),jsonb_build_object(question::text,jsonb_build_object('question_type','open_response','response_text','Online draft')));
  insert into public.test_responses(test_id,question_id,student_id,response_text,score,feedback,graded_by,graded_at) values
    (test,question,paper_student,'Paper answer',2,'Complete',teacher,now()),
    (test,question,online_student,'Online draft',1,'Partial',teacher,now());
  insert into private.test_paper_submissions(attempt_id,test_id,student_id,batch_id,form_code,booklet,page_ordinals,request_sha256)
    values(paper_attempt,test,paper_student,batch,form,1,array[1],digest);
  assert public.return_test_attempts_checked_atomic(test,array[paper_student,online_student],teacher)->>'returned_count'='2';

  -- Each call reaches the normal recovery RPC. Rejection must restore every
  -- row even when the SQL has already deleted another student's responses.
  for selected in select ids from (values (array[paper_student]), (array[online_student,paper_student])) selections(ids) loop
    begin
      perform public.unsubmit_test_attempts_atomic(test,selected,teacher);
      raise exception 'Unsubmit succeeded for a paper selection';
    exception when sqlstate 'PT409' then assert sqlerrm='paper_test_unsubmit_forbidden'; end;
    assert (select count(*) from public.test_attempts where test_id=test and is_submitted and returned_at is not null)=2;
    assert (select count(*) from public.test_responses where test_id=test and
      ((student_id=paper_student and score=2 and feedback='Complete') or (student_id=online_student and score=1 and feedback='Partial')))=2;
    assert (select count(*) from public.test_attempt_history where test_attempt_id in (paper_attempt,online_attempt))=0;
    assert exists(select 1 from private.test_paper_submissions where attempt_id=paper_attempt and batch_id=batch);
  end loop;

  -- Exercise the contextual owner CAS path as well as its underlying writer.
  expected_test := public.test_owner_workflow_v1(teacher,test,null,'inspect','{}',null,clock_timestamp()+interval '25 seconds')->'test';
  plan := public.test_owner_workflow_v1(teacher,test,classroom,'unsubmit-plan',
    jsonb_build_object('student_ids',jsonb_build_array(paper_student)),expected_test,clock_timestamp()+interval '25 seconds')->'result';
  payload := plan || jsonb_build_object('attempts',jsonb_build_array((plan#>'{attempts,0}') || jsonb_build_object(
    'snapshot','{}'::jsonb,'word_count',0,'char_count',2,'paste_word_count',0,'keystroke_count',0)));
  begin
    perform public.test_owner_workflow_v1(teacher,test,classroom,'unsubmit',payload,expected_test,clock_timestamp()+interval '25 seconds');
    raise exception 'Contextual owner Unsubmit accepted paper work';
  exception when sqlstate 'PT409' then assert sqlerrm='paper_test_unsubmit_forbidden'; end;
  assert not exists(select 1 from public.test_attempt_history where test_attempt_id=paper_attempt);
  assert (select is_submitted and returned_at is not null from public.test_attempts where id=paper_attempt);

  assert public.unsubmit_test_attempts_atomic(test,array[online_student],teacher)->>'unsubmitted_count'='1';
  assert (select not is_submitted and returned_at is null and responses->question::text->>'response_text'='Online draft'
    from public.test_attempts where id=online_attempt);
  assert not exists(select 1 from public.test_responses where test_id=test and student_id=online_student);

  assert public.paper_scan_intake_v1(teacher,'existing',test,'delete',jsonb_build_object('batchId',batch,'retireImported',true))->>'deleted'='true';
  assert exists(select 1 from private.test_paper_submissions where attempt_id=paper_attempt and batch_id is null);
  begin
    perform public.unsubmit_test_attempts_atomic(test,array[paper_student],teacher);
    raise exception 'Scan retirement allowed Unsubmit';
  exception when sqlstate 'PT409' then assert sqlerrm='paper_test_unsubmit_forbidden'; end;
  assert (select is_submitted and returned_at is not null from public.test_attempts where id=paper_attempt);
  assert (select score=2 and feedback='Complete' from public.test_responses where test_id=test and student_id=paper_student);
end;
$$;
rollback;
