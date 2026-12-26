-- Rollback-only migration359 contract probe. Execute only against an explicitly
-- approved disposable binding; never the shared local or production database.
\set ON_ERROR_STOP on
begin;
set local lock_timeout='1s';
set local statement_timeout='15s';
insert into public.users(id,email,role) values
 ('a3590000-0000-4000-8000-000000000001','calendar-date-owner@example.test','teacher'),
 ('a3590000-0000-4000-8000-000000000002','calendar-date-outsider@example.test','teacher'),
 ('a3590000-0000-4000-8000-000000000003','calendar-date-student@example.test','student');
insert into public.classrooms(id,teacher_id,title,class_code) values
 ('a3590000-0000-4000-8000-000000000010','a3590000-0000-4000-8000-000000000001','Calendar date rollback fixture','D359T1');
insert into public.classroom_enrollments(classroom_id,student_id) values
 ('a3590000-0000-4000-8000-000000000010','a3590000-0000-4000-8000-000000000003');
do $check$
declare
  actor uuid := 'a3590000-0000-4000-8000-000000000001';
  stranger uuid := 'a3590000-0000-4000-8000-000000000002';
  learner uuid := 'a3590000-0000-4000-8000-000000000003';
  room uuid := 'a3590000-0000-4000-8000-000000000010';
  lab uuid;
  exam uuid;
  original text := '2026-11-01T06:30:00.000Z';
  later text := '2026-11-02T06:30:00.000Z';
  first_day text := ((now() at time zone 'America/Toronto')::date + 2)::text;
  next_day text := ((now() at time zone 'America/Toronto')::date + 3)::text;
  result jsonb;
begin
  if has_function_privilege('authenticated','public.move_calendar_item_for_owner_v1(uuid,uuid,uuid,text,text,text,text,integer)','execute')
    or has_function_privilege('anon','public.move_calendar_item_for_owner_v1(uuid,uuid,uuid,text,text,text,text,integer)','execute')
    or not has_function_privilege('service_role','public.move_calendar_item_for_owner_v1(uuid,uuid,uuid,text,text,text,text,integer)','execute')
    then raise exception 'unexpected move grants'; end if;
  insert into public.assignments(classroom_id,title,due_at,created_by,is_draft,released_at)
    values(room,'Calendar lab',original::timestamptz,actor,false,'2026-09-01') returning id into lab;
  begin
    perform public.move_calendar_item_for_owner_v1(stranger,room,lab,'assignment',original,'published',later,-1);
    raise exception 'foreign owner accepted';
  exception when insufficient_privilege then null; end;
  perform public.move_calendar_item_for_owner_v1(actor,room,lab,'assignment',original,'published',later,-1);
  begin
    perform public.move_calendar_item_for_owner_v1(actor,room,lab,'assignment',original,'published',later,-1);
    raise exception 'stale move accepted';
  exception when sqlstate 'PT409' then null; end;
  result := public.move_calendar_item_for_owner_v1(actor,room,lab,'assignment',later,'published',original,-1);
  if result <> '{"applied":false,"affected":0}'::jsonb then raise exception 'missing confirmation'; end if;
  insert into public.assignment_docs(assignment_id,student_id,is_submitted,submitted_at)
    values(lab,learner,true,'2026-11-01T08:00:00Z');
  result := public.move_calendar_item_for_owner_v1(actor,room,lab,'assignment',later,'published',original,0);
  if result <> '{"applied":false,"affected":1}'::jsonb or (select due_at from public.assignments where id = lab) <> later::timestamptz
    then raise exception 'changed impact was ignored'; end if;
  perform public.move_calendar_item_for_owner_v1(actor,room,lab,'assignment',later,'published',original,1);
  if (select due_at from public.assignments where id = lab) <> original::timestamptz then raise exception 'wrong DST instant'; end if;
  insert into public.tests(classroom_id,title,test_date,status,created_by)
    values(room,'Calendar test',first_day::date,'closed',actor) returning id into exam;
  perform public.move_calendar_item_for_owner_v1(actor,room,exam,'test',first_day,'closed',next_day,-1);
  if not exists(select 1 from public.tests where id = exam and status = 'closed' and test_date = next_day::date)
    then raise exception 'test move failed'; end if;
  insert into public.test_student_availability(test_id,student_id,state) values(exam,learner,'open');
  begin
    perform public.move_calendar_item_for_owner_v1(actor,room,exam,'test',next_day,'closed',first_day,-1);
    raise exception 'student access ignored';
  exception when sqlstate 'PT409' then
    if sqlerrm <> 'test_in_use' then raise; end if;
  end;
end;
$check$;
rollback;
