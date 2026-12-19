# Architecture

Defines the system architecture, patterns, and technical details for **Pika**. Primary flow is email verification + password.

---

## System Overview

Pika is a Next.js App Router application (versions: `package.json` and `pnpm-lock.yaml`) deployed on Vercel with a Supabase backend. It uses server components plus API routes, iron-session cookies for auth, and Supabase for persistence.

```
┌────────────────────────────┐
│        Client (RSC)        │
│  Student UI  |  Teacher UI │
└──────────────┬─────────────┘
               │ HTTP
┌──────────────▼─────────────┐
│     Next.js App Router     │
│   /api/auth/*              │
│   /api/student/*           │
│   /api/teacher/*           │
│   /api/assignment-docs/*   │
└──────────────┬─────────────┘
               │ Supabase client
┌──────────────▼─────────────┐
│        Supabase DB         │
│ users, student_profiles    │
│ classrooms, enrollments    │
│ class_days, entries        │
│ assignments, assignment_docs│
│ verification_codes         │
└────────────────────────────┘
```

---

## Directory Structure

```
src/
├── app/
│   ├── api/                       # Authenticated API boundaries and feature-owned commands
│   │   ├── auth/                  # signup, verify-signup, create-password, login, reset, me, logout
│   │   ├── student/               # classrooms, join, entries, assignments, tests
│   │   ├── teacher/               # classrooms, roster, class-days, attendance, assignments,
│   │   │                          #   tests, gradebook, announcements, resources
│   │   └── assignment-docs/       # fetch/update/submit/unsubmit/history assignment docs
│   ├── login/, signup/, forgot-password/, reset-password/…
│   ├── student/                   # student today/history dashboards
│   ├── teacher/                   # teacher dashboard
│   └── classrooms/[classroomId]/  # Classroom routes and feature workspaces
│       ├── ClassroomPageClient.tsx # Role-aware shell, route selection and workspace composition
│       ├── TeacherClassroomView.tsx # Classwork coordination and selected-student workspace
│       └── TeacherTestsTab.tsx     # Test list, selected workspace and grading integration
├── components/                    # Feature components and modals
│   ├── assignment-workspace/useTeacherStudentWorkController.ts # Selected student-work ownership
│   ├── TestDetailPanel.tsx        # Test editor/viewer (draft mode)
│   ├── AssignmentModal.tsx        # Assignment authoring and scheduling
│   ├── TestStudentGradingPanel.tsx # Per-student test grading
│   └── ...
├── hooks/                         # Scoped client controllers; no server/data-access imports
│   ├── useRepoLightBatchController.ts # Classroom/Assignment-owned repository batch lifecycle
│   └── useTestGradingBatchController.ts # Classroom/Test/mode-owned grading start lifecycle
├── lib/                           # Core utilities
│   ├── api-handler.ts             # withErrorHandler wrapper + ApiError (MANDATORY for routes)
│   ├── request-cache.ts           # Client-side in-memory cache (15–20s TTL)
│   ├── tiptap-content.ts          # Tiptap editor utilities + parseContentField
│   ├── ai-grading.ts              # AI grading for assignments
│   ├── ai-test-grading.ts         # AI grading for open-response tests
│   ├── server/
│   │   ├── assessment-drafts.ts   # Test draft system (JSON Patch)
│   │   └── tests.ts               # Test query helpers
│   ├── assignments.ts, assessments.ts, test-responses.ts, scheduling.ts …
│   └── auth.ts, crypto.ts, timezone.ts, attendance.ts …
├── types/                         # Domain types plus generated/custom database contracts
└── ui/                            # Design-system primitives (import from @/ui NOT @/components)
    ├── Button, Input, FormField, Select, AlertDialog, ConfirmDialog, Card, Tooltip, SplitButton

supabase/migrations/               # Ordered forward-only schema, ACL and transactional contracts
tests/                             # Vitest unit + API suites
.claude/commands/                  # Claude Code slash commands
.codex/prompts/                    # Codex CLI prompt mirrors
.codex/skills/                     # Codex skills with companion scripts
```

---

## Key Patterns

### Supabase Database Contracts
- `src/types/database.generated.ts` is generated from the public schema and must not be edited manually.
- `src/types/database.ts` composes the generated schema with application-owned JSON, status, and RPC result contracts that PostgreSQL metadata cannot express precisely.
- Both central clients in `src/lib/supabase.ts` use the composed `Database` type. New server data access should flow through those factories.
- Use `TableRow`, `TableInsert`, and `TableUpdate` from `@/types/database` for persisted payloads instead of generic records or local copies of table shapes.
- After changing a migration, start the local Supabase stack through the authorized migration workflow and run `pnpm run db:types:generate`. CI replays migrations in an ephemeral database and runs `pnpm run db:types:check` to reject drift.

### Enforced Module Boundaries
- Run `pnpm check:architecture` before committing changes that move code across layers.
- `src/lib/` cannot depend on presentation or App Router modules (`src/ui`, `src/components`,
  `src/hooks`, or `src/app`).
- `src/ui/` cannot depend on feature presentation, App Router, or server-only modules.
- API routes cannot depend on presentation modules, and components/hooks cannot directly depend
  on API routes or `src/lib/server/`.
- Runtime code in `src/types/` may only depend on other type modules. Type-only imports remain
  allowed so contracts can reference domain types without creating a runtime edge.
- Modules reachable from a `'use client'` entry cannot reach `src/lib/server/`, API routes,
  Supabase runtime clients, Next.js server APIs, `server-only`, or Node built-ins.
- `scripts/architecture-baseline.json` records known client/server debt. It is deletion-only: CI
  fails for new violations and for stale entries after debt is removed.

### UI/Theming (Required)
- **All UI must use semantic design tokens** — NOT raw color or `dark:` classes in app code.
- `dark:` classes are **PROHIBITED in all app code** outside `src/ui/` primitives.
- Semantic token pattern:
  ```tsx
  // ✅ CORRECT — semantic tokens
  <div className="bg-surface text-text-default border-border">
  <p className="text-text-muted">Secondary text</p>

  // ❌ WRONG — dark: classes in app code (blocked by CI)
  <div className="bg-white dark:bg-gray-900">
  ```
- Common tokens: `bg-page`, `bg-surface`, `bg-surface-2`, `text-text-default`, `text-text-muted`,
  `border-border`, `text-primary`, `text-danger`, `text-success`, `text-warning`
- Full token reference: `src/ui/README.md` | Design rules: `DESIGN.md`

### Authentication (Current And WorkOS-Ready)
- **Signup**: `/api/auth/signup` stores a verification code and schedules eligible email delivery after the response; `/verify-signup` validates only the latest code and issues a short-lived one-time handoff token; `/create-password` requires that token before hashing the password (bcrypt) and setting the session. Generic responses, fixed bcrypt work, and a minimum response floor prevent account-state timing or body oracles.
- **Login**: `/api/auth/login` with email/password. Each request charges its Vercel-derived client budget first, then a high-capacity one-minute database overload guard, and finally its identifier budget. This bounds guessing and roster-wide spraying across instances without letting an already-blocked source consume victim-account quotas.
- **Forgot/Reset**: `/api/auth/forgot-password` schedules an eligible reset code after its generic response; `/reset-password/verify` issues a short-lived one-time handoff token; `/confirm` validates that 256-bit handoff before bcrypt. A successful reset invalidates every sibling code/handoff and session in the same user-locked transaction.
- **Session**: iron-session cookie (`pika_session`), HTTP-only, SameSite=Lax, secure in production. The sealed cookie contains only a versioned opaque token; its SHA-256 hash, current user binding, authentication source, credential version, and expiry live in the server-only `auth_sessions` table. Authorization resolves current email/role and credential version from `users`. Session issuance atomically locks and checks the version observed before password verification, so a concurrent reset cannot mint a post-reset session from the old password. Logout revokes the current row. Expired sessions are swept during issuance; HMAC-keyed authentication throttle metadata is removed one day after its last update.
- **WorkOS migration posture**: keep `public.users.id` as Pika's internal UUID user id. Store the external WorkOS AuthKit id in `public.users.workos_user_id` and map WorkOS sessions to local users before authorization checks.

### Classroom Access and Entitlements (Controlled Migration)

The [phased roadmap](../guidance/classroom-access-and-entitlements-roadmap.md) separates
authenticated identity, classroom ownership/membership, feature entitlements and
resource/operational rules. `src/lib/access/*` and `src/lib/server/classroom-access.ts`
provide the policy/resolver foundation. Off-by-default compatibility observers do not
authorize requests. The separate [classroom-core gate](../guidance/classroom-core-contextual-access.md)
enforces contextual access only for exact server-configured account/classroom pairs
on its listed APIs; other requests retain legacy guards. Signup and UI routing remain
unchanged. The dormant [shared admission contract](../guidance/classroom-experience-admission.md)
begins consolidating rollout admission for the complete classroom experience;
material-list reads are its first consumer. It does not activate home/page routing
or replace resource, relationship, quota or transaction safeguards. Other domains
retain their existing pilot/legacy paths until explicitly integrated. Billing and
entitlement decisions remain separate from classroom admission.

### Attendance Logic
- Statuses: `present` or `absent` only. Presence is determined by existence of an entry for a class day where `is_class_day=true`.
- `on_time` is computed on write using America/Toronto but UI aggregates to present/absent.
- Initial class-day generation includes Monday–Friday without inferring holidays; teachers review holidays, PA days, and other exceptions in Settings. Deadlines use America/Toronto (date-fns-tz).

### Assignments
- Tables: `assignments` (per classroom) and `assignment_docs` (per student/assignment).
- Student editor autosaves via `/api/assignment-docs/[id]` (PATCH), submit/unsubmit via `/submit` and `/unsubmit`.
- Status helpers live in `src/lib/assignments.ts` (`calculateAssignmentStatus`, badge/label helpers).

### Route Protection
- Role check via `requireRole('student' | 'teacher')` in API routes.
- Explicitly migrated classroom-core pilot routes use `authorizeClassroomCoreRequest`;
  its legacy result authenticates only and still requires the original route guards.
- Classroom ownership/enrollment enforced in route logic using the local Pika user id.
- Server routes use the Supabase service-role client and iron-session identity. Browser-side Supabase table/RPC access is not a supported app data path.

### API Route Error Handling (Required Pattern)
All API routes **must** use the `withErrorHandler` wrapper from `@/lib/api-handler`:

```ts
import { withErrorHandler, ApiError } from '@/lib/api-handler'
import { requireRole } from '@/lib/auth'

export const GET = withErrorHandler('GetClassrooms', async (request) => {
  const user = await requireRole('teacher')
  // ... just write the happy path, errors are caught automatically
  throw new ApiError(400, 'Missing required field')  // for domain errors
})
```

**Error mapping** (handled automatically by the wrapper):
- `AuthenticationError` → 401
- `AuthorizationError` → 403
- `ApiError(status, message)` → custom status code
- `ZodError` → 400 with field-level messages (e.g. `"email: Invalid email format"`)
- Unknown errors → 500 (logged to console)

**Do NOT** write manual try/catch blocks with error.name checks in new routes.

Use `/migrate-error-handler` slash command to convert existing manual routes.

### Client-Side Data Fetching (Required Pattern)
Use `fetchCachedJSON` from `@/lib/request-cache` for repeated client-side API
reads. It checks HTTP success, throws on errors and deduplicates/cache successful
responses for the selected TTL (15 seconds by default).

```ts
import { fetchCachedJSON, fetchJSON } from '@/lib/request-cache'

// Repeated reads: failed HTTP responses reject and are not cached as data.
const data = await fetchCachedJSON(
  `gradebook:${classroomId}:${studentId}`,
  `/api/teacher/gradebook?classroom_id=${classroomId}&student_id=${studentId}`,
  { ttlMs: 60_000, errorMessage: 'Failed to load gradebook' }
)

// Freshness-critical reads (for example grading polls): bypass the cache.
const fresh = await fetchJSON('/api/teacher/tests/.../attempts', {
  init: { cache: 'no-store' },
  errorMessage: 'Failed to load grading status'
})
```

For custom fetchers, `fetchJSONWithCache(key, fetcher, ttlMs)` requires the fetcher
to **throw** on HTTP/domain failure; resolving `response.json()` without checking
`response.ok` stores error payloads as successful data. Prefer `fetchCachedJSON`
for ordinary JSON reads. Use a stable identity key, invalidate after mutations,
and bypass caching for reads that must always be fresh. Raw `fetch()` is also
appropriate for one-off mutations (POST/PATCH/DELETE).

Classroom and Course Blueprint list clients resolve the current actor before
using actor-scoped caches. `client-identity` shares that lookup only among callers
started in the same synchronous batch; an awaited or browser-event boundary
starts a fresh lookup, even while the earlier lookup remains pending. It does
not retain an identity cache. `AuthSessionWatcher` uses its own fresh lookup,
checks every three minutes while visible and focused, and checks immediately
on focus or resume. Tests and uncertain test state retain one-minute checks.
Blur and hidden-page transitions fence older responses. Server authorization
continues to validate the session independently on every protected request.

Teacher Assignment and Test grading use `ai-grading-run-poll` for their browser
driver. A successful, validated status for the selected resource and run must
precede each tick. Permanent HTTP or invalid-response failures stop the browser
driver; transient failures back off with jitter, bounded by six consecutive
failures and a two-minute failure deadline. Future retry times suppress ticks
until due, with status reconciliation at most once a minute during longer waits.
Cancellation aborts pending requests and prevents late state writes or ticks.
If status becomes unavailable, the existing error banner offers page reload to
reconnect to the saved run; the blocking loading overlay is removed, while the
durable run and active-run mutation guards remain intact. Provider attempt
limits, leases, and background server drivers retain their separate contracts.

### Assessments Pattern
Pika exposes **tests** as the active assessment surface. Quiz product routes and tabs have been removed.
The active database, API, package, and TypeScript contracts are Tests-only.
Historical migrations retain their original names, and the archive-v1 reader
identifies retired Quiz resources only to discard them while restoring other
classroom data. Before changing that boundary, load
[`docs/guidance/legacy-quiz-contract-cleanup.md`](../guidance/legacy-quiz-contract-cleanup.md).

- **Test status**: `getStudentTestStatus()` from `@/lib/tests` — uses `returned_at` field
- **Draft validation**: browser-safe draft contracts live in `@/lib/validations/assessment-drafts`
- **Draft persistence**: unified `assessment_drafts` table + JSON Patch via `@/lib/server/assessment-drafts`
- **Scheduling**: `combineScheduleDateTimeToIso()` / `isScheduleIsoInFuture()` from `@/lib/scheduling`
- **AI grading core**: `src/lib/grading/*` owns versioned assignment, test, and repository-review profiles, structured-output execution, provider adapters, bounded provenance contracts, and identity-free teacher-review eval metrics. The architecture gate permits this directory to import only other grading-core modules and external packages; Pika database, server, route, UI, and shared application adapters remain outside it so the core stays extractable.
- **Canonical grading guide**: read [`docs/guidance/grading-architecture.md`](../guidance/grading-architecture.md) before changing grading profiles, provider egress, provenance, persistence, teacher-review evals, or the Pika/Gradex boundary.
- **Test grading compatibility adapter**: `src/lib/ai-test-grading.ts` owns roster-aware sanitization, reference-answer SHA-256 caching, score buckets, and pseudonymous batch mapping before invoking the internal core.
- **Repository-review compatibility adapter**: `src/lib/repo-review-ai.ts` owns evidence sanitization, pseudonymous change references, deterministic fallback feedback, and Pika result formatting before invoking the internal core. GitHub fetching, identity mapping, metrics, run orchestration, and persistence remain Pika-owned.

### Content Fields
Assignment docs, test questions, and lesson plans store content as Tiptap JSON.
Always parse content using the shared utility:

```ts
import { parseContentField } from '@/lib/tiptap-content'

const content = parseContentField(doc.content)  // handles string or object
```

**Never define a local `parseContentField` function in a route file.**

Announcement content is stored as markdown text in `announcements.content` and rendered through
`LimitedMarkdown` via `AnnouncementContent`.

### Migration Shims
When a DB migration is applied in stages (some environments may not have it yet), code uses
guard patterns that should be removed once the migration is universally applied:

```ts
// Pattern: isMissing<Table>Error — check PGRST205 to detect missing column/table
// Remove these when migration 0XX is confirmed applied everywhere
if (isMissingAssessmentDraftsError(error)) { /* graceful fallback */ }
```

Search for `TODO(cleanup-0XX)` comments to find shims scheduled for removal.

### Request Validation (Zod)
Treat request bodies, route params, and query values as untrusted. Parse them once at the route boundary with a named, feature-owned Zod schema from `@/lib/validations/`, then pass only the parsed value into server/application code:

```ts
import { updateCourseBlueprintSchema } from '@/lib/validations/course-blueprints'

const body = updateCourseBlueprintSchema.parse(await request.json())
const result = await updateCourseBlueprint(user.id, blueprintId, body)
```

Do not cast `request.json()` to a trusted type or repeat field-by-field validation in a route. `withErrorHandler` converts a thrown `ZodError` into a `400` response. Shared primitives may live in narrowly scoped validation modules, but feature contracts should not accumulate in broad role-based files.

The architecture test prevents new body-reading routes without `*Schema.parse(...)` or `*Schema.safeParse(...)`. Its baseline records existing migration debt and must only shrink as routes are converted. See [`docs/guidance/api-boundary-validation.md`](../guidance/api-boundary-validation.md) for contract ownership, non-JSON boundaries, and baseline maintenance.

### Email-Based Role Detection (YRDSB-Specific)
Role detection in `isTeacherEmail()` (`src/lib/auth.ts`) uses a **YRDSB-specific heuristic**:
- `@yrdsb.ca` or `@gapps.yrdsb.ca` with **numeric-only** local part → **student** (e.g., `123456789@gapps.yrdsb.ca`)
- `@yrdsb.ca` or `@gapps.yrdsb.ca` with **alphabetic** local part → **teacher** (e.g., `john.smith@gapps.yrdsb.ca`)
- Other domains → student by default, unless listed in `DEV_TEACHER_EMAILS` env var

This is non-portable; adapting for other schools requires updating `isTeacherEmail()`.

---

## Data Flows

### Student Daily Entry
```
POST /api/student/entries { classroom_id, date, text, mood }
1) require student session
2) validate enrollment + class day
3) upsert entry, compute on_time (America/Toronto)
4) return entry; attendance uses presence-only status
```

### Teacher Attendance Dashboard
```
GET /api/teacher/attendance?classroom_id=...
1) require teacher, verify ownership
2) fetch students, class_days, entries
3) compute summary via computeAttendanceStatusForStudent/computeAttendanceRecords
4) render matrix + CSV export via /api/teacher/export-csv
```

### Classroom & Assignment
```
Teachers: create classroom -> share join code -> upload roster CSV -> manage class days -> create assignments.
Students: join classroom (code) -> daily entries -> open assignment -> autosave content -> submit/unsubmit.
```

**Roster + Enrollment gating**
- Roster CSV populates a **classroom allow-list** (`classroom_roster`).
- Students can only join if:
  1) the classroom has `allow_enrollment=true`, and
  2) their signed-in email matches a roster entry for that classroom.
- Uploading roster CSV does **not** auto-enroll students; it only updates the allow-list.

---

## API Surface (non-exhaustive)

**Auth**
- `POST /api/auth/signup`
- `POST /api/auth/verify-signup`
- `POST /api/auth/create-password`
- `POST /api/auth/login`
- `POST /api/auth/forgot-password`
- `POST /api/auth/reset-password/verify`
- `POST /api/auth/reset-password/confirm`
- `GET /api/auth/me`
- `POST /api/auth/logout`
- `POST /api/auth/workos/magic/start`
- `POST /api/auth/workos/magic/verify`
- `POST /api/auth/workos/session/restore` (exact linked WorkOS subject only)
- `POST /api/auth/workos/logout` (same-origin Pika + WorkOS browser-session logout)

**Student**
- `GET /api/student/classrooms`
- `GET /api/student/classrooms/[id]`
- `POST /api/student/classrooms/join`
- `GET /api/student/entries`
- `POST /api/student/entries`
- `GET /api/student/assignments`

**Teacher**
- `GET/POST /api/teacher/classrooms`
- `GET/PATCH /api/teacher/classrooms/[id]`
- `POST /api/teacher/classrooms/[id]/roster` (upload/manage roster)
- `GET /api/teacher/class-days`
- `GET /api/teacher/attendance`
- `GET /api/teacher/export-csv`
- `GET/POST /api/teacher/assignments`
- `GET /api/teacher/assignments/[id]`
- `GET /api/teacher/entry/[id]` (entry drill-down)

**Assignments**
- `GET/PATCH /api/assignment-docs/[id]`
- `POST /api/assignment-docs/[id]/submit`
- `POST /api/assignment-docs/[id]/unsubmit`

---

## Query Patterns (IMPORTANT for AI agents)

### N+1 Query Prevention
**Never** loop over rows and issue individual queries. Always use Supabase joins or `IN` clauses:

```ts
// ✅ CORRECT — single query with join
const { data } = await supabase
  .from('classroom_enrollments')
  .select('student_id, users!inner(id, email)')
  .eq('classroom_id', classroomId)

// ✅ CORRECT — batch query with IN
const { data: docs } = await supabase
  .from('assignment_docs')
  .select('*')
  .in('student_id', studentIds)

// ❌ WRONG — N+1 pattern (one query per student)
for (const student of students) {
  const { data } = await supabase
    .from('entries')
    .select('*')
    .eq('student_id', student.id)  // This runs N times!
}
```

### When to Create an Index
Add a database index (in a new migration) when:
1. A query filters on a column that isn't the primary key
2. A composite query filters on two+ columns together (e.g., `WHERE classroom_id = X AND date = Y`)
3. A query uses `ORDER BY` on a non-indexed column in large tables
4. You observe slow queries in production logs

Existing indexes (migration 038):
- `entries(classroom_id, date)` and `entries(student_id, classroom_id, date)`
- `assignment_docs(assignment_id, student_id)`
- `classroom_enrollments(student_id)`
- `class_days(classroom_id, date)`
- `assignment_doc_history(assignment_doc_id, created_at DESC)`

---

## Database Schema (Migrations 001–075+)

### Core
- `users` — `id`, `email`, `role`, `email_verified_at`, `password_hash`, `workos_user_id`, timestamps
- `verification_codes` — signup/reset codes with expiry/attempts
- `student_profiles` — student metadata linked to `users`
- `classrooms` — owned by teacher (`teacher_id`); `name`, `join_code`, `allow_enrollment`
- `classroom_enrollments` — student membership per classroom
- `classroom_roster` — email allow-list for enrollment gating
- `class_days` — `classroom_id`, `date`, `is_class_day`
- `entries` — `student_id`, `classroom_id`, `date`, `text`, `mood`, `on_time`, timestamps

### Assignments
- `assignments` — `classroom_id`, `title`, `description`, `due_at`, `created_by`, `released_at`, `scheduled_release_at`
- `assignment_docs` — one per (assignment, student); `content` (Tiptap JSON), `is_submitted`, `submitted_at`, `score`, `feedback`, `returned_at`
- `assignment_doc_history` — change history for assignment docs

### Assessments (Tests)
- `tests` — `classroom_id`, `title`, `assessment_type`, `released_at`, `returned_at`, `scheduled_release_at`
- `test_questions` — `test_id`, `question_text`, `question_type` (`multiple_choice` | `open_response`), `options`, `correct_option`, `points`, `order`, `reference_answer`, `reference_answer_cache_key`
- `test_responses` — `student_id`, `test_id`, `question_id`, `selected_option`, `response_text`, `score`, `feedback`, `graded_at`, `ai_grading_model`, `returned`
- `test_attempts` — `student_id`, `test_id`; tracks submission/return lifecycle
- `assessment_drafts` — `assessment_id`, `assessment_type`, `content` (JSONB), `version`, `created_by`; used for collaborative Test editing with JSON Patch.

### Content
- `announcements` — `classroom_id`, `content` (markdown text), `created_by`, timestamps
- `resources` — `classroom_id`, `title`, `url`, `description`, timestamps
- `lesson_plans` — `classroom_id`, `class_day_id`, `content` (Tiptap JSON)
- `log_summaries` — server-managed AI summaries of student daily logs per classroom/date
- `developer_feedback_candidates` — server-managed, sanitized Pika improvement candidates from daily logs and direct Send Feedback submissions for developer review

**RLS Highlights**
- `public` is exposed through Supabase's Data API, so public tables should have RLS enabled even when app traffic is server-routed.
- App data access is server-managed: API routes authorize with `requireAuth()` / `requireRole()` and use the service-role Supabase client.
- `anon` and `authenticated` direct table/RPC privileges are revoked by the auth hardening migration; new direct browser data paths must be explicitly designed and reviewed.
- Some legacy RLS policies still contain `auth.uid()` expressions as defense-in-depth for old Supabase-auth-compatible paths. Do not deepen this pattern for new app authorization, because WorkOS AuthKit sessions do not populate Supabase Auth context automatically.
- Server-managed tables that have no supported direct access path use explicit no-direct-access policies.

---

## Timezone & Deadlines

- Hardcoded to `America/Toronto` for all deadline logic.
- `isOnTime` and calendar utilities use `date-fns-tz`; DST transitions are handled by the library.
- Attendance uses presence only; late detection is surfaced via assignment status helpers, not attendance.

---

## Testing Targets

- Keep business logic pure (`attendance.ts`, `timezone.ts`, `assignments.ts`) for unit tests.
- API routes should be tested with mocked Supabase client and session guards.
- Coverage priority: auth flows (signup/login/reset), classroom ownership/enrollment, assignment submit/unsubmit, attendance computation, calendar generation.

---

## Deployment Notes

- Vercel for frontend + API; Supabase for DB.
- Use the Supabase service-role/secret key server-side only. Do not expose it to browsers.
- Student submission images and Test documents are private Supabase objects. Browsers request
  same-origin Pika delivery URLs; after student/Test or teacher/Classroom authorization, Pika
  redirects to a 60-second signed Supabase URL. Large upload bytes also bypass application
  functions: Pika reserves the exact immutable object, the browser uploads with Supabase's
  signed token, and Pika verifies stored size/MIME before finalizing the managed identity.
  The service-role credential and ownership decisions remain server-only.
- Iron-session cookie (`pika_session`) must be secure in production with a 32+ char secret. Deployments that require session format 3 must apply migration 148 before the compatible application release.

---

For UI/UX principles and routing see `DESIGN.md`; for testing approach see `docs/core/tests.md`; for setup see `docs/core/project-context.md`; for routing architecture see `docs/core/route-patterns.md`.
