import { afterEach, describe, expect, it, vi } from 'vitest'
import { calendarMoveChoices, canUndoDate, moveDeadline, saveCalendarMove } from '@/lib/calendar-move'

const lab = { id: 'lab', title: 'Lab', due_at: '2026-10-30T18:00:00Z', is_draft: false }
const quiz = { id: 'quiz', title: 'Quiz', status: 'closed' as const, test_date: '2026-10-30' }
function respond(payload: unknown) {
  return vi.stubGlobal('fetch', vi.fn().mockResolvedValue({ ok: true, json: async () => payload }))
}
afterEach(() => { vi.unstubAllGlobals(); vi.useRealTimers() })

describe('Calendar date changes', () => {
  it('groups by Toronto day, keeping today and ordering earlier work most recent first', () => {
    const yesterday = { ...lab, due_at: '2026-10-30T03:00:00Z' }
    const older = { ...quiz, test_date: '2026-10-26' }
    const next = { ...quiz, test_date: '2026-11-01' }
    const choices = calendarMoveChoices([older, next, yesterday, lab, quiz, { ...quiz, test_date: null }], '2026-10-30')
    expect(choices.upcoming.map(row => row.item)).toEqual([quiz, lab, next])
    expect(choices.earlier.map(row => row.item)).toEqual([yesterday, older])
  })

  it('keeps the Toronto clock across DST including seconds and rejects missing local times', () => {
    expect(moveDeadline('2026-10-30T18:00:05.125Z', '2026-11-02')).toBe('2026-11-02T19:00:05.125Z')
    expect(moveDeadline('2026-03-06T20:00:00Z', '2026-03-09')).toBe('2026-03-09T19:00:00.000Z')
    expect(() => moveDeadline('2026-03-06T07:30:00Z', '2026-03-08')).toThrow(/time/)
    expect(() => moveDeadline(lab.due_at, '2026-02-30')).toThrow()
  })
  it('confirms the current impact and asks again if the server reports a change', async () => {
    respond({ applied: false, affected: 1 })
    const move = await saveCalendarMove('room', lab, '2026-10-29')
    expect(move.warning).toMatch(/1 submission would be late/)
    respond({ applied: false, affected: 2 })
    expect((await saveCalendarMove('room', lab, move.date, move.affected)).warning).toMatch(/2 submissions would be late/)
    expect((await saveCalendarMove('room', lab, '2026-11-02')).warning).toMatch(/2 submissions would be on time/)
  })
  it('sends the expected source and the exact original instant on Undo after fall back', async () => {
    const original = { ...lab, due_at: '2026-11-01T06:30:00.000Z' }
    const current = { ...lab, due_at: '2026-11-02T06:30:00.000Z' }
    respond({ applied: true, canUndo: true, id: lab.id, date: original.due_at })
    const saved = await saveCalendarMove('room', current, '2026-11-01', 0, original)
    expect(saved.next).toEqual(original)
    expect(JSON.parse(vi.mocked(fetch).mock.calls[0][1]!.body as string)).toMatchObject({
      expected: current.due_at, next: original.due_at, confirmedCount: 0,
    })
  })
  it('respects a blocked return to a future date when a test has individual access', async () => {
    respond({ applied: true, canUndo: false, id: quiz.id, date: '2026-10-29' })
    expect((await saveCalendarMove('room', quiz, '2026-10-29')).canUndo).toBe(false)
  })
  it('omits unavailable reversals', () => {
    vi.useFakeTimers().setSystemTime(new Date('2026-11-05'))
    expect(canUndoDate({ ...quiz, status: 'draft' })).toBe(false)
    expect(canUndoDate(lab, '2026-11-01')).toBe(false)
    expect(canUndoDate(quiz)).toBe(true)
  })
  it('reconciles an ambiguous write without replaying it', async () => {
    const send = vi.fn().mockRejectedValueOnce(new Error('offline'))
      .mockResolvedValueOnce({ ok: true, json: async () => ({ tests: [{ ...quiz, test_date: '2026-11-02' }] }) })
    vi.stubGlobal('fetch', send)
    expect((await saveCalendarMove('room', quiz, '2026-11-02')).warning).toBe('')
    expect(send).toHaveBeenCalledTimes(2)
    expect(send.mock.calls[1][0]).toContain('/api/teacher/tests?')
    expect(send.mock.calls[1][1].method).toBeUndefined()
  })
  it('reconciles offsets and trailing zeroes without losing a concurrent microsecond edit', async () => {
    const original = { ...lab, due_at: '2026-10-30T18:00:00.123450Z' }
    const offline = (due_at: string) => vi.stubGlobal('fetch', vi.fn().mockRejectedValueOnce(new Error('offline'))
      .mockResolvedValueOnce({ ok: true, json: async () => ({ assignments: [{ ...lab, due_at }] }) }))
    offline('2026-11-02T14:00:00.12345-05:00')
    expect((await saveCalendarMove('room', original, '2026-11-02')).warning).toBe('')
    offline('2026-11-02T14:00:00.123451-05:00')
    await expect(saveCalendarMove('room', original, '2026-11-02')).rejects.toThrow(/confirm/)
  })
  it('reports an unverified write when the original date remains', async () => {
    respond({ tests: [quiz] })
    await expect(saveCalendarMove('room', quiz, '2026-11-02')).rejects.toThrow(/confirm/)
  })
})
