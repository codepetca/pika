import { act, renderHook } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { useRepoLightBatchController } from '@/hooks/useRepoLightBatchController'
import { executeRepoLightBatch, type RepoLightBatchResult } from '@/lib/repolight-batch'

vi.mock('@/lib/repolight-batch', () => ({ executeRepoLightBatch: vi.fn() }))
const execute = vi.mocked(executeRepoLightBatch)
function deferred<T>() {
  let resolve!: (value: T) => void
  const promise = new Promise<T>(r => { resolve = r })
  return { promise, resolve }
}
const student = { studentId: 'student-1', expectedDocUpdatedAt: 'revision', name: 'Student One' }
const result: RepoLightBatchResult = { studentId: 'student-1', status: 'imported', reason: 'Added' }
const actorId = '40000000-0000-4000-8000-000000000001'
const classroomId = '40000000-0000-4000-8000-000000000002'
const assignmentId = '40000000-0000-4000-8000-000000000003'
const revision = '2026-12-04T10:00:00.000Z'
const students = [4, 5, 6].map(index => ({ studentId: `40000000-0000-4000-8000-00000000000${index}`, expectedDocUpdatedAt: revision, name: `Original name ${index}` }))
const key = `pika:repolight-batch:v1:${JSON.stringify([actorId, classroomId, assignmentId])}`
const quotaResetsAt = '2026-12-05T00:00:00.000Z'
const deferredResults = students.slice(1).map<RepoLightBatchResult>(({ studentId }) => ({ studentId, status: 'deferred', reason: 'Daily limit', quotaResetsAt }))
const useOwner = (teacher = actorId) => useRepoLightBatchController({ actorId: teacher, classroomId, assignmentId, onComplete: vi.fn(), onError: vi.fn() })

describe('repository batch owner', () => {
  beforeEach(() => { execute.mockReset(); sessionStorage.clear() })

  it('retires A immediately on a classroom or assignment switch and ignores late progress and completion', async () => {
    const pending = deferred<RepoLightBatchResult[]>()
    execute.mockReturnValueOnce(pending.promise)
    const onComplete = vi.fn(), onError = vi.fn()
    const { result: hook, rerender } = renderHook(({ classroomId, assignmentId }) =>
      useRepoLightBatchController({ classroomId, assignmentId, onComplete, onError }),
    { initialProps: { classroomId: 'class-A', assignmentId: 'assignment-A' as string | null } })
    act(() => { void hook.current.start([student]) })
    const request = execute.mock.calls[0][0]
    expect(hook.current.running).toBe(true)
    rerender({ classroomId: 'class-B', assignmentId: 'assignment-B' })
    expect(request.signal.aborted).toBe(true)
    expect(hook.current.open).toBe(false)
    expect(hook.current.running).toBe(false)
    act(() => request.onProgress?.({ studentId: student.studentId, index: 0, total: 1, phase: 'finished', result }))
    await act(async () => { pending.resolve([result]); await pending.promise })
    expect(hook.current.results).toEqual([])
    expect(onComplete).not.toHaveBeenCalled()
    expect(onError).not.toHaveBeenCalled()
  })

  it('does not let late A completion replace an active B run, including after returning to A', async () => {
    const first = deferred<RepoLightBatchResult[]>()
    const second = deferred<RepoLightBatchResult[]>()
    execute.mockReturnValueOnce(first.promise).mockReturnValueOnce(second.promise)
    const onComplete = vi.fn()
    const { result: hook, rerender } = renderHook(({ assignmentId }) =>
      useRepoLightBatchController({ classroomId: 'class-A', assignmentId, onComplete, onError: vi.fn() }),
    { initialProps: { assignmentId: 'A' } })
    act(() => { void hook.current.start([student]) })
    rerender({ assignmentId: 'B' })
    act(() => { void hook.current.start([{ ...student, name: 'B student' }]) })
    await act(async () => { first.resolve([result]); await first.promise })
    expect(hook.current.running).toBe(true)
    expect(hook.current.names['student-1']).toBe('B student')
    expect(hook.current.results).toEqual([])
    expect(onComplete).not.toHaveBeenCalled()
    await act(async () => { second.resolve([result]); await second.promise })
    expect(hook.current.results).toEqual([result])
    rerender({ assignmentId: 'A' })
    expect(hook.current.open).toBe(false)
    expect(hook.current.results).toEqual([])
  })

  it('stops the active run and permits retry after it settles', async () => {
    const pending = deferred<RepoLightBatchResult[]>()
    execute.mockReturnValueOnce(pending.promise).mockResolvedValueOnce([result])
    const onComplete = vi.fn()
    const { result: hook } = renderHook(() => useRepoLightBatchController({ classroomId: 'class-A', assignmentId: 'assignment-A', onComplete, onError: vi.fn() }))
    act(() => { void hook.current.start([student]) })
    act(() => hook.current.stop())
    expect(execute.mock.calls[0][0].signal.aborted).toBe(true)
    await act(async () => { pending.resolve([]); await pending.promise })
    expect(hook.current.running).toBe(false)
    await act(async () => { await hook.current.start([student]) })
    expect(execute).toHaveBeenCalledTimes(2)
    expect(hook.current.results).toEqual([result])
    expect(onComplete).toHaveBeenCalledTimes(2)
  })

  it('persists only deferred IDs and captured revisions and restores them for the same teacher', async () => {
    execute.mockResolvedValueOnce([{ ...result, studentId: students[0].studentId }, ...deferredResults])
    const first = renderHook(() => useOwner())
    await act(async () => { await first.result.current.start(students) })
    const saved = sessionStorage.getItem(key)
    expect(saved).not.toContain('Original name')
    expect(JSON.parse(saved!)).toEqual({ students: students.slice(1).map(({ studentId, expectedDocUpdatedAt }) => ({ studentId, expectedDocUpdatedAt })), quotaResetsAt })
    first.unmount()

    const reload = renderHook(({teacher}) => useOwner(teacher), { initialProps: { teacher: '40000000-0000-4000-8000-000000000099' } })
    expect(reload.result.current.checkpoint).toBeNull()
    reload.rerender({ teacher: actorId })
    expect(reload.result.current.open).toBe(false)
    expect(reload.result.current.checkpoint?.students).toHaveLength(2)
    expect(execute).toHaveBeenCalledTimes(1)

    const roster = [{ ...students[1], name: 'Current roster name', expectedDocUpdatedAt: '2026-12-04T11:00:00Z' }]
    act(() => reload.result.current.reviewDeferred(roster))
    expect(reload.result.current.names[students[1].studentId]).toBe('Current roster name')
    execute.mockResolvedValueOnce([{ studentId: students[1].studentId, status: 'skipped', reason: 'Work changed' }])
    await act(async () => { await reload.result.current.resume(roster) })
    expect(execute.mock.calls[1][0].students).toEqual([{ studentId: students[1].studentId, expectedDocUpdatedAt: revision }])
    expect(reload.result.current.results).toEqual(expect.arrayContaining([
      expect.objectContaining({ studentId: students[2].studentId, status: 'skipped', reason: expect.stringContaining('no longer') }),
    ]))
    expect(reload.result.current.checkpoint).toBeNull()
    expect(sessionStorage.getItem(key)).toBeNull()
  })

  it('retires a resumed row before its first write and keeps the untouched tail across Stop', async () => {
    sessionStorage.setItem(key, JSON.stringify({ students: students.slice(1).map(({ studentId, expectedDocUpdatedAt }) => ({ studentId, expectedDocUpdatedAt })), quotaResetsAt }))
    const pending = deferred<RepoLightBatchResult[]>()
    execute.mockReturnValueOnce(pending.promise)
    const hook = renderHook(() => useOwner())
    act(() => { void hook.result.current.resume(students) })
    const request = execute.mock.calls[0][0]
    expect(request.resume?.beforeWrite(students[1].studentId)).toBe(true)
    const tail = [{ studentId: students[2].studentId, expectedDocUpdatedAt: revision }]
    expect(JSON.parse(sessionStorage.getItem(key)!).students).toEqual(tail)
    act(() => hook.result.current.stop())
    await act(async () => {
      pending.resolve([
        { studentId: students[1].studentId, status: 'cancelled', reason: 'Uncertain' },
        { studentId: students[2].studentId, status: 'cancelled', reason: 'Untouched', stoppedBeforeWrite: true },
      ])
      await pending.promise
    })
    expect(hook.result.current.checkpoint?.students).toEqual(tail)
    expect(JSON.parse(sessionStorage.getItem(key)!).students).toEqual(tail)
  })

  it('fences writes and late quota outcomes from the previous teacher', async () => {
    const saved = JSON.stringify({ students: students.slice(1).map(({ studentId, expectedDocUpdatedAt }) => ({ studentId, expectedDocUpdatedAt })), quotaResetsAt })
    sessionStorage.setItem(key, saved)
    const pending = deferred<RepoLightBatchResult[]>()
    execute.mockReturnValueOnce(pending.promise)
    const hook = renderHook(({ teacher }) => useOwner(teacher), { initialProps: { teacher: actorId } })
    act(() => { void hook.result.current.resume(students) })
    const request = execute.mock.calls[0][0]
    hook.rerender({ teacher: '40000000-0000-4000-8000-000000000099' })
    expect(request.signal.aborted).toBe(true)
    expect(request.resume?.beforeWrite(students[1].studentId)).toBe(false)
    await act(async () => { pending.resolve(deferredResults); await pending.promise })
    expect(hook.result.current.checkpoint).toBeNull()
    expect(sessionStorage.getItem(key)).toBe(saved)
  })

  it('rejects a checkpoint with extra fields or invalid revisions', () => {
    sessionStorage.setItem(key, JSON.stringify({ students: [students[1]] }))
    const hook = renderHook(() => useOwner())
    expect(hook.result.current.checkpoint).toBeNull()
    hook.unmount()
    sessionStorage.setItem(key, JSON.stringify({ students: [{ studentId: students[1].studentId, expectedDocUpdatedAt: 'yesterday' }] }))
    expect(renderHook(() => useOwner()).result.current.checkpoint).toBeNull()
  })

  it('keeps an unsaved checkpoint available while the tab stays open', async () => {
    const storage = vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new DOMException('Blocked', 'SecurityError')
    })
    try {
      execute.mockResolvedValueOnce(deferredResults).mockResolvedValueOnce([
        { studentId: students[1].studentId, status: 'skipped', reason: 'Work changed' },
        { studentId: students[2].studentId, status: 'imported', reason: 'Added' },
      ])
      const openTab = renderHook(() => useOwner())
      await act(async () => { await openTab.result.current.start(students) })
      expect(openTab.result.current.checkpoint?.students).toHaveLength(2)
      expect(openTab.result.current.checkpointStored).toBe(false)
      expect(sessionStorage.getItem(key)).toBeNull()
      await act(async () => { await openTab.result.current.resume(students) })
      expect(openTab.result.current.checkpoint).toBeNull()
    } finally {
      storage.mockRestore()
    }
  })
})
