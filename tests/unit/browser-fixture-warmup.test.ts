import type { FullConfig } from '@playwright/test'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import warmBrowserFixtures from '../../e2e/helpers/warm-browser-fixtures'

const config = (baseURL: string) => ({ projects: [{ use: { baseURL } }] }) as FullConfig
beforeEach(() => { vi.stubEnv('PIKA_WARM_BROWSER_FIXTURES', 'menu') })
afterEach(() => {
  vi.unstubAllGlobals()
  vi.unstubAllEnvs()
})

describe('browser fixture warmup', () => {
  it('waits for the complete synthetic HTML before browser workers start', async () => {
    const arrayBuffer = vi.fn().mockResolvedValue(new ArrayBuffer(0))
    const get = vi.fn().mockResolvedValue({ status: 200, arrayBuffer })
    vi.stubGlobal('fetch', get)
    await warmBrowserFixtures(config('http://localhost:3400'))
    expect(get).toHaveBeenCalledOnce()
    expect(get.mock.calls[0][0].href).toBe('http://localhost:3400/e2e-fixtures/teacher-student-tables?role=teacher&tab=assignments')
    expect(get.mock.calls[0][1]).toMatchObject({ redirect: 'error', signal: expect.anything() })
    expect(arrayBuffer).toHaveBeenCalledOnce()
  })

  it('loads only requested fixtures and waits for both bodies', async () => {
    vi.stubEnv('PIKA_WARM_BROWSER_FIXTURES', 'grades,settings')
    const arrayBuffer = vi.fn().mockResolvedValue(new ArrayBuffer(0))
    const get = vi.fn().mockResolvedValue({ status: 200, arrayBuffer })
    vi.stubGlobal('fetch', get)
    await warmBrowserFixtures(config('http://localhost:3400'))
    expect(get.mock.calls.map(([url]) => url.href)).toEqual([
      'http://localhost:3400/e2e-fixtures/teacher-student-tables?role=student&grades=true&tab=grades',
      'http://localhost:3400/e2e-fixtures/teacher-classroom-access?copyOwner=true',
    ])
    expect(arrayBuffer).toHaveBeenCalledTimes(2)
  })

  it('warms the synthetic Daily page before the long-history layout check', async () => {
    vi.stubEnv('PIKA_WARM_BROWSER_FIXTURES', 'daily')
    const get = vi.fn().mockResolvedValue({ status: 200, arrayBuffer: async () => new ArrayBuffer(0) })
    vi.stubGlobal('fetch', get)
    await warmBrowserFixtures(config('http://localhost:3400'))
    expect(get).toHaveBeenCalledOnce()
    expect(get.mock.calls[0][0].href).toBe('http://localhost:3400/e2e-fixtures/teacher-student-tables?role=student&tab=today')
    expect(get.mock.calls[0][1]).toMatchObject({ method: 'GET', redirect: 'error' })
  })

  it('compiles Calendar HTML and probes the class-days route without reading a schedule', async () => {
    vi.stubEnv('PIKA_WARM_BROWSER_FIXTURES', 'calendar,classDays')
    const arrayBuffer = vi.fn().mockResolvedValue(new ArrayBuffer(0))
    const get = vi.fn().mockResolvedValueOnce({ status: 200, arrayBuffer }).mockResolvedValueOnce({ status: 204, arrayBuffer })
    vi.stubGlobal('fetch', get)
    await warmBrowserFixtures(config('http://localhost:3400'))
    expect(get.mock.calls.map(([url, init]) => [url.href, init.method, init.redirect])).toEqual([
      ['http://localhost:3400/e2e-fixtures/teacher-student-tables?role=teacher&tab=calendar&calendarTerm=true', 'GET', 'error'],
      ['http://localhost:3400/api/classrooms/00000000-0000-4000-8000-000000000000/class-days', 'OPTIONS', 'error'],
    ])
    expect(arrayBuffer).toHaveBeenCalledTimes(2)
    vi.stubEnv('PIKA_WARM_BROWSER_FIXTURES', 'classDays')
    get.mockResolvedValueOnce({ status: 200, arrayBuffer })
    await expect(warmBrowserFixtures(config('http://localhost'))).rejects.toThrow('HTTP 200')
  })

  it('rejects paths supplied in place of fixture names', async () => {
    vi.stubEnv('PIKA_WARM_BROWSER_FIXTURES', '/api')
    const get = vi.fn()
    vi.stubGlobal('fetch', get)
    await expect(warmBrowserFixtures(config('http://localhost'))).rejects.toThrow('Unknown')
    expect(get).not.toHaveBeenCalled()
  })

  it.each(['https://example.org', 'http://localhost.example.org', 'https://localhost'])('never contacts %s', async base => {
    const get = vi.fn()
    vi.stubGlobal('fetch', get)
    await expect(warmBrowserFixtures(config(base))).rejects.toThrow('loopback')
    expect(get).not.toHaveBeenCalled()
  })

  it('fails on a missing fixture or interrupted stream', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValueOnce({ status: 404 })
      .mockResolvedValueOnce({ status: 200, arrayBuffer: async () => { throw new Error('interrupted') } }))
    await expect(warmBrowserFixtures(config('http://127.0.0.1'))).rejects.toThrow('HTTP 404')
    await expect(warmBrowserFixtures(config('http://127.0.0.1'))).rejects.toThrow('interrupted')
  })
})
