# RepoLight selected-student analysis — UI brief

Teacher assignment workspace; reference: the existing selected-student actions menu and AI Grade confirmation, plus the RepoLight report's private-draft import. Reuse the action menu and confirmation dialog; extend the assignment workspace with bounded per-student progress and outcomes. No shared component or new Pattern Lab pattern is proposed. The student surface is unaffected.

| Need | Existing candidate | Decision | Reason |
| --- | --- | --- | --- |
| Selected-student action | Teacher work-surface action menu | reuse | The action belongs beside AI Grade. |
| Confirmation | ConfirmDialog | reuse | Explain draft-only operation and page-open requirement. |
| Batch progress | Existing workspace feedback and overlay | extend | Show activity and per-student outcomes without a new shared widget. |
| Individualized feedback | RepoLight report and guarded draft import | reuse | Preserve each student's identity, report digest and draft revision. |
| Daily limit confirmation | ConfirmDialog description | extend | Show the latest available allowance and Toronto reset time. |
| Deferred batch review | Assignment More actions and repository results DialogPanel | extend | Reopen the results independently of student selection and explicitly resume the deferred rows. |

Verify teacher desktop and mobile in light and dark, including selected, confirming, running, completed and failed/skipped states, keyboard and focus behavior. Student view is n/a: no student-facing UI changes. Primary signal is analysis status; no grade changes, AI, automatic sending or Return. Review menu and dialog composite-widget behavior.

When RepoLight rejects a run with the daily analysis limit, keep completed drafts and show the deferred count and reset time when supplied. Review and resume in the same browser tab, including after reloading. Retain only assignment-scoped student IDs, captured work revisions, and an optional reset time for the signed-in teacher. A resumed batch checks the current roster and work revisions, and reuses an exact current saved report when available. An uncertain request, changed work, or a finished row is excluded from this resume action. Stopping a resumed batch preserves its untouched deferred rows. The fallback for unavailable allowance is the existing confirmation and server enforcement.

Reference the Pattern Lab modal close behavior and teacher work-surface menu. Use the stable patterns for text, status, and focus. Composite-widget checklist reviewed. Cover quota known and unavailable, quota-deferred results, re-opening from assignment actions without a selection, resume, and generic failure without a resume action. No experimental pattern or promotion is needed.
