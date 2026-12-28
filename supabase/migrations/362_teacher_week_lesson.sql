-- Week can create a lesson on a blank class day or edit the exact revision
-- that was opened. Keep the live Day writer and its Toronto date guard intact.
create function public.save_week_lesson_for_owner_v1(
  p_actor_id uuid, p_classroom_id uuid, p_date date, p_content_markdown text,
  p_content jsonb, p_client_id uuid, p_sequence bigint,
  p_expected_id uuid default null, p_expected_updated_at timestamptz default null
) returns jsonb
language plpgsql security definer set search_path = ''
as $function$
declare
  v_room public.classrooms%rowtype;
  v_plan public.lesson_plans%rowtype;
  v_result jsonb;
begin
  if p_actor_id is null or p_classroom_id is null or p_date is null
    or (p_expected_id is null) <> (p_expected_updated_at is null)
    or p_sequence is null or p_client_id is null
    or p_content_markdown is null or p_content_markdown !~ '[^[:space:]]' then
    raise exception using errcode = '22023', message = 'Invalid Week lesson';
  end if;

  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(
    'pika-classroom-operation:' || p_classroom_id::text, 0
  ));
  perform public.guard_classroom_purge_lifecycle(p_classroom_id);
  select * into v_room from public.classrooms
    where id = p_classroom_id for update nowait;
  if not found or v_room.teacher_id is distinct from p_actor_id or v_room.archived_at is not null
    or v_room.feature_visibility->'calendar' = 'false'::jsonb
    or not exists (select 1 from public.users where id = p_actor_id and role = 'teacher') then
    raise exception using errcode = '42501', message = 'Forbidden';
  end if;
  if p_date < v_room.start_date or p_date > v_room.end_date then
    raise exception using errcode = 'PT409', message = 'Outside classroom term';
  end if;
  perform 1 from public.class_days
    where classroom_id = p_classroom_id and date = p_date and is_class_day
    for share nowait;
  if not found then
    raise exception using errcode = 'PT409', message = 'Class day changed';
  end if;

  perform 1 from public.lesson_plan_mutation_heads
    where classroom_id = p_classroom_id and date = p_date and client_id = p_client_id
    for update nowait;
  select * into v_plan from public.lesson_plans
    where classroom_id = p_classroom_id and date = p_date for update nowait;
  if found then
    if v_plan.id is distinct from p_expected_id
      or v_plan.updated_at is distinct from p_expected_updated_at
      or v_plan.blueprint_archived_at is not null then
      raise exception using errcode = 'PT409', message = 'Week lesson changed';
    end if;
  elsif p_expected_id is not null then
    raise exception using errcode = 'PT409', message = 'Week lesson deleted';
  else
    -- Reserve this specific empty slot before the ordered writer can upsert.
    -- A competing insert or a stale sequence rolls back the entire operation.
    insert into public.lesson_plans (classroom_id, date, content_markdown, content)
      values (p_classroom_id, p_date, p_content_markdown, p_content)
      on conflict (classroom_id, date) do nothing returning * into v_plan;
    if not found then
      raise exception using errcode = 'PT409', message = 'Week lesson added';
    end if;
  end if;

  v_result := public.save_lesson_plan_for_owner_v1(
    p_actor_id, p_classroom_id, p_date, p_content_markdown, p_content,
    false, p_client_id, p_sequence
  );
  if (v_result->'lesson_plan'->>'id') is distinct from v_plan.id::text
    or (p_expected_id is null and v_result->>'applied' is distinct from 'true') then
    raise exception using errcode = 'PT409', message = 'Week lesson changed';
  end if;
  return v_result;
exception when sqlstate '40001' or sqlstate '40P01' or sqlstate '55P03' or sqlstate '55000' then
  raise exception using errcode = 'PT409', message = 'Week lesson busy';
end;
$function$;

revoke all on function public.save_week_lesson_for_owner_v1(
  uuid, uuid, date, text, jsonb, uuid, bigint, uuid, timestamptz
) from public, anon, authenticated;
grant execute on function public.save_week_lesson_for_owner_v1(
  uuid, uuid, date, text, jsonb, uuid, bigint, uuid, timestamptz
) to service_role;
