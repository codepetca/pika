import { withErrorHandler } from '@/lib/api-handler'
import { getServiceRoleClient } from '@/lib/supabase'
import { authorizePaperTestActor } from '@/lib/server/paper-test-source'
import { PAPER_SCAN_BUCKET, getPaperScanBatch } from '@/lib/server/paper-scan-store'
import { buildPrivateStorageRedirect } from '@/lib/server/direct-storage-delivery'
import { paperScanBatchParamsSchema } from '@/lib/validations/paper-scan'

export const dynamic = 'force-dynamic'

export const GET = withErrorHandler('ViewPaperScanFile', async (_request, context) => {
  const actor = await authorizePaperTestActor()
  const { id: testId, batchId } = paperScanBatchParamsSchema.parse(await context.params)
  const supabase = getServiceRoleClient()
  const batch = await getPaperScanBatch({ supabase, testId, batchId, ...actor })
  return buildPrivateStorageRedirect({ supabase, bucket: PAPER_SCAN_BUCKET, path: batch.storagePath })
}, { cacheControl: 'private, no-store' })
