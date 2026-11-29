import { expect, test, type Page } from '@playwright/test'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import QRCode from 'react-qr-code'

const fixture = '/e2e-fixtures/mobile-attendance-scanner'
const studentId = '30000000-0000-4000-8000-000000000004'
const classroomId = '30000000-0000-4000-8000-000000000001'
const preferenceKey = `pika:attendance-scanner:${studentId}`

type CameraFixture = {
  started: number
  track?: MediaStreamTrack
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
  permission: PermissionState
  deny?: boolean
  autoOpen?: boolean
  slow?: boolean
  dark?: boolean
  nativeDetector?: boolean
}) {
  await page.addInitScript(({ permission, deny, autoOpen, slow, dark, nativeDetector, storageKey }) => {
    if (autoOpen) localStorage.setItem(storageKey, JSON.stringify({ autoOpen: true, seen: {} }))
    if (dark) localStorage.setItem('theme', 'dark')
    window.attendanceCameraFixture = { started: 0, code: '' }
    Object.defineProperty(navigator, 'permissions', { value: { query: async () => ({ state: permission }) } })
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
  }, { nativeDetector: true, ...options, storageKey: preferenceKey })
}

test.describe('mobile attendance scanner', () => {
  test.use({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true })

  test('opens by choice, remembers dismissal, and hands a valid scan to Pika', async ({ page }, testInfo) => {
    let occurrence = 'A'
    // The device clock is already past the check-in close reported by the server.
    await page.clock.setFixedTime(new Date(Date.now() + 4 * 60 * 60 * 1000))
    await stubAttendance(page, () => occurrence)
    await stubCamera(page, { permission: 'granted' })
    const response = await page.goto(fixture)
    expect(response?.headers()['permissions-policy']).toContain('camera=(self)')
    const scan = page.getByRole('button', { name: 'Scan to check in' })
    const dialog = page.getByRole('dialog', { name: 'Scan attendance' })
    await expect(scan).toBeVisible()
    await expect(dialog).toHaveCount(0)
    expect(await page.evaluate(() => window.attendanceCameraFixture.started)).toBe(0)
    await page.screenshot({ path: testInfo.outputPath('mobile-entry-light.png') })
    await scan.click()
    await expect(dialog.getByText('Point your camera at the attendance QR.')).toBeVisible()
    await page.screenshot({ path: testInfo.outputPath('mobile-preview-light.png') })
    await dialog.getByRole('switch', { name: 'Open automatically on this device' }).click()
    await page.keyboard.press('Escape')
    await expect(dialog).toHaveCount(0)
    await expect(scan).toBeFocused()
    await expect.poll(() => page.evaluate(() => window.attendanceCameraFixture.track?.readyState)).toBe('ended')
    await page.reload()
    await expect(scan).toBeVisible()
    expect(await page.evaluate(() => window.attendanceCameraFixture.started)).toBe(0)
    await expect(dialog).toHaveCount(0)

    occurrence = 'B'
    await page.evaluate(() => localStorage.setItem('theme', 'dark'))
    await page.reload()
    await expect(dialog.getByText('Point your camera at the attendance QR.')).toBeVisible()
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
    await stubCamera(page, { permission: 'prompt', nativeDetector: false })
    await page.goto(fixture)
    await page.getByRole('button', { name: 'Scan to check in' }).click()
    const dialog = page.getByRole('dialog', { name: 'Scan attendance' })
    await expect(dialog.getByText('Point your camera at the attendance QR.')).toBeVisible()
    const preview = dialog.getByLabel('Camera preview')
    const viewport = await page.evaluate(() => ({ width: window.innerWidth, height: window.innerHeight }))
    const bounds = await preview.boundingBox()
    expect(bounds).toMatchObject({ x: 0, y: 0, width: viewport.width })
    expect(bounds?.height).toBeCloseTo(viewport.height, 0)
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

  test('saved auto-open still waits for a tap if camera permission is needed', async ({ page }, testInfo) => {
    await stubAttendance(page, () => 'C')
    await stubCamera(page, { permission: 'prompt', deny: true, autoOpen: true, slow: true, dark: true })
    await page.goto(fixture)
    const scan = page.getByRole('button', { name: 'Scan to check in' })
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
    await stubCamera(page, { permission: 'granted', slow: true })
    await page.goto(fixture)
    await page.getByRole('button', { name: 'Scan to check in' }).click()
    await expect.poll(() => page.evaluate(() => window.attendanceCameraFixture.started)).toBe(1)
    await page.getByRole('button', { name: 'Close scanner' }).click()
    await expect.poll(() => page.evaluate(() => window.attendanceCameraFixture.track?.readyState)).toBe('ended')
  })

  test('omits the scanner outside the pilot and outside an active check-in', async ({ page }) => {
    let occurrence: string | null = 'E'
    await stubAttendance(page, () => occurrence)
    await stubCamera(page, { permission: 'granted', autoOpen: true })
    await page.goto(`${fixture}?pilot=off`)
    await expect(page.getByLabel('Attendance check-in is open')).toBeVisible()
    const scan = page.getByRole('button', { name: 'Scan to check in' })
    await expect(scan).toHaveCount(0)
    occurrence = null
    await page.goto(fixture)
    await expect(page.getByRole('button', { name: /Biology 11/ })).toBeVisible()
    await expect(scan).toHaveCount(0)
    expect(await page.evaluate(() => window.attendanceCameraFixture.started)).toBe(0)
  })
})

test('desktop Classrooms keeps the existing attendance display', async ({ page }, testInfo) => {
  await stubAttendance(page, () => 'F')
  await stubCamera(page, { permission: 'granted', autoOpen: true })
  await page.goto(fixture)
  await expect(page.getByLabel('Attendance check-in is open')).toBeVisible()
  await expect(page.getByRole('button', { name: 'Scan to check in' })).toHaveCount(0)
  expect(await page.evaluate(() => window.attendanceCameraFixture.started)).toBe(0)
  await page.screenshot({ path: testInfo.outputPath('desktop-entry-light.png') })
})
