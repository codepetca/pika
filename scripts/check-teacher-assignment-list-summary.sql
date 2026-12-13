-- Synthetic, rollback-only checks for the owner Classwork list.
\set ON_ERROR_STOP on
begin;
do $proof$
declare
  fn constant regprocedure := 'public.get_assignment_list_summary_for_owner_v1(uuid,uuid,uuid[])';
  owner_id uuid := gen_random_uuid();
  classroom uuid := gen_random_uuid();
  other_class uuid := gen_random_uuid();
  assignment uuid := gen_random_uuid();
  other_assignment uuid := gen_random_uuid();
  student uuid;
  students uuid[] := '{}';
  due timestamptz := '2026-12-01T17:00:00.1231Z';
  result jsonb;
  summary jsonb;
  rejected uuid[];
  batch uuid[];
begin
  assert not has_function_privilege('anon', fn, 'execute');
  assert not has_function_privilege('authenticated', fn, 'execute');
  assert has_function_privilege('service_role', fn, 'execute');
  assert (select not prosecdef and provolatile = 's' from pg_proc where oid = fn);

  insert into public.users(id,email,role) values (owner_id,'owner-347@example.invalid','teacher');
  insert into public.classrooms(id,teacher_id,title,class_code) values
    (classroom,owner_id,'Synthetic assignments','ASSG347'), (other_class,owner_id,'Other class','OTHR347');
  insert into public.assignments(id,classroom_id,created_by,title,description,due_at,position,is_draft) values
    (assignment,classroom,owner_id,'Essay','',due,1,false),
    (other_assignment,other_class,owner_id,'Other assignment','',due,1,true);
  insert into public.assignment_submission_requirements(artifact_id,assignment_id,type,label,position,required)
    select gen_random_uuid(), assignment, 'link', 'Evidence', n, false from generate_series(1,1001) n;

  for i in 1..7 loop
    student := gen_random_uuid();
    students := array_append(students, student);
    insert into public.users(id,email,role) values (student,'reader-347-'||i||'@example.invalid','student');
    insert into public.classroom_enrollments(classroom_id,student_id)
      values (case when i = 7 then other_class else classroom end, student);
  end loop;
  insert into public.classroom_enrollments(classroom_id,student_id) values (classroom,owner_id);
  insert into public.assignment_docs(assignment_id,student_id,is_submitted,submitted_at,returned_at,teacher_cleared_at) values
    (assignment, students[1], true, null, due, null),
    (assignment, students[2], true, due + interval '800 microseconds', due, null),
    (assignment, students[3], true, due + interval '2 ms', due, due + interval '3 ms'),
    (assignment, students[4], true, due + interval '3 ms', due + interval '2 ms', due),
    (assignment, students[5], false, due + interval '1 ms', null, null),
    (assignment, students[6], true, due, null, null),
    (assignment, students[7], true, due + interval '1 ms', null, null),
    (assignment, owner_id, true, due + interval '1 ms', null, null);

  update public.classrooms set archived_at = now() where id = classroom;
  set local role service_role;
  assert public.get_assignment_list_summary_for_owner_v1(students[1],classroom,array[assignment]) is null;
  result := public.get_assignment_list_summary_for_owner_v1(owner_id,classroom,array[assignment]);
  assert result->>'classroom_id' = classroom::text and result->>'teacher_id' = owner_id::text;
  assert result->>'total_students' = '6' and jsonb_array_length(result->'assignments') = 1;
  summary := result#>'{assignments,0}';
  assert summary->>'id' = assignment::text and summary->>'late' = '3' and summary->>'submitted' = '3';
  assert summary->>'requirement_count' = '1001' and jsonb_array_length(summary->'requirements') = 1001;
  assert not exists (select 1 from jsonb_array_elements(summary->'requirements') r
    where r->>'assignment_id' is distinct from assignment::text or r->>'required' is distinct from 'false');
  assert result::text !~ '"(student_id|docs|enrollments|content|feedback)"';

  for rejected in select ids from (values (array[]::uuid[]), (array[assignment,assignment]),
    (array[assignment,null]), (array[assignment,other_assignment]), (array_fill(assignment, array[51]))) bad(ids)
  loop
    begin
      perform public.get_assignment_list_summary_for_owner_v1(owner_id,classroom,rejected);
      raise exception 'Accepted invalid assignment batch';
    exception when sqlstate 'PT503' then assert sqlerrm = 'assignment_list_batch_invalid'; end;
  end loop;
  reset role;
  delete from public.classroom_enrollments where classroom_id = other_class;
  result := public.get_assignment_list_summary_for_owner_v1(owner_id,other_class,array[other_assignment]);
  assert result->>'total_students' = '0' and result#>>'{assignments,0,submitted}' = '0'
    and result#>>'{assignments,0,late}' = '0' and result#>'{assignments,0,requirements}' = '[]'::jsonb;
  -- Exercise both SQL byte guards with a complete 50 x 50 batch. The
  -- synthetic values contain no separator spaces, so removing those spaces
  -- here measures exactly the compact JSON sent through the app's decoder.
  with inserted as (
    insert into public.assignments(classroom_id,created_by,title,description,due_at,position,is_draft)
      select other_class, owner_id, 'Essay', '', due, n, false from generate_series(2,51) n
      returning id
  ) select array_agg(id) into batch from inserted;
  insert into public.assignment_submission_requirements(artifact_id,assignment_id,type,label,position)
    select gen_random_uuid(), a.id, 'link', 'Evidence', n
    from unnest(batch) a(id) cross join generate_series(1,50) n;
  update public.assignment_submission_requirements r
    set instructions = repeat('x', 3333 - octet_length(replace(replace(to_jsonb(r)::text, ': ', ':'), ', ', ',')))
    where r.assignment_id = any(batch);
  result := public.get_assignment_list_summary_for_owner_v1(owner_id,other_class,batch);
  assert jsonb_array_length(result->'assignments') = 50;
  assert (select sum(jsonb_array_length(a->'requirements')) from jsonb_array_elements(result->'assignments') a) = 2500;
  assert octet_length(result::text) > 8388608;
  assert octet_length(replace(replace(result::text, ': ', ':'), ', ', ',')) < 8388608;

  update public.assignment_submission_requirements r
    set instructions = instructions || repeat('x', 500) where r.assignment_id = any(batch);
  begin
    perform public.get_assignment_list_summary_for_owner_v1(owner_id,other_class,batch);
    raise exception 'Accepted oversized requirement collection';
  exception when sqlstate 'PT503' then assert sqlerrm = 'assignment_list_requirement_limit'; end;
  update public.classrooms set teacher_id = students[7] where id = classroom;
  assert public.get_assignment_list_summary_for_owner_v1(owner_id,classroom,array[assignment]) is null;
end;
$proof$;
rollback;
