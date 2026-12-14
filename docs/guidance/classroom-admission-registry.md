# Inactive classroom admission registry

This implements stage 0 of the [wider-admission plan](classroom-wider-admission-plan.md).
The exact [accepted 70 accounts](classroom-rollout-acceptance-2026-10-27.md) still use
version 1. Preparing or merging this code does not authorize migration application,
import, production release/configuration, wider admission or automatic signup.
All other provider, account, plan and billing holds remain unchanged.

## Source selection and request behavior

The existing version-1 payload, raw length bound and 100-UUID cap are unchanged.
Unset remains the legacy installation; a configured invalid value fails 503.
The reader is now asynchronous, and its SSR/API/job consumers await the decision.

The dormant version-2 contract is strict JSON with exactly these keys:

```json
{ "version": 2, "source": "registry", "bootstrapManifestSha256": "64-lowercase-hex-characters" }
```

This is a contract example, not a valid configuration or an instruction to apply
one. The digest must equal the future approved bootstrap manifest. Every read
validates the version, digest, exact canonical actor UUID, safe policy revision
and admission/bootstrap booleans. Missing initialization, database errors,
contradictory results and unknown fields fail 503 without a legacy fallback.
The service point read is bounded to five seconds and has no grant-on-read.

API invocations share the pending result within an AsyncLocalStorage request
scope. Server Components use React's request cache where that runtime exposes
it. Background calls outside those scopes read afresh. There is no persistent
positive/negative cache. Concurrent requests do not share decisions, and a
failed read is not retained for the next request. Relationship/resource checks
still run independently at their existing data boundaries.

In registry mode, Home's existing enabled switch remains required, and Home uses
the same registry decision. Its old 100-ID list is retained as bootstrap/recovery
evidence, rather than another active authority. In version 1 its existing list
and intersection behavior are unchanged. Independent page/pair flags are unchanged.

## Combined session and admission reads

Migration 353 adds a service-role-only, security-invoker function,
`read_session_admission_v1`. Selected classroom API readers opt in when
they already need authentication and registry admission. Each invocation
resolves the cookie's token hash against a live session and its account.
The database derives the actor and uses the existing version 2 registry
reader. The compact response carries separate session, user and admission
evidence. Keep both ID and credential-version comparisons, provider checks,
and the registry actor and manifest checks. Only the validated registry
decision enters the API invocation's existing cache. Admission alone grants
no classroom permission. Attendance still uses the bootstrap member bit.

Apply 353 before enabling the new code. If PostgREST explicitly reports this
function missing, run the existing session and registry reads. Other failed
calls can recheck authentication for up to 1.5 seconds. Only a confirmed
invalid or absent session yields 401. An inconclusive check yields 503.
The probe cannot authorize the request. Schema or manifest mismatches fail
closed. The client never caches the combined response. Outside an API
request context, for legacy selectors and for session-only callers, the
existing reads continue unchanged.

To roll back, set `PIKA_SEPARATE_SESSION_READS=1` in the application runtime
or restore the prior application version. Leave the additive function installed.
Verify a fresh session lookup and a separate registry lookup on the next
eligible request. No changes to the registry, session data, or database
logging settings are required.

## Database contract and offline manifest tooling

Candidate migration `294_classroom_experience_admission_registry.sql` creates
four private tables: policy, batches, grants and exclusions. It seeds only an
uninitialized revision-zero policy with growth stopped. It contains no actual
account identities or grants. Direct application/browser-role access is revoked;
only service-role callers may execute the three public RPCs. The definer functions
use an empty search path and qualified relations.

`read_classroom_experience_admission_v2` is a stable, indexed actor point read.
`read_classroom_experience_admission_operation_v2` reconciles an operation without
creating or retrying it. `commit_classroom_experience_admission_batch_v2` serializes
all operations on one policy row and accepts an exact operation UUID, expected
revision, kind, UUID sets, manifest digest and opaque approval reference.

The offline `prepareClassroomAdmissionManifest` helper validates and canonicalizes
the complete payload; it performs no database or provider action. Its digest is
SHA256 of this UTF-8 sequence, with canonical UUIDs sorted lexically:

```text
classroom-admission-v2\n<KIND>\n<SORTED-USERS-JOINED-BY-NEWLINE>\n--excluded--\n<SORTED-EXCLUSIONS-JOINED-BY-NEWLINE>
```

The SQL writer recomputes this digest. It binds the full input, including approval
and expected revision, to an operation hash. An exact committed replay returns
the original result before checking the current revision; changing an input under
the same operation UUID refuses. Unknown outcomes require read-only reconciliation
before considering any replay.

| Kind | Preconditions and effect |
| --- | --- |
| `bootstrap` | Exactly 70 canonical existing users, optional disjoint protected exclusions, uninitialized registry. Records immutable bootstrap origins; growth stays stopped. |
| `growth_on` | Initialized registry, current expected revision and empty user/exclusion sets. Advances the policy revision without changing grants. |
| `growth_off` | Initialized registry, an observed revision no newer than current, and empty sets. Takes priority after concurrent grants, recording both requested and actual predecessor revisions; existing grants remain. |
| `operator` | Initialized registry, growth enabled, current expected revision, nonempty entirely new/unexcluded users and no exclusion changes. Commits the whole set or none. |

If a batch commits before a concurrent stop using the same observed revision,
the stop still commits next. Grants/enabling retain strict revision checks.
Replaying an already committed stop returns its historical receipt and does not
stop a subsequently resumed policy again. A distinct stop operation from an older
observed revision intentionally stops resumed growth; future revisions refuse.
The last safe integer revision is reserved for growth stopped. A stop changes
only growth policy, never retained grants or compatible routing.

Each operation is bounded to 5,000 combined input UUIDs; there is no global
100-user registry cap. Duplicate/null/multidimensional arrays, unknown users,
overlaps, stale grant/enable revisions, future revisions, invalid digests and malformed approval references
refuse without partial grants. No membership, quota, plan or provider state is
written. Batch and bootstrap history is immutable. The active grant can be removed only as a consequence of deleting its local account under migration 330. Batch receipts retain the original committed counts and digests. An admitted owner must resolve all owned classrooms, including cold archives, before deleting the account. Protected exclusions and existing deletion safeguards still apply.

## Attendance compatibility boundary

General admission selects classroom routing; it does not select a broader Bara
protocol audience. In version 1, `resolveAttendanceProtocolCompatibility` returns
the existing exact cohort decision. In version 2, only immutable bootstrap-origin
accounts enter that set. New operator-batch grants remain on their prior protocol
path, including prior teacher/student identity guards. The worker's deactivating
expiry path and downstream entitlement/membership/generation checks remain.

This boundary covers worker owner selection, learner entry/check-in/QR identity
and generation selectors, and teacher sync/marks command selection. It grants
neither attendance entitlement nor a provider connection. Pal/AI/RepoLight/email/
billing controls are unchanged. PPZ remains Tests/native attendance off, without
native mappings/policies, and manual attendance stays `log`.

## Verification and subsequent approvals

Stage-0 acceptance requires the full source consumer inventory, version-1 and
registry error/negative decisions, Home beyond 100, provider equivalence, isolated
001–294 replay, ACL/rollback contracts, committed concurrency, generated public
types, focused checks and independent security plus integration review.
The disposable proof must preserve the canonical local schema/version and remove
only its owned containers. It is not a shared-local or production application.

Before registry activation, obtain separate exact migration/target and private
70-account import approvals, compare both live lists and canonical identities,
and retain growth stopped. A later compatible production release/configuration
cutover needs its own approval, recovery floor, retained-cohort canaries and fixed
observation window. Wider existing-user batches and automatic signup/new-joiner
policy remain separate later stages. Never restore an older list-only build,
delete retained grants or disable compatible routing to stop growth.
