begin;

-- Both teacher recovery paths unsubmit through unsubmit_test_attempts_atomic.
-- Raising here rolls back the entire selection, including finalized responses.
-- The receipt survives scan retirement and is indexed by the attempt's ID.
create function private.prevent_paper_test_unsubmit_v1() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if exists (select 1 from private.test_paper_submissions where attempt_id = old.id) then
    raise exception using errcode = 'PT409', message = 'paper_test_unsubmit_forbidden';
  end if;
  return new;
end;
$$;
revoke all on function private.prevent_paper_test_unsubmit_v1() from public, anon, authenticated, service_role;

create trigger prevent_paper_test_unsubmit
before update of is_submitted on public.test_attempts
for each row when (old.is_submitted and not new.is_submitted)
execute function private.prevent_paper_test_unsubmit_v1();

commit;
