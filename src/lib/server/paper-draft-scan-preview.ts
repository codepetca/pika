import { createHash } from 'node:crypto'
import { isDeepStrictEqual } from 'node:util'
import { NextResponse } from 'next/server'
import { z } from 'zod'
import { ApiError } from '@/lib/api-error'
import { readPaperBubbles } from '@/lib/paper-bubble-read'
import { buildPaperScanReview } from '@/lib/paper-scan'
import type { PaperQrObservation } from '@/lib/paper-scan-read'
import { expectedPageCode, getPrintedGrids, serializePaperGrid } from '@/lib/server/paper-grid-read'
import { loadPaperPageRanges } from '@/lib/server/paper-scan-page-ranges'
import { getPaperScanBatch, getPaperScanContext, type PaperScanAccess } from '@/lib/server/paper-scan-store'
import { buildStudentScanImage } from '@/lib/server/paper-submission-pdf'
import { authorizePaperTestActor } from '@/lib/server/paper-test-source'
import { getTodayInToronto } from '@/lib/timezone'
import { paperScanFileQuerySchema } from '@/lib/validations/paper-scan'
import { paperBookletImportSchema, paperBookletQuestionsSchema } from '@/lib/validations/paper-test-import'

export const paperDraftPreviewQuerySchema = paperScanFileQuerySchema.required().extend({
  studentId: paperBookletImportSchema.shape.studentId,
  version: z.string().regex(/^[1-9]\d{0,9}$/).transform(Number).pipe(paperBookletImportSchema.shape.version),
})

type Access = PaperScanAccess & { batchId: string; form: string; booklet: number }
type Query = z.infer<typeof paperDraftPreviewQuerySchema>
const reviewSchema = paperBookletQuestionsSchema.pick({ imported: true }).strip()

function stale() {
  return new ApiError(409, 'Scan access changed. Reload before viewing.')
}

// Batch receipts only cover this upload. Check the issued copy across *all*
// batches, including copies whose original scan has already been retired.
async function checkUnimported(access: Access) {
  const { data, error } = await access.supabase.rpc('paper_test_booklet_import_v1', {
    p_actor_id: access.actorId, p_actor_mode: access.actorMode, p_test_id: access.testId,
    p_batch_id: access.batchId, p_form_code: access.form, p_booklet: access.booklet,
    p_operation: 'review', p_input: {},
  })
  if (error?.code === 'PT403') throw new ApiError(403, 'Scan unavailable.')
  if (error?.code === 'PT404') throw new ApiError(404, 'Booklet unavailable.')
  if (error?.code === 'PT409') throw stale()
  const result = reviewSchema.safeParse(data)
  if (error || !result.success) throw new ApiError(503, 'Unable to verify the scan right now.')
  if (result.data.imported) throw stale()
}

async function binding(access: Access, query: Query) {
  const [context, batch] = await Promise.all([
    getPaperScanContext(access), getPaperScanBatch(access), checkUnimported(access),
  ])
  const booklet = buildPaperScanReview(batch, context).booklets.find(
    item => item.form === access.form && item.booklet === access.booklet,
  )
  const student = context.roster.find(row => row.id === query.studentId)
  if (!student || !booklet?.ready || booklet.imported || booklet.studentId !== query.studentId ||
      batch.version !== query.version) throw stale()
  // Mirror the ordered, non-missing page list that import saves. A gap in
  // printed page numbers must never change the code checked against the pixels.
  const sheet = booklet.pages.filter(page => page.selected !== null)[query.page - 1]
  if (!sheet?.selected) throw new ApiError(404, 'Scan page unavailable.')
  return {
    booklet, roster: context.roster, name: student.name.trim() || 'Student',
    ordinal: sheet.selected, code: expectedPageCode(booklet, sheet.page),
    storagePath: batch.storagePath, sha256: batch.sha256,
  }
}

async function gridHeader(access: Access, observation: PaperQrObservation) {
  const grids = await getPrintedGrids(access.supabase, access.testId, access.form, access.booklet)
  const grid = grids?.get(observation.barcode)
  if (!grid) return null
  const rows = readPaperBubbles(observation.pixels, grid, observation.corners)
  return rows ? serializePaperGrid(rows) : null
}

export async function servePaperDraftPreview(access: Access, query: Query) {
  access = { ...access, gradingRead: true }
  const original = await binding(access, query)
  const { supabase, testId, batchId, form, booklet } = access
  const { storagePath, sha256, ordinal, code } = original
  const { pages, readRange } = await loadPaperPageRanges(
    { supabase, testId, storagePath, sha256 }, [ordinal], { indexedOnly: true },
  )
  const page = pages[0]
  if (!page) throw new ApiError(422, 'This scan page is unavailable for preview.')
  const reference = createHash('sha256')
    .update(JSON.stringify(['draft', testId, batchId, form, booklet, query.studentId, query.version]))
    .digest('hex').slice(0, 8).toUpperCase()
  let observation: PaperQrObservation | undefined
  const image = await buildStudentScanImage(
    { page, readRange, expectedCode: code },
    `${original.name} · ${getTodayInToronto()} · ${reference}`,
    value => { observation = value },
  )
  const grid = observation ? await gridHeader(access, observation).catch(() => null) : null

  const actor = await authorizePaperTestActor()
  if (actor.actorId !== access.actorId || actor.actorMode !== access.actorMode ||
      !isDeepStrictEqual(await binding(access, query), original)) throw stale()
  return new NextResponse(Uint8Array.from(image), { headers: {
    'Content-Type': 'image/jpeg',
    ...(grid ? { 'X-Pika-Grid': grid } : {}),
    'Cross-Origin-Resource-Policy': 'same-origin',
    'X-Content-Type-Options': 'nosniff',
  } })
}
