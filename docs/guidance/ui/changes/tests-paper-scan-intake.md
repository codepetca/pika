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

A shared answer-review component would need another adopter with the same import and approval behavior; visual similarity alone is insufficient.

The grading inspector reuses the existing Button controls for a teacher-selected scan page, with an inline PDF and a new-tab fallback. The scan and response fields sit side by side when the inspector has room and stack at narrow widths. The optional review template contains the form, booklet, student and question identifiers and is only loaded into editable fields; approval remains a separate action.

## Replay the print-to-Return flow locally

Start Pika and a migrated disposable Supabase instance on loopback. Point `E2E_BASE_URL`, `NEXT_PUBLIC_SUPABASE_URL`, and `SUPABASE_SECRET_KEY` at that stack. With Chromium and Poppler’s `pdftoppm` available, run the opt-in browser regression.

```sh
PIKA_E2E_LIFECYCLE_FIXTURES=true pnpm exec playwright test e2e/paper-mark-return.spec.ts --project=chromium-desktop --no-deps
```

The test prints two booklets, rasterizes and shuffles four pages, confirms the roster matches, imports answers twice, saves a mark and comment, and returns the result. It decodes the student’s PDF to verify page ownership and order. It also checks that a classmate cannot open the booklet and that students cannot open the original batch. The replay uses synthetic responses and creates and removes its own classroom and accounts. Physical scans and handwriting recognition are evaluated separately.
