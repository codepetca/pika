// Emit a read-only local SQL fixture. No users, credentials or source tables.
import { readFileSync } from 'node:fs'

const sql = readFileSync(new URL('./grading-watch.sql', import.meta.url), 'utf8')
const fixture = `
  classrooms(id,teacher_id) as (values (101,7),(102,8),(103,8),(104,9)),
  assignments(id,classroom_id) as (values (1,101),(2,102),(3,103),(4,104)),
  tests(id,classroom_id) as (values (1,102),(2,102),(3,103)),
  assignment_ai_grading_runs(id,worker_contract_version) as (values (1,1),(2,0),(3,1)),
  assignment_ai_grading_run_items(assignment_id,student_id,run_id,created_at,updated_at,attempt_count) as (
    select 1,n,1,t,t,1 from generate_series(1,35) n cross join times
    union all select 2,1,2,t,t,3 from times
    union all select 2,1,3,t,t,2 from times
    union all select 3,1,1,b,b,2 from times
    union all select 3,2,2,t - interval '1 second',t,1 from times
    union all select 3,2,1,b + interval '1 hour',b + interval '1 hour',1 from times
    union all select 4,1,1,at_time,at_time,1 from bounds
  ),
  test_ai_grading_run_items(test_id,response_id,created_at,updated_at,attempt_count) as (
    select 1,n,t,t,1 from generate_series(1,35) n cross join times
    union all select 1,36,b,t,2 from times
    union all select 1,37,b,t,6 from times
    union all select 2,38,b,t,5 from times
    union all select 3,39,b,t,5 from times
  ),
  effective_feature_entitlements(subject_user_id,feature_key,quota_limit,enabled,starts_at,expires_at) as (
    select 1,'grading.ai',100,true,t,null::timestamptz from times
    union all select 2,'grading.ai',null,true,t,null from times
    union all select 3,'grading.ai',0,true,t,null from times
    union all select 4,'grading.ai',1,false,t,null from times
    union all select 5,'grading.ai',1,true,t,at_time from times
    union all select 6,'grading.ai',1,true,at_time + interval '1 hour',null from times
    union all select 7,'classroom.create',1,true,t,null from times
    union all select n,'grading.ai',10000,true,t,null from times cross join generate_series(8,12) n
  ),
  feature_usage_reservations(subject_user_id,feature_key,entitlement_revision,units,status,expires_at) as (
    select 1,'grading.ai',1,60,'settled',t from times
    union all select 1,'grading.ai',2,30,'reserved',at_time + interval '1 hour' from times
    union all select 1,'grading.ai',2,10,'reserved',at_time from times
    union all select 1,'grading.ai',2,10,'released',t from times
    union all select 3,'grading.ai',1,1,'settled',t from times
    union all select 4,'grading.ai',1,2,'settled',t from times
    union all select 5,'grading.ai',1,2,'settled',t from times
    union all select 6,'grading.ai',1,2,'settled',t from times
    union all select n,'grading.ai',1,units,'settled',t
      from times cross join (values (8,7999),(9,8000),(10,8999),(11,9499),(12,9500)) q(n,units)
    -- Disabled, expired, future and missing entitlements have open holds.
    union all select n,'grading.ai',1,3,'reserved',at_time + interval '1 minute'
      from times cross join generate_series(4,7) n
    union all select 4,'grading.ai',1,1,'reserved',at_time from times
    union all select 4,'grading.ai',1,1,'released',at_time + interval '1 minute' from times
    union all select 2,'grading.ai',1,1,'reserved',at_time + interval '1 minute' from times
    union all select 7,'classroom.create',1,1,'reserved',at_time + interval '1 minute' from times
  ),`

const base = sql.replaceAll(/\bpublic\./g, '')
const anchor = '), items as ('
const index = base.lastIndexOf('\nselect jsonb_build_object(')
const end = base.lastIndexOf(';\nrollback;')
if (!base.includes(anchor) || index < 0 || end <= index) throw new Error('Review fixture against grading-watch.sql')
const prefix = base.slice(0, index).replace(anchor, `), times as (
  select at_time, at_time - interval '1 hour' as t, at_time - interval '169 hours' as b from bounds
),${fixture} items as (`)
process.stdout.write(prefix + ', snapshot(result) as (' + base.slice(index, end) + `
)
select 1 / case when result - 'observedAt' = '{
  "repeatReach":{"classrooms":2,"owners":1,"peakClassroomsPerOwner":2},
  "queues": {
    "assignments":{"created":37,"comparison":1,"outsideMeter":1,"touchedOutsideMeter":2,"touchedItems":38,
      "attempts":41,"peakAttemptsPerTarget":5,"repeatedTargets":1,"repeatedClassrooms":1},
    "tests":{"created":35,"comparison":4,"outsideMeter":35,"touchedOutsideMeter":39,"touchedItems":39,
      "attempts":53,"peakAttemptsPerTarget":6,"repeatedTargets":3,"repeatedClassrooms":2}
  },
  "ledger":{"limitedOwners":6,"uncappedOwners":1,"zeroLimitWithUsage":1,
    "expiredHolds":2,"holdsWithoutEntitlement":4,"peakBasisPoints":9500,
    "ownersAtOrAbove":{"review":5,"high":3,"critical":1}}
}'::jsonb then 1 else 0 end as passed from snapshot;
rollback;
`)
