-- Blueprint application can rewrite a linked lesson without setting updated_at.
-- Keep the existing Week compare-and-swap revision valid for every lesson writer.
create function public.advance_lesson_plan_revision_364()
returns trigger language plpgsql security invoker set search_path = ''
as $function$
begin
  new.updated_at := greatest(pg_catalog.clock_timestamp(), old.updated_at + interval '1 millisecond');
  return new;
end;
$function$;

revoke all on function public.advance_lesson_plan_revision_364() from public, anon, authenticated, service_role;

create trigger advance_lesson_plan_revision_364
before update on public.lesson_plans
for each row when (
  new.updated_at <= old.updated_at and (
    old.content is distinct from new.content
    or old.content_markdown is distinct from new.content_markdown
    or old.date is distinct from new.date
    or old.classroom_id is distinct from new.classroom_id
    or old.artifact_id is distinct from new.artifact_id
    or old.source_artifact_id is distinct from new.source_artifact_id
    or old.source_blueprint_version_id is distinct from new.source_blueprint_version_id
    or old.blueprint_archived_at is distinct from new.blueprint_archived_at
  )
) execute function public.advance_lesson_plan_revision_364();
