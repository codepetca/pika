# Attendance schedules and location

## Attendance location

**Teacher goal, 2026-12-30.** Check the room at a glance in
[Attendance hours](./teacher-screen-intent.md#attendance-schedule-dialog).
Open **Location** to change the school or room, undo a move or print the student
poster. Keep room changes separate from one-day hours. Show the classroom
and that changes save immediately. Use “Current and future classes” only when
the service returns an open meeting. Otherwise show “Class default”, even
when browsing another date. Changing schools clears the default room and
switches open sessions to classroom QR check-in. Explain this at the selector. Back returns to the
unsaved schedule choice. Keep the room accessible even when hours fail to load.
Use one native room picker and the [school selector](../school-location-picker-brief.md)
when available. Preserve Custom, unpaired rooms and recovery states.

**Try without hints.** “Choose Short day, move the class to room 223 and
print the poster. Which changes are already saved?” Return to the hours,
check Short day remains selected, reopen Location and undo the move. Verify
the current and future room, no timing write, and keyboard focus on return.
Repeat on a future date. Check that the teacher understands the default changes
now and can predict what changing schools would do to an open session.

The latest owner direction supersedes the earlier dual-picker UI requirement. The single choice is treated as the class location for the current and future meetings (explicitly confirmed by the owner). Use existing move with save_default when a meeting exists; use the existing class-room setting when no meeting exists. Do not introduce backend, auth, schema or catalog changes. Undo must restore both parts of the prior location assignment or visibly retain recovery for a partial failure. A mutation with an uncertain response requires a fresh authoritative snapshot before more location actions; recovery must not repeat an already-applied Undo. An existing meeting without a room remains unassigned in the picker, even if a future location is configured.

Reference: production AttendanceWindowDialog and its existing room owner; approved native Select/FormField and shared modal-close behavior. Pattern Lab's modal-close reference remains visual evidence. Follow DESIGN.md and stable.md; no experimental primitive or promotion needed.

| Need | Existing candidate | Decision | Reason |
| --- | --- | --- | --- |
| Schedule picker/edit/save | AttendanceWindowDialog | reuse | Preserve timing and delivery acknowledgement |
| One location picker | Existing room owner and Select/FormField | extend | Keep the native picker and accessible label |
| Student attendance QR | TeacherRoomPosterDialog, AttendancePoster | reuse | Print the chosen physical room's student poster |
| Overlay behavior | ContentDialog, DialogPanel | reuse | Preserve focus, close and keyboard contracts |

Risk: workspace-state. Requests and selection belong to classroom + selected date + open generation. Preserve A→B→A stale-response protection, schedule-error independence, busy guards and poster return. Keep shared admin-created catalog, permissions/readiness, disabled/error/retry states, normal Daily entry and unchanged external room-return links.

Teacher only; student n/a because student UI and check-in contracts are unchanged. Verify desktop1440×900/mobile390×844, light/dark; loaded/empty/loading/error/unready, saving, Undo/recovery, schedule edit/apply/acknowledgement and poster return. Primary signal: one location dropdown under one heading. Composite widget review: dialog focus, native selection, busy/disabled actions and poster overlay.

No duplicate room manager, teacher move QR, extra room controls, new dependency, auth/data architecture, hosted migration or deployment. Follow the draft-first review lifecycle for follow-up changes. Model recommendation: GPT-6.1 Terra medium for bounded UI work; GPT-6.1 Sol high for consequential integration review.

## Legacy location recovery — 2026-11-18

When a legacy future location is no longer selectable, a successful move to a shared room cannot be undone in full. Keep the new selection and explain that Undo is unavailable; preserve normal Undo when the previous future location remains restorable. Reset the notice with the classroom, date, dialog lifetime and later actions; do not show it after an uncertain write or failed refresh.

| Need | Existing candidate | Decision | Reason |
| --- | --- | --- | --- |
| Location state and ownership | TeacherAttendanceRoomsDialog room owner | extend | Keep rollback eligibility with the existing snapshot and request generation |
| Location control | Select and FormField | reuse | Existing native picker already reflects unavailable locations |
| Recovery explanation | Existing inline status copy | reuse | A concise status needs no new primitive |

Teacher only; student UI n/a. Verify with and without a current meeting, desktop/mobile and light/dark, including subsequent valid changes and uncertain refresh. No backend or catalog changes.
