import { NextResponse } from 'next/server'
import { ApiError, withErrorHandler } from '@/lib/api-handler'
import { getServiceRoleClient } from '@/lib/supabase'
import { authorizePaperTestActor } from '@/lib/server/paper-test-source'
import { PAPER_SCAN_BUCKET, getPaperScanBatch } from '@/lib/server/paper-scan-store'
import { buildPrivateStorageRedirect } from '@/lib/server/direct-storage-delivery'
import { loadPaperPageRanges } from '@/lib/server/paper-scan-page-ranges'
import { buildIndexedPaperSubmissionPdf } from '@/lib/server/paper-submission-pdf'
import { paperScanPdfResponse } from '@/lib/server/paper-scan-response'
import { paperScanBatchParamsSchema, paperScanFileQuerySchema } from '@/lib/validations/paper-scan'

export const dynamic = 'force-dynamic'

export const GET = withErrorHandler('ViewPaperScanFile', async (request, context) => {
  const actor = await authorizePaperTestActor()
  const { id: testId, batchId } = paperScanBatchParamsSchema.parse(await context.params)
  const supabase = getServiceRoleClient()
  const { page } = paperScanFileQuerySchema.parse(Object.fromEntries(request.nextUrl.searchParams))
  const access = { supabase, testId, batchId, ...actor }
  const batch = await getPaperScanBatch(access)
  if (page === undefined) {
    return buildPrivateStorageRedirect({ supabase, bucket: PAPER_SCAN_BUCKET, path: batch.storagePath })
  }
  if (page > batch.pageCount) throw new ApiError(404, 'Scan page unavailable.')
  const { pages, readRange } = await loadPaperPageRanges({
    supabase, testId, storagePath: batch.storagePath, sha256: batch.sha256,
  }, [page])
  let pdf: Uint8Array
  try {
    pdf = await buildIndexedPaperSubmissionPdf(pages, readRange)
  } catch (error) {
    if (!(error instanceof ApiError) || error.statusCode !== 422) throw error
    return new NextResponse('This page requires the original PDF. In Scan answer sheets, choose “View scanned PDF”.', { status: 422 })
  }
  const latest = await getPaperScanBatch(access)
  if (latest.storagePath !== batch.storagePath || latest.sha256 !== batch.sha256) {
    throw new ApiError(409, 'The scan changed. Reload the review.')
  }
  return paperScanPdfResponse(pdf)
}, { cacheControl: 'private, no-store' })
