# Tests paper printing

The teacher's selected Tests workspace offers **Print test** in the existing test actions menu. The dialog generates a question booklet and a batch of uniquely coded answer sheets together, then offers each PDF for download.

- Reference: teacher work-surface actions and the canonical ContentDialog, FormField and Button; Pattern Lab `modal-close`.
- Role: teacher; student view is unchanged.
- Viewports and themes: desktop and mobile, light and dark.
- States: action menu, dialog, focus, generating, failure, and downloads.
- Primary signal: the existing primary Generate PDFs button.
- Exclusions: no new shared control, extra decorative chrome, or student-facing change.
- Composite review: reuse existing menu and modal keyboard/focus contracts; no new composite widget.

| Need | Existing candidate | Decision | Reason |
| --- | --- | --- | --- |
| Selected test action | TeacherWorkSurfaceIconMenuButton | reuse | Existing selected-test utilities own this menu. |
| Print dialog and controls | ContentDialog, FormField, Input, Button | reuse | Canonical modal and form behavior fit. |
| Packet download | fflate | reuse | Existing dependency reads the packet's two PDFs. |
| Print request state | Feature-local dialog | create | Request and download lifetime belong to the Tests feature. |

No new shared pattern is proposed. Review menu and modal keyboard behavior and capture the declared viewport/theme states before considering visual verification complete.
