-- An issued paper form is an immutable teacher record. Its short code is a
-- locator for future scan imports, never student authorization.
create table private.paper_test_forms (
  form_code text primary key check (form_code ~ '^[A-Za-z0-9_-]{12}$'),
  test_id uuid not null references public.tests (id) on delete cascade,
  issued_at timestamptz not null default now(),
  copies integer not null check (copies between 1 and 100),
  source jsonb not null,
  question_rows jsonb not null,
  answer_pages jsonb not null,
  format_version integer not null default 1 check (format_version = 1)
);
create index paper_test_forms_test_idx on private.paper_test_forms (test_id);
alter table private.paper_test_forms enable row level security;
revoke all on table private.paper_test_forms from public, anon, authenticated, service_role;

-- Verify the rendered source at issuance: question edits need not update the
-- parent timestamp. Keep both portable identities and the actual response FKs.
create function public.issue_paper_test_form_v1(
  p_actor_id uuid, p_test_id uuid, p_form_code text, p_copies integer,
  p_source jsonb, p_answer_pages jsonb
) returns text language plpgsql security definer set search_path = '' as $$
declare
  v_test public.tests%rowtype;
  v_questions jsonb;
  v_question_rows jsonb;
begin
  if p_actor_id is null or p_test_id is null or p_form_code is null
    or p_form_code !~ '^[A-Za-z0-9_-]{12}$' or p_copies is null or p_copies not between 1 and 100
    or jsonb_typeof(p_source) is distinct from 'object'
    or jsonb_typeof(p_answer_pages) is distinct from 'array'
    or octet_length(p_source::text) > 4000000 or octet_length(p_answer_pages::text) > 1000000 then
    raise exception using errcode = 'PT400', message = 'Invalid paper form';
  end if;
  if jsonb_array_length(p_answer_pages) not between 1 and 600 then
    raise exception using errcode = 'PT400', message = 'Invalid answer pages';
  end if;

  select t.* into v_test
  from public.tests t join public.classrooms c on c.id = t.classroom_id
  where t.id = p_test_id and c.teacher_id = p_actor_id and c.archived_at is null
  for share of t, c;
  if not found then
    raise exception using errcode = 'PT403', message = 'Test unavailable';
  end if;
  if v_test.status = 'draft'
    or v_test.id::text is distinct from (p_source->>'testId')
    or v_test.classroom_id::text is distinct from (p_source->>'classroomId')
    or v_test.title is distinct from (p_source->>'title')
    or v_test.updated_at is distinct from (p_source->>'sourceUpdatedAt')::timestamptz then
    raise exception using errcode = 'PT409', message = 'Test changed';
  end if;

  select jsonb_agg(jsonb_build_object(
      'id', coalesce(q.source_artifact_id, q.artifact_id, q.id),
      'questionType', q.question_type, 'text', q.question_text, 'options', q.options,
      'points', q.points, 'correctOption', q.correct_option, 'answerKey', q.answer_key,
      'sampleSolution', q.sample_solution, 'responseMaxChars', q.response_max_chars,
      'responseMonospace', q.response_monospace
    ) order by q.position, q.id),
    jsonb_object_agg(coalesce(q.source_artifact_id, q.artifact_id, q.id)::text, q.id)
  into v_questions, v_question_rows
  from public.test_questions q where q.test_id = p_test_id;

  -- References are part of the locked test row and covered by updated_at.
  if v_questions is null or v_questions is distinct from (p_source->'questions') then
    raise exception using errcode = 'PT409', message = 'Test questions changed';
  end if;
  insert into private.paper_test_forms (form_code, test_id, copies, source, question_rows, answer_pages)
    values (p_form_code, p_test_id, p_copies, p_source, v_question_rows, p_answer_pages);
  return p_form_code;
end;
$$;
revoke all on function public.issue_paper_test_form_v1(uuid, uuid, text, integer, jsonb, jsonb) from public, anon, authenticated;
grant execute on function public.issue_paper_test_form_v1(uuid, uuid, text, integer, jsonb, jsonb) to service_role;
