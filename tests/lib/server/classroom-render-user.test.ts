// @vitest-environment node
import { AsyncLocalStorage } from 'node:async_hooks'
import { describe, expect, it, vi } from 'vitest'

const { lookup } = vi.hoisted(() => ({ lookup: vi.fn() }))
vi.mock('@/lib/auth', () => ({ getCurrentUser: lookup }))

// Model React's per-render memoization boundary, including overlapping renders.
const render = new AsyncLocalStorage<Map<unknown, unknown>>()
vi.mock('react', () => ({
  cache: (read: () => unknown) => () => {
    const scope = render.getStore()
    if (!scope) return read()
    if (!scope.has(read)) scope.set(read, read())
    return scope.get(read)
  },
}))

import { getClassroomRenderUser } from '@/lib/server/classroom-render-user'

describe('classroom server render identity', () => {
  it('shares a pending lookup within one render and isolates concurrent actors and logout', async () => {
    lookup.mockResolvedValueOnce({ id: 'teacher' }).mockResolvedValueOnce({ id: 'student' }).mockResolvedValueOnce(null)
    const load = () => render.run(new Map(), async () => {
      const layout = getClassroomRenderUser()
      await Promise.resolve()
      const page = getClassroomRenderUser()
      return Promise.all([layout, page])
    })
    expect(await Promise.all([load(), load()])).toEqual([
      [{ id: 'teacher' }, { id: 'teacher' }],
      [{ id: 'student' }, { id: 'student' }],
    ])
    expect(await load()).toEqual([null, null])
    expect(lookup).toHaveBeenCalledTimes(3)
  })
})
