# Teacher Today

[Teacher intent](../../../product-intent.md#teacher) → [design authority](../../../../DESIGN.md#authority-model) → [shared UI rules](../stable.md) → Today.
See the [screen index](../screen-intent.md) for related classroom tasks.

## Purpose

Run a teaching day across classrooms from one optional workspace. A teacher
should be able to prepare, teach a split class, adjust the next lesson and
follow up with students without repeatedly opening individual classrooms.
Keep each day self-contained. A teacher can look ahead without processing
yesterday's work first.

| When | First priority | Keep within reach |
|---|---|---|
| Before school | [Find the day’s lessons](#find-and-resume-the-day) | [Set periods or today's hours](#account-timetable) |
| During class | [Teach the current period](#live-period) | [Mark attendance](#split-class-attendance) and [edit the lesson](#edit-the-current-lesson) |
| Between classes | [Review the next days or weeks](#plan-the-week) | [Compare a related section](#offer-a-selective-lesson-update) |
| After school | [Review concerns](#follow-up) | [Prepare a private email](#prepare-email) and adjust the week |

**Scope.** Teacher only. Decisions began 2026-12-27 and were organized by task
on 2026-12-30. Examples use synthetic classes. The sections below describe
agreed behavior when available. [Future planning](#adjust-a-plan) and the
[device preview](#experimental-phase-2-device-preview) are separate.
Use the [engineering plan](../../../plans/teacher-today.md) for dependencies
and release references. A design decision does not establish deployment.

## Guiding principle

The teacher manages the classroom. Pika manages the relationships. Enter information once anywhere. Calendar, Daily, Classwork, Tests and Today reflect the same underlying authorized records where relevant, without routine sync, required lesson completion or duplicate maintenance. A Calendar due date change updates the assignment without publishing it. Scheduled or assumed delivery stays distinct from confirmed delivery.

Ask only about consequential decisions. A local edit stands alone. An optional, dismissible offer to apply it elsewhere requires an explicit choice and existing safeguards. AI, Course Plan maintenance and Blueprint reconciliation are optional and stay out of the daily path. At term end, teachers can select reusable changes.

## Find and resume the day

**Role and surface** — Teacher, Today and classroom navigation.

**Goal** — Find the day's work across classes and return to a classroom without losing context.

**Decisions** — Today is an optional teacher-wide home. The same header on desktop and phone has a labelled two-option switch for Today with a sun and Classrooms with a school icon. Remember the selected home per teacher only when the switch is activated, including reselecting it; links and bookmarks do not change the preference. Have the logo return to it. Explicit Classrooms and Back to classrooms shortcuts open the classroom list without changing that preference. A classroom header offers a labelled Today shortcut with a sun beside the avatar, including on phone. Remember each classroom's tab with a safe Daily fallback. Preserve edits and exam protections during navigation. Students do not change.

**Day.** A named lesson opens today's plan in Calendar when available, with a Daily shortcut for attendance. Without a lesson, the Daily row stays and Calendar has a shortcut when available. Without Calendar, the row opens Daily. The class title restores the safe prior tab. When times are unavailable, keep saved order within class-day and dated-work groups. Do not infer shared periods or current times.

**Hierarchy** — Before class, show periods and preparation in time order. During class, lead with the current period and then the next. After class, show follow-ups. Put secondary work under More. A teaching period may contain people from separate sections who meet together, while sections in different periods may share curriculum. These relationships are independent. A shared attendance entry keeps rosters and actions separate. A shared warmup remains a future possibility.

**Rationale** — Teachers need a useful view of the day and a reliable way back to their work.

**Try without hints** — A teacher with two sections in period 3 and another in period 5 finds the active period, checks the next work, enters a class and returns to the prior tab without losing an edit. Repeat on a phone.

## Live period

**Decision, 2026-12-28.** With an [account timetable](#account-timetable) and live periods available,
let the teacher work in the current period's themed classroom cards. Collapse
upcoming periods while teaching. Show the room, hours and lesson for a single
future room and the period name for a group. Reuse the shared controls,
[Daily attendance](./teacher-screen-intent.md#daily-attendance) and Calendar
lesson saving. Defer day and timetable refresh during an open action or pending
operation. A stale day cannot start a new write.

**Try without hints.** At 10:30, find the two classes meeting now and the
lesson planned for the later section. Check that the next period remains
reachable and that an open draft survives a change of day.

### Split class attendance

**Goal.** Take attendance quickly without mistaking one section for another
or treating an unconfirmed save as complete. A teacher may be moving around
the room with a phone.

**Agreed behavior.** One Attendance action opens the current period and
becomes Done. Keep each classroom's roster, marks and save state independent.
Show how many students are unmarked in each classroom and its present, late
and absent counts in the open roster. Closing the list does not imply success.
Once all classrooms confirm completion, keep a quieter Attendance button
available so the teacher can check the counts again. Show unmarked students
and retain rows marked during the current opening for corrections. Use Daily
to revisit earlier marks after closing. Preserve Daily's handling of
late arrivals, overrides and retry. Keep pending or unavailable data distinct
from an empty or fully marked roster.

**Approved 2026-12-30.** For a split period, use one continuous list. Pin
the period, a shortcut per classroom with its remaining count, and Done.
Highlight the current section. A shortcut moves focus to the classroom
without closing either roster or losing corrections. Keep that classroom's
name, Daily link and P/L/A totals above its rows as they scroll. Align
each total with the corresponding touch targets, including on a narrow phone.
The teacher should be able to identify the last row's classroom and mark it
without scrolling back up. Distinguish similar classroom names even if
their colors match. Keyboard focus must stay visible when tabbing back
across the section boundary. Single classrooms need no shortcuts.

**Try without hints.** With 14 students each in P3 ICS3C and P3 ICS3U, find
the last ICS3U student, identify their class and mark a late arrival. Expect
13 unmarked in ICS3U and 14 in ICS3C. Correct the mark to present. After confirmation,
reopen attendance and check the totals. Repeat with a single long roster
and a failed save.
Verify that the other section's marks stay unchanged. Inspect the top and
bottom on desktop and phone. Record any lost context or unnecessary scrolling.

### Edit the current lesson

**Goal.** Change the current plan without losing a draft or changing another
class. Offer the pencil only for an existing available lesson with Calendar
access. Keep Calendar, Cancel and Save available. Use the Calendar navigation
warning for a changed lesson or pending save when leaving, closing or
reloading. A pristine, saved or explicitly cancelled editor allows navigation.
Keep the draft and warning on failure or a stale revision. Require reload on
conflict. Delivery history, automatic completion and propagation stay outside
this action.

**Try without hints.** Shorten P3 ICS3U's lab. Check that P5 ICS3U and the
other P3 class are unchanged. Repeat after someone else revises the source.
Check that the teacher can recover their draft without overwriting that edit.

## Plan the week

**Decision, 2026-12-28.** See two weeks of classroom plans by period and make a local change without leaving the planning context.

**Decisions** — Day is the default and Week is available behind the Today flag independently of live-period and timetable flags. Navigate by week and show a two-week calendar grouped by period with a separate row for each classroom. On phones lead with the date. More → Show empty weekends uses teacher-scoped localStorage, defaulting on for desktop and off for phone when no preference exists. An explicit preference overrides those defaults. Never hide today or a weekend with classes or work. Shade empty weekends and keep them narrow on desktop and compact on mobile when shown.

**Decision, 2026-12-30.** A teacher checking what comes next should see today's sections and the nearest deadlines without scrolling past earlier lessons. On desktop label the full two-week span, quieten past dates without disabling them and highlight today's column. Pair Today and Tomorrow with weekdays where space allows.

On phones open the current week at today. Keep week navigation and the selected week's visible dates just below the app header. A date jump or Today places focus on that day's card, clear of both headers. Keep earlier days and the following week reachable by scrolling. Leave the teacher in place on a background refresh. Show missing-data notices on entry. Fit the lesson and assessment side by side when they fit, wrap longer content and keep Toronto due times and Draft visible. Tapping a chip opens Move date without a tooltip covering it.

Add or edit each section’s Week lesson directly on an in-term class day with explicit Save. Move each section’s assignments and tests only within their own classroom by dragging or using a chip date picker. Preserve the existing Calendar safeguards, Toronto due times, draft status and publication. No carryover, automatic propagation, completion tracking, AI prompts, separate maintenance or student changes belong to this slice.

**Hierarchy and reference** — Reuse Calendar, Today and `@/ui` controls with Lucide icons and semantic theme tokens. Extend the existing planning composition for two weeks. Keep actions keyboard accessible with 44px targets and clear focus.

**Try without hints** — Open Week on Wednesday with two P3 classrooms and a later P5. Find Thursday's due work and Friday's draft test, jump back to an earlier day, then return to Today from another week. Check both themes, keyboard focus under the toolbar and all seven dates at 320px. In a synthetic split period, find each classroom's plan, add a lesson to one eligible day and save it, then move its draft work to another date without changing the other classroom. Repeat on a phone and with a keyboard. Check empty, loading, unavailable, blocked storage, edit, cancel, save, conflict, failure and focus-return states.

### Offer a selective lesson update

**Teacher decision, 2026-12-29.** Lessons in related sections can diverge. After a confirmed edit to one existing linked lesson, offer each eligible related lesson separately. In Week, show a pale info strip below the source classroom row across the desktop grid and below the source row on phone. Show a small Saved signal on the source. Name the target classroom and its civil date. Distinguish duplicate names using saved timetable periods in both Week and Calendar. Include the section and date in each action’s accessible name. Withhold destinations that remain ambiguous. Never show a join code to disambiguate them. When a comparison closes, restore focus to the action or its source if the action has gone away. Apply is available only when its text exactly matches the source before the edit. Otherwise show Compare changes. Dismiss with the labelled X. An empty target list needs no strip.

The compact comparison names the target and date, shows the source before and after and the current target, and provides editable proposed target text. Preserve the complete target, including exit tickets. An ambiguous or oversized proposal starts with the original text and requires an explicit edit. Keep cancels. Update applies only that target. After a confirmed write show the target updated with Undo and X. Undo uses the returned revision and cannot overwrite a later edit. Failures preserve the draft and conflicts ask the teacher to re-open the lesson. Preview failure is distinct from source save success. New edits and navigation end the offer. Dismissal never writes and no change cascades automatically.

**Reference and reuse.** Reuse Week and Calendar planning, the Pattern Lab controls, Button, IconButton, DialogPanel and FormField. Extend existing save completion and create a feature-local shared strip and controller for these two adopters. Use semantic tokens, Lucide X and 44px controls. No student changes, global settings, inferred links, automatic AI or bulk propagation.

**Try without hints.** With synthetic linked sections P3 and P5, edit P3, find and apply the P5 offer, undo it, then edit a divergent P5 through comparison and dismiss another offer. Repeat on desktop and phone in light and dark. Check loading, empty, pending, preview failure, conflict, failed write, navigation and keyboard focus. Keep the target date visible through Undo. Rotate the device during a comparison and after Apply. Preserve the draft and Undo without checking again. A stale or unconfirmed write preserves any draft and asks for a fresh lesson before retrying. Verify repeated instructions in the source never suggest changing an unrelated line in the target.

## Follow up

**Teacher decision, 2026-12-28.** On Today Day, below the periods, show one
quiet full-width row with ListChecks, Follow up, a unique student count and a
chevron. Do not put names, grades or notifications on the launcher. A saved
email may have a separate quiet resume row. Week and student views stay as they
are. Classroom entry is described in the [teacher screen intent](./teacher-screen-intent.md#follow-up-from-a-classroom).

**Goal and hierarchy.** Review concerns across classrooms, choose whom to
contact and prepare an email without sending it from Pika. The dialog puts the
classroom picker beside its title, then compact reason filters with counts.
Each student appears once with all applicable classroom concerns; selecting a
classroom removes the repeated classroom label. A row opens details, while its
checkbox selects separately. Show the selection count and Prepare email in a
sticky footer. Select all excludes contacts from the last seven days, but a
teacher can select them manually. Changing scope keeps the reason and clears
selection. Back preserves the review state.

**Review order, 2026-12-30.** A teacher should see students with overlapping
concerns before scanning a long list. Within the selected classroom and reason,
count each kind of concern once per student. Show Multiple concerns first
(three types before two), then One concern. Keep the existing contact and name
order for ties. Put Recently contacted last, even for multiple concerns.
Show counts on nonempty groups. Do not infer urgency or select anyone by default.

Use the full filter names Missing work, Missed tests and Below 60% with counts
including zero. Stack counts above labels on a phone. Put the classroom beside
the name when space allows, with reasons and any applicable grade underneath.
Wrap longer names and classroom lists. Keep details and email actions separate
from selection. Select all shows how many students are eligible and how many
recent contacts it excludes. The same rules apply from a classroom.

**Scope.** Details show only selected-scope work, Toronto due
dates, missed tests labelled No attempt and applicable grades.

**Try without hints.** In a 32-student list, locate the student with missing
work, a missed test and 56% on the first phone screen. Check that Select all
skips a recent contact and that you can still choose them manually.
Find a student with concerns in two classes, narrow
the review to one classroom and check that only that classroom's work appears.
Return from details without losing the filter.

### Prepare email

**Goal.** Prepare a message for the school email system while protecting
student identities and preserving the teacher's draft.

**Teacher decision, 2026-12-30.** Switching between Pika and school email
should not require remembering which field was copied. Identify school email
as the place to send. Keep the class, reason and expandable BCC count together.
Give each field its own Copy action. Highlight the next uncopied field in
address, subject, message order without forcing that sequence. Keep a successful
check beside each field for this open draft only. A check means the last copy
of that field succeeded. It cannot confirm a paste or delivery.

Allow another copy. Reset a field on edit or failed copy, and clear the address
check when recipients change or verification fails. Keep Save draft and Mark
contacted separate. When reopening a saved draft, explain removals beside the
current recipients. Count students within one class and classroom selections
across classes, since a student may remain through another enrollment.

**Safety and recovery.** A guardian
action requires one explicit classroom and an unambiguous active binding;
explain missing or ambiguous contacts in terms of the Roster. Individual
emails have one reviewed recipient. Group emails use a generic identical
message, deduplicated student BCC recipients and no names or marks. Subject and
message are plain editable text. Copying and saving never mark anyone contacted;
marking requires explicit confirmation that the email was sent elsewhere, with
batch Undo. A saved draft can be edited or deleted and resumes across devices.
On reopening, revalidate its original targets; explain removed recipients,
never add new ones or silently retarget an individual. Preserve dirty edits
through failures and require an intentional close. Browser Back, Forward or swipe-back asks before discarding; Cancel or Escape retains the exact edit and classroom, and Discard closes Follow up on the original page. Preserve ordinary Back and Forward history after closing or saving. Explain loading, partial
reads, conflicts and retry without calling an unknown count zero.

**Recovery and limits.** Refresh saved metadata in the panel without replacing an open revision or edits. When a saved revision changes, allow a verified Save as new or discard and reopen. Clear displayed addresses after verification fails. Show the newest 300 saved emails with an explanation when older ones exist; limit preparation to 300 classroom selections. Keep an open Follow up panel through Toronto midnight.

**Reference and reuse decisions.** Reuse Today Day and TeacherTodayWeek for
the launcher and scope controls, teacher operational tables for row rhythm,
GradebookToolbar for compact controls, and `@/ui` DialogPanel, Menu/Select,
Button, Tooltip and SegmentedControl where their contracts fit. Extend the
existing classroom navigation with an optional action. Create only feature-local
dialog composition and state. Use semantic theme tokens, Lucide icons and 44px
keyboard targets. Check desktop and narrow phones, light and dark, focus return,
empty, loading, partial, error, conflict, dirty and success states. Students
are not applicable because the feature is teacher-only.

**Try without hints.** Starting with two synthetic classrooms, find the
students with missing work, inspect a student appearing in both, exclude a
recently contacted student, and prepare a generic email for the rest. Switch to school email and back after copying two fields. Identify the
remaining field, edit the subject and check which parts need copying again.
Save the draft and reopen it on another device after one issue is resolved, and verify the removed
recipient is explained. Confirm that no message was sent or contact marked.
Repeat with a missing guardian, a conflicting draft edit, keyboard and phone.

## Account timetable

**Decision, 2026-12-27.** Let teachers explicitly group classes and choose
regular or short hours across devices. Never infer a split period merely from
a matching label or time. Distinguish Today’s teaching periods from a
[classroom attendance schedule](./teacher-screen-intent.md#attendance-schedule-dialog).

**Short day, 2026-12-30.** In **Teaching periods**, show the Toronto date
and “All scheduled classes” above Regular and Short day. Keep split classes
together under one period, with hours aligned for scanning. State that
attendance hours stay the same. **Edit periods** changes the reusable timetable.
**Apply for today** changes the selected day only. Keep setup on the left and
Apply on the right, visible while the preview scrolls. Use the same dialog
layout for [attendance hours](./teacher-screen-intent.md#attendance-schedule-dialog).

**Try without hints.** “School ends early today. Check when both P3 classes
and P5 will meet, then switch just today. When will attendance close?” Check
that the teacher predicts the independent hours and tomorrow's regular day.
Close a preview without applying and check that the original choice remains.

When both teacher Today and teacher timetable server gates are enabled, extend the same Today cards, date, schedule dialog and Pattern Lab controls with account persistence. Account mode takes precedence over the development device preview and never reads or transfers its periods. Remove the device label in account mode. Save quietly; keep the editor and draft open on failure and retry against the same revision. Unavailable schedules leave classroom actions usable with an explicit retry. A conflicting revision shows a fixed warning and offers an explicit reload; a successful reload closes the editor and discards the stale draft, while a failed reload keeps the warning and permits another reload. Removing all visible periods clears visible entries while hidden assignments remain saved. A short-day selection applies only to its Toronto date. Verify the account and device modes, failed saves, retry and cross-device refresh with synthetic examples.

Keep the schedule launcher unavailable while a timetable read or explicit retry is in progress, so an older draft never receives a newer revision. A foreground refresh waits for an open dialog and for any in-flight request. At Toronto midnight, keep an open period draft in place and refresh Today after it closes. Editing hours can be saved for the current Toronto date, dropping a prior-day override. A chooser left open from yesterday cannot apply its choice; explain that closing refreshes the day. A stale-day response has its own close-to-refresh message, distinct from a revision conflict. Reads and writes are time-bounded. Hidden or archived classrooms remain assigned in the saved timetable so they can return on unarchive; only currently available classrooms appear in the chooser and grouping.

Account edits conflict when the visible assigned classrooms change, even if the saved revision has not. Hidden members follow an unchanged visible group through rename or retiming; otherwise they retain their original period. A saved short-day choice survives while any merged period has short hours, including hidden periods; only Apply sets a day choice.

Account recovery. If a day choice is out of date, teachers cannot apply it. They can still edit hours. If saving or clearing hours encounters an out-of-date day, keep the draft and retry for the current Toronto date using the same revision. If an assigned classroom is missing from Today, pause editing and saving and keep any draft. Show “Classrooms changed.” and offer “Refresh Today” to refresh the whole page.

**Try without hints.** Put ICS3C and ICS3U together in period 3 and a second
ICS3U in period 5. Change only today's hours, then check the saved periods
on a second device. Try concurrent edits, a missing classroom, failed saves
and a chooser left open past Toronto midnight. Check the previous hours and
unsaved draft remain recoverable where applicable.

## Adjust a plan

**Future direction, 2026-12-27.** These planning and AI scenarios are outside
the current Day and Week acceptance criteria. The current sharing decision
is [selective lesson updates](#offer-a-selective-lesson-update).

**Goal** — Adapt one section and understand how it differs from another while keeping shared outcomes visible.

**Decisions** — Period 3 courses C and U can meet in one period without sharing rosters or curriculum. Period 3 U and period 5 U can share curriculum without requiring the same pace. Preview 20 minutes of review and 55 minutes of lab for period 3 U while period 5 keeps its 75-minute lab. Keep section-specific edits and moves direct. An optional explicit choice may apply a local edit elsewhere. Preserve delivery history and support comparison and undo. Alignment is around outcomes. Buffers are intentional.

**Hierarchy** — Stay quiet when work fits. In the last available buffer, a subtle suggestion may have a one-tap X. Use amber when required work will not fit before a fixed test, with Keep my plan available. Dismiss without a queue or confirmation. Offer brief undo, remember declines and resurface only after a material change. Allow proactive suggestions to be disabled independently of on-demand help.

**Rationale** — Teachers control local pacing and can see why a suggestion matters. Prerequisites must be inspectable and correctable with evidence. Feedback follows a lesson and does not automatically establish mastery. Dates, publication and grades never change silently.

**Try without hints** — A teacher shortens one section's lab after a review, checks another section and leaves its plan unchanged. Later, a fixed test makes required work impossible to fit. The teacher keeps the plan and sees no repeated suggestion until the facts materially change.

## Experimental Phase 2 device preview

**Role and goal** — A teacher explicitly groups authorized classrooms into named periods to find current and upcoming work. This development-only preview stores short labels, hours and classroom IDs on this device. Attendance remains separate and available through each classroom's Daily link. This is not production approval.

**Hierarchy and reference** — Extend the existing Today cards with one shared period heading and independently colored classroom cards. Reuse the Today header and Pattern Lab dialog, button and form controls. Only the current or next period gets an indicator; other work remains accessible in its normal order. Teacher only; student view is unchanged. Review light and dark at desktop, 390px and 320px, including empty, partial, setup, edit, alternate schedule and blocked-storage states. The primary signal is the current or next explicit period.

**Try without hints** — Set up a split period and a separate period, find their classroom actions, set short-day hours and apply them for today, then return to regular hours. Check that each Daily and work link opens its own classroom. Review configured periods at a glance, edit one at a time, and remove all periods to return to an unconfigured day. Short-day hours must be set before they can be applied.

Short day applies only when at least one period has hours and an available classroom meeting today. Otherwise retain regular grouping and show the remaining classrooms without inferred times. Preserve a saved short-day choice through temporary room unavailability or an off day, including when editing periods; clear it when all short-day hours are removed. Editing moves focus to the open period (or Add period when empty); Back keeps focus in the dialog.
