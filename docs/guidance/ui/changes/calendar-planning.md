# Calendar planning

## Teacher Calendar

Agreed 2026-12-26. Find today's lesson, see what comes next and reschedule work where it appears. Desktop Grid keeps the current week in context with readable titles and a tinted Today. List leads on phones, skipping empty weekends while retaining Today and days with activity. Respect an explicit view choice. Surface one Add lesson at the next unplanned class.

In teacher Grid, wrap lesson text and chip titles when the day column has room. Narrow columns show the first lesson line and compact chips. Keep the full lesson available in List and in the editor. This refines the [earlier Grid truncation guidance](./calendar-term-list-grid.md) for teachers.

Open a chip to visit its workspace. Drag an assignment or test to a highlighted date, or use Move date without dragging. Keep other chips stationary. A change edits the original record. Preserve Toronto due time, release, publication and access. Reject deadlines before a scheduled release, even while the assignment is a draft. Confirm shortened published deadlines and changes affecting existing late counts. Show the target day during a drag. Touch dragging stays within visible dates. Use More → Move date for longer jumps or keyboard access. Acknowledge routine saves with Undo when the original date is still eligible. Recheck the original date, student activity and submission count at save time. Explain a restriction or failed save and keep the authoritative date.

**Try without hints** — Find today's plan, fill the next empty class, give students until Friday for a lab and move a closed test to Monday. Check Classwork and Tests, then reverse the last change. Try an earlier deadline that would make a submission late and back out.

## Student Calendar

Agreed 2026-12-26. See the same dates for visible work. Planning is read-only. A test date may be visible before the test appears in Tests and never grants access.

**Try without hints** — Check when the lab is due and whether the upcoming test can be started. Verify the teacher's changes after refreshing.

## Change brief

Reference the approved December Calendar comparison, Daily Today treatment, Tests publication picker and Pattern Lab Calendar, selection and dialog controls. Verify both roles on desktop and mobile, light and dark. Inspect empty, populated, focus, edit, drag, cancel, confirmation, success, undo and failure states. Review keyboard alternatives, Escape, focus return and scroll gestures. Lesson moves, material moves and announcement moves stay in phase 2.

| Need | Existing candidate | Decision | Reason |
|---|---|---|---|
| View choice | SegmentedControl | reuse | Preserve Grid and List |
| Date context | LessonCalendar and LessonDayCell | extend | Anchor the term and highlight the destination |
| Date selection and confirmation | DialogPanel, Input and Button | reuse | Match the Tests date editor |
| Move a chip | Existing assignment and test buttons | extend | Keep direct navigation with optional teacher-only moves |
