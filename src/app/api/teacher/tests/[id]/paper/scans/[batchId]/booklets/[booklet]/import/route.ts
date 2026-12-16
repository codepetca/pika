import { isPaperWritingAiEnabled } from '@/lib/server/paper-writing-enabled'
import { NextResponse } from 'next/server'
import { withErrorHandler } from '@/lib/api-handler'
import { getServiceRoleClient } from '@/lib/supabase'
import { importPaperBooklet, readPaperBookletQuestions } from '@/lib/server/paper-test-import'
import { authorizePaperTestActor } from '@/lib/server/paper-test-source'
import { readContextualTestOwnerBody, TEST_OWNER_WORKFLOW_DEADLINE_MS } from '@/lib/validations/contextual-test-owner-workflow'
import { paperBookletImportSchema, paperBookletParamsSchema, paperDraftQuerySchema } from '@/lib/validations/paper-test-import'

export const dynamic = 'force-dynamic'
const privateResponse = { cacheControl: 'private, no-store' }

export const GET = withErrorHandler('ReadPaperBookletQuestions', async (request, context) => {
  const actor = await authorizePaperTestActor()
  const { id: testId, batchId, booklet } = paperBookletParamsSchema.parse(await context.params)
  const query = new URL(request.url).searchParams
  const match = query.size ? paperDraftQuerySchema.parse(Object.fromEntries(query)) : undefined
  const result = await readPaperBookletQuestions({ supabase: getServiceRoleClient(), testId, batchId, ...booklet, ...actor }, match)
  return NextResponse.json(isPaperWritingAiEnabled() ? { ...result, handwritingEnabled: true } : result)
}, privateResponse)

export const POST = withErrorHandler('ImportPaperBooklet', async (request, context) => {
  const actor = await authorizePaperTestActor()
  const { id: testId, batchId, booklet } = paperBookletParamsSchema.parse(await context.params)
  const body = paperBookletImportSchema.parse(await readContextualTestOwnerBody(request, Date.now() + TEST_OWNER_WORKFLOW_DEADLINE_MS))
  return NextResponse.json(await importPaperBooklet({ supabase: getServiceRoleClient(), testId, batchId, ...booklet, ...actor }, body))
}, privateResponse)
