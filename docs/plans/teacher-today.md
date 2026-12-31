# Teacher Today engineering plan

The [Today intent](../guidance/ui/changes/teacher-today.md) owns the current
experience. The original 2026-12-27 plan below includes historical constraints,
later implementation contracts and future possibilities. Its phase numbers
describe Today development. They do not track the intent workflow rollout or
authorize implementation or release. All examples are synthetic.

## Implementation references

[Release #2048](https://github.com/codepetca/pika/pull/2048) included Day,
Week and saved timetables. For the scope of subsequent decisions see the
[live lesson navigation guard](https://github.com/codepetca/pika/pull/2049),
[Follow up](https://github.com/codepetca/pika/pull/2051) and
[selective lesson updates](https://github.com/codepetca/pika/pull/2054).
Check release records and the relevant server gates for availability.
A merge alone does not establish activation.

## Guiding principle

The teacher manages the classroom. Pika manages the relationships. Enter information once anywhere. Calendar, Daily, Classwork, Tests and Today reflect the same underlying authorized records where relevant, without routine sync, required lesson completion or duplicate maintenance. A Calendar due date change updates the assignment without publishing it. Scheduled or assumed delivery stays distinct from confirmed delivery.

Ask only about consequential decisions. A local edit stands alone. An optional, dismissible offer to apply it elsewhere requires an explicit choice and existing safeguards. AI, Course Plan maintenance and Blueprint reconciliation are optional and stay out of the daily path. At term end, teachers can select reusable changes.

An unaided teacher changes an unpublished assignment's due date in Calendar, then finds the updated date in Classwork and Daily without entering it again. The assignment remains unpublished. The teacher dismisses an offer to apply the change elsewhere and the other section remains unchanged.

**Single-entry acceptance** — In the applicable write phases, synthetic tests and an unaided teacher check verify that one authorized edit reaches each relevant view, preserves publication state and leaves unselected sections unchanged. No routine sync, lesson completion or duplicate entry is needed. Phase 1 remains read-only.

## Outcome and boundaries

Give teachers an optional, calm view across their classes. Before class, show periods and preparation by time. During class, show the current period and then the next. After class, show follow-ups. Place secondary work under More. Preserve classroom workflows, unsaved edits and exam protections. Students see no change.

The same header on desktop and phone has a labelled Today and Classrooms switch. Today uses a sun and Classrooms a school icon. Remember each teacher's selected home and each classroom tab. The logo returns to the selected home, and an unavailable tab falls back safely to Daily. The classroom header offers a sun and labelled Today shortcut on phones too.

People in separate sections may meet in the same teaching period. Separately, sections in different periods may share curriculum and move at different paces. Establish each relationship explicitly. Alignment means working toward shared outcomes, with room for different timing and intentional buffers.

## Foundation at the time of the proposal

The [classrooms page](../../src/app/classrooms/page.tsx) distinguishes owned and joined classrooms and routes between contextual and legacy paths. The [teacher index](../../src/app/classrooms/TeacherClassroomsIndex.tsx) opens classroom Daily. [AppHeader](../../src/components/AppHeader.tsx) contains the current logo, mobile layout and exam mode behavior. These are starting points, not proof that the proposed navigation exists.

[Contextual lesson plan reads](../../src/lib/server/contextual-lesson-plan-read.ts) have distinct authorization and visibility paths. [Migration 022](../../supabase/migrations/022_lesson_plans.sql) establishes dated lesson plans, and [migration 125](../../supabase/migrations/125_ordered_lesson_plan_mutations.sql) supports ordered client mutations. A single class/date row and client sequence cannot express the proposed delivery history. [Classroom Blueprint source](../../src/lib/server/classroom-blueprint-source.ts) and [Blueprint proposals](../../src/lib/server/course-blueprint-proposals.ts) project dated plans into an ordered reusable template. That projection is not a record of confirmed delivery.

Use existing [class-day logic](../../src/lib/class-days.ts), [scheduling helpers](../../src/lib/scheduling.ts), [calendar safeguards](../guidance/contextual-calendar-writes.md), [identity and versioning](../guidance/course-blueprint-identity-versioning.md) and [package rules](../guidance/course-blueprint-packages.md). Toronto time governs class days and deadlines. Missing lineage, schedules and delivery evidence remain unknown.

## Phases and acceptance

### 1. Read-only Today and navigation

Propose a gated teacher-only vertical slice with a scoped server loader. Resolve the actor and authorize every target through the applicable service access path, including contextual and legacy cases. Never substitute ownership for contextual authorization or leak joined enrollments, rosters or inaccessible classrooms. Isolate preferences by account and fail closed when identity or access is uncertain.

Return only authorized classroom identifiers, display labels, relevant period or class-day information, minimal work summaries and deep links needed for the visible window. Bound the date window and target count, batch reads without a query loop per classroom, and measure both query count and latency using synthetic fixtures. Show loading, empty, unavailable and partial states honestly. With class days but no times, show class-day work without inventing a current period. With no reliable schedule, say so and link to existing workflows.

Keep Today read-only. Remember home and tab choices per teacher, guard unsaved edits and exam navigation, and restore Classrooms when the gate is off. Deep links open existing Daily, calendar and relevant work flows.

**Acceptance — Safe daily navigation.** Synthetic tests cover owned and joined access, denied targets, account switches, partial failures, no writes, query bounds, Toronto midnight and daylight saving. Desktop and phone checks show correct ordering, safe tab restoration, labelled controls and unchanged student behavior.

### 2. Teaching periods and work in context

Propose explicit teacher timetable or session relationships for people meeting together, independent of shared curriculum. Optional named schedules and date exceptions may describe changing days. Do not infer a group from a title or matching time. Attendance entitlement and live Bara are not prerequisites. Preserve the separate [attendance schedule guidance](../guidance/pika-attendance-scheduling-v1.md).

Within a period, show preparation and existing actions for each authorized target. A shared attendance entry may route to separate section operations and show separate counts. Preserve each roster, authorize each target, report partial failure clearly and allow retry of failed targets without repeating successful work.

**Acceptance — Accurate period context.** Tests cover split periods, unrelated sections with matching times, schedule exceptions, unavailable attendance and a denied or failed target. A teacher can reach existing actions without confusing rosters.

### 3. Teacher Week planning

Propose a teacher-only Week view behind the Today flag, independent of live-period and timetable flags. Day remains the default. Navigate by week across a two-week calendar grouped by period, retaining a separate row per classroom. Lead with dates on phones. Reuse Calendar, Today, `@/ui` controls, Lucide and semantic theme tokens. Support keyboard operation and 44px targets.

More → Show empty weekends uses teacher-scoped localStorage with desktop on and phone off as defaults when no preference exists. Never hide today or weekends with classes or work. Shade empty weekends and keep them narrow on desktop and compact on mobile when shown. Handle unavailable storage without blocking planning.

Use authenticated `GET /api/teacher/today/week` for authorized bounded reads and `PUT /api/teacher/today/week/lesson` for direct lesson creation or edits on an in-term class day. Require explicit Save and guard the write with the exact revision `362_teacher_week_lesson.sql`. Recheck authorization and revision on save and preserve the draft on failure or conflict. No migration execution is authorized by this plan.

Move assignments and tests within their own classroom using drag or the chip date picker. Reuse Calendar safeguards for authorization, Toronto due times, release, publication, access, confirmation, conflicts and safe undo. Show draft chips. Do not add carryover, propagation, completion tracking, AI prompts, separate maintenance or student changes in this slice.

**Acceptance — Planning with control.** Synthetic checks cover authorized and denied reads and writes, in-term class days, stale revisions, failed saves, draft preservation, cross-class rejection, due times and existing move safeguards. Check two-week navigation, separate classroom rows, desktop and phone defaults, stored preferences, unavailable storage and weekends with today, classes or work. Exercise keyboard alternatives, focus return and empty, loading, partial, success, conflict and failure states. An unaided teacher finds a date, saves one lesson and moves work without changing another classroom.

### 4. Shared curriculum and selective changes

**Approved narrow interaction, 2026-12-29.** Implement the teacher-only [Week](../guidance/ui/changes/teacher-today.md#offer-a-selective-lesson-update) and [Calendar](../guidance/ui/changes/calendar-planning.md#offer-a-selective-lesson-update) offer after a confirmed changed existing linked lesson. Each server-verified target is independent. Apply requires an exact match to the source before text. Divergent text requires editable comparison. Dismissal writes nothing. An update can be undone only against the returned revision. Show preview and write failures truthfully and preserve drafts. No bulk changes, inferred links, automatic propagation or AI. Verify synthetic delayed and stale saves, authorization, conflict, target revision, failure, keyboard, desktop and phone in both themes. The remaining phase text below is historic broader planning, not a claim that it shipped.

Match existing lessons by the same source Blueprint, immutable version and lesson artifact. Both classrooms must be active, owned by the teacher, have Calendar available and have overlapping terms. Both lessons need an in-term class day and Markdown that round-trips. Offer only target dates from today onward in Toronto. Unlinked or legacy entries stay local. A matching title or shared period alone never implies a link.

Recheck the source and target on each request. The existing Week writer guards the target revision in its transaction. This is a copy of the reviewed text, so a later edit to the source does not follow it. Reuse that guarded write for Undo. Apply migration 364 before deploying sharing. It advances the lesson revision when a writer such as Blueprint reapplication changes lesson content or identity without advancing the timestamp. That makes stale Apply and Undo attempts fail inside the Week transaction. Existing records require no backfill. No provider call or change to the Blueprint or Course Plan is needed.

**Shared assignments.** Use the [Classwork editor](../guidance/ui/changes/teacher-screen-intent.md#shared-assignment-edits) wherever the teacher opens a posted assignment. Match active, owned, overlapping sections with Classwork available through the same immutable Blueprint version and assignment artifact. Offer explicit inclusion for reusable content only. Review divergent copies and keep each deadline and publication state local. Recheck saved edits, ownership, revisions and submission history in one transaction. If students have submitted, offer a separate private follow-up in that section. There is no recurring link to maintain or automatic change to a Blueprint, Course Plan or test. Apply migration 367 before deploying this editor.

Compare sections using a common immutable Blueprint base, source Artifact IDs, reusable projections and each section's edits. Show legacy or missing lineage as unknown and require review of conflicts. Respect authority, package compatibility and unrelated Draft changes.

Existing Version-to-classroom proposals and classroom-to-Draft proposals serve different directions. A future section-to-section selective patch needs its own preview and contract. It must not blindly broadcast or carry dates across sections. Scope each change to chosen targets. One confirmation may cover explicitly selected targets when permitted, after every target is revalidated. Use an atomic write or reject the batch before any write if atomicity cannot be guaranteed. Never silently partially write.

**Acceptance — Deliberate propagation.** Tests cover common and divergent bases, legacy identity, unrelated Draft edits, incompatible packages, revoked access and a stale target. The preview names all targets and changes, and an invalid target produces no silent partial update.

### 5. Deterministic risk, then optional AI

Build reviewable capacity and prerequisite rules before optional AI. A synthetic period 3 has 75 minutes left before a fixed Friday test. Two required lessons need 50 and 40 minutes, so 90 required minutes exceed capacity by 15 and merit an amber suggestion. An intentionally free 15-minute buffer elsewhere is available only if the teacher chooses to use it. Unknown duration or an unverified prerequisite produces an unknown state, not a confident risk. Teachers can inspect and correct prerequisite evidence.

When work fits, stay quiet. In the last available buffer, a subtle suggestion may be dismissed with one tap. Remember dismissal using meaningful facts such as section, relevant lesson identities and revisions, remaining capacity, fixed deadline and prerequisite state. Do not use timestamps as the key. Resurface only when those facts materially change. Keep my plan is always available.

A preview might move period 3 to 20 minutes of review and 55 of lab while period 5 retains its 75-minute lab. Show the outcome and affected dates, confirm before a change and offer safe Undo. Proactive suggestions can be disabled independently of on-demand help. Later opt-in AI is suggestion-only, uses minimal approved inputs and makes no automatic mutations or silent changes. Feedback after delivery does not establish student mastery.

**Acceptance — Explainable intervention.** Tests cover fitting work, last-buffer dismissal, the 75-versus-90 risk, fixed dates, unknowns, meaningful resurface changes, preview and Undo. Verify no automatic date, publication or grade changes.

### 6. Term-end reconciliation

Group many section differences for teacher review. Exclude delivery-only deviations by default and let the teacher select intended reusable changes. Reconcile into one editable Blueprint Draft, preserving unrelated Draft work, then deliberately create an immutable Version for new sections. Course Plan remains the broad overview. Calendar can show confirmed delivery alongside plans. A scheduled or assumed lesson alone does not establish what was taught. Do not rewrite past section history.

**Acceptance — Reusable outcomes with history intact.** Tests cover grouped changes, excluded delivery-only differences, conflicting and unrelated Draft edits, immutable Version creation and unchanged historical records.

Assessment regrading, submissions, attempts, returned grades and answer mapping need a separate protection design and are deferred.

## Validation and rollout

Use synthetic fixtures throughout. Before each phase, run focused unit, API and role checks, plus desktop and phone flows for affected screens. Observe unaided teachers finding the current class, returning to an edit, comparing sections and declining a suggestion. Record outcomes separately from automated results.

Release each phase behind an appropriate teacher-only gate after local verification and review. Monitor availability, latency and partial failures without recording classroom content. Turning off the first gate restores Classrooms. Write phases require their own rollback and data recovery plan. Main risks are misleading schedule fallbacks, incorrect grouping, lost edits, stale changes, excess reads and unintended cross-section effects. Explicit unknowns, proven lineage, navigation guards, bounded queries and revision checks address them.

### Follow up implementation contract

Approved for implementation 2026-12-28; no deployment is authorized. The
[screen intent](../guidance/ui/changes/teacher-today.md#follow-up) governs the
teacher experience. Both `PIKA_TEACHER_TODAY_ENABLED` and the separate
`PIKA_TEACHER_FOLLOW_UP_ENABLED` server flag must be enabled; each defaults off.
Disabling Follow up removes its entry points and denies its API while retaining
drafts and contacts for a later authorized re-enable. Do not use URLs, browser
storage or logs for teacher or student data.

Apply migration 363 through the separately authorized manual production
migration procedure before enabling the feature. Its facts RPC and draft and
contact tables are service-only; verify grants and migration state before
enabling application access. Disabling the feature is the application rollback;
schema rollback and deletion of saved data need their own review and authority.

Every request authenticates the teacher, validates strict bounded input and
resolves currently authorized active classrooms. The facts RPC supplies active
enrollments and facts, while the server applies normalized tab visibility and
the canonical gradebook result, including overrides. A missing or failed room
is reported as incomplete rather than treated as no concerns. Recheck actor,
ownership, enrollment, reason and target immediately before releasing contact
addresses or writing. The browser receives no guardian array and no address in
summary or list responses. Group targets are student-only, deduplicated by
case-insensitive address, and derived from matching classroom enrollments.

Saved drafts are teacher-scoped and revision-fenced. Bind each original target
to an opaque server-calculated identity derived from its enrollment, recipient
address and, for guardians, roster identity. Reopening may remove targets whose
authorization or reasons no longer apply, but never add or retarget one. Do not
return personalized draft text after its target identity changes. Contact
writes use a replay-safe batch ID and an atomic revision-fenced mark-and-consume RPC; Undo is scoped to that teacher and batch. Fetch final authorization and recipient facts after gradebook work. Summary reads at most 301 metadata-only drafts and displays the newest 300.
Enrollment deletion removes drafts containing that enrollment and related contacts. Copying and saving never write contact history. Keep drafts and edits after
transient failures and report conflicts without overwriting another revision.

Follow up contacts, drafts and test access records stay private to the teacher.
Exclude them from classroom archives, imports, GradeX and Blueprints. Deleting
an enrollment removes its contacts and test access records. A trigger deletes
drafts that target the removed enrollment. Deleting a test removes its access
records.

Acceptance requires synthetic role and access tests, filtered-selection and
grade-boundary tests, guardian ambiguity and identity-change tests, draft
revision and batch replay tests, clipboard failures and race checks. Verify the
UI on teacher desktop and phone in both themes, including unaided tasks; check
that students, archived classrooms, exams and Week are unchanged.

### Account timetable consumer

Both `PIKA_TEACHER_TODAY_ENABLED` and `PIKA_TEACHER_TIMETABLE_ENABLED` must be true on the server; both default off. Account persistence supersedes the independent development-only device preview without reading or migrating its data. The consumer sends the current teacher UUID in `X-Pika-Teacher` on GET and PUT, validates the revision and configuration, and sends the Toronto agenda date with each revision-fenced save. Reads refresh on mount and foreground return, without replacing an open draft. Failed reads leave the agenda usable; failed writes retain the draft, and a conflict requires explicit reload. Clearing removes visible entries; hidden assignments remain saved until accessible again. Expired date overrides are normalized to null. Server authorization, endpoint behavior, integration and visual acceptance remain separate checks.


Apply uses the separate strict `{action: 'apply', revision, date, schedule}` request, with a non-null revision and no configuration. Full edits and clear retain `{revision, config, date}`. Both return the filtered snapshot. A stale Toronto day, including rollover before the write, is HTTP 412; a stale revision is HTTP 409 and requires explicit reload. The client bounds GET and PUT lifetimes, blocks opening while reading or retrying, and drains queued foreground refreshes after the current operation and dialog finish. At midnight an open draft defers the router refresh: saving hours uses the current Toronto date and removes an expired override, while yesterday's Apply is disabled with a close-to-refresh message. Configurations retain hidden classroom assignments across archive and unarchive even when those rooms are omitted from the visible response. Verify the server's strict contracts, rollover fence and hidden-class preservation separately in integration.

Account revisions are opaque lowercase SHA-256 tokens over the stored revision and sorted visible assigned room IDs. A changed visibility projection conflicts before classroom validation; updates still use the stored UUID for compare-and-swap. An unchanged visible group retains its hidden members through rename or retiming; changed groups leave hidden members at their original hours. Full edits preserve the normalized saved day choice, clearing a short choice only when no merged short hours remain. Only Apply selects a day.

Account recovery. Only HTTP 412 from a dated Apply blocks Apply as a stale day. A full edit or clear receiving HTTP 412 keeps its draft and retries with the same revision and current Toronto date. Editing remains available after a stale Apply. If a timetable read includes an assigned classroom missing from the current Today page, block editing and writes and retain any draft. Show “Classrooms changed.” and offer “Refresh Today” as an explicit full-page refresh.

### Current live-period slice

Account timetable users may receive inline current-period attendance and Calendar lesson editing when the additional server flag `PIKA_TEACHER_LIVE_PERIOD_ENABLED=true` is enabled. Both flags and teacher Today admission remain required; the device preview stays read-only. Existing per-room operations and safeguards remain authoritative. Delivery history, shared edits and rollout are outside this slice. The current-period action opens separate room rosters; completion is shown only when confirmed by the existing attendance state. Editing requires an existing available lesson and Calendar access, uses Calendar save and conflict handling, and blocks stale-day writes. Open actions defer refresh without discarding drafts or interrupting pending operations. Upcoming single-room periods show the room, hours and lesson; multi-room periods retain their group name. Today reads one roster per visible section. Guarded `PUT /api/teacher/today/lesson` uses service-only migration 361 to check owner, current Toronto day, lesson ID and `updated_at` in the Calendar transaction; conflict reload handles concurrent changes. Migrations 360 and 361 are required before enabling. The flag defaults off; disable it to roll back. This document grants no rollout authority. Synthetic local desktop and phone verification covered a split class, failures and simulated Bara responses; it did not use the live service.
