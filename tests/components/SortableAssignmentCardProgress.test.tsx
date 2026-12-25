import { render, screen, fireEvent } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import { SortableAssignmentCard } from '@/components/SortableAssignmentCard'
import type { Assignment } from '@/types'

const assignment = { id: 'a', title: 'Essay', due_at: '2026-12-26T04:30:00Z', is_draft: false } as Assignment
const actions = { onOpen: vi.fn(), onEdit: vi.fn(), onDelete: vi.fn() }
function card(extra: Partial<Parameters<typeof SortableAssignmentCard>[0]> = {}) {
  return <SortableAssignmentCard assignment={assignment} today="2026-12-25" isReadOnly={false} editMode={false} {...actions} {...extra} />
}

describe('SortableAssignmentCard', () => {
  it('shows participation and disjoint next actions with their shared icons', () => {
    render(card({ assignment: { ...assignment, stats: { total_students: 28, submitted: 9, late: 0, progress: { submitted: 26, review: 5, resubmitted: 1, ready: 3, returned: 17 } } } }))
    expect(screen.getByText('Due today')).toBeInTheDocument()
    expect(screen.getByText('26/28 submitted')).toBeInTheDocument()
    expect(screen.getByText('5 to review')).toBeInTheDocument()
    expect(screen.getByText('1 resubmitted')).toBeInTheDocument()
    expect(screen.getByText('3 to return')).toBeInTheDocument()
    expect(screen.queryByText('17 returned')).not.toBeInTheDocument()
    expect(screen.getByTestId('assessment-status-icon-resubmitted')).toBeInTheDocument()
  })

  it('shows returned work when no actions remain and labels legacy counts accurately', () => {
    const { rerender } = render(card({ assignment: { ...assignment, stats: { total_students: 28, submitted: 0, late: 0, progress: { submitted: 28, review: 0, resubmitted: 0, ready: 0, returned: 28 } } } }))
    expect(screen.getByText('28 returned')).toBeInTheDocument()
    rerender(card({ assignment: { ...assignment, stats: { total_students: 28, submitted: 5, late: 0 } } }))
    expect(screen.getByText('5 awaiting return')).toBeInTheDocument()
    expect(screen.queryByText('5/28 submitted')).not.toBeInTheDocument()
  })

  it('distinguishes loading and failure and prevents opening pending cards', () => {
    const onOpen = vi.fn()
    const { rerender } = render(card({ pending: true, onOpen }))
    expect(screen.getByText('Loading count')).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Essay' }))
    expect(onOpen).not.toHaveBeenCalled()
    rerender(card({ countsUnavailable: true, onOpen }))
    expect(screen.getByText('Count unavailable')).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Essay' }))
    expect(onOpen).toHaveBeenCalledOnce()
  })

  it('keeps draft status and relative Toronto dates explicit', () => {
    render(card({ assignment: { ...assignment, due_at: '2026-12-27T04:30:00Z', is_draft: true } }))
    expect(screen.getByText('Due tomorrow')).toBeInTheDocument()
    expect(screen.getByText('Draft')).toBeInTheDocument()
    expect(screen.queryByText('Loading count')).not.toBeInTheDocument()
  })
})
