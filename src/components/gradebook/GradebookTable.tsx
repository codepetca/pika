'use client'

import { useCallback, useRef, useState, type Ref } from 'react'
import { useElementRect } from '@/hooks/use-element-rect'
import { useComposedRef } from '@/hooks/use-composed-ref'
import { AssessmentCodeChip } from './AssessmentTitle'
import { assessmentTitle } from '@/lib/assignment-labels'
import type { GradebookAssessmentColumn, GradebookStudentSummary } from '@/types'
import {
  Button, DataTable, DataTableCell, DataTableHead,
  DataTableHeaderCell, DataTableRow, EmptyStateRow, FormField, Input,
  KeyboardNavigableTable, SortableHeaderCell, TableSelectionCell,
  TableSelectionHeaderCell, Tooltip, cn,
} from '@/ui'
import {
  isUnreturnedGradebookMark, UNRETURNED_GRADEBOOK_MARK_LABEL, average, formatAboveMaximumDescription, getAssessmentMaximumPercent, formatAssessmentScore, formatColumnStat, formatCompactPercent,
  formatPercent, formatPoints, formatWholePercent, getAssessmentCell, getAssessmentCellPercent, getAssessmentColumnKey,
  getColumnStats, getGradebookStudentRowId, getGradePercentTextClass, isGradeAboveMaximum, isAssessmentAboveMaximum,
  getStudentDisplayId, getStudentIdentityValue, getStudentName, GRADEBOOK_NUMBER_INPUT_CLASS,
  type GradebookIdentityColumn, type ScoreDisplayMode,
} from '@/lib/gradebook-display'
import markStyles from './GradebookMark.module.css'
import { gradebookCourseWeightPreviews, isValidGradebookWeight } from '@/lib/gradebook-editor'

export interface GradebookTableProps {
  students: GradebookStudentSummary[]
  columns: GradebookAssessmentColumn[]
  displayMode: ScoreDisplayMode
  lastNameFirst: boolean
  /** Collapse to a name roster when the open inspector leaves less than 420px. */
  allowNamesOnly?: boolean
  showGridlines?: boolean
  showStudentIds: boolean
  compactZeroWeightAssessments?: boolean
  ultraCompact?: boolean
  showWeights: boolean
  keepKeyColumnsVisible: boolean
  columnWidths: Record<GradebookIdentityColumn | 'final', number>
  onColumnWidthChange: (column: GradebookIdentityColumn | 'final', width: number) => void
  weightDrafts: Record<string, string>
  savingKeys: Set<string>
  isReadOnly: boolean
  scoreEditingDisabled?: boolean
  itemScoreEditingDisabled?: boolean
  onWeightDraftChange: (column: GradebookAssessmentColumn, value: string) => void
  onWeightCommit: (column: GradebookAssessmentColumn) => void
  onMaxMarkOpen?: (column: GradebookAssessmentColumn) => void
  maximumEditsEnabled?: boolean
  savingMaxMarkKeys?: Set<string>
  onAssessmentOpen: (column: GradebookAssessmentColumn) => void
  onScoreOpen?: (student: GradebookStudentSummary, column: GradebookAssessmentColumn) => void
  onFinalScoreOpen?: (student: GradebookStudentSummary) => void
  savingScoreKeys?: Set<string>
  selectedIds: Set<string>
  allSelected: boolean
  someSelected: boolean
  toggleSelect: (id: string) => void
  toggleSelectAll: () => void
  selectedStudentId: string | null
  onStudentSelect: (student: GradebookStudentSummary) => void
  onStudentDeselect: () => void
  sortColumn: GradebookIdentityColumn
  sortDirection: 'asc' | 'desc'
  onSort: (column: GradebookIdentityColumn) => void
  scrollContainerRef?: Ref<HTMLDivElement>
  onScroll?: () => void
}

const SELECTION_WIDTH = 40
const ASSESSMENT_WIDTH = 88
const ABOVE_MAXIMUM_CLASS = 'relative rounded border border-warning bg-warning-bg font-semibold text-warning hover:bg-warning-bg disabled:opacity-100'

/** Gradebook-only matrix; persistence and calculations remain outside this renderer. */
export function GradebookTable({
  students, columns, displayMode, lastNameFirst, showStudentIds, showGridlines = false,
  showWeights, compactZeroWeightAssessments = true, ultraCompact = false, keepKeyColumnsVisible: frozen, columnWidths, onColumnWidthChange,
  weightDrafts, savingKeys, isReadOnly, scoreEditingDisabled = isReadOnly, itemScoreEditingDisabled = isReadOnly, onWeightDraftChange, onWeightCommit,
  onMaxMarkOpen, maximumEditsEnabled = true, savingMaxMarkKeys = new Set(), onAssessmentOpen, onScoreOpen, onFinalScoreOpen, savingScoreKeys = new Set(), selectedIds, allSelected, someSelected, toggleSelect,
  toggleSelectAll, selectedStudentId, onStudentSelect, onStudentDeselect,
  sortColumn, sortDirection, onSort, scrollContainerRef, onScroll, allowNamesOnly = false,
}: GradebookTableProps) {
  const [container, setContainer] = useState<HTMLDivElement | null>(null)
  const localRef = useRef<HTMLDivElement>(null)
  const composedRef = useComposedRef(localRef, scrollContainerRef)
  const setScrollContainer = useCallback((element: HTMLDivElement | null) => {
    composedRef(element)
    setContainer(element)
  }, [composedRef])
  const { width } = useElementRect({ element: container, enabled: allowNamesOnly && container !== null })
  const namesOnly = allowNamesOnly && width > 0 && width < 420
  const orderedNames: Array<{ key: GradebookIdentityColumn; label: string }> = lastNameFirst
    ? [{ key: 'last_name', label: 'Last' }, { key: 'first_name', label: 'First' }]
    : [{ key: 'first_name', label: 'First' }, { key: 'last_name', label: 'Last' }]
  const names = ultraCompact ? orderedNames.slice(0, 1) : orderedNames
  const isCompactZero = (column: GradebookAssessmentColumn) => compactZeroWeightAssessments && column.weight === 0
  const assessmentWidth = (column: GradebookAssessmentColumn) => ultraCompact || isCompactZero(column) ? (displayMode === 'raw' ? 64 : 56) : ASSESSMENT_WIDTH
  const widths = { ...columnWidths, ...(ultraCompact ? { id: Math.min(columnWidths.id, 80) } : {}) }
  // A flexible spacer keeps Final at the far edge without stretching assessment columns.
  const filler = true
  const minWidth = SELECTION_WIDTH + names.reduce((total, column) => total + widths[column.key], 0)
    + (showStudentIds ? widths.id : 0) + columnWidths.final
    + (columns.length ? columns.reduce((total, column) => total + assessmentWidth(column), 0) : ASSESSMENT_WIDTH)
  const colSpan = 1 + names.length + (showStudentIds ? 1 : 0) + columns.length + (filler ? 1 : 0) + 1
  const finalValues = students.map((student) => student.final_percent).filter((value): value is number => value != null)
  const finalAverage = average(finalValues)
  const courseWeights = gradebookCourseWeightPreviews(columns, weightDrafts)
  const rowLabelClass = cn('whitespace-normal bg-surface-2 !px-2 text-xs font-medium leading-tight text-text-muted', frozen && 'sticky left-10')

  return (
    <KeyboardNavigableTable
      ref={setScrollContainer}
      ariaLabel="Gradebook students"
      rowKeys={students.map((student) => student.student_id)}
      selectedKey={selectedStudentId}
      onSelectKey={(id) => { const student = students.find((s) => s.student_id === id); if (student) onStudentSelect(student) }}
      onDeselect={onStudentDeselect}
      getRowId={getGradebookStudentRowId}
      className="relative isolate h-full min-h-0 min-w-0 overflow-auto overscroll-y-contain rounded-lg bg-surface"
      data-testid="gradebook-student-scroll-pane"
      onScroll={onScroll}
    >
      {namesOnly ? (
        <DataTable density="tight" className="table-fixed">
          <DataTableHead sticky dividers={false}>
            <DataTableRow>
              {orderedNames.map((column) => <SortableHeaderCell key={column.key} label={column.label}
                isActive={sortColumn === column.key} direction={sortDirection} onClick={() => onSort(column.key)} className="bg-surface-3" />)}
            </DataTableRow>
          </DataTableHead>
          <tbody>
            {students.map((student) => <DataTableRow key={student.student_id} id={getGradebookStudentRowId(student.student_id)}
              tabIndex={-1} aria-selected={selectedStudentId === student.student_id}
              className={cn('h-11 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-primary', selectedStudentId === student.student_id ? 'bg-surface-3' : 'hover:bg-surface-hover')}
              onClick={() => onStudentSelect(student)}>
              {orderedNames.map((column) => <DataTableCell key={column.key} title={getStudentIdentityValue(student, column.key)}><span className="block truncate">{getStudentIdentityValue(student, column.key)}</span></DataTableCell>)}
            </DataTableRow>)}
            {!students.length ? <EmptyStateRow colSpan={2} message="No students enrolled yet" /> : null}
          </tbody>
        </DataTable>
      ) : (
      <div style={{ minWidth }}>
        <DataTable density="tight" className="table-fixed border-separate border-spacing-0">
          <colgroup>
            <col style={{ width: SELECTION_WIDTH }} />
            {names.map(({ key }) => <col key={key} style={{ width: widths[key] }} />)}
            {showStudentIds ? <col style={{ width: widths.id }} /> : null}
            {columns.map((column) => <col key={getAssessmentColumnKey(column)} style={{ width: assessmentWidth(column) }} />)}
            {filler ? <col /> : null}
            <col style={{ width: columnWidths.final }} />
          </colgroup>
          <DataTableHead sticky dividers={false}>
            <DataTableRow>
              <TableSelectionHeaderCell className={cn('bg-surface-3', frozen && 'sticky left-0 z-sticky-table')} checked={allSelected} indeterminate={someSelected} onChange={toggleSelectAll} ariaLabel="Select all students" />
              {names.map((column, index) => (
                <SortableHeaderCell
                  key={column.key} label={column.label} isActive={sortColumn === column.key}
                  direction={sortDirection} onClick={() => onSort(column.key)}
                  className={cn('bg-surface-3', frozen && index === 0 && 'sticky left-10 z-sticky-table')}
                  resize={{ value: columnWidths[column.key], min: 72, max: 220, onChange: (width) => onColumnWidthChange(column.key, width) }}
                />
              ))}
              {showStudentIds ? <SortableHeaderCell label="ID" isActive={sortColumn === 'id'} direction={sortDirection} onClick={() => onSort('id')} className="bg-surface-3" /> : null}
              {columns.map((column) => {
                const compactZero = isCompactZero(column)
                const title = assessmentTitle(column.title, column.code)
                return (
                  <DataTableHeaderCell key={getAssessmentColumnKey(column)} align="center" data-compact-zero-weight={compactZero || undefined} className="overflow-hidden bg-surface-3 !px-1">
                    <Tooltip content={compactZero ? `${title} · 0 weight` : title} side="bottom">
                      <Button
                        type="button" variant="ghost" size="xs" disabled={isReadOnly}
                        onClick={() => onAssessmentOpen(column)} aria-label={`Edit ${column.code}: ${title}`}
                        className={cn('w-full min-w-0 flex-col gap-0.5 overflow-hidden px-0 py-0.5 font-normal', compactZero ? 'text-text-muted' : 'text-text-default')}
                      >
                        <AssessmentCodeChip code={column.code} />
                        {!ultraCompact && !compactZero && (
                          <span className="block max-w-full truncate leading-tight">{title}</span>
                        )}
                      </Button>
                    </Tooltip>
                  </DataTableHeaderCell>
                )
              })}
              {filler ? <DataTableHeaderCell align="center" className="bg-surface-3">{columns.length ? <span className="sr-only">Unused assessment space</span> : 'Assessments'}</DataTableHeaderCell> : null}
              <DataTableHeaderCell align="right" className={cn('bg-surface-3', frozen && 'sticky right-0 z-sticky-table')}>Final</DataTableHeaderCell>
            </DataTableRow>
          </DataTableHead>
          {(showWeights || displayMode === 'raw') && columns.length > 0 ? (
            <tbody aria-label="Assessment details">
              {showWeights ? <DataTableRow aria-label="Category">
                <DataTableCell className={cn('bg-surface-2', frozen && 'sticky left-0')}>{null}</DataTableCell>
                <DataTableHeaderCell scope="row" align="right" className={rowLabelClass}>Category</DataTableHeaderCell>
                {!ultraCompact ? <DataTableCell className="bg-surface-2">{null}</DataTableCell> : null}
                {showStudentIds ? <DataTableCell className="bg-surface-2">{null}</DataTableCell> : null}
                {columns.map((column) => <DataTableCell key={getAssessmentColumnKey(column)} align="center" className="overflow-hidden bg-surface-2 !px-1 !py-0 text-xs text-text-muted">
                  <Button type="button" variant="ghost" size="xs" disabled={isReadOnly} onClick={() => onAssessmentOpen(column)} aria-label={`Edit category for ${column.code}: ${column.title}`} className="h-6 min-h-0 w-full min-w-0 border-0 px-1 py-0 align-middle font-normal text-text-muted focus-visible:ring-inset focus-visible:ring-offset-0">
                    <span className="min-w-0 truncate" title={column.category_name || 'None'}>{ultraCompact || isCompactZero(column) ? (column.category_name || 'None').slice(0, 4) : column.category_name || 'None'}</span>
                  </Button>
                </DataTableCell>)}
                {filler ? <DataTableCell className="bg-surface-2">{null}</DataTableCell> : null}
                <DataTableCell className={cn('bg-surface-2', frozen && 'sticky right-0')}>{null}</DataTableCell>
              </DataTableRow> : null}
              {displayMode === 'raw' ? <DataTableRow aria-label="Max mark">
                <DataTableCell className={cn('bg-surface-2', frozen && 'sticky left-0')}>{null}</DataTableCell>
                <DataTableHeaderCell scope="row" align="right" aria-label="Max mark" title="Max mark" className={cn(rowLabelClass, 'whitespace-nowrap font-semibold !text-text-default')}>Max</DataTableHeaderCell>
                {!ultraCompact ? <DataTableCell className="bg-surface-2">{null}</DataTableCell> : null}
                {showStudentIds ? <DataTableCell className="bg-surface-2">{null}</DataTableCell> : null}
                {columns.map((column) => <DataTableCell key={getAssessmentColumnKey(column)} align="center" className="bg-surface-2 !px-1 !py-0 text-xs tabular-nums">
                  <Button type="button" variant="ghost" size="xs"
                    disabled={isReadOnly || !onMaxMarkOpen || (!maximumEditsEnabled && !column.is_maximum_override) || savingMaxMarkKeys.has(getAssessmentColumnKey(column))}
                    aria-label={`Maximum mark for ${column.title}${column.is_maximum_override ? ', overridden' : ''}`}
                    className="h-6 min-h-0 w-full min-w-0 gap-0.5 border-0 px-0 py-0 align-middle text-xs tabular-nums focus-visible:ring-inset focus-visible:ring-offset-0"
                    onClick={() => onMaxMarkOpen?.(column)}>
                    <span className="min-w-0 truncate" title={formatPoints(column.possible)}>{formatPoints(column.possible)}</span>
                  </Button>
                </DataTableCell>)}
                {filler ? <DataTableCell className="bg-surface-2">{null}</DataTableCell> : null}
                <DataTableCell className={cn('bg-surface-2', frozen && 'sticky right-0')}>{null}</DataTableCell>
              </DataTableRow> : null}
              {showWeights ? <>
                <DataTableRow aria-label="Weight">
                  <DataTableCell className={cn('bg-surface-2', frozen && 'sticky left-0')}>{null}</DataTableCell>
                  <DataTableHeaderCell scope="row" align="right" className={rowLabelClass}>Weight</DataTableHeaderCell>
                  {!ultraCompact ? <DataTableCell className="bg-surface-2">{null}</DataTableCell> : null}
                  {showStudentIds ? <DataTableCell className="bg-surface-2">{null}</DataTableCell> : null}
                  {columns.map((column) => {
                    const key = getAssessmentColumnKey(column)
                    const value = weightDrafts[key] ?? String(column.weight)
                    const valid = value.trim() !== '' && isValidGradebookWeight(Number(value))
                    return <DataTableCell key={key} align="center" className="bg-surface-2 !px-1">
                      <FormField label={`Category weight for ${column.title}`} hideLabel collapseHiddenLabel>
                        <Input type="number" min={0} max={999} step={1} value={value} aria-invalid={!valid} disabled={isReadOnly || savingKeys.has(key)}
                          className={cn('px-1 text-center text-sm tabular-nums', (ultraCompact || isCompactZero(column)) && 'mx-auto w-11 min-w-0', GRADEBOOK_NUMBER_INPUT_CLASS)} title="Enter a whole number from 0 to 999"
                          onChange={(event) => onWeightDraftChange(column, event.target.value)}
                          onBlur={() => onWeightCommit(column)}
                          onKeyDown={(event) => { if (event.key === 'Enter') event.currentTarget.blur() }} />
                      </FormField>
                    </DataTableCell>
                  })}
                  {filler ? <DataTableCell className="bg-surface-2">{null}</DataTableCell> : null}
                  <DataTableCell className={cn('bg-surface-2', frozen && 'sticky right-0')}>{null}</DataTableCell>
                </DataTableRow>
                <DataTableRow aria-label="Course %">
                  <DataTableCell className={cn('bg-surface-2', frozen && 'sticky left-0')}>{null}</DataTableCell>
                  <DataTableHeaderCell scope="row" align="right" className={rowLabelClass}>Course %</DataTableHeaderCell>
                  {!ultraCompact ? <DataTableCell className="bg-surface-2">{null}</DataTableCell> : null}
                  {showStudentIds ? <DataTableCell className="bg-surface-2">{null}</DataTableCell> : null}
                  {columns.map((column) => <DataTableCell key={getAssessmentColumnKey(column)} align="center" className="bg-surface-2 !px-1 text-xs font-medium tabular-nums">
                    <output aria-label={`Course weight for ${column.title}`}>{courseWeights[getAssessmentColumnKey(column)] == null ? '—' : (ultraCompact ? formatWholePercent(courseWeights[getAssessmentColumnKey(column)]) : `${courseWeights[getAssessmentColumnKey(column)]}%`)}</output>
                  </DataTableCell>)}
                  {filler ? <DataTableCell className="bg-surface-2">{null}</DataTableCell> : null}
                  <DataTableCell className={cn('bg-surface-2', frozen && 'sticky right-0')}>{null}</DataTableCell>
                </DataTableRow>
              </> : null}
            </tbody>
          ) : null}
          <tbody className={showGridlines ? '[&>tr:not(:last-child)>td]:border-b [&>tr>td]:border-border' : undefined}>
            {students.map((student) => {
              const active = selectedStudentId === student.student_id
              const selected = selectedIds.has(student.student_id)
              const surface = active || selected ? 'bg-surface-3' : 'bg-surface group-hover:bg-surface-hover'
              return <DataTableRow key={student.student_id} id={getGradebookStudentRowId(student.student_id)} tabIndex={-1} aria-selected={active}
                className={cn('group cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-primary', active || selected ? 'bg-surface-3' : 'hover:bg-surface-hover')}
                onClick={(event) => { if (!(event.target as HTMLElement).closest('button,input,a,label,select,textarea')) onStudentSelect(student) }}>
                <TableSelectionCell className={cn(frozen && 'sticky left-0', surface)} checked={selected} onChange={() => toggleSelect(student.student_id)} ariaLabel={`Select ${getStudentName(student)}`} />
                {names.map((column, index) => <DataTableCell key={column.key} title={getStudentIdentityValue(student, column.key)} className={cn(frozen && index === 0 && 'sticky left-10', frozen && index === 0 && surface)}><span className="block truncate">{getStudentIdentityValue(student, column.key)}</span></DataTableCell>)}
                {showStudentIds ? <DataTableCell><span className="block truncate">{getStudentDisplayId(student)}</span></DataTableCell> : null}
                {columns.map((column) => {
                  const cell = getAssessmentCell(student, column)
                  const scoreKey = `${student.student_id}:${getAssessmentColumnKey(column)}`
                  const canEdit = !(column.assessment_type === 'item' ? itemScoreEditingDisabled : scoreEditingDisabled) && Boolean(onScoreOpen)
                  const fullScore = formatAssessmentScore(cell, displayMode)
                  const score = displayMode === 'raw'
                    ? (cell?.is_graded && cell.earned != null ? formatPoints(cell.earned) : '—')
                    : ultraCompact ? formatWholePercent(getAssessmentCellPercent(cell)) : fullScore
                  const unreturned = isUnreturnedGradebookMark(cell)
                  const overMaximum = isAssessmentAboveMaximum(cell)
                  const warning = formatAboveMaximumDescription(getAssessmentMaximumPercent(cell))
                  const scoreTone = overMaximum ? 'text-warning font-semibold' : isCompactZero(column) ? 'text-text-muted' : getGradePercentTextClass(getAssessmentCellPercent(cell))
                  const scoreDisabled = !canEdit || savingScoreKeys.has(scoreKey)
                  const scoreButton = (
                    <Button
                      type="button"
                      variant="ghost"
                      size="xs"
                      disabled={scoreDisabled}
                      aria-label={`Edit ${getStudentName(student)} mark for ${column.title}: ${fullScore}${cell?.is_manual_override ? ', overridden' : ''}${overMaximum ? `, ${warning.toLowerCase()}` : ''}${unreturned ? ', graded, not returned to student' : ''}`}
                      title={unreturned ? undefined : overMaximum ? `${warning}: ${formatAssessmentScore(cell, 'raw')}` : fullScore}
                      data-above-maximum={overMaximum || undefined}
                      className={cn('w-full min-w-0 gap-1 px-1 tabular-nums', (ultraCompact || isCompactZero(column)) && 'gap-0.5 px-0 text-xs', overMaximum && ABOVE_MAXIMUM_CLASS, unreturned && 'disabled:pointer-events-none')}
                      onClick={() => onScoreOpen?.(student, column)}
                    >
                      <span data-unreturned-mark={unreturned || undefined} className={cn('min-w-0', unreturned && 'rounded-sm px-1 py-0.5', unreturned && markStyles.unreturned)}>
                        <span className={cn('block truncate', scoreTone)}>{score}</span>
                      </span>
                    </Button>
                  )
                  return <DataTableCell key={getAssessmentColumnKey(column)} align="center" className={cn('!px-1 whitespace-nowrap tabular-nums', scoreTone)}>
                    {unreturned ? (
                      <Tooltip content={overMaximum ? `${UNRETURNED_GRADEBOOK_MARK_LABEL} · ${warning}` : UNRETURNED_GRADEBOOK_MARK_LABEL}>
                      <span className="inline-flex w-full rounded focus:outline-none focus-visible:ring-foundation focus-visible:ring-focus focus-visible:ring-offset-foundation focus-visible:ring-offset-surface"
                        tabIndex={scoreDisabled ? 0 : undefined}
                        role={scoreDisabled ? 'img' : undefined}
                        aria-label={scoreDisabled ? `${fullScore}, ${UNRETURNED_GRADEBOOK_MARK_LABEL}${overMaximum ? `, ${warning}` : ""}` : undefined}>
                        {scoreButton}
                      </span>
                      </Tooltip>
                    ) : scoreButton}
                  </DataTableCell>
                })}
                {filler ? <DataTableCell aria-label={columns.length ? undefined : 'No assessments'}>{null}</DataTableCell> : null}
                <DataTableCell align="right" className={cn('whitespace-nowrap font-semibold tabular-nums', frozen && 'sticky right-0', surface)}>
                  <Button
                    type="button"
                    variant="ghost"
                    size="xs"
                    disabled={scoreEditingDisabled || !onFinalScoreOpen || savingScoreKeys.has(`${student.student_id}:final`)}
                    aria-label={`Edit ${getStudentName(student)} final mark: ${formatPercent(student.final_percent)}${student.is_final_override ? ', overridden' : ''}${isGradeAboveMaximum(student.final_percent) ? ', above 100%' : ''}`}
                    title={isGradeAboveMaximum(student.final_percent) ? formatAboveMaximumDescription(student.final_percent) : undefined}
                    data-above-maximum={isGradeAboveMaximum(student.final_percent) || undefined}
                    className={cn('w-full min-w-0 justify-end gap-1 px-1 font-semibold tabular-nums', isGradeAboveMaximum(student.final_percent) && ABOVE_MAXIMUM_CLASS)}
                    onClick={() => onFinalScoreOpen?.(student)}
                  >
                    <span className={isGradeAboveMaximum(student.final_percent) ? 'text-warning' : getGradePercentTextClass(student.final_percent)}>{formatPercent(student.final_percent)}</span>
                  </Button>
                </DataTableCell>
              </DataTableRow>
            })}
            {!students.length ? <EmptyStateRow colSpan={colSpan} message="No students enrolled yet" /> : null}
          </tbody>
          {students.length > 0 && columns.length > 0 ? (
            <tfoot className="sticky bottom-0 z-sticky-table bg-surface-2" data-testid="gradebook-summary-footer">
              <DataTableRow aria-label="Class average">
                <DataTableCell className={cn('bg-surface-2 !px-1 text-center text-xs font-semibold uppercase text-text-muted', frozen && 'sticky left-0 z-sticky-table')}>Avg</DataTableCell>
                {names.map((column, index) => <DataTableCell key={column.key} className={cn('bg-surface-2', frozen && index === 0 && 'sticky left-10 z-sticky-table')}>{null}</DataTableCell>)}
                {showStudentIds ? <DataTableCell className="bg-surface-2">{null}</DataTableCell> : null}
                {columns.map((column) => {
                  const stats = getColumnStats(students, column)
                  const overMaximum = isGradeAboveMaximum(stats.averagePercent) || (stats.averageEarned != null && column.possible > 0 && isGradeAboveMaximum(stats.averageEarned / column.possible * 100))
                  return <DataTableCell key={getAssessmentColumnKey(column)} align="center" className={cn('!px-1 whitespace-nowrap bg-surface-2 text-xs tabular-nums', isCompactZero(column) && !overMaximum ? 'text-text-muted' : getGradePercentTextClass(stats.averagePercent))}>
                    <span data-above-maximum={overMaximum || undefined} title={overMaximum ? formatAboveMaximumDescription(stats.averagePercent) : undefined} className={cn(isCompactZero(column) && !overMaximum ? 'text-text-muted' : getGradePercentTextClass(stats.averagePercent), overMaximum && 'inline-flex items-center gap-0.5 px-0.5 py-1', overMaximum && ABOVE_MAXIMUM_CLASS)}>
                      {overMaximum ? <span className="sr-only">{formatAboveMaximumDescription(stats.averagePercent)}: </span> : null}
                      {displayMode === 'raw' ? (stats.averageEarned == null ? '—' : formatPoints(stats.averageEarned)) : ultraCompact ? formatWholePercent(stats.averagePercent) : formatColumnStat(stats, column, 'average', displayMode)}
                    </span>
                  </DataTableCell>
                })}
                {filler ? <DataTableCell className="bg-surface-2">{null}</DataTableCell> : null}
                <DataTableCell align="right" className={cn('bg-surface-2 font-semibold tabular-nums', getGradePercentTextClass(finalAverage), frozen && 'sticky right-0 z-sticky-table')}><span data-above-maximum={isGradeAboveMaximum(finalAverage) || undefined} title={isGradeAboveMaximum(finalAverage) ? formatAboveMaximumDescription(finalAverage) : undefined} className={cn(getGradePercentTextClass(finalAverage), isGradeAboveMaximum(finalAverage) && 'inline-flex items-center gap-0.5 px-1 py-1', isGradeAboveMaximum(finalAverage) && ABOVE_MAXIMUM_CLASS)}>
                  {isGradeAboveMaximum(finalAverage) ? <span className="sr-only">{formatAboveMaximumDescription(finalAverage)}: </span> : null}
                  {formatCompactPercent(finalAverage)}
                </span></DataTableCell>
              </DataTableRow>
            </tfoot>
          ) : null}
        </DataTable>
      </div>
      )}
    </KeyboardNavigableTable>
  )
}
