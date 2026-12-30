# Reviewing quiet classrooms

Use [the operator report](../../scripts/classroom-activity-review.sql) to
estimate how many rooms warrant a closer look before changing optional
background work. Run it on demand. It returns one JSON object with a Toronto
date, a classroom count, counts by category and `automaticPauses` fixed at
zero. It cannot select a particular teacher or classroom for action.

## Reading the counts

Each classroom counts once. Missing categories have zero rows in a successful
report. The counts must add up to `classrooms`. Several conditions can overlap,
so a small count in one category can hide work counted under another.

| Category | Interpretation |
|---|---|
| `alreadyArchived` | The room is already archived. Leave restoration and retention to their existing procedures. |
| `insufficientEvidence` | The term or revision is missing or inconsistent, the detailed check lacks a usable timestamp, or a returned document is editable and its current draft status is unknown. |
| `inTerm` | The term ends today or later. This protects breaks and future courses. |
| `recentChange` | The term ended, a tracked date passed, or a tracked change occurred fewer than 14 Toronto calendar days ago. Automated changes also count. |
| `scheduledOrPending` | A schedule extends through today or later, or the report found work such as a draft, open assessment, pending release, incomplete submission, grading run or unreturned score. |
| `reviewOperations` | Check published sites, integrations, storage work or lifecycle operations separately. |
| `reviewPaper` | A paper form or scan exists. Offline writing, marking and outstanding paper are hard to infer from database activity. |
| `review14` | The latest tracked date was 14–59 calendar days ago and no checked exclusion was found. |
| `review60` | At least 60 calendar days have passed on the same basis. This is a review count only. |

The clock includes term end, scheduled dates, deadlines and recorded changes.
For [Classwork materials](./material-post-date.md), count both the calendar
date and the release date. A fresh archive revision rules a room out even when a record was deleted.
Maintenance can also advance this revision. It cannot measure engagement.
Missing revisions never establish inactivity. The report checks private
Classwork drafts and paper work separately. It only tests whether draft content
exists and returns no text, names, keys, timestamps per room or raw records.

A student can submit again after a return. When checking for pending work,
compare the submission time with the later of the recorded return and teacher
clearance, to millisecond precision as in the [assignment list](../../supabase/migrations/366_reviewed_assignment_return.sql).
Grading or sending feedback alone leaves a newer submission pending. Keep
the room out of both review counts if the submission time is missing or
invalid, or if there is no recorded return, even with a teacher clearance.

A full return makes the document editable again. [History cleanup](../../src/app/api/cron/cleanup-history/route.ts)
can remove a later draft save while retaining the submission marker. Even a
class with every assignment returned can land in `insufficientEvidence`.
This protects possible drafts without reading student writing or scanning
document history. A newer submission still counts as pending. A more recent
change, active term or higher-priority exclusion can take precedence.

## Running and testing

Use a fresh standalone connection to an explicitly authorized, schema-matched
database. The operator needs existing full read visibility across the listed
public and private relations. The report sets `row_security` to `off` locally
so a policy that would filter rows instead causes an error. It grants no
privileges. Do not expose it through an app role or browser.

In a shell already connected through an approved local configuration, after
verifying the target is the owned disposable instance, use the following
commands from the repository root. The fixture generator prints read-only SQL
with synthetic rows using the database's column types. Each check returns 1.
The second command runs the actual aggregate over the disposable instance.

```sh
set -o pipefail
node scripts/check-classroom-activity-review.mjs | psql -XqAt -v ON_ERROR_STOP=1
psql -XqAt -v ON_ERROR_STOP=1 -f scripts/classroom-activity-review.sql
```

Tested with migrations through 367. No rollout, grant or cron change is
required by this report. Incompatible schema, denied access, timeouts or
partial results mean unknown. Discard the output. Do not remove checks to
make the query succeed. Keep even aggregate results private.

## Cost and limits

Check the query plan on representative synthetic records before wider use.
The early checks can skip detail scans if every room is excluded. Even one
remaining room can require scanning activity across the installation. Avoid
per-class loops, dashboard polling and job-path calls. The read-only transaction
limits statement execution to five seconds and lock waits to one second.

A snapshot misses uncommitted changes, activity outside the tracked tables,
some read-only visits, external schedules and manual or retention holds.
Compare the counts with actual optional job traffic before estimating savings.
Pausing a job frees no stored data. Never use these totals to change access,
billing, archive state, integration delivery, existing jobs or student work.

Any future deferral needs its own approval and a measured source of optional
cost. Check the actual room, holds and job state again at dispatch. Leave
required and in-flight work alone. Preserve normal processing on uncertainty,
on new work and when the control is disabled. A periodic aggregate cannot
provide that guarantee.
