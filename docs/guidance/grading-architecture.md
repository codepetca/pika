# Grading Architecture

This is the canonical entry point for Pika's AI-assisted grading design. It
describes the implemented assignment, test, and repository-review paths, the
privacy and persistence boundaries, and the current evaluation loop.

Use this guide before changing grading behavior. Follow the linked rollout
guides before changing schema or deploying a grading contract.

## Current State

- Pika is the production grading application and system of record.
- `src/lib/grading/*` is a database-independent grading core kept extractable by
  an enforced architecture rule.
- Pika-specific adapters sanitize classroom data, build core inputs, map results
  back to Pika fields, and coordinate durable work.
- Assignment grading, test grading, and repository reviews default to GPT-6.2 Sol
  through OpenAI Responses and require `OPENAI_API_KEY`. Assignment grading uses
  medium reasoning effort with up to 60 seconds per provider attempt. Test grading
  and repository reviews use high effort with the default model.
  Set `OPENAI_GRADING_MODEL` to override the OpenAI model for all grading paths.
  DeepSeek uses `DEEPSEEK_API_KEY` and defaults to `deepseek-flash`, configurable
  through `DEEPSEEK_GRADING_MODEL`. Set `PIKA_AI_GRADING_PROVIDER=deepseek` for a
  DeepSeek-only installation. The archived test calibration command retains
  DeepSeek as its default so existing snapshot runs keep the same provider.
- In OpenAI mode, the router retries the grading request with DeepSeek only if
  OpenAI returns the documented organization or project hard spend-limit error.
  Assignment and test grading also fall back for `credit_balance_exhausted`,
  OpenAI’s explicit exhausted-prepaid-credit code. The broader
  `insufficient_quota` type alone does not establish exhausted credits.
  Other errors, including ordinary rate limits, do not trigger a provider switch.
  This application does not configure or verify an OpenAI spend limit. If one
  is enabled separately, OpenAI documents that enforcement can lag and spend
  can slightly exceed it.
- `PIKA_AI_API_ENABLED=false` stops new direct Pika AI provider requests;
  unset or exact `true` permits them, and any other explicit value fails closed.
  Environment changes require the hosting platform to deliver updated settings
  to running instances. Requests already dispatched cannot be recalled. Tier
  entitlements and this operator control are separate.
- Assignment and test suggestions persist with bounded versioned provenance.
- Teacher actions create identity-free review snapshots for offline metrics.
- Normal grading does not call remote Gradex. The remote Gradex worker remains
  disabled during the internal grading pilot.

### Assignment usage admission (default off)

`ASSIGNMENT_AI_GRADING_USAGE_METERING_ENABLED` is a server-only, exact-`true`
master switch requiring the Assignment usage RPCs from migrations 203–204.
Admission also requires the authenticated teacher's exact account ID in the
comma-separated `ASSIGNMENT_AI_GRADING_USAGE_METERING_TEACHER_IDS` cohort. A
missing or malformed cohort fails closed to legacy unmetered behavior, so the
master switch alone cannot expose every teacher. Every Assignment AI request
uses the durable coordinator: with either gate unmatched, newly created runs
remain unmetered version 0; with both gates matched, that teacher's runs use
metered version-1 admission, including single-student and Gradex requests.
Missing accounting contracts fail closed with a generic unavailable response;
quota exhaustion returns `429` and `AI grading limit reached`.

The application first validates migration 204's exact service-only capability
sentinel. Version-1 items persist a SHA-256 fingerprint over every durable Pika
grading source: Assignment instructions/settings, the submitted document,
structured submission artifacts, and workflow history. The same fingerprint is
checked under the Assignment/Classroom/document locks at provider admission and
again during atomic finalization, so changed or deleted source input cannot be
graded or settled as the original work.

The persisted worker contract version owns the rest of a run's lifecycle even
if the flag is disabled later. Version-1 workers revalidate per-item reservations
before provider work, settle successful grades atomically, release skipped or
terminally failed work, and retain reservations for retryable errors. Matching
active version-1 selections resume even after the teacher leaves the cohort or
the master switch is disabled; conflicting selections remain blocked. Enabling
the flag does not convert active version-0 runs. Joining and student work remain
unmetered. This integration adds
no plan, entitlement, pricing, or quota-detail UI and does not enable rollout.

When the Gradex assignment smoke runs with the metering master switch enabled,
its stable seeded teacher ID must also be present in
`ASSIGNMENT_AI_GRADING_USAGE_METERING_TEACHER_IDS`. The smoke reports that ID
when configuration is incomplete, requires a version-1 run, and verifies that
the successful item settles exactly one `grading.ai` reservation.

Migration 204 renews a still-live reservation to a bounded 24-hour window at
lease-fenced provider admission. Expired reservations never resume or settle;
Assignment terminal cleanup treats an already-expired release as an idempotent
duplicate and preserves its original reason and timestamps. Other differing
release reasons still conflict. Cleanup records `stale` for source/resource
changes, `provider_failed` for terminal provider/result failures, and
`internal_failure` for schema, persistence, or contract failures. No whole-run
retry substitutes `expired` as a cleanup reason.

For the dormant Gradex path, Pika persists the run idempotency key and each
item's external submission reference before provider egress, then records the
remote run under the same worker lease. Restarts therefore reuse the original
correlation even if pseudonym configuration changes. Polling renews admission
only for still-live local items, fetches only their remote results, and lets
admitted siblings finish persistence before propagating a terminal worker
failure. `internal_failure` is valid only for Assignment AI reservations; the
shared usage ledger continues to reject it for test grading and repository
review operations.

## Goals

1. Keep classroom identity and production persistence inside Pika.
2. Send only sanitized, allow-listed grading inputs to providers.
3. Make grading behavior versioned, testable, and reproducible.
4. Commit grades, provenance, run state, and review state atomically.
5. Measure teacher agreement before paying to replay candidate prompts or models.
6. Preserve an extraction path for a future standalone grading service without
   coupling today's runtime to that service.

## Non-Goals

- The core does not query Supabase, authorize teachers, load rosters, fetch
  GitHub data, or update Pika records.
- Provider output is never authoritative by itself. It is validated, normalized,
  sanitized, persisted as a suggestion, and subject to teacher review.
- The current eval snapshot is not a complete replay dataset. It intentionally
  excludes student work, questions, answers, and feedback text.
- The classroom Gradex archive extract is not a runtime grading transport.

## End-To-End Boundary

```mermaid
flowchart LR
  UI["Teacher grading UI"] --> API["Authenticated Pika routes"]
  API --> RUNS["Pika run coordinators"]
  RUNS --> ADAPTER["Pika grading adapters"]
  ADAPTER --> SAN["Roster-aware sanitization and pseudonyms"]
  SAN --> CORE["Extractable grading core"]
  CORE --> PROVIDER["Structured-output provider"]
  PROVIDER --> CORE
  CORE --> ADAPTER
  ADAPTER --> RPC["Atomic grading RPCs"]
  RPC --> DB["Pika grades, provenance, and review snapshots"]
  DB --> UI
  DB --> EVAL["Identity-free offline eval metrics"]
```

The trust boundary is between the Pika adapter and the grading core. Everything
before that boundary may understand Pika records and local IDs. Everything sent
through the core must already be sanitized and use provider-safe references.

## Ownership By Layer

| Layer | Owns | Must not own |
|---|---|---|
| UI and API routes | Teacher intent, authentication, authorization, response presentation | Prompt construction, provider calls, direct grading persistence logic |
| Run coordinators in `src/lib/server/*-ai-grading-runs.ts` | Durable run/item state, leases, bounded ticks, retries, concurrency, resumability | Rubric or provider-specific output parsing |
| Pika adapters such as `ai-grading.ts`, `ai-test-grading.ts`, and `repo-review-ai.ts` | Roster-aware sanitization, Pika input conversion, pseudonym maps, telemetry, compatibility result shapes | Direct UI concerns or generic persistence |
| `src/lib/grading/*` core | Rubric/result contracts, profiles, prompts, structured-output execution, provider interfaces, provenance shapes, eval metrics | Pika database, server, route, UI, shared application, or domain-type dependencies |
| Provider adapters | Provider request/response protocol, timeout/network classification, bounded output retry, token usage | Pika IDs, database writes, teacher workflow |
| Server persistence helpers and PostgreSQL RPCs | Atomic grades, feedback, provenance, run finalization, revision checks, teacher-review transitions | Provider request construction |

`scripts/lib/architecture-boundaries.ts` enforces the grading-core isolation rule
for runtime and type-only imports. Moving a Pika dependency into the core is an
architecture change, not a convenience refactor.

## Grading Core

The core is organized around five contracts:

1. `contracts.ts` validates rubrics, normalized results, token usage, and
   assignment/test provenance.
2. `profiles/types.ts` defines a versioned profile with a rubric, prompt builder,
   output schema, parser, and normalization function.
3. `engine.ts` asks a provider for strict structured output, validates the
   profile output, checks every rubric criterion and score range, calculates
   weighted totals, and returns a canonical result.
4. `providers/types.ts` defines provider-neutral requests, responses, and error
   categories.
5. `evals.ts` validates teacher-review snapshots and calculates offline quality
   metrics without model or API calls.

The DeepSeek adapter uses the OpenAI-compatible chat-completions API at
`https://api.deepseek.com/chat/completions` with `response_format:
{"type":"json_object"}`. DeepSeek JSON output only guarantees syntactic validity,
so the adapter appends the profile's JSON Schema to the system prompt and the
engine still validates every field, criterion, and score range before a result is
accepted. The provider-neutral `reasoningEffort` levels map onto DeepSeek's
thinking tiers (`minimal`/`low` to `low`, `medium` to `high`, `high` to `max`).
The adapter retries once with a larger `max_tokens` budget only when the first
choice stops with `finish_reason: "length"`. Network, timeout, rate-limit,
server, configuration, and invalid-response failures remain distinct so Pika
coordinators can make bounded retry decisions.

DeepSeek exposes no per-request retention switch equivalent to OpenAI's
`store: false`. Grading retention is therefore an account-level setting, and that
gap is tracked in the egress audit rather than in code.

## Versioning Model

Every persisted provider-backed grade identifies the behavior that produced it.
These versions have different meanings and should not be collapsed:

| Field | Meaning | Increment when |
|---|---|---|
| Provider | Runtime implementation, currently `deepseek` | The provider implementation changes |
| Model | Provider model selected at runtime | The configured model changes |
| Policy version | Execution settings such as reasoning effort, timeout, and retry policy | Execution behavior changes materially |
| Prompt version | Exact prompt/guideline behavior | Prompt wording or prompt assembly changes grading behavior |
| Grading profile version | Input/output normalization and grading behavior as a unit | Profile semantics or normalized result mapping changes |
| Rubric version | Criteria, scales, or weights | Rubric meaning or scoring changes |
| Schema version | Stored provenance or review JSON contract | Persisted JSON shape changes |

Do not reuse a version identifier after changing its behavior. Tests should pin
the expected versions, prompts, schemas, score normalization, and provenance.

## Assignment Grading

The assignment path uses:

- `src/lib/server/assignment-ai-grading-runs.ts` for resumable grading runs;
- `src/lib/ai-grading.ts` for Pika conversion, sanitization, telemetry, and error
  translation;
- `src/lib/grading/profiles/pika-assignment.ts` for the versioned Completion,
  Thinking, and Workflow rubric and feedback contract;
- `src/lib/server/assignment-grades.ts` and assignment grading RPCs for atomic
  persistence.

The adapter extracts text and supported submission artifacts, verifies that the
submission has gradable content, applies roster-aware sanitization, and invokes
the core. Provider feedback is sanitized again before persistence. The result is
mapped to Pika's `score_completion`, `score_thinking`, `score_workflow`, and
feedback fields with assignment provenance.

Assignment auto-grading is processed in bounded chunks with limited concurrency,
leases, and at most three attempts. A tick can be resumed after request or
process failure without treating one long HTTP request as the job boundary.

## Test Grading

The test path uses:

- `src/lib/server/test-ai-grading-runs.ts` for durable run and item coordination;
- `src/lib/ai-test-grading.ts` for answer-key/reference handling, roster-aware
  sanitization, score buckets, batching, pseudonyms, telemetry, and provenance;
- `src/lib/grading/profiles/pika-test-open-response.ts` and
  `pika-test-prompt-guidelines.ts` for versioned manual/bulk prompt behavior;
- `src/lib/server/test-grades.ts` and test grading RPCs for atomic persistence.

Open-response grading prefers a teacher answer key. When needed, it can generate
and cache up to three sanitized reference answers. Batch requests replace local
response IDs with provider refs and map them back only inside Pika. Responses are
graded independently, constrained to the question's maximum score or configured
score buckets, and persisted with single/batch operation provenance.

The durable coordinator uses bounded chunks, per-question concurrency,
microbatches, leases, retry backoff, and at most three attempts. Manual AI
suggestion routes use the same preparation and profile contracts without taking
ownership of the durable bulk-run lifecycle.

Bulk Test AI grading starts through `start_test_ai_grading_run_atomic` from
migration 264. In one lifecycle-locked transaction it closes selected existing
unfinished attempts, materializes their saved answers, and creates the grading
run. Teacher closure preserves `is_submitted = false`; both student-submitted
and teacher-closed work are eligible. Students who never started are skipped.
Blank answers receive zero without a provider call, and existing grades follow
the requested `ungraded` or `all` scope. Active-run resume/conflict checks precede
closure, and failed admission rolls closure back. Deploy the migration before
the matching application; a missing start RPC fails closed.

Run progress counts question answers. Completion reports completed answers and
distinct students with at least one completed answer, separately from unanswered,
already-graded, failed-answer, and skipped-student counts. These student counts
are derived from persisted run items rather than the selected roster size.

Test Return requires closed access for every selected student, independently of
grading completeness (migration 265). It finalizes existing unfinished attempts
without marking them student-submitted; students who never started are skipped.
Returned work remains read-only, including student Start, Save and Submit requests.
Partial grade saves and grade clearing preserve Return. Explicit teacher reopen,
unsubmit and work deletion retain their existing lifecycle transitions.

Returned ungraded or partially graded Tests show `Pending grading`; missing scores
are not zeros or a final total. Legacy and contextual student result endpoints
derive the public summary from all current question scores. Incomplete public
results use a whole null summary, which older clients safely omit; the current
view derives its pending display directly from question results. Fully graded returned
work retains numeric totals, including deliberate zero scores. Aggregate student
Grades eligibility remains unchanged: incomplete Tests are not counted.

Test marking requests stay at DeepSeek's high reasoning tier on every provider
attempt. The first background attempt grades up to four responses together; if
that batch fails, the affected responses retry individually at high reasoning.
This preserves the faster path for successful batches without making one malformed
batch response fail all its answers. The policy version records the high-only
behavior separately from earlier grades that could use a low-effort rescue attempt.
Individual grades use a 12,000-token first budget and a 16,000-token fallback;
reference-answer generation retains its 6,000/8,000 budgets. An offline sequential
48-answer trial completed every grade in 18.0 grading-call minutes at high reasoning,
but the full background class flow still needs production measurement.

Migration 219 adds durable background wakeups for test runs. An item-insert
trigger starts the first protected worker call; a lease-release trigger starts
the next bounded tick; a one-minute Supabase Cron watchdog recovers missed
callbacks and due retries. The worker acknowledges quickly and runs the tick
after the response, within its 300-second route limit. Its existing lease and
item attempt limits remain the source of truth when callbacks overlap. This
uses Supabase Cron rather than a sub-daily Vercel Hobby cron. The grading page
can still poll and advance a run, but it no longer has to remain open for the
run to progress after background dispatch is activated.

Background dispatch activates only when Supabase Vault holds a HTTPS URL ending
in `/api/cron/test-ai-grading` under `pika_test_ai_grading_worker_url` and the
same bearer value as the deployed route's `CRON_SECRET` under
`pika_test_ai_grading_worker_secret`. Apply migration 219 before configuring
those secrets; deploy the matching worker before activation. With either Vault
value absent, the existing teacher-driven ticks remain available. Verify a
small test run continues after leaving the page, persists every suggestion,
and terminates or reports individual failures before relying on the background
path for a whole class. Migration application follows the one-time approval
rule in the schema rollout checklist.

## Repository-Review Grading

Repository review remains a Pika-owned workflow because Pika fetches repository
evidence, maps identities, computes contribution metrics, owns run state, and
persists results. `src/lib/repo-review-ai.ts` sanitizes evidence and uses
provider-safe change refs before invoking versioned profile helpers in
`src/lib/grading/profiles/pika-repo-review.ts`.

If DeepSeek is unavailable or unconfigured, repository-review feedback can use
the documented local heuristic result. That path records `pika-local`, its
heuristic model/profile versions, zero provider requests, and null token usage.
It is not reported as a DeepSeek result.

Repository-review results use the assignment-document persistence and teacher
review contract.

## Privacy And Provider Egress

The complete egress contract lives in [AI grading egress](./ai-grading-egress.md).
The non-negotiable rules are:

- never send raw Supabase rows or UI domain objects to a provider;
- load roster/profile names and replace known names before provider egress;
- fail closed if required classroom sanitization context cannot be loaded;
- redact direct identifiers such as emails, phone numbers, student numbers,
  UUIDs, addresses, and URLs unless an explicitly tested profile allows a
  sanitized artifact representation;
- use local-only provider refs instead of Pika IDs;
- validate outbound payloads by allow-list and sanitize provider output before
  saving it;
- keep provider retention disabled where supported.

Pseudonym-to-local-ID maps remain in Pika and are never persistence or provider
contracts.

## Persistence And Provenance

Provider-backed results and provenance commit together through service-role-only
RPCs. Provenance records provider, model, policy, prompt, profile, rubric,
request count, and token usage. Test provenance additionally records a random
grading request ID, single/batch operation, and batch size.

PostgreSQL constraints reject unknown keys, invalid values, oversized payloads,
and model/provenance mismatches. Triggers clear stale provenance when older or
manual writers replace AI-owned fields without replacement provenance.

Migrations 101 through 103 add the current assignment, test, and repository
review provenance contracts. Migration 104 adds teacher-review snapshots. See
the assignment and test rollout guides before changing or deploying these
contracts.

## Teacher Review And Evaluation

Migration 104 creates one bounded `grading-review-v1` snapshot on each relevant
assignment document or test response:

1. A provider-backed suggestion initializes a `pending` review.
2. Teacher edits update final criterion scores and feedback disposition without
   overwriting the original suggestion.
3. Returning work marks the review `reviewed`; clearing a test suggestion can
   mark it `dismissed`.
4. Changed student work clears stale review/provenance so it cannot be paired
   with a different submission.

The snapshot contains scores, feedback disposition, and versioned provenance,
but no identity, submission content, answer text, or feedback text. Offline
metrics calculate criterion and total-score error, acceptance/edit rates,
feedback disposition, and provider/model/profile counts.

Run the synthetic contract scenarios with:

```bash
pnpm eval:grading-reviews scripts/fixtures/grading-review-scenarios.json
```

This command makes no provider calls and does not measure real grading quality.
The next calibration phase requires an explicit local-admin export that joins
reviewed outcomes to the minimum sanitized grading inputs and writes a private,
versioned eval set. Only that opt-in set should be used for paid candidate
prompt/model replay.

## Pika And Gradex

Pika currently owns the complete production grading loop. The core is isolated
so it can later move behind a service boundary, but extraction is not required
for current grading to work.

A future Gradex service should accept a sanitized, versioned grading envelope
and return a versioned result. It must not require direct access to Pika's
production database, raw classroom records, roster identifiers, or editor
history. Pika would continue to own authentication, teacher intent,
sanitization, identity maps, persistence, and review workflows.

Do not route normal grading to Gradex until a separately reviewed integration
defines authentication, idempotency, failure/retry behavior, privacy tests,
version compatibility, observability, and rollback. The existing classroom
Gradex archive extract is deidentified analytics infrastructure, not that API.

## Extending Grading Safely

For a new rubric, prompt, assessment type, or provider:

1. Define or update a versioned core profile and strict structured-output schema.
2. Add profile tests for prompt construction, parsing, missing/duplicate
   criteria, score bounds, normalization, and version metadata.
3. Build or update a Pika adapter that accepts only the minimum domain input,
   sanitizes before crossing the core boundary, and maps provider refs locally.
4. Add provider support behind `StructuredOutputProvider`; do not branch on
   provider details inside profiles or Pika routes.
5. Persist result and provenance atomically, with database constraints matching
   the TypeScript schema.
6. Add route/coordinator tests for authorization, retries, partial failure,
   idempotency, stale work, and recovery.
7. Update teacher-review/eval handling when criterion semantics change.
8. Follow migration-first rollout guidance when application code requires new
   columns or RPCs.
9. Update this guide and the relevant version identifiers.

## Verification Map

| Surface | Primary verification |
|---|---|
| Core contracts and engine | `tests/lib/grading/engine.test.ts` and profile tests under `tests/lib/grading/` |
| Provider adapter | `tests/lib/grading/deepseek-chat.test.ts` and `tests/integration/outbound-redirects.test.ts` |
| Assignment adapter | `tests/unit/ai-grading.test.ts` |
| Test adapter | `tests/unit/ai-test-grading.test.ts` |
| Repository review adapter | `tests/unit/repo-review-ai.test.ts` |
| Architecture isolation | `tests/unit/architecture-boundaries.test.ts` and `pnpm check:architecture` |
| Assignment atomic persistence | `scripts/check-atomic-assignment-feedback-returns.sh` |
| Test atomic persistence | `scripts/check-atomic-test-grading.sh` |
| Teacher review metrics | `tests/lib/grading/teacher-correction-evals.test.ts` and `pnpm eval:grading-reviews ...` |
| Full integration gate | `pnpm test`, `pnpm exec tsc --noEmit`, `pnpm lint`, `pnpm build`, and exact-head CI |

## Assignment Grade Composition

Assignment grading splits Workflow between the grader and the application:

- The grader scores **Completion** (0–10), **Thinking** (0–10) and
  **Presentation** (0–4) using the deduction rules in the
  `pika-assignment` prompt. Screenshots and links are credited as completion
  evidence, because the grader is text-only and URLs are redacted before egress.
- `src/lib/assignment-workflow-process.ts` turns the document's save history
  into the rest of Workflow: 2 points for being on time, less a lateness
  deduction (up to 3 days −1, a week −2, two weeks −3, beyond −5); 2 points for
  working in more than one sitting, which only applies to assignments marked
  multi-session; and 2 points for authenticity. Missing history gives full
  marks, and unsubmitted work is never counted late.
- Feedback lists every requirement the student missed, even when it cost no
  points, and the application appends reminders when authenticity is below 70%
  or the work was never submitted.
- Work with fewer than ten words and no attachments scores 0/0/0 without a
  provider call.

These rules were calibrated against two courses of real submissions; the
teacher-approved rule set lives outside the repository with the private
calibration snapshots.

## Related Guides

- [AI grading egress](./ai-grading-egress.md)
- [Teacher grading evaluations](./teacher-grading-evals.md)
- [Atomic assignment grading rollout](./atomic-assignment-grading-rollout.md)
- [Atomic test grading rollout](./atomic-test-grading-rollout.md)
- [Schema rollout checklist](./schema-rollout-checklist.md)
- [Core architecture](../core/architecture.md)
- [Testing strategy](../core/tests.md)

### Paper Tests before submission

The optional [handwriting pilot](./ai-grading-egress.md#paper-tests-handwriting-pilot)
uses the Test manual grading profile in a teacher-only scan review. The lease
in migration 349 coordinates one question at a time without a browser attempt.
The source of truth after approval is the normal Test response and its paper
submission receipt. Rehearse with the opt-in local Playwright scenario in
`e2e/paper-handwriting.spec.ts` and the hash-pinned synthetic practice fixture
directory from the handwriting benchmark. A real copier check is still required
before enabling the reader for classroom use.

Migration 352 uses the immutable issued form for scan review, writing prompts,
rubrics, sample solutions, point limits and multiple-choice scoring. Only an
unchanged question identity, type and order can map to the live response rows.
Draft review uses the printed key even after an edit. Approval additionally
requires compatible grade and response fields and the same ordered options
(allowing a whole option to gain or lose inline code formatting). A changed
weight, key or rubric cannot silently enter the shared online grade model.

For full returned review the service rechecks the learner, attempt, Return and
review setting before reading the original question text and options from that
attempt's receipt. Marks-only and online reads do not request the printed text.
The receipt remains available after retiring a batch. Keep the original form
private and never send its rubric or the complete form to the learner.
