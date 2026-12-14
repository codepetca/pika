-- Synthetic, rollback-only checks for the member Test list.
\set ON_ERROR_STOP on
begin;
do $proof$
declare
  fn constant regprocedure := 'public.get_test_list_summary_for_member_v1(uuid,uuid,uuid,jsonb,jsonb)';
  owner_id uuid := gen_random_uuid();
  member_id uuid := gen_random_uuid();
  peer_id uuid := gen_random_uuid();
  class_id uuid := gen_random_uuid();
  other_class uuid := gen_random_uuid();
  active_id uuid := gen_random_uuid();
  closed_id uuid := gen_random_uuid();
  mc_id uuid := gen_random_uuid();
  written_id uuid := gen_random_uuid();
  visible jsonb;
  batch jsonb;
  invalid jsonb;
  result jsonb;
  active_row jsonb;
  closed_row jsonb;
  digest_before text;
begin
  assert not has_function_privilege('anon', fn, 'execute');
  assert not has_function_privilege('authenticated', fn, 'execute');
  assert has_function_privilege('service_role', fn, 'execute');
  assert (select not prosecdef and provolatile = 's' from pg_proc where oid = fn);

  insert into public.users(id,email,role) values
    (owner_id,'owner-350@example.invalid','teacher'), (member_id,'member-350@example.invalid','teacher'),
    (peer_id,'peer-350@example.invalid','student');
  insert into public.classrooms(id,teacher_id,title,class_code) values
    (class_id,owner_id,'Synthetic Tests','TEST350'), (other_class,owner_id,'Other','OTHR350');
  insert into public.classroom_enrollments(classroom_id,student_id) values
    (class_id,owner_id), (class_id,member_id), (class_id,peer_id);
  insert into public.tests(id,classroom_id,title,status,points_possible,created_by) values
    (active_id,class_id,'Active','draft',2,owner_id),
    (closed_id,class_id,'Closed','closed',1,owner_id),
    (gen_random_uuid(),class_id,'Draft','draft',1,owner_id),
    (gen_random_uuid(),other_class,'Other','closed',1,owner_id);
  insert into public.test_questions(id,test_id,question_type,question_text,options,correct_option,points,position) values
    (written_id,active_id,'open_response','Write','[]',null,1,0),
    (mc_id,active_id,'multiple_choice','Select','["A","B"]',0,1,1);
  update public.tests set status = 'active' where id = active_id;
  insert into public.test_attempts(test_id,student_id,responses,closed_for_grading_at) values
    (closed_id,member_id,'{}',now()), (active_id,peer_id,'{}',now());
  insert into public.test_student_availability(test_id,student_id,state,updated_by) values
    (closed_id,member_id,'open',owner_id), (active_id,peer_id,'closed',owner_id);
  insert into public.test_responses(test_id,question_id,student_id,response_text) values
    (active_id,written_id,member_id,U&'\0009\00A0\2003\FEFF'), (active_id,written_id,peer_id,'Private answer');

  select feature_visibility into visible from public.classrooms where id = class_id;
  select jsonb_agg(jsonb_build_object('id',id,'status',status,'updated_at',updated_at) order by id)
    into batch from public.tests where id in (active_id,closed_id);
  set local role service_role;
  assert public.get_test_list_summary_for_member_v1(owner_id,class_id,owner_id,visible,batch) is null;
  assert public.get_test_list_summary_for_member_v1(member_id,class_id,peer_id,visible,batch) is null;
  assert public.get_test_list_summary_for_member_v1(member_id,class_id,owner_id,visible || '{"other":true}',batch) is null;
  result := public.get_test_list_summary_for_member_v1(member_id,class_id,owner_id,visible,batch);
  assert result->>'classroom_id' = class_id::text and result->>'teacher_id' = owner_id::text
    and result->>'student_id' = member_id::text and result->'feature_visibility' = visible;
  assert jsonb_array_length(result->'tests') = 2 and result#>>'{tests,0,id}' = batch#>>'{0,id}';
  assert result::text !~ '"(response_text|selected_option|responses|feedback|score|question_id)"'
    and position(peer_id::text in result::text) = 0 and position('Private answer' in result::text) = 0;
  select r into active_row from jsonb_array_elements(result->'tests') r where r->>'id' = active_id::text;
  select r into closed_row from jsonb_array_elements(result->'tests') r where r->>'id' = closed_id::text;
  assert active_row->'attempt' = 'null'::jsonb and active_row->'availability' = 'null'::jsonb
    and active_row->>'response_count' = '1' and active_row->>'has_response' = 'false';
  assert closed_row#>>'{attempt,closed_for_grading_at}' is not null and closed_row#>>'{availability,state}' = 'open'
    and closed_row->>'response_count' = '0' and closed_row->'response_digest' = 'null'::jsonb;

  for invalid in select payload from (values ('[]'::jsonb), (batch || batch),
    (jsonb_set(batch,'{0,updated_at}',to_jsonb('2000-01-01T00:00:00Z'::text))),
    (jsonb_set(batch,'{0,status}','"draft"')),
    ((select jsonb_agg(batch->0) from generate_series(1,51)))) bad(payload)
    union all select jsonb_build_array(jsonb_build_object('id',id,'status',status,'updated_at',updated_at))
      from public.tests where classroom_id = other_class or (classroom_id = class_id and status = 'draft')
  loop
    begin
      perform public.get_test_list_summary_for_member_v1(member_id,class_id,owner_id,visible,invalid);
      raise exception 'Accepted invalid member Test batch';
    exception when sqlstate 'PT503' then assert sqlerrm = 'test_list_batch_invalid'; end;
  end loop;
  reset role;

  insert into public.test_responses(test_id,question_id,student_id,selected_option) values (active_id,mc_id,member_id,0);
  result := public.get_test_list_summary_for_member_v1(member_id,class_id,owner_id,visible,batch);
  select r into active_row from jsonb_array_elements(result->'tests') r where r->>'id' = active_id::text;
  assert active_row->>'response_count' = '2' and active_row->>'has_response' = 'true';
  digest_before := active_row->>'response_digest';
  assert digest_before ~ '^[0-9a-f]{64}$';
  update public.test_responses set response_text = 'Changed answer' where question_id = written_id and student_id = member_id;
  result := public.get_test_list_summary_for_member_v1(member_id,class_id,owner_id,visible,batch);
  select r into active_row from jsonb_array_elements(result->'tests') r where r->>'id' = active_id::text;
  assert active_row->>'response_digest' <> digest_before and active_row->>'response_count' = '2'
    and active_row->>'has_response' = 'true' and position('Changed answer' in result::text) = 0;

  update public.classrooms set feature_visibility = visible || '{"tests":false}' where id = class_id;
  assert public.get_test_list_summary_for_member_v1(member_id,class_id,owner_id,visible || '{"tests":false}',batch) is null;
  update public.classrooms set feature_visibility = visible, archived_at = now() where id = class_id;
  assert public.get_test_list_summary_for_member_v1(member_id,class_id,owner_id,visible,batch) is null;
  update public.classrooms set archived_at = null where id = class_id;
  delete from public.classroom_enrollments where classroom_id = class_id and student_id = member_id;
  assert public.get_test_list_summary_for_member_v1(member_id,class_id,owner_id,visible,batch) is null;
end;
$proof$;
rollback;
