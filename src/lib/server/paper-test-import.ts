import { isDeepStrictEqual } from 'node:util'
import { expectedPageCode, readBookletSuggestions } from '@/lib/server/paper-grid-read'
import { listPaperGradingDrafts, projectPaperGradingDrafts } from '@/lib/server/paper-grading-drafts'
import { ApiError } from '@/lib/api-error'
import { loadPaperPageRanges } from '@/lib/server/paper-scan-page-ranges'
import { buildPaperScanReview } from '@/lib/paper-scan'
import { validateIndexedPaperPages } from '@/lib/server/paper-submission-pdf'
import { getPaperGradingIndex, getPaperScanBatch, getPaperScanContext, type PaperScanAccess } from '@/lib/server/paper-scan-store'
import { paperBookletImportedSchema, paperBookletQuestionsSchema, paperChoiceKeysSchema, type PaperBookletImport } from '@/lib/validations/paper-test-import'
import type { Json } from '@/types/database.generated'

type BookletAccess = PaperScanAccess & { batchId: string; form: string; booklet: number }

const importConflicts = new Map([
  ['paper_booklet_already_imported', 'This printed booklet already has a saved submission. Use Test Results to edit its marks.'],
  ['paper_booklet_unresolved', 'Resolve the booklet match and page exceptions before saving its marks.'],
  ['paper_form_stale', 'This Test’s questions changed after printing. Print the current Test to use paper marking.'],
  ['paper_student_match_changed', 'The student match changed. Reopen the booklet and confirm the student before saving.'],
  ['paper_student_has_work', 'This student already has work for the Test. Paper marking cannot replace it.'],
  ['paper_classroom_maintenance', 'Classroom maintenance is in progress. Try again later.'],
  ['paper_review_stale', 'The scan or roster changed. Reopen the booklet to review the current pages.'],
])

async function command(access: BookletAccess, operation: 'review' | 'import', input: Json = {}) {
  const actor = { p_actor_id: access.actorId, p_actor_mode: access.actorMode, p_test_id: access.testId }
  const { data, error } = operation === 'import'
    ? await access.supabase.rpc('paper_scan_intake_v1', { ...actor, p_operation: 'grading_import', p_input: input })
    : await access.supabase.rpc('paper_test_booklet_import_v1', {
      ...actor, p_batch_id: access.batchId, p_form_code: access.form, p_booklet: access.booklet,
      p_operation: operation, p_input: input,
    })
  if (error) {
    if (error.code === 'PT403') throw new ApiError(403, 'You no longer have access to this Test.')
    if (error.code === 'PT404') throw new ApiError(404, 'Booklet unavailable.')
    if (error.code === 'PT409' || error.code === '40P01' || error.code === '40001') {
      throw new ApiError(409, importConflicts.get(error.message) ?? 'The Test changed. Reopen the booklet and try again.')
    }
    if (error.code === 'PT400') {
      throw new ApiError(400, error.message === 'paper_invalid_questions'
        ? 'Include one answer for every question on this printed form.'
        : 'Review the selected answers, writing lengths and marks before saving.')
    }
    throw new ApiError(503, 'The booklet could not be saved or read. Please try again.')
  }
  return data
}

async function loadBooklet(access: BookletAccess) {
  const [context, batch] = await Promise.all([getPaperScanContext(access), getPaperScanBatch(access)])
  const booklet = buildPaperScanReview(batch, context).booklets.find(
    item => item.form === access.form && item.booklet === access.booklet,
  )
  return { context, batch, booklet }
}

type DraftMatch = { studentId: string; version: number }

async function printedKeys(access: BookletAccess, match: DraftMatch, firstChoiceId: string) {
  const { data, error } = await access.supabase.rpc('paper_writing_review_v1', {
    p_actor_id: access.actorId, p_actor_mode: access.actorMode, p_test_id: access.testId,
    p_batch_id: access.batchId, p_form_code: access.form, p_booklet: access.booklet,
    p_student_id: match.studentId, p_version: match.version, p_question_id: firstChoiceId,
    p_operation: 'choice_keys', p_input: {},
  })
  if (error?.code === 'PT403') throw new ApiError(403, 'You no longer have access to this Test.')
  if (error?.code === 'PT409') throw new ApiError(409, importConflicts.get('paper_review_stale')!)
  const parsed = paperChoiceKeysSchema.safeParse(data)
  if (error || !parsed.success) throw new ApiError(503, 'The printed answer key is unavailable.')
  return parsed.data
}

export async function readPaperBookletQuestions(access: BookletAccess, match?: DraftMatch) {
  if (match) access = { ...access, gradingRead: true }
  const { booklet, batch, context } = await loadBooklet(access)
  if (!booklet) throw new ApiError(404, 'Booklet unavailable.')
  if (match && (!booklet.ready || booklet.imported || booklet.studentId !== match.studentId || match.version !== batch.version)) {
    throw new ApiError(409, importConflicts.get('paper_review_stale')!)
  }
  const result = paperBookletQuestionsSchema.safeParse(await command(access, 'review'))
  if (!result.success) throw new ApiError(503, 'The printed questions are unavailable. Please try again.')
  if (match && result.data.imported) throw new ApiError(409, importConflicts.get('paper_booklet_already_imported')!)
  const overlap = !result.data.imported && context.batches.length > 1 && await hasOverlap(access)
  if (overlap && match) throw new ApiError(409, 'Another batch also contains this booklet or student. Choose the intended copy in Review scans.')
  const choices = result.data.questions.filter(q => q.question_type === 'multiple_choice')
  const keys = match && choices.length ? await printedKeys(access, match, choices[0].id) : null
  if (keys && choices.some(q => keys[q.id] === undefined || keys[q.id] >= q.options.length)) {
    throw new ApiError(503, 'The printed answer key is incomplete.')
  }
  // Recognition is advisory. Missing geometry or unreadable scans retain
  // the existing manual review path. Import revalidates the batch version.
  const readings = result.data.imported ? null
    : await readBookletSuggestions(access, batch, booklet, result.data.questions, { indexedOnly: !!match }).catch(error => {
      if (error instanceof ApiError && [403, 404, 409].includes(error.statusCode)) throw error
      return null
    })
  if (match || readings?.size) {
    // Optical work can outlive the requesting teacher's access or page selection.
    const current = await loadBooklet(access)
    if (current.batch.version !== batch.version || current.batch.storagePath !== batch.storagePath ||
        current.batch.sha256 !== batch.sha256 || !isDeepStrictEqual(current.booklet, booklet)) {
      throw new ApiError(409, importConflicts.get('paper_review_stale')!)
    }
  }
  const ordinals = new Map(booklet.pages.map(page => [page.page, page.selected]))
  return {
    imported: result.data.imported,
    ...(overlap ? { overlap: true } : {}),
    questions: result.data.questions.map(({ pages, ...question }) => ({
      ...question,
      ...(keys && question.question_type === 'multiple_choice' ? { correctOption: keys[question.id] } : {}),
      ...(readings?.has(question.id) ? { reading: readings.get(question.id) } : {}),
      pageOrdinals: pages.flatMap(page => {
        const ordinal = ordinals.get(page)
        return ordinal ? [ordinal] : []
      }),
    })),
  }
}

async function hasOverlap(access: BookletAccess) {
  const index = await listPaperGradingDrafts(access)
  return index.overlaps.includes([access.batchId, access.form, access.booklet].join(':'))
}

export async function importPaperBooklet(access: BookletAccess, request: PaperBookletImport) {
  const { context, batch, booklet } = await loadBooklet(access)
  if (booklet?.studentId && booklet.studentId !== request.studentId) {
    throw new ApiError(409, 'The student match changed. Reopen the booklet and confirm the student before saving.')
  }
  const answers = request.answers.map(row => ({
    questionId: row.questionId,
    responseText: row.responseText ?? null,
    ...(row.selectedOption === undefined ? {} : { selectedOption: row.selectedOption }),
    score: row.score ?? null,
    feedback: row.feedback?.trim() || null,
  }))
  let witness: Json = null
  let batchVersions = Object.fromEntries(context.batches.map(b => [b.id, b.version]))
  if (!booklet?.imported && booklet?.ready && booklet.studentId && batch.version === request.version) {
    const chosen = booklet.pages.flatMap(page => page.selected === null ? [] : [{
      ordinal: page.selected, code: expectedPageCode(booklet, page.page),
    }])
    const pageOrdinals = chosen.map(page => page.ordinal)
    // Verify that the exact selected pages can be delivered without exposing
    // the shared original. The save RPC rejects a concurrent review change.
    const { pages, readRange } = await loadPaperPageRanges({ ...access, storagePath: batch.storagePath, sha256: batch.sha256 }, pageOrdinals)
    await validateIndexedPaperPages(pages, readRange, chosen.map(page => page.code))
    if (context.batches.length > 1 && !request.confirmOverlap) {
      const index = await getPaperGradingIndex(access)
      if (projectPaperGradingDrafts(index).overlaps.includes([access.batchId, access.form, access.booklet].join(':'))) {
        throw new ApiError(409, 'Another batch also contains this student or booklet. Open Review scans and approve the intended copy individually.')
      }
      batchVersions = Object.fromEntries(index.batches.map(b => [b.id, b.version]))
    }
    witness = { studentId: booklet.studentId, pageOrdinals, roster: context.roster.map(({ id, name }) => ({ id, name })) }
  }

  const result = paperBookletImportedSchema.safeParse(await command(access, 'import', {
    batchId: access.batchId, form: access.form, booklet: access.booklet, batchVersions,
    submission: { studentId: request.studentId, version: request.version, answers, witness },
  }))
  if (!result.success || result.data.studentId !== request.studentId) throw new ApiError(503, 'The saved booklet could not be verified. Please try again.')
  return result.data
}
