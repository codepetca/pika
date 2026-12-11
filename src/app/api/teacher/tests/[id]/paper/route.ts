import { NextResponse } from 'next/server'
import { withErrorHandler } from '@/lib/api-handler'
import { getServiceRoleClient } from '@/lib/supabase'
import { authorizePaperTestActor } from '@/lib/server/paper-test-source'
import { issuePaperTestPacket } from '@/lib/server/paper-test-packet'
import { contextualTestDetailQuerySchema } from '@/lib/validations/contextual-test-detail-read'
import { readContextualTestOwnerBody, TEST_OWNER_WORKFLOW_DEADLINE_MS } from '@/lib/validations/contextual-test-owner-workflow'
import { paperTestRequestSchema } from '@/lib/validations/paper-test'

export const dynamic = 'force-dynamic'

export const POST = withErrorHandler('PrintPaperTest', async (request, context) => {
  const actorId = await authorizePaperTestActor()
  const { id } = await context.params
  const { testId } = contextualTestDetailQuerySchema.parse({ testId: id })
  const { copies } = paperTestRequestSchema.parse(await readContextualTestOwnerBody(
    request, Date.now() + TEST_OWNER_WORKFLOW_DEADLINE_MS,
  ))
  const { packet, formId } = await issuePaperTestPacket({ supabase: getServiceRoleClient(), actorId, testId, copies })
  return new NextResponse(new Uint8Array(packet), {
    headers: {
      'Content-Type': 'application/zip',
      'X-Pika-Paper-Form': formId,
      'Content-Disposition': 'attachment; filename="paper-test.zip"',
      'Cache-Control': 'private, no-store',
    },
  })
})
