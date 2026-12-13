# Testing Strategy — TDD-First Approach

This file describes how we approach testing for **Pika** and which areas to cover. It is meant to **guide** test creation, not to be a perfect mirror of the code.

**Goals**:
- Focus testing where it matters most (business logic & data layer)
- Support a Test-Driven Development (TDD) workflow
- Avoid doc-code drift as the app evolves

---

## 1. Principles to Avoid Doc–Code Drift

**Test code is truth.** This doc describes *what to test*, not exact test cases.

Update this file when:
- Behavior or modules change meaningfully
- New core functionality is added
- Testing strategy shifts

Do NOT update for:
- Implementation details
- Minor refactors
- Individual test cases

---

## 2. Overall Testing Strategy

We use a **TDD-first approach** for core logic and a pragmatic approach for UI.

### Priority Order

1. **Core Utilities** (attendance, timezone, auth logic)
2. **Data Layer** (API routes, database interactions)
3. **Integration & Smoke tests** (critical user flows)
4. **Optional: Component tests** (UI snapshots, interaction tests)

### Why This Order?

- Core utilities are **pure functions** — easy to test, high value
- Data layer ensures **correctness** of business rules
- Integration tests catch **workflow issues**
- UI tests are **brittle** and should be minimal

---

## 3. Core Utilities Test Plan

**Location**: `tests/lib/` (mirrors `src/lib/`)

### 3.1 Attendance Logic (`src/lib/attendance.ts`)

Test the `computeAttendanceStatusForStudent()` function (present/absent only):

- **No entries** → all class days marked `absent`
- **On-time entries** → marked `present`
- **Mixed scenarios** → correct status per day
- **is_class_day=false** → skipped (remains absent)
- **Edge cases**: empty class days, empty entries

**TDD Flow**: Write these tests BEFORE implementing the function.

### 3.2 Timezone Handling (`src/lib/timezone.ts`)

Test the `isOnTime()` function:

- Entry **just before midnight** Toronto time → `true`
- Entry **just after midnight** Toronto time → `false`
- **DST transitions** handled correctly
- **UTC conversions** accurate

**TDD Flow**: Write tests first, then implement timezone logic.

### 3.3 Authentication (`src/lib/auth.ts`, `src/lib/crypto.ts`)

Test password-based flows:

- `generateVerificationCode()` length/charset
- `hashPassword`/`verifyPassword` bcrypt behavior
- `isTeacherEmail` domains and `DEV_TEACHER_EMAILS`
- Session cookie options (secure/sameSite/httpOnly)
- `validatePassword` rules

**TDD Flow**: Write tests for each function before implementation.

---

## 4. Data Layer Test Plan

**Location**: `tests/api/` (mirrors `src/app/api/`)

### 4.1 Authentication Routes (primary)
- `/api/auth/signup` → stores verification code, respects per-hour limit
- `/api/auth/verify-signup` → attempts/expiry checks, role selection
- `/api/auth/create-password` → hashes password, creates session
- `/api/auth/login` → validates credentials, returns session cookie
- `/api/auth/forgot-password` → reset code issuance
- `/api/auth/reset-password/verify` + `/confirm` → code checks + password update
- Session cookie behavior (httpOnly, secure in prod, SameSite=Lax)

### 4.2 Student Routes
- `/api/student/classrooms` + `/join` + `/[id]` → enrollment checks, duplicate joins
- `/api/student/entries` → upsert per classroom/date, `on_time` in America/Toronto
- `/api/student/assignments` → status computation per assignment/doc

### 4.3 Teacher Routes
- `/api/teacher/classrooms` + `/[id]` + `/[id]/roster` → ownership + roster upload behavior
- `/api/teacher/class-days` → classroom scoping, holiday/weekend rules
- `/api/teacher/attendance` → aggregation matches `computeAttendanceRecords`
- `/api/teacher/export-csv` → correct headers/rows for selected classroom
- `/api/teacher/assignments` + `/[id]` → classroom scoping, stats (submitted/late)
- `/api/teacher/entry/[id]` → role-based access

### 4.4 Assignment Docs
- `/api/assignment-docs/[id]` → fetch/update only for owner student or classroom teacher
- `/submit` and `/unsubmit` → submitted_at handling, status transitions, late/on-time logic

### 4.5 Classroom Archives

- Format tests prove canonical row ordering, deterministic tar+gzip output, strict manifests, and
  checksum/read-back failure behavior.
- Privacy tests reject actor credential fields and storage references outside the managed source
  origin and allowlisted discovery paths.
- API tests cover teacher auth boundaries, UUID idempotency keys, retention validation, and
  migration/version fail-closed behavior.
- Database-backed CI replays every migration, audits the 44-resource ownership graph and actual
  primary keys, and proves revision triggers, atomic membership snapshots, idempotent replay,
  stale-source rejection, private buckets, service-role-only RPCs, staging cleanup, and immutable
  verified metadata.
- Restore equality and cold-compaction database tests exercise a real hot-to-cold-to-hot round trip,
  forced transactional rollback, idempotent replay, concurrency rejection, strict verification,
  durable-but-ineligible cleanup staging, lease reclaim/backoff/completion, and service-role
  isolation.
- Production canary contract tests prove immutable plan digests, deterministic and distinct phase
  operation UUIDs, exact hosted target/credential/acknowledgement binding, cleanup-gate rejection,
  complete 42-resource evidence, exact aggregate-digest validation, hot and cold crash resumption,
  journal-failure-tolerant cold recovery, ambiguous export/compaction/restore reconciliation,
  same-operation restore retry, deterministic restored-path projection, and post-restore row,
  revision, and source-object drift rejection. The operator runner additionally verifies actual tar
  bytes, full manifest identity, retained archive bytes, complete operation evidence, pre/post database
  size, no tombstone, no ownership reservations, and the exact untouched cleanup descriptor set.
- Teacher recovery-list tests prove tombstone queries are teacher-scoped, response rows are
  Zod-validated, missing migrations preserve the hot-archive response, unexpected failures fail
  closed, tombstone changes around the hot query trigger a bounded stable-read retry, restore remains
  disabled without all server gates, and the UI retains one idempotency key across request or refresh
  retries until the restored state is confirmed.
- Cold-Classroom purge tests prove independent disabled/canary/enabled rollout visibility,
  teacher/Classroom/archive/operation scope binding, student rejection, exact managed inventory and
  privacy-safe cold-resource digests, hot/cold worker isolation, tombstone fencing, restore conflict,
  live-lease exclusion, durable Storage retry, authoritative archive-last ordering, explicit cold
  operational reconciliation, retained aggregate audit evidence, and preservation of users, Course
  Blueprints, their files, and other Classrooms. The rollback-only database fixture runs only after
  separately authorized local application of migration 122.
- Cold-compaction coordinator tests prove disabled-by-default teacher/archive canary gates, immutable
  artifact and manifest verification, exact database-to-archive inventory equality, bounded and
  idempotent cleanup staging, atomic-finalization ordering, completed replay, and fail-closed handling
  when a completion response cannot prove its committed state. No route or schedule invokes it.
- Source-object cleanup worker tests prove strict claim validation, full-byte checksum and size
  verification before removal, ownership reservation before v2 claims, authoritative exact-key
  absence afterward through a definitive download response or exact database presence check,
  stale-lease rejection, durable retry evidence, independent claim containment, and privacy-safe
  metrics.
- Source-object cleanup trigger tests prove cron-secret authentication, independent worker/trigger
  gates, an exact operation canary, one-claim bounds, GET/POST parity, exact status propagation, and
  unhealthy batch signaling; they also lock out automatic Vercel scheduling during the manual-canary
  stage. The PostgreSQL contract proves bounded SHA-256 path reservations, separate relational and
  Storage write races, concurrent cleanup-staging serialization, stale pre-fence lease and delete
  rejection, exact presence-RPC semantics, boolean-only evidence rejection, and revocation of the
  unfenced claim RPC.
- Ephemeral full-stack CI starts local Supabase REST and Storage, creates a synthetic archived
  classroom with submitted work and a managed object, and invokes the real export, compaction,
  source-cleanup, and restore coordinators. The rehearsal proves representative row equality,
  fenced source deletion, restored object-byte equality, cold tombstone removal, immutable archive
  retention, idempotent replay, fixture-row teardown, and clearing of the operation id from the
  retained one-way path fence. Its guard rejects non-loopback targets and non-local service-role
  credentials before any write.
- Gradex runtime coordinator tests prove the internal feature gate, source archive identity/checksum
  binding, HMAC-key-bound idempotency, private no-overwrite upload, complete read-back verification,
  finalization ordering, deterministic retry reuse, and terminal-versus-retryable object cleanup.
- Gradex trigger route tests prove teacher authentication, explicit UUID idempotency, strict 90-day
  retention, separate teacher/archive canary gates, immutable archive ownership delegation, and
  exact coordinator status propagation without invoking production generation.
- Gradex cleanup coordinator tests prove bounded lease claims, canonical object-path binding,
  authoritative post-delete absence checks, stale-lease rejection, durable retry evidence,
  per-claim failure containment, and fail-closed RPC/storage contract handling.
- Gradex cleanup trigger tests prove cron-secret authentication, an independent trigger gate,
  one-claim canary bounds, GET/POST parity, exact worker status propagation, and unhealthy batch
  signaling when durable retry evidence is incomplete; they also lock out automatic Vercel
  scheduling during the manual-canary stage.

### 5. Integration & Smoke Tests

**Location**: `tests/integration/` (or Playwright)

Focus on **critical user flows**:

1. **Student flow**:
   - Signup → verify email → create password → login
   - Join classroom via code
   - Submit journal entry
   - Open assignment, autosave content, submit, unsubmit
   - Verify attendance status updates

2. **Teacher flow**:
   - Login with password
   - View attendance dashboard
   - Upload roster CSV, see students appear
   - Create assignment and see student statuses update after submit/unsubmit
   - Export CSV

**Tools**: Playwright is the canonical E2E tool because tests must be reproducible locally and in CI. The representative experience contract runs read-only teacher and student classroom and utility-shell workflows across desktop/mobile and light/dark Chromium projects. Broader feature E2E and visual snapshots remain on the desktop-light project so CI does not multiply the full suite.

Run the CI browser contract locally against a seeded local Supabase stack:

```bash
pnpm seed
pnpm e2e:matrix
```

### UI Snapshot Runs (Playwright)

For visual review (spacing/aesthetics), we also support a **manual** Playwright snapshot run against the local app and local Supabase stack:
- Spec: `e2e/ui-snapshots.spec.ts`
- Output (local): `artifacts/ui-snapshots/` (screenshots) and `playwright-report/` (HTML report)
- Pattern Lab (web): `/pattern-lab` (non-production only; gated by `ENABLE_UI_GALLERY=true`)

#### Paper Tests

Run `e2e/paper-mark-return.spec.ts` on the isolated local lifecycle stack with Poppler.
Use synthetic learners and render the issued answer sheets to shuffled scan pages.
Verify that the published question IDs, bubble positions, roster selection, approved
answers, Return and Gradebook stay aligned. Exercise replay, another student's
access, teacher corrections, the marked and original views, and restricted review
on mobile. Keep online lifecycle coverage alongside this scenario.

Exercise compact QR and legacy forms, mixed choice counts, overflow pages and
ambiguous marks in focused tests. Withhold suggestions for missing or conflicting
evidence. Verify with physical printer and copier samples before relying on
synthetic accuracy figures for classroom use.

### AI-Assisted UI Testing (Playwright CLI)

For visual UI verification during development, AI agents use the Playwright CLI to take screenshots. Chrome plugin checks may supplement this for exploratory debugging or browser-profile-specific issues, but they do not replace Playwright screenshots, verification scripts, or E2E tests.

**Quick Start:**

```bash
# 1. Start the dev server (in one terminal)
pnpm dev

# 2. Generate auth states (if needed)
pnpm e2e:auth

# 3. Take screenshot as teacher or student
npx playwright screenshot http://localhost:3000/classrooms /tmp/screenshot.png \
  --load-storage .auth/teacher.json --viewport-size 1440,900
```

**Verification Scripts:**

Run predefined verification scenarios:

```bash
pnpm e2e:verify --help                    # List available scenarios
pnpm e2e:verify add-students-modal        # Verify add students modal
pnpm e2e:verify create-classroom-wizard   # Verify classroom creation
pnpm e2e:verify assessment-ux-parity      # Capture assignment parity references/targets
```

Scripts output JSON with pass/fail status and can be used to validate UI changes.

See `docs/guides/ai-ui-testing.md` for detailed usage patterns.

---

## 6. Component Tests (Optional)

**Location**: `tests/components/`

Keep UI tests **minimal** and focused on critical interactions:

- Student daily form renders and submits
- Teacher dashboard displays attendance matrix
- Attendance icons (🟢/🔴) show correct status
- Assignment editor autosave/save-state indicator works

**Philosophy**: Prefer testing business logic over UI. Keep views thin.

---

## 7. TDD Development Flow

For **new features**, follow this sequence:

1. **Models & Types** — Define TypeScript interfaces
2. **Core Utilities** (TDD):
   - Write unit tests for pure functions
   - Implement minimal code to pass tests
   - Refactor for clarity
3. **Data Layer** (TDD):
   - Write API route tests (mocked)
   - Implement routes
   - Refactor
4. **UI** (thin views):
   - Keep views minimal
   - Test through underlying logic
5. **Integration** (smoke tests):
   - 1-2 E2E tests for critical flows

### Example: Adding Attendance Feature

```
1. Define Entry, ClassDay, AttendanceStatus types
2. Write tests for computeAttendanceStatusForStudent() ← TDD
3. Implement the function
4. Write tests for /api/student/entries route ← TDD
5. Implement the route
6. Build thin UI (student form)
7. Add 1 E2E test (login → submit → verify)
```

---

## 8. Test Coverage Goals

- **Core utilities**: 100% coverage
- **Data layer**: 90%+ coverage
- **Integration**: Critical flows only
- **UI**: Focus on interactions, not snapshots

---

## 9. Running Tests

```bash
# Run all tests
pnpm test

# Watch mode (for TDD)
pnpm test:watch

# UI mode (interactive)
pnpm test:ui

# Coverage report
pnpm test:coverage

# Representative desktop/mobile and light/dark browser contract
pnpm e2e:matrix
```

---

## 10. Maintenance Guidelines

When to update this file:

- **Adding a new core feature** → Add section describing what to test
- **Renaming/moving modules** → Update section headings
- **Changing testing strategy** → Update priority order or TDD flow

When NOT to update:

- Individual test cases
- Implementation details
- Minor refactors

**Remember**: This file is a **map**, not a strict checklist. Favor updating tests and code before updating this document.
