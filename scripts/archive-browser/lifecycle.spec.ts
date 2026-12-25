import { randomUUID } from 'node:crypto'
import { expect, test, type Page } from '@playwright/test'
import { hashPassword } from '../../src/lib/crypto'
import { getServiceRoleClient } from '../../src/lib/supabase'
import { compactClassroomArchive } from '../../src/lib/server/classroom-archive-compaction'
import { assertLocalClassroomArchiveRecoveryDrillTarget } from '../../src/lib/server/classroom-archive-recovery-drill'

async function login(page: Page, email: string, password: string) {
  await page.goto('/login')
  await page.getByLabel('School Email').fill(email)
  await page.getByLabel('Password').fill(password)
  await page.getByRole('button', { name: 'Login', exact: true }).click()
  await expect(page).toHaveURL(/\/classrooms$/)
}

test('lost restore reply leaves one intact, inaccessible classroom until unarchive', async ({
  page, browser, baseURL,
}, testInfo) => {
  test.setTimeout(240_000)
  const { supabaseUrl } = assertLocalClassroomArchiveRecoveryDrillTarget({
    acknowledgement: process.env.CLASSROOM_ARCHIVE_RECOVERY_DRILL_ACK,
    serviceRoleKey: process.env.SUPABASE_SECRET_KEY,
    supabaseUrl: process.env.NEXT_PUBLIC_SUPABASE_URL,
  })
  expect(supabaseUrl).toBe('http://127.0.0.1:58341')
  expect(baseURL).toBe('http://127.0.0.1:38471')
  const db = getServiceRoleClient()
  const teacher = process.env.CLASSROOM_ARCHIVE_EXPORT_TEACHER_IDS!
  const student = randomUUID()
  const classroomId = randomUUID()
  const assignmentId = randomUUID()
  const draftId = randomUUID()
  const title = 'Grade 8 Science'
  const password = randomUUID()
  const password_hash = await hashPassword(password)
  const email = (id: string) => id + '@example.test'
  const now = new Date().toISOString()
  const assignment = {
    id: assignmentId, classroom_id: classroomId, title: 'Rainfall report', is_draft: false, released_at: now, position: 1,
    description: 'Measure rainfall', due_at: now, created_by: teacher,
  }
  const draftAssignment = {
    id: draftId, classroom_id: classroomId, title: 'Lab notes', is_draft: true, position: 0,
    description: 'Measure rainfall', due_at: now, created_by: teacher,
  }
  const submission = {
    id: randomUUID(), assignment_id: assignmentId, student_id: student,
    content: { type: 'doc' as const, content: [
      { type: 'paragraph', content: [{ type: 'text', text: 'Rainfall was 12 mm.' }] },
    ] },
    is_submitted: true, submitted_at: now, graded_at: now, graded_by: teacher,
    score_completion: 8, score_thinking: 9, score_workflow: 7, feedback: 'Include units.',
  }
  await db.from('users').insert([
    { id: teacher, email: email(teacher), role: 'teacher', password_hash },
    { id: student, email: email(student), role: 'student', password_hash },
  ]).throwOnError()
  await db.from('student_profiles').insert({
    user_id: student, student_number: 'R' + student.slice(0, 7), first_name: 'Test', last_name: 'Learner',
  }).throwOnError()
  await db.from('classrooms').insert({
    id: classroomId, teacher_id: teacher, title, class_code: 'R' + classroomId.slice(0, 5),
  }).throwOnError()
  await db.from('classroom_enrollments').insert({
    classroom_id: classroomId, student_id: student,
  }).throwOnError()
  await db.from('assignments').insert([assignment, draftAssignment]).throwOnError()
  await db.from('assignment_docs').insert(submission).throwOnError()
  const snapshot = async () => ({
    assignments: (await db.from('assignments').select('*').eq('classroom_id', classroomId)
      .order('id').throwOnError()).data,
    submission: (await db.from('assignment_docs').select('*').eq('assignment_id', assignmentId)
      .single().throwOnError()).data,
  })
  const before = await snapshot()
  expect(before.assignments).toHaveLength(2)
  expect(before.submission).toMatchObject({ is_submitted: true, score_thinking: 9 })
  const learner = await browser.newPage({ baseURL })
  await login(learner, email(student), password)
  await login(page, email(teacher), password)
  const studentAccess = async (allowed: boolean) => {
    const response = await learner.request.get('/api/student/classrooms/' + classroomId, { maxRedirects: 0 })
    if (allowed) {
      expect(response.status()).toBe(200)
      expect((await response.json()).classroom.id).toBe(classroomId)
    } else {
      expect([403, 404]).toContain(response.status())
    }
  }
  const button = (name: string) => page.getByRole('button', { name, exact: true })
  const confirm = (name: string) => page.getByRole('dialog')
    .getByRole('button', { name, exact: true }).click()
  const archived = async () => {
    await button('Classroom actions').click()
    await page.getByRole('menuitem', { name: 'Show Archived' }).click()
  }
  const changeArchive = async (action: 'Archive' | 'Unarchive') => {
    const result = page.waitForResponse(response =>
      response.url() === baseURL + '/api/teacher/classrooms/' + classroomId
      && response.request().method() === 'PATCH')
    await confirm(action)
    expect((await result).status()).toBe(200)
    await expect(page.getByRole('dialog')).toHaveCount(0)
  }
  await studentAccess(true)
  await button('Classroom actions').click()
  await page.getByRole('menuitemcheckbox', { name: 'Edit classrooms' }).click()
  await button('Archive ' + title).click()
  await changeArchive('Archive')
  await expect(button('Archive ' + title)).toHaveCount(0)
  await studentAccess(false)
  await archived()
  await button('Create recovery copy').click()
  await confirm('Create recovery copy')
  await expect(page.getByText('Recovery copy verified', { exact: true })).toBeVisible()
  const { data: archive } = await db.from('classroom_archives').select('id')
    .eq('classroom_id', classroomId).single().throwOnError()

  // Compaction is an operator action. Enable it only for this synthetic copy.
  process.env.CLASSROOM_ARCHIVE_COMPACTION_ENABLED = 'true'
  process.env.CLASSROOM_ARCHIVE_COMPACTION_TEACHER_IDS = teacher
  process.env.CLASSROOM_ARCHIVE_COMPACTION_ARCHIVE_IDS = archive.id
  const compacted = await compactClassroomArchive({
    supabase: db, operationId: randomUUID(), teacherId: teacher,
    classroomId, archiveId: archive.id, supabaseUrl,
  })
  expect(compacted.ok).toBe(true)
  expect((await db.from('classrooms').select('id').eq('id', classroomId).throwOnError()).data).toEqual([])
  await studentAccess(false)
  await page.reload()
  await archived()

  const path = '/api/teacher/classrooms/' + classroomId + '/archives/' + archive.id + '/restore'
  const writes: string[] = []
  page.on('request', request => {
    if (request.method() === 'POST' && new URL(request.url()).pathname.endsWith('/restore')) {
      writes.push(request.url())
    }
  })
  let committed = false
  await page.route(path, async route => {
    const response = await route.fetch({ maxRedirects: 0 })
    committed = response.ok() && (await response.json()).ok === true
    await route.abort('failed')
  }, { times: 1 })
  await button('Restore').click()
  await confirm('Restore')
  await expect(page.getByRole('dialog')).toHaveCount(0)
  await expect(button('Check status')).toBeEnabled()
  await expect(button('Restore')).toBeDisabled()
  await expect(page.getByText('We couldn’t confirm whether this classroom was restored.')).toBeVisible()
  expect(committed).toBe(true)
  await page.screenshot({ animations: 'disabled', path: testInfo.outputPath('lost-reply.png') })
  await studentAccess(false)
  const fresh = page.waitForResponse(response =>
    response.url() === baseURL + '/api/teacher/classrooms?archived=true'
    && response.request().method() === 'GET' && response.ok())
  await button('Check status').click()
  await fresh
  await expect(page.getByText('Restored to Archived. Students still can’t access this classroom.')).toBeVisible()
  await page.screenshot({ animations: 'disabled', path: testInfo.outputPath('confirmed.png') })
  await expect(button('Check status')).toHaveCount(0)
  expect(await snapshot()).toEqual(before)
  await studentAccess(false)

  const classwork = await page.context().newPage()
  const unexpected: string[] = []
  classwork.on('request', request => {
    const url = new URL(request.url())
    if (url.pathname.includes('/classwork-authoring/') ||
        (url.pathname.startsWith('/api/teacher/') && !['GET', 'HEAD'].includes(request.method()))) {
      unexpected.push(request.method() + ' ' + url.pathname)
    }
  })
  await classwork.goto('/classrooms/' + classroomId + '?tab=assignments')
  const draft = classwork.getByRole('button', { name: /Lab notes$/ })
  await expect(draft).toBeEnabled({ timeout: 60_000 })
  await expect(classwork.getByText(
    'This classroom is archived and read-only. Unarchive it to make changes and give students access again.',
  )).toBeVisible()
  await classwork.screenshot({ animations: 'disabled', path: testInfo.outputPath('teacher-classwork-full.png') })
  await draft.click()
  const preview = classwork.getByRole('dialog')
  await expect(preview).toContainText('Measure rainfall')
  await expect(preview).toContainText('Lab notes')
  await expect(preview.getByRole('textbox')).toHaveCount(0)
  await expect(preview.getByRole('button', { name: /Save|Retry|Post|Schedule|Delete/ })).toHaveCount(0)
  await expect(classwork.getByText(/Save failed|read-only or unavailable/)).toHaveCount(0)
  await classwork.screenshot({ animations: 'disabled', path: testInfo.outputPath('teacher-assignment-full.png') })
  await classwork.keyboard.press('Escape')
  await expect(preview).toHaveCount(0)
  await classwork.close()
  expect(unexpected).toEqual([])
  const authoring = await page.request.get(
    '/api/teacher/classrooms/' + classroomId + '/classwork-authoring/assignment/' + draftId,
    { maxRedirects: 0 },
  )
  expect(authoring.status()).toBe(403)
  expect(await snapshot()).toEqual(before)
  await studentAccess(false)

  await button('Settings for ' + title).click()
  await page.getByRole('menuitem', { name: 'Unarchive' }).click()
  await changeArchive('Unarchive')
  await expect(button('Settings for ' + title)).toHaveCount(0)
  await studentAccess(true)
  expect(writes).toEqual([baseURL + path])
  const operations = await db.from('classroom_archive_operations').select('status,archive_id')
    .eq('classroom_id', classroomId).eq('operation_type', 'restore').throwOnError()
  expect(operations.data).toEqual([{ status: 'completed', archive_id: archive.id }])
  await learner.close()
})
