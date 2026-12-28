-- Today only edits the lesson the teacher opened. Compare the exact database
-- revision while holding the same locks as Calendar's ordered owner writer.
create function public.save_today_lesson_for_owner_v1(
  p_actor_id uuid, p_classroom_id uuid, p_date date, p_content_markdown text,
  p_content jsonb, p_client_id uuid, p_sequence bigint,
  p_expected_id uuid, p_expected_updated_at timestamptz
) returns jsonb
language plpgsql security definer set search_path = ''
as $function$
declare
  v_room public.classrooms%rowtype;
  v_plan public.lesson_plans%rowtype;
  v_result jsonb;
begin
  if p_actor_id is null or p_classroom_id is null or p_date is null
    or p_expected_id is null or p_expected_updated_at is null
    or p_sequence is null or p_client_id is null
    or p_content_markdown is null or p_content_markdown !~ '[^[:space:]]' then
    raise exception using errcode = '22023', message = 'Invalid Today lesson';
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
  if not found or v_plan.id is distinct from p_expected_id
    or v_plan.updated_at is distinct from p_expected_updated_at
    or v_plan.blueprint_archived_at is not null
    or p_date <> (pg_catalog.clock_timestamp() at time zone 'America/Toronto')::date then
    raise exception using errcode = 'PT409', message = 'Today lesson changed';
  end if;

  v_result := public.save_lesson_plan_for_owner_v1(
    p_actor_id, p_classroom_id, p_date, p_content_markdown, p_content,
    false, p_client_id, p_sequence
  );
  if (v_result->'lesson_plan'->>'id') is distinct from p_expected_id::text then
    raise exception using errcode = 'PT409', message = 'Today lesson changed';
  end if;
  return v_result;
exception when sqlstate '40001' or sqlstate '40P01' or sqlstate '55P03' or sqlstate '55000' then
  raise exception using errcode = 'PT409', message = 'Today lesson busy';
end;
$function$;

revoke all on function public.save_today_lesson_for_owner_v1(
  uuid, uuid, date, text, jsonb, uuid, bigint, uuid, timestamptz
) from public, anon, authenticated;
grant execute on function public.save_today_lesson_for_owner_v1(
  uuid, uuid, date, text, jsonb, uuid, bigint, uuid, timestamptz
) to service_role;
