import { fireEvent, render, screen, within } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import { TestExitReviewDialog, type TestExitReviewDialogProps } from '@/components/test-workspace/TestExitReviewDialog'
import type { TeacherTestGradingStudentRow } from '@/lib/test-api-contract'
import { emptyTestFocusSummary } from '@/lib/tests'
import { TooltipProvider } from '@/ui'

function student(id: string, total: number, summary = {}): TeacherTestGradingStudentRow {
  return {
    student_id: id, name: id, first_name: null, last_name: null, email: `${id}@example.test`,
    status: 'in_progress', submitted_at: null, last_activity_at: null,
    points_earned: 0, points_possible: 1, percent: null,
    graded_open_responses: 0, ungraded_open_responses: 0,
    focus_summary: { ...emptyTestFocusSummary(), exit_count: total, ...summary },
  }
}

function props(overrides: Partial<TestExitReviewDialogProps> = {}): TestExitReviewDialogProps {
  return {
    isOpen: true, onClose: vi.fn(), onReview: vi.fn(), initialStudentId: null,
    students: [student('Mia Chen', 3, { away_count: 3, away_total_seconds: 65 }),
      student('Alex Park', 1, { window_unmaximize_attempts: 1 }),
      student('Zoe Evans', 1, { route_exit_attempts: 1 }), student('No exits', 0)],
    pending: new Map([['Mia Chen', 1], ['Alex Park', 1]]), ...overrides,
  }
}

describe('TestExitReviewDialog', () => {
  it('shows counts, duration and independent reasons without treating viewing as acknowledgement', () => {
    const options = props()
    render(<TestExitReviewDialog {...options} />, { wrapper: TooltipProvider })
    expect(screen.getByRole('dialog', { name: 'Test exits' })).toBeInTheDocument()
    expect(screen.getByRole('heading', { name: 'To review (2)' })).toBeInTheDocument()
    expect(screen.getByRole('heading', { name: 'Earlier (1)' })).toBeInTheDocument()
    expect(screen.getByText('3 exits · 1m 5s away in total')).toBeInTheDocument()
    expect(screen.getByText('Test lost focus 3 times')).toBeInTheDocument()
    expect(screen.getByText('Window or full-screen change')).toBeInTheDocument()
    expect(screen.getByText('Navigation attempt')).toBeInTheDocument()
    expect(screen.getByText('Exits don’t show intent.')).toBeInTheDocument()
    expect(screen.queryByText('No exits')).not.toBeInTheDocument()
    expect(options.onReview).not.toHaveBeenCalled()
    const review = screen.getByRole('button', { name: 'Mark reviewed for Mia Chen' })
    expect(review).toHaveAccessibleDescription(/1 new.*3 exits.*Test lost focus 3 times/)
    fireEvent.click(review)
    expect(options.onReview).toHaveBeenCalledWith('Mia Chen', 3)
    fireEvent.keyDown(document, { key: 'Escape' })
    expect(options.onClose).toHaveBeenCalledOnce()
    expect(options.onReview).toHaveBeenCalledOnce()
  })

  it('keeps the reviewed row and keyboard focus when it moves into earlier reports', () => {
    const options = props()
    const { rerender } = render(<TestExitReviewDialog {...options} />, { wrapper: TooltipProvider })
    const row = screen.getByRole('listitem', { name: 'Mia Chen' })
    fireEvent.click(within(row).getByRole('button'))
    expect(row).toHaveFocus()
    rerender(<TestExitReviewDialog {...options} pending={new Map([['Alex Park', 1]])} />)
    expect(screen.getByRole('listitem', { name: 'Mia Chen' })).toBe(row)
    expect(row).toHaveFocus()
    fireEvent.click(within(row).getByText('Test lost focus 3 times'))
    expect(options.onReview).toHaveBeenCalledOnce()
    expect(screen.queryByRole('button', { name: 'Mark reviewed for Mia Chen' })).not.toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Mark reviewed for Alex Park' })).toBeInTheDocument()
  })

  it('locates the requested student once and preserves focus during polling updates', () => {
    const options = props({ initialStudentId: 'Zoe Evans' })
    const { rerender } = render(<TestExitReviewDialog {...options} />, { wrapper: TooltipProvider })
    const row = screen.getByRole('listitem', { name: 'Zoe Evans' })
    expect(row).toHaveFocus()
    const review = screen.getByRole('button', { name: 'Mark reviewed for Alex Park' })
    review.focus()
    rerender(<TestExitReviewDialog {...options} students={[...options.students]} />)
    expect(review).toHaveFocus()
    expect(screen.getByRole('listitem', { name: 'Zoe Evans' })).toBe(row)
    expect(options.onReview).not.toHaveBeenCalled()
  })

  it('handles empty reports and closes without marking anything reviewed', () => {
    const options = props({ students: [], pending: new Map() })
    render(<TestExitReviewDialog {...options} />, { wrapper: TooltipProvider })
    expect(screen.getByText('No test exits recorded.')).toBeInTheDocument()
    expect(screen.queryByText('Exits don’t show intent.')).not.toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Close', exact: true }))
    expect(options.onClose).toHaveBeenCalledOnce()
    expect(options.onReview).not.toHaveBeenCalled()
  })
})
