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

## 2026-12-23 — Simplify teacher test actions

Removed Settings from the split test editor and its Pattern Lab example. Draft Preview and Publish share a row. Delete Test stays in workspace actions. Return explains visibility and flags selected students with ungraded responses. No change to student access or saved Markdown. Added teacher intent notes and regression coverage.

Restored the approved two-column test layout in the local teacher app and Pattern Lab. Write derives the list from question prompts, with a phone picker and a separate Add question menu. Markdown uses the whole width. References open above the footer with search for longer lists. Save feedback, Preview and publication stay in the footer. Kept named phone icons, T for Format, the circled-star maximum and the attached shaded question count with no slash. Empty sample solutions expand on request. Shared survey header unchanged. See docs/guidance/ui/changes/teacher-screen-intent.md#test-actions.

Made Add question a full-width tinted button below the question list and gave the phone plus the same outline and fill. Publish retains primary emphasis.

Reconciled #2000 with #2001. The two branches archived identical session text under different batch markers. Kept the marker on main and both authoring notes.

## 2026-12-23 — Teacher assignment drafts and preview

Classwork uses one column for new and reopened unscheduled drafts. Requirements and Publish stay in the footer. Preview shows the current title, Toronto deadline, formatted instructions and a read-only Turn in list when requested. Scheduled and posted controls stay separate. Matched the test reference removal icon to Requirements. Updated teacher intent, Pattern Lab and draft interaction tests. No persistence changes.

## 2026-12-23 Student assignment workspace comparison

Local design exploration from 059cd5fb3 in codex/student-assignment-workspace. Added draft student screen intent for inline instructions, grouped uploads and on-demand history. Captured the actual classroom with a sample student and simulated assignment reads, no submission or persistence testing. Playwright passed at 1152, 390 and 320 in both themes, including keyboard toggles and preservation of typed work. UI and design policies passed. Evidence in the calibration folder under authoring-comparison/student-workspace/compare.html. Awaiting design feedback before implementation review.

## 2026-12-23 Student Turn in disclosure

Owner agreed to the local workspace direction. Turn in can fold after validation, keeps the completed count, and reopens for review or replacement. Incomplete or failed uploads remain visible. Updated student intent. All 24 checklist tests and both design policies passed. Classroom Playwright probes using mock file requests covered keyboard, retained response, failure recovery and replacement at 320, 390 and 1152 px in light and dark. Screens in the student-workspace calibration folder. Prototype only.

## 2026-12-23 Student Classwork assignment workspace

Replaced the first-open dialog with inline instructions in the student editor. Keep the Toronto deadline and submission controls above the work. Offer history on demand and preserve returned status. Use the same disclosure for completed attachments as for instructions. Attachment changes and errors remain visible, including overlapping replacements. Added coverage for draft continuity, submission actions, long instructions, keyboard use and mobile history. No persistence or submission policy changes.

## 2026-12-23 Student test workspace and teacher preview

Keep the resizable References panel pinned on desktop whenever a test has references. Only narrow screens offer open and close controls. Use the same layout in teacher preview. Students can filter questions by completion and review flags, jump to missing answers and review flagged work in a single confirmation. Recorded both roles' intent. Component checks cover keyboard navigation, draft retention and submission. Browser checks cover long tests, references and exam-mode focus. The calibration captures use synthetic test data.

## 2026-12-23 — Clarify Gradebook visibility

- Keep “Show Grades tab to class” visible beside the shared switch when a teacher selects an individual student. Recorded the class-wide effect and a phone walkthrough in teacher screen intent. Added checks for both switch states, saving and student changes. Grade access and returned work are unchanged.

## 2026-12-24 — Fit Gradebook controls on one row

- Show Average, Median and Reveal Grades on desktop. On phones keep the audience icon and class-wide accessible name beside the student picker, percentage button and More. Updated teacher intent and browser checks for a single row at 320 pixels.

## 2026-12-24 — Keep Daily attendance actions together

- Teachers can mark attendance next to a sortable student name. More keeps first and last name sorting and optional IDs. Show log completion and scan evidence in narrow rosters, including beside the open log inspector. Updated teacher intent, table guidance and Pattern Lab. Verified 96 component and 44 browser cases with local sample data and simulated QR responses.

## 2026-12-24 — Remember the teacher’s Daily name order

- Daily keeps the signed-in teacher’s choice of name and direction across classes in this browser. More groups the two choices under Sort by. Student restores the saved order after a temporary sort and otherwise reverses it. Updated the Daily intent and Pattern Lab example. Verified local teacher and student views, keyboard access in a short viewport, 124 component tests and 20 Daily browser cases.

## 2026-12-24 Daily alphabetical name switch and log cells
- Leave missing logs visually blank. Keep the accessible status, desktop previews and compact completion checks.
- Tap the name heading to alternate first and last name A–Z. Remember the field per teacher in this browser and ignore legacy directions. Removed name choices from More and aligned the Daily example and intent.
- Checked the local classroom, mobile and desktop in both themes, keyboard navigation, reloads and temporary sorts. No changes to attendance data or Bara.

## 2026-12-24 Student Daily Log save feedback
- Promoted #1997 through #2008 in #2009 and verified production c724c1ffe and the public login page.
- Student Daily now reserves Saved for confirmed text. Empty logs stay quiet and pending changes, failed clears and retry actions remain visible. Added the Daily Log intent and regression checks. The writing layout and autosave logic are unchanged.

## 2026-12-24 Student Daily writing field

Student Daily keeps the dated, outlined editor inline with the lesson. Past logs opens beneath the editor on phones. Both layouts label the current lesson Today and earlier lessons by date. [Intent and first-tap task](../docs/guidance/ui/changes/student-screen-intent.md#daily-log). Exercise field-edge focus, autosave recovery and separate history controls in the local classroom.

## 2026-12-24 Student Classwork views

[Classwork intent](../docs/guidance/ui/changes/student-screen-intent.md#classwork-list) puts unfinished work in deadline order by default. View also offers the newest-first feed and remembers each student's choice across classes in this browser. Check Toronto midnight, compact materials, returned work, keyboard focus and reload in both themes.

## 2026-12-24 Student Tests list

[Up next](../docs/guidance/ui/changes/student-screen-intent.md#tests-list) puts open tests and individual make-ups ahead of today's locked tests. Test history keeps submitted, returned and closed rows compact. The visible list refreshes access without starting an attempt. Check Toronto midnight, keyboard return, touch and individual overrides.

## 2026-12-25 Teacher Tests list

[Tests list intent](../docs/guidance/ui/changes/teacher-screen-intent.md#tests-list) distinguishes whole-class access, individual make-ups and future publication. Teachers can open the workspace from the title, count or badge and still preview separately. Check a make-up beside a class test, scheduled publication at Toronto midnight, and pending statistics on phones.

## 2026-12-25 Teacher Classwork assessment symbols

Recorded the [shared assessment symbols](../DESIGN.md#assessment-status-symbols) and [Classwork list task](../docs/guidance/ui/changes/teacher-screen-intent.md#classwork-list). Checked the local teacher list, the sample prototype and Pattern Lab. The current list counts work awaiting return, so it cannot distinguish an empty inbox from an assignment with no submissions. The new counts remain a design target.

## 2026-12-25 Teacher Classwork participation and next actions

Implemented the [teacher Classwork list](../docs/guidance/ui/changes/teacher-screen-intent.md#classwork-list) with shared symbols, separate participation and grading queues, and a refresh on return from grading. Migration 358 adds an owner summary alongside v1. The existing awaiting-return metric and student list remain intact. Verified local phone and expanded desktop layouts, loading and retry, and the disposable database progress contract. Production migration and promotion remain separate.

## 2026-12-25 Teacher archive recovery

[Archive intent](../docs/guidance/ui/changes/teacher-screen-intent.md#archived-classrooms). Reject unreadable lists before caching. Keep check-only recovery beside the classroom until status is confirmed. Synthetic component and desktop/mobile browser checks covered lookup after a failed refresh without a second restore. Local only. No database or production changes.

## 2026-12-25 Archive recovery browser rehearsal

Added an [isolated local browser rehearsal](../docs/guidance/classroom-lifecycle-archives.md#non-production-recovery-rehearsal) for a lost restore response, a read-only status check, preserved graded work and student access through explicit unarchive. Match the visual assertion to the confirmation that the classroom stays archived and no data is removed.

## 2026-12-25 Teacher Classwork production rollout

The [preview](https://github.com/codepetca/pika/actions/runs/51794490626) identified only migration 358 from [reviewed main](https://github.com/codepetca/pika/commit/480e4c8e0de02c11418c57c4d9cc199dad645a5d). The [production rollout](https://github.com/codepetca/pika/actions/runs/51806777870) applied 358 once and verified history 001–358. Read-only checks matched the v2 owner summary body to the reviewed SQL, confirmed service role access, denied anonymous and authenticated execution, checked rejection of a missing owner and confirmed v1 remains installed.

[Production PR #2019](https://github.com/codepetca/pika/pull/2019) shipped #2013–#2017 at [973ea4648](https://github.com/codepetca/pika/commit/973ea4648166ffaa29bafe268cdba5e641c04e68). Hosting reported success for that commit. The public login page served the new deployment and its JavaScript bundle returned HTTP 200. Classroom recovery #2018 remains on main.

## 2026-12-25 — Teacher assignment grading

Added [assignment grading intent](../docs/guidance/ui/changes/teacher-screen-intent.md#assignment-grading), group review and counted AI grading. Reuse Classwork classification, preserve the open response after a save and keep manual checkboxes separate. Protect group creation against stale, missing and blank work. Blank rubric cells autosave as draft values. No migration.

Verified the signed-in local teacher route with controlled mixed submissions across desktop and phone, including the resubmission warning and manual selection. The experience matrix covers cancellation, returning to the roster and exact selected recipients. Used mocked grading requests without running a model or returning work to students.

## 2026-12-25 Read archived Classwork without editing

[Archived Classwork](../docs/guidance/ui/changes/teacher-screen-intent.md#archived-classrooms) now explains when students regain access. Unreleased assignments open in the existing preview. The local browser rehearsal checks that viewing a draft avoids authoring requests, rejects direct authoring access, and preserves both assignments and the graded submission until the teacher unarchives the classroom.

## 2026-12-26 Teacher test workspace and exit review

- Kept the per-student access switches, named the access scope and added submission progress. Mixed rosters initially show open students first. Checked rows reveal batch actions.
- Added a session-only exit review dialog. New increases remain pending until explicitly reviewed for each student. Earlier totals stay visible. No changes to detection, grades or storage. The incident timeline remains deferred.
- Updated teacher screen intent, table guidance and coverage for make-ups, sorting, polling and review. Checked the local teacher workspace at desktop and phone widths with both themes.

## 2026-12-26 — Classroom onboarding

Made classroom creation explicit on empty teaching lists and reused code entry
on empty student and join-only homes. Added code correction while keeping retry
and code-only intent. One mounted invitation submits once even under effect
replay. A late result cannot overwrite a different invitation or redirect it.

The 92 component checks and four live home fixture scenarios passed. Chromium
with synthetic accounts and a disposable local database covered creation, roster
denial, wrong-code recovery, joining and repeat access with one enrollment.
The test configured the class code, enrollment and roster directly. Reviewed
both roles at desktop and mobile widths in light and dark. No access policy,
schema, deployment or live classroom changes.

## 2026-12-26 Teacher exit review spacing

Kept each summary directly under the student's name in Test exits, matching Earlier. Mark reviewed spans the name and summary while preserving its tap target. Updated the teacher intent and checked long names and narrow phones in the local app.

## 2026-12-26 Teacher exit review groups

Separated students with whitespace and added a single divider between To review and Earlier. Shortened the reminder and hid it for empty reports. Updated teacher intent and checked both groups and single groups in the local app on desktop and mobile.

## 2026-12-26 Teacher exit review cards

Made each pending student card a single checkmark action, with read-only Earlier cards. Updated intent and browser coverage. Checked card taps, keyboard focus, dismissal and review on desktop and mobile in the local app.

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

## 2026-12-27 — Teacher Today period preview

Added a [development-only preview](../docs/guidance/ui/changes/teacher-today.md) behind PIKA_TODAY_PERIODS_PREVIEW and the teacher Today flag. A teacher can group authorized classrooms and choose short hours for the Toronto day. Settings stay in this browser. Desktop and phone checks with local synthetic data covered split periods, equal times, navigation, exceptions, malformed preferences and no API writes. Keep attendance separate. Cross-device persistence and shared operations remain future decisions.

## 2026-12-27 — Cross-device teacher timetable

Added account schedules behind both teacher Today and PIKA_TEACHER_TIMETABLE_ENABLED with [intent and recovery behavior](../docs/guidance/ui/changes/teacher-today.md). Apply migration 360 before enabling. The device preview stays separate. Tested a local 001–360 replay, independent desktop and phone sessions, stale saves, unavailable storage, access denials, and retaining a cleared revision. No attendance changes or hosted migrations. The PR builds on the Today preview in #2044.
