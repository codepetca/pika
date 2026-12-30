-- Keep the existing selected-student return and the reviewed return behind
-- the same owner and roster lifecycle locks.
begin;

create function private.lock_assignment_return_for_owner(
  p_actor_id uuid,
  p_assignment_id uuid,
  p_student_ids uuid[]
)
returns uuid
language plpgsql
set search_path = ''
as $function$
declare
  v_archived_at timestamptz;
  v_assignment_classroom_id uuid;
  v_blueprint_archived_at timestamptz;
  v_initial_classroom_id uuid;
  v_owner_id uuid;
  v_student_id uuid;
begin
  if p_actor_id is null or p_assignment_id is null
    or cardinality(coalesce(p_student_ids, array[]::uuid[])) = 0
    or exists (select 1 from unnest(p_student_ids) as requested(student_id) where student_id is null)
  then
    raise exception using errcode = '22023', message = 'Invalid assignment return request';
  end if;

  perform pg_advisory_xact_lock(hashtextextended(p_assignment_id::text, 0));

  select assignment.classroom_id into v_initial_classroom_id
  from public.assignments as assignment
  where assignment.id = p_assignment_id;
  if not found then
    raise exception using errcode = 'P0002', message = 'Assignment not found';
  end if;

  perform pg_advisory_xact_lock(
    hashtextextended('pika-classroom-operation:' || v_initial_classroom_id::text, 0)
  );
  for v_student_id in
    select distinct requested.student_id
    from unnest(p_student_ids) as requested(student_id)
    order by requested.student_id
  loop
    perform private.try_lock_classroom_membership_change(
      v_initial_classroom_id,
      v_student_id
    );
  end loop;

  select assignment.classroom_id, assignment.blueprint_archived_at,
    classroom.teacher_id, classroom.archived_at
  into v_assignment_classroom_id, v_blueprint_archived_at, v_owner_id, v_archived_at
  from public.assignments as assignment
  join public.classrooms as classroom on classroom.id = assignment.classroom_id
  where assignment.id = p_assignment_id
  for update of classroom, assignment;

  if not found or v_assignment_classroom_id is distinct from v_initial_classroom_id then
    raise exception using errcode = '40001', message = 'Assignment binding changed';
  end if;
  if v_owner_id is distinct from p_actor_id then
    raise exception using errcode = '42501', message = 'Forbidden';
  end if;
  if v_archived_at is not null or v_blueprint_archived_at is not null then
    raise exception using errcode = '55000', message = 'assignment_feedback_return_archived';
  end if;

  return v_assignment_classroom_id;
end;
$function$;

revoke all on function private.lock_assignment_return_for_owner(uuid, uuid, uuid[])
  from public, anon, authenticated, service_role;

create or replace function public.return_assignment_docs_for_owner_v1(
  p_actor_id uuid,
  p_assignment_id uuid,
  p_student_ids uuid[],
  p_now timestamptz
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $function$
begin
  perform private.lock_assignment_return_for_owner(p_actor_id, p_assignment_id, p_student_ids);
  return public.return_assignment_docs_with_feedback_atomic(
    p_assignment_id, p_student_ids, p_actor_id, p_now
  );
end;
$function$;

create function public.return_reviewed_assignment_docs_for_owner_v1(
  p_actor_id uuid,
  p_assignment_id uuid,
  p_student_ids uuid[],
  p_revisions jsonb,
  p_edits jsonb,
  p_now timestamptz
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_student_keys text[];
  v_classroom_id uuid;
  v_locked_docs integer;
  v_edit record;
  v_return_at timestamptz;
  v_result jsonb;
begin
  select array_agg(distinct student_id::text) into v_student_keys
  from unnest(p_student_ids) as requested(student_id);

  if p_now is null or not isfinite(p_now)
    or coalesce(cardinality(p_student_ids), 0) not between 1 and 100
    or cardinality(p_student_ids) <> cardinality(v_student_keys)
    or array_position(v_student_keys, null) is not null
    or jsonb_typeof(p_revisions) is distinct from 'object'
    or jsonb_typeof(p_edits) is distinct from 'object'
  then
    raise exception using errcode = '22023', message = 'Invalid reviewed assignment return request';
  end if;

  if not (p_revisions ?& v_student_keys)
    or exists (
      select 1 from jsonb_each(p_revisions) as revision(student_id, value)
      where not (revision.student_id = any(v_student_keys))
        or jsonb_typeof(revision.value) <> 'string'
    )
    or exists (
      select 1 from jsonb_each(p_edits) as edit(student_id, value)
      where not (edit.student_id = any(v_student_keys))
        or edit.value is distinct from jsonb_build_object(
          'score_completion', edit.value -> 'score_completion',
          'score_thinking', edit.value -> 'score_thinking',
          'score_workflow', edit.value -> 'score_workflow',
          'feedback', edit.value -> 'feedback'
        )
        or jsonb_typeof(edit.value -> 'score_completion') is distinct from 'number'
        or jsonb_typeof(edit.value -> 'score_thinking') is distinct from 'number'
        or jsonb_typeof(edit.value -> 'score_workflow') is distinct from 'number'
        or jsonb_typeof(edit.value -> 'feedback') is distinct from 'string'
        or edit.value ->> 'score_completion' !~ '^(10|[0-9])$'
        or edit.value ->> 'score_thinking' !~ '^(10|[0-9])$'
        or edit.value ->> 'score_workflow' !~ '^(10|[0-9])$'
    )
  then
    raise exception using errcode = '22023', message = 'Invalid reviewed assignment return request';
  end if;

  v_classroom_id := private.lock_assignment_return_for_owner(p_actor_id, p_assignment_id, p_student_ids);

  -- Repository analysis runs have no lease and may remain running after
  -- interruption. Their finalizer checks document revisions under the same
  -- assignment fence, so they cannot overwrite work returned here.
  if exists (
    select 1 from public.assignment_ai_grading_runs as run
    where run.assignment_id = p_assignment_id and run.status in ('queued', 'running')
  ) then
    raise exception using errcode = 'PT409', message = 'Assignment grading is in progress';
  end if;

  -- The roster lock fences membership changes. Document row locks also
  -- serialize submission/unsubmission and other direct document edits.
  perform 1
  from public.assignment_docs as doc
  where doc.assignment_id = p_assignment_id and doc.student_id = any(p_student_ids)
  order by doc.student_id
  for update;

  get diagnostics v_locked_docs = row_count;
  if v_locked_docs <> cardinality(p_student_ids) then
    raise exception using errcode = 'PT409', message = 'Reviewed assignment work changed';
  end if;

  if exists (
    select 1
    from unnest(p_student_ids) as requested(student_id)
    left join public.classroom_enrollments as enrollment
      on enrollment.classroom_id = v_classroom_id and enrollment.student_id = requested.student_id
    join public.assignment_docs as doc
      on doc.assignment_id = p_assignment_id and doc.student_id = requested.student_id
    cross join lateral (
      select greatest(doc.teacher_cleared_at, doc.returned_at) as full_return_at,
        date_trunc('milliseconds', doc.submitted_at) as submitted_at,
        date_trunc('milliseconds', doc.graded_at) as graded_at
    ) as state
    where enrollment.student_id is null
      or doc.updated_at is distinct from (p_revisions ->> requested.student_id::text)::timestamptz
      or doc.is_submitted is not true
      or num_nonnulls(doc.score_completion, doc.score_thinking, doc.score_workflow) <> 3
      or state.graded_at is null
      or (state.submitted_at is not null and state.graded_at < state.submitted_at)
      or (
        state.full_return_at is not null and (
          state.submitted_at is null
          or state.submitted_at <= date_trunc('milliseconds', state.full_return_at)
          or state.graded_at <= date_trunc('milliseconds', state.full_return_at)
        )
      )
  ) then
    raise exception using errcode = 'PT409', message = 'Reviewed assignment work changed';
  end if;

  v_return_at := greatest(p_now, date_trunc('milliseconds', clock_timestamp()));

  -- The editable review sends a complete rubric and feedback for each changed
  -- student. Commit those grades and their return as a single transaction.
  for v_edit in
    select doc.student_id, edit.value,
      (doc.score_completion, doc.score_thinking, doc.score_workflow) is distinct from
        ((edit.value ->> 'score_completion')::integer, (edit.value ->> 'score_thinking')::integer,
         (edit.value ->> 'score_workflow')::integer) as grade_changed,
      coalesce(doc.teacher_feedback_draft, '') is distinct from (edit.value ->> 'feedback') as comments_changed
    from jsonb_each(p_edits) as edit(student_id, value)
    join public.assignment_docs as doc on doc.student_id = edit.student_id::uuid
      and doc.assignment_id = p_assignment_id
    order by doc.student_id
  loop
    perform public.save_assignment_grades_atomic(
      p_assignment_id,
      array[v_edit.student_id],
      p_actor_id,
      p_revisions,
      v_edit.grade_changed,
      (v_edit.value ->> 'score_completion')::integer,
      (v_edit.value ->> 'score_thinking')::integer,
      (v_edit.value ->> 'score_workflow')::integer,
      true,
      v_edit.comments_changed,
      v_edit.value ->> 'feedback',
      v_return_at
    );
  end loop;

  v_result := public.return_assignment_docs_with_feedback_atomic(
    p_assignment_id, p_student_ids, p_actor_id, v_return_at
  );

  if (v_result ->> 'updated_count')::integer is distinct from cardinality(p_student_ids) then
    raise exception using errcode = 'PT409', message = 'Reviewed assignment work changed';
  end if;

  return v_result;
end;
$function$;

revoke all on function public.return_reviewed_assignment_docs_for_owner_v1(
  uuid, uuid, uuid[], jsonb, jsonb, timestamptz
) from public, anon, authenticated;
grant execute on function public.return_reviewed_assignment_docs_for_owner_v1(
  uuid, uuid, uuid[], jsonb, jsonb, timestamptz
) to service_role;

comment on function public.return_reviewed_assignment_docs_for_owner_v1(
  uuid, uuid, uuid[], jsonb, jsonb, timestamptz
) is 'Checks all reviewed revisions and readiness before saving edits and returning the selected work atomically.';

-- Retain the v2 projection and its existing grants from 358. A historical
-- grade timestamp with a blank or partial rubric still needs a mark.
create or replace function public.get_assignment_list_summary_for_owner_v2(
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
        complete_rubric and graded_at is not null and (submitted_at is null or graded_at >= submitted_at)
          and (full_return_at is null or graded_at > full_return_at) as ready,
        coalesce(full_return_at is not null and submitted_at > full_return_at, false) as resubmitted
      from (
        select docs.assignment_id, docs.is_submitted,
          num_nonnulls(docs.score_completion, docs.score_thinking, docs.score_workflow) = 3 as complete_rubric,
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

commit;
