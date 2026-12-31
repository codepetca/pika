# Grading queue and quota alerts

Use this private operator check on demand when processing or spend appears
unusual. It reads the existing Assignment and Test grading queues and the
`grading.ai` reservation ledger. It never calls providers, changes access,
releases reservations, sends notifications or starts workers. It adds no
schedule, web route, storage, grants or migrations.

## Run privately

Use a verified, authorized operator session with full visibility, including
the existing metering schema through migration 204. The query uses a read-only
transaction, one-second lock timeout and eight-second statement timeout.
Postgres refuses results filtered by row-level security. Do not grant
application users access or interpret errors as zero activity.

For a local Supabase database, run from the checkout root:

```sh
set -o pipefail
umask 077
docker exec -i supabase_db_pika psql -XqAt -U postgres -d postgres -v ON_ERROR_STOP=1 \
  < scripts/grading-watch.sql | pnpm exec tsx scripts/grading-watch.ts
```

Use the SQL and CLI from the same revision. Older snapshots still parse. A
missing touched-work or open-hold counter produces `coverage.incomplete` on
the current sample. Refresh with the current query before declaring it clear.

Only feed the single line of JSON from the SQL to the CLI. Two lines, older
first, from the same target give a comparison for samples at most one hour
apart. The CLI cannot verify that the operator selected the same target.
Do not pipe pretty-printed CLI results back into it. Keep snapshots outside
Git in an owner-only directory and discard them after investigation.

- Exit 0 means no current signal or coverage gap in these checks.
- Exit 1 means investigate a signal, missing coverage or stale evidence.
  Observations at least 15 minutes old suppress all conclusions. A watch
  level alone does not require action.
- Exit 2 means malformed input, invalid ordering or a future observation.
  Verify the source, clock, access and schema before relying on any result.

## How widespread is the warning?

- For each queue, compare `repeatedTargets` with `repeatedClassrooms`. Three
  responses with five attempts each might all come from one class. A class
  counts once per queue, even across tasks. The two queues can include the
  same class. Do not add their classroom counts.
- `repeatReach` counts distinct classrooms with repeated work across both
  queues, their current owners and the largest number of those classrooms
  belonging to any one owner (`peakClassroomsPerOwner`). For example, two
  assignment rooms and two test rooms can represent three rooms if one
  appears in both. With two owners the peak in that case is two. Check for
  shared marking schedules or a retry problem before investigating abuse.
  No identifiers leave the database. This count does not establish who
  requested grading, who pays or whether the owner reached a quota.
  Older snapshots omit this section. Never interpret missing reach as zero.
- Compare `ledger.ownersAtOrAbove` with `limitedOwners`. The counts are
  cumulative. An owner at 95% counts toward `review` (80%), `high` (90%)
  and `critical` (95%). A peak of 95% with one of six owners at review
  calls for a different investigation than five of six. Compare scheduled
  marking, worker failures and the shared budget before intervening.
- The ledger covers all active positive limits, including owners with no
  recent queue items. It does not link those owners to repeated targets.
  Older snapshots without these counts cannot show reach. Missing counts
  stay absent. Use a fresh query to compare reach.
- Inconsistent totals, a Test item counted as metered, or a threshold count
  that contradicts the peak cause exit 2. Re-export the original snapshot.

## Interpreting a signal

Queue windows end at the observation instant, exclusive. The comparison
uses an equal hour exactly 168 hours earlier. This can differ from the local
hour around daylight saving changes. Compare school schedules, exams and
holidays before attributing a change to abuse.

| Signal | Meaning and first response |
|---|---|
| `volumeChange` | At least 100 newly queued items, at least triple a comparison hour with 10 or more. Check for a planned assessment or a teacher regrading a class. |
| `repeatWork` | At least five recorded attempts for one assignment and learner, or one test and response, summed across items last updated within the hour. Compare retry and worker health before considering a scoped pause. |
| `quotaPressure` | The highest utilization across active owners with a positive limit has reached 80%. Investigate at 80%, prepare a scoped response at 90% and escalate at 95%. Watch starts at 50%. |
| `expiredHolds` | Reserved rows passed expiry. Check recovery workers. Do not release holds manually from a report. |
| `holdsWithoutEntitlement` | Unexpired reservations have no currently enabled grading entitlement in its valid time window. Review the entitlement history and recovery path. Past settlements alone do not raise this gap. |
| `zeroLimitWithUsage` | An active zero limit coexists with reserved or settled usage. Check entitlement changes and existing grants. |

Attempt counts are stored lifetime counts for recently touched items.
They can include attempts before the window. Fresh items and touched items
overlap. A single provider request can cover many items. Repeated work can be
legitimate. The thresholds are initial review rules, never abuse determinations.
A signal that disappeared may have aged out, been deleted or lost coverage.
Recheck before closing an incident. No persistent incident state is stored.

Quota pressure combines settled and unexpired reserved units across classrooms
and entitlement revisions for each subject, following the existing reservation
contract. It does not reset at a presumed billing boundary. Peak utilization
is reported in basis points, rounded down. Check explicit coverage gaps for
uncapped owners, absence of positive limits and work outside the Assignment
version-1 metering contract. The `outsideMeter` gap checks both newly created
items and work updated during the hour, including older retries. The raw
`outsideMeter` and `touchedOutsideMeter` counts overlap. Never add them.
All Test queue items are outside that contract. A metered worker version does not
prove each item incurred a charge or completed successfully.

This check cannot establish total spend. It excludes direct suggestions,
handwriting, summaries, file delivery, general database demand and other
provider costs. Check provider totals and remaining project budgets separately.
Before intervening, confirm the affected workflow and preserve student saves,
started tests, releases, manual grading, recovery, export and reconciliation.
Keep evidence private and obtain separate approval for operational changes.

## Synthetic verification

```sh
set -o pipefail
node scripts/check-grading-watch.mjs | docker exec -i supabase_db_pika \
  psql -XqAt -U postgres -d postgres -v ON_ERROR_STOP=1
pnpm exec vitest run tests/lib/server/grading-watch.test.ts
```

The SQL fixture uses invented rows and expects a single 1. It covers window
edges, a normal class, repeat work across runs, mixed metering coverage,
entitlement changes, unmatched open holds, older retries, expiry, distinct
classrooms, owners shared across queues and cumulative quota thresholds. Also check that both anonymous and authenticated
application roles fail without rows on a verified local
schema. Never change role permissions to make this check pass.
