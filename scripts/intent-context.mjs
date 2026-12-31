import { pathToFileURL } from 'node:url'

// Advisory only: a path can serve multiple tasks, and a match is not approval.
const directory = 'docs/guidance/ui/changes/'
const today = 'teacher-today.md'
const teacher = 'teacher-screen-intent.md'
const student = 'student-screen-intent.md'
const calendar = 'calendar-planning.md'
const onboarding = 'classroom-onboarding.md'
const billing = 'billing-help.md'
const link = (file, ...anchors) => anchors.map(anchor => directory + file + '#' + anchor)
const routes = [
  [/teacher-today-attendance|TeacherTodayAttendance|teacher-today-roster|\/today\/roster\//, link(today, 'live-period', 'split-class-attendance').concat(link(teacher, 'daily-attendance'))],
  [/teacher-today-lesson|TeacherTodayLesson|\/today\/lesson\//, link(today, 'live-period', 'edit-the-current-lesson')],
  [/teacher-timetable|\/today\/timetable\//, link(today, 'account-timetable')],
  [/TeacherTodayPeriods|teacher-today-periods/, link(today, 'account-timetable', 'live-period')],
  [/Teacher(Today)?Week|teacher-week|\/today\/week\//, link(today, 'plan-the-week', 'offer-a-selective-lesson-update')],
  [/LessonSharing|lesson-sharing|TeacherLessonCalendarTab/, link(today, 'plan-the-week', 'offer-a-selective-lesson-update').concat(link(calendar, 'offer-a-selective-lesson-update', 'teacher-calendar'))],
  [/TeacherFollowUp|teacher-follow-up|\/today\/follow-up\//, link(today, 'follow-up', 'prepare-email').concat(link(teacher, 'follow-up-from-a-classroom'))],
  [/useFollowUpHistoryGuard/, link(today, 'follow-up', 'prepare-email').concat(link(teacher, 'follow-up-from-a-classroom', 'review-before-returning'))],
  [/TeacherRosterTab|ClassroomPageClient/, link(teacher, 'follow-up-from-a-classroom')],
  [/^src\/app\/classrooms\/page\.tsx$/, [...link(onboarding, 'teaching-and-joining-from-classrooms'), ...link(billing, 'finding-support')]],
  [/TeacherHomeSwitcher|classroom-home|^src\/app\/classrooms\/page\.tsx$/, link(today, 'find-and-resume-the-day')],
  [/TeacherClassroomsIndex|StudentClassroomsIndex|CreateClassroomModal|JoinedHomeClassrooms/, link(onboarding, 'teaching-and-joining-from-classrooms')],
  [/ClassroomJoinCodeForm|src\/app\/join\/page\.tsx$/, link(onboarding, 'student-code-entry', 'join-recovery')],
  [/src\/app\/join\/\[code\]\//, link(onboarding, 'join-recovery')],
  [/src\/app\/login\/|BillingAccessNotice|ClassroomBillingNotice/, link(billing, 'finding-support')],
  [/src\/app\/billing\/help\//, link(billing, 'requesting-help')],
  [/StudentTodayTab|StudentLogHistory/, link(student, 'daily-log')],
  [/StudentClassworkList|StudentAssignmentsTab/, link(student, 'classwork-list')],
  [/StudentAssignment(Editor|Section|SubmissionChecklist)/, link(student, 'assignment-workspace')],
  [/StudentTestsTab|StudentTestListItem/, link(student, 'tests-list')],
  [/StudentTest(Form|Navigation)/, link(student, 'test-attempt')],
  [/ColdClassroomArchiveRow|ArchiveNotice/, link(teacher, 'archived-classrooms')],
  [/TeacherAnnouncement(sTab|sSection|Row)/, link(teacher, 'announcements')],
  [/TeacherClassroomView/, link(teacher, 'classwork-list', 'assignment-grading', 'new-assignment', 'shared-assignment-edits')],
  [/SortableAssignmentCard/, link(teacher, 'classwork-list')],
  [/TeacherStudentWork(Panel|Modal)|assignment-workspace\/(TeacherAssignmentStudentTable|TeacherWorkInspector|useTeacherStudentWorkController)/, link(teacher, 'assignment-grading')],
  [/AssignmentReturnReviewDialog|assignment-workspace\/AssignmentReviewControls/, link(teacher, 'review-before-returning')],
  [/AssignmentForm|AssignmentModal|AssignmentDraftControls/, link(teacher, 'new-assignment')],
  [/AssignmentSharing/, link(teacher, 'shared-assignment-edits')],
  [/TeacherTestsTab|TeacherTestCard/, link(teacher, 'tests-list')],
  [/TestDetailPanel|TestStudentGradingPanel/, link(teacher, 'test-workspace', 'return-test-work')],
  [/TestExitReviewDialog/, link(teacher, 'test-exits')],
  [/TestQuestionEditor|TestEditor(Layout|Controls)/, link(teacher, 'test-editor')],
  [/TeacherTestAuthoringDialog|TestReferencesControl/, link(teacher, 'test-actions')],
  [/TeacherGradebookVisibilityControl|TeacherGradebookTab|GradebookToolbar/, link(teacher, 'gradebook-visibility')],
  [/TeacherCalendarTab|CalendarMoves|src\/app\/teacher\/calendar\//, link(calendar, 'teacher-calendar')],
  [/StudentLessonCalendarTab|StudentCalendarDateContent/, link(calendar, 'student-calendar')],
  [/useAttendanceDelivery/, link(teacher, 'daily-attendance', 'attendance-schedule-dialog')],
  [/TeacherAttendanceTab|TeacherAttendanceControls/, link(teacher, 'daily-attendance')],
  [/TeacherScheduleDialog/, link(today, 'account-timetable')],
  [/TeacherScheduleDialog|AttendanceWindowDialog|TeacherLiveAttendanceTab|TeacherAttendanceRoomsDialog/, link(teacher, 'attendance-schedule-dialog')],
  [/AttendanceWindowDialog|TeacherAttendanceRoomsDialog|TeacherRoomPosterDialog/, link('attendance-schedules-rooms.md', 'attendance-location')],
]
const uiPath = path => /^src\/(app\/(?!api\/)|(?:components|hooks|styles|ui)\/)/.test(path)
// Shared primitives have no single screen owner; callers must inspect their uses.
const sharedPath = path => /^src\/(?:ui|styles)\//.test(path)

export function unmappedIntentPaths(paths) {
  return paths.filter(path => uiPath(path) && !sharedPath(path) && !routes.some(([pattern]) => pattern.test(path)) && !/TeacherToday|teacher-today|\/teacher\/today\//.test(path))
}

export function intentContext(paths) {
  const notes = new Set()
  for (const path of paths) {
    if (!path.startsWith('src/')) continue
    for (const [pattern, links] of routes) {
      if (pattern.test(path)) links.forEach(note => notes.add(note))
    }
    if (/TeacherToday|teacher-today|\/teacher\/today\//.test(path)) {
      link(today, 'find-and-resume-the-day').forEach(note => notes.add(note))
    }
  }
  if (!notes.size && !paths.some(uiPath)) return []
  const common = ['docs/product-intent.md', 'DESIGN.md', 'docs/guidance/ui/stable.md', 'docs/guidance/ui/screen-intent.md']
  if ([...notes].some(note => note.startsWith(directory + today + '#'))) common.push(directory + today + '#purpose')
  return [...common, ...notes]
}

export function printIntentContext(paths) {
  const notes = intentContext(paths)
  if (!notes.length) return false
  console.log('Product intent · check affected roles and tasks (suggested starting points)')
  for (const note of notes) console.log('  ' + note)
  const gaps = unmappedIntentPaths(paths)
  if (gaps.length) {
    console.log('No specific task route for these UI paths; search the index and inspect each affected screen:')
    for (const path of gaps) console.log('  ' + path)
  }
  if (paths.some(sharedPath)) console.log('Shared UI paths: inspect affected callers and their role/task notes.')
  if (paths.some(path => /TeacherRosterTab|ClassroomPageClient|Teacher(ClassroomView|GradebookTab)|^src\/app\/classrooms\/page\.tsx$/.test(path))) {
    console.log('Partial coverage for classroom screens. Check the affected task against the index, including any gaps.')
  }
  const unchanged = [...new Set(notes.filter(note => note.includes('#')).map(note => note.split('#')[0]))]
    .filter(file => !paths.includes(file))
  for (const file of unchanged) {
    const name = file === directory + today ? 'Today' : file.slice(directory.length)
    console.log(name + ' note unchanged in these paths. Confirm the existing decisions still apply.')
  }
  console.log('PR: record approved updates or why intent is unchanged, plus evidence or gaps.')
  return true
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const paths = process.argv.slice(2).map(path => path.replace(/^\.\//, ''))
  if (!printIntentContext(paths)) {
    console.log('No specific route. Start with docs/product-intent.md and docs/guidance/ui/screen-intent.md.')
  }
}
