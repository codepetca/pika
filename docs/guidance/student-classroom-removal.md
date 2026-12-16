# Removing and restoring students

## Owner recovery with migration 355

Removal revokes class access immediately. The current owner of an active class
can open **Roster → More actions → Removed students**, check the name and
Toronto deadline, then confirm one recovery. This first release supports
retained manual attendance only. A student with a
native attendance participant or historical participant reference is excluded
because later cleanup would require verified deletion receipts for each identity.
Unnamed or duplicate display names disable the action. Refresh the
roster before retrying if a response is lost. Adding, importing or joining
still cannot reactivate a retained student.

The deadline is the removal time plus 30 calendar days in America/Toronto.
The window ends at that instant. New automatic cleanup jobs wait until at
least that time. The migration also defers untouched queued jobs still in
the window, preserving later deadlines. It leaves existing leases, holds,
quarantines, operations and expired removals alone. Explicit permanent
deletion remains separate. Recovery depends on the retained state and is
never guaranteed.

### Recovery transaction

1. Check the authenticated actor and current classroom owner. Both service-only
   RPCs take the membership lock and check class lifecycle fences. Listing
   returns only the roster and generation IDs, names and dates needed by the UI.
2. Recheck the exact roster binding, current address, removed enrollment and
   closed Pal generation at confirmation. Reject changed or ambiguous identity,
   active enrollment, provider cleanup bindings, RepoLight subjects, operations,
   attempted cleanup or native attendance evidence. An untouched queued
   job, no job, or an unattempted eligibility quarantine can qualify. After
   ownership transfer the current owner alone can act. An old job records its
   original owner and is never executed during recovery.
3. Clear the exact retained roster row under a transaction-only guard and insert
   a fresh enrollment with the saved manual marks. Assign a fresh roster ID
   and move the exact binding, preserving its creation time. Previously issued
   removal requests cannot target that new ID. The old membership stays closed.
   Retained coursework, entries, files and scores stay keyed to the same class and
   account. External provider history and deleted content are outside recovery.
4. Retire the exact untouched job in that transaction and scrub its subject
   identifiers. A completed queue row with zero attempts here means the job
   was retired by recovery. It provides no evidence of a purge. A repeated
   request or an old confirmation after a second removal fails closed.

### Rollout and verification

Apply migration 355 first under the separate migration approval process.
Verify service-only grants, the job hold and a synthetic restore before
releasing the application. To withdraw the UI, roll back the application
and keep the database safeguards and hold in place. Never replay a cleanup
job against a new enrollment or reverse a successful restore with SQL.

Run `bash scripts/check-automatic-removed-student-cleanup-database.sh` against
a migrated local Pika stack. Its rollback fixtures cover native participant exclusion,
retained marks and work, expiry across daylight saving, ownership, stale
requests, identity changes and cleanup. Check the live-cleanup and scan-intake
fixtures for post-window worker behavior. See the
[recovery UI brief](ui/changes/student-recovery.md).

### Production verification on 2026-12-16

The [preview](https://github.com/codepetca/pika/actions/runs/49847606109)
listed only `355_student_recovery.sql` from [the reviewed source](https://github.com/codepetca/pika/commit/f81e14514cdbef8d85cfc06aee0f3de0d865266d).
The [rollout](https://github.com/codepetca/pika/actions/runs/49847909551)
applied 355 and verified all 355 versions. Read-only checks matched all eight
function bodies, confirmed service-only access to the two public functions,
and verified the private table restrictions, both triggers and the Toronto
deadline across a daylight saving transition. No queued job in scope was
scheduled before its deadline.

The hold includes untouched jobs for students who cannot be restored, including
those with native attendance history. Pending jobs can delay decommissioning
attendance for the whole classroom.

[Release #1952](https://github.com/codepetca/pika/pull/1952) passed the
[release checks](https://github.com/codepetca/pika/actions/runs/49848538227).
Vercel marked [production commit 8c398163a](https://github.com/codepetca/pika/commit/8c398163a577be45ea45c821671dabb933269360)
ready at `pika.codepet.ca`. The login page returned 200. An unauthenticated
GET on the roster recovery route returned 401 with `private, no-store`.
Restore testing used synthetic data in a disposable local database.
No production restore was performed.

## History through migration 165

Migration 165 retired the original restore RPC and prevented ordinary
re-addition while a retained identity exists. Those restrictions still apply.
The following migration 164 notes are historical.

## Historical implementation and verification — migration 164

User-approved scope: removal revokes classroom membership and hides the student
from the active roster. It preserves their account, other classes, academic
records, attendance history, managed files, and Pal progress. Permanent erasure
is a distinct operation with its existing provider safeguards.

## Implementation

The teacher selects one or more rows, chooses Remove student(s), and confirms
Remove from class. A single server/database transaction retains enrollment
history, marks the roster rows removed, and deletes active enrollments. Success
removes those rows from the displayed roster; failure leaves them visible with
an inline retryable error. There is no background purge or Pal request.

The preserving RPC is separate from the legacy destructive removal RPC. The new
API never falls back to that old RPC, including before the migration is applied.
Stable roster bindings identify the student even after their email changes.
Removed roster records are retained as historical records, not invitations.
Student joins must not restore them implicitly. Teacher re-addition is explicit.

Physical enrollment removal preserves the existing membership checks used by
student classroom APIs, tests, assignments, history, and contextual access.
Manual attendance marks live on enrollments and must be copied to retained
roster history before deleting the enrollment. Gradebook marks must keep their
student/classroom/assessment integrity without requiring an active enrollment.
Classroom archives must preserve and restore the retained fields.

Permanent erasure remains separately labeled. It is not implied by removing
membership. Pal-backed erasure and erasure of already-removed students remain
future work; this change must not advertise either as completed or queued.

## UI brief

- Surface: teacher Roster, Student Actions menu, removal confirmation.
- Reference: existing roster confirmation, shared ConfirmDialog overlay owner,
  Pattern Lab dialog demonstration, Attendance/Test selection composition.
- Roles: teacher menu/confirmation; student classroom access boundary.
- Viewports/themes: desktop 1440x900 and mobile 390x844, light and dark.
- States: selected menu, open confirmation, pending request, failure, success;
  student has no teacher actions and cannot use a removed membership.
- Primary signal: explicit action and confirmation text; no new decoration.
- Reuse: shared ConfirmDialog and AppMessage. Extend the existing feature-owned
  Student Actions menu. No new shared primitives or experimental patterns.
- Composite review: keyboard selection, menu navigation, dialog focus, Escape,
  and meaningful focus after the selected row is removed.

## Verification and rollout

Require API permission, request validation and missing-migration regressions;
database fixtures preserving marks/work/Pal/manual attendance, binding safety,
retry, cross-class isolation, joins, restoration and active-operation conflicts;
the required teacher/student visual matrix; generated types and archive checks;
and independent review before marking the draft PR ready.

The schema migration must be reviewed and applied before enabling actual class
removal. Migration application requires separate authorization naming the exact
target and migration. No production migrations or student-data mutations are
authorized by this implementation request alone.

Current verification: the focused gate passes plus TypeScript, lint,
architecture and UI/design policy checks; separate migration source contracts
also pass. Teacher removal and separate deletion visual scenarios pass in
desktop/mobile light/dark (desktop-light rerun after a local navigation timeout).
After one-time owner authorization, migration 164 at commit `32aed6aa` was applied via SQL only to
the disposable local `pika_removal_164_wgvpf4` database on 2026-09-11. The source
001–163 public/private schema was checked for exact equality before application;
no student records were copied. The removal/restore fixture, removed-student and
Gradebook archive round trips, cross-class/email-change checks and competing-lock
probes pass. Database lint found no errors or warnings. Generated types were produced and
independently compared using Supabase's generator against that database; the
normal `--local` wrapper targets the deliberately unchanged shared database.
The shared database remains at 163. CI will perform clean migration replay and
the standard generated-types check. Keep the PR draft until independent
high-risk review and all required checks are complete.

Initial independent Sol/high and Terra/high review found three blockers: current
application archive actor definitions omitted the retained student, teacher re-add
could miss retained identity after an account email change, and Gradebook mark
checks needed to acquire removal locks before checking enrollment. Remediation
batch 1 updates those paths and adds regressions, including the legacy roster
query fallback. Renewed one-time permission was consumed applying revised164
(SHA256 `3a6db70c40ceb103b8627b53ef0856d0d9c1e95b7f144d117ea2c008a6f44cb8`)
to fresh schema-only disposable `pika_removal_164_7vacjt`. Removal/archive/email
regressions and separate grade insert/update races pass, database lint is clean,
and freshly generated types match. The grade-race fixture allows the existing
archive-revision trigger to wait before rejecting a post-removal mark.

Targeted review found the pre164 archive catalog audit also needed the verified
live actor-contract flag. Remediation batch2 threads that exact flag through the
catalog audit and tests old/new matching schemas plus mismatched/unexpected actors.
No SQL changed or was reapplied. Main's classroom join-controls change is included;
its joins still pass the removed-membership database guard. Final review and CI
remain required; shared/production databases are untouched.

Final integration identified historical orphan-score cleanup reachable through
the legacy invitation remover. The third correction replaces that delegation
with an exact-target invitation-only delete: removed or bound identities and
email-matched active memberships are rejected; student records are never deleted.
Regression coverage includes unrelated invitations and unbound re-add placeholders.
The owner approved one fresh disposable-local application of revised164 and two
additional reviews; this does not authorize production rollout or merge.

Targeted review cleared the third correction. Its one-time SQL application to
`pika_removal_164_djwzbp` succeeded with checksum
`e9c0abdf9426065815a5b2919d35f3aacb8739839f717bece9282f326b6d05b7`.
Full removal/archive/email/legacy-invitation/grade-race tests and the standalone
Gradebook archive/retention harness pass; lint is clean and generated types match.
Synthetic users were cleaned up. Shared postgres remains163 with no removal
columns; production is untouched. Final review and exact-head CI remain required.
