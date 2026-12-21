'use client'

import { useState } from 'react'
import { useTableSelection } from '@/hooks/useTableSelection'
import { useWindowSize } from '@/hooks/use-window-size'
import { DESKTOP_BREAKPOINT } from '@/lib/layout-config'
import { Button } from '@/ui'
import { TeacherWorkspaceSplit } from '@/components/teacher-work-surface/TeacherWorkspaceSplit'
import { GradebookScoreDialog } from '@/components/gradebook/GradebookScoreDialog'
import { applyMaximumToCell, applyMaximumToColumn, previewMaximumChange, type GradebookMaximumState, type MaximumChangeMode } from '@/lib/gradebook-maximum'
import { calculateCategorizedFinalPercent } from '@/lib/gradebook'
import { getAssessmentColumnKey, getStudentName } from '@/lib/gradebook-display'
import { StudentGradesView } from '@/components/gradebook/StudentGradesView'
import { buildStudentGradesResponse } from '@/lib/student-grades'
import { GradebookStudentPanel } from '@/components/gradebook/GradebookStudentPanel'
import { StudentReturnedMarksList } from '@/components/gradebook/StudentReturnedMarks'
import { GradebookTable } from '@/components/gradebook/GradebookTable'
import { GradebookToolbar } from '@/components/gradebook/GradebookToolbar'
import { DEFAULT_GRADEBOOK_PREFERENCES, visibleGradebookAssessments } from '@/lib/gradebook-editor'
import type { GradebookAssessmentColumn, GradebookStudentSummary } from '@/types'

const columns: GradebookAssessmentColumn[] = Array.from({ length: 12 }, (_, index) => ({
  assessment_id: String(index), assessment_type: index % 2 ? 'test' : 'assignment',
  code: `${index % 2 ? 'T' : 'A'}${Math.floor(index / 2) + 1}`,
  title: `${index % 2 ? 'Unit test' : 'Research assignment'} ${Math.floor(index / 2) + 1}`,
  possible: 100, weight: index === 2 ? 0 : 10, include_in_final: true,
  category_id: 'term', category_name: index === 0 ? 'Term Work' : 'Term', category_percentage: 100,
  ...(index === 10 ? { is_draft: true } : index === 11 ? { status: 'draft' as const } : {}),
}))
const students: GradebookStudentSummary[] = ['Avery', 'Grace', 'Lucas'].map((name, index) => ({
  student_id: String(index), student_email: `${name.toLowerCase()}@example.test`,
  student_first_name: name, student_last_name: ['Chen', 'Hopper', 'Tremblay'][index],
  student_number: `100${index}`, final_percent: 81.7 + index,
  assignments_earned: null, assignments_possible: null, assignments_percent: null,
  tests_earned: null, tests_possible: null, tests_percent: null,
  assessment_scores: columns.map((column, i) => ({
    assessment_id: column.assessment_id, assessment_type: column.assessment_type,
    earned: i >= 10 ? null : i === 0 ? 20.6 : i === 1 ? 110.5 + index : 80.5 + index, possible: 100,
    percent: i >= 10 ? null : i === 0 ? 20.6 : i === 1 ? 110.5 + index : 80.5 + index, is_graded: i < 10,
    returned_at: i % 2 === 0 ? '2026-10-15T12:00:00Z' : null,
    is_manual_override: i === 1,
  })),
}))
const studentIds = students.map(student => student.student_id)
const studentOptions = students.map(student => ({
  value: student.student_id,
  label: getStudentName(student),
}))
const noop = () => {}

/** Deterministic evidence using the production toolbar and table owners. */
export function GradebookCompactPattern() {
  const { width: viewportWidth } = useWindowSize()
  const [compactZeroWeightAssessments, setCompactZeroWeightAssessments] = useState(true)
  const [inspectorWidth, setInspectorWidth] = useState(32)
  const selection = useTableSelection(studentIds)
  const [selectedStudentId, setSelectedStudentId] = useState<string | null>('0')
  const [emailPreview, setEmailPreview] = useState('')
  function previewEmails(guardian: boolean) {
    const names = studentOptions.filter(option => selection.selectedIds.has(option.value)).map(option => option.label)
    setEmailPreview(`Example only. ${guardian ? 'Guardian' : 'Student'} emails for ${names.join(', ')}. Nothing was copied.`)
  }
  const [preferences, setPreferences] = useState({ ...DEFAULT_GRADEBOOK_PREFERENCES, showWeights: true })
  const [weightDrafts, setWeightDrafts] = useState<Record<string, string>>({})
  const [maximumEditsEnabled, setMaximumEditsEnabled] = useState(true)
  const [maximums, setMaximums] = useState<Record<string, GradebookMaximumState>>({})
  const [maximumTarget, setMaximumTarget] = useState<GradebookAssessmentColumn | null>(null)
  const displayedColumns = columns.map((column) => {
    const result = { ...column }
    applyMaximumToColumn(result, maximums[getAssessmentColumnKey(column)])
    return result
  })
  const displayedStudents = students.map((student) => {
    const cells = student.assessment_scores?.map((cell) => {
      const result = { ...cell }
      applyMaximumToCell(result, maximums[getAssessmentColumnKey(cell)])
      return result
    }) ?? []
    const calculation = calculateCategorizedFinalPercent({ categories: [{ id: 'term', percentage: 100 }],
      items: cells.filter((cell) => cell.earned != null).map((cell) => ({ earned: cell.earned!, possible: cell.possible, weight: columns.find(column => getAssessmentColumnKey(column) === getAssessmentColumnKey(cell))?.weight ?? 10, categoryId: 'term' })) })
    return { ...student, assessment_scores: cells, final_percent: calculation.finalPercent }
  })
  const selectedStudent = displayedStudents.find((student) => student.student_id === selectedStudentId)
  function saveMaximum(maximum: number, mode: MaximumChangeMode = 'keep_marks') {
    if (!maximumTarget) return
    setMaximums((values) => ({ ...values, [getAssessmentColumnKey(maximumTarget)]: previewMaximumChange(maximumTarget, maximum, mode) }))
    setMaximumTarget(null)
  }
  return <div className="space-y-3" data-testid="gradebook-compact-pattern">
    <GradebookToolbar preferences={preferences} onChange={(changes) => setPreferences((value) => ({ ...value, ...changes }))}
      mobileStudentOptions={studentOptions} mobileStudentId={selectedStudentId ?? ''} onMobileStudentChange={setSelectedStudentId}
      selectedCount={selection.selectedCount} isReadOnly={false} onEditCategories={noop} onExport={noop}
      onCopyEmails={() => previewEmails(false)} onCopySecondaryEmails={() => previewEmails(true)}
      studentGradesVisible={false} onStudentGradesVisibilityChange={noop}
      compactZeroWeightAssessments={compactZeroWeightAssessments} onCompactZeroWeightAssessmentsChange={setCompactZeroWeightAssessments} />
    <p role="status" className="text-sm text-text-muted empty:sr-only">{emailPreview}</p>
    <Button variant="secondary" aria-pressed={!maximumEditsEnabled} onClick={() => setMaximumEditsEnabled((enabled) => !enabled)}>Pause maximum changes (fixture)</Button>
    <div className="h-96">
      <TeacherWorkspaceSplit className="h-full" splitVariant="gapped" inspectorWidth={inspectorWidth} onInspectorWidthChange={setInspectorWidth}
        inspectorCollapsed={false} defaultInspectorWidth={32} minInspectorPx={300} minPrimaryPx={240}
        minInspectorPercent={24} maxInspectorPercent={85} dividerLabel="Resize gradebook details"
        inspectorClassName="rounded-lg bg-surface"
        inspector={selectedStudent ? <div data-testid="gradebook-compact-student-panel" className="h-full">
          <GradebookStudentPanel student={selectedStudent} columns={visibleGradebookAssessments(displayedColumns, preferences.hideUnreleasedAssessments)}
            compactZeroWeightAssessments={compactZeroWeightAssessments} displayMode={preferences.scoreDisplayMode} />
        </div> : undefined}
        primary={<GradebookTable allowNamesOnly={Boolean(selectedStudent) && viewportWidth >= DESKTOP_BREAKPOINT} compactZeroWeightAssessments={compactZeroWeightAssessments} showGridlines={preferences.showGridlines} students={displayedStudents} columns={visibleGradebookAssessments(displayedColumns, preferences.hideUnreleasedAssessments)} displayMode={preferences.scoreDisplayMode}
        ultraCompact={preferences.ultraCompact} lastNameFirst={preferences.lastNameFirst}
        showStudentIds={preferences.showStudentIds} showWeights={preferences.showWeights}
        keepKeyColumnsVisible={preferences.keepKeyColumnsVisible}
        columnWidths={{ first_name: 96, last_name: 96, id: 80, final: 88 }} onColumnWidthChange={noop}
        weightDrafts={weightDrafts} savingKeys={new Set()} isReadOnly={false}
        onWeightDraftChange={(column, value) => setWeightDrafts((drafts) => ({ ...drafts, [`${column.assessment_type}:${column.assessment_id}`]: value }))}
        onWeightCommit={noop} onAssessmentOpen={noop} maximumEditsEnabled={maximumEditsEnabled} onMaxMarkOpen={setMaximumTarget} onScoreOpen={noop} onFinalScoreOpen={noop}
        selectedIds={selection.selectedIds} allSelected={selection.allSelected} someSelected={selection.someSelected}
        toggleSelect={selection.toggleSelect} toggleSelectAll={selection.toggleSelectAll}
        selectedStudentId={selectedStudentId} onStudentSelect={(student) => setSelectedStudentId(student.student_id)} onStudentDeselect={() => setSelectedStudentId(null)}
        sortColumn="first_name" sortDirection="asc" onSort={noop} />} />
    </div>
    <StudentGradesView showRoleLabel grades={buildStudentGradesResponse({
      categories: [{ id: 'term', percentage: 100 }],
      compactZeroWeightAssessments,
      items: displayedColumns.flatMap(column => {
        const cell = displayedStudents[0].assessment_scores?.find(cell => getAssessmentColumnKey(cell) === getAssessmentColumnKey(column))
        if (column.is_draft || column.status === 'draft' || !cell?.is_graded || !cell.returned_at) return []
        return [{ id: column.assessment_id, kind: column.assessment_type === 'assignment' ? 'Classwork' as const : 'Test' as const,
          title: column.title, earned: cell.earned ?? 0, possible: column.possible, percent: cell.percent ?? 0,
          included: column.weight > 0, href: null, categoryId: 'term', weight: column.weight, returnedAt: cell.returned_at }]
      }),
    })} />
    <div data-testid="gradebook-compact-returned-marks">
      <StudentReturnedMarksList compactZeroWeightAssessments={compactZeroWeightAssessments} items={[
        { id: 'practice', title: 'Practice journal', earned: 0, possible: 10, percent: 0, categoryName: 'Term Work', included: false, isZeroWeight: true },
        { id: 'participation', title: 'Participation', earned: 8, possible: 10, percent: 80, categoryName: 'Term Work', included: true, isZeroWeight: false },
      ]} />
    </div>
    <GradebookScoreDialog isOpen={Boolean(maximumTarget)} student={null} maximumChangesDisabled={!maximumEditsEnabled}
      target={maximumTarget ? { kind: 'maximum', title: maximumTarget.title, value: maximumTarget.possible,
        isOverride: maximumTarget.is_maximum_override, undoValue: maximumTarget.source_possible } : null}
      isSaving={false} onClose={() => setMaximumTarget(null)} onSave={saveMaximum}
      onUndo={() => {
        if (!maximumTarget) return false
        setMaximums((values) => { const next = { ...values }; delete next[getAssessmentColumnKey(maximumTarget)]; return next })
        setMaximumTarget({ ...maximumTarget, possible: maximumTarget.source_possible ?? maximumTarget.possible, is_maximum_override: false, maximum_scale: 1 })
        return true
      }} />
  </div>
}
