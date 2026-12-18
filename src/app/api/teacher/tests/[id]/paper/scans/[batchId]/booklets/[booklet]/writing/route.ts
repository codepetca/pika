import { NextResponse } from 'next/server'
import { withErrorHandler } from '@/lib/api-handler'
import { getServiceRoleClient } from '@/lib/supabase'
import { PaperPageCodeConflict } from '@/lib/server/paper-submission-pdf'
import { reviewPaperWriting } from '@/lib/server/paper-writing-review'
import { authorizePaperTestActor } from '@/lib/server/paper-test-source'
import { readContextualTestOwnerBody, TEST_OWNER_WORKFLOW_DEADLINE_MS } from '@/lib/validations/contextual-test-owner-workflow'
import { paperWritingRequestSchema, paperBookletParamsSchema } from '@/lib/validations/paper-test-import'

export const maxDuration = 300
export const dynamic = 'force-dynamic'
const privateResponse = { cacheControl: 'private, no-store' }

export const POST = withErrorHandler('ReviewPaperWriting', async (request, context) => {
  const actor = await authorizePaperTestActor()
  const { id: testId, batchId, booklet } = paperBookletParamsSchema.parse(await context.params)
  const body = paperWritingRequestSchema.parse(await readContextualTestOwnerBody(request, Date.now() + TEST_OWNER_WORKFLOW_DEADLINE_MS))
  try {
    return NextResponse.json(await reviewPaperWriting({ supabase: getServiceRoleClient(), testId, batchId, ...booklet, ...actor }, body))
  } catch (error) {
    // Preserve the single-answer 409 while distinguishing a local QR failure
    // from loss of the binding for the whole panel.
    if (body.cacheOnly && 'questionId' in body && error instanceof PaperPageCodeConflict) {
      return NextResponse.json({ error: error.message }, { status: 409, headers: { 'X-Pika-Paper-Conflict': 'page-code' } })
    }
    throw error
  }
}, privateResponse)
