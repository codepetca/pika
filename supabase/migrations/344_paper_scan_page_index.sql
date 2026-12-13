-- Index encoded image byte ranges in the existing immutable PDF. No page pixels
-- or identities are duplicated. Removing the scan also removes its index.
begin;
alter table private.paper_scan_batches add column page_index jsonb
  check (jsonb_typeof(page_index) = 'array'
    and jsonb_array_length(page_index) = jsonb_array_length(pages)
    and octet_length(page_index::text) <= 524288);

-- Only the application server, after resolving teacher/returned-student access,
-- can use this locator. A server-derived index is write-once for these exact bytes.
create function public.paper_scan_page_index_v1(
  p_test_id uuid, p_sha256 text, p_storage_path text, p_ordinals integer[], p_new_index jsonb default null
) returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  batch_id uuid;
  idx jsonb;
  source_size bigint;
  page_count integer;
begin
  select b.id, b.page_index, o.byte_size, jsonb_array_length(b.pages)
    into batch_id, idx, source_size, page_count
    from private.paper_scan_batches b
    join public.managed_storage_objects o on o.id = b.managed_object_id
    where b.test_id = p_test_id and b.sha256 = p_sha256 and o.content_sha256 = b.sha256
      and o.resource_type = 'paper_scan_test' and o.resource_id = b.test_id
      and o.storage_bucket = 'paper-test-scans' and o.storage_path = p_storage_path and o.status = 'ready';
  if not found then raise exception using errcode='PT409', message='Scan unavailable'; end if;
  if p_ordinals is null or cardinality(p_ordinals) > page_count or exists(
    select 1 from unnest(p_ordinals) as n where n is null or n not between 1 and page_count
  ) then raise exception using errcode='PT400', message='Invalid page selection'; end if;

  if p_new_index is not null and idx is null then
    update private.paper_scan_batches set page_index = p_new_index where id = batch_id and page_index is null
      returning page_index into idx;
    if not found then
      select page_index into strict idx from private.paper_scan_batches where id = batch_id;
    end if;
  end if;
  return jsonb_build_object('size', source_size, 'pages', case when idx is null then null else
    coalesce((select jsonb_agg(idx -> (n-1) order by pos)
      from unnest(p_ordinals) with ordinality selected(n,pos)), '[]'::jsonb) end);
end;
$$;
revoke all on function public.paper_scan_page_index_v1(uuid,text,text,integer[],jsonb) from public,anon,authenticated;
grant execute on function public.paper_scan_page_index_v1(uuid,text,text,integer[],jsonb) to service_role;
commit;
