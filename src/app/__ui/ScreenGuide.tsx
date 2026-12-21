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

const surfaces = 'teacher-work-surfaces.md'
const tables = 'teacher-operational-tables.md'
const screens = {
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

const screenItems = [
  { id: 'classrooms', label: 'Classrooms', icon: School },
  ...CLASSROOM_NAV_ITEMS.filter(item => item.roles.includes('teacher')),
].map(item => {
  const screen: Screen = screens[item.id as keyof typeof screens]
  return { ...item, value: 'screen-' + item.id, ...screen }
})

export const screenDestinations = screenItems.flatMap(item => [
  { value: item.value, label: 'Screens — ' + item.label },
  ...(item.individual ? [{ value: item.value + '-individual', label: 'Screens — Classwork individual student' }] : []),
  ...(item.grading ? [{ value: item.value + '-grading', label: 'Screens — ' + item.label + ' grading' }] : []),
])

const link = 'text-primary underline underline-offset-4 hover:no-underline focus-visible:ring-foundation'
export function ScreenGuide({ destination, onChange }: { destination: string; onChange: (id: string) => void }) {
  const active = screenItems.find(item => item.value === destination.replace(/-(grading|individual)$/, '')) ?? screenItems[0]
  const view = destination.endsWith('-individual') ? 'individual' : destination.endsWith('-grading') ? 'grading' : 'list'
  const image = view === 'list' ? active.image : active[view] ?? active.image
  const folder = active.id === 'classrooms' ? '' : '[classroomId]/'
  return (
    <section id="screens" aria-label="Teacher screens" className="scroll-mt-28 grid items-start gap-5 md:grid-cols-[12rem_minmax(0,1fr)]">
      <div className="md:hidden">
        <Select aria-label="Teacher screen" value={active.value} options={screenItems} onChange={event => onChange(event.target.value)} />
      </div>
      <nav aria-label="Teacher screen guide" className="hidden space-y-1 md:block">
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
            <p className="text-xs font-medium text-text-muted">Current screen · Teacher</p>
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
          <a className={link} href={'#' + active.example}>{active.example.startsWith('mockup-') ? 'Try ' + active.label + ' experiment' : 'Interactive example'}</a>
        </div>
        <figure>
          <a href={image.src} className="block overflow-hidden rounded-card border border-border focus-visible:ring-foundation">
            <Image key={image.src} unoptimized src={image} width={1360} height={850} className="w-full" alt={'Enlarge ' + active.label + (view === 'list' ? '' : ' ' + view) + ' screen'} />
          </a>
          <figcaption className="mt-2 text-xs text-text-muted">Desktop capture · Synthetic data · Open image for full size. Check the source for current behavior.</figcaption>
        </figure>
      </article>
    </section>
  )
}
