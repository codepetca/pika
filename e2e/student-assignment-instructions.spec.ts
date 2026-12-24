import { expect, test } from '@playwright/test'
import { mockTableShellReads, TABLE_CLASSROOM_ID } from './helpers/teacher-student-tables'

for (const width of [1152, 390, 320]) {
  test(`student can read, write and check attachments in one workspace at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: width === 320 ? 640 : 844 })
    await mockTableShellReads(page, 'student')
    const id = '30000000-0000-4000-8000-000000000014'
    const assignment = {
      id, classroom_id: TABLE_CLASSROOM_ID, title: 'Microclimates in the schoolyard',
      gradebook_code: 'A1', due_at: '2026-12-25T04:59:00Z',
      instructions_markdown: 'Compare **sun and shade**.\n\n' + 'Record the temperature at noon.\n\n'.repeat(24) + 'Explain the difference.',
      doc: null,
    }
    const requirements = ['Sunny site', 'Shaded site'].map((label, position) => ({
      id: String(position), label, position, type: 'image', required: true,
    }))
    await page.route('**/api/student/assignments?*', route => route.fulfill({ json: { assignments: [assignment] } }))
    const url = `**/api/assignment-docs/${id}`
    await page.route(url, route => {
      if (route.request().method() === 'PATCH') {
        return route.fulfill({ json: { doc: { id: 'doc', content: route.request().postDataJSON().content, updated_at: new Date().toISOString() } } })
      }
      return route.fulfill({ json: { assignment, doc: null, submission_requirements: requirements, submission_artifacts: [] } })
    })
    await page.route(`${url}/artifacts/*`, route => route.fulfill({ json: { artifact: {
      type: 'image', requirement_id: route.request().url().split('/').pop(),
      storage_path: 'site.png', validation_status: 'valid',
    } } }))
    await page.goto(`/e2e-fixtures/teacher-student-tables?role=student&tab=assignments&assignmentId=${id}`)
    const instructions = page.getByRole('button', { name: 'Instructions', exact: true })
    const editor = page.getByRole('textbox', { name: 'Rich text editor' })
    const submit = page.getByRole('button', { name: 'Submit', exact: true })
    await expect(instructions).toHaveAttribute('aria-expanded', 'true')
    await expect(page.getByRole('dialog')).toHaveCount(0)
    await expect(page.getByText('Due Thu, Dec 24 at 11:59 PM')).toBeVisible()
    await expect(page.getByText('sun and shade')).toBeVisible()
    await page.getByText('Explain the difference.').scrollIntoViewIfNeeded()
    await expect(submit).toBeInViewport()
    await instructions.press('Enter')
    await expect(page.getByText('sun and shade')).toBeHidden()
    await editor.fill('The sunny site was warmer.')
    await instructions.press('Space')
    await expect(page.getByText('sun and shade')).toBeVisible()
    await instructions.click()
    const file = { name: 'site.png', mimeType: 'image/png', buffer: Buffer.from('fixture') }
    await page.getByLabel('Upload Shaded site').setInputFiles(file)
    await expect(page.getByText('1 of 2 added')).toBeVisible()
    await expect(page.getByRole('button', { name: /Turn in/ })).toHaveCount(0)
    await page.getByLabel('Upload Sunny site').setInputFiles(file)
    const checklist = page.getByRole('button', { name: /Turn in.*2 of 2 added/ })
    await expect(checklist).toHaveAttribute('aria-expanded', 'true')
    await expect(submit).toHaveClass(/bg-primary-solid/)
    await checklist.press('Enter')
    await expect(page.getByText('Sunny site', { exact: true })).toBeHidden()
    await page.getByRole('button', { name: 'Show history' }).click()
    await expect(page.getByText('Version history', { exact: true }).filter({ visible: true })).toBeInViewport()
    await page.getByRole('button', { name: 'Hide history' }).click()
    await checklist.click()
    await expect(page.getByText('Sunny site', { exact: true })).toBeVisible()
    await expect(editor).toContainText('The sunny site was warmer.')
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width)
  })
}
