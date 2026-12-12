import { execFileSync } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import { readFile, writeFile } from 'node:fs/promises'
import { createRequire } from 'node:module'
import { expect, test, type APIRequestContext, type Page } from '@playwright/test'
import { PDFDocument, StandardFonts, rgb } from 'pdf-lib'
import { readPaperScan } from '../src/lib/paper-scan-read'
import { createIsolatedLifecycleFixture } from './helpers/isolated-test-lifecycle'

// Run against a migrated, disposable Pika/Supabase stack with Poppler installed.
// PIKA_E2E_LIFECYCLE_FIXTURES=true pnpm exec playwright test e2e/paper-mark-return.spec.ts --project=chromium-desktop --no-deps
test.skip(process.env.PIKA_E2E_LIFECYCLE_FIXTURES !== 'true', 'Requires disposable local lifecycle fixtures')
const writerAnswer = '3 * 2'

async function login(page: Page, email: string, password: string) {
  await page.goto('/login')
  await page.getByLabel('School Email').fill(email)
  await page.getByLabel(/^Password(?:\s*\*)?$/).fill(password)
  await page.getByRole('button', { name: 'Login', exact: true }).click()
  await expect(page).toHaveURL(/\/classrooms/)
}

async function json<T>(request: APIRequestContext, method: string, path: string, data?: unknown, status = 200): Promise<T> {
  const response = await request.fetch(path, { method, data })
  expect(response.status(), `${method} ${path}`).toBe(status)
  return response.json()
}

async function makeScan(answerSheets: string, rasterInput: string, rasterPrefix: string) {
  const sheets = await PDFDocument.load(await readFile(answerSheets))
  expect(sheets.getPageCount()).toBe(4)
  const font = await sheets.embedFont(StandardFonts.Helvetica)
  // Label the synthetic artwork away from the name fields so matching remains
  // a teacher decision, independent of the browser's optional device OCR.
  for (const [index, page] of sheets.getPages().entries()) {
    const writer = index < 2
    page.drawText(writer ? 'Writer sample' : 'Classmate sample', { x: 48, y: 50, size: 12, font })
    if (index % 2 === 0) page.drawCircle({ x: writer ? 96 : 75, y: 602, size: 5.5, color: rgb(0.08, 0.08, 0.08) })
    else page.drawText(writer ? writerAnswer : '5 + 1', { x: 52, y: 600, size: 13, font })
  }
  await writeFile(rasterInput, await sheets.save())
  execFileSync('pdftoppm', ['-r', '144', '-jpeg', '-jpegopt', 'quality=95', rasterInput, rasterPrefix])
  const scan = await PDFDocument.create()
  for (const index of [4, 2, 3, 1]) {
    const image = await scan.embedJpg(await readFile(`${rasterPrefix}-${index}.jpg`))
    scan.addPage([612, 792]).drawImage(image, { x: 0, y: 0, width: 612, height: 792 })
  }
  return Buffer.from(await scan.save())
}

async function sheetCodes(bytes: Buffer) {
  const requireFromNext = createRequire(require.resolve('next/package.json'))
  // Use the image decoder already installed for Next, like scan delivery does.
  const sharp = requireFromNext('sharp')
  const pages = await readPaperScan(new File([Uint8Array.from(bytes)], 'returned.pdf'), undefined, undefined,
    ({ jpeg, width, height }) => sharp(jpeg).resize(width, height, { fit: 'fill' }).greyscale().raw().toBuffer())
  return pages.map(page => page.barcode)
}

test('paper Test is marked and returned with only the learner’s confirmed scan pages', async ({ browser, baseURL }, testInfo) => {
  test.setTimeout(240_000)
  const host = new URL(baseURL ?? '').hostname
  expect(['localhost', '127.0.0.1', '::1', '[::1]']).toContain(host)
  // Fail for a missing tool before creating the disposable accounts and class.
  execFileSync('pdftoppm', ['-v'], { stdio: 'ignore' })
  const owned = await createIsolatedLifecycleFixture({ paperScan: true })
  const { classroomId, classmate, studentId, studentName, password } = owned
  try {
    if (!classmate) throw new Error('The paper scan fixture needs two enrolled learners')
    const viewport = { width: 1440, height: 900 }
    const teacherContext = await browser.newContext({ baseURL, viewport })
    const writerContext = await browser.newContext({ baseURL, viewport })
    const otherContext = await browser.newContext({ baseURL, viewport })
    try {
      const teacher = await teacherContext.newPage()
      const writer = await writerContext.newPage()
      const other = await otherContext.newPage()
      for (const page of [teacher, writer, other]) page.setDefaultTimeout(45_000)
      await login(teacher, owned.teacherEmail, password)
      await login(writer, owned.studentEmail, password)
      await login(other, classmate.email, password)

      const api = teacherContext.request
      const title = 'Synthetic paper Test'
      const { test: created } = await json<{ test: { id: string } }>(api, 'POST', '/api/teacher/tests', { classroom_id: classroomId, title }, 201)
      const path = `/api/teacher/tests/${created.id}`
      const { draft } = await json<{ draft: { version: number; content: Record<string, unknown> } }>(api, 'GET', `${path}/draft`)
      const questions = [
        { id: randomUUID(), question_type: 'multiple_choice', question_text: 'Choose the correct value.', options: ['Alpha', 'Beta'], correct_option: 1, points: 5 },
        { id: randomUUID(), question_type: 'open_response', question_text: 'Write a Python expression that returns six.', options: [], answer_key: 'Any expression equivalent to six.', points: 5, response_monospace: true },
      ].map(question => ({ correct_option: null, answer_key: null, sample_solution: null, response_max_chars: 2_000, response_monospace: false, ...question }))
      const saved = await json<{ draft: { version: number } }>(api, 'PATCH', `${path}/draft`, { version: draft.version, content: { ...draft.content, title, show_results: false, questions } })
      await json(api, 'PATCH', path, { status: 'closed', draft_version: saved.draft.version })

      const classroom = `/classrooms/${classroomId}?tab=tests`
      const grading = `${classroom}&testId=${created.id}&testMode=grading`
      const moreActions = teacher.getByRole('button', { name: 'More actions', exact: true })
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
      await expect(printDialog.getByRole('link', { name: 'Download question booklet' })).toBeVisible()
      const downloaded = teacher.waitForEvent('download')
      await printDialog.getByRole('link', { name: 'Download answer sheets' }).click()
      const answerSheets = testInfo.outputPath('answer-sheets.pdf')
      await (await downloaded).saveAs(answerSheets)
      await printDialog.getByRole('button', { name: 'Close' }).click()
      const scan = await makeScan(answerSheets, testInfo.outputPath('raster-input.pdf'), testInfo.outputPath('sheet'))

      await moreActions.click()
      await teacher.getByText('Scan answer sheets', { exact: true }).click()
      const scanDialog = teacher.getByRole('dialog', { name: 'Scan answer sheets' })
      await scanDialog.getByLabel('Scanned PDF').setInputFiles({ name: 'shuffled.pdf', mimeType: 'application/pdf', buffer: scan })
      await scanDialog.getByRole('button', { name: 'Process scan' }).click()
      const source = scanDialog.getByRole('link', { name: 'View scanned PDF', exact: true })
      await expect(source).toBeVisible()
      const batchUrl = (await source.getAttribute('href'))!
      await scanDialog.getByLabel(`Student for ${form}, booklet 1`, { exact: true }).selectOption(studentId)
      await scanDialog.getByLabel(`Student for ${form}, booklet 2`, { exact: true }).selectOption(classmate.id)
      await expect(scanDialog.getByText('2 booklets ready · 4 scanned pages', { exact: true })).toBeVisible()
      const booklet = scanDialog.locator('section').filter({ has: teacher.getByRole('heading', { name: `${studentName} · ${form} · Booklet 1` }) })
      await expect(booklet.getByRole('link', { name: 'View page 1', exact: true })).toHaveAttribute('href', `${batchUrl}#page=4`)
      await expect(booklet.getByRole('link', { name: 'View page 2', exact: true })).toHaveAttribute('href', `${batchUrl}#page=2`)
      await booklet.getByRole('button', { name: 'Review answers' }).click()
      await booklet.getByLabel('Answer for question 1', { exact: true }).selectOption({ label: 'Beta' })
      await booklet.getByLabel('Answer for question 2', { exact: true }).fill(writerAnswer)
      const importing = teacher.waitForResponse(response => response.url().endsWith('/import') && response.request().method() === 'POST')
      await booklet.getByRole('button', { name: 'Approve and import answers' }).click()
      const imported = await importing
      expect(imported.ok()).toBe(true)
      const receipt = await imported.json()
      expect(receipt).toMatchObject({ studentId, alreadyImported: false })
      const replay = await json(api, 'POST', imported.url(), imported.request().postDataJSON())
      expect(replay).toMatchObject({ studentId, attemptId: receipt.attemptId, alreadyImported: true })

      const studentPath = `/api/student/tests/${created.id}`
      const scanUrl = `${studentPath}/paper?studentId=${studentId}`
      expect((await writerContext.request.get(scanUrl)).status()).toBe(403)
      expect((await writerContext.request.get(`${studentPath}/results`)).status()).toBe(403)

      await teacher.goto(`${grading}&testStudentId=${studentId}`)
      await expect(teacher.getByLabel('Q1 score', { exact: true })).toHaveValue('5')
      const score = teacher.getByLabel('Q2 score', { exact: true })
      const savedGrade = () => teacher.waitForResponse(response => response.url().endsWith('/grades') && response.request().method() === 'PATCH')
      const scoring = savedGrade()
      await score.fill('4')
      await score.press('Tab')
      expect((await scoring).ok()).toBe(true)
      const feedback = 'Correct expression. Explain the multiplication.'
      const comment = teacher.getByPlaceholder('Leave a comment...')
      const commenting = savedGrade()
      await comment.fill(feedback)
      await comment.press('Tab')
      expect((await commenting).ok()).toBe(true)

      await teacher.getByRole('button', { name: 'View scanned answer sheets', exact: true }).click()
      await expect(teacher.getByTitle('Scanned answer sheet, page 1')).toBeVisible()
      await teacher.getByRole('button', { name: /^Next(?: page)?$/i }).click()
      await expect(teacher.getByTitle('Scanned answer sheet, page 2')).toBeVisible()
      const gradebook = await json<{ students: Array<{ student_id: string; assessment_scores: Array<{ assessment_id: string; earned: number; possible: number }> }> }>(api, 'GET', `/api/teacher/gradebook?classroom_id=${classroomId}`)
      expect(gradebook.students.find(row => row.student_id === studentId)?.assessment_scores).toContainEqual(expect.objectContaining({ assessment_id: created.id, earned: 9, possible: 10 }))

      await teacher.goto(grading)
      await teacher.getByLabel(`Select ${studentName}`, { exact: true }).click()
      await teacher.getByRole('button', { name: /Student actions/ }).click()
      await teacher.getByText('Return', { exact: true }).click()
      const returning = teacher.waitForResponse(response => response.url().endsWith(`${path}/return`) && response.request().method() === 'POST')
      await teacher.getByRole('dialog').getByRole('button', { name: 'Return', exact: true }).click()
      expect(await (await returning).json()).toMatchObject({ returned_count: 1 })

      await writer.goto(classroom)
      await writer.getByRole('button', { name: new RegExp(title) }).first().click()
      const link = writer.getByRole('link', { name: 'View your scanned answer sheets' })
      await expect(link).toHaveAttribute('href', scanUrl)
      await expect(writer.getByText('9 / 10', { exact: true })).toBeVisible()
      await expect(writer.getByText('Score: 5 / 5', { exact: true })).toBeVisible()
      await expect(writer.getByText('Score: 4 / 5', { exact: true })).toBeVisible()
      await expect(writer.getByText(writerAnswer, { exact: true })).toBeVisible()
      await expect(writer.getByText(feedback, { exact: true })).toBeVisible()

      const pdf = await writerContext.request.get(scanUrl)
      expect(pdf.headers()['content-type']).toBe('application/pdf')
      expect(pdf.headers()['cache-control']).toContain('no-store')
      expect(await sheetCodes(await pdf.body())).toEqual([`P1|${form}|001|1|2`, `P1|${form}|001|2|2`])
      const secondPage = await writer.getByRole('link', { name: 'Page 2', exact: true }).getAttribute('href')
      expect(await sheetCodes(await (await writerContext.request.get(secondPage!)).body())).toEqual([`P1|${form}|001|2|2`])
      expect((await otherContext.request.get(scanUrl)).status()).toBe(403)
      expect((await otherContext.request.get(`${studentPath}/paper`)).status()).toBe(403)
      expect((await writerContext.request.get(batchUrl)).status()).toBe(403)
    } finally {
      await Promise.all([teacherContext.close(), writerContext.close(), otherContext.close()])
    }
  } finally {
    await owned.cleanup()
  }
})
