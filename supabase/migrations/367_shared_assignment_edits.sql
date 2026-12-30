-- One teacher-confirmed edit of linked assignment sections. No persistent
-- sharing state. Existing authoring drafts, submission locks and receipts
-- remain authoritative.
begin;

create function public.share_assignment_edit(p_actor_id uuid, p_source_id uuid, p_input jsonb)
returns jsonb language plpgsql security definer set search_path = ''
set lock_timeout = '2s' set statement_timeout = '8s' as $$
declare
  v_action text := p_input->>'action';
  v_targets jsonb;
  v_ids uuid[];
  v_request uuid;
  v_binding record;
  v_sections jsonb;
  v_source jsonb;
  v_change jsonb;
  v_id uuid;
  v_section jsonb;
  v_values jsonb;
  v_requirements jsonb;
  v_result jsonb;
begin
  if p_actor_id is null or p_source_id is null or v_action is null
    or v_action not in ('preview','apply','follow_up') then
    raise exception using errcode = 'PT400', message = 'Invalid assignment sharing request.';
  end if;

  if v_action <> 'preview' then
    -- Each read after a lock wait must see transactions that just committed.
    if current_setting('transaction_isolation') <> 'read committed' then
      raise exception using errcode = '40001', message = 'Assignment sharing requires read committed.';
    end if;
    v_targets := case when v_action = 'apply' then p_input->'targets' else jsonb_build_array(p_input) end;
    if jsonb_typeof(v_targets) is distinct from 'array' or jsonb_array_length(v_targets) not between 1 and 8 then
      raise exception using errcode = 'PT400', message = 'Choose between one and eight sections.';
    end if;
    select array_append(array_agg((value->>'targetId')::uuid), p_source_id)
      into v_ids from jsonb_array_elements(v_targets);
    if (select count(distinct id) from unnest(v_ids) as ids(id)) <> cardinality(v_ids) then
      raise exception using errcode = 'PT400', message = 'Choose distinct assignments.';
    end if;
    if (select count(*) from public.assignments a join public.classrooms c on c.id = a.classroom_id
        where a.id = any(v_ids) and c.teacher_id = p_actor_id) <> cardinality(v_ids) then
      raise exception using errcode = 'PT409', message = 'Assignment sections changed. Refresh and try again.';
    end if;

    if v_action = 'follow_up' then
      v_request := (p_input->>'requestId')::uuid;
      if v_request is null then
        raise exception using errcode = 'PT400', message = 'Missing follow-up request ID.';
      end if;
      -- Use a separate namespace from ordinary Classwork creation retries.
      v_request := substr(private.classwork_authoring_fingerprint(
        jsonb_build_array('assignment-follow-up', p_actor_id, p_source_id, v_ids[1], v_request)), 1, 32)::uuid;
      perform pg_advisory_xact_lock(hashtextextended('pika-classwork-create:' || v_request::text, 0));
    end if;

    -- The legacy and contextual student submit RPCs (144/241) both acquire
    -- this lock first. Lock all assignments before any classroom, even when
    -- two teachers' tabs send opposite source/target orderings.
    perform pg_advisory_xact_lock(hashtextextended('assignment_submission:' || id::text, 0))
      from unnest(v_ids) as ids(id) order by id;
    for v_binding in
      select id, classroom_id from public.assignments where id = any(v_ids) order by classroom_id, id
    loop
      perform private.lock_assignment_owner_mutation_context_v1(p_actor_id, v_binding.id);
      perform public.guard_classroom_purge_lifecycle(v_binding.classroom_id);
    end loop;
    -- Also serialize direct document updates and attachment FK checks.
    perform 1 from public.assignment_submission_requirements where assignment_id = any(v_ids) order by id for update;
    perform 1 from public.assignment_docs where assignment_id = any(v_ids) order by id for update;
  end if;

  -- Preview uses one snapshot. Mutations repeat the same eligibility query
  -- after taking the locks. The partial unique index on active classroom +
  -- source artifact (112) admits at most one match per section.
  with origin as (
    select a.source_artifact_id, a.source_blueprint_version_id,
      c.source_blueprint_id, c.start_date, c.end_date
    from public.assignments a
    join public.classrooms c on c.id = a.classroom_id
    join public.course_blueprint_versions b on b.id = a.source_blueprint_version_id
      and b.course_blueprint_id = c.source_blueprint_id
    where a.id = p_source_id and c.teacher_id = p_actor_id and c.archived_at is null
      and a.blueprint_archived_at is null and not a.is_draft
      and (a.released_at is null or a.released_at <= statement_timestamp())
      and c.start_date <= c.end_date and c.feature_visibility->'classwork' is distinct from 'false'::jsonb
  ), sections as (
    select a.id, c.id as classroom_id, c.title,
      -- Match the full authoring fingerprint in 356, including local IDs.
      to_jsonb(a) || jsonb_build_object('submission_requirements', coalesce((
        select jsonb_agg(to_jsonb(r) order by r.position, r.id)
        from public.assignment_submission_requirements r where r.assignment_id = a.id
      ), '[]'::jsonb)) as item
    from origin o
    join public.classrooms c on c.source_blueprint_id = o.source_blueprint_id
      and c.start_date <= o.end_date and c.end_date >= o.start_date
    join public.assignments a on a.classroom_id = c.id and a.source_artifact_id = o.source_artifact_id
      and a.source_blueprint_version_id = o.source_blueprint_version_id
    where c.teacher_id = p_actor_id and c.archived_at is null and a.blueprint_archived_at is null
      and c.start_date <= c.end_date and c.feature_visibility->'classwork' is distinct from 'false'::jsonb
      and (v_ids is null or a.id = any(v_ids))
      and (a.released_at is null or (not a.is_draft and a.released_at <= statement_timestamp()))
      and not exists (
        select 1 from (select state, owner_resolved_at from private.billing_assignment_release_intents
          where assignment_id = a.id order by generation desc limit 1) intent
        where intent.state = 'pending' or (intent.state = 'suppressed' and intent.owner_resolved_at is null)
      )
  )
  select jsonb_object_agg(s.id, jsonb_build_object(
    'classroomTitle', s.title, 'item', s.item, 'sourceRevision', private.classwork_authoring_fingerprint(s.item),
    'hasDraft', exists (select 1 from private.classwork_authoring_drafts
      where kind = 'assignment' and item_id = s.id and content is not null),
    'submitted', progress.submitted, 'total', (select count(*) from public.classroom_enrollments
      where classroom_id = s.classroom_id and student_id <> p_actor_id),
    'locked', coalesce(progress.protected, false) or exists (
      select 1 from public.assignment_feedback_entries f where f.assignment_id = s.id)
  )) into v_sections
  from sections s
  cross join lateral (
    -- Counts describe the current roster. Protection includes former members,
    -- returns and submit history even after unsubmit clears both live fields.
    select count(*) filter (where e.student_id is not null and (d.is_submitted or d.submitted_at is not null)) as submitted,
      bool_or(d.is_submitted or d.submitted_at is not null or d.returned_at is not null
        or d.feedback_returned_at is not null or d.teacher_cleared_at is not null or d.graded_at is not null
        or exists (select 1 from public.assignment_doc_history h where h.assignment_doc_id = d.id and h.trigger = 'submit')
      ) as protected
    from public.assignment_docs d
    left join public.classroom_enrollments e on e.classroom_id = s.classroom_id
      and e.student_id = d.student_id and e.student_id <> p_actor_id
    where d.assignment_id = s.id
  ) progress;

  v_source := v_sections->(p_source_id::text);
  if v_action = 'preview' then
    return jsonb_build_object('source', v_source, 'targets', coalesce((
      select jsonb_agg(value order by value->>'classroomTitle', key)
      from jsonb_each(v_sections) where key <> p_source_id::text and v_source is not null
    ), '[]'::jsonb));
  end if;

  if v_source is null or v_source->>'sourceRevision' is distinct from p_input->>'sourceRevision'
    or (v_action = 'apply' and ((v_source->>'locked')::boolean or not (v_source->>'hasDraft')::boolean)) then
    raise exception using errcode = 'PT409', message = 'The source assignment changed. Refresh and try again.';
  end if;

  -- The server derives projections from the validated authoring snapshot.
  -- Only the source can change its own deadline. Resolve its private revision
  -- through 356 last so any conflict rolls back every destination as well.
  if v_action = 'apply' then
    v_targets := v_targets || jsonb_build_array(jsonb_build_object(
      'targetId', p_source_id, 'targetRevision', p_input->'sourceRevision',
      'targetProjection', p_input->'sourceProjection'->'values'));
  end if;
  for v_change in select value from jsonb_array_elements(v_targets)
  loop
    v_id := (v_change->>'targetId')::uuid;
    v_section := v_sections->(v_id::text);
    if v_section is null or v_section->>'sourceRevision' is distinct from v_change->>'targetRevision'
      or (v_section->>'locked')::boolean is distinct from (v_action = 'follow_up')
      or (v_action = 'apply' and v_id <> p_source_id and (v_section->>'hasDraft')::boolean) then
      raise exception using errcode = 'PT409', message = 'An assignment section changed. Refresh and try again.';
    end if;

    v_values := v_change->'targetProjection';
    if jsonb_typeof(v_values) is distinct from 'object'
      or (v_values - array['title','instructions_markdown','description','rich_instructions','submission_requirements','due_at']) <> '{}'
      or (v_id <> p_source_id and v_values ? 'due_at') then
      raise exception using errcode = 'PT400', message = 'Invalid shared assignment fields.';
    end if;
    v_requirements := v_values->'submission_requirements';
    if v_requirements is not null then
      if jsonb_typeof(v_requirements) <> 'array' or jsonb_array_length(v_requirements) > 50
        or exists (select 1 from jsonb_array_elements(v_requirements) r
          where r ? 'id' and (v_action = 'follow_up' or not exists (
            select 1 from public.assignment_submission_requirements existing
            where existing.assignment_id = v_id and existing.id::text = r->>'id' and existing.type = r->>'type')))
        or exists (select 1 from jsonb_array_elements(v_requirements) r where r ? 'id'
          group by r->>'id' having count(*) > 1) then
        raise exception using errcode = 'PT400', message = 'Invalid local attachment requirements.';
      end if;
      -- Replacement deletes omitted requirements. Never cascade a deletion
      -- through an attachment already saved on a student's unsubmitted work.
      if v_action = 'apply' and exists (
        select 1 from public.assignment_submission_requirements existing
        join public.assignment_submission_artifacts artifact on artifact.requirement_id = existing.id
        where existing.assignment_id = v_id and not exists (
          select 1 from jsonb_array_elements(v_requirements) r where r->>'id' = existing.id::text)
      ) then
        raise exception using errcode = 'PT409', message = 'A student has already attached work to this requirement.';
      end if;
    end if;

    if v_action = 'follow_up' then
      v_result := public.create_classwork_authoring_draft(p_actor_id, (v_section->'item'->>'classroom_id')::uuid,
        'assignment', v_request, null, v_values || jsonb_build_object('due_at', v_section->'item'->'due_at'));
      return jsonb_build_object('target', v_result - 'draft');
    elsif v_id = p_source_id then
      v_result := public.apply_classwork_authoring_draft(p_actor_id, (v_source->'item'->>'classroom_id')::uuid,
        'assignment', p_source_id, (p_input->>'draftRevision')::uuid, false, p_input->'sourceProjection');
    else
      perform private.apply_classwork_assignment_values(p_actor_id, v_id, v_section->'item', v_values);
    end if;
  end loop;
  return jsonb_build_object('source', v_result);
end;
$$;

revoke all on function public.share_assignment_edit(uuid,uuid,jsonb) from public, anon, authenticated, service_role;
grant execute on function public.share_assignment_edit(uuid,uuid,jsonb) to service_role;

commit;
