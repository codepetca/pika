import { ApiError, withErrorHandler } from '@/lib/api-handler'
import { paperDraftPreviewQuerySchema, servePaperDraftPreview } from '@/lib/server/paper-draft-scan-preview'
import { authorizePaperTestActor } from '@/lib/server/paper-test-source'
import { getServiceRoleClient } from '@/lib/supabase'
import { paperBookletParamsSchema } from '@/lib/validations/paper-test-import'

export const dynamic = 'force-dynamic'

export const GET = withErrorHandler('TeacherPaperDraftPreview', async (request, context) => {
  const actor = await authorizePaperTestActor()
  if (request.headers.get('X-Pika-Scan-Viewer') !== '1') throw new ApiError(403, 'Scan unavailable.')
  const { id: testId, batchId, booklet } = paperBookletParamsSchema.parse(await context.params)
  const params = request.nextUrl.searchParams
  if (new Set(params.keys()).size !== params.size) throw new ApiError(400, 'Duplicate preview parameters.')
  const query = paperDraftPreviewQuerySchema.parse(Object.fromEntries(params))
  return servePaperDraftPreview({ supabase: getServiceRoleClient(), testId, batchId, ...booklet, ...actor }, query)
}, { cacheControl: 'private, no-store' })
