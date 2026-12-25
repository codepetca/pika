'use client'

import { useMemo, useState } from 'react'
import { Code, Eye, MoreVertical, Plus, Users } from 'lucide-react'
import { TeacherTestCard } from '@/components/TeacherTestCard'
import { TeacherWorkItemCardFrame } from '@/components/teacher-work-surface/TeacherWorkItemCardFrame'
import { TeacherWorkItemList } from '@/components/teacher-work-surface/TeacherWorkItemList'
import {
  TeacherWorkSurfaceActionCluster,
  TeacherWorkSurfaceIconMenuButton,
  TeacherWorkSurfaceMenuButton,
} from '@/components/teacher-work-surface/TeacherWorkSurfaceActionCluster'
import { TeacherWorkSurfaceContextBar } from '@/components/teacher-work-surface/TeacherWorkSurfaceContextBar'
import { TeacherWorkSurfaceModeBar } from '@/components/teacher-work-surface/TeacherWorkSurfaceModeBar'
import { TeacherWorkSurfaceShell } from '@/components/teacher-work-surface/TeacherWorkSurfaceShell'
import { TeacherWorkSurfaceTableFrame } from '@/components/teacher-work-surface/TeacherWorkSurfaceTableFrame'
import { TeacherWorkspaceSplit } from '@/components/teacher-work-surface/TeacherWorkspaceSplit'
import {
  Button,
  Card,
  DataTable,
  DataTableBody,
  DataTableCell,
  DataTableHead,
  DataTableHeaderCell,
  DataTableRow,
  IconButton,
  SegmentedControl,
  TableSelectionCell,
  TableSelectionHeaderCell,
  cn,
} from '@/ui'
import type { TestAssessmentWithStats } from '@/types'

type WorkFamily = 'classwork' | 'tests'
type WorkspaceMode = 'overview' | 'students'

const FAMILY_OPTIONS: Array<{ value: WorkFamily; label: string }> = [
  { value: 'classwork', label: 'Classwork' },
  { value: 'tests', label: 'Tests' },
]

const WORK_ITEMS = {
  classwork: [
    { id: 'field-observations', title: 'Field observations', kind: 'Assignment', status: 'Posted', detail: 'Due Sep 18 · 4 students' },
    { id: 'ecosystem-reading', title: 'Ecosystem reading', kind: 'Material', status: 'Posted', detail: 'Posted Sep 11' },
    { id: 'field-trip-check', title: 'Field trip check-in', kind: 'Survey', status: 'Draft', detail: '3 questions' },
  ],
  tests: [
    { id: 'ecosystems-test', title: 'Ecosystems test', kind: 'Test', status: 'Open', detail: '20 points · 13 submissions' },
    { id: 'field-skills', title: 'Field skills', kind: 'Test', status: 'Open', detail: 'Make-up for one student' },
    { id: 'scientific-inquiry', title: 'Scientific inquiry', kind: 'Test', status: 'Closed', detail: '28 submissions' },
    { id: 'scheduled-test', title: 'Scheduled test', kind: 'Test', status: 'Closed', detail: 'Scheduled Nov 10, 2099' },
    { id: 'cells-check', title: 'Cells checkpoint', kind: 'Test', status: 'Draft', detail: '10 points · 8 questions' },
  ],
} as const

const EXAMPLE_TESTS: Record<string, TestAssessmentWithStats> = Object.fromEntries(
  WORK_ITEMS.tests.map((item, position) => {
    const submitted = { 'ecosystems-test': 13, 'field-skills': 27, 'scientific-inquiry': 28, 'scheduled-test': 0, 'cells-check': 0 }[item.id]
    const open = item.id === 'field-skills' ? 1 : item.status === 'Open' ? 28 : 0
    const classOpen = item.id === 'ecosystems-test'
    return [item.id, {
      id: item.id,
      classroom_id: 'example-classroom',
      title: item.title,
      assessment_type: 'test',
      status: item.status === 'Draft' ? 'draft' : classOpen ? 'active' : 'closed',
      test_date: item.id === 'scheduled-test' || item.id === 'cells-check' ? '2099-11-10' : null,
      opens_at: null,
      show_results: false,
      position,
      created_by: 'example-teacher',
      created_at: '2026-01-01T00:00:00Z',
      updated_at: '2026-01-01T00:00:00Z',
      stats: { total_students: 28, responded: submitted, submitted, open_access: open, closed_access: 28 - open, questions_count: 8 },
    } satisfies TestAssessmentWithStats]
  }),
)

const STUDENTS = [
  { id: 'maya', name: 'Maya Chen', status: 'Submitted', score: '18 / 20' },
  { id: 'noah', name: 'Noah Williams', status: 'In progress', score: '—' },
  { id: 'sana', name: 'Sana Patel', status: 'Not started', score: '—' },
]

export function WorkSurfaceMockup({ onPrototypeAction }: { onPrototypeAction: (action: string) => void }) {
  const [family, setFamily] = useState<WorkFamily>('classwork')
  const [selectedItemId, setSelectedItemId] = useState<string | null>(null)
  const [mode, setMode] = useState<WorkspaceMode>('overview')
  const [selectedStudentIds, setSelectedStudentIds] = useState<string[]>([])
  const [inspectorStudentId, setInspectorStudentId] = useState<string | null>(null)
  const [inspectorWidth, setInspectorWidth] = useState(40)
  const [testEditMode, setTestEditMode] = useState(false)
  const items = WORK_ITEMS[family]
  const selectedItem = useMemo(() => items.find((item) => item.id === selectedItemId) ?? null, [items, selectedItemId])
  const inspectorStudent = STUDENTS.find((student) => student.id === inspectorStudentId) ?? null

  function changeFamily(next: WorkFamily) {
    setFamily(next)
    setSelectedItemId(null)
    setMode('overview')
    setSelectedStudentIds([])
    setInspectorStudentId(null)
    setTestEditMode(false)
  }

  function openItem(id: string) {
    setSelectedItemId(id)
    setMode('overview')
    setSelectedStudentIds([])
    setInspectorStudentId(null)
  }

  function toggleStudent(studentId: string) {
    setSelectedStudentIds((current) => current.includes(studentId) ? current.filter((id) => id !== studentId) : [...current, studentId])
  }

  const summaryBar = (
    <TeacherWorkSurfaceContextBar
      ariaLabel={`${family === 'classwork' ? 'Classwork' : 'Test'} summary actions`}
      context={<span className="hidden sm:inline">{items.length} items</span>}
      primary={(
        <TeacherWorkSurfaceActionCluster>
          <IconButton icon={Plus} label={family === 'classwork' ? 'Create classwork' : 'Create test'} variant="primary" onClick={() => onPrototypeAction(family === 'classwork' ? 'Create classwork' : 'Create test')} />
        </TeacherWorkSurfaceActionCluster>
      )}
      actions={(
        <TeacherWorkSurfaceIconMenuButton
          ariaLabel="More actions"
          tooltip="More actions"
          icon={<MoreVertical className="h-4 w-4" aria-hidden="true" />}
          menuAriaLabel={`${family} actions`}
          menuAlign="end"
          menuPlacement="down"
          items={[
            { id: 'markdown', label: `Edit all ${family} in Markdown`, icon: <Code className="h-4 w-4" aria-hidden="true" />, onSelect: () => onPrototypeAction(`Edit all ${family} in Markdown`) },
            family === 'classwork'
              ? { id: 'organize', label: 'Organize classwork', onSelect: () => onPrototypeAction('Organize classwork') }
              : {
                  id: 'edit-tests',
                  label: 'Edit Tests',
                  checked: testEditMode,
                  checkedRole: 'menuitemcheckbox' as const,
                  onSelect: () => {
                    setTestEditMode((current) => !current)
                    onPrototypeAction('Edit Tests')
                  },
                },
          ]}
        />
      )}
    />
  )

  const workspaceBar = selectedItem ? (
    <TeacherWorkSurfaceContextBar
      ariaLabel={`${selectedItem.kind} workspace actions`}
      className="py-2 sm:py-1"
      context={(
        <span className="block max-w-full truncate font-medium text-text-default sm:max-w-32 xl:max-w-64" title={selectedItem.title}>
          {selectedItem.title}
        </span>
      )}
      contextClassName="col-span-3 row-start-1 sm:col-span-1 sm:col-start-1 sm:row-start-1"
      primary={(
        <TeacherWorkSurfaceModeBar<WorkspaceMode>
          ariaLabel="Selected work modes"
          modes={[{ id: 'overview', label: 'Overview' }, { id: 'students', label: 'Students' }]}
          activeMode={mode}
          onModeChange={(next) => {
            setMode(next)
            if (next !== 'students') setInspectorStudentId(null)
          }}
          getTabId={(value) => `work-pattern-${value}-tab`}
          getPanelId={(value) => `work-pattern-${value}-panel`}
          trailing={mode === 'students' ? (
            <TeacherWorkSurfaceMenuButton
              label={<span className="inline-flex items-center gap-1"><Users className="h-4 w-4" aria-hidden="true" />{selectedStudentIds.length}</span>}
              items={[
                { id: 'return', label: `Return ${selectedStudentIds.length} selected`, onSelect: () => onPrototypeAction('Return selected work') },
                { id: 'email', label: `Email ${selectedStudentIds.length} selected`, onSelect: () => onPrototypeAction('Email selected students') },
              ]}
              disabled={selectedStudentIds.length === 0}
              variant={selectedStudentIds.length ? 'primary' : 'secondary'}
              buttonProps={{ 'aria-label': `Selected students (${selectedStudentIds.length})` }}
              menuAlign="center"
              menuPlacement="down"
            />
          ) : undefined}
        />
      )}
      primaryClassName="col-start-2 row-start-2 sm:row-start-1"
      actions={(
        <TeacherWorkSurfaceIconMenuButton
          ariaLabel="More actions"
          tooltip="More actions"
          icon={<MoreVertical className="h-4 w-4" aria-hidden="true" />}
          menuAriaLabel={`${selectedItem.title} actions`}
          menuAlign="end"
          menuPlacement="down"
          items={[
            { id: 'preview', label: `Preview ${selectedItem.kind.toLowerCase()}`, icon: <Eye className="h-4 w-4" aria-hidden="true" />, onSelect: () => onPrototypeAction(`Preview ${selectedItem.title}`) },
            { id: 'markdown', label: 'Edit in Markdown', icon: <Code className="h-4 w-4" aria-hidden="true" />, onSelect: () => onPrototypeAction(`Edit ${selectedItem.title} in Markdown`) },
          ]}
        />
      )}
      trailingClassName="col-start-3 row-start-2 sm:row-start-1"
    />
  ) : summaryBar

  const summary = (
    <TeacherWorkItemList className={family === 'tests' ? 'space-y-2' : undefined}>
      {items.map((item) => family === 'tests' ? (
        <TeacherTestCard
          key={item.id}
          test={EXAMPLE_TESTS[item.id]}
          today="2026-10-29"
          isReadOnly={false}
          isDragDisabled
          editMode={testEditMode}
          onSelect={() => openItem(item.id)}
          onRequestPreview={() => onPrototypeAction(`Preview ${item.title}`)}
          onRequestDelete={() => onPrototypeAction(`Delete ${item.title}`)}
        />
      ) : (
        <TeacherWorkItemCardFrame key={item.id} interactive={false} tone={item.id === selectedItemId ? 'selected' : item.status === 'Draft' ? 'muted' : 'default'}>
          <div className="flex items-start justify-between gap-3">
            <Button type="button" variant="ghost" className="min-w-0 flex-1 justify-start px-0 py-0 text-left text-text-default hover:bg-transparent" onClick={() => openItem(item.id)}>
              <span className="min-w-0">
              <span className="flex flex-wrap items-center gap-2">
                <span className="font-semibold text-text-default">{item.title}</span>
                <span className={cn('text-xs font-medium', item.status === 'Draft' ? 'text-text-muted' : 'text-success')}>{item.status}</span>
              </span>
              <span className="mt-1 block text-xs text-text-muted">{item.kind} · {item.detail}</span>
              </span>
            </Button>
            <IconButton icon={Eye} label={`Preview ${item.title}`} variant="ghost" onClick={() => onPrototypeAction(`Preview ${item.title}`)} />
          </div>
        </TeacherWorkItemCardFrame>
      ))}
    </TeacherWorkItemList>
  )

  const overviewPanel = selectedItem ? (
    <div id="work-pattern-overview-panel" role="tabpanel" aria-labelledby="work-pattern-overview-tab" hidden={mode !== 'overview'} className="h-full overflow-y-auto p-4 sm:p-5">
      <Card tone="panel" padding="md" className="mx-auto max-w-3xl">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <p className="text-xs font-semibold uppercase tracking-wide text-primary">{selectedItem.kind}</p>
            <h4 className="mt-1 text-lg font-semibold">{selectedItem.title}</h4>
            <p className="mt-1 text-sm text-text-muted">{selectedItem.detail}</p>
          </div>
          <span className={cn('text-sm font-medium', selectedItem.status === 'Closed' ? 'text-danger' : selectedItem.status === 'Draft' ? 'text-text-muted' : 'text-success')}>{selectedItem.status}</span>
        </div>
        <p className="mt-5 text-sm leading-6 text-text-default">Review the selected item before moving into student work. Authoring, preview, Markdown, and lifecycle actions stay contextual to this workspace.</p>
      </Card>
    </div>
  ) : null

  const inspector = inspectorStudent ? (
    <Card tone="panel" padding="md" className="h-full overflow-y-auto shadow-none">
      <p className="text-xs font-semibold uppercase tracking-wide text-primary">Student work</p>
      <h4 className="mt-1 font-semibold">{inspectorStudent.name}</h4>
      <p className="mt-1 text-sm text-text-muted">{inspectorStudent.status} · {inspectorStudent.score}</p>
      <div className="mt-4 rounded-control border border-border bg-surface-2 p-3 text-sm leading-6">Selected response or document appears here only after the teacher chooses a student.</div>
    </Card>
  ) : undefined

  const studentsPanel = selectedItem ? (
    <div id="work-pattern-students-panel" role="tabpanel" aria-labelledby="work-pattern-students-tab" hidden={mode !== 'students'} className={cn('h-full min-h-0 flex-1 flex-col', mode === 'students' && 'flex')}>
      <TeacherWorkspaceSplit
        className="min-h-0 flex-1"
        splitVariant="gapped"
        inspectorWidth={inspectorWidth}
        onInspectorWidthChange={setInspectorWidth}
        inspectorCollapsed={!inspectorStudent}
        inspector={inspector}
        dividerLabel="Resize student list and work preview"
        minPrimaryPx={320}
        minInspectorPx={280}
        primaryClassName="flex min-h-0 flex-col rounded-lg bg-surface"
        inspectorClassName="min-h-0 rounded-lg bg-surface"
        primary={(
          <TeacherWorkSurfaceTableFrame className="min-h-0 rounded-lg">
            <DataTable density="tight">
              <DataTableHead sticky>
                <DataTableRow>
                  <TableSelectionHeaderCell
                    checked={selectedStudentIds.length === STUDENTS.length}
                    indeterminate={selectedStudentIds.length > 0 && selectedStudentIds.length < STUDENTS.length}
                    onChange={(checked) => setSelectedStudentIds(checked ? STUDENTS.map((student) => student.id) : [])}
                    ariaLabel="Select all example students"
                  />
                  <DataTableHeaderCell>Student</DataTableHeaderCell>
                  <DataTableHeaderCell>Status</DataTableHeaderCell>
                  <DataTableHeaderCell>Score</DataTableHeaderCell>
                </DataTableRow>
              </DataTableHead>
              <DataTableBody>
                {STUDENTS.map((student) => (
                  <DataTableRow key={student.id} className={inspectorStudentId === student.id ? 'bg-info-bg' : 'hover:bg-surface-hover'}>
                    <TableSelectionCell checked={selectedStudentIds.includes(student.id)} onChange={() => toggleStudent(student.id)} ariaLabel={`Select ${student.name}`} />
                    <DataTableCell>
                      <Button type="button" variant="ghost" size="sm" className="min-w-0 justify-start px-0 text-left font-medium text-primary underline-offset-2 hover:bg-transparent hover:text-primary hover:underline" onClick={() => setInspectorStudentId(student.id)}>{student.name}</Button>
                    </DataTableCell>
                    <DataTableCell>{student.status}</DataTableCell>
                    <DataTableCell>{student.score}</DataTableCell>
                  </DataTableRow>
                ))}
              </DataTableBody>
            </DataTable>
          </TeacherWorkSurfaceTableFrame>
        )}
      />
    </div>
  ) : null

  return (
    <div className="space-y-3" data-testid="work-surface-mockup">
      <Card tone="muted" padding="sm">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h3 className="text-sm font-semibold">Shared work progression</h3>
            <p className="mt-0.5 text-xs text-text-muted">Compare the same summary → workspace → student inspector structure.</p>
          </div>
          <SegmentedControl ariaLabel="Workspace family" value={family} onChange={changeFamily} options={FAMILY_OPTIONS} />
        </div>
      </Card>
      <div className={cn('min-h-96 overflow-hidden rounded-card bg-page', selectedItem && mode === 'students' && 'h-96')} data-testid="work-surface-shell-example">
        <TeacherWorkSurfaceShell
          className="mx-0"
          state={selectedItem ? 'workspace' : 'summary'}
          primary={workspaceBar}
          summary={summary}
          workspace={selectedItem ? <>{overviewPanel}{studentsPanel}</> : null}
          workspaceFrame="standalone"
          workspaceFrameClassName="min-h-0 border-0 bg-page"
          contentClassName={selectedItem ? 'pt-1' : undefined}
        />
      </div>
      <p className="text-xs leading-5 text-text-muted">Summary starts full width with creation centered and organization in More actions. Selecting an item opens its workspace; selecting a student then activates the resizable inspector. Classwork and Tests retain their own labels, statuses, and commands.</p>
    </div>
  )
}
