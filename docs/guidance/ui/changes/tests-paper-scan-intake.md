# Paper Test scan intake

In a Test with issued answer sheets, open **More actions → Scan answer sheets**. Use a single PDF of the issued answer pages in any order. The reader supports full-page JPEG and grayscale or RGB Flate images, including 1-bit grayscale, up to 50 MiB and 600 pages. A searchable PDF can supply names from the printed first- and last-name fields. Image-only name reading depends on local browser OCR. A physical copier pilot is still needed.

Pika uses the printed form, copy and page number to order the pages. Only booklets seen in the upload enter review. A unique exact full-name match clears when the page readings agree. Teachers choose between duplicate pages, assign uncertain names, and can acknowledge a missing page. They can inspect the original scan at any disputed page. If a student uses a blank spare, its code can be linked to the student on review. If the original and the spare both claim that student, both stay in review until the teacher corrects the match or excludes the superseded booklet. The original scan retains all pages. A foreign form can be excluded. A byte-identical upload reopens its existing review. **Review saved decisions** lets a teacher undo a choice and see the affected pages again. The batch remains accessible when the Test returns to draft.

## UI decisions

| Need | Decision | Reference |
| --- | --- | --- |
| Entry point | Extend the selected Test's existing actions menu beside printing | Teacher work surfaces and Tests workspace in Pattern Lab |
| Review and resolution | Reuse ContentDialog, FormField, Select, Input and Button | Existing Tests print dialog and Pattern Lab modal focus behavior |
| Whole-batch deletion | Reuse ConfirmDialog | Destructive action confirmation |
| Upload state and progress | Create a Tests-specific dialog | One progress indicator for page reading, uploading and grouping |

The original mixed PDF is available only through the teacher's test-scoped file route. Scan intake stages page assignments. Grading and Test Return are separate steps.

## Booklet grading review

Surface: teacher scan intake and grading panel, and student returned Tests. The approved references are the existing Tests scan dialog, grading panel, returned results and Pattern Lab dialog/form controls. Roles: teacher and student. Viewports: desktop and mobile; themes: light and dark. States: ready booklet, review, error, imported, and returned results. Primary signal: a teacher can inspect each page and approve answers before grading; a student can open only their returned scan. Excludes changes to grading and Test Return semantics. Composite-widget review: no new composite widget; use existing dialog and native form controls.

| Need | Existing candidate | Decision | Reason |
| --- | --- | --- | --- |
| Review answers | Scan intake dialog and form controls | extend | Keeps paper review beside page matching |
| Enter answers and marks | FormField, Select, Input | reuse | Existing accessible form controls |
| Scan access | Existing results and grading surfaces | extend | Keeps the scan with the relevant responses |

## Grade a paper in Tests

After matching scans, close the scan dialog and select a student labelled **Paper draft** in the Tests grading roster. The narrow roster uses a scan icon. The inspector shows the student’s scanned pages and written answers. Use **Show all answers** to correct a prefilled choice. Confirm unclear writing and blank bubbles before saving. On a computer, **Preview student scan** shows how the sheet will look with the current answers. An unresolved bubble has no marking. A draft uses a temporary watermark reference until there is a saved attempt.

**Save grades** records the submission through the existing import transaction. Subsequent edits use the same grading fields as online work. Switching students in this Test keeps unsaved edits in memory. Save before leaving the Test. **Return** is separate. Only returned papers with **Allow detailed paper review** enabled show the marked sheet to the student on a computer.

| Need | Existing candidate | Decision | Reason |
| --- | --- | --- | --- |
| Find a paper | Tests roster and Pattern Lab teacher split view | extend | Keep the selected row and inspector together |
| Resolve answers and save | Paper booklet review | extend | Both entry points now use the same editor and import safeguards |
| Check student markings | Returned scan viewer | reuse | Same circles, total, original page and mistakes sidebar |

The roster fetches draft metadata only for Tests with paper material. It omits ambiguous copies and keeps existing attempts in the regular grader. Use **Review scans** for conflicts. If two batches contain the same copy or student, check both and approve the intended copy individually. Bulk import skips those booklets. Save your edits before opening scan review or confirm that you want to discard them. If the batch changes, reload the drafts. Edits stay with the same student and selected pages. When handwriting is enabled, opening a draft reads saved suggestions or shows an ungraded crop. Only **Read and grade writing** requests new suggestions. Use the original page links if a scan cannot be rendered in the preview.

Apply migration 354 before the app update. It extends the existing service-only functions with read operations for the grading roster, matched batches, printed keys, saved writing and the issued question wording. Both previews use the original printed choices even if the teacher later edits the Test. It preserves existing callers and requires no student permission changes. For rollback, revert the application first and retain the compatible function. Run the rollback-only paper submissions contract and the print-to-Return rehearsal below with synthetic records.

The grading inspector reuses the existing Button controls for a teacher-selected scan page, with the marked image viewer and a new-tab link to the original PDF. Use **Original** to hide the circles and **Marked** to restore them. The scan and response fields sit side by side when the inspector has room and stack at narrow widths. The optional review template contains the form, booklet, student and question identifiers and is only loaded into editable fields; approval remains a separate action.

## Correct a booklet match

Before importing a ready booklet, use **Change student** to verify or correct its match. The roster includes the school email when students share a display name. After import, the confirmed student and the decisions that identify their pages are locked.

The teacher scan dialog follows its existing roster resolution controls and Pattern Lab's form controls and modal focus behavior. The acceptance matrix covers teacher desktop and mobile in light and dark themes, including a ready match, an open correction, a saved correction, and an imported booklet. The correction uses a native select inside the same card. Student access is verified through the existing Return flow.

| Need | Existing candidate | Decision | Reason |
| --- | --- | --- | --- |
| Correct a ready match | Scan intake booklet card | extend | Keep the current match and scanned pages visible together |
| Choose a different student | FormField and Select | reuse | Use existing roster labels to distinguish students with the same name |
| Save or cancel | Button | reuse | Keep the correction explicit and cancellable |

## Unsubmit imported paper work

In Tests grading, the teacher can unsubmit online attempts. A selection that includes an imported paper attempt keeps every selected attempt’s grades, feedback and return status. Removing a scan batch preserves this protection.

| Need | Existing candidate | Decision | Reason |
| --- | --- | --- | --- |
| Explain online eligibility | Tests grading row status control and bulk confirmation | reuse | Both paths use the same confirmation before changing an attempt |
| Explain a rejected selection | Pattern Lab confirmation dialog with inline error | reuse | The teacher can read the reason and close the dialog to revise their selection |

The affected surface is the teacher’s grading table on desktop and mobile in light and dark themes. Verify an online submission, a paper submission, and a mixed selection. The existing keyboard and focus behavior applies. Students have no recovery controls.

## Replay the print-to-Return flow locally

Start Pika and a migrated disposable Supabase instance on loopback. Point `E2E_BASE_URL`, `NEXT_PUBLIC_SUPABASE_URL`, and `SUPABASE_SECRET_KEY` at that stack. With Chromium and Poppler’s `pdftoppm` available, run the opt-in browser regression.

```sh
PIKA_E2E_LIFECYCLE_FIXTURES=true pnpm exec playwright test e2e/paper-mark-return.spec.ts --project=chromium-desktop --no-deps
```

The test prints two booklets, rasterizes and shuffles four pages, corrects an erroneous OCR match, imports answers twice, saves a mark and comment, and returns the result. It checks that the imported match is locked and that selecting paper work in bulk Unsubmit shows the conflict inline. It decodes the teacher PDF to verify page ownership and order. It opens the student's watermarked pages on desktop and checks that mobile results retain the marks and feedback. It also checks that the originally matched classmate cannot open the booklet and that students cannot open the original batch. The replay uses synthetic responses and creates and removes its own classroom and accounts. Physical scans and handwriting recognition are evaluated separately. Set `PIKA_E2E_PAPER_CAPTURES=true` to save the interaction screenshots with the Playwright results.

### Storage and page delivery

The private batch PDF remains the single stored scan. At intake, Pika verifies its digest and indexes each supported page image by its byte range and digest. Postgres holds these small descriptors. When a booklet is imported, Pika reads and validates just the confirmed page images. When a teacher or returned student views it, Pika reads those ranges, renders clean pixels, and checks access again before responding. Opening one page in scan review or returned results reads one image range for indexed scans. An older batch gets its index on first use. For an older confirmed booklet with an unsupported index descriptor, Pika verifies the original file and uses the original pixel renderer on the selected pages. Opening the original class batch is a separate teacher action that can transfer the entire PDF.

For a batch where each image occurs once, importing every booklet and opening every returned booklet once uses roughly three batch sizes of Storage downloads including the intake verification. Extra views add the bytes of the images viewed. These estimates exclude HTTP overhead, metadata reads and transfer from Pika to the browser.

Each student has one attempt for the Test. Paper import saves responses and grades through the existing Tests records and records a receipt linking the attempt to its print form, booklet, and selected scan pages. It refuses to replace existing online work. Subsequent teacher edits use the same records that Return and Gradebook read. The receipt identifies the submission method. It is not a revision history of each mark.

### Student review of a returned scan

Use the Pattern Lab modal close example (`#modal-close`) and Test reference image (`#test-reference-image`). A single button opens the student's scan in returned Test results. The repeating mark on each page identifies the viewer. On phones and tablets, the student sees marks and teacher feedback after Return. If review is open, a short note explains that scans are available on a computer.

| Need | Existing candidate | Decision | Reason |
|---|---|---|---|
| Dialog shell and dismissal | ContentDialog | reuse | Keep Escape, focus management and the standard close button. |
| Read a page | TestImageDocumentViewer | extend | Fit, zoom and scrolling already work for Test documents. A protected image needs a fresh authorized request on retry. |
| Page controls | IconButton and Button | reuse | Native actions provide labelled, keyboard-accessible controls. |
| Student access | StudentTestResults | extend | Only returned paper attempts have a scan. |

The student route accepts page requests from the same-origin viewer. It checks the current returned attempt before and after rendering. Each response is a single private, uncached JPEG. Pika renders the student's profile name, Toronto date and a short reference derived from the attempt into the pixels. If the name is missing or unsupported by the bundled font, the reference and date remain with the label “Student”. No new files are stored. The viewer releases the browser image on dismissal or page change. Hiding the tab also closes the dialog, so reopening it requires a fresh access check.

The viewer requires a desktop browser and at least 768 CSS pixels of width. The server rejects recognized mobile and unknown browser identities for image requests. Browser hints and hiding the viewer from print discourage sharing. They cannot prevent screenshots, photography, or device impersonation.

Verify student and teacher desktop (1440 × 900) and mobile (390 × 844) in light and dark themes. Check focus return, zoom, page bounds, pending and failed reads, hiding, dismissal, resizing and cross-student denial. Keep download, print and sharing controls out of the student viewer. The teacher keeps PDF access. Reuse the default text color on both page counters for dark theme contrast. The existing dialog and native buttons cover keyboard behavior without a new composite widget.

### Teacher control for returned paper work

In Tests grading, show **Allow detailed paper review** above the roster after answer sheets have been issued. It starts off. A teacher can open or close review for all returned paper attempts in that Test. Return remains independent. Students with online attempts see their usual results, even when classmates used paper. A paper receipt continues to identify a paper attempt after scan deletion.

| Need | Existing candidate | Decision | Reason |
|---|---|---|---|
| Teacher preference | Pattern Lab settings-switch-motion, SettingsSwitchRow | reuse | Native keyboard activation and visible server-confirmed state |
| Results | StudentTestResults | extend | Show question numbers, marks and feedback independently of answer content |
| Scan viewer | StudentScanViewer | extend | Use the same desktop decision for detailed results and page requests |

Check the teacher switch off, saving, on, failed and retry states, plus the student's marks-only, desktop review and closed review states. Use both themes at 1440 × 900 and 390 × 844. Check a wide touch tablet reporting Linux and a touch Chromebook. An eligible desktop opens the existing viewer. Marks-only results omit questions, answers, solutions and aggregates at the API. The existing switch and modal do not introduce a new composite widget. This change excludes online grading and publication controls.

Hiding a detailed review or narrowing the window closes the viewer. Returning to an eligible desktop view requests fresh results. While a scan is available, a visible detailed review rechecks the original student's metadata every minute. A change prompts a fresh results request. If the original scan is unavailable, Pika rechecks detailed results every minute instead. A tab that already shows marks checks again when the student returns to it on a computer. Closing review blocks new requests immediately. Already displayed content and copies cannot be recalled.

Desktop-mode Android tablets can identify as Linux computers. The client withholds the desktop request header on touch Linux and touch macOS profiles. A touchscreen Linux laptop may also get the restricted view. Touch Chromebooks and Windows laptops remain eligible. Treat this as a deterrent. The server always enforces the student's identity, submission, return status and the teacher's setting separately.

Student Test lists include reference materials only while the student can work on the test. After submission, the list cannot safely distinguish an online response from a paper receipt. Submitted online attempts keep their materials in the authorized test detail and file routes. This changes the list payload for submitted online attempts. The student workspace reads the materials from detail.

### Rollout and recovery

1. Apply the reviewed paper review migration first. Verify through PostgREST that the service role can call the review function with the expected attempt ID and that a changed attempt returns a conflict. A missing function also blocks online detail and results.
2. Release the matching application and retire old workers before enabling review. On a synthetic already-returned exam, verify the default marks-only response, a denied direct page request, the teacher switch, a watermarked desktop page and an unchanged online result. Confirm access closes again after disabling review.
3. The student scan binding requires an explicit review marker. Old workers reject the new binding and new workers reject the old one. Teacher bindings stay compatible. Older applications can still expose exam questions and answers for previously returned paper tests. Keeping new exams unreturned does not protect those records.
4. Recover by rolling forward or using a verified build that enforces the same paper policy. Keep the policy table and RPC in place. Do not roll back to a build that exposes previously returned exam content.
