-- Rollback-only contracts. Run only inside the governed owned ephemeral full schema.
begin;
set local lock_timeout='2s'; set local statement_timeout='20s';
do $acl$ declare n text; begin
 foreach n in array array['get_assignment_repolight_source_v1','begin_assignment_repolight_run_v1','advance_assignment_repolight_run_v1','read_assignment_repolight_run_v1','import_assignment_repolight_feedback_v1','begin_repolight_subject_erasure_v1','record_repolight_subject_erasure_v1','reserve_repolight_hot_classroom_purge_v1','read_repolight_purge_cleanup_subjects_v1','reserve_repolight_removed_student_cleanup_v1','get_repolight_assignment_delete_context_v1','reserve_repolight_assignment_delete_v1','read_repolight_decommission_subjects_v1','finalize_repolight_assignment_delete_v1','get_repolight_removed_student_cleanup_context_v1','discover_repolight_removed_student_cleanup_groups_v1'] loop
 if not exists(select 1 from pg_proc p join pg_namespace ns on ns.oid=p.pronamespace where ns.nspname='public' and p.proname=n and p.prosecdef and p.proconfig @> array['search_path=""'] and not has_function_privilege('anon',p.oid,'EXECUTE') and not has_function_privilege('authenticated',p.oid,'EXECUTE') and has_function_privilege('service_role',p.oid,'EXECUTE')) then raise exception 'RepoLight RPC ACL differs'; end if; end loop;
 if private.repolight_canonical_json_v1('{"z":1,"aa":[true,null,"q"],"a":{"b":2,"a":1}}') <> '{"a":{"a":1,"b":2},"aa":[true,null,"q"],"z":1}' then raise exception 'Canonical JSON differs from JS fixture'; end if;
end $acl$;
insert into public.users(id,email,role) values
 ('f2930000-0000-4000-8000-000000000001','repolight-owner@example.invalid','student'),
 ('f2930000-0000-4000-8000-000000000002','repolight-student@example.invalid','student'),
 ('f2930000-0000-4000-8000-000000000003','repolight-outsider@example.invalid','teacher');
-- Exercise current ownership independently of the owner's global role. This
-- synthetic creation grant exists only inside this rollback-only fixture.
set local role service_role;
select public.set_effective_feature_entitlement_v1(
 gen_random_uuid(),'f2930000-0000-4000-8000-000000000001',
 'classrooms.create','manual',true,clock_timestamp(),null,2,
 'test:migration-293','repolight_contextual_owner_fixture',
 coalesce((select revision from public.effective_feature_entitlements
  where subject_user_id='f2930000-0000-4000-8000-000000000001'
   and feature_key='classrooms.create'),0)
);
reset role;
insert into public.classrooms(id,teacher_id,title,class_code) values('f2930000-0000-4000-8000-000000000010','f2930000-0000-4000-8000-000000000001','Synthetic RepoLight','R293FX');
insert into public.classroom_enrollments(id,classroom_id,student_id) values('f2930000-0000-4000-8000-000000000011','f2930000-0000-4000-8000-000000000010','f2930000-0000-4000-8000-000000000002');
insert into public.assignments(id,classroom_id,title,description,due_at,created_by,is_draft,released_at) values('f2930000-0000-4000-8000-000000000020','f2930000-0000-4000-8000-000000000010','Synthetic analysis','','2026-10-25T04:00:00Z','f2930000-0000-4000-8000-000000000001',false,'2026-09-01T04:00:00Z');
insert into public.assignments(id,classroom_id,title,description,due_at,created_by,is_draft) values('f2930000-0000-4000-8000-000000000099','f2930000-0000-4000-8000-000000000010','Other teacher-owned assignment','','2026-10-25T04:00:00Z','f2930000-0000-4000-8000-000000000001',true);
insert into public.assignment_docs(id,assignment_id,student_id,repo_url,github_username,score_completion,score_thinking,score_workflow,teacher_feedback_draft) values('f2930000-0000-4000-8000-000000000030','f2930000-0000-4000-8000-000000000020','f2930000-0000-4000-8000-000000000002','https://github.com/example/project.git',null,7,8,9,'Teacher original');
insert into public.assignment_submission_requirements(id,assignment_id,type,label) values('f2930000-0000-4000-8000-000000000080','f2930000-0000-4000-8000-000000000020','link','Non-repository attachment');
insert into public.assignment_submission_artifacts(assignment_doc_id,requirement_id,student_id,type,url) values('f2930000-0000-4000-8000-000000000030','f2930000-0000-4000-8000-000000000080','f2930000-0000-4000-8000-000000000002','link','https://example.invalid/worksheet');
insert into public.classroom_roster(id,classroom_id,email) values('f2930000-0000-4000-8000-000000000082','f2930000-0000-4000-8000-000000000010','repolight-student@example.invalid');
update private.student_provider_cleanup_settings set live_enabled=true,eligible_after='2026-01-01T00:00:00Z' where singleton;
update private.repolight_settings set enabled=true where singleton;
update public.managed_storage_settings set mode='enforced',activated_at=clock_timestamp(),readiness_verified_at=clock_timestamp(),readiness_digest=repeat('e',64) where singleton;
update public.student_purge_settings set rollout_mode='enabled',canary_teacher_id=null,canary_classroom_id=null,canary_student_id=null where singleton;
update public.classroom_purge_settings set rollout_mode='enabled',canary_teacher_id=null,canary_classroom_id=null where singleton;
set local role service_role;
do $behavior$
declare actor constant uuid:='f2930000-0000-4000-8000-000000000001'; assignment constant uuid:='f2930000-0000-4000-8000-000000000020'; learner constant uuid:='f2930000-0000-4000-8000-000000000002'; source jsonb; r jsonb; replay jsonb; held jsonb; binding uuid; token uuid; generation integer; report jsonb; receipt jsonb; doc_before jsonb; doc_after jsonb; impact jsonb; reserved jsonb; children jsonb; replay_children jsonb; purge_id constant uuid:='f2930000-0000-4000-8000-000000000095';
begin
 source:=public.get_assignment_repolight_source_v1(actor,assignment,learner);
 if jsonb_array_length(source#>'{source,artifacts}')<>0 then raise exception 'Non-repository artifact entered analysis source';end if;
 perform public.get_assignment_repolight_source_v1(actor,assignment,'f2930000-0000-4000-8000-000000000003');
 begin perform public.begin_assignment_repolight_run_v1(actor,assignment,'f2930000-0000-4000-8000-000000000003',gen_random_uuid(),'{}','{}','{}');raise exception 'Unenrolled write accepted';exception when insufficient_privilege then null;end;
 r:=public.begin_assignment_repolight_run_v1(actor,assignment,learner,'f2930000-0000-4000-8000-000000000040','{"connectionRef":"fixture","workspaceRef":"fixture_workspace","installationRef":"pika_fixture"}','{"repositoryUrl":"https://github.com/example/project","period":{"startAt":"2026-09-01T04:00:00Z","endAt":"2026-10-25T04:00:00Z","timezone":"America/Toronto"},"scheduledProjectDates":null,"baselineReviewed":false,"exclusions":{"commitShas":[],"pathPrefixes":[],"botLogins":[]}}',source->'source');
 replay:=public.begin_assignment_repolight_run_v1(actor,assignment,learner,'f2930000-0000-4000-8000-000000000040','{"connectionRef":"fixture","workspaceRef":"fixture_workspace","installationRef":"pika_fixture"}',r->'request_json',source->'source');
 if r->>'id'<>replay->>'id' or r#>>'{create_envelope,clientBinding,sourceRevisionRef}'<>source->>'source_fingerprint' or r#>'{create_envelope,request}' ? 'githubUsername' then raise exception 'Intent/binding/optional-login differs'; end if;
 begin perform public.get_assignment_repolight_source_v1('f2930000-0000-4000-8000-000000000003',assignment,learner);raise exception 'Foreign teacher accepted';exception when insufficient_privilege then null;end;
 held:=public.advance_assignment_repolight_run_v1(actor,assignment,learner,(r->>'id')::uuid,'claim','{}');token:=(held->>'lease_token')::uuid;generation:=(held->>'lease_generation')::integer;binding:=(r->>'subject_binding_id')::uuid;
 begin perform public.advance_assignment_repolight_run_v1(actor,assignment,learner,(r->>'id')::uuid,'authorize',jsonb_build_object('leaseToken',gen_random_uuid(),'leaseGeneration',generation));raise exception 'Stale token accepted';exception when sqlstate '40001' then null;end;
 perform public.advance_assignment_repolight_run_v1(actor,assignment,learner,(r->>'id')::uuid,'record_remote',jsonb_build_object('leaseToken',token,'leaseGeneration',generation,'analysisId','f2930000-0000-4000-8000-000000000050'));
 begin delete from public.assignment_docs where id='f2930000-0000-4000-8000-000000000030';raise exception 'Uncertain remote subject lost';exception when sqlstate '55000' then null;end;
 begin update public.assignment_repolight_runs set request_fingerprint=repeat('0',64) where id=(r->>'id')::uuid;raise exception 'Direct mutation accepted';exception when insufficient_privilege then null;end;
 -- Test completion envelope binding without accepting arbitrary provider suggestions.
 report:=jsonb_build_object('schemaVersion','1.0','analysisId','f2930000-0000-4000-8000-000000000050','reportRef','f2930000-0000-4000-8000-000000000050','requestFingerprint',r->>'request_fingerprint','clientBinding',r#>'{create_envelope,clientBinding}','reportDigest',repeat('a',64),'bundle',jsonb_build_object('schemaVersion','1.0','bundleRef','f2930000-0000-4000-8000-000000000050','overview',jsonb_build_object('ruleFeedback',jsonb_build_object('feedbackDraft','Generated review')),'contributors','[]'::jsonb));
 report:=jsonb_set(report,'{reportDigest}',to_jsonb('fc9d5fb85eb1ca43ae71125700032fda8dc1222c0e6db9f550a877a0ad842357'::text));
 perform public.advance_assignment_repolight_run_v1(actor,assignment,learner,(r->>'id')::uuid,'complete',jsonb_build_object('leaseToken',token,'leaseGeneration',generation,'result',report));
 select to_jsonb(d) into doc_before from public.assignment_docs d where d.id='f2930000-0000-4000-8000-000000000030';
 perform public.import_assignment_repolight_feedback_v1(actor,assignment,learner,(r->>'id')::uuid,'f2930000-0000-4000-8000-000000000060','repository',(doc_before->>'updated_at')::timestamptz,report->>'reportDigest',null);
 select to_jsonb(d) into doc_after from public.assignment_docs d where d.id='f2930000-0000-4000-8000-000000000030';
 if doc_after->>'teacher_feedback_draft' <> E'Teacher original\n\nGenerated review' or (doc_after-array['teacher_feedback_draft','teacher_feedback_draft_updated_at','updated_at']) is distinct from (doc_before-array['teacher_feedback_draft','teacher_feedback_draft_updated_at','updated_at']) then raise exception 'Import changed non-draft fields';end if;
 perform public.import_assignment_repolight_feedback_v1(actor,assignment,learner,(r->>'id')::uuid,'f2930000-0000-4000-8000-000000000060','repository',(doc_before->>'updated_at')::timestamptz,report->>'reportDigest',null);
end $behavior$;
reset role;

-- These assertions use synthetic data and leave no data after ROLLBACK.
do $late_draft$
declare
 actor constant uuid := 'f2930000-0000-4000-8000-000000000001';
 assignment constant uuid := 'f2930000-0000-4000-8000-000000000020';
 learner constant uuid := 'f2930000-0000-4000-8000-000000000002';
 doc_id constant uuid := 'f2930000-0000-4000-8000-000000000030';
 v_run_id uuid; v_digest text; old_doc jsonb; sent_doc jsonb; after_doc jsonb;
 entries jsonb; replay jsonb; old_source jsonb; late_source jsonb; req uuid := gen_random_uuid();
 r jsonb; held jsonb; report jsonb; token uuid; generation integer; return_result jsonb;
begin
 select id into v_run_id from public.assignment_repolight_runs where assignment_id=assignment and student_id=learner;
 select report_digest into v_digest from public.assignment_repolight_reports where assignment_repolight_reports.run_id=v_run_id;
 select to_jsonb(d) into old_doc from public.assignment_docs d where id=doc_id;
 old_source:=private.repolight_source_v1(assignment,learner);
 -- The real Return RPC advances the revision and publishes the current draft.
 perform public.return_assignment_feedback_atomic(assignment,learner,actor,null,(old_doc->>'updated_at')::timestamptz,clock_timestamp());
 -- Also represent work whose grade was previously returned.
 update public.assignment_docs set returned_at='2026-10-20T12:00:00Z' where id=doc_id;
 select to_jsonb(d) into sent_doc from public.assignment_docs d where id=doc_id;
 if sent_doc->>'feedback_returned_at' is null or (sent_doc->>'updated_at')::timestamptz <= (old_doc->>'updated_at')::timestamptz then raise exception 'Return did not advance revision'; end if;
 if private.repolight_source_v1(assignment,learner) is distinct from old_source then raise exception 'Return changed repository source'; end if;
 begin
  perform public.import_assignment_repolight_feedback_v1(actor,assignment,learner,v_run_id,gen_random_uuid(),'repository',(old_doc->>'updated_at')::timestamptz,v_digest,null);
  raise exception 'Stale pre-Return import accepted';
 exception when serialization_failure then null; end;
 select coalesce(jsonb_agg(to_jsonb(e) order by e.id),'[]'::jsonb) into entries from public.assignment_feedback_entries e where e.assignment_id=assignment and e.student_id=learner;
 perform public.import_assignment_repolight_feedback_v1(actor,assignment,learner,v_run_id,req,'repository',(sent_doc->>'updated_at')::timestamptz,v_digest,'Private new histogram');
 select to_jsonb(d) into after_doc from public.assignment_docs d where id=doc_id;
 if after_doc->>'teacher_feedback_draft' <> 'Private new histogram' or (after_doc-array['teacher_feedback_draft','teacher_feedback_draft_updated_at','updated_at']) is distinct from (sent_doc-array['teacher_feedback_draft','teacher_feedback_draft_updated_at','updated_at']) then raise exception 'Returned import modified non-draft fields'; end if;
 if entries is distinct from (select coalesce(jsonb_agg(to_jsonb(e) order by e.id),'[]'::jsonb) from public.assignment_feedback_entries e where e.assignment_id=assignment and e.student_id=learner) then raise exception 'Import modified sent feedback'; end if;
 replay:=public.import_assignment_repolight_feedback_v1(actor,assignment,learner,v_run_id,req,'repository',(sent_doc->>'updated_at')::timestamptz,v_digest,'Private new histogram');
 if replay->>'replayed'<>'true' or (select teacher_feedback_draft from public.assignment_docs where id=doc_id)<>'Private new histogram' then raise exception 'Replay duplicated draft'; end if;
 if private.repolight_source_v1(assignment,learner) is distinct from old_source then raise exception 'Private draft changed repository source'; end if;
 -- A late submission with the same repository link fences its prior report.
 update public.assignment_docs set is_submitted=true,submitted_at='2026-10-26T04:00:00Z' where id=doc_id;
 late_source:=private.repolight_source_v1(assignment,learner);
 if (late_source#>>'{doc,late_submitted_at}')::timestamptz is distinct from '2026-10-26T04:00:00Z'::timestamptz then raise exception 'Late submitted time missing'; end if;
 begin
  perform public.import_assignment_repolight_feedback_v1(actor,assignment,learner,v_run_id,gen_random_uuid(),'repository',(select updated_at from public.assignment_docs where id=doc_id),v_digest,null);
  raise exception 'Outdated report imported after late submission';
 exception when serialization_failure then null; end;
 if (public.unsubmit_assignment_doc_atomic(assignment,learner)->>'ok') is distinct from 'true' then raise exception 'Unsubmit failed'; end if;
 if private.repolight_source_v1(assignment,learner) is distinct from old_source then raise exception 'True unsubmit did not clear late source'; end if;
 update public.assignment_docs set is_submitted=true,submitted_at='2026-10-27T04:00:00Z' where id=doc_id;
 if private.repolight_source_v1(assignment,learner) is not distinct from late_source then raise exception 'Late resubmission did not change source'; end if;
 if (public.unsubmit_assignment_doc_atomic(assignment,learner)->>'ok') is distinct from 'true' then raise exception 'Unsubmit failed'; end if;
 update public.assignment_docs set is_submitted=true,submitted_at='2026-10-24T04:00:00Z' where id=doc_id;
 if private.repolight_source_v1(assignment,learner) is distinct from old_source then raise exception 'On-time source shape changed'; end if;
 -- Re-submit late and create a report bound to that precise submission.
 if (public.unsubmit_assignment_doc_atomic(assignment,learner)->>'ok') is distinct from 'true' then raise exception 'On-time unsubmit failed'; end if;
 update public.assignment_docs set is_submitted=true,submitted_at='2026-10-27T04:00:00Z' where id=doc_id;
 late_source:=private.repolight_source_v1(assignment,learner);
 r:=public.begin_assignment_repolight_run_v1(actor,assignment,learner,gen_random_uuid(),
  '{"connectionRef":"fixture","workspaceRef":"fixture_workspace","installationRef":"pika_fixture"}',
  (select request_json from public.assignment_repolight_runs where id=v_run_id),late_source);
 held:=public.advance_assignment_repolight_run_v1(actor,assignment,learner,(r->>'id')::uuid,'claim','{}');
 token:=(held->>'lease_token')::uuid; generation:=(held->>'lease_generation')::integer;
 perform public.advance_assignment_repolight_run_v1(actor,assignment,learner,(r->>'id')::uuid,'record_remote',jsonb_build_object('leaseToken',token,'leaseGeneration',generation,'analysisId','f2930000-0000-4000-8000-000000000051'));
 report:=jsonb_build_object('schemaVersion','1.0','analysisId','f2930000-0000-4000-8000-000000000051','reportRef','f2930000-0000-4000-8000-000000000051','requestFingerprint',r->>'request_fingerprint','clientBinding',r#>'{create_envelope,clientBinding}','bundle',jsonb_build_object('schemaVersion','1.0','bundleRef','f2930000-0000-4000-8000-000000000051','overview',jsonb_build_object('ruleFeedback',jsonb_build_object('feedbackDraft','Late report')),'contributors','[]'::jsonb));
 report:=report||jsonb_build_object('reportDigest',private.repolight_digest_v1(report->'bundle'));
 perform public.advance_assignment_repolight_run_v1(actor,assignment,learner,(r->>'id')::uuid,'complete',jsonb_build_object('leaseToken',token,'leaseGeneration',generation,'result',report));
 return_result:=public.return_assignment_docs_with_feedback_atomic(assignment,array[learner],actor,clock_timestamp());
 if (return_result->>'returned_count')::integer <> 1 then raise exception 'Full Return did not return late submission'; end if;
 select to_jsonb(d) into sent_doc from public.assignment_docs d where id=doc_id;
 if (sent_doc->>'is_submitted')::boolean or (sent_doc->>'submitted_at')::timestamptz is distinct from '2026-10-27T04:00:00Z'::timestamptz then raise exception 'Full Return lost late submission timestamp'; end if;
 if private.repolight_source_v1(assignment,learner) is distinct from late_source then raise exception 'Full Return invalidated late source'; end if;
 if not (public.read_assignment_repolight_run_v1(actor,assignment,learner,(r->>'id')::uuid,false)->>'source_current')::boolean then raise exception 'Late report stale after full Return'; end if;
 select coalesce(jsonb_agg(to_jsonb(e) order by e.id),'[]'::jsonb) into entries from public.assignment_feedback_entries e where e.assignment_id=assignment and e.student_id=learner;
 perform public.import_assignment_repolight_feedback_v1(actor,assignment,learner,(r->>'id')::uuid,gen_random_uuid(),'repository',(sent_doc->>'updated_at')::timestamptz,report->>'reportDigest','Private late histogram');
 select to_jsonb(d) into after_doc from public.assignment_docs d where id=doc_id;
 if after_doc->>'teacher_feedback_draft' <> 'Private late histogram' or (after_doc-array['teacher_feedback_draft','teacher_feedback_draft_updated_at','updated_at']) is distinct from (sent_doc-array['teacher_feedback_draft','teacher_feedback_draft_updated_at','updated_at']) then raise exception 'Late import modified returned grades or feedback'; end if;
 if entries is distinct from (select coalesce(jsonb_agg(to_jsonb(e) order by e.id),'[]'::jsonb) from public.assignment_feedback_entries e where e.assignment_id=assignment and e.student_id=learner) then raise exception 'Late import modified sent history'; end if;
end $late_draft$;
rollback;
