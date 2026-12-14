import { readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { resolve } from 'node:path'
import { unstable_getResponseFromNextConfig } from 'next/experimental/testing/server'
import { afterEach, describe, expect, it, vi } from 'vitest'

const vercel = JSON.parse(readFileSync(resolve(process.cwd(), 'vercel.json'), 'utf8')) as {
  git?: {
    deploymentEnabled?: Record<string, boolean>
  }
}
const require = createRequire(import.meta.url)
const nextConfig = require(resolve(process.cwd(), 'next.config.js')) as {
  outputFileTracingIncludes: Record<string, string[]>
  poweredByHeader?: boolean
  headers?: () => Promise<Array<{
    source: string
    headers: Array<{ key: string; value: string }>
  }>>
}

describe('Vercel deployment configuration', () => {
  afterEach(() => vi.unstubAllEnvs())
  it('deploys only production, including for slash-containing feature branches', () => {
    expect(vercel.git?.deploymentEnabled).toEqual({
      production: true,
      '**': false,
    })
  })

  it('packages the native scan processor for handwriting as well as booklet imports', () => {
    const traces = nextConfig.outputFileTracingIncludes
    const booklets = '/api/teacher/tests/**/paper/scans/**/booklets/**'
    const files = traces[`${booklets}/import`]
    expect(files).toEqual(expect.arrayContaining([expect.stringContaining('sharp')]))
    expect(traces[`${booklets}/writing`]).toEqual(files)
  })

  it('applies baseline browser security headers to every route', async () => {
    expect(nextConfig.poweredByHeader).toBe(false)
    vi.stubEnv('PIKA_MOBILE_ATTENDANCE_SCANNER_STUDENT_IDS', '')
    vi.stubEnv('PIKA_E2E_FIXTURES', '')
    const rules = await nextConfig.headers?.()
    expect(rules).toHaveLength(1)
    expect(rules?.[0].source).toBe('/(.*)')

    const headers = Object.fromEntries(
      rules?.[0].headers.map(({ key, value }) => [key.toLowerCase(), value]) ?? [],
    )
    expect(headers['x-content-type-options']).toBe('nosniff')
    expect(headers['x-frame-options']).toBe('SAMEORIGIN')
    expect(headers['referrer-policy']).toBe('no-referrer')
    expect(headers['permissions-policy']).toContain('camera=()')
    expect(headers['permissions-policy']).toContain('fullscreen=(self)')
  })

  it('permits same-origin camera use on classroom and attendance result documents for the configured pilot', async () => {
    vi.stubEnv('PIKA_MOBILE_ATTENDANCE_SCANNER_STUDENT_IDS', '30000000-0000-4000-8000-000000000004')
    vi.stubEnv('PIKA_E2E_FIXTURES', '')
    const rules = await nextConfig.headers?.()
    expect(rules?.map(rule => rule.source)).toEqual([
      '/(.*)', '/classrooms', '/classrooms/:classroomId([0-9a-fA-F-]{36})',
      '/attendance/check-in/:token([A-Za-z0-9_-]{80,768})',
      '/attendance/classroom/:token([A-Za-z0-9_-]{43})',
      '/attendance/room/:roomId([A-Za-z0-9]{16,64})',
    ])
    for (const rule of rules?.slice(1) ?? []) {
      const cameraPolicy = rule.headers.find(header => header.key === 'Permissions-Policy')?.value
      expect(cameraPolicy).toContain('camera=(self)')
      expect(cameraPolicy).toContain('microphone=()')
    }
  })

  it('keeps camera access on student QR result documents without enabling it on sibling routes', async () => {
    const room = '/attendance/room/room1234567890123456'
    const results = [
      `/attendance/check-in/${'a'.repeat(100)}`,
      `/attendance/classroom/${'b'.repeat(43)}`,
      room,
    ]
    const policyFor = async (path: string) => {
      const response = await unstable_getResponseFromNextConfig({ nextConfig, url: `https://pika.example${path}` })
      return response.headers.get('permissions-policy')
    }
    vi.stubEnv('PIKA_E2E_FIXTURES', '')
    vi.stubEnv('PIKA_MOBILE_ATTENDANCE_SCANNER_STUDENT_IDS', '30000000-0000-4000-8000-000000000004')
    for (const path of results) expect(await policyFor(path)).toContain('camera=(self)')
    for (const path of [`${room}/move`, `${room}/scan`, '/attendance/room/invalid']) {
      expect(await policyFor(path)).toContain('camera=()')
    }

    vi.stubEnv('PIKA_MOBILE_ATTENDANCE_SCANNER_STUDENT_IDS', '')
    for (const path of results) expect(await policyFor(path)).toContain('camera=()')
  })
})
