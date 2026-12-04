# Contextual Survey workflow — dormant source preparation

Prepared from completion-plan source `466c16abcb313e20defea1502162dd2108641de9`
on main `f88b06a5e52da64f182fa31ec1e7ba2258438c02`, including reviewed hot
Classroom archive/restore migration268. The additive Survey migration is now
`269_contextual_surveys_workflow.sql`. Its original SQL matched the earlier
reviewed Survey263 source; the current contention correction preserves distinct
nontransient lifecycle errors as described below. The original current-base
compatibility/types prerequisite and remaining database proof passed as recorded
below. Changed-SQL and complete application/visual verification now pass as
recorded below. Final cumulative review, stable-head CI/PR Gate, main merge,
batch2 exit and activation remain separate gates.

The existing teacher/student Survey URLs and legacy branches remain. The shared
experience admission contract is the sole cohort selector. Admitted users use
current Classroom ownership or current nonowner membership, independent of
their global role. Owners take precedence over historical self-enrollment.
Current `surveys.created_by` is immutable author provenance, not permission.
Existing Survey creation still uses migration193's mixed-classwork allocator.
Missing contextual functions fail closed; they never cause a legacy retry.

## Authority and transactions

Migration269 adds twelve explicit service-role-only read/write RPCs. Their private
context helper acquires the existing Classroom operation and subject/pair fences,
denies existing purge fences and archive maintenance, locks Classroom → archive
revision → Survey with NOWAIT row locks, and rereads the fixed parent before
acting. Existing legacy BEFORE `car_*` triggers update the same archive revision
row before Survey/question/response changes, so snapshots and aggregates fence
direct legacy writers too. The revision is locked, never manually bumped.
Existing archive and Blueprint revision triggers remain authoritative. Row-lock
inversions fail retryably; current-base native race proof remains required.

Ordinary Survey reads take these same nonblocking locks and can contend with
submission preflight or writing even without a data edit. The adapter permits
one extra complete RPC call only after the exact database-returned
`PT409/survey_operation_busy` transaction abort. A mutation's preflight and writer
share that one retry token and a100ms monotonic retry-admission window, with a20ms
backoff. This window bounds admission of another call, not a dispatched RPC's
runtime; existing statement/request deadlines still apply. Retries retain the
same validated arguments and expected question snapshot, rerunning all original
database checks. Successful or uncertain operations are never replayed.

SQL keeps persisted purge/decommission errors distinct from transient contention;
only known advisory-lock failures or database lock/deadlock aborts become the
eligible busy message. Lifecycle fences, changed questions, parents or response
vectors, permissions, missing functions, thrown transport failures,
cancellation/timeouts and malformed successes are not retried. Public error
statuses/messages remain generic; raw database text is not disclosed.

Owner reads retain archived Classroom inspection. Owner mutations and all member
operations deny archived Classrooms. Member detail denies drafts and retains
answered history and closed results access. Member results can be visible before
responding when configured and open; they strip classmate IDs, names and emails
while retaining response IDs, text and timestamps.
Every disclosed member aggregate response subject acquires the existing
subject/pair fences in UUID order and is checked for a persisted purge fence in
the same locked Classroom/revision transaction. A purge-fenced classmate causes
retryable denial before aggregate disclosure, even when the requester is unfenced.
Contextual current-roster statistics exclude the owner and include nonowner
members of either global role. Member lists exclude drafts even if an
inconsistent historical response exists. Legacy statistics and list behavior
retain their existing contracts.

## Publication and response semantics

Publication keeps draft → active, active → closed/draft and closed → active,
the first-question requirement, and the prohibition on returning an opened
Survey to draft. Same-status PATCH remains invalid. Opening/reopening uses the
supplied date or now; explicit null during opening means now; draft clears
`opens_at`. Owner question editing after opening remains allowed.

Canonical JavaScript question/answer validators remain the normalization
authority. Partial question PATCH and response submission capture the complete
atomic question snapshot and pass it to the write transaction. Changed question
type, choices, text, limit, order or identity rejects the write instead of
reinterpreting normalized input. SQL independently checks answer coverage,
discriminants, option range and UTF16 short-text length. Link answers carry
server-produced `raw_utf16_length` from the exact validated trimmed raw string or
`response_text`, bound to the complete expected question snapshot. SQL checks
its integer value against the current cap and separately checks normalized
HTTP(S) syntax and trimming. This preserves valid trailing-slash and Unicode URL
serialization expansion at the raw-input cap. That metadata is never stored,
returned or logged. Existing private trim/UTF16 helpers from migration234 are
reused; SQL URL syntax supplements the canonical WHATWG URL normalization.

Static duplicate responses stay 400; first responses stay 201. Dynamic updates
stay 200 and preserve original submitted timestamps for existing rows. The
boundary rejects zero-question submission and rolls back incomplete or changed
final response vectors. Question and Survey deletion verify cascade effects.

Each public RPC has an empty search path, explicit PUBLIC/anon/authenticated
revocation, service-role-only execution, a 1-second lock timeout and an 8-second
statement timeout. PostgREST must hoist `statement_timeout` before its statement;
direct native SQL callers must set their timeout before SELECT. Collections are
limited to 10,000 and read JSON to 8 MiB; owner patches/questions are at most 4 MiB
and response/expected snapshots at most 8 MiB, failing closed without truncation.
Native acceptance must check actual cancellation and payload limits.

## Type integration

All public functions return PostgreSQL JSONB (`Json` in genuine generated
metadata). The server adapter indexes each name/Args through the central
`Database` contract and independently decodes runtime output. The required RPCs
are:

| RPC family | Arguments |
|---|---|
| `get_surveys_for_owner_v1`, `get_surveys_for_member_v1` | actor, Classroom |
| `get_survey_for_owner_v1`, `get_survey_for_member_v1`, `get_survey_results_for_owner_v1`, `get_survey_results_for_member_v1`, `delete_survey_for_owner_v1` | actor, Survey |
| `update_survey_for_owner_v1` | actor, Survey, patch |
| `create_survey_question_for_owner_v1` | actor, Survey, question |
| `update_survey_question_for_owner_v1` | actor, Survey, question ID, expected question, question |
| `delete_survey_question_for_owner_v1` | actor, Survey, question ID |
| `respond_to_survey_for_member_v1` | actor, Survey, Classroom, expected questions, responses |

Migration 337 adds the service-role-only `get_survey_summaries_for_owner_v1`
for teacher Classwork. It uses the existing Survey owner and lifecycle fence
and returns ordered card fields without statistics, question rows, or response
rows. The teacher API requests it for `summary=1`. The regular owner and
student reads keep their existing response contracts. While migration 337 is
unavailable, the Classwork loader can recover with the regular owner list.

Genuine full001–269 types were generated from the reviewed disposable schema and
integrated byte-for-byte. Artifact SHA256:
`f565747930d26a2488899f2619c9f5c6ab6a2a9080a652f8520df97b45f36961`.
Only the twelve Survey RPC contracts (60 lines) were added; newer Test date,
saved-work and hot-lifecycle metadata are preserved. No manual generated entries,
unknown-RPC casts or temporary stubs were used. TypeScript now passes. No composed
JSONB result refinement is planned.

## Historical evidence and remaining acceptance

2026-10-17 current-base prerequisite: one reviewed disposable001–269 run passed
cumulative replay, rollback contracts with row equality, all14 ordinary SDK
operations, terminal effects and genuine CLI types. The receipt binds product
`83d7736bf8629371ee107b7a714f11e9a4736854` and migration manifest
`8f04596017722989202df72acd5cc38f9b705b09b941da4c32d3315070808baf`.
Exact cleanup, canonical/global-resource equality and immediate source/dependency
preservation passed. Final accounting was1739 controls and22642136 bytes under
the unchanged4000/64MiB limits. Private coordinator v3 receipts retain the full
provenance; the spent attempt cannot be replayed. Its `nativeVerified=false` and
`inventoryComplete=false` intentionally distinguish this prerequisite from the
full remaining proof. The approved component-only SDK phase was60 seconds;
legacy20 seconds, original12+3-minute clocks and all other caps were retained.

An earlier disposable001–263 component accepted the same Survey SQL bytes and
completed rollback/guarded real-SDK contracts and genuine type generation against
source `d9223d7d68c7a9b5221cfa322f9c96b28dfeb36f`. Retained component receipt
SHA256: `f848e3426d1b1d7874f27977146f5fef86464d998a98b75ec265a5b539e02d14`.
Its genuine old-schema artifact SHA256 was
`82324a71d207e1317cb1f3066f71d0be3cffb27fc9f0bf224e80893e1079bf48`.
That spent component retained `nativeVerified=false` and cannot certify the
current001–269 base or be retried/rebound as a new acceptance attempt.

The rollback SQL's original nineteen payload cases passed the component
prerequisite. Its expanded49-case matrix failed the first remaining attempt at
the original35-second frame deadline without case telemetry. That attempt is
permanently spent. A later separately admitted v10 passed the complete49-case
matrix under the explicitly approved120-second SQL-suite ceiling; this historical
proof applies to the prior SQL, not the new contention correction.
The matrix retains valid8MiB answer vectors, list/results byte pairs, all reachable
10,000/10,001 count pairs, cardinality denials and complete row/revision equality.
The member response-count pair remains joint with question count.

Correction128 separates count fixture families within the same DO and outer
rollback: twelve question/response cases use one Survey; four list cases use
10,001 Surveys and one real answered question (submitted=true/responded=1,
questioncount1). This adds one response insertion and a family restoration
check. Every real trigger, threshold, byte-mask assertion, RPC projection and
restored equality check remains. No product migration/helper/digest changes,
fixture commits, extra SQL frames, native actions or controls are introduced.
The shared SQL now emits211 bounded INFO SQLSTATE stage markers. The carrier
stores only closed identifiers and monotonic elapsed time, freezes on first
failure and joins both output pipes under the original deadline. Telemetry is
not acceptance; its224-event/128-byte-line maximum is28,672 bytes charged to the
existing exchange ledger.

The integrated remaining269 source inventory counts198 native actions,4008
native controls,4366 normal-completion or4387 partial-teardown controls,
16 original HTTP requests and14 observer frames. The owner-approved6000 controls,
60-second SDK phase,200-action ceiling,128MiB exchange cap, two persistent sessions,
120-second remaining-only SQL-suite frame,8-second RPC behavior and original
12-minute work plus3-minute cleanup clocks remain. Earlier component/legacy
profiles retain their original limits.

The prior frozen product `db1fb5f12d2b45fda345735e30d9e4fdb18215cd` passed v10's
49 SQL cases,30 committed concurrency directions, real57014 cancellation with
original HTTP/body settlement, native wire overflow, exact restoration,14 ordinary
SDK operations plus2 probes, genuine types and source/dependency preservation.
Actual accounting was198 actions,4366 controls,76506129 bytes and16 HTTP requests;
exact isolated cleanup passed. This does not certify changed SQL or the browser
workflow, and the spent attempt is not replayed or rebound.

The fifth full-app Survey attempt produced all16 owner/member × historical-role ×
desktop/mobile × light/dark images, all hash/dimension-verified and visually
inspected, but failed the final fresh revoked-member login at the unchanged950
app-request cap. The runner now uses the existing theme control rather than four
theme-only document reloads, retaining all freshness/denial checks and caps.
The seventh full-app attempt identified a real HTTP409 at the first submission
after successfully reading its JSON body, with no gateway violation. Its precise
SQL cause is unproved; source analysis established the ordinary-read contention
path and the need to distinguish persistent lifecycle errors before retrying.
Every failed attempt remains spent; immediate independent preservation and exact
cleanup receipts are retained separately. No failed partial workflow is accepted
as complete.

2026-10-19 superseding verification at product `44daed9da` and runner `759cf299d`:
the fresh v11 disposable001–269 proof passed all49 SQL cases,30 committed
concurrency directions, genuine57014 cancellation/original HTTP-body settlement,
native wire overflow/restoration,14 SDK operations+2 probes and genuine types.
Accounting:198 actions,4366 controls,76481525 bytes,16 requests; all original
limits held. Migration-chain digest is
`dbecac4c459bf8a514ef83bd69dec7246d0a2546f0e311ae02e90593b66a6fe8`.
Generated types remain byte-identical to the artifact above. Canonical/global
resource equality, exact isolated teardown and immediate independent source/
dependency preservation passed. The v11 token is spent and cannot be replayed.

The fresh v8 complete existing-screen mixed-role Survey workflow passed all52
exchanges across seven authenticated actor contexts, including author/publish/
submit/dynamic update/results, privacy and foreign-parent denials, archive/restore
with retained-work equality, and cached/fresh-login membership revocation.
All16 owner/member × historical teacher/student × desktop/mobile × light/dark
PNGs were hash/dimension-checked and actually visually inspected; no blocking
layout issue or horizontal overflow. Mobile editor scrolling is intentional.
App863/950 and API1185/4000 requests;0 page errors or gateway failures; all
cleanup fields passed with no remaining processes/pending requests/sockets.
Canonical equality and immediate independent source/dependency preservation
passed. No UI change or additional keyboard/accessibility audit is claimed.
Private versioned v11/v8 receipts retain provenance; historical failed attempts
remain spent, not relabeled. Source review232 and timestamp-only review233 are
clean; carrier4733 tests/static checks and product1000 tests/static checks pass.

Remaining gates are independent cumulative review, stable reviewed-SHA CI/PR Gate
and normal main merge. These bounded receipts do not complete batch2 or rollout.

The first ready candidate `95d9a7c46` passed final local1000 checks and integration
review234, but CI39296868148 failed the existing Test reorder runner before native
dispatch. Offline reproduction identified its explicit migration-profile ceiling
at268; six peer runners and the historical learner fixture helper shared that
boundary. The PR returned to draft before correction. The source-only follow-up
admits exact269 name/supplied digest/recomputed bytes, retains every older seal
(including268 when269 is present), and rejects unknown270 or altered tails.
Its focused regressions and proportional independent review precede new stable-
head CI. Survey application/SQL and the proven native contracts remain unchanged;
existing v11/v8 evidence is not replayed or rebound as new execution.

The expanded local gate then exposed the separate hot archive/restore proof's
exact268 ceiling: all19 failures arose at that one source check, while2155 tests
passed. Its small follow-up admits only268/269, retains its exact001–267 prefix
and268 source hash, and checks the same269 seal. The regression matrix now also
executes this eighth profile, with retained268/269 positive coverage. All299
targeted tests across the hot-proof, shared native transport and profile matrix
pass; the full gate and proportional review still precede a fresh CI candidate.
No nativeVerified flag is raised.
No production/shared-local migration, provider/account/billing action,
admission/home/page/cohort/cutover activation or phase exit is authorized.
