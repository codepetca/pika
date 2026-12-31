# Pika Development Workflow (Humans + AI)

This document describes the internal development workflow for the Pika project,
with a focus on agentic (Claude / Codex) development using git worktrees.

This is the canonical source for worktree usage and shared `.env.local` setup.
Other AI guidance docs should point here instead of restating the same setup steps.

This is **developer infrastructure**, not a product feature.

---

## Environments and release flow

Pika uses local development with local Supabase, local smoke/database checks, a reviewed PR to `main`, then promotion to `production`. The hosted staging database was removed; do not propose recreating it or require a staging/Preview deployment as a gate.

1. Develop in a feature worktree against the local Supabase stack.
2. Run risk-matched local tests, rollback-only database contracts, smoke tests, and required visual verification. CI uses ephemeral databases.
3. Complete the draft-first reviewed PR lifecycle below and merge to `main`.
4. Promote the reviewed `main` SHA to `production` through the protected promotion PR below; Vercel deploys `production`. Production migrations and canaries retain their exact-target authorization requirements.

`vercel.json` enables automatic Git deployment only for `production`; `main` and feature branches run checks without a hosted deployment. Preview is not a substitute staging environment. Production-only smoke commands reject Preview before accessing credentials or services.

WorkOS calls its provider test environment “Staging”; local authentication may use it without a hosted Pika database or deployment. Archive/attendance “staging” rows are temporary operation buffers, not environments. Historical records describe retired workflows and must not be used as current prerequisites.

## Why this exists

Pika is developed using:
- git worktrees
- multiple parallel feature branches
- AI agents (Claude, Codex)

Relying on shell cwd, terminal tabs, or human memory does not scale.
Codex can use its current checkout/worktree directly; no project-specific
environment variable is required for it to know where it is working.

This workflow exists to ensure:
- correctness
- parallelism
- reproducibility
- safety when using AI agents

This workflow is part of the project’s development infrastructure,
similar to build tooling or CI conventions.

---

## Core concepts

### Hub repo

The main repo checkout:

```
$HOME/Repos/pika
```

Used for:
- managing worktrees
- viewing shared files
- **NOT** for feature development

---

### Worktree locations

New named Pika feature worktrees live under:

```
$HOME/.codex/worktrees/pika/<worktree-name>
```

Codex Desktop may also create app-managed Pika worktrees under:

```
$HOME/.codex/worktrees/<id>/pika
```

Both are valid Codex-native worktrees. Agents should discover the current
checkout with `git rev-parse --show-toplevel` and then operate from that root.

Rules:
- One worktree per feature branch
- Agents operate on exactly one worktree
- Older worktrees may still exist under `$HOME/Repos/.worktrees/pika`; leave them in place, but create new named worktrees under `$HOME/.codex/worktrees/pika`.

Do not depend on project-specific worktree environment variables. If an
external script needs a path, pass it explicitly or run it from inside the
intended worktree.

---

### Environment files

> **Collaborators:** the shared canonical env file below is the maintainer's
> machine-specific convention. If you don't have `$HOME/Repos/.env/pika/`,
> just keep your own `.env.local` (copied from `.env.example` — see the
> README) in each checkout and skip the symlink steps.

On the maintainer's setup, all worktrees share a single canonical `.env.local` file:

```
$HOME/Repos/.env/pika/.env.local
```

Each worktree must symlink `.env.local` to that canonical path to avoid drift:

```bash
WORKTREE="$(git rev-parse --show-toplevel)"
ENV_CANONICAL="$HOME/Repos/.env/pika/.env.local"
[ -e "$WORKTREE/.env.local" ] || ln -s "$ENV_CANONICAL" "$WORKTREE/.env.local"
```

The hub checkout may also expose `.env.local`, but worktrees should point to the
canonical shared file directly. Do not copy the env file into a worktree.
Codex/Claude startup should repair a missing symlink before running the app or
`verify-env.sh`.

---

## The `pika` command

`pika` is the teacher CLI: it drives Pika's teacher API headlessly so
curriculum can be authored as versioned markdown instead of clicked through the
UI. See [`scripts/pika-cli-README.md`](../scripts/pika-cli-README.md) for
commands and setup.

```bash
pnpm pika help          # from any checkout of this repo
pika help               # if the global launcher is installed
```

A worktree-router script previously owned this name. It was retired once the
worktree rules below became the canonical workflow; create and open worktrees
with `git worktree` directly, as described above.

---

## Mandatory agent rules

Agents **must** follow these rules:

- Resolve the current repo root with `git rev-parse --show-toplevel`.
- Treat that resolved root as the only checkout for the task.
- Use absolute paths or paths relative to that root.
- Do not do feature or branch work in `$HOME/Repos/pika` (the hub).
- For non-trivial edits started from the hub, create a dedicated worktree first.

If unsure which worktree to use:
- Run `git worktree list` from the hub or ask the user which worktree to use.

---

## Agent ownership and context

- One active writer owns a branch and its PR. Before continuing existing work,
  inspect active tasks and worktrees and identify the owner; use an explicit
  handoff rather than launching a second writer. Record the task and branch in
  the task's progress or handoff note, not a new shared registry.
- Before committing or pushing, check for unexpected working-tree or remote-head
  changes. Stop mutations and reconcile ownership if another task has changed
  the branch. Do not repeatedly revert or reapply another active task's edits.
- Reviewers inspect a fixed commit in a separate detached worktree. They do not
  edit the implementation checkout, commit, push, or change PR state. A detached
  checkout prevents accidental shared edits; it does not revoke filesystem or
  GitHub permissions. The implementation owner remains the only writer.
- Give reviewers the requirements, repository, base/head commits, relevant
  invariants, and verification results. Prefer a clean context over a copy of
  the entire implementation conversation. Keep the independent review and
  remediation requirements below; role labels are not extra review rounds.
- Read required guidance once. The startup script renders the default documents;
  do not also read them manually. If they are already loaded and unchanged in
  the current conversation, use `session_start.sh --context-loaded` to retain
  fresh environment/git/current-state checks without repeating their text.
  Read changed guidance after a rebase or handoff, and load task-specific
  sections as needed. This does not waive any startup or safety requirement.
- Keep large command logs on disk. Report counts, timings, failures, and the log
  location instead of repeatedly pasting successful output. Keep routine session
  entries brief (outcome, evidence, next step); append and trim as required.

## Scope and evolution

This workflow is intentionally minimal (v1).

It may evolve as:
- friction appears
- parallel agent usage increases
- new projects adopt similar patterns

Any changes should prioritize:
- clarity
- correctness
- minimal surface area (few commands, explicit behavior)

---

## Automatic AI pull-request lifecycle

AI-authored work uses a draft-first, stable-SHA lifecycle. Agents execute this
automatically; it is not a checklist the maintainer must remember.

For every AI-authored development PR, agents also record lifecycle evidence with
`pnpm record:ai-pr-lifecycle`. The recorder writes append-only local metadata at
`~/.codex/metrics/pika-pr-lifecycle.jsonl` (never into the product, database,
or Git history). Record a tracking-start event once the PR number is known, then
record draft creation, independent review,
each remediation batch, ready-for-CI, CI result, and merge. Provide active time
and token components only when directly attributable; leave them unknown rather
than estimating from PR wall time. Record CI queue/run duration separately and
record correction/sync pushes without asserting they were avoidable. The tool
also accepts review metadata: a unique `--review-id` (reviewer/turn identifier),
`--head-sha`, `--model`, `--effort`, and `--coverage complete|partial`. Record one
`independent-review` event per actual turn or failed launch, including partial
coverage, rather than treating every stage receipt as a reviewer launch.
Optional `--review-seconds`, `--accepted-findings`, `--rejected-findings` and
`--cached-input-tokens` support efficiency checks. Use per-turn token deltas;
cached input is part of input tokens and reasoning is part of output tokens.
Omit unknown measurements. Summaries keep review elapsed time separate from CI
waiting; partial measurements do not establish total PR effort or cost. A prior
`merge-recording-correction` invalidates its referenced merge timestamp without
rewriting the append-only log. Never record prompts, source, secrets, personal
identifiers, or environment values.

For product changes, follow [product intent](product-intent.md) before editing.
The focused preview also reports likely task notes for changed paths. Check
shared entry points and any roles the hints missed. Include the intent links,
decision or unchanged rationale, and evidence in the draft. Give the independent
reviewer those links to compare against the complete diff. Resolve any conflict
with approved intent or explicitly identify an unresolved proposal before merge.

Before submitting a heavy job, fetch the intended base and preview the plan
with `pnpm check:focused -- --base origin/main --dry-run`. The preview and the
actual run check for unresolved index entries and merge conflicts between
committed revisions. A divergent base requires Git with `merge-tree --write-tree`
support. The check leaves the index, refs and working files alone. It warns
about overlapping uncommitted tracked edits and cannot predict later changes
on GitHub. Reconcile those edits before queueing, especially shared handoff logs.
When resolving a merge, stage the resolution before checking it.

Use the applicable cloud preflight below before taking a local queue slot.
The dry run prints the classification title and JSON before screen guidance
so the worker can verify the plan. Keep the complete plan, including role
guidance and every command, when comparing revisions. Run eligible checks
once, with the unchanged coverage rules below. Keep local-only checks in the
normal queue. While they wait, prepare the draft and review brief locally.
Once the checked draft exists, independent review can overlap remaining
independent diagnostics on that fixed revision. Reconcile both before ready.
Never hold the local build queue while waiting for a remote result.

1. Run risk-matched checks before publishing changes. The default is local.
   ```bash
   pnpm check:focused -- --base origin/main
   ```
   The command uses the same fail-closed change classifier as CI. Agents still run
   any feature-specific database harness, browser scenario, or visual verification
   required by the routed repository guidance.
   The focused runner executes the union of the canonical `check:workflow`
   tests, changed tests, and tests related to changed source in one Vitest run.
   SQL migration changes also select the existing closed migration-profile suite:
   its filesystem inventory cannot be discovered through static imports alone.
   Local and CI path discovery keep both sides of renames so moving SQL out of the
   inventory cannot disguise its removal as a documentation-only change.
   Success output contains summaries and timings; full logs are retained in the
   printed temporary directory, and failures print their complete check log.
   `--dry-run` prints classification and commands without executing checks.
   `check:workflow` remains the canonical explicit test-path list in
   `package.json`; unsupported changes to that command fail closed.
   During iteration, run the affected tests. Reuse a successful local check only
   when its source tree, dependencies, configuration, environment, and relevant
   base are unchanged, and record the checked commit/tree and command. Do not
   rerun solely for a newer timestamp. Verified cloud evidence can satisfy only
   the focused command [before the first push](#cloud-verification-before-the-first-push),
   [between pushes](#cloud-verification-between-pushes)
   or [on a published feature commit](#cloud-verification-of-a-published-feature-commit).
   Every new commit still needs its own CI gate.
   Start local tracking with `pnpm record:ai-pr-lifecycle event --pr <PR>
   --event started` as soon as the PR number is known. This timestamp is only
   the start of tracking, not a proxy for active development time. After implementation,
   record `implementation` with attributable active/tokens when available.
2. Commit and push the implementation, then create the PR as a draft with
    `gh pr create --draft`. If an existing PR is ready while implementation or
    review remains, return it to draft with `gh pr ready --undo` before pushing.
   Record `draft-created` once the draft exists.
3. Run the smallest risk-appropriate independent review wave against the complete
   diff. Wait for the wave, validate its findings, and batch accepted fixes into
   one remediation pass. Do not push one commit per finding.
   Record `independent-review`, then one `remediation` event per batched pass
   (with attributable active/tokens and correction/sync-push count if available).
4. Run affected local checks, push the batch while the PR remains draft, and use
   targeted re-review rather than repeating the broad review. Complete the final
   cumulative review before requesting CI.
5. When the reviewed head commit is stable and no blocker remains, record that SHA
   in the PR and run `gh pr ready`. The `ready_for_review` event starts the
   risk-matched CI lanes exactly once for that candidate.
   A push to a ready PR is rejected by the lightweight `PR Gate` without
   launching heavy lanes; return the PR to draft before changing it, then mark
   the new reviewed SHA ready again.
   Do not start `workflow_dispatch` while an eligible, non-skipped pull-request
   CI run for the exact reviewed SHA is queued, in progress, or completed. A
   completed draft-skipped run does not count. If the ready event appears not to
   have started CI, inspect the exact-head runs and allow GitHub event processing
   to settle before rechecking. Rerun a failed eligible pull-request run through
   GitHub instead of dispatching a parallel full suite. Use the manual dispatch
   escape hatch only when no eligible, non-skipped exact-head pull-request run
   exists or for a deliberate diagnostic rerun; never launch it concurrently
   with the ready-event run.
   Use one watcher per candidate with bounded waits/backoff, and summarize only
   changed status. Do not start multiple watchers or repeatedly dump full job
   logs while the same run is pending.
   Record `ready-for-ci`; once the exact-head run resolves, record `ci-passed` or
   `ci-failed` with observed queue/run seconds and quality. After a successful
   merge, record `merged` and use `pnpm record:ai-pr-lifecycle summary --pr
   <PR>` in the concise handoff.
6. Merge only when `PR Gate` passes on that same reviewed SHA and the normal review
   authority gate is satisfied. If CI exposes a defect, return the PR to draft
   before changing it, batch the correction, target the re-review, and mark it
   ready again only after the new SHA is stable.

### Cloud verification before the first push

For a new feature branch targeting `main` in public `codepetca/pika`, use only a
check-only route explicitly authorized and enabled for unpublished patches.
Verify that the same route has completed a successful round trip with an
unpublished patch and runs in an isolated, disposable environment without
access to private state, user or repository credentials, or publication
privileges. Use only synthetic test data and no live services.
Never push to enable a check. Run locally unless all these conditions hold.

1. Pin the live `origin/main` commit, confirm it is an ancestor of the branch
   and verify the remote feature ref is absent. Build an immutable candidate
   Git tree outside the working checkout without changing its files, index or
   refs. Include unpublished commits, staged and unstaged changes and all
   relevant new files. Resolve any ambiguity about the intended commit locally.
2. Review the entire patch from the pinned base. Allow only trusted regular
   text changes on an explicit path allowlist, safe for public release. Reject
   the entire transfer for credentials, private data, local configuration,
   changes to the toolchain or verification controls, or unknown inputs.
   Send only the reviewed patch. Never upload a checkout or local history.
3. In a clean public clone, verify the patch SHA-256, apply it to the pinned
   base and match the candidate tree ID. Require identical lockfile SHA-256,
   frozen dependencies and the repository's pinned Node and pnpm versions.
   Match the local classification and SHA-256 of the full output of this
   command on both snapshots.
   ```sh
   node scripts/run-focused-checks.mjs --base origin/main --max-workers 2 --dry-run
   ```
4. Inspect original output from `pnpm check:focused -- --base origin/main --max-workers 2`.
   Require exit code zero and a pass for every selected stage. Compare the
   resolved Vitest project, file and test identities and counts with the local
   selection. Matching inputs or counts alone cannot establish coverage,
   especially for `vitest related`. Require no skips or omissions on any
   platform. Run locally if equivalence is uncertain.
   Reject worker edits. Record the run ID, base, tree, patch and plan digests,
   command and results. Keep all attempts, including failures.
5. Before accepting evidence and again before pushing, recheck the live refs,
   local snapshot and check plan. Verify the final commit's tree is exactly the
   checked tree. Any drift or uncertainty requires fresh verification.
   Before the first push, review the full outgoing history locally for private
   or unintended content, including commit messages and additions later
   reverted. Block publication on any finding. Never send history to the worker.

For an expensive retry, first confirm the previous run has stopped, reconcile
its evidence and diagnose the failure. Retry in the cloud only for a confirmed
infrastructure failure on the same eligible snapshot. Run the complete command
from a clean clone with unchanged limits. Never overlap attempts, filter tests
or discard a test failure. Investigate test failures locally.

All routed local checks, independent review, the draft-first lifecycle and
`PR Gate` on the final reviewed SHA still apply.

### Cloud verification between pushes

For an existing same-repository `codex/…` feature targeting `main` with local
changes, only an explicitly enabled check-only route proven on a partially
published branch can satisfy the focused command. Never push for eligibility.
Apply all [first-push safeguards](#cloud-verification-before-the-first-push)
including isolation, patch review, synthetic inputs, coverage, retries and
outgoing history review, with these changes to the base and ref checks.

1. Pin both live commits. Require current `origin/main` and the published
   feature tip to be ancestors of local HEAD (equality allowed). Use the
   published tip as the patch base. Reject missing, stale, divergent or
   ambiguous refs. Review the complete candidate against main as well as
   every byte of the outgoing patch. Reject changes to verification controls.
2. Install frozen dependencies on clean pinned main in the disposable clone.
   Verify the public feature tip and reconstruct the candidate from that tip
   and the reviewed text patch. Require the exact local candidate tree before
   running checks. Keep HEAD at pinned main and stage the complete tree so
   the comparison includes previously published work. Match the full local
   plan, resolved test selection, counts and results against main.
3. Recheck both live refs, the owning checkout and the exact candidate at
   dispatch and acceptance. Before pushing, verify the clean final commit,
   its ancestry, tree and plan against the same pinned inputs. Reject drift
   even if only the public feature ref moved. Record both SHAs with the run.

Use local checks if any condition fails or equivalence is uncertain. Keep
all other local gates, independent review and final CI unchanged.

### Cloud verification of a published feature commit

Never push to enable a cloud check. For an already published feature branch
targeting `main`, the owning agent may count a remote run of
`pnpm check:focused -- --base origin/main --max-workers 2` only after these checks.

1. Use an enabled, verified check-only route for the public `codepetca/pika`
   repository. Run trusted checks on synthetic inputs in a clean clone with
   frozen dependencies. Keep local files, credentials and private data off the worker.
2. Require a clean local worktree at the same repository's feature tip.
   Match the feature and `origin/main` SHAs, merge base, Git tree, SHA-256 of
   `pnpm-lock.yaml`, Node version in `.nvmrc` and pnpm version in `package.json`.
   Recheck both live refs before accepting.
3. Require the same classification and SHA-256 of the complete dry-run output
   from both checkouts. Run this command directly to exclude package-manager banners.
   ```sh
   node scripts/run-focused-checks.mjs --base origin/main --max-workers 2 --dry-run
   ```
4. Inspect the original output from the actual run. Require exit code zero
   and a pass for every selected stage. Verify that the worker ran the same
   files and tests the local focused command would run, with matching counts
   and no skipped or omitted tests. Reject patches, altered checks or stale
   inputs. Record the run ID, revisions, command, plan digest and results.

If the worker platform would skip or omit a local test, coverage is uncertain,
or evidence is missing or invalid, reconcile any outstanding run and run the
focused command locally. Investigate failures before proceeding.
Complete all routed local work, including any required database harness,
browser scenarios and visual checks. Independent review and `PR Gate` on the
final reviewed SHA still apply.

### CI classification

- Documentation and AI-guidance-only diffs run fast workflow contracts in the
  transition-safe `Test & Build` job.
- Application diffs run Test & Build; rendered UI paths add the browser
  matrix, while database/server-contract paths add ephemeral database contracts.
  The appearance-only path below keeps the workflow contracts in Test & Build
  and runs focused lint, type, unit, and browser checks for the selected surfaces.
- CI configuration, dependency/runtime configuration, manual dispatches, empty
  change evidence, and unknown paths fail closed to the full suite.
- Same-repository production promotion PRs validate with Test & Build when the
  head matches current `main` or CI proves a clean branch sync with production.
  For a sync, CI verifies both parent pairs and rebuilds the merge tree. The
  tested tree must match current `main` except for the regular Markdown files
  `.ai/SESSION-LOG.md` and `.ai/JOURNAL-ARCHIVE.md`. Both paths use protected
  `main` as the release source. Unproven promotions run full CI.
- `workflow_dispatch` remains the full-suite escape hatch.

For same-repository ready PRs to `main`, appearance-only eligibility is limited
to six-digit hex values for the Calendar announcement palette and the plain helper
paragraph on `/join`. Keep the PR diff limited to those edits to qualify. The
classifier loads from the current protected base, checks both the complete PR
diff and the tested GitHub merge, and uses the ordinary risk-matched path
whenever the evidence is missing or mixed. The checks run against the actual
merge candidate. `PR Gate` remains the required check.

The repository Actions variable `PIKA_APPEARANCE_CI` controls rollout:

| Value | Effect |
| --- | --- |
| Unset or `off` | Use the ordinary CI path. |
| `shadow` | Run eligible appearance checks alongside ordinary CI for timing and comparison. |
| A reviewed PR head SHA | Require the appearance path only for that eligible head. |
| `enabled` | Require the appearance path for every eligible PR to `main`. |

Start by comparing a real eligible PR and a mixed PR in shadow mode. Use an
exact-head canary to verify a passing edit and a failing appearance check
through `PR Gate`. Enable the shared path after that evidence passes, or set
the variable to `off` to roll it back. For open PRs with an earlier appearance-only
pass, request a fresh gate before merging if rollback is necessary. Manual full
runs and production promotions use their existing selectors.

### Light browser matrix

On GitHub-hosted Ubuntu 24.04 runners, same-repository ready PRs to `main`
can run the existing light-mode Playwright inventory on two runners. One runs partitions 1, 3, and 5, and the other runs partitions 2,
4, 6, and 7. Each uses an isolated browser stack and validates the full
inventory before running its assigned partitions. `PR Gate` takes the
aggregate result of the browser matrix and checks distinct completion receipts for
its required jobs. Receipts identify the tested merge, the workflow run, and
the selected mode. A missing receipt blocks the gate.

Each classification uses an independent repository Actions variable. An
existing UI rollout cannot activate either of the other two.

| Classification | Variable |
| --- | --- |
| `application-browser` | `PIKA_LIGHT_BROWSER_CI` |
| `application-database-browser` | `PIKA_MIXED_LIGHT_BROWSER_CI` |
| `full` | `PIKA_FULL_LIGHT_BROWSER_CI` |

Each variable accepts these values.

| Value | Effect |
| --- | --- |
| Unset or `off` | Use the serial light browser job. |
| `shadow:<reviewed-head-sha>` | Run both shards alongside required serial coverage for that head. Mixed and full gates require all three receipts. UI-only shards stay advisory. |
| A reviewed PR head SHA | On that head, require both shards for the light browser result. |
| `enabled` | Require both shards on every eligible PR. |

Start each new class with a shadow run on a reviewed head. Compare the three
`BROWSER_LIGHT_INVENTORY` records on the same tested merge. Require identical
inventory digests, the exact disjoint seven-partition union, matching case
counts and skips, successful cleanup, and no lost assertions. Check actual
retries, elapsed time through the last required job and total runner minutes.
The mixed and full comparisons double as canaries because their gates also
require both shard receipts. Verify the comparison before enabling that class.

Routing never removes build, dark-mode, database or owner checks. Database-only
changes keep their existing selection. Manual full runs, fork PRs and self-hosted
jobs keep serial light coverage when selected. Local CI runs all seven partitions
serially. To roll back, set the affected variable to `off` and request a fresh
gate for open PRs whose earlier result needs to be replaced.

Before starting workers, each light partition requests the synthetic HTML for
any account-menu hydration, student Grades continuity or teacher settings
clipboard cases it contains. Compiling these pages on the loopback dev server
ahead of time keeps concurrent login, navigation and API requests from waiting
on the compiler. Browser storage, clicks, assertions and retry limits stay
independent of these requests.

### Dark browser matrix

For the same eligible hosted PRs, `PIKA_DARK_BROWSER_CI` independently controls
the dark Experience job across all three browser classifications. Unset or
`off` keeps all four partitions serial. Use `shadow:<reviewed-head-sha>` for
the required serial job and both required shards on that commit. A reviewed
head SHA selects both shards just for that PR head. Set `enabled` only after
the same inventory, executed results, skip, cleanup and timing comparison
described above. Roll back with `off` and request a fresh gate where needed.

One runner executes partitions 1 and 2, the other 3 and 4. Each verifies the
entire inventory before execution. The gate requires separate dark receipts
for each selected job after tests and both cleanup steps. Dark Pattern Lab
stays independently required. Local, manual, fork and self-hosted runs keep
the serial wrapper. Each dark partition warms only its selected Calendar,
Daily, Grades or settings pages and uses a loopback OPTIONS request to compile the
class-days route for the student matrix. The authenticated schedule request
and all browser assertions still run.

CI sets `SUPABASE_INTERNAL_IMAGE_REGISTRY=ghcr.io` before `setup-cli`.
The seven Supabase jobs authenticate image downloads using their ephemeral
workflow token with job-scoped `packages: read`; CLI/image versions, commands,
lanes and gates remain pinned. The unchanged registry helper creates a private,
owned temporary Docker config, exports cleanup ownership before login, passes the
token only on stdin and removes the directory in an `always()` step after guarded
stack cleanup. It never modifies operator credentials. The local runner validates
these exact GitHub-only steps, skips credential handling and rejects registry
overrides. Historical public ECR and no-registry plans remain readable. Native
guards accept only the owned, bounded GHCR-only auth shape; arbitrary Docker/proxy
and context overrides remain forbidden, with actual daemon identity/resource checks.

Registry evidence on 2026-10-27: earlier GHCR requests were rate-limited, and main's
public ECR repair passed CI. Later, five lanes of #1699 hit ECR `Data limit exceeded`
in attempts 1 and 3; the one-lane serialized attempt 2 failed identically. Other runs recovered selectively;
that does not establish universal recovery. A later bounded normal GHCR pull of the
pinned Postgres `17.6.1.132` succeeded locally; cached layers may have been reused.
Fresh final-head CI must verify the restored authenticated workflow. This uses the
CLI's [existing registry/auth support](https://github.com/supabase/cli/blob/v2.103.0/apps/cli-go/internal/utils/docker.go#L150-L181)
and [GitHub's workflow-token authentication](https://docs.github.com/en/packages/working-with-a-github-packages-registry/working-with-the-container-registry#authenticating-in-a-github-actions-workflow).
Supabase's [mirror workflow](https://github.com/supabase/postgres/blob/develop/.github/workflows/mirror.yml)
publishes GHCR and ECR from Docker Hub; no registry fallback or timeout increase is added.

Heavy jobs support an opt-in isolated Linux runner for public or private Pika,
while classification stays hosted and `PR Gate` follows the selected runner with a hosted classification-failure fallback. Setup, isolation, local full-CI commands and the hosted
fallback are defined in [self-hosted CI](./guidance/self-hosted-ci.md). A manual
dispatch is diagnostic evidence, not a substitute for PR-required ruleset checks;
use the documented draft-to-ready fallback for an unavailable runner.

`Test & Build` remains compatible with the existing branch rules during rollout.
After an owner verifies `PR Gate`, repository rules should require `PR Gate` on
both `main` and `production`. Never weaken or bypass a required check during the
transition.

---

## Landing changes to `main` (No merge commits)

`main` is configured to reject merge commits. Use linear history only.

Land changes through a PR after the automatic draft-first lifecycle above:

1. Confirm the final reviewed SHA is stable and `PR Gate` passes on that SHA.
2. Confirm the normal merge authority gate is satisfied.
3. Use **Squash and merge**, or from the feature worktree:
   ```bash
   gh pr merge <PR> --squash
   ```

Do not create local landing commits or push directly to `main`. The hub is for
worktree administration; keep implementation and PR operations in the owning
feature worktree. Production promotion has its separate protected PR procedure.

## Post-merge cleanup

After a feature PR is merged to `main`, clean up from the hub checkout:

```bash
HUB="$HOME/Repos/pika"
BRANCH="<branch-name>"
git -C "$HUB" fetch origin
git -C "$HUB" merge --ff-only origin/main
WT_PATH="$(git -C "$HUB" worktree list --porcelain \
  | awk -v branch="$BRANCH" '
      /^worktree / { path=substr($0, 10) }
      /^branch refs\/heads\// {
        ref=substr($0, 19)
        if (ref == branch) { print path; exit }
      }')"
if [ -n "$WT_PATH" ]; then
  git -C "$HUB" worktree remove "$WT_PATH"
fi
git -C "$HUB" branch -D "$BRANCH"
```

This keeps the hub checkout fast-forwarded to the merged `main` before removing
the finished worktree and branch. Resolving the path from Git metadata lets
cleanup handle both new Codex worktrees and older legacy worktrees.

### Periodic hygiene check

Merged PR branches are deleted automatically on GitHub, but local branches,
worktrees, and idle PRs still accumulate. Run the read-only report at any time:

```bash
bash scripts/repo-tidy.sh
```

It lists remote branches whose PR is merged/closed, local branches with deleted
upstreams, clean vs dirty worktrees, and open PRs idle for more than 30 days
(override with `IDLE_DAYS`). It deletes nothing — it prints the command for each
finding. `/repo-tidy` runs the report and walks through the cleanup with you.

---

## Merging `main` into `production` (PR-required)

`production` is branch-protected and rejects direct pushes. Always merge through a PR.
Prefer the helper script in `.codex/skills/pika-main-to-production-merge`; the
manual flow below documents the same behavior.

Agents do not start a production promotion after every main merge. When a
promotion is explicitly authorized, the helper creates one draft batch PR or
updates the existing open promotion PR. Complete cumulative review once, mark
the stable SHA ready, and merge only after `PR Gate` passes.

Before opening the draft, check the full production-to-main diff and the
other PRs in the same authorized task. Group related routine changes into one
promotion when they share a rollback plan. If another such PR is already in
review or CI, finish that work first when it fits within four hours of the
first eligible merge. This is a ceiling, with no wait for hypothetical work.
Keep each main PR's independent review and checks. List the included PRs and
the combined verification plan in the promotion.

Respect immediate release requests and separate rollout instructions. Never
delay urgent fixes, security work or rollbacks to fill a batch. Keep migrations
and changes requiring distinct rollout or rollback steps out of routine batches.
Recheck the complete diff before review and merge. If it contains unrelated or
unauthorized work, stop the promotion. A time window grants no release authority.

### 1) Prepare an ephemeral detached promotion worktree

```bash
HUB="$HOME/Repos/pika"
WT_ROOT="$HOME/.codex/worktrees/pika"
git -C "$HUB" fetch origin
git -C "$HUB" worktree prune
mkdir -p "$WT_ROOT"
PROMO_TMP="$(mktemp -d "$WT_ROOT/.production-promotion.XXXXXX")"
PROMO_WT="$PROMO_TMP/worktree"
git -C "$HUB" worktree add --detach "$PROMO_WT" origin/main
```

### 2) Verify the promotion head is exactly current main

```bash
test "$(git -C "$PROMO_WT" rev-parse HEAD)" = "$(git -C "$HUB" rev-parse origin/main)"
```

GitHub combines this exact main SHA with production when the PR merges. If the
production rules require the head to include the base, update the promotion
branch while the PR is draft. Review the synchronized head before marking it
ready. CI checks the sync against the current main commit, the event's production
base, and GitHub's merge checkout. Merge through the required gate after CI
completes.

### 3) Open PR to production

```bash
MERGE_BRANCH="codex/merge-main-into-production-$(date +%Y%m%d)"
git -C "$PROMO_WT" push origin HEAD:"refs/heads/$MERGE_BRANCH"

gh pr create --draft \
  --repo codepetca/pika \
  --base production \
  --head "$MERGE_BRANCH" \
  --title 'Merge main into production (YYYY-MM-DD)' \
  --body 'Merge latest main into production.'
```

### 4) Merge PR and remove the ephemeral worktree

```bash
gh pr merge <pr-number> --repo codepetca/pika --merge
git -C "$HUB" worktree remove "$PROMO_WT"
rmdir "$PROMO_TMP"
```

### Known pitfalls (and fixes)

- A failed merge leaves the ephemeral worktree dirty:
  - Preserve and report its exact path for conflict resolution; do not reset a
    persistent local `production` branch.
- Push rejected with `GH013`:
  - Expected; open/merge PR instead of direct push.
- `gh pr create` body errors due to backticks:
  - Use single-quoted body text (or escape backticks).

## Manual hosted migration rollout

The owner can preview and apply reviewed, merged SQL from a browser using the manually dispatched
[hosted migration workflow](./guidance/hosted-migrations.md). It reuses successful replay/test CI
evidence and requires exact one-time source, target and complete-set approval. It does not run on
push, promote the app, or replace the schema rollout authorization contract.
