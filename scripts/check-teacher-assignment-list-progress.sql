-- Synthetic, rollback-only checks for the owner Classwork list.
\set ON_ERROR_STOP on
begin;
do $proof$
declare
  fn constant regprocedure := 'public.get_assignment_list_summary_for_owner_v2(uuid,uuid,uuid[])';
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

  insert into public.users(id,email,role) values (owner_id,'owner-358@example.invalid','teacher');
  insert into public.classrooms(id,teacher_id,title,class_code) values
    (classroom,owner_id,'Synthetic assignments','ASSG358'), (other_class,owner_id,'Other class','OTHR358');
  insert into public.assignments(id,classroom_id,created_by,title,description,due_at,position,is_draft) values
    (assignment,classroom,owner_id,'Essay','',due,1,false),
    (other_assignment,other_class,owner_id,'Other assignment','',due,1,true);
  insert into public.assignment_submission_requirements(artifact_id,assignment_id,type,label,position,required)
    select gen_random_uuid(), assignment, 'link', 'Evidence', n, false from generate_series(1,1001) n;

  for i in 1..7 loop
    student := gen_random_uuid();
    students := array_append(students, student);
    insert into public.users(id,email,role) values (student,'reader-358-'||i||'@example.invalid','student');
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
  assert public.get_assignment_list_summary_for_owner_v2(students[1],classroom,array[assignment]) is null;
  result := public.get_assignment_list_summary_for_owner_v2(owner_id,classroom,array[assignment]);
  assert result->>'classroom_id' = classroom::text and result->>'teacher_id' = owner_id::text;
  assert result->>'total_students' = '6' and jsonb_array_length(result->'assignments') = 1;
  summary := result#>'{assignments,0}';
  assert summary->>'id' = assignment::text and summary->>'late' = '3' and summary->>'submitted' = '3';
  assert summary->'progress' = '{"submitted":5,"review":2,"resubmitted":1,"ready":0,"returned":2}'::jsonb;
  assert summary->>'requirement_count' = '1001' and jsonb_array_length(summary->'requirements') = 1001;
  assert not exists (select 1 from jsonb_array_elements(summary->'requirements') r
    where r->>'assignment_id' is distinct from assignment::text or r->>'required' is distinct from 'false');
  assert result::text !~ '"(student_id|docs|enrollments|content|feedback)"';

  for rejected in select ids from (values (array[]::uuid[]), (array[assignment,assignment]),
    (array[assignment,null]), (array[assignment,other_assignment]), (array_fill(assignment, array[51]))) bad(ids)
  loop
    begin
      perform public.get_assignment_list_summary_for_owner_v2(owner_id,classroom,rejected);
      raise exception 'Accepted invalid assignment batch';
    exception when sqlstate 'PT503' then assert sqlerrm = 'assignment_list_batch_invalid'; end;
  end loop;
  reset role;
  delete from public.classroom_enrollments where classroom_id = other_class;
  result := public.get_assignment_list_summary_for_owner_v2(owner_id,other_class,array[other_assignment]);
  assert result->>'total_students' = '0' and result#>>'{assignments,0,submitted}' = '0'
    and result#>'{assignments,0,progress}' = '{"submitted":0,"review":0,"resubmitted":0,"ready":0,"returned":0}'::jsonb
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
  result := public.get_assignment_list_summary_for_owner_v2(owner_id,other_class,batch);
  assert jsonb_array_length(result->'assignments') = 50;
  assert (select sum(jsonb_array_length(a->'requirements')) from jsonb_array_elements(result->'assignments') a) = 2500;
  assert octet_length(result::text) > 8388608;
  assert octet_length(replace(replace(result::text, ': ', ':'), ', ', ',')) < 8388608;

  update public.assignment_submission_requirements r
    set instructions = instructions || repeat('x', 500) where r.assignment_id = any(batch);
  begin
    perform public.get_assignment_list_summary_for_owner_v2(owner_id,other_class,batch);
    raise exception 'Accepted oversized requirement collection';
  exception when sqlstate 'PT503' then assert sqlerrm = 'assignment_list_requirement_limit'; end;
  update public.classrooms set teacher_id = students[7] where id = classroom;
  assert public.get_assignment_list_summary_for_owner_v2(owner_id,classroom,array[assignment]) is null;
end;
$proof$;
-- Exercise each version/return boundary independently. Each case has a single
-- enrolled learner; timestamps deliberately include sub-millisecond differences.
do $states$
declare
  owner_id uuid := gen_random_uuid();
  student uuid := gen_random_uuid();
  classroom uuid := gen_random_uuid();
  assignment uuid;
  t timestamptz := '2026-12-01T17:00:00.1231Z';
  c record;
  result jsonb;
  legacy jsonb;
  row jsonb;
begin
  insert into public.users(id,email,role) values
    (owner_id,'owner-states-358@example.invalid','teacher'),
    (student,'student-states-358@example.invalid','student');
  insert into public.classrooms(id,teacher_id,title,class_code) values (classroom,owner_id,'Progress states','STAT358');
  insert into public.classroom_enrollments(classroom_id,student_id) values (classroom,student);
  for c in select * from (values
    -- label, submitted flag, submission offset, explicit return, clear, grade, expected progress
    ('first review',true,0,null,null,null,'{"submitted":1,"review":1,"resubmitted":0,"ready":0,"returned":0}'::jsonb),
    ('first ready',true,0,null,null,0,'{"submitted":1,"review":0,"resubmitted":0,"ready":1,"returned":0}'::jsonb),
    ('stale grade',true,2,null,null,1,'{"submitted":1,"review":1,"resubmitted":0,"ready":0,"returned":0}'::jsonb),
    ('resubmitted',true,2,0,null,1,'{"submitted":1,"review":0,"resubmitted":1,"ready":0,"returned":0}'::jsonb),
    ('regraded resubmission',true,2,0,null,2,'{"submitted":1,"review":0,"resubmitted":0,"ready":1,"returned":0}'::jsonb),
    ('clear resubmission',true,2,null,0,null,'{"submitted":1,"review":0,"resubmitted":1,"ready":0,"returned":0}'::jsonb),
    ('returned',true,0,1,null,0,'{"submitted":1,"review":0,"resubmitted":0,"ready":0,"returned":1}'::jsonb),
    ('cleared only',true,0,null,1,0,'{"submitted":1,"review":0,"resubmitted":0,"ready":0,"returned":0}'::jsonb),
    ('synthetic missing return',false,null,1,null,0,'{"submitted":0,"review":0,"resubmitted":0,"ready":0,"returned":0}'::jsonb),
    ('unsubmitted',false,0,null,null,null,'{"submitted":0,"review":0,"resubmitted":0,"ready":0,"returned":0}'::jsonb),
    ('unsubmitted after return',false,2,0,null,null,'{"submitted":1,"review":0,"resubmitted":0,"ready":0,"returned":1}'::jsonb),
    ('legacy null submission',true,null,null,null,null,'{"submitted":1,"review":1,"resubmitted":0,"ready":0,"returned":0}'::jsonb),
    ('null submission ready',true,null,null,null,0,'{"submitted":1,"review":0,"resubmitted":0,"ready":1,"returned":0}'::jsonb),
    ('grade equal return',true,null,0,null,0.8,'{"submitted":1,"review":1,"resubmitted":0,"ready":0,"returned":0}'::jsonb),
    ('same millisecond return',true,0.8,0,null,2,'{"submitted":1,"review":0,"resubmitted":0,"ready":0,"returned":1}'::jsonb),
    ('same millisecond grade',true,0.8,null,null,0,'{"submitted":1,"review":0,"resubmitted":0,"ready":1,"returned":0}'::jsonb),
    ('latest clear closes return',true,2,0,3,4,'{"submitted":1,"review":0,"resubmitted":0,"ready":0,"returned":1}'::jsonb)
  ) cases(label,is_submitted,submitted_offset,returned_offset,cleared_offset,graded_offset,expected)
  loop
    assignment := gen_random_uuid();
    insert into public.assignments(id,classroom_id,created_by,title,description,position,is_draft,due_at)
      values (assignment,classroom,owner_id,c.label,'',1,false,t);
    insert into public.assignment_docs(assignment_id,student_id,is_submitted,submitted_at,returned_at,teacher_cleared_at,graded_at,score_completion,score_thinking,score_workflow)
      values (assignment,student,c.is_submitted,t + c.submitted_offset * interval '1 ms',
        t + c.returned_offset * interval '1 ms',t + c.cleared_offset * interval '1 ms',t + c.graded_offset * interval '1 ms',0,8,9);
    set local role service_role;
    result := public.get_assignment_list_summary_for_owner_v2(owner_id,classroom,array[assignment]);
    legacy := public.get_assignment_list_summary_for_owner_v1(owner_id,classroom,array[assignment]);
    row := result#>'{assignments,0}';
    assert row->'progress' = c.expected, c.label;
    assert row - 'progress' = legacy#>'{assignments,0}', c.label || ' legacy counters drifted';
    reset role;
  end loop;
  update public.assignment_docs set graded_at = 'infinity' where assignment_id = assignment;
  begin
    perform public.get_assignment_list_summary_for_owner_v2(owner_id,classroom,array[assignment]);
    raise exception 'Accepted nonfinite grade timestamp';
  exception when sqlstate 'PT503' then assert sqlerrm = 'assignment_list_invalid_time'; end;
end;
$states$;
rollback;
