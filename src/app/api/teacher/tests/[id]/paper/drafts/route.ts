import { NextResponse } from 'next/server'
import { withErrorHandler } from '@/lib/api-handler'
import { getServiceRoleClient } from '@/lib/supabase'
import { authorizePaperTestActor } from '@/lib/server/paper-test-source'
import { listPaperGradingDrafts } from '@/lib/server/paper-grading-drafts'
import { paperScanTestParamsSchema } from '@/lib/validations/paper-scan'

export const dynamic = 'force-dynamic'

export const GET = withErrorHandler('ListPaperGradingDrafts', async (_request, context) => {
  const actor = await authorizePaperTestActor()
  const { id: testId } = paperScanTestParamsSchema.parse(await context.params)
  return NextResponse.json(await listPaperGradingDrafts({ supabase: getServiceRoleClient(), testId, ...actor }))
}, { cacheControl: 'private, no-store' })
