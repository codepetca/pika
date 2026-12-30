import { pathToFileURL } from 'node:url'

// Advisory only. These paths locate decisions, never determine approval or check selection.
const directory = 'docs/guidance/ui/changes/'
const today = directory + 'teacher-today.md'
const day = 'find-and-resume-the-day'
const sharing = 'offer-a-selective-lesson-update'
const historyGuard = 'src/hooks/useFollowUpHistoryGuard.ts'
const routes = [
  [/teacher-today-attendance|TeacherTodayAttendance|teacher-today-roster|\/today\/roster\//, ['live-period', 'split-class-attendance']],
  [/teacher-today-lesson|TeacherTodayLesson|\/today\/lesson\//, ['live-period', 'edit-the-current-lesson']],
  [/teacher-timetable|\/today\/timetable\//, ['account-timetable']],
  [/TeacherTodayPeriods|teacher-today-periods/, ['account-timetable', 'live-period']],
  [/Teacher(Today)?Week|teacher-week|\/today\/week\//, ['plan-the-week', sharing]],
  [/LessonSharing|lesson-sharing|TeacherLessonCalendarTab/, ['plan-the-week', sharing]],
  [/TeacherFollowUp|teacher-follow-up|\/today\/follow-up\//, ['follow-up', 'prepare-email']],
  [/TeacherHomeSwitcher|classroom-home|\/classrooms\/page\.tsx$/, [day]],
]

export function intentContext(paths) {
  const tasks = new Set()
  for (const path of paths) {
    if (!path.startsWith('src/')) continue
    if (path === historyGuard) {
      tasks.add('follow-up')
      tasks.add('prepare-email')
    }
    for (const [pattern, anchors] of routes) {
      if (pattern.test(path)) anchors.forEach(anchor => tasks.add(anchor))
    }
    if (/TeacherToday|teacher-today|\/teacher\/today\//.test(path)) tasks.add(day)
  }
  const ui = paths.some(path => /^src\/(app\/(?!api\/)|(?:components|hooks|styles|ui)\/)/.test(path))
  if (!tasks.size && !ui) return []
  const notes = ['docs/product-intent.md', 'DESIGN.md', 'docs/guidance/ui/stable.md', 'docs/guidance/ui/screen-intent.md']
  if (tasks.size) notes.push(today + '#purpose', ...Array.from(tasks, anchor => today + '#' + anchor))
  if (tasks.has(sharing)) notes.push(directory + 'calendar-planning.md#' + sharing)
  if (tasks.has('follow-up')) notes.push(directory + 'teacher-screen-intent.md#follow-up-from-a-classroom')
  if (tasks.has('split-class-attendance')) notes.push(directory + 'teacher-screen-intent.md#daily-attendance')
  if (paths.includes(historyGuard)) notes.push(directory + 'teacher-screen-intent.md#review-before-returning')
  return notes
}

export function printIntentContext(paths) {
  const notes = intentContext(paths)
  if (!notes.length) return false
  console.log('Product intent · check affected roles and tasks (suggested starting points)')
  for (const note of notes) console.log('  ' + note)
  if (notes.some(note => note.startsWith(today + '#')) && !paths.includes(today)) {
    console.log('Today note unchanged in these paths. Confirm the existing decisions still apply.')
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
