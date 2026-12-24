# Student screens in Pattern Lab

Open [Screens](/pattern-lab?role=student#screens) on a development server
with `ENABLE_UI_GALLERY=true`. Use the classroom navigation or the phone
selector to find a screen. The source link opens the production owner.
Experiments use sample data. Screens returns to the selected example's
original screen. Existing Today and Resources hashes still work under
the labels Daily and Course Guide.

## Review a student task

| Screen | Check |
|---|---|
| Classrooms | Check both the [shared home with Teaching and Joined](../../../../src/app/classrooms/TeacherClassroomsIndex.tsx) and the [student-only list](../../../../src/app/classrooms/StudentClassroomsIndex.tsx). At 320 px, keep the heading and Join classroom visible. Let course names wrap beside the separate check-in button. |
| Daily | Distinguish past log entries from previous class days. Opening history preserves editor state and the save indicator. |
| Classwork | Show the whole title, gradebook code when present, due date and status. Stack the status below the title on narrow screens. Verify assignment, material and survey cards. |
| Tests | Use the existing wrapped assessment title. Keep progress, availability and starting an attempt distinct. In the [attempt](./student-screen-intent.md#test-attempt), check both filters with an unanswered flagged question, then review it before submitting. |
| Grades | Link returned work to feedback and keep standalone marks plain. Check a long title and zero-weight mark against the [visibility contract](../../student-grades.md). |
| Calendar | Check both Grid and List. List gives deadlines room to wrap. Preserve the classroom's view preference. |
| Course Guide | Check only the published sections in the student view. |
| Announcements | Let the whole subject wrap. Keep the message visible during mark-as-read failures. |
| Achievements | The optional Pal panel uses a separate local fixture. Check it independently of academic content and navigation. |

## Reuse and verification

| Need | Existing candidate | Decision | Reason |
|---|---|---|---|
| Student references | ScreenGuide and classroom navigation | extend | Both roles share screen selection, source links, history and example navigation. |
| Classwork titles | AssessmentTitle in the student Tests list | reuse | Codes and long names stay together. |
| History controls | Button and existing disclosure state | reuse | Keep the visible action, accessible name and expanded state together. |
| Feedback links | StudentGradesView | extend | Underlining the title distinguishes a link from a standalone score. |

Check both themes and both roles on desktop and mobile. Include 320 px,
keyboard navigation, empty and populated lists, opening and closing history,
and a return trip to an experiment using Back and Forward. Keep hidden
and disabled sections gated. These changes do not alter assessment, grade
calculation, submission, autosave or access rules.

## Refresh the captures

Start local development with `ENABLE_UI_GALLERY=true` and
`PIKA_E2E_FIXTURES=true`. From the repository root run
`pnpm exec tsx e2e/verify/capture-student-references.ts`. Set `PORT` or
`CHROMIUM_PATH` for a different local port or Chromium binary. The script
intercepts API requests, including read receipts and Pal requests. It uses
the server's Toronto day for Daily and fixed dates for the other examples.
Review all nine images in `src/app/__ui/student-references` for stale data,
clipping and loading states before committing. The Achievements image
shows the panel alone. These synthetic captures cannot verify live
authorization, device cameras or saved data.
