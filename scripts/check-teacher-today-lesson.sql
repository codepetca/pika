-- Synthetic disposable replay only. Leave no classes, plans or mutation heads.
\set ON_ERROR_STOP on
begin;
set local lock_timeout = '1s';
set local statement_timeout = '10s';
set local timezone = 'America/Toronto';
insert into public.users (id, email, role) values
  ('a3610000-0000-4000-8000-000000000001', 'live-p3@example.test', 'teacher'),
  ('a3610000-0000-4000-8000-000000000002', 'live-p5@example.test', 'teacher');
insert into public.classrooms (id, title, teacher_id, class_code, start_date, end_date)
values ('a3610000-0000-4000-8000-000000000003', 'Live section',
        'a3610000-0000-4000-8000-000000000001', 'XP361A', current_date-1, current_date+1);
insert into public.class_days (classroom_id, date, is_class_day)
values ('a3610000-0000-4000-8000-000000000003', current_date, true);
insert into public.lesson_plans (classroom_id, date, content, content_markdown, updated_at)
values ('a3610000-0000-4000-8000-000000000003', current_date, '{"type":"doc","content":[]}', 'Original', now()-interval '1 hour');

do $proof$
declare
  fn regprocedure := 'public.save_today_lesson_for_owner_v1(uuid,uuid,date,text,jsonb,uuid,bigint,uuid,timestamptz)';
  owner_id uuid := 'a3610000-0000-4000-8000-000000000001';
  other_id uuid := 'a3610000-0000-4000-8000-000000000002';
  room uuid := 'a3610000-0000-4000-8000-000000000003';
  client uuid := gen_random_uuid();
  plan public.lesson_plans%rowtype;
  answer jsonb;
begin
  if has_function_privilege('anon',fn,'execute') or has_function_privilege('authenticated',fn,'execute')
    or not has_function_privilege('service_role',fn,'execute') then raise exception 'Unexpected grants'; end if;
  select * into strict plan from public.lesson_plans where classroom_id=room;
  begin
    perform public.save_today_lesson_for_owner_v1(other_id,room,current_date,'Wrong owner',plan.content,client,1,plan.id,plan.updated_at);
    raise exception 'Owner mismatch accepted';
  exception when insufficient_privilege then null; end;
  answer := public.save_today_lesson_for_owner_v1(owner_id,room,current_date,'New plan',plan.content,client,1,plan.id,plan.updated_at);
  if answer->>'applied' is distinct from 'true' or answer->'lesson_plan'->>'content_markdown' is distinct from 'New plan' then
    raise exception 'Expected ordered update';
  end if;
  begin
    perform public.save_today_lesson_for_owner_v1(owner_id,room,current_date,'Stale',plan.content,client,2,plan.id,plan.updated_at);
    raise exception 'Lost concurrent edit';
  exception when sqlstate 'PT409' then null; end;
  select * into strict plan from public.lesson_plans where classroom_id=room;
  if plan.content_markdown <> 'New plan' then raise exception 'Wrong saved content'; end if;
  answer := public.save_today_lesson_for_owner_v1(owner_id,room,current_date,'Out of order',plan.content,client,1,plan.id,plan.updated_at);
  if answer->>'applied' is distinct from 'false' then raise exception 'Replayed mutation'; end if;
  delete from public.lesson_plans where classroom_id=room;
  begin
    perform public.save_today_lesson_for_owner_v1(owner_id,room,current_date,'Deleted',plan.content,client,2,plan.id,plan.updated_at);
    raise exception 'Recreated deleted plan';
  exception when sqlstate 'PT409' then null; end;
  if exists(select 1 from public.lesson_plans where classroom_id=room) then raise exception 'Unexpected plan'; end if;
end;
$proof$;
rollback;
