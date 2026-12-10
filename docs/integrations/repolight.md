# RepoLight report integration — implementation contract

Original implementation context, 2026-10-24. Pika base `c7ff0f1f0`; RepoLight service contract 1.0
is defined in its `docs/SERVICE.md` and `src/lib/service/contract.ts`. This note
does not enable a gate, configure a credential, apply a migration, or establish
hosted readiness. Risk: `runtime-platform` and `workspace-state`. Model:
GPT-6.1 Sol/high for the cross-service authorization and lifecycle boundary.

## Production checkpoint — 2026-10-25

[PR#1687](https://github.com/codepetca/pika/pull/1687) deployed reviewed production
`dbd1f62c12b3be8f359d6c35fde77a27d7f77987` to `pika.codepet.ca`; Vercel reported READY
on that exact SHA. CI40222687057 passed all ten jobs. The approved one-shot
[migration run](https://github.com/codepetca/pika/actions/runs/40226843818) applied only
293 and verified history 001–293 against the frozen source/digest. Shared local
was untouched. Direct catalog checks passed for ten tables/RLS/ACLs, 53 final
routine bodies, 13 preserved renamed bodies, 31 triggers, constraints/indexes and
current/V2 archive registrations. The public sign-in page returned 200 with an
email-code form; anonymous session/report APIs returned 401 and Pattern Lab 404. Existing cohort/provider settings were unchanged; the window is closed.

A separately authorized controlled pilot now has one installation-bound teacher
connection. Analyze is enabled in server configuration and database settings;
production redeployment `dpl_7687SPdP66G1yzrvXcdb2PeaDBQW` is READY on the same
reviewed source SHA. The original 24 provider controls and Home cohort are unchanged.
Paid AI remains OFF. No migration was reapplied.

The controlled student joined and submitted a public repository through the normal
UI. A blank optional GitHub login exposed an assignment-overview serialization
failure: the repository mapper emitted an own `undefined` property, which the strict
bounded JSON validator rejected. The fix omits absent optional metadata while
preserving supplied strings and strict raw-artifact checks. [PR#1690](https://github.com/codepetca/pika/pull/1690)
merged; [promotion#1691](https://github.com/codepetca/pika/pull/1691) passed all ten
checks and deployed production `45a604275c70b81d3cf83b120d52757d0b409248`, READY as
`dpl_12vbuC69sEjQFGHUsb8UXgkAX6XF`. The controlled assignment overview now loads.

The following step exposed a global-Teacher gate for the controlled Student-labelled
classroom owner. [PR#1692](https://github.com/codepetca/pika/pull/1692) corrected all six
report handlers using the existing shared admission contract and preserved exact
ownership checks. Two independent authorization/compatibility reviews passed;
CI40246476466 passed all ten jobs (22,485 tests, eight existing test skips).
[Promotion#1693](https://github.com/codepetca/pika/pull/1693) passed cumulative review
and all ten jobs in CI40250033344. Production
`405ef92cc1dead539e21d77a4193208b9166994d` is READY as
`dpl_9eR44SBCseFRjBik1GRJyJNeNcg5`. Its application/test files match reviewed main;
the journal merge preserved all parent entry occurrences. No migration or account,
cohort, credential or provider configuration changed.

Normal owner access now passes, and the blank-username notice correctly selects
repository overview. One analysis of the submitted public repository reached
RepoLight, then failed with `upstream_rate_limited` after three worker attempts.
There are zero reports and zero feedback imports. The complete assignment-document
snapshot is unchanged from immediately before analysis: submission, blank marks,
graded/returned fields and the existing private draft are preserved. Earlier draft
preparation had briefly saved zero marks in Final mode; normal Draft mode restored
them before this full-snapshot baseline. Nothing was sent or returned.

The hosted pilot remains incomplete. The collector already supports an optional
`GITHUB_TOKEN` and affirmatively rejects private repositories even when a token is
present. GitHub allows 60 unauthenticated REST requests per hour per originating IP,
versus generally 5,000 for authenticated user requests
([rate limits](https://docs.github.com/en/rest/using-the-rest-api/rate-limits-for-the-rest-api)).
Exact upstream quota/reset headers were not retained, so the specific bucket and
reset time are unknown. The owner's choice of a dedicated public-read credential,
GitHub App discussion, or unauthenticated waiting is pending; no token was created,
borrowed from the coordinator, or installed. A future token must be entered securely
in RepoLight's production settings, followed by a same-source redeploy and fresh
coordination before another pilot attempt. AI stays OFF. The completed release/pilot
window was released to the other Pika tasks with the actual source/deployment and
unchanged-control receipt; the fixture and last cleanup credential are retained.

The standalone `scripts/inventory-classroom-archives.ts` diagnostic still compares
the current registry against a V1-derived expectation and rejects the additive
RepoLight family. This nonblocking operator-tool follow-up is tracked in PR#1687;
correct it before using that command on the expanded registry. It was not run or
reported passing for this release. Runtime V2 resource graphs are additive-aware;
installation verification used the direct catalog checks above.

## Ownership and product boundary

RepoLight owns one public-repository collection, its pinned SHA, the contributor
bundle, deterministic facts and generated rule feedback. Pika owns assignment,
submission and membership identity, current teacher authority, the local saved
report, comments, marks, Return and student visibility. No AI call is necessary.
No route in this feature calls the old `artifact-repo/run` route,
`completeAssignmentRepoReviewRunAtomic`, AI grading, a grade-save RPC, or Return.
The old completion path writes score suggestions even with `markGraded=false`.

Pika derives a versioned, deterministic assignment feedback preview from the
assignment window and the digest-validated report. For a published assignment
with a missing release, Pika uses the authoritative creation timestamp if it
precedes the due instant and fits RepoLight's report window. It uses the same
fallback for the default analysis and the comment, and labels the latter
`. Start (created)`. Pika reads that timestamp through an
owner-scoped lookup outside the existing source fingerprint. Saved reports
that cover the fallback window can produce the comment with their existing
bundle and digest. Feedback is available only for the requested,
matched GitHub account on a current, non-detached report. The analysis period must
cover the complete assignment and agree with the stored request; absent or invalid
assignment dates and insufficient period coverage produce an unavailable draft.
The deadline is exclusive. The final quarter uses elapsed assignment time.
For a late submission the default provider request extends to the end of the
Toronto submission date, within the 366-day collection limit. The raw submission
timestamp stays in Pika's source fingerprint. Pika counts after-deadline commits
through that exact timestamp and displays them separately after the original
assignment histogram. A same-link resubmission fences the previous source.
A six-hour jam has a 90-minute final quarter. Partial history, missing author dates,
unreviewed baseline, incomplete path-exclusion evidence or a snapshot captured
before the deadline qualify the reported evidence. Undated commits do not receive
an invented date or percentage. The comment uses the assignment name, short
activity points, and a plain-text histogram grouped by Toronto calendar dates.
The first and last rows label the start and due dates alongside their bars.
If a midnight deadline falls outside the last activity interval, the last row
includes the exact due date. Groups aim for four to eight equal-width intervals, with
weekly or multiweek groups for windows of at least four weeks. The final row
shows its actual date range. Confirmed empty intervals show a count of zero
and a blank bar. Unknown intervals use `?`. An unreviewed starter baseline
qualifies attribution without turning a confirmed empty interval into unknown.
Early snapshots identify the
observation date and show later intervals as upcoming. Bar widths share a
single scale, with exact observed counts beside them.

Teachers edit the appended summary in the student's private Comments draft. Its Learning notes section
lists up to five neutral, actionable tips in priority order, based on assignment
activity and applicable contributor rules from the saved report. Consistently
generic commit subjects can rank ahead of other patterns. Pika uses matched
in-window subject counts when the complete observed history covers that scope.
This advice is available with an unreviewed starter baseline, while timing and
change-size advice still require the baseline review. Change-size coaching
requires the 1.2.0 source-only rule. Pika sends a project
schedule only when specific class dates are selected for the analysis. A
historical schedule matching every eligible class date has ambiguous provenance
and is ineligible for gap advice. Gap advice requires matching requested and
reported project dates and the scoped 1.2.0 rule for an internal gap. Pika
selects one timing tip, and uses a general checkpoint tip when evidence supports
no specific recommendation.

Pika derives the comment summary from saved scoped report rules 1.1.0 or
1.2.0. Saved report bytes and digests stay intact. Viewing analysis status
alone leaves the draft untouched. Append checks also recognize an intact
summary in the previous histogram format. Individual and batch report reads
request the new format explicitly, so an open tab from the previous deployment
can still read its existing report response.
An Analyze retry that uses defaults can reuse the historical calendar schedule
or the previous 60-day window from its saved request when that run still has
the same source, connection, and other options. The replay keeps the saved
request intact.
RepoLight's owner interface includes detailed evidence and optional AI
interpretation. Choosing individual or batch analysis requests a private
comment draft append when a summary matches the student's GitHub account and the report
still belongs to their current submission. Individual analysis continues while
that student's work is open, even if the Repository section is collapsed. The
summary never establishes who operated an account, push timing, effort, or AI
use. Old reports and requests remain readable.

The teacher inspector is
`src/components/assignment-workspace/TeacherWorkInspector.tsx`. Its Repository
section shows status, can copy the generated comment, and can add an eligible
saved summary after an interruption. The teacher's Analyze request opens or
appends to a private draft even if they previously returned the work or comments.
Batch analysis checks that the captured draft revision is current and skips text
that is already in the draft or would replace unsaved grading feedback. Teachers review,
edit, and send the text through the regular Comments panel. The UI decisions are in
`docs/guidance/ui/repolight-change-brief.md`; cleanup dialogs have a separate
`repolight-cleanup-change-brief.md`. Repository reports remain separate from
repository marking and the old AI grading flow.

Eligible Pika Pro and Max teachers share a 100-analysis allowance across
classrooms in their RepoLight workspace. RepoLight counts new admissions until
midnight UTC. The batch confirmation shows the provider's available allowance
when the workspace already has a connection and the provider supports quota
reads. A compatible saved report can fill a draft without a new analysis.
On a confirmed daily limit, Pika keeps the deferred selection in the teacher's
current browser tab across a refresh and can resume it after the reset. The
server still checks each resumed row and the current draft before appending.

For activation, deploy the compatible RepoLight API before Pika. Configure the
same independent `REPOLIGHT_PIKA_QUOTA_SECRET` on both servers. Pika proves
current entitlement and binds its short-lived proof to the existing connection
and exact admission request. An older RepoLight deployment or a missing shared
secret leaves the workspace on the default limit. Verify a paid-tier workspace
and an ordinary workspace against the quota endpoint before announcing rollout.

## Submission selection and source identity

Create a new `resolveAssignmentRepoLightSource`, leaving legacy review behavior
compatible. The new resolver must not consume the legacy resolver's inferred
username: `assignment-repo-targets.ts` falls back from `github_username` to
`repo_owner`, and treats an absent username as invalid.

Selection order is an explicit teacher repository override, the selected
structured `repo_link` artifact, then explicitly stored legacy `repo_url`.
With multiple artifacts, require a selected requirement instead of silently
choosing the first. Resolve a username only from an explicit analysis override,
explicit teacher username override, the selected artifact's `github_login`, or
the legacy document's explicit `github_username`. Repository ownership and email
must never supply a username. Missing username is a valid repository overview.
Malformed/unmatched usernames retain the RepoLight bundle's fallback notice.

New student `repo_link` saves require a valid GitHub username. The checklist marks
the field required and reports an inline error; the server rejects missing or
malformed usernames before any GitHub request or artifact write. Completion and
both submission routes also block a new submit of an already saved GitHub repo
artifact with no usable username, even when missing attachments are acknowledged.
Explicit blank input is preserved at the request boundary and cannot silently
fall back to a saved account.
Generic links, images and entirely missing repo attachments retain their existing
rules. Repo links already require a GitHub repository URL.

The checklist can prefill the saved account for a new attachment. Once an artifact
exists, its saved login value (including blank, null or absent) takes precedence
over the saved account. The compatibility marker `github_login_selection: 'none'`
also remains respected. Existing artifacts and submitted work stay readable;
students must supply their username before saving a repo or submitting again.
No repository-owner or email inference supplies it. Legacy no-username sources
remain valid RepoLight repository overviews, and unmatched-contributor fallback
remains unchanged. This submission requirement does not make the standalone
RepoLight overview contract require a username.

The request period is explicit and half-open. Default to the assignment release
and due instants; if release is unavailable, use the last 60 local calendar dates
as a visibly disclosed default. Reject periods beyond the service's
366-day limit instead of truncating silently. The schedule defaults to
unavailable. Explicit project dates must be configured
`class_days.is_class_day=true` dates within the period in `America/Toronto`.
Send no attendance or student activity. Baseline starts unreviewed; exclusions and baseline confirmation are
explicit teacher choices, not automatic starter-code attribution.

Canonical source v1 includes the current owner/connection reference, active
membership binding, assignment/requirement/artifact identity and selected repo,
explicit login provenance, requested branch/period/timezone/schedule, baseline
and exclusions. Compute a server SHA256 over sorted-key canonical JSON with
documented set-array normalization. The server rereads and hashes these durable
inputs under the same lifecycle locks at begin, admission and result acceptance.
Do not use `assignment_docs.updated_at` as the source fingerprint: ordinary
teacher comments/marks also advance it. Keep the document revision as a separate
feedback-import compare-and-swap guard.

## Server connection provisioning

Initial provisioning is operator managed, not a new browser credential store.
One existing RepoLight owner/workspace is connected to one Pika teacher. The
teacher creates an installation-bound API key in RepoLight's authenticated key
screen; the authorized operator installs it in Pika's server secret store. No
key appears in browser props, localStorage, sessionStorage, archives or logs.

Server settings: `PIKA_REPOLIGHT_ENABLED` (exact true, default off),
`REPOLIGHT_API_URL` (HTTPS origin; literal loopback HTTP only in development),
and a strict private `REPOLIGHT_TEACHER_CONNECTIONS_JSON` mapping. Each entry has
`connectionRef`, exact Pika `teacherId`, expected opaque `workspaceRef`,
`installationRef` and server-only `apiKey`. Retain old connection references for
saved-run reconciliation/erasure during rotation; never fall back to a different
teacher or a shared service user. Parse bounds and duplicate identities fail
closed. Routes cannot select a connection or change configuration.

The application may expose only `disabled`, `not_configured`, `ready` or
`unavailable`, with an instruction to connect the workspace through the operator.
A later credential-entry UI needs its own reviewed server secret-storage path.
No automatic registration, account linking, provider key issuance or key
rotation is authorized by this implementation.

RepoLight should add an authenticated connection/capabilities read returning
only contract version, opaque workspace/customer reference, bound installation
and scopes. Current create/status/result responses do not attest workspace
identity. The additive service lifecycle slice implements this read before Pika activation.
Until that read is verified, provisioning must independently verify the
key-issuance metadata against the configured workspace; runtime cannot claim
that a request body proves customer ownership. A rotation must preserve the
expected workspace and installation, and have erasure authority for old subjects.

## Remote contract and privacy

Vendor the minimal strict wire schemas into Pika's feature-owned contract module
with source version/hash and contract fixtures; Pika currently pins Zod 4.3.6. Vendor the canonical pure validation modules with
reproducible import-path rewrites and a source-hash manifest; use the existing
Zod dependency and add no package. Keep bundle validation equivalent,
including evidence/scope partition and cross-reference checks. Existing Pika
grading schemas are not substitutes.

```ts
type CreateEnvelope = {
  schemaVersion: '1.0'
  request: PublicRepositoryRequest
  clientBinding: {
    installationRef: string
    subjectRef: string
    sourceRevisionRef: string
  }
}
// POST /api/v2/analyses, Idempotency-Key: pika-<persisted-run-UUID>
// GET /api/v2/analyses/<persisted-analysisId>
// GET /api/v2/analyses/<persisted-analysisId>/result
```

Allocate/persist a random subject reference and local run before any egress.
The subject is scoped to teacher installation, classroom, assignment/submission,
learner and retained membership generation. Student/classroom cleanup enumerates
all of that target's subjects; deleting one assignment must not erase reports
for another assignment. New enrollment after erasure gets a new subject. Do not
require Pal/Bara provisioning just to obtain a generation: use the retained
membership evidence if available, otherwise a new Pika-owned opaque generation
whose enrollment/removal/restore transitions are explicitly fenced. A raw Pika
UUID, name, email, document, roster, instructions or grading state never crosses
this boundary. `sourceRevisionRef` is the immutable source fingerprint.

Persist the exact encoded create envelope and its SHA256 using RepoLight's
canonical JSON rules: sorted object keys, omitted undefined values, array order
preserved. This request fingerprint is distinct from Pika's source fingerprint.
An uncertain POST reuses the saved bytes and idempotency key, even after a
configuration rotation; it never guesses another analysis ID or generates a
new subject. No request-supplied callback URL, redirect following or credential
forwarding to GitHub is allowed. Use bounded connect/body timeouts, byte limits,
`cache:'no-store'`, typed safe errors and no upstream body logging.

Accept a status/result only when installation, subject, source revision,
request fingerprint and saved analysis ID match. A completed result additionally
requires `analysisId == reportRef == bundle.bundleRef`, a recomputed canonical
SHA256 equal to `reportDigest`, strict bundle validation and the current source
fingerprint. Old-source reports can remain inspectable with a stale label, but
cannot become current or be imported. A partial bundle is a completed report
with limitations; no matching contributor is not a zero student grade.

## Frozen Pika interfaces and writer boundaries

Suggested modules: `src/lib/server/repolight-config.ts`, `repolight-client.ts`,
`assignment-repolight-source.ts`, `assignment-repolight-runs.ts`,
`assignment-repolight-import.ts`, `repolight-decommission.ts`, and
`src/lib/validations/repolight.ts`. One server/data writer owns shared contracts.

```ts
type RepoLightTarget = { assignmentId: string; studentId: string }
type BeginRepoLightRequest = {
  requestId: string                 // UUID allocated once per explicit intent
  requirementId?: string
  analysisOptions?: {
    githubUsername?: string | null  // null explicitly requests the overview
    branch?: string
    period?: { startAt: string; endAt: string; timezone: 'America/Toronto' }
    scheduledProjectDates?: string[] | null
    baselineReviewed?: boolean
    exclusions?: { commitShas: string[]; pathPrefixes: string[]; botLogins: string[] }
  }
}
type RepoLightRunView = {
  id: string
  status: 'queued' | 'submitting' | 'running' | 'completed' | 'failed' | 'stale'
  sourceCurrent: boolean
  canAdvance: boolean
  canImport: boolean
  reportAvailable: boolean
  errorCode: string | null
  nextRetryAt: string | null
}
type ImportRepoLightRequest = {
  requestId: string
  scopeKey: 'repository' | `contributor:${string}`
  expectedDocUpdatedAt: string
  expectedReportDigest: string
  feedbackText?: string             // explicit bounded teacher edit to preview
}
beginAssignmentRepoLightRun(actorId, target, input): Promise<RepoLightRunView>
getAssignmentRepoLightRun(actorId, target, runId): Promise<RepoLightRunView>
advanceAssignmentRepoLightRun(actorId, target, runId): Promise<RepoLightRunView>
getAssignmentRepoLightReport(actorId, target, runId): Promise<ValidatedReportView>
importAssignmentRepoLightFeedback(actorId, target, runId, input): Promise<ImportResult>
```

Route family:
`/api/teacher/assignments/[id]/students/[studentId]/repolight/runs` (POST),
`runs/[runId]` (GET), `runs/[runId]/advance` (POST),
`runs/[runId]/report` (GET), and `runs/[runId]/import` (POST). `GET` on `runs` also returns the authorized
configuration/source summary and latest run so reload can reconnect without
browser-persisted identity or a guessed remote analysis ID.
Use `withErrorHandler`, named Zod request schemas and `requireRepoLightActor`.
An authenticated actor admitted by the existing classroom-experience cohort may
reach the feature's exact assignment/classroom ownership, enrollment and lifecycle
checks with either global role. Absent or unmatched admission retains the legacy
Teacher guard; malformed present admission fails closed. This helper grants no
classroom relationship and consumes no dormant owner/read/mutation pair flags.
Removed-generation discovery and report-only cleanup already use the same shared
admission contract and retain their exact owner, generation, operation and erasure
receipt checks. Missing/mismatched relationships return unavailable/forbidden without
triggering external work. Every returned run is rebound to the requested target.

The UI writer receives a feature-local controller contract, not provider
credentials or server state: `run`, `report`, `busy`, `error`, `onAnalyze`,
`onRefreshStatus`, `onOpenReport`, `onImportFeedback`. Keep selection, dirty draft
and navigation ownership in the existing assignment controller. Ignore old-owner
responses after student/assignment navigation. Pause/flush existing autosave
before a draft append, then use its acknowledged document revision.
Display a report summary and optional evidence view with repository/contributor
selection, coverage and fallback notices. Analyze/status/report remain teacher
only. Student UI requires a username for repo submissions; existing sent-comment
visibility and Return remain authoritative.

## Durable local storage and RPCs

Reserve the next non-colliding migration (293 if still next); never edit applied
001–292. Add RLS, explicit table/sequence grants/revocations and service-only RPCs.
Browser code accesses no table/RPC directly. Use generated database types and
feature refinements, not handwritten generated files.

* `assignment_repolight_runs`: local intent UUID; classroom/assignment/student
  binding; source fingerprint/version; selected requirement; connection reference;
  subject binding; exact remote create JSON/fingerprint/idempotency key; remote
  analysis ID; lifecycle state; bounded retry/lease token/generation/expiry;
  safe error and timestamps. One active run per target; a repeated intent/source
  resumes its run. An explicit completed rerun allocates a new intent. Do not
  overwrite or silently reuse an older report for a changed source.
* `assignment_repolight_reports`: immutable run/target-bound validated bundle,
  report reference/digest, contract/metrics/rules versions and accepted timestamp.
  Bound JSON size to the service's eight-million-byte result budget. A report
  insert and run completion commit atomically.
* `assignment_repolight_feedback_imports`: unique explicit import request ID,
  run/report/scope/digest, owner/target, feedback digest and saved document
  acknowledgement. Keep the actual draft in `assignment_docs`; preserve original
  generated feedback in the immutable report. This receipt prevents duplicate
  append after a lost response without reapplying over newer edits.
* Private `repolight_subject_bindings`: exact installation/connection/workspace,
  saved owner/classroom/student/generation scope, opaque subject, permanent
  closed state, durable erasure operation UUID/receipt/retry/lease. The binding
  survives uncertain requests and parent deletion until cleanup is proved.
  Retained completed evidence clears unnecessary direct student identifiers and
  uses saved scope digests. No API key is stored here.

Implemented service-only atomic report RPCs:
`get_assignment_repolight_source_v1`, `begin_assignment_repolight_run_v1`,
`read_assignment_repolight_run_v1`, `advance_assignment_repolight_run_v1`,
`import_assignment_repolight_feedback_v1`,
`begin_repolight_subject_erasure_v1`, `record_repolight_subject_erasure_v1`.
The advance RPC fences claim, authorization, remote-ID acceptance, pending polls,
completion and retry actions with a token and generation. Cleanup uses separate
operation-specific subject snapshot RPCs; callers do not enumerate arbitrary
subjects and erase them before confirming the owning destructive intent.
Read/status adapters must bind saved owner/target as rigorously as mutation RPCs.

Use the existing submission fence, classroom-operation fence, target purge
subject/pair fences, parent row locks and enrollment/generation rechecks in the
established order (see migration 200). Authorize egress after claiming a bounded
lease and immediately before the HTTP request. Persist correlation before egress;
record remote ID under the same lease. Every later write checks token,
generation, live lease, owner, membership, source and erase state. No HTTP occurs
inside a database transaction. Deleted/archived/purged targets cannot start or
complete new work; saved remote copies still enter the erasure ledger.

GET is read-only. Explicit POST advance submits/reconciles one bounded step.
Teacher polling backs off and reconnects to the saved run after reload. An
existing authenticated cleanup invocation may resume already admitted work or
erasures with bounded fairness; it must not discover/start new analyses. Do not
add a sub-daily Vercel Hobby cron or claim browser polling alone is background
execution. Service jobs themselves progress in RepoLight's independent worker.

## Feedback import and Return protection

Import is a new, dedicated RPC, never a grade endpoint. Recheck current source,
report digest/scope, owner, enrollment, no cleanup fence and exact expected
document revision under locks. A teacher can append to a private draft on
previously returned work using its current revision. Sending a comment or
returning work advances that revision, which rejects a racing stale import.

Append the selected generated feedback, or explicit preview edit, to the current
teacher draft; do not replace existing draft text. Write only
`teacher_feedback_draft`, its timestamp and the normal document revision, plus
the import receipt in the same transaction. Preserve all score fields,
`graded_at/by`, sent feedback/history, Return markers and AI suggestion/provenance.
No import is automatically sent to a student. Returning/sending later uses the
existing teacher-reviewed workflow. A duplicate import request returns its saved
acknowledgement without modifying a newer draft. A new intent with a stale
revision returns 409 and keeps local edits. Do not label deterministic rule
feedback as an AI suggestion or reuse grading-review provenance.

## Remote erasure is an acceptance prerequisite

RepoLight's live jobs/reports/edits are external copies, not historical backups. A
per-job DELETE is insufficient if the initial create response was lost before
Pika saved an analysis ID. Revoking a key does not erase any report.

The additive service contract is implemented and locally verified before Pika activation:

```ts
// POST /api/v2/erasures, authenticated analyses:erase scope
type EraseRequest = {
  schemaVersion: '1.0'; operationRef: string; installationRef: string; subjectRef: string
}
type EraseReceipt = EraseRequest & { status: 'erased'; absenceVerified: true }
```

Require UUID operationRef, bounded opaque refs, credential-derived workspace and
exact key installation. Session owners may erase their own workspace subject.
The atomic service operation permanently tombstones workspace/installation/
subject, fences in-flight workers, deletes all matching jobs/reports/edits and
confirms absence before returning 200. Create uses the same subject lock and
returns 410 `subject_erased` after the tombstone. Same-operation replay returns
the identical receipt; reused operation with another scope conflicts. A different
operation for an already tombstoned subject may conflict: Pika always persists
and reuses its original operation. A timeout, generic 404 or 202 is not proof.
Credential rotation may authorize the same saved workspace/installation; a
revoked/expired key may not erase. Backups retain their actual separate policy.

Pika commits its closed subject and erase operation before network work. It
accepts only a strict receipt matching the saved operation, installation and
subject, then records it under a live local lease. A delayed analysis callback,
poll or retry cannot recreate cleared local state. Disable new analysis while
allowing authorized cleanup/reconciliation of existing bindings. Missing erasure
capability leaves an explicit `repolight_erasure_required` blocker; never report
complete purge or release a re-add fence without it.

## Archive, purge and provider adoption map

Local immutable reports and import receipts are classroom-derived evidence.
They must not become untracked descendant rows. Adopt the tables in
`src/lib/contracts/classroom-data.ts` (`CLASSROOM_RELATIONAL_RESOURCES`, actor
references, privacy classes, `gradex:'exclude'`) and the matching SQL resource
contract/inventory, export, restore and reverse deletion order. Keep the v1
archive contract immutable. Extend the v2 adapter only with an explicit
source-schema-aware rule allowing older archives to supply empty new tables;
otherwise introduce a new archive format. Do not silently change the strict
current manifest table list or claim old archives contain new reports.

Relevant implementation paths:

| Lifecycle | Required adoption |
| --- | --- |
| Archive/export/restore | `classroom-archive-resources.ts`, `classroom-artifacts.ts`, `classroom-archive-format.ts`, `classroom-archive-inventory.ts`, `classroom-archive-restore-operations.ts` and SQL `classroom_archive_resource_contract`. Preserve report bytes/digests; restored runs are detached/read-only and never resume remote work, import old feedback or reopen an erased generation. |
| Soft archive | Retain readable reports; deny Analyze/import/advance that causes egress. Freeze in-flight source acceptance. No remote deletion is implied by archival. |
| Cold compaction | `classroom-archive-compaction.ts` and exact source-row inventory must include new portable rows. Require a fresh verified archive before local deletion. Private provider bindings survive; remote jobs cannot resume from an archive. Do not rely on FK cascades as inventory proof. |
| Joined-student purge | Extend `student_purge_inventory_resources`, `student_purge_conflict`, begin/finalize checks and the exact FK-safe delete order from migration 123. Both start and finish require RepoLight erasure; count new rows and retain the same fence during uncertainty. |
| Removed-member live cleanup | Extend `private.removed_academic_resources`, row hashes, `removed_academic_blockers`, retained-generation/reference guards and provider finalization (173/175/179/288 current forward contracts). `student-provider-cleanup.ts` currently knows only Pal and Bara; add a separate RepoLight stage rather than interpreting either receipt as its proof. Historical verified archives may remain under the existing live-cleanup policy; current RepoLight reports/caches are live copies and must be erased. |
| Whole hot/cold classroom purge | Extend `classroom_purge_conflict`, exact inventories and finalizers used by `classroom-purge.ts` / `cold-classroom-purge.ts`; require all classroom subject receipts, including unknown initial-create outcomes. Preserve other classrooms and account-level workspaces. |
| Assignment/document deletion or reset | Reserve/close affected subjects or their source references under the same parent lock before cascade. Retain a durable erasure binding outside deleted assignment rows until proof; never lose the only remote locator through a cascade. A later fresh source/generation gets a fresh subject when old subject is closed. |
| Provider-owned references | Explicitly register private binding relationships through the governed non-owning/provider-owned schema-audit path in `CLASSROOM_NON_OWNING_REFERENCES`; do not pretend control tombstones are portable classroom content. Extend source actor/reference auditing for any public projection. |

Teacher/customer decommission must enumerate and erase every subject for its
saved connection before discarding the connection's last cleanup credential.
Account deletion is not implemented by revoking a key. Never invoke whole
classroom Bara decommission for a RepoLight subject or infer remote absence from
Pika row absence. Existing private membership-generation guards remain intact.

## Tests and release gates

The testing writer should add behavior tests before implementation:

1. Resolver: explicit/no/cleared/saved-account username, no owner inference,
   legacy fallback, multiple requirements, invalid/unmatched selection, no raw
   identity egress, schedule/DST boundaries and overlong period denial.
2. Transport/contract: HTTPS origin and development loopback rules, redirect/body
   byte/time limits, canonical fingerprint/digest parity with service fixtures,
   wrong ID/binding/snapshot/scope/digest denial and sanitized error categories.
3. Authorization/routes: foreign teacher/class/student/run, removed membership,
   disabled/missing connection/schema, archived/deleted targets and student
   access; every denied begin/advance makes zero external calls.
4. Native database: duplicate intent in two sessions; active-source resume versus
   changed-source conflict; lease takeover and old-worker denial; source edit,
   archive, reset/delete and purge races in both winning orders; snapshot/result
   immutability and exact source/connection binding.
5. Import: append only, no score/provenance/Return/sent-history changes, no dirty
   draft loss, duplicate receipt replay after later edits, stale revision/report,
   unknown contributor, private append on returned work, and navigation ownership rejection.
6. Cross-service erasure: unknown initial create response, concurrent create and
   erase, finalizing worker and erase, same operation retries, key rotation,
   timeout/404/wrong receipt, permanent old-subject denial and fresh generation.
7. Lifecycle inventory: archive old/new schema adapter and detached restore;
   compaction equality; joined/removed purge inventory, provider blocker and
   finalizer; whole-class hot/cold purge and other-class/classmate isolation.
8. UI: teacher Analyze/status/reconnect/partial/failure/stale/report/scope/import
   states, required student username and legacy overview compatibility, keyboard/mobile/dark/light, and existing
   sent-feedback/Return regression. Use local Playwright screenshots, not mock
   screenshots, for final visual verification.

Add feature-owned unit/API/controller tests and rollback-only database contracts
under `scripts/check-repolight-*.sql/.sh` plus real two-session concurrency checks.
Use Pika's existing isolated native/ephemeral database harness; do not point a
RepoLight fixture at Pika or reset the shared local database. Update the schema
resource audit, Data API migration policy checks and exact CI classifier paths.
Regenerate `src/types/database.generated.ts` from the authorized local migration
schema; keep JSON/RPC refinements in `src/types/database.ts`. Run
`check:data-api-migrations`, database ACL/contracts, `db:types:check`, architecture,
focused tests and `pnpm check:focused -- --base origin/main`, then independent
risk-matched review and exact-head CI before publication/merge under authority.

This design grants no migration application authority. Create and review source
first, then obtain a direct one-time approval naming the exact Pika migration
and target before applying to shared local or production. Disposable CI replay
does not apply it to either environment. Service migration 0004/erasure,
credential provisioning, application promotion, live cleanup and rollout-gate
activation are separate actions with their own applicable authority. Keep new
Analyze off until source, native tests, erasure contract and approved credentials
are complete; report local/test acceptance separately from hosted operation.

## Managed provisioning and plan access (implementation in progress)

Pika's Pro and Max offerings and an active Pro trial include public-repository
analysis (SUB-17). Pika automatically creates a dedicated managed RepoLight
workspace for an eligible classroom owner; it must not require a separate
RepoLight login or share a workspace among teachers. AI remains independently
disabled. This section is an implementation contract, not an activation receipt.

The Pika server persists an opaque tenant reference, operation ID and encrypted
analysis credential before provisioning. An installation-scoped control-plane
credential authenticates the provisioning request. The request contains the key
ID and SHA-256 of its secret, not the plaintext secret. RepoLight atomically
creates the managed workspace and scoped key, returns the same binding on an
exact replay, and rejects conflicting reuse. Pika verifies the returned workspace,
installation and required scopes before activating a connection. Failures and
uncertain responses require durable retry without exposing credentials or
creating duplicate workspaces. Retain old bound credentials until their existing
subject cleanup is complete; rotate or revoke through reviewed lifecycle paths.

The classroom owner's server-side effective entitlement governs creation of new
analyses. Include active Pro/Max paid access, the active Pro trial and any valid
renewal grace, and stop new work at the actual access end or effective downgrade.
Reconcile retries can create remote work and must be denied after access ends.
Preserve access to completed reports and feedback and permit required erasure;
expiry must not delete a workspace, report or classroom work. Entitlement checks
must fail closed on missing, inconsistent or pending records and must not rely on
browser claims or the sandbox-only billing access RPC. Existing versioned paid
offerings retain their terms; newly published offerings explicitly carry the
benefit. The managed registry, eligibility gate, billing lifecycle and service
contract require integrated tests before activation; do not change pilot, billing,
AI or production settings merely by deploying dormant implementation.

### Managed provisioning pilot scope

`REPOLIGHT_MANAGED_ROLLOUT_MODE` is `off` (also the default when absent),
`scoped`, or `full`. For a controlled pilot set it to `scoped` and set
`REPOLIGHT_MANAGED_PILOT_TEACHER_IDS_JSON` to a JSON array containing exactly one
canonical lowercase teacher UUID. Set these in the server environment before
enabling the runtime and database provisioning gates; never put values in client
configuration, logs, or source control. Scoped mode requires a valid list; empty,
malformed, multiple-entry, or oversized lists fail closed. Off and full modes reject a
present list, so widening requires an explicit configuration change to `full`
and removal of the list. In full mode the existing plan and database gates govern
rollout. Configuration changes require a server rollout; in-flight provider calls
may already have been authorized.

Cron claims the listed teacher explicitly, so other teachers' queued work remains
unclaimed. Billing kicks outside the list also leave their queue entries untouched.
The restriction covers new and resumed provisioning and new rotations. Previously ready credentials remain available for authorized report
and cleanup operations. Saved-locator recovery can replay an exact, already-persisted
pending rotation even after scope removal or rollout shutdown; it cannot allocate a
new rotation or provision a workspace. This protects cleanup after a lost response. Teachers outside the pilot continue
to route through their configured manual connections; without one, readiness
reports the connection as unavailable. The global `plan_enforcement_enabled`
gate applies eligibility checks to all connections, including manual connections.
Leave that gate off during the controlled pilot until its activation is separately
reviewed and authorized. The pilot scope does not turn on billing, AI, the runtime
switch, or the database provisioning gate.
