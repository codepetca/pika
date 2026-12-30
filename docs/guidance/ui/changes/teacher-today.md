# Teacher Today

Proposed and unshipped. Agreed 2026-12-27. See the [engineering plan](../../../plans/teacher-today.md). Examples are synthetic.

## Guiding principle

The teacher manages the classroom. Pika manages the relationships. Enter information once anywhere. Calendar, Daily, Classwork, Tests and Today reflect the same underlying authorized records where relevant, without routine sync, required lesson completion or duplicate maintenance. A Calendar due date change updates the assignment without publishing it. Scheduled or assumed delivery stays distinct from confirmed delivery.

Ask only about consequential decisions. A local edit stands alone. An optional, dismissible offer to apply it elsewhere requires an explicit choice and existing safeguards. AI, Course Plan maintenance and Blueprint reconciliation are optional and stay out of the daily path. At term end, teachers can select reusable changes.

## Find and resume the day

**Role and surface** — Teacher, Today and classroom navigation.

**Goal** — Find the day's work across classes and return to a classroom without losing context.

**Decisions** — Today is an optional teacher-wide home. The same header on desktop and phone has a labelled two-option switch for Today with a sun and Classrooms with a school icon. Remember the selected home per teacher only when the switch is activated, including reselecting it; links and bookmarks do not change the preference. Have the logo return to it. Explicit Classrooms and Back to classrooms shortcuts open the classroom list without changing that preference. A classroom header offers a labelled Today shortcut with a sun beside the avatar, including on phone. Remember each classroom's tab with a safe Daily fallback. Preserve edits and exam protections during navigation. Students do not change.

Phase 1 is in development behind an optional gate and is unshipped. A named lesson opens today's plan in Calendar when available, with a Daily shortcut for attendance. Without a lesson, the Daily row stays and Calendar has a shortcut when available. Without Calendar, the row opens Daily. The class title restores the safe prior tab. When times are unavailable, keep saved order within class-day and dated-work groups. Do not infer shared periods or current times.

**Hierarchy** — Before class, show periods and preparation in time order. During class, lead with the current period and then the next. After class, show follow-ups. Put secondary work under More. A teaching period may contain people from separate sections who meet together, while sections in different periods may share curriculum. These relationships are independent. A split period may offer a shared warmup and attendance entry with counts, while rosters and actions remain separate.

**Rationale** — Teachers need a useful view of the day and a reliable way back to their work.

**Try without hints** — A teacher with two sections in period 3 and another in period 5 finds the active period, checks the next work, enters a class and returns to the prior tab without losing an edit. Repeat on a phone.

## Follow up

**Teacher decision, 2026-12-28.** This feature is approved for implementation;
it is not evidence of a release. On Today Day, below the periods, show one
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

**Safety and recovery.** Details show only selected-scope work, Toronto due
dates, missed tests labelled No attempt and applicable grades. A guardian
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
recently contacted student, and prepare a generic email for the rest. Save it,
reopen it on another device after one issue is resolved, and verify the removed
recipient is explained. Confirm that no message was sent or contact marked.
Repeat with a missing guardian, a conflicting draft edit, keyboard and phone.

## Plan the week

### Offer a selective lesson update

**Teacher decision, 2026-12-29.** After a confirmed edit to one existing linked lesson, offer each eligible related lesson separately. In Week, show a pale info strip below the source classroom row across the desktop grid and below the source row on phone. Show a small Saved signal on the source. Name the target classroom and its civil date. Distinguish duplicate names using saved timetable periods in both Week and Calendar. Include the section and date in each action’s accessible name. Withhold destinations that remain ambiguous. Never show a join code to disambiguate them. When a comparison closes, restore focus to the action or its source if the action has gone away. Apply is available only when its text exactly matches the source before the edit. Otherwise show Compare changes. Dismiss with the labelled X. An empty target list needs no strip.

The compact comparison names the target and date, shows the source before and after and the current target, and provides editable proposed target text. Preserve the complete target, including exit tickets. An ambiguous or oversized proposal starts with the original text and requires an explicit edit. Keep cancels. Update applies only that target. After a confirmed write show the target updated with Undo and X. Undo uses the returned revision and cannot overwrite a later edit. Failures preserve the draft and conflicts ask the teacher to re-open the lesson. Preview failure is distinct from source save success. New edits and navigation end the offer. Dismissal never writes and no change cascades automatically.

**Reference and reuse.** Reuse Week and Calendar planning, the Pattern Lab controls, Button, IconButton, DialogPanel and FormField. Extend existing save completion and create a feature-local shared strip and controller for these two adopters. Use semantic tokens, Lucide X and 44px controls. No student changes, global settings, inferred links, automatic AI or bulk propagation.

**Try without hints.** With synthetic linked sections P3 and P5, edit P3, find and apply the P5 offer, undo it, then edit a divergent P5 through comparison and dismiss another offer. Repeat on desktop and phone in light and dark. Check loading, empty, pending, preview failure, conflict, failed write, navigation and keyboard focus. Keep the target date visible through Undo. Rotate the device during a comparison and after Apply. Preserve the draft and Undo without checking again. A stale or unconfirmed write preserves any draft and asks for a fresh lesson before retrying. Verify repeated instructions in the source never suggest changing an unrelated line in the target.

**Role and goal** — Teacher, Today. See two weeks of classroom plans by period and make a local change without leaving the planning context. This is proposed and unshipped.

**Decisions** — Day is the default and Week is available behind the Today flag independently of live-period and timetable flags. Navigate by week and show a two-week calendar grouped by period with a separate row for each classroom. On phones lead with the date. More → Show empty weekends uses teacher-scoped localStorage, defaulting on for desktop and off for phone when no preference exists. An explicit preference overrides those defaults. Never hide today or a weekend with classes or work. Shade empty weekends and keep them narrow on desktop and compact on mobile when shown.

Add or edit each section’s Week lesson directly on an in-term class day with explicit Save. Move each section’s assignments and tests only within their own classroom by dragging or using a chip date picker. Preserve the existing Calendar safeguards, Toronto due times, draft status and publication. No carryover, propagation, completion tracking, AI prompts, separate maintenance or student changes belong to this slice.

**Hierarchy and reference** — Reuse Calendar, Today and `@/ui` controls with Lucide icons and semantic theme tokens. Extend the existing planning composition for two weeks. Keep actions keyboard accessible with 44px targets and clear focus.

**Try without hints** — In a synthetic split period, find each classroom's plan, add a lesson to one eligible day and save it, then move its draft work to another date without changing the other classroom. Repeat on a phone and with a keyboard. Check empty, loading, unavailable, blocked storage, edit, cancel, save, conflict, failure and focus-return states.

## Adjust a plan

**Role and surface** — Teacher, Today and classroom planning.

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

## Account timetable

When both teacher Today and teacher timetable server gates are enabled, extend the same Today cards, date, schedule dialog and Pattern Lab controls with account persistence. Account mode takes precedence over the development device preview and never reads or transfers its periods. Remove the device label in account mode. Save quietly; keep the editor and draft open on failure and retry against the same revision. Unavailable schedules leave classroom actions usable with an explicit retry. A conflicting revision shows a fixed warning and offers an explicit reload; a successful reload closes the editor and discards the stale draft, while a failed reload keeps the warning and permits another reload. Removing all visible periods clears visible entries while hidden assignments remain saved. A short-day selection applies only to its Toronto date. Verify the account and device modes, failed saves, retry and cross-device refresh with synthetic examples.


Keep the schedule launcher unavailable while a timetable read or explicit retry is in progress, so an older draft never receives a newer revision. A foreground refresh waits for an open dialog and for any in-flight request. At Toronto midnight, keep an open period draft in place and refresh Today after it closes. Editing hours can be saved for the current Toronto date, dropping a prior-day override. A chooser left open from yesterday cannot apply its choice; explain that closing refreshes the day. A stale-day response has its own close-to-refresh message, distinct from a revision conflict. Reads and writes are time-bounded. Hidden or archived classrooms remain assigned in the saved timetable so they can return on unarchive; only currently available classrooms appear in the chooser and grouping.

Account edits conflict when the visible assigned classrooms change, even if the saved revision has not. Hidden members follow an unchanged visible group through rename or retiming; otherwise they retain their original period. A saved short-day choice survives while any merged period has short hours, including hidden periods; only Apply sets a day choice.

Account recovery. If a day choice is out of date, teachers cannot apply it. They can still edit hours. If saving or clearing hours encounters an out-of-date day, keep the draft and retry for the current Toronto date using the same revision. If an assigned classroom is missing from Today, pause editing and saving and keep any draft. Show “Classrooms changed.” and offer “Refresh Today” to refresh the whole page.

## Live period implementation slice

In development, unshipped: the teacher-only current period extends the existing themed Today room cards. It requires the account timetable and server flag `PIKA_TEACHER_LIVE_PERIOD_ENABLED=true`; the device preview remains unchanged. Reuse Daily attendance and Calendar lesson saving through their existing owners, with independent classroom work. Reuse the existing cards and shared controls; extend their composition for inline attendance and lesson editing. Future periods collapse while a period is live. Keep timetable and day refreshes from interrupting an open action. Delivery history, cross-section propagation and automatic completion remain outside this slice.

The current period offers one Attendance action, changing to Done while open and a quiet Attendance control when confirmed complete. Each room retains its own roster and save state. A single-room future period shows its room, hours and lesson; grouped periods retain their name. The lesson pencil appears only for an existing available lesson with Calendar access. Calendar, Cancel and Save remain available in the editor; conflicts require a reload. Use the Calendar browser warning convention for a changed lesson or pending save when navigating to Calendar, closing or reloading; a pristine, saved or explicitly cancelled editor does not block navigation. Keep the draft and warning after a failed or stale save. Open drafts and pending operations defer day and timetable refresh, and a stale day cannot start a new write. The coordinator checked synthetic local teacher desktop and phone scenarios: P3-only lesson editing, concurrent conflict, separate roster marks, undo, retry, permission loss and confirmed completion, using simulated Bara responses only. Today reads one roster per visible section and saves lessons with guarded `PUT /api/teacher/today/lesson`. Service-only migration 361 checks owner, current Toronto day, lesson ID and `updated_at` in the Calendar transaction; conflict reload handles concurrent changes. Migrations 360 and 361 are required before enabling. The flag defaults off; disable it to roll back. No rollout is authorized.
