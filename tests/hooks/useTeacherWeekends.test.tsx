import { act, renderHook } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { useTeacherWeekends } from '@/hooks/useTeacherWeekends'

let desktop = false
vi.mock('@/hooks/use-is-breakpoint', () => ({ useIsBreakpoint: () => desktop }))
const key = (id: string) => `pika:teacher-weekends:v1:${id}`

describe('useTeacherWeekends', () => {
  beforeEach(() => { localStorage.clear(); desktop = false })
  afterEach(() => vi.restoreAllMocks())

  it('follows the breakpoint until explicitly changed, then persists per teacher', () => {
    const hook = renderHook(({ id }) => useTeacherWeekends(id), { initialProps: { id: 'a' } })
    expect(hook.result.current.showWeekends).toBe(false)
    desktop = true
    hook.rerender({ id: 'a' })
    expect(hook.result.current.showWeekends).toBe(true)
    act(() => hook.result.current.toggleWeekends())
    expect(localStorage.getItem(key('a'))).toBe('false')
    hook.rerender({ id: 'b' })
    expect(hook.result.current.showWeekends).toBe(true)
    hook.rerender({ id: '' })
    act(() => hook.result.current.toggleWeekends())
    expect(localStorage.getItem(key(''))).toBeNull()
    hook.rerender({ id: 'a' })
    expect(hook.result.current.showWeekends).toBe(false)
  })

  it('synchronizes instances and responds to other tabs and cleared storage', () => {
    const first = renderHook(() => useTeacherWeekends('a'))
    const second = renderHook(() => useTeacherWeekends('a'))
    act(() => first.result.current.toggleWeekends())
    expect(second.result.current.showWeekends).toBe(true)
    act(() => {
      localStorage.setItem(key('a'), 'false')
      window.dispatchEvent(new StorageEvent('storage', { key: key('a'), storageArea: localStorage }))
    })
    expect(first.result.current.showWeekends).toBe(false)
    act(() => {
      localStorage.clear()
      desktop = true
      window.dispatchEvent(new StorageEvent('storage', { key: null, storageArea: localStorage }))
    })
    expect(second.result.current.showWeekends).toBe(true)
  })

  it('keeps an in-memory choice when storage is unavailable', () => {
    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => { throw Error('blocked') })
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => { throw Error('blocked') })
    const hook = renderHook(() => useTeacherWeekends('a'))
    act(() => hook.result.current.toggleWeekends())
    expect(hook.result.current.showWeekends).toBe(true)
  })
})
