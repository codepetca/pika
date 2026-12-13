begin;

-- Immutable geometry only. The server must first authorize the teacher's
-- booklet review or the student's returned scan. Translate printed artifact
-- identifiers to the same local question rows used for importing answers.
create function public.paper_test_grid_v1(
  p_test_id uuid, p_form_code text, p_booklet integer, p_attempt_id uuid default null
) returns jsonb language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'pageCount', jsonb_array_length(f.answer_pages),
    'pages', (
      select jsonb_agg(jsonb_build_object(
        'page', sheet.value->'page',
        'grid', jsonb_build_object(
          'version', sheet.value->'grid'->'version',
          'rows', (
            select jsonb_agg(jsonb_build_object(
              'questionId', f.question_rows->>(cell.value->>'questionId'),
              'x', cell.value->'x', 'y', cell.value->'y',
              'step', cell.value->'step', 'labels', cell.value->'labels'
            ) order by cell.n)
            from jsonb_array_elements(sheet.value->'grid'->'rows') with ordinality cell(value,n)
          )
        )
      ) order by sheet.n)
      from jsonb_array_elements(f.answer_pages) with ordinality sheet(value,n)
      where sheet.value->'grid'->'version' = '2'::jsonb
    )
  )
  from private.paper_test_forms f
  where f.test_id = p_test_id and f.form_code = p_form_code
    and p_booklet between 1 and f.copies
    and (p_attempt_id is null or exists (
      select 1 from private.test_paper_submissions s
      where s.attempt_id = p_attempt_id and s.test_id = f.test_id
        and s.form_code = f.form_code and s.booklet = p_booklet
        and s.batch_id is not null
    ));
$$;

revoke all on function public.paper_test_grid_v1(uuid,text,integer,uuid) from public, anon, authenticated;
grant execute on function public.paper_test_grid_v1(uuid,text,integer,uuid) to service_role;

commit;
