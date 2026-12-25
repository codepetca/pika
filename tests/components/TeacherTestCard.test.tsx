import { render, screen } from '@testing-library/react'
import { DndContext } from '@dnd-kit/core'
import { SortableContext } from '@dnd-kit/sortable'
import userEvent from '@testing-library/user-event'
import { describe, expect, it, vi } from 'vitest'
import { TeacherTestCard } from '@/components/TeacherTestCard'
import { TooltipProvider } from '@/ui'
import { createMockTest } from '../helpers/mocks'

describe('TeacherTestCard Preview', () => {
  it('keeps read-only preview named and keyboard accessible without selecting the editor', async () => {
    const user = userEvent.setup()
    const onSelect = vi.fn()
    const onRequestPreview = vi.fn()
    render(
      <TeacherTestCard
        test={{ ...createMockTest({ title: 'Unit Test' }), stats: { total_students: 2, responded: 0, questions_count: 3 } }}
        isReadOnly
        editMode={false}
        onSelect={onSelect}
        onRequestPreview={onRequestPreview}
        onRequestDelete={vi.fn()}
      />,
      { wrapper: TooltipProvider },
    )
    const preview = screen.getByRole('button', { name: 'Preview Unit Test' })
    expect(preview).toBeEnabled()
    expect(preview).toHaveTextContent(/^$/)
    preview.focus()
    expect(await screen.findByRole('tooltip')).toHaveTextContent('Preview Unit Test')
    await user.keyboard('{Enter}')
    expect(onRequestPreview).toHaveBeenCalledOnce()
    expect(onSelect).not.toHaveBeenCalled()
  })
})

describe('TeacherTestCard', () => {
  it('keeps a full-sized keyboard reorder handle in edit mode', () => {
    const test = createMockTest({ title: 'Unit Test' })
    render(<DndContext><SortableContext items={[test.id]}><TeacherTestCard test={test} isReadOnly={false} editMode
      onSelect={vi.fn()} onRequestPreview={vi.fn()} onRequestDelete={vi.fn()} /></SortableContext></DndContext>, { wrapper: TooltipProvider })
    expect(screen.getByRole('button', { name: 'Drag to reorder Unit Test' })).toHaveClass('h-11', 'w-11')
  })

  it('exposes unknown counts and prevents opening the workspace before statistics load', () => {
    const test = createMockTest({ title: 'Test title', status: 'active' })
    render(<DndContext><SortableContext items={[test.id]}><TeacherTestCard test={test} statsPending isReadOnly editMode={false}
      onSelect={vi.fn()} onRequestPreview={vi.fn()} onRequestDelete={vi.fn()} /></SortableContext></DndContext>, { wrapper: TooltipProvider })
    expect(screen.getByRole('button', { name: 'Test title' })).toBeDisabled()
    expect(screen.getByLabelText('Submitted count loading')).toHaveTextContent('—/—')
    expect(screen.getByText('Checking access')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Preview Test title' })).toBeEnabled()
  })

  it.each([
    { status: 'active' as const, open: 1, closed: 1, label: 'Open to 1' },
    { status: 'active' as const, open: 0, closed: 2, label: 'Closed' },
    { status: 'active' as const, open: 2, closed: 0, label: 'Open to all' },
  ])('shows $label alongside the accessible submission fraction', ({ status, open, closed, label }) => {
    const test = { ...createMockTest({ title: 'Unit Test', status }), stats: { total_students: 2, submitted: 1, responded: 1, questions_count: 3, open_access: open, closed_access: closed } }
    render(<TeacherTestCard test={test} isReadOnly editMode={false}
      onSelect={vi.fn()} onRequestPreview={vi.fn()} onRequestDelete={vi.fn()} />, { wrapper: TooltipProvider })
    expect(screen.getByRole('img', { name: '1 of 2 submitted' })).toHaveTextContent('1/2')
    expect(screen.getByText(label)).toBeInTheDocument()
    expect(screen.queryByLabelText('1 open')).not.toBeInTheDocument()
  })

  it('opens the workspace from the count or access badge and keeps Preview independent', async () => {
    const user = userEvent.setup()
    const test = { ...createMockTest({ title: 'Energy transfer', status: 'closed' }),
      stats: { total_students: 28, submitted: 25, responded: 26, questions_count: 5, open_access: 1, closed_access: 27 } }
    const onSelect = vi.fn()
    const preview = vi.fn()
    render(<TeacherTestCard test={test} gradebookCode="T5" isReadOnly={false} editMode={false}
      onSelect={onSelect} onRequestPreview={preview} onRequestDelete={vi.fn()} />, { wrapper: TooltipProvider })
    const row = screen.getByRole('button', { name: 'T5 Energy transfer' })
    expect(row).toHaveAccessibleDescription('25 of 28 submitted Open to 1')
    await user.click(screen.getByText('25/28 submitted'))
    await user.click(screen.getByText('Open to 1'))
    await user.tab()
    expect(screen.getByRole('button', { name: 'Preview T5 Energy transfer' })).toHaveFocus()
    await user.keyboard('{Enter}')
    expect(preview).toHaveBeenCalledOnce()
    expect(onSelect).toHaveBeenCalledTimes(2)
  })

  it('distinguishes publication, early access and publication day without inferring access from a date', () => {
    const test = { ...createMockTest({ title: 'Climate change', status: 'closed', test_date: '2026-11-02' }),
      stats: { total_students: 28, submitted: 0, responded: 0, questions_count: 5, open_access: 0, closed_access: 28 } }
    const props = { isReadOnly: false, editMode: false, onSelect: vi.fn(), onRequestPreview: vi.fn(), onRequestDelete: vi.fn() }
    const view = render(<TeacherTestCard {...props} test={test} today="2026-11-01" />, { wrapper: TooltipProvider })
    expect(screen.getByText('Publishes Nov 2')).toBeVisible()
    expect(screen.queryByText(/submitted/)).not.toBeInTheDocument()

    const early = { ...test, stats: { ...test.stats, open_access: 2, closed_access: 26 } }
    view.rerender(<TeacherTestCard {...props} test={early} today="2026-11-01" />)
    expect(screen.getByText('Open to 2')).toBeVisible()
    expect(screen.getByText('Nov 2, 2026')).toBeVisible()
    expect(screen.getByText('0/28 submitted')).toBeVisible()

    const priorWork = { ...test, stats: { ...test.stats, submitted: 1, responded: 1 } }
    view.rerender(<TeacherTestCard {...props} test={priorWork} today="2026-11-01" />)
    expect(screen.getByText('Closed')).toBeVisible()
    expect(screen.getByText('1/28 submitted')).toBeVisible()
    view.rerender(<TeacherTestCard {...props} test={test} today="2026-11-02" />)
    expect(screen.getByText('Closed')).toBeVisible()
    expect(screen.getByText('0/28 submitted')).toBeVisible()
    expect(screen.queryByText(/Nov 2/)).not.toBeInTheDocument()
  })

  it('does not present unavailable access or counts as known', () => {
    const test = createMockTest({ title: 'Unit Test', status: 'active' })
    render(<TeacherTestCard test={test} statsPending statsUnavailable isReadOnly editMode={false}
      onSelect={vi.fn()} onRequestPreview={vi.fn()} onRequestDelete={vi.fn()} />, { wrapper: TooltipProvider })
    expect(screen.getByLabelText('Submitted count unavailable')).toHaveTextContent('—/—')
    expect(screen.getByText('Access unavailable')).toBeInTheDocument()
  })

  it('shows a future test date while preserving Draft status', () => {
    vi.useFakeTimers()
    vi.setSystemTime(new Date('2026-11-03T15:00:00Z'))
    try {
      const test = { ...createMockTest({ title: 'Scheduled draft', status: 'draft', test_date: '2026-11-10' }), stats: { total_students: 2, responded: 0, questions_count: 1 } }
      render(<TeacherTestCard test={test} isReadOnly editMode={false}
        onSelect={vi.fn()} onRequestPreview={vi.fn()} onRequestDelete={vi.fn()} />, { wrapper: TooltipProvider })
      expect(screen.getByText('Nov 10, 2026')).toBeInTheDocument()
      expect(screen.getByRole('button', { name: 'Scheduled draft, test date November 10, 2026' })).toBeInTheDocument()
      expect(screen.getByText('Draft')).toBeInTheDocument()
      expect(screen.queryByText(/submitted/)).not.toBeInTheDocument()
    } finally {
      vi.useRealTimers()
    }
  })
})
