-- Exercise the normal delete and insert triggers. Inside the rollback-only
-- simulation, the last host deletion may queue a previously ready source
-- object. Prove which owners were ready before that delete and expose only
-- those same identities to the insert triggers. The committed delete still
-- queues cleanup normally. No trigger, worker, or public RPC gate is changed.
do $migration$
declare
  v_definition text := pg_catalog.pg_get_functiondef(
    'public.complete_classroom_archive_compaction(uuid,uuid,jsonb,jsonb)'::regprocedure
  );
  v_before constant text := $before$  -- current foreign keys and triggers are proven before permanent hot-row deletion.
  begin
    perform set_config('pika.classroom_archive_compaction', 'on', true);$before$;
  v_after constant text := $after$  -- current foreign keys and triggers are proven before permanent hot-row deletion.
  declare
    v_rehearsal_ready_ids uuid[];
  begin
    perform public.lock_managed_storage_protocol();
    select array_agg(locked.id) into v_rehearsal_ready_ids
    from (
      select owner.id
      from public.classroom_archive_source_object_cleanup staged
      join public.managed_storage_objects owner
        on owner.id = staged.managed_object_id
       and owner.storage_bucket = staged.storage_bucket
       and owner.storage_path = staged.storage_path
      where staged.operation_id = p_operation_id and staged.status = 'staged'
        and owner.classroom_id = v_operation.classroom_id and owner.status = 'ready'
      order by owner.id for update of owner
    ) locked;
    perform set_config('pika.classroom_archive_compaction', 'on', true);$after$;
  v_insert_anchor constant text := $anchor$    perform set_config('pika.classroom_archive_restore', 'on', true);$anchor$;
  v_prepare_insert constant text := $prepare$    -- Row locks exclude concurrent claims. A pre-existing pending, leased,
    -- missing, or differently scoped owner can never enter this set.
    update public.managed_storage_objects
    set status = 'ready'
    where id = any(v_rehearsal_ready_ids) and status = 'cleanup_pending'
      and cleanup_reason_code = 'embedded_host_deleted'
      and lease_token is null and lease_expires_at is null;

$prepare$;
begin
  if pg_catalog.length(v_definition) - pg_catalog.length(pg_catalog.replace(v_definition, v_before, ''))
       <> pg_catalog.length(v_before)
    or pg_catalog.length(v_definition) - pg_catalog.length(pg_catalog.replace(v_definition, v_insert_anchor, ''))
       <> pg_catalog.length(v_insert_anchor) then
    raise exception 'Unexpected classroom compaction rehearsal definition';
  end if;
  execute pg_catalog.replace(
    pg_catalog.replace(v_definition, v_before, v_after),
    v_insert_anchor, v_prepare_insert || v_insert_anchor
  );
end;
$migration$;
