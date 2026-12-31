// Print read-only SQL with synthetic source rows. No app tables or credentials.
import { readFileSync } from 'node:fs'

const source = readFileSync(new URL('./revision-usage.sql', import.meta.url), 'utf8')
const fixture = `
  classrooms as (
    select n as id, case when n = 2 then 1 else n end as teacher_id,
      case when n = 2 then current_timestamp end as archived_at,
      case when n = 3 then null when n in (2, 4) then current_date - 31 else current_date - 30 end as end_date
    from generate_series(1, 14) n
  ),
  account_plans(subject_user_id, management_source, plan_key) as (
    values (1,'trial','plus'), (3,'legacy','free'), (4,'billing','pro'), (5,'private-source','private-plan')
  ),
  assignments as (select id, id as classroom_id from classrooms),
  assignment_docs as (select id, id as assignment_id from assignments),
  assignment_doc_history as (
    select id as assignment_doc_id,
      case when id = 1 then current_date - 7 when id = 2 then current_date - 14
           when id = 3 then current_date - 15 else current_date end as created_at,
      case when id = 2 then 'submit' else 'autosave' end as trigger, '{"private-patch":1}'::jsonb as patch, null::jsonb as snapshot
    from assignments
  ),
  tests(id, classroom_id) as (values (1, 2)),
  test_attempts(id, test_id) as (values (1, 1)),
  test_attempt_history(test_attempt_id, created_at, trigger, patch, snapshot) as (
    values (1, current_date - 1, 'submit', null::jsonb, '{"private-snapshot":true}'::jsonb),
           (9, current_date + 1, 'autosave', null::jsonb, null::jsonb)
  ),`
const sql = source.replaceAll('public.', '').replace('with history as (', 'with ' + fixture + ' history as (')
const start = sql.lastIndexOf('select jsonb_build_object(')
const end = sql.indexOf(';', start)
if (sql.includes('public.') || !sql.includes(fixture) || start < 0 || end < 0) throw new Error('Update the fixture')
process.stdout.write(sql.slice(0, start) + ', result(snapshot) as (' + sql.slice(start, end) + `
), checked as (
  select snapshot, snapshot->'report' as report, snapshot#>'{report,project,all}' as total,
    pg_column_size('{"private-patch":1}'::jsonb) as p,
    pg_column_size('{"private-snapshot":true}'::jsonb) as s
  from result
)
select 1 / case when snapshot::text not like '%private-%'
  and (snapshot->>'historyRows')::int = 16
  and total = jsonb_build_object('rows',16,'bytes',14*p+s,'assignmentBytes',14*p,
    'snapshotBytes',s,'submissionBytes',p+s,'priorBytes',p,'recentBytes',p+s,'missingRows',1,'invalidTimes',1)
  and snapshot->'pastTerm' = jsonb_build_object(
    'keptAssignmentRows',1,'keptAssignmentBytes',p,'otherAssignmentBytes',p,
    'testBytes',s,'testSubmitBytes',s,'reviewRows',2,'recentReviewRows',2)
  and (report#>>'{owners,rank1,bytes}')::int = 2*p+s
  and (report#>>'{rooms,rank1,bytes}')::int = p+s
  and (report#>>'{owners,others,rows}')::int = 3
  and (report#>>'{rooms,others,rows}')::int = 4
  and (report#>>'{owners,unattributed,rows}')::int = 1
  and (report#>>'{states,archived,rows}')::int = 2
  and (report#>>'{states,undated,rows}')::int = 1
  and (report#>>'{states,ended,rows}')::int = 1
  and (report#>>'{plans,trial_plus,rows}')::int = 3
  and (report#>>'{plans,legacy_free,rows}')::int = 1
  and (report#>>'{plans,billing_pro,rows}')::int = 1
  and (report#>>'{plans,unknown,rows}')::int = 1
  and (report#>>'{plans,unassigned,rows}')::int = 9
  then 1 else 0 end as passed from checked;
rollback;
`)
