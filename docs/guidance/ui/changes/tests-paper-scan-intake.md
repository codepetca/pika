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
