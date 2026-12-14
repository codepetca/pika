-- Use the immutable issued Test for paper grading. Existing receipts,
-- attempts, online questions and marks are never rewritten by this migration.
begin;

create or replace function public.paper_test_booklet_import_v1(
  p_actor_id uuid,p_actor_mode text,p_test_id uuid,p_batch_id uuid,
  p_form_code text,p_booklet integer,p_operation text,p_input jsonb default '{}'
) returns jsonb language plpgsql security definer set search_path='' as $$
declare
  t public.tests;
  c public.classrooms;
  b private.paper_scan_batches;
  f private.paper_test_forms;
  prior private.test_paper_submissions;
  printed jsonb;
  live_questions jsonb;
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

  -- The form was verified at issuance. The live rows are now only the
  -- destination for a future approval. Keep order and identity unambiguous.
  if p_operation='import' then
    perform 1 from public.test_questions where test_id=t.id order by id for share;
  end if;
  select jsonb_agg(jsonb_build_object(
      'id',coalesce(k.source_artifact_id,k.artifact_id,k.id),
      'questionType',k.question_type,'text',k.question_text,'options',k.options,
      'points',k.points,'correctOption',k.correct_option,'answerKey',k.answer_key,
      'sampleSolution',k.sample_solution,'responseMaxChars',k.response_max_chars,
      'responseMonospace',k.response_monospace
    ) order by k.position,k.id),
    jsonb_object_agg(coalesce(k.source_artifact_id,k.artifact_id,k.id)::text,k.id)
  into live_questions,question_rows
  from public.test_questions k where k.test_id=t.id;
  if t.status='draft' or live_questions is null
    or f.source->>'testId' is distinct from t.id::text
    or f.source->>'classroomId' is distinct from c.id::text
    or question_rows is distinct from f.question_rows
    or jsonb_array_length(live_questions) is distinct from jsonb_array_length(f.source->'questions')
    or exists (
      select 1 from jsonb_array_elements(live_questions) with ordinality l(q,n)
      cross join lateral (select f.source->'questions'->(l.n::int-1) as q) issued
      where l.q->'id' is distinct from issued.q->'id'
         or l.q->'questionType' is distinct from issued.q->'questionType'
    ) then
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
      from jsonb_array_elements(f.source->'questions') with ordinality qj(value,position)
    ));
  end if;

  -- A grade participates in the same totals, answer indices and future
  -- marking as online responses. Do not silently combine incompatible keys,
  -- weights, limits, rubrics or choice orders. Whole-option Markdown code
  -- spans are presentation only. Never normalize ticks within a code literal.
  if exists (
    select 1 from jsonb_array_elements(live_questions) with ordinality l(q,n)
    cross join lateral (select f.source->'questions'->(l.n::int-1) as q) issued
    where (l.q - 'text' - 'options') is distinct from (issued.q - 'text' - 'options')
       or jsonb_array_length(l.q->'options') <> jsonb_array_length(issued.q->'options')
       or exists (
         select 1 from jsonb_array_elements_text(l.q->'options') with ordinality opt(label,idx)
         where regexp_replace(opt.label, '^`([^`]+)`$', '\1')
           is distinct from regexp_replace(issued.q->'options'->>(opt.idx::int-1), '^`([^`]+)`$', '\1')
       )
  ) then
    raise exception using errcode='PT409',message='paper_form_stale';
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
  if jsonb_array_length(answers) <> jsonb_array_length(f.source->'questions') or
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
    select value into printed from jsonb_array_elements(f.source->'questions')
      where f.question_rows->>(value->>'id')=item->>'questionId';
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

    if printed->>'questionType'='multiple_choice' then
      if not (item ? 'selectedOption') or response_text_value is not null or (response_option is not null and
        (response_option < 0 or response_option>=jsonb_array_length(printed->'options'))) then
        raise exception using errcode='PT400',message='paper_invalid_answers';
      end if;
      response_score:=case when response_option=(printed->>'correctOption')::integer then (printed->>'points')::numeric else 0 end;
      if response_option is not null then
        response_snapshot:=response_snapshot||jsonb_build_object((item->>'questionId')::uuid::text,jsonb_build_object('selected_option',response_option));
      end if;
    elsif printed->>'questionType'='open_response' then
      response_text_value:=coalesce(response_text_value,'');
      if response_option is not null or char_length(response_text_value)>coalesce((printed->>'responseMaxChars')::integer,5000)
        or response_score<0 or response_score>(printed->>'points')::numeric or (response_score is not null and response_score<>round(response_score,2)) then
        raise exception using errcode='PT400',message='paper_invalid_answers';
      end if;
      if response_text_value<>'' then
        response_snapshot:=response_snapshot||jsonb_build_object((item->>'questionId')::uuid::text,jsonb_build_object('response_text',response_text_value));
      end if;
    else
      raise exception using errcode='PT400',message='paper_invalid_answers';
    end if;

    insert into public.test_responses(test_id,question_id,student_id,selected_option,response_text,score,feedback,graded_at,graded_by,submitted_at)
      values(t.id,(item->>'questionId')::uuid,student,response_option,response_text_value,response_score,response_feedback,
        case when response_score is not null then submitted_at end,
        case when printed->>'questionType'='open_response' and response_score is not null then p_actor_id end,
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

create or replace function public.paper_writing_review_v1(
  p_actor_id uuid, p_actor_mode text, p_test_id uuid, p_batch_id uuid,
  p_form_code text, p_booklet integer, p_question_id uuid, p_student_id uuid,
  p_version integer, p_operation text, p_input jsonb default '{}'
) returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  reviewed jsonb;
  snapshot jsonb;
  key_hash text := p_input->>'fingerprint';
  token uuid := (p_input->>'lease')::uuid;
  draft private.paper_writing_drafts;
begin
  reviewed := public.paper_test_booklet_import_v1(
    p_actor_id,p_actor_mode,p_test_id,p_batch_id,p_form_code,p_booklet,'review','{}');
  if reviewed->>'imported' is distinct from 'false' or not exists (
    select 1 from private.paper_scan_batches b
      join public.tests t on t.id=b.test_id
      join public.classroom_enrollments e on e.classroom_id=t.classroom_id
    where b.id=p_batch_id and b.test_id=p_test_id and b.version=p_version and e.student_id=p_student_id
  ) then
    raise exception using errcode='PT409',message='paper_review_stale';
  end if;
  -- The source, lease fingerprint and finish comparison all use exactly
  -- the question and grading instructions attached to the printed region.
  select jsonb_build_object('classroomId',f.source->'classroomId','testTitle',f.source->'title',
    'questionText',q->'text','maxPoints',q->'points','answerKey',q->'answerKey',
    'sampleSolution',q->'sampleSolution','responseMonospace',q->'responseMonospace',
    'responseMaxChars',q->'responseMaxChars','regions',(
      select jsonb_agg(jsonb_build_object('page',sheet->'page','x',r->'x','y',r->'y',
        'width',r->'width','height',r->'height','firstLine',r->'firstLine','lineCount',r->'lineCount')
        order by (sheet->>'page')::integer)
      from jsonb_array_elements(f.answer_pages) sheet, jsonb_array_elements(sheet->'regions') r
      where r->>'kind'='written' and r->>'questionId'=q->>'id'
    )) into snapshot
  from private.paper_test_forms f cross join lateral jsonb_array_elements(f.source->'questions') q
  where f.test_id=p_test_id and f.form_code=p_form_code
    and f.question_rows->>(q->>'id')=p_question_id::text and q->>'questionType'='open_response';
  if snapshot is null or jsonb_typeof(snapshot->'regions') is distinct from 'array' then
    raise exception using errcode='PT409',message='paper_writing_unavailable';
  end if;
  if p_operation='source' then return snapshot; end if;
  if key_hash is null or key_hash !~ '^[0-9a-f]{64}$' or token is null
     or snapshot is distinct from p_input->'snapshot' then
    raise exception using errcode='PT409',message='paper_review_stale';
  end if;
  if p_operation='claim' then
    insert into private.paper_writing_drafts as d(batch_id,fingerprint,lease)
      values(p_batch_id,key_hash,token)
      on conflict(batch_id,fingerprint) do update set lease=excluded.lease, started_at=clock_timestamp()
      where d.suggestion is null and d.started_at < clock_timestamp() - interval '6 minutes'
      returning * into draft;
    if found then return jsonb_build_object('claimed',true); end if;
    select * into draft from private.paper_writing_drafts where batch_id=p_batch_id and fingerprint=key_hash;
    if draft.suggestion is not null then return jsonb_build_object('suggestion',draft.suggestion); end if;
    raise exception using errcode='PT409',message='paper_writing_busy';
  elsif p_operation='finish' and jsonb_typeof(p_input->'suggestion')='object' then
    update private.paper_writing_drafts set suggestion=p_input->'suggestion'
      where batch_id=p_batch_id and fingerprint=key_hash and lease=token and suggestion is null;
    if found then return '{"saved":true}'::jsonb; end if;
  elsif p_operation='release' then
    delete from private.paper_writing_drafts where batch_id=p_batch_id and fingerprint=key_hash
      and lease=token and suggestion is null;
    return '{"released":true}'::jsonb;
  end if;
  raise exception using errcode='PT409',message='paper_review_stale';
end;
$$;
revoke all on function public.paper_writing_review_v1(uuid,text,uuid,uuid,text,integer,uuid,uuid,integer,text,jsonb)
  from public, anon, authenticated;
grant execute on function public.paper_writing_review_v1(uuid,text,uuid,uuid,text,integer,uuid,uuid,integer,text,jsonb)
  to service_role;

-- Only the existing full, returned review path may request this projection.
-- Neither the grading rubric nor the private form or row mapping is returned.
create function public.paper_returned_questions_v1(
  p_actor_id uuid, p_actor_mode text, p_test_id uuid, p_attempt_id uuid
) returns jsonb language plpgsql security definer set search_path='' as $$
declare
  questions jsonb;
begin
  if public.paper_test_review_v1(p_actor_id,p_test_id,p_actor_mode,'student',
      p_expected_attempt_id=>p_attempt_id,p_require_return=>true)->>'mode' is distinct from 'review' then
    raise exception using errcode='PT409',message='paper_review_stale';
  end if;
  select jsonb_agg(jsonb_build_object('question_id',f.question_rows->>(q.value->>'id'),
      'question_text',q.value->'text','options',q.value->'options') order by q.n)
    into questions from private.test_paper_submissions s
    join private.paper_test_forms f on f.test_id=s.test_id and f.form_code=s.form_code
    cross join lateral jsonb_array_elements(f.source->'questions') with ordinality q(value,n)
    where s.student_id=p_actor_id and s.test_id=p_test_id and s.attempt_id=p_attempt_id;
  if questions is null then raise exception using errcode='PT409',message='paper_review_stale'; end if;
  return questions;
end;
$$;
revoke all on function public.paper_returned_questions_v1(uuid,text,uuid,uuid) from public,anon,authenticated;
grant execute on function public.paper_returned_questions_v1(uuid,text,uuid,uuid) to service_role;

commit;
