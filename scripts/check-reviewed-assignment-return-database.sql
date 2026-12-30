-- Run against the migrated disposable local database with psql -X -v ON_ERROR_STOP=1.
-- All fixtures and changes are rolled back.
begin;
set local lock_timeout = '3s';
set local statement_timeout = '20s';

do $privileges$
declare
  v_rpc constant regprocedure := 'public.return_reviewed_assignment_docs_for_owner_v1(uuid,uuid,uuid[],jsonb,jsonb,timestamptz)';
  v_lock constant regprocedure := 'private.lock_assignment_return_for_owner(uuid,uuid,uuid[])';
begin
  if has_function_privilege('anon', v_rpc, 'execute')
    or has_function_privilege('authenticated', v_rpc, 'execute')
    or not has_function_privilege('service_role', v_rpc, 'execute')
    or has_function_privilege('service_role', v_lock, 'execute')
    or not exists (
      select 1 from pg_proc
      where oid = v_rpc and prosecdef and proconfig @> array['search_path=""']
    )
  then
    raise exception 'Reviewed return RPC privileges are incorrect';
  end if;
end;
$privileges$;

insert into public.users (id, email, role) values
  ('c3660000-0000-4000-8000-000000000001', 'reviewed-return-owner@example.invalid', 'teacher'),
  ('c3660000-0000-4000-8000-000000000002', 'reviewed-return-ready@example.invalid', 'student'),
  ('c3660000-0000-4000-8000-000000000003', 'reviewed-return-resubmitted@example.invalid', 'student'),
  ('c3660000-0000-4000-8000-000000000004', 'reviewed-return-partial@example.invalid', 'student'),
  ('c3660000-0000-4000-8000-000000000005', 'reviewed-return-missing@example.invalid', 'student'),
  ('c3660000-0000-4000-8000-000000000006', 'reviewed-return-removed@example.invalid', 'student'),
  ('c3660000-0000-4000-8000-000000000007', 'reviewed-return-withdrawn@example.invalid', 'student'),
  ('c3660000-0000-4000-8000-000000000008', 'reviewed-return-returned@example.invalid', 'student'),
  ('c3660000-0000-4000-8000-000000000009', 'reviewed-return-outsider@example.invalid', 'teacher');

insert into public.classrooms (id, teacher_id, title, class_code) values (
  'c3660000-0000-4000-8000-000000000010', 'c3660000-0000-4000-8000-000000000001',
  'Reviewed return fixture', 'C366BACK'
);

insert into public.classroom_enrollments (classroom_id, student_id)
select 'c3660000-0000-4000-8000-000000000010', id
from public.users
where id between 'c3660000-0000-4000-8000-000000000002' and 'c3660000-0000-4000-8000-000000000008'
  and id <> 'c3660000-0000-4000-8000-000000000006';

insert into public.assignments (
  id, classroom_id, title, description, due_at, created_by, is_draft, released_at
) values (
  'c3660000-0000-4000-8000-000000000020', 'c3660000-0000-4000-8000-000000000010',
  'Reviewed return fixture', '', clock_timestamp() + interval '1 day',
  'c3660000-0000-4000-8000-000000000001', false, clock_timestamp()
);

insert into public.assignment_docs (
  assignment_id, student_id, is_submitted, submitted_at, graded_at, graded_by,
  score_completion, score_thinking, score_workflow, returned_at, teacher_cleared_at,
  feedback, teacher_feedback_draft
)
select 'c3660000-0000-4000-8000-000000000020', student_id, submitted, now() - interval '2 hours',
  now() - interval '1 hour', 'ai', 8, 7, workflow, now() - since_return, now() - since_return,
  old_feedback, 'Grading draft'
from (
  values
    ('c3660000-0000-4000-8000-000000000002'::uuid, true, 9, null::interval, null::text),
    ('c3660000-0000-4000-8000-000000000003'::uuid, true, 9, interval '1 day', 'Feedback on older submission'),
    ('c3660000-0000-4000-8000-000000000004'::uuid, true, null, null, null),
    ('c3660000-0000-4000-8000-000000000006'::uuid, true, 9, null, null),
    ('c3660000-0000-4000-8000-000000000007'::uuid, false, 9, null, null),
    ('c3660000-0000-4000-8000-000000000008'::uuid, false, 9, interval '30 minutes', 'Returned feedback')
) as fixture(student_id, submitted, workflow, since_return, old_feedback);

set local role service_role;
do $behavior$
declare
  v_assignment constant uuid := 'c3660000-0000-4000-8000-000000000020';
  v_owner constant uuid := 'c3660000-0000-4000-8000-000000000001';
  v_ready constant uuid := 'c3660000-0000-4000-8000-000000000002';
  v_resubmitted constant uuid := 'c3660000-0000-4000-8000-000000000003';
  v_outsider constant uuid := 'c3660000-0000-4000-8000-000000000009';
  v_edits constant jsonb := jsonb_build_object(v_resubmitted::text, jsonb_build_object(
    'score_completion', 9, 'score_thinking', 8, 'score_workflow', 10,
    'feedback', 'Edited and returned together'
  ));
  v_before jsonb;
  v_before_feedback jsonb;
  v_revisions jsonb;
  v_result jsonb;
  v_case record;
begin
  select jsonb_agg(to_jsonb(doc) order by doc.student_id),
    jsonb_object_agg(doc.student_id, doc.updated_at)
  into v_before, v_revisions
  from public.assignment_docs as doc where assignment_id = v_assignment;
  select jsonb_agg(to_jsonb(entry) order by entry.id) into v_before_feedback
  from public.assignment_feedback_entries as entry where assignment_id = v_assignment;

  begin
    perform public.return_reviewed_assignment_docs_for_owner_v1(
      v_outsider, v_assignment, array[v_ready],
      jsonb_build_object(v_ready::text, v_revisions -> v_ready::text), '{}', clock_timestamp()
    );
    raise exception 'Expected an unrelated actor to be denied';
  exception when insufficient_privilege then null;
  end;

  begin
    perform public.return_reviewed_assignment_docs_for_owner_v1(
      v_owner, v_assignment, array[v_resubmitted],
      jsonb_build_object(v_resubmitted::text, null), v_edits, clock_timestamp()
    );
    raise exception 'Expected a null revision to be invalid';
  exception when invalid_parameter_value then null;
  end;

  for v_case in
    select * from (values
      ('stale revision', v_ready, '"2000-01-01T00:00:00Z"'::jsonb),
      ('partial grade', 'c3660000-0000-4000-8000-000000000004'::uuid, v_revisions -> 'c3660000-0000-4000-8000-000000000004'),
      ('missing document', 'c3660000-0000-4000-8000-000000000005'::uuid, '"2000-01-01T00:00:00Z"'::jsonb),
      ('enrollment drift', 'c3660000-0000-4000-8000-000000000006'::uuid, v_revisions -> 'c3660000-0000-4000-8000-000000000006'),
      ('withdrawn', 'c3660000-0000-4000-8000-000000000007'::uuid, v_revisions -> 'c3660000-0000-4000-8000-000000000007'),
      ('already returned', 'c3660000-0000-4000-8000-000000000008'::uuid, v_revisions -> 'c3660000-0000-4000-8000-000000000008')
    ) as bad(reason, student_id, revision)
  loop
    begin
      perform public.return_reviewed_assignment_docs_for_owner_v1(
        v_owner, v_assignment,
        array[v_resubmitted, v_case.student_id],
        jsonb_build_object(
          v_resubmitted::text, v_revisions -> v_resubmitted::text,
          v_case.student_id::text, v_case.revision
        ),
        v_edits, clock_timestamp()
      );
      raise exception 'Expected the entire reviewed batch to conflict for %', v_case.reason;
    exception when sqlstate 'PT409' then null;
    end;
  end loop;

  insert into public.assignment_ai_grading_runs (assignment_id, triggered_by, status, selection_hash)
  values (v_assignment, v_owner, 'queued', 'reviewed-return-fixture');
  begin
    perform public.return_reviewed_assignment_docs_for_owner_v1(
      v_owner, v_assignment, array[v_resubmitted],
      jsonb_build_object(v_resubmitted::text, v_revisions -> v_resubmitted::text),
      v_edits, clock_timestamp()
    );
    raise exception 'Expected active AI grading to block reviewed return';
  exception when sqlstate 'PT409' then null;
  end;
  update public.assignment_ai_grading_runs set status = 'completed' where assignment_id = v_assignment;

  if v_before is distinct from (
    select jsonb_agg(to_jsonb(doc) order by doc.student_id)
    from public.assignment_docs as doc where assignment_id = v_assignment
  ) or v_before_feedback is distinct from (
    select jsonb_agg(to_jsonb(entry) order by entry.id)
    from public.assignment_feedback_entries as entry where assignment_id = v_assignment
  ) then
    raise exception 'A blocked return changed a grade, document, or feedback entry';
  end if;

  -- A timed-out inline repository run must not block all future returns.
  insert into public.assignment_repo_review_runs(assignment_id,triggered_by,status)
    values (v_assignment,v_owner,'running');
  v_result := public.get_assignment_list_summary_for_owner_v2(
    v_owner, 'c3660000-0000-4000-8000-000000000010', array[v_assignment]);
  if v_result #>> '{assignments,0,progress,ready}' is distinct from '2'
    or v_result #>> '{assignments,0,progress,review}' is distinct from '1'
  then
    raise exception 'Incomplete rubric should remain in the inbox';
  end if;
  v_result := public.return_reviewed_assignment_docs_for_owner_v1(
    v_owner, v_assignment, array[v_ready, v_resubmitted],
    jsonb_build_object(
      v_ready::text, v_revisions -> v_ready::text, v_resubmitted::text, v_revisions -> v_resubmitted::text
    ),
    v_edits || jsonb_build_object(v_ready::text, jsonb_build_object(
      'score_completion', 8, 'score_thinking', 7, 'score_workflow', 9, 'feedback', 'Comment only'
    )), clock_timestamp()
  );
  if (v_result ->> 'returned_count')::integer is distinct from 2
    or (v_result ->> 'updated_count')::integer is distinct from 2
    or (v_result ->> 'created_count')::integer is distinct from 0
    or v_result -> 'returned_student_ids' is distinct from to_jsonb(array[v_ready, v_resubmitted])
  then
    raise exception 'Unexpected reviewed return result: %', v_result;
  end if;
  if not exists (
    select 1 from public.assignment_docs
    where assignment_id = v_assignment and student_id = v_ready and not is_submitted
      and returned_at is not null and feedback = 'Comment only' and teacher_feedback_draft is null
      and graded_by = 'ai' and graded_at = now() - interval '1 hour'
      and score_completion = 8 and score_thinking = 7 and score_workflow = 9
  ) or not exists (
    select 1 from public.assignment_docs
    where assignment_id = v_assignment and student_id = v_resubmitted and not is_submitted
      and returned_at is not null and feedback = 'Edited and returned together' and teacher_feedback_draft is null
      and graded_by = 'teacher' and score_completion = 9 and score_thinking = 8 and score_workflow = 10
  ) or not exists (
    select 1 from public.assignment_feedback_entries
    where assignment_id = v_assignment and student_id = v_resubmitted
      and entry_kind = 'grading_feedback' and body = 'Edited and returned together' and created_by = v_owner
  ) then
    raise exception 'Reviewed return did not publish the checked grades and feedback';
  end if;

  begin
    perform public.return_reviewed_assignment_docs_for_owner_v1(
      v_owner, v_assignment, array[v_resubmitted],
      jsonb_build_object(v_resubmitted::text, v_revisions -> v_resubmitted::text),
      v_edits, clock_timestamp()
    );
    raise exception 'Expected an already returned reviewed batch to conflict';
  exception when sqlstate 'PT409' then null;
  end;
end;
$behavior$;
reset role;

rollback;
