# Repository Agent Guidelines (Pika)

## Start Here (MANDATORY)
- Read `.ai/START-HERE.md` at the start of every session.
- Read `.ai/CURRENT.md` as the default continuity file.
- **`docs/ai-instructions.md` is the authoritative source** for AI routing, task-based doc loading, and top-level coding invariants.
- **`docs/dev-workflow.md` is the authoritative source** for worktree usage and shared `.env.local` setup.
- Follow the startup contract in `.ai/START-HERE.md` before modifying code.

## Environment flow

Local app + local Supabase → local smoke/database checks → reviewed `main` PR → `production`. No hosted staging database or staging/Preview prerequisite. See `docs/dev-workflow.md`.

## Product intent

For every product or interaction change, start with [product intent](docs/product-intent.md).
Follow the role, design rules, feature and task before editing. Reconcile the
approved intent and verification in the same PR. Reviewers check the same chain.
Carry proposals separately until approved. Use the existing workflow for purely
mechanical edits.

## UI/UX Changes: MUST Verify Visually (MANDATORY)

For every page, tab or modal change, follow the [screen intent workflow](docs/guidance/ui/screen-intent.md).
Read or create the relevant note before editing, check the task in the local app,
and update the note when the agreed intent changes. Report the link and outcome.

Before any user-visible UI/UX implementation, use `.codex/skills/pika-ui-change` to name the
approved reference surface and record explicit `reuse`, `extend`, or `create` decisions. Use the
development-only `/pattern-lab` as executable reference evidence; it does not override the
authority order in `DESIGN.md`.

After any UI/UX change, you must:
1. Take screenshots and visually verify the result
2. Check both teacher and student views when both roles are affected
3. Iterate until the styling and layout are acceptable

Use `docs/guides/ai-ui-testing.md` and `.codex/prompts/ui-verify.md` for the actual procedure.

## Git Worktrees (Required Workflow)

- Never switch branches inside an existing feature checkout.
- Use one worktree per branch.
- Use `docs/dev-workflow.md` for worktree creation, cleanup, and optional `pika` command helpers.
- Avoid the legacy `scripts/wt-add.sh` helper.

## AI Pull Requests (Automatic Workflow)

- AI agents must follow the draft-first stable-SHA lifecycle in `docs/dev-workflow.md` automatically.
- Run `pnpm check:focused -- --base origin/main` locally by default. Verified cloud evidence can satisfy only this command [before the first push](docs/dev-workflow.md#cloud-verification-before-the-first-push), [between pushes](docs/dev-workflow.md#cloud-verification-between-pushes) or [on a published feature commit](docs/dev-workflow.md#cloud-verification-of-a-published-feature-commit). Keep every routed local check.
- Publish a draft PR, complete risk-matched independent review, batch remediation, and mark ready only after the reviewed SHA is stable.
- If ready-PR CI fails, return the PR to draft before pushing corrections; do not repeatedly launch heavy CI during review.
- Merge only when `PR Gate` passes on the final reviewed SHA and the normal authority gate is satisfied.

## Environment Files (.env.local)

- Shared `.env.local` setup is defined in `docs/dev-workflow.md`.
- Maintainer default: each worktree symlinks `.env.local` to `$HOME/Repos/.env/pika/.env.local`.
- Collaborators may keep a checkout-local `.env.local` copied from `.env.example`.
- Only use branch-specific env files when intentionally isolating backend state or secrets.

## Project Overview
- Next.js 14+ (App Router) + TypeScript
- Supabase (PostgreSQL) for data/storage
- Auth: email verification codes (signup/reset) + password login + `iron-session` cookies
- Styling: Tailwind CSS (no component libraries)
- Testing: Vitest + React Testing Library

## Core Commands
- Verify: `bash scripts/verify-env.sh` (optional: `--tests` or `--full`)
- Tests: `pnpm test` (watch: `pnpm test:watch`)
- Lint: `pnpm lint`
- Build: `pnpm build`

## AI Continuity Rules
- `.ai/CURRENT.md` is the default always-read AI context file.
- `.ai/SESSION-LOG.md` is the rolling recent log. Log meaningful work each session, then run `node scripts/trim-session-log.mjs`.
- `.ai/JOURNAL-ARCHIVE.md` is historical only; do not read it during normal startup.
- `.ai/features.json` is append-only. Track **big epics only** and update status with `node scripts/features.mjs`.

## Non-Negotiable Constraints
- Keep business logic out of UI components; prefer `src/lib/*` and server-side code for logic.
- All deadline calculations use `America/Toronto` timezone.
- Do not introduce new dependencies unless explicitly approved.
- Do not commit secrets (`.env.local`, Supabase keys, session secrets).
- Standing approval covers migration replays on verified, owned disposable local databases. Other
  targets require one-time permission. Follow `docs/guidance/schema-rollout-checklist.md`.
- For production migration operations, use `.codex/skills/pika-prod-migrations/SKILL.md`;
  the manual GitHub workflow is the default path. Local migrations and application promotion
  retain their separate procedures and authorization.

## When Docs Conflict
1. `.ai/features.json` (status authority)
2. `.ai/CURRENT.md` (current-state summary)
3. `docs/core/architecture.md` (architecture invariants)
4. `docs/core/tests.md` (testing requirements)
5. `DESIGN.md` (canonical UI/UX principles, authority, and governance)
6. `docs/core/project-context.md` (setup and commands)
7. `.ai/SESSION-LOG.md` + `docs/core/decision-log.md` (recent handoff/history/rationale)
8. `.ai/JOURNAL-ARCHIVE.md` (historical investigation only)
