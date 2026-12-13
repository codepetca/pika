import { NextResponse } from 'next/server'
import { handleContextualTestLearnerRequest } from '@/lib/server/contextual-test-learner-workflow'
import { requireRole } from '@/lib/auth'
import { withErrorHandler } from '@/lib/api-handler'
import { submitStudentTestAttempt } from '@/lib/server/test-submissions'
import { submitTestResponsesSchema } from '@/lib/validations/test-submissions'
import { getServiceRoleClient } from '@/lib/supabase'
import { assertLegacyStudentTestSnapshotAccess } from '@/lib/server/student-paper-test-review'

export const dynamic = 'force-dynamic'
export const revalidate = 0

// POST /api/student/tests/[id]/respond - Submit all responses
export const POST = withErrorHandler('PostStudentTestRespond', async (request, context) => {
  const contextual = await handleContextualTestLearnerRequest('submit', request, context.params)
  if (contextual) return contextual
  const user = await requireRole('student')
  const { id: testId } = await context.params
  let rawBody: unknown
  try {
    rawBody = await request.json()
  } catch {
    return NextResponse.json({ error: 'Invalid JSON body' }, { status: 400 })
  }

  const parsed = submitTestResponsesSchema.safeParse(rawBody)
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message ?? 'Invalid response payload' },
      { status: 400 },
    )
  }

  const result = await submitStudentTestAttempt({
    studentId: user.id,
    testId,
    responses: parsed.data.responses,
    expectedRevision: parsed.data.expectedRevision,
  })
  if (!result.ok) {
    if (result.attempt?.is_submitted) {
      await assertLegacyStudentTestSnapshotAccess({
        supabase: getServiceRoleClient(), actorId: user.id, testId, attempt: result.attempt, signal: request.signal,
      })
    }
    return NextResponse.json({ error: result.error, error_code: result.error_code, attempt: result.attempt }, { status: result.status })
  }

  return NextResponse.json({ success: true, draft_revision: result.draftRevision }, { status: 201 })
})
