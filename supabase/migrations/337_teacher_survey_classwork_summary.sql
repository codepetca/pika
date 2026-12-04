-- Classwork cards need the owner Survey list before response statistics.
begin;

create function public.get_survey_summaries_for_owner_v1(p_actor_id uuid, p_classroom_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
set lock_timeout = '1s'
set statement_timeout = '8s'
as $function$
declare
  v_classroom public.classrooms;
  v_surveys jsonb;
begin
  -- Reuse the complete Survey list's owner, lifecycle and subject fences.
  v_classroom := private.lock_survey_context_v1(p_actor_id, p_classroom_id, null, false, false);
  select coalesce(jsonb_agg(to_jsonb(survey) order by survey.position, survey.created_at, survey.id), '[]'::jsonb)
    into v_surveys
    from (
      select id, classroom_id, title, status, opens_at, show_results, dynamic_responses,
        position, created_by, created_at, updated_at
      from public.surveys
      where classroom_id = v_classroom.id
      order by position, created_at, id
      limit 10001
    ) as survey;
  if jsonb_array_length(v_surveys) > 10000 or octet_length(v_surveys::text) > 8388608 then
    raise exception using errcode = 'PT503', message = 'survey_payload_limit';
  end if;

  return jsonb_build_object('classroom', private.survey_classroom_json_v1(v_classroom), 'surveys', v_surveys);
end;
$function$;

revoke all on function public.get_survey_summaries_for_owner_v1(uuid, uuid) from public, anon, authenticated, service_role;
grant execute on function public.get_survey_summaries_for_owner_v1(uuid, uuid) to service_role;

commit;
