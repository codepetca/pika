-- Read only a current nonowner member's own state, once per published Test batch.
begin;

create function public.get_test_list_summary_for_member_v1(
  p_actor_id uuid, p_classroom_id uuid, p_teacher_id uuid, p_feature_visibility jsonb, p_tests jsonb
) returns jsonb
language plpgsql stable security invoker
set search_path = ''
set lock_timeout = '1s'
set statement_timeout = '8s'
as $function$
declare
  v_class record;
  v_ids uuid[];
  v_test record;
  v_rows jsonb[] := array[]::jsonb[];
  v_count integer := 0;
  -- ECMAScript String.trim, identical to the predicate in migration 331.
  v_whitespace constant text := U&'\0009\000A\000B\000C\000D\0020\00A0\1680\2000\2001\2002\2003\2004\2005\2006\2007\2008\2009\200A\2028\2029\202F\205F\3000\FEFF';
begin
  -- All checks and dependent reads share this statement's snapshot. Require
  -- the same teacher and complete feature JSON seen during list discovery.
  select c.id, c.teacher_id, c.feature_visibility, e.student_id into v_class
  from public.classrooms c
  join public.classroom_enrollments e on e.classroom_id = c.id and e.student_id = p_actor_id
  where c.id = p_classroom_id and c.teacher_id = p_teacher_id and c.teacher_id <> p_actor_id
    and c.archived_at is null and c.feature_visibility = coalesce(p_feature_visibility, 'null'::jsonb)
    and (c.feature_visibility -> 'tests') is distinct from 'false'::jsonb;
  if not found then return null; end if;

  if jsonb_typeof(p_tests) is distinct from 'array' or octet_length(p_tests::text) > 16384 then
    raise exception using errcode = 'PT503', message = 'test_list_batch_invalid';
  end if;
  if jsonb_array_length(p_tests) not between 1 and 50 then
    raise exception using errcode = 'PT503', message = 'test_list_batch_invalid';
  end if;
  select array_agg(distinct t.id) into v_ids
  from jsonb_to_recordset(p_tests) as expected(id uuid, status text, updated_at timestamptz)
  join public.tests t on t.id = expected.id and t.status = expected.status and t.updated_at = expected.updated_at
  where t.classroom_id = p_classroom_id and t.status in ('active','closed');
  if cardinality(v_ids) is distinct from jsonb_array_length(p_tests) then
    raise exception using errcode = 'PT503', message = 'test_list_batch_invalid';
  end if;

  -- Attempt and availability each have a unique (test_id, student_id) key.
  -- Hash each projected response separately, then hash the ordered fixed-width
  -- hashes. This detects edits as well as absence/replacement without exporting
  -- answers or concatenating unbounded text across questions.
  for v_test in
    select t.id, t.classroom_id, t.status, t.updated_at,
      case when a.id is not null then jsonb_build_object(
        'id', a.id, 'test_id', a.test_id, 'student_id', a.student_id, 'is_submitted', a.is_submitted,
        'returned_at', a.returned_at, 'closed_for_grading_at', a.closed_for_grading_at) end as attempt,
      case when av.id is not null then jsonb_build_object(
        'id', av.id, 'test_id', av.test_id, 'student_id', av.student_id, 'state', av.state) end as availability,
      summary.response_count, summary.has_response, summary.response_digest, summary.invalid_id
    from public.tests t
    left join public.test_attempts a on a.test_id = t.id and a.student_id = p_actor_id
    left join public.test_student_availability av on av.test_id = t.id and av.student_id = p_actor_id
    cross join lateral (
      select count(*) as response_count,
        -- Preserve the list decoder's UUID constraint on unexported identities.
        bool_or(r.id not in ('00000000-0000-0000-0000-000000000000', 'ffffffff-ffff-ffff-ffff-ffffffffffff')
          and r.id::text !~ '^.{14}[1-8].{4}[89ab]') as invalid_id,
        coalesce(bool_or(r.selected_option >= 0 or length(btrim(r.response_text, v_whitespace)) > 0), false) as has_response,
        encode(sha256(string_agg(sha256(convert_to(
          jsonb_build_array(r.id, r.selected_option, r.response_text)::text, 'UTF8'
        )), ''::bytea order by r.id)), 'hex') as response_digest
      from (
        select id, selected_option, response_text from public.test_responses
        where test_id = t.id and student_id = p_actor_id limit 10001
      ) r
    ) summary
    where t.id = any(v_ids) and t.classroom_id = p_classroom_id
    order by t.id
  loop
    if v_test.invalid_id then
      raise exception using errcode = 'PT503', message = 'test_list_response_invalid';
    end if;
    v_count := v_count + v_test.response_count + (v_test.attempt is not null)::int + (v_test.availability is not null)::int;
    if v_test.response_count > 10000 or v_count > 100000 then
      raise exception using errcode = 'PT503', message = 'test_list_collection_limit';
    end if;
    v_rows := array_append(v_rows, to_jsonb(v_test) - 'invalid_id');
  end loop;
  return jsonb_build_object('classroom_id', v_class.id, 'teacher_id', v_class.teacher_id,
    'student_id', v_class.student_id, 'feature_visibility', v_class.feature_visibility, 'tests', v_rows);
end;
$function$;

revoke all on function public.get_test_list_summary_for_member_v1(uuid, uuid, uuid, jsonb, jsonb) from public, anon, authenticated, service_role;
grant execute on function public.get_test_list_summary_for_member_v1(uuid, uuid, uuid, jsonb, jsonb) to service_role;

commit;
