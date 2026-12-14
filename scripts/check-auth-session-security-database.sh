#!/usr/bin/env bash

if [[ "${BASH_SOURCE[0]}" != "$0" ]]; then
  echo "Refusing to source the authentication session database harness." >&2
  return 1
fi

set -euo pipefail

DB_CONTAINER="${AUTH_SESSION_DB_CONTAINER:-supabase_db_pika}"
if [[ ! "$DB_CONTAINER" =~ ^supabase_db_([a-zA-Z0-9_-]+)$ ]]; then
  echo "An exact local Supabase database container is required." >&2
  exit 2
fi
expected_project="${BASH_REMATCH[1]}"
container_name="$(docker inspect --format '{{.Name}}' "$DB_CONTAINER")"
project_label="$(docker inspect --format '{{index .Config.Labels "com.supabase.cli.project"}}' "$DB_CONTAINER")"
if [[ "$container_name" != "/$DB_CONTAINER" || "$project_label" != "$expected_project" ]]; then
  echo "Refusing a mismatched local authentication database target." >&2
  exit 2
fi

USER_ID="a1480000-0000-4000-8000-000000000001"
RATE_SCOPE="auth_contract"
RATE_HASH="aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa"
RACE_HASH="bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb"
GLOBAL_HASH="ffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffff"
GLOBAL_RACE_HASH="9999999999999999999999999999999999999999999999999999999999999999"
HANDOFF_HASH="cccccccccccccccccccccccccccccccccccccccccccccccccccccccccccccccc"
STALE_HASH="dddddddddddddddddddddddddddddddddddddddddddddddddddddddddddddddd"
SIBLING_HASH="eeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeee"
RACE_HANDOFF_ONE="1111111111111111111111111111111111111111111111111111111111111111"
RACE_HANDOFF_TWO="2222222222222222222222222222222222222222222222222222222222222222"
TMP_DIR="$(mktemp -d)"

CREATED_FIXTURE=0
cleanup() {
  status=$?
  trap - EXIT
  if [[ "$CREATED_FIXTURE" == "1" ]]; then
    if ! docker exec "$DB_CONTAINER" psql -U postgres -d postgres -X -q -v ON_ERROR_STOP=1 \
      -c "delete from public.auth_rate_limits
          where scope = '$RATE_SCOPE' and key_hash in ('$RATE_HASH', '$RACE_HASH', '$STALE_HASH');
          delete from public.auth_global_rate_limits
          where key_hash in ('$GLOBAL_HASH', '$GLOBAL_RACE_HASH');
          delete from public.users where id = '$USER_ID' and email = 'auth-contract@example.invalid';" >/dev/null; then
      echo "Authentication session fixture cleanup failed." >&2
      status=1
    elif [[ "$(docker exec "$DB_CONTAINER" psql -U postgres -d postgres -X -qAt -v ON_ERROR_STOP=1 \
      -c "select (select count(*) from public.users where id = '$USER_ID' or email = 'auth-contract@example.invalid')
               + (select count(*) from public.auth_rate_limits where scope = '$RATE_SCOPE' and key_hash in ('$RATE_HASH', '$RACE_HASH', '$STALE_HASH'))
               + (select count(*) from public.auth_global_rate_limits where key_hash in ('$GLOBAL_HASH', '$GLOBAL_RACE_HASH')); ")" != "0" ]]; then
      echo "Authentication session fixture rows remain after cleanup." >&2
      status=1
    fi
  fi
  rm -rf "$TMP_DIR"
  exit "$status"
}
trap cleanup EXIT

# Refuse existing identities and limiter records before acquiring fixture ownership.
collision_count="$(docker exec "$DB_CONTAINER" psql -U postgres -d postgres -X -qAt -v ON_ERROR_STOP=1 \
  -c "select (select count(*) from public.users where id = '$USER_ID' or email = 'auth-contract@example.invalid')
           + (select count(*) from public.auth_rate_limits where scope = '$RATE_SCOPE' and key_hash in ('$RATE_HASH', '$RACE_HASH', '$STALE_HASH'))
           + (select count(*) from public.auth_global_rate_limits where key_hash in ('$GLOBAL_HASH', '$GLOBAL_RACE_HASH'));")"
if [[ "$collision_count" != "0" ]]; then
  echo "Refusing an existing authentication session fixture identity or limiter record." >&2
  exit 1
fi
CREATED_FIXTURE=1

service_rpc() {
  docker exec "$DB_CONTAINER" psql -U postgres -d postgres -X -qAt -v ON_ERROR_STOP=1 \
    -c "set role service_role; $1"
}

docker exec "$DB_CONTAINER" psql -U postgres -d postgres -X -q -v ON_ERROR_STOP=1 \
  -c "insert into public.auth_rate_limits (
        scope, key_hash, attempt_timestamps, updated_at
      ) values (
        '$RATE_SCOPE', '$STALE_HASH',
        array[clock_timestamp() - interval '2 days'],
        clock_timestamp() - interval '2 days'
      );" >/dev/null

docker exec "$DB_CONTAINER" psql -U postgres -d postgres -X -q -v ON_ERROR_STOP=1 \
  -c "insert into public.users (id, email, role, password_hash)
      values ('$USER_ID', 'auth-contract@example.invalid', 'student', 'old-password-hash');

      do \$contract\$
      declare
        v_role text;
        v_table text;
        v_privilege text;
        v_function text;
      begin
        foreach v_role in array array['anon', 'authenticated'] loop
          foreach v_table in array array[
            'auth_sessions',
            'auth_rate_limits',
            'auth_global_rate_limits',
            'verification_codes'
          ] loop
            foreach v_privilege in array array[
              'select', 'insert', 'update', 'delete',
              'truncate', 'references', 'trigger'
            ] loop
              if has_table_privilege(
                v_role,
                format('public.%I', v_table),
                v_privilege
              ) then
                raise exception 'browser role % has % on %',
                  v_role, v_privilege, v_table;
              end if;
            end loop;
          end loop;

          foreach v_function in array array[
            'public.read_session_admission_v1(text,timestamptz)',
            'public.issue_auth_session(uuid,bigint,text,text,text,timestamptz,text)',
            'public.consume_auth_global_rate_limit(text,integer,integer)',
            'public.consume_auth_rate_limit(text,text,integer,integer)',
            'public.clear_auth_rate_limit(text,text)',
            'public.consume_password_reset_and_revoke_sessions(uuid,text,text)',
            'public.issue_auth_verification_code_v1(uuid,text,text,timestamptz)',
            'public.get_latest_auth_verification_code_v1(uuid,text)',
            'public.finalize_auth_verification_attempt_v1(uuid,text,uuid,bigint,boolean,text,timestamptz,integer)',
            'public.inspect_latest_auth_handoff_v1(text,text)',
            'public.consume_signup_password_handoff_v1(uuid,bigint,text,text,bigint)',
            'public.consume_latest_password_reset_and_revoke_sessions_v1(uuid,bigint,text,text)'
          ] loop
            if has_function_privilege(v_role, v_function, 'execute') then
              raise exception 'browser role % can execute %', v_role, v_function;
            end if;
          end loop;
        end loop;

        if not has_function_privilege('service_role', 'public.read_session_admission_v1(text,timestamptz)', 'execute') then
          raise exception 'service role cannot execute the session admission lookup';
        end if;
        if not has_table_privilege('service_role', 'public.auth_sessions', 'select')
          or not has_table_privilege('service_role', 'public.auth_sessions', 'delete') then
          raise exception 'service role lacks required auth session privileges';
        end if;
        foreach v_privilege in array array[
          'insert', 'update', 'truncate', 'references', 'trigger'
        ] loop
          if has_table_privilege(
            'service_role',
            'public.auth_sessions',
            v_privilege
          ) then
            raise exception 'service role has forbidden % on auth_sessions', v_privilege;
          end if;
        end loop;

        foreach v_table in array array[
          'auth_rate_limits',
          'auth_global_rate_limits',
          'verification_codes'
        ] loop
          foreach v_privilege in array array[
            'select', 'insert', 'update', 'delete',
            'truncate', 'references', 'trigger'
          ] loop
            if has_table_privilege(
              'service_role',
              format('public.%I', v_table),
              v_privilege
            ) then
              raise exception 'service role has direct % on %', v_privilege, v_table;
            end if;
          end loop;
        end loop;
      end;
      \$contract\$;" >/dev/null

first="$(service_rpc "select public.consume_auth_rate_limit('$RATE_SCOPE', '$RATE_HASH', 2, 600);")"
second="$(service_rpc "select public.consume_auth_rate_limit('$RATE_SCOPE', '$RATE_HASH', 2, 600);")"
third="$(service_rpc "select public.consume_auth_rate_limit('$RATE_SCOPE', '$RATE_HASH', 2, 600);")"
if ! jq -e '.ok == true' <<<"$first" >/dev/null \
  || ! jq -e '.ok == true' <<<"$second" >/dev/null \
  || ! jq -e '.ok == false and .retry_after_seconds > 0' <<<"$third" >/dev/null; then
  echo "Authentication rolling rate limit contract failed." >&2
  exit 1
fi

if docker exec "$DB_CONTAINER" psql -U postgres -d postgres -X -qAt -v ON_ERROR_STOP=1 \
  -c "select 1 from public.auth_rate_limits
      where scope = '$RATE_SCOPE' and key_hash = '$STALE_HASH';" | grep -q 1; then
  echo "Stale authentication rate-limit metadata was not removed." >&2
  exit 1
fi

service_rpc "select public.clear_auth_rate_limit('$RATE_SCOPE', '$RATE_HASH');" >/dev/null
after_clear="$(service_rpc "select public.consume_auth_rate_limit('$RATE_SCOPE', '$RATE_HASH', 2, 600);")"
if ! jq -e '.ok == true' <<<"$after_clear" >/dev/null; then
  echo "Authentication rate limit did not clear." >&2
  exit 1
fi

# Age synthetic attempts inside a rollback to check every WorkOS delay without sleeping.
docker exec -i "$DB_CONTAINER" psql -U postgres -d postgres -X -q -v ON_ERROR_STOP=1 <<'SQL'
begin;
do $email_code_backoff$
declare
  test_scope constant text := 'workos_code_identifier';
  test_key constant text := repeat(md5(gen_random_uuid()::text), 2);
  accepted timestamptz[];
  result jsonb;
  delay_seconds integer;
begin
  for attempt in 1..3 loop
    if public.consume_auth_rate_limit(test_scope, test_key, 10, 3600)->>'ok' <> 'true' then
      raise exception 'Email code request % was denied before the cooldown', attempt;
    end if;
  end loop;

  foreach delay_seconds in array array[30, 60, 120, 240, 300, 300, 300] loop
    select attempt_timestamps into strict accepted from public.auth_rate_limits
      where scope = test_scope and key_hash = test_key;
    result := public.consume_auth_rate_limit(test_scope, test_key, 10, 3600);
    if result <> jsonb_build_object('ok', false, 'retry_after_seconds', delay_seconds)
      or (select attempt_timestamps from public.auth_rate_limits
          where scope = test_scope and key_hash = test_key) <> accepted then
      raise exception 'Email code cooldown of % seconds returned % or changed its history', delay_seconds, result;
    end if;

    update public.auth_rate_limits set attempt_timestamps = array(
      select attempt_at - make_interval(secs => delay_seconds) from unnest(accepted) as attempt_at
    ) where scope = test_scope and key_hash = test_key;

    if public.consume_auth_rate_limit(test_scope, test_key, 10, 3600)->>'ok' <> 'true' then
      raise exception 'Email code request was denied after waiting % seconds', delay_seconds;
    end if;
  end loop;

  result := public.consume_auth_rate_limit(test_scope, test_key, 10, 3600);
  if result->>'ok' <> 'false' or (result->>'retry_after_seconds')::integer <= 300 then
    raise exception 'Email code hourly cap returned %', result;
  end if;
end;
$email_code_backoff$;
rollback;
SQL

global_first="$(service_rpc "select public.consume_auth_global_rate_limit('$GLOBAL_HASH', 2, 60);")"
global_second="$(service_rpc "select public.consume_auth_global_rate_limit('$GLOBAL_HASH', 2, 60);")"
global_third="$(service_rpc "select public.consume_auth_global_rate_limit('$GLOBAL_HASH', 2, 60);")"
if ! jq -e '.ok == true' <<<"$global_first" >/dev/null \
  || ! jq -e '.ok == true' <<<"$global_second" >/dev/null \
  || ! jq -e '.ok == false and .retry_after_seconds > 0 and .retry_after_seconds <= 60' \
    <<<"$global_third" >/dev/null; then
  echo "Authentication global overload guard contract failed." >&2
  exit 1
fi

for worker in 1 2 3; do
  service_rpc "select public.consume_auth_global_rate_limit('$GLOBAL_RACE_HASH', 1, 60);" \
    >"$TMP_DIR/global-race-$worker.json" &
done
wait

global_race_successes="$(jq -s '[.[] | select(.ok == true)] | length' \
  "$TMP_DIR"/global-race-*.json)"
global_race_refusals="$(jq -s '[.[] | select(.ok == false)] | length' \
  "$TMP_DIR"/global-race-*.json)"
if [[ "$global_race_successes" != "1" || "$global_race_refusals" != "2" ]]; then
  echo "Concurrent authentication overload guard admitted the wrong number of attempts." >&2
  exit 1
fi

service_rpc "select public.clear_auth_rate_limit('$RATE_SCOPE', '$RACE_HASH');" >/dev/null
for worker in 1 2 3; do
  service_rpc "select public.consume_auth_rate_limit('$RATE_SCOPE', '$RACE_HASH', 1, 600);" \
    >"$TMP_DIR/race-$worker.json" &
done
wait

race_successes="$(jq -s '[.[] | select(.ok == true)] | length' "$TMP_DIR"/race-*.json)"
race_refusals="$(jq -s '[.[] | select(.ok == false)] | length' "$TMP_DIR"/race-*.json)"
if [[ "$race_successes" != "1" || "$race_refusals" != "2" ]]; then
  echo "Concurrent authentication limiter admitted the wrong number of attempts." >&2
  exit 1
fi

docker exec "$DB_CONTAINER" psql -U postgres -d postgres -X -q -v ON_ERROR_STOP=1 \
  -c "insert into public.verification_codes (
        user_id, code_hash, purpose, expires_at, used_at,
        handoff_token_hash, handoff_expires_at, verification_generation
      ) values (
        '$USER_ID', 'unused-code-hash', 'reset_password',
        clock_timestamp() + interval '10 minutes', clock_timestamp(),
        '$HANDOFF_HASH', clock_timestamp() + interval '10 minutes', 2
      ), (
        '$USER_ID', 'unused-sibling-code-hash', 'reset_password',
        clock_timestamp() + interval '10 minutes', clock_timestamp(),
        '$SIBLING_HASH', clock_timestamp() + interval '10 minutes', 1
      );
      insert into public.auth_sessions (
        user_id, token_hash, auth_source, credential_version, expires_at
      ) values
        ('$USER_ID', repeat('1', 64), 'password', 1, clock_timestamp() + interval '1 day'),
        ('$USER_ID', repeat('2', 64), 'password', 1, clock_timestamp() + interval '1 day');" >/dev/null

reset_result="$(service_rpc "select public.consume_password_reset_and_revoke_sessions(
  '$USER_ID', '$HANDOFF_HASH', 'new-password-hash'
);")"
if [[ "$reset_result" != "2" ]]; then
  echo "Password reset transaction did not succeed." >&2
  exit 1
fi

docker exec "$DB_CONTAINER" psql -U postgres -d postgres -X -q -v ON_ERROR_STOP=1 \
  -c "do \$contract\$
      begin
        if (select password_hash from public.users where id = '$USER_ID') <> 'new-password-hash' then
          raise exception 'password hash was not updated';
        end if;
        if (select auth_credential_version from public.users where id = '$USER_ID') <> 2 then
          raise exception 'credential version was not advanced';
        end if;
        if exists (select 1 from public.auth_sessions where user_id = '$USER_ID') then
          raise exception 'password reset did not revoke every session';
        end if;
        if not exists (
          select 1 from public.verification_codes
          where user_id = '$USER_ID'
            and handoff_token_hash = '$HANDOFF_HASH'
            and handoff_consumed_at is not null
        ) then
          raise exception 'password reset handoff was not consumed';
        end if;
        if exists (
          select 1 from public.verification_codes
          where user_id = '$USER_ID'
            and purpose = 'reset_password'
            and handoff_consumed_at is null
        ) then
          raise exception 'sibling password reset handoff remained active';
        end if;
      end;
      \$contract\$;" >/dev/null

retry_result="$(service_rpc "select public.consume_password_reset_and_revoke_sessions(
  '$USER_ID', '$SIBLING_HASH', 'unexpected-password-hash'
);")"
if [[ -n "$retry_result" ]]; then
  echo "A sibling password reset handoff remained replayable." >&2
  exit 1
fi

stale_issue="$(service_rpc "select public.issue_auth_session(
  '$USER_ID', 1, repeat('3', 64), 'password', null,
  clock_timestamp() + interval '1 day', null
);")"
if [[ "$stale_issue" != "f" ]]; then
  echo "A login verified before password reset issued a stale session." >&2
  exit 1
fi

current_issue="$(service_rpc "select public.issue_auth_session(
  '$USER_ID', 2, repeat('4', 64), 'password', null,
  clock_timestamp() + interval '1 day', null
);")"
if [[ "$current_issue" != "t" ]]; then
  echo "Current credential version could not issue a session." >&2
  exit 1
fi

docker exec "$DB_CONTAINER" psql -U postgres -d postgres -X -q -v ON_ERROR_STOP=1 \
  -c "insert into public.verification_codes (
        user_id, code_hash, purpose, expires_at, used_at,
        handoff_token_hash, handoff_expires_at, verification_generation
      ) values
      (
        '$USER_ID', 'race-code-one', 'reset_password',
        clock_timestamp() + interval '10 minutes', clock_timestamp(),
        '$RACE_HANDOFF_ONE', clock_timestamp() + interval '10 minutes', 3
      ),
      (
        '$USER_ID', 'race-code-two', 'reset_password',
        clock_timestamp() + interval '10 minutes', clock_timestamp(),
        '$RACE_HANDOFF_TWO', clock_timestamp() + interval '10 minutes', 4
      );" >/dev/null

service_rpc "select public.consume_password_reset_and_revoke_sessions(
  '$USER_ID', '$RACE_HANDOFF_ONE', 'race-password-one'
);" >"$TMP_DIR/reset-race-one.txt" &
service_rpc "select public.consume_password_reset_and_revoke_sessions(
  '$USER_ID', '$RACE_HANDOFF_TWO', 'race-password-two'
);" >"$TMP_DIR/reset-race-two.txt" &
wait

race_reset_results="$(sed '/^$/d' "$TMP_DIR"/reset-race-*.txt)"
if [[ "$(wc -l <<<"$race_reset_results" | tr -d ' ')" != "1" \
  || "$race_reset_results" != "3" ]]; then
  echo "Concurrent sibling password reset handoffs did not produce one winner." >&2
  exit 1
fi

echo "Authentication issuance fencing, session revocation, layered rate limiting, privileges, and reset atomicity verified."
