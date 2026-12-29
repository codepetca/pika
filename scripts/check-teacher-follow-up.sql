-- Roll back synthetic fixtures. Only for an owned disposable database.
\set ON_ERROR_STOP on
begin;
set local lock_timeout = '1s';
set local statement_timeout = '10s';
do $acl$
declare
  rel regclass;
  client text;
begin
  -- A join table with both references in its primary key makes the default
  -- classroom_enrollments -> users embed ambiguous to PostgREST.
  if exists (select 1 from pg_constraint pk
    where pk.conrelid='public.teacher_follow_up_contacts'::regclass and pk.contype='p'
      and (select count(*) from pg_constraint fk
           where fk.conrelid=pk.conrelid and fk.contype='f' and fk.conkey <@ pk.conkey)>=2)
  then raise exception 'ambiguous roster embed'; end if;
  foreach client in array array['anon','authenticated'] loop
    foreach rel in array array['public.teacher_follow_up_drafts'::regclass,
      'public.teacher_follow_up_contacts'::regclass,'public.teacher_follow_up_test_access'::regclass] loop
      if not (select relrowsecurity from pg_class where oid=rel)
        or has_table_privilege(client,rel,'SELECT, INSERT, UPDATE, DELETE, TRUNCATE, REFERENCES, TRIGGER')
      then raise exception 'Follow up table access'; end if;
    end loop;
    if has_function_privilege(client,'public.teacher_follow_up_facts_v1(uuid,uuid[])','execute')
       or has_function_privilege(client,'public.teacher_follow_up_mark_v1(uuid,uuid,uuid,uuid)','execute')
    then raise exception 'Follow up function access'; end if;
  end loop;
end;
$acl$;
do $cases$
declare
  actor uuid:=gen_random_uuid();
  other_teacher uuid:=gen_random_uuid();
  learner uuid:=gen_random_uuid();
  peer uuid:=gen_random_uuid();
  room uuid:=gen_random_uuid();
  exam uuid:=gen_random_uuid();
  task uuid:=gen_random_uuid();
  target uuid:=gen_random_uuid();
  batch uuid:=gen_random_uuid();
  late_student uuid:=gen_random_uuid();
  draft uuid:=gen_random_uuid();
  rev uuid:=gen_random_uuid();
  facts jsonb;
begin
  insert into public.users(id,email,role) values (actor,'f363teacher@example.test','teacher'),
    (other_teacher,'f363other@example.test','teacher'),(learner,'f363learner@example.test','student'),
    (peer,'f363peer@example.test','student');
  insert into public.classrooms(id,teacher_id,title,class_code) values(room,actor,'Example','FU363A');
  insert into public.classroom_enrollments(id,classroom_id,student_id,created_at)
    values(target,room,learner,now()-interval '3 days'),(gen_random_uuid(),room,peer,now());
  insert into public.assignments(id,classroom_id,title,created_by,due_at,is_draft)
    values(task,room,'Overdue',actor,now()-interval '1 day',false),
    (gen_random_uuid(),room,'Due now',actor,now(),false),
    (gen_random_uuid(),room,'Draft',actor,now()-interval '1 day',true);
  insert into public.tests(id,classroom_id,title,created_by,status) values(exam,room,'Example',actor,'draft');
  update public.tests set status='active' where id=exam;
  update public.tests set status='closed' where id=exam;
  set local role service_role;
  begin
    perform public.teacher_follow_up_facts_v1(other_teacher,array[room]);
    raise exception 'foreign room';
  exception when sqlstate 'PT403' then null; end;
  facts:=public.teacher_follow_up_facts_v1(actor,array[room]);
  if jsonb_array_length(facts)<>2 or jsonb_array_length(jsonb_path_query_array(facts,'$[*].missing[*]'))<>1
    or jsonb_path_exists(facts,'$[*].missed[*]') then raise exception 'assignment deadline, enrollment or premature test'; end if;
  insert into public.test_student_availability(test_id,student_id,state,updated_by) values(exam,learner,'open',actor);
  if jsonb_path_exists(public.teacher_follow_up_facts_v1(actor,array[room]),'$[*].missed[*]')
    then raise exception 'open make-up'; end if;
  update public.test_student_availability set state='closed' where test_id=exam;
  facts:=public.teacher_follow_up_facts_v1(actor,array[room]);
  if jsonb_array_length(jsonb_path_query_array(facts,'$[*].missed[*]'))<>1 then raise exception 'individual access'; end if;
  update public.tests set status='active' where id=exam;
  update public.tests set status='closed' where id=exam;
  if jsonb_array_length(jsonb_path_query_array(public.teacher_follow_up_facts_v1(actor,array[room]),'$[*].missed[*]'))<>2
    then raise exception 'whole-class access'; end if;
  reset role;
  update public.tests set status='active' where id=exam;
  insert into public.users(id,email,role) values(late_student,'f363late@example.test','student');
  insert into public.classroom_enrollments(classroom_id,student_id) values(room,late_student);
  update public.tests set status='closed' where id=exam;
  set local role service_role;
  if not exists(select 1 from jsonb_array_elements(public.teacher_follow_up_facts_v1(actor,array[room]))
      where value->>'student_id'=late_student::text and jsonb_array_length(value->'missed')=1)
    then raise exception 'late enrollment access'; end if;
  insert into public.test_attempts(test_id,student_id) values(exam,learner);
  insert into public.assignment_docs(assignment_id,student_id,returned_at) values(task,learner,now());
  begin
    insert into public.teacher_follow_up_contacts(teacher_id,enrollment_id,batch_id,audience)
      values(other_teacher,target,batch,'student');
    raise exception 'foreign target';
  exception when sqlstate 'PT409' then null; end;
  insert into public.teacher_follow_up_drafts(id,teacher_id,enrollment_ids,revision,payload)
    values(draft,actor,array[target],rev,'{"selection":{"audience":"student"}}');
  if public.teacher_follow_up_mark_v1(actor,draft,gen_random_uuid(),batch)
    or public.teacher_follow_up_mark_v1(other_teacher,draft,rev,batch)
    then raise exception 'incorrect version or teacher'; end if;
  if not public.teacher_follow_up_mark_v1(actor,draft,rev,batch)
    then raise exception 'contact not recorded'; end if;
  if not public.teacher_follow_up_mark_v1(actor,draft,rev,batch)
    then raise exception 'lost response retry'; end if;
  if exists(select 1 from public.teacher_follow_up_drafts where id=draft)
    or (select count(*) from public.teacher_follow_up_contacts where batch_id=batch)<>1
    then raise exception 'contact consumption'; end if;
  insert into public.teacher_follow_up_drafts(teacher_id,enrollment_ids,revision,payload)
    values(actor,array[target],gen_random_uuid(),'{}');
  select value into facts from jsonb_array_elements(public.teacher_follow_up_facts_v1(actor,array[room]))
    where value->>'enrollment_id'=target::text;
  if facts is null or facts->'missing'<>'[]'::jsonb or facts->'missed'<>'[]'::jsonb
    or facts#>>'{last_contact,audience}' is distinct from 'student' then raise exception 'resolved work or contact event'; end if;
  reset role;
  delete from public.classroom_enrollments where id=target;
  if exists(select 1 from public.teacher_follow_up_drafts where teacher_id=actor)
    or exists(select 1 from public.teacher_follow_up_contacts where teacher_id=actor)
    or exists(select 1 from public.teacher_follow_up_test_access where enrollment_id=target)
    then raise exception 'membership cleanup'; end if;
end;
$cases$;
rollback;
