# Calendar planning

## Offer a selective lesson update

**Teacher decision, 2026-12-29.** Reuse the [Week sharing interaction](./teacher-today.md#offer-a-selective-lesson-update) after a confirmed single-date edit in teacher Calendar. Place the shared strip under the toolbar above the workspace. Wait until editing ends and the latest matching save is confirmed, in either order. Starting another edit or navigating ends the offer. Leaving the Calendar tab preserves the source save and dismisses sharing, including when a response arrives after leaving. New, blank, deleted, unlinked and bulk Markdown edits do not offer sharing. Students are unaffected.

**Try without hints.** In synthetic linked classrooms, edit an existing lesson in both list and grid, finish editing and find the related offer. Compare a target with its own edits, preserve its exit ticket, update and undo. Dismiss another target. Repeat on desktop and phone in light and dark with delayed saves, failure and conflict. This is an acceptance task, not a QA result.

**Reuse decision.** Reuse the Week strip, Button, IconButton, DialogPanel and FormField. Extend Calendar's single-date edit lifecycle and save completion. Create no global setting or separate source editor.

## Teacher Calendar

Bulk Markdown uses inclusive calendar dates independent of time zone, and weekday lessons and blank days round-trip on their original dates.

Agreed 2026-12-26. Find today's lesson, see what comes next and reschedule work where it appears. Desktop Grid keeps the current week in context with readable titles and a tinted Today. List leads on phones, skipping empty weekends while retaining Today and days with activity. Respect an explicit view choice. Surface one Add lesson at the next unplanned class.

On entry to teacher List or tapping Today, anchor the current week at the top of the agenda. Keep the teacher's scroll position if they start browsing while work loads.

On desktop, give a weekend column enough room to identify work when it contains a lesson or a dated item. Keep an empty weekend column narrow. Widening both weekends must still leave weekday titles readable. In teacher Grid, wrap lesson text and chip titles when the day column has room. Narrow columns show the first lesson line and compact chips. Keep the full lesson available in List and in the editor. This refines the [earlier Grid truncation guidance](./calendar-term-list-grid.md) for teachers.

More → Move date starts with a choice. Show the next five dated assignments and tests from today in Toronto, with full titles and dates. Keep more items and earlier work one tap away. If all work is in the past, start with the most recent. Never preselect an item from this menu. Selecting a row opens its date field. Going back returns to the chosen row. A chip's context menu or Shift+F10 opens that item's date directly.

Open a chip to visit its workspace. Drag an assignment or test to a highlighted date, or use Move date without dragging. Keep other chips stationary. A change edits the original record. Preserve Toronto due time, release, publication and access. Reject deadlines before a scheduled release, even while the assignment is a draft. Confirm shortened published deadlines and changes affecting existing late counts. Show the target day during a drag. Touch dragging stays within visible dates. Use More → Move date for longer jumps or keyboard access. Acknowledge routine saves with Undo when the original date is still eligible. Recheck the original date, student activity and submission count at save time. Explain a restriction or failed save and keep the authoritative date.

**Try without hints** — Find today's plan, fill the next empty class, give students until Friday for a lab and move a closed test to Monday. Check Classwork and Tests, then reverse the last change. Try an earlier deadline that would make a submission late and back out. Find Saturday's deadline with the sidebar open. On a phone, find the current week and reschedule a test without dragging when older assignments exist.

### Month navigation and weekly phone agenda

**Role and goal** — Teacher, Calendar. Navigate between months and find the current week or a dated lesson and work item without losing context. This is proposed planning intent.

**Decisions** — Provide previous and next month, Today, Grid, List and More. Today anchors the current week in the grid. The teacher agenda presents a week at a time in date order, anchored to the current week on entry and Today. Show assignment and test chips including drafts and full due times in America/Toronto. In a narrow teacher Grid, use a compact icon with an accessible title that includes the item title, time and draft status. More → Show empty weekends is stored in teacher-scoped localStorage, defaulting on for desktop and off for phone when no preference exists. An explicit preference overrides those defaults. Never hide today or a weekend with classes or work. Keep empty weekends narrow on desktop and compact on mobile when shown. Use the [alternating month backgrounds](./calendar-term-list-grid.md) across the whole Grid, including weekends. Teacher Grid uses inline month cues, sticky weekday headings and month navigation.

**Try without hints** — From a different month, find the current week and a draft due on a weekend, then move it within its own classroom without changing its due time or publication. Repeat on a phone using the date picker and keyboard. Check empty, populated, loading, failure, confirmation and undo states, focus return and blocked storage.

## Student Calendar

Agreed 2026-12-26. See the same dates for visible work. Use the same [month shading](./calendar-term-list-grid.md) as teachers so students can spot a change of month within a week. Planning is read-only. A test date may be visible before the test appears in Tests and never grants access.

**Try without hints** — Check when the lab is due and whether the upcoming test can be started. Verify the teacher's changes after refreshing.

## Change brief

Reference the approved December Calendar comparison, Daily Today treatment, Tests publication picker and Pattern Lab Calendar, selection and dialog controls. Verify both roles on desktop and mobile, light and dark. Inspect empty, populated, focus, edit, drag, cancel, confirmation, success, undo and failure states. Review keyboard alternatives, Escape, focus return and scroll gestures. Lesson moves, material moves and announcement moves stay in phase 2.

| Need | Existing candidate | Decision | Reason |
|---|---|---|---|
| View choice | SegmentedControl | reuse | Preserve Grid and List |
| Date context | LessonCalendar and LessonDayCell | extend | Anchor the term and highlight the destination |
| Date selection and confirmation | DialogPanel, Input and Button | reuse | Match the Tests date editor |
| Choose work | Move date dialog and Announcements rows | extend | Show full names before entering a new date |
| Move a chip | Existing assignment and test buttons | extend | Keep direct navigation with optional teacher-only moves |
| Navigation and weekly agenda | Calendar, Today, `@/ui` controls and Lucide | extend | Keep familiar navigation and accessible date-first planning |

Use semantic theme tokens, keyboard access and 44px targets for the proposed controls.
