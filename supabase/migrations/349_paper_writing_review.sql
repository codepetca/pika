begin;

-- Pre-submission teacher drafts expire with their scan. Never store another
-- image, an answer key or a roster in this cache. No learner API reads it.
create table private.paper_writing_drafts (
  batch_id uuid not null references private.paper_scan_batches(id) on delete cascade,
  fingerprint text not null check (fingerprint ~ '^[0-9a-f]{64}$'),
  lease uuid not null,
  started_at timestamptz not null default clock_timestamp(),
  suggestion jsonb check (jsonb_typeof(suggestion) = 'object' and octet_length(suggestion::text) <= 100000),
  primary key(batch_id, fingerprint)
);
alter table private.paper_writing_drafts enable row level security;
revoke all on private.paper_writing_drafts from public, anon, authenticated, service_role;

-- Only the server computes the fingerprint after resolving the student and
-- selected pages. Re-use review's authorization, maintenance and key checks
-- before any geometry, cache read or write. Even a cache hit needs live access.
create function public.paper_writing_review_v1(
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
  select jsonb_build_object('classroomId',t.classroom_id,'testTitle',t.title,
    'questionText',q.question_text,'maxPoints',q.points,'answerKey',q.answer_key,
    'sampleSolution',q.sample_solution,'responseMonospace',q.response_monospace,
    'responseMaxChars',q.response_max_chars,'regions',(
      select jsonb_agg(jsonb_build_object('page',sheet->'page','x',r->'x','y',r->'y',
        'width',r->'width','height',r->'height','firstLine',r->'firstLine','lineCount',r->'lineCount')
        order by (sheet->>'page')::integer)
      from jsonb_array_elements(f.answer_pages) sheet, jsonb_array_elements(sheet->'regions') r
      where r->>'kind'='written' and f.question_rows->>(r->>'questionId')=q.id::text
    )) into snapshot
  from private.paper_test_forms f join public.tests t on t.id=f.test_id
    join public.test_questions q on q.test_id=t.id
  where t.id=p_test_id and f.form_code=p_form_code and q.id=p_question_id and q.question_type='open_response';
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

commit;
