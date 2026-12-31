import type { FullConfig } from '@playwright/test'
import { afterEach, describe, expect, it, vi } from 'vitest'
import warmAccountMenu from '../../e2e/helpers/warm-account-menu'

const config = (baseURL: string) => ({ projects: [{ use: { baseURL } }] }) as FullConfig
afterEach(() => { vi.unstubAllGlobals() })

describe('account menu fixture warmup', () => {
  it('waits for the complete synthetic HTML before browser workers start', async () => {
    const arrayBuffer = vi.fn().mockResolvedValue(new ArrayBuffer(0))
    const get = vi.fn().mockResolvedValue({ status: 200, arrayBuffer })
    vi.stubGlobal('fetch', get)
    await warmAccountMenu(config('http://localhost:3400'))
    expect(get).toHaveBeenCalledOnce()
    expect(get.mock.calls[0][0].href).toBe('http://localhost:3400/e2e-fixtures/teacher-student-tables?role=teacher&tab=assignments')
    expect(get.mock.calls[0][1]).toMatchObject({ redirect: 'error', signal: expect.anything() })
    expect(arrayBuffer).toHaveBeenCalledOnce()
  })

  it.each(['https://example.org', 'http://localhost.example.org', 'https://localhost'])('never contacts %s', async base => {
    const get = vi.fn()
    vi.stubGlobal('fetch', get)
    await expect(warmAccountMenu(config(base))).rejects.toThrow('loopback')
    expect(get).not.toHaveBeenCalled()
  })

  it('fails on a missing fixture or interrupted stream', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValueOnce({ status: 404 })
      .mockResolvedValueOnce({ status: 200, arrayBuffer: async () => { throw new Error('interrupted') } }))
    await expect(warmAccountMenu(config('http://127.0.0.1'))).rejects.toThrow('HTTP 404')
    await expect(warmAccountMenu(config('http://127.0.0.1'))).rejects.toThrow('interrupted')
  })
})
