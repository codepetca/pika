#!/usr/bin/env bash
# Isolated synthetic contract. Never connect to an existing application database.
set -euo pipefail
unset PGHOSTADDR PGSERVICE PGSERVICEFILE PGOPTIONS PGPORT PGDATABASE PGUSER PGHOST PGPASSWORD PGPASSFILE
cd "$(dirname "$0")/.."
work=$(mktemp -d /tmp/pika-resource.XXXXXXXX)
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
local_psql <<'SQL'
set timezone = 'America/Toronto';
create table public.classrooms (id int primary key, archived_at timestamptz, title text default 'PRIVATE');
create table public.assignments (id int primary key, classroom_id int);
create table public.assignment_docs (id int primary key, assignment_id int);
create table public.assignment_doc_history (assignment_doc_id int, created_at timestamptz, snapshot text default 'PRIVATE');
create table public.tests (id int primary key, classroom_id int);
create table public.test_attempts (id int primary key, test_id int);
create table public.test_attempt_history (test_attempt_id int, created_at timestamptz);
create table public.entries (classroom_id int, created_at timestamptz);
create table public.test_focus_events (test_id int, created_at timestamptz);
insert into public.classrooms (id, archived_at) values (60001, null), (60002, now()), (60003, null);
insert into public.assignments values (100,60001);
insert into public.assignment_docs values (200,100);
insert into public.assignment_doc_history (assignment_doc_id,created_at) values
  (200,current_date - 14), (200,current_date - 7), (200,current_date), (200,current_date - 15);
insert into public.tests values (300,60002);
insert into public.test_attempts values (400,300);
insert into public.test_attempt_history values (400, current_date - 2);
insert into public.test_focus_events values (300, current_date - 1);
insert into public.entries values (60001, current_date - 8), (60002, current_date - 11);
SQL
check_result() {
  local_psql -f scripts/resource-activity.sql > "$work/output"
  node --input-type=module - "$work/output" "$1" <<'JS'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
const raw = readFileSync(process.argv[2], 'utf8')
assert.doesNotMatch(raw, /PRIVATE|6000[123]|classroom_id|student_id/)
const { classrooms, totals, leaders, activeInSample } = JSON.parse(raw)
assert.equal(classrooms, Number(process.argv[3]))
assert.equal(activeInSample, 2)
assert.deepEqual(totals, {
  current: { assignmentRevisions: 1, testRevisions: 1, entries: 0, focusEvents: 1 },
  previous: { assignmentRevisions: 1, testRevisions: 0, entries: 2, focusEvents: 0 },
})
assert.equal(leaders.length, 2)
assert.deepEqual(leaders[0], { archived: true, current: { assignmentRevisions: 0, testRevisions: 1, entries: 0, focusEvents: 1 }, previous: { assignmentRevisions: 0, testRevisions: 0, entries: 1, focusEvents: 0 } })
JS
}
check_result 3
local_psql -c "insert into public.classrooms (id) select generate_series(1,100)"
check_result 103
local_psql -c "insert into public.entries select id, now() - interval '2 days' from public.classrooms where id <= 100; insert into public.entries values (null, now() - interval '2 days')"
local_psql -f scripts/resource-activity.sql > "$work/output"
node --input-type=module - "$work/output" <<'JS'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
const { totals, leaders, activeInSample, unattributed } = JSON.parse(readFileSync(process.argv[2], 'utf8'))
assert.equal(leaders.length, 10)
assert.equal(activeInSample, 102)
assert.equal(totals.current.entries, 101)
assert.equal(unattributed.current.entries, 1)
JS
local_psql -c 'truncate public.entries, public.test_focus_events, public.test_attempt_history, public.assignment_doc_history'
local_psql -f scripts/resource-activity.sql > "$work/output"
node --input-type=module - "$work/output" <<'JS'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
const { totals, leaders, activeInSample } = JSON.parse(readFileSync(process.argv[2], 'utf8'))
assert.deepEqual(leaders, [])
assert.equal(activeInSample, 0)
assert.deepEqual(totals.current, { assignmentRevisions: 0, testRevisions: 0, entries: 0, focusEvents: 0 })
assert.deepEqual(totals.previous, totals.current)
JS
echo 'Resource activity checks passed'
