import { expect, type Page, type TestInfo } from '@playwright/test'
import { teacherWeekDates } from '../../src/lib/teacher-week'

export async function verifyTodayWeek(page: Page, info: TestInfo) {
  const today = '2026-12-30'
  const userId = '11111111-1111-4111-8111-111111111111'
  await page.clock.setFixedTime(new Date('2026-12-30T15:30:00Z'))
  await page.addInitScript(theme => localStorage.setItem('theme', theme), info.project.metadata.theme as string)
  await page.route('**/api/**', route => {
    const url = new URL(route.request().url())
    if (route.request().method() !== 'GET') return route.abort()
    if (url.pathname === '/api/auth/me') return route.fulfill({ json: { user: { id: userId, role: 'teacher', email: 'teacher@example.invalid' } } })
    if (url.pathname !== '/api/teacher/today/week') return route.fulfill({ json: {} })
    const start = url.searchParams.get('start')!
    const rooms = ['P3 ICS3C', 'P3 ICS3U', 'P5 ICS3U'].map((title, i) => ({
      title, id: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa' + i, theme: 'teal', tabs: ['calendar'],
      start_date: null, end_date: null, partial: false,
      days: teacherWeekDates(start).map((date, index) => ({
        date, classDay: index % 7 < 6, lesson: index % 7 < 6 ? 'Loops ' + date : null,
        assignments: [],
        tests: i === 1 && date === '2027-01-01'
          ? [{ id: '33333333-3333-4333-8333-333333333333', title: 'Loops', test_date: date, status: 'draft' }]
          : [],
      })),
    }))
    return route.fulfill({ json: { start, rooms, partial: false, limited: false } })
  })
  await page.goto('/e2e-fixtures/classroom-home?state=split-attendance')
  const button = (name: string) => page.getByRole('button', { name, exact: true })
  // Week is already visible in the server HTML. Wait for the shell's
  // client-only menu relationship before sending the one navigation click.
  await expect(button('User menu')).toHaveAttribute('id', /.+-trigger$/)
  await button('Week').click()
  const toolbar = page.locator('.teacher-week-toolbar')
  const jump = (date: string) => button('Jump to ' + date)
  if (!info.project.use.isMobile) {
    await expect(page.getByRole('heading', { name: 'Dec 27–Jan 9' })).toBeVisible()
    await expect(page.getByRole('region', { name: 'Next week' })).toBeVisible()
    await expect(jump('Wed Dec 30')).not.toBeVisible()
    await expect(page.locator('[data-calendar-date="' + today + '"]')).toHaveCount(3)
    await page.setViewportSize({ width: 768, height: 900 })
    const current = page.locator('.teacher-week-heading[aria-current="date"]')
    await expect(current).toMatchAriaSnapshot(`- text: Today · Wed 30`)
    await toolbar.getByRole('button', { name: 'Today' }).click()
    await button('Next week').focus()
    await page.setViewportSize({ width: 390, height: 844 })
    await expect(page.getByRole('region', { name: 'Wed Dec 30' })).toBeVisible()
    await expect(button('Next week')).toBeFocused({ timeout: 2000 })
    // The same protection must survive a delayed response that remounts the agenda.
    await page.setViewportSize({ width: 900, height: 768 })
    await button('Next week').click()
    await expect(page.getByRole('heading', { name: 'Jan 3–16' })).toBeVisible()
    await expect(page.getByRole('region', { name: 'Next week' })).toBeVisible()
    let release!: () => void
    const wait = new Promise<void>(resolve => { release = resolve })
    await page.route('**/api/teacher/today/week?start=2026-12-27', async route => {
      await wait
      await route.fallback()
    })
    try {
      await toolbar.getByRole('button', { name: 'Today' }).click()
      await expect(page.getByText('Loading week…')).toBeVisible()
      await button('Next week').focus()
      await page.setViewportSize({ width: 390, height: 844 })
    } finally {
      release()
    }
    await expect(page.getByRole('region', { name: 'Wed Dec 30' })).toBeVisible()
    await expect(button('Next week')).toBeFocused({ timeout: 2000 })
    return
  }
  const aligned = async (date: string) => {
    const region = page.getByRole('region', { name: date, exact: true })
    await expect(region).toBeInViewport({ ratio: 1 })
    await expect.poll(async () => {
      const bar = (await toolbar.boundingBox())!
      const day = (await region.boundingBox())!
      const header = (await page.getByRole('banner').boundingBox())!
      const gap = day.y - (bar.y + bar.height)
      return bar.y >= header.y + header.height - 1 && gap >= 0 && gap <= 16
    }).toBe(true)
  }
  await aligned('Wed Dec 30')
  await expect(jump('Wed Dec 30')).toHaveAttribute('aria-current', 'date')
  await expect(jump('Sat Jan 2')).toHaveCount(0)
  await jump('Fri Jan 1').press('Enter')
  await aligned('Fri Jan 1')
  await expect(page.getByRole('region', { name: 'Fri Jan 1' })).toBeFocused()
  await page.keyboard.press('Shift+Tab')
  const focused = page.locator(':focus')
  await expect(focused).toHaveText('Loops 2026-12-31')
  const bar = (await toolbar.boundingBox())!
  expect((await focused.boundingBox())!.y).toBeGreaterThanOrEqual(bar.y + bar.height)
  await toolbar.getByRole('button', { name: 'Today' }).tap()
  await aligned('Wed Dec 30')
  await button('Next week').tap()
  await expect(jump('Mon Jan 4')).toBeVisible()
  await toolbar.getByRole('button', { name: 'Today' }).tap()
  await aligned('Wed Dec 30')
  await jump('Fri Jan 1').tap()
  await button('Test: Loops [Draft]').tap()
  const dialog = page.getByRole('dialog', { name: 'Move date' })
  await expect(dialog).toContainText('P3 ICS3U')
  await expect(dialog.getByLabel('Test date')).toHaveValue('2027-01-01')
  await expect(page.getByRole('tooltip', { includeHidden: true })).toHaveCount(0)
  await page.keyboard.press('Escape')
  await expect(dialog).not.toBeVisible()
  await page.setViewportSize({ width: 320, height: 640 })
  await button('More').tap()
  await page.getByRole('menuitemcheckbox', { name: 'Show empty weekends' }).tap()
  await expect(jump('Sat Jan 2')).toBeInViewport({ ratio: 1 })
  await jump('Thu Dec 31').tap()
  await aligned('Thu Dec 31')
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(320)
}
