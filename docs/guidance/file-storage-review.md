# What is using file storage?

Use the [operator report](../../scripts/file-storage-review.sql) to check
which Storage buckets account for stored bytes and whether usage is concentrated in
a few classrooms or owners. The report counts each Storage metadata row
once, including files waiting for cleanup. It cannot measure downloads,
database allocation, physical blob integrity, shared organization usage or
billed costs.

## Run privately on demand

Use a fresh standalone connection to an explicitly authorized target. Confirm
the project, schema and operator first. The operator needs complete existing
read access to Storage objects, managed objects, classrooms and cold
tombstones. Keep the single result private, even for a small test cohort.
For example, with an already verified local connection configured for psql,

```sh
psql -XqAt -v ON_ERROR_STOP=1 -f scripts/file-storage-review.sql
```

Require success and exactly one complete JSON object. Discard output on
failure. Do not relax grants or disable policies. The read-only transaction
rejects standard application roles. It sets `row_security = off` so a query
subject to row filtering fails. The script installs nothing and gives no
caller additional privileges.

The report scans Storage object metadata and the managed registry. It groups
files with the same bucket category, lifecycle stage, attribution status,
owner and classroom before building the rankings. This reduces repeated
work when a classroom has many similar files. If most files fall into
separate groups, the extra grouping can make the query slower. The two
rankings and grouping can use temporary disk. Check the plan and timings on
representative local fixtures before considering wider use. The statement
timeout is five seconds and the lock timeout is one second. Keep it out of
request paths, polling and scheduled jobs.

## Read the result

Start with `observedAt` and `project`. Each of the five breakdowns below
independently sums to the project totals. Never add breakdowns together.
Absent groups have zero rows in a successful report.

| Breakdown | What it shows |
|---|---|
| `buckets` | Fixed groups for submission images, assignment files, test documents and images, paper scans, archives and analytics. Other buckets count as `other`. |
| `stage` | Current managed lifecycle, including cleanup work. An unmatched file is `untracked`. Unrecognized states are `unknown`. |
| `scope` | The first applicable classification. Only `unarchived`, `archived` and `cold` have a resolved classroom. |
| `owners` | Known bytes across all resolved rooms for each current classroom owner, including archived rooms. |
| `rooms` | Known bytes for each resolved classroom separately. |

`objects` counts Storage rows. `knownBytes` sums whole sizes of up to 16
decimal digits from Storage metadata. Treat it as a lower bound when
`missingSizes` is positive. The report never substitutes the managed
registry's declared byte size. `sizeDifferences` counts conflicting known
sizes. `pendingCleanupBytes` is the portion of known bytes still present
during pending or processing cleanup. Count those bytes until removal is
verified. A ready managed row without a Storage row contributes only to
`readyWithoutObject`. Investigate coverage gaps before drawing conclusions.

The breakdown follows storage locations. The shared `test-documents`
bucket appears as `testDocumentsAndImages` because it also holds teacher
authoring images for assignments, materials, surveys and tests. Its total
cannot be assigned to one teaching activity.

A binding requires the exact bucket and path from the
[managed registry](./managed-storage-rollout.md). Untracked, deleted,
reserved, unknown and size-conflicting bindings cannot establish attribution.
Cleanup of an expired reservation still counts toward pending bytes, but
without a verification timestamp the file stays unattributed.
Provisional copies, Blueprints, missing classrooms and a room present in
both the live and cold records are also excluded from rankings. All such files stay in
`unattributed` in both rankings. A missing size alone does not erase a
valid binding. Never infer ownership from the uploader, filename or URL.

Each ranking lists up to ten groups by known bytes. `others` combines the
remaining resolved groups. Ranks apply only within that breakdown in that
snapshot. Owner rank 1 need not own room rank 1. Neither rank identifies the
person who uploaded a file or paid for a subscription. Do not correlate
ranks between reports. Class size, imports and legitimate archives can all
explain high use. Never use this report to change billing, delete files,
pause classrooms or restrict student access.

## Local verification

In a disposable local database with Pika migrations applied and a verified
local operator connection, run

```sh
set -o pipefail
node scripts/check-file-storage-review.mjs | psql -XqAt -v ON_ERROR_STOP=1
```

Expect 18 lines containing only `1` and a successful exit. The checks use
the installed column types and synthetic rows supplied inside the query.
They compare the complete JSON shape, categories, ranks and counters, and
verify the observation time. Separately run the original report on the
empty disposable database and on synthetic files uploaded through the
Storage API. Confirm each application role is refused without a result.
Do not write Storage metadata with SQL.
