import { isPaperWritingAiEnabled } from '@/lib/server/paper-writing-enabled'
import { NextResponse } from 'next/server'
import { withErrorHandler } from '@/lib/api-handler'
import { getServiceRoleClient } from '@/lib/supabase'
import { authorizePaperTestActor } from '@/lib/server/paper-test-source'
import { getPaperScanContext } from '@/lib/server/paper-scan-store'
import { acceptPaperScan, preparePaperScan } from '@/lib/server/paper-scan-intake'
import { paperScanTestParamsSchema, paperScanUploadSchema } from '@/lib/validations/paper-scan'
import { readContextualTestOwnerBody, TEST_OWNER_WORKFLOW_DEADLINE_MS } from '@/lib/validations/contextual-test-owner-workflow'

export const dynamic = 'force-dynamic'
const privateResponse = { cacheControl: 'private, no-store' }

export const GET = withErrorHandler('ListPaperScans', async (_request, context) => {
  const actor = await authorizePaperTestActor()
  const { id: testId } = paperScanTestParamsSchema.parse(await context.params)
  const { forms, roster, batches } = await getPaperScanContext({ supabase: getServiceRoleClient(), testId, ...actor })
  return NextResponse.json({ ...(isPaperWritingAiEnabled() ? { handwritingEnabled: true } : {}), forms, roster, batches: batches.map(({ id, createdAt, pageCount }) => ({ id, createdAt, pageCount })) })
}, privateResponse)

export const POST = withErrorHandler('UploadPaperScan', async (request, context) => {
  const actor = await authorizePaperTestActor()
  const { id: testId } = paperScanTestParamsSchema.parse(await context.params)
  const body = paperScanUploadSchema.parse(await readContextualTestOwnerBody(request, Date.now() + TEST_OWNER_WORKFLOW_DEADLINE_MS))
  const input = { supabase: getServiceRoleClient(), testId, ...actor }
  const result = body.action === 'prepare' ? await preparePaperScan(input, body) : await acceptPaperScan(input, body)
  return NextResponse.json(body.action === 'finish' && isPaperWritingAiEnabled() ? { ...result, handwritingEnabled: true } : result)
}, privateResponse)
