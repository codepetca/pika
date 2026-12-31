import { test, expect } from '@playwright/test'

const roomId = 'room1234567890123456'
const classId = '30000000-0000-4000-8000-000000000001'
const list = { ok: true, rooms: [{ room_id: roomId, label: 'Room 101', can_manage: true, paired: true }, { room_id: 'other123456789012345', label: 'Room 102', can_manage: true, paired: true }], default_room_id: roomId, meeting: { room_id: 'other123456789012345', revision: 3, accepting_until: null } }

test('teacher room move picker', async ({ page }) => {
  await page.route('**/api/teacher/attendance/rooms', route => route.fulfill({ json: route.request().postDataJSON().operation === 'list' ? list : { revision: 4 } }))
  await page.route('**/api/teacher/classrooms', route => route.fulfill({ json: { classrooms: [{ id: classId, title: 'Biology 11' }] } }))
  await page.route('**/api/teacher/attendance/session?**', route => route.fulfill({ json: { session: { state: 'open' } } }))
  await page.goto('/e2e-fixtures/attendance-room?view=move')
  await expect(page.getByRole('button', { name: 'Move Biology 11 here' })).toBeVisible()
  await page.screenshot({ path: '/tmp/pika-room-fixture-move-desktop.png', fullPage: true })
  await page.setViewportSize({ width: 390, height: 844 })
  await page.screenshot({ path: '/tmp/pika-room-fixture-move-mobile.png', fullPage: true })
  await page.getByRole('button', { name: 'Move Biology 11 here' }).click()
  await expect(page.getByRole('button', { name: 'Undo move' })).toBeVisible()
})

test('mocked student result on mobile', async ({ browser }) => {
  const context = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true })
  const page = await context.newPage()
  await page.route('**/api/student/attendance/room-check-in', route => route.fulfill({ json: { results: [{ state: 'needs_staff', title: 'Ask your teacher for help', description: 'Your attendance could not be confirmed.', classroomName: 'Biology 11' }] } }))
  await page.goto('/e2e-fixtures/attendance-room?view=student')
  await expect(page.getByRole('heading', { name: 'Ask your teacher for help' })).toBeVisible()
  await page.screenshot({ path: '/tmp/pika-room-fixture-student-mobile.png', fullPage: true })
  await context.close()
})


test('room check-in opens Today only on a tap after confirmation', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  await page.clock.setFixedTime(new Date('2026-11-13T15:00:00.000Z'))
  let release!: () => void
  const pending = new Promise<void>(resolve => { release = resolve })
  let calls = 0
  const visits: string[] = []
  await page.route(`**/classrooms/${classId}**`, route => {
    visits.push(route.request().url())
    return route.abort()
  })
  await page.route('**/api/student/attendance/room-check-in', async route => {
    calls++
    await pending
    await route.fulfill({ json: { results: [{
      state: 'checked_in', title: 'You are checked in', description: 'Recorded.', attendanceStatus: 'present',
      classroomId: classId, classroomName: 'Biology 11', studentId: '30000000-0000-4000-8000-000000000004',
      occurrenceBinding: 'a'.repeat(32), classDate: '2026-11-13', recordedAt: '2026-11-13T15:00:00.000Z',
      serverNow: '2026-11-13T15:00:00.000Z', validUntil: '2026-11-13T16:00:00.000Z',
    }] } })
  })
  await page.goto('/e2e-fixtures/attendance-room?view=student')
  await expect(page.getByRole('heading', { name: 'Checking you in' })).toBeVisible()
  await expect(page.locator('main .pika-logo')).toBeVisible()
  await expect(page.locator('main a, main .lucide-circle-check')).toHaveCount(0)
  // Fast-forward finite progress to exercise a stalled check-in without a real delay.
  const main = page.locator('main')
  await main.evaluate(root => {
    for (const animation of root.getAnimations({ subtree: true })) {
      if (animation.effect?.getTiming().iterations !== Infinity) animation.finish()
    }
  })
  const hasShimmer = () => main.evaluate(root => root.getAnimations({ subtree: true }).some(({ effect, playState }) =>
    playState === 'running' && effect instanceof KeyframeEffect && effect.getTiming().iterations === Infinity &&
    effect.target && getComputedStyle(effect.target).maskImage !== 'none'
  ))
  expect(await hasShimmer()).toBe(true)
  await page.emulateMedia({ reducedMotion: 'reduce' })
  expect(await hasShimmer()).toBe(false)
  await page.emulateMedia({ reducedMotion: 'no-preference' })
  expect(await hasShimmer()).toBe(true)
  await page.mouse.click(16, 32)
  release()
  const link = page.getByRole('link', { name: 'Open Biology 11 classroom' })
  await expect(link).toHaveAttribute('href', `/classrooms/${classId}?tab=today`)
  await expect(page.locator('main .pika-logo')).toBeHidden()
  await expect(page.locator('main .lucide-circle-check')).toBeVisible()
  expect(await hasShimmer()).toBe(false)
  expect(visits).toEqual([])
  expect(calls).toBe(1)
  // The tap lands outside the centered card.
  await page.mouse.click(16, 32)
  await expect.poll(() => visits.length).toBeGreaterThan(0)
})

test('mocked two-class check-in on mobile', async ({ browser }) => {
  const context = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true })
  const page = await context.newPage()
  await page.clock.setFixedTime(new Date('2026-11-13T15:00:00.000Z'))
  const confirmation = { state: 'checked_in', title: 'Checked in', description: 'Attendance recorded', attendanceStatus: 'present', recordedAt: '2026-11-13T15:00:00.000Z', studentId: '30000000-0000-4000-8000-000000000004', occurrenceBinding: 'a'.repeat(32), classDate: '2026-11-13', serverNow: '2026-11-13T15:00:00.000Z', validUntil: '2026-11-13T16:00:00.000Z' }
  await page.route('**/api/student/attendance/room-check-in', route => route.fulfill({ json: { results: [
    { ...confirmation, classroomId: classId, classroomName: 'Biology 11' },
    { ...confirmation, classroomId: '30000000-0000-4000-8000-000000000005', classroomName: 'Health 11', occurrenceBinding: 'b'.repeat(32) },
  ] } }))
  await page.goto('/e2e-fixtures/attendance-room?view=student')
  await expect(page.getByText('Biology 11')).toBeVisible()
  await expect(page.getByText('Health 11')).toBeVisible()
  await expect(page.getByRole('heading', { name: 'Checked in' })).toHaveCount(2)
  await page.getByRole('link', { name: 'Open Biology 11 classroom' }).click({ trial: true })
  await page.getByRole('link', { name: 'Open Health 11 classroom' }).click({ trial: true })
  await page.screenshot({ path: '/tmp/pika-room-fixture-student-two-classes-mobile.png', fullPage: true })
  await context.close()
})


test('closed student room never calls check-in', async ({ page }) => {
  let calls = 0
  await page.route('**/api/student/attendance/room-check-in', async route => { calls++; await route.abort() })
  await page.goto('/e2e-fixtures/attendance-room?view=closed')
  await expect(page.getByRole('heading', { name: 'Check-in is closed' })).toBeVisible()
  await page.screenshot({ path: '/tmp/pika-room-closed-desktop.png', fullPage: true })
  await page.setViewportSize({ width: 390, height: 844 })
  await page.screenshot({ path: '/tmp/pika-room-closed-mobile.png', fullPage: true })
  expect(calls).toBe(0)
})


test('shared catalog offers ready rooms without room administration', async ({ page }) => {
  await page.route('**/api/teacher/attendance/rooms', async route => {
    const body = route.request().postDataJSON()
    await route.fulfill({ json: body.operation === 'list' ? { ...list, shared_catalog: true, rooms: [
      { ...list.rooms[0], paired: false, attendance_ready: true },
      { ...list.rooms[1], selectable: false },
    ] } : { ok: true, revision: 4 } })
  })
  await page.goto('/e2e-fixtures/attendance-room')
  const dialog = page.getByRole('dialog', { name: 'Attendance Location' })
  await expect(dialog.getByRole('option', { name: 'Room 101' }).first()).toBeEnabled()
  await expect(dialog.getByRole('option', { name: 'Room 102' }).first()).toBeDisabled()
  await expect(dialog.getByRole('button', { name: 'Create room' })).toHaveCount(0)
  await page.screenshot({ path: '/tmp/pika-shared-room-desktop.png', fullPage: true })
  await page.setViewportSize({ width: 390, height: 844 })
  await page.screenshot({ path: '/tmp/pika-shared-room-mobile.png', fullPage: true })
})

test('poster asks before sending student attendance', async ({ page }) => {
  let calls = 0
  await page.route('**/api/student/attendance/room-check-in', route => { calls++; return route.fulfill({ json: { results: [] } }) })
  await page.goto('/e2e-fixtures/attendance-room?view=poster')
  await expect(page.getByRole('button', { name: 'Check in', exact: true })).toBeVisible()
  expect(calls).toBe(0)
  await page.screenshot({ path: '/tmp/pika-poster-confirm-desktop.png', fullPage: true })
  await page.setViewportSize({ width: 390, height: 844 })
  await page.screenshot({ path: '/tmp/pika-poster-confirm-mobile.png', fullPage: true })
  await page.getByRole('button', { name: 'Check in', exact: true }).click()
  await expect.poll(() => calls).toBe(1)
})


test('Daily schedules combine attendance location and student poster', async ({ page }, testInfo) => {
  test.setTimeout(90_000)
  await page.clock.setFixedTime(new Date('2026-11-13T15:00:00Z'))
  await page.addInitScript(() => { window.print = () => { (window as Window & { printed?: boolean }).printed = true } })
  const other = list.rooms[1].room_id
  const unavailable = 'unready1234567890123'
  const requests: Array<Record<string, unknown>> = []
  let meeting = other
  let defaultRoom = other
  let releaseMove!: () => void
  const movePending = new Promise<void>(resolve => { releaseMove = resolve })
  const policy = { classroomId: classId, timezone: 'America/Toronto', sessionStartsLocal: '09:00', sessionEndsLocal: '10:00', sessionEndDayOffset: 0, entryOpensMinutesBefore: 10, presentGraceMinutes: 5, entryClosesMinutesBeforeEnd: 10, absentMinutesBeforeEnd: 0, enabled: true, revision: 1, updatedAt: '2026-11-13T12:00:00Z' }
  await page.route('**/api/**', async route => {
    const url = new URL(route.request().url())
    let body: unknown = {}
    let status = 200
    if (url.pathname.endsWith('/class-days')) body = { class_days: [{ id: 'day-1', classroom_id: classId, date: '2026-11-13', prompt_text: null, is_class_day: true }] }
    else if (url.pathname === '/api/teacher/attendance/policy') body = { policy }
    else if (url.pathname === '/api/teacher/attendance/schedules') body = { schedules: [{ id: null, name: 'Regular schedule', policy }], selectedId: null }
    else if (url.pathname === '/api/teacher/attendance/session') body = { classroomId: classId, classDate: '2026-11-13', integration: 'ready', session: { state: 'not_scheduled', opensAt: null, closesAt: null, sessionStartsAt: null, sessionEndsAt: null, presentThroughAt: null, absentAt: null, revision: null, pendingCommand: false, commandFailed: false }, sync: { state: 'current', confirmedAt: null }, students: [] }
    else if (url.pathname === '/api/teacher/logs') body = { logs: [] }
    else if (url.pathname === '/api/teacher/log-summary') body = { summary_status: 'no_logs', summary: null }
    else if (url.pathname === '/api/teacher/attendance/rooms') {
      const request = route.request().postDataJSON() as Record<string, unknown>
      requests.push(request)
      if (request.operation === 'move') { await movePending; meeting = String(request.room_id); defaultRoom = meeting; body = { revision: 4 } }
      else if (request.operation === 'undo') { meeting = other; body = { ok: true } }
      else if (request.operation === 'default') { defaultRoom = String(request.room_id); body = { ok: true } }
      else if (request.operation === 'poster') body = { label: 'Room 223', student_poster_url: `https://bara.example/rooms/${roomId}/scan?poster=${'a'.repeat(40)}` }
      else body = { ...list, shared_catalog: true, default_room_id: defaultRoom, meeting: { ...list.meeting, room_id: meeting }, rooms: [...list.rooms.map((room, i) => ({ ...room, label: i === 0 ? 'Room 223' : 'Room 224' })), { room_id: unavailable, label: 'Room 103', paired: false, can_manage: false }] }
    } else { status = 404; body = { error: 'Fixture route unavailable' } }
    await route.fulfill({ status, json: body })
  })
  await page.goto('/e2e-fixtures/teacher-daily-attendance?rooms=on', { waitUntil: 'domcontentloaded' })
  await page.getByRole('button', { name: 'More actions' }).click()
  await expect(page.getByRole('menuitem', { name: 'Attendance rooms' })).toHaveCount(0)
  await page.getByRole('button', { name: 'More actions' }).click()
  await page.getByRole('button', { name: 'Attendance hours, 9:00 AM to 10:00 AM' }).click()
  const hours = page.getByRole('dialog', { name: 'Attendance hours' })
  const location = hours.getByRole('button', { name: /Location.*Room 224/ })
  await expect(hours.getByRole('button', { name: 'Apply for today' })).toBeVisible()
  await location.click()
  const dialog = page.getByRole('dialog', { name: 'Attendance location' })
  await expect(dialog.getByText(/Current and future classes/)).toBeVisible()
  const meetingPicker = dialog.getByRole('combobox', { name: 'Attendance Location' })
  await expect(dialog.getByRole('combobox')).toHaveCount(1)
  await expect(meetingPicker).toHaveValue(other)
  await expect(dialog.getByRole('option', { name: 'Room 103 (unpaired)' }).first()).toBeDisabled()
  for (const [size, viewport] of [['desktop', { width: 1440, height: 900 }], ['mobile', { width: 390, height: 844 }]] as const) {
    await page.setViewportSize(viewport)
    for (const theme of ['light', 'dark'] as const) {
      await page.evaluate(value => { document.documentElement.classList.toggle('dark', value === 'dark'); document.documentElement.style.colorScheme = value }, theme)
      await dialog.getByRole('button', { name: 'Back' }).click()
      await expect(location).toBeFocused()
      await expect(hours.getByRole('radio', { name: /Regular/ })).toBeChecked()
      await page.screenshot({ path: testInfo.outputPath(`schedules-${size}-${theme}.png`), animations: 'disabled' })
      await location.click()
      await meetingPicker.scrollIntoViewIfNeeded()
      await page.screenshot({ path: testInfo.outputPath(`rooms-${size}-${theme}.png`), animations: 'disabled' })
      await dialog.getByRole('button', { name: 'Print student poster' }).scrollIntoViewIfNeeded()
      await page.screenshot({ path: testInfo.outputPath(`footer-${size}-${theme}.png`), animations: 'disabled' })
    }
  }
  await meetingPicker.selectOption(roomId)
  await expect(dialog.getByText('Updating attendance location…')).toBeVisible()
  await expect(dialog.getByRole('button', { name: 'Print student poster' })).toBeDisabled()
  await expect(dialog.getByRole('button', { name: 'Back' })).toBeDisabled()
  await page.keyboard.press('Escape')
  await expect(dialog).toBeVisible()
  releaseMove()
  await expect(dialog.getByRole('button', { name: 'Undo location change' })).toBeEnabled()
  for (const [size, viewport] of [['desktop', { width: 1440, height: 900 }], ['mobile', { width: 390, height: 844 }]] as const) {
    await page.setViewportSize(viewport)
    for (const theme of ['light', 'dark'] as const) {
      await page.evaluate(value => { document.documentElement.classList.toggle('dark', value === 'dark'); document.documentElement.style.colorScheme = value }, theme)
      await meetingPicker.scrollIntoViewIfNeeded()
      await page.screenshot({ path: testInfo.outputPath(`room-223-selected-${size}-${theme}.png`), animations: 'disabled' })
    }
  }
  expect(requests.find(request => request.operation === 'move')).toMatchObject({ save_default: true })
  expect(requests.some(request => request.operation === 'default')).toBe(false)
  await expect(dialog.getByText(/Teacher room sticker/)).toHaveCount(0)
  await dialog.getByRole('button', { name: 'Print student poster' }).click()
  await expect(dialog).toHaveCount(0)
  const poster = page.getByRole('dialog', { name: 'Student attendance poster' })
  await expect(poster.getByLabel('Room 223 check in for attendance QR code')).toBeVisible()
  expect(requests.find(request => request.operation === 'poster')).toMatchObject({ classroom_id: classId, room_id: roomId })
  await page.setViewportSize({ width: 1440, height: 900 })
  await page.screenshot({ path: testInfo.outputPath('poster-desktop.png'), animations: 'disabled' })
  await page.setViewportSize({ width: 390, height: 844 })
  await page.screenshot({ path: testInfo.outputPath('poster-mobile.png'), animations: 'disabled' })
  await poster.getByRole('button', { name: 'QR options' }).click()
  await poster.getByRole('menuitem', { name: 'Print poster' }).click()
  expect(await page.evaluate(() => (window as Window & { printed?: boolean }).printed)).toBe(true)
  await poster.getByRole('button', { name: 'Close' }).click()
  await expect(dialog.getByRole('button', { name: 'Undo location change' })).toBeEnabled()
  await expect(meetingPicker).toHaveValue(roomId)
  await dialog.getByRole('button', { name: 'Undo location change' }).click()
  await expect(meetingPicker).toHaveValue(other)
  expect(requests.find(request => request.operation === 'undo')).toMatchObject({ revision: 4 })
})


test('schedules show room loading, error and empty states', async ({ page }, testInfo) => {
  let state: 'loading' | 'error' | 'empty' | 'healthy' = 'loading'
  let schedulesFail = false
  let finishRead!: () => void
  const pending = new Promise<void>(resolve => { finishRead = resolve })
  await page.route('**/api/teacher/attendance/schedules?**', route => route.fulfill(schedulesFail
    ? { status: 503, json: { error: 'Schedules unavailable' } }
    : { json: { schedules: [{ id: null, name: 'Regular schedule', policy: null }], selectedId: null } }))
  await page.route('**/api/teacher/attendance/rooms', async route => {
    if (state === 'loading') { await pending; await route.fulfill({ status: 503, json: { error: 'Room attendance is temporarily unavailable' } }); return }
    if (state === 'error') { await route.fulfill({ status: 503, json: { error: 'Room attendance is temporarily unavailable' } }); return }
    await route.fulfill({ json: state === 'healthy' ? { ...list, shared_catalog: true } : { shared_catalog: true, rooms: [], default_room_id: null, meeting: null } })
  })
  await page.goto('/e2e-fixtures/attendance-room?view=schedules')
  const location = page.getByRole('button', { name: /^Location/ })
  await location.click()
  await expect(page.getByText('Loading rooms…')).toBeVisible()
  await page.screenshot({ path: testInfo.outputPath('rooms-loading.png'), animations: 'disabled' })
  state = 'error'
  finishRead()
  await expect(page.getByRole('dialog', { name: 'Attendance location' }).getByRole('alert')).toContainText('Room attendance is temporarily unavailable')
  await page.screenshot({ path: testInfo.outputPath('rooms-error.png'), animations: 'disabled' })
  state = 'empty'
  await page.reload()
  await location.click()
  await expect(page.getByRole('heading', { name: 'Attendance location' })).toBeVisible()
  await expect(page.getByText('No attendance locations are available.')).toBeVisible()
  await expect(page.getByRole('combobox', { name: 'Attendance Location' })).toHaveCount(0)
  await page.screenshot({ path: testInfo.outputPath('rooms-empty.png'), animations: 'disabled' })
  schedulesFail = true
  state = 'healthy'
  await page.reload()
  const hours = page.getByRole('dialog', { name: 'Attendance hours', exact: true })
  await expect(hours.getByRole('heading', { name: 'Attendance hours unavailable' })).toBeVisible()
  await expect(hours.getByRole('button', { name: 'Try again' })).toBeEnabled()
  await location.click()
  const dialog = page.getByRole('dialog', { name: 'Attendance location' })
  await expect(dialog.getByRole('combobox', { name: 'Attendance Location' })).toBeEnabled()
  await expect(dialog.getByRole('button', { name: 'Print student poster' })).toBeEnabled()
  await page.screenshot({ path: testInfo.outputPath('schedules-error-rooms-healthy.png'), animations: 'disabled' })
})

for (const hasMeeting of [false, true]) {
  test(`legacy location migration remains usable (meeting: ${hasMeeting})`, async ({ page }, testInfo) => {
    const legacy = 'legacy12345678901234'
    let defaultRoom = legacy
    let meeting = legacy
    const requests: Array<Record<string, unknown>> = []
    await page.route('**/api/teacher/attendance/rooms', async route => {
      const request = route.request().postDataJSON(); requests.push(request)
      if (request.operation === 'default' && request.room_id === legacy) return route.fulfill({ status: 403, json: { error: 'Forbidden' } })
      if (request.operation === 'move') { meeting = request.room_id; defaultRoom = request.room_id; return route.fulfill({ json: { revision: 4 } }) }
      if (request.operation === 'default') { defaultRoom = request.room_id; return route.fulfill({ json: { ok: true } }) }
      return route.fulfill({ json: { shared_catalog: true, rooms: [...list.rooms, { room_id: legacy, label: 'Previous room', paired: true, can_manage: false, selectable: false }], default_room_id: defaultRoom, meeting: hasMeeting ? { ...list.meeting, room_id: meeting } : null } })
    })
    await page.goto('/e2e-fixtures/attendance-room')
    const dialog = page.getByRole('dialog', { name: 'Attendance Location' })
    const picker = dialog.getByRole('combobox', { name: 'Attendance Location' })
    await picker.selectOption(roomId)
    await expect(dialog.getByText('Previous location unavailable. Undo is unavailable.')).toBeVisible()
    await expect(dialog.getByRole('button', { name: 'Undo location change' })).toHaveCount(0)
    for (const [size, viewport] of [['desktop', { width: 1440, height: 900 }], ['mobile', { width: 390, height: 844 }]] as const) {
      await page.setViewportSize(viewport)
      for (const theme of ['light', 'dark'] as const) {
        await page.evaluate(value => { document.documentElement.classList.toggle('dark', value === 'dark'); document.documentElement.style.colorScheme = value }, theme)
        await page.screenshot({ path: testInfo.outputPath(`legacy-${size}-${theme}.png`), animations: 'disabled' })
      }
    }
    await picker.selectOption(list.rooms[1].room_id)
    await expect(dialog.getByRole('button', { name: 'Undo location change' })).toBeVisible()
    expect(requests.some(request => request.operation === 'default' && request.room_id === legacy)).toBe(false)
  })
}

test('school location picker supports Custom and school rooms', async ({ page }, testInfo) => {
  let location: string | null = null
  let selectedRoom: string | null = null
  await page.route('**/api/teacher/attendance/rooms', async route => {
    const body = route.request().postDataJSON()
    if (body.operation === 'location') { location = body.location_id; selectedRoom = null; return route.fulfill({ json: { ok: true } }) }
    if (body.operation === 'default') { selectedRoom = body.room_id; return route.fulfill({ json: { ok: true } }) }
    return route.fulfill({ json: { ...list, ...(location ? { shared_catalog: true } : {}), locations: [{ location_id: 'peths', label: 'PETHS' }], location_id: location, rooms: location ? [{ ...list.rooms[0], label: '220' }, { ...list.rooms[1], label: '223' }] : [], default_room_id: selectedRoom, meeting: null } })
  })
  await page.goto('/e2e-fixtures/attendance-room')
  const dialog = page.getByRole('dialog', { name: 'Attendance Location' })
  await expect(dialog.getByText('Use the class QR code for attendance.')).toBeVisible()
  await dialog.getByRole('combobox', { name: 'School location' }).selectOption('peths')
  await expect(dialog.getByRole('combobox', { name: 'Room' })).toContainText('220')
  await dialog.getByRole('combobox', { name: 'Room' }).selectOption('other123456789012345')
  await expect(dialog.getByRole('button', { name: 'Print student poster' })).toBeVisible()
  await page.screenshot({ path: testInfo.outputPath('school-location-desktop.png'), fullPage: true })
  await page.setViewportSize({ width: 390, height: 844 })
  await page.screenshot({ path: testInfo.outputPath('school-location-mobile.png'), fullPage: true })
  await page.emulateMedia({ colorScheme: 'dark' })
  await page.evaluate(() => document.documentElement.classList.add('dark'))
  await page.screenshot({ path: testInfo.outputPath('school-location-mobile-dark.png'), fullPage: true })
  await page.setViewportSize({ width: 1440, height: 900 })
  await page.screenshot({ path: testInfo.outputPath('school-location-desktop-dark.png'), fullPage: true })
  await page.setViewportSize({ width: 390, height: 844 })
  await dialog.getByRole('combobox', { name: 'School location' }).selectOption('')
  await expect(dialog.getByText('Use the class QR code for attendance.')).toBeVisible()
})
