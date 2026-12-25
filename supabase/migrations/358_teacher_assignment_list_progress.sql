-- One read-only snapshot per owner batch. Never return roster or document rows.
begin;

create function public.get_assignment_list_summary_for_owner_v2(
  p_actor_id uuid, p_classroom_id uuid, p_assignment_ids uuid[]
) returns jsonb
language plpgsql stable security invoker
set search_path = ''
set lock_timeout = '1s'
set statement_timeout = '8s'
as $function$
declare
  v_students integer;
  v_parent record;
  v_requirement jsonb;
  v_requirements jsonb[];
  -- jsonb::text adds up to two separator spaces per JSON node. Allow
  -- 1 MiB for the app's 500,000-node budget while the reader continues to
  -- enforce the 8 MiB compact envelope and final response limits.
  v_sql_byte_limit constant integer := 8388608 + 1048576;
  v_bytes bigint := 0;
  v_rows jsonb[] := array[]::jsonb[];
  v_result jsonb;
begin
  -- STABLE keeps this authorization and every dependent read on the calling
  -- statement's snapshot. Archived classrooms remain readable by their owner.
  if not exists (select 1 from public.classrooms where id = p_classroom_id and teacher_id = p_actor_id) then
    return null;
  end if;
  if p_assignment_ids is null or cardinality(p_assignment_ids) not between 1 and 50
    or array_ndims(p_assignment_ids) <> 1
    or (select count(distinct id) from unnest(p_assignment_ids) as requested(id)) <> cardinality(p_assignment_ids)
    or (select count(*) from public.assignments where classroom_id = p_classroom_id and id = any(p_assignment_ids)) <> cardinality(p_assignment_ids)
  then
    raise exception using errcode = 'PT503', message = 'assignment_list_batch_invalid';
  end if;

  select count(*) into v_students from (
    select 1 from public.classroom_enrollments
    where classroom_id = p_classroom_id and student_id <> p_actor_id
    limit 10001
  ) roster;
  if v_students > 10000 then
    raise exception using errcode = 'PT503', message = 'assignment_list_roster_limit';
  end if;

  -- Preserve the legacy mailbox and late counts; progress describes the
  -- latest submitted version. Normalize comparisons to JS Date precision.
  for v_parent in
    select a.id, a.updated_at, a.due_at,
      count(*) filter (where d.awaiting_return) as submitted,
      count(*) filter (where d.submitted_at > date_trunc('milliseconds', a.due_at)) as late,
      count(*) filter (where d.awaiting_return or (d.submitted_at is not null and d.full_return_at is not null)) as progress_submitted,
      count(*) filter (where d.awaiting_return and not d.ready and not d.resubmitted) as review,
      count(*) filter (where d.awaiting_return and not d.ready and d.resubmitted) as resubmitted,
      count(*) filter (where d.awaiting_return and d.ready) as ready,
      count(*) filter (where not d.awaiting_return and d.submitted_at is not null and d.returned_at is not null) as returned,
      bool_or(d.invalid_time) as invalid_time
    from public.assignments a
    left join (
      select normalized.*,
        coalesce(is_submitted and (submitted_at is null or full_return_at is null or submitted_at > full_return_at), false) as awaiting_return,
        graded_at is not null and (submitted_at is null or graded_at >= submitted_at)
          and (full_return_at is null or graded_at > full_return_at) as ready,
        coalesce(full_return_at is not null and submitted_at > full_return_at, false) as resubmitted
      from (
        select docs.assignment_id, docs.is_submitted,
          date_trunc('milliseconds', docs.submitted_at) as submitted_at,
          date_trunc('milliseconds', docs.returned_at) as returned_at,
          date_trunc('milliseconds', greatest(docs.returned_at, docs.teacher_cleared_at)) as full_return_at,
          date_trunc('milliseconds', docs.graded_at) as graded_at,
          not isfinite(docs.submitted_at) or not isfinite(docs.returned_at)
            or not isfinite(docs.teacher_cleared_at) or not isfinite(docs.graded_at) as invalid_time
        from public.assignment_docs docs
        join public.classroom_enrollments e on e.student_id = docs.student_id
        where e.classroom_id = p_classroom_id and e.student_id <> p_actor_id
          and docs.assignment_id = any(p_assignment_ids)
      ) normalized
    ) d on d.assignment_id = a.id
    where a.classroom_id = p_classroom_id and a.id = any(p_assignment_ids)
    group by a.id order by a.id
  loop
    if v_parent.invalid_time then
      raise exception using errcode = 'PT503', message = 'assignment_list_invalid_time';
    end if;
    -- Bound bytes before building a potentially oversized aggregate. Select
    -- only the public requirement fields, independent of future table changes.
    v_requirements := array[]::jsonb[];
    for v_requirement in
      select to_jsonb(r) from (
        select id, assignment_id, artifact_id, type, label, instructions, required, position,
          created_at, updated_at, source_artifact_id, source_blueprint_version_id, validation_policy_json
        from public.assignment_submission_requirements
        where assignment_id = v_parent.id
        limit 10001
      ) r
    loop
      v_bytes := v_bytes + octet_length(v_requirement::text);
      if v_bytes > v_sql_byte_limit or cardinality(v_requirements) >= 10000 then
        raise exception using errcode = 'PT503', message = 'assignment_list_requirement_limit';
      end if;
      v_requirements := array_append(v_requirements, v_requirement);
    end loop;
    v_rows := array_append(v_rows, jsonb_build_object(
      'id', v_parent.id, 'updated_at', v_parent.updated_at, 'due_at', v_parent.due_at,
      'submitted', v_parent.submitted, 'late', v_parent.late,
      'progress', jsonb_build_object('submitted', v_parent.progress_submitted,
        'review', v_parent.review, 'resubmitted', v_parent.resubmitted,
        'ready', v_parent.ready, 'returned', v_parent.returned),
      'requirement_count', cardinality(v_requirements), 'requirements', v_requirements
    ));
  end loop;

  v_result := jsonb_build_object('classroom_id', p_classroom_id, 'teacher_id', p_actor_id,
    'total_students', v_students, 'assignments', v_rows);
  if octet_length(v_result::text) > v_sql_byte_limit then
    raise exception using errcode = 'PT503', message = 'assignment_list_payload_limit';
  end if;
  return v_result;
end;
$function$;

revoke all on function public.get_assignment_list_summary_for_owner_v2(uuid, uuid, uuid[]) from public, anon, authenticated, service_role;
grant execute on function public.get_assignment_list_summary_for_owner_v2(uuid, uuid, uuid[]) to service_role;

commit;
