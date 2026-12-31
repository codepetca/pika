# Teacher screen intent

The assignment and attendance notes began in the 2026-12-22 design discussion.
The tasks below are review scenarios. They do not establish what has shipped.

## Follow up from a classroom

**Agreed 2026-12-28.** From an active classroom's teacher navigation, open the
same [Follow up](./teacher-today.md#follow-up) dialog with that classroom
selected. Apply the same concern groups and recent-contact exclusions within
that classroom. Hide redundant classroom names until the teacher switches to
all classrooms. Offer it in Roster, Gradebook, Classwork and Tests on desktop and
phone, without changing the current tab or losing work. It is unavailable to
students, in archived classrooms and during exams. Both Today and Follow up
must be enabled. Returning focus and closing the phone drawer follow the
existing navigation behavior.

**Try without hints.** With an unsaved classroom edit, find students needing a
reminder in this classroom, inspect one and return to the edit. Check that the
edit and current tab remain intact. Repeat by keyboard and on a phone.

## Authoring layout

**Agreed 2026-12-23.** Apply the [authoring principle](../../../../DESIGN.md#layers-and-overlays)
to the teacher's task. Use a single column for an assignment because the teacher
writes one continuous set of instructions. On a wide screen, keep two columns
for a test so the teacher can consult references and navigate questions without
losing the current question. On a phone, preserve the task order and current
question when space runs out.

Keep title, editing modes, save feedback, preview, release actions and close
predictable across editors. Distinguish saving a private draft from releasing
it. An assignment's due date and a test's publication date serve different
purposes. Keep their labels explicit. Use the [test actions](#test-actions)
as the reference when evaluating the assignment layout.

## Classwork list

**Agreed 2026-12-29.** Show a teacher what needs attention first. Keep
the teacher’s order, toolbar and assignment title action. Preserve drafts,
scheduled releases, loading and unavailable states.

**Next task.** Highlight each assignment with ungraded submissions. The
inbox button counts new submissions and resubmissions once per student.
Once the inbox is empty, show a green reply arrow for graded work awaiting
return. Use an icon and fraction of the class with an accessible action
name. Leave the space empty when neither task applies. Keep individual
[work status symbols](../../../../DESIGN.md#assessment-status-symbols)
inside the workspace.

**Due date.** Use the Toronto deadline, including the time. Switch from
“Due” to “Was due” and use the past-due inbox blue after it passes.
Align dates in their own column and move them below titles on narrow cards.

**Try without hints.** Find two new papers and a resubmission on the same
assignment. Open the inbox, mark all three and return to the list. Find
graded work still to return. Repeat on a phone and across a same-day deadline.

## Review before returning

**Agreed 2026-12-29.** The green shortcut opens a checked list of graded
submissions. Show names and totals. Review work opens selected submissions
one at a time with the existing rubric, feedback, undo and inclusion controls.
Carry private edits between students and back to the list. Confirm before
discarding edits on close. Only Return publishes checked work. If work
changed, stop the whole return and offer a fresh review.

**Try without hints.** Change a mark and feedback, leave one student out
and check the names and totals before returning. Verify that the remaining
count updates and a resubmission during review prevents the stale return.

## Assignment grading

**Agreed 2026-12-25.** A teacher can work through new submissions,
regrade a group or choose students by hand from the full roster.

**From Classwork, 2026-12-29.** Open the inbox with only the outstanding
submissions checked. Show their work alongside grading. Offer AI grade for
eligible checked work and All students for the ordinary roster. Retain the
opened group while marking, excluding completed papers from the AI action.

**Start and move.** Offer review and AI grading with counts. Keep the roster
one switch away. In individual view show the group, position and student
name once. Keep arrows within the group and move them beside the name on
phones. Use the Classwork symbols and counts for To review, Resubmitted and
To return. All students includes missing work. Keep the current response
visible after saving so the teacher can finish feedback at their own pace.

**Grade deliberately.** Put grades and comments above history and repository
details. Leave ungraded scores blank and distinguish a previous mark from
a new one. Save partial scores as a draft, including an explicit zero.
Keep an invalid entry visibly unsaved until corrected. Group AI grading
targets eligible hand-ins only. Above 100 recipients, offer the roster
for a smaller selection before sending any work. Confirm the
recipients and warn about replaced marks, draft comments and changes to
visible grades. Keep individual actions under the name. Keep returning
work separate so the teacher can check the results first. Keep the last
fully graded batch together for review while the assignment stays open.
Going back to the roster keeps the highlight and starts with no checks.

**Try without hints.** Three students handed in revisions. Check who would
be regraded, cancel, read the second revision and pick two other students
from the class for a separate action. Verify no grades changed.

## New Assignment

**Teacher’s goal.** Write instructions here or bring in a complete assignment
from elsewhere. A teacher who has already drafted it with AI may arrive with
Markdown on the clipboard. Pasting that draft is their first action, before
they have any reason to look for formatting tools.

**What should be obvious.** Where to put the instructions, how to check what
students will see, and whether the work is still private. Keep individual
formatting commands secondary. This applies to teacher authoring only.

**Authoring and preview (2026-12-23).** Keep Write and Markdown beside
the title. Show the due date beside Requirements on desktop and beside the
editing modes on a phone. Keep it separate from the publication schedule.
Reopening a private draft keeps the same layout. Publish offers immediate
publication with confirmation or scheduling. Keep deletion in the separate
More assignment actions menu for existing drafts. Scheduled and published
assignments keep their release and revision controls.

Teachers should be able to answer “What will students have to do, by when,
and what will they turn in?” from Preview alone. Show the draft title,
Toronto deadline and formatted instructions. Use the student label **Turn in**
for requested items in their current order. Omit that section when empty.
Keep Preview read-only and let teachers return to the draft in one step.

**Try without hints.** “Here’s an assignment you generated in Markdown. Put it
in Pika, check how it will look to students and leave it ready for tomorrow
without sharing it.” Observe where the teacher goes first. Verify the heading,
numbered steps and bold text survive in preview and after reopening the draft.
Check the deadline and both requested photos. Try again with no attachments
and with long instructions on a phone. Check that nothing was posted or scheduled.

## Shared assignment edits

**Teacher’s goal.** Change a posted assignment once and choose whether another
section gets the edit. Keep the familiar single-column editor. A teacher making
a local adjustment should never have to manage links or dismiss a sync prompt.

**What should be obvious.** After a change to the title, instructions or
requirements, offer **Also update P5 ICS3U** beside its own deadline above
the action bar. Start unchecked. Name the current section on Apply and change
it to **Apply to both** only after selection. Keep dates, release state and
student work local. Changing only a deadline needs no sharing decision.

If the other version differs, show **Compare changes**. Keep local wording in
the editable proposal. Show requirement differences and let the teacher edit the proposed list. Let the
teacher keep the other section as is. Inclusion prepares a choice without
saving. Changing the source content clears that choice. Protect private edits
and recheck both assignments at Apply. A conflict leaves both live versions
alone and keeps the teacher’s draft available. A delayed check for related
sections must preserve focus and undo history. When the parent replaces the
assignment, reset focus to the new title unless the teacher has already
chosen a control in the new editor. If a save response is lost,
check every selected assignment before reporting success.

**After submission.** Show the protected section as unchanged with its count
or submission history, even after withdrawal. Offer **Draft follow-up** in
place of inclusion. Start from the new work, let the teacher edit it, and save
a separate private draft only in that section. Keep the original, grades and
submission status intact. Return to the source edit without applying it.

**Try without hints.** “Ask for five guesses in P3 and P5. P5 works in pairs
and has an extra day.” Verify both local details survive. Repeat with an
unrelated class of the same name, a P5 edit saved in another tab, and a
student submitting during review. On a phone, prepare the extra task privately
and confirm students still see only their original assignment.

## Tests list

Teacher · Tests · 2026-12-25 · Agreed access and submission cues

**Goal** Tell at a glance who has access, how many students submitted and
which test is still a draft. Keep the teacher's chosen order.

**Access** Use the reported access count. Show **Open to all** in green
when everyone has access, **Open to 1** or the applicable number in blue
for individual access, and a quiet **Closed** when no one has access.
A make-up can be open even after the class test closes. The submission
count is separate. Never infer access from the number of missing submissions.

**Publication** Use **Publishes Nov 2** for a future closed test with no
access or submissions. Use Toronto calendar days. Publishing does not open
access. If a teacher opens access early, show who has it and keep the future
date visible. Keep **Draft** explicit. Omit the empty submission fraction
on drafts and scheduled tests.

**Rows** Tap the title, count or badge to enter the workspace. Keep the eye
a separate preview action. Allow the title to wrap. Align submission counts
on desktop and place them under the title on phones. Keep reorder and delete
in edit mode. While statistics load or fail, show the title and keep preview
available. Wait for verified statistics before enabling the workspace.

**Try without hints** Find the one-student make-up beside an open class test.
Check when the next test publishes. Preview the draft, then open the make-up
from its badge without changing access. Repeat by keyboard and on a phone.

## Test workspace

Teacher · Tests → Selected test · 2026-12-26

**Goal** See who can write now, who has submitted and whose activity needs
a closer look. Keep the roster in place while the teacher supervises.

**Access and progress** Reuse the Tests list's access wording and colors.
Center the access menu beside the submission fraction, including returned
work. Keep Publish or the date next to More. Give the title and date their
own line on phones. Keep drafts explicit and unavailable for student work.
Show the scope before changing access. For one make-up, name the student.
Confirm class changes against the group shown. Keep each green or red switch
with its lock and change that student's access immediately.

**Roster** Start with open students first for mixed access. Keep the initial
grouping stable across refreshes and individual toggles. Otherwise start by
last name. Name switches between first and last name A–Z. Keep Seen and Exits
visible on phones, with the work status symbol beside the name. Desktop adds
status text, Score and Away. Leave zero exits and zero away time blank. Only
checked students replace the submission fraction with a selected-count menu.
Opening a grading panel never selects a batch.

**Check** Try one make-up, everyone open and everyone closed. Check a student
and inspect someone else. Verify the access scope, switches and batch targets
on a phone, with a desktop sidebar and beside the grading panel.

## Test exits

Teacher · Tests → Selected test → Review · 2026-12-26

**Goal** See every student with new exits, including those below the fold.
Describe observed activity without assigning intent. Focus, window and
navigation events can overlap. Use the recorded exit total.

**Review** Treat the first observation as history. Highlight new increases
in amber and count affected students once in the Review button. Open the
same dialog from Review or a nonzero count. Take the teacher directly to
the student when opened from a count. Put **To review** first, then
**Earlier**. Use one shared card per visible group. The heading, count and
all student rows share a continuous pale amber background for **To review**
and a neutral grey background for **Earlier**. Separate groups and students
with space. Skip dividers and individual card borders. Keep the reminder
about intent to one short sentence and omit it when there are no exits.
Distinguish new exits from lifetime totals for the attempt.
Place the summary directly under the student’s name with no extra gap.
Show reasons and total time away without hover. Put a checkmark on the
right of each pending row. Make the entire row one button with a
**Mark reviewed** tooltip and a student-specific accessible name.
Group headings and earlier rows have no action.

**Acknowledgement** Tapping a pending row or activating its checkmark by
keyboard clears only that student's displayed increase. Preserve later
arrivals. Keep historical counts available in gray.
Opening a student, dismissing the dialog and checking a row leave new exits
pending. Review lasts for this open workspace only. It changes no access,
grades or student records. An incident timeline is deferred to phase 2.

**Check** Start with earlier activity. Increase two students' counts on one
refresh. Dismiss and reopen, review one at a time and check that totals remain
after the last alert clears. Check taps on names, notes and the checkmark,
keyboard focus after a move, and that scrolling or tapping a heading or
earlier row leaves counts alone. When the last pending row moves, only the
grey card should remain.

## Test editor

**Teacher’s goal (2026-12-23).** Build a test question by question, use shared
references and check the student experience before publication.

**What should be obvious.** Which question is active, how to move to another
one, and which changes affect the entire test. Keep question points and
navigation distinct from test-wide references and publication. Markdown edits
the whole test.

**Preview (2026-12-23).** Match the [student test workspace](./student-screen-intent.md#test-attempt),
including flags, navigation and review. Keep references pinned and resizable
on desktop and available on demand on mobile. A teacher can try a
submission without changing student work. The star sets maximum points.
The flag marks a question to revisit.

**Try without hints.** “You just checked an assignment draft. Now revise the
second question using the test reference, check what students will see and
leave the test private.” Observe whether the teacher finds the familiar actions
and can tell what will change before acting. Verify that the other questions
are intact and that the test remains a draft.

## Daily attendance

**Teacher decision (2026-12-24).** Find the right student and mark attendance
without losing your place. Keep the date, hours, available QR action and More
together on one row. Use a named clock button when the hours cannot fit.

Use one sortable Student column. Wrap names when space is tight. Keep IDs
available through More and hidden by default. Show P, L and A on the totals
and the selected marks so color alone never conveys the decision. This is
specific to Daily. Keep the [general attendance counts](./status-catalog-audit.md#shared-catalog-boundary)
number-only. Preserve undo, scan evidence, sorting and the existing rules for
manual corrections. If Bara hasn’t confirmed saved hours, point the teacher
back to [Attendance hours](#attendance-schedule-dialog) to retry delivery.
Never ask them to save the same hours again.

**Name order (2026-12-24).** Teachers should be able to switch between a
class list and the names students use in class with one tap. Show the active
field in the heading, First name or Last name. Shorten it to First or Last
on narrow rosters. Tap the heading to switch fields. Both always run A–Z.
Keep sorting out of More. Tapping a student still opens their log.

Default to last name and remember the field for each signed-in teacher across
classes and sessions in this browser. Ignore any previously saved direction.
Temporary ID, log, scan and attendance sorts preserve that preference. Use it
for name tie-breaks. The first tap on the name heading restores the saved
field after a temporary sort. The next tap switches fields.

**Log cells.** Leave an unwritten log blank at every width so completed work
stands out. Keep the missing status available to screen readers. On desktop,
put marks next to the student, followed by the log preview. On narrow rosters,
show a checkmark for a completed log.
Keep the student's log one tap away. Use the same layout when the open log
narrows the desktop roster. On phones, keep touch targets at least 44px.

**Try without hints.** “Alexander Chen is here and Alexandra Chen is late.
Record both, correct a mistake and find who wrote a log today. Check today's
hours and then go back one day.” Look for wrong-row taps and whether the
teacher can distinguish log completion from attendance.

**Check the preference.** “Put the class in reverse first-name order. Check
who is late, then return to your usual order. Close and reopen Daily.” Check
for a single selected option and the same order on return.

## Attendance schedule dialog

**Teacher’s goal.** Set regular hours once. Most days should need no work.
Changing one date to a short day should leave the regular schedule intact.

**What should be obvious.** Which date and hours apply, whether an edit changes
one day or a reusable schedule, and whether a saved change in Pika has reached
Bara. If a time is locked, make the limit clear where the teacher would edit it.

**Decision, 2026-12-30.** Use the [Today timetable](./teacher-today.md#account-timetable)
layout for Daily and live attendance. Show **Attendance hours**, the date and
classroom, and a selectable row with hours for each schedule. Keep the default
recognizable. Offer **Set up hours** for first use. Keep **Edit schedules**
(add and edit reusable schedules) separate from **Apply for today** or the
selected date. A choice stays local until Apply. Keep the schedule visible on
delivery failure and allow retry without duplicating writes. Keep immediate
[location changes](./attendance-schedules-rooms.md#attendance-location) behind
one row showing the school and room. Returning keeps the pending choice.

**Delivery recovery, 2026-12-31.** After Back or reopening the same classroom
and date, keep **Retry delivery** available for the saved schedule. A one-day
retry covers just that date. A timing retry covers the original scheduling
window, even after midnight. Retry only unconfirmed dates when a separate
date falls outside that window. Returning to a date restores its warning and
retry. Delivery for another date can clear it only if that delivery covers
the outstanding window. A different local choice still requires explicit Apply. If the latest
schedules cannot load, show **Hours saved** and **Reload schedules**. Hide
stale choices, keep Location usable and return keyboard focus to the retry
after reloading. Only clear the warning after delivery is confirmed.

**Try without hints.** “Friday ends early this week. Set attendance to close at
noon that day and check when it closes on Monday.” Observe whether the teacher
can predict the scope before saving. Verify Friday changed and Monday kept
regular hours. With a simulated Bara failure, check whether the teacher can tell
what Pika saved and what still needs attention. Close, fail the next read,
check Location, reload and retry. Verify one save and two delivery attempts.

## Test actions

**Teacher decision (2026-12-23).** Keep the draft editor focused on writing,
previewing and publishing. Keep deletion in the test workspace. A separate
Settings menu in the editor confused authoring with returning results and
duplicated a destructive action.

**Authoring layout (2026-12-23).** Use one column for an assignment's
instructions. A test needs a second column so teachers can move between
questions while keeping the current prompt in view. Keep the title and
Write / Markdown together. In Write, derive each list entry from the prompt
as it changes. Teachers never supply question titles. Highlight the current
question. Anchor a full-width, blue-tinted Add question button below the
scrolling list. Give the phone plus the same color and outline. Keep Publish
as the only solid primary action. Put question-specific actions in the
ellipsis menu. Reveal an empty sample solution on request.
Markdown edits the entire test and uses the full width.

**Footer.** Keep References and its count on the left. Open an anchored panel
to find, add or edit documents, with search for more than six. Use the quiet
red trash icon from assignment requirements for removing a reference. Keep save
feedback, Preview and Publish on the right. A published test shows its date
control there. Keep the footer in reach through long lists and long prompts.

**Phone layout.** Open the same list from a list icon beside Add question.
Use named icons for modes and draft actions. Use a T and chevron for Format.
Keep desktop action labels and name the choices in the publication menu so
a teacher can check the action before releasing a test.

**Question points.** Teachers set the maximum for the current question.
Show a circled star and one editable number on phones and desktop. Label it
“Maximum points” for screen readers and in the tooltip. A test total beside
this field can look like an earned score. Keep the question counter separate.

**Question navigation.** Keep the current question number editable. Attach
the read-only count to its right edge with a shaded background and no slash.
Announce the total with the field so teachers can tell how far they can jump.

**Try without hints.** “On your phone, make the first question worth five
points. Find the question about shade, check the field notes, then jump to
the last question. Check the student view of the draft and leave it private.
Where would you remove the whole test?” Verify that the teacher can return to
the draft and find the management action without deleting anything.

## Return test work

**Teacher decision (2026-12-23).** Explain result visibility when the teacher
returns work. Flag ungraded responses before confirmation so the teacher can
stop and finish marking. Returning work makes results visible and leaves
student editing closed.

**Try without hints.** “One student still has an ungraded answer. Check what
would happen if you gave the class their results now, then leave the work
private.” Verify that the teacher can identify the consequence and cancel.

## Gradebook visibility

**Teacher decision (2026-12-23).** A teacher looking at one student should
know before touching the switch that it affects the whole class. Turning it
on lets each student see their own live Grades tab. Turning it off leaves
returned marks and feedback available in Classwork and Tests.

**Toolbar refinement (2026-12-24).** On desktop, show Average and Median
at the left and “Reveal Grades” beside the switch. On phones, give the student
picker the available width and keep percentage display, the audience switch
and More beside it in a single row. Omit the visible switch label on phones.
Keep the group icon, the accessible name “Reveal Grades for the whole class”
and an action tooltip that names the class. Selecting a different student
changes only the marks in view. Keep all controls within reach while saving.

**Try without hints.** “On your phone, open one student's marks. How would
you let students check their current grade? Before you make that change,
who would it affect? If you turn it off later, where can students still
read feedback you returned?”

## Reviewing a screen

Use the local app with a sample teacher on desktop and phone. Give only the
task. Record the first action, any detours and what the teacher expects to
happen. Automation can check the resulting state. A scripted click path alone
cannot tell us whether a first-time teacher would find it.

## Archived classrooms

**Teacher · 2026-12-25 · Archived and Restore confirmation.** Find last term’s
submissions without reopening the class to students. Show whether the list is
current, what happened to this classroom and the next safe action. Keep recovery
separate from Unarchive, which gives students access again. A missing response
cannot prove an empty list or failed restore. Checking progress must not repeat
the operation.

**Try without hints.** The connection dropped while you were bringing back last
term’s History classroom. Find out whether you can open it and whether students
can see it. If you cannot verify the result, find what to give support without
sharing student details.

**Teacher · 2026-12-25 · Archived Classwork and assignment preview.** Read
an unreleased assignment without entering an editor. The classroom banner
explains that only Unarchive enables changes and gives students access again.
Keep the existing preview and its close control. Opening it cannot save,
publish or offer to retry a save.

**Try without hints.** Read the instructions for last term’s draft. Can your
students see this classroom? What would change that?

## Announcements

**Agreed 2026-12-26.** A teacher returning to Announcements should immediately
find unfinished messages and see what students will receive next. Show drafts
by last save, then scheduled messages by next release. Keep these above Posted
even when the draft is older than the five most recent posts. Show the Toronto
release time separately from the date chosen for Calendar.

Keep one Create announcement action. A compact preview opens the full message
and its links. The pencil edits. Keep Delete under More in the editor and name
the message in the confirmation. A destructive action should never be easier
to find than revising a message. Archived classrooms still support reading.

**Try without hints** — Six posts have gone out since you began a project
reminder. Finish the draft, check when the field trip reminder goes out, read
the full lab instructions and correct a typo. Back out of deleting the reminder
and check that the edits remain.
