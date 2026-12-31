import type { FullConfig } from '@playwright/test'

// The first load of this fixture can occupy Next's compiler long enough to
// starve the concurrent teacher login. Request only the synthetic HTML, before
// workers start. The browser still performs its own cold navigation and login.
export default async function warmAccountMenu(config: FullConfig) {
  const url = new URL('/e2e-fixtures/teacher-student-tables?role=teacher&tab=assignments', config.projects[0].use.baseURL)
  if (url.protocol !== 'http:' || !['localhost', '127.0.0.1', '[::1]'].includes(url.hostname)) {
    throw new Error('Browser fixture warmup requires a loopback HTTP server')
  }
  const start = Date.now()
  const response = await fetch(url, { redirect: 'error', signal: AbortSignal.timeout(90_000) })
  if (response.status !== 200) throw new Error(`Account menu fixture returned HTTP ${response.status}`)
  await response.arrayBuffer()
  process.stdout.write(`Account menu fixture ready in ${Date.now() - start}ms\n`)
}
