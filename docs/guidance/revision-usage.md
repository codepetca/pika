# Investigate revision storage

Use this private operator check to see how much assignment and test revision
data a project, classroom or teacher retains. Decide what warrants investigation
before considering a change to storage or eligibility. The report makes no
changes, sends no alerts and enforces no limits.

## Run locally

Use an authorized operator connection with full visibility and the account
plan and revision tables. Confirm the local container belongs to the intended
project first. The SQL needs no application environment or secrets. It runs
one snapshot in a read-only transaction with a five-second statement timeout
and one-second lock timeout. It refuses results filtered by row-level security.
An error or missing result leaves usage unknown. Never change grants, disable
protections or lengthen timeouts to obtain the report.

The three arguments are example review budgets in whole bytes for **project,
one owner, one room**, in that order. Choose them specifically for the combined
patch and snapshot columns. They have no effect on account plans. Keep the
snapshot private and outside Git.

```sh
set -o pipefail
umask 077
docker exec -i supabase_db_pika psql -XqAt -v ON_ERROR_STOP=1 -U postgres -d postgres \
  < scripts/revision-usage.sql | pnpm exec tsx scripts/revision-usage.ts 100000000 40000000 20000000
```

- Exit 0 means no review thresholds or flagged gaps, or an explicitly empty
  history. Exit 1 means review the result. Exit 2 means unusable input.
  A failed database command invalidates the check regardless of the CLI result.
- At 80% of the selected budget, inspect the feature split and the last two
  weeks. At 100%, check the repeated reads, draft patterns and provider meter
  with the owner. Review gaps before drawing conclusions. Snapshots expire at
  24 hours. No estimate here supports deleting work or interrupting student
  saves, submissions, grading, ongoing tests or recovery.
- The CLI reads one snapshot on stdin. To inspect every group, run the same
  SQL separately or inspect the original JSON locally. Keep names, content,
  credentials, paths and durable identifiers out of tickets and logs.
  Do not automate this full scan without a measured database budget.

## Interpret the snapshot

- **Scope.** Byte totals are PostgreSQL column sizes at observation time,
  including stored compression where applicable. They exclude row overhead,
  indexes, other tables, files, backups, transfer and provider costs. A full
  database size reading is a separate measurement. Empty payloads with both
  SQL columns null count as missing. A malformed document is not detected.
- **Features.** Assignment and test bytes partition the total. Subtract
  assignment bytes from total bytes for tests. Snapshot and submit-trigger
  bytes can overlap each other and both features. Never add them to the total.
- **Attribution.** Each grouping reconciles independently to the project.
  Every retained revision follows the current classroom and its current owning
  teacher even after archive. Ties are ordered privately. Owner and classroom
  ranks are separate, snapshot-local positions. Never join ranks across groups
  or snapshots. Each list stops at ten. The combined remainder never represents
  one account. When the tenth rank is already at a warning level, more alerts
  may be hidden there. Missing joins stay in the unattributed group.
- **Recorded plans.** Labels combine the recorded management source and
  internal key. They do not identify a public offer, payment status, historical
  sponsor or effective entitlement. For instance, a billing key of plus can
  back a public Pro offer. Unassigned includes owners with no plan row.
  Never classify those accounts as Free. Classroom status uses archive first,
  then missing end date, then an end date more than 30 days ago. Dates alone
  cannot establish inactivity or permit pausing a classroom.
- **Time.** Recent and prior bytes cover the last seven complete Toronto
  calendar days and the seven before them, ending at midnight today. Rows
  from today are still in totals. Future or missing timestamps need review.
  The windows describe retained rows by creation timestamp. Edits, coalescing,
  restores and cleanup prevent inferring write volume or net growth.
- **Response.** Check which optional reads or storage patterns explain the
  change. An unusually large class or a busy exam is not evidence of abuse.
  Investigate outside the app through authorized operator procedures only.

## Verify

The fixture substitutes synthetic relation expressions, including shared
ownership, an archived classroom, missing joins, invalid times, both features,
hidden ranks and unknown plans. It emits 1 on success. The second command
checks reconciliation, thresholds, freshness, privacy and process exit codes.

```sh
set -o pipefail
node scripts/check-revision-usage.mjs | docker exec -i supabase_db_pika \
  psql -XqAt -v ON_ERROR_STOP=1 -U postgres -d postgres
pnpm exec vitest run tests/lib/server/revision-usage.test.ts
```
