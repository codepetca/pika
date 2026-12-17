import { afterEach, describe, expect, it, vi } from 'vitest'
import { fetchCalendarAssignments, invalidateAssignmentLists } from '@/lib/calendar-assignments'
import { fetchJSONWithCache, peekCachedJSON } from '@/lib/request-cache'

const lite = { assignments: [{ id: 'a', title: 'Essay', due_at: '2026-12-15T15:00:00Z', is_draft: false }] }
const full = { assignments: [{ ...lite.assignments[0], instructions_markdown: 'Read chapter 1' }] }

describe.each(['student', 'teacher'] as const)('%s calendar assignment cache', role => {
  const key = role + '-assignments:room'
  const load = () => fetchCalendarAssignments(role, 'room')
  afterEach(() => {
    invalidateAssignmentLists(role, 'room')
    vi.unstubAllGlobals()
  })

  it('shares calendar reads but requires a full fetch for Classwork, then clears both on edits', async () => {
    const fetch = vi.fn(async () => Response.json(lite))
    vi.stubGlobal('fetch', fetch)
    expect(await Promise.all([load(), load()])).toEqual([lite, lite])
    expect(await load()).toEqual(lite)
    expect(fetch).toHaveBeenCalledTimes(1)
    expect(fetch).toHaveBeenCalledWith('/api/' + role + '/assignments?classroom_id=room&calendar=1', undefined)
    expect(peekCachedJSON(key)).toBeUndefined()
    const classwork = vi.fn(async () => full)
    expect(await fetchJSONWithCache(key, classwork)).toEqual(full)
    expect(classwork).toHaveBeenCalledOnce()
    expect(await load()).toEqual(full)
    invalidateAssignmentLists(role, 'room')
    expect(peekCachedJSON(key)).toBeUndefined()
    await load()
    expect(fetch).toHaveBeenCalledTimes(2)
  })

  it('joins an in-flight full list without extending its lifetime', async () => {
    const fetch = vi.fn()
    vi.stubGlobal('fetch', fetch)
    const classwork = fetchJSONWithCache(key, async () => full, 0)
    expect(await load()).toEqual(await classwork)
    expect(fetch).not.toHaveBeenCalled()
    expect(peekCachedJSON(key + ':calendar')).toBeUndefined()
  })

  it('does not repopulate a revoked calendar from a late response', async () => {
    const fetch = vi.fn(async () => Response.json(lite))
    vi.stubGlobal('fetch', fetch)
    const pending = load()
    invalidateAssignmentLists(role, 'room')
    await pending
    await load()
    expect(fetch).toHaveBeenCalledTimes(2)
  })
})
