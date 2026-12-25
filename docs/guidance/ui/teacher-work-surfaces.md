# Teacher Work-Surface Canon

This document is the stable canon for the teacher-side work-surface family:

- teacher assignments
- teacher tests
- teacher operational tables such as attendance

It governs how those tabs should feel, compose, and evolve. It does not govern:

- the main classroom shell as a whole
- unrelated teacher tabs such as settings or calendar
- the student product

Assignments are the current baseline for summary-to-workspace progression. Attendance is the reference implementation for compact operational tables with a centered primary control, selection-driven batch corrections, and inline row corrections. Neither is permanent authority; update this canon when another implementation produces a better shared pattern.

## Read Order

When a task touches teacher assignments or teacher tests, read in this order:

1. [`DESIGN.md`](/DESIGN.md)
2. [`src/ui/README.md`](/src/ui/README.md)
3. [`docs/guidance/ui/stable.md`](/docs/guidance/ui/stable.md)
4. [`docs/guidance/ui/teacher-work-surfaces.md`](/docs/guidance/ui/teacher-work-surfaces.md)
5. [`docs/guidance/ui/audit-teacher-work-surfaces.md`](/docs/guidance/ui/audit-teacher-work-surfaces.md)
6. Relevant experimental or legacy guidance only if it materially affects the task

## Authority Model

- `stable.md` remains the source of truth for cross-cutting UI rules.
- This file is the stable authority for teacher assignments/tests interaction structure, shell behavior, and family taste.
- [`docs/guidance/assignment-ux-language.md`](/docs/guidance/assignment-ux-language.md) is the assignment-specific reference implementation, not a competing stable canon.
- Nothing becomes stable for this family until this canon and the audit agree it is stable.

## Formal Interaction Ladder

Use these state names explicitly in planning, prompts, reviews, and implementation notes:

- `entry`: the teacher clicked the parent classroom tab
- `summary`: the full-width browsing/list state with no passive inspector
- `workspace`: a selected work item is open in the main content area
- `workspace_mode`: a sub-mode inside the selected workspace, such as `authoring`, `grading`, `overview`, or `details`
- `inspector_active`: a secondary pane is open because the current workspace mode and selection justify it

Defaults for this family:

- sub-routes inside these tabs are workspace states by default, not URL states
- top tabs belong inside selected workspaces, not in passive entry states
- the right sidebar is a tool, not default chrome
- re-clicking the parent nav tab should return the surface to `summary`

## State Rules

### 1. `entry`

What the teacher sees:

- the shared classroom shell with the family tab activated
- a browsing-oriented first impression, not a dense authoring or grading workspace

Allowed:

- a sparse action bar
- a full-width list or empty state
- existing shell framing from the classroom route

Must not appear:

- a passive blank detail pane
- an already-open inspector with no active selection
- top tabs that imply a selected workspace before anything is selected

Advances when:

- the tab finishes loading and resolves into `summary`

### 2. `summary`

What the teacher sees:

- one calm browsing surface
- content-first cards, rows, or equivalent summary items
- a stable, restrained top action bar

Allowed:

- one obvious primary action such as `New Assignment` or `New Test`
- quiet secondary controls when they are needed and visually subordinate
- a single quiet `EmptyState`

Must not appear:

- a reserved placeholder pane
- a visibly empty right column
- workspace-mode tabs
- controls that visually outrank the content list

Advances when:

- the teacher selects a work item
- a summary action intentionally opens focused work

### 3. `workspace`

What the teacher sees:

- the same outer shell, now centered on a selected item
- denser content only because the teacher chose to work inside that item

Allowed:

- a selected-item title
- context-aware actions
- a main-pane editor, table, or review surface

Must not appear:

- summary-only placeholder messaging
- a new shell language unrelated to the summary shell

Advances when:

- the teacher leaves the selected item and returns to `summary`
- the workspace exposes a deeper `workspace_mode`

### 4. `workspace_mode`

What the teacher sees:

- a selected workspace with top-level sub-modes only when they unlock materially different work

Allowed:

- tabs such as `Authoring` and `Grading`
- mode-specific action bars
- different main-pane surfaces for different kinds of work

Must not appear:

- workspace tabs before a selection exists
- decorative or redundant mode switches that do not represent real workflow changes
- mode chrome that visually dominates the selected content

Advances when:

- the teacher switches modes inside the selected workspace
- the current mode and selection justify `inspector_active`

### 5. `inspector_active`

What the teacher sees:

- a secondary pane that is actively supporting the current work

Allowed:

- grading inspectors
- contextual review panes
- split or resizable layouts when both panes are being used

Must not appear:

- a passive inspector before the current mode needs it
- an inspector opened only to preserve layout symmetry
- a secondary pane with no active contextual value

Advances when:

- the teacher selects the row, student, or sub-item that requires side-by-side work
- the teacher closes, clears, or exits that focused selection and returns to the previous state

## Shell And Chrome Rules

### Action bar density

- Use the shared page-shell composition already present in teacher assignments: `PageLayout`, `PageActionBar`, `PageContent`, `PageStack`.
- Summary states get a sparse action bar with one clear primary action and minimal surrounding chrome.
- Workspace states may add contextual controls, but the shell should remain recognizable across nearby states.
- Workspace-mode controls are justified only when they unlock genuinely different work.

### Operational context bar

For teacher tables where one control defines the active scope (for example a date, range, filter, or selected item), prefer one anchored context row over separate action and summary rows.

Use `TeacherWorkSurfaceContextBar` with this hierarchy:

- leading: quiet informational context such as state and time window
- center: an elevated action cluster containing the actionable scope control
  and immediate workflow commands, mathematically centered regardless of side widths
- trailing: compact metrics followed only by low-priority utilities

The informational slots must not look interactive: avoid filled pills, borders around individual labels, hover treatments, and button-like weight. The center cluster is the clear interactive affordance and must not contain metrics. Keep low-priority utilities visually subordinate. On mobile, preserve the centered control and essential actions while condensing nonessential context instead of wrapping into a second row.

Attendance is the approved table-density reference and the selected Test
grading roster is the approved action-scope and selection reference. The stable
composition, adoption criteria, and section mappings are documented in
[`teacher-operational-tables.md`](./teacher-operational-tables.md).

Migration rule: `TeacherWorkSurfaceContextBar` is the target for refreshed
teacher top-control rows. Treat existing `TeacherWorkSurfaceActionBar` usage as
transitional, do not introduce new consumers, and replace it page by page when
the surrounding workflow is updated and visually verified. Use the adoption
criteria rather than mechanically changing unrelated authoring surfaces.

### Long operational tables and selection

- Use an internal table scroll region so page-level context remains stable.
- Keep the operational context row outside that scroll region; scrolling rows
  must not remove the scope control or immediate workflow commands.
- Use `DataTableHead sticky` when column meaning would otherwise disappear during a long scroll.
- Reuse Daily's `SortableHeaderCell` rhythm for scan-heavy identity and metadata
  columns, including semantic `aria-sort`, keyboard activation, and shared
  resize handles. Keep the feature's sort comparison logic local.
- Put lightweight status totals in the status column header when they explain
  the rows below. If those totals are also sort controls, expose each as a
  named, pressed-state button that prioritizes its status; do not duplicate the
  counts in the operational context bar.
- Do not place an `overflow-hidden` wrapper between a sticky table head and its
  intended scroll region.
- When row selection feeds real batch actions, keep global scope commands stable
  as selection changes.
- In that selection-driven case, keep one selection-aware menu visible in the
  centered action cluster, disabled until at least one checkbox is checked.
  Show the checked count when enabled. Keep a named Roster action for one
  highlighted student separate from that count. See [action targets](./teacher-operational-tables.md#action-targets).
- Keep selection commands feature-owned. Escape and table selection controls
  provide clearance without a permanent clear-selection action.
- Treat `TeacherSelectionBar` as legacy compatibility with no current production
  owner, not the target for operational tables.
- Do not reserve permanent page padding for a selection surface.
- Apply immediate, reversible row state changes inline. Confirm broad global
  changes, destructive mutations, and costly or overwrite-capable actions.
- Treat this as a shared composition, not a universal data-grid component.
  Features retain their own row model, status vocabulary, comparison logic,
  commands, permissions, and mutations.

### Reusable selected-workspace shell template

When a teacher tab needs the Daily/Assignment two-pane work surface, reuse the
shared shell and split primitives instead of building feature-local layout and
resize code.

Use this composition as the default selected-workspace template for assignments,
tests, and nearby teacher work tabs when the workflow has an active primary pane
plus an active inspector/detail pane:

```tsx
<TeacherWorkSurfaceShell
  state="workspace"
  primary={actionBar}
  summary={null}
  workspace={workspace}
  workspaceFrame="standalone"
  workspaceFrameClassName="border-0 bg-page"
/>
```

Inside `workspace`, use the shared split:

```tsx
<TeacherWorkspaceSplit
  splitVariant="gapped"
  primary={primaryPane}
  inspector={inspectorPane}
  inspectorCollapsed={false}
  inspectorWidth={inspectorWidth}
  onInspectorWidthChange={setInspectorWidth}
  primaryClassName="rounded-lg bg-surface"
  inspectorClassName="rounded-lg bg-surface"
  dividerLabel="Resize workspace panes"
/>
```

Default shape:

- `TeacherWorkSurfaceShell` owns the tab action bar and the lower workspace slot.
- `workspaceFrame="standalone"` keeps the one-bar page shell.
- `workspaceFrameClassName="border-0 bg-page"` removes extra outer framing so
  the panes sit directly on the page background.
- `TeacherWorkspaceSplit splitVariant="gapped"` provides the page-background
  middle gap, drag resize behavior, keyboard resize behavior, and mobile stacked
  layout.
- Pane content remains feature-owned; pane sizing, resize mechanics, and the
  outer split shape should not be reimplemented in each tab.

Use `TeacherWorkspaceSplit` without `splitVariant="gapped"` only when preserving
an older joined split is explicitly desired.

### Approved continuous inspector motion

Human promotion: 2026-10-05, owner acceptance in chat
`01a10bfa-17e1-76d2-9483-af955a51a9fd`; scope recorded in
[`approved-classroom-motion-rollout.md`](./changes/approved-classroom-motion-rollout.md).
The Daily real-owner Pattern Lab example is the approved motion reference.

Use `animateInspector` with the gapped split for purposeful inspector disclosure
in Daily, Classwork and selected Test grading. Keep the primary pane and its
scroll owner stable. Opening/closing uses the semantic standard duration/easing;
pointer resizing remains immediate and reduced motion removes the transition.
Switching students within an open inspector does not replay disclosure.
Closed content is inert and `aria-hidden` immediately. Feature owners clear
obsolete content when selection or classroom ownership changes; retaining the
presentation shell must not preserve an old student's data.

For Classwork's content-plus-grading mode, the gapped split's `primaryCollapsed`
presentation keeps the selected controller in its existing inspector position,
hides/inerts the primary slot, removes the outer divider and gives the inspector
full width. The feature's existing inner content/grading split remains its owner.
Changing a pane layout must not remount the controller or reset pending drafts.

The selected `TeacherWorkSurfaceShell` frame may enter with the approved quiet
opacity treatment. Keep commands and focus immediate; do not remount it or
replay entry on metadata, refresh, typing, student selection or resizing. This
does not change the interaction ladder: parent-tab activation still returns to
summary, and summary does not reserve passive inspector space.

### Main-content width

- Summary states use the available main-content width.
- Do not leave a silent empty column beside the browsing surface.
- Do not preserve future detail space in a passive state.

### Selected-workspace gutters

- Summary states should keep the normal page rhythm from `PageContent` and `PageStack`.
- Selected workspaces that render a primary panel shell, split shell, or top-mounted workspace tabs should remove outer `PageContent` gutter padding.
- In those selected workspaces, the workspace container should sit flush with the main content bounds so the tabs and pane boundaries touch the container edge.
- Extra outer gutter padding around a selected workspace shell is drift, not family polish.

### Right-sidebar default behavior

- The right sidebar should be closed or visually inactive by default in `entry` and `summary`.
- Open the inspector only when the current workspace mode and current selection justify active side-by-side work.
- Desktop split layouts are workspace tools, not default family chrome.
- For teacher assignments and teacher tests, prefer an integrated `TeacherWorkspaceSplit`
  inside the selected workspace over the classroom route's external `RightSidebar`.
- Keep the external route-level `RightSidebar` disabled for this family unless a future task explicitly
  defines a route-level inspector that is not part of the selected work surface.

### Top-tab justification

- Top tabs are allowed only inside `workspace` as `workspace_mode` selectors.
- They must represent real workflow changes.
- They should not be the first visual emphasis in a browsing state.

### Action-bar workspace toggles

- Compact workspace toggles are allowed in the selected-workspace action bar
  when they choose the primary workspace view.
- They should replace, not duplicate, top workspace tabs.
- Keep batch or grading actions in the same action cluster when they apply to
  the selected workspace.
- Summary states should put the tab label, such as `Assignments`, in the global
  app-header title slot instead of duplicating it in the page action bar.
- In selected Assignment and Test workspaces, repeat the selected item title as
  quiet, truncated context at the left of the page action bar so it remains
  visible beside the student table. Do not pair it with a back-arrow control;
  the parent classroom tab owns the return-to-summary interaction.
- Render central summary or selected-workspace actions through the floating
  center action cluster so the controls stay anchored under the app header while
  the teacher scrolls the workspace.
- The assignment pane-toggle implementation is an experimental assignment-led
  pattern until promoted after visual and workflow review.

- Classwork assignments keep the marking pane visible in both modes. The left
  pane toggles between the student table (`Users`) and individual work (`User`).
  Individual actions target only the displayed student and offer AI Grade with
  that student's name and Return; copying grades/comments remains table-only.
  Returning to the student table clears checkbox selection and keeps the
  highlighted student. [Group review](./changes/teacher-screen-intent.md#assignment-grading)
  has its own counted AI action and confirmation. Group membership never
  selects checkboxes or returns work.

### Hard failures

Treat these as family-level hard failures:

- a passive blank pane before selection
- a visibly empty right column after placeholder content is removed
- workspace-mode tabs shown before selection
- summary chrome that visually dominates the list
- a selected workspace shell wrapped in extra outer gutters when the panel or tabs should sit flush

## Card And Spacing Rules

Teacher work-item cards and summary rows should follow assignment-family scanning priorities:

- title first
- muted secondary metadata
- compact status treatment
- quiet row actions
- modest vertical rhythm via `PageContent` and `PageStack`

Card language should stay compact, descriptive, and reusable:

- surface the minimum metadata needed to decide what to open next
- avoid helper copy, badge piles, or action clusters that make each item feel like a mini dashboard
- preserve a strong left-to-right reading order with the title as the strongest text

Spacing should stay calm:

- modest action-bar spacing
- clear but not oversized separation between cards or rows
- enough padding for readability without feeling loose
- in selected panel-based workspaces, earn density by removing outer gutters rather than nesting padded boxes inside padded boxes

## Ownership Checklist

If a screen shows unwanted pane or chrome behavior, check ownership in this order before editing:

1. the feature tab component
2. the surrounding classroom shell
3. route and layout config

Typical ownership examples:

- summary/workspace transitions often live in the feature tab component
- passive no-selection panes may live in `ClassroomPageClient` or route config; remove them at the owner
  that creates the empty pane instead of hiding them locally
- persistent blank columns may be owned by route config in `src/lib/layout-config.ts`

Do not paper over an outer-shell problem only inside the local tab component.

## Reuse Boundaries

Keep these reusable:

- shell/state rules
- page-shell primitives
- stable split-workspace structure when it is truly structural
- future shared card variants only after real convergence

Keep these feature-local:

- grading behavior
- test authoring rules and validation
- assignment grading logic
- assessment-specific state machines and domain controls

Do not introduce a generic assessment mega-shell that tries to own assignments and tests in one abstraction.

## Implemented Primitive Map

The assignment refactor created stable structural primitives, plus assignment-local implementations that demonstrate how to compose them. Future tests/gradebook work should use this map instead of inferring reuse from filenames alone.

Stable structural primitives:

| Component | Use for | Do not put here |
|---|---|---|
| `TeacherWorkSurfaceShell` | page layout, summary/workspace state, action bar placement, feedback placement, selected-workspace frame | data loading, routing/query behavior, selection state, grading state, assessment status, return behavior |
| `TeacherWorkSurfaceContextBar` | one-line quiet context, mathematically centered primary controls, and subordinate trailing utilities | feature statuses, commands, mutations, or row-derived totals that belong in a table header |
| `TeacherWorkSurfaceModeBar<TMode>` | selected-workspace mode tabs with tab semantics and keyboard movement | domain-specific mode state machines, assessment-specific labels baked into the primitive |
| `TeacherWorkspaceSplit` | bounded primary/inspector split panes when both panes are active work surfaces | grading behavior, student selection, assignment-specific width policy beyond generic min/max constraints |

Assignment-local reference implementations:

| Component | Role | Reuse boundary |
|---|---|---|
| `TeacherAssignmentStudentTable` | assignment student-status table with selection, artifacts, assignment statuses, and assignment grade summary | copy the table rhythm only after creating a domain-specific table for tests; do not import it outside assignment work |
| `TeacherStudentWorkPanel` | assignment document review surface that composes content preview with an inspector | use as a behavioral reference, not as a generic assessment panel |
| `TeacherWorkInspector` | assignment grading/history/repo/comments inspector | assignment-only; tests need their own inspector if their data and controls differ |
| `useTeacherStudentWorkController` | assignment document loading, grading, autosave, history, repo analysis, and feedback return orchestration | assignment-only business logic |

Stable hierarchy for teacher work tabs:

```tsx
<FeatureTeacherTab>
  <TeacherWorkSurfaceShell
    state={isSummary ? 'summary' : 'workspace'}
    primary={summaryOrWorkspaceActionBar}
    feedback={featureFeedback}
    summary={featureSummary}
    workspace={featureWorkspace}
    workspaceFrame="attachedTabs | standalone"
  />
</FeatureTeacherTab>
```

Inside `workspace`, use `TeacherWorkSurfaceModeBar` only when the selected item has real workflow modes. Use `TeacherWorkspaceSplit` only when a current selection makes side-by-side work useful.

## AI Adoption Contract

Use this language when asking an AI agent to migrate tests or another teacher work tab:

```text
Use the assignment tab as the reference implementation, but do not copy assignment-specific components or logic.

Reuse `TeacherWorkSurfaceShell`, `TeacherWorkSurfaceModeBar`, and `TeacherWorkspaceSplit` for structural shell behavior.

Create domain-specific inner components for this tab. Do not import `TeacherAssignmentStudentTable`, `TeacherStudentWorkPanel`, `TeacherWorkInspector`, or `useTeacherStudentWorkController` unless the task is assignment work.

Preserve the teacher work-surface ladder: summary -> selected workspace -> optional workspace mode -> optional active inspector.

Keep data loading, routing/query behavior, selection state, grading state, return behavior, draft state, browser-event handling, and assessment-specific mode logic in the feature tab or feature-specific hooks, not in the shared shell primitives.

Stop and reassess if a shared primitive needs props named after assignment, test, gradebook, student grading, AI runs, return flow, rubric, attempt, artifact, or assessment status.
```

## Tests Migration Template

For future teacher tests work, migrate in this order:

1. Identify the existing states in the formal ladder: `summary`, `workspace`, `workspace_mode`, and `inspector_active`.
2. Replace only the outer page rhythm with `TeacherWorkSurfaceShell`.
3. Move selected-item mode controls into `TeacherWorkSurfaceModeBar` if the modes are real workflow changes.
4. Use `TeacherWorkspaceSplit` only for active side-by-side review, grading, or authoring work.
5. Extract feature-specific inner pieces under a feature-specific path such as `src/components/test-workspace/`.
6. Add focused component tests for shell state, mode tabs, split bounds, selected-workspace behavior, and browser-back behavior.
7. Run UI verification against the migrated tab and compare it to the pre-refactor screenshots before migrating another tab.

Do not migrate another work-surface in the same pass unless assignment parity has already been accepted and the first non-assignment migration has passed visual review.

## Componentization Rules

Not every recurring UI idea should become a primitive.

A pattern becomes a primitive only when all of the following are true:

- it is structural rather than domain-specific
- it appears in at least two places or is clearly intended to
- it has stabilized
- it can expose a narrow API
- extracting it removes duplication without hiding meaningful differences

For this teacher work-surface family:

- should become primitives:
  - shared page-shell pieces already in use
  - stable empty/list/detail containers where structure truly matches
  - the teacher resizable split workspace container derived from assignments
  - shared teacher work-item card variants only if assignments/tests converge
- should remain composed patterns:
  - teacher assignment summary
  - teacher assignment workspace
  - teacher test authoring composition
  - grading workspace composition
- should remain feature-local:
  - grading behavior
  - test state machines
  - assessment-specific domain controls
  - authoring rules and validation logic

## Documentation Checklist

Use this checklist when changing or reviewing teacher-family UX:

- full-width summary by default
- no passive inspector before selection
- selected workspace earns complexity
- workspace tabs only after selection
- action-bar toggles replace workspace tabs when the selected workspace needs a
  compact primary-view switch
- inspector opens only for active comparative or review work
- parent tab click returns to `summary`
- page-shell primitives are reused
- semantic tokens remain in app code
- owner check covers feature tab, classroom shell, and layout config

## Lifecycle

Every teacher work-surface pattern should be classified as one of:

- `local`: a one-off implementation detail, not proposed for reuse
- `experimental`: a promising reusable pattern under review
- `stable`: the approved default that AI and engineers should reuse
- `legacy`: still present in code but not appropriate for new work

Promotion flow:

1. a pattern changes in assignments or tests
2. it is recorded as local or experimental
3. if it proves better or reusable, this canon and the audit are updated
4. only then does it become stable or a primitive candidate

The weekly promotion-review automation should be used to surface promotion candidates and stale guidance, but it must remain non-mutating. Human review is still required before stable guidance changes.

## Change Protocol

Any meaningful teacher assignments/tests UX change should update this canon when it changes:

- the interaction ladder
- shell structure
- action hierarchy
- card anatomy
- empty-state treatment
- focused workspace behavior
- rules around when split panes are justified

When updating this file, explicitly note whether the pattern is:

- assignment-led and already stable
- experimental and under review
- promoted from tests because it is now the better family pattern
