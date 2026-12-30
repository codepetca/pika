import { expect, type Page, type TestInfo } from '@playwright/test'
import { DEFAULT_MANUAL_ATTENDANCE_SETTINGS } from '../../src/lib/manual-attendance'

// Exercise Today and its real attendance controllers. All data stays in the browser.
export async function verifySplitAttendance(page: Page, info: TestInfo) {
  const teacherId = '11111111-1111-4111-8111-111111111111'
  const roomIds = ['aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb']
  const date = '2026-12-30'
  const writes: { classroom_id: string; student_ids: string[]; status: string }[] = []
  const rooms = roomIds.map((id, i) => Array.from({ length: 14 }, (_, row) => ({
    id: id.slice(0, -2) + String(row + 1).padStart(2, '0'),
    firstName: i ? 'University' : 'College', lastName: String(row + 1).padStart(2, '0'), hasLog: false,
  })))
  await page.clock.setFixedTime(new Date('2026-12-30T15:30:00Z'))
  await page.addInitScript(theme => localStorage.setItem('theme', theme), info.project.metadata.theme as string)
  await page.route('**/api/**', async route => {
    const request = route.request()
    const url = new URL(request.url())
    const reply = (json: unknown) => route.fulfill({ json })
    if (request.method() === 'POST' && url.pathname === '/api/teacher/manual-attendance') {
      writes.push(request.postDataJSON())
      return reply({ ok: true })
    }
    if (request.method() !== 'GET') return route.abort()
    const classroomId = url.searchParams.get('classroom_id') ?? ''
    const membershipVersion = 'split-' + classroomId
    switch (url.pathname) {
      case '/api/auth/me':
        return reply({ user: { id: teacherId, role: 'teacher', email: 'teacher@example.invalid' } })
      case '/api/teacher/today/timetable':
        return reply({ revision: '1'.repeat(64), config: { periods: [
          { name: 'Period 3', roomIds, regular: { start: '10:15', end: '11:30' }, short: null },
        ], override: null } })
      case '/api/teacher/today/roster':
        return reply({ classroomId, date, teacherId, membershipVersion, mode: 'manual', students: rooms[roomIds.indexOf(classroomId)] })
      case '/api/teacher/manual-attendance':
        return reply({
          classroomId, classDate: date, membershipVersion, settings: DEFAULT_MANUAL_ATTENDANCE_SETTINGS,
          overrides: writes.filter(write => write.classroom_id === classroomId)
            .map(write => ({ studentId: write.student_ids[0], status: write.status })),
        })
      default:
        return reply({})
    }
  })
  await page.goto('/e2e-fixtures/classroom-home?state=split-attendance')
  const button = (name: string) => page.getByRole('button', { name, exact: true })
  await button('Attendance').click()
  const first = button('Jump to P3 ICS3C, 14 unmarked')
  const second = button('Jump to P3 ICS3U, 14 unmarked')
  await expect(first).toHaveAttribute('aria-current', 'location')
  await expect(second).toBeVisible()
  await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight))
  await expect(second).toHaveAttribute('aria-current', 'location')
  const roster = page.locator('#today-roster-' + roomIds[1])
  await expect(button('Done')).toBeInViewport({ ratio: 1 })
  await expect(roster.getByRole('link', { name: 'P3 ICS3U', exact: true })).toBeInViewport({ ratio: 1 })
  for (const status of ['present', 'late', 'absent']) {
    const label = roster.getByText(status[0].toUpperCase() + ' 0', { exact: true })
    const mark = button('Mark University 14 ' + status)
    await expect(label).toBeInViewport({ ratio: 1 })
    await expect(mark).toBeInViewport({ ratio: 1 })
    const a = (await label.boundingBox())!
    const b = (await mark.boundingBox())!
    expect(Math.abs(a.x + a.width / 2 - b.x - b.width / 2)).toBeLessThan(1)
    expect(b.width).toBeGreaterThanOrEqual(44)
  }
  await button('Mark University 14 late').click()
  const updated = button('Jump to P3 ICS3U, 13 unmarked')
  await expect(updated).toBeVisible()
  await expect(first).toBeVisible()
  await expect(roster.getByText('L 1', { exact: true })).toBeVisible()
  expect(writes).toEqual([{ classroom_id: roomIds[1], date, student_ids: [rooms[1][13].id], status: 'late' }])
  await first.click()
  await expect(page.getByRole('link', { name: 'P3 ICS3C', exact: true })).toBeFocused()
  await expect(button('Mark College 01 late')).toBeInViewport({ ratio: 1 })
  await updated.press('Enter')
  await expect(roster.getByRole('link', { name: 'P3 ICS3U', exact: true })).toBeFocused()
  if (info.project.use.isMobile) {
    await page.setViewportSize({ width: 320, height: 640 })
    for (const control of [first, updated, button('Done')]) {
      await expect(control).toBeInViewport({ ratio: 1 })
    }
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(320)
  }
  // Tab can leave a control technically in the viewport but under a sticky bar.
  await updated.press('Enter')
  await page.keyboard.press('Shift+Tab')
  const previous = button('Mark College 14 absent')
  await expect(previous).toBeFocused()
  await expect.poll(() => previous.evaluate(el => {
    const { x, y, width, height } = el.getBoundingClientRect()
    return el.contains(document.elementFromPoint(x + width / 2, y + height / 2))
  })).toBe(true)
  await expect(first).toHaveAttribute('aria-current', 'location')
  await button('Done').click()
  await expect(button('P3 ICS3U: 13 unmarked')).toBeVisible()
  await expect(page.getByRole('group', { name: 'Jump to classroom' })).toHaveCount(0)
}
