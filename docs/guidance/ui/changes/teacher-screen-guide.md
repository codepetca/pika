# Teacher screens in Pattern Lab

Open [Screens](/pattern-lab?role=teacher#screens) on a development server with
`ENABLE_UI_GALLERY=true`. Choose a classroom task first. Classwork has list,
grading and individual student views. Tests has list and grading views.

| Question | Where to look |
|---|---|
| What does a teacher see today? | Screens follows the classroom sidebar. A desktop capture shows the production component with synthetic data. Follow its source link to check behavior on main. |
| What should I reuse? | Components documents shared controls and teacher patterns. Follow the guidance beside the screen and check the component's maturity and use cases. |
| Is a different design being explored? | Experiments contains the proposed page layouts and split editors. Compare the Workspaces proposal with the Classwork and Tests grading captures before adopting any change. |

## Decisions and scope

Teacher UI, desktop and mobile, light and dark. The shared development navigator
also serves the student role. The risk is workspace state, especially confusing
the highlighted student with checked students. All grading, roster removal and
attendance mutations retain their existing handlers and confirmation policy.

| Need | Candidate | Decision | Behavior |
|---|---|---|---|
| Browse current screens | Classroom navigation catalog and Pattern Lab | Extend | Derive the order, labels and icons from the sidebar. Keep the same destination IDs for shared links, history and the finder. |
| Classroom actions | TeacherWorkSurfaceContextBar and action cluster | Extend | Keep the primary creation button centered while space permits. Reserve room for More actions at narrow widths. |
| Draft from Blueprint | Button and Tooltip | Create a feature button | Classwork and Tests share a secondary button that collapses to an icon before the named primary action. |
| Single and multiple targets | TeacherRosterTab, useTableSelection and the menu button | Extract RosterControls | Production and the Roster experiment share the toolbar. Only checked IDs feed the count. Highlighting a row exposes a separately named menu. |
| Review student work | TeacherStudentWorkPanel and AssignmentWorkspaceViewToggle | Extend | Keep the active name on the grading side when the student table occupies the other pane. |
| Configure Daily | AttendanceWindowDialog | Reuse | The setup action and clock open the same schedule editor. Keep the status counts and date controls. |
| Unlinked classroom | PageState | Reuse | Show one explanation. Mount Blueprint sections once there is a course and guidance. |

## Narrow screens and example navigation

Use the teacher context bar as the reference for Classwork and Announcements.
Extend the shared menu with a visible Roster name that stays outside the keyboard
item order. Reuse the production Gradebook picker and simulate email commands
with local feedback. Extend the guide to retain the current teacher screen and
grading view while exploring examples. Keep the student gallery unchanged.

## Acceptance checks

- At 320 and 390 px in both themes, tap the right edge of each primary action
  and check the adjacent utility menu where present. Announcements has one creation action. Check More inside its editor. Repeat on desktop.
- Scroll a highlighted Roster student out of view and check the name in the
  open menu. Confirm that keyboard focus starts on the first enabled action.
- From Gradebook, try the linked example. Change the mobile student and check
  desktop email feedback. Return through Screens and repeat with a grading view.

- Reload `#mockup-workspaces-panel`. Switch to Roster, then use Back and Forward.
  Check the tab, panel, URL and sticky navigation. Repeat with a student panel.
- Open the Roster example with four students and with 45. Highlight Maya Chen,
  check Maia Chen, then clear the checkbox. Check the targeted menu, its count,
  Escape focus return and keyboard row navigation. The example performs no writes.
- In a synthetic classroom confirm the removal prompt targets only the checked
  student. Cancel the prompt. Compare with the Gradebook inspector and count.
- Check the list, grading, loading, empty, archived and active states. Verify a
  long name, narrow viewport, both themes and reduced motion. Preserve the
  Teaching and Joined groups, Settings sections, Calendar controls and readable
  Course Guide layout.

## Refresh the captures

Start a local development server with both `ENABLE_UI_GALLERY=true` and
`PIKA_E2E_FIXTURES=true`. Run
`pnpm exec tsx e2e/verify/capture-teacher-references.ts` from the repository root.
Set `PORT` for a different local port or `CHROMIUM_PATH` to use an installed
Chromium. The script supplies synthetic read responses and blocks writes. It
waits for each screen and copies a complete set into
`src/app/__ui/teacher-references` after capture.

Inspect the images for error overlays, clipping and stale labels. Update
`ScreenGuide.tsx` when a teacher route, owner or example changes. Commit the
captures with the related UI change. These are illustrative light-theme images.
Live theme, keyboard and layout behavior must be checked in the running components.
