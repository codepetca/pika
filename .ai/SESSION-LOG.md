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

## 2026-12-01 — Student Notifications session lookup

Reused the session already verified in the Notifications request when classroom admission selects the fallback path. The request still checks the student's current role and classroom membership. Synthetic route tests reproduced two session reads before the fix and verified one afterward, plus fresh revocation checks on the next request. The Materials prefetch pilot stays off. Risk profile runtime-platform.
## 2026-12-01 — Production email-code backoff migration

Production Supabase applied migration 336 from main `baa08fb7a`. The workflow verified all 336 migration versions, and a read-only check matched the installed limiter function to the reviewed source and confirmed its service-role grant and browser-role denials. The production release PR carries the app change that raises the cap to ten. [Migration apply](https://github.com/codepetca/pika/actions/runs/46650442622) · [Release PR](https://github.com/codepetca/pika/pull/1874)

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

## 2026-12-13 — Handwriting proposals in teacher paper review

- Branch `codex/paper-handwriting-review` starts at 0c92150fd. Teacher scan review checks selected QR pages against issued writing spaces before sending answer crops. The AI image gate defaults off. Accepted readings use the existing Test grader. Approval uses the existing paper receipt, response and Return path.
- Migration 349 adds service-only geometry and leased drafts tied to scan deletion. No production changes. Real handwriting, skew and scanner performance still need validation.
- Sol high owned reading and the local Java/Python browser scenario. Terra high owned the dialog extension and sealed profile checks. The coordinator integrated the server and added retry, access and review checks. Work began with 66% account weekly usage remaining. Individual worker costs are unknown.

## 2026-12-14 — Print from the teacher Test dialog

Extended the existing dialog on `codex/paper-print-actions`. Teachers can open native print preview from either generated PDF and still download the same files. Print one question booklet per student and one complete coded answer batch. A blocked viewer leaves downloads available. No change to publication, issued forms, grading or student access.

The teacher-only Pattern Lab rehearsal used two synthetic booklets. Chrome opened native print preview for the question booklet and answer sheets. WebKit opened both PDFs. Playwright verified downloads against both files and exercised the desktop and mobile dialog in light and dark themes. No physical job was sent.

## 2026-12-14 — Synthetic practice handwriting benchmark

The opt-in Java and Python pilot in scripts/paper-scan-sim/practice compares two readings of each fixed synthetic crop and grades through the existing Test adapter. In the original December 13 rehearsal, 25 of 36 answers matched the expected transcript and mark, two were blank and nine needed review. The benchmark has no classroom writes. Physical scans and independent teacher calibration remain unverified.

## 2026-12-14 — Paper Tests release verification

[Production record](../docs/guidance/paper-tests-rollout.md) consolidates the checks for migrations 339–346, 348 and 349 and confirms deployment of the direct print controls in #1928. The Java and Python benchmark from #1922 is on main. Physical copier validation with a synthetic booklet remains pending.

## 2026-12-14 — Reduce Tests list and calendar reads

- Branch `codex/test-read-volume-dec14` from 74cb6c7f9. Migrations 350 and 351 summarize member and owner state for authenticated server reads. Calendar requests use separate keys and only return date, title, ID and status. Outbound parent batches are 30 because 50 exceeded the isolated gateway URI limit.
- Local SQL contracts passed. Twenty Tests took 134 → 10 student requests and 94 → 10 teacher requests, with identical results. Both roles loaded 51 Tests. No hosted DB changes or restart. Retain separate session expiry checks.
- Astra high owned both reader slices, Terra high assessed session freshness. Coordinator integrated calendar, migration inventories, replay and measurements. Started 08:31 Toronto at 57% weekly remaining. Per-task usage unavailable.
- PR #1927 passed the initial gate after the browser fixture correction. Synced with the three paper Test PRs through d3bb41444, preserving both session histories. Migrations 350 and 351 remain unapplied on production. Archiving continues separately.

## 2026-12-14 — Grade paper Tests from the issued version

Branch `codex/paper-printed-version`. Migration 352 reads the issued questions and writing rubric, preserves compatibility checks on approval, and projects printed labels for authorized full returned results. Risk profiles async-grading, exam-mode and runtime-platform. An isolated synthetic replay reproduced the stale-form failure at 349 and passed the rollback-only import, Return and cross-student checks before resequencing the same SQL to 352 after the statistics migrations. Both learner result routes and paper grading API checks passed (92 tests). No real scans or roster data in the fixtures. Production rollout requires its own reviewed preview.

## 2026-12-14 — Package the paper handwriting processor

Branch `codex/trace-paper-handwriting`, runtime-platform. In a production build the booklet import trace carried Sharp and its native dependencies, while the writing trace omitted them. An isolated synthetic PNG crop from only the traced files worked for import and failed to load Sharp for writing. Include the existing platform-specific files on the writing route too. Regression coverage checks both routes. No change to marking criteria, scan boundaries, provider input or database schema.

## 2026-12-14 — Distinguish copied writing guides and code examples

Branch `codex/paper-reading-recovery`. Paper handwriting review checks dark rule endpoints without widening the issued crop or relaxing QR, alignment or horizontal cuts. Rephrase two teacher code examples before sanitization and version only affected drafts. Synthetic regressions cover boundary ink, privacy, provider payloads and draft reuse. No change to student text, online grading, import, Return or schema.

## 2026-12-14 — Combine session and registry reads for classroom APIs

Migration 353 and eleven eligible readers use one fresh lookup, retaining separate provider, resource and bootstrap checks. Verified all 353 migrations, generated types, revocation, permissions, missing-function fallback and rollback on disposable local Supabase. Local gateway logs dropped from 522 to 121 bytes per lookup across 96 pairs. No hosted changes.

## 2026-12-14 — Recover missing page codes during handwriting review

Branch `codex/paper-scan-registration`. Retry a missing compact QR against the already selected writing page using shifted full-page decoder origins, then validate the original raster. Require clean margins and stronger evidence for uneven high-resolution writing rules at expected baselines. Recheck for contrary codes before manual import. Regression coverage includes faint duplicates, conflicting codes, unchanged crop coordinates, missing stroke segments and pencil marks. No schema, dependency, grade-write, intake or student-view changes.

## 2026-12-14 — Provisional paper coding marks and inset strokes

Branch `codex/paper-writing-recovery` from 9231363da. Risk profile async-grading. Reuse teacher confirmation for identical low-confidence code with a clear second read and for a final Java return semicolon difference. Preserve both privacy checks and literal grading inputs. The v3 cache can repeat prior work on an explicit reread. Check clean inset cuts and closely spaced guides at high resolution without widening crops. Local comparison kept earlier accepted images byte-identical and recovered two more regions. Synthetic grading, review and registration tests passed. No live grading, schema, online scoring or Return changes.

## 2026-12-15 — Narrow assignment reads for Calendar and Today

Branch `codex/calendar-assignment-reads` from 02c469536. Risk profile workspace-state. Calendar and student Today request only assignment identity, title, due date and draft state. Reuse full Classwork reads in one direction, invalidate both variants and defer the idle full list until Classwork intent on these views. Offline synthetic owner/member comparison preserved order and fields and reduced assignment-reader JSON by 88.5%/91.6%. Immediate Classwork navigation can cost more, including a teacher summary and calendar refresh. No schema, production or UI changes.

## 2026-12-15 Paper writing continuity

Paper writing v4 independently marks bounded variations in code and prose for teacher confirmation. Carry forward matching scored v3 drafts with their review status and retry unscored holds on request. New writing rules leave clearance inside unchanged scan regions. Synthetic provider tests and 18 digital crop checks at 150–300 dpi passed. Physical copier impact and live grading yield remain unmeasured. No migration or online grader change.

## 2026-12-15 — Combine classroom access and content reads

On codex/classroom-load-trace, traced teacher Daily and student Today, Calendar, direct Classwork and navigation to Classwork on isolated local Supabase. For admitted users, every materials, announcements and lesson plan page checks the current classroom relationship in the content query. Only a missing first classroom requires an ID-only read to distinguish 404 from 403. All three local PostgREST contracts passed, including permission loss before later and terminal pages. One teacher or two student requests saved per successful read. No rollout, schema or production changes.

## 2026-12-15 Grade paper drafts in Tests

Branch `codex/paper-grade-in-place`. Matched booklets open in the grading roster with scoped edits, printed choices, cached writing and a private student preview. Save grades uses the existing import transaction. Return and detailed review remain separate. Apply 354 before the app. The disposable SQL contract verified the original key and read-only lookup. The local synthetic browser rehearsal exercised teacher edits, student isolation, Gradebook and returned desktop and mobile views.

## 2026-12-16 — Combine session and admission checks on classroom refreshes

Traced teacher and student automatic reads on isolated Supabase after #1946. Eight GETs performed separate session and registry reads for admitted users. Use the existing request-scoped migration 353 lookup on attendance status and session, student notifications and entries, teacher logs and summary, student test session and teacher results. Keep the independent account watcher, refresh cadence, writes, resource checks and diagnostics. Regression tests cover revocation on the next request and separate-read rollback. No migration or production change.

## 2026-12-16 Paper grading review

PR #1945 keeps the previous student's scan out of the first render after switching and uses printed prompts in the saved editor. The rollback contract checks concurrent uploads and exact retries. The synthetic shuffled-booklet rehearsal passed after these fixes. The interrupted broad run needs a clean rerun on the synchronized head.

## 2026-12-16 — Scoped classroom student recovery

Branch `codex/student-recovery`. Migration 355 and the owner roster flow allow exact, retained removals for 30 Toronto calendar days, with immediate access revocation, fresh enrollment, automatic cleanup delay and atomic retirement of untouched jobs. Verified on disposable fixtures only. See [limits, verification and rollout](../docs/guidance/student-classroom-removal.md). No production migration or live recovery.

## 2026-12-16 Keep matched handwriting drafts visible after roster changes

New private drafts use the matched student in place of unrelated classmates in the fingerprint. Legacy lookup checks exact current and bounded earlier classroom rosters after a removal. Live matching, reauthorization, review holds, provider privacy checks, import and Return stay in place. Regression coverage includes changed crops, lease cleanup and read-only recovery. Risk profile async-grading.

## 2026-12-16 — Integrate Classwork autosave with roster recovery

Rebased #1782 onto 0d9045537 after the student recovery and paper review updates. Kept 355 for student recovery and moved Classwork to 356 with unchanged SQL. Preserved both catalog entries, generated RPC types and historical migration checks. Classwork creates drafts on first edit, saves privately until explicit publication or Apply changes and protects against conflicting saves. Keep the migration ahead of application promotion.

## 2026-12-16 — Student recovery released

[Migration 355 and production verification](../docs/guidance/student-classroom-removal.md#production-verification-on-2026-12-16) cover the database checks and release #1952 at `8c398163a`. The cleanup hold can delay attendance decommission even for ineligible students. No live student was restored.

## 2026-12-16 Recover additional paper writing suggestions

Paper writing v5 checks a narrow Python digit membership pattern, isolated light flecks at the top cut and pairs of uncertain matching code readings. All three new cases require teacher review and two matching positive marks. Keep previous scores and blank holds. Reopening a draft never calls providers. Retry eligible prior holds only on explicit request. No migration or changes to online grading, grade writes or Return. Risk profile async-grading.

## 2026-12-16 — Reduce Classwork reads for admitted classrooms

Owners prove access on the first assignment page. Members still check membership and visibility before fetching assignments. A missing first root permits only an ID lookup for 403 versus 404. Keep the remaining page and final checks. Teacher and student survey lists and student gradebook items use the existing request-scoped session and admission lookup. Regression coverage includes short pages, revoked access, malformed responses, rollback and unchanged write paths. No schema, logging configuration or production changes.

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
