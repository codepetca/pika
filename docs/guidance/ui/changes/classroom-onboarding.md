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
