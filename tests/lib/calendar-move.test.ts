import { afterEach, describe, expect, it, vi } from 'vitest'
import { checkCalendarMove, moveDeadline, saveCalendarMove } from '@/lib/calendar-move'

const lab = { id: 'lab', title: 'Lab', due_at: '2026-10-30T18:00:00Z', is_draft: false }
const quiz = { id: 'quiz', title: 'Quiz', status: 'closed' as const, test_date: '2026-10-30' }
const unused = { ...quiz, classroom_id: 'room', questions_locked_at: null, stats: { responded: 0, submitted: 0, open_access: 0 } }
const signal = new AbortController().signal
function respond(payload: unknown) {
  return vi.stubGlobal('fetch', vi.fn().mockResolvedValue({ ok: true, json: async () => payload }))
}
afterEach(() => { vi.unstubAllGlobals(); vi.useRealTimers() })

describe('Calendar date changes', () => {
  it('keeps the Toronto clock across DST including seconds and rejects missing local times', () => {
    expect(moveDeadline('2026-10-30T18:00:05.125Z', '2026-11-02')).toBe('2026-11-02T19:00:05.125Z')
    expect(moveDeadline('2026-03-06T20:00:00Z', '2026-03-09')).toBe('2026-03-09T19:00:00.000Z')
    expect(() => moveDeadline('2026-03-06T07:30:00Z', '2026-03-08')).toThrow(/time/)
    expect(() => moveDeadline(lab.due_at, '2026-02-30')).toThrow()
  })
  it('warns only for submissions crossing the cutoff, including the exact new deadline', async () => {
    vi.useFakeTimers().setSystemTime(new Date('2026-12-01'))
    respond({ assignment: { ...lab, classroom_id: 'room' }, students: [
      { doc: null }, ...['2026-10-29T18:00:00Z', lab.due_at, '2026-10-31T00:00:00Z'].map(submitted_at => ({ doc: { submitted_at } })),
    ] })
    expect((await checkCalendarMove('room', lab, '2026-10-29', signal)).warning).toMatch(/1 submission would be late/)
    expect((await checkCalendarMove('room', lab, '2026-11-02', signal)).warning).toMatch(/1 submission would be on time/)
  })
  it('confirms shortening, allows extensions and rejects stale undo', async () => {
    vi.useFakeTimers().setSystemTime(new Date('2026-10-25'))
    respond({ assignments: [lab] })
    expect((await checkCalendarMove('room', lab, '2026-10-29', signal)).warning).toMatch(/earlier/)
    expect((await checkCalendarMove('room', lab, '2026-11-02', signal)).warning).toBe('')
    await expect(checkCalendarMove('room', { ...lab, due_at: '2026-11-02T19:00:00Z' }, '2026-10-30', signal)).rejects.toThrow(/changed/)
  })
  it.each([{ questions_locked_at: '2026-10-01' }, { stats: { ...unused.stats, open_access: 1 } }, { stats: { ...unused.stats, responded: 1 } }])('protects future visibility for worked or open tests', async patch => {
    vi.useFakeTimers().setSystemTime(new Date('2026-10-25'))
    respond({ tests: [{ ...unused, ...patch }] })
    await expect(checkCalendarMove('room', quiz, '2026-11-02', signal)).rejects.toThrow(/future/)
  })
  it('writes only the date and verifies the acknowledgement', async () => {
    vi.useFakeTimers().setSystemTime(new Date('2026-10-25'))
    respond({ tests: [unused] })
    const move = await checkCalendarMove('room', quiz, '2026-11-02', signal)
    respond({ test: { ...unused, test_date: move.date } })
    await saveCalendarMove('room', move)
    expect(fetch).toHaveBeenCalledWith('/api/teacher/tests/quiz', expect.objectContaining({ method: 'PATCH', body: '{"test_date":"2026-11-02"}' }))
    respond({ test: unused })
    await expect(saveCalendarMove('room', move)).rejects.toThrow()
  })
})
