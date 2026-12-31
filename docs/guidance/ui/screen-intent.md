# Screen intent

Use this index whenever you work on a page, tab or modal, including small fixes.
Start with [product and role intent](../../product-intent.md) and the
[design authority](../../../DESIGN.md#authority-model). Follow the applicable
[stable rules](stable.md) and family guidance, then the feature and task below.
For Today, read the [overview](changes/teacher-today.md) before its child sections.
Other surfaces can keep using their existing notes as they migrate.

## Find the task

| Role | Surface | Task |
|---|---|---|
| Teacher or member | Classrooms → Active | [Start or join a class](./changes/classroom-onboarding.md#teaching-and-joining-from-classrooms) |
| Student or member | Classrooms → Join | [Enter a classroom code](./changes/classroom-onboarding.md#student-code-entry) |
| Invite recipient | Join → Error | [Correct a code](./changes/classroom-onboarding.md#join-recovery) |
| Signed-out customer | Login and billing notices | [Find billing support](./changes/billing-help.md#finding-support) |
| Any visitor | Billing help | [Request help after losing account access](./changes/billing-help.md#requesting-help) |
| Student | Daily → Daily Log | [Write today’s log and tell whether it saved](./changes/student-screen-intent.md#daily-log) |
| Student | Classwork | [Find the next task or the latest post](./changes/student-screen-intent.md#classwork-list) |
| Student | Classwork → Assignment | [Read the task and begin work](./changes/student-screen-intent.md#assignment-workspace) |
| Student | Tests → List | [Find an open test or check past work](./changes/student-screen-intent.md#tests-list) |
| Student | Tests → Take a test | [Answer, review and submit](./changes/student-screen-intent.md#test-attempt) |
| Teacher | Today and classroom navigation | [Find and resume the day](./changes/teacher-today.md#find-and-resume-the-day) |
| Teacher | Today → Timetable and schedule | [Group classes and set a short day](./changes/teacher-today.md#account-timetable) |
| Teacher | Today → Day → Live period | [Teach the current period](./changes/teacher-today.md#live-period) |
| Teacher | Today → Live period → Attendance | [Mark separate rosters in one period](./changes/teacher-today.md#split-class-attendance) |
| Teacher | Today → Live period → Lesson | [Change one lesson safely](./changes/teacher-today.md#edit-the-current-lesson) |
| Teacher | Today → Week | [Plan two weeks across classrooms](./changes/teacher-today.md#plan-the-week) |
| Teacher | Today or classroom → Follow up | [Review concerns and prepare a private reminder](./changes/teacher-today.md#follow-up) |
| Teacher | Follow up → Email | [Prepare and resume a private draft](./changes/teacher-today.md#prepare-email) |
| Teacher | Today → Planning (future) | [Adjust one section and compare](./changes/teacher-today.md#adjust-a-plan) |
| Teacher | Today Week → related lesson | [Offer a selective lesson update](./changes/teacher-today.md#offer-a-selective-lesson-update) |
| Teacher | Classrooms → Archived | [Check recovery without reopening student access](./changes/teacher-screen-intent.md#archived-classrooms) |
| Teacher | Announcements | [Resume a draft, check the next release or revise a post](./changes/teacher-screen-intent.md#announcements) |
| Teacher | Classwork | [Find work to review or return](./changes/teacher-screen-intent.md#classwork-list) |
| Teacher | Classwork → Assignment | [Review a group or choose students to grade](./changes/teacher-screen-intent.md#assignment-grading) |
| Teacher | Classwork → Return | [Check recipients and edit marks and feedback](./changes/teacher-screen-intent.md#review-before-returning) |
| Teacher | Classwork → New Assignment | [Write or paste instructions and check the draft](./changes/teacher-screen-intent.md#new-assignment) |
| Teacher | Classwork → Edit assignment | [Choose a linked section or draft a follow-up](./changes/teacher-screen-intent.md#shared-assignment-edits) |
| Teacher | Tests → List | [Distinguish class access, make-ups and publication](./changes/teacher-screen-intent.md#tests-list) |
| Teacher | Tests → Selected test | [Check access and submissions](./changes/teacher-screen-intent.md#test-workspace) |
| Teacher | Tests → Selected test → Review | [Review new and earlier exits](./changes/teacher-screen-intent.md#test-exits) |
| Teacher | Tests → Test editor | [Revise one question and check the test draft](./changes/teacher-screen-intent.md#test-editor) |
| Teacher | Gradebook → Visibility | [Control Grades tab visibility for the whole class](./changes/teacher-screen-intent.md#gradebook-visibility) |
| Teacher | Calendar → Move date | [Plan and reschedule class work](./changes/calendar-planning.md#teacher-calendar) |
| Teacher | Calendar → related lesson | [Offer a selective lesson update](./changes/calendar-planning.md#offer-a-selective-lesson-update) |
| Student | Calendar | [Check dates and availability](./changes/calendar-planning.md#student-calendar) |
| Teacher | Daily → Attendance | [Identify a student, mark attendance and check the log](./changes/teacher-screen-intent.md#daily-attendance) |
| Teacher | Daily or live attendance → Attendance hours | [Set regular hours and change one date](./changes/teacher-screen-intent.md#attendance-schedule-dialog) |
| Teacher | Attendance hours → Location | [Change the room, undo or print a poster](./changes/attendance-schedules-rooms.md#attendance-location) |
| Teacher | Tests → Authoring | [Write questions, manage references and check a draft before publishing](./changes/teacher-screen-intent.md#test-actions) |
| Teacher | Tests → Return work | [Check what students will see](./changes/teacher-screen-intent.md#return-test-work) |

## Before editing

For a path hint, run `node scripts/intent-context.mjs src/app/classrooms/TeacherTodayAttendance.tsx`
with the files you plan to change. The focused check also reports hints for
the actual diff, including its dry run. Hints cover known implemented tasks across
the index and identify unmapped UI paths even in a mixed diff. Shared controls
require checking their callers; a route can cover only part of a screen. Hints
are advisory, not an exhaustive inventory or proof of conformance. Future
proposals are not binding decisions.

1. Identify each affected role and task. Check the page and any changed modal.
   A modal can share its parent's note when they serve the same goal. Give a
   distinct decision its own section. For shared controls, check the affected
   workflows without creating a note for each button.
2. Read the feature purpose and the linked section with its parent headings. If missing, search the UI guidance by task and
   surface, including earlier names. Link an existing note or add a short
   section to the relevant file under `changes/` and index it above.
   Introduce notes as screens are touched. In read-only reviews, report gaps.
3. Link the section in the [change brief](./change-brief.md). Compare the
   proposed change with the intent. Preserve the user's decisions and flag
   conflicting proposals for discussion before changing direction.

## What to record

Keep each note short. Use the existing feature file and headings when possible.
Give each indexed task a unique, stable heading and a relative Markdown link.
When adding or moving a screen, check the focused preview and update
`scripts/intent-context.mjs` when a useful task route is missing. Keep routes
specific to the affected task and check their links and headings.
Keep proposals separate from the dated decisions. Use the PR for verification.
Include the role, surface and date of the decision.

- **Goal** — What is the person trying to do when they arrive?
- **Hierarchy** — What action or state should be obvious immediately? What can
  stay secondary? What costly mistake should be easy to avoid?
- **Rationale** — Why does that priority matter? Label assumptions and open
  design choices separately from agreed intent. Follow [UI guidance](./README.md)
  for stable patterns.
- **Try without hints** — Give a realistic starting situation and an observable
  outcome. Leave out button names and click instructions.

## Before handing off

Run the task in the local app with the relevant sample role. Inspect the first
view before interacting. Compare the visible choices, feedback and outcome with
the note. Record any detour, ambiguity or missing evidence. Keep automated
outcomes distinct from observations of an unaided person.

Update the note in the same change when the agreed goal, hierarchy, rationale
or task changes. Date the decision and keep the index links current. If the
implementation misses the goal, fix it within scope or flag the gap. Never
rewrite the goal just to match the screen.

For each task, report the note link, `created`, `updated` or `unchanged`, and the
verification result or limitation in the PR or handoff. Leave accurate notes
untouched for cosmetic fixes. Keep run-specific results in the handoff.
