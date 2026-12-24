'use client'

import { CALENDAR_REFERENCE_TEST } from './calendar-test-fixtures'

import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { addMonths, addWeeks, format, subMonths, subWeeks } from 'date-fns'
import {
  ArrowLeft,
  CalendarDays,
  Archive,
  ArchiveRestore,
  ChevronDown,
  CircleDot,
  CopyPlus,
  Dumbbell,
  Eye,
  GripVertical,
  ListFilter,
  MoreVertical,
  Plus,
  RotateCcw,
  RotateCw,
  Settings,
  Trash2,
  Upload,
} from 'lucide-react'
import { AnnouncementContent } from '@/components/AnnouncementContent'
import { DateNavigator } from '@/components/DateNavigator'
import { CalendarActionBar } from '@/components/CalendarActionBar'
import { LessonCalendar, type CalendarViewMode } from '@/components/LessonCalendar'
import {
  TeacherWorkSurfaceActionCluster,
  TeacherWorkSurfaceIconMenuButton,
  TeacherWorkSurfaceMenuButton,
  type TeacherWorkSurfaceActionItem,
} from '@/components/teacher-work-surface/TeacherWorkSurfaceActionCluster'
import { TeacherWorkSurfaceContextBar } from '@/components/teacher-work-surface/TeacherWorkSurfaceContextBar'
import { TeacherWorkSurfaceTableFrame } from '@/components/teacher-work-surface/TeacherWorkSurfaceTableFrame'
import { GradebookStudentPanel } from '@/components/gradebook/GradebookStudentPanel'
import { GradebookItemEditor } from '@/components/gradebook/GradebookItemEditor'
import { GradebookScoreDialog } from '@/components/gradebook/GradebookScoreDialog'
import { GradebookScoreDisplayToggle } from '@/components/gradebook/GradebookToolbar'
import { DEFAULT_CLASSROOM_FEATURE_VISIBILITY } from '@/lib/classroom-feature-visibility'
import { DEFAULT_ACTUAL_COURSE_SITE_CONFIG } from '@/lib/course-site-publishing'
import { calculateAssessmentCourseWeight } from '@/lib/gradebook'
import { getGradePercentTextClass } from '@/lib/gradebook-display'
import type {
  Classroom,
  ClassDay,
  GradebookAssessmentColumn,
  GradebookCategory,
  GradebookStudentSummary,
  LessonPlan,
  TiptapContent,
} from '@/types'
import { useTableSelection } from '@/hooks/useTableSelection'
import { RosterControls } from '../classrooms/[classroomId]/RosterControls'
import { DailyMockup, type DailyAttendanceMode } from './DailyMockup'
import { SettingsMockup } from './SettingsMockup'
import { STUDENT_PAGE_ITEMS, StudentPageMockup, type StudentPageId } from './StudentPageMockups'
import { WorkSurfaceMockup } from './WorkSurfaceMockup'
import { GradebookAssessmentEditorMockup } from './GradebookAssessmentEditorMockup'
import { GradebookCategoryEditorMockup } from './GradebookCategoryEditorMockup'
import { GradebookWeightInputMockup } from './GradebookWeightInputMockup'
import { TeacherGradebookVisibilityControl } from './StudentGradesPattern'
import {
  Button,
  Card,
  ConfirmDialog,
  ContentDialog,
  PageActionBar,
  PageLayout,
  PageHeading,
  DataTable,
  DataTableBody,
  DataTableCell,
  DataTableHead,
  DataTableHeaderCell,
  DataTableRow,
  KeyboardNavigableTable,
  FormField,
  IconButton,
  Input,
  PageState,
  SegmentedControl,
  Select,
  SortableHeaderCell,
  TableSelectionCell,
  TableSelectionHeaderCell,
  Tabs,
  Tooltip,
  cn,
  type SortDirection,
} from '@/ui'

type TeacherPageId = 'daily' | 'classrooms' | 'gradebook' | 'calendar' | 'announcements' | 'roster' | 'settings' | 'workspaces'
type FixtureState = 'populated' | 'few-assessments' | 'empty-categories' | 'loading' | 'empty' | 'error'
type ScoreMode = 'percent' | 'raw'
type AnnouncementFilter = 'all' | 'posted' | 'scheduled'

const TEACHER_PAGE_ITEMS = [
  { value: 'daily', label: 'Daily' },
  { value: 'classrooms', label: 'Classrooms' },
  { value: 'gradebook', label: 'Gradebook' },
  { value: 'calendar', label: 'Calendar' },
  { value: 'announcements', label: 'Announcements' },
  { value: 'roster', label: 'Roster' },
  { value: 'settings', label: 'Settings' },
  { value: 'workspaces', label: 'Workspaces' },
] as const

const GRADEBOOK_ASSESSMENTS = [
  'Ecosystems',
  'Cells',
  'Genetics',
  'Reactions',
  'Motion',
  'Climate',
  'Circuits',
  'Space',
  'Energy',
  'Waves',
  'Matter',
  'Sustainability',
] as const

const GRADEBOOK_CATEGORY_FIXTURES: GradebookCategory[] = [
  { id: '10000000-0000-4000-8000-000000000002', name: 'Term', percentage: 65, default_assessment_weight: 10, position: 0, is_default: true },
  { id: '10000000-0000-4000-8000-000000000001', name: 'Attendance', percentage: 10, default_assessment_weight: 10, position: 1, is_default: false },
  { id: '10000000-0000-4000-8000-000000000003', name: 'Final', percentage: 25, default_assessment_weight: 10, position: 2, is_default: false },
]

const GRADEBOOK_DEFAULT_CATEGORY_ID = GRADEBOOK_CATEGORY_FIXTURES.find((category) => category.is_default)?.id ?? null

const GRADEBOOK_SELECTION_COLUMN_WIDTH = 40
const GRADEBOOK_STUDENT_ID_COLUMN_WIDTH = 80
const GRADEBOOK_ASSESSMENT_COLUMN_WIDTH = 88
const GRADEBOOK_FINAL_COLUMN_WIDTH = 80

const STUDENTS = [
  { id: 'maya', studentId: '1004832', first: 'Maya', last: 'Chen', email: 'maya.chen@example.com', joined: true, scores: ['18/20', '42/50', '21/25', '34/40', '26/30', '17/20', '29/35', '22/25', '19/20', '27/30', '16/20', '23/25'], final: '86%' },
  { id: 'noah', studentId: '1004917', first: 'Noah', last: 'Williams-Montgomery', email: 'noah.williams@example.com', joined: true, scores: ['14/20', '38/50', '17/25', '31/40', '21/30', '15/20', '27/35', '18/25', '15/20', '22/30', '14/20', '19/25'], final: '77%' },
  { id: 'sana', studentId: '1004765', first: 'Sana', last: 'Patel', email: 'sana.patel@example.com', joined: false, scores: ['—', '—', '—', '—', '—', '—', '—', '—', '—', '—', '—', '—'], final: '—' },
  { id: 'theo', studentId: '1004891', first: 'Theo', last: 'Martin', email: 'theo.martin@example.com', joined: true, scores: ['20/20', '46/50', '24/25', '38/40', '29/30', '19/20', '33/35', '24/25', '20/20', '29/30', '19/20', '25/25'], final: '94%' },
] as const

const ADDITIONAL_GRADEBOOK_STUDENTS = [
  ['avery', '1004952', 'Avery', 'Singh', 'avery.singh@example.com'],
  ['lucas', '1004688', 'Lucas', 'Tremblay', 'lucas.tremblay@example.com'],
  ['olivia', '1004974', 'Olivia', 'Garcia', 'olivia.garcia@example.com'],
  ['ethan', '1004721', 'Ethan', 'Brown', 'ethan.brown@example.com'],
  ['zoe', '1004860', 'Zoe', 'Wilson', 'zoe.wilson@example.com'],
  ['liam', '1004993', 'Liam', 'Jones', 'liam.jones@example.com'],
] as const

const POPULATED_GRADEBOOK_STUDENTS = [
  ...STUDENTS,
  ...ADDITIONAL_GRADEBOOK_STUDENTS.map(([id, studentId, first, last, email], index) => ({
    id,
    studentId,
    first,
    last,
    email,
    joined: true,
    scores: STUDENTS[index % STUDENTS.length].scores,
    final: STUDENTS[index % STUDENTS.length].final,
  })),
]

function summarizeGradebookValues(values: number[], kind: 'average' | 'median') {
  if (!values.length) return null
  if (kind === 'average') return values.reduce((sum, value) => sum + value, 0) / values.length
  const sorted = [...values].sort((a, b) => a - b)
  const middle = Math.floor(sorted.length / 2)
  return sorted.length % 2 ? sorted[middle] : (sorted[middle - 1] + sorted[middle]) / 2
}

function formatGradebookSummaryNumber(value: number) {
  return Number.isInteger(value) ? String(value) : value.toFixed(1)
}

function formatGradebookAssessmentSummary(
  students: readonly { scores: readonly string[] }[],
  index: number,
  scoreMode: ScoreMode,
) {
  const scores = students
    .map((student) => student.scores[index])
    .filter((score) => score !== '—')
    .map((score) => {
      const [earned, possible] = score.split('/').map(Number)
      return { earned, possible }
    })
  const earned = summarizeGradebookValues(scores.map((score) => score.earned), 'average')
  const possible = scores[0]?.possible
  if (earned == null || possible == null) return '—'
  if (scoreMode === 'raw') return `${formatGradebookSummaryNumber(earned)}/${possible}`
  return `${formatGradebookSummaryNumber((earned / possible) * 100)}%`
}

function formatGradebookFinalSummary(
  students: readonly { final: string }[],
  kind: 'average' | 'median',
) {
  const value = summarizeGradebookValues(
    students.map((student) => Number.parseFloat(student.final)).filter(Number.isFinite),
    kind,
  )
  return value == null ? '—' : `${formatGradebookSummaryNumber(value)}%`
}

const CLASSROOM_LIST = [
  { id: 'science', title: 'Grade 10 Science', term: 'Semester 1', dates: 'Sep 1, 2026 – Jan 29, 2027', accentClassName: 'bg-info' },
  { id: 'biology', title: 'Grade 11 Biology', term: 'Semester 1', dates: 'Sep 1, 2026 – Jan 29, 2027', accentClassName: 'bg-success' },
  { id: 'chemistry', title: 'Grade 12 Chemistry', term: 'Full year', dates: 'Sep 1, 2026 – Jun 25, 2027', accentClassName: 'bg-warning' },
] as const

const ARCHIVED_CLASSROOM_LIST = [
  { id: 'earth-space', title: 'Earth and Space Science', term: 'Semester 2', dates: 'Feb 2 – Jun 26, 2026', accentClassName: 'bg-info' },
  { id: 'general-science', title: 'General Science', term: 'Semester 1', dates: 'Sep 2, 2025 – Jan 30, 2026', accentClassName: 'bg-success' },
] as const

const DOC: TiptapContent = { type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Review models of ecological succession and bring one question.' }] }] }
const CLASSROOM: Classroom = {
  id: 'pattern-classroom', teacher_id: 'pattern-teacher', title: 'Grade 10 Science', class_code: 'SCI2D',
  theme_color: 'blue', term_label: 'Semester 1', allow_enrollment: true, join_policy: 'roster',
  start_date: '2026-09-01', end_date: '2027-01-29', lesson_plan_visibility: 'all',
  feature_visibility: DEFAULT_CLASSROOM_FEATURE_VISIBILITY, blueprint_source_revision: 0,
  source_blueprint_id: null, source_blueprint_origin: null, actual_site_slug: null,
  actual_site_published: false, actual_site_config: DEFAULT_ACTUAL_COURSE_SITE_CONFIG,
  course_overview_markdown: '', course_outline_markdown: '', archived_at: null,
  created_at: '2026-08-01T12:00:00.000Z', updated_at: '2026-08-01T12:00:00.000Z',
}
const LESSON_PLANS: LessonPlan[] = [
  { id: 'lp-1', classroom_id: CLASSROOM.id, date: '2026-09-14', content: DOC, content_markdown: 'Review models of ecological succession.', created_at: CLASSROOM.created_at, updated_at: CLASSROOM.updated_at },
  { id: 'lp-2', classroom_id: CLASSROOM.id, date: '2026-09-16', content: DOC, content_markdown: 'Field observation: compare two habitats.', created_at: CLASSROOM.created_at, updated_at: CLASSROOM.updated_at },
  { id: 'lp-3', classroom_id: CLASSROOM.id, date: '2027-01-22', content: DOC, content_markdown: 'Semester ecosystem reflection.', created_at: CLASSROOM.created_at, updated_at: CLASSROOM.updated_at },
]
const CLASS_DAYS: ClassDay[] = Array.from({ length: 18 }, (_, index) => ({
  id: `day-${index}`,
  classroom_id: CLASSROOM.id,
  date: `2026-09-${String(index + 8).padStart(2, '0')}`,
  prompt_text: null,
  is_class_day: index % 7 < 5,
}))

function Description({ children }: { children: React.ReactNode }) {
  return <p className="mt-3 text-xs leading-5 text-text-muted">{children}</p>
}

function MoreMenu({ label, items }: { label: string; items: TeacherWorkSurfaceActionItem[] }) {
  return (
    <TeacherWorkSurfaceIconMenuButton
      ariaLabel="More actions"
      menuAriaLabel={`${label} actions`}
      tooltip="More actions"
      icon={<MoreVertical className="h-4 w-4" aria-hidden="true" />}
      items={items}
      menuPlacement="down"
      menuAlign="end"
      menuClassName="w-64"
    />
  )
}

function StateBoundary({ state, page, onRetry, children }: { state: FixtureState; page: string; onRetry: () => void; children: React.ReactNode }) {
  if (state === 'loading') return <PageState kind="loading" title={`Loading ${page}`} compact />
  if (state === 'empty') return <PageState kind="empty" title={`No ${page.toLowerCase()} records`} description="This is the successful empty state." compact />
  if (state === 'error') return <PageState kind="error" title={`${page} couldn't load`} description="Nothing was changed." action={<IconButton icon={RotateCw} label={`Try loading ${page.toLowerCase()} again`} variant="secondary" onClick={onRetry} />} compact />
  return <>{children}</>
}

export function PageMockups({ role = 'teacher', panelId, onPanelChange }: {
  role?: 'teacher' | 'student'
  panelId?: string
  onPanelChange?: (id: string) => void
}) {
  const [teacherPage, setTeacherPage] = useState<TeacherPageId>('daily')
  const [studentPage, setStudentPage] = useState<StudentPageId>('today')
  const [teacherCalendarVisited, setTeacherCalendarVisited] = useState(false)
  const [studentCalendarVisited, setStudentCalendarVisited] = useState(false)
  const [state, setState] = useState<FixtureState>('populated')
  useEffect(() => {
    setState((current) => current === 'empty-categories' ? 'populated' : current)
  }, [role])
  useEffect(() => {
    if (!panelId) return
    if (role === 'teacher') {
      const item = TEACHER_PAGE_ITEMS.find(item => 'mockup-' + item.value + '-panel' === panelId)
      if (!item && panelId !== 'page-mockups') return
      const page = item?.value ?? 'daily'
      setTeacherPage(page)
      if (page === 'calendar') setTeacherCalendarVisited(true)
      if (page !== 'gradebook') setState(current => current === 'empty-categories' ? 'populated' : current)
    } else {
      const item = STUDENT_PAGE_ITEMS.find(item => 'mockup-student-' + item.value + '-panel' === panelId)
      if (!item && panelId !== 'page-mockups') return
      const page = item?.value ?? 'today'
      setStudentPage(page)
      if (page === 'calendar') setStudentCalendarVisited(true)
    }
  }, [panelId, role])
  const [dailyAttendanceMode, setDailyAttendanceMode] = useState<DailyAttendanceMode>('qr')
  const [prototypeMessage, setPrototypeMessage] = useState('Example controls never read or write live data.')
  const explain = (action: string) => setPrototypeMessage(`${action} selected. Example only—nothing was changed.`)

  return (
    <div className="space-y-4" data-testid="page-mockups">
      <Card tone="muted" padding="sm">
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div>
            <h3 className="text-sm font-semibold">Experimental classroom page set</h3>
            <p className="mt-1 text-sm text-text-muted">{role === 'teacher' ? 'Teacher' : 'Student'} fixtures only. Use the sticky role switch, tabs and state selector to compare behavior before touching live pages.</p>
          </div>
          <div className="flex flex-wrap items-end gap-3">
            {role === 'teacher' && teacherPage === 'daily' ? (
              <FormField label="Attendance mode" className="w-40">
                <Select
                  id="page-mockup-attendance-mode"
                  value={dailyAttendanceMode}
                  onChange={(event) => setDailyAttendanceMode(event.target.value as DailyAttendanceMode)}
                  options={[
                    { value: 'qr', label: 'QR check-in' },
                    { value: 'manual', label: 'Manual' },
                  ]}
                />
              </FormField>
            ) : null}
            <FormField label="Example state" className="w-40">
              <Select id="page-mockup-state" value={state} onChange={(event) => setState(event.target.value as FixtureState)} options={[
                { value: 'populated', label: 'Populated' }, { value: 'few-assessments', label: 'Few assessments' },
                ...(role === 'teacher' && teacherPage === 'gradebook' ? [{ value: 'empty-categories', label: 'No gradebook categories' }] : []),
                { value: 'loading', label: 'Loading' },
                { value: 'empty', label: 'Empty' }, { value: 'error', label: 'Error' },
              ]} />
            </FormField>
          </div>
        </div>
      </Card>
      {role === 'teacher' ? (
        <>
          <Tabs<TeacherPageId>
            ariaLabel="Teacher classroom page mockups"
            value={teacherPage}
            onValueChange={(page) => {
              onPanelChange?.('mockup-' + page + '-panel')
              setTeacherPage(page)
              if (page === 'calendar') setTeacherCalendarVisited(true)
              if (state === 'empty-categories') setState('populated')
            }}
            items={TEACHER_PAGE_ITEMS}
            getTabId={(value) => `mockup-${value}-tab`}
            getPanelId={(value) => `mockup-${value}-panel`}
          />
          {TEACHER_PAGE_ITEMS.map((item) => (
            <section key={item.value} id={`mockup-${item.value}-panel`} role="tabpanel" aria-labelledby={`mockup-${item.value}-tab`} hidden={teacherPage !== item.value} className="scroll-mt-28 rounded-card bg-page p-2 sm:p-4">
              <StateBoundary state={item.value === 'gradebook' && state === 'empty' ? 'populated' : state} page={item.label} onRetry={() => setState('populated')}>
                {item.value === 'daily' ? <DailyMockup key={dailyAttendanceMode} attendanceMode={dailyAttendanceMode} onPrototypeAction={explain} /> : null}
                {item.value === 'classrooms' ? <ClassroomsMockup isActive={teacherPage === 'classrooms'} onPrototypeAction={explain} /> : null}
                {item.value === 'gradebook' ? (
                  <GradebookMockup
                    key={state === 'empty-categories' ? 'empty-categories' : 'gradebook'}
                    fixtureState={state}
                    onPrototypeAction={explain}
                  />
                ) : null}
                {item.value === 'calendar' && teacherCalendarVisited ? <CalendarMockup onPrototypeAction={explain} /> : null}
                {item.value === 'announcements' ? <AnnouncementsMockup onPrototypeAction={explain} /> : null}
                {item.value === 'roster' ? <RosterMockup onPrototypeAction={explain} /> : null}
                {item.value === 'settings' ? <SettingsMockup onPrototypeAction={explain} /> : null}
                {item.value === 'workspaces' ? <>
                  <p className="mb-3 text-sm">Experimental split view. Compare current grading in <a className="text-primary underline" href="#screen-assignments-grading">Classwork</a> or <a className="text-primary underline" href="#screen-tests-grading">Tests</a>.</p>
                  <WorkSurfaceMockup onPrototypeAction={explain} />
                </> : null}
              </StateBoundary>
            </section>
          ))}
        </>
      ) : (
        <>
          <Tabs<StudentPageId>
            ariaLabel="Student classroom page mockups"
            value={studentPage}
            onValueChange={(page) => {
              onPanelChange?.('mockup-student-' + page + '-panel')
              setStudentPage(page)
              if (page === 'calendar') setStudentCalendarVisited(true)
            }}
            items={STUDENT_PAGE_ITEMS}
            getTabId={(value) => `mockup-student-${value}-tab`}
            getPanelId={(value) => `mockup-student-${value}-panel`}
          />
          {STUDENT_PAGE_ITEMS.map((item) => (
            <section key={item.value} id={`mockup-student-${item.value}-panel`} role="tabpanel" aria-labelledby={`mockup-student-${item.value}-tab`} hidden={studentPage !== item.value} className="scroll-mt-28 rounded-card bg-page p-2 sm:p-4">
              <StateBoundary state={state} page={item.label} onRetry={() => setState('populated')}>
                {item.value !== 'calendar' || studentCalendarVisited ? <StudentPageMockup page={item.value} onPrototypeAction={explain} /> : null}
              </StateBoundary>
            </section>
          ))}
        </>
      )}
      <p role="status" className="text-xs text-text-muted">{prototypeMessage}</p>
      <Description>
        Human review required before adoption. Page-specific statuses and operations stay local; this set proposes hierarchy and component reuse rather than one universal page template.
      </Description>
    </div>
  )
}

function ClassroomsMockup({
  isActive,
  onPrototypeAction,
}: {
  isActive: boolean
  onPrototypeAction: (action: string) => void
}) {
  const [view, setView] = useState<'active' | 'archived'>('active')
  const [isEditing, setIsEditing] = useState(false)
  const classroomsRef = useRef<HTMLDivElement>(null)
  const activeListHeadingRef = useRef<HTMLHeadingElement>(null)
  const classrooms = view === 'active' ? CLASSROOM_LIST : ARCHIVED_CLASSROOM_LIST
  const returnToActiveList = useCallback(() => {
    setView('active')
    setIsEditing(false)
    window.requestAnimationFrame(() => activeListHeadingRef.current?.focus())
  }, [])

  useEffect(() => {
    if (!isActive) return

    function handleEscape(event: KeyboardEvent) {
      if (event.key !== 'Escape' || event.defaultPrevented) return
      if (classroomsRef.current?.querySelector('[aria-haspopup="menu"][aria-expanded="true"]')) return
      if (view === 'active' && !isEditing) return
      const activeElement = document.activeElement
      if (!activeElement || !classroomsRef.current?.contains(activeElement)) return
      returnToActiveList()
    }

    window.addEventListener('keydown', handleEscape)
    return () => window.removeEventListener('keydown', handleEscape)
  }, [isActive, isEditing, returnToActiveList, view])

  const menuItems: TeacherWorkSurfaceActionItem[] = [
    {
      id: 'create',
      label: 'New Classroom',
      icon: <Plus className="h-4 w-4" aria-hidden="true" />,
      onSelect: () => onPrototypeAction('New Classroom'),
    },
    {
      id: 'edit',
      label: 'Edit classrooms',
      icon: <GripVertical className="h-4 w-4" aria-hidden="true" />,
      checked: isEditing,
      checkedRole: 'menuitemcheckbox',
      onSelect: () => {
        setView('active')
        setIsEditing((current) => !current)
      },
    },
    {
      id: 'toggle-archive-view',
      label: view === 'active' ? 'Show Archived' : 'Show Active',
      icon: view === 'active'
        ? <Archive className="h-4 w-4" aria-hidden="true" />
        : <CircleDot className="h-4 w-4" aria-hidden="true" />,
      dividerBefore: true,
      onSelect: () => {
        setView((current) => current === 'active' ? 'archived' : 'active')
        setIsEditing(false)
      },
    },
  ]

  return (
    <div ref={classroomsRef} className="min-h-96" data-testid="classrooms-mockup">
      <div className="mb-3">
        {isEditing || view === 'archived' ? (
          <Button
            type="button"
            variant="ghost"
            size="xs"
            className="-ml-2 mb-1 px-2 text-text-muted"
            onClick={returnToActiveList}
          >
            <ArrowLeft className="h-4 w-4" aria-hidden="true" />
            Back to classrooms
          </Button>
        ) : null}
        <PageActionBar
          className="px-0"
          primary={
            <div>
              <PageHeading
                title={view === 'active' ? 'Active classrooms' : 'Archived classrooms'}
                level="h3"
                size="section"
                headingRef={activeListHeadingRef}
                tabIndex={-1}
              />
              <p className="mt-0.5 text-xs text-text-muted">
                {isEditing && view === 'active'
                  ? 'Drag to reorder or archive a classroom.'
                  : view === 'archived'
                    ? 'Open or restore a previous classroom.'
                    : `${classrooms.length} classrooms`}
              </p>
            </div>
          }
          trailing={
            <>
              {isEditing ? <span className="text-xs font-medium text-primary">Editing</span> : null}
              <TeacherWorkSurfaceIconMenuButton
                ariaLabel="Classroom actions"
                menuAriaLabel="Classroom actions"
                tooltip="Classroom actions"
                icon={<MoreVertical className="h-5 w-5" aria-hidden="true" />}
                items={menuItems}
                variant="ghost"
                menuPlacement="down"
                menuAlign="end"
                menuClassName="w-64"
              />
            </>
          }
        />
      </div>

      <div className="space-y-2">
        {classrooms.map((classroom) => (
          <Card key={classroom.id} tone="panel" padding="none" interactive>
            <div className="flex min-h-20 items-center gap-2 px-3 py-3 sm:gap-4 sm:px-4">
              <div className="flex min-w-8 justify-center">
                {isEditing && view === 'active' ? (
                  <IconButton
                    icon={GripVertical}
                    label={`Drag to reorder ${classroom.title}`}
                    variant="ghost"
                    onClick={() => onPrototypeAction(`Reorder ${classroom.title}`)}
                  />
                ) : (
                  <span className={cn('h-8 w-1.5 rounded-full', classroom.accentClassName)} aria-hidden="true" />
                )}
              </div>
              <Button
                type="button"
                variant="ghost"
                size="sm"
                className="h-auto min-h-control min-w-0 flex-1 justify-start px-1 text-left"
                onClick={() => onPrototypeAction(`Open ${classroom.title}`)}
              >
                <span className="min-w-0">
                  <span className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
                    <span className="truncate font-semibold text-text-default">{classroom.title}</span>
                    <span className="text-sm font-normal text-text-muted">{classroom.term}</span>
                  </span>
                  <span className="mt-1 block text-sm font-normal text-text-muted">{classroom.dates}</span>
                </span>
              </Button>
              <div className="flex min-w-11 justify-end">
                {isEditing && view === 'active' ? (
                  <IconButton
                    icon={Archive}
                    label={`Archive ${classroom.title}`}
                    variant="ghost"
                    onClick={() => onPrototypeAction(`Archive ${classroom.title}`)}
                  />
                ) : view === 'archived' ? (
                  <TeacherWorkSurfaceIconMenuButton
                    ariaLabel={`Settings for ${classroom.title}`}
                    tooltip="Settings"
                    icon={<Settings className="h-5 w-5" aria-hidden="true" />}
                    items={[
                      { id: 'reuse', label: 'Reuse', icon: <CopyPlus className="h-4 w-4" aria-hidden="true" />, onSelect: () => onPrototypeAction(`Reuse ${classroom.title}`) },
                      { id: 'unarchive', label: 'Unarchive', icon: <ArchiveRestore className="h-4 w-4" aria-hidden="true" />, onSelect: () => onPrototypeAction(`Unarchive ${classroom.title}`) },
                      { id: 'delete', label: 'Delete', icon: <Trash2 className="h-4 w-4" aria-hidden="true" />, destructive: true, onSelect: () => onPrototypeAction(`Delete ${classroom.title}`) },
                    ]}
                  />
                ) : null}
              </div>
            </div>
          </Card>
        ))}
      </div>

      <Description>
        The borderless top-right three-dot menu owns New Classroom, edit mode, and the Show Archived/Show Active toggle. Back to classrooms and Escape both return to the main Active list and clear edit mode.
      </Description>
    </div>
  )
}

function GradebookMockup({ fixtureState, onPrototypeAction }: { fixtureState: FixtureState; onPrototypeAction: (action: string) => void }) {
  const [scoreMode, setScoreMode] = useState<ScoreMode>('percent')
  const [mobileStudentId, setMobileStudentId] = useState<string>(STUDENTS[0].id)
  const [nameOrder, setNameOrder] = useState<'first-last' | 'last-first'>('first-last')
  const [showStudentIds, setShowStudentIds] = useState(false)
  const [showWeights, setShowWeights] = useState(false)
  const [keepKeyColumnsVisible, setKeepKeyColumnsVisible] = useState(true)
  const [gradesVisible, setGradesVisible] = useState(false)
  const [firstColumnWidth, setFirstColumnWidth] = useState(96)
  const [lastColumnWidth, setLastColumnWidth] = useState(96)
  const [selected, setSelected] = useState<string[]>([])
  const startsWithoutCategories = fixtureState === 'empty-categories'
  const [categories, setCategories] = useState<GradebookCategory[]>(() => startsWithoutCategories ? [] : GRADEBOOK_CATEGORY_FIXTURES)
  const [gradebookEditorOpen, setGradebookEditorOpen] = useState(startsWithoutCategories)
  const [itemEditorOpen, setItemEditorOpen] = useState(false)
  const [selectedAssessmentTitle, setSelectedAssessmentTitle] = useState<string | null>(null)
  const [manualScores, setManualScores] = useState<Record<string, number>>({})
  const [scoreEditTarget, setScoreEditTarget] = useState<{ studentId: string; assessmentIndex: number | 'final' } | null>(null)
  const [undoAllOpen, setUndoAllOpen] = useState(false)
  const [assessmentTitles, setAssessmentTitles] = useState<string[]>(() => [...GRADEBOOK_ASSESSMENTS])
  const [assessmentDetails, setAssessmentDetails] = useState<Record<string, { categoryId: string | null; weight: number }>>(() => (
    Object.fromEntries(GRADEBOOK_ASSESSMENTS.map((title) => [title, {
      categoryId: startsWithoutCategories ? null : GRADEBOOK_DEFAULT_CATEGORY_ID,
      weight: 10,
    }]))
  ))
  const empty = fixtureState === 'empty'
  const fewAssessments = fixtureState === 'few-assessments'
  const assessments = empty ? [] : fewAssessments ? assessmentTitles.slice(0, 3) : assessmentTitles
  const baseAssessmentColumns: GradebookAssessmentColumn[] = assessmentTitles.map((title, index) => {
    const details = assessmentDetails[title] || { categoryId: null, weight: 10 }
    const category = categories.find((candidate) => candidate.id === details.categoryId)
    return {
      assessment_id: `fixture-${index + 1}`,
      assessment_type: 'assignment',
      code: `A${index + 1}`,
      title,
      possible: Number(STUDENTS[0].scores[index]?.split('/')[1] || 30),
      weight: details.weight,
      include_in_final: true,
      category_id: details.categoryId,
      category_name: category?.name ?? 'None',
      category_percentage: category?.percentage ?? null,
      exact_course_weight: null,
    }
  })
  const allAssessmentColumns = baseAssessmentColumns.map((assessment) => {
    const category = categories.find((candidate) => candidate.id === assessment.category_id)
    const exactCourseWeight = category
      ? calculateAssessmentCourseWeight({
          categoryPercentage: category.percentage,
          assessmentWeight: assessment.weight,
          categoryAssessmentWeights: baseAssessmentColumns
            .filter((candidate) => candidate.category_id === category.id)
            .map((candidate) => candidate.weight),
        })
      : null
    return { ...assessment, exact_course_weight: exactCourseWeight }
  })
  const assessmentColumns = empty ? [] : fewAssessments ? allAssessmentColumns.slice(0, 3) : allAssessmentColumns
  const selectedAssessment = assessmentColumns.find((assessment) => assessment.title === selectedAssessmentTitle) || null
  const [sort, setSort] = useState<{ key: 'first' | 'last'; direction: SortDirection }>({ key: 'last', direction: 'asc' })
  const gradebookStudents = empty || fewAssessments ? STUDENTS : POPULATED_GRADEBOOK_STUDENTS
  const rows = useMemo(() => gradebookStudents.map((student) => {
    const scores = student.scores.map((score, index) => {
      const manualScore = manualScores[`${student.id}:${index}`]
      if (manualScore == null || score === '—') return score
      const possible = score.split('/')[1]
      return `${manualScore}/${possible}`
    })
    const scoreAdjustments = student.scores.flatMap((score, index) => {
      const manualScore = manualScores[`${student.id}:${index}`]
      if (manualScore == null || score === '—') return []
      const [originalEarned, possible] = score.split('/').map(Number)
      return [((manualScore - originalEarned) / possible) * 100]
    })
    const originalFinal = Number.parseFloat(student.final)
    const calculatedFinal = Number.isFinite(originalFinal) && scoreAdjustments.length
      ? `${formatGradebookSummaryNumber(originalFinal + scoreAdjustments.reduce((sum, value) => sum + value, 0) / student.scores.length)}%`
      : student.final
    const finalOverride = manualScores[`${student.id}:final`]
    const final = finalOverride == null ? calculatedFinal : `${formatGradebookSummaryNumber(finalOverride)}%`
    return { ...student, scores, calculatedFinal, final }
  }).sort((a, b) => {
    const order = a[sort.key].localeCompare(b[sort.key])
    return sort.direction === 'asc' ? order : -order
  }), [gradebookStudents, manualScores, sort])
  const mobileStudentFixture = rows.find((student) => student.id === mobileStudentId) ?? rows[0]
  const mobileStudent: GradebookStudentSummary | null = mobileStudentFixture ? {
    student_id: mobileStudentFixture.id,
    student_email: mobileStudentFixture.email,
    student_number: mobileStudentFixture.studentId,
    student_first_name: mobileStudentFixture.first,
    student_last_name: mobileStudentFixture.last,
    assignments_earned: null,
    assignments_possible: null,
    assignments_percent: null,
    tests_earned: null,
    tests_possible: null,
    tests_percent: null,
    final_percent: Number.isFinite(Number.parseFloat(mobileStudentFixture.final))
      ? Number.parseFloat(mobileStudentFixture.final)
      : null,
    assessment_scores: assessmentColumns.map((assessment, index) => {
      const score = mobileStudentFixture.scores[index]
      const [earnedText, possibleText] = score === '—' ? [] : score.split('/')
      const earned = earnedText == null ? null : Number(earnedText)
      const possible = possibleText == null ? assessment.possible : Number(possibleText)
      return {
        assessment_id: assessment.assessment_id,
        assessment_type: assessment.assessment_type,
        earned,
        possible,
        percent: earned == null || possible === 0 ? null : (earned / possible) * 100,
        is_graded: earned != null,
      }
    }),
  } : null
  const scoreEditStudent = scoreEditTarget
    ? rows.find((student) => student.id === scoreEditTarget.studentId) ?? null
    : null
  const scoreEditOriginalStudent = scoreEditTarget
    ? gradebookStudents.find((student) => student.id === scoreEditTarget.studentId) ?? null
    : null
  const scoreEditColumn = scoreEditTarget && scoreEditTarget.assessmentIndex !== 'final'
    ? assessmentColumns[scoreEditTarget.assessmentIndex] ?? null
    : null
  const scoreEditValue = scoreEditStudent && scoreEditTarget
    ? scoreEditTarget.assessmentIndex === 'final'
      ? Number.parseFloat(scoreEditStudent.final)
      : Number.parseFloat(scoreEditStudent.scores[scoreEditTarget.assessmentIndex])
    : null
  const scoreEditStudentSummary: GradebookStudentSummary | null = scoreEditStudent ? {
    student_id: scoreEditStudent.id,
    student_email: scoreEditStudent.email,
    student_number: scoreEditStudent.studentId,
    student_first_name: scoreEditStudent.first,
    student_last_name: scoreEditStudent.last,
    assignments_earned: null,
    assignments_possible: null,
    assignments_percent: null,
    tests_earned: null,
    tests_possible: null,
    tests_percent: null,
    final_percent: Number.parseFloat(scoreEditStudent.final),
    is_final_override: manualScores[`${scoreEditStudent.id}:final`] != null,
  } : null
  const toggleSort = (key: 'first' | 'last') => setSort((current) => ({ key, direction: current.key === key && current.direction === 'asc' ? 'desc' : 'asc' }))
  const toggle = (id: string) => setSelected((current) => current.includes(id) ? current.filter((item) => item !== id) : [...current, id])
  const formatScore = (score: string) => {
    if (scoreMode === 'raw' || score === '—') return score
    const [earned, possible] = score.split('/').map(Number)
    return `${Math.round((earned / possible) * 100)}%`
  }

  const getScorePercent = (score: string) => {
    if (score === '—') return null
    const [earned, possible] = score.split('/').map(Number)
    return possible > 0 ? (earned / possible) * 100 : null
  }
  const fixedTableWidth = GRADEBOOK_SELECTION_COLUMN_WIDTH
    + firstColumnWidth
    + lastColumnWidth
    + (showStudentIds ? GRADEBOOK_STUDENT_ID_COLUMN_WIDTH : 0)
    + GRADEBOOK_FINAL_COLUMN_WIDTH
  const flexibleTableMinWidth = fixedTableWidth + assessments.length * GRADEBOOK_ASSESSMENT_COLUMN_WIDTH + 96
  const populatedTableWidth = fixedTableWidth + assessments.length * GRADEBOOK_ASSESSMENT_COLUMN_WIDTH
  const nameColumns = nameOrder === 'first-last'
    ? [
        { key: 'first' as const, label: 'First', width: firstColumnWidth, onWidthChange: setFirstColumnWidth },
        { key: 'last' as const, label: 'Last', width: lastColumnWidth, onWidthChange: setLastColumnWidth },
      ]
    : [
        { key: 'last' as const, label: 'Last', width: lastColumnWidth, onWidthChange: setLastColumnWidth },
        { key: 'first' as const, label: 'First', width: firstColumnWidth, onWidthChange: setFirstColumnWidth },
      ]

  return (
    <div className="space-y-3">
      <TeacherWorkSurfaceContextBar
        ariaLabel="Gradebook mockup controls"
        primaryClassName="max-w-44 sm:max-w-none"
        trailingClassName="[&>div]:shrink"
        className="grid-cols-[minmax(var(--size-control-min),1fr)_auto] lg:grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)]"
        contextClassName="col-span-2 lg:col-span-1"
        context={<>
          <span className="hidden whitespace-nowrap lg:inline" aria-label={`Class Average ${formatGradebookFinalSummary(rows, 'average')} · Median ${formatGradebookFinalSummary(rows, 'median')}`}>
            Class Average <strong className="font-semibold tabular-nums text-text-default">{formatGradebookFinalSummary(rows, 'average')}</strong>
            <span aria-hidden="true"> · </span>
            Median <strong className="font-semibold tabular-nums text-text-default">{formatGradebookFinalSummary(rows, 'median')}</strong>
          </span>
          <FormField label="Student" hideLabel collapseHiddenLabel className="w-32 lg:hidden">
            <Select
              value={mobileStudent?.student_id ?? ''}
              options={rows.map((student) => ({ value: student.id, label: `${student.first} ${student.last}` }))}
              placeholder="Select student"
              className="min-h-8 py-1 text-sm"
              onChange={(event) => setMobileStudentId(event.target.value)}
            />
          </FormField>
        </>}
        primary={<TeacherWorkSurfaceActionCluster className="max-w-full justify-start">
          <div className="hidden lg:block"><TeacherWorkSurfaceMenuButton
            buttonProps={{ 'aria-label': selected.length ? `${selected.length} selected` : 'Student actions' }}
            label={<span className="inline-flex items-center gap-2 whitespace-nowrap">
              <span>{selected.length ? `${selected.length} selected` : 'Student actions'}</span>
              <ChevronDown className="h-4 w-4" aria-hidden="true" />
            </span>}
            items={[
              {
                id: 'copy-emails',
                label: 'Copy emails',
                onSelect: () => onPrototypeAction('Copy emails'),
              },
              {
                id: 'copy-secondary-emails',
                label: 'Copy guardian email',
                onSelect: () => onPrototypeAction('Copy guardian email'),
              },
            ]}
            disabled={!selected.length}
            variant={selected.length ? 'primary' : 'secondary'}
            menuAriaLabel="Student actions"
            menuAlign="start"
          /></div>
          <div className="flex min-w-0 items-center gap-2 overflow-x-auto sm:overflow-visible" data-testid="gradebook-display-controls">
            <GradebookScoreDisplayToggle value={scoreMode} onChange={setScoreMode} />
            <span className="hidden lg:inline-flex"><IconButton
              icon={Dumbbell}
              label="Show weights"
              variant={showWeights ? 'subtle' : 'ghost'}
              aria-pressed={showWeights}
              onClick={() => setShowWeights((current) => !current)}
            /></span>
          </div>
        </TeacherWorkSurfaceActionCluster>}
        actions={<>
          <TeacherGradebookVisibilityControl gradesVisible={gradesVisible} onChange={setGradesVisible} />
          <MoreMenu label="Gradebook" items={[
            { id: 'edit-gradebook', label: 'Edit categories', icon: <Settings className="h-4 w-4" aria-hidden="true" />, onSelect: () => setGradebookEditorOpen(true) },
            { id: 'add-item', label: 'Add extra assessment', icon: <Plus className="h-4 w-4" aria-hidden="true" />, onSelect: () => setItemEditorOpen(true) },
            { id: 'name-order', dividerBefore: true, label: nameOrder === 'first-last' ? 'Show last name in column 1' : 'Show first name in column 1', onSelect: () => setNameOrder((current) => current === 'first-last' ? 'last-first' : 'first-last') },
            { id: 'student-ids', label: 'Show student IDs', checked: showStudentIds, onSelect: () => setShowStudentIds((current) => !current) },
            { id: 'sticky-columns', label: 'Keep key columns visible', checked: keepKeyColumnsVisible, onSelect: () => setKeepKeyColumnsVisible((current) => !current) },
            ...(Object.keys(manualScores).length ? [{ id: 'undo-overrides', label: 'Undo all overrides', icon: <RotateCcw className="h-4 w-4" aria-hidden="true" />, dividerBefore: true, onSelect: () => setUndoAllOpen(true) }] : []),
            { id: 'export', label: 'Export gradebook', dividerBefore: true, onSelect: () => onPrototypeAction('Export gradebook') },
          ]} />
        </>}
      />
      <TeacherWorkSurfaceTableFrame
        data-testid="gradebook-scroll-frame"
        className={cn('relative hidden lg:block', empty || fewAssessments ? 'max-h-80' : 'h-80')}
      >
        <div
          className={cn((empty || fewAssessments) && 'w-full')}
          style={empty || fewAssessments
            ? { minWidth: `${flexibleTableMinWidth}px` }
            : { width: `${populatedTableWidth}px` }}
        >
          <DataTable density="tight" className="table-fixed">
            <colgroup>
              <col style={{ width: GRADEBOOK_SELECTION_COLUMN_WIDTH }} />
              {nameColumns.map((column) => <col key={column.key} style={{ width: `${column.width}px` }} />)}
              {showStudentIds ? <col style={{ width: GRADEBOOK_STUDENT_ID_COLUMN_WIDTH }} /> : null}
              {empty ? <col /> : assessments.map((assessment) => <col key={assessment} style={{ width: GRADEBOOK_ASSESSMENT_COLUMN_WIDTH }} />)}
              {fewAssessments ? <col /> : null}
              <col style={{ width: GRADEBOOK_FINAL_COLUMN_WIDTH }} />
            </colgroup>
            <DataTableHead dividers={false}><DataTableRow>
              <TableSelectionHeaderCell className={cn('sticky top-0 bg-surface-3', keepKeyColumnsVisible && 'left-0 z-sticky-table')} checked={selected.length === rows.length} indeterminate={selected.length > 0 && selected.length < rows.length} onChange={(checked) => setSelected(checked ? rows.map((row) => row.id) : [])} ariaLabel="Select all gradebook students" />
              {nameColumns.map((column, index) => (
                <SortableHeaderCell
                  key={column.key}
                  className={cn(
                    'sticky top-0 bg-surface-3',
                    keepKeyColumnsVisible && index === 0 && 'left-10 z-sticky-table',
                  )}
                  label={column.label}
                  isActive={sort.key === column.key}
                  direction={sort.direction}
                  onClick={() => toggleSort(column.key)}
                  resize={{ value: column.width, min: 72, max: 220, onChange: column.onWidthChange }}
                />
              ))}
              {showStudentIds ? <DataTableHeaderCell className="sticky top-0 bg-surface-3">ID</DataTableHeaderCell> : null}
              {empty ? <DataTableHeaderCell align="center" className="sticky top-0 bg-surface-3">Assessments</DataTableHeaderCell> : assessments.map((assessment) => <DataTableHeaderCell key={assessment} align="center" className="sticky top-0 overflow-hidden bg-surface-3 !px-1"><Tooltip content={assessment} side="bottom"><Button type="button" variant="ghost" size="xs" className="w-full overflow-hidden px-1 text-center font-normal text-text-default" onClick={() => setSelectedAssessmentTitle(assessment)}><span className="line-clamp-2 min-w-0 whitespace-normal break-words text-center leading-tight hyphens-auto">{assessment}</span></Button></Tooltip></DataTableHeaderCell>)}
              {fewAssessments ? <DataTableHeaderCell className="sticky top-0 bg-surface-3"><span className="sr-only">Unused assessment space</span></DataTableHeaderCell> : null}
              <DataTableHeaderCell align="right" className={cn('sticky top-0 whitespace-nowrap bg-gradebook-final', keepKeyColumnsVisible && 'right-0 z-sticky-table')}>Final</DataTableHeaderCell>
            </DataTableRow>
            </DataTableHead>
            {showWeights && assessments.length > 0 ? (
              <tbody aria-label="Assessment weights" className="bg-surface-2">
                <DataTableRow aria-label="Category">
                  <DataTableCell aria-hidden="true" className={cn('bg-surface-2', keepKeyColumnsVisible && 'sticky left-0')}>{null}</DataTableCell>
                  <DataTableHeaderCell scope="row" align="right" className={cn('!px-2 whitespace-normal bg-surface-2 text-xs font-medium leading-tight text-text-muted', keepKeyColumnsVisible && 'sticky left-10 after:pointer-events-none after:absolute after:-right-2 after:inset-y-0 after:w-2 after:bg-surface-2 after:content-[""]')}>Category</DataTableHeaderCell>
                  {nameColumns.slice(1).map((column) => <DataTableCell key={`category-label-spacer:${column.key}`} aria-hidden="true" className="bg-surface-2">{null}</DataTableCell>)}
                  {showStudentIds ? <DataTableCell aria-hidden="true" className="bg-surface-2">{null}</DataTableCell> : null}
                  {assessmentColumns.map((assessment) => <DataTableCell key={`category:${assessment.assessment_id}`} align="center" className="overflow-hidden bg-surface-2 !px-1 text-xs text-text-muted"><Button type="button" variant="ghost" size="xs" aria-label={`Edit category for ${assessment.code}: ${assessment.title}`} className="w-full min-w-0 px-1 font-normal text-text-muted" onClick={() => setSelectedAssessmentTitle(assessment.title)}><span className="min-w-0 truncate">{assessment.category_name || 'None'}</span></Button></DataTableCell>)}
                  {fewAssessments ? <DataTableCell aria-hidden="true" className="bg-surface-2">{null}</DataTableCell> : null}
                  <DataTableCell aria-hidden="true" className={cn('bg-gradebook-final', keepKeyColumnsVisible && 'sticky right-0')}>{null}</DataTableCell>
                </DataTableRow>
                <DataTableRow aria-label="Weight">
                  <DataTableCell
                    aria-hidden="true"
                    className={cn('bg-surface-2', keepKeyColumnsVisible && 'sticky left-0')}
                  >
                    {null}
                  </DataTableCell>
                  <DataTableHeaderCell
                    scope="row"
                    align="right"
                    className={cn(
                      '!px-2 whitespace-normal bg-surface-2 text-xs font-medium leading-tight text-text-muted',
                      keepKeyColumnsVisible && 'sticky left-10 after:pointer-events-none after:absolute after:-right-2 after:inset-y-0 after:w-2 after:bg-surface-2 after:content-[""]',
                    )}
                  >
                    Weight
                  </DataTableHeaderCell>
                  {nameColumns.slice(1).map((column) => (
                    <DataTableCell key={`category-weight-label-spacer:${column.key}`} aria-hidden="true" className="bg-surface-2">
                      {null}
                    </DataTableCell>
                  ))}
                  {showStudentIds ? <DataTableCell aria-hidden="true" className="bg-surface-2">{null}</DataTableCell> : null}
                  {assessmentColumns.map((assessment) => (
                    <DataTableCell
                      key={`category-weight:${assessment.assessment_id}`}
                      align="center"
                      className="!px-1 bg-surface-2"
                    >
                      <GradebookWeightInputMockup
                        title={assessment.title}
                        weight={assessment.weight}
                        onChange={(weight) => {
                          setAssessmentDetails((current) => ({
                            ...current,
                            [assessment.title]: {
                              categoryId: assessment.category_id ?? null,
                              weight,
                            },
                          }))
                        }}
                      />
                    </DataTableCell>
                  ))}
                  {fewAssessments ? <DataTableCell aria-hidden="true" className="bg-surface-2">{null}</DataTableCell> : null}
                  <DataTableCell
                    aria-hidden="true"
                    className={cn('bg-gradebook-final', keepKeyColumnsVisible && 'sticky right-0')}
                  >
                    {null}
                  </DataTableCell>
                </DataTableRow>
                <DataTableRow aria-label="Course %">
                  <DataTableCell
                    aria-hidden="true"
                    className={cn('bg-surface-2', keepKeyColumnsVisible && 'sticky left-0')}
                  >
                    {null}
                  </DataTableCell>
                  <DataTableHeaderCell
                    scope="row"
                    align="right"
                    className={cn(
                      '!px-2 whitespace-normal bg-surface-2 text-xs font-medium leading-tight text-text-muted',
                      keepKeyColumnsVisible && 'sticky left-10 after:pointer-events-none after:absolute after:-right-2 after:inset-y-0 after:w-2 after:bg-surface-2 after:content-[""]',
                    )}
                  >
                    Course %
                  </DataTableHeaderCell>
                  {nameColumns.slice(1).map((column) => (
                    <DataTableCell key={`course-weight-label-spacer:${column.key}`} aria-hidden="true" className="bg-surface-2">
                      {null}
                    </DataTableCell>
                  ))}
                  {showStudentIds ? <DataTableCell aria-hidden="true" className="bg-surface-2">{null}</DataTableCell> : null}
                  {assessmentColumns.map((assessment) => (
                    <DataTableCell
                      key={`course-weight:${assessment.assessment_id}`}
                      align="center"
                      className="bg-surface-2 text-xs font-medium tabular-nums"
                    >
                      <output
                        aria-label={`Course weight for ${assessment.title}`}
                        className="text-text-default"
                      >
                        {assessment.exact_course_weight == null ? '—' : `${assessment.exact_course_weight}%`}
                      </output>
                    </DataTableCell>
                  ))}
                  {fewAssessments ? <DataTableCell aria-hidden="true" className="bg-surface-2">{null}</DataTableCell> : null}
                  <DataTableCell
                    aria-hidden="true"
                    className={cn('bg-gradebook-final', keepKeyColumnsVisible && 'sticky right-0')}
                  >
                    {null}
                  </DataTableCell>
                </DataTableRow>
              </tbody>
            ) : null}
            <DataTableBody dividers={false}>{rows.map((student) => {
              const isSelected = selected.includes(student.id)
              const stickyCellSurface = keepKeyColumnsVisible
                ? isSelected
                  ? 'bg-surface-3'
                  : 'bg-surface group-hover:bg-surface-hover'
                : ''
              return <DataTableRow key={student.id} className={cn('group', isSelected ? 'bg-info-bg' : 'hover:bg-surface-hover')}>
                <TableSelectionCell className={cn(keepKeyColumnsVisible && 'sticky left-0', stickyCellSurface)} checked={isSelected} onChange={() => toggle(student.id)} ariaLabel={`Select ${student.first} ${student.last}`} />
                {nameColumns.map((column, index) => (
                  <DataTableCell
                    key={column.key}
                    className={cn(
                      keepKeyColumnsVisible && index === 0 && 'sticky left-10',
                      keepKeyColumnsVisible && index === 0 && stickyCellSurface,
                    )}
                    title={student[column.key]}
                  >
                    <span className="block truncate">{student[column.key]}</span>
                  </DataTableCell>
                ))}
                {showStudentIds ? <DataTableCell>{student.studentId}</DataTableCell> : null}
                {empty ? <DataTableCell aria-label="No assessments">{null}</DataTableCell> : assessments.map((assessment, index) => {
                  const manualKey = `${student.id}:${index}`
                  return <DataTableCell key={assessment} align="center" className="!px-1 whitespace-nowrap">
                    <Button
                      type="button"
                      variant="ghost"
                      size="xs"
                      className="w-full min-w-0 gap-1 px-1 tabular-nums"
                      aria-label={`Edit ${student.first} ${student.last} mark for ${assessment}: ${formatScore(student.scores[index])}${manualScores[manualKey] != null ? ', overridden' : ''}`}
                      onClick={() => setScoreEditTarget({ studentId: student.id, assessmentIndex: index })}
                    >
                      {manualScores[manualKey] != null ? <RotateCcw aria-hidden="true" className="h-3 w-3 shrink-0 text-primary" /> : null}
                      <span className={getGradePercentTextClass(getScorePercent(student.scores[index]))}>{formatScore(student.scores[index])}</span>
                    </Button>
                  </DataTableCell>
                })}
                {fewAssessments ? <DataTableCell aria-hidden="true">{null}</DataTableCell> : null}
                <DataTableCell align="right" className={cn('whitespace-nowrap font-semibold', keepKeyColumnsVisible && 'sticky right-0', isSelected ? 'bg-surface-3' : 'bg-gradebook-final group-hover:bg-surface-hover')}>
                  {empty ? '—' : (
                    <Button
                      type="button"
                      variant="ghost"
                      size="xs"
                      className="w-full min-w-0 justify-end gap-1 px-1 font-semibold tabular-nums"
                      aria-label={`Edit ${student.first} ${student.last} final mark: ${student.final}${manualScores[`${student.id}:final`] != null ? ', overridden' : ''}`}
                      onClick={() => setScoreEditTarget({ studentId: student.id, assessmentIndex: 'final' })}
                    >
                      {manualScores[`${student.id}:final`] != null ? <RotateCcw aria-hidden="true" className="h-3 w-3 shrink-0 text-primary" /> : null}
                      <span className={getGradePercentTextClass(Number.parseFloat(student.final))}>{student.final}</span>
                    </Button>
                  )}
                </DataTableCell>
              </DataTableRow>
            })}</DataTableBody>
            {!empty ? (
              <tfoot data-testid="gradebook-summary-footer" className="sticky bottom-0 z-sticky-table bg-surface-2">
                <DataTableRow aria-label="Class average" className="bg-surface-2">
                  <DataTableCell className={cn('!px-1 text-center text-xs font-semibold uppercase tracking-wide text-text-muted', keepKeyColumnsVisible && 'sticky left-0 z-sticky-table bg-surface-2')}>Avg</DataTableCell>
                  {nameColumns.map((column, index) => <DataTableCell key={column.key} className={cn(keepKeyColumnsVisible && index === 0 && 'sticky left-10 z-sticky-table bg-surface-2')}>{null}</DataTableCell>)}
                  {showStudentIds ? <DataTableCell>{null}</DataTableCell> : null}
                  {assessments.map((assessment, index) => <DataTableCell key={`average:${assessment}`} align="center" className="whitespace-nowrap text-xs tabular-nums">{formatGradebookAssessmentSummary(rows, index, scoreMode)}</DataTableCell>)}
                  {fewAssessments ? <DataTableCell aria-hidden="true">{null}</DataTableCell> : null}
                  <DataTableCell align="right" className={cn('whitespace-nowrap font-semibold tabular-nums bg-gradebook-final', getGradePercentTextClass(summarizeGradebookValues(rows.map((student) => Number.parseFloat(student.final)).filter(Number.isFinite), 'average')), keepKeyColumnsVisible && 'sticky right-0 z-sticky-table')}>{formatGradebookFinalSummary(rows, 'average')}</DataTableCell>
                </DataTableRow>
              </tfoot>
            ) : null}
          </DataTable>
        </div>
      </TeacherWorkSurfaceTableFrame>
      <div className="h-80 overflow-hidden rounded-lg border border-border bg-surface lg:hidden">
        {mobileStudent ? (
          <GradebookStudentPanel student={mobileStudent} columns={assessmentColumns} displayMode={scoreMode} />
        ) : (
          <div className="px-3 py-6 text-sm text-text-muted">No students enrolled yet.</div>
        )}
      </div>
      <GradebookCategoryEditorMockup
        isOpen={gradebookEditorOpen}
        categories={categories}
        onClose={() => setGradebookEditorOpen(false)}
        onSave={(nextCategories) => {
          const nextCategoryIds = new Set(nextCategories.map((category) => category.id))
          setCategories(nextCategories)
          setAssessmentDetails((current) => Object.fromEntries(
            Object.entries(current).map(([title, details]) => [
              title,
              details.categoryId && !nextCategoryIds.has(details.categoryId)
                ? { ...details, categoryId: null }
                : details,
            ]),
          ))
          setGradebookEditorOpen(false)
        }}
      />
      <GradebookItemEditor isOpen={itemEditorOpen} item={null} categories={categories} onClose={() => setItemEditorOpen(false)} onSave={() => { setItemEditorOpen(false); onPrototypeAction('Add extra assessment') }} />
      <GradebookAssessmentEditorMockup
        isOpen={Boolean(selectedAssessment)}
        assessment={selectedAssessment}
        assessments={allAssessmentColumns}
        categories={categories}
        onClose={() => setSelectedAssessmentTitle(null)}
        onSave={(title, categoryId, weight) => {
          if (selectedAssessmentTitle) {
            const previousTitle = selectedAssessmentTitle
            setAssessmentTitles((current) => current.map((candidate) => (
              candidate === previousTitle ? title : candidate
            )))
            setAssessmentDetails((current) => ({
              ...Object.fromEntries(Object.entries(current).filter(([key]) => key !== previousTitle)),
              [title]: { categoryId, weight },
            }))
          }
          setSelectedAssessmentTitle(null)
        }}
      />
      <GradebookScoreDialog
        isOpen={Boolean(scoreEditTarget)}
        student={scoreEditStudentSummary}
        target={scoreEditTarget
          ? scoreEditTarget.assessmentIndex === 'final'
            ? {
                kind: 'final',
                title: 'Final',
                value: Number.isFinite(scoreEditValue) ? scoreEditValue : null,
                isOverride: manualScores[`${scoreEditTarget.studentId}:final`] != null,
                undoValue: scoreEditStudent ? Number.parseFloat(scoreEditStudent.calculatedFinal) : null,
              }
            : {
                kind: 'assessment',
                title: scoreEditColumn?.title ?? '',
                value: Number.isFinite(scoreEditValue) ? scoreEditValue : null,
                possible: scoreEditColumn?.possible,
                isOverride: manualScores[`${scoreEditTarget.studentId}:${scoreEditTarget.assessmentIndex}`] != null,
                undoValue: scoreEditOriginalStudent
                  ? Number.parseFloat(scoreEditOriginalStudent.scores[scoreEditTarget.assessmentIndex])
                  : null,
              }
          : null}
        isSaving={false}
        onClose={() => setScoreEditTarget(null)}
        onSave={(earned) => {
          if (!scoreEditTarget) return
          setManualScores((current) => ({
            ...current,
            [`${scoreEditTarget.studentId}:${scoreEditTarget.assessmentIndex}`]: earned,
          }))
          setScoreEditTarget(null)
        }}
        onUndo={scoreEditTarget ? () => {
          const manualKey = `${scoreEditTarget.studentId}:${scoreEditTarget.assessmentIndex}`
          setManualScores((current) => Object.fromEntries(Object.entries(current).filter(([key]) => key !== manualKey)))
          return true
        } : undefined}
      />
      <ConfirmDialog
        isOpen={undoAllOpen}
        title="Undo all overrides?"
        description="This restores the calculated mark for every overridden Gradebook cell."
        confirmLabel="Undo all"
        onCancel={() => setUndoAllOpen(false)}
        onConfirm={() => { setManualScores({}); setUndoAllOpen(false) }}
      />
      <Description>{empty
        ? 'With no assessments, the roster remains visible and the Assessments column spans the remaining table width.'
        : fewAssessments
          ? 'This preview shows only a few assessment columns; calculations still include the full course. Each assessment keeps its compact minimum width while the empty assessment area expands and keeps Final at the far edge.'
          : 'Desktop keeps the dense horizontal gradebook with compact assessment columns and a pinned average row. Click an assessment or Final mark to enter an override; a small undo symbol identifies overrides, while red and amber text indicate lower grade ranges. Clicking anywhere in that cell opens the mark dialog, where the override can be undone. Undo all overrides appears in More actions. Category cells open the assessment editor. Mobile shows one student at a time.'}</Description>
    </div>
  )
}

export function CalendarMockup({ onPrototypeAction }: { onPrototypeAction: (action: string) => void }) {
  const [view, setView] = useState<CalendarViewMode>('list')
  const [todayRequest, setTodayRequest] = useState(0)
  const [lessonPlans, setLessonPlans] = useState(LESSON_PLANS)
  const [date, setDate] = useState(new Date('2026-09-14T12:00:00'))
  const handleContentChange = (lessonDate: string, markdown: string) => setLessonPlans((plans) => {
    if (plans.some((plan) => plan.date === lessonDate)) {
      return plans.map((plan) => plan.date === lessonDate ? { ...plan, content_markdown: markdown } : plan)
    }
    const plan: LessonPlan = {
      ...LESSON_PLANS[0], id: `reference-${lessonDate}`, date: lessonDate,
      content: { type: 'doc', content: [] }, content_markdown: markdown,
    }
    return [...plans, plan]
  })
  const menuItems: TeacherWorkSurfaceActionItem[] = [
    { id: 'markdown', label: 'Edit calendar in Markdown', onSelect: () => onPrototypeAction('Edit calendar in Markdown') },
  ]
  return <PageLayout bleedX={false} width={view === 'list' ? 'standard' : 'full'} className="space-y-3">
    <CalendarActionBar
      className="sticky top-12 z-sticky-table bg-page"
      viewMode={view}
      currentDate={date}
      rangeStart={CLASSROOM.start_date}
      rangeEnd={CLASSROOM.end_date}
      onPrev={() => {}}
      onNext={() => {}}
      onToday={() => { setDate(new Date('2026-09-14T12:00:00')); setTodayRequest((request) => request + 1) }}
      onViewModeChange={setView}
      moreActions={menuItems}
    />
    <div className="overflow-hidden rounded-lg border border-border bg-surface">
      <LessonCalendar classroom={CLASSROOM} tests={[CALENDAR_REFERENCE_TEST]} onTestClick={(test) => onPrototypeAction(`Open ${test.title}`)} lessonPlans={lessonPlans} classDays={CLASS_DAYS} viewMode={view} currentDate={date} editable={view === 'list'} onContentChange={handleContentChange} showHeader={false} onDateChange={setDate} onViewModeChange={setView} todayRequest={todayRequest} />
    </div>
    <Description>List and Grid show the full term. Today returns to the current date; More actions owns Markdown editing.</Description>
  </PageLayout>
}

const ANNOUNCEMENTS = [
  { id: 'trip', title: 'Field study reminder', body: 'Bring a reusable water bottle and arrive by **8:20 AM**.', date: 'Posted Aug 28', state: 'posted' as const },
  { id: 'lab', title: 'Lab groups', body: 'Your lab groups will be posted before class.', date: 'Scheduled Sep 15 · 7:00 AM', state: 'scheduled' as const },
]

function AnnouncementsMockup({ onPrototypeAction }: { onPrototypeAction: (action: string) => void }) {
  const [filter, setFilter] = useState<AnnouncementFilter>('all')
  const [preview, setPreview] = useState<typeof ANNOUNCEMENTS[number] | null>(null)
  const visible = ANNOUNCEMENTS.filter((item) => filter === 'all' || item.state === filter)
  return <div className="space-y-3">
    <TeacherWorkSurfaceContextBar
      ariaLabel="Announcement mockup controls"
      context={<span className="hidden truncate sm:inline">{visible.length} announcements</span>}
      primary={<TeacherWorkSurfaceActionCluster><Button size="sm" onClick={() => onPrototypeAction('Create announcement')}><Plus className="h-4 w-4" aria-hidden="true" />Create announcement</Button></TeacherWorkSurfaceActionCluster>}
      actions={<MoreMenu label="Announcement" items={(['all', 'posted', 'scheduled'] as const).map((value, index) => ({ id: value, label: value[0].toUpperCase() + value.slice(1), icon: index === 0 ? <ListFilter className="h-4 w-4" aria-hidden="true" /> : undefined, checked: filter === value, checkedRole: 'menuitemradio', onSelect: () => setFilter(value) }))} />}
    />
    <div className="space-y-3">{visible.length ? visible.map((item) => <Card key={item.id} tone="panel" padding="md">
      <div className="flex items-start justify-between gap-3"><div><h4 className="font-semibold">{item.title}</h4><p className="mt-0.5 text-xs text-text-muted">{item.date}</p></div><IconButton icon={Eye} label={`Preview ${item.title}`} variant="ghost" onClick={() => setPreview(item)} /></div>
      <AnnouncementContent content={item.body} className="mt-3" />
    </Card>) : <PageState kind="empty" title="No matching announcements" compact />}</div>
    <ContentDialog isOpen={Boolean(preview)} onClose={() => setPreview(null)} title={preview?.title ?? 'Announcement'} subtitle={preview?.date} showFooterClose={false}>{preview ? <AnnouncementContent content={preview.body} /> : null}</ContentDialog>
    <Description>Keep creation visible above the reading list. Use the right menu to filter posted and scheduled items.</Description>
  </div>
}

const LONG_ROSTER = [
  ...POPULATED_GRADEBOOK_STUDENTS,
  { id: 'maia', first: 'Maia', last: 'Chen', email: 'maia@example.invalid', joined: true },
  ...Array.from({ length: 34 }, (_, index) => ({
    id: 'example-' + index, first: 'Student ' + (index + 1), last: 'Rivera',
    email: 'example' + index + '@example.invalid', joined: true,
  })),
]

function RosterMockup({ onPrototypeAction }: { onPrototypeAction: (action: string) => void }) {
  const [longList, setLongList] = useState(false)
  const [sort, setSort] = useState<{ key: 'first' | 'last'; direction: SortDirection }>({ key: 'last', direction: 'asc' })
  const rows = useMemo(() => [...(longList ? LONG_ROSTER : STUDENTS)]
    .sort((a, b) => (sort.direction === 'asc' ? 1 : -1) * a[sort.key].localeCompare(b[sort.key])), [sort, longList])
  const rowKeys = useMemo(() => rows.map(row => row.id), [rows])
  const selection = useTableSelection(rowKeys)
  const changeSort = (key: 'first' | 'last') => setSort((current) => ({ key, direction: current.key === key && current.direction === 'asc' ? 'desc' : 'asc' }))
  const [activeId, setActiveId] = useState<string | null>(null)
  const active = rows.find(student => student.id === activeId)
  const rowId = (id: string) => 'mockup-roster-row-' + id
  function studentActions(count: number): TeacherWorkSurfaceActionItem[] {
    return [
      { id: 'email', label: 'Copy emails (primary)', onSelect: () => onPrototypeAction('Copy emails') },
      { id: 'guardian', label: 'Copy guardian emails', disabled: true, onSelect: () => {} },
      { id: 'remove', label: count > 1 ? 'Remove students' : 'Remove student', destructive: true, onSelect: () => onPrototypeAction('Confirm removal') },
    ]
  }
  return <div className="space-y-3">
    <SegmentedControl ariaLabel="Example roster size" value={longList ? 'long' : 'small'}
      options={[{ value: 'small', label: '4 students' }, { value: 'long', label: '45 students' }]}
      onChange={size => {
        selection.clearSelection()
        setActiveId(null)
        setLongList(size === 'long')
      }} />
    <RosterControls
      activeId={active?.id}
      activeName={active && active.first + ' ' + active.last}
      activeActions={studentActions(1)}
      checkedCount={selection.selectedCount}
      checkedActions={studentActions(selection.selectedCount)}
      onAdd={() => onPrototypeAction('Add students')}
      actions={<MoreMenu label="Roster" items={[
        { id: 'csv', label: 'Import CSV', icon: <Upload className="h-4 w-4" aria-hidden="true" />, onSelect: () => onPrototypeAction('Import CSV') },
        { id: 'copy', label: 'Copy all emails', onSelect: () => onPrototypeAction('Copy all emails') },
      ]} />}
    />
    <TeacherWorkSurfaceTableFrame className="max-h-80 border border-border">
      <KeyboardNavigableTable ariaLabel="Example roster" rowKeys={rowKeys}
        selectedKey={activeId} onSelectKey={setActiveId} onDeselect={() => setActiveId(null)} getRowId={rowId}>
        <DataTable density="tight">
          <DataTableHead sticky>
            <DataTableRow>
              <TableSelectionHeaderCell checked={selection.allSelected} indeterminate={selection.someSelected}
                onChange={selection.toggleSelectAll} ariaLabel="Select all roster students" />
              <SortableHeaderCell label="First" isActive={sort.key === 'first'} direction={sort.direction} onClick={() => changeSort('first')} />
              <SortableHeaderCell label="Last" isActive={sort.key === 'last'} direction={sort.direction} onClick={() => changeSort('last')} />
              <DataTableHeaderCell className="hidden md:table-cell">Email (main)</DataTableHeaderCell>
              <DataTableHeaderCell className="hidden lg:table-cell">Guardian email</DataTableHeaderCell>
              <DataTableHeaderCell>Joined ({rows.filter(student => student.joined).length})</DataTableHeaderCell>
            </DataTableRow>
          </DataTableHead>
          <DataTableBody>
            {rows.map(student => (
              <DataTableRow key={student.id} id={rowId(student.id)} aria-selected={activeId === student.id} tabIndex={-1}
                className={cn('cursor-pointer', activeId === student.id ? 'bg-info-bg' : 'hover:bg-surface-hover')}
                onClick={event => {
                  if (!(event.target as HTMLElement).closest('button,input,a')) setActiveId(activeId === student.id ? null : student.id)
                }}>
                <TableSelectionCell checked={selection.selectedIds.has(student.id)} onChange={() => selection.toggleSelect(student.id)} ariaLabel={'Select ' + student.first + ' ' + student.last} />
                <DataTableCell>{student.first}</DataTableCell>
                <DataTableCell>{student.last}</DataTableCell>
                <DataTableCell className="hidden md:table-cell text-text-muted">{student.email}</DataTableCell>
                <DataTableCell className="hidden lg:table-cell">—</DataTableCell>
                <DataTableCell>{student.joined ? 'Yes' : 'Invited'}</DataTableCell>
              </DataTableRow>
            ))}
          </DataTableBody>
        </DataTable>
      </KeyboardNavigableTable>
    </TeacherWorkSurfaceTableFrame>
    <Description>Highlight a row for individual actions. Only checked students count toward group actions.</Description>
  </div>
}
