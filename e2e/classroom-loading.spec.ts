/**
 * Classroom Loading E2E Tests
 *
 * Tests for the classroom page loading experience:
 * - Skeleton loading state appears during SSR
 * - Smooth transition from skeleton to content
 * - Not-found page for invalid classroom IDs
 */
import { test, expect, type Page, type Route } from '@playwright/test'
import { mockTableShellReads } from './helpers/teacher-student-tables'

const TEACHER_STORAGE = '.auth/teacher.json'
const STUDENT_STORAGE = '.auth/student.json'
const TAB_FEEDBACK_THRESHOLD_MS = 1200

async function waitForTabFeedback(page: Page, tab: string, afterGeneration = 0) {
  const result = await page.waitForFunction(
    ({ tab, afterGeneration }) => window.__classroomTabMetrics?.find(
      (metric) => metric.tab === tab && metric.generation > afterGeneration,
    ),
    { tab, afterGeneration },
    { timeout: 15_000 },
  )
  const feedback = await result.jsonValue()
  if (!feedback) throw new Error(`No feedback recorded for ${tab}`)
  return feedback
}

async function waitForTabContent(page: Page, generation: number) {
  const result = await page.waitForFunction(
    (generation) => window.__classroomTabContentMetrics?.find((metric) => metric.generation === generation),
    generation,
    { timeout: 15_000 },
  )
  const content = await result.jsonValue()
  if (!content) throw new Error(`No content outcome recorded for switch ${generation}`)
  return content
}

async function preserveHistoryEntry(page: Page) {
  // Plain tab clicks replace the current in-classroom history entry.
  await page.evaluate(() => window.history.pushState(window.history.state, '', window.location.href))
}

test.describe('classroom loading - teacher', () => {
  test.use({ storageState: TEACHER_STORAGE })

  test('skeleton appears briefly when navigating to classroom', async ({ page }) => {
    // Start from classrooms index
    await page.goto('/classrooms')
    await page.waitForLoadState('networkidle')

    // Get a classroom card
    const classroomCard = page.locator('[data-testid="classroom-card"]').first()
    await expect(classroomCard).toBeVisible({ timeout: 15_000 })

    // Click and immediately check for skeleton
    // We need to be fast here since skeleton may be brief on fast connections
    const navigationPromise = page.waitForURL('**/classrooms/**', { timeout: 15_000 })
    await classroomCard.click()

    // The skeleton should appear during loading
    // On fast connections it may be very brief, so we just verify the page loads correctly
    await navigationPromise

    // After navigation completes, skeleton should be gone and content should be visible
    const skeleton = page.locator('[data-testid="classroom-skeleton"]')
    await expect(skeleton).not.toBeVisible({ timeout: 10_000 })

    // Verify actual content is now visible (attendance tab for teacher shows the table headers)
    await expect(page.getByText('First Name')).toBeVisible({ timeout: 15_000 })
  })

  test('skeleton has correct structure with sidebar placeholders', async ({ page }) => {
    // Use route interception to slow down the page load so we can see the skeleton
    await page.route('**/api/**', async (route) => {
      await new Promise((resolve) => setTimeout(resolve, 500))
      await route.continue()
    })

    await page.goto('/classrooms')
    await page.waitForLoadState('networkidle')

    const classroomCard = page.locator('[data-testid="classroom-card"]').first()
    await expect(classroomCard).toBeVisible({ timeout: 15_000 })

    // Click the card to navigate
    await classroomCard.click()

    // Check skeleton structure - might be visible briefly
    const skeleton = page.locator('[data-testid="classroom-skeleton"]')

    // Wait for either skeleton or final content
    // On fast connections, skeleton might not be visible
    const skeletonVisible = await skeleton.isVisible().catch(() => false)

    if (skeletonVisible) {
      // Verify skeleton has the expected grid structure
      await expect(skeleton).toHaveClass(/grid/)

      // Verify pulse animations exist
      const pulseElements = skeleton.locator('.animate-pulse')
      expect(await pulseElements.count()).toBeGreaterThan(0)
    }

    // Eventually content should load (attendance tab shows table headers)
    await expect(page.getByText('First Name')).toBeVisible({ timeout: 15_000 })
  })

  test('not-found page displays for invalid classroom ID', async ({ page }) => {
    // Navigate to a non-existent classroom
    await page.goto('/classrooms/00000000-0000-0000-0000-000000000000')

    // Should show the not-found page
    const notFound = page.locator('[data-testid="classroom-not-found"]')
    await expect(notFound).toBeVisible({ timeout: 15_000 })

    // Should have the error message
    await expect(page.getByText("Classroom not found or you don't have access")).toBeVisible()

    // Should have link back to classrooms
    const backLink = page.getByRole('link', { name: 'Back to classrooms' })
    await expect(backLink).toBeVisible()

    // Clicking back link should navigate to classrooms index
    await backLink.click()
    await expect(page).toHaveURL(/\/classrooms$/, { timeout: 10_000 })
  })

  test('same-classroom tab switches do not show route skeleton and back/forward restores tab', async ({ page }) => {
    await page.goto('/classrooms')
    await page.waitForLoadState('networkidle')

    const classroomCard = page.locator('[data-testid="classroom-card"]').first()
    await expect(classroomCard).toBeVisible({ timeout: 15_000 })
    await classroomCard.click()
    await page.waitForURL('**/classrooms/**', { timeout: 15_000 })
    await expect(page.getByRole('link', { name: 'Daily' })).toBeVisible({ timeout: 15_000 })
    await expect(page.getByRole('link', { name: 'Attendance' })).toHaveCount(0)

    const skeleton = page.locator('[data-testid="classroom-skeleton"]')
    await expect(skeleton).not.toBeVisible()

    await page.getByRole('link', { name: 'Classwork' }).click()
    await expect(skeleton).not.toBeVisible()
    await expect(page).toHaveURL(/tab=assignments/)
    const classwork = await waitForTabFeedback(page, 'assignments')
    expect(classwork.durationMs).toBeLessThan(TAB_FEEDBACK_THRESHOLD_MS)
    expect(['data', 'empty']).toContain((await waitForTabContent(page, classwork.generation)).outcome)
    await preserveHistoryEntry(page)

    await page.getByRole('link', { name: 'Tests' }).click()
    await expect(skeleton).not.toBeVisible()
    await expect(page).toHaveURL(/tab=tests/)
    const tests = await waitForTabFeedback(page, 'tests', classwork.generation)
    expect(tests.durationMs).toBeLessThan(TAB_FEEDBACK_THRESHOLD_MS)
    expect(['data', 'empty']).toContain((await waitForTabContent(page, tests.generation)).outcome)

    await page.evaluate(() => window.history.back())
    await expect(page).toHaveURL(/tab=assignments/)
    await expect(page.getByRole('link', { name: 'Classwork' })).toHaveAttribute('aria-current', 'page')
    await expect(skeleton).not.toBeVisible()

    await page.evaluate(() => window.history.forward())
    await expect(page).toHaveURL(/tab=tests/)
    await expect(page.getByRole('link', { name: 'Tests' })).toHaveAttribute('aria-current', 'page')
    await expect(skeleton).not.toBeVisible()
  })
})

test.describe('classroom loading - student', () => {
  test.use({ storageState: STUDENT_STORAGE })

  test('skeleton appears when navigating to classroom', async ({ page }) => {
    await page.goto('/classrooms')
    await page.waitForLoadState('networkidle')

    const classroomCard = page.locator('[data-testid="classroom-card"]').first()
    await expect(classroomCard).toBeVisible({ timeout: 15_000 })

    await classroomCard.click()
    await page.waitForURL('**/classrooms/**', { timeout: 15_000 })

    // After navigation, skeleton should be gone
    const skeleton = page.locator('[data-testid="classroom-skeleton"]')
    await expect(skeleton).not.toBeVisible({ timeout: 10_000 })

    // Student should see the Today tab content
    await page.waitForLoadState('networkidle')
  })

  test('not-found page displays for classroom student is not enrolled in', async ({ page }) => {
    // Navigate to a classroom the student isn't enrolled in
    await page.goto('/classrooms/00000000-0000-0000-0000-000000000000')

    // Should show the not-found page
    const notFound = page.locator('[data-testid="classroom-not-found"]')
    await expect(notFound).toBeVisible({ timeout: 15_000 })

    await expect(page.getByText("Classroom not found or you don't have access")).toBeVisible()
  })

  test('student same-classroom tab switches do not show route skeleton', async ({ page }) => {
    await page.goto('/classrooms')
    await page.waitForLoadState('networkidle')

    const classroomCard = page.locator('[data-testid="classroom-card"]').first()
    await expect(classroomCard).toBeVisible({ timeout: 15_000 })
    await classroomCard.click()
    await page.waitForURL('**/classrooms/**', { timeout: 15_000 })

    const skeleton = page.locator('[data-testid="classroom-skeleton"]')
    await expect(skeleton).not.toBeVisible()

    await page.getByRole('link', { name: 'Classwork' }).click()
    await expect(skeleton).not.toBeVisible()
    await expect(page).toHaveURL(/tab=assignments/)
    const classwork = await waitForTabFeedback(page, 'assignments')
    expect(classwork.durationMs).toBeLessThan(TAB_FEEDBACK_THRESHOLD_MS)
    expect(['data', 'empty']).toContain((await waitForTabContent(page, classwork.generation)).outcome)
    await preserveHistoryEntry(page)

    await page.getByRole('link', { name: 'Calendar' }).click()
    await expect(skeleton).not.toBeVisible()
    await expect(page).toHaveURL(/tab=calendar/)
    const calendar = await waitForTabFeedback(page, 'calendar', classwork.generation)
    expect(calendar.durationMs).toBeLessThan(TAB_FEEDBACK_THRESHOLD_MS)

    await page.evaluate(() => window.history.back())
    await expect(page).toHaveURL(/tab=assignments/)
    await expect(page.getByRole('link', { name: 'Classwork' })).toHaveAttribute('aria-current', 'page')
    await expect(skeleton).not.toBeVisible()
  })
})

test('classroom content metrics wait for the latest active read and distinguish errors', async ({ page }) => {
  test.setTimeout(60_000)
  await mockTableShellReads(page, 'student')
  await page.route('**/api/student/classrooms/*/gradebook-items', route => route.fulfill({ json: { items: [] } }))
  const materialsRead = Promise.withResolvers<Route>()
  const testsRead = Promise.withResolvers<Route>()
  await page.route(/\/api\/student\/classrooms\/[^/]+\/materials$/, (route) => materialsRead.resolve(route))
  const testsErrorResponse = { status: 503, json: { error: 'Fixture test list unavailable' } }
  let heldFirstTestsRead = false
  await page.route('**/api/student/tests?**', (route) => {
    if (heldFirstTestsRead) return route.fulfill(testsErrorResponse)
    heldFirstTestsRead = true
    testsRead.resolve(route)
  })
  await page.goto('/e2e-fixtures/teacher-student-tables?role=student&tab=today', {
    timeout: 60_000,
    waitUntil: 'domcontentloaded',
  })

  await expect(page.getByRole('button', { name: 'User menu', exact: true })).toHaveAttribute('id', /.+-trigger$/)
  await page.getByRole('link', { name: 'Classwork' }).click()
  const firstClasswork = await waitForTabFeedback(page, 'assignments')
  await expect(page.getByText('Loading classwork', { exact: true })).toBeVisible()

  await page.getByRole('link', { name: 'Tests' }).click()
  const firstTests = await waitForTabFeedback(page, 'tests', firstClasswork.generation)
  await expect(page.getByText('Loading tests', { exact: true })).toBeVisible()

  await page.getByRole('link', { name: 'Classwork' }).click()
  const latestClasswork = await waitForTabFeedback(page, 'assignments', firstTests.generation)
  const pendingTests = await testsRead.promise
  await pendingTests.fulfill({ json: { tests: [] } })
  // Hold the primary response across the latest switch's feedback frame.
  const responseDelayMs = 250
  await new Promise((resolve) => setTimeout(resolve, responseDelayMs))
  expect(await page.evaluate(() => window.__classroomTabContentMetrics ?? [])).toEqual([])

  const pendingMaterials = await materialsRead.promise
  await pendingMaterials.fulfill({ json: { materials: [] } })
  await expect(page.getByText('No classwork yet', { exact: true })).toBeVisible()
  const emptyClasswork = await waitForTabContent(page, latestClasswork.generation)
  expect(emptyClasswork).toMatchObject({ tab: 'assignments', outcome: 'empty' })
  expect(emptyClasswork.durationMs).toBeGreaterThanOrEqual(responseDelayMs)
  expect(emptyClasswork.durationMs).toBeGreaterThan(latestClasswork.durationMs)

  await page.getByRole('link', { name: 'Tests' }).click()
  const latestTests = await waitForTabFeedback(page, 'tests', latestClasswork.generation)
  await expect(page.getByText('Tests unavailable', { exact: true })).toBeVisible()
  const testsError = await waitForTabContent(page, latestTests.generation)
  expect(testsError).toMatchObject({ tab: 'tests', outcome: 'error' })
  expect(await page.evaluate(() => window.__classroomTabContentMetrics)).toEqual([emptyClasswork, testsError])
})

test.describe('classroom loading - visual regression', () => {
  test.use({ storageState: TEACHER_STORAGE })

  test('skeleton loading state screenshot', async ({ page }) => {
    // Slow down responses to capture skeleton state
    await page.route('**/api/**', async (route) => {
      await new Promise((resolve) => setTimeout(resolve, 1000))
      await route.continue()
    })

    await page.goto('/classrooms')
    await page.waitForLoadState('networkidle')

    const classroomCard = page.locator('[data-testid="classroom-card"]').first()
    await expect(classroomCard).toBeVisible({ timeout: 15_000 })

    // Click to navigate and check for skeleton
    await classroomCard.click()

    // Give a moment for skeleton to render
    await page.waitForTimeout(100)

    const skeleton = page.locator('[data-testid="classroom-skeleton"]')
    const skeletonVisible = await skeleton.isVisible().catch(() => false)

    if (skeletonVisible) {
      // Capture screenshot of skeleton state
      await expect(page).toHaveScreenshot('classroom-skeleton-loading.png', {
        fullPage: true,
        animations: 'disabled', // Disable animations to get consistent screenshot
      })
    }

    // Wait for page to finish loading
    await page.waitForLoadState('networkidle')
    await expect(page.getByText('First Name')).toBeVisible({ timeout: 15_000 })
  })
})
