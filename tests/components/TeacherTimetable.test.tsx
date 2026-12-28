import { act, renderHook, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { useTeacherTimetable } from '@/hooks/use-teacher-timetable'

const user = '11111111-1111-4111-8111-111111111111'
const other = '22222222-2222-4222-8222-222222222222'
const revision = 'a'.repeat(64)
const date = '2026-12-27'
const config = { periods: [{ name: 'First', roomIds: [other], regular: { start: '09:00', end: '10:00' }, short: { start: '09:00', end: '09:30' } }], override: { date, schedule: 'short' as const } }
const response = (value: unknown, status = 200) => ({ ok: status === 200, status, json: async () => value }) as Response

beforeEach(() => { vi.setSystemTime(new Date('2026-12-27T17:00:00Z')) })
afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); vi.restoreAllMocks(); localStorage.clear() })

describe('account timetable', () => {
  it('loads with the account header and saves and clears with the revision and date', async () => {
    const fetcher = vi.fn().mockResolvedValueOnce(response({ revision: null, config: null })).mockResolvedValueOnce(response({ revision, config })).mockResolvedValueOnce(response({ revision, config: null }))
    vi.stubGlobal('fetch', fetcher)
    localStorage.setItem(`pika:teacher-periods:${user}`, 'device data')
    const { result } = renderHook(() => useTeacherTimetable(user, date, true, false, [other]))
    await waitFor(() => expect(result.current.loaded).toBe(true))
    await act(async () => { expect(await result.current.save(config)).toBe(true) })
    expect(fetcher.mock.calls[0][1].headers['X-Pika-Teacher']).toBe(user)
    expect(JSON.parse(fetcher.mock.calls[1][1].body)).toEqual({ revision: null, config, date })
    expect(fetcher.mock.calls[1][1].headers['X-Pika-Teacher']).toBe(user)
    await act(async () => { expect(await result.current.save(null)).toBe(true) })
    expect(JSON.parse(fetcher.mock.calls[2][1].body)).toEqual({ revision, config: null, date })
    expect(localStorage.getItem(`pika:teacher-periods:${user}`)).toBe('device data')
  })
  it('keeps the snapshot on failure, requires explicit reload after conflict, and retries', async () => {
    const fetcher = vi.fn().mockResolvedValueOnce(response({ revision, config })).mockResolvedValueOnce(response({}, 409)).mockResolvedValueOnce(response({ revision, config })).mockResolvedValueOnce(response({}, 503)).mockResolvedValueOnce(response({ revision, config }))
    vi.stubGlobal('fetch', fetcher)
    const { result } = renderHook(() => useTeacherTimetable(user, date, true, true, [other]))
    // Opening during mount defers the automatic read.
    await act(async () => { await result.current.reload(true) })
    await act(async () => { expect(await result.current.save(config)).toBe(false) })
    expect(result.current.error).toBe('conflict')
    expect(result.current.config).toEqual(config)
    expect(result.current.save(null)).toBe(false)
    await act(async () => { await result.current.reload(true) })
    await act(async () => { expect(await result.current.save(config)).toBe(false) })
    expect(result.current.error).toBe('save')
    await act(async () => { expect(await result.current.save(config)).toBe(true) })
  })
  it('refreshes on return, defers while editing, and normalizes old overrides', async () => {
    const old = { ...config, override: { date: '2026-12-26', schedule: 'short' } }
    const fetcher = vi.fn().mockResolvedValueOnce(response({ revision, config: old })).mockResolvedValueOnce(response({ revision, config }))
    vi.stubGlobal('fetch', fetcher)
    const { result, rerender } = renderHook(({ open }) => useTeacherTimetable(user, date, true, open, [other]), { initialProps: { open: false } })
    await waitFor(() => expect(result.current.loaded).toBe(true))
    expect(result.current.config?.override).toBeNull()
    rerender({ open: true })
    act(() => document.dispatchEvent(new Event('visibilitychange')))
    expect(fetcher).toHaveBeenCalledTimes(1)
    rerender({ open: false })
    await waitFor(() => expect(result.current.config?.override).toEqual(config.override))
    expect(fetcher).toHaveBeenCalledTimes(2)
  })
  it('keeps a conflict after a failed reload and prevents duplicate reloads', async () => {
    let finishReload!: (value: Response) => void
    const fetcher = vi.fn().mockResolvedValueOnce(response({ revision, config })).mockResolvedValueOnce(response({}, 409))
      .mockImplementationOnce(() => new Promise(resolve => { finishReload = resolve }))
    vi.stubGlobal('fetch', fetcher)
    const { result } = renderHook(() => useTeacherTimetable(user, date, true, false, [other]))
    await waitFor(() => expect(result.current.loaded).toBe(true))
    await act(async () => { await result.current.save(config) })
    let first!: Promise<boolean>
    await act(async () => { first = result.current.reload(true) })
    expect(result.current.saving).toBe(true)
    await act(async () => { expect(await result.current.reload(true)).toBe(false) })
    expect(fetcher).toHaveBeenCalledTimes(3)
    await act(async () => { finishReload(response({}, 503)); expect(await first).toBe(false) })
    expect(result.current.error).toBe('conflict')
    expect(result.current.save(config)).toBe(false)
  })
  it('drains a foreground refresh queued behind an in-flight read', async () => {
    let finish!: (value: Response) => void
    const newer = { ...config, periods: [{ ...config.periods[0], name: 'Latest' }] }
    const fetcher = vi.fn().mockImplementationOnce(() => new Promise(resolve => { finish = resolve }))
      .mockResolvedValueOnce(response({ revision, config: newer }))
    vi.stubGlobal('fetch', fetcher)
    const { result } = renderHook(() => useTeacherTimetable(user, date, true, false, [other]))
    act(() => document.dispatchEvent(new Event('visibilitychange')))
    await act(async () => finish(response({ revision, config })))
    await waitFor(() => expect(result.current.config?.periods[0].name).toBe('Latest'))
    expect(fetcher).toHaveBeenCalledTimes(2)
  })
  it('ignores a previous account response and refuses malformed responses', async () => {
    let resolveFirst!: (value: Response) => void
    const fetcher = vi.fn().mockImplementationOnce(() => new Promise(resolve => { resolveFirst = resolve })).mockResolvedValueOnce(response({ revision: null, config: null })).mockResolvedValueOnce(response({ revision: 'bad', config }))
    vi.stubGlobal('fetch', fetcher)
    const { result, rerender } = renderHook(({ id }) => useTeacherTimetable(id, date, true, false, [other]), { initialProps: { id: user } })
    rerender({ id: other })
    await waitFor(() => expect(result.current.loaded).toBe(true))
    await act(async () => { resolveFirst(response({ revision, config })) })
    expect(result.current.config).toBeNull()
    await act(async () => { await result.current.reload(true) })
    expect(result.current.error).toBe('unavailable')
    expect(result.current.config).toBeNull()
  })
  it.each(['33333333-3333-4333-8333-333333333333', 'A'.repeat(64), 'a'.repeat(63)])('rejects an invalid wire revision', async invalid => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(response({ revision: invalid, config })))
    const { result } = renderHook(() => useTeacherTimetable(user, date, true, false, [other]))
    await waitFor(() => expect(result.current.error).toBe('unavailable'))
    expect(result.current.loaded).toBe(false)
  })
  it('uses only local preview when account mode is disabled', () => {
    const fetcher = vi.fn()
    vi.stubGlobal('fetch', fetcher)
    const { result } = renderHook(() => useTeacherTimetable(user, date, false, false, [other]))
    act(() => { expect(result.current.save(config)).toBe(true) })
    expect(fetcher).not.toHaveBeenCalled()
    expect(localStorage.getItem(`pika:teacher-periods:${user}`)).toContain('First')
  })
})
