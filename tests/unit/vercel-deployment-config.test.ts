import { readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { resolve } from 'node:path'
import { afterEach, describe, expect, it, vi } from 'vitest'

const vercel = JSON.parse(readFileSync(resolve(process.cwd(), 'vercel.json'), 'utf8')) as {
  git?: {
    deploymentEnabled?: Record<string, boolean>
  }
}
const require = createRequire(import.meta.url)
const nextConfig = require(resolve(process.cwd(), 'next.config.js')) as {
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

  it('permits only same-origin camera use on the configured Classrooms entry', async () => {
    vi.stubEnv('PIKA_MOBILE_ATTENDANCE_SCANNER_STUDENT_IDS', '30000000-0000-4000-8000-000000000004')
    vi.stubEnv('PIKA_E2E_FIXTURES', '')
    const rules = await nextConfig.headers?.()
    expect(rules?.map(rule => rule.source)).toEqual(['/(.*)', '/classrooms'])
    const cameraPolicy = rules?.[1].headers.find(header => header.key === 'Permissions-Policy')?.value
    expect(cameraPolicy).toContain('camera=(self)')
    expect(cameraPolicy).toContain('microphone=()')
  })
})
