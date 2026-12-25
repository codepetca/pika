import { fireEvent, render, screen } from '@testing-library/react'
import type { ReactNode } from 'react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import {
  TeacherAssignmentStudentTable,
  type TeacherAssignmentStudentRow,
} from '@/components/assignment-workspace/TeacherAssignmentStudentTable'

vi.mock('@/components/AssignmentArtifactsCell', () => ({
  AssignmentArtifactsCell: () => <span>Artifacts</span>,
}))

vi.mock('@/ui', async () => {
  const actual = await vi.importActual<typeof import('@/ui')>('@/ui')
  return {
    ...actual,
    Tooltip: ({ children }: { children: ReactNode }) => <>{children}</>,
  }
})

const row: TeacherAssignmentStudentRow = {
  student_id: 'student-1',
  student_email: 'student-1@example.com',
  student_first_name: 'Ada',
  student_last_name: 'Lovelace',
  status: 'submitted_on_time',
  student_updated_at: '2026-04-10T12:00:00Z',
  artifacts: [],
  doc: {
    submitted_at: '2026-04-10T12:00:00Z',
    updated_at: '2026-04-10T12:00:00Z',
    score_completion: 8,
    score_thinking: 9,
    score_workflow: 10,
    graded_at: '2026-04-11T12:00:00Z',
    returned_at: null,
    feedback_returned_at: null,
  },
}

describe('TeacherAssignmentStudentTable', () => {
  beforeEach(() => {
    window.localStorage.clear()
  })

  it('defaults gridlines off and applies the display setting to its header and rows', () => {
    const props = {
      rows: [row], selectedStudentId: null, onSelectStudent: vi.fn(), onDeselectStudent: vi.fn(),
      selectedIds: new Set<string>(), onToggleSelect: vi.fn(), onToggleSelectAll: vi.fn(),
      allSelected: false, someSelected: false, sortColumn: 'first' as const, sortDirection: 'asc' as const,
      onToggleSort: vi.fn(), dueAtMs: 0, density: 'tight' as const, loading: false, error: '',
    }
    const view = render(<TeacherAssignmentStudentTable {...props} />)
    expect(view.container.querySelector('tbody')).not.toHaveClass('divide-y')
    expect(view.container.querySelector('thead')).not.toHaveClass('border-b')
    view.rerender(<TeacherAssignmentStudentTable {...props} showGridlines />)
    expect(view.container.querySelector('tbody')).toHaveClass('divide-y')
    expect(view.container.querySelector('thead')).toHaveClass('border-b')
    expect(screen.getByText('Ada')).toBeInTheDocument()
  })

  it('renders assignment student rows with selection, sort, grade, and artifact cells', () => {
    render(
      <TeacherAssignmentStudentTable
        rows={[{ ...row, artifacts: [{ type: 'link', url: 'https://example.com' }] }]}
        selectedStudentId="student-1"
        onSelectStudent={vi.fn()}
        onDeselectStudent={vi.fn()}
        selectedIds={new Set(['student-1'])}
        onToggleSelect={vi.fn()}
        onToggleSelectAll={vi.fn()}
        allSelected
        someSelected={false}
        sortColumn="last"
        sortDirection="asc"
        onToggleSort={vi.fn()}
        dueAtMs={new Date('2026-04-20T12:00:00Z').getTime()}
        density="compact"
        loading={false}
        error=""
      />,
    )

    expect(screen.getByText('Ada')).toBeInTheDocument()
    expect(screen.getByText('Lovelace')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: /first/i })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: /last/i })).toBeInTheDocument()
    expect(screen.queryByText('First Name')).not.toBeInTheDocument()
    expect(screen.queryByText('Last Name')).not.toBeInTheDocument()
    expect(screen.getByText('90')).toBeInTheDocument()
    expect(screen.getAllByText('Artifacts')).toHaveLength(2)
    const tableRegion = screen.getByRole('region', { name: 'Assignment students' })
    expect(tableRegion).toHaveAttribute(
      'aria-keyshortcuts',
      'ArrowUp ArrowDown Home End Escape',
    )
    const selectedRow = screen.getByRole('row', { name: /Ada Lovelace/ })
    expect(selectedRow).toHaveAttribute('id', 'assignment-student-row-student-1')
    expect(selectedRow).toHaveAttribute('aria-selected', 'true')
    expect(selectedRow).toHaveAttribute('tabindex', '-1')
    const firstResize = screen.getByRole('separator', { name: 'Resize First column' })
    expect(firstResize).toHaveAttribute('aria-valuemin', '58')
    expect(firstResize).toHaveAttribute('aria-valuemax', '160')
    expect(firstResize).toHaveAttribute('aria-valuenow', '72')
    expect(firstResize).toHaveClass('min-h-control', 'min-w-control')
    fireEvent.keyDown(firstResize, { key: 'End' })
    expect(firstResize).toHaveAttribute('aria-valuenow', '160')
    expect(screen.getByRole('separator', { name: 'Resize Last column' })).toBeInTheDocument()
    expect(screen.getByRole('separator', { name: 'Resize Status column' })).toBeInTheDocument()
    expect(screen.getByRole('separator', { name: 'Resize Grade column' })).toBeInTheDocument()
    expect(screen.getByRole('checkbox', { name: 'Select all students' })).toBeChecked()
  })

  it('hides empty artifacts and distinguishes missing grades from zero', () => {
    const props = {
      rows: [{ ...row, doc: { ...row.doc!, score_completion: null, score_thinking: null, score_workflow: null } }],
      selectedStudentId: null, onSelectStudent: vi.fn(), onDeselectStudent: vi.fn(),
      selectedIds: new Set<string>(), onToggleSelect: vi.fn(), onToggleSelectAll: vi.fn(),
      allSelected: false, someSelected: false, sortColumn: 'first' as const, sortDirection: 'asc' as const,
      onToggleSort: vi.fn(), dueAtMs: 0, density: 'tight' as const, loading: false, error: '',
    }
    const view = render(<TeacherAssignmentStudentTable {...props} />)
    expect(screen.queryByText('Artifacts')).not.toBeInTheDocument()
    expect(screen.getByRole('row', { name: /Ada Lovelace/ }).querySelectorAll('td')[4]).toBeEmptyDOMElement()
    view.rerender(<TeacherAssignmentStudentTable {...props} rows={[{ ...row, doc: { ...row.doc!, score_completion: 0, score_thinking: 0, score_workflow: 0 } }]} />)
    expect(screen.getByRole('row', { name: /Ada Lovelace/ }).querySelectorAll('td')[4]).toHaveTextContent('0')
  })

  it('keeps row selection and batch selection as separate behaviors', () => {
    const onSelectStudent = vi.fn()
    const onToggleSelect = vi.fn()
    const onDeselectStudent = vi.fn()

    render(
      <TeacherAssignmentStudentTable
        rows={[row]}
        selectedStudentId={null}
        onSelectStudent={onSelectStudent}
        onDeselectStudent={onDeselectStudent}
        selectedIds={new Set()}
        onToggleSelect={onToggleSelect}
        onToggleSelectAll={vi.fn()}
        allSelected={false}
        someSelected
        sortColumn="last"
        sortDirection="asc"
        onToggleSort={vi.fn()}
        dueAtMs={new Date('2026-04-20T12:00:00Z').getTime()}
        density="compact"
        loading={false}
        error=""
      />,
    )

    fireEvent.click(screen.getByText('Ada'))
    expect(onSelectStudent).toHaveBeenCalledWith('student-1')
    expect(onDeselectStudent).not.toHaveBeenCalled()

    onSelectStudent.mockClear()
    fireEvent.click(screen.getByRole('checkbox', { name: 'Select Ada Lovelace' }))
    expect(onToggleSelect).toHaveBeenCalledWith('student-1')
    expect(onSelectStudent).not.toHaveBeenCalled()
    expect(screen.getByRole('checkbox', { name: 'Select all students' })).toHaveAttribute('aria-checked', 'mixed')
  })

  it('shows a distinct resubmitted status chip even when the row still has a grade', () => {
    render(
      <TeacherAssignmentStudentTable
        rows={[{
          ...row,
          status: 'resubmitted',
          doc: {
            ...row.doc!,
            submitted_at: '2026-04-22T12:00:00Z',
            returned_at: '2026-04-21T12:00:00Z',
            graded_at: '2026-04-21T12:00:00Z',
          },
        }]}
        selectedStudentId={null}
        onSelectStudent={vi.fn()}
        onDeselectStudent={vi.fn()}
        selectedIds={new Set()}
        onToggleSelect={vi.fn()}
        onToggleSelectAll={vi.fn()}
        allSelected={false}
        someSelected={false}
        sortColumn="last"
        sortDirection="asc"
        onToggleSort={vi.fn()}
        dueAtMs={new Date('2026-04-20T12:00:00Z').getTime()}
        density="compact"
        loading={false}
        error=""
      />,
    )

    expect(screen.getByTestId('assignment-status-resubmitted-chip')).toHaveTextContent('Resub')
    expect(screen.getByTestId('assessment-status-icon-resubmitted')).toBeInTheDocument()
    expect(screen.getByTestId('assessment-status-icon-late-clock')).toBeInTheDocument()
    expect(screen.getByRole('img', { name: 'Resubmitted (late)' })).toBeInTheDocument()
    expect(screen.getByText('90')).toBeInTheDocument()
  })
})
