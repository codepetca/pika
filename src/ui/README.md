# Pika Design System (`/ui`)

This directory contains the canonical UI primitives for the Pika application.

**All app code must import from `@/ui`, not from legacy `@/components/*` paths.**

The development-only `/pattern-lab` renders these owners with deterministic fixtures and
records approved icon/status usage. Update its catalog when a stable primitive contract or
cross-product symbol meaning changes. The component implementation and this API reference remain
authoritative over the gallery.

Root [`DESIGN.md`](/DESIGN.md) owns global design principles and authority.
This file owns canonical component APIs and semantic-token usage; executable
values remain in [`src/styles/tokens.css`](/src/styles/tokens.css).

---

## Quick Start

```tsx
import { Button, Input, Select, FormField, AlertDialog, ConfirmDialog, Card, Tooltip, useAppMessage } from '@/ui'

// Form controls are always wrapped by FormField
<FormField label="Email" error={errors.email} required>
  <Input type="email" value={email} onChange={...} />
</FormField>

<FormField label="Country" error={errors.country}>
  <Select options={countries} value={country} onChange={...} />
</FormField>
```

---

## Canonical Component APIs

### Button

```typescript
interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: 'primary' | 'secondary' | 'surface' | 'subtle' | 'danger' | 'success' | 'ghost'
  size?: 'xs' | 'sm' | 'md' | 'lg'
  loading?: boolean
  fullWidth?: boolean
}
```

### CircularProgress

Use `CircularProgress` for circular loading indicators. It renders the Lucide
`LoaderCircle` with no background, border tile, or muted track, inherits the
owning surface's text color, and stops spinning for reduced motion. Set size
and semantic color through `className`; the default is 16px.

The indicator is decorative. Its owning control or status supplies the loading
label and busy semantics. `Button`, `IconButton`, `PageState`, and the legacy
`Spinner` wrapper all use this owner. Do not recreate a loading SVG or add a
background around the indicator.

### SaveStatus

Use the default text presentation for existing save feedback. Compact editors use
`presentation="indicator"` in their existing control row: CircularProgress appears
only while saving, saved/unsaved states remain screen-reader announcements, and
errors stay visible. Keep saving state owned by the existing autosave controller.

### IconButton

Use `IconButton` for icon-only actions. Pass a Lucide `icon` and contextual `label`;
the label supplies the accessible name and tooltip. Targets remain 44px, including
loading/disabled states. Creation entry points use `Plus`; classroom read retries
use `RotateCw`. Preview actions use `Eye`, without visible button text, with a
contextual label such as `Preview` or `Preview Unit Test`. Use Eye even when the
preview opens a separate window; ExternalLink describes an external destination.
Menu choices and final form confirmations retain explicit text.

```tsx
<IconButton icon={Plus} label="Create assignment" onClick={openCreate} />
<IconButton icon={Eye} label="Preview" variant="secondary" onClick={openPreview} />
```

### Input (bare - no label/error)

```typescript
interface InputProps extends InputHTMLAttributes<HTMLInputElement> {
  // No label or error - those come from FormField
}
```

### Select (bare - no label/error)

```typescript
interface SelectProps extends SelectHTMLAttributes<HTMLSelectElement> {
  options: Array<{ value: string; label: string; disabled?: boolean }>
  placeholder?: string
  // No label or error - those come from FormField
}
```

### FormField (wraps ALL form controls)

```typescript
interface FormFieldProps {
  label: string
  htmlFor?: string
  error?: string
  hint?: string
  reserveErrorSpace?: boolean
  required?: boolean
  children: ReactElement  // Exactly one Input, Select, Textarea, etc.
}
```

`FormField` preserves a control-provided `id` unless an explicit `htmlFor` override is supplied, associates the label, propagates native `required` plus ARIA required/invalid state, and merges existing descriptions with hint and error ids. Hints remain available when an error is present. Pass exactly one form control as its child.

`reserveErrorSpace` is an opt-in for forms whose inline request error must not move the controls during pending/retry. It reserves one text line plus the existing error gap. Longer errors grow naturally without clipping; an empty slot has no alert, placeholder text, error ID or invalid semantics. Hints remain independently visible. Default field behavior is unchanged.

### AlertDialog

```typescript
interface AlertDialogProps {
  isOpen: boolean
  onClose: () => void
  title: string
  description?: string
  variant?: 'default' | 'success' | 'error'
  buttonLabel?: string
  autoDismiss?: boolean
  exitMotion?: 'none' | 'opacity'
}
```

Success alerts use the default icon-free layout so the title, description and action align to the same content width. Error alerts retain their error indicator.

### ConfirmDialog

```typescript
interface ConfirmDialogProps {
  isOpen: boolean
  onCancel: () => void
  onConfirm: () => void | Promise<void>
  title: string
  description?: string
  confirmLabel?: string
  cancelLabel?: string
  confirmVariant?: 'primary' | 'danger'
  isCancelDisabled?: boolean
  isConfirmDisabled?: boolean
  exitMotion?: 'none' | 'opacity'
}
```

### ModalLayer

`ModalLayer` is the behavioral foundation for canonical dialogs and mobile drawers. Prefer `AlertDialog`, `ConfirmDialog`, `ContentDialog`, or `DialogPanel` for normal product work. Use `ModalLayer` directly only for a custom modal surface such as a navigation or inspector drawer.

The primitive portals to `document.body`, focuses the requested initial control, contains Tab focus, restores the opener, makes background roots inert, locks page scroll, and ensures only the top nested layer handles Escape. Callers provide the panel layout and accessible label; they must not add separate global Escape or scroll-lock effects.

`exitMotion="opacity"` briefly fades the existing root using the standard semantic duration and easing. Logical dismissal remains immediate: the closed root is inert, hidden from accessibility APIs and unable to receive commands; focus, modal-stack membership and page scroll restore before the visual exit completes. Reduced motion skips retention. Reopening cancels the obsolete exit and makes the layer active immediately.

`ModalLayer`, `ContentDialog` and `DialogPanel` default to `exitMotion="none"`. `AlertDialog` and `ConfirmDialog` default to opacity because their descendants are static text and controls; pass `none` when immediate physical removal is required. All four dialog owners forward the opt-in.

An opacity exit retains the last committed open presentation, including its React descendants, until visual removal. Inertness does not stop child effects, requests, timers or editor instances. Audit a generic dialog's descendants before opting in, preserve its parent close/request invalidation immediately, and leave rich editors, live widgets and arbitrary drawers on the immediate default until their lifetime is reviewed. An owner removed by a conditional parent cannot animate after that unmount. See the [bounded dismissal brief](../../docs/guidance/ui/changes/softer-modal-dismissal.md) and [experimental adoption guidance](../../docs/guidance/ui/experimental/softer-modal-dismissal.md).

The classroom join QR dialog and classroom mobile navigation explicitly opt into this fade after descendant lifetime review. `LeftSidebar` keeps its immediate default and accepts `mobileChildren` for an audited mobile presentation; classroom navigation passes `NavItems expanded={true}` so labels remain stable while its logically closed drawer fades. Desktop rail expansion remains independent. `RightSidebar` and live editor drawers retain immediate removal. See the [modal and drawer consistency brief](../../docs/guidance/ui/changes/modal-drawer-closing-consistency.md).

Guide options and Save Classroom as Course Blueprint also opt in for ordinary dismissal. Their parents select immediate removal when the current guide owner/access or settings form generation changes, preserving previous-owner clearing. Parent discard, busy guards, import replacement and success navigation remain immediate. See the [form dialog closing brief](../../docs/guidance/ui/changes/form-dialog-closing-consistency.md).


### QrCode

`QrCode` renders a machine-readable dark-on-light code in both themes. Pass the
absolute public URL as `value` and a concise accessible `label`; do not style a
feature-local QR with theme-dependent foreground/background colors. Use
`className` to size the square outer quiet-zone surface and `codeClassName` only
to let the SVG fill that surface; retain a clear light quiet zone around every
code.


### Card

Cards are borderless in every tone. Surface color, spacing, and the existing
quiet elevation group content; interactive cards change surface color on hover.
Feature-owned card actions retain visible keyboard focus. Do not add decorative
border classes to card consumers. Owner preference recorded in `DESIGN.md`.

```typescript
interface CardProps {
  children: ReactNode
  tone?: 'default' | 'muted' | 'panel' | 'accent' | 'selected'
  padding?: 'none' | 'sm' | 'md' | 'lg'
  interactive?: boolean
  className?: string
}
```

### Page structure

Use the page primitives from `@/ui` instead of feature-local width, gutter, heading, or action-bar
wrappers:

```tsx
<PageLayout density="teacher" width="standard">
  <PageActionBar
    primary={<PageHeading title="Assignments" />}
    actions={actions}
  />
  <PageContent>
    <PageStack>{content}</PageStack>
  </PageContent>
</PageLayout>
```

- `PageLayout` owns the `reading`, `standard`, `wide`, and `full` content-width contract.
- `density="teacher"` preserves Pika's compact operational spacing; `student` provides the
  standard content rhythm. The default remains compact for compatibility while callers migrate.
- `PageHeading` owns page/section heading level and typography. Do not add feature-local page-title
  sizes.
  Pass `wrap` for a reading title that must expose its complete identity; the default stays truncated.
  CourseGuideView is the scoped adopter, demonstrated in Pattern Lab Page actions.
  For intentional focus after in-page navigation, pass `headingRef` and `tabIndex={-1}`;
  callers own when focus moves, and default headings remain outside the Tab order.
- Page action bars keep context on the left, primary actions (such as `+` or a date selector) horizontally centered, and More actions at the far right. The More trigger uses the ghost treatment so it blends into the surrounding surface until hover or focus. `PageActionBar.center` accepts custom controls; its primary action items share that center slot. Equal side columns keep the controls centered when the left and right content differ.
- The private Page action menu closes logically immediately and retains only copied static labels,
  disabled state and destructive grouping for a semantic fast opacity exit. Its exiting menu is inert,
  hidden from accessibility and cannot dispatch commands; focus returns before selection callbacks.
  Incoming action-array changes, unavailable actions, owner removal and reduced motion end retention
  immediately. Reopening cancels the old exit. Callers may interrupt the fade on any parent render;
  keep the incoming array identity as the conservative owner stamp. Hydrated trigger/menu ID
  relationships are deferred until mount. This contract does not apply to other menu families.
- `PageActionBar` keeps primary context and actions on one row. Actions marked `primary` stay
  visible at every width; an optional `icon` renders them as a named IconButton. Secondary actions
  use the keyboard-accessible More actions menu at the far right, after any trailing content.
- Action-bar controls and menu items preserve the shared 44px target and focus-visible treatment.
- Student action bars include the comfortable content-top inset above their controls so they
  remain separated from the classroom header. Teacher and default density retain caller-owned
  top spacing.

### Page states

Use `PageState` for the primary `loading`, `error`, `empty`, or `forbidden` state of a route or work
region. Keep the surrounding app/classroom shell mounted, and never render an empty state from a
failed request.

```tsx
<PageState
  kind="error"
  title="Could not load classrooms"
  description="The classroom list could not be retrieved."
  action={<IconButton icon={RotateCw} label="Try again" onClick={retry} />}
/>
```

- Initial loading uses `kind="loading"`; non-blocking refreshes use `RefreshingIndicator`.
- Error and forbidden states use assertive semantics; loading and empty states use polite status
  semantics.
- Use `compact` only when the state replaces a primary region in an existing workspace.
- Route and retry rules live in
  [`page-state-conventions.md`](/docs/guidance/ui/page-state-conventions.md).

### Application navigation

Authenticated route families use `AppShell` with an `AppNavigation` region instead of defining
their own logo, account controls, link styling, or responsive navigation wrapper. Navigation items
keep their existing product labels and route ownership; the shared mechanism supplies active-page
semantics, keyboard focus treatment, 44px targets, and narrow-width horizontal overflow.

Application navigation is app-specific composition and remains in `src/components/`, while its
base controls and shell styling follow the `@/ui` contracts.

### Composite controls

- Use `Tabs` plus `TabPanel` for panel-switching navigation. The tab list owns roving focus,
  automatic activation, arrow keys, `Home`/`End`, disabled-item skipping, narrow-width scrolling,
  and 44px targets. Initial/retained selection and layout changes reveal the selected tab within
  its own scroller, without stealing focus or moving ancestor scroll. Manual tab browsing survives
  unrelated renders. Panels with interactive descendants are not additional tab stops.
- Use `SegmentedControl` for a small selected group that does not own tabpanels. It exposes pressed
  state and the same roving arrow/first/last keyboard behavior. Options may provide semantic
  `className`, `activeClassName`, and `inactiveClassName` overrides when the feature's established
  status colors carry domain meaning; the shared control continues to own targets, focus, and keys.
- Use the app-level `DateNavigator` from `@/components/DateNavigator` for previous/date/next scope
  controls. Callers retain date calculations and picker behavior; the shared composition owns the
  control geometry and accessible labels. Use its joined treatment when the date is the centered
  actionable scope in a teacher context bar.
- Import `DataTable`, `SortableHeaderCell`, `KeyboardNavigableTable`, and related table primitives
  from `@/ui`; keyboard-selectable tables require a feature-specific accessible name and matching
  row IDs so keyboard selection can move focus to the active row.
- `DataTableHead` uses `bg-surface-3` to distinguish column headings from the table and page.
  Pinned header cells use the same opaque surface unless a feature explicitly distinguishes a summary column.
  `DataTableHead` and `DataTableBody` default to dividers; a grid-free feature can pass `dividers={false}`.
  Body metadata and footer surfaces remain feature-owned.
- Pass a `resize` configuration to `SortableHeaderCell`, or use `ResizableHeaderCell` for a
  non-sortable column, when a table exposes adjustable widths. The shared resize handle owns the
  vertical separator semantics, min/max/current values, pointer drag behavior, and
  Arrow/Home/End keyboard controls; feature tables continue to own their column limits and cells.
- Use `useTableColumnWidths` for controlled column widths. Operational tables may provide a
  feature-owned storage key so width preferences persist locally; static previews should keep
  natural widths and avoid resize controls.
- Use `useTableSelection` with `TableSelectionHeaderCell` and `TableSelectionCell` when selected
  rows feed a real batch action. The shared header checkbox exposes the native indeterminate state.
  When a disabled checkbox needs a reason, pass `disabledTooltip`; the shared control provides a
  focusable help target while keeping the checkbox disabled.
  Do not add checkboxes to read-only previews or tables where row selection only opens an inspector.
- Keep domain behavior in feature code. The shared table layer owns structure, sorting controls,
  resizing, selection controls, and keyboard navigation; it is intentionally not a universal
  data-grid component.
- Menu and split-pane ownership, semantics, and verification requirements live in
  [`composite-control-conventions.md`](/docs/guidance/ui/composite-control-conventions.md).

### EmptyState

```typescript
interface EmptyStateProps {
  title: string
  description?: ReactNode
  action?: ReactNode
  icon?: ReactNode
  className?: string
  tone?: 'default' | 'muted' | 'panel' | 'accent'
}
```

### Tooltip

```typescript
interface TooltipProps {
  content: ReactNode
  children: ReactNode
  side?: 'top' | 'right' | 'bottom' | 'left'
  align?: 'start' | 'center' | 'end'
  delayDuration?: number
  interactive?: boolean
  openOnClick?: boolean
  focusVisibleOnly?: boolean
  disabled?: boolean
  className?: string
}
```

Tooltip reuses Radix disclosure delays, focus/description ownership, hover grace,
and dismissal. Its presentation fades with the semantic fast duration and standard
easing; position, text size, and scale remain fixed. Closing immediately unmounts
the live Radix content and description, including its document dismissal handlers.

Only static text, common formatting elements (including LimitedMarkdown's
headings and blockquotes), links and SVG shapes can leave a
short decorative DOM copy. This copy has no React owners/listeners, IDs, roles,
link destinations or focus attributes; it is inert, `aria-hidden` and unavailable
to pointer events. Its viewport bounds and current opacity come from the live
presentation. Content containing widgets, media, custom elements or unsupported
tags closes immediately rather than retaining that subtree.

Reopening cancels the decorative exit. Disabled owners, hidden documents, unmount,
reduced-motion closing, and a live change to reduced motion during closing remove
it immediately. Disabled or hidden owners reject an old pending hover disclosure
until a fresh available pointer entry, focus or explicit help click. Interactive help keeps
its existing pointer interactions; keyboard actions belong to the trigger's
owning control or chooser.

### AppMessage

`AppMessageProvider` is mounted from the root layout and owns the one-at-a-time message overlay centered in the global title bar. Use it only for short transient feedback such as loading, refreshing, progress, copy, and success notices. Keep validation, blocking errors, empty states, confirmations, and persistent editor save state inline. Loading-tone messages use the circular progress indicator and trim trailing ellipses.

```typescript
type AppMessageTone = 'loading' | 'info' | 'success' | 'warning'

interface ShowAppMessageOptions {
  text: string
  tone?: AppMessageTone
  durationMs?: number
}

function useAppMessage(): {
  showMessage: (options: ShowAppMessageOptions) => string
  clearMessage: (id?: string) => void
}

function useOverlayMessage(
  active: boolean,
  text: string,
  options?: { tone?: AppMessageTone; delayMs?: number }
): void
```

```tsx
const { showMessage } = useAppMessage()
showMessage({ text: 'Copied', tone: 'success' })

useOverlayMessage(isRefreshing, 'Refreshing', { tone: 'loading' })
```

---

## Design System Policies (AI Rails)

These rules ensure consistency across the codebase:

| Policy | Rule | Rationale |
|--------|------|-----------|
| **Dark mode** | `dark:` classes allowed in `/ui` CVA definitions ONLY. Banned in app code. | CVA centralizes theme logic; app code uses semantic tokens |
| **Backgrounds** | Use `bg-page`, `bg-surface`, `bg-surface-2` in app code | Prevents inconsistent dark backgrounds across pages |
| **Text/borders** | Use `text-text-default`, `text-text-muted`, `border-border` in app code | Consistent semantic naming |
| **Form labels** | Always via `<FormField>`, never on Input/Select directly | One pattern to learn, one place for label styling |
| **Targets and focus** | Shared buttons, segmented controls, and form controls provide a 44px minimum target and `focus-visible` ring | Mobile and keyboard access should not depend on feature-local classes |
| **Token naming** | Intent-based only (`rounded-control`, not `rounded-8px`) | Prevents proliferation of one-off tokens |
| **Raw design values** | New raw colours, arbitrary spacing, and raw layers require an exact governed exception | Existing migration debt must not silently spread or mutate |
| **Tiptap** | Stays in `/components/tiptap*`, not `/ui` | Editor is a mini-platform; don't mix with app primitives |

### Dark Mode Examples

```tsx
// GOOD in /ui - CVA definitions can use dark:
const buttonVariants = cva('...', {
  variants: {
    variant: {
      primary: 'bg-blue-600 dark:bg-blue-500 text-white',  // OK here
    },
  },
})

// GOOD in app code - semantic tokens (no dark:)
<div className="bg-surface border-border text-text-default">

// BAD in app code - dark: classes
<div className="bg-white dark:bg-gray-900">  // NEVER in app code
```

### Form Field Examples

```tsx
// GOOD - FormField wraps control
<FormField label="Email" error={errors.email} required>
  <Input type="email" {...register('email')} />
</FormField>

// BAD - label on Input directly (old pattern)
<Input label="Email" error={errors.email} />  // Don't do this
```

---

## Semantic Tokens Reference

### Colors (CSS Variables)

| Token | Light | Dark | Usage |
|-------|-------|------|-------|
| `bg-page` | gray-50 | gray-950 | App background |
| `bg-surface` | white | gray-900 | Cards, panels |
| `bg-surface-2` | gray-50 | gray-800 | Nested surfaces |
| `bg-reference-image-canvas` | white | white | Paper background behind transparent test reference images |
| `border-border` | gray-200 | gray-700 | Default borders |
| `border-border-strong` | gray-300 | gray-600 | Emphasized borders |
| `text-text-default` | gray-900 | gray-100 | Primary text |
| `text-text-muted` | gray-600 | gray-400 | Secondary text |
| `text-text-inverse` | white | white | Text on solid semantic fills |
| `bg-primary-solid` | blue-600 | blue-600 | Solid primary fills carrying inverse text |
| `bg-success-solid` | green-700 | green-700 | Solid success fills carrying inverse text |
| `bg-danger-solid` | red-600 | red-600 | Solid danger fills carrying inverse text |

### Border Radius

| Token | Value | Usage |
|-------|-------|-------|
| `rounded-control` | 0.5rem (8px) | Buttons, inputs, selects |
| `rounded-card` | 0.5rem (8px) | Cards, panels |
| `rounded-dialog` | 0.5rem (8px) | Modals |
| `rounded-badge` | 9999px | Pill shapes |

### Surface Tones

Use these semantic surfaces in app code and component variants:

| Token | Usage |
|-------|-------|
| `bg-surface` | Standard content card |
| `bg-surface-2` | Muted nested panel |
| `bg-surface-3` | Dense muted surfaces |
| `bg-surface-panel` | Page shell panels and elevated wrappers |
| `bg-surface-accent` | Quiet hover/accent backgrounds |
| `bg-surface-selected` | Selected rows/cards |

### Spacing

| Token | Value | Usage |
|-------|-------|-------|
| `p-dialog` / `gap-dialog` | 1.25rem (20px) | Modal content |
| `p-card` / `gap-card` | 1.25rem (20px) | Card content |
| `gap-section` | 1.5rem (24px) | Major section gaps |
| `gap-field` | 0.75rem (12px) | Form field gaps |
| `gap-control` | 0.5rem (8px) | Button group gaps |

### Portable foundations

These aliases preserve existing Pika values while making their intent portable.
Use canonical components first; use an alias directly only when the
responsibility belongs to feature composition.

| Responsibility | Tailwind aliases |
|---|---|
| Typography | `font-sans`, `font-mono` |
| Minimum control target | `min-h-control`, `min-w-control` |
| Focus | `ring-foundation`, `ring-focus`, `ring-offset-foundation` |
| Motion | `duration-fast`, `duration-standard`, `duration-deliberate`, `ease-standard` |
| Page width | `max-w-reading`, `max-w-standard`, `max-w-wide` |
| Density rhythm | `*-density-compact-*`, `*-density-comfortable-*` |
| Layers | `z-sticky-table`, `z-local-menu`, `z-floating`, `z-app-chrome`, `z-popover`, `z-modal`, `z-app-message` |
| Overlay scrim | `bg-overlay-scrim` |

The motion duration variables resolve to `0ms` under
`prefers-reduced-motion: reduce`. A feature-owned animation that does not use
them must provide an equivalent path.

Shared color-response owners use the fast duration and standard easing, with
immediate reduced-motion response. Button and PageState loading indicators remain
static under reduced motion while their labels and busy semantics remain present.

`TabContentTransition` retains its children while inactive and hides/inerts the
wrapper immediately. Its proposed active-only opacity entry reuses the existing
workspace-entry utility; the broader tab adoption is an experimental extension
demonstrated in Pattern Lab Quiet tab entry. It does not delay activation,
rekey editors, or add a close timer. See the
[change brief](../../docs/guidance/ui/changes/shared-interaction-fluidity.md) for
the review and acceptance scope; it is not yet promoted into stable guidance.

The approved classroom `.workspace-entry` utility in `src/app/globals.scss`
uses the standard duration and easing for opacity-only entry. Apply it to the
existing selected-workspace frame, not a newly keyed editor wrapper. Controls,
content and focus remain immediate; metadata, typing, refresh, student changes
within the workspace and resize must not replay entry. Teacher
`TeacherWorkSurfaceShell` and the existing Student Classwork content frame are
the scoped adopters. The gapped `TeacherWorkspaceSplit` separately owns opt-in
inspector disclosure through `animateInspector`; pointer resize remains
immediate and closed content is inert/hidden. See the
[accepted rollout brief](../../docs/guidance/ui/changes/approved-classroom-motion-rollout.md).
The gapped split's `primaryCollapsed` presentation preserves a selected
inspector owner while hiding/inerting the primary slot and removing its divider;
the inspector occupies the full width. Feature code still owns layout-mode and
draft state. Classwork uses this to preserve its controller across pane layouts.

Run `pnpm run check:design-policy` after changing visual values. It covers
Tailwind arbitrary syntax, literal inline styles, and CSS/SCSS declarations;
canonical definitions in `src/styles/tokens.css` are intentionally reviewed by
semantic and contrast tests instead. The exception registry is an exact
baseline: counts and fingerprints must match, and each entry names a reason and
migration owner.

### Shadows

| Token | Usage |
|-------|-------|
| `shadow-elevated` | Cards, dropdowns |
| `shadow-dialog` | Modals |

---

## Out of Scope

These are NOT part of the `/ui` design system:

- **Tiptap primitives**: Stay in `tiptap-ui-primitive/`
- **Textarea**: Use native `<textarea>` wrapped by FormField
- **Toast stacks**: Use `AppMessage` instead; stacked toasts are intentionally not implemented
- **App-specific components**: UserMenu and other feature-owned compositions

---

## Import Policy Enforcement

ESLint and CI enforce that app code imports from `@/ui`:

```bash
# These imports are BLOCKED in app code:
@/components/Button
@/components/Input
@/components/AlertDialog
@/components/ConfirmDialog
@/components/Tooltip

# Use this instead:
@/ui
```

Approved classroom entry is opt-in via Classwork/Tests
`workspaceFrameClassName`; the shared shell does not animate every consumer.
Student Classwork opts in on its existing selected-content frame.


### SplitButton menu dismissal

`SplitButton` removes live menu children, commands, preview ownership and document listeners at logical dismissal. `exitMotion="opacity"` optionally retains an inert, aria-hidden presentation for the semantic fast duration with standard easing; default dismissal is immediate. Eligibility requires every option label to be a string or number and every caller icon to be null or absent. Checked marks, grouping and disabled/destructive styling are copied as primitive presentation; arbitrary children and callbacks are never rendered during exit.

Committed options identity changes during closing, disabled/inactive/empty/all-disabled owners, unmount and reduced motion remove the presentation immediately. Open menus resolve current commands by ID across parent renders. Reopening cancels old expiry and deferred focus/Tab work. Material's plain-text action chooser opts in; saving, read-only and preview state retire its authority.
