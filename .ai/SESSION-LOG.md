# Pika Session Log

Rolling recent session log for AI/human handoffs. Keep this file small; full historical session history lives in `.ai/JOURNAL-ARCHIVE.md`.

**Rules:**
- Append one concise entry for meaningful work, then immediately run `node scripts/trim-session-log.mjs` in the same change.
- Start each entry heading with a valid ISO date (`## YYYY-MM-DD ...`) so retention can identify the latest entries.
- CI allows at most 60 entries; the trim step compacts to the latest 40 entries by default so there is headroom for future appends.
- Use `node scripts/trim-session-log.mjs --check` to reject empty entries and verify the log is chronological and within the 60-entry cap.
- Keep enough recent entries for weekly automations to inspect roughly the last week of work.
- The trim step appends removed entries to `.ai/JOURNAL-ARCHIVE.md`, so trimming never loses history.
- Use `.ai/JOURNAL-ARCHIVE.md` only for historical investigation.

## 2026-12-26 Teacher exit review headings

Removed the group divider and gave To review and Earlier the same subtle background. Updated screen intent and checked mixed and single groups in the local app on desktop and mobile in both themes.

## 2026-12-26 Teacher exit review grouped cards

Grouped pending students and their heading on one pale amber card and earlier students on one grey card. Preserved per-student actions and keyboard focus. Updated intent and checked grouping, scrolling and review in both themes on desktop and mobile.

## 2026-12-26 Calendar planning

Teacher Calendar emphasizes the current week on desktop and starts in List on phones without an explicit preference. Added date-only assignment and test moves, keyboard and touch alternatives, late-count confirmation and Undo. Recorded teacher and student intent. Verified local signed-in screenshots and both roles' reads after dragging disposable work. Lesson, announcement and material moves remain deferred. Migration 359 rechecks ownership, date and impact in one transaction. Verified fresh disposable replay and rollback probes. Apply 359 before releasing the Calendar, and revert the app first for rollback. No hosted changes.

## 2026-12-26 Calendar production rollout

The [preview](https://github.com/codepetca/pika/actions/runs/52018929054) identified only migration 359 from [reviewed main](https://github.com/codepetca/pika/commit/a23fa9174101880e07231d80cf046a90d2a7309b). The [production rollout](https://github.com/codepetca/pika/actions/runs/52019085673) applied 359 once and verified history 001–359. Read-only checks matched the Calendar move function body to the reviewed SQL and verified service-role execution with direct anonymous and authenticated access denied. No production fixtures were written.

[Production PR #2032](https://github.com/codepetca/pika/pull/2032) shipped [Calendar planning and rescheduling](../docs/guidance/ui/changes/calendar-planning.md) from #2031 at [e3a2d8bc5](https://github.com/codepetca/pika/commit/e3a2d8bc5cefe226d44e8ba739d398ba6a0e7619). Vercel reported success for that commit. The public login page served a new deployment identifier and its login script returned HTTP 200. Teacher moves and student dates were tested locally.

## 2026-12-26 Teacher Announcements

[Teacher Announcements intent](../docs/guidance/ui/changes/teacher-screen-intent.md#announcements) now keeps drafts and the next scheduled messages ahead of five posted previews. Expand to read links, use the pencil to edit and confirm deletion through the editor menu. One creation action. Verified the signed-in local teacher view at 1280, 1100, 390 and 320 px with synthetic posts. The older draft was immediately visible. Cancelling deletion preserved the edit and returned focus to More. Student reading and publication rules are unchanged.

## 2026-12-26 Teacher Calendar readability and date selection

[Calendar intent](../docs/guidance/ui/changes/calendar-planning.md#teacher-calendar) now records the Upcoming and Earlier choice before editing a date, readable populated weekends and a complete previous day on phone List when space allows. Keep direct chip moves, Toronto deadlines and the student read-only view. Local checks cover sample schedules, keyboard focus, touch, confirmation, Undo and rejected writes.

## 2026-12-27 — Reduce calendar bundle overhead and group related releases

Separated Ontario holidays from routine calendar imports and shared UTC helpers. Local production builds estimated 433 kB → 215 kB of first-load JS on teacher Calendar. Preserve Toronto dates and all class-day rules. The promotion workflow groups compatible, authorized work already underway and keeps urgent, security and migration releases separate.

## 2026-12-27 — Lower Pika build memory

Use the Next.js Webpack build worker so the compiler exits before type checking and page generation. In protected Basic previews, peak used memory sampled during the warm build fell from 6.2 to 4.5 GiB. Both reached Ready in about 153 seconds. The eight-core comparison took 136 seconds. Keep lint, type checks, image tracing and runtime settings intact. Revisit the machine size if memory pressure returns.

## 2026-12-27 — Teacher Today design and phasing

Recorded the proposed [teacher Today intent](../docs/guidance/ui/changes/teacher-today.md) and [six-phase plan](../docs/plans/teacher-today.md). The first step is a gated, read-only home across authorized classes. Teaching periods, shared Blueprint content and section delivery are separate concerns. The source review and prototype walkthroughs inform the plan. Product implementation and local app validation remain future work.

## 2026-12-27 — Teacher Today phase 1

Implemented an optional read-only teacher home behind PIKA_TEACHER_TODAY_ENABLED (default off). Reuse existing records, keep preferences per teacher and resume only safe tabs. Verified with synthetic local data and Playwright on desktop and phone. A named lesson opens Calendar, Daily remains one tap away, and assignments and tests open their workspaces. No timetable inference, schema changes or release. See the Teacher Today intent and plan for later phases.

## 2026-12-27 — Calendar Markdown term boundaries

Fixed a one-day shift during weekday export by using date-only arithmetic throughout. Verified the [Calendar task](../docs/guidance/ui/changes/calendar-planning.md) against local Supabase in a Toronto browser. The first and last lessons, a weekday edit and an existing weekend lesson survived save and reload. Tested spring and autumn transitions. No change to the import rules or stored dates. Teacher Today phase 1 merged in #2042 and remains gated.

## 2026-12-27 — Teacher Today period preview

Added a [development-only preview](../docs/guidance/ui/changes/teacher-today.md) behind PIKA_TODAY_PERIODS_PREVIEW and the teacher Today flag. A teacher can group authorized classrooms and choose short hours for the Toronto day. Settings stay in this browser. Desktop and phone checks with local synthetic data covered split periods, equal times, navigation, exceptions, malformed preferences and no API writes. Keep attendance separate. Cross-device persistence and shared operations remain future decisions.

## 2026-12-27 — Cross-device teacher timetable

Added account schedules behind both teacher Today and PIKA_TEACHER_TIMETABLE_ENABLED with [intent and recovery behavior](../docs/guidance/ui/changes/teacher-today.md). Apply migration 360 before enabling. The device preview stays separate. Tested a local 001–360 replay, independent desktop and phone sessions, stale saves, unavailable storage, access denials, and retaining a cleared revision. No attendance changes or hosted migrations. The PR builds on the Today preview in #2044.

## 2026-12-28 — Teacher Today live period

Added gated, current-period attendance and inline existing-lesson editing to the account timetable. [Intent](../docs/guidance/ui/changes/teacher-today.md) and [plan](../docs/plans/teacher-today.md) cover the separate room saves, confirmation and rollout. Checked a synthetic split group in local desktop and phone browsers with manual attendance and simulated Bara responses. Review added migration 361 for a conditional update using Calendar’s owner transaction. Require 360 and 361 before enabling the live flag. No deployment.

## 2026-12-28 — Teacher Calendar and Week planning

Added month navigation, weekly phone agendas and a shared empty-weekend preference to [Calendar](../docs/guidance/ui/changes/calendar-planning.md) and [Today](../docs/guidance/ui/changes/teacher-today.md). The [plan](../docs/plans/teacher-today.md) keeps each day and section independent. Verified split periods, lesson conflicts, date moves and Undo with synthetic local classes. Apply migration 362 before enabling Week lesson writes. Production unchanged.

## 2026-12-28 — Today and Calendar production release

[Production preview](https://github.com/codepetca/pika/actions/runs/52397252739) found 360–362 on reviewed main `ded8533d0`. The owner approved the complete set. [One production apply](https://github.com/codepetca/pika/actions/runs/52400532302) returned applied-verified with all 362 versions. Read-only checks confirmed timetable RLS, service-only privileges, owner and revision guards and separate Day and Week date checks. [Release #2048](https://github.com/codepetca/pika/pull/2048) deployed production `d4fc7fec6` with teacher Today, Week and saved timetables. Verified Vercel alias, login redirect and anonymous teacher API denials with no-store.

Owner also approved live periods. Stage live activation after the [lesson navigation guard](../docs/guidance/ui/changes/teacher-today.md) ships. Local synthetic split-period testing on a wide light and phone dark screen confirmed Calendar warns for unsaved changes and a pending save, with normal navigation after save or cancellation. Disable the Live flag first for live-only rollback. Keep the additive schema.

## 2026-12-28 — Teacher Follow up and school email preparation

[Day and classroom intent](../docs/guidance/ui/changes/teacher-today.md#follow-up) covers classroom and reason filters, unique students, individual guardian review and copy-only email drafts. Teachers explicitly record contact after sending elsewhere and can undo it. A fresh local migration replay, isolated grants, generated types and actual browser flows with synthetic classes verified selection, contact and access boundaries. Reopening a seven-student draft in a second browser after one submission reduced it to six recipients. No email was sent.

[Rollout](../docs/plans/teacher-today.md#follow-up-implementation-contract) needs separate production migration 363 and the teacher Follow up flag. Historical missed tests are not inferred. No production change in this PR.

## 2026-12-29 — Calendar month shading

Teacher and student Grid alternate two backgrounds by calendar month. List and Today keep their treatments. Checked the September–October split and December–January rollover with synthetic lessons in both themes on desktop and mobile. See [Calendar planning](../docs/guidance/ui/changes/calendar-planning.md).

## 2026-12-29 — Share a lesson across sections

[Week](../docs/guidance/ui/changes/teacher-today.md#offer-a-selective-lesson-update) and [Calendar](../docs/guidance/ui/changes/calendar-planning.md#offer-a-selective-lesson-update) offer an explicit per-section update after a confirmed linked edit. Compare and adjust local differences, dismiss, or undo against the returned revision. Calendar waits for the final edit and save. Reuse the guarded Week writer. Migration 364 advances revisions for changes including Blueprint rewrites. Apply it before release. No provider calls.

Synthetic local browser checks covered both directions, unrelated same-title lessons, independent dates, preserved exit tickets, dismissals, conflicts and Undo on desktop and phone. Checked the Week writer, student denial and other-teacher denial. Keep comparisons and Undo across rotation, end offers on Calendar departure and protect ambiguous edits and uncertain writes.

## 2026-12-29 — Verify restored lesson revisions

The shared lesson database check now verifies that restoring content advances the revision and preserves every other field. Member visibility is compared against that verified owner row. Reproduced the stale timestamp expectation on an isolated replay through migration 364, then passed the corrected read contract, Week writer and revision guard.

## 2026-12-29 Paper grading request diagnostics

Added a default-off [per-answer request diagnostic](../docs/guidance/paper-dispatch-watch.md) for handwriting reads, grading, retries, fallback and failed transport. Only numeric counters and a threshold flag are emitted. The four targeted suites passed 259 mocked tests covering concurrency, the outbound stop, fallback parity and unavailable logging. No live providers or activation.

## 2026-12-29 Daily paper suggestion review thresholds

Added a [default-off owner and shared demand check](../docs/guidance/paper-usage-windows.md) for fresh paper grading claims. Migration 365 and the service-only observer leave authorization, cache reads and provider decisions intact. Verified full isolated replay, permissions, generated types, rollback checks and 111 mocked route and observer tests. Twenty concurrent attempts on one lease counted once. Thirty-six unique claims across three synthetic rooms counted 24 and 12 by owner, unchanged on replay. Deployment and activation remain separate decisions.

## 2026-12-29 Classwork grading and reviewed returns

Teacher [Classwork](../docs/guidance/ui/changes/teacher-screen-intent.md#classwork-list) prioritizes the combined inbox, switches to a graded return count and shows Toronto deadlines separately. The inbox opens a filtered selection with eligible AI grading. The return dialog stages rubric and feedback edits until a revision-checked return. Migration 366 adds the guarded owner RPC and rollback contract. Publication to production and production migration application remain separate.

## 2026-12-29 — AI resource attribution

Restricted grading diagnostics to fixed labels and counters, added opt-in paired handwriting measurements and a [private operator snapshot](../docs/guidance/ai-resource-attribution.md) with test batch deduplication. Synthetic grading and PostgreSQL checks covered privacy, failed reads, conflicting provenance and the classroom remainder. No provider, admission or production changes.

## 2026-12-29 Shared assignment editing

Added [opt-in section edits](../docs/guidance/ui/changes/teacher-screen-intent.md#shared-assignment-edits) for posted assignments with matching Blueprint lineage. Preserve section dates, private edits and submission history. A protected section can receive a separate private follow-up. Verified migration 367 on an isolated replay, rollback and grants checks, desktop and phone edits, a submission during review and student access. Production migration and deployment are separate.

## 2026-12-30 Classwork action snapshots

Refreshed the eight teacher Pattern Lab contract snapshots for the [Classwork actions](../docs/guidance/ui/changes/teacher-screen-intent.md#classwork-list) example after reviewing its 156-pixel addition. The screenshot and [review before returning](../docs/guidance/ui/changes/teacher-screen-intent.md#review-before-returning) flows passed on macOS and Linux ARM64 in both themes at desktop and mobile sizes. Comparison settings are unchanged.

## 2026-12-30 Preserve assignment editor focus

Reproduced the delayed title focus failure in the shared assignment editor with a controlled timer. Limit initial title focus to an untouched dialog so a teacher’s instruction selection survives a delayed preview. On an external replacement, reset the old control once and respect subsequent input. Retire any old preview before resetting and wait for the editable title after loading. Verified 80 component tests and 16 editor retirement browser cases across both themes, both motion settings and both viewport sizes.

## 2026-12-30 Public billing recovery

- Added fixed billing help links on Login and in notices. Non-teachers reaching billing get generic help before configuration checks. No new billing permissions or provider actions.
- Verified 51 focused cases, UI and design policy, plus synthetic signed-out, teacher and student journeys on disposable local 001–366. [Support rehearsal](../docs/guidance/billing-recovery.md) and named coverage still gate sales.

## 2026-12-30 — Shared assignments and reviewed returns in production

The owner approved the Pika-only migration credential renewal and migrations 365–367. The credential expires March 30, 2027. The [preview](https://github.com/codepetca/pika/actions/runs/52777067292) at reviewed main `a00d2c0fc` matched the complete pending set. [One apply](https://github.com/codepetca/pika/actions/runs/52777376784) verified history through 367. Read-only checks confirmed all six routine bodies, execution privileges, security modes and the restricted paper counter table, unique index and lease column.

[Release #2078](https://github.com/codepetca/pika/pull/2078) passed [CI](https://github.com/codepetca/pika/actions/runs/52777768211) and shipped #2060, #2061, [reviewed returns](../docs/guidance/ui/changes/teacher-screen-intent.md#review-before-returning) and [shared assignment edits](../docs/guidance/ui/changes/teacher-screen-intent.md#shared-assignment-edits). No paper flags changed. Vercel served production `cbe8aadb1` at pika.codepet.ca. Login returned 200. Signed-out sharing returned 401 with no-store. The existing return route rejected signed-out POSTs with 401 and only an error. It uses public, max-age=0, must-revalidate on that response. No live grading or student writes were exercised.

Recovery must retain the reviewed grade return handler, its validation and migrations 365–367. Reverting to `b5a96c08b` could return old marks because that handler ignores edits and revisions from newer browser tabs. Prefer a forward fix. Verify ordinary and reviewed returns, including stale revisions, before serving a recovery build.

## 2026-12-30 Reduce teacher test results transfer

The legacy results route retains its owner join and skips handouts, grading references and redundant response fields on refresh. In a local 30-learner fixture with a handout and references, database response bodies fell from 173,168 to 112,495 bytes. All 34 paired outcomes matched, including the unchanged contextual workflow and access failures. No timing, admission, grading or schema changes.

## 2026-12-30 — Product intent and Today pilot

Added [product and role intent](../docs/product-intent.md) and mapped [Today](../docs/guidance/ui/changes/teacher-today.md) from Day through Week, live teaching, scheduling and Follow up. Focused checks suggest related notes. Workflow tests validate the index and local links. Review the approved decision or unchanged rationale and evidence in each product PR. Pinned attendance controls remain a proposal. No application or deployment change.

## 2026-12-30 Review daily paper demand

Added a private [operator report](../docs/guidance/paper-usage-windows.md#check-todays-totals-privately) over migration 365. Count owners above the review limit once across classrooms and keep shared demand separate. Missing and inconsistent readings cannot establish recovery. The socket-only contract covers thresholds, Toronto rollover, incomplete evidence and application role rejection. Observation remains off pending separate approval.

## 2026-12-30 — Today split-class attendance

Approved [one continuous roster](../docs/guidance/ui/changes/teacher-today.md#split-class-attendance) with pinned classroom shortcuts, Done and aligned P/L/A totals. Verified jumping, marking, correcting and reopening with two local 14-student sections. Browser coverage includes both themes and both layouts. Manual saves used local Supabase. Bara remains simulated.

## 2026-12-30 AI report batch checks

Grouped identical test grading records before attributing requests. Verified matching counters in five synthetic workloads with 14,400 records each and no temporary writes in the revised PostgreSQL 17 runs. Tested conflicting models, oversized batches, incomplete tokens and lock recovery. Reporting stays manual and paper observation remains off.

## 2026-12-30 Verify attribution after billing help

Reconciled AI usage attribution with main through billing recovery. Preserve separate approval for observation, provider actions and production. Retained request counts exclude overwritten work and cannot establish a bill.

## 2026-12-30 AI reporting integration (#2057)
- Reconciled the journal with main through #2083 and checked every feature file against the prior review. Paper diagnostics remain off by default.

## 2026-12-30 — Today Week planning

Updated [Plan the week](../docs/guidance/ui/changes/teacher-today.md#plan-the-week) for the two-week desktop grid and pinned phone dates. Reproduced Wednesday opening below the fold, checked both themes and exercised a P3 lesson save and restore with P5 unchanged on local Supabase. Browser coverage includes keyboard jumps, the move dialog and weekend visibility.

## 2026-12-30 — Teacher Follow up review

Updated [Follow up](../docs/guidance/ui/changes/teacher-today.md#follow-up) in Today and classroom entry. Show distinct overlapping concerns first, keep recent contacts separate and use full filter labels on phones. Local synthetic review covered all 32 students, selection of 31 eligible contacts, P3 filtering and single-recipient email preparation without sending. Added browser checks for scope, empty results and keyboard navigation.

## 2026-12-30 — School email and screen intent

Updated [Prepare email](../docs/guidance/ui/changes/teacher-today.md#prepare-email) with field-level copy feedback, Save draft, recipient changes and manual recovery. Sending and recording contact remain separate. Expanded [screen intent](../docs/guidance/ui/screen-intent.md#before-editing) hints across indexed tasks, including mixed changes with missing routes. Check the actual task and role before changing a screen.

## 2026-12-30 — Guard overlapping nightly summaries

Added opt-in classroom and date claims in migration 368. Check the source before dispatch and again on save. Keep uncertain requests pending for [operator review](../docs/guidance/nightly-summary-recovery.md#optional-protection-against-overlapping-work). The switch remains off by default. No schedule, access, production or provider change.

## 2026-12-30 — Teaching periods and attendance hours

Updated [Today](../docs/guidance/ui/changes/teacher-today.md#account-timetable), [attendance hours](../docs/guidance/ui/changes/teacher-screen-intent.md#attendance-schedule-dialog) and [location](../docs/guidance/ui/changes/attendance-schedules-rooms.md#attendance-location). Kept one-day choices separate from reusable schedules and immediate room changes. Connected the dialog, picker and poster to the intent workflow. Verified split classes, setup, draft return and room recovery with synthetic data, including 17 targeted browser cases and local desktop and phone views. No change to Bara transport or student flows.

## 2026-12-31 — Verification throughput

On codex/verification-speed, added independently controlled mixed and full light-browser comparisons with serial and both shard receipts. Preserved the complete test selection, restored the focused cloud plan format for UI edits and added Git conflict checks. Warm the synthetic account-menu fixture before concurrent login. Eight local desktop/mobile cases passed without retries. See [rollout and checks](../docs/dev-workflow.md#light-browser-matrix) and the reviewed PR for hosted evidence.

## 2026-12-31 — Verify AI attribution with the updated CI workflow

On codex/ai-resource-attribution, retained the four earlier handoffs and all ten reviewed feature files when merging main b0e01782a. Recheck grading and privacy against the updated browser and CI workflow. Paper observation stays disabled and provider holds remain in place.

## 2026-12-31 — Browser interaction readiness

On codex/verification-browser-readiness, wait for the hydrated menu before opening Week and for native Calendar reading-region scroll completion before reversing direction. All 20 targeted light and dark browser cases passed locally with retries disabled. Preserve all assertions and use the mixed CI comparison before wider rollout.

## 2026-12-31 — Browser fixture startup

On codex/verification-fixture-startup, compile synthetic Grades and teacher clipboard HTML before the matching light browser workers start. Repeated cold compilation delayed navigation and concurrent requests in both hosted comparisons. Verify warmup selection against the actual serial and sharded test lists and keep browser requests, timeouts, retries and assertions unchanged.
