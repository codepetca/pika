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

## 2026-12-17 Teacher Daily idle reads

Teacher Daily now warms assignments and waits for Classwork or Announcements intent or use before fetching materials or announcements. The real-cache regression with mocked HTTP went from three idle reads to one. All 369 targeted tests and changed-file lint passed. Compare first-use timing separately before rollout.
