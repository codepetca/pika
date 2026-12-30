-- Private, on-demand psql report. See docs/guidance/paper-usage-windows.md.
\set ON_ERROR_STOP on
begin read only;
set local statement_timeout = '5s';
set local lock_timeout = '1s';
set local search_path = pg_catalog;
set local row_security = off;
set local timezone = 'America/Toronto';
set local datestyle = 'ISO, YMD';

do $$
begin
  if current_user in ('anon', 'authenticated', 'service_role', 'authenticator') then
    raise insufficient_privilege using message = 'Use a dedicated operator connection';
  end if;
end
$$;

-- Match the observer's positive safe integers, including ordinary decimal syntax.
select bool_and(case when val ~ '^[1-9][0-9]{0,15}$'
                     then val::bigint <= 9007199254740991 else false end) as valid_limits
from (values (:'owner_limit'), (:'shared_limit')) as limits(val)
\gset
\if :valid_limits
\else
  do $$ begin raise invalid_parameter_value using message = 'Invalid paper review limits'; end $$;
\endif

with bounds as (
  select statement_timestamp() as observed_at, statement_timestamp()::date as today,
         :'owner_limit'::bigint as owner_limit, :'shared_limit'::bigint as shared_limit
), totals as (
  select count(teacher_id) filter (where local_day = today) as owners,
         count(teacher_id) filter (where local_day = today and suggestions > owner_limit) as owners_over,
         coalesce(sum(suggestions) filter (where teacher_id is not null and local_day = today), 0) as claims,
         max(suggestions) filter (where teacher_id is null and local_day = today) as shared,
         bool_or(local_day > today) as future
    from private.paper_usage_windows cross join bounds
   where local_day >= today
)
select jsonb_build_object(
  'observedAt', observed_at, 'day', today,
  'ownerLimit', owner_limit, 'sharedLimit', shared_limit,
  'owners', owners, 'ownersOver', owners_over, 'ownerClaims', claims,
  'sharedClaims', shared, 'sharedOver', shared > shared_limit,
  'status', case
    when future or claims > coalesce(shared, 0) then 'inconsistent'
    when shared is null then 'missing'
    when shared > claims then 'partial'
    else 'matched'
  end
) from bounds cross join totals;
rollback;
