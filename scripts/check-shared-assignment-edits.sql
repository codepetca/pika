-- Synthetic fixture for an owned disposable replay only.
\set ON_ERROR_STOP on
begin;
set local plpgsql.check_asserts = on;

create function pg_temp.expect_rejection(actor uuid, source_id uuid, payload jsonb, expected text default 'PT409')
returns void language plpgsql as $$
begin
  perform public.share_assignment_edit(actor, source_id, payload);
  raise exception 'Unexpected shared assignment success';
exception when sqlstate 'PT400' or sqlstate 'PT409' or sqlstate '22023' then
  if sqlstate <> expected then raise; end if;
end;
$$;
grant execute on function pg_temp.expect_rejection(uuid,uuid,jsonb,text) to service_role;

do $proof$
declare
  fn constant regprocedure := 'public.share_assignment_edit(uuid,uuid,jsonb)';
  owner_id uuid := gen_random_uuid();
  learner uuid := gen_random_uuid();
  blueprint uuid := gen_random_uuid();
  version_id uuid := gen_random_uuid();
  artifact uuid := gen_random_uuid();
  room3 uuid := gen_random_uuid();
  room5 uuid := gen_random_uuid();
  room6 uuid := gen_random_uuid();
  a3 uuid := gen_random_uuid();
  a5 uuid := gen_random_uuid();
  a6 uuid := gen_random_uuid();
  req5 uuid := gen_random_uuid();
  doc5 uuid := gen_random_uuid();
  rev uuid := gen_random_uuid();
  draft jsonb := '{"title":"Edited"}';
  preview jsonb := '{"action":"preview"}';
  snapshot jsonb;
  original jsonb;
  request jsonb;
  follow_up jsonb;
  result jsonb;
  student_content jsonb := '{"type":"doc","content":[{"type":"paragraph","content":[{"type":"text","text":"private student work"}]}]}';
begin
  assert has_function_privilege('service_role', fn, 'execute');
  assert not has_function_privilege('anon', fn, 'execute');
  assert not has_function_privilege('authenticated', fn, 'execute');

  insert into public.users(id,email,role) values
    (owner_id,'owner-366@example.invalid','teacher'),(learner,'student-366@example.invalid','student');
  perform public.set_effective_feature_entitlement_v1(gen_random_uuid(),owner_id,'classrooms.create','manual',
    true,clock_timestamp(),null,10,'test:share','assignment_rollback',coalesce((
      select revision from public.effective_feature_entitlements
      where subject_user_id = owner_id and feature_key = 'classrooms.create'),0));
  insert into public.course_blueprints(id,teacher_id,title) values (blueprint,owner_id,'Synthetic course');
  insert into public.course_blueprint_versions(id,course_blueprint_id,version_number,source_draft_revision,snapshot_json,snapshot_sha256,created_by)
    select version_id,id,1,content_revision,'{}',repeat('a',64),teacher_id from public.course_blueprints where id = blueprint;
  insert into public.classrooms(id,teacher_id,title,class_code,start_date,end_date,source_blueprint_id,source_blueprint_version_id)
    select room,owner_id,label,code,'2030-01-01','2030-06-30',blueprint,version_id
    from (values (room3,'P3','SEC3663'),(room5,'P5','SEC3665'),(room6,'P6','SEC3666')) as rooms(room,label,code);
  insert into public.assignments(id,classroom_id,created_by,title,description,due_at,is_draft,source_artifact_id,source_blueprint_version_id)
    values (a3,room3,owner_id,'Original','','2030-02-01T14:00Z',false,artifact,version_id),
      (a5,room5,owner_id,'Original','','2030-02-02T14:00Z',false,artifact,version_id),
      (a6,room6,owner_id,'Original','','2030-02-03T14:00Z',true,artifact,version_id);
  insert into public.assignment_submission_requirements(id,assignment_id,type,label) values (req5,a5,'link','Local link');
  insert into public.classroom_enrollments(classroom_id,student_id) values (room5,learner);
  insert into public.assignment_docs(id,assignment_id,student_id,content) values (doc5,a5,learner,student_content);
  insert into public.assignment_submission_artifacts(assignment_doc_id,requirement_id,student_id,type,url)
    values (doc5,req5,learner,'link','https://example.invalid/private');

  assert public.share_assignment_edit(learner,a3,preview) = '{"source":null,"targets":[]}'::jsonb;
  assert public.share_assignment_edit(owner_id,a6,preview) = '{"source":null,"targets":[]}'::jsonb;
  update public.classrooms set start_date = '2031-01-01', end_date = '2031-06-30' where id = room6;
  assert jsonb_array_length(public.share_assignment_edit(owner_id,a3,preview)->'targets') = 1;
  update public.classrooms set start_date = '2030-01-01', end_date = '2030-06-30' where id = room6;
  update public.assignments set source_artifact_id = gen_random_uuid() where id = a6;
  assert jsonb_array_length(public.share_assignment_edit(owner_id,a3,preview)->'targets') = 1;
  update public.assignments set source_artifact_id = artifact where id = a6;
  insert into private.billing_assignment_release_intents(assignment_id,classroom_id,subject_user_id,scheduled_for)
    values (a6,room6,owner_id,clock_timestamp()+interval '1 hour');
  assert jsonb_array_length(public.share_assignment_edit(owner_id,a3,preview)->'targets') = 1;
  update private.billing_assignment_release_intents set state = 'cancelled', processed_at = clock_timestamp() where assignment_id = a6;

  set local role service_role;
  perform public.save_classwork_authoring_draft(owner_id,room3,'assignment',a3,rev,draft,
    public.read_classwork_authoring_draft(owner_id,room3,'assignment',a3)->>'sourceRevision');
  snapshot := public.share_assignment_edit(owner_id,a3,preview);
  assert snapshot#>>'{source,hasDraft}' = 'true' and snapshot#>>'{source,locked}' = 'false';
  assert snapshot#>>'{targets,0,item,id}' = a5::text and snapshot#>>'{targets,1,item,id}' = a6::text;
  assert snapshot#>>'{targets,0,total}' = '1' and snapshot#>>'{targets,0,submitted}' = '0';
  assert snapshot::text !~ 'student_id|private student work|example.invalid|SEC366|Edited';
  assert position(learner::text in snapshot::text) = 0;
  original := snapshot#>'{targets,0,item}';
  request := jsonb_build_object('action','apply','sourceRevision',snapshot#>>'{source,sourceRevision}',
    'draftRevision',rev,'sourceProjection',jsonb_build_object('source',draft,'values',draft),
    'targets',jsonb_build_array(
      jsonb_build_object('targetId',a6,'targetRevision',snapshot#>>'{targets,1,sourceRevision}','targetProjection',draft),
      jsonb_build_object('targetId',a5,'targetRevision',snapshot#>>'{targets,0,sourceRevision}',
        'targetProjection',draft || jsonb_build_object('submission_requirements',jsonb_build_array(
          jsonb_build_object('id',req5,'type','link','label','Shared link'))))));
  perform pg_temp.expect_rejection(learner,a3,request);
  perform pg_temp.expect_rejection(owner_id,a3,jsonb_set(request,'{sourceRevision}','"stale"'));
  perform pg_temp.expect_rejection(owner_id,a3,jsonb_set(request,'{targets,1,targetRevision}','"stale"'));
  perform pg_temp.expect_rejection(owner_id,a3,jsonb_set(request,'{draftRevision}',to_jsonb(gen_random_uuid())));
  perform pg_temp.expect_rejection(owner_id,a3,jsonb_set(request,'{targets,1,targetProjection,due_at}','"2030-01-01"'),'PT400');
  perform pg_temp.expect_rejection(owner_id,a3,jsonb_set(request,'{targets,1,targetProjection,submission_requirements}','[]'));
  perform pg_temp.expect_rejection(owner_id,a3,jsonb_set(request,'{targets,1,targetProjection,submission_requirements,0,id}',
    to_jsonb(gen_random_uuid())),'PT400');

  -- Private target work appearing after preview blocks the entire batch.
  perform public.save_classwork_authoring_draft(owner_id,room5,'assignment',a5,rev,'{"title":"Private"}',
    snapshot#>>'{targets,0,sourceRevision}');
  perform pg_temp.expect_rejection(owner_id,a3,request);
  assert public.share_assignment_edit(owner_id,a3,preview)#>>'{targets,0,hasDraft}' = 'true';
  perform public.apply_classwork_authoring_draft(owner_id,room5,'assignment',a5,rev,false,'{}',true);
  assert public.share_assignment_edit(owner_id,a3,preview) = snapshot;

  result := public.share_assignment_edit(owner_id,a3,request);
  assert result#>>'{source,item,title}' = 'Edited';
  snapshot := public.share_assignment_edit(owner_id,a3,preview);
  assert snapshot#>>'{source,hasDraft}' = 'false' and snapshot#>>'{source,sourceRevision}' = result#>>'{source,sourceRevision}';
  assert snapshot#>>'{targets,1,item,title}' = 'Edited' and snapshot#>>'{targets,1,item,is_draft}' = 'true';
  assert snapshot#>>'{targets,0,item,submission_requirements,0,id}' = req5::text;
  assert snapshot#>>'{targets,0,item,submission_requirements,0,label}' = 'Shared link';
  assert (snapshot#>'{targets,0,item}') - array['updated_at','submission_requirements'] =
    jsonb_set(original,'{title}','"Edited"') - array['updated_at','submission_requirements'];

  -- A submission after confirmation invalidates the write even though neither
  -- assignment revision changed. Unsubmission clears live flags, not history.
  rev := gen_random_uuid();
  draft := '{"title":"Later edit"}';
  perform public.save_classwork_authoring_draft(owner_id,room3,'assignment',a3,rev,draft,snapshot#>>'{source,sourceRevision}');
  request := jsonb_build_object('action','apply','sourceRevision',snapshot#>>'{source,sourceRevision}',
    'draftRevision',rev,'sourceProjection',jsonb_build_object('source',draft,'values',draft),
    'targets',jsonb_build_array(jsonb_build_object('targetId',a5,
      'targetRevision',snapshot#>>'{targets,0,sourceRevision}','targetProjection',draft)));
  follow_up := jsonb_build_object('action','follow_up','sourceRevision',snapshot#>>'{source,sourceRevision}',
    'targetId',a5,'targetRevision',snapshot#>>'{targets,0,sourceRevision}','requestId',gen_random_uuid(),
    'targetProjection','{"title":"Follow-up","description":"","instructions_markdown":"","rich_instructions":{"type":"doc","content":[]},"submission_requirements":[{"type":"link","label":"New link"}]}'::jsonb);
  perform pg_temp.expect_rejection(owner_id,a3,follow_up);
  reset role;
  result := public.submit_assignment_doc_atomic(a5,learner,student_content,
    (select updated_at from public.assignment_docs where id = doc5),3,20);
  assert result->>'ok' = 'true';
  assert public.share_assignment_edit(owner_id,a3,preview)#>>'{targets,0,submitted}' = '1';
  perform pg_temp.expect_rejection(owner_id,a3,request);
  assert public.unsubmit_assignment_doc_atomic(a5,learner)->>'ok' = 'true';
  perform pg_temp.expect_rejection(owner_id,a3,request);
  snapshot := public.share_assignment_edit(owner_id,a3,preview);
  assert snapshot#>>'{targets,0,submitted}' = '0' and snapshot#>>'{targets,0,locked}' = 'true';
  assert public.share_assignment_edit(owner_id,a5,preview)#>>'{source,locked}' = 'true';

  perform pg_temp.expect_rejection(owner_id,a3,follow_up - 'requestId','PT400');
  perform pg_temp.expect_rejection(owner_id,a3,follow_up - 'targetProjection','PT400');
  perform pg_temp.expect_rejection(owner_id,a3,follow_up #- '{targetProjection,title}','22023');
  result := public.share_assignment_edit(owner_id,a3,follow_up);
  assert result = public.share_assignment_edit(owner_id,a3,follow_up);
  -- The receipt names the first saved draft, even if a retry carries edits.
  assert result = public.share_assignment_edit(owner_id,a3,jsonb_set(follow_up,'{targetProjection,title}','"Changed"'));
  assert result#>>'{target,item,title}' = 'Follow-up';
  assert result#>>'{target,item,classroom_id}' = room5::text and result#>>'{target,item,id}' <> a5::text;
  assert result#>>'{target,item,is_draft}' = 'true' and result#>'{target,item,released_at}' = 'null'::jsonb;
  assert result#>>'{target,item,submission_requirements,0,id}' <> req5::text;
  -- A retry must not grant an editor the revision of a later manual change.
  perform public.save_classwork_authoring_draft(owner_id,room5,'assignment',(result#>>'{target,item,id}')::uuid,
    gen_random_uuid(),'{"title":"Manual change"}',result#>>'{target,sourceRevision}',null,true,'{"title":"Manual change"}');
  perform pg_temp.expect_rejection(owner_id,a3,follow_up);
  assert (select count(*) from public.assignments where classroom_id = room5) = 2;
  assert public.share_assignment_edit(owner_id,a3,preview) = snapshot;
  assert (select content = student_content from public.assignment_docs where id = doc5);
  assert exists (select 1 from public.assignment_submission_artifacts where requirement_id = req5);
  raise notice 'PASS shared assignment edits, protected submissions and independent follow-up drafts';
end;
$proof$;
rollback;
