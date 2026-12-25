# Contextual Assignment list reads

Status: local isolated normal and two forced-cleanup proofs accepted at5ba2d3fa;
initial/targeted reviews are clean. Final cumulative review, exact-head CI,
reviewed-main merge and production rollout remain gates.
Risk: runtime-platform (authorization, privacy, query compatibility).

This batch-2 slice extends the existing teacher/student GET adapters through the
single complete-experience admission contract. Present configuration authenticates
before decoding configuration or inspecting request parameters. Unadmitted actors
retain the old exact-pair/legacy decision. Member list bodies and POST writes are
unchanged. No admission, page, home, provider, billing or AI activation is included.

## Teacher Classwork progress

Migration 358 adds `get_assignment_list_summary_for_owner_v2`. Keep v1
available for earlier readers. Apply 358 before promoting this reader.
The owner response adds `stats.progress` to the complete list. The existing
`stats.submitted` still measures work awaiting return. The [Classwork
list](ui/changes/teacher-screen-intent.md#classwork-list) uses
`progress.submitted` for participation, including returned submissions.
Each student contributes to at most one task per assignment. A teacher
clearing a submission does not signal that a grade was returned. A current
grade moves pending work to ready. A submission after a return needs
another review until graded again. A mark for missing work alone never
establishes participation.

The owner RPC validates the classroom and current roster. The reader
checks totals, batch identities and timestamps. Only a first-batch
PGRST202 naming the missing v2 function permits the existing paginated
owner reads. Reject malformed responses, lost access and later errors.
Those reads and the legacy teacher route include `graded_at` for the same
classification. No score, feedback or individual student is added to the
list response. The lightweight title preview still omits counts.

## Statement-bound reads

Every payload statement is rooted in the requested classroom and proves its
current owner, or current active nonowner membership with an unarchived classroom
and unchanged Classwork visibility. The final read also proves that relationship. Global account-role labels do not grant classroom authority.
Owners prove ownership on the first assignment page. Members first prove active
membership and check Classwork visibility in a separate control read before
requesting any assignments. A missing first authorized root triggers an ID-only
lookup to distinguish 403 from 404 within the same deadline and statement budget.
This lookup never retries the read or authorizes access. Losing access on any
later page, including the final control read, discards the entire result.

Explicit columns and strict response schemas reject uncertain responses, duplicate
identities, incomplete parents, stalled cursors and overflow. Assignments and
enrollments use 1,000-row keyset pages. Child collections use 50-parent batches.
Owner statistics and requirements use 100-row child pages with the smallest
nonempty child tail as their common cursor. Each student document, grade, and
feedback projection reads its eligible assignment batch once because the database
allows at most one document per assignment and student.
No partial/truncated result is returned. Bounds:10000 rows per collection,
1024 statements,20 seconds and8MiB response/statement DTO size; overflow returns503.

Owner statistics join each document's current nonowner enrollment inside the
payload statement. Members receive only their own documents. Base member fields
exclude grades, feedback, authenticity and private AI metadata. Separate grade
and feedback projections require current return/release markers and match the
base document's exact identity and release timestamps; withdrawals invalidate the
whole response. One captured clock determines which assignments members see.
For a nonempty member list the final relationship check also reads the ordering
keys of drafts and future releases (classroom ID, assignment ID, position and
title). These stay on the server. Only the resulting `gradebook_code` is added
to each visible row, so the numbers can have gaps. Gradebook and Classwork rank
assignments by position, then title and ID, independently of display order.
Existing instruction, status, statistics and learner-sanitization helpers remain.

This is statement-current authorization, not one atomic whole-response snapshot.
Assignment detail/open supplements, Tests, Surveys, Gradebook and grading-entrypoint
integration remain separate batch-2 work. This slice alone does not permit cutover.

## Proof safety

Offline tests exercise nested authority predicates, pagination, malformed responses,
privacy and admission order. Real fixture execution requires a clean exact reviewed
head. The disposable project is `pika_assignment_list_<12hex>`, API54331/DB54332,
with a matching private temporary workdir under/private/tmp(macOS) or/tmp(Linux);
normal Pika54321/54322 is read-only. Unsupported platforms fail closed.
Replay only the explicitly reviewed immutable001–240 source, without seed, shared
env files, history repair or canonical reset. The240 floor includes the candidate
locked-Classwork open prerequisite, which needs its own source review before any
execution. The001–239 bytes and original fixture/platform/transition
authority remain unchanged. Historical accepted receipts below replayed001–239;
240 replay/application evidence is recorded separately in
[the Classwork open contract](contextual-assignment-open-classwork.md).
Production remains last verified001–225.

The fixture creates1004 assignments,1001 current nonowner classroom members,
1001 requirements and1002 documents, including returned zero grades. Nine SDK
cases cover both account-role labels, one actor teaching A/joining B, owner
precedence, outsiders, archive and hidden Classwork. Fourteen committed transitions
revoke owner/membership/archive/visibility authority at first/later/terminal pages,
or withdraw returned grades/released feedback. No auth-cookie/browser, provider
HTTP or Storage-byte claim is made by these SDK tests.

Immutable168 guards stay enabled. Membership restoration allocates a fresh
preallocated generation; removed generations are never deleted or reactivated.
Only enumerated fixture bookkeeping and exact generation transitions may differ
after semantic restoration; all nontarget rows must match. Pal/provider/automatic
cleanup gates remain OFF. The two installed cron watchdogs are allowed only with
their exact known commands, no grading work and no Vault secrets, so no network
callback is possible. Unknown active jobs fail closed; no scheduler is changed.

Normal and forced-after-fixture/before-capture modes must capture exact fresh
containers/network/volumes even after ambiguous startup. Cleanup refuses preexisting
IDs, either wrong project label, foreign attachments or unknown resources. Only
the complete closed eight-resource footprint permits exact-project CLI stop;
partial startup uses exact captured IDs. No broad prune or existing-project stop.
Partial preparation removes only its exclusively created directory before rethrowing.
All ephemeral resources and the generated workdir must be absent afterward, and
canonical public/private/storage row digests,168 metadata, settings, cron and
resource identities must match byte-for-byte. Failure/cleanup uncertainty is not
reported as success. Global inventory inspects at most128 exact IDs/names per
command, validates every batch's returned identities and rediscovers all resources
without caching or project filters; batching does not narrow the attachment checks.
Startup failure may retain a bounded0600 no-overwrite diagnostic file beside the
generated workdir. Only its path is printed; command output is private. This
receipt is not an active resource or fixture and is preserved for diagnosis.

## Accepted local execution — 2026-10-03 Toronto

Clean code head5ba2d3faa1f8b80d510ac46a2aafa1c83ed59dc8, installed CLI2.109.1:
normal mode passed all nine SDK cases and fourteen committed revocations.
After-fixture and before-capture modes each exited1 with their exact intentional
failure marker and the cleanup/baseline PASS marker. Every run removed only its
fresh eight-resource project and generated directory; complete canonical row
digests, immutable168 metadata, settings, cron and resource identities matched.
The normal run completed01:30:55UTC; forced receipts were observed01:32:32 and
01:34:04UTC.322 focused checks/8 skips, architecture/UI/design/TypeScript/lint,
audit and separate ten-file proof TypeScript verification passed.

Earlier failures exposed local shadow-port ownership, CLI ancillary defaults and
per-resource inspection overhead during an injected transition. Corrections kept
normal Pika and unrelated applications untouched and retained the application's
20-second deadline and all authority, fixture,168 and teardown guards. Revocation
failure diagnostics expose only closed scenario/assertion/status categories.
These are installed-SDK/helper and isolated-cleanup receipts, not authenticated
HTTP/browser, provider, Storage-byte, production or cutover evidence.
