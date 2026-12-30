# Contextual Assignment Feedback Return

Status: implemented behind an off-by-default exact user/Assignment gate; not
approved for cohort activation or production migration application.

## Scope

Migration 196 and the matching server gate cover both feedback-only return for
one learner and full return for a selected learner set. A matched current
Assignment owner may be teacher- or student-valued; global account role is not
used as ownership evidence.

AI auto-grading, repository review, bulk Assignment operations, UI routing and
rollout activation remain outside this slice. Classwork reorder is covered by
its separate migration 197 contract.

## Admission and compatibility

`PIKA_CLASSROOM_ASSIGNMENT_FEEDBACK_RETURN_ACCESS_ENABLED` must equal `true` and
`PIKA_CLASSROOM_ASSIGNMENT_FEEDBACK_RETURN_ACCESS_PAIRS` must be a strict JSON
array of exact `{ "userId": "uuid", "assignmentId": "uuid" }` pairs. The gate
is independent from reads, owner mutations, learner-document operations,
classwork creation and manual grading.

When disabled, authentication remains global-teacher-first and happens before
params or body parsing. When enabled but unmatched, a teacher-valued user stays
on the legacy route and a student-valued user receives the legacy role denial.
Missing or malformed enabled configuration fails closed. Existing request
schemas and legacy RPC/result behavior are unchanged.

## Transaction boundaries

`public.return_assignment_feedback_for_owner_v1` covers one feedback-only
return. `public.return_assignment_docs_for_owner_v1` covers one selected learner
set. Each wrapper:

- acquires the established Assignment feedback-return fence;
- discovers the Classroom only to select the broader operation namespace;
- acquires the Classroom-operation fence;
- acquires each target learner's purge subject/pair fences nonblocking, in
  stable order for a batch, so a started purge wins with a retry;
- locks the Assignment and Classroom, then rechecks stable binding, exact
  current ownership and active lifecycle; and
- delegates to the established atomic return operation in the same transaction.

Both RPCs are `SECURITY DEFINER` with an empty search path and are executable
only by `service_role`. The feedback-only adapter binds the returned document and
entry to the exact Assignment, learner and actor. The selected-return adapter
requires complete counts and an exact, disjoint partition of requested learners;
created documents must be a subset of returned documents. Applying migration
196 changes no durable product rows and routes no requests.

## Classwork reviewed return

Migration 366 adds the service-only `return_reviewed_assignment_docs_for_owner_v1`
RPC. The green shortcut sends the checked student IDs with the exact document
revisions read when the dialog opened. An optional map of rubric and draft
feedback edits also requires manual grading access. The original return
request without revisions still handles the general roster action.

The reviewed path takes the same owner and membership locks and checks for
active AI grading runs. Repository analysis uses the same assignment fence
and document revisions when saving, so an interrupted analysis cannot block
returns. Comment-only edits preserve the original grade attribution. The
summary counts an incomplete rubric as work to grade. The RPC locks each document before checking revision, current
submission, enrollment and complete grading. Missing work cannot become a
zero grade through this shortcut. A conflict aborts the whole request. Review
edits and release share one transaction so previous recipients cannot read
an intermediate grade. Reopen the dialog after a conflict.

Apply the migration before rolling out the shortcut. Verify the rollback
fixture in `scripts/check-reviewed-assignment-return-database.sql` against
a disposable replay. No access flag change is part of this rollout.

## Verification and rollout

The rollback-only database harness covers a student-valued owner, service-only
privileges, exact return evidence, unrelated actors, non-enrolled learners,
created documents, preserved grading/feedback semantics and archived work. The
multi-connection harness proves archive-first denies a waiting return,
return-first commits before a waiting archive, and a purge holding the learner
subject fence makes return retry without writing or deadlocking. Neither harness
applies migrations.

Keep the gate disabled until migration 196 is deployed to the target environment
and the broader classroom pilot checklist approves the exact user/Assignment
pairs. AI grading/repository review, bulk Assignment operations and remaining owner surfaces
must be completed before the whole owner experience is considered role-neutral.
