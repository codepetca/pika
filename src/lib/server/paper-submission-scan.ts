import { createHash } from 'node:crypto'
import { getTodayInToronto } from '@/lib/timezone'
import { isDeepStrictEqual } from 'node:util'
import { NextResponse } from 'next/server'
import { z } from 'zod'
import { ApiError } from '@/lib/api-error'
import { requireRole } from '@/lib/auth'
import { authorizeSharedTestDetailReadActor } from '@/lib/server/contextual-test-detail-read'
import { paperScanPdfResponse } from '@/lib/server/paper-scan-response'
import { loadPaperPageRanges } from '@/lib/server/paper-scan-page-ranges'
import { buildIndexedPaperSubmissionPdf, buildPaperSubmissionPdf, buildStudentScanImage } from '@/lib/server/paper-submission-pdf'
import { returnedGridHeader } from '@/lib/server/paper-grid-read'
import type { PaperQrObservation } from '@/lib/paper-scan-read'
import { getServiceRoleClient } from '@/lib/supabase'
import { printedQuestions, paperSubmissionBindingSchema, paperSubmissionQuerySchema, reviewedStudentScanBindingSchema } from '@/lib/validations/paper-submission-scan'

type ScanAudience = 'student' | 'teacher'

export async function authorizePaperScanActor(audience: ScanAudience) {
  const actor = await authorizeSharedTestDetailReadActor()
  const actorId = actor.mode === 'shared' ? actor.user.id : (await requireRole(audience)).id
  return { actorId, actorMode: actor.mode }
}

export async function servePaperSubmissionScan(input: {
  audience: ScanAudience
  viewer?: boolean
  expectedAttempt?: string | null
  responseSet?: string | null
  actorMode: 'shared' | 'existing'
  actorId: string
  testId: string
  studentId: string
  query: z.infer<typeof paperSubmissionQuerySchema>
}) {
  const { audience, actorMode, actorId, testId, studentId, query } = input
  if ((audience === 'student' && (actorId !== studentId || (!query.metadata && !query.page))) ||
      (query.studentId !== undefined && query.studentId !== studentId)) {
    throw new ApiError(403, 'Scan unavailable')
  }
  const db = getServiceRoleClient()
  const binding = async () => {
    const { data, error } = await db.rpc('paper_test_submission_scan_v1', {
      p_actor_id: actorId, p_actor_mode: actorMode, p_audience: audience,
      p_test_id: testId, p_student_id: studentId,
    })
    if (error) {
      if (error.code === 'PT403') throw new ApiError(403, 'Scan unavailable')
      if (error.code === 'PT409') throw new ApiError(409, 'Classroom maintenance in progress.')
      throw new ApiError(503, 'Unable to verify the scan right now.')
    }
    const schema = audience === 'student' ? reviewedStudentScanBindingSchema : paperSubmissionBindingSchema
    const parsed = schema.safeParse(data)
    if (!parsed.success) throw new ApiError(503, 'Unable to verify the scan right now.')
    return parsed.data
  }

  if (query.metadata && audience === 'teacher' && input.viewer) {
    const { data, error } = await db.rpc('paper_scan_intake_v1', {
      p_actor_id: actorId, p_actor_mode: actorMode, p_test_id: testId, p_operation: 'teacher_labels',
      p_input: { studentId, ...(input.responseSet != null ? { responseSet: input.responseSet } : {}) },
    })
    if (error?.code === 'PT403') throw new ApiError(403, 'Scan unavailable')
    if (error?.code === 'PT409' && error.message === 'paper_results_changed') {
      return NextResponse.json({ changed: true }, { status: 409, headers: { 'Cache-Control': 'private, no-store' } })
    }
    if (error?.code === 'PT409') throw new ApiError(409, 'Reload this scan.')
    const result = z.discriminatedUnion('paper', [
      z.object({ paper: z.literal(false) }).strict(),
      z.object({ paper: z.literal(true), attempt_id: z.string().uuid(), page_count: z.number().int().min(0).max(600), questions: printedQuestions }).strict(),
    ]).safeParse(data)
    if (error || !result.success) throw new ApiError(503, 'Printed questions unavailable.')
    if (!result.data.paper) return NextResponse.json({ paper_scan: null })
    const { page_count, questions } = result.data
    if (!page_count) return NextResponse.json({ paper_scan: null, printed_questions: questions })
    const url = `/api/teacher/tests/${testId}/students/${studentId}/paper?attemptId=${result.data.attempt_id}`
    return NextResponse.json({ paper_scan: { url, page_count, questions } })
  }
  const original = await binding()
  if (input.expectedAttempt != null && original?.attemptId !== input.expectedAttempt) {
    throw new ApiError(409, 'This submission changed. Reload the results.')
  }
  if (query.metadata) {
    const url = audience === 'teacher'
      ? `/api/teacher/tests/${testId}/students/${studentId}/paper`
      : `/api/student/tests/${testId}/paper?studentId=${studentId}`
    return NextResponse.json({ paper_scan: original ? { url, page_count: original.pageOrdinals.length } : null })
  }
  if (!original || (query.page && query.page > original.pageOrdinals.length)) {
    throw new ApiError(404, 'Scan unavailable')
  }
  const ordinals = query.page ? [original.pageOrdinals[query.page - 1]] : original.pageOrdinals
  const { pages, readRange, readVerifiedSource } = await loadPaperPageRanges({ supabase: db, testId, storagePath: original.storagePath, sha256: original.sha256 }, ordinals)
  let response: NextResponse
  if (audience === 'student' || (input.viewer && query.page)) {
    const { data, error } = await db.from('student_profiles').select('first_name, last_name')
      .eq('user_id', studentId).maybeSingle()
    if (error) throw new ApiError(503, 'Unable to prepare the scan right now.')
    const name = [data?.first_name, data?.last_name].filter(Boolean).join(' ').trim() || 'Student'
    const reference = createHash('sha256').update(original.attemptId).digest('hex').slice(0, 8).toUpperCase()
    let observation: PaperQrObservation | undefined
    const image = await buildStudentScanImage(
      pages[0] ? { page: pages[0], readRange } : { bytes: await readVerifiedSource(), ordinal: ordinals[0] },
      `${name} · ${getTodayInToronto()} · ${reference}`,
      value => { observation = value },
    )
    const grid = observation
      ? await returnedGridHeader(db, testId, original.attemptId, observation).catch(() => null)
      : null
    response = new NextResponse(Uint8Array.from(image), { headers: {
      'Content-Type': 'image/jpeg',
      ...(grid ? { 'X-Pika-Grid': grid } : {}),
      'Cross-Origin-Resource-Policy': 'same-origin',
      'X-Content-Type-Options': 'nosniff',
    } })
  } else {
    const pdf = pages.some(page => !page)
      ? await buildPaperSubmissionPdf(await readVerifiedSource(), ordinals)
      : await buildIndexedPaperSubmissionPdf(pages, readRange)
    response = paperScanPdfResponse(pdf)
  }
  // Return, roster, ownership or attempt bindings may change while decoding a scan.
  if (!isDeepStrictEqual(await binding(), original)) throw new ApiError(409, 'Scan access changed. Reload before viewing.')
  return response
}
