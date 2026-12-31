import { verifyTodayFollowUp } from './helpers/today-follow-up'
import { verifyTodayWeek } from './helpers/today-week'
import { verifySplitAttendance } from './helpers/today-split-attendance'
import { verifyAssignmentReturnRefresh } from './helpers/assignment-return-refresh'
import { verifyRepoLightQuotaResume } from './helpers/repolight-quota-resume'
import { verifyTestUnpublication } from './helpers/test-unpublication'
import { verifySignupOwnerContinuity } from './helpers/signup-owner-continuity'
import { verifyLoginRecoveryContinuity } from './helpers/login-recovery-continuity'
import { verifyJoinRetryContinuity } from './helpers/join-retry-continuity'
import { verifyPasswordResetContinuity, verifyLoginSignupTarget } from './helpers/password-reset-continuity'
import { verifySettingsCopyFeedback } from './helpers/settings-copy-feedback'
import { verifyPublicCourseSectionTargets } from './helpers/public-course-section-targets'
import { verifyAttendanceReturnLink } from './helpers/attendance-return-link'
import { verifyCalendarDayInteraction, verifyEmptyCalendarLessonTargets } from './helpers/calendar-day-interaction'
import { verifyCourseGuideContinuity } from './helpers/course-guide-continuity'
import {
  expect,
  test,
  type Locator,
  type Page,
  type TestInfo,
} from '@playwright/test'
import { PLANNED_COURSE_FIXTURE } from '../scripts/seed-planned-course-fixtures'
import type { TeacherAttendanceView } from '../src/lib/teacher-attendance'
import { LONG_ROSTER_SIZE, TABLE_CLASSROOM_ID, mockLongTeacherTable, mockTableShellReads } from './helpers/teacher-student-tables'
import { verifyWorkspaceMotion } from './helpers/workspace-motion'
import { verifyBlueprintRecovery } from './helpers/blueprints-recovery'
import { verifyAssignmentPreviewMotion, verifyAssignmentPreviewPreferenceChange } from './helpers/assignment-preview-motion'
import { verifyAssignmentEditorControls, verifyAssignmentEditorDragShutdown } from './helpers/assignment-editor-exit'
import { verifyAnnouncementMutationFeedback } from './helpers/announcement-mutation-feedback'
import { verifyGradebookRetryFocus } from './helpers/gradebook-retry-focus'
import { verifyStudentGradesContinuity } from './helpers/student-grades-continuity'
import { getTodayInToronto } from '../src/lib/timezone'

const TEACHER_STORAGE = '.auth/teacher.json'
const STUDENT_STORAGE = '.auth/student.json'
const BLUEPRINT_ID = '10000000-0000-4000-8000-000000000101'
const ATTENDANCE_FIXTURE_CLASSROOM_ID = '30000000-0000-4000-8000-000000000001'
const TEST_GRADING_FIXTURE_CLASSROOM_ID = '30000000-0000-4000-8000-000000000011'
const TEST_GRADING_FIXTURE_TEST_ID = '30000000-0000-4000-8000-000000000013'
const PUBLIC_ACTUAL_COURSE_SLUG = 'e2e-test-course-guide'
const IMAGE_REFERENCE_CLASSROOM_ID = '30000000-0000-4000-8000-000000000031'
const IMAGE_REFERENCE_TEST_ID = '30000000-0000-4000-8000-000000000032'
const IMAGE_REFERENCE_PNG_ID = '30000000-0000-4000-8000-000000000033'
const IMAGE_REFERENCE_PNG_PATH = `classrooms/${IMAGE_REFERENCE_CLASSROOM_ID}/tests/${IMAGE_REFERENCE_TEST_ID}/documents/${IMAGE_REFERENCE_PNG_ID}/images/karel-grid.png`

const rolloverBlueprint = {
  id: BLUEPRINT_ID,
  teacher_id: '10000000-0000-4000-8000-000000000001',
  title: 'Computer Science 11',
  subject: 'Computer Science',
  grade_level: 'Grade 11',
  course_code: 'ICS3U',
  term_template: 'Semester 1',
  overview_markdown: '',
  outline_markdown: '',
  resources_markdown: '',
  planned_site_slug: null,
  planned_site_published: false,
  planned_site_config: {
    overview: true,
    outline: true,
    resources: true,
    assignments: true,
    tests: true,
    lesson_plans: true,
  },
  position: 0,
  created_at: '2026-08-17T12:00:00.000Z',
  updated_at: '2026-08-17T12:00:00.000Z',
}

test.setTimeout(90_000)
test.use({ video: process.env.MOTION_RECORD_VIDEO === 'true' ? 'on' : 'off' })

test.describe('Today Follow up', () => {
  test.use({ storageState: { cookies: [], origins: [] } })
  test('prioritizes overlapping concerns and preserves classroom and contact scope', async ({ page }, info) => {
    await verifyTodayFollowUp(page, info)
  })
})

test.describe('Today Week', () => {
  test.use({ storageState: { cookies: [], origins: [] } })
  test('opens at today and keeps date jumps clear of both headers', async ({ page }, info) => {
    await verifyTodayWeek(page, info)
  })
})

test.describe('Today split attendance', () => {
  test.use({ storageState: { cookies: [], origins: [] } })
  test('retains classroom and columns through the last mark', async ({ page }, info) => {
    await verifySplitAttendance(page, info)
  })
})

test.describe('Signup owner continuity', () => {
  test.use({ storageState: { cookies: [], origins: [] } })
  for (const motion of ['no-preference', 'reduce'] as const) {
    test(`preserves full client signup owner recovery ${motion}`, async ({ page }, info) => {
      await verifySignupOwnerContinuity(page, info, motion)
    })
  }
})

test.describe('Login recovery continuity', () => {
  test.use({ storageState: { cookies: [], origins: [] } })
  for (const motion of ['no-preference', 'reduce'] as const) {
    test(`preserves classic Login ownership and Signup footer target ${motion}`, async ({ page }, info) => {
      await verifyLoginRecoveryContinuity(page, info, motion)
    })
  }
})

test.describe('Join retry continuity', () => {
  test.use({ storageState: { cookies: [], origins: [] } })
  for (const motion of ['no-preference', 'reduce'] as const) {
    test(`retains native retry focus and truthful busy states ${motion}`, async ({ page }, testInfo) => {
      await applyProjectTheme(page, testInfo)
      await verifyJoinRetryContinuity(page, testInfo, motion)
    })
  }
})

test.describe('Password reset continuity', () => {
  test.use({ storageState: { cookies: [], origins: [] } })
  for (const motion of ['no-preference', 'reduce'] as const) {
    test(`preserves reset request ownership and recovery ${motion}`, async ({ page }, testInfo) => {
      await verifyPasswordResetContinuity(page, testInfo, motion)
    })
    test(`keeps Sign up navigation comfortably focusable ${motion}`, async ({ page }, testInfo) => {
      await verifyLoginSignupTarget(page, testInfo, motion)
    })
  }
})

test.describe('Public course section targets', () => {
  test.use({ storageState: { cookies: [], origins: [] } })
  for (const motion of ['no-preference', 'reduce'] as const) {
    test(`preserves native section navigation with comfortable targets ${motion}`, async ({ page }, testInfo) => {
      await verifyPublicCourseSectionTargets(page, testInfo, motion)
    })
  }
})

test.describe('Calendar day interaction', () => {
  test.use({ storageState: { cookies: [], origins: [] } })
  for (const role of ['teacher', 'student'] as const) {
    for (const motion of ['no-preference', 'reduce'] as const) {
      test.describe(`${role} ${motion}`, () => {
        test.use({ contextOptions: { reducedMotion: motion } })
        test('reads and dismisses the real Calendar day dialog', async ({ page }, testInfo) => {
          await verifyCalendarDayInteraction(page, testInfo, role, motion)
        })
        if (role === 'teacher') test('keeps empty non-class lesson targets clear of event controls', async ({ page }, testInfo) => {
          await verifyEmptyCalendarLessonTargets(page, testInfo)
        })
      })
    }
  }
})

test.describe('Assignment editor retirement', () => {
  test.use({ storageState: { cookies: [], origins: [] } })
  for (const motion of ['no-preference', 'reduce'] as const) {
    test.describe(motion, () => {
      test.use({ contextOptions: { reducedMotion: motion } })
      test('retires active and pending native drags without breaking reordering', async ({ page }, testInfo) => {
        await verifyAssignmentEditorDragShutdown(page, testInfo)
      })
      test('retires nested controls and closes after the parent publishes Post', async ({ page }, testInfo) => {
        await verifyAssignmentEditorControls(page, testInfo)
      })
    })
  }
})

test.describe('Gradebook retry focus', () => {
  test.use({ storageState: { cookies: [], origins: [] } })
  for (const motion of ['no-preference', 'reduce'] as const) {
    test.describe(motion, () => {
      test.use({ contextOptions: { reducedMotion: motion } })
      test('keeps explicit retry focus in the visible Gradebook workspace', async ({ page }, testInfo) => {
        await verifyGradebookRetryFocus(page, testInfo)
      })
    })
  }
})

test.describe('student Grades continuity', () => {
  test.use({ storageState: { cookies: [], origins: [] } })
  for (const motion of ['no-preference', 'reduce'] as const) {
    test.describe(motion, () => {
      test.use({ contextOptions: { reducedMotion: motion } })
      test('preserves native reactivation and recovery', async ({ page }, testInfo) => {
        test.setTimeout(150_000)
        await applyProjectTheme(page, testInfo)
        await verifyStudentGradesContinuity(page, testInfo)
      })
    })
  }
})

test.describe('Assignment Instructions preview continuity', () => {
  test.use({ storageState: { cookies: [], origins: [] } })
  for (const motion of ['no-preference', 'reduce'] as const) {
    test.describe(motion, () => {
      test.use({ contextOptions: { reducedMotion: motion } })
      test('dismisses the real preview while preserving its editor', async ({ page }, testInfo) => {
        await verifyAssignmentPreviewMotion(page, testInfo, motion)
      })
    })
  }
  test.describe('preference change with controlled exit timer', () => {
    test.use({ contextOptions: { reducedMotion: 'no-preference' } })
    test('removes the retained preview before its exit deadline', async ({ page }, testInfo) => {
      await verifyAssignmentPreviewPreferenceChange(page, testInfo)
    })
  })
})

test.describe('Blueprint required-read recovery', () => {
  test.use({ storageState: { cookies: [], origins: [] } })
  for (const failure of ['list', 'detail'] as const) {
    for (const reducedMotion of ['no-preference', 'reduce'] as const) {
      test(`${failure} retry preserves focus with ${reducedMotion} motion`, async ({ page }, testInfo) => {
        await verifyBlueprintRecovery(page, testInfo, failure, reducedMotion)
      })
    }
  }
})

test.describe('approved classroom workspace motion', () => {
  test.use({ storageState: { cookies: [], origins: [] } })
  for (const surface of ['assignment', 'test', 'student'] as const) {
    for (const reducedMotion of ['no-preference', 'reduce'] as const) {
      test(`${surface} preserves workspace identity with ${reducedMotion} motion`, async ({ page }, testInfo) => {
        await verifyWorkspaceMotion(page, testInfo, surface, reducedMotion)
      })
    }
  }
})

type ExperienceMetadata = {
  theme: 'light' | 'dark'
  viewport: 'desktop' | 'mobile'
}

function getExperienceMetadata(testInfo: TestInfo): ExperienceMetadata {
  const { theme, viewport } = testInfo.project.metadata

  if ((theme !== 'light' && theme !== 'dark') || (viewport !== 'desktop' && viewport !== 'mobile')) {
    throw new Error(`Project ${testInfo.project.name} is missing experience matrix metadata`)
  }

  return { theme, viewport }
}

async function applyProjectTheme(page: Page, testInfo: TestInfo) {
  const { theme } = getExperienceMetadata(testInfo)
  await page.addInitScript((projectTheme) => {
    localStorage.setItem('theme', projectTheme)
  }, theme)
}

async function createKarelGridRaster(page: Page, mimeType: 'image/png' | 'image/jpeg') {
  // Generate a deterministic raster in the browser so image behavior is tested
  // with real PNG/JPEG bytes without storing binary test files in the repo.
  const encoded = await page.evaluate((type) => {
    const canvas = document.createElement('canvas')
    canvas.width = 480
    canvas.height = 360
    const context = canvas.getContext('2d')
    if (!context) throw new Error('Canvas 2D context is unavailable')

    context.fillStyle = '#f8fafc'
    context.fillRect(0, 0, canvas.width, canvas.height)
    context.fillStyle = '#0f172a'
    context.font = '600 24px system-ui'
    context.fillText('Karel world', 28, 38)
    context.strokeStyle = '#94a3b8'
    context.lineWidth = 2
    for (let column = 0; column <= 8; column += 1) {
      const x = 28 + column * 50
      context.beginPath()
      context.moveTo(x, 64)
      context.lineTo(x, 314)
      context.stroke()
    }
    for (let row = 0; row <= 5; row += 1) {
      const y = 64 + row * 50
      context.beginPath()
      context.moveTo(28, y)
      context.lineTo(428, y)
      context.stroke()
    }
    context.fillStyle = '#2563eb'
    context.fillRect(242, 228, 36, 36)
    context.fillStyle = '#f59e0b'
    context.beginPath()
    context.arc(353, 139, 13, 0, Math.PI * 2)
    context.fill()
    return canvas.toDataURL(type, 0.92).split(',')[1]
  }, mimeType)
  return Buffer.from(encoded, 'base64')
}

async function waitForKarelRasterPaint(image: Locator) {
  const decoded = await image.evaluate(async (element) => {
    const raster = element as HTMLImageElement
    await raster.decode()

    const canvas = document.createElement('canvas')
    canvas.width = raster.naturalWidth
    canvas.height = raster.naturalHeight
    const context = canvas.getContext('2d')
    if (!context) throw new Error('Canvas 2D context is unavailable')
    context.drawImage(raster, 0, 0)
    const pixels = context.getImageData(0, 0, canvas.width, canvas.height).data
    let hasKarelBlue = false
    for (let index = 0; index < pixels.length; index += 4) {
      if (pixels[index] < 80 && pixels[index + 1] > 70 && pixels[index + 1] < 140 && pixels[index + 2] > 180) {
        hasKarelBlue = true
        break
      }
    }
    await new Promise<void>((resolve) =>
      requestAnimationFrame(() => requestAnimationFrame(() => resolve()))
    )
    return { width: raster.naturalWidth, height: raster.naturalHeight, hasKarelBlue }
  })

  expect(decoded.width).toBeGreaterThan(1)
  expect(decoded.height).toBeGreaterThan(1)
  expect(decoded.hasKarelBlue).toBe(true)
}

async function verifyStableImageGeometry(image: Locator) {
  await waitForKarelRasterPaint(image)
  const samples = await image.evaluate(async (element) => {
    const viewport = element.parentElement!.parentElement!
    const before = element.getBoundingClientRect()
    const originalGutter = viewport.style.scrollbarGutter
    const samples = [{ width: before.width, height: before.height }]
    // Exercise reserved scrollbar space even on systems with overlay scrollbars.
    viewport.style.scrollbarGutter = 'stable both-edges'
    try {
      for (let frame = 0; frame < 40; frame += 1) {
        await new Promise<void>((resolve) => requestAnimationFrame(() => resolve()))
        const rect = element.getBoundingClientRect()
        samples.push({ width: rect.width, height: rect.height })
      }
    } finally {
      viewport.style.scrollbarGutter = originalGutter
    }
    return samples
  })
  for (const sample of samples) {
    expect(sample.width).toBeCloseTo(samples[0].width, 2)
    expect(sample.height).toBeCloseTo(samples[0].height, 2)
  }
}

function installExamWindowFixture(page: Page) {
  return page.addInitScript(() => {
    Object.defineProperty(window.screen, 'availWidth', { configurable: true, get: () => window.innerWidth })
    Object.defineProperty(window.screen, 'availHeight', { configurable: true, get: () => window.innerHeight })
    Object.defineProperty(Element.prototype, 'requestFullscreen', {
      configurable: true,
      value: () => Promise.resolve(),
    })
  })
}

async function detachSharedAuthFixture(page: Page) {
  // Saved Playwright auth state is reused across projects. A real login rotates
  // the current server-side session, so mutation scenarios must first detach
  // from the shared token or they invalidate unrelated browser contexts.
  await page.context().clearCookies()
}

async function verifyProjectContract(page: Page, testInfo: TestInfo) {
  const { theme, viewport } = getExperienceMetadata(testInfo)
  const expectedWidth = viewport === 'mobile' ? 390 : 1440

  expect(page.viewportSize()?.width).toBe(expectedWidth)
  await expect.poll(() => page.evaluate(() => localStorage.getItem('theme'))).toBe(theme)
  await expect(page.locator('html')).toHaveClass(theme === 'dark' ? /\bdark\b/ : /^(?!.*\bdark\b)/)
  expect(await page.evaluate(() => document.documentElement.scrollWidth > document.documentElement.clientWidth)).toBe(false)
}

async function captureCourseGuideState(page: Page, testInfo: TestInfo, state: string) {
  await page.evaluate(() => document.fonts.ready)
  await page.screenshot({
    path: `/tmp/pika-course-guide-${testInfo.project.name}-${state}.png`,
    fullPage: true,
    animations: 'disabled',
  })
}

async function verifyActiveClassroomTab(page: Page, testInfo: TestInfo, label: 'Daily') {
  const { viewport } = getExperienceMetadata(testInfo)

  if (viewport === 'mobile') {
    await page.getByRole('button', { name: 'Open classroom navigation' }).click()
  }

  await expect(page.getByRole('link', { name: label })).toHaveAttribute('aria-current', 'page')

  if (viewport === 'mobile') {
    await page.keyboard.press('Escape')
    await expect(page.getByRole('button', { name: 'Open classroom navigation' })).toBeVisible()
  }
}

async function enterSeededClassroom(page: Page, role: 'teacher' | 'student') {
  await page.goto('/classrooms', { waitUntil: 'domcontentloaded' })
  const classroom = page.getByRole('button', { name: /Test Classroom/ })
  await expect(classroom).toHaveCount(1)

  const response = await page.request.get(`/api/${role}/classrooms`)
  expect(response.ok()).toBe(true)
  const payload = await response.json() as { classrooms?: Array<{ id: string; title: string }> }
  const seededClassroom = payload.classrooms?.find((item) => item.title === 'Test Classroom')
  if (!seededClassroom) {
    throw new Error(`${role} browser fixture is missing Test Classroom`)
  }

  const tab = role === 'teacher' ? 'daily' : 'today'
  await page.goto(`/classrooms/${seededClassroom.id}?tab=${tab}`, {
    waitUntil: 'domcontentloaded',
    timeout: 60_000,
  })

  return seededClassroom.id
}

async function mockBlueprintRollover(page: Page, classroomId: string) {
  await page.route('**/api/teacher/course-blueprints', async (route) => {
    if (route.request().method() !== 'GET') return route.continue()
    await route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({ blueprints: [rolloverBlueprint] }),
    })
  })
  await page.route(`**/api/teacher/course-blueprints/${BLUEPRINT_ID}/instantiate`, async (route) => {
    expect(route.request().headers()['idempotency-key']).toMatch(
      /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/,
    )
    expect(route.request().postDataJSON()).toEqual({
      title: 'Computer Science 11 - Period 2',
      start_date: '2026-09-08',
      end_date: '2027-01-31',
    })
    await route.fulfill({
      status: 201,
      contentType: 'application/json',
      body: JSON.stringify({
        classroom: {
          id: classroomId,
          title: 'Computer Science 11 - Period 2',
        },
        lesson_mapping: {
          applied_lesson_templates: 2,
          overflow_lesson_templates: ['Final project workshop'],
        },
      }),
    })
  })
}

async function getSeededTeacherClassroomId(page: Page) {
  const response = await page.request.get('/api/teacher/classrooms', { timeout: 60_000 })
  expect(response.ok()).toBe(true)
  const payload = await response.json() as { classrooms?: Array<{ id: string; title: string }> }
  const classroom = payload.classrooms?.find((item) => item.title === 'Test Classroom')
  if (!classroom) throw new Error('Teacher browser fixture is missing Test Classroom')
  return classroom.id
}

test('keeps the Attendance roster compact with inline status controls', async ({ page }, testInfo) => {
  const { viewport } = getExperienceMetadata(testInfo)
  const browserErrors: string[] = []
  page.on('console', (message) => {
    if (message.type() === 'error') browserErrors.push(message.text())
  })
  page.on('pageerror', (error) => browserErrors.push(error.message))
  await applyProjectTheme(page, testInfo)

  const attendanceStatuses = ['present', 'late', 'absent', 'unmarked'] as const
  let hasAttendanceWindow = true
  let attendanceSessionState: 'open' | 'closed' = 'open'
  let attendanceStudents = Array.from({ length: 45 }, (_, index) => {
    const ordinal = String(index + 1).padStart(2, '0')
    const status = attendanceStatuses[index % attendanceStatuses.length]
    const source = index === 1 ? 'staff' : index % 3 === 0 ? 'student_qr' : index % 3 === 1 ? 'staff' : null
    const checkedInAt = source === 'student_qr' || index === 1
      ? `2026-08-17T12:${String(48 + (index % 12)).padStart(2, '0')}:00.000Z`
      : null
    return {
      studentId: `40000000-0000-4000-8000-${String(index + 1).padStart(12, '0')}`,
      firstName: `Student ${ordinal}`,
      lastName: `Alpha${ordinal}`,
      status,
      source,
      checkedInAt,
      revision: status === 'unmarked' ? null : 1,
      hasQrCheckIn: Boolean(checkedInAt),
      hasManualOverride: source === 'staff',
      pendingCommand: false,
      commandFailed: false,
    }
  })

  await page.route('**/api/teacher/attendance/session?**', async (route) => {
    const classDate = new URL(route.request().url()).searchParams.get('date')
    await route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({
        classroomId: ATTENDANCE_FIXTURE_CLASSROOM_ID,
        classDate,
        integration: 'ready',
        session: {
          state: hasAttendanceWindow ? attendanceSessionState : 'not_scheduled',
          opensAt: hasAttendanceWindow ? '2026-08-17T04:45:00.000Z' : null,
          closesAt: hasAttendanceWindow ? '2026-08-18T02:34:00.000Z' : null,
          sessionStartsAt: hasAttendanceWindow ? '2026-08-17T12:55:00.000Z' : null,
          sessionEndsAt: hasAttendanceWindow ? '2026-08-17T13:25:00.000Z' : null,
          presentThroughAt: hasAttendanceWindow ? '2026-08-17T13:00:00.000Z' : null,
          absentAt: hasAttendanceWindow ? '2026-08-17T13:25:00.000Z' : null,
          revision: 1,
          commandFailed: false,
        },
        sync: { state: 'current', confirmedAt: '2026-08-17T12:45:00.000Z' },
        students: attendanceStudents,
      }),
    })
  })
  await page.route('**/api/teacher/attendance/marks', async (route) => {
    const body = route.request().postDataJSON() as {
      marks: Array<{ student_id: string; status: typeof attendanceStatuses[number] | 'automatic' }>
    }
    const statusByStudentId = new Map(body.marks.map((mark) => [mark.student_id, mark.status]))
    attendanceStudents = attendanceStudents.map((student) => {
      const status = statusByStudentId.get(student.studentId)
      return status === 'automatic'
        ? { ...student, source: student.checkedInAt ? 'student_qr' as const : null, hasManualOverride: false }
        : status
          ? { ...student, status, source: 'staff' as const, hasManualOverride: true, revision: (student.revision ?? 0) + 1 }
        : student
    })
    await route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({ outcome: 'applied', appliedCount: body.marks.length }),
    })
  })
  await page.route('**/api/teacher/attendance/policy?**', async (route) => {
    await route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({
        policy: {
          classroomId: ATTENDANCE_FIXTURE_CLASSROOM_ID,
          timezone: 'America/Toronto',
          sessionStartsLocal: '09:00',
          sessionEndsLocal: '10:00',
          sessionEndDayOffset: 0,
          entryOpensMinutesBefore: 10,
          presentGraceMinutes: 5,
          entryClosesMinutesBeforeEnd: 10,
          absentMinutesBeforeEnd: 0,
          enabled: true,
          revision: 1,
          updatedAt: '2026-08-17T12:00:00.000Z',
        },
      }),
    })
  })

  await page.route('**/api/teacher/attendance/schedules?**', async (route) => {
    await route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({ schedules: [{ id: null, name: 'Regular schedule', policy: {
        classroomId: ATTENDANCE_FIXTURE_CLASSROOM_ID, timezone: 'America/Toronto',
        sessionStartsLocal: '09:00', sessionEndsLocal: '10:00', sessionEndDayOffset: 0,
        entryOpensMinutesBefore: 10, presentGraceMinutes: 5,
        entryClosesMinutesBeforeEnd: 10, absentMinutesBeforeEnd: 0,
        enabled: true, revision: 1, updatedAt: '2026-08-17T12:00:00.000Z',
      } }], selectedId: null }),
    })
  })

  await page.goto('/e2e-fixtures/teacher-live-attendance', { waitUntil: 'domcontentloaded' })

  const contextBar = page.getByTestId('attendance-context-bar')
  const primaryControl = page.getByTestId('attendance-primary-control')
  const trailingActions = page.getByTestId('attendance-trailing-actions')
  const scrollPane = page.getByTestId('attendance-student-scroll-pane')
  const dateButton = primaryControl.getByRole('button', { name: 'Go to today' })
  const previousDayButton = primaryControl.getByRole('button', { name: 'Previous day' })
  const nextDayButton = primaryControl.getByRole('button', { name: 'Next day' })
  const attendanceHours = contextBar.getByRole('button', {
    name: 'Attendance hours, Open, 12:45 AM to 10:34 PM',
  })
  if (viewport === 'mobile') await expect(trailingActions).toBeHidden()
  else {
    await expect(attendanceHours).toHaveText('12:45 AM - 10:34 PM')
    await expect(attendanceHours).not.toContainText('Open')
    await expect(attendanceHours).toHaveClass(/bg-success-bg/)
    await expect(trailingActions).toBeVisible()
    await expect(primaryControl.getByRole('button', {
      name: 'Attendance hours, Open, 12:45 AM to 10:34 PM',
    })).toHaveCount(0)
    const [contextBox, attendanceHoursBox] = await Promise.all([
      contextBar.boundingBox(),
      attendanceHours.boundingBox(),
    ])
    expect(contextBox).not.toBeNull()
    expect(attendanceHoursBox).not.toBeNull()
    expect(attendanceHoursBox!.x - contextBox!.x).toBeLessThan(24)
    expect(attendanceHoursBox!.width).toBeLessThan(190)
  }
  await expect(page.getByRole('checkbox')).toHaveCount(46)
  await expect(primaryControl.getByRole('button', {
    name: 'Student actions (select students to enable)',
  })).toBeDisabled()
  await expect(dateButton.locator('svg')).toHaveCount(0)
  await expect(page.getByRole('button', { name: 'Sort Present first, 12 students' })).toBeVisible()
  const [firstStudentRowHeight, presentCountWidth] = await Promise.all([
    page.getByRole('row').nth(1).evaluate((element) => element.getBoundingClientRect().height),
    page.getByRole('button', { name: 'Sort Present first, 12 students' })
      .locator('span')
      .evaluate((element) => element.getBoundingClientRect().width),
  ])
  expect(firstStudentRowHeight).toBeLessThanOrEqual(46)
  expect(presentCountWidth).toBeCloseTo(28, 1)
  await expect(page.getByRole('group', { name: 'Sort attendance by status' }).locator('xpath=ancestor::th')).not.toContainText('Status')
  await expect.poll(() => scrollPane.evaluate((element) => element.scrollHeight > element.clientHeight)).toBe(true)
  expect(await page.evaluate(() => document.body.scrollHeight)).toBeLessThanOrEqual(
    await page.evaluate(() => window.innerHeight + 1),
  )

  const [primaryBox, previousBox, dateBox, nextBox] = await Promise.all([
    primaryControl.boundingBox(),
    previousDayButton.boundingBox(),
    dateButton.boundingBox(),
    nextDayButton.boundingBox(),
  ])
  expect(primaryBox).not.toBeNull()
  expect(previousBox).not.toBeNull()
  expect(dateBox).not.toBeNull()
  expect(nextBox).not.toBeNull()
  expect(Math.abs((primaryBox!.x + primaryBox!.width / 2) - (page.viewportSize()!.width / 2))).toBeLessThan(3)
  expect(Math.abs((previousBox!.x + previousBox!.width) - dateBox!.x)).toBeLessThan(1)
  expect(Math.abs((dateBox!.x + dateBox!.width) - nextBox!.x)).toBeLessThan(1)
  await verifyProjectContract(page, testInfo)
  await page.screenshot({
    path: testInfo.outputPath(`attendance-${viewport}-default.png`),
    animations: 'disabled',
  })

  const checkedInStudentSelection = page.getByRole('checkbox', { name: 'Select Student 01 Alpha01' })
  await checkedInStudentSelection.click()
  await primaryControl.getByRole('button', { name: 'Student actions for 1 selected' }).click()
  await expect(page.getByRole('menuitem', { name: 'Remove QR check-in' })).toBeVisible()
  await page.screenshot({
    path: testInfo.outputPath(`attendance-${viewport}-selected-check-in.png`),
    fullPage: true,
    animations: 'disabled',
  })
  await page.keyboard.press('Escape')
  await checkedInStudentSelection.click()

  if (viewport === 'mobile') {
    await primaryControl.getByRole('button', { name: 'Attendance actions' }).click()
    const sessionActionsMenu = page.getByRole('menu', { name: 'Attendance actions' })
    await expect(sessionActionsMenu.getByRole('menuitem', { name: 'Show attendance QR' })).toBeVisible()
    await expect(sessionActionsMenu.getByRole('menuitem', { name: 'Stop QR check-in' })).toHaveCount(0)
    await expect(sessionActionsMenu.getByRole('menuitem', { name: 'Attendance hours' })).toBeVisible()
    await expect(sessionActionsMenu.getByRole('menuitem', { name: 'Refresh attendance' })).toBeVisible()
    await page.keyboard.press('Escape')
  } else {
    await primaryControl.getByRole('button', { name: 'Show attendance QR' }).hover()
    await expect(page.getByRole('tooltip', { name: 'Show attendance QR' })).toBeVisible()
  }

  const firstStudentStatus = page.getByRole('group', {
    name: 'Attendance status for Student 01 Alpha01',
  })
  for (const [label, selected] of [['Present', true], ['Late', false], ['Absent', false]] as const) {
    const statusButton = firstStudentStatus.getByRole('button', { name: label })
    await expect(statusButton.locator('svg')).toHaveCount(0)
    const geometry = await statusButton.evaluate((element) => {
      const styles = window.getComputedStyle(element)
      const indicatorStyles = window.getComputedStyle(element, '::after')
      const bounds = element.getBoundingClientRect()
      return {
        width: bounds.width,
        height: bounds.height,
        radius: Number.parseFloat(styles.borderTopLeftRadius),
        indicatorWidth: Number.parseFloat(indicatorStyles.width),
        indicatorHeight: Number.parseFloat(indicatorStyles.height),
        indicatorOpacity: Number.parseFloat(indicatorStyles.opacity),
        indicatorShadow: indicatorStyles.boxShadow,
      }
    })
    expect(geometry.width).toBeCloseTo(44, 1)
    expect(geometry.height).toBeCloseTo(44, 1)
    expect(Math.abs(geometry.width - geometry.height)).toBeLessThan(1)
    expect(geometry.radius).toBeGreaterThanOrEqual(geometry.width / 2)
    expect(geometry.indicatorWidth).toBe(20)
    expect(geometry.indicatorHeight).toBe(20)
    expect(geometry.indicatorWidth).toBeLessThan(geometry.width)
    expect(geometry.indicatorOpacity).toBe(selected ? 1 : 0.12)
    expect(geometry.indicatorShadow === 'none').toBe(!selected)
  }
  await expect(firstStudentStatus.getByRole('button', { name: 'Present' })).toHaveAttribute('aria-pressed', 'true')
  await firstStudentStatus.getByRole('button', { name: 'Late' }).click()
  const undoQrCorrection = page.getByRole('button', {
    name: 'Undo manual attendance change for Student 01 Alpha01',
  })
  await expect(undoQrCorrection).toBeVisible()
  const undoBounds = await undoQrCorrection.boundingBox()
  expect(undoBounds).not.toBeNull()
  expect(undoBounds!.width).toBeCloseTo(44, 1)
  expect(undoBounds!.height).toBeCloseTo(44, 1)
  await expect(page.getByTestId('app-message-overlay')).toHaveCount(0)
  await page.getByRole('checkbox', { name: 'Select Student 01 Alpha01' }).click()
  const selectedActions = primaryControl.getByRole('button', { name: 'Student actions for 1 selected' })
  await expect(selectedActions).toBeEnabled()
  await page.screenshot({
    path: testInfo.outputPath(`attendance-${viewport}-manual-with-undo.png`),
    animations: 'disabled',
  })
  await selectedActions.click()
  const selectedActionsMenu = page.getByRole('menu', { name: 'Selected student attendance actions' })
  await expect(selectedActionsMenu.getByRole('menuitem', { name: 'Present' })).toBeVisible()
  await expect(selectedActionsMenu.getByRole('menuitem', { name: 'Late' })).toBeVisible()
  await expect(selectedActionsMenu.getByRole('menuitem', { name: 'Absent' })).toBeVisible()
  await expect(selectedActionsMenu.getByRole('menuitem', { name: 'Use automatic' })).toBeVisible()
  await expect(selectedActionsMenu.getByRole('menuitem', { name: 'Remove QR check-in' })).toBeVisible()
  await page.screenshot({
    path: testInfo.outputPath(`attendance-${viewport}-selected-menu.png`),
    animations: 'disabled',
  })
  await page.keyboard.press('Escape')

  await scrollPane.evaluate((element) => {
    element.scrollTop = element.scrollHeight
  })
  await expect(scrollPane.locator('thead')).toBeVisible()
  await page.getByRole('button', { name: 'Sort Present first, 11 students' }).click()
  await expect(page.getByRole('button', { name: 'Sort Present first, 11 students' })).toHaveAttribute('aria-pressed', 'true')

  if (viewport === 'mobile') {
    const attendanceMenu = primaryControl.getByRole('button', { name: 'Attendance actions' })
    await expect(attendanceMenu).toBeVisible()
    await attendanceMenu.click()
    await expect(page.getByRole('menuitem', { name: 'Refresh attendance' })).toBeVisible()
    await page.getByRole('menuitem', { name: 'Attendance hours' }).click()
  } else {
    await expect(trailingActions.getByRole('button', { name: 'Refresh attendance' })).toBeVisible()
    await attendanceHours.click()
  }
  await expect(page.getByRole('dialog', { name: 'Attendance hours' })).toBeVisible()
  await page.screenshot({
    path: testInfo.outputPath(`attendance-${viewport}-hours-dialog.png`),
    animations: 'disabled',
  })
  if (viewport === 'mobile') {
    await page.getByRole('button', { name: /^Apply for / }).scrollIntoViewIfNeeded()
    await page.screenshot({
      path: testInfo.outputPath(`attendance-${viewport}-hours-dialog-actions.png`),
      fullPage: true,
      animations: 'disabled',
    })
  }
  await page.getByRole('button', { name: 'Close', exact: true }).click()
  if (viewport === 'desktop') {
    attendanceSessionState = 'closed'
    await page.reload({ waitUntil: 'domcontentloaded' })
    const closedHours = page.getByTestId('attendance-context-bar').getByRole('button', {
      name: 'Attendance hours, Closed, 12:45 AM to 10:34 PM',
    })
    await expect(closedHours).toBeVisible()
    await expect(closedHours).not.toHaveClass(/bg-success-bg|bg-warning-bg/)
    await page.screenshot({
      path: testInfo.outputPath('attendance-desktop-closed.png'),
      animations: 'disabled',
    })

    hasAttendanceWindow = false
    await page.getByTestId('attendance-primary-control').getByRole('button', { name: 'Next day' }).click()
    await expect(contextBar.getByRole('button', { name: 'Set attendance hours' })).toBeVisible()
    await page.screenshot({
      path: testInfo.outputPath('attendance-desktop-no-hours.png'),
      animations: 'disabled',
    })
  }
  expect(browserErrors).toEqual([])
})

test('combines Daily logs and entitled Attendance in one teacher work surface', async ({ page }, testInfo) => {
  const { viewport } = getExperienceMetadata(testInfo)
  await page.clock.install({ time: new Date('2026-08-29T14:15:00.000Z') })
  await applyProjectTheme(page, testInfo)
  // Keep the fixture's relative "Today" timestamp stable across calendar days.
  await page.clock.setFixedTime(new Date('2026-08-29T15:00:00.000Z'))
  let attendanceConfigured = true
  let attendanceSessionState: 'open' | 'closed' | 'scheduled' | 'cancelled' = 'open'
  let classroomQrGeneration = 1
  let classroomQrToken = 'a'.repeat(43)
  let loseNextRotationResponse = false

  // Keep the table scrollable even with the compact summary freeing more height.
  const students = Array.from({ length: 32 }, (_, index) => {
    const ordinal = String(index + 1).padStart(2, '0')
    const studentId = `40000000-0000-4000-8000-${String(index + 1).padStart(12, '0')}`
    const status = (['present', 'late', 'absent'] as const)[index % 3]
    return {
      studentId,
      firstName: `Student ${ordinal}`,
      lastName: `Alpha${ordinal}`,
      status,
      source: index % 2 === 0 ? 'student_qr' as const : 'staff' as const,
      checkedInAt: index % 2 === 0 ? `2026-08-29T13:${String(index).padStart(2, '0')}:00.000Z` : null,
      revision: 1,
      hasQrCheckIn: index % 2 === 0,
      hasManualOverride: index === 2 || index % 2 !== 0,
      pendingCommand: false,
      commandFailed: false,
    }
  })

  await page.route(`**/api/classrooms/${ATTENDANCE_FIXTURE_CLASSROOM_ID}/class-days`, async (route) => {
    await route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({
        class_days: [{
          id: '50000000-0000-4000-8000-000000000001',
          classroom_id: ATTENDANCE_FIXTURE_CLASSROOM_ID,
          date: '2026-08-29',
          prompt_text: null,
          is_class_day: true,
        }],
      }),
    })
  })
  await page.route('**/api/teacher/logs?**', async (route) => {
    await route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({
        logs: students.map((student, index) => ({
          student_id: student.studentId,
          student_email: `student${String(index + 1).padStart(2, '0')}@example.com`,
          student_first_name: student.firstName,
          student_last_name: student.lastName,
          entry: index % 3 === 0 ? {
            id: `60000000-0000-4000-8000-${String(index + 1).padStart(12, '0')}`,
            student_id: student.studentId,
            classroom_id: ATTENDANCE_FIXTURE_CLASSROOM_ID,
            date: '2026-08-29',
            text: `Completed a detailed reflection for ${student.firstName} with enough content to demonstrate the full Daily log tooltip.`,
            rich_content: null,
            version: 1,
            minutes_reported: null,
            mood: null,
            created_at: '2026-08-29T14:00:00.000Z',
            updated_at: '2026-08-29T14:00:00.000Z',
            on_time: true,
          } : null,
          history_preview: [],
        })),
      }),
    })
  })
  await page.route('**/api/teacher/log-summary?**', async (route) => {
    await route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({
        summary_status: 'ready',
        summary: {
          overview: 'Students reflected on their progress and next steps.',
          action_items: [{
            studentName: 'Student 02 Alpha02',
            text: 'Student 02 Alpha02 asks whether the lab report needs a graph.',
            detail: 'asks whether the lab report needs a graph.',
            category: 'student_question',
          }],
          generated_at: '2026-08-29T14:10:00.000Z',
        },
      }),
    })
  })
  await page.route('**/api/teacher/attendance/policy?**', async (route) => {
    await route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({ policy: attendanceConfigured ? {
        classroomId: ATTENDANCE_FIXTURE_CLASSROOM_ID,
        timezone: 'America/Toronto',
        sessionStartsLocal: '14:00', sessionEndsLocal: '15:00', sessionEndDayOffset: 0,
        entryOpensMinutesBefore: 10, presentGraceMinutes: 5,
        entryClosesMinutesBeforeEnd: 10, absentMinutesBeforeEnd: 0,
        enabled: true, revision: 1, updatedAt: '2026-08-29T12:00:00.000Z',
      } : null }),
    })
  })
  await page.route('**/api/teacher/attendance/session?**', async (route) => {
    await route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({
        classroomId: ATTENDANCE_FIXTURE_CLASSROOM_ID,
        classDate: new URL(route.request().url()).searchParams.get('date'),
        integration: attendanceConfigured ? 'ready' : 'not_configured',
        session: {
          state: attendanceConfigured ? attendanceSessionState : 'not_scheduled',
          opensAt: attendanceConfigured ? '2026-08-29T17:50:00.000Z' : null,
          closesAt: attendanceConfigured ? '2026-08-29T18:50:00.000Z' : null,
          sessionStartsAt: attendanceConfigured ? '2026-08-29T18:00:00.000Z' : null,
          sessionEndsAt: attendanceConfigured ? '2026-08-29T19:00:00.000Z' : null,
          presentThroughAt: attendanceConfigured ? '2026-08-29T18:05:00.000Z' : null,
          absentAt: attendanceConfigured ? '2026-08-29T19:00:00.000Z' : null,
          revision: attendanceConfigured ? 1 : null,
          pendingCommand: false,
          commandFailed: false,
        },
        sync: attendanceConfigured
          ? { state: 'current', confirmedAt: '2026-08-29T13:20:00.000Z' }
          : { state: 'unavailable', confirmedAt: null },
        students,
      }),
    })
  })
  await page.route('**/api/teacher/attendance/qr?**', async (route) => {
    await route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({
        entryPath: `/attendance/check-in/${'e'.repeat(100)}`,
        expiresAt: '2026-08-29T16:00:00.000Z',
        revision: 2,
      }),
    })
  })
  await page.route('**/api/teacher/attendance/classroom-qr**', async (route) => {
    if (route.request().method() === 'POST') {
      classroomQrGeneration += 1
      classroomQrToken = String.fromCharCode(96 + classroomQrGeneration).repeat(43)
      if (loseNextRotationResponse) {
        loseNextRotationResponse = false
        await route.fulfill({ status: 503, contentType: 'application/json', body: JSON.stringify({ error: 'Response unavailable' }) })
        return
      }
    }
    await route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({
        entryPath: `/attendance/classroom/${classroomQrToken}`,
        generation: classroomQrGeneration,
        rotatedAt: '2026-08-29T15:00:00.000Z',
      }),
    })
  })

  await page.goto('/e2e-fixtures/teacher-daily-attendance', { waitUntil: 'domcontentloaded' })

  const contextBar = page.getByTestId('daily-context-bar')
  const primaryControl = page.getByTestId('daily-primary-control')
  await expect(contextBar).toBeVisible()
  const dateButton = primaryControl.getByRole('button', { name: 'Select Daily date' })
  await expect(dateButton.getByText('Sat Aug 29', { exact: true })).toBeVisible()
  await expect(dateButton.getByText('Today', { exact: true })).toBeVisible()
  if (viewport === 'mobile') {
    const originalSize = page.viewportSize()!
    await page.setViewportSize({ width: 320, height: originalSize.height })
    const hours = primaryControl.getByRole('button', { name: 'Attendance hours, 2:00 PM to 3:00 PM' })
    await expect(hours).toBeInViewport({ ratio: 1 })
    const more = contextBar.getByRole('button', { name: 'More actions' })
    const hoursBox = (await hours.boundingBox())!
    const moreBox = (await more.boundingBox())!
    expect(hoursBox.x + hoursBox.width).toBeLessThanOrEqual(moreBox.x)
    expect(Math.abs(hoursBox.y - (await dateButton.boundingBox())!.y)).toBeLessThan(3)
    await expect(primaryControl.getByRole('button', { name: 'Previous day' })).toBeInViewport({ ratio: 1 })
    const roster = page.getByTestId('daily-student-scroll-pane')
    await expect(roster.getByRole('button', { name: 'Undo override for Student 03 Alpha03' })).toBeInViewport({ ratio: 1 })
    await expect.poll(() => roster.evaluate(el => el.scrollWidth <= el.clientWidth)).toBe(true)
    await primaryControl.getByRole('button', { name: 'Next day' }).click()
    await expect(dateButton.getByText('Aug 30', { exact: true })).toBeVisible()
    await primaryControl.getByRole('button', { name: 'Previous day' }).click()
    await expect(dateButton.getByText('Aug 29', { exact: true })).toBeVisible()
    await page.setViewportSize(originalSize)
  }
  await primaryControl.getByRole('button', { name: 'Previous day' }).click()
  await expect(dateButton.getByText('Fri Aug 28', { exact: true })).toBeVisible()
  await page.clock.setFixedTime(new Date('2026-08-30T15:00:00.000Z'))
  await page.evaluate(() => window.dispatchEvent(new Event('focus')))
  await expect(dateButton.getByText('Fri Aug 28', { exact: true })).toBeVisible()
  await expect(dateButton.getByText('2 days ago', { exact: true })).toBeVisible()
  await page.reload({ waitUntil: 'domcontentloaded' })
  await expect(dateButton.getByText('Sun Aug 30', { exact: true })).toBeVisible()
  await expect(dateButton.getByText('Today', { exact: true })).toBeVisible()
  await page.clock.setFixedTime(new Date('2026-08-29T15:00:00.000Z'))
  await page.reload({ waitUntil: 'domcontentloaded' })
  await expect(dateButton.getByText('Sat Aug 29', { exact: true })).toBeVisible()
  await expect(dateButton.getByText('Today', { exact: true })).toBeVisible()
  await contextBar.getByRole('button', { name: 'More actions' }).click()
  await page.getByRole('menuitem', { name: 'Hide relative date' }).click()
  await expect(dateButton.getByText('Today', { exact: true })).toHaveCount(0)
  await contextBar.getByRole('button', { name: 'More actions' }).click()
  await page.getByRole('menuitem', { name: 'Show relative date' }).click()
  await expect(dateButton.getByText('Today', { exact: true })).toBeVisible()
  await expect(page.getByRole('columnheader', { name: 'Time of scan' })).toHaveCount(viewport === 'desktop' ? 1 : 0)
  await expect(page.getByRole('columnheader', { name: /^Log/ })).toBeVisible()
  await expect(page.getByRole('button', { name: 'Check in for attendance' })).toBeVisible()
  await expect(page.getByRole('button', { name: 'Attendance hours, 2:00 PM to 3:00 PM' })).toHaveText('2:00 PM - 3:00 PM')
  await page.getByRole('button', { name: 'Check in for attendance' }).click()
  const posterDialog = page.getByRole('dialog', { name: 'Check in for attendance' })
  await expect(posterDialog.getByLabel('Daily and Attendance Fixture check in for attendance QR code')).toBeVisible()
  const posterPaths = posterDialog.getByRole('img').locator('svg path')
  await expect(posterPaths).toHaveCount(2)
  await expect(posterDialog.getByRole('img')).toHaveCSS('background-color', 'rgb(255, 255, 255)')
  await expect(posterPaths.nth(0)).toHaveCSS('fill', 'rgba(0, 0, 0, 0)')
  await expect(posterPaths.nth(1)).toHaveCSS('fill', 'rgb(17, 24, 39)')
  await expect(posterDialog.getByText('Daily and Attendance Fixture')).toHaveClass(/text-5xl/)
  const posterInstruction = posterDialog.locator('p').filter({ hasText: /^Check in for attendance$/ })
  await expect(posterInstruction).toHaveClass(/text-3xl/)
  await expect(posterDialog.getByText('2:00 PM - 3:00 PM')).toHaveClass(/text-2xl/)
  const compactOptionsButton = posterDialog.getByRole('button', { name: 'QR options' })
  const desktopSettingsButton = posterDialog.getByRole('button', { name: 'Poster settings' })
  const actionMenuButton = viewport === 'mobile' ? compactOptionsButton : desktopSettingsButton
  const actionMenuName = viewport === 'mobile' ? 'QR options' : 'Poster settings'
  const choosePosterAction = async (name: 'Print poster' | 'Download SVG' | 'Rotate QR') => {
    await actionMenuButton.click()
    await page.getByRole('menu', { name: actionMenuName }).getByRole('menuitem', { name }).click()
  }
  const [posterBox, posterTitleBox, posterQrBox] = await Promise.all([
    posterDialog.boundingBox(),
    posterDialog.getByText('Daily and Attendance Fixture').boundingBox(),
    posterDialog.getByRole('img').boundingBox(),
  ])
  expect(posterBox).not.toBeNull()
  expect(posterTitleBox).not.toBeNull()
  expect(posterQrBox).not.toBeNull()
  if (viewport === 'mobile') {
    const titleToQrGap = posterQrBox!.y - (posterTitleBox!.y + posterTitleBox!.height)
    expect(titleToQrGap).toBeGreaterThanOrEqual(8)
    expect(titleToQrGap).toBeLessThanOrEqual(32)
    await expect(compactOptionsButton).toBeVisible()
    await expect(desktopSettingsButton).toBeHidden()
    await expect(posterInstruction).toBeHidden()
    await expect(posterDialog.getByText('2:00 PM - 3:00 PM')).toBeHidden()
  } else {
    await expect(compactOptionsButton).toBeHidden()
    await expect(desktopSettingsButton).toBeVisible()
  }
  await expect(posterDialog.getByRole('button', { name: 'Print poster' })).toHaveCount(0)
  await expect(posterDialog.getByRole('button', { name: 'Download SVG' })).toHaveCount(0)
  await expect(posterDialog.getByRole('button', { name: 'Rotate QR' })).toHaveCount(0)
  await page.screenshot({
    path: testInfo.outputPath(`attendance-${viewport}-permanent-poster.png`),
    animations: 'disabled',
  })
  await actionMenuButton.click()
  const optionsMenu = page.getByRole('menu', { name: actionMenuName })
  await expect(optionsMenu.getByRole('menuitem')).toHaveText([
    'Print poster',
    'Download SVG',
    'Rotate QR',
  ])
  await page.screenshot({
    path: testInfo.outputPath(`attendance-${viewport}-poster-actions.png`),
    animations: 'disabled',
  })
  await page.keyboard.press('Escape')
  await expect(optionsMenu).toBeHidden()
  const downloadPromise = page.waitForEvent('download')
  await choosePosterAction('Download SVG')
  const download = await downloadPromise
  expect(download.suggestedFilename()).toBe('daily-and-attendance-fixture-attendance-qr.svg')
  await choosePosterAction('Rotate QR')
  const rotateDialog = page.getByRole('dialog', { name: 'Rotate classroom QR?' })
  await expect(rotateDialog).toContainText('current printed poster will stop working immediately')
  await rotateDialog.getByRole('button', { name: 'Rotate QR' }).click()
  await expect(rotateDialog).toBeHidden()
  expect(classroomQrGeneration).toBe(2)
  loseNextRotationResponse = true
  await choosePosterAction('Rotate QR')
  await rotateDialog.getByRole('button', { name: 'Rotate QR' }).click()
  await expect(posterDialog.getByText(/Reload the current QR before printing/)).toBeVisible()
  await expect(posterDialog.getByRole('button', { name: 'Print poster' })).toHaveCount(0)
  await expect(posterDialog.getByRole('button', { name: 'Download SVG' })).toHaveCount(0)
  await expect(posterDialog.getByRole('button', { name: 'QR options' })).toHaveCount(0)
  await expect(posterDialog.getByRole('button', { name: 'Poster settings' })).toHaveCount(0)
  await expect(posterDialog.getByRole('img')).toHaveCount(0)
  await page.screenshot({ path: testInfo.outputPath(`attendance-${viewport}-rotation-recovery.png`) })
  await posterDialog.getByRole('button', { name: 'Try again' }).click()
  await expect(actionMenuButton).toBeVisible()
  expect(classroomQrGeneration).toBe(3)
  await page.evaluate(() => {
    window.print = () => window.dispatchEvent(new Event('afterprint'))
  })
  await choosePosterAction('Print poster')
  await expect.poll(() => page.evaluate(() => document.body.dataset.printClassroomQr ?? null))
    .toBeNull()
  await page.emulateMedia({ media: 'print' })
  await page.evaluate(() => { document.body.dataset.printClassroomQr = 'true' })
  const printLayout = page.locator('[data-classroom-qr-print-layout]')
  const [printHeadingBox, printHoursBox, printSubtitleBox, printQrBox] = await Promise.all([
    printLayout.locator('[data-classroom-qr-print-heading]').boundingBox(),
    printLayout.locator('[data-classroom-qr-print-hours]').boundingBox(),
    printLayout.locator('[data-classroom-qr-print-subtitle]').boundingBox(),
    printLayout.getByRole('img').boundingBox(),
  ])
  await expect(printLayout).toHaveCSS('flex-direction', 'column')
  expect(await page.locator('style[media="print"]').textContent()).toContain('size: portrait')
  expect(printHeadingBox).not.toBeNull()
  expect(printHoursBox).not.toBeNull()
  expect(printSubtitleBox).not.toBeNull()
  expect(printQrBox).not.toBeNull()
  expect(printHeadingBox!.y + printHeadingBox!.height).toBeLessThan(printQrBox!.y)
  expect(printQrBox!.y + printQrBox!.height).toBeLessThan(printHoursBox!.y)
  expect(printHoursBox!.y + printHoursBox!.height).toBeLessThan(printSubtitleBox!.y)
  await page.screenshot({ path: testInfo.outputPath(`attendance-${viewport}-print.png`) })
  await page.emulateMedia({ media: 'screen' })
  await page.evaluate(() => { delete document.body.dataset.printClassroomQr })
  await posterDialog.getByRole('button', { name: 'Close', exact: true }).first().click()
  attendanceSessionState = 'closed'
  const closedSessionResponse = page.waitForResponse((response) =>
    response.url().includes('/api/teacher/attendance/session?') && response.request().method() === 'GET')
  await page.reload({ waitUntil: 'domcontentloaded' })
  await closedSessionResponse
  const closedSessionQrButton = page.getByRole('button', { name: 'Check in for attendance' })
  await expect(closedSessionQrButton).toBeEnabled()
  await page.screenshot({
    path: testInfo.outputPath(`attendance-${viewport}-closed-qr-enabled.png`),
    animations: 'disabled',
  })
  await closedSessionQrButton.click()
  const closedPosterDialog = page.getByRole('dialog', { name: 'Check in for attendance' })
  await expect(closedPosterDialog.getByLabel('Daily and Attendance Fixture check in for attendance QR code')).toBeVisible()
  await closedPosterDialog
    .getByRole('button', { name: 'Close', exact: true }).first().click()
  attendanceSessionState = 'scheduled'
  const scheduledSessionResponse = page.waitForResponse((response) =>
    response.url().includes('/api/teacher/attendance/session?') && response.request().method() === 'GET')
  await page.reload({ waitUntil: 'domcontentloaded' })
  await scheduledSessionResponse
  const scheduledSessionQrButton = page.getByRole('button', { name: 'Check in for attendance' })
  await expect(scheduledSessionQrButton).toBeEnabled()
  await scheduledSessionQrButton.click()
  const scheduledPosterDialog = page.getByRole('dialog', { name: 'Check in for attendance' })
  await expect(scheduledPosterDialog.getByLabel('Daily and Attendance Fixture check in for attendance QR code')).toBeVisible()
  await scheduledPosterDialog
    .getByRole('button', { name: 'Close', exact: true }).first().click()
  attendanceSessionState = 'open'
  await page.goto('/e2e-fixtures/teacher-daily-attendance?classroomQr=off')
  await expect(page.getByRole('button', { name: 'Show attendance QR' })).toBeVisible()
  await contextBar.getByRole('button', { name: 'More actions' }).click()
  await expect(page.getByRole('menuitem', { name: 'Check in for attendance poster' })).toHaveCount(0)
  await page.keyboard.press('Escape')
  await page.getByRole('button', { name: 'Show attendance QR' }).click()
  const liveQrDialog = page.getByRole('dialog', { name: 'Check in for attendance' })
  const liveQr = liveQrDialog.getByLabel('Student attendance check-in QR code')
  await expect(liveQr).toBeVisible()
  const [liveQrBox, viewportSize] = await Promise.all([liveQr.boundingBox(), page.viewportSize()])
  expect(liveQrBox).not.toBeNull()
  expect(Math.abs(liveQrBox!.width - liveQrBox!.height)).toBeLessThanOrEqual(1)
  expect(liveQrBox!.width).toBeGreaterThanOrEqual(Math.min(viewportSize!.width, viewportSize!.height) * 0.7)
  const dialogBox = await liveQrDialog.boundingBox()
  expect(liveQrBox!.x).toBeGreaterThan(dialogBox!.x)
  expect(liveQrBox!.x + liveQrBox!.width).toBeLessThan(dialogBox!.x + dialogBox!.width)
  const svgBox = await liveQr.locator('svg').boundingBox()
  expect(Math.abs(svgBox!.width - svgBox!.height)).toBeLessThanOrEqual(1)
  await page.screenshot({ path: testInfo.outputPath(`attendance-${viewport}-poster-gated.png`), animations: 'disabled' })
  await liveQrDialog.getByRole('button', { name: 'Close' }).click()
  await page.goto('/e2e-fixtures/teacher-daily-attendance')
  await expect(page.getByRole('button', { name: 'Refresh attendance' })).toHaveCount(0)
  const summary = page.getByRole('region', { name: 'Class Log Summary' })
  await expect(summary).toBeVisible()
  await expect(summary.getByText('Summary', { exact: true })).toBeVisible()
  await expect(summary).toContainText('Student 02 asks whether the lab report needs a graph.')
  await expect(summary.getByText('Students reflected on their progress and next steps.')).toHaveCount(0)
  await expect(summary.getByText(/10:10 AM$/)).toHaveCount(0)
  await expect(summary.getByText(/student02/i)).toHaveCount(0)
  const summaryStudent = summary.getByRole('button', { name: 'Go to Student 02 Alpha02 in student table' })
  await expect(summaryStudent).toHaveText('Student 02')
  const scrollPane = page.getByTestId('daily-student-scroll-pane')
  await scrollPane.evaluate((element) => { element.scrollTop = element.scrollHeight })
  await expect.poll(() => scrollPane.evaluate((element) => element.scrollTop)).toBeGreaterThan(0)
  await summaryStudent.click()
  const summaryStudentRow = scrollPane.getByRole('row').filter({
    has: page.getByRole('cell', { name: /^Student 02 Alpha02/ }),
  })
  await expect(summaryStudentRow).toHaveAttribute('aria-selected', 'true')
  await expect(summaryStudentRow).toBeFocused()
  await expect(summary).toBeVisible()
  await expect(page.getByTestId('daily-selected-student-workspace')).toHaveCount(0)
  const verifyRowHover = async (reducedMotion = false) => {
    await page.mouse.move(0, 0)
    await summaryStudentRow.getByRole('cell').first().hover()
    // Sample before the hover settles: mark and undo cells and the row must match on every frame.
    const frames = await summaryStudentRow.evaluate(async (row) => {
      const samples = []
      for (let frame = 0; frame < 3; frame += 1) {
        await new Promise<void>((resolve) => requestAnimationFrame(() => resolve()))
        const rowColor = getComputedStyle(row).backgroundColor
        const markCells = Array.from(row.querySelectorAll('td.bg-inherit'))
        samples.push(markCells.length === 4 && markCells.every(
          (cell) => getComputedStyle(cell).backgroundColor === rowColor,
        ))
      }
      return samples
    })
    expect(frames).toEqual([true, true, true])
    const hasFade = await summaryStudentRow.evaluate((row) => {
      const style = getComputedStyle(row)
      return style.transitionProperty.includes('background-color')
        && style.transitionDuration.split(',').some((duration) => parseFloat(duration) > 0)
    })
    expect(hasFade).toBe(!reducedMotion)
  }
  await verifyRowHover()
  await page.keyboard.press('Escape')
  await expect(summaryStudentRow).toHaveAttribute('aria-selected', 'false')
  await verifyRowHover()
  await page.screenshot({ path: testInfo.outputPath(`daily-attendance-${viewport}-hover.png`) })
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await verifyRowHover(true)
  await page.emulateMedia({ reducedMotion: 'no-preference' })
  const studentResize = scrollPane.getByRole('separator', { name: 'Resize Student column' })
  await expect(studentResize).toHaveCount(viewport === 'desktop' ? 1 : 0)
  const firstRow = scrollPane.getByRole('row').filter({ hasText: 'Student 01 Alpha01' })
  const missingLog = scrollPane.getByRole('row').filter({ hasText: 'Student 02 Alpha02' })
    .getByRole('cell', { name: 'No log for this date', exact: true })
  await expect(missingLog).toBeVisible()
  await expect(missingLog).not.toContainText('—')
  await expect(missingLog.locator('svg')).toHaveCount(0)
  const present = firstRow.getByRole('button', { name: 'Mark Student 01 Alpha01 present' })
  await expect(present).toHaveAttribute('aria-pressed', 'true')
  await expect(present).toHaveText('P')
  const logHeader = scrollPane.getByRole('columnheader', { name: /^Log/ })
  const presentHeader = scrollPane.getByRole('button', { name: /^Sort Present first/ })
  await expect(presentHeader).toHaveText(/^P\s*\d+$/)
  const logLeft = (await logHeader.boundingBox())!.x
  const presentLeft = (await presentHeader.boundingBox())!.x
  if (viewport === 'mobile') {
    expect(logLeft).toBeLessThan(presentLeft)
    await expect(firstRow.getByLabel('Complete', { exact: true })).toBeVisible()
    await expect.poll(async () => (await present.boundingBox())!.height).toBeGreaterThanOrEqual(44)
    await expect.poll(async () => (await present.boundingBox())!.width).toBeGreaterThanOrEqual(44)
  } else {
    expect(logLeft).toBeGreaterThan(presentLeft)
    const longLog = firstRow.getByText(/Completed a detailed reflection for Student 01/)
    await expect(longLog).toHaveAttribute('title', /Completed a detailed reflection/)
    await expect.poll(() => longLog.evaluate(element => element.clientWidth)).toBeGreaterThan(0)
  }
  const overrideUndo = page.getByRole('button', {
    name: 'Undo override for Student 03 Alpha03',
  })
  await expect(overrideUndo).toBeVisible()
  const overrideCell = overrideUndo.locator('xpath=ancestor::td')
  await expect.poll(() => overrideCell.evaluate((element) => element.scrollWidth <= element.clientWidth)).toBe(true)

  await page.screenshot({
    path: testInfo.outputPath(`daily-attendance-${viewport}-default.png`),
    animations: 'disabled',
  })

  const firstStudentCell = page.getByRole('cell', { name: /^Student 01 Alpha01/ })
  await firstStudentCell.click()
  await expect(page.getByTestId('daily-selected-student-workspace')).toBeVisible()
  await page.screenshot({
    path: testInfo.outputPath(`daily-attendance-${viewport}-student-selected.png`),
    animations: 'disabled',
  })

  await page.keyboard.press('Escape')
  await expect(page.getByTestId('daily-selected-student-workspace')).toHaveCount(0)
  await expect(page.getByRole('columnheader', { name: /^Log/ })).toBeVisible()

  await firstStudentCell.click()
  await expect(page.getByTestId('daily-selected-student-workspace')).toBeVisible()
  await contextBar.getByRole('button', { name: 'More actions' }).click()
  await expect(page.getByTestId('daily-selected-student-workspace')).toHaveCount(0)
  await page.keyboard.press('Escape')

  await expect.poll(() => scrollPane.evaluate((element) => element.scrollHeight > element.clientHeight)).toBe(true)
  await scrollPane.evaluate((element) => {
    element.scrollTop = element.scrollHeight
  })
  const [scrollPaneBox, tableHeadBox] = await Promise.all([
    scrollPane.boundingBox(),
    scrollPane.locator('thead').boundingBox(),
  ])
  expect(scrollPaneBox).not.toBeNull()
  expect(tableHeadBox).not.toBeNull()
  expect(Math.abs(tableHeadBox!.y - scrollPaneBox!.y)).toBeLessThanOrEqual(1)

  await expect(page.getByRole('checkbox', { name: /Select Student/ })).toHaveCount(0)
  await expect(page.getByRole('button', { name: /Student actions/ })).toHaveCount(0)
  await expect(page.getByRole('button', { name: 'Mark Student 01 Alpha01 present' })).toBeVisible()

  await contextBar.getByRole('button', { name: 'More actions' }).click()
  await page.getByRole('menuitem', { name: 'Show ID column' }).click()
  await expect(firstRow.getByText('student01', { exact: true }).filter({ visible: true })).toBeVisible()
  await expect.poll(() => scrollPane.evaluate(el => el.scrollWidth <= el.clientWidth)).toBe(true)
  if (viewport === 'desktop') {
    const original = page.viewportSize()!
    await page.setViewportSize({ ...original, width: 1100 })
    await firstStudentCell.click()
    await expect(page.getByTestId('daily-selected-student-workspace')).toBeVisible()
    await expect.poll(() => scrollPane.evaluate(el => el.clientWidth)).toBeLessThan(640)
    await expect(firstStudentCell.getByText('student01', { exact: true })).toBeVisible()
    await expect(overrideUndo).toBeInViewport({ ratio: 1 })
    await expect.poll(() => scrollPane.evaluate(el => el.scrollWidth <= el.clientWidth)).toBe(true)
    await page.keyboard.press('Escape')
    await page.setViewportSize(original)
    await expect(studentResize).toBeVisible()
  }
  await contextBar.getByRole('button', { name: 'More actions' }).click()
  await page.getByRole('menuitem', { name: 'Hide ID column' }).click()
  await expect(firstRow.getByText('student01', { exact: true })).toHaveCount(0)
  await expect(page.getByRole('columnheader', { name: 'ID', exact: true })).toHaveCount(0)
  await expect(page.getByRole('separator', { name: 'Resize ID column' })).toHaveCount(0)

  await page.screenshot({
    path: testInfo.outputPath(`daily-attendance-${viewport}-selected-id-hidden.png`),
    animations: 'disabled',
  })
  await verifyProjectContract(page, testInfo)

  attendanceSessionState = 'closed'
  await page.evaluate(() => window.localStorage.setItem('teacher-daily:show-id', 'true'))
  await page.goto(page.url(), { waitUntil: 'domcontentloaded' })
  await expect(page.getByRole('button', { name: 'Check in for attendance' })).toBeEnabled()
  await expect(page.getByRole('button', { name: 'Mark Student 01 Alpha01 present' })).toBeEnabled()
  await page.screenshot({
    path: testInfo.outputPath(`daily-attendance-${viewport}-closed.png`),
    animations: 'disabled',
  })

  attendanceSessionState = 'scheduled'
  await page.goto(page.url(), { waitUntil: 'domcontentloaded' })
  await expect(page.getByRole('checkbox', { name: /Select Student/ })).toHaveCount(0)
  await expect(page.getByRole('button', { name: /Student actions/ })).toHaveCount(0)
  await expect(page.getByRole('button', { name: 'Mark Student 01 Alpha01 present' })).toBeEnabled()
  await expect(page.getByRole('button', { name: 'Check in for attendance' })).toBeEnabled()
  await contextBar.getByRole('button', { name: 'More actions' }).click()
  await expect(page.getByRole('menuitemcheckbox', { name: 'Open attendance' })).toHaveCount(0)
  await page.keyboard.press('Escape')
  await page.screenshot({
    path: testInfo.outputPath(`daily-attendance-${viewport}-scheduled.png`),
    animations: 'disabled',
  })

  attendanceSessionState = 'cancelled'
  await page.goto(page.url(), { waitUntil: 'domcontentloaded' })
  await expect(page.getByRole('button', { name: 'Mark Student 01 Alpha01 present' })).toBeEnabled()
  await contextBar.getByRole('button', { name: 'More actions' }).click()
  await expect(page.getByRole('menuitem', { name: 'Edit attendance' })).toBeEnabled()
  await page.screenshot({
    path: testInfo.outputPath(`daily-attendance-${viewport}-cancelled-manual-enabled.png`),
    animations: 'disabled',
  })
  await page.keyboard.press('Escape')

  attendanceConfigured = false
  await page.goto(page.url(), { waitUntil: 'domcontentloaded' })
  await expect(page.getByText('Attendance hours are not configured.', { exact: false })).toBeVisible()
  await expect(page.getByRole('checkbox', { name: /Select Student/ })).toHaveCount(0)
  await expect(page.getByRole('button', { name: /Student actions/ })).toHaveCount(0)
  await expect(page.getByRole('alert').getByRole('button', { name: 'Set attendance hours' })).toBeVisible()
  await expect(page.getByRole('button', { name: 'Check in for attendance' })).toBeEnabled()
  await page.screenshot({
    path: testInfo.outputPath(`daily-attendance-${viewport}-unconfigured.png`),
    animations: 'disabled',
  })
  await page.goto('/e2e-fixtures/teacher-daily-attendance?attendance=off', { waitUntil: 'domcontentloaded' })

  const dailyOnlyContextBar = page.getByTestId('daily-context-bar')
  await expect(dailyOnlyContextBar).toBeVisible()
  const dailyOnlyDateButton = dailyOnlyContextBar.getByRole('button', { name: 'Select Daily date' })
  await expect(dailyOnlyDateButton.getByText('Sat Aug 29', { exact: true })).toBeVisible()
  await expect(dailyOnlyDateButton.getByText('Today', { exact: true })).toBeVisible()
  await expect(page.getByRole('button', { name: 'Attendance actions' })).toHaveCount(0)
  await expect(page.getByRole('button', { name: 'Show attendance QR' })).toHaveCount(0)
  await expect(page.getByRole('button', { name: /Student actions/ })).toHaveCount(0)
  await expect(page.getByRole('checkbox', { name: /Select Student/ })).toHaveCount(0)
  await expect(page.getByRole('columnheader', { name: 'Time of scan' })).toHaveCount(0)
  await expect(page.getByRole('group', { name: 'Sort attendance by status' })).toHaveCount(0)
  if (viewport === 'mobile') await expect(scrollPane.getByText('student01', { exact: true }).filter({ visible: true })).toBeVisible()
  else await expect(page.getByRole('columnheader', { name: 'ID', exact: true })).toBeVisible()

  await dailyOnlyContextBar.getByRole('button', { name: 'More actions' }).click()
  const menu = dailyOnlyContextBar.getByRole('menu')
  await expect(menu).not.toContainText(/Sort by|First name|Last name/)
  const gridlines = menu.getByRole('menuitemcheckbox', { name: 'Show gridlines' })
  await expect(page.getByRole('menuitem', { name: 'Hide ID column' })).toBeVisible()
  await expect(page.getByRole('menuitem', { name: 'Hide relative date' })).toBeVisible()
  await page.screenshot({
    path: testInfo.outputPath(`daily-only-${viewport}-more-menu.png`),
    animations: 'disabled',
  })
  if (viewport === 'mobile') {
    const original = page.viewportSize()!
    await page.setViewportSize({ width: 667, height: 320 })
    await page.keyboard.press('End')
    await expect(gridlines).toBeFocused()
    await expect(gridlines).toBeInViewport({ ratio: 1 })
    await expect(dailyOnlyDateButton).toBeInViewport({ ratio: 1 })
    await page.setViewportSize(original)
  }
  await page.keyboard.press('Escape')
  const header = scrollPane.getByRole('columnheader', { name: /^(First|Last) name/ })
  const student = header.getByRole('button')
  await expect(student).toHaveAccessibleName('Last name, Sort by first name')
  await student.click()
  await expect(student).toHaveAccessibleName('First name, Sort by last name')
  await expect(header).toHaveAttribute('aria-sort', 'ascending')
  await student.press('Enter')
  await expect(student).toHaveAccessibleName('Last name, Sort by first name')
  await expect(header).toHaveAttribute('aria-sort', 'ascending')
  await expect(page.getByRole('menu')).toHaveCount(0)
  await student.click()
  await scrollPane.getByRole('button', { name: 'Log', exact: true }).click()
  await expect(student).toHaveAccessibleName('First name, Restore alphabetical order')
  await student.click()
  await expect(student).toHaveAccessibleName('First name, Sort by last name')
  await expect(header).toHaveAttribute('aria-sort', 'ascending')
  await page.reload({ waitUntil: 'domcontentloaded' })
  await expect(student).toHaveAccessibleName('First name, Sort by last name')
  await expect(header).toHaveAttribute('aria-sort', 'ascending')
  await verifyProjectContract(page, testInfo)
})

test.describe('Daily scroll containment', () => {
  test.use({ storageState: TEACHER_STORAGE })
  for (const surface of ['fixture', 'classroom'] as const) {
    for (const reducedMotion of ['no-preference', 'reduce'] as const) {
      test(`contains Daily table scrolling with ${reducedMotion} motion in ${surface}`, async ({ page }, testInfo) => {
        await applyProjectTheme(page, testInfo)
        await page.emulateMedia({ reducedMotion })
        await page.clock.setFixedTime(new Date('2026-08-29T15:00:00.000Z'))

        await mockTableShellReads(page)
        const classroomId = surface === 'classroom' ? TABLE_CLASSROOM_ID : ATTENDANCE_FIXTURE_CLASSROOM_ID
        const logs = Array.from({ length: 45 }, (_, index) => ({
          student_id: `40000000-0000-4000-8000-${String(index + 1).padStart(12, '0')}`,
          student_email: `student${index + 1}@example.com`,
          student_first_name: `Student ${String(index + 1).padStart(2, '0')}`,
          student_last_name: `Alpha${String(index + 1).padStart(2, '0')}`,
          entry: null,
          history_preview: [],
        }))
        await page.route(`**/api/classrooms/${classroomId}/class-days`, (route) =>
          route.fulfill({ json: { class_days: [{
            id: '50000000-0000-4000-8000-000000000001',
            classroom_id: classroomId,
            date: '2026-08-29',
            prompt_text: null,
            is_class_day: true,
          }] } }),
        )
        await page.route('**/api/teacher/logs?**', (route) => route.fulfill({ json: { logs } }))
        await page.route('**/api/teacher/student-history?**', (route) =>
          route.fulfill({ json: { entries: [] } }),
        )
        await page.route('**/api/teacher/log-summary?**', (route) =>
          route.fulfill({ json: { summary_status: 'no_logs', summary: null } }),
        )
        await page.route('**/api/teacher/attendance/policy?**', (route) =>
          route.fulfill({ json: { policy: null } }),
        )
        await page.route('**/api/teacher/attendance/session?**', (route) => route.fulfill({ json: {
          classroomId,
          classDate: '2026-08-29',
          integration: 'not_configured',
          session: {
            state: 'not_scheduled', opensAt: null, closesAt: null,
            sessionStartsAt: null, sessionEndsAt: null, presentThroughAt: null, absentAt: null,
            revision: null, pendingCommand: false, commandFailed: false,
          },
          sync: { state: 'unavailable', confirmedAt: null },
          students: [],
        } }))
        await page.goto(surface === 'classroom'
          ? '/e2e-fixtures/teacher-student-tables?tab=daily'
          : '/e2e-fixtures/teacher-daily-attendance')
        const scrollPane = page.getByTestId('daily-student-scroll-pane')
        await expect(scrollPane.getByRole('row')).toHaveCount(logs.length + 1)
        if (surface === 'fixture') {
          await expect(scrollPane.getByText('No QR check-in', { exact: true })).toHaveCount(logs.length)
        }

        async function verifyScrollContainment(state: 'table' | 'selected') {
          await expect.poll(() => scrollPane.evaluate((element) => element.scrollHeight > element.clientHeight)).toBe(true)
          await expect.poll(() => page.evaluate(() => document.documentElement.scrollHeight)).toBeLessThanOrEqual(page.viewportSize()!.height + 1)
          // Selection restores remembered scroll in a layout effect; scroll after it settles.
          await expect.poll(() => scrollPane.evaluate((element) => {
            element.scrollTop = element.scrollHeight
            return element.scrollTop
          })).toBeGreaterThan(0)
          await expect.poll(() => page.evaluate(() => document.documentElement.scrollHeight)).toBeLessThanOrEqual(page.viewportSize()!.height + 1)
          await expect.poll(() => scrollPane.evaluate((element) => {
            const head = element.querySelector('thead')!
            return Math.abs(head.getBoundingClientRect().y - element.getBoundingClientRect().y)
          })).toBeLessThanOrEqual(1)
          const paneBox = await scrollPane.boundingBox()
          // Scrolling beyond the table must not reveal blank document space.
          await page.mouse.move(paneBox!.x + paneBox!.width / 2, paneBox!.y + paneBox!.height / 2)
          await page.mouse.wheel(0, 1000)
          await expect.poll(() => page.evaluate(() => window.scrollY)).toBe(0)
          const { theme, viewport } = getExperienceMetadata(testInfo)
          await page.screenshot({
            path: testInfo.outputPath(`daily-scroll-${surface}-${viewport}-${theme}-${reducedMotion}-${state}.png`),
            animations: 'disabled',
          })
        }

        await verifyScrollContainment('table')
        const originalScroller = await scrollPane.elementHandle()
        await scrollPane.evaluate((element) => { element.scrollTop = 0 })
        const firstCell = page.getByRole('cell', { name: /^Student 01 Alpha01/ })
        const originalRow = await firstCell.locator('..').elementHandle()
        const measurements = await firstCell.evaluate(async (cell) => {
          const samples: Array<{ elapsedMs: number; width: number; opacity: number }> = []
          const started = performance.now()
          ;(cell as HTMLElement).click()
          await new Promise<void>((resolve) => {
            function measure() {
              const inspector = document.querySelector<HTMLElement>('[data-workspace-inspector]')!
              samples.push({
                elapsedMs: performance.now() - started,
                width: inspector.getBoundingClientRect().width,
                opacity: Number(getComputedStyle(inspector).opacity),
              })
              if (performance.now() - started < 350) requestAnimationFrame(measure)
              else resolve()
            }
            requestAnimationFrame(measure)
          })
          const inspector = document.querySelector<HTMLElement>('[data-workspace-inspector]')!
          return { samples, transitionDuration: getComputedStyle(inspector).transitionDuration }
        })
        await testInfo.attach('Daily inspector motion measurements', {
          body: JSON.stringify(measurements, null, 2),
          contentType: 'application/json',
        })
        expect(measurements.transitionDuration).toBe(reducedMotion === 'reduce' ? '0s' : '0.2s')
        if (reducedMotion === 'no-preference') {
          expect(measurements.samples.some((sample) => sample.opacity > 0 && sample.opacity < 1)).toBe(true)
        }
        await expect(page.getByTestId('daily-selected-student-workspace')).toBeVisible()
        expect(await scrollPane.evaluate((element, original) => element === original, originalScroller)).toBe(true)
        expect(await firstCell.locator('..').evaluate((element, original) => element === original, originalRow)).toBe(true)
        await verifyScrollContainment('selected')
        await page.keyboard.press('Escape')
        await expect(page.getByTestId('daily-selected-student-workspace')).toHaveCount(0)
        expect(await scrollPane.evaluate((element, original) => element === original, originalScroller)).toBe(true)
        await expect(page.locator('[data-workspace-inspector]')).toHaveAttribute('inert', '')
      })
    }
  }
})

test.describe('Teacher student-table scroll containment', () => {
  test.use({ storageState: TEACHER_STORAGE })
  for (const surface of ['roster', 'gradebook', 'assignment', 'test', 'attendance'] as const) {
    for (const reducedMotion of ['no-preference', 'reduce'] as const) {
      test(`contains long ${surface} student tables with ${reducedMotion} motion`, async ({ page }, testInfo) => {
        await applyProjectTheme(page, testInfo)
        await page.emulateMedia({ reducedMotion })
        const classroomId = TABLE_CLASSROOM_ID
        await page.clock.setFixedTime(new Date('2026-08-17T15:00:00Z'))
        await mockTableShellReads(page)
        const { route, pane } = await mockLongTeacherTable(page, surface, classroomId)
        await page.goto(surface === 'attendance' ? route : `/e2e-fixtures/teacher-student-tables?${route.split('?')[1]}`)
        const { viewport } = getExperienceMetadata(testInfo)
        // Narrow Gradebook replaces the roster with a student selector and assessment panel.
        if (surface === 'gradebook' && viewport === 'mobile') {
          const selector = page.getByRole('combobox', { name: 'Student' })
          await expect(selector.locator('option')).toHaveCount(LONG_ROSTER_SIZE + 1)
          const controls = page.getByRole('region', { name: 'Gradebook controls' })
          const label = controls.getByText('Reveal Grades', { exact: true })
          const visibility = controls.getByRole('switch', { name: 'Reveal Grades for the whole class' })
          await expect(label).toBeHidden()
          await expect(visibility).toBeInViewport({ ratio: 1 })
          await selector.selectOption({ label: 'Student 45 Alpha45' })
          await expect(label).toBeHidden()
          await expect(visibility).toBeInViewport({ ratio: 1 })
          await expect(page.getByRole('region', { name: 'Student 45 Alpha45 assessment details' })).toBeVisible()
          await page.screenshot({ path: testInfo.outputPath(`long-${surface}-${reducedMotion}-selector.png`), animations: 'disabled' })
          await page.setViewportSize({ width: 320, height: 700 })
          await expect(selector).toBeInViewport({ ratio: 1 })
          await expect(controls.getByRole('button', { name: 'Show %', exact: true })).toBeInViewport({ ratio: 1 })
          await expect(label).toBeHidden()
          await expect(visibility).toBeInViewport({ ratio: 1 })
          await expect(controls.getByRole('button', { name: 'Gradebook more actions' })).toBeInViewport({ ratio: 1 })
          const studentBounds = await selector.boundingBox()
          const switchBounds = await visibility.boundingBox()
          expect(Math.abs(studentBounds!.y - switchBounds!.y)).toBeLessThan(2)
          return
        }
        const scrollPane = page.getByTestId(pane)
        await expect.poll(() => scrollPane.getByRole('row').count()).toBeGreaterThanOrEqual(LONG_ROSTER_SIZE + 1)
        if (surface === 'assignment' || surface === 'test') {
          await page.mouse.move(1, 1)
          await expect(scrollPane).toHaveCSS('scrollbar-gutter', 'stable')
          await expect(scrollPane).toHaveCSS('scrollbar-width', 'thin')
          // Finish workspace entry/split animations before comparing scrollbar geometry.
          await page.screenshot({ path: testInfo.outputPath(`${surface}-scrollbar-idle.png`), animations: 'disabled' })
          const geometry = () => scrollPane.evaluate(element => ({
            width: element.clientWidth, height: element.clientHeight, scrollWidth: element.scrollWidth,
          }))
          const idle = await geometry()
          await scrollPane.hover()
          expect(await geometry()).toEqual(idle)
          await page.screenshot({ path: testInfo.outputPath(`${surface}-scrollbar-hover.png`), animations: 'disabled' })
          const selectAll = scrollPane.getByRole('checkbox').first()
          await selectAll.focus()
          await page.mouse.move(1, 1)
          await expect(selectAll).toBeFocused()
          expect(await geometry()).toEqual(idle)
          await page.screenshot({ path: testInfo.outputPath(`${surface}-scrollbar-focus.png`), animations: 'disabled' })
          if (idle.scrollWidth > idle.width) {
            // Retain genuine horizontal scrolling on narrow layouts.
            await scrollPane.evaluate(element => { element.scrollLeft = element.scrollWidth })
            expect(await scrollPane.evaluate(element => element.scrollLeft)).toBeGreaterThan(0)
            await scrollPane.evaluate(element => { element.scrollLeft = 0 })
          }
          await testInfo.attach('scrollbar-geometry', { body: JSON.stringify(idle), contentType: 'application/json' })
        }
        async function verifyContainment(state: string) {
          await expect.poll(() => scrollPane.evaluate(element => element.scrollHeight > element.clientHeight)).toBe(true)
          await expect.poll(() => page.evaluate(() => document.documentElement.scrollHeight)).toBeLessThanOrEqual(page.viewportSize()!.height + 1)
          await expect.poll(() => scrollPane.evaluate(async element => {
            element.scrollTop = element.scrollHeight
            await new Promise<void>(resolve => requestAnimationFrame(() => requestAnimationFrame(() => resolve())))
            return Math.abs(element.scrollHeight - element.clientHeight - element.scrollTop)
          })).toBeLessThanOrEqual(1)
          // Roster and assignments have regular headers; preserve the other sticky headers.
          if (surface === 'gradebook' || surface === 'test' || surface === 'attendance') {
            await expect.poll(() => scrollPane.evaluate(element => {
              return Math.abs(element.querySelector('thead')!.getBoundingClientRect().y - element.getBoundingClientRect().y)
            })).toBeLessThanOrEqual(surface === 'gradebook' ? 2 : 1)
          }
          const box = await scrollPane.boundingBox()
          await page.mouse.move(box!.x + box!.width / 2, box!.y + box!.height / 2)
          await page.mouse.wheel(0, 1000)
          await scrollPane.evaluate(() => new Promise<void>(resolve => requestAnimationFrame(() => requestAnimationFrame(() => resolve()))))
          await page.mouse.move(1, 1)
          await expect.poll(() => page.evaluate(() => window.scrollY)).toBe(0)
          await expect(scrollPane.getByText(surface === 'test' ? 'Student 45 Alpha45' : 'Alpha45', { exact: true }).first()).toBeInViewport()
          await page.screenshot({ path: testInfo.outputPath(`long-${surface}-${reducedMotion}-${state}.png`), animations: 'disabled' })
        }
        await verifyContainment('table')
        await scrollPane.evaluate(element => { element.scrollTop = 0 })
        if (surface === 'roster' || surface === 'attendance') {
          await scrollPane.getByRole('checkbox').nth(1).check()
        } else {
          await scrollPane.getByText(surface === 'test' ? 'Student 01 Alpha01' : 'Student 01', { exact: true }).first().click()
        }
        await verifyContainment('selected')
        if (surface === 'assignment' || surface === 'test') {
          // A selected inspector must leave enough table space to browse several students.
          await expect.poll(() => scrollPane.evaluate(element => element.clientHeight)).toBeGreaterThanOrEqual(120)
        }
        if (surface === 'assignment') {
          const sendComment = page.getByTestId('grading-inspector-pane').getByRole('button', { name: 'Send comment', exact: true })
          await sendComment.scrollIntoViewIfNeeded()
          await expect(sendComment).toBeInViewport()
          await expect(scrollPane.getByText('Alpha45', { exact: true }).first()).toBeInViewport()
          await expect.poll(() => page.evaluate(() => window.scrollY)).toBe(0)
          await page.screenshot({ path: testInfo.outputPath(`long-assignment-${reducedMotion}-inspector-scrolled.png`), animations: 'disabled' })
        }
      })
    }
  }
})

test('preserves student Daily layout with long past logs', async ({ page }, testInfo) => {
  await applyProjectTheme(page, testInfo)
  await page.clock.setFixedTime(new Date('2026-08-17T15:00:00Z'))
  await mockTableShellReads(page, 'student')
  await page.goto('/e2e-fixtures/teacher-student-tables?role=student&tab=today')
  const editor = page.getByRole('textbox', { name: 'Daily Log', exact: true })
  await expect(editor).toBeVisible()
  await expect(editor).toHaveText('')
  await expect(editor).toHaveAccessibleDescription('Mon Aug 17')
  await expect(editor).toHaveCSS('border-top-style', 'solid')
  const field = (await editor.boundingBox())!
  expect(field.height).toBeGreaterThanOrEqual(44)
  await editor.click({ position: { x: field.width - 6, y: field.height - 6 } })
  await expect(editor).toBeFocused()
  await expect(page.getByText('Saved', { exact: true })).toHaveCount(0)
  const pastLogs = page.getByRole('region', { name: 'Past logs', exact: true })
  const latestLog = pastLogs.getByText('Past daily log 1', { exact: true })
  if (getExperienceMetadata(testInfo).viewport === 'mobile') {
    const showPastLogs = page.getByRole('button', { name: 'Show past logs', exact: true })
    await expect(showPastLogs).toHaveAttribute('aria-expanded', 'false')
    await expect(latestLog).toHaveCount(0)
    await showPastLogs.press('Enter')
    await expect(page.getByRole('button', { name: 'Hide past logs' })).toBeFocused()
    await expect(page.getByRole('button', { name: 'Hide past logs', exact: true })).toHaveAttribute('aria-expanded', 'true')
  } else {
    await expect(pastLogs.getByRole('heading', { name: 'Past logs', exact: true })).toBeVisible()
  }
  await expect(latestLog).toBeVisible()
  await verifyProjectContract(page, testInfo)
  await page.screenshot({ path: testInfo.outputPath('student-daily-long-history.png'), animations: 'disabled' })
})

async function mockStudentClassworkContinuity(page: Page) {
  await mockTableShellReads(page, 'student')
  const assignmentId = '30000000-0000-4000-8000-000000000014'
  const studentId = '30000000-0000-4000-8000-000000000015'
  let failing = false
  let reads = 0
  let docReads = 0
  let doc = {
    id: '30000000-0000-4000-8000-000000000016', assignment_id: assignmentId,
    student_id: studentId, content: { type: 'doc', content: [{ type: 'paragraph' }] },
    is_submitted: false, submitted_at: null, viewed_at: '2026-08-17T12:00:00Z',
    created_at: '2026-08-17T12:00:00Z', updated_at: '2026-08-17T12:00:00Z',
    returned_at: null, graded_at: null, feedback: null, feedback_returned_at: null,
    score_completion: null, score_thinking: null, score_workflow: null,
  }
  const assignment = {
    id: assignmentId, classroom_id: TABLE_CLASSROOM_ID, title: 'Refresh continuity assignment',
    description: '', instructions_markdown: 'Explain your approach.', rich_instructions: null,
    due_at: '2026-08-18T23:00:00Z', position: 0, is_draft: false,
    released_at: '2026-08-17T12:00:00Z', track_authenticity: false,
    created_by: '30000000-0000-4000-8000-000000000012',
    created_at: '2026-08-17T12:00:00Z', updated_at: '2026-08-17T12:00:00Z',
  }
  await page.route('**/api/student/**', async route => {
    const path = new URL(route.request().url()).pathname
    if (path === `/api/student/classrooms/${TABLE_CLASSROOM_ID}/gradebook-items`) {
      await route.fulfill({ json: { items: [] } })
      return
    }
    if (path === '/api/student/assignments') reads += 1
    const classworkRead = path === '/api/student/assignments'
      || path === `/api/student/classrooms/${TABLE_CLASSROOM_ID}/materials`
      || path === '/api/student/surveys'
    if (!classworkRead) return route.fallback()
    await route.fulfill(failing
      ? { status: 503, json: { error: 'Synthetic classwork refresh failure' } }
      : { json: path.endsWith('/assignments')
        ? { assignments: [{ ...assignment, status: 'in_progress', doc }] }
        : path.endsWith('/materials') ? { materials: [] } : { surveys: [] } })
  })
  await page.route(`**/api/assignment-docs/${assignmentId}`, async route => {
    if (route.request().method() === 'PATCH') {
      const body = route.request().postDataJSON()
      doc = { ...doc, content: body.content, updated_at: new Date().toISOString() }
      await route.fulfill({ json: { doc } })
      return
    }
    docReads += 1
    await route.fulfill({ json: { assignment, doc, student_id: studentId,
      feedback_entries: [], submission_requirements: [], submission_artifacts: [] } })
  })
  return { fail: () => { failing = true }, recover: () => { failing = false },
    reads: () => reads, docReads: () => docReads }
}

async function navigateStudentClassworkTab(page: Page, testInfo: TestInfo, name: 'Daily' | 'Classwork') {
  if (getExperienceMetadata(testInfo).viewport === 'mobile') {
    await page.getByRole('button', { name: 'Open classroom navigation' }).click()
  }
  await page.getByRole('link', { name }).click()
}

test('student Classwork prioritizes tonight and remembers the newest-first view', async ({ page }, testInfo) => {
  await applyProjectTheme(page, testInfo)
  await page.clock.setFixedTime(new Date('2026-10-05T13:00:00Z'))
  await mockTableShellReads(page, 'student')
  await page.route('**/api/student/classrooms/*/gradebook-items', route => route.fulfill({ json: { items: [] } }))
  await page.route('**/api/student/surveys?*', route => route.fulfill({ json: { surveys: [] } }))
  const common = { classroom_id: TABLE_CLASSROOM_ID, is_draft: false, status: 'not_started', doc: null }
  await page.route('**/api/student/assignments?*', route => route.fulfill({ json: { assignments: [
    { ...common, id: 'later', title: 'Report', released_at: '2026-10-05T12:20Z', due_at: '2026-10-06T15:30Z' },
    { ...common, id: 'tonight', title: 'Field reflection', released_at: '2026-09-30T14:15Z', due_at: '2026-10-06T03:59Z' },
    { ...common, id: 'done', title: 'Map', status: 'returned', released_at: '2026-09-28T14:00Z',
      due_at: '2026-10-03T19:00Z', doc: { is_submitted: false, submitted_at: '2026-10-02T14:10Z' } },
  ] } }))
  await page.route('**/api/student/classrooms/*/materials*', route => route.fulfill({ json: { materials: [
    { id: 'rubric', classroom_id: TABLE_CLASSROOM_ID, title: 'Rubric', released_at: '2026-10-05T12:25Z' },
  ] } }))
  await page.goto('/e2e-fixtures/teacher-student-tables?role=student&tab=assignments')
  const rows = page.getByTestId(/^(assignment|material)-card$/)
  await expect(rows).toHaveText([
    /Field reflection.*Due today, 11:59 PM/, /Report.*Due tomorrow, 11:30 AM/, /Rubric/, /Map.*On time · Fri Oct 2/,
  ])
  await verifyProjectContract(page, testInfo)
  const trigger = page.getByRole('button', { name: /View classwork/ })
  await trigger.focus()
  await page.keyboard.press('Enter')
  await expect(page.getByRole('menuitemradio', { name: 'By task' })).toBeChecked()
  await page.keyboard.press('End')
  await page.keyboard.press('Enter')
  await expect(trigger).toBeFocused()
  await expect(rows).toHaveText([/Rubric/, /Report/, /Field reflection.*Due today/, /Map/])
  await page.reload()
  await expect(rows.first()).toContainText('Rubric')
  await trigger.click()
  await expect(page.getByRole('menuitemradio', { name: 'Newest first' })).toBeChecked()
  await page.getByRole('menuitemradio', { name: 'By task' }).click()
  await expect(rows.first()).toContainText('Field reflection')
  await verifyProjectContract(page, testInfo)
})

test('retains student Classwork and editor draft across failed refresh and recovery', async ({ page }, testInfo) => {
  await applyProjectTheme(page, testInfo)
  await page.clock.setFixedTime(new Date('2026-08-17T15:00:00Z'))
  const fixture = await mockStudentClassworkContinuity(page)
  await page.goto('/e2e-fixtures/teacher-student-tables?role=student&tab=assignments')
  const card = page.getByTestId('assignment-card')
  await expect(card).toContainText('Refresh continuity assignment')
  const originalCard = await card.elementHandle()
  fixture.fail()
  await page.clock.setFixedTime(new Date('2026-08-17T15:00:30Z'))
  await navigateStudentClassworkTab(page, testInfo, 'Daily')
  await navigateStudentClassworkTab(page, testInfo, 'Classwork')
  const region = page.getByRole('region', { name: 'Classwork', exact: true })
  const staleAlert = region.getByRole('alert')
  await expect(staleAlert).toContainText('Classwork could not be refreshed. Showing the last loaded classwork.')
  await expect(card).toBeVisible()
  expect(await card.evaluate((element, original) => element === original, originalCard)).toBe(true)
  await expect(region.getByText('No classwork yet')).toHaveCount(0)
  await verifyProjectContract(page, testInfo)
  await page.mouse.move(0, 0)
  await page.keyboard.press('Escape')
  await page.screenshot({ path: testInfo.outputPath('classwork-stale-list.png'), animations: 'disabled' })
  await card.click()
  const editor = page.getByRole('textbox', { name: 'Rich text editor' })
  await expect(editor).toBeVisible()
  await editor.fill('My draft survives a classwork refresh.')
  const originalEditor = await editor.elementHandle()
  const readsBeforeRetry = fixture.reads()
  await staleAlert.getByRole('button', { name: 'Retry', exact: true }).click()
  await expect.poll(fixture.reads).toBeGreaterThan(readsBeforeRetry)
  await expect(staleAlert).toBeVisible()
  await expect(region).toBeFocused()
  await expect(editor).toContainText('My draft survives a classwork refresh.')
  expect(await editor.evaluate((element, original) => element === original, originalEditor)).toBe(true)
  expect(fixture.docReads()).toBe(1)
  await verifyProjectContract(page, testInfo)
  await page.screenshot({ path: testInfo.outputPath('classwork-stale-editor.png'), animations: 'disabled' })
  fixture.recover()
  await staleAlert.getByRole('button', { name: 'Retry', exact: true }).click()
  await expect(staleAlert).toHaveCount(0)
  await expect(region).toBeFocused()
  await expect(editor).toContainText('My draft survives a classwork refresh.')
  expect(await editor.evaluate((element, original) => element === original, originalEditor)).toBe(true)
  expect(fixture.docReads()).toBe(1)
  await verifyProjectContract(page, testInfo)
  await page.screenshot({ path: testInfo.outputPath('classwork-recovered-editor.png'), animations: 'disabled' })
})

test('keeps initial student Classwork failures blocking until retry succeeds', async ({ page }, testInfo) => {
  await applyProjectTheme(page, testInfo)
  await page.clock.setFixedTime(new Date('2026-08-17T15:00:00Z'))
  const fixture = await mockStudentClassworkContinuity(page)
  fixture.fail()
  await page.goto('/e2e-fixtures/teacher-student-tables?role=student&tab=assignments')
  const region = page.getByRole('region', { name: 'Classwork', exact: true })
  await expect(region.getByText("Classwork couldn't load", { exact: true })).toBeVisible()
  await expect(page.getByTestId('assignment-card')).toHaveCount(0)
  await expect(region.getByText('No classwork yet')).toHaveCount(0)
  await expect(region.getByText('Classwork could not be refreshed. Showing the last loaded classwork.')).toHaveCount(0)
  await verifyProjectContract(page, testInfo)
  await page.screenshot({ path: testInfo.outputPath('classwork-initial-error.png'), animations: 'disabled' })
  fixture.recover()
  await region.getByRole('button', { name: 'Retry', exact: true }).click()
  await expect(page.getByTestId('assignment-card')).toBeVisible()
  await expect(region).toBeFocused()
  await verifyProjectContract(page, testInfo)
})

test('shows manual attendance marks optimistically', async ({ page }, testInfo) => {
  await applyProjectTheme(page, testInfo)
  await page.clock.setFixedTime(new Date('2026-08-29T15:00:00.000Z'))
  const studentId = '40000000-0000-4000-8000-000000000001'
  let finishSave!: () => void
  const saveGate = new Promise<void>((resolve) => { finishSave = resolve })

  await page.route(`**/api/classrooms/${ATTENDANCE_FIXTURE_CLASSROOM_ID}/class-days`, async (route) => {
    await route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({
        class_days: [{
          id: '50000000-0000-4000-8000-000000000001',
          classroom_id: ATTENDANCE_FIXTURE_CLASSROOM_ID,
          date: '2026-08-29',
          prompt_text: null,
          is_class_day: true,
        }],
      }),
    })
  })
  await page.route('**/api/teacher/logs?**', async (route) => {
    await route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({
        logs: [{
          student_id: studentId,
          student_email: 'student01@example.com',
          student_first_name: 'Student 01',
          student_last_name: 'Alpha01',
          entry: null,
          history_preview: [],
        }],
      }),
    })
  })
  await page.route('**/api/teacher/log-summary?**', async (route) => {
    await route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({ summary_status: 'no_logs', summary: null }),
    })
  })
  await page.route('**/api/teacher/manual-attendance**', async (route) => {
    if (route.request().method() === 'POST') await saveGate
    await route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify(route.request().method() === 'POST' ? { ok: true } : {
        classroomId: ATTENDANCE_FIXTURE_CLASSROOM_ID,
        classDate: '2026-08-29',
        settings: {
          sourceMode: 'manual',
          sessionStartsLocal: '09:00',
          sessionEndsLocal: '10:00',
          revision: 1,
        },
        overrides: [{ studentId, status: 'late' }],
      }),
    })
  })

  await page.goto('/e2e-fixtures/teacher-daily-attendance?attendance=manual', {
    waitUntil: 'domcontentloaded',
  })
  const absent = page.getByRole('button', { name: 'Mark Student 01 Alpha01 absent' })
  await expect(absent).toHaveAttribute('aria-pressed', 'false')
  await absent.click()
  await expect(absent).toHaveAttribute('aria-pressed', 'true')
  await expect(absent).toBeEnabled()
  await verifyProjectContract(page, testInfo)
  const { theme, viewport } = getExperienceMetadata(testInfo)
  await page.screenshot({
    path: `/tmp/pika-manual-attendance-${viewport}-${theme}-optimistic.png`,
    animations: 'disabled',
  })

  finishSave()
  await expect(page.getByText('Updating attendance', { exact: true })).toHaveCount(0)
})

test('shows integrated attendance marks and restores optimistically', async ({ page }, testInfo) => {
  await applyProjectTheme(page, testInfo)
  await page.clock.setFixedTime(new Date('2026-08-29T15:00:00.000Z'))
  const studentIds = [
    '40000000-0000-4000-8000-000000000001',
    '40000000-0000-4000-8000-000000000002',
  ]
  let finishMark!: () => void
  let finishRestore!: () => void
  const markGate = new Promise<void>((resolve) => { finishMark = resolve })
  const restoreGate = new Promise<void>((resolve) => { finishRestore = resolve })
  let postCount = 0
  let students: TeacherAttendanceView['students'] = studentIds.map((studentId, index) => ({
    studentId,
    membershipGenerationId: `60000000-0000-4000-8000-${String(index + 1).padStart(12, '0')}`,
    firstName: `Student 0${index + 1}`,
    lastName: `Alpha0${index + 1}`,
    status: index === 0 ? 'late' as const : 'absent' as const,
    source: index === 0 ? 'student_qr' as const : 'staff' as const,
    checkedInAt: '2026-08-29T13:15:00.000Z',
    revision: index + 1,
    hasQrCheckIn: true,
    hasManualOverride: index === 1,
    pendingCommand: false,
    commandFailed: false,
  }))

  await page.route('**/api/teacher/attendance/policy?**', async route => {
    await route.fulfill({ json: { policy: {
      classroomId: ATTENDANCE_FIXTURE_CLASSROOM_ID, timezone: 'America/Toronto',
      sessionStartsLocal: '09:00', sessionEndsLocal: '10:00', sessionEndDayOffset: 0,
      entryOpensMinutesBefore: 15, presentGraceMinutes: 10,
      entryClosesMinutesBeforeEnd: 0, absentMinutesBeforeEnd: 0,
      enabled: true, revision: 1, updatedAt: '2026-08-29T12:00:00.000Z',
    } } })
  })

  await page.route(`**/api/classrooms/${ATTENDANCE_FIXTURE_CLASSROOM_ID}/class-days`, async (route) => {
    await route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({
        class_days: [{
          id: '50000000-0000-4000-8000-000000000001',
          classroom_id: ATTENDANCE_FIXTURE_CLASSROOM_ID,
          date: '2026-08-29',
          prompt_text: null,
          is_class_day: true,
        }],
      }),
    })
  })
  await page.route('**/api/teacher/logs?**', async (route) => {
    await route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({
        logs: students.map((student) => ({
          student_id: student.studentId,
          student_email: `${student.studentId}@example.com`,
          student_first_name: student.firstName,
          student_last_name: student.lastName,
          entry: null,
          history_preview: [],
        })),
      }),
    })
  })
  await page.route('**/api/teacher/log-summary?**', async (route) => {
    await route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({ summary_status: 'no_logs', summary: null }),
    })
  })
  await page.route('**/api/teacher/attendance/session?**', async (route) => {
    await route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({
        classroomId: ATTENDANCE_FIXTURE_CLASSROOM_ID,
        classDate: '2026-08-29',
        integration: 'ready',
        membershipAware: true,
        session: {
          state: 'open',
          opensAt: '2026-08-29T12:45:00.000Z',
          closesAt: '2026-08-29T14:00:00.000Z',
          sessionStartsAt: '2026-08-29T13:00:00.000Z',
          sessionEndsAt: '2026-08-29T14:00:00.000Z',
          presentThroughAt: '2026-08-29T13:10:00.000Z',
          absentAt: '2026-08-29T14:00:00.000Z',
          revision: 1,
          pendingCommand: false,
          commandFailed: false,
        },
        sync: { state: 'current', confirmedAt: '2026-08-29T15:00:00.000Z' },
        students,
      }),
    })
  })
  await page.route('**/api/teacher/attendance/marks', async (route) => {
    const body = route.request().postDataJSON() as {
      request_id: string
      marks: Array<{ student_id: string; expected_generation_id: string; status: 'automatic' | 'present' | 'late' | 'absent' }>
    }
    expect(body.request_id).toMatch(/^[a-f0-9-]{36}$/)
    for (const mark of body.marks) {
      expect(mark.expected_generation_id).toBe(students.find(student => student.studentId === mark.student_id)?.membershipGenerationId)
    }
    postCount += 1
    await (postCount === 1 ? markGate : restoreGate)
    students = students.map((student) => {
      const mark = body.marks.find((candidate) => candidate.student_id === student.studentId)
      if (!mark) return student
      return mark.status === 'automatic'
        ? {
            ...student,
            status: 'late' as const,
            source: 'student_qr' as const,
            revision: (student.revision ?? 0) + 1,
            hasManualOverride: false,
          }
        : {
            ...student,
            status: mark.status,
            source: 'staff' as const,
            revision: (student.revision ?? 0) + 1,
            hasManualOverride: true,
          }
    })
    await route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({ outcome: 'applied', appliedCount: body.marks.length }),
    })
  })

  await page.goto('/e2e-fixtures/teacher-daily-attendance', { waitUntil: 'domcontentloaded' })
  const absent = page.getByRole('button', { name: 'Mark Student 01 Alpha01 absent' })
  await absent.click()
  await expect(absent).toHaveAttribute('aria-pressed', 'true')
  await expect(absent).toBeEnabled()
  await expect(page.getByRole('button', { name: 'Undo override for Student 01 Alpha01' })).toBeVisible()
  await verifyProjectContract(page, testInfo)
  const { theme, viewport } = getExperienceMetadata(testInfo)
  await page.screenshot({
    path: `/tmp/pika-integrated-attendance-${viewport}-${theme}-optimistic-mark.png`,
    animations: 'disabled',
  })

  finishMark()
  await expect(absent).toBeEnabled()
  const undo = page.getByRole('button', { name: 'Undo override for Student 02 Alpha02' })
  await undo.click()
  await expect(undo).toHaveCount(0)
  const restoredLate = page.getByRole('button', { name: 'Mark Student 02 Alpha02 late' })
  await expect(restoredLate).toHaveAttribute('aria-pressed', 'true')
  await expect(restoredLate).toBeEnabled()
  await page.screenshot({
    path: `/tmp/pika-integrated-attendance-${viewport}-${theme}-optimistic-restore.png`,
    animations: 'disabled',
  })

  finishRestore()
  await expect(restoredLate).toBeEnabled()
})

test('creates and selects a named attendance schedule for a class day', async ({ page }, testInfo) => {
  await applyProjectTheme(page, testInfo)
  await page.clock.setFixedTime(new Date('2026-08-31T18:30:00Z'))
  const selectedDate = '2026-08-31'
  const namedId = 'a0000000-0000-4000-8000-000000000001'
  let revision = 1
  let selectedId: string | null = null
  let namedPolicy: Record<string, unknown> | null = null
  const writes: Array<{ method: string; body: Record<string, unknown> }> = []
  const regularPolicy = () => ({
    classroomId: ATTENDANCE_FIXTURE_CLASSROOM_ID, timezone: 'America/Toronto',
    sessionStartsLocal: '14:00', sessionEndsLocal: '15:00', sessionEndDayOffset: 0,
    entryOpensMinutesBefore: 10, presentGraceMinutes: 5,
    entryClosesMinutesBeforeEnd: 10, absentMinutesBeforeEnd: 0,
    enabled: true, revision, updatedAt: '2026-08-31T18:00:00Z',
  })
  await page.route('**/api/**', async (route) => {
    const url = new URL(route.request().url())
    const method = route.request().method()
    let body: unknown
    let status = 200
    if (url.pathname.endsWith('/class-days')) {
      body = { class_days: [{ id: 'day-1', classroom_id: ATTENDANCE_FIXTURE_CLASSROOM_ID, date: selectedDate, prompt_text: null, is_class_day: true }] }
    } else if (url.pathname === '/api/teacher/attendance/policy') {
      body = { policy: regularPolicy() }
    } else if (url.pathname === '/api/teacher/attendance/schedules') {
      if (method === 'POST') {
        const request = route.request().postDataJSON() as Record<string, unknown>
        writes.push({ method, body: request })
        namedPolicy = { ...regularPolicy(), ...request.policy as Record<string, unknown> }
        revision += 1
        body = { id: namedId, revision }
      } else if (method === 'PUT') {
        const request = route.request().postDataJSON() as Record<string, unknown>
        writes.push({ method, body: request })
        selectedId = request.schedule_id as string | null
        revision += 1
        body = { id: selectedId, revision }
      } else {
        body = { schedules: [
          { id: null, name: 'Regular schedule', policy: regularPolicy() },
          ...(namedPolicy ? [{ id: namedId, name: 'Short day', policy: { ...namedPolicy, revision } }] : []),
        ], selectedId }
      }
    } else if (url.pathname === '/api/teacher/attendance/sync') {
      body = { roster: { outcome: 'applied', revision }, schedule: { outcome: 'applied', revision } }
    } else if (url.pathname === '/api/teacher/attendance/session') {
      body = { classroomId: ATTENDANCE_FIXTURE_CLASSROOM_ID, classDate: url.searchParams.get('date'), integration: 'ready',
        session: { state: 'not_scheduled', opensAt: null, closesAt: null, sessionStartsAt: null, sessionEndsAt: null,
          presentThroughAt: null, absentAt: null, revision: null, pendingCommand: false, commandFailed: false },
        sync: { state: 'current', confirmedAt: null }, students: [] }
    } else if (url.pathname === '/api/teacher/logs') body = { logs: [] }
    else if (url.pathname === '/api/teacher/log-summary') body = { summary_status: 'no_logs', summary: null }
    else { status = 404; body = { error: 'Fixture route unavailable' } }
    await route.fulfill({ status, contentType: 'application/json', body: JSON.stringify(body) })
  })
  await page.goto('/e2e-fixtures/teacher-daily-attendance', { waitUntil: 'domcontentloaded' })
  await page.getByRole('button', { name: 'Attendance hours, 2:00 PM to 3:00 PM' }).click()
  const dialog = page.getByRole('dialog', { name: 'Attendance hours' })
  await expect(dialog.getByRole('radio', { name: /Regular/ })).toBeChecked()
  await dialog.getByRole('button', { name: 'Edit schedules' }).click()
  await page.getByRole('button', { name: 'Add schedule' }).click()
  await page.getByLabel('Schedule name*').fill('Short day')
  await page.getByLabel('Session starts*').fill('14:15')
  await page.getByLabel('Session ends*').fill('14:55')
  await page.getByRole('button', { name: 'Save timing' }).click()
  await expect(dialog.getByRole('radio', { name: /Short day/ })).toBeVisible()
  await dialog.getByRole('radio', { name: /Short day/ }).check()
  await dialog.getByRole('button', { name: /^Apply for / }).click()
  await expect(dialog).toBeHidden()
  expect(writes).toHaveLength(2)
  expect(writes[0]).toMatchObject({ method: 'POST', body: { name: 'Short day', expected_revision: 1, policy: { sessionStartsLocal: '14:15', sessionEndsLocal: '14:55' } } })
  expect(writes[1]).toMatchObject({ method: 'PUT', body: { classroom_id: ATTENDANCE_FIXTURE_CLASSROOM_ID, date: selectedDate, schedule_id: namedId, expected_revision: 2 } })
  await page.getByRole('button', { name: 'Attendance hours, 2:00 PM to 3:00 PM' }).click()
  await expect(page.getByRole('radio', { name: /Short day/ })).toBeChecked()
})

test('shows saved classroom hours across dates and delivery failures', async ({ page }, testInfo) => {
  const { viewport } = getExperienceMetadata(testInfo)
  await applyProjectTheme(page, testInfo)
  await page.clock.setFixedTime(new Date('2026-08-31T18:30:00Z'))
  let policyReadFails = false
  let schedulesFail = false
  let deliveryAttempts = 0
  const writes: string[] = []
  let finishSave!: () => void
  const saveGate = new Promise<void>((resolve) => { finishSave = resolve })
  let policy = {
    classroomId: ATTENDANCE_FIXTURE_CLASSROOM_ID, timezone: 'America/Toronto',
    sessionStartsLocal: '14:00', sessionEndsLocal: '15:00', sessionEndDayOffset: 0,
    entryOpensMinutesBefore: 10, presentGraceMinutes: 5,
    entryClosesMinutesBeforeEnd: 10, absentMinutesBeforeEnd: 0,
    enabled: true, revision: 1, updatedAt: '2026-08-31T18:00:00Z',
  }
  await page.route('**/api/**', async (route) => {
    const url = new URL(route.request().url())
    if (route.request().method() !== 'GET' && url.pathname !== '/api/teacher/attendance/rooms') writes.push(url.pathname)
    let body: unknown
    let status = 200
    if (url.pathname.endsWith('/class-days')) {
      body = { class_days: [{ id: 'day-1', classroom_id: ATTENDANCE_FIXTURE_CLASSROOM_ID, date: '2026-08-31', prompt_text: null, is_class_day: true }] }
    } else if (url.pathname === '/api/teacher/attendance/policy') {
      if (route.request().method() === 'PUT') {
        await saveGate
        policy = { ...policy, revision: policy.revision + 1 }
      } else if (policyReadFails) status = 503
      body = status === 200 ? { policy } : { error: 'Attendance settings are temporarily unavailable' }
    } else if (url.pathname === '/api/teacher/attendance/schedules') {
      if (policyReadFails || schedulesFail) status = 503
      body = status === 200 ? { schedules: [{ id: null, name: 'Regular schedule', policy }], selectedId: null } : { error: 'Attendance settings are temporarily unavailable' }
    } else if (url.pathname === '/api/teacher/attendance/sync') {
      const ack = { outcome: 'applied', revision: policy.revision }
      if (++deliveryAttempts === 1) status = 503
      body = status === 503 ? { error: 'Attendance schedule is temporarily unavailable' } : { roster: ack, schedule: ack }
    } else if (url.pathname === '/api/teacher/attendance/rooms') {
      expect(route.request().postDataJSON().operation).toBe('list')
      const roomId = 'room1234567890123456'
      body = { ok: true, rooms: [{ room_id: roomId, label: 'Room 223', paired: true, can_manage: false }],
        default_room_id: roomId, meeting: { room_id: roomId, revision: 1, accepting_until: null } }
    } else if (url.pathname === '/api/teacher/attendance/session') {
      body = {
        classroomId: ATTENDANCE_FIXTURE_CLASSROOM_ID, classDate: url.searchParams.get('date'), integration: 'ready',
        session: { state: 'not_scheduled', opensAt: null, closesAt: null, sessionStartsAt: null, sessionEndsAt: null,
          presentThroughAt: null, absentAt: null, revision: null, pendingCommand: false, commandFailed: false },
        sync: { state: 'current', confirmedAt: null }, students: [],
      }
    } else if (url.pathname === '/api/teacher/logs') body = { logs: [] }
    else if (url.pathname === '/api/teacher/log-summary') body = { summary_status: 'no_logs', summary: null }
    else { status = 404; body = { error: 'Fixture route unavailable' } }
    await route.fulfill({ status, contentType: 'application/json', body: JSON.stringify(body) })
  })
  const capture = async (state: string) => {
    await verifyProjectContract(page, testInfo)
    await page.screenshot({ path: testInfo.outputPath(`saved-hours-${viewport}-${state}.png`), animations: 'disabled' })
  }
  const openHours = async (name: string) => {
    await page.getByRole('button', { name }).click()
  }
  await page.goto('/e2e-fixtures/teacher-daily-attendance?rooms=on', { waitUntil: 'domcontentloaded' })
  await expect(page.getByRole('button', { name: 'Select Daily date' })).toContainText('Mon Aug 31')
  await expect(page.getByRole('button', { name: 'Attendance hours, 2:00 PM to 3:00 PM' })).toBeVisible()
  await capture('today-date')
  await page.getByRole('button', { name: 'Next day' }).click()
  await expect(page.getByRole('button', { name: 'Select Daily date' })).toContainText('Tue Sep 1')
  await openHours('Attendance hours, 2:00 PM to 3:00 PM')
  await page.getByRole('button', { name: 'Edit schedules' }).click()
  await page.getByRole('button', { name: 'Edit Regular schedule settings' }).click()
  await expect(page.getByLabel('Session starts*')).toHaveValue('14:00')
  await expect(page.getByLabel('Session ends*')).toHaveValue('15:00')
  await capture('future-date-dialog')
  await page.getByRole('button', { name: 'Save timing' }).click()
  await page.keyboard.press('Escape')
  await expect(page.getByRole('heading', { name: 'Edit Regular schedule' })).toBeVisible()
  await expect(page.getByRole('button', { name: 'Close dialog', exact: true })).toBeDisabled()
  await page.mouse.click(2, 2)
  await expect(page.getByRole('heading', { name: 'Edit Regular schedule' })).toBeVisible()
  finishSave()
  await expect(page.getByRole('alert').filter({ hasText: 'Timing saved, but schedule delivery was not confirmed' })).toBeVisible()
  await expect(page.getByRole('button', { name: 'Retry delivery' })).toBeVisible()
  await capture('saved-delivery-unconfirmed')
  schedulesFail = true
  await page.keyboard.press('Escape')
  const recovery = page.getByText(/Reopen attendance hours to retry delivery/)
  await expect(recovery).toBeVisible()
  await page.getByRole('button', { name: 'Previous day' }).click()
  await expect(recovery).toHaveCount(0)
  await page.getByRole('button', { name: 'Next day' }).click()
  await expect(recovery).toBeVisible()
  await openHours('Attendance hours, 2:00 PM to 3:00 PM')
  const dialog = page.getByRole('dialog', { name: 'Attendance hours' })
  await expect(dialog.getByRole('button', { name: 'Reload schedules' })).toBeVisible()
  await expect(dialog.getByRole('radio')).toHaveCount(0)
  await capture('reload-schedules')
  await dialog.getByRole('button', { name: /^Location/ }).click()
  await expect(page.getByRole('combobox', { name: 'Attendance Location' })).toBeEnabled()
  await page.getByRole('button', { name: 'Back', exact: true }).click()
  schedulesFail = false
  await dialog.getByRole('button', { name: 'Reload schedules' }).click()
  const retry = dialog.getByRole('button', { name: 'Retry delivery' })
  await expect(retry).toBeFocused()
  await capture('retry-delivery')
  await retry.click()
  await expect(dialog).toBeHidden()
  await expect(page.getByText(/Reopen attendance hours to retry delivery/)).toHaveCount(0)
  expect(writes).toEqual(['/api/teacher/attendance/policy', '/api/teacher/attendance/sync', '/api/teacher/attendance/sync'])

  policyReadFails = true
  await page.reload({ waitUntil: 'domcontentloaded' })
  await expect(page.getByRole('alert').filter({ hasText: 'Attendance hours could not be loaded' })).toBeVisible()
  await capture('read-failure')
  await openHours('Attendance hours unavailable')
  await expect(page.getByRole('heading', { name: 'Attendance hours unavailable' })).toBeVisible()
  await capture('dialog-read-failure')
  policyReadFails = false
  await page.getByRole('button', { name: 'Try again' }).click()
  await page.getByRole('button', { name: 'Edit schedules' }).click()
  await page.getByRole('button', { name: 'Edit Regular schedule settings' }).click()
  await expect(page.getByLabel('Session starts*')).toHaveValue('14:00')
  await page.keyboard.press('Escape')
  await expect(page.getByRole('button', { name: 'Attendance hours, 2:00 PM to 3:00 PM' })).toBeFocused()
  await expect(page.getByRole('alert').filter({ hasText: 'Attendance hours could not be loaded' })).toHaveCount(0)
})

test('shows student attendance states without exposing derived status labels', async ({ page }, testInfo) => {
  await applyProjectTheme(page, testInfo)
  await page.goto('/e2e-fixtures/student-attendance', { waitUntil: 'domcontentloaded' })

  await expect(page.getByText('Scan QR for Attendance')).toBeVisible()
  await expect(page.getByText('Checked in at 9:07 AM')).toBeVisible()
  await expect(page.getByText('Late', { exact: true })).toHaveCount(0)
  await verifyProjectContract(page, testInfo)
  await page.screenshot({
    path: testInfo.outputPath(`student-attendance-${getExperienceMetadata(testInfo).viewport}.png`),
    fullPage: true,
    animations: 'disabled',
  })
})

test('keeps classroom joining visually distinct from attendance check-in', async ({ page }, testInfo) => {
  await applyProjectTheme(page, testInfo)
  await page.route('**/api/teacher/classrooms/30000000-0000-4000-8000-000000000021', async (route) => {
    await route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({
        classroom: {
          id: ATTENDANCE_FIXTURE_CLASSROOM_ID,
          title: 'Computer Science 11',
          class_code: 'ICS3U2',
          allow_enrollment: true,
          join_policy: 'open_join',
        },
      }),
    })
  })

  await page.goto('/e2e-fixtures/teacher-classroom-access', { waitUntil: 'domcontentloaded' })
  await expect(page.getByRole('button', { name: 'Access' })).toHaveAttribute('aria-pressed', 'true')
  await expect(page.getByText('Join this classroom', { exact: true })).toBeVisible()
  await expect(page.getByRole('button', { name: 'Copy join code ICS3U2' })).toHaveText('ICS3U2')
  await expect(page.getByRole('switch', { name: 'Only students on roster can join' })).toHaveAttribute(
    'aria-checked',
    'true',
  )
  await expect(page.getByRole('button', { name: 'Show QR' })).toBeVisible()
  await expect(page.getByText('Check in for attendance', { exact: true })).toHaveCount(0)
  const joinDialog = page.getByRole('dialog', { name: 'Join this classroom' })
  const showJoinQrButton = page.getByRole('button', { name: 'Show QR' })
  await expect(async () => {
    await showJoinQrButton.click()
    await expect(joinDialog).toBeVisible({ timeout: 1_000 })
  }).toPass({ timeout: 30_000 })
  await expect(joinDialog.getByText('Student access', { exact: true })).toHaveCount(0)
  await expect(joinDialog.getByText('Computer Science 11', { exact: true })).toBeVisible()
  await expect(joinDialog.getByText('ICS3U2', { exact: true })).toBeVisible()
  await expect(joinDialog.getByText('Students can scan the QR code or enter the join code after signing in.')).toHaveCount(0)
  await expect(joinDialog.getByRole('button', { name: 'Copy link' })).toBeVisible()
  const joinQr = joinDialog.getByLabel('Computer Science 11 join classroom QR code')
  await expect(joinQr).toBeVisible()
  expect(await joinQr.evaluate((element) => getComputedStyle(element).color)).toBe('rgb(17, 24, 39)')
  const joinDialogBox = await joinDialog.boundingBox()
  const joinContentBoxes = await Promise.all([
    joinDialog.getByText('Computer Science 11', { exact: true }),
    joinDialog.getByText('ICS3U2', { exact: true }),
    joinDialog.getByRole('button', { name: 'Copy link' }),
    joinQr,
  ].map((element) => element.boundingBox()))
  const joinViewport = page.viewportSize()
  expect(joinDialogBox).not.toBeNull()
  expect(joinViewport).not.toBeNull()
  expect(joinDialogBox!.x).toBeGreaterThanOrEqual(0)
  expect(joinDialogBox!.x + joinDialogBox!.width).toBeLessThanOrEqual(joinViewport!.width)
  for (const contentBox of joinContentBoxes) {
    expect(contentBox).not.toBeNull()
    expect(contentBox!.x).toBeGreaterThanOrEqual(joinDialogBox!.x)
    expect(contentBox!.y).toBeGreaterThanOrEqual(joinDialogBox!.y)
    expect(contentBox!.x + contentBox!.width).toBeLessThanOrEqual(joinDialogBox!.x + joinDialogBox!.width)
    expect(contentBox!.y + contentBox!.height).toBeLessThanOrEqual(joinDialogBox!.y + joinDialogBox!.height)
  }
  await page.screenshot({
    path: testInfo.outputPath(`classroom-join-qr-${getExperienceMetadata(testInfo).viewport}.png`),
    animations: 'disabled',
  })

  await joinDialog.getByRole('button', { name: 'Close' }).click()
  await page.getByRole('switch', { name: 'Only students on roster can join' }).click()
  await expect(page.getByText('Open join via code/link.')).toBeVisible()
  await expect(page.getByText('Students can join after signing in and entering their name.')).toBeVisible()
  await expect(page.getByText('Anyone with this code or link can join after entering their name.')).toBeVisible()
  await page.screenshot({
    path: testInfo.outputPath(`classroom-open-join-settings-${getExperienceMetadata(testInfo).viewport}.png`),
    animations: 'disabled',
  })

  let joinState: 'joined' | 'already' | 'profile' | 'rate_limited' | 'not_on_roster' | 'ambiguous' = 'joined'
  await page.route('**/api/student/classrooms/join', async (route) => {
    const requestBody = route.request().postDataJSON() as { firstName?: string }
    const bodies = {
      joined: {
        success: true,
        alreadyEnrolled: false,
        classroom: { id: ATTENDANCE_FIXTURE_CLASSROOM_ID, title: 'Computer Science 11' },
      },
      already: {
        success: true,
        alreadyEnrolled: true,
        classroom: { id: ATTENDANCE_FIXTURE_CLASSROOM_ID, title: 'Computer Science 11' },
      },
      profile: { error: 'Profile required', code: 'profile_required', requiredFields: ['firstName', 'lastName'] },
      rate_limited: { error: 'Too many attempts', code: 'rate_limited', retryAfterSeconds: 45 },
      not_on_roster: { error: 'Not on roster', code: 'not_on_roster' },
      ambiguous: { error: 'Ambiguous roster match', code: 'roster_ambiguous' },
    }
    const completedProfile = joinState === 'profile' && Boolean(requestBody.firstName)
    await route.fulfill({
      status: joinState === 'joined' || joinState === 'already' || completedProfile
        ? 200
        : joinState === 'profile'
          ? 400
          : joinState === 'rate_limited'
            ? 429
            : 403,
      contentType: 'application/json',
      body: JSON.stringify(completedProfile ? bodies.joined : bodies[joinState]),
    })
  })

  await page.goto('/join/ICS3U2', { waitUntil: 'domcontentloaded' })
  await expect(page.getByRole('heading', { name: 'You joined this classroom' })).toBeVisible()
  await expect(page.getByText('Check in for attendance', { exact: true })).toHaveCount(0)
  await verifyProjectContract(page, testInfo)
  await page.screenshot({
    path: testInfo.outputPath(`classroom-join-success-${getExperienceMetadata(testInfo).viewport}.png`),
    animations: 'disabled',
  })

  joinState = 'already'
  await page.reload({ waitUntil: 'domcontentloaded' })
  await expect(page.getByRole('heading', { name: 'You’re already in this classroom' })).toBeVisible()

  joinState = 'profile'
  await page.reload({ waitUntil: 'domcontentloaded' })
  await expect(page.getByRole('heading', { name: 'Tell your teacher who you are' })).toBeVisible()
  await page.getByLabel('First name').fill('Ada')
  await page.getByLabel('Last name').fill('Lovelace')
  await page.screenshot({
    path: testInfo.outputPath(`classroom-open-join-profile-${getExperienceMetadata(testInfo).viewport}.png`),
    animations: 'disabled',
  })
  await page.getByRole('button', { name: 'Join classroom' }).click()
  await expect(page.getByRole('heading', { name: 'You joined this classroom' })).toBeVisible()

  joinState = 'rate_limited'
  await page.goto('/join/ICS3U2?profile=required', { waitUntil: 'domcontentloaded' })
  await expect(page.getByRole('heading', { name: 'Tell your teacher who you are' })).toBeVisible()
  await page.getByLabel('First name').fill('Ada')
  await page.getByLabel('Last name').fill('Lovelace')
  await page.getByRole('button', { name: 'Join classroom' }).click()
  await expect(page.getByText('Too many attempts. Wait 45 seconds before trying again.', { exact: true })).toBeVisible()
  await page.screenshot({
    path: testInfo.outputPath(`classroom-open-join-rate-limit-${getExperienceMetadata(testInfo).viewport}.png`),
    animations: 'disabled',
  })

  joinState = 'not_on_roster'
  await page.goto('/join/ICS3U2', { waitUntil: 'domcontentloaded' })
  await expect(page.getByRole('heading', { name: 'You’re not on this class roster' })).toBeVisible()

  joinState = 'ambiguous'
  await page.reload({ waitUntil: 'domcontentloaded' })
  await expect(page.getByRole('heading', { name: 'We couldn’t match your school account' })).toBeVisible()
})

test('shows the History join retry delay in empty and enrolled states', async ({ page }, testInfo) => {
  await applyProjectTheme(page, testInfo)
  let hasClassrooms = false
  await page.route('**/api/auth/me', (route) => route.fulfill({ json: { user: { id: 'history-student', role: 'student' } } }))
  await page.route('**/api/student/classrooms', (route) => route.fulfill({
    json: { classrooms: hasClassrooms ? [{ id: ATTENDANCE_FIXTURE_CLASSROOM_ID, title: 'Computer Science 11', class_code: 'ICS3U2' }] : [] },
  }))
  await page.route('**/api/classrooms/*/class-days', (route) => route.fulfill({ json: { class_days: [] } }))
  await page.route('**/api/student/entries?*', (route) => route.fulfill({ json: { entries: [] } }))
  let joinRequests = 0
  await page.route('**/api/student/classrooms/join', (route) => {
    joinRequests += 1
    return route.fulfill({ status: 429, json: { code: 'rate_limited', error: 'Too many attempts', retryAfterSeconds: 45 } })
  })

  for (const enrolled of [false, true]) {
    hasClassrooms = enrolled
    await page.goto('/e2e-fixtures/student-history', { waitUntil: 'domcontentloaded' })
    if (enrolled) await page.getByRole('button', { name: '+ Join' }).click()
    const codeInput = page.getByRole('textbox', { name: /class code/i })
    await codeInput.fill(' OPEN42 ')
    await page.getByRole('button', { name: enrolled ? 'Join' : 'Join Class', exact: true }).click()
    const message = 'Too many attempts. Wait 45 seconds before trying again.'
    await expect(page.getByText(message, { exact: true })).toBeVisible()
    await expect(codeInput).toHaveAccessibleDescription(message)
    await expect(codeInput).toHaveValue(' OPEN42 ')
    await verifyProjectContract(page, testInfo)
    await page.screenshot({
      path: testInfo.outputPath(`history-join-rate-limit-${enrolled ? 'enrolled' : 'empty'}.png`),
      fullPage: true,
      animations: 'disabled',
    })
  }
  expect(joinRequests).toBe(2)
})

test('resolves permanent classroom attendance QR states after student authentication', async ({ page }, testInfo) => {
  await applyProjectTheme(page, testInfo)
  let state: 'open' | 'duplicate' | 'closed' | 'revoked' | 'not_joined' | 'not_on_roster' | 'ambiguous' | 'error' = 'open'
  const confirmationMetadata = {
    classDate: '2026-08-29', serverNow: '2026-08-29T13:05:01.000Z',
    validUntil: '2026-08-30T04:00:00.000Z', attendanceStatus: 'present',
    studentId: '40000000-0000-4000-8000-000000000001', occurrenceBinding: 'a'.repeat(32),
  }
  await page.route('**/api/student/attendance/classroom-check-in', async (route) => {
    await new Promise((resolve) => setTimeout(resolve, 150))
    const bodies = {
      open: {
        ...confirmationMetadata,
        state: 'checked_in', title: 'You are checked in', description: 'Your attendance was recorded.',
        attendanceStatus: 'present', recordedAt: '2026-08-29T13:05:00.000Z',
        classroomId: ATTENDANCE_FIXTURE_CLASSROOM_ID,
        classroomName: 'PPZ3C — Health for Life',
        studentId: '40000000-0000-4000-8000-000000000001',
        occurrenceBinding: 'a'.repeat(32),
      },
      duplicate: {
        ...confirmationMetadata,
        state: 'already_checked_in', title: 'You are already checked in',
        description: 'No additional attendance record was created.',
        classroomId: ATTENDANCE_FIXTURE_CLASSROOM_ID,
        classroomName: 'PPZ3C — Health for Life',
        recordedAt: '2026-08-29T13:05:00.000Z',
      },
      closed: {
        state: 'closed', title: 'Attendance is not open',
        description: 'This classroom poster works when your teacher opens attendance.',
      },
      revoked: {
        state: 'invalid', title: 'This classroom QR is no longer valid',
      },
      not_joined: {
        state: 'needs_staff', title: 'You haven’t joined this classroom yet',
        description: 'Use the separate classroom join link from your teacher, then scan this attendance QR again.',
      },
      not_on_roster: {
        state: 'needs_staff', title: 'You’re not on this class roster',
        description: 'Ask your teacher to check the email address on the class roster.',
      },
      ambiguous: {
        state: 'needs_staff', title: 'We couldn’t safely match your account',
        description: 'Ask your teacher to check your classroom access before trying attendance again.',
      },
      error: { error: 'Attendance is temporarily unavailable' },
    }
    await route.fulfill({
      status: state === 'error' ? 503 : 200,
      contentType: 'application/json',
      body: JSON.stringify(bodies[state]),
    })
  })

  await page.goto('/e2e-fixtures/student-classroom-attendance', { waitUntil: 'domcontentloaded' })
  await expect(page.getByRole('heading', { name: 'Checking you in…' })).toBeVisible()
  await expect(page.getByRole('heading', { name: 'You are checked in' })).toBeVisible()

  await expect(page.getByText('PPZ3C — Health for Life', { exact: true })).toBeVisible()
  await expect(page.getByText('Aug 29, 2026, 9:05 AM', { exact: true })).toBeVisible()
  await expect(page.getByText('Your attendance was recorded.', { exact: true })).toHaveCount(0)
  await expect(page.getByText('Pika attendance', { exact: true })).toHaveCount(0)
  await expect(page.locator('time')).toHaveAttribute('datetime', '2026-08-29T13:05:00.000Z')
  await verifyProjectContract(page, testInfo)
  await page.screenshot({
    path: testInfo.outputPath(`student-classroom-qr-${getExperienceMetadata(testInfo).viewport}-success.png`),
    animations: 'disabled',
  })

  state = 'duplicate'
  await page.reload({ waitUntil: 'domcontentloaded' })
  await expect(page.getByRole('heading', { name: 'You are already checked in' })).toBeVisible()
  await expect(page.getByText('PPZ3C — Health for Life', { exact: true })).toBeVisible()
  await expect(page.getByText('Aug 29, 2026, 9:05 AM', { exact: true })).toBeVisible()
  await expect(page.getByText('No additional attendance record was created.', { exact: true })).toHaveCount(0)
  await page.screenshot({
    path: testInfo.outputPath(`student-classroom-qr-${getExperienceMetadata(testInfo).viewport}-duplicate.png`),
    animations: 'disabled',
  })

  state = 'closed'
  await page.reload({ waitUntil: 'domcontentloaded' })
  await expect(page.getByRole('heading', { name: 'Attendance is not open' })).toBeVisible()
  await page.screenshot({
    path: testInfo.outputPath(`student-classroom-qr-${getExperienceMetadata(testInfo).viewport}-closed.png`),
    animations: 'disabled',
  })

  state = 'revoked'
  await page.reload({ waitUntil: 'domcontentloaded' })
  await expect(page.getByRole('heading', { name: 'This classroom QR is no longer valid' })).toBeVisible()

  state = 'not_joined'
  await page.reload({ waitUntil: 'domcontentloaded' })
  await expect(page.getByRole('heading', { name: 'You haven’t joined this classroom yet' })).toBeVisible()
  await expect(page.getByText('separate classroom join link')).toBeVisible()

  state = 'not_on_roster'
  await page.reload({ waitUntil: 'domcontentloaded' })
  await expect(page.getByRole('heading', { name: 'You’re not on this class roster' })).toBeVisible()

  state = 'ambiguous'
  await page.reload({ waitUntil: 'domcontentloaded' })
  await expect(page.getByRole('heading', { name: 'We couldn’t safely match your account' })).toBeVisible()

  state = 'error'
  await page.reload({ waitUntil: 'domcontentloaded' })
  await expect(page.getByRole('heading', { name: 'Unable to confirm check-in' })).toBeVisible()
  await expect(page.getByText('PPZ3C — Health for Life', { exact: true })).toBeVisible()
  await expect(page.getByText('Pika attendance', { exact: true })).toHaveCount(0)
  await expect(page.getByText(/It is safe to retry/)).toHaveCount(0)
  await expect(page.getByRole('button', { name: 'Try again', exact: true })).toBeVisible()
  await page.screenshot({
    path: testInfo.outputPath(`student-classroom-qr-${getExperienceMetadata(testInfo).viewport}-failure.png`),
    animations: 'disabled',
  })
  await verifyProjectContract(page, testInfo)
})

test('keeps the selected Test grading roster compact and selection-driven', async ({ page }, testInfo) => {
  const { viewport } = getExperienceMetadata(testInfo)
  await applyProjectTheme(page, testInfo)

  const statuses = ['not_started', 'in_progress', 'closed', 'submitted', 'returned'] as const
  const students = Array.from({ length: 45 }, (_, index) => {
    const ordinal = String(index + 1).padStart(2, '0')
    const status = statuses[index % statuses.length]
    const accessClosed = status === 'closed' || status === 'submitted' || status === 'returned'
    return {
      student_id: `40000000-0000-4000-8000-${String(index + 1).padStart(12, '0')}`,
      name: `Student ${ordinal} Alpha${ordinal}`,
      first_name: `Student ${ordinal}`,
      last_name: `Alpha${ordinal}`,
      email: `student${ordinal}@example.com`,
      status,
      submitted_at: status === 'submitted' || status === 'returned' ? '2026-08-27T14:00:00.000Z' : null,
      returned_at: status === 'returned' ? '2026-08-27T15:00:00.000Z' : null,
      last_activity_at: status === 'not_started' ? null : '2026-08-27T14:15:00.000Z',
      points_earned: status === 'not_started' ? 0 : index % 10,
      points_possible: 10,
      percent: status === 'not_started' ? null : (index % 10) * 10,
      graded_open_responses: status === 'returned' ? 1 : 0,
      ungraded_open_responses: status === 'submitted' ? 1 : 0,
      access_state: accessClosed ? 'closed' : null,
      effective_access: accessClosed ? 'closed' : 'open',
      access_source: accessClosed ? 'student' : 'test',
      focus_summary: {
        away_count: 0,
        away_total_seconds: 0,
        route_exit_attempts: index === 2 ? 1 : 0,
        window_unmaximize_attempts: 0,
      },
    }
  })

  let liveExits = false
  await page.route('**/api/teacher/tests**', async (route) => {
    const url = new URL(route.request().url())
    if (url.pathname === `/api/teacher/tests/${TEST_GRADING_FIXTURE_TEST_ID}/paper/review`) {
      return route.fulfill({ json: { has_paper: false, enabled: false } })
    }
    if (url.pathname === `/api/teacher/tests/${TEST_GRADING_FIXTURE_TEST_ID}/results`) {
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          test: {
            id: TEST_GRADING_FIXTURE_TEST_ID,
            title: 'Functions and Graphs Test',
            status: 'active',
            grading_finalized_at: null,
          },
          questions: [{ id: 'question-1', question_type: 'open_response', response_monospace: false }],
          students: students.map((student, index) => liveExits && index < 2 ? {
            ...student,
            focus_summary: index === 0
              ? { ...student.focus_summary, away_count: 3, away_total_seconds: 65 }
              : { ...student.focus_summary, window_unmaximize_attempts: 1 },
          } : student),
          active_ai_grading_run: null,
        }),
      })
      return
    }

    if (
      url.pathname === '/api/teacher/tests' &&
      url.searchParams.get('classroom_id') === TEST_GRADING_FIXTURE_CLASSROOM_ID
    ) {
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          tests: [{
            id: TEST_GRADING_FIXTURE_TEST_ID,
            classroom_id: TEST_GRADING_FIXTURE_CLASSROOM_ID,
            title: 'Functions and Graphs Test',
            description: null,
            instructions: null,
            status: 'active',
            show_results: false,
            position: 0,
            documents: [],
            created_at: '2026-08-27T12:00:00.000Z',
            updated_at: '2026-08-27T12:00:00.000Z',
            stats: {
              total_students: students.length,
              responded: students.filter((student) => student.status !== 'not_started').length,
              submitted: students.filter((student) => student.status === 'submitted').length,
              open_access: students.filter((student) => student.effective_access === 'open').length,
              closed_access: students.filter((student) => student.effective_access === 'closed').length,
              questions_count: 1,
            },
          }],
        }),
      })
      return
    }

    await route.fulfill({
      status: 404,
      contentType: 'application/json',
      body: JSON.stringify({ error: `Unhandled Test grading fixture route: ${url.pathname}` }),
    })
  })

  const paperSetting = page.waitForResponse(response =>
    new URL(response.url()).pathname === `/api/teacher/tests/${TEST_GRADING_FIXTURE_TEST_ID}/paper/review`)
  await page.goto('/e2e-fixtures/teacher-test-grading', { waitUntil: 'domcontentloaded' })
  expect((await paperSetting).status()).toBe(200)
  await expect(page.getByRole('switch', { name: 'Allow detailed paper review' })).toHaveCount(0)
  await expect(page.getByText('Couldn’t confirm paper review access.')).toHaveCount(0)

  const contextBar = page.getByTestId('test-grading-context-bar')
  const primaryControl = page.getByTestId('test-workspace-actionbar-center')
  const trailingActions = page.getByTestId('test-workspace-trailing-actions')
  const scrollPane = page.getByTestId('test-grading-student-scroll-pane')
  const selectAllCheckbox = page.getByRole('checkbox', { name: 'Select all students' })
  const firstStudentCheckbox = page.getByRole('checkbox', { name: 'Select Student 01 Alpha01' })
  await expect(contextBar).not.toContainText(/Draft|Active|Closed/)
  const accessButton = primaryControl.getByRole('button', { name: 'Test access: Open to 18' })
  await expect(accessButton).toBeVisible()
  await expect(primaryControl.getByText('18/45 submitted')).toBeVisible()
  await expect(primaryControl.getByRole('button', { name: /Student actions/ })).toHaveCount(0)
  await expect(trailingActions).toBeVisible()
  const moreActionsButton = trailingActions.getByRole('button', { name: 'More actions' })
  await expect(moreActionsButton).toBeVisible()
  const statusHeader = scrollPane.getByRole('columnheader', { name: 'Status', includeHidden: true })
  const statusSortButton = statusHeader.getByRole('button', { includeHidden: true })
  if (viewport === 'desktop') {
    await expect(statusSortButton).toHaveAccessibleName('Status: Submitted, 9 students. Sort Submitted first')
    await expect(statusSortButton).toContainText('Status')
  } else {
    await expect(statusHeader).toBeHidden()
  }
  await expect(page.getByRole('toolbar', { name: 'Test grading actions' })).toBeVisible()
  await expect.poll(() => scrollPane.evaluate((element) => element.scrollHeight > element.clientHeight)).toBe(true)
  expect(await page.evaluate(() => document.body.scrollHeight)).toBeLessThanOrEqual(
    await page.evaluate(() => window.innerHeight + 1),
  )

  const [contextBox, scrollPaneBox, selectAllBox, firstStudentBox] = await Promise.all([
    contextBar.boundingBox(),
    scrollPane.boundingBox(),
    selectAllCheckbox.boundingBox(),
    firstStudentCheckbox.boundingBox(),
  ])
  expect(contextBox).not.toBeNull()
  expect(scrollPaneBox).not.toBeNull()
  expect(selectAllBox).not.toBeNull()
  expect(firstStudentBox).not.toBeNull()
  expect(scrollPaneBox!.y - (contextBox!.y + contextBox!.height)).toBeLessThanOrEqual(4)
  expect(Math.abs(
    (selectAllBox!.x + selectAllBox!.width / 2) -
    (firstStudentBox!.x + firstStudentBox!.width / 2),
  )).toBeLessThan(1)

  if (viewport === 'desktop') {
    await moreActionsButton.hover()
    await expect(page.getByRole('tooltip', { name: 'More actions' })).toBeVisible()
  }
  await moreActionsButton.click()
  const testActionsMenu = page.getByRole('menu', { name: 'Test actions' })
  await expect(testActionsMenu.getByRole('menuitem', { name: 'Edit Test' })).toBeVisible()
  await expect(testActionsMenu.getByRole('menuitem', { name: 'Delete Test' })).toBeVisible()
  await page.screenshot({
    path: testInfo.outputPath(`test-grading-${viewport}-test-actions.png`),
    animations: 'disabled',
  })
  await page.keyboard.press('Escape')
  await expect(testActionsMenu).toBeHidden()
  await expect(moreActionsButton).toBeFocused()

  await accessButton.click()
  const accessMenu = page.getByRole('menu', { name: 'Test access' })
  await expect(accessMenu.getByRole('menuitem', { name: 'Open for all 45' })).toBeVisible()
  await accessMenu.getByRole('menuitem', { name: 'Close for 18 students' }).click()
  await expect(page.getByRole('dialog')).toContainText('Close access for 18 students?')
  await page.screenshot({
    path: testInfo.outputPath(`test-grading-${viewport}-close-all-confirm.png`),
    animations: 'disabled',
  })
  await page.getByRole('button', { name: 'Cancel' }).click()
  await page.mouse.move(0, 0)

  await page.screenshot({
    path: testInfo.outputPath(`test-grading-${viewport}-default.png`),
    animations: 'disabled',
  })

  // Compact columns follow the pane width even within a desktop browser.
  const originalViewport = page.viewportSize()!
  if (viewport === 'desktop') await page.setViewportSize({ width: 720, height: originalViewport.height })
  for (const label of ['Name', 'Access', 'Seen', 'Exits']) {
    await expect(scrollPane.getByRole('columnheader', { name: label, exact: true })).toBeVisible()
  }
  for (const label of ['Score', 'Away', 'Status']) {
    await expect(scrollPane.getByRole('columnheader', { name: label, exact: true, includeHidden: true })).toBeHidden()
  }
  await expect.poll(() => scrollPane.evaluate((element) => element.scrollWidth <= element.clientWidth + 1)).toBe(true)
  expect(await scrollPane.locator('thead th button > span').evaluateAll((elements) => elements
    .filter((element) => element.getBoundingClientRect().width > 0 && element.scrollWidth > element.clientWidth)
    .map((element) => element.textContent))).toEqual([])
  if (viewport === 'desktop') {
    await page.setViewportSize(originalViewport)
    await expect(statusSortButton).toBeVisible()
  }

  await scrollPane.evaluate((element) => {
    element.scrollTop = element.scrollHeight
  })
  await expect(scrollPane.locator('thead')).toBeVisible()
  // Partial access puts open students first, retaining alphabetical order within the group.
  await expect(scrollPane.locator('[data-test-grading-student-row]').first()).toHaveAttribute('data-test-grading-student-row-id', students[0].student_id)
  if (viewport === 'desktop') {
    await statusSortButton.click()
    await expect(statusSortButton).toHaveText('Submitted')
    await expect(scrollPane.locator('[data-test-grading-student-row]').first()).toHaveAttribute('data-test-grading-student-row-id', students[3].student_id)
    await statusSortButton.click()
    await expect(statusSortButton).toHaveText('Returned')
    await expect(scrollPane.locator('[data-test-grading-student-row]').first()).toHaveAttribute('data-test-grading-student-row-id', students[4].student_id)
  } else {
    const seenHeader = scrollPane.getByRole('columnheader', { name: 'Seen' })
    await seenHeader.getByRole('button').click()
    await expect(seenHeader).toHaveAttribute('aria-sort', 'ascending')
  }

  await page.getByRole('checkbox', { name: 'Select Student 01 Alpha01' }).click()
  expect(await page.evaluate(() => window.scrollY)).toBe(0)
  const gradingToolbar = page.getByRole('toolbar', { name: 'Test grading actions' })
  const studentActionsButton = gradingToolbar.getByRole('button', { name: 'Student actions for 1 selected' })
  await expect(studentActionsButton).toContainText('1 selected')
  await expect(accessButton).toBeVisible()
  const selectionBarBox = await gradingToolbar.boundingBox()
  const selectedScrollPaneBox = await scrollPane.boundingBox()
  expect(selectionBarBox).not.toBeNull()
  expect(selectedScrollPaneBox).not.toBeNull()
  expect(selectionBarBox!.y + selectionBarBox!.height).toBeLessThan(selectedScrollPaneBox!.y)
  await studentActionsButton.click()
  const studentActionsMenu = page.getByRole('menu', { name: 'Selected student actions' })
  for (const action of ['AI Grade 1 student', 'Unsubmit', 'Return', 'Delete Work']) {
    await expect(studentActionsMenu.getByRole('menuitem', { name: action })).toBeVisible()
  }
  await expect(studentActionsMenu.getByRole('menuitem', { name: /Open selected/i })).toHaveCount(0)
  await expect(studentActionsMenu.getByRole('menuitem', { name: /Clear selection/i })).toHaveCount(0)
  const menuBox = await studentActionsMenu.boundingBox()
  const tableHeadBox = await scrollPane.locator('thead').boundingBox()
  expect(menuBox).not.toBeNull()
  expect(tableHeadBox).not.toBeNull()
  expect(menuBox!.y + menuBox!.height).toBeLessThanOrEqual(page.viewportSize()!.height)
  expect(await studentActionsMenu.evaluate((element) => document.elementFromPoint(
    element.getBoundingClientRect().left + element.getBoundingClientRect().width / 2,
    element.getBoundingClientRect().bottom - 2,
  ) === element || element.contains(document.elementFromPoint(
    element.getBoundingClientRect().left + element.getBoundingClientRect().width / 2,
    element.getBoundingClientRect().bottom - 2,
  )))).toBe(true)
  expect(menuBox!.y).toBeLessThan(tableHeadBox!.y + tableHeadBox!.height)
  await page.screenshot({
    path: testInfo.outputPath(`test-grading-${viewport}-menu.png`),
    animations: 'disabled',
  })
  await studentActionsMenu.getByRole('menuitem', { name: 'AI Grade 1 student' }).click()
  await expect(page.getByRole('dialog', { name: 'AI grade 1 student' })).toBeVisible()
  await expect(page.getByRole('button', { name: 'Cancel', exact: true })).toBeFocused()
  await expect(page.getByRole('dialog')).toContainText('This will overwrite existing grade, comments and teacher edits.')
  await expect(page.getByRole('button', { name: 'AI grade', exact: true })).toBeVisible()
  await expect(page.getByRole('button', { name: 'Only ungraded' })).toHaveCount(0)
  await expect(page.getByRole('button', { name: 'Regrade all' })).toHaveCount(0)
  await page.screenshot({
    path: testInfo.outputPath(`test-grading-${viewport}-ai-grade-scope.png`),
    animations: 'disabled',
  })
  await page.getByRole('button', { name: 'Cancel' }).click()

  await page.getByRole('checkbox', { name: 'Select Student 02 Alpha02' }).click()
  await gradingToolbar.getByRole('button', { name: 'Student actions for 2 selected' }).click()
  await page.getByRole('menu', { name: 'Selected student actions' }).getByRole('menuitem', { name: 'AI Grade 2 students' }).click()
  await expect(page.getByRole('dialog', { name: 'AI grade 2 students' })).toBeVisible()
  await page.screenshot({
    path: testInfo.outputPath(`test-grading-${viewport}-ai-grade-two-students.png`),
    animations: 'disabled',
  })
  await page.getByRole('button', { name: 'Cancel' }).click()
  await page.getByRole('checkbox', { name: 'Select Student 02 Alpha02' }).click()

  // Polling exposes both new reports without acknowledging either by opening the dialog.
  liveExits = true
  const refresh = page.waitForResponse(response =>
    new URL(response.url()).pathname === `/api/teacher/tests/${TEST_GRADING_FIXTURE_TEST_ID}/results`)
  await page.evaluate(() => window.dispatchEvent(new Event('focus')))
  await refresh
  const alert = page.getByRole('button', { name: 'New exits · 2 students Review' })
  await expect(alert).toBeVisible()
  await alert.click()
  const exitsDialog = page.getByRole('dialog', { name: 'Test exits' })
  await expect(exitsDialog).toContainText('To review (2)')
  await expect(exitsDialog).toContainText('3 exits · 1m 5s away in total')
  await expect(exitsDialog).toContainText('Test lost focus 3 times')
  await expect(exitsDialog).toContainText('Window or full-screen change')
  await expect(exitsDialog).toContainText('Navigation attempt')
  await exitsDialog.getByRole('button', { name: 'Close' }).click()
  await expect(alert).toBeVisible()
  await page.getByRole('button', { name: 'Review exits for Student 02 Alpha02' }).click()
  await exitsDialog.getByRole('heading', { name: 'To review (2)' }).click()
  await exitsDialog.getByText('Navigation attempt', { exact: true }).click()
  await expect(exitsDialog).toContainText('To review (2)')
  const [pendingTitle, firstRow, secondRow, earlierTitle, earlierRow] =
    await exitsDialog.getByRole('listitem').evaluateAll(items => items.map(item => ({
      fill: getComputedStyle(item).backgroundColor,
      top: item.getBoundingClientRect().top,
      bottom: item.getBoundingClientRect().bottom,
    })))
  expect(firstRow.fill).toBe(pendingTitle.fill)
  expect(secondRow.fill).toBe(pendingTitle.fill)
  expect(firstRow.top).toBe(pendingTitle.bottom)
  expect(secondRow.top).toBe(firstRow.bottom)
  expect(earlierTitle.top).toBeGreaterThan(secondRow.bottom)
  expect(earlierTitle.fill).not.toBe(pendingTitle.fill)
  expect(earlierRow.fill).toBe(earlierTitle.fill)
  expect(earlierRow.top).toBe(earlierTitle.bottom)
  // Activate the middle of the row, away from the checkmark.
  const reviewedRow = exitsDialog.getByRole('listitem', { name: 'Student 02 Alpha02' })
  await reviewedRow.click()
  await expect(reviewedRow.getByRole('button')).toHaveCount(0)
  await expect(reviewedRow).toHaveCSS('background-color', earlierTitle.fill)
  await expect(exitsDialog).toContainText('To review (1)')
  await exitsDialog.getByRole('button', { name: 'Close' }).click()
  await page.getByRole('button', { name: 'Review exits for Student 01 Alpha01' }).click()
  await expect(exitsDialog).toContainText('Student 03 Alpha03')
  await exitsDialog.getByRole('button', { name: 'Mark reviewed for Student 01 Alpha01' }).click()
  await expect(exitsDialog.getByRole('heading', { name: /^To review/ })).toHaveCount(0)
  await expect(exitsDialog.getByRole('heading', { name: 'Earlier (3)' })).toBeVisible()
  await exitsDialog.getByRole('button', { name: 'Close' }).click()
  await expect(page.getByRole('button', { name: /New exits?/ })).toHaveCount(0)

  await verifyProjectContract(page, testInfo)
  await page.screenshot({
    path: testInfo.outputPath(`test-grading-${viewport}-selected.png`),
    animations: 'disabled',
  })
})

test('confirms assignment AI grading before sending selected students', async ({ page }, testInfo) => {
  const pageErrors: string[] = []
  page.on('pageerror', (error) => pageErrors.push(error.message))
  await applyProjectTheme(page, testInfo)
  const classroomId = TEST_GRADING_FIXTURE_CLASSROOM_ID
  const assignmentId = '30000000-0000-4000-8000-000000000014'
  const assignment = {
    id: assignmentId, classroom_id: classroomId, title: 'Assignment confirmation',
    description: '', instructions_markdown: 'Explain your approach.', rich_instructions: null,
    due_at: null, position: 0, is_draft: false, released_at: '2026-01-01T12:00:00Z',
    created_by: '30000000-0000-4000-8000-000000000012',
    created_at: '2026-01-01T12:00:00Z', updated_at: '2026-01-01T12:00:00Z',
    stats: { total_students: 2, submitted_count: 2, graded_count: 0, returned_count: 0 },
  }
  const students = [1, 2].map((index) => ({
    student_id: `30000000-0000-4000-8000-00000000002${index}`,
    student_email: `student${index}@example.invalid`, student_first_name: `Student ${index}`, student_last_name: 'Example',
    status: 'submitted_on_time', student_updated_at: '2026-01-02T12:00:00Z', artifacts: [],
    doc: { is_submitted: true, ai_gradable: true, submitted_at: '2026-01-02T12:00:00Z', updated_at: '2026-01-02T12:00:00Z',
      score_completion: null, score_thinking: null, score_workflow: null,
      graded_at: null, returned_at: index === 2 ? '2026-01-01T14:00:00Z' : null, feedback_returned_at: null },
  }))
  const gradingBodies: Array<{ student_ids: string[] }> = []
  await page.route('**/api/**', async (route) => {
    const url = new URL(route.request().url())
    let body: unknown = {}
    if (url.pathname === `/api/teacher/assignments/${assignmentId}/auto-grade`) {
      gradingBodies.push(route.request().postDataJSON())
      body = { graded_count: 2, skipped_count: 0 }
    } else if (url.pathname === '/api/teacher/assignments') body = { assignments: [assignment] }
    else if (url.pathname === `/api/teacher/assignments/${assignmentId}`) body = { assignment, students, active_ai_grading_run: null }
    else if (url.pathname.startsWith(`/api/teacher/assignments/${assignmentId}/students/`)) {
      const student = students.find((item) => url.pathname.endsWith(item.student_id))
      if (!student) return route.fallback()
      body = { assignment, student: { id: student.student_id, email: student.student_email, name: `${student.student_first_name} ${student.student_last_name}` }, doc: null, feedback_entries: [] }
    } else if (url.pathname.endsWith('/history')) body = { history: [] }
    else if (url.pathname.endsWith('/class-days')) body = { class_days: [] }
    else if (url.pathname === '/api/teacher/materials') body = { materials: [] }
    else if (url.pathname === '/api/teacher/surveys') body = { surveys: [] }
    await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(body) })
  })
  await page.goto('/e2e-fixtures/teacher-assignment-grading', { waitUntil: 'domcontentloaded' })
  const toolbar = page.getByRole('toolbar', { name: 'Assignment grading actions' })
  const selections = page.getByRole('checkbox', { name: /^Select Student/ })
  await expect(selections).toHaveCount(2)
  await toolbar.getByRole('button', { name: 'Review', exact: true }).click()
  await expect(page.getByRole('button', { name: 'Student actions for Student 1 Example' })).toBeEnabled()
  await toolbar.getByRole('button', { name: 'Group: To review' }).click()
  await page.getByRole('menuitemradio', { name: /Resubmitted/ }).click()
  await expect(page.getByRole('button', { name: 'Student actions for Student 2 Example' })).toBeEnabled()
  await expect(page.getByRole('button', { name: 'Next student' })).toBeDisabled()
  await toolbar.getByRole('button', { name: 'AI grade 1' }).click()
  const regrade = page.getByRole('dialog', { name: 'AI grade 1 resubmission?' })
  await expect(regrade).toContainText('Student 2 Example')
  await expect(regrade).not.toContainText('Student 1 Example')
  await expect(regrade).toContainText('No work will be returned')
  await regrade.getByRole('button', { name: 'Cancel' }).click()
  await expect(regrade).toHaveCount(0)
  await toolbar.getByRole('button', { name: 'Change assignment layout: Individual student' }).click()
  await expect(selections).toHaveCount(2)
  await expect(selections.first()).not.toBeChecked()
  await expect(selections.last()).not.toBeChecked()
  await selections.first().click()
  const openConfirmation = async (count: number) => {
    await toolbar.getByRole('button', { name: `Student actions for ${count} selected` }).click()
    await page.getByRole('menuitem', { name: `AI Grade ${count} student${count === 1 ? '' : 's'}`, exact: true }).click()
    const dialog = page.getByRole('dialog', { name: `AI grade ${count} student${count === 1 ? '' : 's'}`, exact: true })
    await expect(dialog).toBeVisible()
    await expect(dialog).toContainText('This will overwrite existing grade, comments and teacher edits.')
    await expect(dialog.getByRole('button', { name: 'Cancel', exact: true })).toBeFocused()
    await expect(dialog.getByRole('button', { name: 'AI grade', exact: true })).toHaveClass(/bg-danger/)
    await verifyProjectContract(page, testInfo)
    await page.screenshot({ path: testInfo.outputPath(`assignment-ai-grade-${count}.png`), animations: 'disabled' })
    return dialog
  }
  const oneStudent = await openConfirmation(1)
  expect(gradingBodies).toEqual([])
  await oneStudent.getByRole('button', { name: 'Cancel', exact: true }).click()
  await expect(oneStudent).toHaveCount(0)
  expect(gradingBodies).toEqual([])
  await selections.nth(1).click()
  const twoStudents = await openConfirmation(2)
  await page.keyboard.press('Tab')
  await expect(twoStudents.getByRole('button', { name: 'AI grade', exact: true })).toBeFocused()
  await page.keyboard.press('Tab')
  await expect(twoStudents.getByRole('button', { name: 'Close', exact: true })).toBeFocused()
  await page.keyboard.press('Tab')
  await expect(twoStudents.getByRole('button', { name: 'Cancel', exact: true })).toBeFocused()
  await page.keyboard.press('Escape')
  await expect(twoStudents).toHaveCount(0)
  expect(gradingBodies).toEqual([])
  await expect(toolbar.getByRole('button', { name: 'Student actions for 2 selected' })).toBeFocused()
  const confirmed = await openConfirmation(2)
  await confirmed.getByRole('button', { name: 'AI grade', exact: true }).click()
  await expect.poll(() => gradingBodies).toEqual([{ student_ids: students.map((student) => student.student_id) }])
  await expect(confirmed).toHaveCount(0)
  expect(pageErrors).toEqual([])
})

test('resumes a daily-limited RepoLight assignment batch after reloading', async ({ page }, testInfo) => {
  await applyProjectTheme(page, testInfo)
  await verifyRepoLightQuotaResume(page, testInfo)
  await verifyProjectContract(page, testInfo)
})

test('returns an unused published test to draft', async ({ page }, testInfo) => {
  await applyProjectTheme(page, testInfo)
  await verifyTestUnpublication(page, testInfo)
  await verifyProjectContract(page, testInfo)
})

test('shows publication language only at the publish transition', async ({ page }, testInfo) => {
  const { viewport } = getExperienceMetadata(testInfo)
  const today = getTodayInToronto()
  let testDate: string | null = null
  await applyProjectTheme(page, testInfo)

  await page.route('**/api/teacher/tests**', async (route) => {
    const url = new URL(route.request().url())

    if (url.pathname === `/api/teacher/tests/${TEST_GRADING_FIXTURE_TEST_ID}/paper/review`) {
      return route.fulfill({ json: { has_paper: false, enabled: false } })
    }
    if (url.pathname === `/api/teacher/tests/${TEST_GRADING_FIXTURE_TEST_ID}/results`) {
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          test: {
            id: TEST_GRADING_FIXTURE_TEST_ID,
            title: 'Functions and Graphs Test',
            status: 'draft',
            grading_finalized_at: null,
          },
          questions: [{ id: 'question-1', question_type: 'multiple_choice' }],
          students: [],
          active_ai_grading_run: null,
        }),
      })
      return
    }

    if (url.pathname === `/api/teacher/tests/${TEST_GRADING_FIXTURE_TEST_ID}/draft`) {
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          draft: {
            id: 'draft-1',
            version: 1,
            content: {
              title: 'Functions and Graphs Test',
              show_results: false,
              question_identity_version: 1,
              questions: [{
                id: '30000000-0000-4000-8000-000000000014',
                question_type: 'multiple_choice',
                question_text: 'Ready to publish?',
                options: ['Yes', 'No'],
                correct_option: 0,
                answer_key: null,
                sample_solution: null,
                points: 1,
                response_max_chars: 5000,
                response_monospace: false,
              }],
            },
          },
          editingPolicy: { structureLocked: false },
        }),
      })
      return
    }

    if (url.pathname === `/api/teacher/tests/${TEST_GRADING_FIXTURE_TEST_ID}`) {
      if (route.request().method() === 'PATCH') {
        expect(route.request().postDataJSON()).toEqual({ test_date: today })
        testDate = today
      }
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          test: {
            id: TEST_GRADING_FIXTURE_TEST_ID,
            classroom_id: TEST_GRADING_FIXTURE_CLASSROOM_ID,
            title: 'Functions and Graphs Test',
            description: null,
            instructions: null,
            status: 'draft',
            test_date: testDate,
            show_results: false,
            position: 0,
            documents: [],
            created_at: '2026-08-27T12:00:00.000Z',
            updated_at: '2026-08-27T12:00:00.000Z',
          },
          draft_version: 1,
          questions: [{
            id: 'question-1',
            question_type: 'multiple_choice',
            question_text: 'Ready to publish?',
            options: ['Yes', 'No'],
            correct_option: 0,
            points: 1,
          }],
        }),
      })
      return
    }

    if (
      url.pathname === '/api/teacher/tests' &&
      url.searchParams.get('classroom_id') === TEST_GRADING_FIXTURE_CLASSROOM_ID
    ) {
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          tests: [{
            id: TEST_GRADING_FIXTURE_TEST_ID,
            classroom_id: TEST_GRADING_FIXTURE_CLASSROOM_ID,
            title: 'Functions and Graphs Test',
            description: null,
            instructions: null,
            status: 'draft',
            show_results: false,
            position: 0,
            documents: [],
            created_at: '2026-08-27T12:00:00.000Z',
            updated_at: '2026-08-27T12:00:00.000Z',
            stats: {
              total_students: 0,
              responded: 0,
              submitted: 0,
              open_access: 0,
              closed_access: 0,
              questions_count: 1,
            },
          }],
        }),
      })
      return
    }

    await route.fulfill({
      status: 404,
      contentType: 'application/json',
      body: JSON.stringify({ error: `Unhandled Test publication fixture route: ${url.pathname}` }),
    })
  })

  await page.goto('/e2e-fixtures/teacher-test-grading', { waitUntil: 'domcontentloaded' })

  const contextBar = page.getByTestId('test-grading-context-bar')
  await expect(contextBar).not.toContainText(/Draft|Active|Closed|Unpublished|Published/)
  await expect(page.getByRole('button', { name: 'Test access: Draft' })).toBeDisabled()
  await page.getByRole('button', { name: 'More actions' }).click()
  await page.getByRole('menuitem', { name: 'Edit Test' }).click()
  const authoringDialog = page.getByRole('dialog', { name: 'Edit test' })
  await expect(authoringDialog.getByRole('button', { name: 'Publish', exact: true })).toBeVisible()
  await expect(authoringDialog.getByRole('textbox', { name: 'Question 1 prompt' })).toBeVisible()
  const footer = authoringDialog.getByTestId('test-editor-footer')
  const list = page.getByRole('navigation', { name: 'Questions' })
  if (viewport === 'mobile') await authoringDialog.getByRole('button', { name: 'Question list' }).click()
  await expect(list.getByRole('button', { name: 'Question 1: Ready to publish?' })).toHaveAttribute('aria-current', 'step')
  if (viewport === 'mobile') await page.getByRole('button', { name: 'Close question list' }).click()
  await expect(footer.getByRole('button', { name: 'References' })).toBeVisible()
  const bar = authoringDialog.getByTestId('test-question-actionbar')
  const navigation = bar.getByRole('group', { name: 'Question navigation' })
  const number = navigation.getByRole('spinbutton', { name: 'Question number' })
  await expect(number).toHaveAccessibleDescription('Total questions 1')
  await expect(navigation).not.toContainText('/')
  const total = navigation.getByText('Total questions 1', { exact: true })
  await expect(total).toBeVisible()
  const numberBox = (await number.boundingBox())!
  const totalBox = (await total.boundingBox())!
  expect(Math.abs(numberBox.x + numberBox.width - totalBox.x)).toBeLessThan(1)
  expect(totalBox.height).toBe(numberBox.height)
  expect(await total.evaluate((el) => getComputedStyle(el).backgroundColor))
    .not.toBe(await number.evaluate((el) => getComputedStyle(el).backgroundColor))
  const maximum = bar.getByRole('spinbutton', { name: 'Maximum points' })
  await expect(bar.locator('svg.lucide-circle-star')).toBeVisible()
  await expect(bar.getByLabel(/^Total points:/)).toHaveCount(0)
  await expect(maximum).toHaveValue('1')
  await expect(maximum).toBeEnabled()
  if (viewport === 'mobile') {
    const details = authoringDialog.getByTestId('test-editor-details-pane')
    const actions = ['Write', 'Markdown', 'Question list', 'Add question', 'References', 'Preview', 'Publish'].map((name) =>
      authoringDialog.getByRole('button', { name, exact: true })
    )
    const bounds = await Promise.all(actions.map(async (button) => {
      await expect(button).toBeVisible()
      const hiddenLabels = await button.locator('.sr-only').allTextContents()
      expect((await button.innerText()).trim()).toBe(hiddenLabels.join('').trim())
      await expect(button.locator('svg').first()).toBeVisible()
      return (await button.boundingBox())!
    }))
    for (const [index, box] of bounds.entries()) {
      expect(box.width).toBeGreaterThanOrEqual(44)
      expect(box.height).toBeGreaterThanOrEqual(44)
      expect(Math.abs(box.y - bounds[index < 4 ? 0 : 4].y)).toBeLessThanOrEqual(2)
    }
    const size = page.viewportSize()!
    await page.setViewportSize({ ...size, width: 320 })
    await maximum.fill('100')
    await expect(maximum).toHaveValue('100')
    const question = (await number.boundingBox())!
    const field = (await maximum.boundingBox())!
    expect(Math.abs(question.y + question.height / 2 - field.y - field.height / 2)).toBeLessThanOrEqual(2)
    await maximum.fill('1')
    await page.setViewportSize(size)
    const format = authoringDialog.getByRole('button', { name: 'Format', exact: true })
    await expect(format.locator('svg.lucide-type')).toBeVisible()
    await expect(format.getByText('Format')).toBeHidden()
    const titleBounds = (await details.getByRole('textbox', { name: 'Title' }).boundingBox())!
    const referenceBounds = (await footer.getByRole('button', { name: 'References' }).boundingBox())!
    const closeBounds = (await authoringDialog.getByRole('button', { name: 'Close test editor' }).boundingBox())!
    expect(titleBounds.x + titleBounds.width).toBeLessThanOrEqual(closeBounds.x)
    expect(referenceBounds.y).toBeGreaterThanOrEqual(closeBounds.y + closeBounds.height)
  }
  await maximum.fill('5')
  await expect(maximum).toHaveValue('5')
  await expect(bar.getByText(/^\/\s*5( total)?$/)).toHaveCount(0)
  await maximum.fill('1')
  await expect(maximum).toHaveValue('1')
  await testInfo.attach('test-editor-maximum-points', {
    body: await authoringDialog.screenshot({ path: testInfo.outputPath('test-editor-maximum-points.png'), animations: 'disabled' }),
    contentType: 'image/png',
  })
  await expect(authoringDialog.getByText(/Failed to load assessment draft|Unhandled Test publication fixture route/)).toHaveCount(0)
  await authoringDialog.getByRole('button', { name: 'Publish', exact: true }).click()
  await page.getByRole('menuitem', { name: 'Publish today', exact: true }).click()

  const publishDialog = page.getByRole('dialog', { name: 'Publish test?' })
  await expect(publishDialog).toBeVisible()
  expect(testDate).toBe(today)
  await expect(publishDialog).toContainText('Test will remain locked to students.')
  await expect(publishDialog.getByRole('button', { name: 'Publish' })).toBeVisible()
  await verifyProjectContract(page, testInfo)
  await page.screenshot({
    path: testInfo.outputPath(`test-publish-${viewport}-confirmation.png`),
    animations: 'disabled',
  })
})

test('shows teacher test list status from effective student access', async ({ page }, testInfo) => {
  const { viewport, theme } = getExperienceMetadata(testInfo)
  await applyProjectTheme(page, testInfo)
  await page.clock.setFixedTime(new Date('2026-10-29T14:00:00Z'))

  await page.route('**/api/teacher/tests?**', async (route) => {
    await route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({
        tests: [
          {
            id: '30000000-0000-4000-8000-000000000013',
            classroom_id: TEST_GRADING_FIXTURE_CLASSROOM_ID,
            title: 'Reopened for one student',
            status: 'closed',
            position: 1,
            documents: [],
            stats: {
              total_students: 2,
              responded: 1,
              submitted: 1,
              open_access: 1,
              closed_access: 1,
              questions_count: 1,
            },
          },
          {
            id: '30000000-0000-4000-8000-000000000014',
            classroom_id: TEST_GRADING_FIXTURE_CLASSROOM_ID,
            title: 'Closed for everyone',
            status: 'active',
            position: 0,
            documents: [],
            stats: {
              total_students: 2,
              responded: 1,
              submitted: 1,
              open_access: 0,
              closed_access: 2,
              questions_count: 1,
            },
          },
          {
            id: '30000000-0000-4000-8000-000000000015',
            classroom_id: TEST_GRADING_FIXTURE_CLASSROOM_ID,
            title: 'Scheduled draft',
            status: 'draft',
            test_date: '2099-11-10',
            position: 2,
            documents: [],
            stats: { total_students: 2, responded: 0, submitted: 0, open_access: 0, closed_access: 2, questions_count: 1 },
          },
          {
            id: '30000000-0000-4000-8000-000000000016',
            classroom_id: TEST_GRADING_FIXTURE_CLASSROOM_ID,
            title: 'Climate change', status: 'closed', test_date: '2026-11-02', position: 3, documents: [],
            stats: { total_students: 2, responded: 0, submitted: 0, open_access: 0, closed_access: 2, questions_count: 1 },
          },
          {
            id: '30000000-0000-4000-8000-000000000017',
            classroom_id: TEST_GRADING_FIXTURE_CLASSROOM_ID,
            title: 'Field study skills', status: 'active', position: 4, documents: [],
            stats: { total_students: 2, responded: 1, submitted: 1, open_access: 2, closed_access: 0, questions_count: 1 },
          },
        ],
      }),
    })
  })

  await page.goto('/e2e-fixtures/teacher-test-grading?view=list', { waitUntil: 'domcontentloaded' })
  await expect(page.getByRole('heading', { name: 'T2 Reopened for one student', exact: true })).toBeVisible()
  await expect(page.getByRole('heading', { name: 'T1 Closed for everyone', exact: true })).toBeVisible()
  const makeup = page.getByRole('button', { name: 'T2 Reopened for one student', exact: true })
  await expect(makeup.getByText('Open to 1')).toBeVisible()
  await expect(makeup.getByText('1/2 submitted')).toBeVisible()
  await expect(page.getByRole('button', { name: 'T5 Field study skills' }).getByText('Open to all')).toBeVisible()
  await expect(page.getByText('Publishes Nov 2')).toBeVisible()
  await expect(page.getByText('0/2 submitted')).toHaveCount(0)
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
  await expect(page.getByText('Closed', { exact: true })).toBeVisible()
  await expect(page.getByRole('heading', { name: 'T3 Scheduled draft', exact: true })).toBeVisible()
  await expect(page.getByText('Nov 10, 2099')).toBeVisible()
  await expect(page.getByText('Draft', { exact: true })).toBeVisible()
  await page.screenshot({
    path: testInfo.outputPath(`teacher-test-list-access-${viewport}-${theme}.png`),
    animations: 'disabled',
  })
  await makeup.focus()
  await page.keyboard.press('Tab')
  await expect(page.getByRole('button', { name: 'Preview T2 Reopened for one student' })).toBeFocused()
})

test('shows published closed Tests to students without opening them', async ({ page }, testInfo) => {
  const { viewport } = getExperienceMetadata(testInfo)
  await applyProjectTheme(page, testInfo)
  await page.clock.setFixedTime(new Date('2026-10-29T13:00:00Z'))

  await page.route('**/api/student/notifications**', async (route) => {
    await route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({
        hasTodayEntry: true,
        unviewedAssignmentsCount: 0,
        activeTestsCount: 1,
        unreadAnnouncementsCount: 0,
      }),
    })
  })
  await page.route('**/api/student/tests?**', async (route) => {
    await route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({
        tests: [
          {
            id: '30000000-0000-4000-8000-000000000029',
            title: 'Climate change',
            test_date: '2026-10-29',
            status: 'closed',
            student_status: 'not_started',
            effective_access: 'closed',
          },
          {
            id: '30000000-0000-4000-8000-000000000023',
            classroom_id: '30000000-0000-4000-8000-000000000021',
            title: 'Functions and Graphs Test',
            gradebook_code: 'T2',
            assessment_type: 'test',
            status: 'closed',
            show_results: false,
            position: 1,
            documents: [],
            student_status: 'not_started',
            access_state: null,
            effective_access: 'closed',
          },
          {
            id: '30000000-0000-4000-8000-000000000025',
            classroom_id: '30000000-0000-4000-8000-000000000021',
            title: 'Individually Closed Test',
            gradebook_code: 'T1',
            assessment_type: 'test',
            status: 'active',
            show_results: false,
            position: 0,
            documents: [],
            student_status: 'not_started',
            access_state: 'closed',
            effective_access: 'closed',
          },
          {
            id: '30000000-0000-4000-8000-000000000026',
            title: 'Submitted Closed Test',
            gradebook_code: 'T3',
            status: 'closed',
            student_status: 'responded',
            effective_access: 'closed',
          },
          {
            id: '30000000-0000-4000-8000-000000000027',
            title: 'Submitted Open Test',
            gradebook_code: 'T4',
            status: 'active',
            student_status: 'responded',
            effective_access: 'open',
          },
          {
            id: '30000000-0000-4000-8000-000000000028',
            title: 'Returned Test',
            gradebook_code: 'T5',
            status: 'closed',
            student_status: 'can_view_results',
            effective_access: 'closed',
          },
          {
            id: '30000000-0000-4000-8000-000000000024',
            classroom_id: '30000000-0000-4000-8000-000000000021',
            title: 'Practice Test',
            gradebook_code: 'T6',
            assessment_type: 'test',
            status: 'closed',
            test_date: '2026-10-28',
            show_results: false,
            position: 0,
            documents: [],
            student_status: 'not_started',
            access_state: 'open',
            effective_access: 'open',
          },
        ],
      }),
    })
  })

  let detailRequests = 0
  await page.route('**/api/student/tests/30000000-0000-4000-8000-000000000026', async (route) => {
    detailRequests += 1
    await route.fulfill({
      status: detailRequests === 1 ? 503 : 200,
      contentType: 'application/json',
      body: JSON.stringify(detailRequests === 1 ? { error: 'Fixture read failure' } : {
        test: {
          id: '30000000-0000-4000-8000-000000000026',
          title: 'Submitted Closed Test', status: 'closed',
          student_status: 'responded', effective_access: 'closed',
        },
        questions: [], student_status: 'responded',
      }),
    })
  })

  await page.goto('/e2e-fixtures/student-test-list', { waitUntil: 'domcontentloaded' })

  const closedTest = page.getByRole('button', { name: /T2 Functions and Graphs Test/ })
  await expect(closedTest).toBeVisible()
  await expect(closedTest).toBeDisabled()
  await expect(closedTest).toContainText('Closed')
  const individuallyClosedTest = page.getByRole('button', { name: /Individually Closed Test/ })
  await expect(individuallyClosedTest).toBeDisabled()
  await expect(individuallyClosedTest).toContainText('Closed')
  const upcoming = page.getByRole('region', { name: 'Up next' }).getByRole('button')
  await expect(upcoming).toHaveCount(2)
  await expect(upcoming.first()).toHaveAccessibleName(/Practice Test View details/)
  await expect(upcoming.first()).toBeEnabled()
  await expect(upcoming.last()).toHaveAccessibleName(/Climate change Not open/)
  await expect(upcoming.last()).toBeDisabled()
  await expect(page.getByRole('region', { name: 'Test history' }).getByRole('button')).toHaveCount(5)
  await expect(page.getByText(/Unpublished|Published/, { exact: false })).toHaveCount(0)
  const submittedClosed = page.getByRole('button', { name: /T3 Submitted Closed Test/ })
  await expect(submittedClosed).toBeEnabled()
  await expect(submittedClosed).toContainText('Submitted')
  await expect(submittedClosed).toContainText('Access closed')
  await expect(page.getByRole('button', { name: /Submitted Open Test/ })).toHaveAccessibleName(/Submitted Open Test Submitted/)
  await expect(page.getByRole('button', { name: /Returned Test/ })).toContainText('Returned')
  await verifyProjectContract(page, testInfo)
  await page.screenshot({
    path: testInfo.outputPath(`student-test-list-${viewport}-published-closed.png`),
    animations: 'disabled',
  })

  await submittedClosed.focus()
  await page.keyboard.press('Enter')
  await expect(page.getByRole('region', { name: 'Tests' }).getByRole('alert')).toContainText('Test unavailable')
  await expect(page.getByRole('button', { name: 'Start the Test' })).toHaveCount(0)
  await expect(page.getByRole('button', { name: 'Back to tests' })).toBeFocused()
  await page.screenshot({ path: testInfo.outputPath(`student-test-${viewport}-detail-error.png`), animations: 'disabled' })
  await page.getByRole('button', { name: 'Retry', exact: true }).click()
  await expect(page.getByText('Response Submitted', { exact: true })).toBeVisible()
  await expect(page.getByText('Results will be available after your teacher returns this test.')).toBeVisible()
  await verifyProjectContract(page, testInfo)
  const back = page.getByRole('button', { name: 'Back to tests' })
  const backBounds = await back.boundingBox()
  expect(backBounds?.height).toBeGreaterThanOrEqual(44)
  await page.screenshot({ path: testInfo.outputPath(`student-test-${viewport}-submitted.png`), animations: 'disabled' })
  await back.press('Enter')
  await expect(submittedClosed).toBeFocused()
  await page.screenshot({ path: testInfo.outputPath(`student-test-${viewport}-return-focus.png`), animations: 'disabled' })

})

test('keeps a student answer while viewing and zooming a PNG reference image', async ({ page }, testInfo) => {
  const { viewport } = getExperienceMetadata(testInfo)
  const png = await createKarelGridRaster(page, 'image/png')
  const jpeg = await createKarelGridRaster(page, 'image/jpeg')
  let focusEventRequests = 0
  let pngFileRequests = 0
  await applyProjectTheme(page, testInfo)
  await installExamWindowFixture(page)

  const documents = [
    { id: IMAGE_REFERENCE_PNG_ID, title: 'Karel grid PNG', source: 'upload', storage_bucket: 'test-documents', storage_path: IMAGE_REFERENCE_PNG_PATH },
    { id: '30000000-0000-4000-8000-000000000034', title: 'Karel grid JPEG', source: 'upload', storage_bucket: 'test-documents', storage_path: `classrooms/${IMAGE_REFERENCE_CLASSROOM_ID}/tests/${IMAGE_REFERENCE_TEST_ID}/documents/30000000-0000-4000-8000-000000000034/images/karel-grid.jpeg` },
  ]
  const assessment = {
    id: IMAGE_REFERENCE_TEST_ID, classroom_id: IMAGE_REFERENCE_CLASSROOM_ID, title: 'Karel image references',
    assessment_type: 'test', status: 'active', student_status: 'not_started', effective_access: 'open',
    show_results: false, position: 0, documents,
  }
  const questions = [{
    id: '30000000-0000-4000-8000-000000000035', test_id: IMAGE_REFERENCE_TEST_ID,
    question_type: 'open_response', question_text: 'Write Karel\'s route to the beeper.',
    options: [], correct_option: null, answer_key: null, sample_solution: null, points: 1,
    response_max_chars: 500, response_monospace: true, position: 0,
    created_at: '2026-09-24T12:00:00.000Z', updated_at: '2026-09-24T12:00:00.000Z',
  }]
  const focusSummary = { away_count: 0, away_total_seconds: 0, route_exit_attempts: 0, window_unmaximize_attempts: 0, last_away_started_at: null, last_away_ended_at: null }

  await page.route('**/api/student/notifications**', async (route) => {
    await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ hasTodayEntry: true, unviewedAssignmentsCount: 0, activeTestsCount: 1, unreadAnnouncementsCount: 0 }) })
  })
  await page.route('**/api/student/tests?**', async (route) => {
    await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ tests: [assessment] }) })
  })
  await page.route(`**/api/student/tests/${IMAGE_REFERENCE_TEST_ID}`, async (route) => {
    await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ test: assessment, questions, student_status: 'not_started', student_responses: {}, focus_summary: focusSummary }) })
  })
  await page.route(`**/api/student/tests/${IMAGE_REFERENCE_TEST_ID}/start`, async (route) => {
    await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ questions }) })
  })
  await page.route(`**/api/student/tests/${IMAGE_REFERENCE_TEST_ID}/attempt`, async (route) => {
    await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ responses: {} }) })
  })
  await page.route(`**/api/student/tests/${IMAGE_REFERENCE_TEST_ID}/session-status`, async (route) => {
    await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ can_continue: true }) })
  })
  await page.route(`**/api/student/tests/${IMAGE_REFERENCE_TEST_ID}/focus-events`, async (route) => {
    focusEventRequests += 1
    await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ focus_summary: focusSummary }) })
  })
  await page.route(`**/api/student/tests/${IMAGE_REFERENCE_TEST_ID}/documents/${IMAGE_REFERENCE_PNG_ID}/file`, async (route) => {
    pngFileRequests += 1
    await route.fulfill({ status: 200, contentType: 'image/png', body: png })
  })
  await page.route(`**/api/student/tests/${IMAGE_REFERENCE_TEST_ID}/documents/30000000-0000-4000-8000-000000000034/file`, async (route) => {
    await route.fulfill({ status: 200, contentType: 'image/jpeg', body: jpeg })
  })

  await page.goto('/e2e-fixtures/student-test-list', { waitUntil: 'domcontentloaded' })
  await page.getByRole('button', { name: 'Karel image references' }).click()
  await page.getByRole('button', { name: 'Start the Test', exact: true }).click()
  await page.getByRole('button', { name: 'Start test', exact: true }).click()
  await expect.poll(() => pngFileRequests).toBe(1)
  await expect.poll(() => page.locator('img[alt="Karel grid PNG"]').evaluate((image: HTMLImageElement) => image.complete)).toBe(true)

  const answer = page.getByLabel('Response for question 1', { exact: true })
  const imageZoomStatus = page.getByRole('group', { name: 'Image controls' }).locator('[aria-live="polite"]')
  await answer.fill('move()\nmove()\npick_beeper()')
  const documentsPane = page.getByTestId('student-test-documents-pane')
  const questionsPane = page.getByTestId('student-test-detail-pane')
  const separator = page.getByRole('separator', { name: 'Resize documents and questions panes' })
  if (viewport === 'desktop') {
    await separator.focus()
    await separator.press('ArrowRight')
    await separator.press('ArrowRight')
    await expect(separator).toHaveAttribute('aria-valuenow', '40')
  }
  if (viewport === 'mobile') {
    await expect(documentsPane).toBeHidden()
    await page.getByRole('button', { name: /^References/ }).click()
  }
  const bounds = async () => {
    const panes = [await documentsPane.boundingBox(), await questionsPane.boundingBox()]
    // The mobile reference area sits above the questions.
    return viewport === 'desktop' ? panes : panes.map((pane) => pane?.width)
  }
  await page.waitForTimeout(350)
  const before = await bounds()
  const listDocumentWidth = (await documentsPane.boundingBox())!.width
  await page.screenshot({ path: testInfo.outputPath(`student-test-list-${viewport}.png`), animations: 'disabled' })
  await page.getByRole('button', { name: 'Karel grid PNG', exact: true }).click()
  expect(pngFileRequests).toBe(1)
  const image = page.getByRole('img', { name: 'Karel grid PNG' })
  await expect(image).toBeVisible()
  await page.waitForTimeout(350)
  if (viewport === 'desktop') {
    await expect(separator).toHaveAttribute('aria-valuenow', '50')
    expect((await documentsPane.boundingBox())!.width).toBeGreaterThan(listDocumentWidth)
  } else {
    expect(await bounds()).toEqual(before)
  }
  await expect(page.getByRole('region', { name: 'Karel grid PNG image' })).toHaveCount(1)
  await expect(imageZoomStatus).toHaveText('Fit')
  await page.getByRole('button', { name: 'Zoom in' }).click()
  await expect(imageZoomStatus).toHaveText('125%')
  await verifyStableImageGeometry(image)
  await page.getByRole('button', { name: 'Fit image' }).click()
  await expect(imageZoomStatus).toHaveText('Fit')
  await expect(answer).toHaveValue('move()\nmove()\npick_beeper()')
  expect(focusEventRequests).toBe(0)
  await verifyProjectContract(page, testInfo)
  await waitForKarelRasterPaint(image)
  await page.screenshot({ path: testInfo.outputPath(`student-test-image-${viewport}.png`), animations: 'disabled' })
  if (viewport === 'desktop') {
    const divider = await separator.boundingBox()
    expect(divider).not.toBeNull()
    const dragX = divider!.x + divider!.width / 2
    const dragY = divider!.y + divider!.height / 2
    await page.mouse.move(dragX, dragY)
    await page.mouse.down()
    await page.mouse.move(dragX - 100, dragY, { steps: 5 })
    await page.mouse.up()
    expect(Number(await separator.getAttribute('aria-valuenow'))).toBeLessThan(50)
    expect(focusEventRequests).toBe(0)
    // Browser chrome can briefly take focus at pointer release; the drag marks
    // this as a document interaction, so it must not become a delayed exit.
    await page.evaluate(() => window.dispatchEvent(new Event('blur')))
    await page.waitForTimeout(700)
    expect(focusEventRequests).toBe(0)
  }
  await page.getByRole('button', { name: 'Back to documents list' }).click()
  await page.waitForTimeout(350)
  expect(await bounds()).toEqual(before)
  await expect(answer).toHaveValue('move()\nmove()\npick_beeper()')
  await page.screenshot({ path: testInfo.outputPath(`student-test-back-${viewport}.png`), animations: 'disabled' })

})

test('uploads PNG and JPEG references, projects them into teacher preview, and retries a failed image', async ({ page }, testInfo) => {
  const { viewport } = getExperienceMetadata(testInfo)
  const png = await createKarelGridRaster(page, 'image/png')
  const jpeg = await createKarelGridRaster(page, 'image/jpeg')
  let pngFileRequests = 0
  await applyProjectTheme(page, testInfo)

  let nextDocumentNumber = 34
  let remainingJpegFailures = 1
  const reservationPaths = new Map<string, string>()
  let documents = [{ id: IMAGE_REFERENCE_PNG_ID, title: 'Karel grid PNG', source: 'upload', storage_bucket: 'test-documents', storage_path: IMAGE_REFERENCE_PNG_PATH }]
  const previewPayload = () => ({
    test: { id: IMAGE_REFERENCE_TEST_ID, classroom_id: IMAGE_REFERENCE_CLASSROOM_ID, title: 'Karel image references', status: 'draft', show_results: false, documents },
    questions: [{
      id: '30000000-0000-4000-8000-000000000035', test_id: IMAGE_REFERENCE_TEST_ID,
      question_type: 'open_response', question_text: 'Use the Karel world to answer this question.',
      options: [], correct_option: null, answer_key: null, sample_solution: null, points: 1,
      response_max_chars: 500, response_monospace: true, position: 0,
      created_at: '2026-09-24T12:00:00.000Z', updated_at: '2026-09-24T12:00:00.000Z',
    }],
  })

  await page.route(`**/api/teacher/tests/${IMAGE_REFERENCE_TEST_ID}`, async (route) => {
    if (route.request().method() === 'GET') {
      await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(previewPayload()) })
      return
    }
    if (route.request().method() === 'PATCH') {
      const payload = route.request().postDataJSON() as { documents: typeof documents }
      documents = payload.documents
      await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(previewPayload()) })
      return
    }
    await route.fallback()
  })
  await page.route(`**/api/teacher/tests/${IMAGE_REFERENCE_TEST_ID}/documents/upload`, async (route) => {
    const request = route.request()
    if (request.method() === 'POST') {
      const payload = request.postDataJSON() as { document_id: string; content_type: string }
      const extension = payload.content_type === 'image/png' ? 'png' : 'jpeg'
      const path = `classrooms/${IMAGE_REFERENCE_CLASSROOM_ID}/tests/${IMAGE_REFERENCE_TEST_ID}/documents/${payload.document_id}/images/image-${nextDocumentNumber}.${extension}`
      nextDocumentNumber += 1
      reservationPaths.set(payload.document_id, path)
      await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ bucket: 'test-documents', storage_path: path, upload_url: `/mock-storage/${payload.document_id}`, managed_object_id: payload.document_id }) })
      return
    }
    if (request.method() === 'PATCH') {
      const payload = request.postDataJSON() as { document_id: string; managed_object_id: string }
      await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ document_id: payload.document_id, storage_bucket: 'test-documents', storage_path: reservationPaths.get(payload.document_id), managed_object_id: payload.managed_object_id }) })
      return
    }
    await route.fallback()
  })
  await page.route('**/mock-storage/**', async (route) => { await route.fulfill({ status: 200 }) })
  await page.route(`**/api/teacher/tests/${IMAGE_REFERENCE_TEST_ID}/documents/*/file*`, async (route) => {
    if (route.request().url().includes(`/${IMAGE_REFERENCE_PNG_ID}/file`)) {
      pngFileRequests += 1
      await route.fulfill({ status: 200, contentType: 'image/png', body: png })
      return
    }
    if (remainingJpegFailures > 0) {
      remainingJpegFailures -= 1
      await route.fulfill({ status: 503, contentType: 'application/json', body: JSON.stringify({ error: 'temporary image delivery failure' }) })
      return
    }
    await route.fulfill({ status: 200, contentType: 'image/jpeg', body: jpeg })
  })

  await page.goto('/e2e-fixtures/test-reference-images', { waitUntil: 'domcontentloaded' })
  await expect(page.getByTestId('test-reference-images-ready')).toBeVisible()
  const authoring = page.getByRole('region', { name: 'Test document authoring' })
  await page.getByRole('button', { name: 'Add Document' }).click()
  const addDialog = page.getByRole('dialog', { name: 'Add Document' })
  await expect(addDialog.getByRole('tab', { name: 'Upload' })).toBeVisible()
  await addDialog.getByRole('tab', { name: 'Upload' }).click()
  await addDialog.locator('input[type="file"]').setInputFiles({ name: 'karel-grid.png', mimeType: 'image/png', buffer: png })
  await expect(addDialog.getByText('Selected: karel-grid.png')).toBeVisible()
  await addDialog.getByRole('button', { name: 'Upload document' }).click()
  await expect(authoring.getByText('karel-grid.png', { exact: true })).toBeVisible()

  await page.getByRole('button', { name: 'Add Document' }).click()
  await page.getByRole('dialog', { name: 'Add Document' }).getByRole('tab', { name: 'Upload' }).click()
  await page.locator('input[type="file"]').setInputFiles({ name: 'karel-grid.jpeg', mimeType: 'image/jpeg', buffer: jpeg })
  await page.getByRole('button', { name: 'Upload document' }).click()
  await expect(authoring.getByText('karel-grid.jpeg', { exact: true })).toBeVisible()

  await page.goto('/e2e-fixtures/test-reference-images', { waitUntil: 'domcontentloaded' })
  await expect(page.getByTestId('test-reference-images-ready')).toBeVisible()
  await page.getByRole('button', { name: 'Open teacher preview' }).click()
  await expect(page.getByRole('button', { name: 'Maximize Window' })).toBeVisible()
  await page.evaluate(() => {
    Object.defineProperty(document, 'fullscreenElement', { configurable: true, get: () => document.documentElement })
  })
  await page.getByRole('button', { name: 'Maximize Window' }).click()
  await expect.poll(() => pngFileRequests).toBe(1)
  await expect.poll(() => page.locator('img[alt="Karel grid PNG"]').evaluate((image: HTMLImageElement) => image.complete)).toBe(true)
  if (viewport === 'mobile') await page.getByRole('button', { name: /^References/ }).click()
  await page.getByRole('button', { name: 'karel-grid.jpeg', exact: true }).click()
  if (viewport === 'desktop') {
    await expect(page.getByRole('separator', { name: 'Resize documents and questions panes' })).toHaveAttribute('aria-valuenow', '50')
  }
  await expect(page.getByText('Image unavailable', { exact: true })).toBeVisible()
  await page.getByRole('button', { name: 'Try again' }).click()
  const image = page.getByRole('img', { name: 'karel-grid.jpeg' })
  await expect(image).toBeVisible()
  const imageZoomStatus = page.getByRole('group', { name: 'Image controls' }).locator('[aria-live="polite"]')
  await page.getByRole('button', { name: 'Zoom in' }).click()
  await expect(imageZoomStatus).toHaveText('125%')
  await verifyStableImageGeometry(image)
  await page.getByRole('button', { name: 'Fit image' }).click()
  await expect(imageZoomStatus).toHaveText('Fit')
  await verifyProjectContract(page, testInfo)
  await waitForKarelRasterPaint(image)
  await page.screenshot({ path: testInfo.outputPath(`teacher-test-image-${viewport}.png`), animations: 'disabled' })
})

test.describe('teacher experience matrix', () => {
  test.use({ storageState: TEACHER_STORAGE })

  test.beforeEach(async ({ page }, testInfo) => {
    await applyProjectTheme(page, testInfo)
  })

  test('opens the classroom attendance summary', async ({ page }, testInfo) => {
    await enterSeededClassroom(page, 'teacher')

    await expect(page.getByRole('table')).toBeVisible()
    const studentRow = page.getByRole('row', { name: /Student1 Test/ })
    // The seeded semester can start after the runner's current date (for
    // example, when CI runs on a weekend). Advance to the next class day so
    // this contract remains independent of the calendar date.
    for (let attempt = 0; attempt < 10 && !(await studentRow.isVisible().catch(() => false)); attempt += 1) {
      await page.getByRole('button', { name: 'Next day' }).click()
    }
    await expect(studentRow).toBeVisible()
    await verifyActiveClassroomTab(page, testInfo, 'Daily')
    await verifyProjectContract(page, testInfo)
  })

  test('opens the shared teacher utility shell', async ({ page }, testInfo) => {
    await page.goto('/teacher/blueprints', { waitUntil: 'domcontentloaded' })

    const navigation = page.getByRole('navigation', { name: 'Teacher tools' })
    await expect(navigation.getByRole('link', { name: 'Blueprints' })).toHaveAttribute('aria-current', 'page')
    await verifyProjectContract(page, testInfo)
  })

  test('opens a classroom created from a blueprint directly', async ({ page }, testInfo) => {
    const classroomId = await getSeededTeacherClassroomId(page)
    await mockBlueprintRollover(page, classroomId)
    await page.goto('/classrooms')
    await page.waitForLoadState('networkidle')
    await page.getByRole('button', { name: 'Classroom actions' }).click()
    await page.getByRole('menuitem', { name: 'New Classroom' }).click()
    await page.getByRole('textbox', { name: 'Classroom Name' }).fill('Computer Science 11 - Period 2')
    await page.getByRole('button', { name: 'Choose classroom creation path' }).click()
    await page.getByRole('menuitem', { name: 'From Course Blueprint' }).click()
    await page.getByRole('combobox', { name: 'Course Blueprint' }).selectOption(BLUEPRINT_ID)
    await page.getByRole('button', { name: 'Next' }).click()
    await page.getByLabel('First day of class').fill('2026-09-08')
    await expect(page.getByLabel('Last day of class')).toHaveValue('2027-01-31')
    await page.getByRole('button', { name: 'Create' }).click()

    await expect(page).toHaveURL(
      `/classrooms/${classroomId}?tab=assignments&reviewClassDays=1`,
    )
    await expect(page.getByText('Draft', { exact: true }).first()).toBeVisible()
    await expect(page.getByRole('heading', { name: 'Classroom Created' })).toHaveCount(0)
    await expect(page.getByText(/1 blueprint lesson plan was not scheduled/i)).toBeVisible()
    await expect(page.getByText('Final project workshop')).toBeVisible()

    await page.evaluate(() => document.fonts.ready)
    await page.waitForTimeout(100)
    await page.screenshot({
      path: testInfo.outputPath('blueprint-classroom-destination.png'),
      fullPage: true,
      animations: 'disabled',
    })
    await verifyProjectContract(page, testInfo)
  })

  test('recovers an expired session and returns to the interrupted route', async ({ page }, testInfo) => {
    test.skip(!testInfo.project.name.startsWith('chromium-desktop'), 'Desktop recovery themes are sufficient')

    await page.route('**/api/auth/me', async (route) => {
      await route.fulfill({
        status: 401,
        contentType: 'application/json',
        body: JSON.stringify({ error: 'Not authenticated' }),
      })
    })
    await page.goto('/teacher/blueprints', { waitUntil: 'domcontentloaded' })

    await expect(page).toHaveURL((url) => (
      url.pathname === '/login' &&
      url.searchParams.get('next') === '/teacher/blueprints?section=overview' &&
      url.searchParams.get('reason') === 'session-expired'
    ))
    await expect(page.getByRole('status')).toContainText('Your session expired')
    await expect(page.getByLabel('School Email')).toBeFocused()

    await page.unroute('**/api/auth/me')
    await detachSharedAuthFixture(page)
    await page.getByLabel('School Email').fill('teacher@example.com')
    await page.getByLabel('Password').fill('test1234')
    await page.getByRole('button', { name: 'Login' }).click()

    await expect(page).toHaveURL(/\/teacher\/blueprints\?section=overview$/)
    await expect(page.getByRole('navigation', { name: 'Teacher tools' })).toBeVisible()
    await verifyProjectContract(page, testInfo)
  })

  test('blocks a stale page after the session changes to another teacher', async ({ page }, testInfo) => {
    test.skip(testInfo.project.name !== 'chromium-desktop', 'One account-change pass is sufficient')

    await page.route('**/api/auth/me', async (route) => {
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          user: { id: 'different-teacher', email: 'other@example.com', role: 'teacher' },
        }),
      })
    })
    await page.goto('/teacher/blueprints', { waitUntil: 'domcontentloaded' })

    await expect(page).toHaveURL((url) => (
      url.pathname === '/login' &&
      url.searchParams.get('next') === '/teacher/blueprints?section=overview' &&
      url.searchParams.get('reason') === 'session-changed'
    ))
    await expect(page.getByRole('status')).toContainText('signed-in account changed')
    await expect(page.getByLabel('School Email')).toBeFocused()
  })

  test('rejects canonicalized external login return paths', async ({ page }, testInfo) => {
    test.skip(testInfo.project.name !== 'chromium-desktop', 'One redirect-safety pass is sufficient')

    await detachSharedAuthFixture(page)
    for (const unsafePath of ['/a/..//evil.example', '/%2e%2e//evil.example']) {
      await page.goto(`/login?next=${encodeURIComponent(unsafePath)}`)
      await page.getByLabel('School Email').fill('teacher@example.com')
      await page.getByLabel('Password').fill('test1234')
      await page.getByRole('button', { name: 'Login' }).click()
      await expect(page).toHaveURL('/classrooms')
    }

    await verifyProjectContract(page, testInfo)
  })

  test('shows retryable Course Guide API failures without an iframe', async ({ page }, testInfo) => {
    test.skip(testInfo.project.name !== 'chromium-desktop', 'One real-browser failure pass is sufficient')

    const classroomId = await enterSeededClassroom(page, 'teacher')
    let responseStatus = 404

    await page.route(`**/api/classrooms/${classroomId}/course-guide`, async (route) => {
      await route.fulfill({
        status: responseStatus,
        contentType: 'application/json',
        body: JSON.stringify({ error: `Course Guide failure ${responseStatus}` }),
      })
    })

    await page.goto(`/classrooms/${classroomId}?tab=resources`, { waitUntil: 'domcontentloaded' })
    await expect(page.getByText('Course guide unavailable')).toBeVisible({ timeout: 20_000 })
    await expect(page.locator('iframe')).toHaveCount(0)

    responseStatus = 500
    await page.getByRole('button', { name: 'Retry' }).click()
    await expect(page.getByText('Course guide unavailable')).toBeVisible({ timeout: 20_000 })
    await expect(page.locator('iframe')).toHaveCount(0)
  })

  test('authors the Course Guide inside its own pane', async ({ page }, testInfo) => {
    const classroomId = await enterSeededClassroom(page, 'teacher')
    await page.goto(`/classrooms/${classroomId}?tab=resources`, { waitUntil: 'domcontentloaded' })

    const moreActions = page.getByRole('button', { name: 'More actions' })
    await expect(moreActions).toBeVisible()
    await expect(page.getByRole('heading', { name: 'Course guide', exact: true })).toBeVisible()
    await captureCourseGuideState(page, testInfo, 'teacher-read')

    await moreActions.click()
    await expect(page.getByRole('menuitem', { name: 'Edit', exact: true })).toBeVisible()
    await expect(page.getByRole('menuitem', { name: 'Edit with Markdown' })).toBeVisible()
    await expect(page.getByRole('menuitem', { name: 'Guide options' })).toBeVisible()
    await captureCourseGuideState(page, testInfo, 'teacher-actions')

    await page.getByRole('menuitem', { name: 'Edit with Markdown' }).click()
    const markdownEditor = page.getByRole('textbox', { name: 'Course guide Markdown' })
    await expect(markdownEditor).toBeVisible()
    await expect(page.getByRole('heading', { name: 'Resources', exact: true })).toHaveCount(0)
    await captureCourseGuideState(page, testInfo, 'teacher-markdown-editor')
    await page.getByRole('button', { name: 'Cancel' }).click()

    await moreActions.click()
    await page.getByRole('menuitem', { name: 'Edit', exact: true }).click()
    const overviewEditor = page.getByRole('textbox', { name: 'Course guide' })
    await expect(overviewEditor).toBeVisible()
    await captureCourseGuideState(page, testInfo, 'teacher-visual-editor')

    await moreActions.click()
    await page.getByRole('menuitem', { name: 'Guide options' }).click()
    await expect(page.getByRole('dialog', { name: 'Guide options' })).toBeVisible()
    await expect(page.getByRole('button', { name: 'Close', exact: true })).toBeFocused()
    await captureCourseGuideState(page, testInfo, 'teacher-options')
    const publicSharingButton = page.getByRole('button', { name: 'Share guide publicly' })
    if (await publicSharingButton.getAttribute('aria-pressed') !== 'true') {
      await publicSharingButton.click()
    }
    await expect(page.getByLabel('Public page address')).toBeVisible()
    await captureCourseGuideState(page, testInfo, 'teacher-options-public')
    await page.keyboard.press('Escape')
    await expect(moreActions).toBeFocused()

    if (testInfo.project.name === 'chromium-desktop') {
      let releaseSave: (() => void) | undefined
      const saveMayFinish = new Promise<void>((resolve) => {
        releaseSave = resolve
      })
      await page.route(`**/api/teacher/classrooms/${classroomId}`, async (route) => {
        if (route.request().method() !== 'PATCH') return route.continue()
        await saveMayFinish
        await route.fulfill({
          status: 500,
          contentType: 'application/json',
          body: JSON.stringify({ error: 'Course Guide save unavailable' }),
        })
      })
      await overviewEditor.fill(`${await overviewEditor.textContent()} Temporary visual check`)
      await page.getByRole('button', { name: 'Save', exact: true }).click()
      await expect(page.getByRole('button', { name: 'Saving...' })).toBeDisabled()
      await captureCourseGuideState(page, testInfo, 'teacher-saving')
      releaseSave?.()
      await expect(page.getByText('Course Guide save unavailable', { exact: true })).toBeVisible()
      await captureCourseGuideState(page, testInfo, 'teacher-save-error')
    }

    await verifyProjectContract(page, testInfo)
  })

  test('publishes and unpublishes the planned course through the Blueprint editor', async ({ page }, testInfo) => {
    test.skip(testInfo.project.name !== 'chromium-desktop', 'One publication lifecycle pass is sufficient')

    await page.goto('/teacher/blueprints', { waitUntil: 'domcontentloaded' })
    await page.locator('aside').getByRole('button', { name: /Publication Lifecycle Fixture/ }).click()
    await page.getByRole('tab', { name: 'Settings' }).click()
    await page.getByRole('tab', { name: 'Publish' }).click()

    const publishCheckbox = page.getByRole('checkbox', {
      name: 'Publish this planned course site',
    })
    const saveButton = page.getByRole('button', { name: 'Save Planned Site' })
    await expect(publishCheckbox).toBeChecked()

    try {
      await publishCheckbox.uncheck()
      await saveButton.click()
      await expect(saveButton).toBeEnabled()
      await expect.poll(async () => (
        await page.request.get(`/planned/${PLANNED_COURSE_FIXTURE.publicationSlug}`)
      ).status()).toBe(404)

      await publishCheckbox.check()
      await saveButton.click()
      await expect(saveButton).toBeEnabled()
      await expect.poll(async () => (
        await page.request.get(`/planned/${PLANNED_COURSE_FIXTURE.publicationSlug}`)
      ).status()).toBe(200)
    } finally {
      const restore = await page.request.patch(
        `/api/teacher/course-blueprints/${PLANNED_COURSE_FIXTURE.publicationBlueprintId}`,
        {
          data: {
            planned_site_slug: PLANNED_COURSE_FIXTURE.publicationSlug,
            planned_site_published: true,
            planned_site_config: {
              overview: true,
              outline: true,
              resources: true,
              assignments: true,
              tests: true,
              lesson_plans: true,
            },
          },
        },
      )
      expect(restore.ok()).toBe(true)
    }
  })
})

test.describe('student experience matrix', () => {
  test.use({ storageState: STUDENT_STORAGE })

  test.beforeEach(async ({ page }, testInfo) => {
    await applyProjectTheme(page, testInfo)
  })

  test('opens the classroom daily workspace', async ({ page }, testInfo) => {
    const classroomId = await enterSeededClassroom(page, 'student')
    const today = getTodayInToronto()
    const schedule = await page.request.get(`/api/classrooms/${classroomId}/class-days`)
    expect(schedule.ok()).toBe(true)
    const { class_days } = await schedule.json() as { class_days: Array<{ date: string; is_class_day: boolean }> }
    const classDates = class_days.filter(day => day.is_class_day).map(day => day.date).sort()
    const fixtureDate = classDates.findLast(date => date <= today) ?? classDates[0]
    if (!fixtureDate) throw new Error('Student browser fixture is missing a class day')
    if (fixtureDate !== today) {
      // Test the editable workspace on a scheduled day even when CI runs on a weekend or holiday.
      await page.clock.setFixedTime(new Date(`${fixtureDate}T16:00:00.000Z`))
      await page.reload({ waitUntil: 'domcontentloaded' })
    }

    await expect(page.getByRole('textbox', { name: 'Daily Log', exact: true })).toBeVisible()
    const pastLogs = page.getByRole('region', { name: 'Past logs', exact: true })
    if (getExperienceMetadata(testInfo).viewport === 'mobile') {
      await expect(page.getByRole('button', { name: 'Show past logs', exact: true })).toHaveAttribute('aria-expanded', 'false')
    } else {
      await expect(pastLogs.getByRole('heading', { name: 'Past logs', exact: true })).toBeVisible()
    }
    await verifyActiveClassroomTab(page, testInfo, 'Daily')
    await verifyProjectContract(page, testInfo)
    await page.screenshot({ path: testInfo.outputPath('student-today.png'), animations: 'disabled' })
  })

  test('reads the Course Guide as a clean in-Pika document', async ({ page }, testInfo) => {
    const classroomId = await enterSeededClassroom(page, 'student')
    await page.goto(`/classrooms/${classroomId}?tab=resources`, { waitUntil: 'domcontentloaded' })

    await expect(page.getByRole('heading', { name: 'Assignments' })).toBeVisible()
    await expect(page.getByText('Add curriculum context and classroom expectations.')).toHaveCount(0)
    await expect(page.getByRole('button', { name: 'More actions' })).toHaveCount(0)
    await expect(page.getByRole('heading', { name: 'Resources', exact: true })).toHaveCount(0)
    await expect(page.locator('iframe')).toHaveCount(0)
    await captureCourseGuideState(page, testInfo, 'student-read')
    await verifyProjectContract(page, testInfo)
  })

  test('opens the shared student utility shell', async ({ page }, testInfo) => {
    await page.goto('/student/history', { waitUntil: 'domcontentloaded' })

    const navigation = page.getByRole('navigation', { name: 'Student tools' })
    await expect(navigation.getByRole('link', { name: 'Attendance' })).toHaveAttribute('aria-current', 'page')
    await verifyProjectContract(page, testInfo)
  })

  test('keeps mobile attendance prompts classroom-scoped and confirms an idempotent scan', async ({ page }, testInfo) => {
    const authResponse = await page.request.get('/api/auth/me')
    expect(authResponse.ok()).toBe(true)
    const authPayload = await authResponse.json() as { user: { id: string } }
    const classroomsResponse = await page.request.get('/api/student/classrooms')
    expect(classroomsResponse.ok()).toBe(true)
    const classroomsPayload = await classroomsResponse.json() as {
      classrooms?: Array<{ id: string; title: string }>
    }
    const classroom = classroomsPayload.classrooms?.find((item) => item.title === 'Test Classroom')
    if (!classroom) throw new Error('Student browser fixture is missing Test Classroom')

    const otherClassroomId = '20000000-0000-4000-8000-000000000099'
    const occurrenceBinding = 'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa'
    let attendanceState: 'isolated' | 'open' | 'closed' | 'confirmed' = 'isolated'
    await page.route('**/api/student/attendance/status', async (route) => {
      const common = { opensAt: null, closesAt: null, classDate: '2026-08-23' }
      const classrooms = attendanceState === 'isolated'
        ? [
            { classroomId: classroom.id, state: 'unavailable', ...common },
            { classroomId: otherClassroomId, state: 'open', ...common },
          ]
        : attendanceState === 'open'
          ? [{
              classroomId: classroom.id,
              state: 'open',
              classDate: '2026-08-23',
              occurrenceBinding,
              opensAt: '2026-08-23T13:00:00.000Z',
              closesAt: '2099-08-23T14:00:00.000Z',
            }]
          : attendanceState === 'confirmed'
            ? [{
                classroomId: classroom.id,
                state: 'confirmed',
                ...common,
                attendanceStatus: 'present',
                confirmedAt: '2026-08-23T13:01:00.000Z',
              }]
            : [{ classroomId: classroom.id, state: 'closed', ...common }]
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        headers: { 'X-Pika-Student-Id': authPayload.user.id },
        body: JSON.stringify({
          studentId: authPayload.user.id,
          classrooms,
          nextRefreshAt: null,
          serverNow: '2026-08-23T13:30:00.000Z',
        }),
      })
    })

    await page.goto(`/classrooms/${classroom.id}?tab=today`, { waitUntil: 'domcontentloaded' })
    await expect(page.getByTestId('student-attendance-status')).toHaveCount(0)

    attendanceState = 'open'
    await page.goto('/classrooms', { waitUntil: 'domcontentloaded' })
    await expect(page.getByRole('status', { name: 'Attendance check-in is open' })).toBeVisible()
    await page.screenshot({
      path: testInfo.outputPath('student-attendance-index-open.png'),
      fullPage: true,
      animations: 'disabled',
    })
    await page.goto(`/classrooms/${classroom.id}?tab=today`, { waitUntil: 'domcontentloaded' })
    await expect(page.getByText('Scan QR for Attendance').filter({ visible: true })).toBeVisible()
    await expect(page.getByText('Attendance check-in is open')).toHaveCount(0)
    await verifyProjectContract(page, testInfo)
    await page.screenshot({
      path: testInfo.outputPath('student-attendance-open.png'),
      fullPage: true,
      animations: 'disabled',
    })

    attendanceState = 'closed'
    await page.reload({ waitUntil: 'domcontentloaded' })
    await expect(page.getByTestId('student-attendance-status')).toHaveCount(0)

    attendanceState = 'open'
    await page.route('**/api/student/attendance/check-in', async (route) => {
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          state: 'already_checked_in',
          title: 'You are already checked in',
          description: 'No additional attendance record was created.',
          attendanceStatus: 'present',
          recordedAt: '2026-08-23T13:01:00.000Z',
          classDate: '2026-08-23', serverNow: '2026-08-23T13:30:00.000Z',
          validUntil: '2026-08-24T04:00:00.000Z',
          classroomId: classroom.id,
          studentId: authPayload.user.id,
          occurrenceBinding,
        }),
      })
    })
    await page.goto(`/attendance/check-in/${'A'.repeat(100)}`, { waitUntil: 'domcontentloaded' })
    await expect(page.getByRole('heading', { name: 'You are already checked in' })).toBeVisible()

    await page.getByRole('link', { name: 'Back to classroom' }).click()
    await expect(page.getByText('Checked in at 9:01 AM').filter({ visible: true })).toBeVisible()
    await expect(page.getByText('Checked in — Present')).toHaveCount(0)
    await expect(page.getByText(/Confirmed at 9:01/)).toHaveCount(0)
    await verifyProjectContract(page, testInfo)
    await page.screenshot({
      path: testInfo.outputPath('student-attendance-confirmed.png'),
      fullPage: true,
      animations: 'disabled',
    })

    attendanceState = 'closed'
    await expect(page.getByTestId('student-attendance-status')).toHaveCount(0, {
      timeout: 10_000,
    })
  })
})

test.describe('public planned course experience matrix', () => {
  test.beforeEach(async ({ page }, testInfo) => {
    await applyProjectTheme(page, testInfo)
  })

  test('shows only publishable course-plan content', async ({ page }, testInfo) => {
    const response = await page.goto(`/planned/${PLANNED_COURSE_FIXTURE.publicSlug}`, {
      waitUntil: 'domcontentloaded',
    })
    expect(response?.status()).toBe(200)

    await expect(page.getByRole('heading', { level: 1, name: 'Computer Science 11' })).toBeVisible()
    for (const heading of ['Overview', 'Outline', 'Resources', 'Assignments', 'Tests', 'Lesson Sequence']) {
      await expect(page.getByRole('heading', { level: 2, name: heading })).toBeVisible()
    }
    await expect(page.getByRole('heading', { level: 3, name: 'Algorithm Design Brief' })).toBeVisible()
    await expect(page.getByRole('heading', { level: 3, name: 'Programming Foundations Test' })).toBeVisible()
    await expect(page.getByText(/questions?/i)).toHaveCount(0)
    await expect(page.getByRole('heading', { level: 3, name: 'Tracing and Debugging' })).toBeVisible()

    const pageSource = `${await response!.text()}\n${await page.content()}`
    for (const privateValue of [
      PLANNED_COURSE_FIXTURE.blueprintId,
      PLANNED_COURSE_FIXTURE.assignmentId,
      PLANNED_COURSE_FIXTURE.assessmentId,
      PLANNED_COURSE_FIXTURE.lessonTemplateId,
      PLANNED_COURSE_FIXTURE.privateQuestion,
      PLANNED_COURSE_FIXTURE.privateAnswer,
      PLANNED_COURSE_FIXTURE.privateDocumentTitle,
      PLANNED_COURSE_FIXTURE.privateDocumentUrl,
      PLANNED_COURSE_FIXTURE.questionId,
      PLANNED_COURSE_FIXTURE.documentId,
      PLANNED_COURSE_FIXTURE.assignmentArtifactId,
      PLANNED_COURSE_FIXTURE.assessmentArtifactId,
      PLANNED_COURSE_FIXTURE.lessonTemplateArtifactId,
    ]) {
      expect(pageSource).not.toContain(privateValue)
    }

    const resourceLink = page.getByRole('link', { name: 'Python documentation' })
    await expect(resourceLink).toHaveAttribute('href', 'https://docs.python.org/3/')
    await expect(resourceLink).toHaveAttribute('target', '_blank')
    await expect(resourceLink).toHaveAttribute('rel', /noopener/)

    await page.keyboard.press('Tab')
    await expect(page.getByRole('link', { name: 'Overview', exact: true })).toBeFocused()
    await page.keyboard.press('Tab')
    await expect(page.getByRole('link', { name: 'Outline', exact: true })).toBeFocused()

    await verifyProjectContract(page, testInfo)
    await page.evaluate(() => document.fonts.ready)
    await page.screenshot({
      path: testInfo.outputPath('planned-course-public.png'),
      fullPage: true,
      animations: 'disabled',
    })
  })

  test('uses the same private not-found boundary for unpublished sites', async ({ page }, testInfo) => {
    const response = await page.goto(`/planned/${PLANNED_COURSE_FIXTURE.privateSlug}`, {
      waitUntil: 'domcontentloaded',
    })
    expect(response?.status()).toBe(404)
    await expect(page.getByRole('heading', { level: 1, name: 'Course site not found' })).toBeVisible()
    await expect(page.getByText('Private Course Plan')).toHaveCount(0)
    await expect(page.getByText(/unavailable or has not been published/i)).toBeVisible()

    await page.keyboard.press('Tab')
    await expect(page.getByRole('link', { name: 'Return to Pika' })).toBeFocused()
    await verifyProjectContract(page, testInfo)

    if (testInfo.project.name === 'chromium-desktop') {
      const missingResponse = await page.goto('/planned/e2e-course-that-does-not-exist', {
        waitUntil: 'domcontentloaded',
      })
      expect(missingResponse?.status()).toBe(404)
      await expect(page.getByRole('heading', { level: 1, name: 'Course site not found' })).toBeVisible()
    }

    await page.screenshot({
      path: testInfo.outputPath('planned-course-not-found.png'),
      fullPage: true,
      animations: 'disabled',
    })
  })
})

test.describe('public Course Guide experience matrix', () => {
  test.use({ storageState: { cookies: [], origins: [] } })

  test.beforeEach(async ({ page }, testInfo) => {
    await applyProjectTheme(page, testInfo)
  })

  test('shows the published classroom guide without an authenticated shell or retired fields', async ({ page }, testInfo) => {
    const response = await page.goto(`/actual/${PUBLIC_ACTUAL_COURSE_SLUG}`, {
      waitUntil: 'domcontentloaded',
    })
    expect(response?.status()).toBe(200)

    await expect(page.getByRole('heading', { level: 1, name: 'Test Classroom' })).toBeVisible()
    await expect(page.getByRole('heading', { name: 'Course guide', exact: true })).toBeVisible()
    await expect(page.getByText(/practical problem-solving/)).toBeVisible()
    await expect(page.getByRole('button', { name: 'More actions' })).toHaveCount(0)
    await expect(page.getByRole('button', { name: 'Guide options' })).toHaveCount(0)
    await expect(page.getByRole('heading', { name: 'Course outline' })).toHaveCount(0)
    await expect(page.locator('iframe')).toHaveCount(0)

    const apiResponse = await page.request.get(`/api/public/course-guides/${PUBLIC_ACTUAL_COURSE_SLUG}`)
    expect(apiResponse.status()).toBe(200)
    const payload = await apiResponse.json() as { guide: Record<string, unknown> }
    const serializedGuide = JSON.stringify(payload.guide)
    expect(serializedGuide).not.toContain('TEST01')
    for (const retiredField of ['termLabel', 'startDate', 'endDate', 'outlineMarkdown', '"date"']) {
      expect(serializedGuide).not.toContain(retiredField)
    }

    await verifyProjectContract(page, testInfo)
    await captureCourseGuideState(page, testInfo, 'public-read')
  })

  test('keeps missing or unpublished guides behind the same anonymous not-found boundary', async ({ page }, testInfo) => {
    const response = await page.goto('/actual/e2e-course-guide-not-published', {
      waitUntil: 'domcontentloaded',
    })
    expect(response?.status()).toBe(404)
    await expect(page.getByText('Test Classroom')).toHaveCount(0)
    await expect(page.getByRole('button', { name: 'Edit guide' })).toHaveCount(0)
    await verifyProjectContract(page, testInfo)
    await captureCourseGuideState(page, testInfo, 'public-not-found')
  })
})


test('student long test scroll reaches final questions and submit', async ({ page }, testInfo) => {
  await applyProjectTheme(page, testInfo)
  // Simulate a maximized window for this local, fully mocked exam fixture.
  await page.addInitScript(() => {
    Object.defineProperty(window.screen, 'availWidth', { configurable: true, get: () => window.innerWidth })
    Object.defineProperty(window.screen, 'availHeight', { configurable: true, get: () => window.innerHeight })
    Object.defineProperty(Element.prototype, 'requestFullscreen', { configurable: true, value: () => Promise.resolve() })
  })
  const testId = '30000000-0000-4000-8000-000000000023'
  const assessment = {
    id: testId, classroom_id: '30000000-0000-4000-8000-000000000021',
    title: 'Long Karel test', status: 'active', student_status: 'not_started',
    show_results: false, effective_access: 'open',
    documents: [{ id: 'reference', title: 'Karel reference', source: 'text', content: 'move()\nturn_left()' }],
  }
  const questions = Array.from({ length: 5 }, (_, index) => ({
    id: `scroll-question-${index + 1}`, test_id: testId, position: index,
    question_text: index < 2
      ? `Coding question ${index + 1}\n\n${'Karel must complete the task for every valid world. Explain and implement your reusable helper. '.repeat(15)}`
      : `Multiple choice question ${index + 1}`,
    question_type: index < 2 ? 'open_response' : 'multiple_choice',
    options: index < 2 ? [] : [`First answer for Q${index + 1}`, 'Second answer', 'Third answer'],
    points: 1, response_max_chars: 5000, response_monospace: index < 2,
  }))
  const focusSummary = {
    away_count: 0, away_total_seconds: 0, route_exit_attempts: 0,
    window_unmaximize_attempts: 0, last_away_started_at: null, last_away_ended_at: null,
  }
  await page.route('**/api/**', async (route) => {
    const path = new URL(route.request().url()).pathname
    let body: unknown
    if (path === '/api/student/tests') body = { tests: [assessment] }
    else if (path === `/api/student/tests/${testId}`) {
      body = { test: assessment, questions, student_responses: {}, focus_summary: focusSummary }
    } else if (path.endsWith('/start')) body = { started: true }
    else if (path.endsWith('/session-status')) body = { can_continue: true, student_status: 'not_started' }
    else if (path.endsWith('/focus-events')) body = { success: true, focus_summary: focusSummary }
    else if (path.includes('/draft')) body = { draft: null }
    else if (path.includes('notifications')) {
      body = { hasTodayEntry: true, unviewedAssignmentsCount: 0, activeTestsCount: 1, unreadAnnouncementsCount: 0 }
    } else {
      await route.abort()
      return
    }
    await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(body) })
  })
  await page.goto('/e2e-fixtures/student-test-list')
  await page.getByRole('button', { name: /Long Karel test/ }).click()
  await page.getByRole('button', { name: 'Start the Test', exact: true }).click()
  await page.getByRole('button', { name: 'Start test', exact: true }).click()

  const pane = page.getByTestId('student-test-detail-pane')
  const firstAnswer = page.getByLabel('Response for question 1', { exact: true })
  const answer = 'def solve():\n    move()'
  await expect(pane.locator('[data-question-id]').first()).toBeInViewport()
  await firstAnswer.fill(answer)
  const { viewport } = getExperienceMetadata(testInfo)
  if (viewport === 'desktop') {
    await expect.poll(() => pane.evaluate((element) => element.scrollHeight > element.clientHeight)).toBe(true)
  }
  const bounds = await pane.boundingBox()
  expect(bounds).not.toBeNull()
  // Wheel scrolling must reach the bottom without locator auto-scrolling hiding a layout bug.
  await page.mouse.move(bounds!.x + bounds!.width - 30, Math.min(bounds!.y + 100, 600))
  await page.mouse.wheel(0, 10_000)
  const missing = page.getByRole('button', { name: 'Go to question 2' })
  await expect(missing).toBeInViewport()
  await expect(page.getByText('Multiple choice question 5', { exact: true })).toBeInViewport()
  await page.getByRole('radio', { name: 'First answer for Q5', exact: true }).check()
  await verifyProjectContract(page, testInfo)
  await page.screenshot({ path: testInfo.outputPath('student-test-scroll-bottom.png'), animations: 'disabled' })

  await page.mouse.wheel(0, -10_000)
  if (viewport === 'desktop') await expect(firstAnswer).toBeInViewport()
  await expect(firstAnswer).toHaveValue(answer)
  if (viewport === 'mobile') await page.getByRole('button', { name: /^References/ }).click()
  await page.getByRole('button', { name: 'Karel reference', exact: true }).click()
  await expect(firstAnswer).toHaveValue(answer)
  if (viewport === 'desktop') {
    const divider = page.getByRole('separator', { name: 'Resize documents and questions panes' })
    await expect(divider).toHaveAttribute('aria-valuenow', '30')
    await divider.focus()
    await divider.press('ArrowRight')
    await expect(divider).toHaveAttribute('aria-valuenow', '35')
  }
  await page.screenshot({ path: testInfo.outputPath('student-test-scroll-reference.png'), animations: 'disabled' })
  const collapse = page.getByRole('button', { name: 'Collapse references' })
  if (viewport === 'mobile') await collapse.click()
  else await expect(collapse).toHaveCount(0)
  await missing.click()
  await expect(page.getByLabel('Response for question 2', { exact: true })).toBeFocused()
  await page.getByRole('button', { name: 'Flag question 2 for review' }).click()
  await page.getByRole('button', { name: '2 of 5 answered' }).click()
  await page.getByRole('tab', { name: 'Flagged 1' }).click()
  await page.getByRole('button', { name: 'Question 2, Unanswered, flagged' }).click()
  await expect(page.getByLabel('Response for question 2', { exact: true })).toBeFocused()
  await expect(firstAnswer).toHaveValue(answer)
  if (viewport === 'desktop') await expect(page.getByTestId('student-test-documents-pane')).toBeVisible()
})

for (const surface of ['manual', 'integrated', 'live'] as const) {
  test(`keeps rapid attendance marking responsive on ${surface}`, async ({ page }, testInfo) => {
    await applyProjectTheme(page, testInfo)
    await page.clock.setFixedTime(new Date('2026-08-29T15:00:00.000Z'))
    const ids = ['40000000-0000-4000-8000-000000000001', '40000000-0000-4000-8000-000000000002']
    let releaseFirst!: () => void
    const firstGate = new Promise<void>(resolve => { releaseFirst = resolve })
    const writes: Array<{ id: string; status: string }> = []
    const saved = new Map(ids.map(id => [id, 'present']))
    let failNext = false
    const json = async (route: import('@playwright/test').Route, body: unknown, status = 200) => {
      await route.fulfill({ status, contentType: 'application/json', body: JSON.stringify(body) })
    }
    await page.route(`**/api/classrooms/${ATTENDANCE_FIXTURE_CLASSROOM_ID}/class-days`, route => json(route, {
      class_days: [{ id: 'day-1', classroom_id: ATTENDANCE_FIXTURE_CLASSROOM_ID,
        date: '2026-08-29', prompt_text: null, is_class_day: true }],
    }))
    await page.route('**/api/teacher/logs?**', route => json(route, {
      logs: ids.map((id, index) => ({ student_id: id, student_email: `s${index}@example.com`,
        student_first_name: `Student 0${index + 1}`, student_last_name: `Alpha0${index + 1}`,
        entry: null, history_preview: [] })),
    }))
    await page.route('**/api/teacher/log-summary?**', route => json(route, { summary_status: 'no_logs', summary: null }))
    await page.route('**/api/teacher/attendance/session?**', route => json(route, {
      classroomId: ATTENDANCE_FIXTURE_CLASSROOM_ID, classDate: '2026-08-29', integration: 'ready',
      session: { state: 'open', opensAt: '2026-08-29T12:45:00Z', closesAt: '2026-08-29T14:00:00Z',
        sessionStartsAt: '2026-08-29T13:00:00Z', sessionEndsAt: '2026-08-29T14:00:00Z',
        presentThroughAt: '2026-08-29T13:10:00Z', absentAt: '2026-08-29T14:00:00Z',
        revision: 1, pendingCommand: false, commandFailed: false },
      sync: { state: 'current', confirmedAt: '2026-08-29T15:00:00Z' },
      students: ids.map((id, index) => ({ studentId: id, firstName: `Student 0${index + 1}`,
        lastName: `Alpha0${index + 1}`, status: saved.get(id), source: 'staff', checkedInAt: null,
        revision: writes.length + 1, hasQrCheckIn: false, hasManualOverride: true,
        pendingCommand: false, commandFailed: false })),
    }))
    const handleWrite = async (route: import('@playwright/test').Route) => {
      const body = route.request().postDataJSON()
      const id = surface === 'manual' ? body.student_ids[0] : body.marks[0].student_id
      const status = surface === 'manual' ? body.status : body.marks[0].status
      writes.push({ id, status })
      if (writes.length === 1) await firstGate
      if (failNext) { failNext = false; await json(route, { error: 'Save failed' }, 503); return }
      saved.set(id, status)
      await json(route, surface === 'manual' ? { ok: true } : { outcome: 'applied', appliedCount: 1, unchangedCount: 0 })
    }
    await page.route('**/api/teacher/attendance/marks', handleWrite)
    await page.route('**/api/teacher/manual-attendance**', async route => {
      if (route.request().method() === 'POST') { await handleWrite(route); return }
      await json(route, { classroomId: ATTENDANCE_FIXTURE_CLASSROOM_ID, classDate: '2026-08-29',
        settings: { sourceMode: 'manual', sessionStartsLocal: '09:00', sessionEndsLocal: '10:00', revision: 1 },
        overrides: [...saved].map(([studentId, status]) => ({ studentId, status })) })
    })
    await page.goto(surface === 'live' ? '/e2e-fixtures/teacher-live-attendance'
      : `/e2e-fixtures/teacher-daily-attendance${surface === 'manual' ? '?attendance=manual' : ''}`)
    const mark = (index: number, status: string) => surface === 'live'
      ? page.getByRole('group', { name: `Attendance status for Student 0${index + 1} Alpha0${index + 1}` })
        .getByRole('button', { name: status, exact: true })
      : page.getByRole('button', { name: `Mark Student 0${index + 1} Alpha0${index + 1} ${status.toLowerCase()}` })
    await mark(0, 'Absent').click()
    await expect.poll(() => writes.length).toBe(1)
    await mark(0, 'Late').focus()
    await mark(0, 'Late').press('Space')
    await mark(1, 'Absent').click()
    await expect(mark(0, 'Late')).toHaveAttribute('aria-pressed', 'true')
    await expect(mark(1, 'Absent')).toHaveAttribute('aria-pressed', 'true')
    await expect(mark(0, 'Present')).toBeEnabled()
    await expect.poll(() => writes.some(write => write.id === ids[1])).toBe(true)
    expect(writes.filter(write => write.id === ids[0])).toEqual([{ id: ids[0], status: 'absent' }])
    if (surface === 'manual') {
      await expect(page.getByRole('button', { name: /Edit attendance time/ })).toBeDisabled()
      await page.getByRole('button', { name: 'More actions' }).click()
      await expect(page.getByRole('menuitemcheckbox', { name: /Attendance from log/ })).toBeDisabled()
      await expect(page.getByRole('menuitem', { name: 'Edit time', exact: true })).toBeDisabled()
      await page.screenshot({ path: testInfo.outputPath('attendance-manual-pending-settings.png'), animations: 'disabled' })
      await page.keyboard.press('Escape')
    }
    await verifyProjectContract(page, testInfo)
    await page.screenshot({ path: testInfo.outputPath(`attendance-${surface}-rapid-pending.png`), animations: 'disabled' })
    // Accepted corrections must survive leaving and re-entering the date before commit.
    await page.getByRole('button', { name: 'Previous day', exact: true }).click()
    await page.getByRole('button', { name: 'Next day', exact: true }).click()
    await expect(mark(0, 'Late')).toHaveAttribute('aria-pressed', 'true')
    await page.screenshot({ path: testInfo.outputPath(`attendance-${surface}-returned-pending.png`), animations: 'disabled' })
    releaseFirst()
    await expect.poll(() => saved.get(ids[0])).toBe('late')
    expect(writes.filter(write => write.id === ids[0]).map(write => write.status)).toEqual(['absent', 'late'])
    if (surface === 'manual') await expect(page.getByRole('button', { name: /Edit attendance time/ })).toBeEnabled()
    // One failed row must not undo the correction already saved on another row.
    failNext = true
    await mark(1, 'Present').click()
    await expect(mark(1, 'Absent')).toHaveAttribute('aria-pressed', 'true')
    await expect(mark(0, 'Late')).toHaveAttribute('aria-pressed', 'true')
    await page.screenshot({ path: testInfo.outputPath(`attendance-${surface}-failed-save.png`), animations: 'disabled' })
  })
}

test('retains teacher Classwork student editor and table through background refresh and Retry', async ({ page }, testInfo) => {
  await applyProjectTheme(page, testInfo)
  const classroomId = TEST_GRADING_FIXTURE_CLASSROOM_ID
  const assignmentId = '30000000-0000-4000-8000-000000000014'
  const assignment = {
    id: assignmentId, classroom_id: classroomId, title: 'Classwork continuity',
    description: '', instructions_markdown: 'Explain your approach.', rich_instructions: null,
    due_at: null, position: 0, is_draft: false, released_at: '2026-01-01T12:00:00Z',
    created_by: '30000000-0000-4000-8000-000000000012',
    created_at: '2026-01-01T12:00:00Z', updated_at: '2026-01-01T12:00:00Z',
    stats: {
      total_students: 35, submitted: 9, late: 0,
      progress: { submitted: 32, review: 5, resubmitted: 1, ready: 3, returned: 23 },
    },
  }
  const nextAssignmentId = '30000000-0000-4000-8000-000000000015'
  const nextAssignment = {
    ...assignment, id: nextAssignmentId, title: 'Next classwork item',
    stats: {
      total_students: 35, submitted: 0, late: 0,
      progress: { submitted: 35, review: 0, resubmitted: 0, ready: 0, returned: 35 },
    },
  }
  const students = Array.from({ length: 35 }, (_, index) => ({
    student_id: `continuity-student-${index}`, student_email: `student${index}@example.invalid`,
    student_first_name: `Student ${String(index).padStart(2, '0')}`, student_last_name: 'Example',
    status: 'submitted_on_time', student_updated_at: '2026-01-02T12:00:00Z', artifacts: [],
    doc: { id: `continuity-doc-${index}`, assignment_id: assignmentId, student_id: `continuity-student-${index}`,
      content: { type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Student response.' }] }] },
      is_submitted: true, submitted_at: '2026-01-02T12:00:00Z', updated_at: '2026-01-02T12:00:00Z',
      score_completion: null, score_thinking: null, score_workflow: null,
      graded_at: null, returned_at: null, feedback_returned_at: null, teacher_feedback_draft: '' },
  }))
  let listReads = 0
  let summaryReads = 0
  let summaryFailures = 0
  let detailReads = 0
  let studentReads = 0
  let releaseRefresh: ((success: boolean) => void) | undefined
  let releaseDetailRefresh: ((success: boolean) => void) | undefined
  await page.route('**/api/**', async (route) => {
    const url = new URL(route.request().url())
    let body: unknown = {}
    if (url.pathname === '/api/teacher/assignments') {
      if (url.searchParams.get('summary') === '1') {
        summaryReads += 1
        // Exercise the real fallback: a failed summary must still try the full read.
        if (listReads === 1 && summaryFailures === 0) {
          summaryFailures += 1
          await route.fulfill({ status: 503, contentType: 'application/json', body: JSON.stringify({ error: 'Summary unavailable' }) })
          return
        }
        const { stats: _firstStats, ...firstSummary } = assignment
        const { stats: _secondStats, ...secondSummary } = nextAssignment
        await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ assignments: [firstSummary, secondSummary], summary_only: true }) })
        return
      }
      listReads += 1
      if (listReads > 1) {
        const success = await new Promise<boolean>((resolve) => { releaseRefresh = resolve })
        if (!success) {
          await route.fulfill({ status: 503, contentType: 'application/json', body: JSON.stringify({ error: 'Refresh unavailable' }) })
          return
        }
      }
      body = { assignments: [{ ...assignment, updated_at: `2026-01-0${Math.min(listReads, 9)}T12:00:00Z` }, nextAssignment] }
    } else if (url.pathname === `/api/teacher/assignments/${assignmentId}` || url.pathname === `/api/teacher/assignments/${nextAssignmentId}`) {
      detailReads += 1
      if (detailReads > 1 && url.pathname.endsWith(assignmentId)) {
        const success = await new Promise<boolean>((resolve) => { releaseDetailRefresh = resolve })
        if (!success) {
          await route.fulfill({ status: 503, contentType: 'application/json', body: JSON.stringify({ error: 'Assignment refresh unavailable' }) })
          return
        }
      }
      body = { assignment: url.pathname.endsWith(nextAssignmentId) ? nextAssignment : assignment, students: detailReads > 1
        ? students.map((student, index) => index === 20 ? { ...student, status: 'returned', doc: { ...student.doc, returned_at: '2026-01-03T12:00:00Z' } } : student)
        : students, active_ai_grading_run: null }
    } else if (url.pathname.startsWith(`/api/teacher/assignments/${assignmentId}/students/`) || url.pathname.startsWith(`/api/teacher/assignments/${nextAssignmentId}/students/`)) {
      const student = students.find((item) => url.pathname.endsWith(item.student_id))
      if (!student) return route.fallback()
      studentReads += 1
      const selectedAssignment = url.pathname.includes(nextAssignmentId) ? nextAssignment : assignment
      body = { assignment: selectedAssignment, student: { id: student.student_id, email: student.student_email, name: `${student.student_first_name} Example` }, doc: { ...student.doc, assignment_id: selectedAssignment.id }, feedback_entries: [] }
    } else if (url.pathname === `/api/teacher/assignments/${assignmentId}/grade`) {
      const patch = route.request().postDataJSON()
      body = { doc: { ...students[0].doc, ...patch, teacher_feedback_draft: patch.feedback } }
    } else if (url.pathname.endsWith('/history')) body = { history: [] }
    else if (url.pathname.endsWith('/class-days')) body = { class_days: [] }
    else if (url.pathname.endsWith('/materials')) body = { materials: [] }
    else if (url.pathname === '/api/teacher/surveys') body = { surveys: [] }
    await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(body) })
  })
  await page.goto('/e2e-fixtures/teacher-assignment-grading', { waitUntil: 'domcontentloaded' })
  const scroller = page.getByTestId('assignment-student-scroll-pane')
  await expect(scroller.getByRole('checkbox', { name: /^Select Student/ })).toHaveCount(35)
  const editor = page.getByPlaceholder('Leave a comment...')
  // Student work loads separately after the table selects its first student.
  await expect(editor).toBeVisible()
  await editor.fill('Keep this teacher comment draft during refresh.')
  await scroller.evaluate((element) => { element.scrollTop = 160 })
  const scrollTop = await scroller.evaluate((element) => element.scrollTop)
  expect(scrollTop).toBeGreaterThan(0)
  await editor.focus()
  const originalEditor = await editor.elementHandle()
  const originalScroller = await scroller.elementHandle()
  const originalDetailReads = detailReads
  const originalStudentReads = studentReads
  let expectedDetailReads = originalDetailReads
  const assertRetained = async () => {
    expect(await originalEditor!.evaluate((element) => element.isConnected)).toBe(true)
    expect(await originalScroller!.evaluate((element) => element.isConnected)).toBe(true)
    await expect(editor).toHaveValue('Keep this teacher comment draft during refresh.')
    await expect(editor).toBeFocused()
    expect(await scroller.evaluate((element) => element.scrollTop)).toBe(scrollTop)
    expect(detailReads).toBe(expectedDetailReads)
    expect(studentReads).toBe(originalStudentReads)
  }
  const capture = async (state: string) => {
    const { viewport, theme } = getExperienceMetadata(testInfo)
    await page.screenshot({ path: testInfo.outputPath(`teacher-classwork-${viewport}-${theme}-${state}.png`), animations: 'disabled' })
  }
  await capture('loaded')
  await page.evaluate(() => window.dispatchEvent(new Event('pika-fixture-reactivate-classwork')))
  await expect.poll(() => listReads).toBe(2)
  expect(summaryReads).toBe(2)
  expect(summaryFailures).toBe(1)
  await expect.poll(() => detailReads).toBe(originalDetailReads + 1)
  expectedDetailReads = originalDetailReads + 1
  await assertRetained()
  await capture('pending')
  releaseRefresh!(false)
  await expect(page.getByRole('region', { name: 'Classwork', exact: true }).getByRole('alert')).toContainText('Classwork could not be refreshed')
  await assertRetained()
  await capture('error')
  releaseDetailRefresh!(false)
  await expect(page.getByRole('region', { name: 'Classwork', exact: true }).getByRole('alert').filter({ hasText: 'Assignment could not be refreshed' })).toBeVisible()
  await assertRetained()
  await capture('detail-error')
  await page.getByRole('button', { name: 'Retry assignment', exact: true }).evaluate((button: HTMLButtonElement) => button.click())
  await expect.poll(() => detailReads).toBe(originalDetailReads + 2)
  expectedDetailReads = originalDetailReads + 2
  await assertRetained()
  await capture('detail-retry-pending')
  releaseDetailRefresh!(true)
  await expect(scroller.getByRole('img', { name: 'Returned', exact: true })).toHaveCount(1)
  await assertRetained()
  await capture('fresh-rows')
  await page.getByRole('button', { name: 'Retry' }).evaluate((button: HTMLButtonElement) => button.click())
  await expect.poll(() => listReads).toBe(3)
  await assertRetained()
  releaseRefresh!(false)
  await expect(page.getByRole('region', { name: 'Classwork', exact: true }).getByRole('alert')).toContainText('Classwork could not be refreshed')
  await assertRetained()
  await page.getByRole('button', { name: 'Retry', exact: true }).focus()
  await page.keyboard.press('Enter')
  await expect(page.getByRole('region', { name: 'Classwork', exact: true })).toBeFocused()
  await capture('retry-region-focus')
  await editor.focus()
  await expect.poll(() => listReads).toBe(4)
  releaseRefresh!(true)
  await expect(page.getByRole('region', { name: 'Classwork', exact: true }).getByRole('alert')).toHaveCount(0)
  await assertRetained()
  await capture('recovered')
  // Controlled navigation must not wait for a warm list or an obsolete detail read.
  await page.evaluate(() => window.dispatchEvent(new Event('pika-fixture-reactivate-classwork')))
  await expect.poll(() => listReads).toBe(5)
  await expect.poll(() => detailReads).toBe(originalDetailReads + 3)
  await page.evaluate(() => window.dispatchEvent(new CustomEvent('pika-fixture-select-classwork', { detail: { assignmentId: null } })))
  await expect(page.getByRole('button', { name: 'A1 Classwork continuity', exact: true })).toBeVisible()
  expect(await originalEditor!.evaluate((element) => element.isConnected)).toBe(false)
  await capture('navigation-summary-pending')
  releaseDetailRefresh!(true)
  releaseRefresh!(false)
  await expect(page.getByRole('region', { name: 'Classwork', exact: true }).getByRole('alert')).toContainText('Classwork could not be refreshed')
  await expect(page.getByRole('button', { name: 'A1 Classwork continuity', exact: true })).toBeVisible()
  // Keep the last verified inbox through a failed refresh, including resubmissions.
  const mixed = page.getByRole('button', { name: 'A1 Classwork continuity', exact: true })
  await expect(mixed).toHaveAccessibleDescription(/6 of 35 to review/)
  await expect(page.getByRole('button', { name: /Review 6 of 35 for A1/ })).toHaveText('6/35')
  await expect(page.getByRole('button', { name: /Return .* for A1/ })).toHaveCount(0)
  await expect(page.getByRole('button', { name: 'A2 Next classwork item', exact: true })).toBeVisible()
  await expect(page.getByRole('button', { name: /(?:Review|Return) .* for A2/ })).toHaveCount(0)
  expect(await mixed.evaluate(row => row.scrollWidth <= row.clientWidth)).toBe(true)
  await capture('navigation-summary-error')
  await page.getByRole('button', { name: 'Retry', exact: true }).evaluate((button: HTMLButtonElement) => button.click())
  await expect.poll(() => listReads).toBe(6)
  await page.evaluate((id) => window.dispatchEvent(new CustomEvent('pika-fixture-select-classwork', { detail: { assignmentId: id } })), nextAssignmentId)
  await expect(page.getByRole('button', { name: 'Edit A2 Next classwork item', exact: true })).toBeVisible()
  await expect(editor).toBeVisible()
  await expect(editor).toHaveValue('')
  await expect(scroller.getByRole('checkbox', { name: /^Select Student/ })).toHaveCount(35)
  expect(await originalEditor!.evaluate((element) => element.isConnected)).toBe(false)
  const newDetailReads = detailReads
  await capture('navigation-assignment-pending')
  releaseRefresh!(true)
  await expect(page.getByRole('region', { name: 'Classwork', exact: true }).getByRole('alert')).toHaveCount(0)
  await expect(page.getByRole('button', { name: 'Edit A2 Next classwork item', exact: true })).toBeVisible()
  expect(detailReads).toBe(newDetailReads)
  await capture('navigation-assignment-recovered')
  await verifyProjectContract(page, testInfo)
})


test.describe('Announcement mutation feedback', () => {
  test.use({ storageState: { cookies: [], origins: [] } })
  for (const motion of ['no-preference', 'reduce'] as const) {
    test.describe(motion, () => {
      test.use({ contextOptions: { reducedMotion: motion } })
      test('retains drafts and requires explicit mutation recovery', async ({ page }, testInfo) => {
        await applyProjectTheme(page, testInfo)
        await verifyAnnouncementMutationFeedback(page, testInfo)
      })
    })
  }
})


test.describe('Course Guide refresh continuity', () => {
  test.use({ storageState: { cookies: [], origins: [] } })
  test.beforeEach(async ({ page }, testInfo) => { await applyProjectTheme(page, testInfo) })
  for (const motion of ['no-preference', 'reduce'] as const) {
    test(`retains current guide work with ${motion} motion`, async ({ page }, testInfo) => {
      await verifyCourseGuideContinuity(page, testInfo, motion)
    })
  }
})


test.describe('Teacher settings clipboard feedback', () => {
  test.use({ storageState: { cookies: [], origins: [] } })
  for (const motion of ['no-preference', 'reduce'] as const) {
    test(`clipboard feedback ${motion} preserves the committed settings owner`, async ({ page }, testInfo) => {
      await verifySettingsCopyFeedback(page, testInfo, motion)
    })
  }
})


test.describe('Student attendance return navigation', () => {
  test.use({ storageState: { cookies: [], origins: [] } })
  for (const motion of ['no-preference', 'reduce'] as const) {
    test(`retains canonical return targets with ${motion} motion`, async ({ page }, testInfo) => {
      await verifyAttendanceReturnLink(page, testInfo, motion)
    })
  }
})


test.describe('Assignment Return revision continuity', () => {
  test.use({ storageState: { cookies: [], origins: [] } })
  test('Return refreshes the selected teacher document before saving and sending the next comment', async ({ page }, info) => {
    await verifyAssignmentReturnRefresh(page, info)
  })
})

test('shows teacher Tests before statistics finish', async ({ page }, testInfo) => {
  await applyProjectTheme(page, testInfo)
  let release!: () => void
  const waitForStats = new Promise<void>(resolve => { release = resolve })
  let summaryCalls = 0
  let fullCalls = 0
  const row = { id: TEST_GRADING_FIXTURE_TEST_ID, classroom_id: TEST_GRADING_FIXTURE_CLASSROOM_ID,
    title: 'Synthetic Unit Test', status: 'active', position: 0, documents: [] }
  await page.route('**/api/teacher/tests/summary?**', async route => {
    summaryCalls += 1
    await route.fulfill({ json: { tests: [row] } })
  })
  await page.route('**/api/teacher/tests?**', async route => {
    fullCalls += 1
    await waitForStats
    await route.fulfill({ json: { tests: [{ ...row, stats: { total_students: 30, responded: 12,
      submitted: 10, open_access: 20, closed_access: 10, questions_count: 3 } }] } })
  })
  const startedAt = Date.now()
  await page.goto('/e2e-fixtures/teacher-test-grading?view=list', { waitUntil: 'domcontentloaded' })
  const pending = page.getByRole('button', { name: 'T1 Synthetic Unit Test', exact: true })
  await expect(pending).toBeVisible()
  await expect(pending).toBeDisabled()
  await expect(page.getByLabel('Submitted count loading')).toBeVisible()
  await page.screenshot({ path: testInfo.outputPath('progressive-tests-pending.png'), animations: 'disabled' })
  const titleMs = Date.now() - startedAt
  await page.waitForTimeout(500) // Controlled synthetic statistics delay, not a production measurement.
  release()
  await expect(pending).toBeEnabled()
  console.info(`Synthetic Tests timing: title=${titleMs}ms complete=${Date.now() - startedAt}ms; requests=2`)
  await expect(page.getByLabel('10 of 30 submitted')).toBeVisible()
  expect(summaryCalls).toBe(1)
  expect(fullCalls).toBe(1)
  await page.screenshot({ path: testInfo.outputPath('progressive-tests-loaded.png'), animations: 'disabled' })
})

test('keeps teacher Tests visible when statistics fail', async ({ page }, testInfo) => {
  await applyProjectTheme(page, testInfo)
  const row = { id: TEST_GRADING_FIXTURE_TEST_ID, classroom_id: TEST_GRADING_FIXTURE_CLASSROOM_ID,
    title: 'Synthetic Unit Test', status: 'active', position: 0, documents: [] }
  let summaryCalls = 0
  let fullCalls = 0
  let releaseRetry!: () => void
  const retryPending = new Promise<void>(resolve => { releaseRetry = resolve })
  await page.route('**/api/teacher/tests/summary?**', async route => {
    summaryCalls += 1
    if (summaryCalls > 1) await retryPending
    await route.fulfill({ json: { tests: [row] } })
  })
  await page.route('**/api/teacher/tests?**', async route => {
    fullCalls += 1
    if (fullCalls > 1) await retryPending
    await route.fulfill({ status: 500, json: { error: 'Unavailable' } })
  })
  await page.goto('/e2e-fixtures/teacher-test-grading?view=list', { waitUntil: 'domcontentloaded' })
  await expect(page.getByText('Test statistics could not be loaded.')).toBeVisible()
  await expect(page.getByLabel('Submitted count unavailable')).toBeVisible()
  await expect(page.getByRole('button', { name: 'Retry' })).toBeEnabled()
  await page.screenshot({ path: testInfo.outputPath('progressive-tests-failed.png'), animations: 'disabled' })
  await page.getByRole('button', { name: 'Retry' }).click()
  await expect(page.getByRole('button', { name: 'T1 Synthetic Unit Test', exact: true })).toBeVisible()
  await expect(page.getByLabel('Submitted count loading')).toBeVisible()
  await page.screenshot({ path: testInfo.outputPath('progressive-tests-retry.png'), animations: 'disabled' })
  releaseRetry()
})
