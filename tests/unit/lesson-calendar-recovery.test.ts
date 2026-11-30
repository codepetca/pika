// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  calendarRecoveryDraftKey,
  calendarRecoveryScope,
  clearCalendarRecoveryDraft,
  confirmsBulkLessonSave,
  confirmsInlineLessonSave,
  readCalendarRecoveryDrafts,
  sendCalendarKeepalive,
  writeCalendarRecoveryDraft,
} from '@/lib/lesson-calendar-recovery'

afterEach(() => {
  window.localStorage.clear()
  vi.unstubAllGlobals()
})

describe('Calendar recovery', () => {
  it('keeps a newer draft after an earlier mutation succeeds', () => {
    const scope = calendarRecoveryScope('teacher', 'classroom')
    const first = { id: 'session:1', date: '2025-01-06', content: 'First edit', submitted: true }
    const latest = { ...first, id: 'session:2', content: 'Later edit' }
    expect(writeCalendarRecoveryDraft(scope, first)).toBe(true)
    expect(writeCalendarRecoveryDraft(scope, latest, first.id)).toBe(true)

    expect(clearCalendarRecoveryDraft(scope, first.date, first.id)).toBe(false)
    expect(readCalendarRecoveryDrafts(scope)).toEqual([latest])
    expect(clearCalendarRecoveryDraft(scope, latest.date, latest.id)).toBe(true)
    expect(readCalendarRecoveryDrafts(scope)).toEqual([])
  })

  it('keeps a prior same-date record, including a legacy one, when a new edit is saved', () => {
    const scope = calendarRecoveryScope('teacher', 'classroom')
    const legacy = { id: 'legacy', date: '2025-01-06', content: 'Previously unconfirmed', submitted: true }
    const earlier = { ...legacy, id: 'earlier', content: 'Previous visit' }
    const current = { ...legacy, id: 'current', content: 'Current edit' }
    localStorage.setItem(calendarRecoveryDraftKey(scope, legacy.date), JSON.stringify({ ...legacy, savedAt: Date.now() }))
    expect(writeCalendarRecoveryDraft(scope, earlier)).toBe(true)
    expect(writeCalendarRecoveryDraft(scope, current)).toBe(true)

    expect(clearCalendarRecoveryDraft(scope, current.date, current.id)).toBe(true)
    expect(readCalendarRecoveryDrafts(scope)).toEqual(expect.arrayContaining([legacy, earlier]))
    expect(clearCalendarRecoveryDraft(scope, legacy.date, legacy.id)).toBe(true)
    expect(readCalendarRecoveryDrafts(scope)).toEqual([earlier])
  })

  it('accepts positive inline acknowledgements and only content-equivalent replays', () => {
    expect(confirmsInlineLessonSave({ applied: true, lesson_plan: null }, '')).toBe(true)
    expect(confirmsInlineLessonSave({ applied: false, lesson_plan: null }, '  ')).toBe(true)
    expect(confirmsInlineLessonSave({ applied: false, lesson_plan: { content_markdown: 'A\nB' } }, 'A\r\nB')).toBe(true)
    expect(confirmsInlineLessonSave({ applied: false, lesson_plan: { content_markdown: 'Other text' } }, 'My edit')).toBe(false)
    expect(confirmsInlineLessonSave({ applied: false, lesson_plan: null }, 'My edit')).toBe(false)
  })

  it('requires all bulk edits to be confirmed, including exact clear counts', () => {
    const plans = [{ date: '2025-01-06', content_markdown: 'My edit' }]
    const expected = { plans, clearCount: 1 }
    expect(confirmsBulkLessonSave({ updated: 1, cleared: 1, lesson_plans: plans }, expected)).toBe(true)
    expect(confirmsBulkLessonSave({ updated: 0, cleared: 1, lesson_plans: plans }, expected)).toBe(true)
    expect(confirmsBulkLessonSave({ updated: 0, cleared: 1, lesson_plans: [] }, expected)).toBe(false)
    expect(confirmsBulkLessonSave({ updated: 1, cleared: 0, lesson_plans: plans }, expected)).toBe(false)
  })

  it('caps aggregate in-flight UTF-8 bytes and avoids a duplicate exit request', async () => {
    let complete!: (response: Response) => void
    const pending = new Promise<Response>(resolve => { complete = resolve })
    const fetch = vi.fn().mockReturnValueOnce(pending).mockResolvedValue(Response.json({ updated: 1 }))
    vi.stubGlobal('fetch', fetch)
    const acknowledge = vi.fn()

    // Each JSON body is under the limit, but together they exceed it in UTF-8.
    const body = JSON.stringify({ content_markdown: 'é'.repeat(18 * 1024) })
    const date = '/lesson-plans/2025-01-06'
    const bulk = '/lesson-plans/bulk'
    const first = sendCalendarKeepalive(date, body, 'session:1', acknowledge)
    expect(first).toBeDefined()
    expect(sendCalendarKeepalive(date, body, 'session:1', acknowledge)).toBeUndefined()
    expect(sendCalendarKeepalive(bulk, body, 'session:2', acknowledge)).toBeUndefined()
    expect(fetch).toHaveBeenCalledExactlyOnceWith(date, {
      method: 'PUT', headers: { 'Content-Type': 'application/json' }, keepalive: true, body,
    })

    complete(Response.json({ applied: false }))
    await first
    await sendCalendarKeepalive(bulk, body, 'session:2', acknowledge)
    expect(fetch).toHaveBeenCalledTimes(2)
    expect(acknowledge.mock.calls).toEqual([[{ applied: false }], [{ updated: 1 }]])
    expect(sendCalendarKeepalive(bulk, JSON.stringify('é'.repeat(35 * 1024)), 'session:3', acknowledge)).toBeUndefined()
  })
})
