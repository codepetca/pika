begin;

-- Immutable evidence for an ordinary submitted attempt. The batch FK allows
-- full Test/Classroom deletion, when the attempt and its evidence also cascade.
create table private.test_paper_submissions (
  attempt_id uuid primary key references public.test_attempts(id) on delete cascade,
  test_id uuid not null references public.tests(id) on delete cascade,
  student_id uuid not null references public.users(id) on delete cascade,
  batch_id uuid references private.paper_scan_batches(id) deferrable initially deferred,
  form_code text not null references private.paper_test_forms(form_code) deferrable initially deferred,
  booklet integer not null check (booklet between 1 and 100),
  page_ordinals integer[],
  request_sha256 text not null check (request_sha256 ~ '^[a-f0-9]{64}$'),
  constraint test_paper_submissions_scan_binding_check check (
    (batch_id is null and page_ordinals is null)
    or (batch_id is not null and page_ordinals is not null
      and cardinality(page_ordinals) between 1 and 600 and array_position(page_ordinals,null) is null)
  ),
  unique (test_id, student_id),
  unique (test_id, form_code, booklet)
);
create index test_paper_submissions_batch_idx on private.test_paper_submissions(batch_id);
alter table private.test_paper_submissions enable row level security;
revoke all on private.test_paper_submissions from public, anon, authenticated, service_role;

-- A resolution on another booklet may move the batch version forward. Preserve
-- each imported booklet's exact decisions and selected source bytes.
create function private.paper_scan_preserve_imported_v1() returns trigger
language plpgsql security definer set search_path='' as $$
declare
  submission private.test_paper_submissions;
  old_decisions jsonb;
  new_decisions jsonb;
begin
  if tg_op='DELETE' then
    if exists(select 1 from public.tests where id=old.test_id)
      and exists(select 1 from private.test_paper_submissions where batch_id=old.id) then
      raise exception using errcode='PT409',message='paper_batch_has_submissions';
    end if;
    return old;
  end if;
  for submission in select * from private.test_paper_submissions where batch_id=old.id loop
    if row(old.test_id,old.managed_object_id,old.sha256,old.pages) is distinct from
       row(new.test_id,new.managed_object_id,new.sha256,new.pages) then
      raise exception using errcode='PT409',message='paper_batch_has_submissions';
    end if;
    select jsonb_agg(value order by position) into old_decisions
    from jsonb_array_elements(old.resolutions) with ordinality d(value,position)
    where (value->>'form'=submission.form_code and (value->>'booklet')::integer=submission.booklet)
      or ((value->>'ordinal')::integer=any(submission.page_ordinals) and value->>'kind' in ('locate','exclude'));
    select jsonb_agg(value order by position) into new_decisions
    from jsonb_array_elements(new.resolutions) with ordinality d(value,position)
    where (value->>'form'=submission.form_code and (value->>'booklet')::integer=submission.booklet)
      or ((value->>'ordinal')::integer=any(submission.page_ordinals) and value->>'kind' in ('locate','exclude'));
    if old_decisions is distinct from new_decisions then
      raise exception using errcode='PT409',message='paper_booklet_already_imported';
    end if;
  end loop;
  return new;
end;
$$;
create trigger paper_scan_preserve_imported before update or delete on private.paper_scan_batches
for each row execute function private.paper_scan_preserve_imported_v1();
revoke all on function private.paper_scan_preserve_imported_v1() from public,anon,authenticated,service_role;

create or replace function private.paper_scan_batch_json_v1(b private.paper_scan_batches) returns jsonb
language sql stable set search_path='' as $$
 select jsonb_build_object('id',b.id,'sha256',b.sha256,'pageCount',jsonb_array_length(b.pages),
   'version',b.version,'createdAt',b.created_at,'updatedAt',b.updated_at,'pages',b.pages,'resolutions',b.resolutions,
   'storagePath',(select storage_path from public.managed_storage_objects where id=b.managed_object_id),
   'importedBooklets',coalesce((select jsonb_agg(jsonb_build_object('form',form_code,'booklet',booklet,'studentId',student_id)
     order by form_code,booklet) from private.test_paper_submissions where batch_id=b.id),'[]'::jsonb))
$$;

-- Explicit retirement removes access to the scans and queues the PDF cleanup.
-- Keep the submission receipt and normal Test results so this physical booklet
-- cannot be accidentally reimported into a different student's grades.
alter function public.paper_scan_intake_v1(uuid,text,uuid,text,jsonb) rename to paper_scan_intake_before_retirement_341;
alter function public.paper_scan_intake_before_retirement_341(uuid,text,uuid,text,jsonb) set schema private;
revoke all on function private.paper_scan_intake_before_retirement_341(uuid,text,uuid,text,jsonb) from public,anon,authenticated,service_role;
create function public.paper_scan_intake_v1(p_actor_id uuid,p_actor_mode text,p_test_id uuid,p_operation text,p_input jsonb default '{}')
returns jsonb language plpgsql security definer set search_path='' as $$
begin
  if p_operation='delete' and p_input->'retireImported'='true'::jsonb then
    -- Verify current ownership and acquire the existing Test and batch locks
    -- before touching the binding. The subsequent delete holds those locks.
    perform private.paper_scan_intake_before_retirement_341(p_actor_id,p_actor_mode,p_test_id,'batch',p_input);
    update private.test_paper_submissions set batch_id=null,page_ordinals=null
      where test_id=p_test_id and batch_id=(p_input->>'batchId')::uuid;
  end if;
  return private.paper_scan_intake_before_retirement_341(p_actor_id,p_actor_mode,p_test_id,p_operation,p_input);
end;
$$;
revoke all on function public.paper_scan_intake_v1(uuid,text,uuid,text,jsonb) from public,anon,authenticated;
grant execute on function public.paper_scan_intake_v1(uuid,text,uuid,text,jsonb) to service_role;

-- A teacher-confirmed blank paper bubble is a graded zero. Keep the existing
-- browser draft/submit restriction and verify the private submission witness.
create or replace function public.validate_test_response_shape()
returns trigger
set search_path = ''
as $$
declare
  question_type_value text;
  question_options jsonb;
  max_chars integer;
begin
  select question_type, options, response_max_chars
    into question_type_value, question_options, max_chars
  from public.test_questions
  where id = new.question_id
    and test_id = new.test_id;

  if question_type_value is null then
    raise exception 'Test question not found for response';
  end if;

  if question_type_value = 'multiple_choice' then
    if new.selected_option is null and new.response_text is null and new.score = 0 and new.graded_at is not null then
      -- Ordinary draft/submit code cannot manufacture unanswered zeros. Only
      -- the closure RPC's transaction-local context or verified maintenance can
      -- create them; subsequent updates may preserve an existing closure zero.
      if (tg_op = 'UPDATE' and old.selected_option is null and old.response_text is null and old.score = 0 and old.graded_at is not null)
        or public.is_classroom_archive_maintenance_mode('restore')
        or public.is_classroom_archive_maintenance_mode('compaction')
        or (current_user = 'postgres' and current_setting('pika.test_teacher_closure', true) = new.test_id::text
          and exists (
            select 1 from public.test_attempts attempt
            join public.tests test on test.id = attempt.test_id
            left join public.test_student_availability access on access.test_id = test.id and access.student_id = attempt.student_id
            where attempt.test_id = new.test_id and attempt.student_id = new.student_id and not attempt.is_submitted
              and coalesce(access.state, case when test.status = 'active' then 'open' else 'closed' end) = 'closed'
              and test.status <> 'draft'
          ))
      then return new;
      end if;
      if current_user = 'postgres' and current_setting('pika.test_paper_import', true) = new.test_id::text then
        if exists (
          select 1 from private.test_paper_submissions paper
          where paper.test_id=new.test_id and paper.student_id=new.student_id
        ) then return new; end if;
      end if;
      raise exception 'Unanswered multiple-choice scores require teacher closure';
    end if;
    if new.selected_option is null or new.response_text is not null then
      raise exception 'Multiple-choice responses must provide selected_option only';
    end if;
    if new.selected_option < 0 or new.selected_option >= jsonb_array_length(question_options) then
      raise exception 'Selected option is out of range';
    end if;
    if new.score is null then
      new.score = 0;
    end if;
  elsif question_type_value = 'open_response' then
    if new.selected_option is not null or new.response_text is null then
      raise exception 'Open-response answers must provide response_text only';
    end if;
    if char_length(new.response_text) > coalesce(max_chars, 5000) then
      raise exception 'Open-response answer exceeds max characters';
    end if;
  else
    raise exception 'Unsupported question type %', question_type_value;
  end if;

  return new;
end;
$$ language plpgsql;

create function public.paper_test_booklet_import_v1(
  p_actor_id uuid,p_actor_mode text,p_test_id uuid,p_batch_id uuid,
  p_form_code text,p_booklet integer,p_operation text,p_input jsonb default '{}'
) returns jsonb language plpgsql security definer set search_path='' as $$
declare
  t public.tests;
  c public.classrooms;
  b private.paper_scan_batches;
  f private.paper_test_forms;
  prior private.test_paper_submissions;
  q public.test_questions;
  current_questions jsonb;
  question_rows jsonb;
  roster jsonb;
  answers jsonb;
  item jsonb;
  pages integer[];
  student uuid;
  reviewed_student uuid;
  attempt uuid;
  request_hash text;
  previous_import_context text;
  submitted_at timestamptz := clock_timestamp();
  response_snapshot jsonb := '{}'::jsonb;
  response_option integer;
  response_text_value text;
  response_score numeric;
  response_feedback text;
begin
  if p_actor_id is null or p_actor_mode not in ('existing','shared') or p_actor_mode is null
    or p_test_id is null or p_batch_id is null or p_form_code is null or p_form_code !~ '^[A-Za-z0-9_-]{12}$'
    or p_booklet is null or p_booklet not between 1 and 100 or p_operation not in ('review','import') or p_operation is null
    or jsonb_typeof(p_input) is distinct from 'object' or octet_length(p_input::text)>4000000 then
    raise exception using errcode='PT400',message='paper_invalid_request';
  end if;

  if p_operation='import' then
    -- Serialize with online start/save/submit, grading, and Return. Share-lock
    -- the Classroom so the staging reader's Test -> Classroom order is compatible.
    perform public.lock_managed_storage_protocol();
    perform pg_advisory_xact_lock(hashtextextended(p_test_id::text,0));
    select x.* into c from public.classrooms x join public.tests test on test.classroom_id=x.id
      where test.id=p_test_id for share of x;
    select x.* into t from public.tests x where x.id=p_test_id and classroom_id=c.id for no key update;
  else
    select x.* into t from public.tests x where x.id=p_test_id;
    select x.* into c from public.classrooms x where x.id=t.classroom_id;
  end if;
  if t.id is null or c.teacher_id is distinct from p_actor_id or c.archived_at is not null or t.blueprint_archived_at is not null then
    raise exception using errcode='PT403',message='paper_test_unavailable';
  end if;
  perform 1 from public.users where id=p_actor_id and (p_actor_mode='shared' or role='teacher') for share;
  if not found then raise exception using errcode='PT403',message='paper_test_unavailable'; end if;
  if exists(select 1 from public.student_purge_fences where classroom_id=c.id)
    or exists(select 1 from public.classroom_purge_fences where classroom_id=c.id)
    or coalesce(public.is_classroom_archive_maintenance_mode('restore'),false)
    or coalesce(public.is_classroom_archive_maintenance_mode('compaction'),false) then
    raise exception using errcode='PT409',message='paper_classroom_maintenance';
  end if;

  select * into b from private.paper_scan_batches where id=p_batch_id and test_id=t.id for share;
  if not found then raise exception using errcode='PT404',message='paper_booklet_missing'; end if;
  select * into f from private.paper_test_forms where form_code=p_form_code and test_id=t.id and p_booklet<=copies;
  if not found then raise exception using errcode='PT404',message='paper_booklet_missing'; end if;

  select * into prior from private.test_paper_submissions
    where test_id=t.id and form_code=p_form_code and booklet=p_booklet;
  if p_operation='import' then
    if jsonb_typeof(p_input->'studentId') is distinct from 'string' then
      raise exception using errcode='PT400',message='paper_invalid_request';
    end if;
    reviewed_student:=(p_input->>'studentId')::uuid;
    if jsonb_typeof(p_input->'answers') is distinct from 'array' then
      raise exception using errcode='PT400',message='paper_invalid_answers';
    end if;
    if jsonb_array_length(p_input->'answers') not between 1 and 200 then
      raise exception using errcode='PT400',message='paper_invalid_answers';
    end if;
    -- Service normalizes optional fields. Canonicalize row order and hash the
    -- request without retaining a second copy of the learner's written work.
    select jsonb_agg(value order by value->>'questionId') into answers
      from jsonb_array_elements(p_input->'answers');
    request_hash:=encode(sha256(convert_to(answers::text,'UTF8')),'hex');
    if prior.attempt_id is not null then
      if prior.student_id is distinct from reviewed_student then
        raise exception using errcode='PT409',message='paper_student_match_changed';
      end if;
      if prior.batch_id=p_batch_id and prior.request_sha256=request_hash then
        return jsonb_build_object('studentId',prior.student_id,'attemptId',prior.attempt_id,'alreadyImported',true);
      end if;
      raise exception using errcode='PT409',message='paper_booklet_already_imported';
    end if;
  elsif prior.attempt_id is not null and prior.batch_id=p_batch_id then
    return jsonb_build_object('questions','[]'::jsonb,'imported',true);
  elsif prior.attempt_id is not null then
    raise exception using errcode='PT409',message='paper_booklet_already_imported';
  end if;

  -- Issuance maps portable IDs to response row IDs. Validate text, types,
  -- options, order, keys and grading fields against that immutable form.
  -- Closing a Test or renaming it does not affect the question comparison.
  select jsonb_agg(jsonb_build_object(
      'id',coalesce(k.source_artifact_id,k.artifact_id,k.id),
      'questionType',k.question_type,'text',k.question_text,'options',k.options,
      'points',k.points,'correctOption',k.correct_option,'answerKey',k.answer_key,
      'sampleSolution',k.sample_solution,'responseMaxChars',k.response_max_chars,
      'responseMonospace',k.response_monospace
    ) order by k.position,k.id),
    jsonb_object_agg(coalesce(k.source_artifact_id,k.artifact_id,k.id)::text,k.id)
  into current_questions,question_rows
  from public.test_questions k where k.test_id=t.id;
  if t.status='draft' or current_questions is null or current_questions is distinct from f.source->'questions'
    or question_rows is distinct from f.question_rows then
    raise exception using errcode='PT409',message='paper_form_stale';
  end if;

  if p_operation='review' then
    return jsonb_build_object('imported',false,'questions',(
      select jsonb_agg(jsonb_build_object('id',f.question_rows->>(qj.value->>'id'),'question_text',qj.value->>'text',
        'question_type',qj.value->>'questionType','options',qj.value->'options','points',qj.value->'points',
        'pages',coalesce((
          select jsonb_agg((sheet.value->>'page')::integer order by (sheet.value->>'page')::integer)
          from jsonb_array_elements(f.answer_pages) sheet(value)
          where exists(select 1 from jsonb_array_elements(sheet.value->'regions') region(value)
            where region.value->>'questionId'=qj.value->>'id')
        ),'[]'::jsonb)) order by qj.position)
      from jsonb_array_elements(current_questions) with ordinality qj(value,position)
    ));
  end if;

  -- The existing server projection resolves the entire booklet against these
  -- exact observations, review version and roster. The client supplies none
  -- of the witness. Lock the chosen enrollment against concurrent removal.
  if (p_input->>'version')::integer is distinct from b.version then
    raise exception using errcode='PT409',message='paper_review_stale';
  end if;
  if jsonb_typeof(p_input->'witness') is distinct from 'object' then
    raise exception using errcode='PT409',message='paper_booklet_unresolved';
  end if;
  student:=(p_input->'witness'->>'studentId')::uuid;
  if student is distinct from reviewed_student then
    raise exception using errcode='PT409',message='paper_student_match_changed';
  end if;
  perform 1 from public.classroom_enrollments where classroom_id=c.id and student_id=student for share;
  if not found then raise exception using errcode='PT409',message='paper_review_stale'; end if;
  select coalesce(jsonb_agg(jsonb_build_object('id',e.student_id,'name',
    btrim(regexp_replace(concat_ws(' ',sp.first_name,sp.last_name),'\s+',' ','g'))) order by e.student_id),'[]'::jsonb)
  into roster
  from public.classroom_enrollments e join public.users u on u.id=e.student_id
  left join public.student_profiles sp on sp.user_id=e.student_id where e.classroom_id=c.id;
  if roster is distinct from p_input->'witness'->'roster' then
    raise exception using errcode='PT409',message='paper_review_stale';
  end if;
  select array_agg(value::integer order by position) into pages
    from jsonb_array_elements_text(p_input->'witness'->'pageOrdinals') with ordinality p(value,position);
  if coalesce(cardinality(pages),0) not between 1 and jsonb_array_length(f.answer_pages)
    or (select count(distinct ordinal) from unnest(pages) ordinal)<>cardinality(pages)
    or exists(select 1 from unnest(pages) ordinal where ordinal not between 1 and jsonb_array_length(b.pages)) then
    raise exception using errcode='PT409',message='paper_booklet_unresolved';
  end if;

  if exists(select 1 from public.test_attempts where test_id=t.id and student_id=student)
    or exists(select 1 from public.test_responses where test_id=t.id and student_id=student) then
    raise exception using errcode='PT409',message='paper_student_has_work';
  end if;
  if jsonb_array_length(answers) <> jsonb_array_length(current_questions) or
    (select count(distinct value->>'questionId') from jsonb_array_elements(answers)) <> jsonb_array_length(answers) then
    raise exception using errcode='PT400',message='paper_invalid_questions';
  end if;

  insert into public.test_attempts(test_id,student_id,is_submitted,submitted_at)
    values(t.id,student,true,submitted_at) returning id into attempt;
  insert into private.test_paper_submissions(attempt_id,test_id,student_id,batch_id,form_code,booklet,page_ordinals,request_sha256)
    values(attempt,t.id,student,b.id,f.form_code,p_booklet,pages,request_hash);
  previous_import_context:=current_setting('pika.test_paper_import',true);
  perform set_config('pika.test_paper_import',p_test_id::text,true);

  for item in select value from jsonb_array_elements(answers) loop
    select * into q from public.test_questions where test_id=t.id and id=(item->>'questionId')::uuid;
    if not found then raise exception using errcode='PT400',message='paper_invalid_questions'; end if;

    if coalesce(jsonb_typeof(item->'responseText'),'null') not in ('string','null')
      or coalesce(jsonb_typeof(item->'selectedOption'),'null') not in ('number','null')
      or coalesce(jsonb_typeof(item->'score'),'null') not in ('number','null')
      or coalesce(jsonb_typeof(item->'feedback'),'null') not in ('string','null') then
      raise exception using errcode='PT400',message='paper_invalid_answers';
    end if;
    response_text_value:=item->>'responseText';
    response_option:=(item->>'selectedOption')::integer;
    response_score:=(item->>'score')::numeric;
    response_feedback:=nullif(btrim(item->>'feedback'),'');
    if char_length(response_feedback)>10000 then raise exception using errcode='PT400',message='paper_invalid_answers'; end if;

    if q.question_type='multiple_choice' then
      if not (item ? 'selectedOption') or response_text_value is not null or (response_option is not null and
        (response_option < 0 or response_option>=jsonb_array_length(q.options))) then
        raise exception using errcode='PT400',message='paper_invalid_answers';
      end if;
      response_score:=case when response_option=q.correct_option then q.points else 0 end;
      if response_option is not null then
        response_snapshot:=response_snapshot||jsonb_build_object(q.id::text,jsonb_build_object('selected_option',response_option));
      end if;
    elsif q.question_type='open_response' then
      response_text_value:=coalesce(response_text_value,'');
      if response_option is not null or char_length(response_text_value)>coalesce(q.response_max_chars,5000)
        or response_score<0 or response_score>q.points or (response_score is not null and response_score<>round(response_score,2)) then
        raise exception using errcode='PT400',message='paper_invalid_answers';
      end if;
      if response_text_value<>'' then
        response_snapshot:=response_snapshot||jsonb_build_object(q.id::text,jsonb_build_object('response_text',response_text_value));
      end if;
    else
      raise exception using errcode='PT400',message='paper_invalid_answers';
    end if;

    insert into public.test_responses(test_id,question_id,student_id,selected_option,response_text,score,feedback,graded_at,graded_by,submitted_at)
      values(t.id,q.id,student,response_option,response_text_value,response_score,response_feedback,
        case when response_score is not null then submitted_at end,
        case when q.question_type='open_response' and response_score is not null then p_actor_id end,
        submitted_at);
  end loop;
  perform set_config('pika.test_paper_import',coalesce(previous_import_context,''),true);
  update public.test_attempts set responses=response_snapshot where id=attempt;
  update public.tests set questions_locked_at=submitted_at where id=t.id and questions_locked_at is null;

  return jsonb_build_object('studentId',student,'attemptId',attempt,'alreadyImported',false);
exception
  when invalid_text_representation or numeric_value_out_of_range then
    raise exception using errcode='PT400',message='paper_invalid_answers';
  when unique_violation then
    raise exception using errcode='PT409',message='paper_student_has_work';
end;
$$;
revoke all on function public.paper_test_booklet_import_v1(uuid,text,uuid,uuid,text,integer,text,jsonb) from public,anon,authenticated;
grant execute on function public.paper_test_booklet_import_v1(uuid,text,uuid,uuid,text,integer,text,jsonb) to service_role;
commit;
