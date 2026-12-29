# Calendar term List and Grid

Owner-approved prototype, 2026-11-06. Scope: classroom lesson calendar for teachers and students. The existing term calendar and Pattern Lab `calendar-identity` are the Pika references; the approved prototype defines the revised layout. For current teacher-specific refinements, see [Calendar planning](./calendar-planning.md).

- Show the complete term in List or Grid, with a compact sticky action bar and Today action. For students, on entry and when using Today, List centers the target date. Teacher List anchors the current week at the top of the agenda on entry and Today. Grid places the target week in the upper half, with the full previous week above it when it fits. When the previous week is too tall, the target week starts below the sticky weekday headings. If today is outside the term, use the nearest term boundary.
- Grid keeps sticky weekday headings and thin day separators. As agreed on 2026-12-29, alternate the surface and a quiet tint by calendar month, starting with the surface in January. Switch on the first day even within a week. Past dates, empty cells and weekends share their month’s background. Preserve Today and item colors. Student Grid retains vertical month labels spanning weeks assigned to the majority month. Teacher Grid uses inline month cues and month navigation.
- List keeps the current month and year in the action bar and uses quiet month and week separators.
- Preserve day content, editing, permissions, category identities, navigation, and source states. Dragging chips to change dates is separate future work.
- Roles: teacher and student. Viewports: desktop and mobile. Themes: light and dark. States: List, Grid, scroll, Today, selected, menu open, focus, editing, empty and error as applicable. Primary signal: compact calendar content with quiet date boundaries; no decorative chrome.
- Composite widget review: yes, for mode selection and menu keyboard/focus behavior.

| Need | Existing candidate | Decision | Reason |
|---|---|---|---|
| View selector and actions | SegmentedControl, CalendarActionBar | extend | Keep shared controls and menu semantics |
| Calendar content | LessonCalendar, LessonDayCell | extend | Preserve day content and role behavior |
| Month and week boundaries | Existing term layout | extend | Keep majority-week labels and use the actual date for each cell’s background |
| Scrolling | Existing term scroller | extend | Align sticky controls and headings to one scroll owner |

This is a scoped calendar composition; it does not promote a new shared pattern. Pattern Lab remains the executable calendar identity reference.

2026-11-09 refinement: Grid shows each lesson line and calendar entry on first
render. Weeks grow with their contents; weekend entries use the same individual
chips as weekdays. For students, long lesson lines and chip titles truncate horizontally. Teacher Grid follows the current [Calendar planning](./calendar-planning.md) guidance for wrapping and narrow columns.
Full lessons are readable in List, and chip tooltips expose their full labels.
Reference: Pattern Lab `calendar-identity` Grid. Verify populated and empty cells and teacher editing
for both roles, desktop/mobile, and light/dark. No composite control changes.
