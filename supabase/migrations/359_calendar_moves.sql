-- A Calendar move (including Undo) must see the same source date and impact
-- that the teacher approved. Reuse the existing owner transactions and locks.
begin;
create function public.move_calendar_item_for_owner_v1(
  p_actor_id uuid, p_classroom_id uuid, p_item_id uuid, p_kind text,
  p_expected text, p_status text, p_next text, p_confirmed_count integer
) returns jsonb
language plpgsql
security definer
set search_path = ''
set lock_timeout = '1s'
as $function$
declare
  a public.assignments%rowtype;
  t jsonb;
  result jsonb;
  destination date;
  new_due timestamptz;
  affected integer;
  today date;
  in_use boolean := false;
  can_undo boolean := true;
  deadline timestamptz := clock_timestamp() + interval '8 seconds';
begin
  if p_actor_id is null or p_classroom_id is null or p_item_id is null or p_expected is null
    or p_next is null or p_status is null or p_kind is null or p_kind not in ('assignment','test')
    or p_confirmed_count is null or p_confirmed_count < -1 then
    raise exception using errcode = 'PT400', message = 'invalid_move';
  end if;
  if p_kind = 'assignment' then
    a := private.lock_assignment_owner_mutation_context_v1(p_actor_id, p_item_id);
    if a.classroom_id <> p_classroom_id or a.due_at is distinct from p_expected::timestamptz
      or p_status <> (case when a.is_draft then 'draft' else 'published' end) then
      raise exception using errcode = 'PT409', message = 'changed';
    end if;
    new_due := p_next::timestamptz;
    destination := (new_due at time zone 'America/Toronto')::date;
    if not isfinite(new_due) or not isfinite(a.due_at)
      or destination = (a.due_at at time zone 'America/Toronto')::date
      or (new_due at time zone 'America/Toronto')::time <> (a.due_at at time zone 'America/Toronto')::time then
      raise exception using errcode = 'PT400', message = 'invalid_move';
    end if;
  else
    -- Inspect takes the classroom and Test lifecycle locks through commit.
    t := public.test_owner_workflow_v1(p_actor_id, p_item_id, p_classroom_id,
      'inspect', '{}'::jsonb, null, deadline)->'test';
    if t->>'test_date' is distinct from p_expected or t->>'status' is distinct from p_status then
      raise exception using errcode = 'PT409', message = 'changed';
    end if;
    destination := p_next::date;
    today := (clock_timestamp() at time zone 'America/Toronto')::date;
    if not isfinite(destination) or destination = p_expected::date or (p_status = 'draft' and destination < today) then
      raise exception using errcode = 'PT400', message = 'invalid_move';
    end if;
    if p_status <> 'draft' and greatest(destination, p_expected::date) > today then
      in_use := p_status <> 'closed' or t->>'questions_locked_at' is not null
      or exists(select 1 from public.test_attempts where test_id = p_item_id)
      or exists(select 1 from public.test_responses where test_id = p_item_id)
      or exists(select 1 from public.test_focus_events where test_id = p_item_id)
      or exists(select 1 from public.test_student_availability where test_id = p_item_id and state = 'open');
      can_undo := p_expected::date <= today or not in_use;
    end if;
    if destination > today and in_use then
      raise exception using errcode = 'PT409', message = 'test_in_use';
    end if;
  end if;

  if not exists(select 1 from public.classrooms c where c.id = p_classroom_id
    and c.teacher_id = p_actor_id and c.archived_at is null
    and (c.start_date is null or destination >= c.start_date)
    and (c.end_date is null or destination <= c.end_date)) then
    raise exception using errcode = 'PT409', message = 'changed';
  end if;

  if p_kind = 'assignment' then
    -- Guarded schedules keep the assignment in draft until the worker runs.
    -- The assignment lock also serializes scheduling and release.
    if (not a.is_draft and a.released_at > clock_timestamp() and new_due < a.released_at)
      or exists(select 1 from private.billing_assignment_release_intents i
        where i.assignment_id = a.id and i.state = 'pending' and new_due < i.scheduled_for) then
      raise exception using errcode = 'PT400', message = 'before_release';
    end if;
    -- Match Classwork's enrolled, millisecond-resolution comparison.
    select count(*) into affected from public.assignment_docs d
    join public.classroom_enrollments e on e.student_id = d.student_id
    where d.assignment_id = a.id and e.classroom_id = a.classroom_id and e.student_id <> p_actor_id
      and date_trunc('milliseconds', d.submitted_at) > date_trunc('milliseconds', least(a.due_at, new_due))
      and date_trunc('milliseconds', d.submitted_at) <= date_trunc('milliseconds', greatest(a.due_at, new_due));
    if (affected > 0 or (not a.is_draft and new_due < a.due_at) or p_confirmed_count >= 0)
      and affected <> p_confirmed_count then
      return jsonb_build_object('applied', false, 'affected', affected);
    end if;
    result := public.update_assignment_for_owner_v1(p_actor_id, a.id, jsonb_build_object('due_at', new_due), null);
    if result->>'ok' is distinct from 'true' or (result->'assignment'->>'due_at')::timestamptz is distinct from new_due then
      raise exception using errcode = 'PT409', message = 'changed';
    end if;
  else
    result := public.test_owner_workflow_v1(p_actor_id, p_item_id, p_classroom_id,
      'update', jsonb_build_object('test_date', destination), t, deadline);
    if result->'test'->>'test_date' is distinct from p_next then
      raise exception using errcode = 'PT409', message = 'changed';
    end if;
  end if;
  return jsonb_build_object('applied', true, 'id', p_item_id, 'date', p_next, 'canUndo', can_undo);
end;
$function$;
revoke all on function public.move_calendar_item_for_owner_v1(uuid,uuid,uuid,text,text,text,text,integer) from public, anon, authenticated;
grant execute on function public.move_calendar_item_for_owner_v1(uuid,uuid,uuid,text,text,text,text,integer) to service_role;
commit;
