import { createHash, randomUUID } from 'node:crypto'
import { isDeepStrictEqual } from 'node:util'
import { z } from 'zod'
import { ApiError } from '@/lib/api-error'
import {
  getTestOpenResponseGradingModel,
  getTestOpenResponseReferenceFallbackModel,
  resolveReusableTestOpenResponseReferenceAnswers,
} from '@/lib/ai-test-grading'
import { buildPaperScanReview } from '@/lib/paper-scan'
import { getPaperScanBatch, getPaperScanContext, type PaperScanAccess, type PaperScanContext } from '@/lib/server/paper-scan-store'
import { readWritingCrops, writingRegions, type WritingPageReuse } from '@/lib/server/paper-writing-crops'
import { PaperPageCodeConflict } from '@/lib/server/paper-submission-pdf'
import { observePaperUsage } from '@/lib/server/paper-usage-windows'
import { isPaperWritingAiEnabled } from '@/lib/server/paper-writing-enabled'
import {
  PAPER_PROVISIONAL_REASON, PAPER_WRITING_GRADER_VERSION, PYTHON_LOOP_REASON,
  PYTHON_WRITING_GRADER_VERSION, canRetryPythonLoop, suggestPaperWriting,
} from '@/lib/server/paper-writing-grader'
import { paperWritingExamples, writingLanguage } from '@/lib/server/paper-writing-materials'
import type { PaperWritingInput, PaperWritingRequest } from '@/lib/validations/paper-test-import'
import type { Json } from '@/types/database.generated'

type Access = PaperScanAccess & { batchId: string; form: string; booklet: number }
const sourceSchema = z.object({
  classroomId: z.string().uuid(), testTitle: z.string().max(500),
  questionText: z.string().max(20000), maxPoints: z.number().positive(),
  answerKey: z.string().nullable(), sampleSolution: z.string().nullable(),
  responseMonospace: z.boolean(), responseMaxChars: z.number().int().nullable(),
  regions: writingRegions,
}).strict()
const boundedText = (max: number) => z.string().max(max).refine(s => !s.includes('\0'))
const draftSchema = z.object({
  responseText: boundedText(5000), score: z.number().positive().nullable(),
  feedback: boundedText(10000), reason: boundedText(500).nullable(),
  provenance: z.object({ readerModel: boundedText(128), gradingModel: boundedText(128).nullable() }).strict().optional(),
  retryable: z.boolean().optional(),
}).strict()

function stale() {
  return new ApiError(409, 'The booklet or student match changed. Reopen the batch before reading the writing.')
}

async function resolveWriting(access: Access, input: PaperWritingInput) {
  if (input.cacheOnly) access = { ...access, gradingRead: true }
  const [context, batch] = await Promise.all([getPaperScanContext(access), getPaperScanBatch(access)])
  const booklet = buildPaperScanReview(batch, context).booklets.find(
    b => b.form === access.form && b.booklet === access.booklet,
  )
  if (!booklet?.ready || booklet.imported || booklet.studentId !== input.studentId || batch.version !== input.version) throw stale()
  return { batch, booklet, roster: context.roster }
}

type Roster = PaperScanContext['roster']

// Older fingerprints included every enrolled student in UUID order. Reconstruct
// only bounded candidates for hashing, never for matching or authorization.
async function previousRosters(access: Access, classroomId: string, createdAt: string, roster: Roster) {
  const { data, error } = await access.supabase.from('classroom_roster')
    .select(`
      removed_student_id,
      student:users!classroom_roster_removed_student_id_fkey(
        profile:student_profiles!student_profiles_user_id_fkey(first_name,last_name)
      )
    `)
    .eq('classroom_id', classroomId).gt('removed_at', createdAt)
    .order('removed_at', { ascending: false }).limit(3)
  if (error || !data) throw new ApiError(503, 'Could not check earlier readings. Try again shortly.')
  const candidates: Roster[] = []
  let prior = roster
  for (const row of data) {
    const id = row.removed_student_id
    const profile = row.student?.profile
    const name = [profile?.first_name, profile?.last_name].join(' ').trim().replace(/\s+/g, ' ')
    if (!id || !name || prior.some(student => student.id === id)) break
    prior = [...prior, { id, name }].sort((a, b) => a.id < b.id ? -1 : a.id > b.id ? 1 : 0)
    candidates.push(prior)
  }
  return candidates
}

type WritingContext = Awaited<ReturnType<typeof resolveWriting>>

async function reauthorize(access: Access, input: PaperWritingInput, current: WritingContext) {
  const latest = await resolveWriting(access, input)
  if (latest.batch.sha256 !== current.batch.sha256 || latest.batch.storagePath !== current.batch.storagePath ||
      !isDeepStrictEqual(latest.booklet, current.booklet) || !isDeepStrictEqual(latest.roster, current.roster)) throw stale()
}

export async function reviewPaperWriting(access: Access, input: PaperWritingInput) {
  if (!isPaperWritingAiEnabled()) throw new ApiError(403, 'Handwriting suggestions are disabled.')
  const current = await resolveWriting(access, input)
  if ('questionId' in input) {
    const result = await reviewAnswer(access, input, current)
    if (input.cacheOnly) await reauthorize(access, input, current)
    return result
  }

  const { studentId, version, questionIds } = input
  const reuse: WritingPageReuse = {}
  const readings = []
  let bytes = 0
  for (const questionId of questionIds) {
    // The RPC still authorizes each issued question and checks its snapshot.
    // Only the outer request releases results, after one final binding check.
    const result = await reviewAnswer(access, { studentId, version, questionId, cacheOnly: true }, current, reuse)
      .catch(error => {
        // A conflicting QR on a continuation sheet invalidates that answer.
        // Other 409s (binding, version or range integrity) invalidate the batch.
        if (error instanceof PaperPageCodeConflict) return { error: error.message }
        if (error instanceof ApiError && [422, 503].includes(error.statusCode)) return { error: error.message }
        throw error
      })
    const entry = { questionId, result }
    bytes += Buffer.byteLength(JSON.stringify(entry))
    if (bytes > 4_000_000) throw new ApiError(413, 'Load these readings individually.')
    readings.push(entry)
  }
  await reauthorize(access, input, current)
  return { readings }
}

async function reviewAnswer(access: Access, input: PaperWritingRequest, current: WritingContext, reuse?: WritingPageReuse) {
  const { supabase, testId, batchId, actorId, actorMode, form, booklet } = access
  const { studentId, version, questionId } = input
  async function command(operation: 'source'|'lookup'|'claim'|'release'|'finish', payload: Json = {}) {
    const {data, error} = await supabase.rpc('paper_writing_review_v1', {
      p_actor_id: actorId, p_actor_mode: actorMode, p_test_id: testId, p_batch_id: batchId,
      p_form_code: form, p_booklet: booklet, p_student_id: studentId, p_version: version,
      p_question_id: questionId, p_operation: operation, p_input: payload,
    })
    if (error?.code === 'PT403') throw new ApiError(403, 'You no longer have access to this Test.')
    if (error?.code === 'PT404') throw new ApiError(404, 'Booklet unavailable.')
    if (error?.message === 'paper_writing_busy') throw new ApiError(409, 'This answer is already being read. Try again shortly.')
    if (error?.code === 'PT409') throw stale()
    if (error) throw new ApiError(503, 'Handwriting review is unavailable. Retry or enter this answer manually.')
    return data
  }

  const source = sourceSchema.safeParse(await command('source'))
  if (!source.success) throw new ApiError(422, 'Check this answer on the scanned page and enter it manually.')
  const snapshot = source.data
  const { classroomId, regions, ...question } = snapshot
  const { images, adjustedCrop } = await readWritingCrops(access, current.batch, current.booklet, regions, { indexedOnly: !!input.cacheOnly, reuse })
  const language = writingLanguage([question.questionText,question.sampleSolution,question.testTitle].join('\n'))
  const model = getTestOpenResponseGradingModel()
  let referenceAnswers: string[] | null = null
  if (!question.answerKey?.trim()) {
    // Use the online adapter's cache validation. No references for another
    // prompt, point value, model, or Test can serve as a marking basis.
    const { data, error } = await supabase.from('test_questions')
      .select('ai_reference_cache_key, ai_reference_cache_answers, ai_reference_cache_model')
      .eq('test_id', testId).eq('id', questionId).maybeSingle()
    if (error) throw new ApiError(503,'Could not check grading references. Retry or enter the mark manually.')
    referenceAnswers = resolveReusableTestOpenResponseReferenceAnswers({
      testTitle: question.testTitle, questionText: question.questionText,
      maxPoints: question.maxPoints, isCodingQuestion: question.responseMonospace,
      model, fallbackModel: getTestOpenResponseReferenceFallbackModel(),
      cacheKey: data?.ai_reference_cache_key, cacheAnswers: data?.ai_reference_cache_answers,
      cacheModel: data?.ai_reference_cache_model,
    }).referenceAnswers
  }
  const examples = paperWritingExamples(language, question)
  function cacheKey(graderVersion: string, identity: Roster | { matchedStudent: { id: string; name: string } }) {
    const hash = createHash('sha256').update(JSON.stringify([
      graderVersion, model, referenceAnswers, language,
      actorId, actorMode, testId, batchId, form, booklet, studentId, version, questionId,
      current.batch.sha256, current.booklet.pages, identity, snapshot,
    ]))
    if (examples) hash.update(JSON.stringify(['paper-examples-v1', examples]))
    for (const image of images) hash.update(image)
    return { fingerprint: hash.digest('hex'), lease: randomUUID(), snapshot }
  }
  type Key = ReturnType<typeof cacheKey>

  function verifyDraft(result: unknown) {
    const parsed = draftSchema.safeParse(result)
    if (!parsed.success) throw new ApiError(503,'Review this answer manually. Its suggested mark could not be verified.')
    const { responseText, score, feedback, reason, retryable } = parsed.data
    const reviewReason = reason === null || reason === PAPER_PROVISIONAL_REASON ||
      (language === 'python' && question.responseMonospace && reason === PYTHON_LOOP_REASON)
    if (score !== null && (score > question.maxPoints || !reviewReason ||
        retryable || !responseText.trim() || responseText.length > (question.responseMaxChars ?? 5000) || !feedback.trim())) {
      throw new ApiError(503,'Review this answer manually. Its suggested mark could not be verified.')
    }
    return parsed.data
  }

  const cropImages = () => images.map(image => 'data:image/png;base64,' + image.toString('base64'))
  function renderDraft({ responseText, score, feedback, reason, retryable }: z.infer<typeof draftSchema>) {
    // Keep the stored reason canonical. The displayed image omits the
    // disputed edge, so the teacher needs the original page as well.
    const guidance = adjustedCrop
      ? 'The top edge was trimmed. Check the full scanned page.' + (reason ? ' ' + reason : '')
      : reason
    return { responseText, score, feedback, reason: guidance, retryable, images: cropImages() }
  }

  // A classmate joining or leaving (including a display-label change for
  // duplicate names) cannot change the identity of an already matched answer.
  const student = current.roster.find(entry => entry.id === studentId)
  if (!student) throw stale()
  // Keep this distinct from a legacy roster containing just one student.
  const identity = { matchedStudent: { id: student.id, name: student.name } }
  const python = language === 'python' && question.responseMonospace
  const key = cacheKey(python ? PYTHON_WRITING_GRADER_VERSION : PAPER_WRITING_GRADER_VERSION, identity)
  const leases: Key[] = []
  async function read(candidate: Key) {
    const lookupOnly = !!input.cacheOnly
    const result = z.union([
      lookupOnly ? z.object({ missing:z.literal(true) }).strict() : z.object({ claimed:z.literal(true) }).strict(),
      z.object({ suggestion:draftSchema }).strict(),
    ]).safeParse(await command(lookupOnly ? 'lookup' : 'claim', candidate))
    if (!result.success) throw stale()
    if ('suggestion' in result.data) return result.data.suggestion
    if (!lookupOnly) leases.push(candidate)
    return null
  }

  async function legacyDraft(roster: Roster) {
    const draft = await read(cacheKey('paper-writing-v4', roster))
    if (draft) return draft
    // An unscored v3 hold still blocks older marks. Only a true miss
    // (undefined) permits searching another roster.
    const prior = await read(cacheKey('paper-writing-v3', roster))
    if (prior) return prior.score === null ? null : prior
    return undefined
  }

  async function previousDraft() {
    if (python) {
      const prior = await read(cacheKey('paper-writing-v5', identity))
      if (prior) return prior
    }
    const recent = await read(cacheKey('paper-writing-v4', identity)) ?? await legacyDraft(current.roster)
    if (recent !== undefined) return recent
    for (const roster of await previousRosters(access, classroomId, current.batch.createdAt, current.roster)) {
      const draft = await legacyDraft(roster)
      if (draft !== undefined) return draft
    }
    return null
  }

  try {
    const cached = await read(key)
    // Retry only earlier holds affected by this reader change. A historical
    // positive (including a provisional) or blank stays intact.
    const v6 = !cached && python ? await read(cacheKey('paper-writing-v6', identity)) : null
    const previous = cached ? null : v6 ?? await previousDraft()
    let reusable = cached ?? previous
    if (!cached && reusable?.score === null && question.responseMonospace && language !== 'other' &&
        (!v6 || canRetryPythonLoop(question, v6.responseText)) &&
        (reusable.reason === 'Some writing is unclear. Compare the draft with the scan.' ||
         reusable.reason === 'The two reads differ. Check the transcription.' ||
         (!v6 && language === 'python' && /\bdigits?\b/i.test(question.questionText) &&
          reusable.reason === 'Privacy filtering changes the transcription. Read the scan and enter a mark.'))) {
      // Opening a student keeps the old transcription available and enables
      // the existing explicit retry control. Never call providers on open.
      reusable = input.cacheOnly ? { ...reusable, retryable: true } : null
    }
    if (input.cacheOnly) {
      if (reusable) return renderDraft(verifyDraft(reusable))
      if (adjustedCrop) return renderDraft({
        responseText: '', score: null, feedback: '', retryable: true,
        reason: 'No saved reading. Grade by hand or read the writing.',
      })
      return { uncached: true as const, images: cropImages() }
    }
    // Compatibility checks can take several round trips. Check the live
    // assignment again before starting a new provider request.
    if (!reusable) {
      await observePaperUsage(supabase, {
        testId, batchId, version, fingerprint: key.fingerprint, lease: key.lease,
      })
      await reauthorize(access, input, current)
    }
    const result = reusable ??
      await suggestPaperWriting({ images, adjustedCrop, language, question: { ...question, referenceAnswers }, classroomId, supabase })
    let draft = verifyDraft(result)
    // A failed reread must not replace a useful transcription with empty
    // text. Keep its origin and the new hold, never a score or feedback.
    if (!reusable && previous?.score === null && previous.responseText.trim() &&
        draft.score === null && !draft.responseText.trim() && draft.reason) {
      draft = verifyDraft({
        ...draft, responseText: previous.responseText, feedback: '', provenance: previous.provenance,
        reason: 'Showing the earlier reading. ' + draft.reason,
      })
    }
    // Reauthorize after the long-running reads, including on cache hits.
    await reauthorize(access, input, current)
    if (!cached && !draft.retryable) {
      const saved = await command('finish',{...key,suggestion:draft})
      if (!z.object({ saved:z.literal(true) }).safeParse(saved).success) throw stale()
      leases.shift() // The stable key was claimed first and is now saved.
    }
    return renderDraft(draft)
  } finally {
    // A lost worker's lease also expires at the DB. Never discard a newer claim.
    for (const lease of leases.reverse()) await command('release', lease).catch(() => undefined)
  }
}
