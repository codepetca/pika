#!/usr/bin/env bash
# Isolated synthetic contract. Never connect to an existing application database.
set -euo pipefail
unset PGHOSTADDR PGSERVICE PGSERVICEFILE PGOPTIONS PGPORT PGDATABASE PGUSER PGHOST PGPASSWORD PGPASSFILE
cd "$(dirname "$0")/.."
work=$(mktemp -d /tmp/pika-history.XXXXXXXX)
cleanup() {
  # A second cancellation must not interrupt shutdown of the owned cluster.
  trap '' HUP INT TERM
  if [[ -f "$work/db/postmaster.pid" ]]; then
    pg_ctl -D "$work/db" -m fast -w stop >/dev/null || return 1
  fi
  rm -rf -- "$work"
}
trap cleanup EXIT
trap 'exit 129' HUP
trap 'exit 130' INT
trap 'exit 143' TERM
initdb -D "$work/db" -A trust --no-locale -E UTF8 -U postgres >/dev/null
pg_ctl -D "$work/db" -o "-c listen_addresses='' -k $work" -l "$work/log" -w start >/dev/null
local_psql() {
  psql -XqAt -v ON_ERROR_STOP=1 -h "$work" -d postgres -U postgres "$@"
}
local_psql -c 'create role anon; create role authenticated; create role service_role bypassrls;'
local_psql -f supabase/migrations/124_cleanup_history_cron_run_ledger.sql
report() {
  local_psql -v VERBOSITY=verbose -c "set role $1" -f scripts/cleanup-history-activity.sql
}
for role in anon authenticated; do
  if report "$role" >/dev/null 2>"$work/denied"; then
    echo "Unexpected ledger access for $role" >&2
    exit 1
  fi
  grep -q '42501' "$work/denied"
done
report service_role > "$work/empty"
local_psql <<'SQL'
set timezone = 'America/Toronto';
insert into public.cleanup_history_cron_runs
  (invocation_source, schedule, deployment_id, status, started_at, completed_at, http_status, error_code, metrics)
select source, case when n = 3 then '0 8 * * *' when source = 'vercel_cron' then '0 7 * * *' end,
  'private-marker', status,
  current_date - n, case when status <> 'running' then current_date - n end,
  case status when 'succeeded' then 200 when 'failed' then 500 when 'skipped_overlap' then 409 end,
  case status when 'failed' then 'private_error' when 'skipped_overlap' then 'overlap' end,
  jsonb_strip_nulls(jsonb_build_object(
    'expired_classrooms_scanned', scanned, 'assignment_history_deleted', assignments,
    'test_history_deleted', tests, 'history_rows_deleted', total))
from (values
  (15, 'vercel_cron', 'succeeded', 1, 2, 3, 5),
  (14, 'vercel_cron', 'succeeded', 1, 0, 0, 0),
  (13, 'manual', 'succeeded', 1, 2, 3, 5),
  (12, 'vercel_cron', 'failed', 1, 0, 0, 0),
  (11, 'vercel_cron', 'running', 1, 0, 0, 0),
  (10, 'vercel_cron', 'skipped_overlap', 1, 0, 0, 0),
  (9, 'vercel_cron', 'succeeded', 1, 0, null, 0),
  (8, 'vercel_cron', 'succeeded', 1, 0, 0, 1),
  (7, 'vercel_cron', 'succeeded', 0, 2, 0, 2),
  (6, 'vercel_cron', 'succeeded', 1, 0, 0, 0),
  (6, 'vercel_cron', 'failed', 1, 0, 0, 0),
  (5, 'vercel_cron', 'succeeded', 0, 0, 0, 0),
  (4, 'vercel_cron', 'succeeded', 1, 3, 8, 11),
  (4, 'manual', 'succeeded', 100, 0, 0, 0),
  (3, 'vercel_cron', 'succeeded', 1, 0, 0, 0),
  (0, 'vercel_cron', 'succeeded', 1, 2, 3, 5)
) v(n, source, status, scanned, assignments, tests, total);
SQL
report service_role > "$work/mixed"
node - "$work" <<'JS'
const assert = require('node:assert/strict')
const read = name => require('node:fs').readFileSync(process.argv[2] + '/' + name, 'utf8')
const empty = JSON.parse(read('empty'))
assert.equal(empty.days.length, 14)
assert(empty.days.every(day => day.outcome === 'missing'))
const result = JSON.parse(read('mixed'))
const days = result.days
assert.deepEqual(Object.keys(result).sort(), ['days', 'through', 'version'])
assert.equal(result.version, 1)
assert.equal(days.at(-1).day, result.through)
assert.deepEqual(days.map(day => day.outcome), [
  'empty_scan', 'missing', 'failed', 'running', 'overlap', 'incomplete', 'incomplete',
  'incomplete', 'multiple', 'no_expired', 'removed', 'incomplete', 'missing', 'missing'
])
for (const day of days) {
  assert.deepEqual(Object.keys(day).sort(), [
    'assignments', 'day', 'failed', 'manual', 'outcome', 'overlaps', 'running', 'scanned', 'scheduled', 'tests'
  ])
  if (!['no_expired', 'empty_scan', 'removed'].includes(day.outcome)) {
    assert.deepEqual([day.scanned, day.assignments, day.tests], [null, null, null])
  }
}
assert.equal(days[1].manual, 1)
assert.equal(days[8].failed, 1)
assert.equal(days[8].scheduled, 2)
assert.deepEqual([days[10].scanned, days[10].assignments, days[10].tests], [1, 3, 8])
assert.equal(days[11].scheduled, 1)
assert(!read('mixed').includes('0 8 * * *'))
assert(!read('mixed').includes('private'))
console.log('Cleanup history activity contract passed.')
JS
