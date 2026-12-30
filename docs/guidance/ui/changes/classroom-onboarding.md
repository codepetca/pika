# First classroom and code recovery

## Teaching and joining from Classrooms

December 26, 2026 · Teacher or member · /classrooms

Goal — Start a class or use an invitation when the active list is empty.
Show the permitted action by name. Describe the name and dates needed for
setup. A member who can also create a class can choose between the two
paths. Keep the menu, archive and populated lists intact. A failed read
must never invite the user to create a replacement.

Try without hints — You teach Grade 8 Science. Prepare a new section up
to the point where you choose its dates. If you have a code for another
teacher’s course, find how you would join it.

## Creation access on the teacher list

December 29, 2026 · Teacher · /classrooms

Show the first-class prompt and creation actions only when the teacher
can start a classroom. If access is restricted, explain that directly
without assuming a plan or offering a join flow the account cannot use.
Keep existing classrooms available when the permission check fails.
Let the teacher retry. The server still checks every creation request.

Try without hints — Find out whether you can create another class.
Check archived work and return. With creation access, start a section
and reach the date step. Without it, avoid a form that can only fail.

Use the approved [classroom list](../classrooms-live-adoption.md) and
[Pattern Lab page states](/src/app/__ui/UiGallery.tsx). Check legacy and
shared teachers and members at 1440 × 900 and 390 × 844 in both themes.
Cover empty, populated, restricted and failed checks, keyboard and menu
use, and the eligible creation path. The heading and existing primary
action carry the signal. Keep existing styling and composite controls.
No new widget, plan link, purchase, role change or admission grant.

| Need | Existing candidate | Decision | Reason |
|---|---|---|---|
| Empty and failed checks | PageState | reuse | Preserve the established icon, heading and retry treatment. |
| Available actions | Classroom actions menu | extend | Agree with the first-class prompt. |
| Access evidence | Classroom creation reader | extend | Preserve authorized legacy creation without sharing plan or quota details. |

## Student code entry

December 26, 2026 · Student or join-only member · /classrooms and /join

Goal — Use a code from a teacher. Place one labeled field on the empty
home so a student can start immediately. Keep manual entry on /join for
existing invitations and populated homes. Never infer new permissions.

Try without hints — Your teacher sent ABC123. Find Grade 8 Science and
confirm it is still in your list when you return.

## Join recovery

December 26, 2026 · Invite recipient · /join/[code]

Goal — Correct a mistyped code without retrying the same value. Keep
retry first for temporary failures and retain code-only routing. A failed
attempt should never disclose whether a protected classroom exists.

Each code, code-only mode and profile hint identifies one invitation. Submit
once on arrival, including when mount effects replay. Keep manual retry.
A late result from the last code must never redirect or replace the new one.

Try without hints — You typed the last digit incorrectly. Your teacher
confirms the correct code. Reach the intended class without assistance.

## Acceptance brief

Reference the [approved classroom list](../classrooms-live-adoption.md),
[read recovery](./classrooms-first-read-recovery.md), the public join form
and Pattern Lab page states and form fields. Use the existing primary
button as the main signal. No new wizard, role selection, access changes,
custom icons or new shared control contracts. No experimental guidance or
promotion. Risk profile workspace-state. No new composite widget. Exercise existing
keyboard focus, empty, failed, populated, entry and recovery states.
Check both roles in light and dark at 1440 × 900 and 390 × 844.

| Need | Existing candidate | Decision | Reason |
|---|---|---|---|
| Empty work region | PageState | reuse | Keep success distinct from a failed read |
| Code entry | Public join form | extend | Reuse the submission contract on both pages |
| Teacher setup | CreateClassroomModal | reuse | Keep existing permissions and focus handling |
| Correction | Button | reuse | Give users a way back to code entry |
