import { ApiError } from '@/lib/api-error'
import { isDesktopReviewRequest } from '@/lib/student-scan-device'
import { withErrorHandler } from '@/lib/api-handler'
import { authorizePaperScanActor, servePaperSubmissionScan } from '@/lib/server/paper-submission-scan'
import { paperSubmissionQuerySchema, paperStudentParamsSchema } from '@/lib/validations/paper-submission-scan'

export const dynamic = 'force-dynamic'

export const GET = withErrorHandler('StudentPaperSubmissionScan', async (request, context) => {
  const actor = await authorizePaperScanActor('student')
  const { id: testId } = paperStudentParamsSchema.parse(await context.params)
  const query = paperSubmissionQuerySchema.parse(Object.fromEntries(new URL(request.url).searchParams))
  if (!query.metadata && (!query.page || !isDesktopReviewRequest(request.headers))) {
    throw new ApiError(403, 'Scan unavailable')
  }
  return servePaperSubmissionScan({ ...actor, testId, studentId: actor.actorId, query, audience: 'student' })
}, { cacheControl: 'private, no-store' })
