-- Preserve the student reader's separate page, terminal and document snapshots.
-- Each STABLE function rechecks current authority before reading any content.
begin;

create function public.get_assignment_page_for_member_v1(
  p_actor_id uuid, p_classroom_id uuid, p_feature_visibility jsonb,
  p_release_exclusive timestamptz, p_after_id uuid default null
) returns json
language plpgsql stable security invoker
set search_path = ''
set lock_timeout = '1s'
set statement_timeout = '8s'
as $function$
declare
  v_class record;
  v_row json;
  v_rows json[] := array[]::json[];
  -- As in 347, allow 1 MiB for JSON separators. The server still enforces
  -- 8 MiB compact envelopes, node/depth limits and the final response budget.
  v_bytes_left bigint := 8388608 + 1048576;
begin
  select c.id, c.teacher_id, c.archived_at, c.feature_visibility, e.student_id into v_class
  from public.classrooms c
  join public.classroom_enrollments e on e.classroom_id = c.id and e.student_id = p_actor_id
  where c.id = p_classroom_id and c.teacher_id <> p_actor_id and c.archived_at is null
    and c.feature_visibility = coalesce(p_feature_visibility, 'null'::jsonb)
    and (c.feature_visibility -> 'classwork') is distinct from 'false'::jsonb;
  if not found then return null; end if;
  if p_release_exclusive is null or not isfinite(p_release_exclusive) then
    raise exception using errcode = 'PT503', message = 'assignment_list_cutoff_invalid';
  end if;

  -- The caller captures the next millisecond once, including for terminal pages.
  for v_row in
    select row_to_json(page) from (
      select a.id, a.classroom_id, a.title, a.description, a.due_at, a.position, a.created_by,
        a.created_at, a.updated_at, a.is_draft, a.released_at, a.instructions_markdown,
        a.rich_instructions, a.artifact_id, a.source_artifact_id, a.source_blueprint_version_id,
        a.blueprint_archived_at, a.points_possible, a.gradebook_category_id,
        a.gradebook_maximum_override, a.gradebook_score_scale, a.gradebook_weight,
        a.include_in_final, a.track_authenticity
      from public.assignments a
      where a.classroom_id = v_class.id and a.is_draft = false
        and (a.released_at is null or a.released_at < p_release_exclusive)
        and (p_after_id is null or a.id > p_after_id)
      order by a.id limit 1000
    ) page
  loop
    v_bytes_left := v_bytes_left - octet_length(v_row::text);
    if v_bytes_left < 0 then
      raise exception using errcode = 'PT503', message = 'assignment_list_page_limit';
    end if;
    v_rows := array_append(v_rows, v_row);
  end loop;
  return json_build_object('id', v_class.id, 'teacher_id', v_class.teacher_id,
    'archived_at', v_class.archived_at, 'feature_visibility', v_class.feature_visibility,
    'membership', json_build_array(json_build_object('classroom_id', v_class.id, 'student_id', v_class.student_id)),
    'assignments', v_rows);
end;
$function$;

create function public.get_assignment_docs_for_member_v1(
  p_actor_id uuid, p_classroom_id uuid, p_feature_visibility jsonb,
  p_release_exclusive timestamptz, p_assignment_ids uuid[]
) returns json
language plpgsql stable security invoker
set search_path = ''
set lock_timeout = '1s'
set statement_timeout = '8s'
as $function$
declare
  v_class record;
  v_row json;
  v_rows json[] := array[]::json[];
  v_bytes_left bigint := 8388608 + 1048576;
begin
  select c.id, c.teacher_id, c.archived_at, c.feature_visibility, e.student_id into v_class
  from public.classrooms c
  join public.classroom_enrollments e on e.classroom_id = c.id and e.student_id = p_actor_id
  where c.id = p_classroom_id and c.teacher_id <> p_actor_id and c.archived_at is null
    and c.feature_visibility = coalesce(p_feature_visibility, 'null'::jsonb)
    and (c.feature_visibility -> 'classwork') is distinct from 'false'::jsonb;
  if not found then return null; end if;
  if p_release_exclusive is null or not isfinite(p_release_exclusive) then
    raise exception using errcode = 'PT503', message = 'assignment_list_cutoff_invalid';
  end if;
  if p_assignment_ids is null or cardinality(p_assignment_ids) not between 1 and 50
    or array_ndims(p_assignment_ids) <> 1
    or (select count(distinct id) from unnest(p_assignment_ids) as requested(id)) <> cardinality(p_assignment_ids)
  then
    raise exception using errcode = 'PT503', message = 'assignment_list_batch_invalid';
  end if;

  -- The unique (assignment_id, student_id) key bounds each child array to
  -- zero or one. Grades and feedback require their own later release checks.
  for v_row in
    select row_to_json(parent) from (
      select a.id, a.classroom_id, a.is_draft, a.released_at,
        array(
          select row_to_json(doc) from (
            select d.id, d.assignment_id, d.student_id, d.content, d.content_legacy,
              d.is_submitted, d.submitted_at, d.returned_at, d.feedback_returned_at,
              d.teacher_cleared_at, d.created_at, d.updated_at, d.viewed_at,
              d.github_username, d.repo_url, d.save_sequence, d.save_session_id
            from public.assignment_docs d
            where d.assignment_id = a.id and d.student_id = v_class.student_id
          ) doc
        ) as docs
      from public.assignments a
      where a.classroom_id = v_class.id and a.id = any(p_assignment_ids) and a.is_draft = false
        and (a.released_at is null or a.released_at < p_release_exclusive)
      order by a.id
    ) parent
  loop
    v_bytes_left := v_bytes_left - octet_length(v_row::text);
    if v_bytes_left < 0 then
      raise exception using errcode = 'PT503', message = 'assignment_list_docs_limit';
    end if;
    v_rows := array_append(v_rows, v_row);
  end loop;
  -- Match the prior inner embed for missing parents. An empty join is denied,
  -- and the server rejects partial batches before processing any documents.
  if cardinality(v_rows) = 0 then return null; end if;
  return json_build_object('id', v_class.id, 'teacher_id', v_class.teacher_id,
    'archived_at', v_class.archived_at, 'feature_visibility', v_class.feature_visibility,
    'membership', json_build_array(json_build_object('classroom_id', v_class.id, 'student_id', v_class.student_id)),
    'assignments', v_rows);
end;
$function$;

revoke all on function public.get_assignment_page_for_member_v1(uuid, uuid, jsonb, timestamptz, uuid) from public, anon, authenticated, service_role;
revoke all on function public.get_assignment_docs_for_member_v1(uuid, uuid, jsonb, timestamptz, uuid[]) from public, anon, authenticated, service_role;
grant execute on function public.get_assignment_page_for_member_v1(uuid, uuid, jsonb, timestamptz, uuid) to service_role;
grant execute on function public.get_assignment_docs_for_member_v1(uuid, uuid, jsonb, timestamptz, uuid[]) to service_role;

commit;
