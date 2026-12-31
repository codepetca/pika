import { expect, type Page, type TestInfo } from '@playwright/test'
import type { FollowUpDetails } from '../../src/lib/teacher-follow-up'

export async function verifyTodayFollowUp(page: Page, info: TestInfo) {
  const teacher = { id: '11111111-1111-4111-8111-111111111111', role: 'teacher', email: 'teacher@example.invalid' }
  const classrooms = [{ id: 'p3', title: 'P3 ICS3U' }, { id: 'p5', title: 'P5 ICS3U' }]
  const work = { id: 'lab', title: 'Loop lab', due_at: '2026-12-20T16:00:00Z' }
  const first = {
    enrollmentId: 'alex3', classroomId: 'p3', studentId: 'alex', firstName: 'Alex', lastName: 'Allen',
    reasons: ['missing' as const], missing: [work], missed: [], finalPercent: null, guardianAvailable: false, lastContact: null,
  }
  const details: FollowUpDetails = {
    classrooms,
    enrollments: [
      first,
      { ...first, enrollmentId: 'maya3', studentId: 'maya', firstName: 'Maya', lastName: 'Chen',
        reasons: ['missing', 'below60'], finalPercent: 56 },
      { ...first, enrollmentId: 'maya5', classroomId: 'p5', studentId: 'maya', firstName: 'Maya', lastName: 'Chen',
        reasons: ['missed'], missing: [], missed: [{ id: 'test', title: 'Loops test' }] },
      { ...first, enrollmentId: 'sam3', studentId: 'sam', firstName: 'Sam', lastName: 'Rivera',
        lastContact: { contacted_at: '2026-12-29T12:00:00Z', audience: 'student' } },
    ],
  }
  await page.clock.setFixedTime(new Date('2026-12-30T15:30:00Z'))
  await page.addInitScript(theme => localStorage.setItem('theme', theme), info.project.metadata.theme as string)
  await page.route('**/api/**', route => {
    const url = new URL(route.request().url())
    if (url.pathname === '/api/auth/me') return route.fulfill({ json: { user: teacher } })
    if (url.pathname !== '/api/teacher/today/follow-up') return route.fulfill({ json: {} })
    if (route.request().method() === 'GET') return route.fulfill({ json: { count: 3, drafts: [] } })
    if (route.request().postDataJSON().action === 'details') return route.fulfill({ json: details })
    if (route.request().postDataJSON().action === 'prepare') {
      return route.fulfill({ json: {
        targets: ['alex3', 'maya3'].map(enrollmentId => ({ enrollmentId, binding: enrollmentId })),
        addresses: ['alex@example.invalid', 'maya@example.invalid'],
      } })
    }
    return route.abort()
  })
  await page.goto('/e2e-fixtures/classroom-home?state=follow-up')
  await page.getByRole('button', { name: 'Follow up 3 students' }).click()
  const dialog = page.getByRole('dialog')
  await expect(dialog.getByRole('heading', { name: 'Multiple concerns (1)' })).toBeVisible()
  const boxes = dialog.getByRole('checkbox')
  await expect(boxes).toHaveCount(4)
  await expect(boxes.nth(1)).toHaveAccessibleName('Select Maya Chen')
  await expect(boxes.last()).toHaveAccessibleName('Select Sam Rivera')
  if (info.project.use.isMobile) await page.setViewportSize({ width: 320, height: 640 })
  const filters = dialog.getByRole('group', { name: 'Reasons' })
  for (const label of ['All 3', 'Missing work 3', 'Missed tests 1', 'Below 60% 1']) {
    const button = filters.getByRole('button', { name: label })
    await expect(button).toBeInViewport({ ratio: 1 })
    expect(await button.evaluate(el => el.scrollWidth <= el.clientWidth && el.getBoundingClientRect().height >= 44)).toBe(true)
  }
  await boxes.first().check()
  await expect(dialog.getByText('2 selected')).toBeVisible()
  await expect(boxes.last()).not.toBeChecked()
  await dialog.getByRole('combobox', { name: 'Classroom' }).selectOption('p3')
  await expect(dialog.getByText('0 selected')).toBeVisible()
  await expect(filters.getByRole('button', { name: 'Missed tests 0' })).toBeVisible()
  const maya = dialog.getByRole('button', { name: /Maya Chen/ })
  await expect(maya).not.toContainText('P3 ICS3U')
  await expect(maya).not.toContainText('Missed test')
  await maya.press('Enter')
  await expect(dialog.getByText('Loop lab')).toBeVisible()
  await expect(dialog.getByText('Loops test')).toHaveCount(0)
  await dialog.getByRole('button', { name: 'Back' }).click()
  await expect(dialog.getByRole('combobox', { name: 'Classroom' })).toHaveValue('p3')
  await filters.getByRole('button', { name: 'Missed tests 0' }).click()
  await expect(dialog.getByText('No students need follow up in this view.')).toBeVisible()
  await expect(dialog.getByRole('button', { name: 'Prepare email' })).toBeDisabled()
  await filters.getByRole('button', { name: 'Missing work 3' }).click()
  await boxes.first().check()
  await dialog.getByRole('button', { name: 'Prepare email' }).click()
  await page.evaluate(() => Object.defineProperty(navigator, 'clipboard', {
    value: { writeText: async () => {} }, configurable: true,
  }))
  const bcc = dialog.getByRole('button', { name: /^Cop(y|ied|ying) BCC$/ })
  const subject = dialog.getByRole('button', { name: /^Cop(y|ied|ying) subject$/ })
  const message = dialog.getByRole('button', { name: 'Copy message' })
  await expect(bcc).toHaveAccessibleDescription('Next to copy')
  await bcc.press('Enter')
  await expect(bcc).toHaveAccessibleName('Copied BCC')
  await expect(bcc).toBeFocused()
  await subject.click()
  await expect(message).toHaveAccessibleDescription('Next to copy')
  await dialog.getByRole('textbox', { name: 'Subject' }).fill('New subject')
  await expect(subject).toHaveAccessibleDescription('Next to copy')
  await expect(bcc).toHaveAccessibleName('Copied BCC')
  for (const button of [bcc, subject, message, dialog.getByRole('button', { name: 'Save draft' })]) {
    await expect(button).toBeInViewport({ ratio: 1 })
  }
  expect(await dialog.evaluate(el => el.scrollWidth <= el.clientWidth)).toBe(true)
  await page.evaluate(() => Object.defineProperty(navigator, 'clipboard', {
    value: { writeText: async () => { throw new Error('Unavailable') } }, configurable: true,
  }))
  await bcc.press('Enter')
  const fallback = dialog.getByLabel('Copy manually')
  await expect(fallback).toBeFocused()
  await expect(fallback).toHaveAccessibleDescription(/paste into BCC/i)
  expect(await page.evaluate(() => window.getSelection()?.toString())).toBe('alex@example.invalid; maya@example.invalid')
  await expect(bcc).toHaveAccessibleName('Copy BCC')
}
