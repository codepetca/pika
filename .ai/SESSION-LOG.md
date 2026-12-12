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

## 2026-11-19 School location picker

Added the attendance school location picker and Custom fallback, retaining room poster and undo behavior. Integration contract coordinated with Bara; verification recorded in the task handoff.

## 2026-11-23 — Calendar announcements use red-orange

Applied the owner-approved red-orange palette to the shared Calendar announcement tokens in both themes. The existing megaphone inherits the title color, and scheduled grid announcements retain their outline. Updated Pattern Lab and the Calendar identity guidance. The existing semantic contrast contract covers default and hover colors.

## 2026-11-23 — Align non-grading OpenAI model defaults

Daily-log summaries, developer-feedback extraction, curriculum imports, and guided Blueprint/Classroom drafts now default to GPT-6.1 Sol with low reasoning effort. Existing overrides, privacy settings, request limits, and schemas remain in place. The synthetic daily-log evaluator requires the exact provider model identifier; historical evidence receipts remain unchanged.

## 2026-11-24 — Fix immediate assignment posting

Reproduced the Post failure with a zero-byte HTTP request through Next.js. The release endpoint now accepts an empty body and keeps JSON validation for schedule requests. Regression tests cover absent and zero-byte bodies, an empty object, malformed JSON, and JSON null. The affected route and scheduling suites passed 97 tests.

## 2026-11-24 — Verify synchronized production promotions

The production classifier can reuse Test & Build and PR Gate for a canonical same-repository promotion after verifying both parent pairs, reconstructing the clean sync, and matching GitHub's test-merge tree. The only permitted differences from current main are the two regular continuity files. Missing or conflicting evidence still selects full CI. The chip release's actual GitHub test merge provides the historical replay.

## 2026-11-24 — Reduce student sidebar notification queries

Admitted classroom participants use a single service-role SQL snapshot for the four existing sidebar counts. Migration 331 preserves current enrollment, owner precedence, release timing, and feature visibility. Before the RPC is installed, its exact missing-function response selects the existing reader. API regressions and disposable SQL checks cover the new route and authorization.

## 2026-11-24 — Appearance-only PR Gate path

Added a switch-controlled CI path for exact Calendar announcement palette edits and plain Join helper copy. The current main policy verifies the complete PR diff and the tested merge. Workflow contracts remain required, and the focused job checks the selected surfaces against the actual merge. Shadow mode keeps the normal checks and records focused evidence alongside them. Exact-head rollout, rollback, and hosted evidence are tracked in the rollout PR.

## 2026-11-25 — Bound student notification fallback time

Merged main into the notification query branch, shared the RPC deadline with its compatibility fallback, and separated the test-override database assertions. Focused notification API tests passed; migration 331 is unchanged.

## 2026-11-25 — Roll out parallel light browser checks

The ordinary hosted UI path can require both light-mode shards under the same Browser Experience Matrix job and PR Gate. Each required job contributes a completion receipt tied to the tested merge, run, and mode. The rollout switch starts off, can select a single reviewed head for shadow or required checks, and supports rollback to serial. Local CI retains serial coverage. The rollout PR records the hosted comparison and failure controls.

## 2026-11-25 — Student Classwork and Tests posting order

Student Classwork lists assignments, materials and surveys by newest posting or opening time. Student Tests follow newest publication day across statuses. Older undated records use creation dates, and ties keep their prior order. The student list tests cover mixed Classwork and Tests statuses. Teacher ordering, calendar placement and availability keep their existing contracts.

## 2026-11-25 — Started Test title corrections and editor dismissal

Restore atomic title editing after Start with migration 332. Preserve the existing question, grading, reference and results restrictions. The split teacher editor places feedback beside the affected controls. Close discards rejected input and keeps acknowledged saves. Playwright verified rename, invalid Markdown, close and reopen on desktop/mobile in light/dark. Rebased over the student notification counts migration 331 with identical title-fix SQL.

## 2026-11-26 — Rebase the reviewed Pika audit fixes

Rebased PR #1833 onto main b1ac2ed34. Preserved current main's continuity records and restored the November audit entries. The cumulative audit patch retains the shipped newest-first Student Classwork behavior alongside its reduced-motion changes. Risk profiles: async-grading and workspace-state. Rebased validation, independent review and PR Gate are tracked on #1833.

Independent review found a competing first-save overwrite in legacy Pal writes. Legacy Pal POST and first-save PATCH now use the existing guarded member transaction. With Pal disabled, a competing first-save PATCH now returns the caller’s current entry with 409. All 107 affected API tests passed. The local database fixture confirmed one create succeeds and the competing create returns 409 with the winning entry intact. Teacher and student Classwork captures passed desktop and mobile in both themes.

## 2026-11-28 Disposable local migration authority

Recorded standing authority for verified, owned disposable local migration replays, with target, inventory, dry-run and post-apply checks. Shared and hosted targets retain explicit approval requirements. No database operations were performed.

## 2026-11-28 — Student Classwork document reads

Student Classwork consumes all actor-scoped documents in each assignment batch using the one-document-per-student constraint. A fixture with 50 returned assignments uses three queries for document details, grades, and feedback. Teacher pagination and the final authorization check remain in place.

## 2026-11-28 — Session lookup resilience

The session watcher can recover from a transient session lookup failure without redirecting a signed-in user. The session endpoint returns private, uncached 503 for lookup failures and 401 for invalid sessions. The 221-test auth regression run passed.

## 2026-11-28 Mobile attendance scanner pilot

Added an allowlisted student Classrooms scanner using existing attendance status and canonical QR routes, with opt-in auto-open and camera cleanup. Five Playwright checks pass with synthetic media. Browser-native QR support targets Android Chrome pending explicit approval for a Safari decoder. Physical-device and student-cohort evidence are pending.

## 2026-11-28 — Live Test stability

Risk: exam-mode, workspace-state, runtime-platform. Intent: continuous Student Test edits attempt a save within 20 seconds when no save is in flight. Keep the latest pending answers, verify lost receipts against the server revision, and skip a redundant final PATCH when the exact draft is confirmed. Contextual status reads use one service-only read snapshot when migration 333 is present. Missing RPC selects the previous contextual path. Pika UI reference is Pattern Lab Student Test Attempt; reuse SaveStatus, submit dialog and recovery controls. Student desktop/mobile and light/dark Playwright fixture check exercised edit, busy, saved and confirmed submit. Teacher visual changes are a separate slice.

Terra medium built the isolated HTTP runner. Sol high implemented compact session source and preserved the historical profile seals. Astra high reviewed access, deadlines and the next load reduction. Native checks passed on the authorized disposable candidate replay 001–333. The deployed baseline replay 001–332 reproduced Busy retries and database deadline rejection. The candidate caps its database deadline with 1 second of clock headroom.

All four 30-learner runs verified submissions and exact rows. One of three 40-learner runs verified all submissions, while two stopped after an autosave 409. An instrumented warm run confirmed the 409 was Busy. Preflight `inspect` caused 185 of 429 busy RPC attempts at 30 and 290 of 662 in the successful warm 40 run. Test removing the redundant exclusive learner preflight while preserving the locked mutation’s authority and revision checks. Compact teacher polling remains a separate change. Keep production release on hold until repeated 40-learner runs meet both integrity and latency goals.

## 2026-11-28 — Live Test single-call learner mutations

Migration 334 adds an invoker RPC for own Start, save, submit and focus events. It discovers the Test parent and passes the exact parent to the existing locked write. Its confirmed-missing fallback retains the previous contextual transaction path. Independent Astra high authority review and Sol high compatibility review accompany the 40-learner comparison. The runner attests zero preflight `inspect` calls and checks final history alongside submitted answers. No production change was authorized.

## 2026-11-28 — Inline contextual Test history plan

Risk profile exam-mode and runtime-platform. Migration 335 reuses the authoritative save and submit transaction for the optional history plan. The existing history write still checks the exact attempt revision and latest entry. Browser responses keep the current shape. The owned 001–335 replay passed native ACL, stale revision, peer isolation, optional history failure, and stored submission checks. The 40-learner runner verifies that no separate history plan runs and checks the final saved answers and submit snapshot.

All three warm 40-learner runs on application head 84b7b4018 passed. Autosave p95 was 1.00–1.24 seconds. Astra high verified that optional history validation preserves the save acknowledgment. GitHub's older reorder proof rejected the migration inventory before exercising a reorder. The compatibility patch admits exact 333–335 source digests in the existing disposable proofs and keeps older, narrower native profiles sealed.

## 2026-11-29 Full-screen iPhone attendance pilot

Expanded the single-student attendance pilot to mobile WebKit with the approved lazy-loaded jsQR decoder. The camera fills the available viewport, and existing QR routes and server admission handle check-in. A simulated video stream with real QR pixels verified local decoding and route handoff. Physical phone verification is pending.

## 2026-11-29 — Fence delayed Test autosaves

An unchanged revision after a lost save response leaves the original write unresolved. Recover that exact write with its original revision before writing the latest answers or reporting Saved. Regression cases exercise a late earlier commit, reverting an answer during recovery, flushing on unmount, and a separate revision conflict.

## 2026-11-30 — GPT-6.2 Sol across Pika

Use GPT-6.2 Sol with high reasoning for assignment and test grading, repository reviews, daily summaries, developer feedback, curriculum imports, and guided drafting. Existing alternate model overrides and DeepSeek behavior remain available. Grading provenance policy versions distinguish the new defaults. A synthetic developer-feedback request hit the nightly five-second deadline. Its optional budget is now up to 15 seconds inside the existing 50-second cron budget, after required summaries. Live synthetic checks passed for the grading and authoring paths and all 13 daily-summary cases.

## 2026-11-30 — Back off repeated email sign-in code requests

Sign-in, signup, and resend share a rolling limit of ten code requests per email. Migration 336 adds waits of 30 and 60 seconds, then two and four minutes, capped at five minutes. Early retries leave the email budget intact and return the retry time. Reuse the Pattern Lab FormField error on the shared signed-out surfaces. Disposable Postgres verified timing, expiry, concurrent requests, and grants. Local browser fixtures covered sign-in and signup at desktop and mobile sizes in both themes. Apply the migration before deploying the application cap.

## 2026-12-01 — Diagnose attendance refresh failures

The teacher attendance-hours read classifies failed HTTP requests, transport errors, malformed JSON, and invalid policy responses. The next successful authorized read in the same tab sends one short-lived, allowlisted diagnostic to Vercel. No new requests or data writes are needed for Pika. Compare its observed timestamp with Bara Display’s connection recovery and QR-open observations. Risk profile runtime-platform.

## 2026-12-01 — Student Today Materials prefetch pilot

The student classroom page reads the default-off server setting `PIKA_DEFER_TODAY_MATERIALS`. Its exact value `true` defers the idle Materials read on Today until navigation intent or demand. The existing Classwork and Calendar owners, 20-second cache, and update invalidation still serve the read. The development fixture can exercise treatment with `deferTodayMaterials=true`. Four synthetic cache traces cover Today control and treatment, a non-Today entry, and leaving Today before the idle callback fires. In one local Playwright pair per input with 180 ms of injected Materials delay, Today starts fell from one to zero and both profiles made one request after opening Classwork. Content appeared in 35/205 ms on desktop and 52/215 ms on emulated touch (control/treatment). Keep the pilot off pending five comparable teaching days of consumption and content-ready latency evidence. Risk profile runtime-platform.

## 2026-12-01 Mobile attendance scanner and Daily

Classrooms opens the allowlisted student's scanner for a new eligible check-in when camera permission is granted. Eligible classroom cards have a separate scan action. Mobile Daily has a manual scan action above Daily Log, independent disclosures for past logs and class dates, and up to five previous class days. The expanded date cards touch.

Manual camera sessions follow the selected check-in. Canonical student QR result documents preserve camera access and the in-memory confirmation on return while the pilot is configured. Desktop past logs recalculate when the editor grows. Independent review and targeted re-review found no remaining blockers. TypeScript and 140 focused tests passed. All 26 browser cases passed across the initial run and a warmed rerun of four Daily timeouts in Chromium and WebKit.

The release preflight found a tooltip-provider dependency in the new Daily disclosures. Both now use shared ghost buttons with the same touch target and accessible labels. The classroom component tests exercise the mobile default and expanded states, including retry through a stale lesson snapshot. All 176 tests in the two affected suites passed.

Updated the long-log Browser Experience Matrix contract to open mobile Past logs from its collapsed default and verify the expanded layout. Desktop still verifies the heading and initially visible log. The test passed on mobile and desktop in both themes.

The classroom-opening matrix now checks the Daily Log editor and the collapsed mobile history control. Both Daily matrix contracts passed on desktop and mobile in light and dark themes. The separate read-recovery and journal-retry fixtures now open mobile history and scope assertions to the active history panel. The journal test classifies the exact controlled read error using its current API error type.

## 2026-12-01 — Student Notifications session lookup

Reused the session already verified in the Notifications request when classroom admission selects the fallback path. The request still checks the student's current role and classroom membership. Synthetic route tests reproduced two session reads before the fix and verified one afterward, plus fresh revocation checks on the next request. The Materials prefetch pilot stays off. Risk profile runtime-platform.

## 2026-12-01 — Draft individual RepoLight comments

The teacher’s individual Analyze repository action now appends the matching assignment summary to the existing private comment draft. It reuses the Repository section, the report viewer shown in Pattern Lab, and the guarded comment append used by batch analysis. The report remains readable if the summary is unavailable or the source changes. The work stays private until the teacher sends it. Focused tests cover a single append, draft preservation, stale reports, and collapsing Repository before admission finishes. All 115 focused tests and four browser cases passed. The real teacher workspace used synthetic responses on desktop and mobile in both themes. Student UI is outside the change. Risk profile workspace-state.

## 2026-12-02 — Show RepoLight activity in assignment comments

Individual and batch analysis use the assignment title, short activity points and a plain-text histogram covering release through due. Blank bars retain verified zeros, unknown dates stay unknown, and early snapshots label future intervals. The final row shows its actual dates. The same comment appears in the editable report preview. The teacher report can link one same-scope change for a walkthrough. Reuse the current Comments and assignment report owners for both draft and sent feedback. Risk profile workspace-state.

## 2026-12-02 — Add RepoLight learning notes to assignment comments

The editable RepoLight comment uses Learning notes and lists up to three actions. It keeps a checkpoint suggestion and adds supported advice about commit messages or large changes when the completed assignment covers the contributor evidence. Optional AI interpretation remains in the RepoLight owner interface. This extends the existing teacher draft and student sent-comment text without a new UI component. Risk profile workspace-state.

## 2026-12-02 — Rank RepoLight learning notes by priority

RepoLight assignment comments list up to five neutrally worded tips in priority order. Repeated generic commit messages can rank first. Timing, scheduled gaps and large changes use the matched assignment evidence, and a general checkpoint tip appears when there is no specific recommendation. The existing editable draft and sent-comment surfaces render the same ranked text. Risk profile workspace-state.

## 2026-12-02 — Apply ratio-based RepoLight coaching in Pika

The default Analyze run can give commit-subject advice with a matched in-window scope and an unreviewed baseline. Timing uses the final quarter of elapsed assignment time and chooses one tip. Gap advice requires compatible reports and confirmed project dates. Existing scoped feedback and Pika previews remain readable. Opening a stored report keeps its digest and preserves teacher edits without writing to the draft. Risk profile workspace-state.

## 2026-12-02 — Keep RepoLight feedback in Comments

Individual and batch analyses append their summary to the selected student's private Comments draft. The teacher can edit and send it using the same controls as grading feedback. Repository shows analysis status and can recover a saved summary without reopening a report viewer. Batch append checks its captured revision, existing summary text and unsaved grading feedback. A selected repository stays bound to its own run across status refreshes. Reuse the teacher inspector and standard comment controls. Risk profile workspace-state.

## 2026-12-03 — Use medium reasoning with a longer assignment grading timeout

Production telemetry showed two assignment grading runs exhaust all three GPT-6.2 Sol attempts under the 25-second provider timeout. A synthetic comparison found medium effort faster, though a repeat on a complex example still exceeded 25 seconds. Assignment grading now uses medium OpenAI effort and allows up to 60 seconds per provider attempt, with a shared four-minute provider deadline inside each grading tick. Risk profiles async-grading and runtime-platform.

## 2026-12-04 — Put RepoLight start and due dates on histogram rows

The existing draft and sent Comments surfaces display plain-text `. Start` and `. Due` markers after the boundary counts. An unreviewed template still qualifies the summary, while complete dated history supports a blank bar with zero. Individual and batch append recognize the previous intact summary from the same report. Focused coverage includes same-day and midnight deadlines, unknown history and legacy draft retries. Risk profile workspace-state.

## 2026-12-04 — Load teacher Classwork cards together

Teacher Classwork waits for the assignment, material, and survey list data before showing the saved mixed order. Counts update on the existing cards. The shared owner assignment summary uses the existing authorization and release projection and skips enrollment, submission document, and requirement reads. Full reads remain authoritative for actions and refresh. Migration 337 gives the shared Survey route a summary with the existing owner and lifecycle checks. Survey and assignment counts settle independently. Verified the owner-only SQL contract, regenerated types, and visually checked four browser cases. Risk profile workspace-state.

## 2026-12-04 — Use the assignment creation date for missing RepoLight starts

Published assignments with a missing start use the owner-scoped creation time when it precedes the deadline and fits the report window. Pika uses that window for default analyses and labels the comment `. Start (created)`. Earlier reports can generate a comment if their period covers the fallback window. The timestamp lookup stays outside the archived source fingerprint. Prior Analyze retries keep their persisted request when its previous defaults match. Risk profile workspace-state.

## 2026-12-04 — Add RepoLight classroom quota and deferred resume

Eligible Pro and Max teachers can use 100 analyses per workspace per UTC day with the compatible RepoLight service. The selected-student dialog shows the provider's quota when available and keeps deferred rows in the same tab across reloads. Resume rechecks the teacher, assignment, student work revision and saved import receipts before writing any private draft. Existing reports can be reused without spending an admission. Workspace-state and runtime-platform reviews covered the cross-service proof, plan changes, reset, reload, and draft safety. Reviewed local code only. The rollout requires the matching server-side quota credential on both services.

## 2026-12-10 — Include late RepoLight commits in private drafts

Teacher Analyze collects through the current late submission and keeps the original due marker. The comment adds a separate late histogram and can be copied from the Repository section. A current revision can append privately after Return while preserving prior feedback and grades. Migration 338 binds late resubmissions to their source snapshot. Risk profile workspace-state. Targeted tests and desktop/mobile light/dark teacher checks cover the late-only case, previous draft text, returned feedback and exact clipboard text. The isolated 001–338 replay verified the rollback contract for draft-only writes and same-link resubmission.

## 2026-12-11 — Explore paper Tests and scan return

Design only at 7d603c7a3. Recommended a frozen form and private scan review before a revision-checked paper import into Tests. Preserve teacher closure, partial Return and existing Gradebook projections. Two Terra medium source traces covered grading and disclosure. Verified 30 unique digital Code 128 page payloads across ten Letter sets and three after splitting the folded two-side rehearsal. Targeted synthetic baseline passed 252 tests across 14 files at the same revision. Physical scanner performance and Python grading calibration remain open. Risk profiles for future work are workspace-state, async-grading, exam-mode and runtime-platform.

## 2026-12-11 — Issue paper Test booklets

Teachers can generate a Letter question booklet and a batch of uniquely coded answer sets from a published Test. Migration 339 saves the issued source, portable-to-row question identities and page regions privately. Verified with 45 synthetic MC questions and three written responses worth 65 marks, 30 individually decoded pages in a ten-booklet batch, denied foreign ownership, a stale question edit and zero attempt/grade writes. Replayed 001–339 on an owned disposable database. Review fixes preserve Python lines, identify every question page and protect issued forms from cold compaction. Rechecked legacy role revocation and shared ownership on a fresh replay. The 159 online Tests and Gradebook regression checks passed. Paper capture and grading are later phases. Risk profiles workspace-state and runtime-platform.

## 2026-12-11 — Print multiple-choice questions in two columns

The Letter question booklet flows multiple-choice prompts and choices down two columns in authored order. Written questions, references and wide code use the full page. The 45-choice, three-written rehearsal fell from seven pages to four. Verified all four rendered pages and matched text and coordinates on all 30 answer pages to the previous batch.

## 2026-12-11 — Put paper Test instructions before question one

Question numbers now share the prompt baseline. The first page explains the one-mark default, gives the calculated mark total and section breakdown, and prints answer-sheet directions and student-facing instructional references. The four-page synthetic sample retains all 30 answer pages' text and coordinates.

## 2026-12-12 — Paper Test scan intake

Added teacher scan intake against issued print forms. Local pixel decoding groups shuffled pages by booklet. Exact roster matches clear automatically, and teachers resolve missing pages, duplicates and uncertain names. A six-page synthetic rehearsal exercised signed private upload, retry, review, download and cross-account denial. Paper imports created zero attempts and responses. A spare-booklet conflict, undo, same-file reimport, physical file removal through the local cleanup worker and classroom purge were rehearsed on disposable data. Physical scanner verification remains open.

## 2026-12-12 — Paper scan simulation and compact QR intake

Replayed the exact synthetic six-page scan through local teacher intake. Added compact QR recognition, bounded grayscale ICC decoding, and an offline suite for optical marks, handwritten Python and grading comparisons. In local browser verification the revised reader grouped both booklets and required two roster choices. Reimport reused the same private evidence. Synthetic OCR and reference grading suggestions stayed separate from the staged upload. The two faded erasures and transcription changes remain reasons to hold grade saves.
## 2026-12-11 — Autosave assignment links

Assignment URL attachments save after an edit or when focus leaves the row. Submit waits for pending links and screenshot uploads. Interrupted saves can recover the latest link edit in the same browser tab, and Submit reconciles a write whose response was lost. Leaving before Submit sends prevents that request, and submitted work displays its saved link. A new repo link uses its GitHub owner, and students can select a different account. Existing explicit selections retain their meaning. Verification uses the student attachment example in Pattern Lab and focused save, submit, and RepoLight tests. Risk profile workspace-state.
