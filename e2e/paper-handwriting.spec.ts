import { execFileSync } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import { readFile } from 'node:fs/promises'
import { expect, test, type APIRequestContext, type Locator, type Page, type Response, type TestInfo } from '@playwright/test'
import type { PaperTestPrintInput } from '../src/lib/paper-test-pdf'
import { createIsolatedLifecycleFixture } from './helpers/isolated-test-lifecycle'
import { loadSyntheticWriting, shuffledSyntheticScan, type Language } from './paper-handwriting-fixtures'

// Start a seedless, migrated local Pika/Supabase stack with the handwriting
// and outbound AI gates enabled, and supply its local credentials. The explicit
// paid opt-in sends eight approved synthetic crops across the two test cases.
// PIKA_E2E_LIFECYCLE_FIXTURES=true PIKA_E2E_PAPER_HANDWRITING=paid \
// PIKA_E2E_PAPER_PRACTICE_DIR=/path/to/scripts/paper-scan-sim/practice \
// pnpm exec playwright test e2e/paper-handwriting.spec.ts --project=chromium-desktop --no-deps
// Use PIKA_E2E_PAPER_HANDWRITING=scan-only to rehearse print and scan with AI off.
const mode = process.env.PIKA_E2E_PAPER_HANDWRITING
test.skip(process.env.PIKA_E2E_LIFECYCLE_FIXTURES !== 'true' || !['paid', 'scan-only'].includes(mode ?? ''),
  'Requires disposable local lifecycle fixtures and explicit handwriting mode')
test.describe.configure({ retries: 0 })

const desktop = { width: 1440, height: 900 }
const mobile = { width: 390, height: 844 }
const wait = 45_000
const languages: Language[] = ['java', 'python']

async function providerCallCount() {
  const path = process.env.PIKA_E2E_PAPER_PROVIDER_COUNTS
  return path ? (await readFile(path, 'utf8')).split('\n').filter(Boolean).length : null
}
const editedScore = 3
const editedFeedback = 'The obscured condition limits the score.'
const corrections = {
  java: 'return points[0] + [illegible] * points[1] + points[2];',
  python: 'def ticket_price(age):\n    if age >= [illegible]:\n        return 7',
}

type Writing = { responseText: string; score: number | null; feedback: string; reason: string | null; images: string[] }
type PaperMark = { selected_option?: number; response_text?: string; score: number; feedback?: string }
type Results = {
  questions: { id: string; question_text: string }[]
  students: { student_id: string; status: string; points_earned: number; points_possible: number; answers: Record<string, PaperMark> }[]
}
type ImportReceipt = { studentId: string; attemptId: string; alreadyImported: boolean }

function localOrigin(value: string | undefined) {
  if (!value) throw new Error('An explicit local test URL is required')
  const url = new URL(value)
  expect(['localhost', '127.0.0.1', '[::1]']).toContain(url.hostname)
  expect(url.protocol).toBe('http:')
  return url.origin
}

async function login(page: Page, email: string, password: string) {
  await page.goto('/login')
  await page.getByLabel('School Email').fill(email)
  await page.getByLabel(/^Password(?:\s*\*)?$/).fill(password)
  await page.getByRole('button', { name: 'Login', exact: true }).click()
  await expect(page).toHaveURL(/\/classrooms/)
}

async function json<T>(request: APIRequestContext, method: string, path: string, data?: unknown, status = 200): Promise<T> {
  const response = await request.fetch(path, { method, data, timeout: wait })
  expect(response.status(), `${method} ${path}`).toBe(status)
  return response.json()
}

async function writingResult(response: Response) {
  const body = await response.json()
  expect(response.status(), body.error ?? 'Read and grade writing').toBe(200)
  return body as Writing
}

function fromBooklet(response: Response, endpoint: 'writing' | 'import', form: string, booklet: number) {
  return response.request().method() === 'POST' && new URL(response.url()).pathname.endsWith(`/booklets/${form}.${booklet}/${endpoint}`)
}

async function capture(
  page: Page, anchor: Locator, info: TestInfo, name: string,
  devices: Array<'desktop' | 'mobile'> = ['desktop', 'mobile'],
) {
  if (process.env.PIKA_E2E_PAPER_CAPTURES !== 'true') return
  const initialViewport = page.viewportSize()
  for (const colorScheme of ['light', 'dark'] as const) {
    await page.emulateMedia({ colorScheme })
    await page.evaluate(theme => document.documentElement.classList.toggle('dark', theme === 'dark'), colorScheme)
    for (const device of devices) {
      const viewport = device === 'desktop' ? desktop : mobile
      const current = page.viewportSize()
      if (current?.width !== viewport.width || current?.height !== viewport.height) await page.setViewportSize(viewport)
      await expect(anchor).toBeVisible()
      await anchor.scrollIntoViewIfNeeded()
      await page.screenshot({ path: info.outputPath(`${name}-${device}-${colorScheme}.png`), animations: 'disabled' })
    }
  }
  if (initialViewport && devices.length > 1) await page.setViewportSize(initialViewport)
  await page.emulateMedia({ colorScheme: 'light' })
  await page.evaluate(() => document.documentElement.classList.remove('dark'))
}

for (const language of languages) test(`synthetic ${language} paper writing is reviewed, imported and returned`, async ({ browser, baseURL }, info) => {
  test.setTimeout(540_000)
  const appOrigin = localOrigin(baseURL)
  localOrigin(process.env.NEXT_PUBLIC_SUPABASE_URL)
  const practicePath = process.env.PIKA_E2E_PAPER_PRACTICE_DIR
  if (!practicePath) throw new Error('Set PIKA_E2E_PAPER_PRACTICE_DIR to the synthetic practice fixture directory')
  execFileSync('pdftoppm', ['-v'], { stdio: 'ignore' })
  const { prompts, crops } = await loadSyntheticWriting(language, practicePath)
  const fixture = await createIsolatedLifecycleFixture({ paperScan: true })
  const { classroomId, classmate, studentId, password } = fixture
  const teacherContext = await browser.newContext({ baseURL: appOrigin, viewport: desktop })
  const writerContext = await browser.newContext({ baseURL: appOrigin, viewport: desktop })
  const classmateContext = await browser.newContext({ baseURL: appOrigin, viewport: desktop })
  try {
    if (!classmate) throw new Error('The handwriting fixture needs two learners')
    const teacher = await teacherContext.newPage()
    const writer = await writerContext.newPage()
    const other = await classmateContext.newPage()
    for (const page of [teacher, writer, other]) page.setDefaultTimeout(wait)
    await login(teacher, fixture.teacherEmail, password)
    await login(writer, fixture.studentEmail, password)
    await login(other, classmate.email, password)

    const api = teacherContext.request
    const title = `Synthetic ${language} paper writing`
    const { test: created } = await json<{ test: { id: string } }>(api, 'POST', '/api/teacher/tests', { classroom_id: classroomId, title }, 201)
    const path = `/api/teacher/tests/${created.id}`
    const { draft } = await json<{ draft: { version: number; content: Record<string, unknown> } }>(api, 'GET', `${path}/draft`)
    const questions = [
      { question_type: 'multiple_choice', question_text: 'Which value equals two?', options: ['One', 'Two'], correct_option: 1, points: 2 },
      ...prompts.map(prompt => ({
        question_type: 'open_response', question_text: prompt.questionText, options: [],
        points: prompt.maxPoints, response_monospace: true, answer_key: prompt.answerKey, sample_solution: prompt.sampleSolution,
      })),
    ].map(question => ({ id: randomUUID(), correct_option: null, answer_key: null, sample_solution: null, response_max_chars: 2_000, response_monospace: false, ...question }))
    const saved = await json<{ draft: { version: number } }>(api, 'PATCH', `${path}/draft`, {
      version: draft.version, content: { ...draft.content, title, show_results: false, questions },
    })
    await json(api, 'PATCH', path, { status: 'closed', draft_version: saved.draft.version })
    const assigned = await json<Results>(api, 'GET', `${path}/results`)
    expect(assigned.questions.map(question => question.question_text)).toEqual(questions.map(question => question.question_text))
    const [choice, first, second] = assigned.questions
    const classroom = `/classrooms/${classroomId}?tab=tests`
    const grading = `${classroom}&testId=${created.id}&testMode=grading`
    const moreActions = teacher.getByRole('button', { name: 'More actions', exact: true })
    const scanDialog = teacher.getByRole('dialog', { name: 'Scan answer sheets' })
    async function openScan() {
      await moreActions.click()
      await teacher.getByText('Scan answer sheets', { exact: true }).click()
    }

    await teacher.goto(grading)
    await moreActions.click()
    await teacher.getByText('Print test', { exact: true }).click()
    const printDialog = teacher.getByRole('dialog', { name: 'Print test' })
    await printDialog.getByLabel('Number of student booklets').fill('2')
    const issued = teacher.waitForResponse(response => response.url().endsWith(`${path}/paper`) && response.request().method() === 'POST')
    await printDialog.getByRole('button', { name: 'Generate PDFs' }).click()
    const packet = await issued
    expect(packet.ok()).toBe(true)
    const form = packet.headers()['x-pika-paper-form']
    expect(form).toBeTruthy()
    const download = teacher.waitForEvent('download')
    await printDialog.getByRole('link', { name: 'Download answer sheets' }).click()
    const downloadedSheetsPath = info.outputPath('answer-sheets.pdf')
    await (await download).saveAs(downloadedSheetsPath)
    await printDialog.getByRole('button', { name: 'Close' }).click()

    const printInput: PaperTestPrintInput = {
      title, formId: form, bookletIds: ['001', '002'],
      questions: assigned.questions.map((published, index) => ({
        id: published.id, questionType: index === 0 ? 'multiple_choice' : 'open_response',
        text: published.question_text, points: questions[index].points, options: questions[index].options,
      })),
    }
    const scan = await shuffledSyntheticScan({
      printInput, downloadedSheetsPath, rasterInputPath: info.outputPath('filled-packet.pdf'),
      rasterPrefix: info.outputPath('sheet'), crops,
    })
    await openScan()
    async function upload() {
      await scanDialog.getByLabel('Scanned PDF').setInputFiles({ name: `${language}-shuffled.pdf`, mimeType: 'application/pdf', buffer: scan })
      await scanDialog.getByRole('button', { name: 'Process scan' }).click()
      const scanned = scanDialog.getByRole('link', { name: 'View scanned PDF', exact: true })
      await expect(scanned).toBeVisible()
      return scanned.getAttribute('href')
    }
    const batchPath = await upload()
    if (!batchPath) throw new Error('The synthetic scan batch is missing')
    const clean = scanDialog.locator('section').filter({ has: teacher.getByRole('heading', { name: `Fixture Writer · ${form} · Booklet 1` }) })
    const uncertain = scanDialog.locator('section').filter({ has: teacher.getByRole('heading', { name: `Fixture Classmate · ${form} · Booklet 2` }) })
    await expect(scanDialog.getByText('2 booklets ready · 4 scanned pages')).toBeVisible()
    await expect(clean.getByRole('link', { name: 'View page 1', exact: true })).toHaveAttribute('href', `${batchPath}?page=4`)
    await expect(clean.getByRole('link', { name: 'View page 2', exact: true })).toHaveAttribute('href', `${batchPath}?page=2`)
    await expect(uncertain.getByRole('link', { name: 'View page 1', exact: true })).toHaveAttribute('href', `${batchPath}?page=3`)
    await expect(uncertain.getByRole('link', { name: 'View page 2', exact: true })).toHaveAttribute('href', `${batchPath}?page=1`)

    const read = scanDialog.getByRole('button', { name: 'Read and grade writing', exact: true })
    if (mode === 'scan-only') {
      await expect(read).toHaveCount(0)
      await clean.getByRole('button', { name: 'Review answers', exact: true }).click()
      await clean.getByRole('button', { name: 'Show all answers', exact: true }).click()
      await expect(clean.getByLabel('Answer for question 1', { exact: true })).toHaveValue('1')
      return
    }

    const ready = (count: number) => scanDialog.getByRole('button', { name: `Approve and import ready booklets (${count})`, exact: true })
    await expect(ready(0)).toBeDisabled()
    const readings = [1, 2].flatMap(booklet => [first, second].map(question => teacher.waitForResponse(response =>
      fromBooklet(response, 'writing', form, booklet) && response.request().postDataJSON().questionId === question.id,
    { timeout: 330_000 })))
    await read.click()
    const responses = await Promise.all(readings)
    const [firstClean, secondClean, firstUncertain, secondUncertain] = await Promise.all(responses.map(writingResult))
    await expect(read).toBeEnabled({ timeout: wait })
    expect(firstClean).toMatchObject({ score: 4, reason: null, responseText: expect.stringContaining(language === 'java' ? 'points' : 'ticket_price') })
    expect(secondClean).toMatchObject({ score: 5, reason: null, responseText: expect.stringContaining(language === 'java' ? 'minutes' : 'count_digits') })
    expect(firstClean.feedback).toBeTruthy()
    expect(secondClean.feedback).toBeTruthy()
    expect(firstUncertain).toMatchObject({ score: null, reason: expect.any(String) })
    expect(secondUncertain).toMatchObject({ score: language === 'java' ? 5 : 4, reason: null })
    expect((await json<Results>(api, 'GET', `${path}/results`)).students).toEqual(expect.arrayContaining([
      expect.objectContaining({ student_id: studentId, status: 'not_started', answers: {} }),
      expect.objectContaining({ student_id: classmate.id, status: 'not_started', answers: {} }),
    ]))

    // Replay the same resolved question directly so a UI shortcut cannot hide
    // a broken durable cache. Crop URLs are part of the classroom result.
    const writingURL = responses[0].url()
    const writingInput = responses[0].request().postDataJSON()
    const callsBeforeReplay = await providerCallCount()
    expect(await json<Writing>(api, 'POST', writingURL, writingInput)).toEqual(firstClean)
    if (callsBeforeReplay !== null) expect(await providerCallCount()).toBe(callsBeforeReplay)
    const questionTwo = uncertain.getByText('Q2 · 4 points', { exact: true }).locator('..')
    await expect(questionTwo.getByText(/^Needs review:/)).toBeVisible()
    await expect(questionTwo.getByAltText('Scanned answer for question 2, part 1')).toBeVisible()
    await capture(teacher, questionTwo, info, 'teacher-needs-review')
    await clean.getByRole('button', { name: 'Show all answers', exact: true }).click()
    await expect(clean.getByLabel('Answer for question 2', { exact: true })).toHaveValue(firstClean.responseText)
    await expect(clean.getByLabel('Score for question 2', { exact: true })).toHaveValue('4')
    await expect(clean.getByLabel('Comment for question 2', { exact: true })).toHaveValue(firstClean.feedback)
    await capture(teacher, clean.getByLabel('Answer for question 2', { exact: true }), info, 'teacher-clean-suggestion')

    // Bulk import applies only to the clean writer while the second remains unresolved.
    const cleanImport = teacher.waitForResponse(response => fromBooklet(response, 'import', form, 1))
    await ready(1).click()
    const approved = await cleanImport
    expect(approved.ok()).toBe(true)
    const receipt = await approved.json() as ImportReceipt
    expect(receipt).toMatchObject({ studentId, alreadyImported: false })
    await expect(clean.getByText('Imported. Continue grading in Tests.', { exact: true })).toBeVisible()
    await expect(ready(0)).toBeDisabled()
    await expect(uncertain.getByText(/^Needs review:/)).toBeVisible()
    expect(await json<ImportReceipt>(api, 'POST', approved.url(), approved.request().postDataJSON())).toMatchObject({
      studentId, attemptId: receipt.attemptId, alreadyImported: true,
    })
    await json(api, 'POST', writingURL, writingInput, 409)

    await questionTwo.getByLabel('Answer for question 2', { exact: true }).fill(corrections[language])
    await expect(questionTwo.getByLabel('Score for question 2', { exact: true })).toHaveValue('')
    await questionTwo.getByLabel('Score for question 2', { exact: true }).fill(String(editedScore))
    await questionTwo.getByLabel('Comment for question 2', { exact: true }).fill(editedFeedback)
    await expect(ready(0)).toBeDisabled()
    await questionTwo.getByRole('button', { name: 'Confirm written answer', exact: true }).click()
    const secondImport = teacher.waitForResponse(response => fromBooklet(response, 'import', form, 2))
    await ready(1).click()
    expect(await (await secondImport).json()).toMatchObject({ studentId: classmate.id, alreadyImported: false })
    await expect(uncertain.getByText('Imported. Continue grading in Tests.', { exact: true })).toBeVisible()

    // Uploading the same source returns the identical batch and preserves both locks.
    await scanDialog.getByRole('button', { name: 'All batches', exact: true }).click()
    expect(await upload()).toBe(batchPath)
    await expect(clean.getByText('Imported. Continue grading in Tests.', { exact: true })).toBeVisible()
    await expect(uncertain.getByText('Imported. Continue grading in Tests.', { exact: true })).toBeVisible()
    await scanDialog.getByRole('button', { name: 'Close', exact: true }).click()

    const result = await json<Results>(api, 'GET', `${path}/results`)
    const peerTotal = editedScore + (secondUncertain.score ?? 0)
    expect(result.students).toEqual(expect.arrayContaining([
      expect.objectContaining({ student_id: studentId, status: 'submitted', points_earned: 11, points_possible: 11, answers: {
        [choice.id]: expect.objectContaining({ selected_option: 1, score: 2 }),
        [first.id]: expect.objectContaining({ response_text: firstClean.responseText, score: 4, feedback: firstClean.feedback }),
        [second.id]: expect.objectContaining({ response_text: secondClean.responseText, score: 5, feedback: secondClean.feedback }),
      } }),
      expect.objectContaining({ student_id: classmate.id, status: 'submitted', points_earned: peerTotal, points_possible: 11, answers: {
        [choice.id]: expect.objectContaining({ selected_option: 0, score: 0 }),
        [first.id]: expect.objectContaining({ response_text: corrections[language], score: editedScore, feedback: editedFeedback }),
        [second.id]: expect.objectContaining({ response_text: secondUncertain.responseText, score: secondUncertain.score }),
      } }),
    ]))
    const gradebook = await json<{ students: { student_id: string; assessment_scores: { assessment_id: string; earned: number; possible: number }[] }[] }>(
      api, 'GET', `/api/teacher/gradebook?classroom_id=${classroomId}`,
    )
    for (const [id, earned] of [[studentId, 11], [classmate.id, peerTotal]] as const) {
      expect(gradebook.students.find(row => row.student_id === id)?.assessment_scores)
        .toContainEqual(expect.objectContaining({ assessment_id: created.id, earned, possible: 11 }))
    }

    const studentPath = `/api/student/tests/${created.id}`
    const writerScanPath = `${studentPath}/paper?studentId=${studentId}&page=2`
    const scanHeaders = { 'X-Pika-Scan-Viewer': '1' }
    expect((await writerContext.request.get(writerScanPath, { headers: scanHeaders, timeout: wait })).status()).toBe(403)
    expect((await writerContext.request.get(`${studentPath}/results`, { timeout: wait })).status()).toBe(403)
    await teacher.goto(grading)
    await teacher.getByLabel('Select Fixture Writer', { exact: true }).click()
    await teacher.getByLabel('Select Fixture Classmate', { exact: true }).click()
    await teacher.getByRole('button', { name: /Student actions/ }).click()
    await teacher.getByText('Return', { exact: true }).click()
    const returning = teacher.waitForResponse(response => response.url().endsWith(`${path}/return`) && response.request().method() === 'POST')
    await teacher.getByRole('dialog').getByRole('button', { name: 'Return', exact: true }).click()
    expect(await (await returning).json()).toMatchObject({ returned_count: 2 })

    await teacher.getByRole('switch', { name: 'Allow detailed paper review' }).click()
    await expect(teacher.getByRole('switch', { name: 'Allow detailed paper review' })).toBeChecked()
    await writer.goto(classroom)
    await writer.getByRole('button', { name: title }).first().click()
    const total = writer.getByText('11 / 11', { exact: true })
    await expect(total).toBeVisible()
    await expect(writer.getByText('Score: 4 / 4', { exact: true })).toBeVisible()
    await expect(writer.getByText(firstClean.feedback, { exact: true })).toBeVisible()
    await expect(writer.getByText(firstClean.responseText, { exact: true })).toBeVisible()
    await capture(writer, total, info, 'student-results', ['desktop'])
    await writer.getByRole('button', { name: 'View your scanned answer sheets', exact: true }).click()
    const viewer = writer.getByRole('dialog', { name: 'Scanned answer sheets' })
    await expect(viewer.getByAltText('Scanned answer sheet 1')).toBeVisible()
    await viewer.getByRole('button', { name: /^Next(?: page)?$/i }).click()
    const studentImage = viewer.getByAltText('Scanned answer sheet 2')
    await expect(studentImage).toBeVisible()
    await capture(writer, studentImage, info, 'student-own-scan', ['desktop'])
    expect((await writerContext.request.get(writerScanPath, { headers: scanHeaders, timeout: wait })).status()).toBe(200)
    expect((await classmateContext.request.get(writerScanPath, { headers: scanHeaders, timeout: wait })).status()).toBe(403)
    const otherScanPath = `${studentPath}/paper?studentId=${classmate.id}&page=2`
    expect((await classmateContext.request.get(otherScanPath, { headers: scanHeaders, timeout: wait })).status()).toBe(200)
    expect((await writerContext.request.get(otherScanPath, { headers: scanHeaders, timeout: wait })).status()).toBe(403)

    const studentGradebook = `/api/student/classrooms/${classroomId}/grades`
    await json(writerContext.request, 'GET', studentGradebook, undefined, 403)
    await teacher.goto(`/classrooms/${classroomId}?tab=gradebook`)
    const studentGradesVisibility = teacher.getByRole('switch', { name: 'Reveal Grades for the whole class', exact: true })
    await expect(studentGradesVisibility).not.toBeChecked()
    const savingGradebookSetting = teacher.waitForResponse(response =>
      response.url().endsWith(`/api/teacher/classrooms/${classroomId}`) && response.request().method() === 'PATCH')
    await studentGradesVisibility.click()
    expect((await savingGradebookSetting).ok()).toBe(true)
    await expect(studentGradesVisibility).toBeChecked()
    for (const [context, earned] of [[writerContext, 11], [classmateContext, peerTotal]] as const) {
      const returnedGrades = await json<{ items: { id: string; earned: number; possible: number }[] }>(
        context.request, 'GET', studentGradebook,
      )
      expect(returnedGrades.items).toContainEqual(expect.objectContaining({ id: created.id, earned, possible: 11 }))
    }

    const mobileContext = await browser.newContext({
      baseURL: appOrigin, viewport: mobile, hasTouch: true, isMobile: true,
      userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Mobile/15E148 Safari/604.1',
      storageState: await writerContext.storageState(),
    })
    try {
      const handset = await mobileContext.newPage()
      handset.setDefaultTimeout(wait)
      await handset.goto(classroom)
      await handset.getByRole('button', { name: title }).first().click()
      const restricted = handset.getByText('View scanned answer sheets on a computer.', { exact: true })
      await expect(restricted).toBeVisible()
      await expect(handset.getByText('11 / 11', { exact: true })).toBeVisible()
      await expect(handset.getByText(firstClean.feedback, { exact: true })).toBeVisible()
      await expect(handset.getByText(firstClean.responseText, { exact: true })).toHaveCount(0)
      await expect(handset.getByRole('button', { name: 'View your scanned answer sheets', exact: true })).toHaveCount(0)
      expect((await mobileContext.request.get(writerScanPath, { headers: scanHeaders, timeout: wait })).ok()).toBe(false)
      await capture(handset, restricted, info, 'student-results', ['mobile'])
    } finally {
      await mobileContext.close()
    }
  } finally {
    try {
      await Promise.all([teacherContext.close(), writerContext.close(), classmateContext.close()])
    } finally {
      await fixture.cleanup()
    }
  }
})
