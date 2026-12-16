begin;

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
  -- The matched teacher inspector needs the issued choice key by stable row id.
  -- Keep this out of the general booklet review and student projections.
  if p_operation='choice_keys' then
    return (select coalesce(jsonb_object_agg(f.question_rows->>(q->>'id'),q->'correctOption'),'{}'::jsonb)
      from private.paper_test_forms f cross join lateral jsonb_array_elements(f.source->'questions') q
      where f.test_id=p_test_id and f.form_code=p_form_code and q->>'questionType'='multiple_choice');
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
  -- Opening a student never takes a lease or initiates a provider request.
  if p_operation='lookup' then
    select * into draft from private.paper_writing_drafts where batch_id=p_batch_id and fingerprint=key_hash;
    if draft.suggestion is not null then return jsonb_build_object('suggestion',draft.suggestion); end if;
    return '{"missing":true}'::jsonb;
  elsif p_operation='claim' then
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

create or replace function public.paper_scan_intake_v1(p_actor_id uuid,p_actor_mode text,p_test_id uuid,p_operation text,p_input jsonb default '{}')
returns jsonb language plpgsql security definer set search_path='' as $$
declare
 t public.tests; c public.classrooms; b private.paper_scan_batches;
 binding jsonb; questions jsonb; receipt jsonb; paper_attempt uuid;
begin
 -- The existing importer locks the Test FOR NO KEY UPDATE through commit.
 -- Scan writes take FOR SHARE on the same Test. While still holding the lock,
 -- reject any change to the reviewed batch set and roll back the entire write.
 -- Exact retries already have a receipt and must not require a new review.
 if p_operation='grading_import' then
   receipt:=public.paper_test_booklet_import_v1(p_actor_id,p_actor_mode,p_test_id,
     (p_input->>'batchId')::uuid,p_input->>'form',(p_input->>'booklet')::integer,'import',p_input->'submission');
   if receipt->>'alreadyImported' is distinct from 'true' and p_input->'batchVersions' is distinct from
     (select jsonb_object_agg(x.id::text,x.version) from private.paper_scan_batches x where x.test_id=p_test_id)
   then raise exception using errcode='PT409',message='paper_review_stale'; end if;
   return receipt;
 end if;
 -- Explicit grading reads must not advance the managed storage writer
 -- revision or take the intake writer locks. Legacy operations fall through.
 if p_operation in ('grading_index','grading_context','grading_batch','teacher_labels') then
   if p_actor_id is null or p_actor_mode is null or p_actor_mode not in ('existing','shared') or p_test_id is null then
     raise exception using errcode='PT400',message='Invalid scan request';
   end if;
   select x.* into t from public.tests x where x.id=p_test_id for share;
   select x.* into c from public.classrooms x where x.id=t.classroom_id for share;
   if t.id is null or c.teacher_id is distinct from p_actor_id or
      ((c.archived_at is not null or t.blueprint_archived_at is not null) and p_operation<>'teacher_labels') then
     raise exception using errcode='PT403',message='Test unavailable'; end if;
   perform 1 from public.users where id=p_actor_id and (p_actor_mode='shared' or role='teacher') for share;
   if not found then raise exception using errcode='PT403',message='Test unavailable'; end if;
   if exists(select 1 from public.student_purge_fences where classroom_id=c.id)
     or exists(select 1 from public.classroom_purge_fences where classroom_id=c.id)
     or coalesce(public.is_classroom_archive_maintenance_mode('restore'),false)
     or coalesce(public.is_classroom_archive_maintenance_mode('compaction'),false) then
     raise exception using errcode='PT409',message='Classroom maintenance in progress'; end if;
   if p_operation='teacher_labels' then
     -- Use the current attempt's durable receipt, independently of PDF retention.
     -- Only confirm the absence of a receipt for a retired Blueprint Test.
     if not exists(select 1 from public.classroom_enrollments where classroom_id=c.id
       and student_id=(p_input->>'studentId')::uuid) then
       raise exception using errcode='PT403',message='Test unavailable'; end if;
     select s.attempt_id into paper_attempt from private.test_paper_submissions s
       join public.test_attempts a on a.id=s.attempt_id and a.test_id=s.test_id and a.student_id=s.student_id
       where s.student_id=(p_input->>'studentId')::uuid and s.test_id=t.id;
     -- A classroom owner can still review online results in an archive.
     -- Never return a paper receipt, label or scan there.
     if paper_attempt is not null and (c.archived_at is not null or t.blueprint_archived_at is not null) then
       raise exception using errcode='PT403',message='Test unavailable'; end if;
     -- The Test lock serializes with deletion and paper import. Compare the
     -- response identity set before returning either online or paper metadata.
     if p_input ? 'responseSet' and p_input->>'responseSet' is distinct from (
       select encode(sha256(convert_to(coalesce(string_agg(r.id::text,',' order by r.id),''),'UTF8')),'hex')
       from public.test_responses r where r.test_id=t.id and r.student_id=(p_input->>'studentId')::uuid
     ) then raise exception using errcode='PT409',message='paper_results_changed'; end if;
     if p_input ? 'attemptId' and paper_attempt is distinct from (p_input->>'attemptId')::uuid then
       raise exception using errcode='PT409',message='paper_review_stale'; end if;
     if paper_attempt is null then return jsonb_build_object('paper',false); end if;
     binding:=public.paper_test_submission_scan_v1(t.id,(p_input->>'studentId')::uuid,p_actor_id,p_actor_mode,'teacher');
     if binding is not null and binding->>'attemptId' is distinct from paper_attempt::text then
       raise exception using errcode='PT409',message='paper_review_stale'; end if;
     select jsonb_agg(jsonb_build_object('question_id',f.question_rows->>(q.value->>'id'),
        'question_text',q.value->'text','options',q.value->'options') order by q.n)
       into questions from private.test_paper_submissions s
       join private.paper_test_forms f on f.test_id=s.test_id and f.form_code=s.form_code
       cross join lateral jsonb_array_elements(f.source->'questions') with ordinality q(value,n)
       where s.student_id=(p_input->>'studentId')::uuid and s.test_id=t.id and s.attempt_id=paper_attempt;
     if questions is null then raise exception using errcode='PT409',message='paper_review_stale'; end if;
     return jsonb_build_object('paper',true,'questions',questions,'attempt_id',paper_attempt,
       'page_count',coalesce(jsonb_array_length(binding->'pageOrdinals'),0));
   end if;
   if p_operation='grading_batch' then
     select * into b from private.paper_scan_batches where test_id=t.id and id=(p_input->>'batchId')::uuid;
     if not found then raise exception using errcode='PT404',message='Scan batch unavailable'; end if;
     return private.paper_scan_batch_json_v1(b);
   end if;
   return jsonb_build_object('forms',coalesce((select jsonb_agg(jsonb_build_object('code',form_code,'copies',copies,'pageCount',jsonb_array_length(answer_pages)) order by issued_at,form_code) from private.paper_test_forms where test_id=t.id),'[]'::jsonb),
     'roster',coalesce((select jsonb_agg(jsonb_strip_nulls(jsonb_build_object('id',r.student_id,'name',r.name,
       'label',case when r.name='' or r.same_name_count>1 then coalesce(nullif(r.name,''),'Unnamed student')||' ('||r.email||')' else null end)) order by r.student_id)
       from (select e.student_id,u.email,btrim(regexp_replace(concat_ws(' ',p.first_name,p.last_name),'\s+',' ','g')) as name,
         count(*) over(partition by lower(regexp_replace(btrim(concat_ws(' ',p.first_name,p.last_name)),'\s+',' ','g'))) as same_name_count
         from public.classroom_enrollments e join public.users u on u.id=e.student_id
         left join public.student_profiles p on p.user_id=e.student_id where e.classroom_id=c.id) r),'[]'::jsonb),
     'batches',case when p_operation='grading_index' then coalesce((
       select jsonb_agg(private.paper_scan_batch_json_v1(x) - 'storagePath' - 'sha256' - 'createdAt' - 'updatedAt' - 'pageCount'
         order by x.created_at,x.id) from private.paper_scan_batches x where x.test_id=t.id
     ),'[]'::jsonb) else coalesce((
       select jsonb_agg(jsonb_build_object('id',x.id,'sha256',x.sha256,'pageCount',jsonb_array_length(x.pages),
         'version',x.version,'createdAt',x.created_at,'updatedAt',x.updated_at) order by x.created_at,x.id)
       from private.paper_scan_batches x where x.test_id=t.id
     ),'[]'::jsonb) end);
 end if;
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

commit;
