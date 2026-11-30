-- Update the existing RPC in place to preserve its signature and restricted grants.
-- The WorkOS recipient backoff shares the hourly history used by sign-in and signup.
create or replace function public.consume_auth_rate_limit(
  p_scope text,
  p_key_hash text,
  p_max_attempts integer,
  p_window_seconds integer
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_now timestamptz := clock_timestamp();
  v_recent_attempts timestamptz[];
  v_limit public.auth_rate_limits%rowtype;
  v_attempt_count integer;
  v_window interval := make_interval(secs => p_window_seconds);
  v_next_attempt_at timestamptz;
  v_latest_attempt timestamptz;
  v_threshold integer;
  v_delay_seconds constant integer[] := array[30, 60, 120, 240, 300];
begin
  if p_scope !~ '^[a-z][a-z0-9_]{0,63}$'
    or p_key_hash !~ '^[0-9a-f]{64}$'
    or p_max_attempts not between 1 and 100
    or p_window_seconds not between 1 and 86400 then
    raise exception using
      errcode = '22023',
      message = 'invalid_auth_rate_limit_input';
  end if;

  -- Authentication traffic provides a reliable, low-volume opportunity to
  -- remove limiter metadata after its longest supported window has elapsed.
  delete from public.auth_rate_limits
  where updated_at < v_now - interval '1 day';

  insert into public.auth_rate_limits (
    scope,
    key_hash,
    attempt_timestamps,
    updated_at
  ) values (
    p_scope,
    p_key_hash,
    array[]::timestamptz[],
    v_now
  )
  on conflict (scope, key_hash) do nothing;

  select * into v_limit
  from public.auth_rate_limits
  where scope = p_scope and key_hash = p_key_hash
  for update;

  if not found then
    raise exception using
      errcode = '55000',
      message = 'auth_rate_limit_missing';
  end if;

  -- Read time after acquiring the row lock so queued requests see the
  -- timestamp of the latest accepted request, even across API instances.
  v_now := clock_timestamp();
  v_recent_attempts := array(
    select attempted_at
    from unnest(v_limit.attempt_timestamps) as attempted_at
    where attempted_at > v_now - v_window
    order by attempted_at
  );

  v_attempt_count := cardinality(v_recent_attempts);
  v_next_attempt_at := v_now;
  if v_attempt_count >= p_max_attempts then
    v_next_attempt_at := v_recent_attempts[v_attempt_count - p_max_attempts + 1] + v_window;
  end if;

  if p_scope = 'workos_code_identifier' and v_attempt_count >= 3 then
    v_latest_attempt := v_recent_attempts[v_attempt_count];
    for v_threshold in 3..least(v_attempt_count, p_max_attempts - 1) loop
      -- Each tier stops applying when either its delay ends or enough
      -- requests age out of the rolling window to fall below the tier.
      v_next_attempt_at := greatest(v_next_attempt_at, least(
        v_latest_attempt + make_interval(secs => v_delay_seconds[least(v_threshold - 2, 5)]),
        v_recent_attempts[v_attempt_count - v_threshold + 1] + v_window
      ));
    end loop;
  end if;

  if v_next_attempt_at > v_now then
    update public.auth_rate_limits
    set attempt_timestamps = v_recent_attempts,
        updated_at = v_now
    where scope = p_scope and key_hash = p_key_hash;

    return jsonb_build_object(
      'ok', false,
      'retry_after_seconds', ceil(extract(epoch from (v_next_attempt_at - v_now)))::integer
    );
  end if;

  v_recent_attempts := array_append(v_recent_attempts, v_now);
  update public.auth_rate_limits
  set attempt_timestamps = v_recent_attempts,
      updated_at = v_now
  where scope = p_scope and key_hash = p_key_hash;

  return jsonb_build_object('ok', true);
end;
$$;
