# Teacher screen intent

These notes capture the 2026-12-22 design discussion. They describe what a teacher
should be able to do. Layout ideas are open for review. The checks below are
proposed scenarios, not results.

## Classwork · New Assignment

**Teacher’s goal.** Write instructions here or bring in a complete assignment
from elsewhere. A teacher who has already drafted it with AI may arrive with
Markdown on the clipboard. Pasting that draft is their first action, before
they have any reason to look for formatting tools.

**What should be obvious.** Where to put the instructions, how to check what
students will see, and whether the work is still private. Keep individual
formatting commands secondary. This applies to teacher authoring only.

**Open design choice.** Try a visible Markdown option beside Write at the
instructions field. Compare it with the formatting bar placement before
settling on a control.

**Try without hints.** “Here’s an assignment you generated in Markdown. Put it
in Pika, check how it will look to students and leave it ready for tomorrow
without sharing it.” Observe where the teacher goes first. Verify the heading,
numbered steps and bold text survive in preview and after reopening the draft.
Check that nothing was posted or scheduled.

## Attendance · Schedule dialog

**Teacher’s goal.** Set regular hours once. Most days should need no work.
Changing one date to a short day should leave the regular schedule intact.

**What should be obvious.** Which date and hours apply, whether an edit changes
one day or a reusable schedule, and whether a saved change in Pika has reached
Bara. If a time is locked, make the limit clear where the teacher would edit it.

**Try without hints.** “Friday ends early this week. Set attendance to close at
noon that day and check when it closes on Monday.” Observe whether the teacher
can predict the scope before saving. Verify Friday changed and Monday kept
regular hours. With a simulated Bara failure, check whether the teacher can tell
what Pika saved and what still needs attention.

## Reviewing a screen

Use the local app with a sample teacher on desktop and phone. Give only the
task. Record the first action, any detours and what the teacher expects to
happen. Automation can check the resulting state. A scripted click path alone
cannot tell us whether a first-time teacher would find it.
