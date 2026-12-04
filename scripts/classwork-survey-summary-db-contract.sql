-- Run as postgres only against an isolated, disposable database with migration 337.
begin;
set local statement_timeout = '20s';

do $contract$
declare
  owner_id uuid := gen_random_uuid();
  other_id uuid := gen_random_uuid();
  classroom_id uuid := gen_random_uuid();
  other_classroom_id uuid := gen_random_uuid();
  summary jsonb;
  full_list jsonb;
  rpc regprocedure := 'public.get_survey_summaries_for_owner_v1(uuid,uuid)'::regprocedure;
begin
  assert has_function_privilege('service_role', rpc, 'EXECUTE');
  assert not has_function_privilege('anon', rpc, 'EXECUTE');
  assert not has_function_privilege('authenticated', rpc, 'EXECUTE');

  insert into public.users (id, email, role) values
    (owner_id, owner_id::text || '@classwork.invalid', 'student'),
    (other_id, other_id::text || '@classwork.invalid', 'teacher');
  perform public.set_effective_feature_entitlement_v1(gen_random_uuid(), owner_id,
    'classrooms.create', 'manual', true, clock_timestamp(), null, 10, 'test:337', 'survey_summary', 0);
  insert into public.classrooms (id, teacher_id, title, class_code) values
    (classroom_id, owner_id, 'Survey summary owner classroom', upper(substr(replace(classroom_id::text, '-', ''), 1, 8))),
    (other_classroom_id, owner_id, 'Other classroom', upper(substr(replace(other_classroom_id::text, '-', ''), 1, 8)));

  execute 'set local role service_role';
  assert public.get_survey_summaries_for_owner_v1(owner_id, classroom_id)->'surveys' = '[]'::jsonb;
  perform public.create_survey_for_owner_v1(owner_id, classroom_id, 'First saved', true, false);
  perform public.create_survey_for_owner_v1(owner_id, classroom_id, 'Second saved', true, false);
  perform public.create_survey_for_owner_v1(owner_id, other_classroom_id, 'Other survey', true, false);

  summary := public.get_survey_summaries_for_owner_v1(owner_id, classroom_id);
  full_list := public.get_surveys_for_owner_v1(owner_id, classroom_id);
  assert summary->'classroom' = full_list->'classroom';
  assert jsonb_array_length(summary->'surveys') = 2;
  assert summary->'surveys'->0->>'title' = 'First saved';
  assert summary->'surveys'->1->>'title' = 'Second saved';
  assert summary->'surveys'->0->>'id' = full_list->'surveys'->0->>'id';
  assert not (summary->'surveys'->0 ? 'stats');
  assert full_list->'surveys'->0 ? 'stats';

  begin
    perform public.get_survey_summaries_for_owner_v1(other_id, classroom_id);
    raise exception 'Non-owner received Survey summaries';
  exception when sqlstate 'PT403' then null;
  end;
end;
$contract$;

rollback;
