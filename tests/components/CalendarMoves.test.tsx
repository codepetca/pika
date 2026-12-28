import { createRef } from 'react'
import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, describe, expect, it, vi } from 'vitest'
import * as moves from '@/lib/calendar-move'
import { CalendarMoves, type CalendarMoveHandle } from '@/components/CalendarMoves'
import type { CalendarItem } from '@/lib/calendar-move'
import type { Classroom } from '@/types'

vi.mock('@/lib/timezone', async importOriginal => ({
  ...await importOriginal<typeof import('@/lib/timezone')>(), getTodayInToronto: () => '2026-10-29',
}))

const past = { id: 'lab', title: 'First lab', due_at: '2026-10-17T03:59:00Z', is_draft: false }
const tests = Array.from({ length: 7 }, (_, index) => ({
  id: String(index), title: 'Quiz ' + index, status: 'closed' as const, test_date: '2026-11-0' + (index + 1),
}))

async function open(items: CalendarItem[]) {
  const ref = createRef<CalendarMoveHandle>()
  const user = userEvent.setup()
  const calendar = (rows: CalendarItem[]) => <CalendarMoves ref={ref} items={rows} classroom={{ id: 'room' } as Classroom}>
    <button onClick={() => ref.current?.open()}>Open picker</button>
  </CalendarMoves>
  const { rerender } = render(calendar(items))
  await user.click(screen.getByRole('button', { name: 'Open picker' }))
  const dialog = within(await screen.findByRole('dialog', { name: 'Move date' }))
  return { user, dialog, update: (rows: CalendarItem[]) => rerender(calendar(rows)) }
}

describe('CalendarMoves', () => {
  it('requires a choice, shows the next five and restores focus when changing the choice', async () => {
    const { user, dialog } = await open([past, ...tests])
    expect(dialog.queryByLabelText(/date/i, { selector: 'input' })).toBeNull()
    expect(dialog.queryByText(/First lab/)).toBeNull()
    expect(dialog.queryByText(/Quiz 5/)).toBeNull()
    const show = dialog.getByRole('button', { name: 'Show 2 more', expanded: false })
    await user.click(show)
    expect(show).toHaveAttribute('aria-expanded', 'true')
    expect(dialog.getByRole('button', { name: /Quiz 5/ })).toHaveFocus()
    await user.keyboard('{Enter}')
    const date = dialog.getByLabelText(/Test date/)
    expect(date).toHaveValue('2026-11-06')
    expect(date).toHaveFocus()
    expect(dialog.getByRole('button', { name: 'Move' })).toBeDisabled()
    await user.click(dialog.getByRole('button', { name: /Choose another/ }))
    expect(dialog.getByRole('button', { name: /Quiz 5/ })).toHaveFocus()
    await user.click(dialog.getByRole('button', { name: 'Earlier (1)' }))
    expect(dialog.getByRole('button', { name: /First lab/ })).toHaveFocus()
    await user.click(dialog.getByRole('button', { name: 'Upcoming (7)' }))
    expect(dialog.getByRole('button', { name: /Quiz 0/ })).toHaveFocus()
    await user.keyboard('{Escape}')
    expect(screen.getByRole('button', { name: 'Open picker' })).toHaveFocus()
  })

  it('defaults to upcoming when tests arrive late and honours an explicit earlier choice', async () => {
    const { user, dialog, update } = await open([past])
    expect(dialog.getByRole('heading', { name: 'Earlier' })).toBeVisible()
    update([past, tests[0]])
    expect(dialog.getByRole('button', { name: /Quiz 0/ })).toBeVisible()
    await user.click(dialog.getByRole('button', { name: 'Earlier (1)' }))
    update([past, ...tests])
    expect(dialog.getByRole('button', { name: /First lab/ })).toBeVisible()
  })

  it('shows past work directly when nothing is upcoming, still requiring a choice', async () => {
    const { user, dialog } = await open([past])
    expect(dialog.getByRole('heading', { name: 'Earlier' })).toBeVisible()
    expect(dialog.queryByRole('button', { name: /Upcoming/ })).toBeNull()
    await user.click(dialog.getByRole('button', { name: /First lab.*Fri Oct 16/ }))
    expect(dialog.getByLabelText(/Due date/)).toHaveValue('2026-10-16')
  })
})


describe('teacher-wide CalendarMoves', () => {
  afterEach(() => vi.restoreAllMocks())

  it.each([
    { name: 'equivalent offset', rows: [{ ...past, due_at: '2026-10-20T03:59:00+00:00' }], succeeds: true },
    { name: 'changed microseconds', rows: [{ ...past, due_at: '2026-10-20T03:59:00.000001+00:00' }], succeeds: false },
    { name: 'changed draft status', rows: [{ ...past, due_at: '2026-10-20T03:59:00+00:00', is_draft: true }], succeeds: false },
    { name: 'outside loaded range', rows: [], succeeds: true },
  ])('guards undo after refresh with $name', async ({ rows, succeeds }) => {
    const user = userEvent.setup()
    const ref = createRef<CalendarMoveHandle>()
    const moved = { ...past, due_at: '2026-10-20T03:59:00.000Z' }
    const save = vi.spyOn(moves, 'saveCalendarMove').mockImplementation(async (_room, item, date, _approved, restore) => ({
      item, date, warning: '', affected: 0, canUndo: true, next: restore ?? moved,
    }))
    vi.spyOn(moves, 'refreshCalendarItem').mockImplementation(() => {})
    const view = (items: CalendarItem[]) => <CalendarMoves ref={ref} rooms={[
      { id: 'a', title: 'Section A', start_date: null, end_date: null, items },
      { id: 'b', title: 'Section B', start_date: null, end_date: null, items: [] },
    ]}><button onClick={() => ref.current?.open(past)}>Edit lab</button></CalendarMoves>
    const { rerender } = render(view([past]))
    await user.click(screen.getByRole('button', { name: 'Edit lab' }))
    const dialog = within(screen.getByRole('dialog', { name: 'Move date' }))
    await user.clear(dialog.getByLabelText('Due date'))
    await user.type(dialog.getByLabelText('Due date'), '2026-10-19')
    await user.click(dialog.getByRole('button', { name: 'Move' }))
    await screen.findByRole('button', { name: 'Undo' })
    rerender(view(rows))
    await user.click(screen.getByRole('button', { name: 'Undo' }))
    if (succeeds) {
      expect(save).toHaveBeenLastCalledWith('a', moved, '2026-10-16', undefined, past)
      expect(save).toHaveBeenCalledTimes(2)
    } else {
      expect(save).toHaveBeenCalledTimes(1)
      expect(screen.getByRole('alert')).toHaveTextContent('This item changed')
    }
  })

  it('does not undo an item now visible in another room', async () => {
    const user = userEvent.setup()
    const ref = createRef<CalendarMoveHandle>()
    const item = tests[0]
    const moved = { ...item, test_date: '2026-11-03' }
    const save = vi.spyOn(moves, 'saveCalendarMove').mockResolvedValue({ item, date: moved.test_date, warning: '', affected: 0, canUndo: true, next: moved })
    vi.spyOn(moves, 'refreshCalendarItem').mockImplementation(() => {})
    const view = (a: CalendarItem[], b: CalendarItem[]) => <CalendarMoves ref={ref} rooms={[
      { id: 'a', title: 'Section A', start_date: null, end_date: null, items: a },
      { id: 'b', title: 'Section B', start_date: null, end_date: null, items: b },
    ]}><button onClick={() => ref.current?.open(item)}>Edit quiz</button></CalendarMoves>
    const { rerender } = render(view([item], []))
    await user.click(screen.getByRole('button', { name: 'Edit quiz' }))
    const dialog = within(screen.getByRole('dialog', { name: 'Move date' }))
    await user.clear(dialog.getByLabelText('Test date'))
    await user.type(dialog.getByLabelText('Test date'), moved.test_date)
    await user.click(dialog.getByRole('button', { name: 'Move' }))
    await screen.findByRole('button', { name: 'Undo' })
    rerender(view([], [moved]))
    await user.click(screen.getByRole('button', { name: 'Undo' }))
    expect(save).toHaveBeenCalledTimes(1)
    expect(screen.getByRole('alert')).toHaveTextContent('This item changed')
  })

  it('surfaces an authoritative rejection when an unloaded item was removed or changed', async () => {
    const user = userEvent.setup()
    const ref = createRef<CalendarMoveHandle>()
    const item = tests[0]
    const moved = { ...item, test_date: '2026-11-03' }
    const save = vi.spyOn(moves, 'saveCalendarMove')
      .mockResolvedValueOnce({ item, date: moved.test_date, warning: '', affected: 0, canUndo: true, next: moved })
      .mockRejectedValueOnce(new Error('This item changed.'))
    vi.spyOn(moves, 'refreshCalendarItem').mockImplementation(() => {})
    const view = (items: CalendarItem[]) => <CalendarMoves ref={ref} rooms={[
      { id: 'a', title: 'Section A', start_date: null, end_date: null, items },
    ]}><button onClick={() => ref.current?.open(item)}>Edit quiz</button></CalendarMoves>
    const { rerender } = render(view([item]))
    await user.click(screen.getByRole('button', { name: 'Edit quiz' }))
    const dialog = within(screen.getByRole('dialog', { name: 'Move date' }))
    await user.clear(dialog.getByLabelText('Test date'))
    await user.type(dialog.getByLabelText('Test date'), moved.test_date)
    await user.click(dialog.getByRole('button', { name: 'Move' }))
    await screen.findByRole('button', { name: 'Undo' })
    rerender(view([]))
    await user.click(screen.getByRole('button', { name: 'Undo' }))
    expect(save).toHaveBeenCalledTimes(2)
    expect(await screen.findByRole('alert')).toHaveTextContent('This item changed')
    expect(screen.queryByRole('button', { name: 'Undo' })).toBeNull()
  })

  it('opens the selected room directly and binds moves and undo to that room', async () => {
    const user = userEvent.setup()
    const ref = createRef<CalendarMoveHandle>()
    const item = tests[0]
    const other = { ...tests[1], title: 'Other room quiz' }
    const rooms = [
      { id: 'a', title: 'Section A', start_date: '2026-10-01', end_date: '2026-12-01', items: [item] },
      { id: 'b', title: 'Section B', start_date: '2026-10-01', end_date: '2026-12-01', items: [other] },
    ]
    const save = vi.spyOn(moves, 'saveCalendarMove').mockImplementation(async (_room, row, date, _approved, restore) => ({
      item: row, date, warning: '', affected: 0, canUndo: true,
      next: restore ?? { ...row, test_date: date },
    }))
    vi.spyOn(moves, 'refreshCalendarItem').mockImplementation(() => {})
    render(<CalendarMoves ref={ref} rooms={rooms}><button onClick={() => ref.current?.open(item)}>Edit quiz</button></CalendarMoves>)
    await user.click(screen.getByRole('button', { name: 'Edit quiz' }))
    const dialog = within(screen.getByRole('dialog', { name: 'Move date' }))
    expect(dialog.getByText('Section A')).toBeVisible()
    await user.clear(dialog.getByLabelText('Test date'))
    await user.type(dialog.getByLabelText('Test date'), '2026-11-03')
    await user.click(dialog.getByRole('button', { name: 'Move' }))
    expect(save).toHaveBeenCalledWith('a', item, '2026-11-03', undefined, undefined)
    await user.click(await screen.findByRole('button', { name: 'Undo' }))
    expect(save).toHaveBeenLastCalledWith('a', expect.objectContaining({ test_date: '2026-11-03' }), '2026-11-01', undefined, item)
  })

  it('rejects a stale open item when its room changes before submission', async () => {
    const user = userEvent.setup()
    const ref = createRef<CalendarMoveHandle>()
    const item = tests[0]
    const save = vi.spyOn(moves, 'saveCalendarMove')
    const view = (rows: CalendarItem[]) => <CalendarMoves ref={ref} rooms={[
      { id: 'a', title: 'Section A', start_date: null, end_date: null, items: rows },
      { id: 'b', title: 'Section B', start_date: null, end_date: null, items: [] },
    ]}><button onClick={() => ref.current?.open(item)}>Edit quiz</button></CalendarMoves>
    const { rerender } = render(view([item]))
    await user.click(screen.getByRole('button', { name: 'Edit quiz' }))
    const dialog = within(screen.getByRole('dialog', { name: 'Move date' }))
    await user.clear(dialog.getByLabelText('Test date'))
    await user.type(dialog.getByLabelText('Test date'), '2026-11-03')
    rerender(view([{ ...item, test_date: '2026-11-02' }]))
    await user.click(dialog.getByRole('button', { name: 'Move' }))
    expect(save).not.toHaveBeenCalled()
    expect(screen.getByRole('alert')).toHaveTextContent('This item changed')
  })
})
