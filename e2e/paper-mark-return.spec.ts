import { execFileSync } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import { readFile, writeFile } from 'node:fs/promises'
import { createRequire } from 'node:module'
import { expect, test, type APIRequestContext, type Browser, type Page } from '@playwright/test'
import { PDFDocument, StandardFonts, TextRenderingMode, beginText, endText, rgb, setFontAndSize, setTextMatrix, setTextRenderingMode, showText } from 'pdf-lib'
import { readPaperScan } from '../src/lib/paper-scan-read'
import { createIsolatedLifecycleFixture } from './helpers/isolated-test-lifecycle'

// Run against a migrated, disposable Pika/Supabase stack with Poppler installed.
// PIKA_E2E_LIFECYCLE_FIXTURES=true pnpm exec playwright test e2e/paper-mark-return.spec.ts --project=chromium-desktop --no-deps
test.skip(process.env.PIKA_E2E_LIFECYCLE_FIXTURES !== 'true', 'Requires disposable local lifecycle fixtures')
const writerAnswer = '3 * 2'
// 45 MC rows in three columns. Q1 is corrected by the teacher. Q2 and six
// questions across the three columns should remain in the mistakes list.
const misses = [4, 11, 17, 23, 36, 43]
const selections = Array.from({ length: 45 }, (_, i) => i < 2 ? 0 : (i + 1 + Number(misses.includes(i + 1))) % 4)
const requestTimeout = 45_000

async function login(page: Page, email: string, password: string) {
  await page.goto('/login')
  await page.getByLabel('School Email').fill(email)
  await page.getByLabel(/^Password(?:\s*\*)?$/).fill(password)
  await page.getByRole('button', { name: 'Login', exact: true }).click()
  await expect(page).toHaveURL(/\/classrooms/)
}

async function json<T>(request: APIRequestContext, method: string, path: string, data?: unknown, status = 200): Promise<T> {
  const response = await request.fetch(path, { method, data, timeout: requestTimeout })
  expect(response.status(), `${method} ${path}`).toBe(status)
  return response.json()
}

async function makeScan(answerSheets: string, rasterInput: string, rasterPrefix: string) {
  const sheets = await PDFDocument.load(await readFile(answerSheets))
  expect(sheets.getPageCount()).toBe(4)
  const font = await sheets.embedFont(StandardFonts.Helvetica)
  for (const [index, page] of sheets.getPages().entries()) {
    const writer = index < 2
    page.drawText(writer ? 'Writer sample' : 'Classmate sample', { x: 48, y: 50, size: 12, font })
    if (writer) {
      page.drawText('Fixture', { x: 115, y: 742, size: 10, font })
      page.drawText('Writer', { x: 229, y: 742, size: 10, font })
    }
    if (index % 2 === 0) {
      // Compact QR answer grid coordinates are measured from the top-left of Letter paper.
      selections.forEach((choice, row) => {
        const x = 34 + (544 / 3 - 136) / 2 + 42.5 + Math.floor(row / 15) * (544 / 3) + choice * 18
        page.drawCircle({ x, y: 792 - 122 - row % 15 * 34, size: 4.375, color: rgb(0.08, 0.08, 0.08) })
      })
    } else page.drawText(writer ? writerAnswer : '5 + 1', { x: 52, y: 600, size: 13, font })
  }
  await writeFile(rasterInput, await sheets.save())
  execFileSync('pdftoppm', ['-r', '144', '-jpeg', '-jpegopt', 'quality=95', rasterInput, rasterPrefix])
  const scan = await PDFDocument.create()
  const ocrFont = await scan.embedFont(StandardFonts.Helvetica)
  for (const index of [4, 2, 3, 1]) {
    const image = await scan.embedJpg(await readFile(`${rasterPrefix}-${index}.jpg`))
    const page = scan.addPage([612, 792])
    page.drawImage(image, { x: 0, y: 0, width: 612, height: 792 })
    if (index <= 2) {
      // A misread OCR surname suggests the wrong classmate. The teacher must be
      // able to correct that match before approval locks the receipt.
      const fontKey = page.node.newFontDictionary(ocrFont.name, ocrFont.ref)
      for (const [x, text] of [[89, 'First'], [115, 'Fixture'], [202, 'Last'], [229, 'Classmate']] as const) {
        page.pushOperators(beginText(), setTextRenderingMode(TextRenderingMode.Invisible), setFontAndSize(fontKey, 10),
          setTextMatrix(1, 0, 0, 1, x, 742), showText(ocrFont.encodeText(text)), endText())
      }
    }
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

async function imageCode(bytes: Buffer) {
  const pdf = await PDFDocument.create()
  const image = await pdf.embedJpg(bytes)
  const page = pdf.addPage([612, 792])
  page.drawImage(image, { x: 0, y: 0, width: 612, height: 792 })
  return (await sheetCodes(Buffer.from(await pdf.save())))[0]
}

async function expectUnrelatedTeacherCannotPreview(browser: Browser, baseURL: string, previewPath: string) {
  const fixture = await createIsolatedLifecycleFixture()
  try {
    const context = await browser.newContext({ baseURL })
    try {
      const page = await context.newPage()
      page.setDefaultTimeout(requestTimeout)
      await login(page, fixture.teacherEmail, fixture.password)
      const denied = await context.request.get(previewPath, { timeout: requestTimeout })
      expect(denied.status()).toBe(403)
      expect(denied.headers()['content-type']).toContain('application/json')
    } finally {
      await context.close()
    }
  } finally {
    await fixture.cleanup()
  }
}

test('paper Test is marked and returned with only the learner’s confirmed scan pages', async ({ browser, baseURL }, testInfo) => {
  // The optional visual matrix adds more than twenty full-page captures
  // and viewport changes on a development server. Keep normal CI unchanged.
  const capture = process.env.PIKA_E2E_PAPER_CAPTURES === 'true'
  test.setTimeout(capture ? 480_000 : 240_000)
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
      for (const page of [teacher, writer, other]) page.setDefaultTimeout(requestTimeout)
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
        { id: randomUUID(), question_type: 'multiple_choice', question_text: 'Is this statement true?', options: ['True', 'False'], correct_option: 1, points: 1 },
        ...selections.slice(2).map((_, i) => ({
          id: randomUUID(), question_type: 'multiple_choice', question_text: `What is the value of ${i + 3} % 4?`,
          options: ['0', '1', '2', '3'], correct_option: (i + 3) % 4, points: 1,
        })),
        { id: randomUUID(), question_type: 'open_response', question_text: 'Write a Python expression that returns six.', options: [], answer_key: 'Any expression equivalent to six.', points: 5, response_monospace: true },
      ].map(question => ({ correct_option: null, answer_key: null, sample_solution: null, response_max_chars: 2_000, response_monospace: false, ...question }))
      const saved = await json<{ draft: { version: number } }>(api, 'PATCH', `${path}/draft`, { version: draft.version, content: { ...draft.content, title, show_results: false, questions } })
      await json(api, 'PATCH', path, { status: 'closed', draft_version: saved.draft.version })

      // Published question row ids differ from draft artifact ids.
      const { questions: published } = await json<{ questions: { id: string; question_text: string }[] }>(api, 'GET', `${path}/results`)
      expect(published.map(q => q.question_text)).toEqual(questions.map(q => q.question_text))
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
      const wrongMatch = scanDialog.locator('section').filter({ has: teacher.getByRole('heading', { name: `Fixture Classmate · ${form} · Booklet 1` }) })
      await expect(wrongMatch.getByRole('button', { name: 'Review answers' })).toBeEnabled()
      const snapshot = (name: string) => teacher.screenshot({ path: testInfo.outputPath(`${name}.png`), animations: 'disabled' })
      if (capture) await snapshot('roster-auto-match')
      await wrongMatch.getByRole('button', { name: 'Change student' }).click()
      const correction = wrongMatch.getByRole('combobox', { name: 'Student', exact: true })
      await expect(correction).toHaveValue(classmate.id)
      await correction.selectOption(studentId)
      if (capture) {
        for (const colorScheme of ['light', 'dark'] as const) {
          await teacher.emulateMedia({ colorScheme })
          await teacher.evaluate(mode => document.documentElement.classList.toggle('dark', mode === 'dark'), colorScheme)
          for (const [device, size] of [['desktop', { width: 1440, height: 900 }], ['mobile', { width: 390, height: 844 }]] as const) {
            await teacher.setViewportSize(size)
            await correction.scrollIntoViewIfNeeded()
            await snapshot(`roster-correction-${device}-${colorScheme}`)
          }
        }
        await teacher.emulateMedia({ colorScheme: 'light' })
        await teacher.evaluate(() => document.documentElement.classList.remove('dark'))
        await teacher.setViewportSize(viewport)
      }
      await wrongMatch.getByRole('button', { name: 'Save student', exact: true }).click()
      await scanDialog.getByLabel(`Student for ${form}, booklet 2`, { exact: true }).selectOption(classmate.id)
      await expect(scanDialog.getByText('2 booklets ready · 4 scanned pages', { exact: true })).toBeVisible()
      const booklet = scanDialog.locator('section').filter({ has: teacher.getByRole('heading', { name: `${studentName} · ${form} · Booklet 1` }) })
      const firstPagePreview = `${batchUrl}?page=4`
      const previewLink = booklet.getByRole('link', { name: 'View page 1', exact: true })
      await expect(previewLink).toHaveAttribute('href', firstPagePreview)
      await expect(booklet.getByRole('link', { name: 'View page 2', exact: true })).toHaveAttribute('href', `${batchUrl}?page=2`)
      if (capture) await snapshot('roster-corrected')

      const loadingPreview = teacherContext.waitForEvent('response', {
        predicate: response => response.url().endsWith(firstPagePreview) && response.request().isNavigationRequest(),
        timeout: requestTimeout,
      })
      await previewLink.click()
      const preview = await loadingPreview
      expect(preview.status()).toBe(200)
      expect(preview.headers()['content-type']).toBe('application/pdf')
      expect(preview.headers()['content-disposition']).toMatch(/^inline\b/)
      expect(preview.headers()['cache-control']).toContain('no-store')
      // Chromium hands the navigation body to its PDF viewer. Read the same
      // private URL with the teacher context's authenticated request client.
      const delivered = await api.get(firstPagePreview, { timeout: requestTimeout })
      expect(delivered.status()).toBe(200)
      const previewBytes = await delivered.body()
      expect(await sheetCodes(previewBytes)).toEqual([`P1|${form}|001|1|2`])
      if (capture) await testInfo.attach('pre-import-teacher-preview', { body: previewBytes, contentType: 'application/pdf' })
      const denied = await writerContext.request.get(firstPagePreview, { timeout: requestTimeout })
      expect(denied.status()).toBe(403)
      expect(denied.headers()['content-type']).toContain('application/json')
      await expectUnrelatedTeacherCannotPreview(browser, new URL(teacher.url()).origin, firstPagePreview)

      const readingResponse = teacher.waitForResponse(response => response.url().includes('/booklets/') && response.url().endsWith('/import') && response.request().method() === 'GET')
      await booklet.getByRole('button', { name: 'Review answers' }).click()
      const reading = await readingResponse
      expect(reading.ok()).toBe(true)
      const inspected = (await reading.json()).questions
      expect(inspected.slice(0, 45)).toEqual(selections.map((selectedOption, index) =>
        expect.objectContaining({ id: published[index].id, reading: { state: 'single', selectedOption } })))
      await expect(booklet.getByLabel('Answer for question 1', { exact: true })).toHaveCount(0)
      await expect(booklet.getByLabel('Answer for question 46', { exact: true })).toBeVisible()
      await booklet.getByRole('button', { name: 'Show all answers' }).click()
      await expect(booklet.getByLabel('Answer for question 1', { exact: true })).toHaveValue('0')
      await expect(booklet.getByLabel('Answer for question 2', { exact: true })).toHaveValue('0')
      if (capture) {
        for (const colorScheme of ['light', 'dark'] as const) {
          await teacher.emulateMedia({ colorScheme })
          await teacher.evaluate(mode => document.documentElement.classList.toggle('dark', mode === 'dark'), colorScheme)
          for (const [device, size] of [['desktop', viewport], ['mobile', { width: 390, height: 844 }]] as const) {
            await teacher.setViewportSize(size)
            await booklet.getByLabel('Answer for question 1', { exact: true }).scrollIntoViewIfNeeded()
            await snapshot(`answer-review-${device}-${colorScheme}`)
          }
        }
        await teacher.emulateMedia({ colorScheme: 'light' })
        await teacher.evaluate(() => document.documentElement.classList.remove('dark'))
        await teacher.setViewportSize(viewport)
      }
      await scanDialog.getByRole('button', { name: 'Close', exact: true }).click()
      const row = teacher.getByTestId(`test-grading-student-row-${studentId}`)
      await row.getByText('Paper draft', { exact: true }).click()
      const editor = teacher.getByTestId('test-grading-inspector-scroll-pane')
      const draftAnswer = editor.getByLabel('Answer for question 46', { exact: true })
      await expect(draftAnswer).toBeVisible({ timeout: requestTimeout })
      await draftAnswer.fill(writerAnswer)
      await editor.getByLabel('Score for question 46').fill('3')
      await editor.getByLabel('Comment for question 46').fill('Draft feedback')
      await teacher.getByTestId(`test-grading-student-row-${classmate.id}`).getByText('Paper draft').click()
      await expect(editor.getByRole('heading', { name: /Booklet 2/ })).toBeVisible()
      await expect(draftAnswer).toHaveValue('', { timeout: requestTimeout })
      await row.getByText('Paper draft').click()
      await expect(draftAnswer).toHaveValue(writerAnswer, { timeout: requestTimeout })
      const originalPageButton = editor.getByRole('button', { name: 'View page 2', exact: true })
      const originalPage = teacher.waitForResponse(response => response.url().includes('/preview?') && response.url().includes('page=2'))
      await originalPageButton.click()
      expect((await originalPage).ok()).toBe(true)
      await expect(editor.getByAltText('Scanned answer sheet 2')).toBeVisible()
      if (capture) await snapshot('teacher-draft-original')
      await originalPageButton.click()
      if (capture) {
        for (const colorScheme of ['light', 'dark'] as const) {
          await teacher.evaluate(mode => document.documentElement.classList.toggle('dark', mode === 'dark'), colorScheme)
          await snapshot(`teacher-draft-${colorScheme}`)
          await teacher.setViewportSize({ width: 390, height: 844 })
          await snapshot(`teacher-draft-mobile-${colorScheme}`)
          await teacher.setViewportSize(viewport)
        }
        await teacher.evaluate(() => document.documentElement.classList.remove('dark'))
      }
      const firstSheet = editor.getByRole('button', { name: 'View page 1', exact: true })
      await firstSheet.click()
      await expect(editor.getByAltText('Scanned answer sheet 1')).toBeVisible()
      await expect(editor.getByRole('list', { name: 'Scan markings', includeHidden: true })).toBeAttached()
      if (capture) await snapshot('teacher-draft-marked')
      await firstSheet.click()
      const previewImage = teacher.waitForResponse(response => response.url().includes('/preview?') && response.url().includes('page=1'))
      await editor.getByRole('button', { name: 'Preview student scan' }).click()
      const draftViewer = teacher.getByRole('dialog', { name: 'Scanned answer sheets' })
      const draftImage = await previewImage
      expect(draftImage.status()).toBe(200)
      await expect(draftViewer.getByRole('complementary')).toContainText('Your answer')
      await expect(draftViewer.getByAltText('Scanned answer sheet 1')).toBeVisible()
      if (capture) await snapshot('teacher-student-preview')
      for (const ctx of [writerContext, otherContext]) {
        const denied = await ctx.request.get(draftImage.url(), { headers: { 'X-Pika-Scan-Viewer': '1' } })
        expect([401, 403, 404]).toContain(denied.status())
      }
      await draftViewer.getByRole('button', { name: /close/i }).click()
      await editor.getByRole('button', { name: 'Show all answers' }).click()
      await editor.getByLabel('Answer for question 1', { exact: true }).selectOption({ label: 'Beta' })
      const importing = teacher.waitForResponse(response => response.url().endsWith('/import') && response.request().method() === 'POST')
      await editor.getByRole('button', { name: 'Save grades' }).click()
      const imported = await importing
      expect(imported.ok()).toBe(true)
      const receipt = await imported.json()
      expect(receipt).toMatchObject({ studentId, alreadyImported: false })
      const accepted = imported.request().postDataJSON()
      expect(accepted.answers[45]).toMatchObject({ responseText: writerAnswer, score: 3, feedback: 'Draft feedback' })
      await expect(editor.getByLabel('Q46 score', { exact: true })).toHaveValue('3', { timeout: requestTimeout })
      await expect(editor.getByPlaceholder('Leave a comment...')).toHaveValue('Draft feedback')
      // An invalid, unsaved mark must survive a trip to an unimported paper draft.
      const unsaved = editor.getByLabel('Q46 score', { exact: true })
      await unsaved.fill('99')
      await teacher.getByTestId(`test-grading-student-row-${classmate.id}`).getByText('Paper draft').click()
      await expect(editor.getByRole('heading', { name: /Booklet 2/ })).toBeVisible()
      await row.getByText('Writer', { exact: true }).click()
      await expect(unsaved).toHaveValue('99')
      await unsaved.fill('3')
      expect((await api.get(draftImage.url(), { headers: { 'X-Pika-Scan-Viewer': '1' } })).status()).toBe(409)
      const replay = await json(api, 'POST', imported.url(), accepted)
      expect(replay).toMatchObject({ studentId, attemptId: receipt.attemptId, alreadyImported: true })
      await json(api, 'POST', imported.url(), { ...accepted, studentId: classmate.id }, 409)
      await json(api, 'PATCH', batchUrl.replace(/\/file$/, ''), {
        version: accepted.version, action: { kind: 'student', form, booklet: 1, studentId: classmate.id },
      }, 409)
      await teacher.goto(grading)
      await moreActions.click()
      await teacher.getByText('Scan answer sheets', { exact: true }).click()
      await scanDialog.getByRole('button', { name: /4 pages/ }).click()
      await expect(booklet.getByText('Imported. Continue grading in Tests.', { exact: true })).toBeVisible()
      await expect(booklet.getByRole('button', { name: 'Change student' })).toHaveCount(0)
      if (capture) await snapshot('roster-imported-locked')
      await scanDialog.getByRole('button', { name: 'Close', exact: true }).click()

      await teacher.getByLabel(`Select ${studentName}`, { exact: true }).click()
      await teacher.getByLabel('Select Fixture Classmate', { exact: true }).click()
      await teacher.getByRole('button', { name: /Student actions/ }).click()
      await teacher.getByText('Unsubmit', { exact: true }).click()
      const unsubmitDialog = teacher.getByRole('dialog', { name: /selected attempt.*unsubmitted/ })
      const unsubmitting = teacher.waitForResponse(response => response.url().endsWith(`${path}/unsubmit`) && response.request().method() === 'POST')
      await unsubmitDialog.getByRole('button', { name: 'Mark Unsubmitted', exact: true }).click()
      const rejected = await unsubmitting
      expect(rejected.request().postDataJSON()).toEqual({ student_ids: [studentId] })
      expect(rejected.status()).toBe(409)
      await expect(unsubmitDialog.getByText('This selection includes imported paper work. All attempts kept their submitted status and grades. Select only online attempts to unsubmit.', { exact: true })).toBeVisible()
      if (capture) await snapshot('paper-unsubmit-conflict')
      await unsubmitDialog.getByRole('button', { name: 'Cancel', exact: true }).click()

      const studentPath = `/api/student/tests/${created.id}`
      const scanUrl = `${studentPath}/paper?studentId=${studentId}`
      expect((await writerContext.request.get(scanUrl, { timeout: requestTimeout })).status()).toBe(403)
      expect((await writerContext.request.get(`${scanUrl}&page=1`, { headers: { 'X-Pika-Scan-Viewer': '1' }, timeout: requestTimeout })).status()).toBe(403)
      expect((await writerContext.request.get(`${studentPath}/results`, { timeout: requestTimeout })).status()).toBe(403)

      const metadataPath = `**${path}/students/${studentId}/paper?metadata=1`
      // Force a stale results snapshot against the real database check, then
      // fail the first refresh to test both recovery paths before grading.
      await teacher.route(metadataPath, route => route.continue({
        headers: { ...route.request().headers(), 'x-pika-response-set': '0'.repeat(64) },
      }))
      await teacher.goto(`${grading}&testStudentId=${studentId}`)
      const reloadResults = editor.getByRole('button', { name: 'Reload results', exact: true })
      await expect(reloadResults).toBeVisible({ timeout: requestTimeout })
      await expect(editor.getByLabel('Q1 score', { exact: true })).toHaveCount(0)
      if (capture) await snapshot('teacher-stale-results')
      await teacher.unroute(metadataPath)
      await teacher.route(metadataPath, route => route.fulfill({ status: 503, json: { error: 'Temporary lookup failure' } }))
      await reloadResults.click()
      await expect(teacher.getByLabel('Q1 score', { exact: true })).toHaveValue('5')
      const retryLookup = editor.getByRole('button', { name: 'Retry question lookup' })
      await expect(retryLookup).toBeVisible()
      await expect(editor.getByText('Choose the correct value.', { exact: true })).toHaveCount(0)
      if (capture) await snapshot('teacher-wording-retry')
      await teacher.unroute(metadataPath)
      await retryLookup.click()
      await expect(editor.getByText('Choose the correct value.', { exact: true })).toBeVisible()
      const score = teacher.getByLabel('Q46 score', { exact: true })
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

      const teacherBooklet = await api.get(`${path}/students/${studentId}/paper`, { timeout: requestTimeout })
      expect(teacherBooklet.status()).toBe(200)
      expect(await sheetCodes(await teacherBooklet.body())).toEqual([`P1|${form}|001|1|2`, `P1|${form}|001|2|2`])
      await teacher.getByRole('button', { name: 'Review marked scan', exact: true }).click()
      const teacherViewer = teacher.getByRole('dialog', { name: 'Scanned answer sheets' })
      await expect(teacherViewer.getByRole('complementary')).toContainText('T · True')
      await expect(teacherViewer.getByAltText('Scanned answer sheet 1')).toBeVisible()
      if (capture) await snapshot('teacher-marked')
      await teacherViewer.getByRole('button', { name: /close/i }).click()
      await teacher.getByRole('button', { name: 'Preview student scan', exact: true }).click()
      await expect(teacherViewer.getByRole('complementary')).toContainText('Your answer')
      await expect(teacherViewer.getByRole('complementary')).toContainText('46 / 54')
      await teacherViewer.getByRole('button', { name: /close/i }).click()
      await teacher.getByRole('button', { name: 'View scanned answer sheets', exact: true }).click()
      await expect(teacher.getByAltText('Scanned answer sheet 1')).toBeVisible()
      if (capture) {
        for (const colorScheme of ['light', 'dark'] as const) {
          await teacher.emulateMedia({ colorScheme })
          await teacher.evaluate(mode => document.documentElement.classList.toggle('dark', mode === 'dark'), colorScheme)
          await snapshot(`teacher-scan-${colorScheme}`)
          await teacher.setViewportSize({ width: 390, height: 844 })
          await snapshot(`teacher-scan-mobile-${colorScheme}`)
          await teacher.setViewportSize(viewport)
        }
        await teacher.emulateMedia({ colorScheme: 'light' })
        await teacher.evaluate(() => document.documentElement.classList.remove('dark'))
      }
      await teacher.getByRole('button', { name: /^Next(?: page)?$/i }).click()
      await expect(teacher.getByAltText('Scanned answer sheet 2')).toBeVisible()
      const gradebook = await json<{ students: Array<{ student_id: string; assessment_scores: Array<{ assessment_id: string; earned: number; possible: number }> }> }>(api, 'GET', `/api/teacher/gradebook?classroom_id=${classroomId}`)
      expect(gradebook.students.find(row => row.student_id === studentId)?.assessment_scores).toContainEqual(expect.objectContaining({ assessment_id: created.id, earned: 46, possible: 54 }))

      await teacher.goto(grading)
      await teacher.getByLabel(`Select ${studentName}`, { exact: true }).click()
      await teacher.getByRole('button', { name: /Student actions/ }).click()
      await teacher.getByText('Return', { exact: true }).click()
      const returning = teacher.waitForResponse(response => response.url().endsWith(`${path}/return`) && response.request().method() === 'POST')
      await teacher.getByRole('dialog').getByRole('button', { name: 'Return', exact: true }).click()
      expect(await (await returning).json()).toMatchObject({ returned_count: 1 })

      await writer.goto(classroom)
      await writer.getByRole('button', { name: new RegExp(title) }).first().click()
      await expect(writer.getByText('46 / 54', { exact: true })).toBeVisible()
      await expect(writer.getByText('Score: 5 / 5', { exact: true })).toBeVisible()
      await expect(writer.getByText('Score: 4 / 5', { exact: true })).toBeVisible()
      await expect(writer.getByText(feedback, { exact: true })).toBeVisible()
      // Returned paper work defaults to marks and feedback, without question or answer disclosure.
      await expect(writer.getByText('Choose the correct value.', { exact: true })).toHaveCount(0)
      await expect(writer.getByText(writerAnswer, { exact: true })).toHaveCount(0)
      await expect(writer.getByRole('button', { name: 'View your scanned answer sheets', exact: true })).toHaveCount(0)
      const viewerHeaders = { 'X-Pika-Scan-Viewer': '1' }
      const pageUrl = `${scanUrl}&page=1`
      const disabledMetadata = await writerContext.request.get(`${studentPath}/paper?metadata=1`, { timeout: requestTimeout })
      expect(disabledMetadata.status()).toBe(200)
      expect((await disabledMetadata.json()).paper_scan).toBeNull()
      expect((await writerContext.request.get(pageUrl, { headers: viewerHeaders, timeout: requestTimeout })).ok()).toBe(false)
      if (capture) {
        for (const colorScheme of ['light', 'dark'] as const) {
          await writer.emulateMedia({ colorScheme })
          await writer.evaluate(mode => document.documentElement.classList.toggle('dark', mode === 'dark'), colorScheme)
          await writer.screenshot({ path: testInfo.outputPath(`student-default-desktop-${colorScheme}.png`), animations: 'disabled' })
        }
        await writer.emulateMedia({ colorScheme: 'light' })
        await writer.evaluate(() => document.documentElement.classList.remove('dark'))
      }

      await teacher.goto(grading)
      const reviewSwitch = teacher.getByRole('switch', { name: 'Allow detailed paper review' })
      await expect(reviewSwitch).not.toBeChecked()
      if (capture) {
        await reviewSwitch.focus()
        for (const colorScheme of ['light', 'dark'] as const) {
          await teacher.emulateMedia({ colorScheme })
          await teacher.evaluate(mode => document.documentElement.classList.toggle('dark', mode === 'dark'), colorScheme)
          for (const [device, size] of [['desktop', viewport], ['mobile', { width: 390, height: 844 }]] as const) {
            await teacher.setViewportSize(size)
            await teacher.screenshot({ path: testInfo.outputPath(`teacher-review-disabled-focus-${device}-${colorScheme}.png`), animations: 'disabled' })
          }
        }
        await teacher.setViewportSize(viewport)
        await teacher.emulateMedia({ colorScheme: 'light' })
        await teacher.evaluate(() => document.documentElement.classList.remove('dark'))
      }
      await reviewSwitch.click()
      await expect(reviewSwitch).toBeChecked()
      if (capture) await teacher.screenshot({ path: testInfo.outputPath('teacher-review-enabled.png'), animations: 'disabled' })
      await writer.reload()
      await writer.getByRole('button', { name: new RegExp(title) }).first().click()
      await expect(writer.getByText(writerAnswer, { exact: true })).toBeVisible()

      const metadata = await writerContext.request.get(`${studentPath}/paper?metadata=1`, { timeout: requestTimeout })
      expect(metadata.status()).toBe(200)
      expect((await metadata.json()).paper_scan.page_count).toBe(2)
      expect((await writerContext.request.get(scanUrl, { timeout: requestTimeout })).ok()).toBe(false)
      expect((await writerContext.request.get(pageUrl, { timeout: requestTimeout })).ok()).toBe(false)
      const image = await writerContext.request.get(pageUrl, { headers: viewerHeaders, timeout: requestTimeout })
      expect(image.status()).toBe(200)
      expect(image.headers()['content-type']).toContain('image/jpeg')
      expect(image.headers()['cache-control']).toContain('no-store')
      const grid = JSON.parse(image.headers()['x-pika-grid']) as Array<[string, ...number[]]>
      expect(grid.map(row => row[0])).toEqual(published.slice(0, 45).map(q => q.id))
      expect(await imageCode(await image.body())).toBe(`P1|${form}|001|1|2`)
      const image2 = await writerContext.request.get(`${scanUrl}&page=2`, { headers: viewerHeaders, timeout: requestTimeout })
      expect(image2.status()).toBe(200)
      expect(image2.headers()['x-pika-grid']).toBeUndefined()
      expect(await imageCode(await image2.body())).toBe(`P1|${form}|001|2|2`)
      expect((await otherContext.request.get(pageUrl, { headers: viewerHeaders, timeout: requestTimeout })).status()).toBe(403)
      expect((await otherContext.request.get(`${studentPath}/paper`, { timeout: requestTimeout })).status()).toBe(403)

      const openingImage = writer.waitForResponse(response => response.url().endsWith(pageUrl) && response.request().headers()['x-pika-scan-viewer'] === '1')
      await writer.getByRole('button', { name: 'View your scanned answer sheets', exact: true }).click()
      expect((await openingImage).status()).toBe(200)
      const viewer = writer.getByRole('dialog', { name: 'Scanned answer sheets' })
      await expect(viewer).toBeVisible()
      await expect(viewer.getByRole('button', { name: 'Zoom in', exact: true })).toBeEnabled()
      const marked = viewer.getByRole('button', { name: 'Marked', exact: true })
      const original = viewer.getByRole('button', { name: 'Original', exact: true })
      await expect(marked).toHaveAttribute('aria-pressed', 'true')
      const mistakes = viewer.getByRole('complementary', { name: 'Review mistakes' })
      await expect(mistakes.getByRole('button')).toHaveCount(7)
      await mistakes.getByRole('button', { name: /^Question 43:/ }).click()
      await expect(mistakes.getByText('D · 3')).toBeVisible()
      await mistakes.getByRole('button', { name: /^Question 2:/ }).click()
      await expect(mistakes.getByText('T · True', { exact: false })).toBeVisible()
      await expect(mistakes.getByText('F · False', { exact: false })).toBeVisible()
      await expect(mistakes.getByRole('button', { name: /^Question 2:/ })).toHaveAttribute('aria-pressed', 'true')
      await expect(viewer.getByRole('list', { name: 'Scan markings', includeHidden: true })).toContainText('Question 2: Incorrect')
      await original.click()
      await expect(original).toHaveAttribute('aria-pressed', 'true')
      await expect(viewer.getByRole('list', { name: 'Scan markings', includeHidden: true })).toHaveCount(0)
      await marked.click()
      if (capture) {
        for (const colorScheme of ['light', 'dark'] as const) {
          await writer.emulateMedia({ colorScheme })
          await writer.evaluate(mode => document.documentElement.classList.toggle('dark', mode === 'dark'), colorScheme)
          await writer.screenshot({ path: testInfo.outputPath(`student-scan-${colorScheme}.png`), animations: 'disabled' })
        }
      }
      await viewer.getByRole('button', { name: 'Zoom in', exact: true }).click()
      await viewer.getByRole('button', { name: 'Zoom out', exact: true }).click()
      await viewer.getByRole('button', { name: 'Fit image', exact: true }).click()
      const nextImage = writer.waitForResponse(response => response.url().endsWith(`${scanUrl}&page=2`) && response.request().headers()['x-pika-scan-viewer'] === '1')
      await viewer.getByRole('button', { name: 'Next page', exact: true }).click()
      expect((await nextImage).status()).toBe(200)
      await expect(viewer.getByRole('group', { name: 'Scan display' })).toHaveCount(0)
      await viewer.getByRole('button', { name: 'Previous page', exact: true }).click()
      await writer.keyboard.press('Escape')
      await expect(viewer).toBeHidden()
      const openViewer = writer.getByRole('button', { name: 'View your scanned answer sheets', exact: true })
      await expect(openViewer).toBeFocused()
      await openViewer.click()
      await expect(viewer).toBeVisible()
      await writer.setViewportSize({ width: 390, height: 844 })
      await expect(viewer).toBeHidden()
      await expect(writer.getByText('View scanned answer sheets on a computer.', { exact: true })).toBeVisible()
      const widenedResults = writer.waitForResponse(response => response.url().endsWith(`${studentPath}/results`) && response.request().headers()['x-pika-scan-viewer'] === '1')
      await writer.setViewportSize(viewport)
      expect((await widenedResults).ok()).toBe(true)
      await expect(writer.getByText(writerAnswer, { exact: true })).toBeVisible()
      await expect(writer.getByRole('button', { name: 'View your scanned answer sheets', exact: true })).toBeVisible()

      const mobileContext = await browser.newContext({ baseURL, viewport: { width: 390, height: 844 }, userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Mobile/15E148 Safari/604.1' })
      try {
        const mobile = await mobileContext.newPage()
        mobile.setDefaultTimeout(requestTimeout)
        await login(mobile, owned.studentEmail, password)
        expect((await mobileContext.request.get(`${studentPath}/paper?metadata=1`, { timeout: requestTimeout })).status()).toBe(200)
        expect((await mobileContext.request.get(pageUrl, { headers: viewerHeaders, timeout: requestTimeout })).ok()).toBe(false)
        await mobile.goto(classroom)
        await mobile.getByRole('button', { name: new RegExp(title) }).first().click()
        await expect(mobile.getByText('View scanned answer sheets on a computer.', { exact: true })).toBeVisible()
        await expect(mobile.getByText('46 / 54', { exact: true })).toBeVisible()
        await expect(mobile.getByText('Score: 4 / 5', { exact: true })).toBeVisible()
        await expect(mobile.getByText(feedback, { exact: true })).toBeVisible()
        await expect(mobile.getByText(writerAnswer, { exact: true })).toHaveCount(0)
        await expect(mobile.getByText('Choose the correct value.', { exact: true })).toHaveCount(0)
        if (capture) {
          for (const colorScheme of ['light', 'dark'] as const) {
            await mobile.emulateMedia({ colorScheme })
            await mobile.evaluate(mode => document.documentElement.classList.toggle('dark', mode === 'dark'), colorScheme)
            await mobile.screenshot({ path: testInfo.outputPath(`student-results-mobile-${colorScheme}.png`), animations: 'disabled' })
          }
        }
      } finally {
        await mobileContext.close()
      }
      // Desktop-mode Android tablets still receive the restricted mobile presentation.
      const tabletContext = await browser.newContext({ baseURL, viewport: { width: 1280, height: 800 }, hasTouch: true,
        userAgent: 'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36' })
      try {
        const tablet = await tabletContext.newPage()
        tablet.setDefaultTimeout(requestTimeout)
        await login(tablet, owned.studentEmail, password)
        await tablet.goto(classroom)
        const tabletResults = tablet.waitForResponse(response => response.url().endsWith(`${studentPath}/results`))
        await tablet.getByRole('button', { name: new RegExp(title) }).first().click()
        const tabletResponse = await tabletResults
        expect(tabletResponse.request().headers()['x-pika-scan-viewer']).toBeUndefined()
        expect(JSON.stringify(await tabletResponse.json())).not.toContain(writerAnswer)
        await expect(tablet.getByText(feedback, { exact: true })).toBeVisible()
        await expect(tablet.getByText(writerAnswer, { exact: true })).toHaveCount(0)
        await expect(tablet.getByRole('button', { name: 'View your scanned answer sheets', exact: true })).toHaveCount(0)
        if (capture) await tablet.screenshot({ path: testInfo.outputPath('student-tablet-desktop-mode.png'), animations: 'disabled' })
      } finally {
        await tabletContext.close()
      }
      await teacher.goto(grading)
      await expect(reviewSwitch).toBeChecked()
      await reviewSwitch.click()
      await expect(reviewSwitch).not.toBeChecked()
      await writer.reload()
      await writer.getByRole('button', { name: new RegExp(title) }).first().click()
      await expect(writer.getByText(feedback, { exact: true })).toBeVisible()
      await expect(writer.getByText(writerAnswer, { exact: true })).toHaveCount(0)
      expect((await writerContext.request.get(pageUrl, { headers: viewerHeaders, timeout: requestTimeout })).ok()).toBe(false)
      expect((await writerContext.request.get(batchUrl, { timeout: requestTimeout })).status()).toBe(403)
      // Removing only this synthetic PDF keeps the issued wording and grade.
      await json(api, 'DELETE', batchUrl.replace(/\/file$/, '?retireImported=true'))
      await teacher.goto(`${grading}&testStudentId=${studentId}`)
      await expect(editor.getByText('Choose the correct value.', { exact: true })).toBeVisible()
      await expect(editor.getByLabel('Q46 score', { exact: true })).toHaveValue('4')
      await expect(editor.getByRole('button', { name: 'View scanned answer sheets' })).toHaveCount(0)
      expect((await api.get(`${path}/students/${studentId}/paper?page=1`)).status()).toBe(404)
    } finally {
      await Promise.all([teacherContext.close(), writerContext.close(), otherContext.close()])
    }
  } finally {
    await owned.cleanup()
  }
})
