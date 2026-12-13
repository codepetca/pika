-- Keep the existing locked owner, batch, form and roster checks. Only an exact
-- saved decision backed by this batch's imported receipt is historical evidence.
do $migration$
declare
  definition text := pg_catalog.pg_get_functiondef(
    'private.paper_scan_intake_before_retirement_341(uuid,text,uuid,text,jsonb)'::regprocedure
  );
  before_guard constant text := $before$       if not found then raise exception using errcode='PT409',message='Student is no longer in the classroom roster'; end if;$before$;
  after_guard constant text := $after$       if not found and not (
         exists (select 1 from jsonb_array_elements(b.resolutions) saved where saved.value = item)
         and exists (select 1 from private.test_paper_submissions receipt
           where receipt.test_id = t.id and receipt.batch_id = b.id and receipt.form_code = f.form_code
             and receipt.booklet = (item->>'booklet')::integer and receipt.student_id = (item->>'studentId')::uuid)
       ) then
         raise exception using errcode='PT409',message='Student is no longer in the classroom roster';
       end if;$after$;
begin
  if pg_catalog.length(definition) - pg_catalog.length(pg_catalog.replace(definition, before_guard, ''))
    <> pg_catalog.length(before_guard) then
    raise exception 'Unexpected paper scan enrollment guard';
  end if;
  execute pg_catalog.replace(definition, before_guard, after_guard);
end;
$migration$;
