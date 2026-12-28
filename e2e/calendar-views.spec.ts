import { test, expect } from '@playwright/test'

test.use({ storageState: { cookies: [], origins: [] } })

for (const role of ['teacher', 'student'] as const) {
  test(`${role} can switch term views and return to today`, async ({ page }, testInfo) => {
    await page.setViewportSize({ width: page.viewportSize()!.width, height: 600 })
    const classroomId = '30000000-0000-4000-8000-000000000011'
    await page.clock.setFixedTime(new Date('2026-10-05T16:00:00Z'))
    await page.route('**/api/**', async route => {
      const path = new URL(route.request().url()).pathname
      if (route.request().method() !== 'GET') return route.abort()
      let body: unknown = {}
      if (path === '/api/auth/me') body = { user: { id: role === 'teacher'
        ? '30000000-0000-4000-8000-000000000012' : '30000000-0000-4000-8000-000000000015',
      role, email: `${role}@example.invalid`, first_name: 'Fixture', last_name: role } }
      else if (path.endsWith('/class-days')) body = { class_days: [] }
      else if (path.endsWith('/lesson-plans')) body = { lesson_plans: [1, 5, 10, 30].map(day => ({
        id: `lesson-${day}`, classroom_id: classroomId, date: `2026-10-${String(day).padStart(2, '0')}`,
        content: null, content_markdown: `Lesson ${day}`, created_at: '2026-10-01T12:00:00Z', updated_at: '2026-10-01T12:00:00Z',
      })) }
      else if (path.endsWith('/announcements')) body = { announcements: [] }
      else if (path.endsWith('/assignments')) body = { assignments: [] }
      else if (path.endsWith('/materials')) body = { materials: [] }
      else if (path.endsWith('/classrooms')) body = { classrooms: [] }
      else if (path.endsWith('/notifications')) body = { notifications: [] }
      await route.fulfill({ json: body })
    })
    await page.goto(`/e2e-fixtures/teacher-student-tables?role=${role}&tab=calendar&calendarTerm=true`, { waitUntil: 'networkidle' })
    const workspace = page.getByRole('region', { name: 'Calendar workspace' })
    await expect(workspace).toBeVisible()
    // Keyboard focus must scroll below the opaque sticky month heading.
    const initialWidth = page.viewportSize()!.width
    for (const width of [1440, 390]) {
      await page.setViewportSize({ width, height: 600 })
      await page.getByRole('button', { name: 'List', exact: true }).click()
      if (role === 'teacher') {
        await expect(workspace.locator('[data-calendar-date="2026-10-11"]')).toHaveCount(width === 1440 ? 1 : 0)
      }
      const target = page.getByRole('button', { name: 'Open Tuesday, October 6, 2026' })
      const scroller = page.getByRole('region', { name: 'Calendar dates' })
      await target.evaluate(element => {
        const controls = Array.from(document.querySelectorAll<HTMLElement>('button:not([disabled]), a[href], input:not([disabled]), textarea:not([disabled]), [tabindex="0"]'))
          .filter(control => control.getClientRects().length > 0)
        controls[controls.indexOf(element as HTMLElement) - 1].focus()
      })
      await scroller.evaluate((element, date) => {
        const target = element.querySelector(`[data-calendar-date="${date}"]`)!
        element.scrollTop += target.getBoundingClientRect().top - element.getBoundingClientRect().top
      }, '2026-10-06')
      await page.keyboard.press('Tab')
      await expect(target).toBeFocused()
      const header = role === 'teacher'
        ? workspace.locator('[data-calendar-date="2026-10-06"]').locator('xpath=ancestor::section[1]/div[1]')
        : workspace.locator('[data-calendar-month="October 2026"] > div').first()
      await expect.poll(async () => {
        const focused = await target.boundingBox()
        const sticky = await header.boundingBox()
        return !!focused && !!sticky && focused.y >= sticky.y + sticky.height - 1
      }).toBe(true)
    }
    await page.setViewportSize({ width: initialWidth, height: 600 })
    await page.reload({ waitUntil: 'networkidle' })
    for (const mode of ['List', 'Grid'] as const) {
      const button = page.getByRole('button', { name: mode, exact: true })
      await button.click()
      await expect(button).toHaveAttribute('aria-pressed', 'true')
      await expect(page.getByText('Lesson 1', { exact: true })).toBeAttached()
      await expect(page.getByText('Lesson 30', { exact: true })).toBeAttached()
      const lastDay = workspace.locator('[data-calendar-date="2027-01-29"]')
      const scroller = lastDay.locator('xpath=ancestor::div[contains(concat(" ", normalize-space(@class), " "), " overflow-auto ")][1]')
      await expect(scroller).toHaveCount(1)
      await expect.poll(() => page.evaluate(() => document.documentElement.scrollHeight <= window.innerHeight)).toBe(true)
      await expect.poll(() => scroller.evaluate(element => {
        const outer = element.closest('main')?.parentElement?.closest('main')
        return !!outer && outer.scrollHeight <= outer.clientHeight
      })).toBe(true)
      await scroller.evaluate(element => { element.scrollTop = element.scrollHeight })
      await expect.poll(() => lastDay.evaluate(element => {
        const scroll = element.closest('.overflow-auto')!
        const day = element.getBoundingClientRect()
        const bounds = scroll.getBoundingClientRect()
        return day.bottom <= bounds.bottom + 1 && day.bottom > bounds.top
      })).toBe(true)
      const scrollBounds = await scroller.boundingBox()
      const workspaceBounds = await workspace.boundingBox()
      expect(Math.abs(scrollBounds!.x + scrollBounds!.width - workspaceBounds!.x - workspaceBounds!.width)).toBeLessThanOrEqual(1)
      // Exercise hit testing after the sticky month/weekday header has reached the top.
      await page.getByRole('button', { name: mode === 'List' ? 'Grid' : 'List', exact: true }).click()
      await button.click()
      await page.screenshot({ path: testInfo.outputPath(`${role}-${mode.toLowerCase()}.png`) })
      if (mode === 'List') {
        await page.locator('[data-calendar-date="2027-01-15"]').scrollIntoViewIfNeeded()
        const monthHeader = role === 'teacher'
          ? workspace.locator('[data-calendar-date="2027-01-15"]').locator('xpath=ancestor::section[1]/div[1]')
          : workspace.locator('[data-calendar-month="January 2027"] > div').first()
        await expect.poll(() => monthHeader.evaluate(element => {
          let scroller = element.parentElement
          while (scroller && !['auto', 'scroll'].includes(getComputedStyle(scroller).overflowY)) scroller = scroller.parentElement
          if (!scroller) return false
          const header = element.getBoundingClientRect()
          const surface = scroller.getBoundingClientRect()
          return Math.abs(header.top - surface.top) <= 2 && header.bottom > surface.top
        })).toBe(true)
        const actionBar = role === 'teacher'
          ? page.getByRole('group', { name: 'Calendar view' }).locator('..')
          : page.getByRole('group', { name: 'Calendar view' }).locator('xpath=ancestor::div[contains(@class,"sticky")][1]')
        if (role === 'teacher') await expect(actionBar).toContainText('January 2027')
        else await expect(actionBar).not.toContainText('January 2027')
        const weekdayRow = workspace.locator('[data-calendar-date="2026-10-05"]')
        const weekdayArticle = weekdayRow.locator('article')
        await weekdayArticle.scrollIntoViewIfNeeded()
        await page.mouse.move(0, 0)
        const beforeHover = await weekdayArticle.evaluate(element => getComputedStyle(element).backgroundColor)
        await weekdayArticle.hover({ position: { x: 2, y: 2 } })
        await expect.poll(() => weekdayArticle.evaluate(element => getComputedStyle(element).backgroundColor)).not.toBe(beforeHover)
        await weekdayRow.getByText('Lesson 5', { exact: true }).click()
        if (role === 'teacher') {
          const editor = weekdayRow.getByRole('textbox', { name: 'Lesson plan for October 5, 2026' })
          await expect(editor).toBeFocused()
          await editor.fill('First line\nSecond line\nThird line\nFourth line')
          await expect.poll(() => weekdayArticle.evaluate(element => {
            const row = element.getBoundingClientRect()
            const date = element.querySelector('time')!.getBoundingClientRect()
            return date.top - row.top < 40
          })).toBe(true)
          await page.keyboard.press('Escape')
          await expect(weekdayRow.getByRole('button', { name: 'Edit lesson for October 5, 2026' })).toBeFocused()
          await weekdayRow.locator('article').click({ position: { x: 2, y: 2 } })
        }
        const weekdayDialog = page.getByRole('dialog', { name: 'Mon Oct 5, 2026' })
        await expect(weekdayDialog).toBeVisible()
        await page.keyboard.press('Escape')
        await expect(weekdayDialog).toBeHidden()
        await expect(weekdayRow.getByRole('button', { name: 'Open Monday, October 5, 2026' })).toBeFocused()

        // Explicit weekend preference survives viewport changes and keeps populated days.
        const emptyWeekend = workspace.locator('[data-calendar-date="2026-10-11"]')
        if (role === 'teacher') {
          const more = page.getByRole('button', { name: 'More actions' })
          const showWeekends = page.getByRole('menuitemcheckbox', { name: 'Show empty weekends' })
          const setWeekends = async (checked: boolean) => {
            await more.click()
            await expect(showWeekends).toHaveAttribute('aria-checked', String(!checked))
            await showWeekends.click()
            await expect(emptyWeekend).toHaveCount(checked ? 1 : 0)
            await expect(workspace.locator('[data-calendar-date="2026-10-10"]')).toHaveCount(1)
          }
          await expect(emptyWeekend).toHaveCount(1)
          await setWeekends(false)
          await page.setViewportSize({ width: 390, height: 600 })
          await expect(emptyWeekend).toHaveCount(0)
          await setWeekends(true)
          await page.setViewportSize({ width: 1440, height: 600 })
          await expect(emptyWeekend).toHaveCount(1)
          await setWeekends(false)
          await setWeekends(true)
        } else await expect(emptyWeekend).toHaveCount(1)
        const weekendRow = workspace.locator('[data-calendar-date="2026-10-10"] article')
        await weekendRow.scrollIntoViewIfNeeded()
        const weekdayDateRight = await weekdayRow.locator('time').evaluate(element => element.getBoundingClientRect().right)
        const weekendDateRight = await weekendRow.locator('time').evaluate(element => element.getBoundingClientRect().right)
        expect(Math.abs(weekdayDateRight - weekendDateRight)).toBeLessThanOrEqual(1)
        await page.mouse.move(0, 0)
        const weekendBeforeHover = await weekendRow.evaluate(element => getComputedStyle(element).backgroundColor)
        await weekendRow.hover({ position: { x: 2, y: 2 } })
        await expect.poll(() => weekendRow.evaluate(element => getComputedStyle(element).backgroundColor)).not.toBe(weekendBeforeHover)
        const weekendBounds = await weekendRow.boundingBox()
        expect(weekendBounds).not.toBeNull()
        await weekendRow.click({ position: { x: weekendBounds!.width - 8, y: weekendBounds!.height / 2 } })
        const weekendDialog = page.getByRole('dialog', { name: 'Sat Oct 10, 2026' })
        await expect(weekendDialog).toBeVisible()
        await page.keyboard.press('Escape')
        await expect(weekendDialog).toBeHidden()
        await expect(weekendRow.getByRole('button', { name: 'Open Saturday, October 10, 2026' })).toBeFocused()
      }
      for (let attempt = 0; attempt < 2; attempt++) {
        await page.locator('[data-calendar-date="2026-10-30"]').scrollIntoViewIfNeeded()
        const today = page.getByRole('button', { name: 'Today', exact: true })
        const todayBounds = await today.boundingBox()
        expect(todayBounds).not.toBeNull()
        expect(todayBounds!.y).toBeGreaterThanOrEqual(0)
        expect(todayBounds!.y + todayBounds!.height).toBeLessThanOrEqual(page.viewportSize()!.height)
        await today.click()
        await expect.poll(() => page.locator('[data-calendar-date="2026-10-05"]').evaluate(element => {
          const bounds = element.getBoundingClientRect()
          let ancestor = element.parentElement
          while (ancestor && !['auto', 'scroll'].includes(getComputedStyle(ancestor).overflowY)) ancestor = ancestor.parentElement
          if (!ancestor) return false
          const surface = ancestor.getBoundingClientRect()
          return bounds.bottom > surface.top && bounds.top < surface.bottom
        })).toBe(true)
      }
    }
    await page.reload({ waitUntil: 'networkidle' })
    await expect(page.getByRole('button', { name: 'Grid', exact: true })).toHaveAttribute('aria-pressed', 'true')
    await page.setViewportSize({ width: 390, height: 600 })
    const mobileDates = page.getByRole('region', { name: 'Calendar dates' })
    const mobileActionBar = role === 'teacher'
      ? page.getByRole('group', { name: 'Calendar view' }).locator('..')
      : page.getByRole('group', { name: 'Calendar view' }).locator('xpath=ancestor::div[contains(@class,"sticky")][1]')
    const weekdays = mobileDates.locator('.grid > .sticky').filter({ hasText: /^(S|Sun|Mon|Tue|Wed|Thu|Fri|Sat)$/ })
    await expect(weekdays).toHaveCount(7)
    for (const position of ['top', 'middle'] as const) {
      await mobileDates.evaluate((element, value) => { element.scrollTop = value === 'top' ? 0 : element.scrollHeight / 2 }, position)
      if (position === 'middle') expect(await mobileDates.evaluate(element => element.scrollTop)).toBeGreaterThan(0)
      await expect.poll(async () => {
        const bar = await mobileActionBar.boundingBox()
        const scroll = await mobileDates.boundingBox()
        return !!bar && !!scroll && bar.y + bar.height <= scroll.y + 1
      }).toBe(true)
      for (const weekday of await weekdays.all()) {
        await expect.poll(() => weekday.evaluate(element => {
          const rect = element.getBoundingClientRect()
          const hit = document.elementFromPoint(rect.left + rect.width / 2, rect.top + rect.height / 2)
          return hit === element || element.contains(hit)
        })).toBe(true)
      }
    }
    await page.setViewportSize({ width: 390, height: 401 })
    await page.route('**/api/**', route => {
      const path = new URL(route.request().url()).pathname
      return ['/assignments', '/materials', '/announcements'].some(suffix => path.endsWith(suffix))
        ? route.fulfill({ status: 500, json: { error: 'failure' } }) : route.fallback()
    })
    if (role === 'teacher') {
      await page.evaluate(id => sessionStorage.setItem(`pika:blueprint-classroom-overflow:${id}`,
        JSON.stringify(Array.from({ length: 10 }, (_, index) => `Overflow lesson ${index + 1}`))), classroomId)
    }
    await page.goto(`/e2e-fixtures/teacher-student-tables?role=${role}&tab=calendar&calendarTerm=true&reviewClassDays=1`, { waitUntil: 'networkidle' })
    await expect(page.getByRole('alert').filter({ hasText: 'Some calendar information' })).toBeAttached()
    if (role === 'teacher') {
      await expect(page.getByText('Overflow lesson 10')).toBeAttached()
      const setup = page.getByRole('button', { name: 'Set up now' })
      await setup.scrollIntoViewIfNeeded()
      const bounds = await setup.boundingBox()
      expect(bounds!.y).toBeGreaterThanOrEqual(0)
      expect(bounds!.y + bounds!.height).toBeLessThanOrEqual(401)
    }
    const dates = page.getByRole('region', { name: 'Calendar dates' })
    await dates.scrollIntoViewIfNeeded()
    await expect.poll(() => dates.evaluate(element => element.getBoundingClientRect().height)).toBeGreaterThanOrEqual(160)
    await page.getByRole('button', { name: 'Today', exact: true }).click()
    await expect.poll(() => page.locator('[data-calendar-date="2026-10-05"]').evaluate(element => {
      const bounds = element.getBoundingClientRect()
      return bounds.bottom > 0 && bounds.top < window.innerHeight
    })).toBe(true)
    await page.setViewportSize({ width: 390, height: 240 })
    await expect(dates).toBeVisible()
    await dates.focus()
    await page.keyboard.press('End')
    expect(await dates.evaluate(element => element.scrollTop)).toBeGreaterThan(0)
    await page.getByRole('button', { name: 'Today', exact: true }).click()
    await expect.poll(() => page.locator('[data-calendar-date="2026-10-05"]').evaluate(element => {
      const bounds = element.getBoundingClientRect()
      return bounds.bottom > 0 && bounds.top < window.innerHeight
    })).toBe(true)
  })
}

for (const touch of [false, true]) {
  test.describe(touch ? 'Teacher mobile List' : 'Teacher desktop Grid', () => {
    test.use({ hasTouch: touch, viewport: touch ? { width: 390, height: 844 } : { width: 1440, height: 900 } })
    test('reschedules without navigating, confirms impact, and recovers from a rejected write', async ({ page }) => {
      const classroom_id = '30000000-0000-4000-8000-000000000011'
      const assignment = { id: 'lab', classroom_id, title: 'Field notes', due_at: '2026-10-30T18:00:00Z', is_draft: false }
      const exam = { id: 'safety', classroom_id, title: 'Field safety', status: 'closed', test_date: '2026-10-30',
        questions_locked_at: null, stats: { responded: 0, submitted: 0, open_access: 0 } }
      const weekend = touch ? [] : ['17', '18'].map(day => ({
        ...assignment, id: 'weekend-' + day, title: 'Weekend write-up ' + day, due_at: `2026-10-${day}T16:00:00Z`,
      }))
      const writes: unknown[] = []
      await page.clock.setFixedTime(new Date('2026-10-29T16:00:00Z'))
      await page.route('**/api/**', async route => {
        const request = route.request()
        const path = new URL(request.url()).pathname
        if (request.method() === 'PATCH') {
          const body = request.postDataJSON()
          expect(path).toBe('/api/teacher/calendar/move')
          writes.push(body)
          if (body.id === exam.id) {
            exam.test_date = body.next
            return route.fulfill({ json: { applied: true, canUndo: true, date: body.next, id: exam.id } })
          }
          if (body.confirmedCount === -1) return route.fulfill({ json: { applied: false, affected: 1 } })
          return route.fulfill({ status: 400, json: { error: 'Scheduled release must be on or before the due date.' } })
        }
        const data: Record<string, unknown> = {
          me: { user: { id: '30000000-0000-4000-8000-000000000012', role: 'teacher', email: 'teacher@example.invalid' } },
          'class-days': { class_days: [] }, 'lesson-plans': { lesson_plans: [] }, materials: { materials: [] },
          assignments: { assignments: [assignment, ...weekend] }, tests: { tests: [exam] }, announcements: { announcements: [] },
          classrooms: { classrooms: [] }, notifications: { notifications: [] },
        }
        await route.fulfill({ json: data[path.split('/').pop()!] ?? {} })
      })
      await page.goto('/e2e-fixtures/teacher-student-tables?role=teacher&tab=calendar&calendarTerm=true', { waitUntil: 'networkidle' })
      const day = (date: string) => page.locator(`[data-calendar-date="${date}"]`)
      await expect(page.getByRole('button', { name: touch ? 'List' : 'Grid', exact: true })).toHaveAttribute('aria-pressed', 'true')
      if (!touch) {
        const dates = page.getByRole('region', { name: 'Calendar dates' })
        await dates.evaluate(el => { el.style.maxWidth = '720px' })
        for (const [date, title] of [['2026-10-17', 'Weekend write-up 17'], ['2026-10-18', 'Weekend write-up 18'], ['2026-10-30', 'Field notes']]) {
          const cell = day(date)
          await expect(cell.locator('[data-calendar-chip]').getByText(title, { exact: true })).toHaveCSS('white-space', 'normal')
          expect(await cell.evaluate(el => el.clientWidth)).toBeGreaterThanOrEqual(88)
        }
        await expect(day('2026-10-29').getByText('Today', { exact: true })).toBeVisible()
        await dates.evaluate(el => { el.style.removeProperty('max-width') })
      }
      const more = page.getByRole('button', { name: 'More actions' })
      await more.click()
      await page.getByRole('menuitem', { name: 'Move date' }).click()
      const picker = page.getByRole('dialog', { name: 'Move date' })
      await expect(picker.getByRole('heading', { name: 'Upcoming' })).toBeVisible()
      await expect(picker.locator('input[type=date]')).toHaveCount(0)
      await picker.getByRole('button', { name: /Field safety/ }).click()
      await expect(picker.locator('input[type=date]')).toHaveValue('2026-10-30')
      await expect(picker.locator('input[type=date]')).toBeFocused()
      await picker.getByRole('button', { name: 'Cancel' }).click()
      await expect(more).toBeFocused()
      expect(writes).toEqual([])
      const source = day('2026-10-30').getByRole('button', { name: /Test: Field safety/ })
      await expect(source.getByText('Field safety', { exact: true })).toBeVisible()
      const destination = day('2026-11-02')
      await expect(source).toBeInViewport()
      await expect(destination).toBeInViewport()
      const center = (rect: { x: number; y: number; width: number; height: number }) => ({ x: rect.x + rect.width / 2, y: rect.y + rect.height / 2 })
      const a = center((await source.boundingBox())!)
      const b = center((await destination.boundingBox())!)
      if (touch) {
        const cdp = await page.context().newCDPSession(page)
        await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [a] })
        await expect(page.locator('[data-drop-target]')).toBeVisible()
        await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [b] })
        await expect(destination).toHaveAttribute('data-drop-target', 'true')
        await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] })
      } else {
        await page.mouse.move(a.x, a.y)
        await page.mouse.down()
        await page.mouse.move(b.x, b.y, { steps: 12 })
        await expect(destination).toHaveAttribute('data-drop-target', 'true')
        await page.mouse.up()
      }
      await expect(destination.getByRole('button', { name: /Test: Field safety/ })).toBeVisible()
      const undo = page.getByRole('button', { name: 'Undo', exact: true })
      await undo.focus()
      await page.keyboard.press('Enter')
      await expect(source).toBeVisible()
      const common = { id: exam.id, classroomId: classroom_id, status: 'closed', kind: 'test' }
      expect(writes).toEqual([
        { ...common, expected: '2026-10-30', next: '2026-11-02' },
        { ...common, expected: '2026-11-02', next: '2026-10-30' },
      ])
      await expect(day('2026-10-30').getByRole('button', { name: /Test: Field safety/ })).toBeFocused()

      const lab = day('2026-10-30').getByRole('button', { name: /Due: Field notes/ })
      await lab.press('Shift+F10')
      const modal = page.getByRole('dialog')
      await modal.locator('input[type=date]').fill('2026-10-28')
      await modal.getByRole('button', { name: 'Move', exact: true }).click()
      await expect(page.getByText('1 submission would be late.')).toBeVisible()
      expect(writes[2]).toMatchObject({ confirmedCount: -1 })
      await page.getByRole('button', { name: 'Move', exact: true }).click()
      await expect(page.getByRole('alert').filter({ hasText: 'Scheduled release' })).toBeVisible()
      await expect(lab).toBeVisible()
      await page.getByRole('button', { name: 'Dismiss', exact: true }).click()
      await page.clock.setFixedTime(new Date('2026-10-31T16:00:00Z'))
      await page.reload({ waitUntil: 'networkidle' })
      await expect(day('2026-10-31').locator('[aria-current="date"]')).toBeVisible()
      if (touch) await expect(day('2026-10-31').getByText('Today', { exact: true })).toBeVisible()
      expect(writes[3]).toEqual({ kind: 'assignment', id: assignment.id, classroomId: classroom_id, status: 'published',
        expected: assignment.due_at, next: '2026-10-28T18:00:00.000Z', confirmedCount: 1 })
    })
  })
}
