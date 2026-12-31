# Sustainable subscriptions

**Owner direction · 2026-12-29.** Measure usage and control costs before expanding
admission. Keep Free at zero owned classrooms. Students can join and complete
eligible work. Joining, paying or verifying an email does not confer teaching
authority. A future one-classroom experiment needs evidence and separate approval.

[Subscription policy](../guidance/subscription-policy.md) owns the commercial
terms. [Classroom access](../guidance/classroom-access-and-entitlements-roadmap.md)
owns permissions and rollout. This plan does not enable provider calls, live
payments, new cohorts, automatic retention changes or spending.

## Findings and first milestone

Database history accumulates with saves. Downloads and repeated reads can exhaust
transfer allowances independently of database size. Submission images and paper
scans deserve separate counters. Nightly summaries can call an AI provider even
when no teacher has requested an interactive action. Archiving alone leaves
relational rows in place. Inspect [existing lifecycle controls](../guidance/classroom-lifecycle-archives.md)
before proposing any removal. Keep measurements, provider identifiers and
production reports private.

The first deliverable is the [offline resource report](../guidance/resource-report.md).
It distinguishes project observations from shared allowances. The billing window,
uncached and cached transfer, external AI costs and per-classroom attribution need
independent evidence. Missing evidence must remain visible. Compare a recent
teaching interval with the whole cycle on each transfer meter. A quiet
holiday can hide a rapid increase when classes resume. Check each source,
time window and reset before attributing activity or changing a budget.

## Sequence and acceptance

| Step | Work | Required evidence |
| --- | --- | --- |
| 0A | Establish read-only database, storage and transfer baselines. Review provider budgets and alerts. | Reproducible, dated private observations with units, scope, freshness and reset times. Test missing inputs and forecast warnings. Record uncovered spend separately. |
| 0B | Attribute work by feature and classroom, including automated jobs. | Reconcile totals to provider reports with a visible unattributed remainder. Compare busy class periods and idle days. Document sampling and overhead. |
| 0C | Give the owner private trends, warnings and an incident procedure. | Deny other users. Demonstrate stale data, spike, forecast and recovery scenarios. No external alert delivery until authorized. |
| 0D | Exercise abuse and resource controls in observation mode. | Distinguish a class submitting simultaneously from a retry loop. Check account-wide limits across archive, restore and repeat trials. No lost saves or duplicate provider charges. |
| 0E | Simulate reversible inactivity handling. | Verify exclusions, reactivation and recovery. No automatic archive, compaction or purge on inactivity or billing changes. |
| 1 | Rehearse the [payment lifecycle](../guidance/stripe-billing-foundation.md). | Match payments, access and receipts for retries, conversion, renewals, upgrades, scheduled changes, cancellation, grace, refunds and delayed recovery. |
| 2 | Verify educator eligibility outside the initial school board. | Test direct purchase, invitation, mixed roles, account recovery and student-only denials. Preserve existing admission and grants. |
| 3 | Explain the offer and simplify plan selection. | Compare actual terms, total due, currency, interval, renewal and expiry. Test desktop, mobile and student isolation before publishing. |
| 4 | Prove production readiness with admission closed. | Review terms, tax, support, portal, worker health, recovery, provider budgets and the stop procedure. Separate release and activation approvals. |
| 5 | After authorization, invite a small paid pilot and expand in reviewed batches. | Reconcile every transaction, trial conversion and first real monthly renewal. Stop expansion for access mismatches, duplicate charges, missing work or failed recovery. |
| 6 | Review a limited verified-educator Free pilot. | Show measured marginal and allocated cost, conversion and support load. Keep AI, automatic processing and bulk uploads excluded from the experiment unless separately approved. |

### Measurement boundaries

Use fixed feature labels, server-derived scope and bounded daily aggregates.
Separate logical actions from retry cost. Attribute student resource use to the
sponsoring classroom without recording student identities. Keep operational
keys private, expire detailed counters and report coverage gaps. Do not send
answers, free-form labels, file paths, credentials or record identifiers to
diagnostic logs. Avoid one analytics write per request. A failed observation
must not fail an otherwise successful classroom operation. Keep financial
reservations separate from best-effort analytics.

### Intervention boundaries

Prefer limits on the expensive operation over blocking an entire school network.
Check the owner budget and eligibility again at the provider boundary, including
nightly summaries and retries. Protect existing submissions, started tests,
grading, export, recovery and billing reconciliation. Compare synthetic abuse
with expected concurrent class activity before any enforcement proposal.

Evaluate 14 idle days and 60 dormant days as hypotheses only. Missing activity
coverage means unknown. Account for school breaks, future lessons, scheduled
releases, pending work, open attempts, accommodations and retention holds.
A candidate may skip optional background processing only after a reviewed rollout.
Wake on meaningful activity. Measure new work avoided separately from retained
storage. Preserve manual archive controls and the existing cleanup contract.
