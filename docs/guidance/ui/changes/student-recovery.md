# Student recovery UI brief

The classroom owner opens **Removed students** from the teacher roster’s
**More actions** menu. The list shows eligible students, removal times and
Toronto deadlines. The confirmation explains that class access returns with
retained coursework. Students have no recovery controls. Cleanup stays
system-managed.

| Need | Existing candidate | Decision | Reason |
|---|---|---|---|
| Entry point | Roster actions menu | reuse | Existing secondary roster actions |
| Recovery list | ContentDialog | reuse | Existing roster management overlay |
| Confirmation | ConfirmDialog | reuse | Explicit action confirmation |
| List rows | Feature-owned layout | create | Pair a removal with its deadline and action |

Use the Pattern Lab teacher work surface and repository report cleanup
dialog as references. Keep the shared menu and dialog keyboard and focus
behavior. Check the light desktop and dark mobile roster, empty and eligible
lists, error recovery, confirmation and refresh. Verify student access before
and after recovery on the same synthetic account. Exercise stale and busy
states with component and transaction tests.
