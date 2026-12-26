/** Local only. Regenerate the illustrative desktop captures used by Pattern Lab. */
import { chromium, expect, type Page } from '@playwright/test'
import { cp, mkdtemp } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { LONG_ROSTER_SIZE, mockLongTeacherTable, mockTableShellReads, TABLE_CLASSROOM_ID } from '../helpers/teacher-student-tables'

const ready: Record<string, string> = {
  classrooms: 'Health for Life',
  daily: 'Set attendance hours',
  assignments: 'Long roster assignment',
  tests: 'Long roster test',
  blueprint: 'No Blueprint Version linked',
  gradebook: 'Alpha01',
  calendar: 'Today',
  resources: 'Field observations',
  announcements: 'No announcements yet',
  roster: 'Alpha01',
  settings: 'Classroom name',
}
const date = '2026-10-05'
async function mockScreens(page: Page) {
  await mockTableShellReads(page)
  for (const table of ['gradebook', 'assignment', 'test'] as const) {
    await mockLongTeacherTable(page, table, TABLE_CLASSROOM_ID)
  }
  const data: Record<string, unknown> = {
    'tests/summary': { tests: [] },
    'paper/review': { has_paper: false, enabled: false },
    surveys: { surveys: [] },
    'class-days': { class_days: [{ id: 'day', classroom_id: TABLE_CLASSROOM_ID, date, prompt_text: 'What is your plan today?', is_class_day: true }] },
    'course-guide': { guide: {
      classroom: { title: 'Environmental science' },
      visibility: { overview: true, resources: false, assignments: true, tests: true },
      overviewMarkdown: '## Field observations\n\nRecord what you see near the river. Compare your notes with a partner.\n\n## Weekly reflections\n\nChoose one observation and explain what changed since your last visit.',
      resourcesContent: null,
      assignments: [{ key: 'reflection', title: 'Field journal' }],
      tests: [{ key: 'check', title: 'Knowledge check' }],
    } },
    'authoring-guidance': { context: null },
    'log-summary': { summary_status: 'no_logs', summary: null },
    'attendance/policy': { policy: null },
    'attendance/session': {
      classroomId: TABLE_CLASSROOM_ID, classDate: date, integration: 'not_configured',
      session: { state: 'not_scheduled', opensAt: null, closesAt: null, sessionStartsAt: null, sessionEndsAt: null,
        presentThroughAt: null, absentAt: null, revision: null, pendingCommand: false, commandFailed: false },
      sync: { state: 'unavailable', confirmedAt: null }, students: [],
    },
    logs: { logs: Array.from({ length: LONG_ROSTER_SIZE }, (_, i) => ({
      student_id: '40000000-0000-4000-8000-' + String(i + 1).padStart(12, '0'),
      student_email: 'student' + (i + 1) + '@example.invalid',
      student_first_name: 'Student ' + String(i + 1).padStart(2, '0'),
      student_last_name: 'Alpha' + String(i + 1).padStart(2, '0'), entry: null, history_preview: [],
    })) },
  }
  await page.route('**/api/**', route => {
    if (route.request().method() !== 'GET') return route.abort()
    const path = new URL(route.request().url()).pathname
    if (path.endsWith('/auth/me') && page.url().includes('/classroom-home')) {
      return route.fulfill({ json: { user: { id: '11111111-1111-4111-8111-111111111111', email: 'teacher@example.invalid', role: 'teacher' } } })
    }
    const key = Object.keys(data).find(name => path.endsWith('/' + name))
    return key ? route.fulfill({ json: data[key] }) : route.fallback()
  })
}

async function capture() {
  const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH })
  try {
    const output = await mkdtemp(join(tmpdir(), 'pika-screens-'))
    const page = await browser.newPage({
      baseURL: 'http://127.0.0.1:' + (process.env.PORT ?? '3000'), viewport: { width: 1360, height: 850 },
      reducedMotion: 'reduce', colorScheme: 'light', timezoneId: 'America/Toronto',
    })
    await page.clock.setFixedTime(new Date(date + 'T16:00:00Z'))
    await mockScreens(page)
    await page.route('https://**', route => route.abort())
    const errors: string[] = []
    page.on('pageerror', error => errors.push(error.message))
    async function save(name: string) {
      await expect(page.locator('body')).toContainText(ready[name] ?? 'Alpha01', { timeout: 30000 })
      // The server-rendered home title can be visible before CSS and hydration.
      await expect(page.locator('body')).toContainText('Dark mode', { timeout: 30000 })
      await page.evaluate(() => document.fonts.ready)
      await page.waitForLoadState('networkidle')
      expect(page.url()).not.toContain('/login')
      console.log('Capturing', name)
      expect(errors).toEqual([])
      await page.screenshot({ path: output + '/' + name + '.jpg', quality: 85, animations: 'disabled' })
    }
    for (const tab of Object.keys(ready)) {
      const path = tab === 'classrooms' ? 'classroom-home?role=teacher' : 'teacher-student-tables?role=teacher&tab=' + tab + '&calendarTerm=true'
      await page.goto('/e2e-fixtures/' + path, { timeout: 90000 })
      await save(tab)
      if (tab === 'assignments' || tab === 'tests') {
        await page.getByText(tab === 'assignments' ? 'Long roster assignment' : 'Long roster test', { exact: true }).first().click()
        await expect(page.getByText(tab === 'tests' ? 'Student 01 Alpha01' : 'Alpha01', { exact: true }).first()).toBeVisible()
        await save(tab + '-grading')
        if (tab === 'assignments') {
          await page.getByRole('button', { name: 'Change assignment layout: Student table' }).click()
          await expect(page.getByRole('button', { name: 'Change assignment layout: Individual student' })).toBeVisible()
          await expect(page.getByText(/I compared my field notes/).first()).toBeVisible()
          await save('assignments-individual')
        }
      }
    }
    await cp(output, 'src/app/__ui/teacher-references', { recursive: true })
  } finally {
    await browser.close()
  }
}
void capture()
