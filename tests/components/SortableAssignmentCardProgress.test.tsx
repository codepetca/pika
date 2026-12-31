import { TooltipProvider } from '@/ui'
import { render, screen, fireEvent } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import { SortableAssignmentCard } from '@/components/SortableAssignmentCard'
import type { Assignment } from '@/types'

const assignment = { id: 'a', title: 'Essay', due_at: '2026-12-25T20:00:00Z', is_draft: false } as Assignment
const actions = { onOpen: vi.fn(), onEdit: vi.fn(), onDelete: vi.fn() }
const stats = { total_students: 28, submitted: 9, late: 0, progress: { submitted: 26, review: 5, resubmitted: 1, ready: 3, returned: 17 } }
function card(extra: Partial<Parameters<typeof SortableAssignmentCard>[0]> = {}) {
  return <SortableAssignmentCard assignment={assignment} today="2026-12-25" now={Date.parse('2026-12-25T19:00:00Z')} isReadOnly={false} editMode={false} {...actions} {...extra} />
}

describe('SortableAssignmentCard progress', () => {
  it('prioritizes combined review and resubmissions and routes the separate shortcut', () => {
    const onShortcut = vi.fn(), onOpen = vi.fn()
    render(card({ assignment: { ...assignment, stats }, onShortcut, onOpen }))
    const shortcut = screen.getByRole('button', { name: /review.*6 of 28/i })
    expect(shortcut).toHaveTextContent('6/28')
    expect(shortcut).toHaveClass('h-11')
    expect(screen.queryByText('3 to return')).not.toBeInTheDocument()
    fireEvent.click(shortcut)
    expect(onShortcut).toHaveBeenCalledWith('inbox')
    expect(onOpen).not.toHaveBeenCalled()
    fireEvent.click(screen.getByRole('button', { name: 'Essay' }))
    expect(onOpen).toHaveBeenCalledOnce()
  })

  it('shows a count without a misleading shortcut in archived and edit views', () => {
    const item = { ...assignment, stats }
    const { rerender } = render(card({ assignment: item, isReadOnly: true }), { wrapper: TooltipProvider })
    expect(screen.getByText('6/28')).toBeVisible()
    expect(screen.queryByRole('button', { name: /Review 6/ })).toBeNull()
    rerender(card({ assignment: item, editMode: true }))
    expect(screen.queryByRole('button', { name: /Review 6/ })).toBeNull()
  })

  it('shows return when review is empty, and no badge when all work is returned', () => {
    const onShortcut = vi.fn()
    const ready = { ...stats, progress: { ...stats.progress, review: 0, resubmitted: 0 } }
    const { rerender } = render(card({ assignment: { ...assignment, stats: ready }, onShortcut }))
    fireEvent.click(screen.getByRole('button', { name: /return.*3 of 28/i }))
    expect(onShortcut).toHaveBeenCalledWith('return')
    rerender(card({ assignment: { ...assignment, stats: { ...ready, progress: { ...ready.progress, ready: 0 } } }, onShortcut }))
    expect(screen.queryByRole('button', { name: /review|return/i })).not.toBeInTheDocument()
  })

  it('switches due and inbox treatment at the precise deadline on the same Toronto day', () => {
    const item = { ...assignment, stats }
    const { rerender } = render(card({ assignment: item, onShortcut: vi.fn() }))
    expect(screen.getByText('Due today at 3:00 PM')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: /review.*6 of 28/i })).toHaveAttribute('data-tone', 'neutral')
    rerender(card({ assignment: item, now: Date.parse('2026-12-25T20:00:01Z'), onShortcut: vi.fn() }))
    expect(screen.getByText('Was due today at 3:00 PM')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: /review.*6 of 28/i })).toHaveAttribute('data-tone', 'primary')
  })

  it('preserves loading, unavailable, legacy and pending states without invented groups', () => {
    const onOpen = vi.fn()
    const { rerender } = render(card({ pending: true, onOpen }))
    expect(screen.getByText('Loading count')).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Essay' }))
    expect(onOpen).not.toHaveBeenCalled()
    rerender(card({ countsUnavailable: true }))
    expect(screen.getByText('Count unavailable')).toBeInTheDocument()
    rerender(card({ assignment: { ...assignment, stats: { total_students: 28, submitted: 5, late: 0 } } }))
    expect(screen.getByText('5 awaiting return')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /review|return/i })).not.toBeInTheDocument()
  })

  it('preserves draft state', () => {
    render(card({ assignment: { ...assignment, is_draft: true } }))
    expect(screen.getByText('Draft')).toBeInTheDocument()
    expect(screen.queryByText('Loading count')).not.toBeInTheDocument()
  })
})
