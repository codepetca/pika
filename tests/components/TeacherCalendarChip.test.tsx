import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it, vi } from 'vitest'
import { TooltipProvider } from '@/ui'
import { TeacherCalendarChip } from '@/components/TeacherCalendarChip'

describe('TeacherCalendarChip', () => {
  it('shows Toronto due time and draft, and opens without triggering its parent', async () => {
    const open = vi.fn()
    const parent = vi.fn()
    render(<TooltipProvider><div onClick={parent}><TeacherCalendarChip item={{ id: 'a', title: 'Field notes', due_at: '2026-07-01T19:15:00Z', is_draft: true }} onClick={open} /></div></TooltipProvider>)
    const button = screen.getByRole('button', { name: 'Due: Field notes [Draft]' })
    expect(button).toHaveAccessibleDescription('Due 3:15 PM Toronto')
    expect(button).toHaveTextContent('Due 3:15 PM')
    expect(button).toHaveTextContent('Draft')
    await userEvent.click(button)
    expect(open).toHaveBeenCalledOnce()
    expect(parent).not.toHaveBeenCalled()
    button.focus()
    await userEvent.keyboard('{Enter}')
    expect(open).toHaveBeenCalledTimes(2)
  })

  it('labels a draft test and supports keyboard activation', async () => {
    const open = vi.fn()
    render(<TooltipProvider><TeacherCalendarChip item={{ id: 't', title: 'Unit test', status: 'draft', test_date: '2026-07-01' }} onClick={open} /></TooltipProvider>)
    const button = screen.getByRole('button', { name: 'Test: Unit test [Draft]' })
    expect(button).toHaveTextContent('Draft')
    expect(screen.getByText('Test: Unit test')).toBeInTheDocument()
    button.focus()
    await userEvent.keyboard(' ')
    expect(open).toHaveBeenCalledOnce()
  })
})
