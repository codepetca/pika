// Pipe to local psql with ON_ERROR_STOP=1. Replace the report's source tables
// with synthetic CTEs, retaining the read-only transaction and exact grouping.
import { readFileSync } from 'node:fs'

const report = readFileSync(new URL('./resource-ai.sql', import.meta.url), 'utf8')
const source = `
  classrooms as (select generate_series(1, 12) as id),
  assignments as (select id, id as classroom_id from classrooms),
  tests as (select * from assignments),
  assignment_ai_grading_run_items(assignment_id, attempt_count) as (values (1,3), (1,0)),
  test_ai_grading_run_items(test_id, attempt_count) as (values (1,2)),
  log_summaries(classroom_id) as (select id from classrooms union all select null::integer),
  paper_scan_batches(id, test_id) as (values (1,1)),
  paper_writing_drafts(batch_id, suggestion) as (values (1,'private draft'), (1,null)),
  grading_record as (select jsonb_build_object(
    'providerRequestCount', 2, 'batchSize', 3, 'gradingRequestId', 'private request',
    'tokenUsage', jsonb_build_object('inputTokens', 80, 'outputTokens', 20, 'totalTokens', 100)
  ) as data),
  test_responses(test_id, ai_grading_provenance) as (
    -- Two surviving copies of a three-response batch. A second request
    -- appearing on two tests must be excluded rather than charged twice.
    select 1, data from grading_record cross join generate_series(1, 2)
    union all select i, data || '{"gradingRequestId":"private conflict"}'::jsonb
      from grading_record cross join generate_series(1, 2) i
    -- Also exclude disagreement within one test and copies beyond the batch size.
    union all select 1, data || jsonb_build_object('gradingRequestId', 'private disagreement', 'providerRequestCount', n)
      from grading_record cross join generate_series(1, 2) n
    union all select 1, data || '{"gradingRequestId":"private oversized"}'::jsonb
      from grading_record cross join generate_series(1, 4)
    -- A copied request can have identical counters but inconsistent metadata.
    union all select 1, data || jsonb_build_object('gradingRequestId', 'private changed model', 'model', n::text)
      from grading_record cross join generate_series(1, 2) n
    -- Oversized batches must be rejected even when all copies match exactly.
    union all select 1, data || '{"gradingRequestId":"private repeated","batchSize":20}'::jsonb
      from grading_record cross join generate_series(1, 2048)
    -- Keep one complete batch at the limit, even when usage is unknown.
    union all select 1, data || '{"gradingRequestId":"private complete","batchSize":20,"tokenUsage":{"inputTokens":80,"outputTokens":20,"totalTokens":null}}'::jsonb
      from grading_record cross join generate_series(1, 20)
  ),
  assignment_docs(assignment_id, ai_grading_provenance) as (
    select 1, data from grading_record
    union all select 1, data || '{"tokenUsage":null}'::jsonb from grading_record
    union all select 1, data || '{"tokenUsage":{"totalTokens":8,"inputTokens":6,"outputTokens":3}}'::jsonb from grading_record
    union all select 1, '{"providerRequestCount":0,"tokenUsage":null}'::jsonb
    union all select 1, null
  ),`

const query = report.replaceAll(/\b(?:public|private)\./g, '').replace('with test_batches', 'with ' + source + '\n test_batches')
const start = query.lastIndexOf('\nselect jsonb_build_object(')
const end = query.lastIndexOf(';\nrollback;')
if (start < 0 || end <= start || !query.includes(source)) throw new Error('Check the resource report fixture')
process.stdout.write(query.slice(0, start) + ', snapshot(result) as (' + query.slice(start, end) + `
), expected as (
  select '{"assignmentRequests":6,"assignmentKnownTokens":100,"assignmentUnknownUsage":2,
    "assignmentItems":2,"assignmentExtraAttempts":2,"testRequests":4,"testUnknownUsage":1,"testKnownTokens":100,
    "testItems":1,"testExtraAttempts":1,"paperDrafts":1,"summaries":1}'::jsonb as metrics
)
select 1 / case when (
  result->>'representedClassrooms' = '12' and result->>'excludedTestRequests' = '5'
  and result#>'{retained,rank1}' = metrics
  and result#>'{retained,total}' = metrics || '{"summaries":13}'::jsonb
  and result#>'{retained,remaining}' = '{"summaries":2}'::jsonb
  and result#>'{retained,unattributed}' = '{"summaries":1}'::jsonb
  and result#>'{retained,rank10}' = '{"summaries":1}'::jsonb
  and result#>'{retained,rank11}' is null
  and result::text not like '%private%'
) then 1 else 0 end as passed from snapshot, expected;
rollback;
`)
