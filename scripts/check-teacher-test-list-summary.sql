-- Synthetic, rollback-only checks for the contextual owner Tests list.
\set ON_ERROR_STOP on
begin;
do $proof$
declare
  fn constant regprocedure := 'public.get_test_list_summary_for_owner_v1(uuid,uuid,uuid[])';
  owner_id uuid := gen_random_uuid();
  classroom uuid := gen_random_uuid();
  other_class uuid := gen_random_uuid();
  active_id uuid := gen_random_uuid();
  draft_id uuid := gen_random_uuid();
  closed_id uuid := gen_random_uuid();
  other_id uuid := gen_random_uuid();
  written uuid := gen_random_uuid();
  choice uuid := gen_random_uuid();
  students uuid[] := '{}';
  result jsonb;
  summary jsonb;
  rejected uuid[];
  original_hash text;
begin
  assert not has_function_privilege('anon', fn, 'execute');
  assert not has_function_privilege('authenticated', fn, 'execute');
  assert has_function_privilege('service_role', fn, 'execute');
  assert (select not prosecdef and provolatile = 's' from pg_proc where oid = fn);

  insert into public.users(id,email,role) values (owner_id,'owner-351@example.invalid','student');
  insert into public.classrooms(id,teacher_id,title,class_code) values
    (classroom,owner_id,'Synthetic tests','TEST351'), (other_class,owner_id,'Other class','OTHR351');
  for i in 1..6 loop
    students := array_append(students, gen_random_uuid());
    insert into public.users(id,email,role) values (students[i],'reader-351-'||i||'@example.invalid',case when i = 1 then 'teacher' else 'student' end);
    insert into public.classroom_enrollments(classroom_id,student_id)
      values (case when i = 6 then other_class else classroom end, students[i]);
  end loop;
  insert into public.classroom_enrollments(classroom_id,student_id) values (classroom,owner_id);
  insert into public.tests(id,classroom_id,title,status,created_by) values
    (active_id,classroom,'Open','draft',owner_id), (draft_id,classroom,'Draft','draft',owner_id),
    (closed_id,classroom,'Closed','closed',owner_id), (other_id,other_class,'Other','draft',owner_id);
  insert into public.test_questions(id,test_id,question_type,question_text,options,correct_option,points,position) values
    (written,active_id,'open_response','Write an answer','[]',null,1,0),
    (choice,active_id,'multiple_choice','Choose an answer','["A","B"]',0,1,1);
  insert into public.test_questions(test_id,question_type,question_text,points,position)
    select draft_id,'open_response','Write an answer',1,n from generate_series(1,1001) n;
  update public.tests set status = 'active' where id = active_id;
  insert into public.test_attempts(test_id,student_id,is_submitted,submitted_at) values
    (active_id,students[1],true,now()), (active_id,students[2],true,now()), (active_id,students[3],false,null),
    (active_id,students[6],true,now()), (active_id,owner_id,true,now());
  insert into public.test_responses(test_id,question_id,student_id,response_text) values
    (active_id,written,students[2],'Private answer'), (active_id,written,students[3],U&'\0009\00A0\2000\2028\FEFF'),
    (active_id,written,students[4],'More'), (active_id,written,students[6],'Removed'), (active_id,written,owner_id,'Owner');
  insert into public.test_responses(test_id,question_id,student_id,selected_option) values
    (active_id,choice,students[4],1), (active_id,choice,students[5],0);
  insert into public.test_student_availability(test_id,student_id,state,updated_by) values
    (active_id,students[1],'closed',owner_id), (active_id,students[6],'closed',owner_id), (active_id,owner_id,'closed',owner_id),
    (draft_id,students[2],'open',owner_id), (closed_id,students[3],'open',owner_id);
  update public.classrooms set archived_at = now() where id = classroom;

  set local role service_role;
  assert public.get_test_list_summary_for_owner_v1(students[1],classroom,array[active_id]) is null;
  result := public.get_test_list_summary_for_owner_v1(owner_id,classroom,array[active_id,closed_id,draft_id]);
  assert result->>'classroom_id' = classroom::text and result->>'teacher_id' = owner_id::text;
  assert result->>'total_students' = '5' and jsonb_array_length(result->'tests') = 3;
  original_hash := result->>'roster_hash';
  assert original_hash = (select encode(sha256(convert_to(string_agg(id::text,',' order by id), 'UTF8')), 'hex') from unnest(students[1:5]) as u(id));
  assert (select array_agg((r->>'id')::uuid) = array_agg((r->>'id')::uuid order by (r->>'id')::uuid) from jsonb_array_elements(result->'tests') r);
  select r into summary from jsonb_array_elements(result->'tests') r where r->>'id' = active_id::text;
  assert summary = jsonb_build_object('id',active_id,'updated_at',(select updated_at from public.tests where id = active_id),
    'status','active','questions_count',2,'attempt_count',3,'response_count',5,'availability_count',1,
    'responded',4,'submitted',2,'open_access',4);
  assert exists (select 1 from jsonb_array_elements(result->'tests') r
    where r->>'id' = draft_id::text and r->>'open_access' = '0' and r->>'questions_count' = '1001');
  assert exists (select 1 from jsonb_array_elements(result->'tests') r
    where r->>'id' = closed_id::text and r->>'open_access' = '1' and r->>'responded' = '0');
  assert result::text !~ '"(student_id|response_text|selected_option|enrollments|content|feedback)"' and octet_length(result::text) < 2048;
  for rejected in select ids from (values (array[]::uuid[]), (array[active_id,active_id]), (array[active_id,null]),
    (array[active_id,other_id]), (array_fill(active_id, array[51]))) bad(ids)
  loop
    begin
      perform public.get_test_list_summary_for_owner_v1(owner_id,classroom,rejected);
      raise exception 'Accepted invalid test batch';
    exception when sqlstate 'PT503' then assert sqlerrm = 'test_list_batch_invalid'; end;
  end loop;
  reset role;
  delete from public.classroom_enrollments where student_id in (students[1],students[6]);
  insert into public.classroom_enrollments(classroom_id,student_id) values (classroom,students[6]);
  result := public.get_test_list_summary_for_owner_v1(owner_id,classroom,array[active_id]);
  assert result->>'total_students' = '5' and result->>'roster_hash' <> original_hash;
  result := public.get_test_list_summary_for_owner_v1(owner_id,other_class,array[other_id]);
  assert result->>'total_students' = '0' and result#>>'{tests,0,open_access}' = '0'
    and result->>'roster_hash' = encode(sha256(''::bytea),'hex');
  -- The paged reader rejects non-RFC child IDs even when PostgreSQL accepts them.
  begin
    insert into public.test_questions(id,test_id,question_type,question_text,points,position)
      values ('00000000-0000-0000-0000-000000000001',other_id,'open_response','Malformed ID',1,0);
    perform public.get_test_list_summary_for_owner_v1(owner_id,other_class,array[other_id]);
    raise exception 'Accepted malformed question ID';
  exception when sqlstate 'PT503' then assert sqlerrm = 'test_list_child_invalid'; end;
  update public.classrooms set teacher_id = students[6] where id = classroom;
  assert public.get_test_list_summary_for_owner_v1(owner_id,classroom,array[active_id]) is null;
end;
$proof$;
rollback;
