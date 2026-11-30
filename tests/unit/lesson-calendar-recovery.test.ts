// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  calendarRecoveryScope,
  clearCalendarRecoveryDraft,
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
    expect(writeCalendarRecoveryDraft(scope, latest)).toBe(true)

    expect(clearCalendarRecoveryDraft(scope, first.date, first.id)).toBe(false)
    expect(readCalendarRecoveryDrafts(scope)).toEqual([latest])
    expect(clearCalendarRecoveryDraft(scope, latest.date, latest.id)).toBe(true)
    expect(readCalendarRecoveryDrafts(scope)).toEqual([])
  })

  it('caps aggregate in-flight UTF-8 bytes and avoids a duplicate exit request', async () => {
    let complete!: (response: Response) => void
    const pending = new Promise<Response>(resolve => { complete = resolve })
    const fetch = vi.fn().mockReturnValueOnce(pending).mockResolvedValue(new Response())
    vi.stubGlobal('fetch', fetch)

    // Each JSON body is under the limit, but together they exceed it in UTF-8.
    const body = JSON.stringify({ content_markdown: 'é'.repeat(18 * 1024) })
    const date = '/lesson-plans/2025-01-06'
    const bulk = '/lesson-plans/bulk'
    const first = sendCalendarKeepalive(date, body, 'session:1')
    expect(first).toBeDefined()
    expect(sendCalendarKeepalive(date, body, 'session:1')).toBeUndefined()
    expect(sendCalendarKeepalive(bulk, body, 'session:2')).toBeUndefined()
    expect(fetch).toHaveBeenCalledExactlyOnceWith(date, {
      method: 'PUT', headers: { 'Content-Type': 'application/json' }, keepalive: true, body,
    })

    complete(new Response())
    await first
    await sendCalendarKeepalive(bulk, body, 'session:2')
    expect(fetch).toHaveBeenCalledTimes(2)
    expect(sendCalendarKeepalive(bulk, JSON.stringify('é'.repeat(35 * 1024)), 'session:3')).toBeUndefined()
  })
})
