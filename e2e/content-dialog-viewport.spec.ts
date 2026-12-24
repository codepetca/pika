/**
 * ContentDialog Viewport Constraint E2E Test
 *
 * Verifies that ContentDialog stays within viewport bounds when content
 * is tall or the viewport is small. Tests the fix for issue #265.
 */
import { test, expect, type Page } from '@playwright/test'

// Students now read instructions inline. Exercise ContentDialog through the
// teacher's real read-only preview with enough content to force scrolling.
async function openInstructionsModal(page: Page) {
  await page.route('**/api/**', route => route.fulfill({ json: { provenance: null } }))
  await page.goto('/e2e-fixtures/teacher-assignment-preview')
  await page.getByRole('button', { name: 'Edit fixture assignment' }).click()
  const owner = page.getByRole('dialog', { name: 'Edit Draft' })
  const editor = owner.getByRole('textbox', { name: 'Instructions', exact: true })
  await expect(editor).toContainText('Read the field guide.')
  await editor.click()
  await page.keyboard.press('ControlOrMeta+End')
  await page.keyboard.insertText(' Record a measurement and explain your observations.'.repeat(80))
  await owner.getByRole('button', { name: 'Preview', exact: true }).click()
  const modal = page.getByRole('dialog', { name: 'Instructions', exact: true })
  await expect(modal).toContainText('Record a measurement')
  return modal
}

test.describe('ContentDialog viewport constraints', () => {

  test('modal stays within viewport on small screen with long content', async ({ page }) => {
    // Use a constrained viewport - wide enough for desktop nav, short to test height constraint
    await page.setViewportSize({ width: 1024, height: 500 })

    const modal = await openInstructionsModal(page)

    // Get viewport and modal dimensions
    const viewport = page.viewportSize()!
    const modalBox = await modal.boundingBox()

    expect(modalBox).not.toBeNull()
    if (modalBox) {
      // Modal should not extend beyond viewport (with some padding tolerance)
      const maxAllowedHeight = viewport.height * 0.9 // 85vh + some tolerance
      const maxAllowedWidth = viewport.width * 0.95 // 90vw + some tolerance

      expect(modalBox.height).toBeLessThanOrEqual(maxAllowedHeight)
      expect(modalBox.width).toBeLessThanOrEqual(maxAllowedWidth)

      // Modal should be fully visible (not cut off at edges)
      expect(modalBox.y).toBeGreaterThanOrEqual(0)
      expect(modalBox.x).toBeGreaterThanOrEqual(0)
      expect(modalBox.y + modalBox.height).toBeLessThanOrEqual(viewport.height)
      expect(modalBox.x + modalBox.width).toBeLessThanOrEqual(viewport.width)
    }
  })

  test('modal content is scrollable when it exceeds available height', async ({ page }) => {
    // Constrained height viewport to force scrolling
    await page.setViewportSize({ width: 1024, height: 400 })

    const modal = await openInstructionsModal(page)

    // Find the scrollable content area (has overflow-y-auto class)
    const contentArea = modal.locator('.overflow-y-auto').first()
    await expect(contentArea).toBeVisible()

    expect(await contentArea.evaluate(node => node.scrollHeight > node.clientHeight)).toBe(true)
    await contentArea.evaluate(node => { node.scrollTop = node.scrollHeight })
    expect(await contentArea.evaluate(node => node.scrollTop)).toBeGreaterThan(0)
    // The header close control stays reachable while reading.
    const closeButton = modal.getByRole('button', { name: 'Close' }).last()
    await expect(closeButton).toBeVisible()
    await expect(closeButton).toBeInViewport()
  })
})
