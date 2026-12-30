#!/usr/bin/env bash
# Standalone contract. An empty, private cluster listens on a Unix socket only.
set -euo pipefail
# Keep the server on the same default socket port as the clean psql process.
unset PGHOSTADDR PGSERVICE PGSERVICEFILE PGOPTIONS PGPORT PGDATABASE PGUSER PGHOST PGPASSWORD PGPASSFILE
cd "$(dirname "$0")/.."
work=$(mktemp -d /tmp/pika-demand.XXXXXXXX)
cleanup() {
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

node --input-type=module - "$work" <<'JS'
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { readFileSync } from 'node:fs'

const report = readFileSync('scripts/paper-demand.sql', 'utf8')
const socket = process.argv[2]
const run = (input, owner = '12', shared = '36') => spawnSync('psql', [
  '-XqAt', '-h', socket, '-U', 'postgres', '-d', 'postgres', '-v', 'ON_ERROR_STOP=1',
  '-v', 'owner_limit=' + owner, '-v', 'shared_limit=' + shared,
], { input, encoding: 'utf8', env: { PATH: process.env.PATH } })
const ok = input => {
  const result = run(input)
  assert.equal(result.status, 0, result.stderr)
  return result.stdout.trim()
}

ok(`
  create schema private;
  create table private.paper_usage_windows(teacher_id uuid, local_day date, suggestions bigint);
  create role anon;
  create role authenticated;
  create role service_role;
  create role authenticator;
  grant usage on schema private to public;
  grant select on private.paper_usage_windows to public;
`)
const yesterday = '2026-03-08'
const today = '2026-03-09'
const before = '2026-03-09T03:59:59Z'
const after = '2026-03-09T04:00:00Z'
const source = `
  truncate private.paper_usage_windows;
  insert into private.paper_usage_windows values
    (gen_random_uuid(), '2026-03-08', 900),
    (null, '2026-03-09', 36),
    (gen_random_uuid(), '2026-03-09', 24),
    (gen_random_uuid(), '2026-03-09', 12);
`
const read = (at, setup = '') => {
  const query = report.replaceAll('statement_timestamp()', "'" + at + "'::timestamptz")
  const row = JSON.parse(ok(setup + '\n' + query))
  assert.equal(Date.parse(row.observedAt), Date.parse(at))
  delete row.observedAt
  return row
}
const blank = { day: today, ownerLimit: 12, sharedLimit: 36, owners: 0, ownersOver: 0,
  ownerClaims: 0, sharedClaims: null, sharedOver: null, status: 'missing' }
assert.deepEqual(read(after), blank)
assert.deepEqual(read(before, source), { ...blank, day: yesterday, owners: 1, ownersOver: 1,
  ownerClaims: 900, status: 'inconsistent' })
const full = { ...blank, owners: 2, ownersOver: 1, ownerClaims: 36, sharedClaims: 36,
  sharedOver: false, status: 'matched' }
assert.deepEqual(read(after), full)
assert.deepEqual(read(after, 'update private.paper_usage_windows set suggestions=37 where teacher_id is null;'),
  { ...full, sharedClaims: 37, sharedOver: true, status: 'partial' })
assert.deepEqual(read(after, 'delete from private.paper_usage_windows where teacher_id is not null;'),
  { ...blank, sharedClaims: 37, sharedOver: true, status: 'partial' })
assert.deepEqual(read(after, source + 'delete from private.paper_usage_windows where teacher_id is null;'),
  { ...full, sharedClaims: null, sharedOver: null, status: 'inconsistent' })
assert.deepEqual(read(after, source + 'update private.paper_usage_windows set suggestions=35 where teacher_id is null;'),
  { ...full, sharedClaims: 35, status: 'inconsistent' })
assert.deepEqual(read(after, `
  delete from private.paper_usage_windows where local_day = '2026-03-09';
  insert into private.paper_usage_windows values (null, '2026-03-09', 40);
  insert into private.paper_usage_windows select gen_random_uuid(), '2026-03-09', 10
    from generate_series(1, 4);
`), { ...full, owners: 4, ownersOver: 0, ownerClaims: 40, sharedClaims: 40, sharedOver: true })
assert.deepEqual(read(after, "insert into private.paper_usage_windows values (gen_random_uuid(), '2026-03-10', 1);"),
  { ...full, owners: 4, ownersOver: 0, ownerClaims: 40, sharedClaims: 40, sharedOver: true, status: 'inconsistent' })
assert.deepEqual(read(after, "delete from private.paper_usage_windows where local_day >= '2026-03-09';"), blank)
for (const role of ['anon', 'authenticated', 'service_role', 'authenticator']) {
  const result = run('set role ' + role + ';\n' + report)
  assert.notEqual(result.status, 0)
  assert.equal(result.stdout, '')
  assert.match(result.stderr, /dedicated operator/)
}
for (const value of ['0', '01', '+1', '-1', '1.5', '1e2', ' 1', '9007199254740992', "1'2", '']) {
  for (const pair of [[value, '36'], ['12', value]]) {
    const result = run(report, ...pair)
    assert.notEqual(result.status, 0)
    assert.equal(result.stdout, '')
    assert.match(result.stderr, /review limits/)
  }
}
assert.equal(run(report, '9007199254740991', '9007199254740991').status, 0)
console.log('Paper demand checks passed')
JS
