# Read-only resource report

Run on demand with trusted operator access. There is no web route, automatic
schedule, billing change or enforcement. The SQL reads allocated table sizes,
file metadata and classroom date counts. It never selects file names, account
identifiers, submissions or answers. Keep input and output outside the repository.

## Local check

Use a private limits file with independently verified allowances in bytes.
This example uses **synthetic** limits and omits both transfer observations.

```sh
set -o pipefail
umask 077
limits=$(mktemp)
printf '%s\n' '{"databaseLimitBytes":100000000,"storageLimitBytes":500000000}' > "$limits"
docker exec -i supabase_db_pika psql -XqAt -v ON_ERROR_STOP=1 -U postgres -d postgres \
  < scripts/resource-snapshot.sql | pnpm exec tsx scripts/resource-report.ts "$limits"
```

Exit 1 is expected with missing transfer evidence. For an authorized operator
sample, run the same SQL on the verified target using a read-only transaction and
an operator with complete visibility. Never use browser credentials. Keep the
single JSON row and matching limits file together privately. Supply the JSON
row on stdin. The command reads no application configuration and makes no
network requests. Do not invoke cleanup routes for monitoring.

## Optional transfer inputs

Add separate `uncached` and `cached` objects to the limits file for actual
organization usage. Each has this shape with its own observation time, measured
bytes, allowance and exact provider period. The following example is synthetic.

```json
{
  "observedAt": "2026-11-15T12:00:00Z",
  "previous": { "observedAt": "2026-11-14T12:00:00Z", "usedBytes": 34000000 },
  "usedBytes": 35000000,
  "limitBytes": 50000000,
  "cycle": { "start": "2026-11-01T00:00:00Z", "end": "2026-12-01T00:00:00Z" }
}
```

Use [provider usage](https://supabase.com/docs/guides/platform/manage-your-usage/egress),
including other projects in the organization. Do not substitute HTTP response
lengths. A simple linear forecast uses elapsed time at observation after one
full day. To check a recent change in pace, include the optional `previous`
cumulative reading from the same organization, meter and billing period.
Check the scope yourself. These inputs have no organization identifiers.
The earlier reading must be at or after the cycle start, strictly before the
latest observation and no larger than its total. Investigate resets or
corrections before comparing. Never combine cached and uncached bytes.

- `projectedPercent` uses the full cycle so far. `recent.changeBytes` covers
  the time since the previous reading. At 24 hours or more between readings,
  `recent.projectedPercent` adds growth at that rate for the remaining time
  to the bytes already used. Shorter gaps report only the change and elapsed
  milliseconds. A single reading keeps the original cycle projection.
- Example with 10 days left in a 30-day cycle and 40 of 100 GB used. A
  full-cycle pace of 2 GB per day would end at 60%. If yesterday showed
  32 GB, continuing at 8 GB per day would reach 120%. Either forecast
  reaching 100% prompts review. A slower recent pace never cancels a warning.
  Decisions use the unrounded fractions. Displayed percentages round to one
  decimal place.
- Confirm schedules, other projects and representative teaching days before
  attributing a warning. These scenarios assume steady rates. They cannot
  establish abuse, the cause of a spike or the resulting charges.

Database and file totals have no transfer cycle. Project files divided by the shared limit
are only this project's contribution. Unknown object sizes leave
`projectFilesAgainstSharedLimit.status` at `unknown` and suppress the percentage.
If fresh measured files alone reach 80%, 90% or 95% of the shared allowance,
the same object includes `minimumStatus` of `review`, `high` or `critical`
respectively. Respond to that warning while investigating the missing sizes.
For example, 95 MB measured against a 100 MB allowance with one unknown file
is already critical. The total could be larger. Missing sizes always require
review, even without a minimum warning. Stale readings cannot establish
current pressure.
Database size includes indexes and system data. Selected table sizes are a
partial breakdown. The report does not measure available disk, AI, hosting cost
or billable dollars. Dates alone do not establish classroom inactivity.

## Response

- Exit 0 covers normal and watch (at least 50%). Watch the next sample.
- Exit 1 means review. Check missing or stale observations first. The latest
  reading expires at 24 hours or at reset, whichever comes first. Review starts at 80% or a
  forecast reaching the limit. At 90% (high) and 95% (critical), investigate
  the largest contributors and prepare a scoped pause of optional work.
- Exit 2 means invalid evidence or failed input handling. Verify target, schema,
  limits, clock and cycle before retrying. The two date categories are disjoint
  subsets of unarchived classrooms. A file group with no measured objects must
  have zero known bytes. Object and byte totals must be safe integers. The
  database size must be positive and cover the selected tables. If allocation
  changes during measurement, collect a fresh snapshot. Never append private
  input to errors.

Confirm provider totals and investigate classroom impact before taking action.
Do not automatically shut down production, restrict student saves or change
plans. [Cost control coverage](https://supabase.com/docs/guides/platform/cost-control)
and [Vercel budgets](https://vercel.com/docs/spend-management) are independent.

## Investigate activity without collecting new events

Run the companion query using the same private access and output handling.

```sh
docker exec -i supabase_db_pika psql -XqAt -v ON_ERROR_STOP=1 -U postgres -d postgres \
  < scripts/resource-activity.sql
```

It compares two adjacent seven-day windows ending at today's Toronto midnight.
Counts include only retained assignment and test revisions, new journal entries
and test focus events. A change in retention can affect the comparison. A save
may produce multiple records or none. These are neither request counts nor a
measure of misconduct. Compare the same kinds of school days before investigating
a spike. A holiday can make the comparison misleading.

- Totals include every matching record. The unattributed subset has no classroom
  key. A missing key does not create another classroom.
- The first ten classrooms by combined current record count include a previous
  period comparison. Rank is local to the result. Never join separate reports
  by rank. Archive status is the status at observation.
- No recorded events means only that these sources show no retained events.
  Do not infer inactivity, identify students or change anyone's access.
- This on-demand scan has a timeout and can still incur database reads. Do not
  poll it. The output is sensitive even without names. Keep it out of logs and Git.

To exercise the contract, run `bash scripts/check-resource-activity.sh` with
Postgres tools and Node on PATH. The harness creates and retires an isolated,
Unix-socket-only test cluster. It uses synthetic rows and no configured app database.
