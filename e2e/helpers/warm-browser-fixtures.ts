import type { FullConfig } from '@playwright/test'

const fixtures = new Map([
  ['menu', '/e2e-fixtures/teacher-student-tables?role=teacher&tab=assignments'],
  ['grades', '/e2e-fixtures/teacher-student-tables?role=student&grades=true&tab=grades'],
  ['settings', '/e2e-fixtures/teacher-classroom-access?copyOwner=true'],
])

// Compile only the selected synthetic pages before concurrent workers start.
// Browser navigation, storage and authentication stay independent.
export default async function warmBrowserFixtures(config: FullConfig) {
  const base = new URL(config.projects[0].use.baseURL ?? '')
  if (base.protocol !== 'http:' || !['localhost', '127.0.0.1', '[::1]'].includes(base.hostname)) {
    throw new Error('Browser fixture warmup requires a loopback HTTP server')
  }
  for (const key of (process.env.PIKA_WARM_LIGHT_FIXTURES ?? '').split(',')) {
    const path = fixtures.get(key)
    if (!path) throw new Error('Unknown browser fixture')
    const start = Date.now()
    const response = await fetch(new URL(path, base), { redirect: 'error', signal: AbortSignal.timeout(90_000) })
    if (response.status !== 200) throw new Error(`${key} fixture returned HTTP ${response.status}`)
    await response.arrayBuffer()
    process.stdout.write(`${key} fixture ready in ${Date.now() - start}ms\n`)
  }
}
