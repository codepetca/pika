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

## 2026-12-16 Production Classwork migration 356

The [production preview](https://github.com/codepetca/pika/actions/runs/49883552329) found only `356_classwork_authoring_drafts.sql` pending at [9e1e19c](https://github.com/codepetca/pika/commit/9e1e19cb045309dee06d7a6d5243759f8e019df8).
The [production rollout](https://github.com/codepetca/pika/actions/runs/49883793473) applied 356 and verified migration history 001–356.
Read-only checks matched all 13 function bodies to the merged SQL and confirmed the five service-only RPCs, private draft table protections, validated constraints and both triggers.
This rollout did not deploy the application.

## 2026-12-16 — Sync Calendar reads with Classwork autosave

PR #1943 on `codex/calendar-assignment-reads` synced with main 621657509 and then d5f8fa73e. Kept the Classwork save-conflict imports and the shared assignment cache invalidation helper. The teacher view retains all eight invalidation sites. No schema or production changes in this PR.

## 2026-12-16 Review partial handwritten Python loops

Allow provisional partial credit on matching accumulator loops with uncertain indentation or an incomplete return. Separate digit membership filtering from indentation. Keep the original code for review and require both grader passes to agree. Python coding v6 preserves v5 scores, blank holds and explicit one-time retry for eligible holds. No schema or official grading changes. Risk profile async-grading.

## 2026-12-17 — Match Classwork assignment numbers to Gradebook

Use the Gradebook position, title and ID order for teacher and student Classwork. Keep codes out of editable titles. Hidden work reserves a number server-side and only released rows reach students. Verified both roles on desktop and mobile in light and dark themes using Playwright fixtures, including old prefixes and a draft gap.

## 2026-12-17 — Integrate Calendar assignment reads with classroom access checks

PR #1943 on `codex/calendar-assignment-reads` incorporates #1949. Valid owner reads prove access on the first page. Member reads check Classwork visibility before fetching content. Invalid modes verify access without fetching assignments, and losing access on the final check discards all results.

## 2026-12-17 — Verify focused checks on published feature commits

Documented when a cloud run can count for an existing feature commit. The owning agent verifies both live refs, dependencies, the complete check plan and actual results. New work still needs local checks before publication. Routed local verification, independent review and PR Gate are unchanged.

## 2026-12-17 — Verify a feature tree before its first push

Documented how the owner of a new branch can verify a reviewed public patch in a clean cloud clone. The final commit must match the checked tree. Only confirmed infrastructure failures qualify for a cloud retry. Routed local checks, independent review and PR Gate still apply.

## 2026-12-17 Python paper return spelling

- Compare a narrowly misspelled final return of an agreed accumulator. Grade both literal reads and require matching positive marks and teacher confirmation. Python v7 permits an explicit retry for relevant v6 holds and preserves prior marks. Java and online grading stay unchanged.

## 2026-12-17 Prototype shorter student assignment reads

Isolated experiment on 11f867c34. Migration 357 adds service-only page and document reads. Keep the initial, terminal, release and final checks. On 200 paired ten-assignment runs, six Supabase calls produced 6,218 → 1,806 local gateway bytes and 34,009 → 33,185 response bytes. All 290 paired API responses matched across four fixtures. Disposable database permission transitions, diagnostics, SDK and 370 targeted tests passed. No hosted access, rollout or billing claim. Recheck the migration number and calendar read overlap before adopting.

## 2026-12-17 Review student assignment reads

Two independent reviews found the same missing migration 357 replay coverage. Pin its digest and filename, retain accepted historical chains, reject an unknown 358 and add rollback-only access, cutoff, ownership and batch checks. The fresh disposable replay and SQL proof passed with zero fixture users remaining. No runtime changes in the review batch.

## 2026-12-17 Keep Calendar reads narrow after #1943

Synced the student assignment query branch with 9269c5d3c. Use migration 357 only for full student lists. Calendar keeps the narrow projection, publication filters and final permission check. The combined reader and teacher and student API rehearsal passed 164 tests. Full-list savings do not apply to the narrow Today or Calendar paths.

## 2026-12-17 Preserve final Gradebook authorization after #1960

Synced the student assignment branch with c3dab8de7. Reproduced a stale proof assertion on the final membership query and pinned the Gradebook ordering fields, cutoff, cursor and role filters. All 267 targeted reader, API and proof tests passed, including empty lists, 1,001 hidden rows, visibility and rejection of extra fields. No production changes.

## 2026-12-17 Resolve #1966 journal conflict

Rebuilt the rolling log and archive from 383fffa79 and the four student assignment entries. Kept the reviewed feature code and the Gradebook integration fixture from 7102f0d1c. The final local test run on that revision passed 6,272 tests with eight skipped. Migration 357 still needs to precede any application rollout.

## 2026-12-17 — Verify focused checks between pushes

- Documented how to verify a local change on an existing public feature branch. Pin main and the published feature commit, review the outgoing delta and compare the complete candidate against main. Keep all other local checks, review and final CI.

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
