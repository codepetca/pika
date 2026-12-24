# Pika Session Log

Rolling recent session log for AI/human handoffs. Keep this file small; full historical session history lives in `.ai/JOURNAL-ARCHIVE.md`.

**Rules:**
- Append one concise entry for meaningful work, then immediately run `node scripts/trim-session-log.mjs` in the same change.
- Start each entry heading with a valid ISO date (`## YYYY-MM-DD ...`) so retention can identify the latest entries.
- CI allows at most 60 entries; the trim step compacts to the latest 40 entries by default so there is headroom for future appends.
- Use `node scripts/trim-session-log.mjs --check` to reject empty entries and verify the log is chronological and within the 60-entry cap.
- Keep enough recent entries for weekly automations to inspect roughly the last week of work.
- The trim step appends removed entries to `.ai/JOURNAL-ARCHIVE.md`, so trimming never loses history.
- Use `.ai/JOURNAL-ARCHIVE.md` only for historical investigation.

## 2026-12-17 — Number Tests from Gradebook order

Teacher and student Tests use the same T numbers as Gradebook across reversed lists, progressive loading and selected work. Teacher draft overlays retain the canonical title for ties. Published student rows receive the derived code while draft ordering keys stay server-side. Calendar and test access are unchanged. Checked desktop/mobile light and dark lists, submitted detail, loading and retry, keyboard navigation, deleting, drag cancellation and unpublishing. No schema or saved-title changes.

## 2026-12-17 — Share assessment number chips

Classwork and Tests show the Gradebook code beside the title for teachers and students. The Gradebook matrix stacks the same chip above a separately fading title and keeps code-only compact columns. The inspector shares the chip. Stored titles and marks are unchanged. Checked light and dark desktop and mobile layouts, keyboard focus, editor actions, and the forced-colours fallback.

## 2026-12-17 — Recover connected strokes on paper answers

Keep valid crops unchanged. On registered high-resolution sheets, trace connected side and bottom strokes onto a white margin. Preserve the upper cut and existing review rules. The synthetic capture matrix covers varied layouts, shifts, scale, contrasting ink, masking and unsafe cuts. No migration or grader change.

## 2026-12-17 — Paper scan repeat investigation

At 383fffa79 the inline grader checks saved writing per question, fetching page pixels before lookup. Local synthetic PDF experiments with one verified page per action reduced Storage bytes 35.6% across open, explicit grading and save for six 9-line questions plus a bubble page. Separate-page answers saved 0%. Start with bounded saved-reading batches, retain fresh checks on preview and save. No app or production changes. Two orderings, matching outputs and 173 targeted tests passed.

## 2026-12-17 — Batch saved paper readings on panel open

Group up to six neighboring answers sharing a page. Keep one verified raster per request, check each issued question and recheck the booklet before returning any crops. A synthetic six-answer scan plus bubble sheet went from 7 to 4 range reads on open (43.3% fewer bytes), or 17.8% fewer bytes through explicit grading and save. Matching results in both run orders. Explicit grading, preview and import remain separate. No migrations or live data.

## 2026-12-17 Teacher Daily idle reads

Teacher Daily now warms assignments and waits for Classwork or Announcements intent or use before fetching materials or announcements. The real-cache regression with mocked HTTP went from three idle reads to one. All 369 targeted tests and changed-file lint passed. Compare first-use timing separately before rollout.

## 2026-12-18 — Optional paper exam cover

Start the first Instructions reference with `# Question Booklet` for a separate cover with centered details, calculated marks and authored sections. A closing code block and caption share a centered card when space allows. Other tests retain the compact layout. Verified the first question on page two of three Letter previews and unchanged answer sheets. PDF and scan tests passed. Risk profile none.

## 2026-12-18 — Production migration 357 and assessment labels

Production [rollout 50291551453](https://github.com/codepetca/pika/actions/runs/50291551453) applied and verified only migration 357 from a0d4299ed. Confirmed history through 357, both SQL bodies, service-role execution, denial for anon and authenticated roles, and rejection of absent membership. Integrated the student assignment reader with the assessment chip changes in #1965.

## 2026-12-18 — Paper capture review

Verified detached marks stay held, copied rules cannot carry ink outside the answer and sloped rules stop side recovery. Expressed the unchanged scan stride by edge to clear the design policy check. Preserved main’s journal history during sync.

## 2026-12-18 — Paper answer headers

Show the leading course code and centre a four-character form label and three-digit booklet number above the page count. Use the same short form label in the question footer and keep the full form ID in the QR. Checked both course headers, the full footer title and QR identity across bubble and written pages.

## 2026-12-18 — Billing recovery alert timing

Require two adjacent failed monitoring checks per condition. Keep recovery errors immediate, including catch-up and partial analytics failures. Verified the alert and scheduler suites. Cloudflare rollout is separate.

## 2026-12-18 — Preserve saved answers across page-local QR failures

A conflicting continuation QR withholds only the affected reading. Access loss or a stale booklet stops the full panel load, including single-answer retries after oversized batches. Synthetic QR substitution and 189 targeted tests covered these paths. No live data or provider calls.

## 2026-12-18 — Paper scan integration

Combined request-scoped page reuse with bounded handwriting overflow. Each answer still gets its own crop after page verification. Saved reads do not change marks or initiate grading.

## 2026-12-18 — Seasonal Pika logo

Changed the in-app logo to the happy closed eye. Toronto dates select Santa from the Sunday strictly before Christmas through Dec 26 and New Year through Jan 2, with matching holiday artwork on student Daily. Verified all seven Christmas weekdays and open-page midnight transitions.

## 2026-12-18 — Daily read timing integration

Kept assignment warmup on Teacher Daily while deferring materials and announcements to intent or demand. Classwork and Tests retain the shared assessment labels.

## 2026-12-18 — Seasonal Pika dates

Updated the shared Toronto schedule to start Santa on the last Sunday at least six days before Christmas (Dec 13–19). A Monday Christmas now starts Dec 17. New Year runs from Dec 27 through the Friday of the first full Monday–Friday week after Jan 1. Both the logo and student Daily follow this calendar rule.

## 2026-12-18 — CPU measurements

Tested two independent changes locally. Reusing matched QR geometry on identical page pixels cut median synthetic repeat CPU from 162 to 28 ms. Sharing the layout and page lookup within one render cut session queries from two to one on teacher and student Home and detail loads. Rolling 30-day production CPU remains unverified.

## 2026-12-18 — Calendar doodles

Extended the shared Toronto logo and student Daily with 13 calendar-only designs. Fixed seasonal dates, Halloween week and Observatory lunar dates require no classroom schedule or student data. The Christmas and New Year rules are unchanged. Verified the calendar from 2020 through 2100, including the Valentine’s Day overlap.

## 2026-12-18 — Extra assessment labels

Renamed the Gradebook create action and item type to extra assessment and switched generated item codes to X1, X2, etc. No scoring or storage changes. Passed 158 targeted tests and checked teacher menu, dialog and X1 in Playwright with desktop/mobile light and dark fixtures.

## 2026-12-18 — Compact Daily doodle

Keep the decorative student Daily mouse at 32 px in both layouts. Browser measurements from 320 to 1440 px kept the date row at 20 px and the following content stationary with or without artwork.

## 2026-12-18 — Classroom reads and authentication startup

Joined student enrollments to active classrooms on home and detail. Deferred AuthKit in middleware and Pal event delivery modules until enabled. No session caching, policy or schema changes. Passed 95 targeted tests. Isolated Playwright/PostgREST reads fell from four to three on each enrolled student page, teacher counts unchanged. Checked archived and removed enrollment cases. Monthly CPU impact requires representative production traffic.

## 2026-12-19 — Paper, session and dashboard CPU

Separated verified faint QR recovery from direct geometry, deferred private range signing and removed per-pattern barcode allocations. Shared fresh watcher reads only with later synchronous list callers. Joined member calendar preflight, reused per-snapshot Toronto boundaries and deferred notification fallback modules. No schema, grading, polling or rollout changes. Isolated paper mark/return, notification SQL, class-day SDK and forced cleanup passed. Synthetic repeat faint-code CPU fell from 203 to 21 ms locally. Monthly impact needs production traffic.

## 2026-12-19 — Classroom background CPU

Combined simultaneous shared student schedule and notification misses under one authentication with independent membership checks. Scoped schedule and lesson reuse to the actor for 60 seconds, kept explicit retries, removed idle tab reads, bounded focus refreshes and slowed ordinary session polling outside Tests. Reused static CSP directives with fresh nonces. Local production Chromium verified both roles and one student dashboard request. Measure billed CPU after representative school days.

## 2026-12-19 — Protect assignment autosave during badge delivery

Production review caught a late dashboard update restarting the student assignment read and cancelling a scheduled save. Preserve the current first-view callback without coupling document loading to badge state. Regression checks cover typing before dashboard delivery with both available and blocked browser storage.

## 2026-12-19 Stream room check-in feedback

Validated live room scans stream a non-interactive waiting screen during session lookup. Local progress and playful phrases stop on the result. The existing poster tap, teacher routing, attendance request and expiry rules remain in place. Verified with synthetic delayed responses in both themes. No change to Bara or Daily.

## 2026-12-19 — Confirm room attendance with the seasonal Pika mouse

The streamed check-in card uses the shared server-rendered mark for today's Toronto date. A soft highlight crosses the filled arc while the result is pending, even after progress pauses. Reduced motion disables both effects. The confirmed class name and time use larger text. Tap anywhere on a single confirmation to open Today. Multiple results link each confirmed class separately and preserve retry. No prefetch, polling, new attendance requests, auth or schema changes.

## 2026-12-20 — Review teacher screens and Pattern Lab

Reviewed classroom home and all ten teacher sections with synthetic desktop data at ff61d1ea. Reproduced Pattern Lab losing the Workspaces tab on refresh and Roster enabling student actions for an unchecked highlighted row. Recommended separating current screens from experiments and aligning selection across tables. No product changes or classroom writes. Risk profile none.

## 2026-12-21 — Align teacher workflows and rebuild the Pattern Lab screen guide

Teacher screens now follow classroom navigation with 14 reproducible synthetic captures, source and guidance links, and separate experiments. Fixed mockup history, separated Roster highlights from checkbox actions, and clarified creation, grading, attendance setup and empty states. Workspace-state review. Focused tests passed (2,450) and local Chromium checked both lab roles, keyboard, dark mode and narrow layouts, including cancelling removal for a checked student while another was highlighted. See docs/guidance/ui/changes/teacher-screen-guide.md for refresh steps.

## 2026-12-21 — Follow up on teacher toolbar and Pattern Lab review

Reserved trailing action space at 320px for creation and Daily, allowed attendance controls to wrap, and kept the highlighted Roster student's name in the menu. Wired the sample Gradebook picker and email previews and retained the screen and subview when visiting examples. Checked the two original hit targets with synthetic classroom data and added browser and component regression coverage. Workspace-state review. No classroom writes or schema changes.

## 2026-12-21 — Student workflows and screen guide

Added nine student screen references and aligned Pattern Lab with classroom navigation. Made both mobile Daily history controls explicit, kept full classroom, classwork, announcement and grade titles readable, and distinguished feedback links from standalone marks. Workspace-state review with synthetic data. No changes to submission, grade disclosure, autosave or schema. See docs/guidance/ui/changes/student-screen-guide.md.

## 2026-12-22 — Teacher screen intent

Linked the UI brief to teacher goals and unprompted review tasks for assignment Markdown paste and single-day attendance changes. Layout choices remain open.

## 2026-12-22 — Screen intent in the UI workflow

Added a role and task index, required intent lookup during planning, and linked local task verification to the PR handoff. Keep accurate notes unchanged.

## 2026-12-23 — Authoring layout principle

Recorded the agreed one-column assignment and two-column test direction. Indexed the teacher test task and distinguished due dates from publication. The merged test editor now provides the reference for the assignment proposal.

## 2026-12-23 — Simplify teacher test actions

Removed Settings from the split test editor and its Pattern Lab example. Draft Preview and Publish share a row. Delete Test stays in workspace actions. Return explains visibility and flags selected students with ungraded responses. No change to student access or saved Markdown. Added teacher intent notes and regression coverage.

Restored the approved two-column test layout in the local teacher app and Pattern Lab. Write derives the list from question prompts, with a phone picker and a separate Add question menu. Markdown uses the whole width. References open above the footer with search for longer lists. Save feedback, Preview and publication stay in the footer. Kept named phone icons, T for Format, the circled-star maximum and the attached shaded question count with no slash. Empty sample solutions expand on request. Shared survey header unchanged. See docs/guidance/ui/changes/teacher-screen-intent.md#test-actions.

Made Add question a full-width tinted button below the question list and gave the phone plus the same outline and fill. Publish retains primary emphasis.

Reconciled #2000 with #2001. The two branches archived identical session text under different batch markers. Kept the marker on main and both authoring notes.

## 2026-12-23 — Teacher assignment drafts and preview

Classwork uses one column for new and reopened unscheduled drafts. Requirements and Publish stay in the footer. Preview shows the current title, Toronto deadline, formatted instructions and a read-only Turn in list when requested. Scheduled and posted controls stay separate. Matched the test reference removal icon to Requirements. Updated teacher intent, Pattern Lab and draft interaction tests. No persistence changes.

## 2026-12-23 Student assignment workspace comparison

Local design exploration from 059cd5fb3 in codex/student-assignment-workspace. Added draft student screen intent for inline instructions, grouped uploads and on-demand history. Captured the actual classroom with a sample student and simulated assignment reads, no submission or persistence testing. Playwright passed at 1152, 390 and 320 in both themes, including keyboard toggles and preservation of typed work. UI and design policies passed. Evidence in the calibration folder under authoring-comparison/student-workspace/compare.html. Awaiting design feedback before implementation review.

## 2026-12-23 Student Turn in disclosure

Owner agreed to the local workspace direction. Turn in can fold after validation, keeps the completed count, and reopens for review or replacement. Incomplete or failed uploads remain visible. Updated student intent. All 24 checklist tests and both design policies passed. Classroom Playwright probes using mock file requests covered keyboard, retained response, failure recovery and replacement at 320, 390 and 1152 px in light and dark. Screens in the student-workspace calibration folder. Prototype only.

## 2026-12-23 Student Classwork assignment workspace

Replaced the first-open dialog with inline instructions in the student editor. Keep the Toronto deadline and submission controls above the work. Offer history on demand and preserve returned status. Use the same disclosure for completed attachments as for instructions. Attachment changes and errors remain visible, including overlapping replacements. Added coverage for draft continuity, submission actions, long instructions, keyboard use and mobile history. No persistence or submission policy changes.

## 2026-12-23 Student test workspace and teacher preview

Keep the resizable References panel pinned on desktop whenever a test has references. Only narrow screens offer open and close controls. Use the same layout in teacher preview. Students can filter questions by completion and review flags, jump to missing answers and review flagged work in a single confirmation. Recorded both roles' intent. Component checks cover keyboard navigation, draft retention and submission. Browser checks cover long tests, references and exam-mode focus. The calibration captures use synthetic test data.

## 2026-12-23 — Clarify Gradebook visibility

- Keep “Show Grades tab to class” visible beside the shared switch when a teacher selects an individual student. Recorded the class-wide effect and a phone walkthrough in teacher screen intent. Added checks for both switch states, saving and student changes. Grade access and returned work are unchanged.
