-- Bounded statistics only. Response text and participant IDs stay in PostgreSQL.
begin;

create function public.get_test_list_summary_for_owner_v1(
  p_actor_id uuid, p_classroom_id uuid, p_test_ids uuid[]
) returns jsonb
language plpgsql stable security invoker
set search_path = ''
set lock_timeout = '1s'
set statement_timeout = '8s'
as $function$
declare
  -- ECMAScript String.trim(), as in hasMeaningfulTestResponse and migration 331.
  v_trim constant text := U&'\0009\000A\000B\000C\000D\0020\00A0\1680\2000\2001\2002\2003\2004\2005\2006\2007\2008\2009\200A\2028\2029\202F\205F\3000\FEFF';
  v_students integer;
  v_roster_hash text;
  v_parent record;
  v_stats record;
  v_rows jsonb[] := array[]::jsonb[];
  v_children integer := 0;
begin
  -- STABLE binds all reads to the same snapshot, including the current owner
  -- and current roster. Archived classrooms remain readable to their owner.
  if not exists (select 1 from public.classrooms where id = p_classroom_id and teacher_id = p_actor_id) then
    return null;
  end if;
  if p_test_ids is null or cardinality(p_test_ids) not between 1 and 50
    or array_ndims(p_test_ids) <> 1
    or (select count(distinct id) from unnest(p_test_ids) as requested(id)) <> cardinality(p_test_ids)
    or (select count(*) from public.tests where classroom_id = p_classroom_id and id = any(p_test_ids)) <> cardinality(p_test_ids)
  then
    raise exception using errcode = 'PT503', message = 'test_list_batch_invalid';
  end if;

  select count(*), encode(sha256(convert_to(coalesce(string_agg(student_id::text, ',' order by student_id), ''), 'UTF8')), 'hex')
    into v_students, v_roster_hash
  from (
    select student_id from public.classroom_enrollments
    where classroom_id = p_classroom_id and student_id <> p_actor_id
    limit 10001
  ) roster;
  if v_students > 10000 then
    raise exception using errcode = 'PT503', message = 'test_list_roster_limit';
  end if;

  for v_parent in
    select id, status, updated_at from public.tests
    where classroom_id = p_classroom_id and id = any(p_test_ids) order by id
  loop
    -- Unique (test_id, student_id) keys bound attempts and overrides to the
    -- roster size. Limit the two many-row collections before aggregating.
    with questions as (
      select id from public.test_questions where test_id = v_parent.id limit 10001
    ), overrides as (
      select a.id, a.state from public.test_student_availability a
      join public.classroom_enrollments e on e.student_id = a.student_id
      where a.test_id = v_parent.id and e.classroom_id = p_classroom_id and e.student_id <> p_actor_id
    ), attempts as (
      select a.id, a.student_id, a.is_submitted from public.test_attempts a
      join public.classroom_enrollments e on e.student_id = a.student_id
      where a.test_id = v_parent.id and e.classroom_id = p_classroom_id and e.student_id <> p_actor_id
    ), answers as (
      select r.id, r.student_id, case when r.selected_option is not null then r.selected_option >= 0
        else length(btrim(r.response_text, v_trim)) > 0 end as meaningful
      from public.test_responses r
      join public.classroom_enrollments e on e.student_id = r.student_id
      where r.test_id = v_parent.id and e.classroom_id = p_classroom_id and e.student_id <> p_actor_id
      limit 10001
    ), responded as (
      select student_id from attempts where is_submitted
      union
      select student_id from answers where meaningful
    )
    select (select count(*) from questions) as questions_count,
      -- Preserve the paged decoder's UUID check without returning child IDs.
      exists (
        select 1 from (
          select id from questions union all select id from attempts
          union all select id from answers union all select id from overrides
        ) children
        where id not in ('00000000-0000-0000-0000-000000000000', 'ffffffff-ffff-ffff-ffff-ffffffffffff')
          and id::text !~ '^.{14}[1-8].{4}[89ab]'
      ) as invalid_id,
      (select count(*) from attempts) as attempt_count,
      (select count(*) from answers) as response_count,
      (select count(*) from responded) as responded,
      (select count(*) from attempts where is_submitted) as submitted,
      count(*) as availability_count,
      case v_parent.status
        when 'draft' then 0
        when 'active' then v_students - count(*) filter (where a.state = 'closed')
        else count(*) filter (where a.state = 'open')
      end as open_access
    into v_stats
    from overrides a;

    if v_stats.invalid_id then
      raise exception using errcode = 'PT503', message = 'test_list_child_invalid';
    end if;

    v_children := v_children + v_stats.questions_count + v_stats.attempt_count + v_stats.response_count + v_stats.availability_count;
    if v_stats.questions_count > 10000 or v_stats.response_count > 10000 or v_children > 100000 then
      raise exception using errcode = 'PT503', message = 'test_list_child_limit';
    end if;
    v_rows := array_append(v_rows, to_jsonb(v_parent) || (to_jsonb(v_stats) - 'invalid_id'));
  end loop;
  return jsonb_build_object('classroom_id', p_classroom_id, 'teacher_id', p_actor_id,
    'total_students', v_students, 'roster_hash', v_roster_hash, 'tests', v_rows);
end;
$function$;

revoke all on function public.get_test_list_summary_for_owner_v1(uuid, uuid, uuid[]) from public, anon, authenticated, service_role;
grant execute on function public.get_test_list_summary_for_owner_v1(uuid, uuid, uuid[]) to service_role;

commit;
