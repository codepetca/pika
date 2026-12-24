import Image, { type StaticImageData } from 'next/image'
import { School } from 'lucide-react'
import { CLASSROOM_NAV_ITEMS } from '@/components/layout/classroom-nav-items'
import { SegmentedControl, Select } from '@/ui'
import classrooms from './teacher-references/classrooms.jpg'
import daily from './teacher-references/daily.jpg'
import assignments from './teacher-references/assignments.jpg'
import grading from './teacher-references/assignments-grading.jpg'
import individual from './teacher-references/assignments-individual.jpg'
import tests from './teacher-references/tests.jpg'
import results from './teacher-references/tests-grading.jpg'
import blueprint from './teacher-references/blueprint.jpg'
import gradebook from './teacher-references/gradebook.jpg'
import calendar from './teacher-references/calendar.jpg'
import resources from './teacher-references/resources.jpg'
import announcements from './teacher-references/announcements.jpg'
import roster from './teacher-references/roster.jpg'
import settings from './teacher-references/settings.jpg'

import studentClassrooms from './student-references/classrooms.jpg'
import studentToday from './student-references/today.jpg'
import studentAssignments from './student-references/assignments.jpg'
import studentTests from './student-references/tests.jpg'
import studentGrades from './student-references/grades.jpg'
import studentCalendar from './student-references/calendar.jpg'
import studentResources from './student-references/resources.jpg'
import studentAnnouncements from './student-references/announcements.jpg'
import studentAchievements from './student-references/achievements.jpg'

const surfaces = 'teacher-work-surfaces.md'
const tables = 'teacher-operational-tables.md'
const teacherScreens = {
  classrooms: {
    image: classrooms, owner: 'TeacherClassroomsIndex', guide: 'classrooms-live-adoption.md', example: 'classrooms-read-recovery',
    rule: 'Group classes by role. Keep creation and joining together above the list so both stay available when the list is empty.',
  },
  daily: {
    image: daily, owner: 'TeacherAttendanceTab', guide: tables, example: 'teacher-patterns',
    rule: 'Keep the date in view while scanning the roster. Offer setup where the missing schedule is explained. Keep relative dates specific to Daily.',
  },
  assignments: {
    image: assignments, grading, individual, owner: 'TeacherClassroomView', guide: surfaces, example: 'assignment-layout',
    rule: 'Keep Blueprint beside creation. Use a menu for the different types of classwork. In grading, keep the student’s name with their work.',
  },
  tests: {
    image: tests, grading: results, owner: 'TeacherTestsTab', guide: surfaces, example: 'status-colors',
    rule: 'Use the same submission indicator as Classwork. Separate whole-class access from actions on checked students.',
  },
  blueprint: {
    image: blueprint, owner: 'TeacherBlueprintTab', guide: 'page-state-conventions.md', example: 'page-states',
    rule: 'Show one explanation when no Blueprint is linked. Only offer section tabs once there is content to compare.',
  },
  gradebook: {
    image: gradebook, owner: 'TeacherGradebookTab', guide: tables, example: 'gradebook-compact',
    rule: 'Keep student identity visible while scores scroll. Open details from a row and count only checked students in the action menu.',
  },
  calendar: {
    image: calendar, owner: 'TeacherLessonCalendarTab', guide: surfaces, example: 'calendar-identity',
    rule: 'Keep Today and date navigation together across views. Preserve the current date when switching layouts.',
  },
  resources: {
    image: resources, owner: 'TeacherResourcesTab', guide: 'course-guide-phase-2-change-brief.md', example: 'markdown-authoring',
    rule: 'Give the course text a readable line length. Keep section navigation separate from editing controls and use the shared Markdown editor.',
  },
  announcements: {
    image: announcements, owner: 'TeacherAnnouncementsSection', guide: 'announcement-menu-closing-consistency.md', example: 'mockup-announcements-panel',
    rule: 'Keep the primary creation action visible even before the first post. Put actions for one announcement on its own row.',
  },
  roster: {
    image: roster, owner: 'TeacherRosterTab', guide: tables, example: 'mockup-roster-panel',
    rule: 'Use the named menu for one highlighted student. Check boxes to act on a group. Always confirm removal with the affected names or count.',
  },
  settings: {
    image: settings, owner: 'TeacherSettingsTab', guide: 'composite-control-conventions.md', example: 'settings-switch-motion',
    rule: 'Group related switches under one heading. Keep dependent settings nearby and explain why a control is unavailable.',
  },
}

export function sourceUrl(path: string) {
  return 'https://github.com/codepetca/pika/blob/main/' + path.replaceAll('[', '%5B').replaceAll(']', '%5D')
}

interface Screen {
  image: StaticImageData
  grading?: StaticImageData
  individual?: StaticImageData
  owner: string
  guide: string
  rule: string
  example: string
}

const studentGuide = 'changes/student-screen-guide.md'
const studentScreens = {
  classrooms: {
    image: studentClassrooms, owner: 'TeacherClassroomsIndex', guide: studentGuide, example: 'owned-joined-home',
    rule: 'On the shared home, find courses under Joined. The student-only list shows Join classroom directly. Keep the full course name clear of the check-in button.',
  },
  today: {
    image: studentToday, owner: 'StudentTodayTab', guide: studentGuide, example: 'mockup-student-today-panel',
    rule: 'Keep the save status beside the Daily Log. Past logs shows personal entries. Previous class days shows lesson plans and classwork.',
  },
  assignments: {
    image: studentAssignments, owner: 'StudentAssignmentsTab', guide: studentGuide, example: 'mockup-student-classwork-panel',
    rule: 'Let the title wrap. On phones, place the status below it. Keep the due date, progress and type visible before opening the item.',
  },
  tests: {
    image: studentTests, owner: 'StudentTestsTab', guide: studentGuide, example: 'mockup-student-tests-panel',
    rule: 'Separate progress from access. Opening a test shows its details first. Starting an attempt requires confirmation.',
  },
  grades: {
    image: studentGrades, owner: 'StudentGradesTab', guide: studentGuide, example: 'mockup-student-grades-panel',
    rule: 'Show Grades only when enabled. Underlined titles open feedback. Standalone marks have no link. Keep excluded scores identifiable.',
  },
  calendar: {
    image: studentCalendar, owner: 'StudentLessonCalendarTab', guide: studentGuide, example: 'mockup-student-calendar-panel',
    rule: 'List gives longer titles more room. Grid shows dates across the term. Preserve the selected view when returning to the classroom.',
  },
  resources: {
    image: studentResources, owner: 'StudentResourcesTab', guide: studentGuide, example: 'mockup-student-resources-panel',
    rule: 'Use the same Course Guide name in navigation and examples. Show only the sections published for this classroom.',
  },
  announcements: {
    image: studentAnnouncements, owner: 'StudentAnnouncementsTab', guide: studentGuide, example: 'mockup-student-announcements-panel',
    rule: 'Show the full heading and posting time. Keep posts readable if marking them as read fails and offer a retry.',
  },
  achievements: {
    image: studentAchievements, owner: 'StudentAchievementsTab', guide: studentGuide, example: 'page-states',
    rule: 'Optional when Pal is enabled. This capture shows the achievements panel alone. A failed refresh must leave academic work accessible.',
  },
}

type Role = 'teacher' | 'student'

function getScreens(role: Role) {
  const screens: Record<string, Screen> = role === 'teacher' ? teacherScreens : studentScreens
  return [
    { id: 'classrooms', label: 'Classrooms', icon: School },
    ...CLASSROOM_NAV_ITEMS.filter(item => item.roles.includes(role)),
  ].map(item => ({ ...item, value: 'screen-' + item.id, ...screens[item.id] }))
}

export const screenDestinations = (role: Role) => getScreens(role).flatMap(item => [
  { value: item.value, label: 'Screens — ' + item.label },
  ...(item.individual ? [{ value: item.value + '-individual', label: 'Screens — Classwork individual student' }] : []),
  ...(item.grading ? [{ value: item.value + '-grading', label: 'Screens — ' + item.label + ' grading' }] : []),
])

const link = 'text-primary underline underline-offset-4 hover:no-underline focus-visible:ring-foundation'
export function ScreenGuide({ role, destination, onChange }: { role: Role; destination: string; onChange: (id: string) => void }) {
  const screenItems = getScreens(role)
  const audience = role === 'teacher' ? 'Teacher' : 'Student'
  const active = screenItems.find(item => item.value === destination.replace(/-(grading|individual)$/, '')) ?? screenItems[0]
  const view = destination.endsWith('-individual') ? 'individual' : destination.endsWith('-grading') ? 'grading' : 'list'
  const image = view === 'list' ? active.image : active[view] ?? active.image
  const folder = active.id === 'classrooms' ? '' : '[classroomId]/'
  return (
    <section id="screens" aria-label={audience + ' screens'} className="scroll-mt-28 grid items-start gap-5 md:grid-cols-[12rem_minmax(0,1fr)]">
      <div className="md:hidden">
        <Select aria-label={audience + ' screen'} value={active.value} options={screenItems} onChange={event => onChange(event.target.value)} />
      </div>
      <nav aria-label={audience + ' screen guide'} className="hidden space-y-1 md:block">
        {screenItems.map(({ label, value, icon: Icon }) => (
          <a key={value} href={'#' + value} aria-current={value === active.value ? 'page' : undefined}
            className="flex min-h-control items-center gap-3 rounded-control px-3 text-sm font-medium hover:bg-surface-hover focus-visible:ring-foundation aria-[current=page]:bg-info-bg aria-[current=page]:text-info">
            <Icon className="h-4 w-4" aria-hidden="true" />{label}
          </a>
        ))}
      </nav>
      <article className="min-w-0 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <p className="text-xs font-medium text-text-muted">Current screen · {audience}</p>
            <h2 className="text-xl font-semibold">{active.label}</h2>
          </div>
          {active.grading && <SegmentedControl ariaLabel={active.label + ' screen'} value={view}
            options={[
              { value: 'list', label: 'List' }, { value: 'grading', label: 'Grading' },
              ...(active.individual ? [{ value: 'individual', label: 'Individual' }] : []),
            ]}
            onChange={next => onChange(active.value + (next === 'list' ? '' : '-' + next))} />}
        </div>
        <p className="max-w-3xl text-sm leading-6">{active.rule}</p>
        <div className="flex flex-wrap gap-x-5 gap-y-3 text-sm">
          <a className={link} href={sourceUrl('src/app/classrooms/' + folder + active.owner + '.tsx')}>{active.label} source</a>
          <a className={link} href={sourceUrl('docs/guidance/ui/' + active.guide)}>Guidance</a>
          {active.grading && <a className={link} href="#mockup-workspaces-panel">Compare experiment</a>}
          <a className={link} href={'#' + active.example}>{(active.example.startsWith('mockup-') || active.example === 'owned-joined-home') ? 'Try ' + active.label + ' experiment' : 'Interactive example'}</a>
        </div>
        <figure>
          <a href={image.src} className="block overflow-hidden rounded-card border border-border focus-visible:ring-foundation">
            <Image key={image.src} unoptimized src={image} width={image.width ?? 1360} height={image.height ?? 850} className="w-full" alt={'Enlarge ' + active.label + (view === 'list' ? '' : ' ' + view) + ' screen'} />
          </a>
          <figcaption className="mt-2 text-xs text-text-muted">Desktop capture · Synthetic data · Open image for full size. Check the source for current behavior.</figcaption>
        </figure>
      </article>
    </section>
  )
}
