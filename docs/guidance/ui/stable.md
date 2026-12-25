# Stable UI Guidance

These are the stable cross-cutting UI rules for the current governed slices.

Use these by default for new work.

For teacher assignments and teacher tests, also read:

- [`docs/guidance/ui/teacher-work-surfaces.md`](/docs/guidance/ui/teacher-work-surfaces.md)
- [`docs/guidance/ui/audit-teacher-work-surfaces.md`](/docs/guidance/ui/audit-teacher-work-surfaces.md)

This file handles shared foundation rules. The teacher work-surface canon handles that family’s composition and promotion lifecycle.

## Stable Rules

### 1. App code uses semantic tokens, not raw theme switching

- Use semantic surface, border, and text tokens in app code.
- Keep `dark:` classes inside `src/ui/` or other documented exceptions only.
- Favor tokens such as `bg-page`, `bg-surface`, `bg-surface-panel`, `border-border`, `border-border-strong`, `text-text-default`, and `text-text-muted`.

Source grounding:

- [`DESIGN.md`](/DESIGN.md)
- [`src/ui/README.md`](/src/ui/README.md)
- Current classroom surfaces use these tokens heavily.

### 1a. Portable foundations and raw values stay governed

- Use the host-neutral typography, focus, motion, page-width, density,
  minimum-target, layer-responsibility, and scrim variables in
  `src/styles/tokens.css` through their Tailwind aliases or canonical owners.
- Do not add a raw colour, arbitrary spacing value, or raw `z-index` merely
  because a similar value already exists. Existing values are registered
  migration or content-owned evidence, not precedent.
- When a raw value is genuinely required, update
  `scripts/design-value-exceptions.json` with the owning migration phase and
  reason. The exact fingerprint must change in the same review.
- Enforcement covers Tailwind arbitrary syntax, literal inline styles, and
  CSS/SCSS declarations. `src/styles/tokens.css` is excluded because it is the
  canonical semantic-value definition boundary; its consumers and contrast
  pairs remain governed.
- A named layer token describes responsibility, not relative importance.
  Feature-local sticky layers remain contained; document-level overlays use the
  shared owner.

Source grounding:

- [`src/styles/tokens.css`](/src/styles/tokens.css)
- [`tailwind.config.ts`](/tailwind.config.ts)
- [`scripts/check-design-policy.ts`](/scripts/check-design-policy.ts)
- [`scripts/design-value-exceptions.json`](/scripts/design-value-exceptions.json)

### 2. Base controls come from `@/ui`

- Import primitives from `@/ui`, not from feature-local component paths.
- Wrap labeled form controls in `FormField`.
- Reuse `Button`, `Card`, dialogs, and other primitives before inventing feature-local base controls.
- Preserve the shared 44px target and `focus-visible` treatment instead of shrinking controls with feature-local height classes.
- Let `FormField` own label, required, hint, error, and description wiring; callers may provide an `id` or existing `aria-describedby`, which the primitive preserves.

Source grounding:

- [`src/ui/README.md`](/src/ui/README.md)
- [`DESIGN.md`](/DESIGN.md)
- [`src/components/AssignmentForm.tsx`](/src/components/AssignmentForm.tsx)

### 3. Classroom pages preserve the shared shell

- Classroom work stays inside the shared classroom shell rather than inventing standalone page layouts.
- Keep app framing borderless: headers, sidebars, section boundaries, and workspace panels use surface tones and spacing. Preserve control borders, selection indicators, table rules, status treatments, focus rings, and interactive resize handles.
- Content cards and list items are also borderless by default (owner-approved
  2026-10-16). Classwork, Tests, classroom cards, announcements, and course
  blueprints use surface tones and spacing for grouping, hover, and selection;
  do not reintroduce decorative card outlines. Functional focus, control,
  table, status, and active-drag indicators retain their meaning.
- Keep left navigation for tab switching, main content for the active workflow, and right-side inspection/detail behavior where the route already supports it.
- On desktop, the shell remains a three-panel grid. On mobile, side panels collapse into drawer behavior rather than creating a separate information architecture.

Source grounding:

- [`DESIGN.md`](/DESIGN.md)
- [`src/components/layout/ThreePanelShell.tsx`](/src/components/layout/ThreePanelShell.tsx)
- [`src/app/classrooms/[classroomId]/ClassroomPageClient.tsx`](/src/app/classrooms/[classroomId]/ClassroomPageClient.tsx)

### 3a. Page structure comes from `@/ui`

- Page action bars keep context on the left, primary actions (such as `+` or a date selector) horizontally centered, and More actions at the far right. The More trigger uses the ghost treatment so it blends into the surrounding surface until hover or focus. `PageActionBar.center` accepts custom controls; its primary action items share that center slot. Equal side columns keep the controls centered when the left and right content differ.
- Use `PageLayout`, `PageHeading`, `PageActionBar`, `PageContent`, and `PageStack` for page framing.
- Select a named width instead of adding feature-local `max-w-*` values.
- Use teacher density for scan-heavy operational surfaces and student density for standard content
  rhythm; density must not hide data or replace a narrow-screen workflow mode.
- Keep page context and actions in one responsive row. Secondary actions use the shared
  rightmost More actions menu at every width; do not duplicate feature-local menu behavior.
- Preserve the compact classroom shell and table-first teacher workflows. These primitives govern
  alignment and rhythm, not product information architecture.

Source grounding:

- [`src/ui/Page.tsx`](/src/ui/Page.tsx)
- [`src/ui/README.md`](/src/ui/README.md)
- [`src/app/classrooms/TeacherClassroomsIndex.tsx`](/src/app/classrooms/TeacherClassroomsIndex.tsx)
- [`src/app/classrooms/StudentClassroomsIndex.tsx`](/src/app/classrooms/StudentClassroomsIndex.tsx)

### 3b. Page states distinguish pending, failed, empty, and unavailable data

- Use `PageState` from `@/ui` for a route or primary work region.
- A failed read must render an error state, not empty copy or stale zero counts.
- Empty means a successful request returned no records.
- Preserve the surrounding shell and offer a bounded retry when retrying is safe.
- Keep protected-resource not-found and forbidden copy intentionally indistinguishable when needed
  to avoid disclosing existence.
- Use transient overlay loading only when usable content remains visible underneath it.

Source grounding:

- [`docs/guidance/ui/page-state-conventions.md`](/docs/guidance/ui/page-state-conventions.md)
- [`src/ui/PageState.tsx`](/src/ui/PageState.tsx)
- [`src/app/classrooms/[classroomId]/error.tsx`](/src/app/classrooms/[classroomId]/error.tsx)
- [`src/app/teacher/dashboard/page.tsx`](/src/app/teacher/dashboard/page.tsx)
- [`src/app/student/history/page.tsx`](/src/app/student/history/page.tsx)

### 3c. Composite controls keep behavior in their shared owner

- Use `Tabs` for tabpanel navigation and `SegmentedControl` for peer mode/display options without
  tabpanels; do not reproduce either behavior with feature-local buttons.
- Product menus use the shared dropdown-navigation contract, including disabled-item skipping,
  first/last movement, Escape close, and focus restoration.
- Import governed table primitives from `@/ui`; name keyboard-selectable table regions and keep
  sortable-header state semantic.
- Every visible split-pane drag divider must also expose separator values and keyboard resizing.
- Run the composite-widget checklist and direct role/focus/keyboard tests whenever these contracts
  change.

Source grounding:

- [`docs/guidance/ui/composite-control-conventions.md`](/docs/guidance/ui/composite-control-conventions.md)
- [`src/ui/Tabs.tsx`](/src/ui/Tabs.tsx)
- [`src/ui/DataTable.tsx`](/src/ui/DataTable.tsx)
- [`src/hooks/use-dropdown-nav.ts`](/src/hooks/use-dropdown-nav.ts)
- [`src/components/WorkspaceSplitPane.tsx`](/src/components/WorkspaceSplitPane.tsx)

### 3d. Utility routes use the shared application-navigation mechanism

- Keep the compact `AppHeader` and account controls owned by `AppShell`; utility layouts must not
  recreate their own logo, logout, header, or responsive link wrapper.
- Use `AppNavigation` for visible route-family links. Preserve the product's existing route labels
  and information architecture while the utility families migrate incrementally.
- The current page uses `aria-current="page"`, a semantic accent edge, and the same visible focus
  and 44px target contracts as other shared controls.
- Narrow screens scroll the link row horizontally instead of wrapping the app header or hiding
  destinations in a new menu.

Source grounding:

- [`src/components/AppShell.tsx`](/src/components/AppShell.tsx)
- [`src/components/AppNavigation.tsx`](/src/components/AppNavigation.tsx)
- [`src/app/teacher/layout.tsx`](/src/app/teacher/layout.tsx)
- [`src/app/student/layout.tsx`](/src/app/student/layout.tsx)

### 3e. Specialized native controls are registered, not globally banned

- Import base controls and utilities through the `@/ui` barrel; app code does not use `@/ui/*`
  subpaths or legacy primitive paths.
- Prefer canonical primitives for ordinary controls. Keep native controls where browser semantics
  or composite behavior requires them.
- Every native `button`, `input`, `select`, or `textarea` outside `src/ui` and isolated Tiptap
  implementations has an exact, reasoned registry entry. New or stale counts fail UI policy CI.
- Treat `legacy-form-control` entries as named migration debt, not precedent for new controls.

Source grounding:

- [`docs/guidance/ui/specialized-control-policy.md`](/docs/guidance/ui/specialized-control-policy.md)
- [`scripts/check-ui-policy.ts`](/scripts/check-ui-policy.ts)
- [`scripts/ui-control-exceptions.json`](/scripts/ui-control-exceptions.json)

### 3f. Teacher operational tables use the shared Attendance/Test composition

- Use one compact context row when a scan-heavy teacher surface has one active
  scope such as a date, range, collection, or selected work item.
- Keep informational state quiet at the edges. Put the active scope and its
  immediate commands in the elevated centered cluster so actions remain
  visually distinct from information.
- Keep row-derived status counts in their table header. When a count changes
  ordering, render it as a named pressed-state control that prioritizes that
  status; do not duplicate it in the context row.
- Use Daily's tight table rhythm: separate sortable identity columns, relevant
  metadata columns, a trailing status column, shared sort indicators, optional
  persisted resizing, and responsive omission of secondary metadata.
- Keep the context row outside the table scroller and the header sticky.
- Keep global scope commands stable while selection changes. When batch actions
  are available, keep one selection-aware menu visible in the centered cluster:
  disabled with no selection, then enabled with the selected count. Do not move
  new batch workflows into a bottom bar or add permanent table clearance.
- Apply immediate, reversible row state changes inline. Confirm broad global
  changes, destructive operations, and costly or overwrite-capable actions.
- Reuse the shared teacher operational-work-surface components. Domain statuses,
  colors, comparison logic, permissions, and mutations remain feature-owned.
- Apply this to Classwork, Tests, and nearby teacher sections only when their
  workflow satisfies the adoption criteria; do not use it for reading,
  authoring, or passive card-list surfaces merely for visual consistency.

Source grounding:

- [`docs/guidance/ui/teacher-operational-tables.md`](/docs/guidance/ui/teacher-operational-tables.md)
- [`src/components/teacher-work-surface/TeacherWorkSurfaceContextBar.tsx`](/src/components/teacher-work-surface/TeacherWorkSurfaceContextBar.tsx)
- [`src/components/teacher-work-surface/TeacherWorkSurfaceTableFrame.tsx`](/src/components/teacher-work-surface/TeacherWorkSurfaceTableFrame.tsx)
- [`src/app/classrooms/[classroomId]/TeacherAttendanceTab.tsx`](/src/app/classrooms/[classroomId]/TeacherAttendanceTab.tsx)
- [`src/app/classrooms/[classroomId]/TeacherTestsTab.tsx`](/src/app/classrooms/[classroomId]/TeacherTestsTab.tsx)

### 3g. Modal windows use one shared corner close control

Owner approved 2026-10-22. Dismissible AlertDialog, ConfirmDialog,
ContentDialog, DialogPanel and creation/edit modals use DialogCloseButton:
44px ghost X, accessible owner-specific label, native Close tooltip, and
right-3/top-3 inset (creation editors follow responsive form padding). Share
the existing title/control row; never add a close-only band. Keep it anchored to the panel outside scrolling content;
long headings and authoring controls reserve the corner. Existing save-flush,
cancel and busy guards apply equally to X, Escape and backdrop. A confirmation
X cancels; pending non-dismissible operations remain protected. Drawers and
inline panel/item controls are separate contracts.

Compact assignment, test, survey and material title inputs use hidden accessible
labels and empty-title placeholders. A first row identifies the item type and
classroom, aligned with the right-pane controls; the title and remaining details
follow below it. The classroom name fades at the left-pane edge and retains its
full text for assistive technology and the native title tooltip.
Settings shares the title input row. Saving uses CircularProgress through
SaveStatus's indicator presentation in existing mode/question controls; saved
and unsaved announcements stay available to assistive tech, and failures remain visible.

Reference: Pattern Lab `modal-close` and
[`modal-close-consistency.md`](./changes/modal-close-consistency.md).

### 4. Attendance stays presence-first and scan-friendly

- Attendance UI is optimized for quick scanning and teacher drill-down, not extra status taxonomy.
- Present and absent remain the primary user-facing states.
- Use a sortable teacher matrix/table view with clear date movement and lightweight summary counts.
- Detailed log content belongs in secondary inspection, not inside each row.

Source grounding:

- [`DESIGN.md`](/DESIGN.md)
- [`docs/core/architecture.md`](/docs/core/architecture.md)
- [`src/app/classrooms/[classroomId]/TeacherAttendanceTab.tsx`](/src/app/classrooms/[classroomId]/TeacherAttendanceTab.tsx)

### 5. Assignment surfaces expose status, due date, and save state clearly

- Follow the [assessment status symbols](../../../DESIGN.md#assessment-status-symbols) across Classwork, Tests, grading and Gradebook. Keep graded work distinct from returned work, even when space is tight.
- Assessment In progress uses a static yellow two-thirds ring over a complete
  grey ring, owned by `AssessmentStatusIcon`. This categorical symbol does not
  measure completion; status labels and the separate late clock retain their
  workflow meanings. Owner approved 2026-10-08; see
  [the change brief](./changes/assessment-progress-icon.md).
- Assignment list items should surface title, due date, and concise status without requiring expansion first.
- Student editing surfaces must make autosave and submit state obvious.
- Submission controls remain explicit primary actions rather than hidden behind menus.
- Teacher assignment views keep student status and work inspection adjacent to the assignment context.

Source grounding:

- [`DESIGN.md`](/DESIGN.md)
- [`src/app/classrooms/[classroomId]/StudentAssignmentsTab.tsx`](/src/app/classrooms/[classroomId]/StudentAssignmentsTab.tsx)
- [`src/app/classrooms/[classroomId]/TeacherClassroomView.tsx`](/src/app/classrooms/[classroomId]/TeacherClassroomView.tsx)
- [`src/components/AssignmentModal.tsx`](/src/components/AssignmentModal.tsx)

### 6. Toronto date language stays consistent across classroom workflows

- Use the existing Toronto-aware date helpers and the established app language for dates.
- Prefer predictable classroom-facing date labels instead of one-off formatting.
- Use the established short classroom date form such as `Tue Dec 16` without a year when the
  surrounding context makes the year unambiguous; include the year when omitting it would create
  ambiguity.
- Date presentation should feel consistent across attendance navigation, assignment due labels, and classroom-level scheduling affordances.

Source grounding:

- [`DESIGN.md`](/DESIGN.md)
- [`docs/core/architecture.md`](/docs/core/architecture.md)
- Current attendance and assignment surfaces already rely on Toronto-aware helpers.

### 7. Classroom motion preserves the active workspace

Owner acceptance: 2026-10-05, chat `01a10bfa-17e1-76d2-9483-af955a51a9fd`.
The human approved the Daily inspector direction for the previously agreed
Teacher Classwork/Tests and Student Classwork rollout. The
[change brief](./changes/approved-classroom-motion-rollout.md) records the scope
and reference; this acceptance does not promote unrelated experimental layouts.

- Disclose an adjacent teacher inspector through the existing gapped
  `TeacherWorkspaceSplit` opt-in contract; preserve the primary table and its
  scroll owner. Do not scale text or animate pointer-driven resizing.
- A newly opened workspace may use quiet opacity entry with the existing
  standard duration and easing tokens. Content, commands, navigation and focus
  take effect immediately; do not delay them for an exit animation.
- Do not replay entry on typing, refresh, metadata updates, selected-student
  changes inside the workspace or resize. Presentation must not remount an
  editor or redefine feature selection, draft or request ownership.
- Reduced motion is immediate. Closed inspector controls are inert and hidden
  from accessibility APIs as soon as selection closes; an animated shell is not
  permission to retain stale work from a prior item or classroom.
- Preserve current role density, pane geometry, keyboard behavior and focus
  return. Evidence must include both roles, desktop/mobile, light/dark and
  normal/reduced motion, with drafts, focus, scroll and DOM identity checked.

Source grounding: `.workspace-entry` in `src/app/globals.scss`,
`TeacherWorkspaceSplit`, `TeacherWorkSurfaceShell`, `StudentAssignmentsTab`,
and the real-owner Continuous inspector Pattern Lab example. Exact timing is
defined in `src/styles/tokens.css`.

### 8. Calendar categories and Classwork icons stay consistent

Owner approved 2026-10-21; see [the change brief](./changes/calendar-classwork-identity.md).
Apply this convention to future prototypes and product work:

- Calendar due dates and tests share the soft amber assessment theme.
- Materials use the original quiet slate resource theme.
- Surveys use a distinct light-green survey theme.
- Announcements use a red-orange theme, distinct from amber Due/Test chips.
  The megaphone uses the announcement text color without a separate fill.
  Keep the Megaphone announcement, FileText material and ListChecks survey
  icons visible beside title-only chips in Week, Month and Term.
- Calendar chip text shows the title alone for Announcement, Material and Survey;
  retain `Due:` and `Test:` prefixes. Keep type information in accessible names
  or tooltips and keep existing icons. Use a meaningful fallback for untitled announcements.
- Month/Term calendar chips use compact 24px rows for fine pointers, with
  single-line titles and full-name tooltips. Coarse or unknown pointers retain
  the standard 44px minimum target. Week and day-dialog chip density is unchanged.
  This scoped dense-calendar exception follows owner feedback on 2026-10-21.
- Category color does not communicate completion/urgency status.
- Use Lucide FileText for Material and ListChecks for Survey, including creation
  menus and icons beside existing teacher/student Classwork titles. Assignment
  keeps ClipboardList. Reuse the feature-owned `ClassworkTypeIcon` mapping.
- Theme values are owned by `src/styles/tokens.css`; use the semantic
  `calendar-assessment`, `calendar-resource`, `calendar-survey`, and `calendar-announcement` color
  groups. Do not substitute status tokens or invent new palettes in prototypes.
- Pattern Lab's `calendar-identity` reference renders the production calendar
  owner and shared type icons. This convention adds no survey scheduling.

## Stable Guidance Limits

- This file is intentionally narrow. It does not try to canonize the entire app.
- Teacher assignments/tests family rules live in [`teacher-work-surfaces.md`](/docs/guidance/ui/teacher-work-surfaces.md).
- If a current pattern exists in code but is not listed here, do not assume it is stable.
- Use an experimental draft when you want to propose reuse beyond the current stable rules.
