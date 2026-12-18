-- Synthetic rollback-only checks for the student assignment page and document RPCs.
\set ON_ERROR_STOP on
begin;
set local plpgsql.check_asserts = on;
do $proof$
declare
  fn regprocedure;
  owner_id uuid := gen_random_uuid();
  student uuid := gen_random_uuid();
  peer uuid := gen_random_uuid();
  classroom uuid := gen_random_uuid();
  other_class uuid := gen_random_uuid();
  published uuid := gen_random_uuid();
  draft uuid := gen_random_uuid();
  future uuid := gen_random_uuid();
  other_assignment uuid := gen_random_uuid();
  cutoff timestamptz := '2026-12-01T17:00:00.124Z';
  flags jsonb;
  result jsonb;
  doc jsonb;
  ids uuid[];
begin
  foreach fn in array array[
    'public.get_assignment_page_for_member_v1(uuid,uuid,jsonb,timestamptz,uuid)'::regprocedure,
    'public.get_assignment_docs_for_member_v1(uuid,uuid,jsonb,timestamptz,uuid[])'::regprocedure
  ] loop
    assert not has_function_privilege('anon', fn, 'execute');
    assert not has_function_privilege('authenticated', fn, 'execute');
    assert has_function_privilege('service_role', fn, 'execute');
    assert (select not prosecdef and provolatile = 's' from pg_proc where oid = fn);
  end loop;

  insert into public.users(id,email,role) values
    (owner_id,'owner-357@example.invalid','teacher'), (student,'member-357@example.invalid','student'),
    (peer,'peer-357@example.invalid','student');
  insert into public.classrooms(id,teacher_id,title,class_code) values
    (classroom,owner_id,'Synthetic assignments','ASSG357'), (other_class,owner_id,'Other class','OTHR357');
  insert into public.classroom_enrollments(classroom_id,student_id) values
    (classroom,owner_id), (classroom,student), (classroom,peer);
  select feature_visibility into strict flags from public.classrooms where id = classroom;
  insert into public.assignments(id,classroom_id,created_by,title,description,due_at,position,is_draft,released_at) values
    (published,classroom,owner_id,'Visible','',cutoff + interval '1 day',1,false,cutoff - interval '1 microsecond'),
    (draft,classroom,owner_id,'Draft','',cutoff + interval '1 day',2,true,null),
    (future,classroom,owner_id,'Later','',cutoff + interval '1 day',3,false,cutoff),
    (other_assignment,other_class,owner_id,'Other','',cutoff + interval '1 day',1,false,null);
  insert into public.assignment_docs(assignment_id,student_id,feedback) values
    (published,student,'Withheld'), (published,peer,'Other student');

  result := public.get_assignment_page_for_member_v1(student,classroom,flags,cutoff)::jsonb;
  assert jsonb_array_length(result->'assignments') = 1;
  assert result #>> '{assignments,0,id}' = published::text;
  result := public.get_assignment_page_for_member_v1(student,classroom,flags,cutoff,published)::jsonb;
  assert result->'assignments' = '[]'::jsonb;
  result := public.get_assignment_docs_for_member_v1(student,classroom,flags,cutoff,array[published,draft,future,other_assignment])::jsonb;
  assert jsonb_array_length(result->'assignments') = 1;
  assert result #>> '{assignments,0,id}' = published::text;
  assert jsonb_array_length(result #> '{assignments,0,docs}') = 1;
  doc := result #> '{assignments,0,docs,0}';
  assert doc->>'student_id' = student::text;
  assert not (doc ?| array['feedback','score_completion','score_thinking','score_workflow','graded_at','graded_by','authenticity_score']);
  assert public.get_assignment_docs_for_member_v1(student,classroom,flags,cutoff,array[other_assignment]) is null;
  assert public.get_assignment_page_for_member_v1(owner_id,classroom,flags,cutoff) is null;
  assert public.get_assignment_docs_for_member_v1(owner_id,classroom,flags,cutoff,array[published]) is null;
  for ids in select array[]::uuid[] union all select array[published,published] union all
    select array[null]::uuid[] union all select array(select gen_random_uuid() from generate_series(1,51))
  loop
    begin
      perform public.get_assignment_docs_for_member_v1(student,classroom,flags,cutoff,ids);
      raise exception 'Invalid student assignment batch accepted';
    exception when sqlstate 'PT503' then
      assert sqlerrm = 'assignment_list_batch_invalid';
    end;
  end loop;

  update public.classrooms set feature_visibility = jsonb_set(flags,'{classwork}','false') where id = classroom;
  assert public.get_assignment_page_for_member_v1(student,classroom,flags,cutoff) is null;
  assert public.get_assignment_docs_for_member_v1(student,classroom,jsonb_set(flags,'{classwork}','false'),cutoff,array[published]) is null;
  update public.classrooms set feature_visibility = flags where id = classroom;
  delete from public.classroom_enrollments where classroom_id = classroom and student_id = student;
  assert public.get_assignment_page_for_member_v1(student,classroom,flags,cutoff,published) is null;
  assert public.get_assignment_docs_for_member_v1(student,classroom,flags,cutoff,array[published]) is null;
end;
$proof$;
rollback;
