/** Refresh the student screen guide against a local development server only. */
import { chromium, expect, type Page } from '@playwright/test'
import { cp, mkdtemp } from 'node:fs/promises'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { mockTableShellReads, TABLE_CLASSROOM_ID as classroomId } from '../helpers/teacher-student-tables'
import snapshot from '../fixtures/pal/snapshot.json'

const stamp = '2026-10-05T15:00:00Z'
const ready: Record<string, string> = {
  classrooms: 'ICS4U — Computer Science',
  today: 'Recorded the river temperature',
  assignments: 'Field notebook and river observation guide',
  tests: 'Ready to start',
  grades: 'Practice observation on the riverbank',
  calendar: 'Due: Field study reflection',
  resources: 'Field observations',
  announcements: 'Bring your notebook',
  achievements: 'Week 1',
}

async function mockStudent(page: Page, daily: boolean) {
  // Daily renders the Toronto date on the server, so keep the browser on the same day.
  const clock = daily ? new Date() : new Date('2026-10-05T16:00:00Z')
  const day = (offset: number) => new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Toronto' })
    .format(new Date(clock.valueOf() - offset * 86400000))
  await page.clock.setFixedTime(clock)
  await mockTableShellReads(page, 'student')
  await page.route('https://**', route => route.abort())
  const data: Record<string, unknown> = {
    'class-days': { class_days: [0, 1, 2].map(i => ({
      id: 'day' + i, classroom_id: classroomId, date: day(i), is_class_day: true, prompt_text: null,
    })) },
    entries: { entries: [{
      id: 'log', classroom_id: classroomId, date: day(1), created_at: stamp, updated_at: stamp,
      text: 'Recorded the river temperature and compared results.',
    }] },
    'gradebook-items': { items: [] },
    surveys: { surveys: [] },
    materials: { materials: [{
      id: 'river', title: 'Field notebook and river observation guide', published_at: stamp, created_at: stamp,
    }] },
    assignments: { assignments: [{
      id: 'field', classroom_id: classroomId, gradebook_code: 'A1', status: 'in_progress',
      title: 'Field study reflection on the water quality of the river', created_at: stamp, published_at: stamp,
      due_at: '2026-10-07T15:00:00Z', is_draft: false, position: 0,
    }] },
    tests: { tests: [{
      id: 'water', classroom_id: classroomId, gradebook_code: 'T1', assessment_type: 'test', documents: [],
      title: 'Water quality check and ecosystem relationships', status: 'active', student_status: 'not_started',
      effective_access: 'open', created_at: stamp, questions_count: 5,
    }] },
    grades: { currentPercent: 84, items: [
      { id: 'a', title: 'River ecosystems and the effects of seasonal changes', kind: 'Test',
        earned: 18, possible: 20, percent: 90, included: true, href: '?tab=tests' },
      { id: 'b', title: 'Field journal', kind: 'Classwork',
        earned: 24, possible: 30, percent: 80, included: true, href: '?tab=assignments' },
      { id: 'c', title: 'Practice observation on the riverbank', kind: 'Gradebook item',
        earned: 9, possible: 10, percent: 90, included: false, isZeroWeight: true, href: null },
    ] },
    'course-guide': { guide: {
      classroom: { title: 'Environmental science' },
      visibility: { overview: true, resources: false, assignments: true, tests: true },
      overviewMarkdown: '## Field observations\n\nRecord what you see near the river. Compare your notes with a partner.',
      resourcesContent: null, assignments: [{ key: 'field', title: 'Field study reflection' }],
      tests: [{ key: 'water', title: 'Water quality check' }],
    } },
    announcements: { announcements: [{
      id: 'a', classroom_id: classroomId, updated_at: stamp, created_at: stamp, published_at: stamp,
      title: 'Field trip on Friday — meet at the west entrance', content: 'Bring your notebook and a water bottle.',
    }] },
  }
  await page.route('**/api/**', route => {
    const path = new URL(route.request().url()).pathname
    if (path.endsWith('/announcements') && route.request().method() === 'POST') {
      return route.fulfill({ json: { success: true, marked: 1 } })
    }
    if (route.request().method() !== 'GET') return route.abort()
    if (path.endsWith('/auth/me') && page.url().includes('/classroom-home')) {
      return route.fulfill({ json: { user: {
        id: '11111111-1111-4111-8111-111111111111', email: 'student@example.invalid', role: 'student',
      } } })
    }
    const key = path.split('/').at(-1) ?? ''
    return Object.hasOwn(data, key) ? route.fulfill({ json: data[key] }) : route.fallback()
  })
  await page.route('**/api/student/pal/classroom-visit', route => route.fulfill({ json: { status: 'recorded' } }))
  await page.route('**/api/student/pal/read-token', route => {
    const key = route.request().postDataJSON().scopeKey
    return route.fulfill({ json: { token: key, scope_key: key, expires_at: new Date(clock.valueOf() + 300000).toISOString() } })
  })
  await page.route('**/api/v1/learner/**', route => route.fulfill({ json: snapshot }))
  for (const asset of ['badge-checkin-7-day-v1.png', 'badge-first-classroom-login-v1.png']) {
    await page.route('**/assets/badges/' + asset, route => route.fulfill({ path: 'e2e/fixtures/pal/' + asset }))
  }
}

async function capture() {
  const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH })
  try {
    const output = await mkdtemp(join(tmpdir(), 'pika-student-'))
    console.log('Capturing in', output)
    for (const [tab, label] of Object.entries(ready)) {
      const page = await browser.newPage({
        baseURL: 'http://127.0.0.1:' + (process.env.PORT ?? '3000'), viewport: { width: 1360, height: 850 },
        reducedMotion: 'reduce', colorScheme: 'light', timezoneId: 'America/Toronto',
      })
      const errors: string[] = []
      page.on('pageerror', error => errors.push(error.message))
      await mockStudent(page, tab === 'today')
      const path = tab === 'achievements' ? 'pal-classroom'
        : tab === 'classrooms' ? 'classroom-home?role=student'
          : 'teacher-student-tables?role=student&grades=true&calendarTerm=true&tab=' + tab
      await page.goto('/e2e-fixtures/' + path, { timeout: 90000 })
      await expect(page.locator('body')).toContainText(label, { timeout: 30000 })
      await page.waitForLoadState('networkidle')
      await page.evaluate(() => document.fonts.ready)
      expect(errors).toEqual([])
      const surface = tab === 'achievements' ? page.getByRole('region', { name: 'Achievements' }) : page
      await surface.screenshot({ path: join(output, tab + '.jpg'), quality: 85, animations: 'disabled' })
      console.log(tab)
      await page.close()
    }
    await cp(output, 'src/app/__ui/student-references', { recursive: true })
  } finally {
    await browser.close()
  }
}
void capture()
