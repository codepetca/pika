import { withErrorHandler } from '@/lib/api-handler'
import { authorizePaperScanActor, servePaperSubmissionScan } from '@/lib/server/paper-submission-scan'
import { paperSubmissionQuerySchema, paperTeacherParamsSchema, paperTeacherSnapshotSchema } from '@/lib/validations/paper-submission-scan'

export const dynamic = 'force-dynamic'

export const GET = withErrorHandler('TeacherPaperSubmissionScan', async (request, context) => {
  const actor = await authorizePaperScanActor('teacher')
  const { id: testId, studentId } = paperTeacherParamsSchema.parse(await context.params)
  const params = new URL(request.url).searchParams
  const snapshot = paperTeacherSnapshotSchema.parse({
    expectedAttempt: params.get('attemptId'),
    responseSet: request.headers.get('X-Pika-Response-Set'),
  })
  params.delete('attemptId')
  const query = paperSubmissionQuerySchema.parse(Object.fromEntries(params))
  const viewer = request.headers.get('X-Pika-Scan-Viewer') === '1'
  return servePaperSubmissionScan({ ...actor, testId, studentId, query, audience: 'teacher', viewer, ...snapshot })
}, { cacheControl: 'private, no-store' })
