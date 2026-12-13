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

## 2026-12-11 — Autosave assignment links

Assignment URL attachments save after an edit or when focus leaves the row. Submit waits for pending links and screenshot uploads. Interrupted saves can recover the latest link edit in the same browser tab, and Submit reconciles a write whose response was lost. Leaving before Submit sends prevents that request, and submitted work displays its saved link. A new repo link uses its GitHub owner, and students can select a different account. Existing explicit selections retain their meaning. Verification uses the student attachment example in Pattern Lab and focused save, submit, and RepoLight tests. Risk profile workspace-state.

## 2026-12-12 — Paper Test scan intake

Added teacher scan intake against issued print forms. Local pixel decoding groups shuffled pages by booklet. Exact roster matches clear automatically, and teachers resolve missing pages, duplicates and uncertain names. A six-page synthetic rehearsal exercised signed private upload, retry, review, download and cross-account denial. Paper imports created zero attempts and responses. A spare-booklet conflict, undo, same-file reimport, physical file removal through the local cleanup worker and classroom purge were rehearsed on disposable data. Physical scanner verification remains open.

## 2026-12-12 — Paper scan simulation and compact QR intake

Replayed the exact synthetic six-page scan through local teacher intake. Added compact QR recognition, bounded grayscale ICC decoding, and an offline suite for optical marks, handwritten Python and grading comparisons. In local browser verification the revised reader grouped both booklets and required two roster choices. Reimport reused the same private evidence. Synthetic OCR and reference grading suggestions stayed separate from the staged upload. The two faded erasures and transcription changes remain reasons to hold grade saves.

## 2026-12-12 — Java and Python paper copier benchmark

Added a six-sheet fictional copier pilot with writer instructions, an independent synthetic PDF and separate development/held-out booklets. The local benchmark counts unsafe multiple-choice singles, item and roster review, and raw/contrast transcription fidelity. Java operators and Python indentation remain visible for adjudication. No grades or provider calls. Physical copier evidence and teacher-adjudicated marks are outstanding before grading automation.

## 2026-12-12 — Mark and return confirmed paper Tests

Added a teacher-confirmed import that binds each booklet to its student and issued questions. Tests and Gradebook use the normal response and attempt records. Returned students can open only their own confirmed scan pages. Local browser runs exercised two synthetic students, manual score and feedback changes, Gradebook totals, Return and copied-link denials. Applied migrations 341 and 342 only in the isolated local replay.

## 2026-12-12 — Paper Test roster corrections, Unsubmit and scan transfer

Extended the teacher’s scan review so an unimported booklet can be reassigned even after an exact roster match. Imported paper attempts retain marks and feedback during single and mixed Unsubmit requests. Migrations 343 and 344 protect that transition and store a compact page index on each private scan batch. Import and authorized scan delivery read the selected image ranges from the original PDF, with a lazy index for earlier batches. Teacher review links can read a single page. Migration 345 preserves immutable decisions for previously imported students who leave the roster so other booklets can still be resolved. Previously confirmed scans that require the historical pixel renderer retain that delivery path. The changes are verified on the disposable paper stack and collected in PR 1906 for main.

## 2026-12-12 — One action for repository analysis and Comments

Analyze repository starts analysis, resumes an eligible saved report, or retries a failed comment draft save. The Repository section keeps the repository URL and displays the result of the single action. A saved import receipt and the existing draft check protect previous feedback. Playwright exercised the teacher action, keyboard retry, private draft, and student sent comment on desktop and mobile in both themes using synthetic fixtures.

## 2026-12-13 — Student review of returned paper Tests

Replaced student PDF links with a desktop dialog that fetches one watermarked page at a time. The server rechecks the returned attempt before sending the JPEG. Phones and tablets keep scores, answers and feedback. Teacher PDFs, grading, storage and Return are unchanged. API and component tests cover direct requests, identity, release changes, navigation, retries and mobile results. Device hints and watermarks discourage casual sharing but cannot prevent screenshots.

## 2026-12-13 — Control review of returned paper exams

Teachers can enable detailed paper review in Tests grading. Default returned paper results contain marks and feedback only. Eligible computers can fetch questions, responses and individually watermarked pages after opt-in. Mixed online attempts keep their results. Apply the paper review migration before releasing the application. Verified on an isolated local stack with synthetic accounts, replayed import, checked Gradebook, blocked cross-student access, tested desktop-mode tablets and closed review again. No production rollout.

## 2026-12-13 — Production paper review policy and completed report recovery

Production migration 346 from 79d96b25f is applied and verified ([preview](https://github.com/codepetca/pika/actions/runs/49121634841), [apply](https://github.com/codepetca/pika/actions/runs/49121845720)). History is complete through 346. Both installed function bodies match source. The settings table is private with RLS, the RPC grants are restricted, and PostgREST recognizes the review RPC and denies anonymous access. No tests were opted in. Promotion PR #1914 remains separate.

Release review found that plan expiry hid saved RepoLight summaries. The assignment inspector now offers Add saved summary for an eligible existing report after access ends. It uses the private comment draft and cannot start new analysis. Regression coverage includes a preserved draft, a single import and an already imported summary.

## 2026-12-13 — Paper and PDF test coverage timing

Both coverage attempts on promotion #1914 exceeded five seconds for three scan cases. Four more scan or PDF cases reached 4.5–4.9 seconds. Allow ten seconds for these seven cases, matching the existing full-page scan test. Fixtures, assertions, application code and the suite default stay unchanged.

## 2026-12-13 — Teacher assignment statistics and requirements

PR #1913 batches statistics and submission requirements for up to 50 assignments per owner read. The existing release projection, final ownership check and debugging logs remain in place. Rebased onto d62bc6a6c and preserved the applied paper Test review migration 346. The unchanged summary function is now migration 347. Only the first batch can fall back to the previous reader when PostgREST reports that the function is missing. Local replay and PR checks cover both migration boundaries. No production changes.

## 2026-12-13 — Adaptive paper Tests and marked review

- New forms use compact QR codes, positioned name fields and versioned MC grids. Existing forms keep manual review. Only confident marks prefill the teacher’s review and import still requires approval.
- Migration 348 provides a service-only lookup of issued geometry. Teacher and authorized returned student viewers use saved answers and per-page geometry, keeping original evidence unchanged.
- Local synthetic shuffled 45-MC plus written Test and three online lifecycle scenarios passed. Exercise grayscale copier output before relying on synthetic recognition rates. Image-only names need teacher selection.

After [#1919](https://github.com/codepetca/pika/pull/1919) merged as `0c92150fd`, the production [preview](https://github.com/codepetca/pika/actions/runs/49157364979) identified only `348_paper_test_grid.sql`. The [apply run](https://github.com/codepetca/pika/actions/runs/49157526989) applied 348 and verified all 348 versions. Read-only checks matched the installed `paper_test_grid_v1` body to the source, confirmed execution for the service role and denial for anon and authenticated roles, and returned no grid for an invalid attempt. [#1920](https://github.com/codepetca/pika/pull/1920) tracks the application promotion.
