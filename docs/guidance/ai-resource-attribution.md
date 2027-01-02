# AI resource attribution

Use two independent views when investigating cost. The private SQL report
groups retained work by classroom. Operational diagnostics describe individual
grading operations without a classroom key. Never link the two by timestamp,
rank, learner, prompt size or other indirect identifiers. Neither is a bill.

## Read-only classroom snapshot

Requires the paper review schema through migration 349 and trusted operator
access to the public and private source tables. No application endpoint,
schedule, grant or migration is added. Keep results private and outside Git.
For a verified local database with those tables, run

```sh
docker exec -i supabase_db_pika psql -XqAt -v ON_ERROR_STOP=1 -U postgres -d postgres \
  < scripts/resource-ai.sql
```

Use an authorized read-only operator session for any other target. The query
scans retained history and aborts after eight seconds. Treat failures, missing
permissions and incomplete schemas as unknown. Never disable row security or
extend production timeouts to obtain a result.

Run this once per investigation and reuse the private snapshot while reviewing
it. Avoid polling or automatic retries. In a local PostgreSQL 17 comparison
with 7,200 test responses, 7,200 assignment documents and 4 MB of work memory,
grouping identical records before checking for conflicts avoided temporary
writes for both ten-answer batches and single answers. Median query time in
seven runs fell from 24.5 to 18.0 ms for batches and 34.5 to 31.2 ms for
single answers. Both reports returned the same counters. Larger records,
different memory settings and different plans can still cause temporary
writes. A lock wait can abort the report after one second. Leave the last
successful snapshot clearly dated on failure.

The result covers current retained rows across all dates. Replacement,
retention, deletion or restore can change counts without new provider work.

- Compare the top ten classroom buckets only within this snapshot. They sort by
  retained requests, then saved drafts plus summaries. Ranks are temporary.
  The total includes the remaining and unattributed buckets. Missing counters
  mean no matching rows in this snapshot. An empty report has no evidence of
  usage and does not establish zero spend.
- Assignment requests use the current document provenance, including copied
  repository review results. Test requests count one surviving consistent
  provenance per grading request ID, even for partially retained batches.
  Group by test and full provenance before comparing request IDs. Two
  variants can have identical counters but disagree about the model. Count
  a conflicting or oversized request once in the excluded total and omit
  every copy from classroom usage.
  Grading provenance can be replaced or supplied through a teacher workflow.
  Never use it for enforcement, payment or abuse decisions.
- Known tokens cover positive-request operations with reconciled input, output
  and total tokens. Unknown usage counts positive-request operations without a
  complete breakdown. Zero-request heuristic results add no usage. Provider
  fallback can make totals unknown. Compare directly to provider statements.
- Items count retained background queue items, including pending work.
  Extra attempts sum recorded attempts beyond the first per item. One batch
  may cover several items. Attempts do not measure HTTP retries.
- Summaries and saved paper drafts count current records, excluding pending
  draft leases. These records can expire. They omit cache reads, failed work,
  overwritten results and the number of provider calls needed to prepare them.

To exercise the aggregation without underlying tables, pipe the synthetic
fixture to a local PostgreSQL session. Expect a single 1 and a successful exit.

```sh
set -o pipefail
node scripts/check-resource-ai.mjs | docker exec -i supabase_db_pika \
  psql -XqAt -v ON_ERROR_STOP=1 -U postgres -d postgres
```

## Operational telemetry

The existing AI prompt logger accepts fixed labels and numeric counters only.
Unrecognized labels become `other`. Missing or invalid counters become null.
A response count describes grading outputs requested. The provider request
count records calls reported by the adapter, including reported retries.
A successful provider operation can still fail a later check or save. Events
may be missing, including failed requests, so never subtract missing usage as
zero. Logs must not affect grading, retries or provider selection.

Paper diagnostics require the separate server-only exact setting
`PIKA_PAPER_USAGE_TELEMETRY_ENABLED=true`. Leave it unset or false until a
separate review of logging volume, retention and privacy. This switch cannot
authorize provider calls, alter the handwriting opt-in or override the global
AI stop. When enabled, expect one combined event for the two image reads,
an event for any successful reference generation and one per successful
text grading operation. An incomplete image pair has unknown request count
and token usage. Reader model denotes the requested model. Existing cache
hits initiate no new reads. To stop paper diagnostics, unset the switch.
No paper calls or synthetic traffic are needed to inspect retained work.

Continue to follow the [grading egress rules](ai-grading-egress.md) and
[existing assignment admission contract](grading-architecture.md). This
diagnostic does not reserve budget, settle usage or change classroom access.
