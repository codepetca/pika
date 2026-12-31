-- Operator-only counts on a reviewed database. No classroom, date,
-- ticket, source versions, prompts or provider responses in the result.
begin read only;
set local statement_timeout = '3s';
set local lock_timeout = '500ms';
with snapshot as (
  select statement_timestamp() as observed_at
)
select s.observed_at,
  count(*) filter (where c.started_at is null and c.claimed_at > s.observed_at - interval '75 seconds') as preparing,
  count(*) filter (where c.started_at is null and c.claimed_at <= s.observed_at - interval '75 seconds') as reclaimable,
  count(c.started_at) as dispatched_or_uncertain,
  count(*) filter (where c.started_at <= s.observed_at - interval '75 seconds') as needs_review,
  floor(extract(epoch from (s.observed_at - min(c.started_at)))) as oldest_started_seconds
from snapshot s left join private.nightly_summary_claims c on true
group by s.observed_at;
rollback;
