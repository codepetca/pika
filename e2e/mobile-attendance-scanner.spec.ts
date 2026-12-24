import { expect, test, type Page } from '@playwright/test'
import { format, parseISO, subDays } from 'date-fns'
import { toZonedTime } from 'date-fns-tz'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import QRCode from 'react-qr-code'

const fixture = '/e2e-fixtures/mobile-attendance-scanner'
const studentId = '30000000-0000-4000-8000-000000000004'
const classroomId = '30000000-0000-4000-8000-000000000001'
const scanInstructions = 'Position attendance QR in the frame'
const scanLabel = 'Scan to check in for Biology 11'

type CameraFixture = {
  started: number
  track?: MediaStreamTrack
  tracks: MediaStreamTrack[]
  permission: PermissionState | 'unsupported'
  code: string
  showQr?: (svg: string) => Promise<void>
}

declare global {
  interface Window { attendanceCameraFixture: CameraFixture }
}

async function stubAttendance(page: Page, getOccurrence: () => string | null) {
  await page.route('**/api/student/attendance/status', route => {
    const occurrence = getOccurrence()
    return route.fulfill({
      headers: { 'X-Pika-Student-Id': studentId },
      json: {
        studentId,
        serverNow: new Date().toISOString(),
        nextRefreshAt: null,
        classrooms: [{ classroomId, state: occurrence ? 'open' : 'closed',
          opensAt: new Date(Date.now() - 60_000).toISOString(),
          closesAt: new Date(Date.now() + 3_600_000).toISOString(),
          ...(occurrence ? { occurrenceBinding: occurrence.repeat(32) } : {}),
        }],
      },
    })
  })
}

async function stubCamera(page: Page, options: {
  permission: PermissionState | 'unsupported'
  deny?: boolean
  slow?: boolean
  dark?: boolean
  nativeDetector?: boolean
}) {
  await page.addInitScript(({ permission, deny, slow, dark, nativeDetector }) => {
    if (dark) localStorage.setItem('theme', 'dark')
    window.attendanceCameraFixture = { started: 0, code: '', tracks: [], permission }
    Object.defineProperty(navigator, 'permissions', { value: { query: async () => {
      const state = window.attendanceCameraFixture.permission
      if (state === 'unsupported') throw new TypeError('Camera permission query unavailable')
      return { state }
    } } })
    Object.defineProperty(navigator, 'mediaDevices', {
      value: { getUserMedia: async () => {
        const fixture = window.attendanceCameraFixture
        fixture.started += 1
        if (slow) await new Promise(resolve => setTimeout(resolve, 500))
        if (deny) throw new DOMException('Camera permission denied', 'NotAllowedError')
        const canvas = document.createElement('canvas')
        canvas.width = nativeDetector ? 400 : 768
        canvas.height = nativeDetector ? 225 : 1024
        const ctx = canvas.getContext('2d')!
        let qrImage: HTMLImageElement | undefined
        const paint = () => {
          ctx.fillStyle = qrImage ? 'white' : '#3e4453'
          ctx.fillRect(0, 0, canvas.width, canvas.height)
          if (qrImage) {
            const side = Math.min(canvas.width, canvas.height) / 2
            ctx.drawImage(qrImage, (canvas.width - side) / 2, (canvas.height - side) / 2, side, side)
          }
        }
        paint()
        const stream = canvas.captureStream(5)
        const track = stream.getVideoTracks()[0]
        fixture.track = track
        fixture.tracks.push(track)
        const paintNextFrame = () => {
          if (track.readyState === 'ended') return
          paint()
          window.setTimeout(paintNextFrame, 100)
        }
        paintNextFrame()
        if (!nativeDetector) {
          fixture.showQr = async svg => {
            const image = new Image()
            image.src = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svg)
            await image.decode()
            qrImage = image
          }
        }
        return stream
      } },
    })
    Object.defineProperty(window, 'BarcodeDetector', {
      configurable: true,
      value: nativeDetector ? class {
        static async getSupportedFormats() { return ['qr_code'] }
        async detect() {
          const code = window.attendanceCameraFixture.code
          return code ? [{ rawValue: code }] : []
        }
      } : undefined,
    })
  }, { nativeDetector: true, ...options })
}

test.describe('mobile attendance scanner', () => {
  test.use({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true })

  test('opens automatically with permission, remembers dismissal, and hands a valid scan to Pika', async ({ page }, testInfo) => {
    let occurrence = 'A'
    // The device clock is already past the check-in close reported by the server.
    await page.clock.setFixedTime(new Date(Date.now() + 4 * 60 * 60 * 1000))
    await stubAttendance(page, () => occurrence)
    await stubCamera(page, { permission: 'granted' })
    const response = await page.goto(fixture)
    expect(response?.headers()['permissions-policy']).toContain('camera=(self)')
    const scan = page.getByRole('button', { name: scanLabel, exact: true })
    const dialog = page.getByRole('dialog', { name: 'Scan Check-In' })
    await expect(dialog.getByText(scanInstructions, { exact: true })).toBeVisible()
    expect(await page.evaluate(() => window.attendanceCameraFixture.started)).toBe(1)
    await expect(dialog.getByRole('switch')).toHaveCount(0)
    await page.screenshot({ path: testInfo.outputPath('mobile-preview-light.png') })
    await page.keyboard.press('Escape')
    await expect(dialog).toHaveCount(0)
    await expect.poll(() => page.evaluate(() => window.attendanceCameraFixture.track?.readyState)).toBe('ended')
    await page.reload()
    await expect(scan).toBeVisible()
    await expect(page.getByRole('button', { name: 'Scan to check in', exact: true })).toHaveCount(0)
    await expect(page.getByRole('button', { name: 'Scan to check in for Chemistry 11' })).toHaveCount(0)
    const card = page.getByRole('button', { name: /^Biology 11/ })
    await expect(card.getByRole('button', { name: scanLabel })).toHaveCount(0)
    const [cardBounds, scanBounds] = await Promise.all([card.boundingBox(), scan.boundingBox()])
    expect(scanBounds).toMatchObject({ width: 64, height: 64 })
    expect(scanBounds?.x).toBeCloseTo((cardBounds?.x ?? 0) + (cardBounds?.width ?? 0) + 8, 0)
    expect(scanBounds?.y).toBeCloseTo((cardBounds?.y ?? 0) + ((cardBounds?.height ?? 0) - 64) / 2, 0)
    expect(await scan.locator('svg').boundingBox()).toMatchObject({ width: 32, height: 32 })
    expect(await page.evaluate(() => window.attendanceCameraFixture.started)).toBe(0)
    await expect(dialog).toHaveCount(0)
    await page.screenshot({ path: testInfo.outputPath('mobile-entry-light.png') })
    await scan.click()
    await expect(dialog.getByText(scanInstructions, { exact: true })).toBeVisible()
    await page.keyboard.press('Escape')
    await expect(dialog).toHaveCount(0)
    await expect(scan).toBeFocused()

    occurrence = 'B'
    await page.evaluate(() => localStorage.setItem('theme', 'dark'))
    await page.reload()
    await expect(dialog.getByText(scanInstructions, { exact: true })).toBeVisible()
    await page.screenshot({ path: testInfo.outputPath('mobile-preview-dark.png') })
    await page.evaluate(() => { window.attendanceCameraFixture.code = 'https://unrelated.example/login' })
    await expect(dialog.getByText('Point at your class or room attendance QR.')).toBeVisible()
    expect(new URL(page.url()).pathname).toBe(fixture)

    const query = `proof=${'a'.repeat(64)}`
    const room = 'room1234567890123456'
    const expected = `/attendance/room/${room}/scan?${query}`
    await page.route(url => url.pathname === `/attendance/room/${room}/scan`, route => route.fulfill({
      status: 200, contentType: 'text/plain', body: 'Canonical room QR entry reached',
    }))
    await page.evaluate(qr => { window.attendanceCameraFixture.code = qr }, `https://bara.example/rooms/${room}/scan?${query}`)
    await expect(page).toHaveURL(url => url.pathname + url.search === expected)
  })

  test('decodes real QR pixels without a native detector', async ({ page }, testInfo) => {
    await stubAttendance(page, () => 'G')
    await stubCamera(page, { permission: 'unsupported', nativeDetector: false })
    await page.goto(fixture)
    const scan = page.getByRole('button', { name: scanLabel, exact: true })
    await expect(scan).toBeVisible()
    expect(await page.evaluate(() => window.attendanceCameraFixture.started)).toBe(0)
    await scan.click()
    const dialog = page.getByRole('dialog', { name: 'Scan Check-In' })
    const footer = dialog.locator('footer')
    await expect(footer.getByRole('heading', { name: 'Scan Check-In', exact: true })).toBeVisible()
    await expect(footer.getByRole('status')).toHaveText(scanInstructions)
    const viewport = await page.evaluate(() => ({ width: window.innerWidth, height: window.innerHeight }))
    const panelBounds = await dialog.boundingBox()
    expect(panelBounds).toMatchObject({ x: 10, y: 12, width: viewport.width - 20 })
    expect(panelBounds?.height).toBeCloseTo(viewport.height - 24, 0)
    const previewBounds = await dialog.getByLabel('Camera preview').boundingBox()
    expect(previewBounds).toMatchObject({ x: 10, y: 12, width: viewport.width - 20 })
    expect(previewBounds?.height).toBeCloseTo(viewport.height - 120, 0)
    const footerBounds = await footer.boundingBox()
    expect(footerBounds).toMatchObject({ x: 10, width: viewport.width - 20, height: 96 })
    expect(footerBounds?.y).toBeCloseTo(viewport.height - 108, 0)
    expect(await dialog.getByRole('button', { name: 'Close scanner' }).boundingBox()).toMatchObject({ x: 22, y: 24, width: 44, height: 44 })
    await expect(dialog).toHaveCSS('border-radius', '24px')
    await expect(dialog).toHaveCSS('overflow', 'hidden')
    await page.screenshot({ path: testInfo.outputPath('mobile-fallback-preview.png'), scale: 'css' })

    const showQr = (value: string) => page.evaluate(
      svg => window.attendanceCameraFixture.showQr!(svg),
      renderToStaticMarkup(createElement(QRCode, { value })),
    )
    await showQr('https://unrelated.example/login')
    await expect(dialog.getByText('Point at your class or room attendance QR.')).toBeVisible()
    expect(new URL(page.url()).pathname).toBe(fixture)

    const expected = '/attendance/check-in/' + 'AbcDeF1234'.repeat(50)
    await page.route(url => url.pathname === expected, route => route.fulfill({
      status: 200, contentType: 'text/plain', body: 'Canonical attendance QR entry reached',
    }))
    await showQr(new URL(expected, page.url()).href)
    await expect(page).toHaveURL(url => url.pathname === expected)
  })

  test('waits for a tap if camera permission is needed', async ({ page }, testInfo) => {
    await stubAttendance(page, () => 'C')
    await stubCamera(page, { permission: 'prompt', deny: true, slow: true, dark: true })
    await page.goto(fixture)
    const scan = page.getByRole('button', { name: scanLabel, exact: true })
    await expect(scan).toBeVisible()
    expect(await page.evaluate(() => window.attendanceCameraFixture.started)).toBe(0)
    await scan.click()
    await expect(page.getByText('Opening camera…')).toBeVisible()
    await page.screenshot({ path: testInfo.outputPath('mobile-loading-dark.png') })
    await expect(page.getByRole('alert')).toContainText('Camera unavailable')
    await page.screenshot({ path: testInfo.outputPath('mobile-denial-dark.png') })
  })

  test('stops a camera stream returned after dismissal', async ({ page }) => {
    await stubAttendance(page, () => 'D')
    await stubCamera(page, { permission: 'prompt', slow: true })
    await page.goto(fixture)
    await page.getByRole('button', { name: scanLabel, exact: true }).click()
    await expect.poll(() => page.evaluate(() => window.attendanceCameraFixture.started)).toBe(1)
    await page.getByRole('button', { name: 'Close scanner' }).click()
    await expect.poll(() => page.evaluate(() => window.attendanceCameraFixture.track?.readyState)).toBe('ended')
  })

  for (const transition of ['closed', 'changed', 'expired'] as const) {
    test(`binds a manual camera to its selected occurrence when it is ${transition}`, async ({ page }) => {
      const chemistryId = '30000000-0000-4000-8000-000000000002'
      const storageKey = `pika:attendance-scanner:${studentId}`
      let updated = false
      await page.route('**/api/student/attendance/status', route => {
        const now = Date.now()
        return route.fulfill({
          headers: { 'X-Pika-Student-Id': studentId },
          json: {
            studentId, serverNow: new Date(now).toISOString(),
            nextRefreshAt: new Date(now + 1_000).toISOString(),
            classrooms: [classroomId, chemistryId].map((id, index) => ({
              classroomId: id,
              state: updated && index === 0 && transition === 'closed' ? 'closed' : 'open',
              opensAt: new Date(now - 60_000).toISOString(),
              closesAt: new Date(now + (updated && index === 0 && transition === 'expired' ? -1_000 : 3_600_000)).toISOString(),
              occurrenceBinding: (index === 1 ? 'B' : updated && transition === 'changed' ? 'C' : 'A').repeat(32),
            })),
          },
        })
      })
      await stubCamera(page, { permission: 'prompt' })
      await page.goto(fixture)
      const scan = page.getByRole('button', { name: scanLabel, exact: true })
      const chemistryScan = page.getByRole('button', { name: 'Scan to check in for Chemistry 11', exact: true })
      const dialog = page.getByRole('dialog', { name: 'Scan Check-In' })
      await expect(chemistryScan).toBeVisible()
      await scan.click()
      await expect(dialog.getByRole('status')).toHaveText(scanInstructions)
      const seenKeys = () => page.evaluate(key => Object.keys(JSON.parse(localStorage.getItem(key)!).seen).sort(), storageKey)
      expect(await seenKeys()).toEqual(['A'.repeat(32)])
      await dialog.getByRole('button', { name: 'Close scanner' }).click()
      await expect(dialog).toHaveCount(0)
      // Dismissal still allows an explicit reopen of the same active occurrence.
      await scan.click()
      await expect.poll(() => page.evaluate(() => window.attendanceCameraFixture.started)).toBe(2)
      await expect(dialog.getByRole('status')).toHaveText(scanInstructions)
      expect(await seenKeys()).toEqual(['A'.repeat(32)])

      // B was already open during the manual session and must remain eligible.
      await page.evaluate(() => { window.attendanceCameraFixture.permission = 'granted' })
      updated = true
      await expect.poll(() => page.evaluate(() => window.attendanceCameraFixture.tracks[1]?.readyState)).toBe('ended')
      await expect.poll(() => page.evaluate(() => window.attendanceCameraFixture.started)).toBe(3)
      await expect(dialog.getByRole('status')).toHaveText(scanInstructions)
      expect(await seenKeys()).toContain('B'.repeat(32))
      await dialog.getByRole('button', { name: 'Close scanner' }).click()
      await page.reload()
      await expect(chemistryScan).toBeVisible()
      await expect(dialog).toHaveCount(0)
      expect(await page.evaluate(() => window.attendanceCameraFixture.started)).toBe(0)
    })
  }

  test('omits the scanner outside the pilot and outside an active check-in', async ({ page }) => {
    let occurrence: string | null = 'E'
    await stubAttendance(page, () => occurrence)
    await stubCamera(page, { permission: 'granted' })
    await page.goto(`${fixture}?pilot=off`)
    await expect(page.getByLabel('Attendance check-in is open')).toBeVisible()
    const scan = page.getByRole('button', { name: scanLabel, exact: true })
    await expect(scan).toHaveCount(0)
    occurrence = null
    await page.goto(fixture)
    await expect(page.getByRole('button', { name: /Biology 11/ })).toBeVisible()
    await expect(scan).toHaveCount(0)
    expect(await page.evaluate(() => window.attendanceCameraFixture.started)).toBe(0)
  })

  test('joined home uses separate scan and classroom actions on its eligible card', async ({ page }) => {
    await stubAttendance(page, () => 'H')
    await stubCamera(page, { permission: 'prompt' })
    await page.goto(`${fixture}?home=joined`)
    const scan = page.getByRole('button', { name: scanLabel, exact: true })
    const card = page.getByTestId('joined-classroom-card').filter({ hasText: 'Biology 11' })
    const open = card.getByRole('button', { name: /^Biology 11/ })
    await expect(card.getByRole('button', { name: scanLabel, exact: true })).toBeVisible()
    await expect(page.getByRole('button', { name: 'Scan to check in for Chemistry 11' })).toHaveCount(0)
    await scan.click()
    const dialog = page.getByRole('dialog', { name: 'Scan Check-In' })
    await expect(dialog.getByRole('status')).toHaveText(scanInstructions)
    expect(new URL(page.url()).pathname).toBe(fixture)
    await dialog.getByRole('button', { name: 'Close scanner' }).click()
    await expect(scan).toBeFocused()

    const target = `/classrooms/${classroomId}`
    await page.route(url => url.pathname === target, route => route.fulfill({
      contentType: 'text/html', body: '<h1>Biology 11 Daily</h1>',
    }))
    await open.click()
    await expect(page).toHaveURL(url => url.pathname === target)
  })
})

test('desktop Classrooms keeps the existing attendance display', async ({ page }, testInfo) => {
  await stubAttendance(page, () => 'F')
  await stubCamera(page, { permission: 'granted' })
  await page.goto(fixture)
  await expect(page.getByLabel('Attendance check-in is open')).toBeVisible()
  await expect(page.getByRole('button', { name: scanLabel, exact: true })).toHaveCount(0)
  expect(await page.evaluate(() => window.attendanceCameraFixture.started)).toBe(0)
  await page.screenshot({ path: testInfo.outputPath('desktop-entry-light.png') })
})

const dailyFixture = '/e2e-fixtures/teacher-student-tables?role=student&tab=today&attendanceScanner=on'
const dailyStudentId = '30000000-0000-4000-8000-000000000015'
const dailyClassroomId = '30000000-0000-4000-8000-000000000011'

async function stubDaily(page: Page, state: 'open' | 'closed', now = Date.now()) {
  await page.route('**/api/**', route => {
    const path = new URL(route.request().url()).pathname
    const date = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Toronto', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date(now))
    if (path === '/api/student/attendance/status') return route.fulfill({
      headers: { 'X-Pika-Student-Id': dailyStudentId },
      json: { studentId: dailyStudentId, serverNow: new Date(now).toISOString(), nextRefreshAt: null,
        classrooms: [{ classroomId: dailyClassroomId, state,
          opensAt: new Date(now - 60_000).toISOString(), closesAt: new Date(now + 3_600_000).toISOString(),
          classDate: date, ...(state === 'open' ? { occurrenceBinding: 'D'.repeat(32) } : {}),
        }] },
    })
    let body: object = {}
    if (path === '/api/auth/me') body = { user: { id: dailyStudentId, role: 'student', email: 'student@example.invalid', first_name: 'Fixture', last_name: 'Student' } }
    else if (path.endsWith('/class-days')) body = { class_days: [{ id: '50000000-0000-4000-8000-000000000001', classroom_id: dailyClassroomId, date, prompt_text: 'What is your plan today?', is_class_day: true }] }
    else if (path === '/api/student/entries') body = { entries: [] }
    else for (const suffix of ['assignments', 'announcements', 'lesson-plans', 'materials', 'notifications']) {
      if (path.endsWith(`/${suffix}`)) body = { [suffix.replace('-', '_')]: [] }
    }
    return route.fulfill({ json: body })
  })
}

test.describe('student Daily attendance scanner', () => {
  test.use({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true })

  test('offers a full-width scan action above Daily Log without opening the camera automatically', async ({ page }, testInfo) => {
    await stubDaily(page, 'open')
    await stubCamera(page, { permission: 'granted' })
    const response = await page.goto(dailyFixture)
    expect(response?.headers()['permissions-policy']).toContain('camera=(self)')
    const scan = page.getByRole('button', { name: 'Scan to check in', exact: true })
    const dialog = page.getByRole('dialog', { name: 'Scan Check-In' })
    await expect(scan).toBeVisible()
    await expect(dialog).toHaveCount(0)
    expect(await page.evaluate(() => window.attendanceCameraFixture.started)).toBe(0)
    const viewport = page.viewportSize()!
    const [bounds, log] = await Promise.all([
      scan.boundingBox(),
      page.getByRole('heading', { name: /^Daily Log / }).boundingBox(),
    ])
    expect(bounds).toMatchObject({ width: viewport.width - 32, height: 80 })
    expect(bounds!.y + bounds!.height).toBeLessThan(log!.y)
    await expect(page.getByTestId('student-attendance-status')).toHaveCount(0)
    await page.screenshot({ path: testInfo.outputPath('daily-scan-above-log.png'), scale: 'css' })
    await scan.click()
    await expect(dialog.getByText(scanInstructions, { exact: true })).toBeVisible()
    const footer = dialog.locator('footer')
    await expect(footer.getByRole('heading', { name: 'Scan Check-In', exact: true })).toBeVisible()
    await expect(footer.getByRole('status')).toHaveText(scanInstructions)
    await dialog.getByRole('button', { name: 'Close scanner' }).click()
    await expect(dialog).toHaveCount(0)
    await expect(scan).toBeFocused()
    await expect.poll(() => page.evaluate(() => window.attendanceCameraFixture.track?.readyState)).toBe('ended')
  })

  test('does not offer scanning after check-in closes', async ({ page }) => {
    await stubDaily(page, 'closed')
    await stubCamera(page, { permission: 'granted' })
    const attendanceResponse = page.waitForResponse(response => new URL(response.url()).pathname === '/api/student/attendance/status')
    await page.goto(dailyFixture)
    await attendanceResponse
    await expect(page.getByRole('heading', { name: 'Daily Log' })).toBeVisible()
    await expect(page.getByRole('button', { name: 'Show previous class days' })).toHaveCount(0)
    await expect(page.getByRole('button', { name: 'Scan to check in', exact: true })).toHaveCount(0)
    await expect(page.getByRole('dialog', { name: 'Scan Check-In' })).toHaveCount(0)
    expect(await page.evaluate(() => window.attendanceCameraFixture.started)).toBe(0)
  })

  test('reveals up to five previous class days from today’s card', async ({ page }, testInfo) => {
    const hydrationErrors: string[] = []
    page.on('pageerror', error => {
      if (/hydration/i.test(error.message)) hydrationErrors.push(error.message)
    })
    page.on('console', message => {
      if (message.type() === 'error' && /hydration|hydrated/i.test(message.text())) {
        hydrationErrors.push(message.text())
      }
    })
    const now = new Date()
    const torontoToday = toZonedTime(now, 'America/Toronto')
    const dates = [0, 1, 2, 4, 5, 6, 7, 8].map(offset => format(subDays(torontoToday, offset), 'yyyy-MM-dd'))
    const dateLabels = dates.map(date => format(parseISO(date), 'EEE MMM d'))
    const lessons = Object.fromEntries([
      'Diffusion and osmosis',
      'Cell membranes and transport',
      'Optional reading',
      'Microscopes',
      'Cell structures',
      'Comparing cell types',
      'The cell theory',
      'Introduction to cells',
    ].map((title, index) => [dates[index], title]))
    let earlierReads = 0
    await page.clock.setFixedTime(now)
    await stubDaily(page, 'open', now.getTime())
    await page.route('**/api/classrooms/*/class-days', route => route.fulfill({
      json: {
        class_days: dates.map((date, index) => ({
          id: `50000000-0000-4000-8000-00000000000${index + 1}`,
          classroom_id: dailyClassroomId,
          date,
          prompt_text: 'What is your plan today?',
          is_class_day: index !== 2,
        })),
      },
    }))
    await page.route(url => url.pathname.endsWith('/lesson-plans'), route => {
      const { searchParams } = new URL(route.request().url())
      const start = searchParams.get('start') ?? ''
      const end = searchParams.get('end') ?? ''
      if (start !== end) {
        earlierReads++
        expect({ start, end }).toEqual({ start: dates[6], end: dates[3] })
        if (earlierReads === 1) return route.fulfill({ status: 503, json: {} })
      }
      return route.fulfill({
        json: {
          lesson_plans: dates.filter(date => date >= start && date <= end).map(date => ({
            id: date,
            classroom_id: dailyClassroomId,
            date,
            content: { type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text: lessons[date] }] }] },
          })),
        },
      })
    })
    await page.route(url => url.pathname === '/api/student/entries', route => route.fulfill({
      json: {
        entries: [{
          id: '50000000-0000-4000-8000-000000000003',
          classroom_id: dailyClassroomId,
          student_id: dailyStudentId,
          date: dates[1],
          text: 'Reviewed cell membranes.',
          rich_content: null,
          on_time: true,
        }],
      },
    }))
    await page.goto(dailyFixture)

    const calendar = page.locator('[data-student-today-plan-region]').filter({ visible: true })
    const todayCard = calendar.locator('section').filter({
      has: page.getByRole('heading', { name: 'Today', level: 2 }),
    })
    const previousCards = calendar.locator('section').filter({ hasNot: page.locator('time[aria-current="date"]') })
    const showDays = todayCard.getByRole('button', { name: 'Show previous class days' })
    const hideDays = todayCard.getByRole('button', { name: 'Hide previous class days' })
    await expect(calendar.getByRole('heading', { name: 'Calendar', exact: true })).toHaveCount(0)
    await expect(todayCard.locator('time[aria-current="date"]')).toHaveText('Today')
    await expect(todayCard.locator('time[aria-current="date"]')).toHaveAttribute('datetime', dates[0])
    await expect(page.getByRole('textbox', { name: 'Daily Log' })).toHaveAccessibleDescription(dateLabels[0])
    await expect(todayCard.getByText(lessons[dates[0]], { exact: true })).toBeVisible()
    await expect(showDays).toHaveAttribute('aria-expanded', 'false')
    await expect(showDays).toHaveAttribute('aria-controls', `student-previous-class-days-${dailyClassroomId}`)
    await expect(previousCards).toHaveCount(0)
    expect(earlierReads).toBe(0)

    const chevron = page.getByRole('button', { name: 'Show past logs' })
    const log = page.getByRole('button', { name: `Expand log from ${dateLabels[1]}` })
    await expect(chevron).toBeVisible()
    await expect(log).toHaveCount(0)
    const logLayout = await chevron.evaluate(button => {
      const card = button.closest('div.rounded-lg.bg-surface')!
      const bounds = card.getBoundingClientRect()
      return {
        aboveField: button.getBoundingClientRect().bottom <= card.querySelector('[role="textbox"]')!.getBoundingClientRect().top,
        text: button.textContent,
        target: button.getBoundingClientRect().height,
        width: bounds.width,
        left: bounds.left,
      }
    })
    expect(logLayout.aboveField).toBe(true)
    expect(logLayout.text).toBe('Past logs')
    expect(logLayout.target).toBeGreaterThanOrEqual(44)
    const fullCardWidth = { x: logLayout.left, width: logLayout.width }
    expect(await todayCard.boundingBox()).toMatchObject(fullCardWidth)
    await page.screenshot({ path: testInfo.outputPath('daily-class-days-collapsed.png'), scale: 'css' })

    await showDays.press('Enter')
    await expect(hideDays).toHaveAttribute('aria-expanded', 'true')
    await expect(hideDays).toBeFocused()
    await expect(previousCards.getByRole('heading', { level: 2 })).toHaveText([
      dateLabels[1], dateLabels[3], dateLabels[4], dateLabels[5], dateLabels[6],
    ])
    await expect(calendar.getByRole('alert')).toHaveText(/Earlier lessons could not be loaded/)
    await expect(previousCards.first().getByText(lessons[dates[1]], { exact: true })).toBeVisible()
    await calendar.getByRole('button', { name: 'Retry earlier lessons' }).click()
    await expect(previousCards.last().getByText('The cell theory', { exact: true })).toBeVisible()
    await expect(calendar.getByRole('alert')).toHaveCount(0)
    expect(earlierReads).toBe(2)
    const todayBounds = (await todayCard.boundingBox())!
    let previousBottom = todayBounds.y + todayBounds.height
    for (const card of await previousCards.all()) {
      const bounds = (await card.boundingBox())!
      expect(bounds).toMatchObject(fullCardWidth)
      expect(bounds.y).toBeCloseTo(previousBottom)
      previousBottom = bounds.y + bounds.height
    }
    await previousCards.last().scrollIntoViewIfNeeded()
    await page.screenshot({ path: testInfo.outputPath('daily-class-days-touching.png'), scale: 'css' })

    await hideDays.press('Enter')
    await expect(previousCards).toHaveCount(0)
    await expect(showDays).toBeFocused()

    await chevron.click()
    await expect(log).toBeVisible()
    await expect(log.getByText('Reviewed cell membranes.')).toBeVisible()
    await expect(page.getByRole('button', { name: 'Hide past logs' })).toHaveAttribute('aria-expanded', 'true')
    await expect(previousCards).toHaveCount(0)
    expect(hydrationErrors).toEqual([])
  })
})
