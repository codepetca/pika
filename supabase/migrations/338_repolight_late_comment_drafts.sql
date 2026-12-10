-- Keep on-time source fingerprints stable; late resubmissions change the source.
create or replace function private.repolight_source_v1(p_assignment uuid,p_student uuid) returns jsonb language sql stable set search_path='' as $$
 select jsonb_build_object('classroom',(select jsonb_build_object('teacher_id',c.teacher_id,'archived_at',c.archived_at) from public.classrooms c where c.id=a.classroom_id),'assignment',jsonb_build_object('id',a.id,'classroom_id',a.classroom_id,'due_at',a.due_at,'released_at',a.released_at,'is_draft',a.is_draft,'blueprint_archived_at',a.blueprint_archived_at),
 'enrollment',(select jsonb_build_object('id',e.id,'classroom_id',e.classroom_id,'student_id',e.student_id,'created_at',e.created_at) from public.classroom_enrollments e where e.classroom_id=a.classroom_id and e.student_id=p_student),
 'doc',(select (jsonb_build_object('id',d.id,'repo_url',d.repo_url,'github_username',d.github_username) || case when d.is_submitted and d.submitted_at > a.due_at then jsonb_build_object('late_submitted_at',d.submitted_at) else '{}'::jsonb end) from public.assignment_docs d where d.assignment_id=a.id and d.student_id=p_student),
 'artifacts',coalesce((select jsonb_agg(jsonb_build_object('id',s.id,'assignment_doc_id',s.assignment_doc_id,'requirement_id',s.requirement_id,'student_id',s.student_id,'type',s.type,'url',s.url,'metadata_json',jsonb_build_object('normalized_url',s.metadata_json->'normalized_url','github_login',s.metadata_json->'github_login','github_login_selection',s.metadata_json->'github_login_selection')) order by s.id) from public.assignment_submission_artifacts s join public.assignment_docs sd on sd.id=s.assignment_doc_id where sd.assignment_id=a.id and s.student_id=p_student and s.type='repo_link'),'[]'::jsonb),
 'repo_target',(select jsonb_build_object('selected_repo_url',t.selected_repo_url,'selection_mode',t.selection_mode,'override_github_username',t.override_github_username) from public.assignment_repo_targets t where t.assignment_id=a.id and t.student_id=p_student),
 'class_days',coalesce((select jsonb_agg(jsonb_build_object('id',d.id,'date',d.date,'is_class_day',d.is_class_day) order by d.date) from public.class_days d where d.classroom_id=a.classroom_id),'[]'::jsonb))
 from public.assignments a where a.id=p_assignment
$$;

-- Fresh revisions may append privately after Return. Existing function ACLs are preserved.
create or replace function public.import_assignment_repolight_feedback_v1(p_actor_id uuid,p_assignment_id uuid,p_student_id uuid,p_run_id uuid,p_request_id uuid,p_scope_key text,p_expected_doc_updated_at timestamptz,p_expected_report_digest text,p_feedback_text text default null) returns jsonb language plpgsql security definer set search_path='' as $$
declare r public.assignment_repolight_runs; report public.assignment_repolight_reports; prior public.assignment_repolight_feedback_imports; d public.assignment_docs; v_feedback text; ack jsonb;
begin
 perform private.authorize_repolight_target_v1(p_actor_id,p_assignment_id,p_student_id,true);
 select * into r from public.assignment_repolight_runs where id=p_run_id and assignment_id=p_assignment_id and student_id=p_student_id for update;
 if not found then raise exception using errcode='P0002',message='Analysis not found';end if;
 if r.detached then raise exception using errcode='55000',message='repolight_detached_report';end if;
 select * into prior from public.assignment_repolight_feedback_imports where id=p_request_id;
 if found then
  if prior.run_id<>r.id or prior.actor_id<>p_actor_id or prior.scope_key<>p_scope_key or prior.report_digest<>p_expected_report_digest then raise exception using errcode='40001',message='repolight_import_conflict';end if;
  return jsonb_build_object('doc',prior.doc_ack,'imported',true,'replayed',true);
 end if;
 if r.detached or r.status<>'completed' or r.source_json is distinct from private.repolight_source_v1(p_assignment_id,p_student_id) or not exists(select 1 from private.repolight_subject_bindings where id=r.subject_binding_id and state='active') then raise exception using errcode='40001',message='repolight_source_changed';end if;
 select * into report from public.assignment_repolight_reports where run_id=r.id;
 if report.report_digest is distinct from p_expected_report_digest then raise exception using errcode='40001',message='repolight_report_changed';end if;
 if p_scope_key='repository' then v_feedback:=report.result_json#>>'{bundle,overview,ruleFeedback,feedbackDraft}';
 else select entry#>>'{analysis,ruleFeedback,feedbackDraft}' into v_feedback from jsonb_array_elements(report.result_json#>'{bundle,contributors}')entry where 'contributor:'||(entry#>>'{contributor,id}')=p_scope_key;end if;
 if v_feedback is null then raise exception using errcode='22023',message='Unknown report scope';end if;
 v_feedback:=coalesce(p_feedback_text,v_feedback);
 if length(btrim(v_feedback))=0 or length(v_feedback)>20000 then raise exception using errcode='22023',message='Invalid feedback';end if;
 select * into d from public.assignment_docs where assignment_id=p_assignment_id and student_id=p_student_id for update;
 if not found or d.updated_at is distinct from p_expected_doc_updated_at then raise exception using errcode='40001',message='Assignment grade changed';end if;
 update public.assignment_docs set teacher_feedback_draft=case when btrim(coalesce(teacher_feedback_draft,''))='' then v_feedback else teacher_feedback_draft||E'\n\n'||v_feedback end,teacher_feedback_draft_updated_at=clock_timestamp(),updated_at=clock_timestamp() where id=d.id returning * into d;
 ack:=jsonb_build_object('id',d.id,'assignment_id',d.assignment_id,'student_id',d.student_id,'updated_at',d.updated_at,'teacher_feedback_draft',d.teacher_feedback_draft,'teacher_feedback_draft_updated_at',d.teacher_feedback_draft_updated_at);
 insert into public.assignment_repolight_feedback_imports(id,run_id,assignment_id,student_id,actor_id,scope_key,report_digest,feedback_digest,doc_ack) values(p_request_id,r.id,p_assignment_id,p_student_id,p_actor_id,p_scope_key,report.report_digest,private.repolight_digest_v1(to_jsonb(v_feedback)),ack);
 return jsonb_build_object('doc',ack,'imported',true,'replayed',false);
end $$;
