-- Synthetic disposable replay only. Leave no classes, plans or mutation heads.
\set ON_ERROR_STOP on
begin;
set local lock_timeout = '1s';
set local statement_timeout = '10s';
set local timezone = 'America/Toronto';
insert into public.users (id, email, role) values
  ('a3640000-0000-4000-8000-000000000001', 'revision-p3@example.test', 'teacher');
insert into public.course_blueprints(id,teacher_id,title) values
 ('a3640000-0000-4000-8000-000000000020','a3640000-0000-4000-8000-000000000001','Lineage proof');
insert into public.course_blueprint_versions(id,course_blueprint_id,version_number,source_draft_revision,snapshot_json,snapshot_sha256,created_by)
 select 'a3640000-0000-4000-8000-000000000021',id,1,content_revision,'{}',repeat('a',64),teacher_id
 from public.course_blueprints where id='a3640000-0000-4000-8000-000000000020';
insert into public.classrooms (id, title, teacher_id, class_code, start_date, end_date)
values ('a3640000-0000-4000-8000-000000000003', 'Week section',
        'a3640000-0000-4000-8000-000000000001', 'XP364A', (current_date + 7)-1, (current_date + 7)+1);
insert into public.class_days (classroom_id, date, is_class_day)
values ('a3640000-0000-4000-8000-000000000003', (current_date + 7), true);
insert into public.lesson_plans (classroom_id, date, content, content_markdown, updated_at, source_artifact_id, source_blueprint_version_id)
values ('a3640000-0000-4000-8000-000000000003', (current_date + 7), '{"type":"doc","content":[]}', 'Original', now()-interval '1 hour',
        'a3640000-0000-4000-8000-000000000022', 'a3640000-0000-4000-8000-000000000021');

do $proof$
declare
  owner_id uuid := 'a3640000-0000-4000-8000-000000000001';
  room uuid := 'a3640000-0000-4000-8000-000000000003';
  client uuid := gen_random_uuid();
  plan public.lesson_plans%rowtype;
  answer jsonb;
begin
  if has_function_privilege('anon','public.advance_lesson_plan_revision_364()','execute')
    or has_function_privilege('authenticated','public.advance_lesson_plan_revision_364()','execute')
    or has_function_privilege('service_role','public.advance_lesson_plan_revision_364()','execute')
  then raise exception 'Revision trigger must not be a callable RPC'; end if;

  select * into strict plan from public.lesson_plans where classroom_id=room;
  update public.lesson_plans set content_markdown=content_markdown where id=plan.id;
  if (select updated_at from public.lesson_plans where id=plan.id) <> plan.updated_at then
    raise exception 'No-op changed the revision';
  end if;

  -- Same assignment list used by Blueprint reapplication, including unchanged
  -- identity and date. That writer does not explicitly supply updated_at.
  update public.lesson_plans set
    source_artifact_id=plan.source_artifact_id, source_blueprint_version_id=plan.source_blueprint_version_id,
    blueprint_archived_at=null, date=plan.date, content_markdown='Restored', content=plan.content
  where id=plan.id;
  if (select updated_at from public.lesson_plans where id=plan.id) <= plan.updated_at then
    raise exception 'Content rewrite left a stale revision';
  end if;
  begin
    perform public.save_week_lesson_for_owner_v1(owner_id,room,plan.date,'Stale',plan.content,client,1,plan.id,plan.updated_at);
    raise exception 'Shared edit overwrote Blueprint changes';
  exception when sqlstate 'PT409' then null; end;

  select * into strict plan from public.lesson_plans where classroom_id=room;
  if plan.content_markdown <> 'Restored' then raise exception 'Lost rewrite'; end if;
  answer := public.save_week_lesson_for_owner_v1(owner_id,room,plan.date,'Reviewed',plan.content,client,2,plan.id,plan.updated_at);
  if answer->>'applied' is distinct from 'true' then raise exception 'New revision failed'; end if;
  select * into strict plan from public.lesson_plans where classroom_id=room;
  update public.lesson_plans set blueprint_archived_at=now() where id=plan.id;
  update public.lesson_plans set blueprint_archived_at=null where id=plan.id;
  begin
    perform public.save_week_lesson_for_owner_v1(owner_id,room,plan.date,'Stale undo',plan.content,client,3,plan.id,plan.updated_at);
    raise exception 'Undo overwrote a new revision';
  exception when sqlstate 'PT409' then null; end;
end;
$proof$;
rollback;
