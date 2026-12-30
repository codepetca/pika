import { NextResponse } from 'next/server'
import { ApiError, withErrorHandler } from '@/lib/api-handler'
import {
  returnAssignmentsForOwner,
  returnAssignmentsToStudents,
  returnReviewedAssignmentsForOwner,
} from '@/lib/server/assignment-returns'
import { authorizeContextualAssignmentFeedbackReturnRequest } from '@/lib/server/contextual-assignment-feedback-return-access'
import { authorizeContextualAssignmentGradingRequest } from '@/lib/server/contextual-assignment-grading-access'
import { returnAssignmentsSchema } from '@/lib/validations/assignment-returns'
import { assignmentIdSchema } from '@/lib/validations/assignment-identifiers'

export const dynamic = 'force-dynamic'
export const revalidate = 0

// POST /api/teacher/assignments/[id]/return - Return assignment work to students
export const POST = withErrorHandler('PostTeacherAssignmentReturn', async (request, context) => {
  const access = await authorizeContextualAssignmentFeedbackReturnRequest(async () => (
    await context.params
  ).id)
  const assignmentId = assignmentIdSchema.parse(access.assignmentId)
  const input = returnAssignmentsSchema.parse(await request.json())
  if ('revisions' in input) {
    if (input.edits !== undefined) {
      const gradingAccess = await authorizeContextualAssignmentGradingRequest(assignmentId)
      if (gradingAccess.user.id !== access.user.id) throw new ApiError(403, 'Forbidden')
    }
    const result = await returnReviewedAssignmentsForOwner({
      ...input,
      assignmentId,
      actorId: access.user.id,
      mode: access.mode,
    })
    return NextResponse.json(result)
  }

  const { studentIds } = input
  const result = access.mode === 'contextual'
    ? await returnAssignmentsForOwner({
      assignmentId,
      actorId: access.user.id,
      studentIds,
    })
    : await returnAssignmentsToStudents({
      assignmentId,
      teacherId: access.user.id,
      studentIds,
    })

  return NextResponse.json(result)
})
