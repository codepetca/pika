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

  -- Grading run creation and finalization share the assignment family lock.
  if exists (
    select 1 from public.assignment_ai_grading_runs as run
    where run.assignment_id = p_assignment_id and run.status in ('queued', 'running')
  ) or exists (
    select 1 from public.assignment_repo_review_runs as run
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
    select student_id, value from jsonb_each(p_edits) as edit(student_id, value)
    order by student_id
  loop
    perform public.save_assignment_grades_atomic(
      p_assignment_id,
      array[v_edit.student_id::uuid],
      p_actor_id,
      p_revisions,
      true,
      (v_edit.value ->> 'score_completion')::integer,
      (v_edit.value ->> 'score_thinking')::integer,
      (v_edit.value ->> 'score_workflow')::integer,
      true,
      true,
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

commit;
