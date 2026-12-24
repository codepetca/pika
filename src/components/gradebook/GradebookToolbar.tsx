'use client'

import { ChevronDown, Dumbbell, MoreVertical, Plus, RotateCcw, Settings } from 'lucide-react'
import { Button, FormField, IconButton, Select, Tooltip } from '@/ui'
import { TeacherWorkSurfaceContextBar } from '@/components/teacher-work-surface/TeacherWorkSurfaceContextBar'
import { TeacherWorkSurfaceActionCluster, TeacherWorkSurfaceIconMenuButton, TeacherWorkSurfaceMenuButton } from '@/components/teacher-work-surface/TeacherWorkSurfaceActionCluster'
import { TeacherGradebookVisibilityControl } from '@/components/gradebook/TeacherGradebookVisibilityControl'
import type { ScoreDisplayMode } from '@/lib/gradebook-display'

import type { GradebookDisplayPreferences } from '@/lib/gradebook-editor'
export type { GradebookDisplayPreferences } from '@/lib/gradebook-editor'

export function GradebookScoreDisplayToggle({
  value,
  onChange,
}: {
  value: ScoreDisplayMode
  onChange: (value: ScoreDisplayMode) => void
}) {
  const showPercent = value === 'percent'

  return (
    <div role="group" aria-label="Score display">
      <Tooltip content="Show %">
        <span className="inline-flex shrink-0">
          <Button
            type="button"
            variant={showPercent ? 'subtle' : 'ghost'}
            size="sm"
            className="min-w-control px-3 font-semibold tabular-nums"
            aria-label="Show %"
            aria-pressed={showPercent}
            onClick={() => onChange(showPercent ? 'raw' : 'percent')}
          >
            %
          </Button>
        </span>
      </Tooltip>
    </div>
  )
}

export function GradebookToolbar({ preferences, onChange, selectedCount, isReadOnly, classAverage = '—', classMedian = '—', mobileStudentOptions = [], mobileStudentId = '', onMobileStudentChange = () => {}, hasManualChanges = false, undoingManualChanges = false, onUndoManualChanges, onEditCategories, onAddItem, itemsAvailable = true, onCopyEmails, onCopySecondaryEmails, onExport, onExportReports, exportingReports = false, studentGradesVisible, onStudentGradesVisibilityChange, savingStudentGradesVisibility = false, compactZeroWeightAssessments = true, onCompactZeroWeightAssessmentsChange }: {
  preferences: GradebookDisplayPreferences
  onChange: (changes: Partial<GradebookDisplayPreferences>) => void
  selectedCount: number
  isReadOnly: boolean
  classAverage?: string
  classMedian?: string
  mobileStudentOptions?: Array<{ value: string; label: string }>
  mobileStudentId?: string
  onMobileStudentChange?: (studentId: string) => void
  hasManualChanges?: boolean
  undoingManualChanges?: boolean
  onUndoManualChanges?: () => void
  onAddItem?: () => void
  itemsAvailable?: boolean
  onEditCategories: () => void
  onCopyEmails: () => void
  onCopySecondaryEmails?: () => void
  onExport: () => void
  onExportReports?: () => void
  exportingReports?: boolean
  studentGradesVisible: boolean
  onStudentGradesVisibilityChange: (visible: boolean) => void
  compactZeroWeightAssessments?: boolean
  onCompactZeroWeightAssessmentsChange?: (hide: boolean) => void
  savingStudentGradesVisibility?: boolean
}) {
  return <TeacherWorkSurfaceContextBar
    ariaLabel="Gradebook controls"
    primaryClassName="max-w-44 sm:max-w-none"
    trailingClassName="[&>div]:shrink"
    className="grid-cols-[minmax(var(--size-control-min),1fr)_auto] lg:grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)]"
    contextClassName="col-span-2 lg:col-span-1"
    context={<>
      <span className="hidden whitespace-nowrap lg:inline" aria-label={`Class Average ${classAverage} · Median ${classMedian}`}>
        Class Average <strong className="font-semibold tabular-nums text-text-default">{classAverage}</strong>
        <span aria-hidden="true"> · </span>
        Median <strong className="font-semibold tabular-nums text-text-default">{classMedian}</strong>
      </span>
      <FormField label="Student" htmlFor="gradebook-mobile-student" hideLabel collapseHiddenLabel className="w-48 max-w-full lg:hidden">
        <Select
          value={mobileStudentId}
          options={mobileStudentOptions}
          placeholder="Select student"
          className="min-h-8 py-1 text-sm"
          onChange={(event) => onMobileStudentChange(event.target.value)}
        />
      </FormField>
    </>}
    primary={<TeacherWorkSurfaceActionCluster className="max-w-full justify-start">
      <div className="hidden lg:block"><TeacherWorkSurfaceMenuButton
        buttonProps={{ 'aria-label': selectedCount ? `${selectedCount} selected` : 'Student actions' }}
        label={<span className="inline-flex items-center gap-2 whitespace-nowrap">
          <span>{selectedCount ? `${selectedCount} selected` : 'Student actions'}</span>
          <ChevronDown className="h-4 w-4" aria-hidden="true" />
        </span>}
        items={[
          { id: 'copy-emails', label: 'Copy emails', onSelect: onCopyEmails },
          { id: 'copy-secondary-emails', label: 'Copy guardian email', disabled: !onCopySecondaryEmails, onSelect: () => onCopySecondaryEmails?.() },
        ]}
        disabled={!selectedCount} variant={selectedCount ? 'primary' : 'secondary'}
        menuAriaLabel="Student actions" menuAlign="start"
      /></div>
      <div className="flex min-w-0 items-center gap-2 overflow-x-auto sm:overflow-visible" data-testid="gradebook-display-controls">
        <GradebookScoreDisplayToggle value={preferences.scoreDisplayMode} onChange={(scoreDisplayMode) => onChange({ scoreDisplayMode })} />
        <span className="hidden lg:inline-flex"><IconButton icon={Dumbbell} label="Show weights" variant={preferences.showWeights ? 'subtle' : 'ghost'} aria-pressed={preferences.showWeights} onClick={() => onChange({ showWeights: !preferences.showWeights })} /></span>
      </div>
    </TeacherWorkSurfaceActionCluster>}
    actions={<>
      <TeacherGradebookVisibilityControl
        gradesVisible={studentGradesVisible}
        onChange={onStudentGradesVisibilityChange}
        disabled={isReadOnly}
        saving={savingStudentGradesVisibility}
      />
      <TeacherWorkSurfaceIconMenuButton ariaLabel="Gradebook more actions" tooltip="More actions" icon={<MoreVertical className="h-4 w-4" aria-hidden="true" />} menuPlacement="down" menuAlign="end" items={[
      { id: 'edit-categories', label: 'Edit categories', icon: <Settings className="h-4 w-4" aria-hidden="true" />, disabled: isReadOnly, onSelect: onEditCategories },
      { id: 'add-item', label: 'Add extra assessment', icon: <Plus className="h-4 w-4" aria-hidden="true" />, disabled: isReadOnly || !itemsAvailable || !onAddItem, onSelect: () => onAddItem?.() },
      { id: 'name-order', dividerBefore: true, label: preferences.lastNameFirst ? 'Show first name in column 1' : 'Show last name in column 1', onSelect: () => onChange({ lastNameFirst: !preferences.lastNameFirst }) },
      { id: 'ultra-compact', label: 'Ultra-compact gradebook', checked: preferences.ultraCompact, onSelect: () => onChange({ ultraCompact: !preferences.ultraCompact }) },
      { id: 'show-gridlines', label: 'Show gridlines', checked: preferences.showGridlines ?? false, onSelect: () => onChange({ showGridlines: !preferences.showGridlines }) },
      { id: 'student-ids', label: 'Show student IDs', checked: preferences.showStudentIds, onSelect: () => onChange({ showStudentIds: !preferences.showStudentIds }) },
      { id: 'sticky-columns', label: 'Keep key columns visible', checked: preferences.keepKeyColumnsVisible, onSelect: () => onChange({ keepKeyColumnsVisible: !preferences.keepKeyColumnsVisible }) },
      { id: 'hide-unreleased', label: 'Hide unreleased assessments', checked: preferences.hideUnreleasedAssessments, onSelect: () => onChange({ hideUnreleasedAssessments: !preferences.hideUnreleasedAssessments }) },
      { id: 'compact-zero-weight-assessments', label: 'Compact 0-weight assessments', checked: compactZeroWeightAssessments, disabled: isReadOnly || savingStudentGradesVisibility || !onCompactZeroWeightAssessmentsChange, onSelect: () => onCompactZeroWeightAssessmentsChange?.(!compactZeroWeightAssessments) },
      ...(hasManualChanges ? [{ id: 'undo-overrides', label: 'Undo all overrides', icon: <RotateCcw className="h-4 w-4" aria-hidden="true" />, disabled: isReadOnly || undoingManualChanges || !onUndoManualChanges, dividerBefore: true, onSelect: () => onUndoManualChanges?.() }] : []),
      { id: 'export', label: 'Export gradebook', dividerBefore: true, onSelect: onExport },
      { id: 'export-reports', label: exportingReports ? 'Preparing student PDFs…' : selectedCount ? `Export ${selectedCount} selected student PDFs` : 'Export all student PDFs', disabled: exportingReports || !onExportReports, onSelect: () => onExportReports?.() },
     ]} />
    </>}
  />
}
