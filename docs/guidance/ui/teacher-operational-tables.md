---
status: stable
scope: teacher operational work surfaces
approved_reference: Attendance table rhythm and selected Test grading actions
approved_on: 2026-08-27
executable_owners:
  - src/components/teacher-work-surface/TeacherWorkSurfaceContextBar.tsx
  - src/components/teacher-work-surface/TeacherWorkSurfaceTableFrame.tsx
  - src/ui/DataTable.tsx
reference_surface:
  - src/app/classrooms/[classroomId]/TeacherAttendanceTab.tsx
  - src/app/classrooms/[classroomId]/TeacherTestsTab.tsx
---

# Teacher Operational Tables

This is the stable composition for scan-heavy teacher sections that combine an
active scope, sortable rows, status triage, and optional batch actions.
Attendance is the approved density, column, and scrolling reference. The
selected Test grading roster is the approved action-scope and selection
reference. Reuse the combined design language; do not copy either feature's
domain states or business logic.

## Migration direction

`TeacherWorkSurfaceContextBar` is the target top-control composition for
teacher pages as they are refreshed. Existing uses of
`TeacherWorkSurfaceActionBar` are transitional: do not add new uses, and when a
consuming page is materially updated, replace it with the context bar when the
adoption checklist below fits. Migrate one page or coherent workflow at a time
so its responsive hierarchy, scroll behavior, and interaction states can be
visually verified; do not perform an unreviewed mechanical replacement across
unrelated surfaces.

## Product hierarchy

Use one compact row directly above the table:

1. **Leading information:** quiet state or scope detail. It has no fill, border,
   hover treatment, or button-like weight.
2. **Centered actions:** the active scope control and only its immediate
   workflow commands. The elevated cluster is mathematically centered and is
   the obvious place to act.
3. **Trailing utilities:** low-priority utilities only. Icon-menu triggers use
   the ghost treatment so they blend into the surrounding surface until hover
   or focus. Row-derived totals do not belong here.

In selected Test and Assignment workspaces, the leading assessment title is an
edit control: reuse the ghost `Button` to open the existing editor, with the
same edit restrictions as the More actions menu. Keep its title truncation,
44px target, and visible keyboard focus. This specific control does not change
the quiet treatment of other leading information.

The table begins immediately below this row. Avoid an empty spacer, a second
summary row, or permanent top chrome. On narrow screens, preserve the centered
scope/actions and condense edge information. On phones the selected Test
workspace places the title, publication and More above the centered controls.

## Table anatomy

- Use the tight teacher density from `DataTable`.
- Put selection first only when selected rows feed real batch actions.
- Separate First and Last for people tables so both can sort independently.
  [Daily](./changes/teacher-screen-intent.md#daily-attendance) combines them.
  Show the current name field in the heading. Tap to switch between first
  and last name, always A–Z. Remember the field and keep it out of More.
- Follow identity with only the metadata needed for scanning. Secondary
  metadata may hide on narrow screens.
- Keep Status trailing so its header controls explain the state marks below.
- Use `SortableHeaderCell` for sortable columns and its shared resize behavior
  for adjustable data columns. Persist widths with a feature-owned key when
  repeated use justifies it.
- Keep status cells concise. Color needs an accessible name, tooltip, icon, or
  other non-color carrier, and compact color marks need a semantic boundary
  that remains visible against default, hovered, and selected row surfaces in
  both themes.
- For a mutually exclusive inline status group, keep inactive choices available
  but visually subordinate. The selected choice combines domain color with its
  semantic pressed state and a non-color boundary such as a ring or outline;
  do not rely on color or opacity alone.
- A compact visible status mark may sit inside a larger interaction target. Keep
  the shared 44px target and focus treatment for headers and ordinary controls.
  Daily uses 44px row targets on phones and compact 32px targets on desktop.
  Keep accessible names, tooltips, keyboard operation and visible focus.
  Include P, L or A inside each selected mark and the corresponding count.

Daily provides the column and sorting rhythm. Attendance provides the approved
density and table composition. Selected Test grading provides the approved
global, selection-aware, and row-action composition.

## Status-count sorting

Use numbered status chips in the Status header when all of the following are
true:

- each chip maps directly to a meaningful row state
- teachers benefit from bringing that state to the top
- the set is small enough to remain legible without wrapping
- counts describe the currently displayed rows

Each chip is a button with a descriptive accessible name, a 44px target, a
visible pressed state, and a tooltip. Activating it prioritizes matching rows;
feature-owned tie breakers should keep ordering predictable. Column sorting
clears the active status priority, and activating another chip replaces it.

Count chips use colored fills and numbers. Daily adds P, L or A so the
status is clear without color.
Keep contextual tooltips and accessible names so the status and count remain
identifiable on hover and keyboard focus. Use the domain's approved colors.

Do not add a chip for every internal state. Omit neutral or incomplete states
when they are not a teacher triage target, as Attendance does for Unmarked.
Do not repeat the same counts in the context row.

## Long-list, selection, and action scope

- Keep the context row outside the internal table scroller.
- Keep the table header sticky inside that scroller so columns and status-sort
  controls remain visible.
- Let only rows pass beneath the sticky header. Do not insert an
  `overflow-hidden` ancestor between it and the intended scroller.
- Keep global scope commands stable when rows are selected.
- Use one selected-count menu in the centered cluster. In Tests it replaces
  the submission fraction only while students are checked.
- Keep the menu limited to feature-owned actions that truly apply to the
  selection. Do not duplicate global commands or add a clear-selection item.
- Apply immediate, reversible row state changes inline with a non-color state
  carrier. Do not require confirmation for each row toggle.
- Confirm broad global state changes and destructive actions. For costly or
  overwrite-capable actions, ask for the meaningful scope at execution time.
- `TeacherSelectionBar` remains legacy compatibility with no current production
  owner. Operational tables use the centered menu and do not add
  bottom selection clearance.

## Executable composition

```tsx
<TeacherWorkSurfaceContextBar
  ariaLabel="Work controls"
  context={quietInformation}
  primary={scopeAndImmediateActions}
  actions={utilities}
/>

<TeacherWorkSurfaceTableFrame>
  <DataTable density="tight">
    {/* sticky sortable header and feature-owned rows */}
  </DataTable>
</TeacherWorkSurfaceTableFrame>
```

The shared components own layout, responsive hierarchy, and scroll containment.
The feature-owned action cluster owns command placement and, when applicable,
selected-count context.
Features own labels, dates, statuses, semantic status colors, row data,
comparisons, column limits, loading, permissions, commands, and mutations.

## Adoption checklist

Adopt this composition only when all required answers are yes:

1. Is the surface a teacher workflow optimized for scanning rows?
2. Is there one meaningful active scope, such as a date, range, collection, or
   selected work item?
3. Can primary actions be distinguished from quiet information?
4. Do sortable columns or status prioritization help teachers find work?
5. If rows are selectable, do they lead to real batch actions?

If the first two answers are no, use the ordinary summary, workspace, or
authoring patterns instead. Status chips and selection are optional even when
the overall composition fits.

## Action targets

A highlighted row is the current context. Only checked rows count toward
**Student actions**. In Tests, hide this menu until a row is checked. With checks
its label shows the count, such as **2 selected**. Roster can offer a separate
menu named for the highlighted student while there are no checks. Confirm
removal against the exact target shown. Gradebook and Classwork show the active
student in their details pane. The [Test access menu](./changes/teacher-screen-intent.md#test-workspace)
always shows its scope, even when some students are checked.

See the [teacher screen guide](./changes/teacher-screen-guide.md) for the
screens, implementation owners and verification sequence.

## Section mappings

| Section/state | Centered action focus | Table adaptation | Status-chip rule |
| --- | --- | --- | --- |
| Daily with QR Attendance | Keep date, joined QR and time, and More on one row. Preserve the time button's accessible name when only the clock fits. | Sortable Student with optional ID, marks, Undo for overrides, log preview and scan time. On phones show scan time under the name and a checkmark for completed logs before the marks. Leave unwritten logs blank at every width. | P/L/A counts sort the roster. Unmarked has no button. Scheduled or closed classrooms retain the stable classroom QR with server-side scan eligibility. |
| Daily with Pika Manual Attendance | Keep date, time and More together. Attendance from log and class-wide commands live in More. | Same Student, marks, Undo and log treatment. Omit QR and scan evidence. | Attendance from log derives Present from a completed Pika log when enabled. Otherwise students start Unmarked. Teachers can undo overrides in either mode. |
| Classwork operational list | Active collection, range, or selected assignment plus immediate commands | Title or student identity, relevant dates/metadata, Status | Use only for a small set of row states teachers actively triage |
| Tests summary | Active filter/scope and immediate create or management command | Test title, availability, response metadata, Status | Use only when counts map to visible test rows |
| Selected Test grading roster | Access menu beside submission progress or selected-count actions | Name, Access, Status, Score, Seen, Exits, Away | Prioritize Submitted or Returned from Status. Review exits from the roster |

These mappings define hierarchy, not final feature requirements. Before each
adoption, inspect the existing workflow, name its row states, and verify the
desktop/mobile, light/dark, default, sorted, scrolled, selected, empty, loading,
and error states that materially change.

## Must not add

- a second summary row beneath the context bar
- status totals duplicated outside the Status header
- informational chips that resemble actions
- a bottom selection toolbar or permanent clearance for one in new work
- selection replacing or hiding global scope commands
- confirmation for immediate reversible row toggles
- a generic data-grid owner that absorbs feature business logic
- Attendance-specific colors or statuses in another domain without semantic
  justification
