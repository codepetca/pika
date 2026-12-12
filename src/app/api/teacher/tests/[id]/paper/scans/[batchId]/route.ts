import { NextResponse } from 'next/server'
import { withErrorHandler } from '@/lib/api-handler'
import { getServiceRoleClient } from '@/lib/supabase'
import { authorizePaperTestActor } from '@/lib/server/paper-test-source'
import { deletePaperScanBatch } from '@/lib/server/paper-scan-store'
import { loadPaperScanReview, resolvePaperScan } from '@/lib/server/paper-scan-intake'
import { paperScanBatchParamsSchema, paperScanPatchSchema, removePaperScanSchema } from '@/lib/validations/paper-scan'
import { readContextualTestOwnerBody, TEST_OWNER_WORKFLOW_DEADLINE_MS } from '@/lib/validations/contextual-test-owner-workflow'

export const dynamic = 'force-dynamic'
const privateResponse = { cacheControl: 'private, no-store' }

export const GET = withErrorHandler('ReadPaperScan', async (_request, context) => {
  const actor = await authorizePaperTestActor()
  const { id: testId, batchId } = paperScanBatchParamsSchema.parse(await context.params)
  return NextResponse.json(await loadPaperScanReview({ supabase: getServiceRoleClient(), testId, batchId, ...actor }))
}, privateResponse)

export const PATCH = withErrorHandler('ResolvePaperScan', async (request, context) => {
  const actor = await authorizePaperTestActor()
  const { id: testId, batchId } = paperScanBatchParamsSchema.parse(await context.params)
  const body = paperScanPatchSchema.parse(await readContextualTestOwnerBody(request, Date.now() + TEST_OWNER_WORKFLOW_DEADLINE_MS))
  return NextResponse.json(await resolvePaperScan({ supabase: getServiceRoleClient(), testId, batchId, ...actor }, body))
}, privateResponse)

export const DELETE = withErrorHandler('RemovePaperScan', async (request, context) => {
  const actor = await authorizePaperTestActor()
  const { id: testId, batchId } = paperScanBatchParamsSchema.parse(await context.params)
  const { retireImported } = removePaperScanSchema.parse({ retireImported: request.nextUrl.searchParams.get('retireImported') })
  return NextResponse.json(await deletePaperScanBatch({ supabase: getServiceRoleClient(), testId, batchId, ...actor }, retireImported === 'true'))
}, privateResponse)
