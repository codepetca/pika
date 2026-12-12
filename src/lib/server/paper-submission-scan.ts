import { isDeepStrictEqual } from 'node:util'
import { NextResponse } from 'next/server'
import type { z } from 'zod'
import { ApiError } from '@/lib/api-error'
import { requireRole } from '@/lib/auth'
import { authorizeSharedTestDetailReadActor } from '@/lib/server/contextual-test-detail-read'
import { paperScanPdfResponse } from '@/lib/server/paper-scan-response'
import { loadPaperPageRanges } from '@/lib/server/paper-scan-page-ranges'
import { buildIndexedPaperSubmissionPdf, buildPaperSubmissionPdf } from '@/lib/server/paper-submission-pdf'
import { getServiceRoleClient } from '@/lib/supabase'
import { paperSubmissionBindingSchema, paperSubmissionQuerySchema } from '@/lib/validations/paper-submission-scan'

type ScanAudience = 'student' | 'teacher'

export async function authorizePaperScanActor(audience: ScanAudience) {
  const actor = await authorizeSharedTestDetailReadActor()
  const actorId = actor.mode === 'shared' ? actor.user.id : (await requireRole(audience)).id
  return { actorId, actorMode: actor.mode }
}

export async function servePaperSubmissionScan(input: {
  audience: ScanAudience
  actorMode: 'shared' | 'existing'
  actorId: string
  testId: string
  studentId: string
  query: z.infer<typeof paperSubmissionQuerySchema>
}) {
  const { audience, actorMode, actorId, testId, studentId, query } = input
  if ((audience === 'student' && actorId !== studentId) ||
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
    const parsed = paperSubmissionBindingSchema.safeParse(data)
    if (!parsed.success) throw new ApiError(503, 'Unable to verify the scan right now.')
    return parsed.data
  }

  const original = await binding()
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
  const pdf = pages.some(page => !page)
    ? await buildPaperSubmissionPdf(await readVerifiedSource(), ordinals)
    : await buildIndexedPaperSubmissionPdf(pages, readRange)
  // Return, roster, ownership or attempt bindings may change while decoding a scan.
  if (!isDeepStrictEqual(await binding(), original)) throw new ApiError(409, 'Scan access changed. Reload before viewing.')
  return paperScanPdfResponse(pdf)
}
