import type { FullConfig } from '@playwright/test'

const fixtures = new Map([
  ['calendar', '/e2e-fixtures/teacher-student-tables?role=teacher&tab=calendar&calendarTerm=true'],
  ['daily', '/e2e-fixtures/teacher-student-tables?role=student&tab=today'],
  ['classDays', '/api/classrooms/00000000-0000-4000-8000-000000000000/class-days'],
  ['menu', '/e2e-fixtures/teacher-student-tables?role=teacher&tab=assignments'],
  ['grades', '/e2e-fixtures/teacher-student-tables?role=student&grades=true&tab=grades'],
  ['settings', '/e2e-fixtures/teacher-classroom-access?copyOwner=true'],
])

// Compile only the selected routes before concurrent workers start.
// Browser navigation, storage and authentication stay independent.
export default async function warmBrowserFixtures(config: FullConfig) {
  const base = new URL(config.projects[0].use.baseURL ?? '')
  if (base.protocol !== 'http:' || !['localhost', '127.0.0.1', '[::1]'].includes(base.hostname)) {
    throw new Error('Browser fixture warmup requires a loopback HTTP server')
  }
  for (const key of (process.env.PIKA_WARM_BROWSER_FIXTURES ?? '').split(',')) {
    const path = fixtures.get(key)
    if (!path) throw new Error('Unknown browser fixture')
    const start = Date.now()
    // Next handles OPTIONS without invoking the authenticated class-days GET.
    // The real student request still reads and validates the seeded schedule.
    const options = key === 'classDays'
    const response = await fetch(new URL(path, base), {
      method: options ? 'OPTIONS' : 'GET', redirect: 'error', signal: AbortSignal.timeout(90_000),
    })
    if (response.status !== (options ? 204 : 200)) throw new Error(`${key} fixture returned HTTP ${response.status}`)
    await response.arrayBuffer()
    process.stdout.write(`${key} fixture ready in ${Date.now() - start}ms\n`)
  }
}
