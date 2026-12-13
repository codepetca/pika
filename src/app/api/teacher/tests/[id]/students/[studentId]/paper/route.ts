import { withErrorHandler } from '@/lib/api-handler'
import { authorizePaperScanActor, servePaperSubmissionScan } from '@/lib/server/paper-submission-scan'
import { paperSubmissionQuerySchema, paperTeacherParamsSchema } from '@/lib/validations/paper-submission-scan'

export const dynamic = 'force-dynamic'

export const GET = withErrorHandler('TeacherPaperSubmissionScan', async (request, context) => {
  const actor = await authorizePaperScanActor('teacher')
  const { id: testId, studentId } = paperTeacherParamsSchema.parse(await context.params)
  const query = paperSubmissionQuerySchema.parse(Object.fromEntries(new URL(request.url).searchParams))
  const viewer = request.headers.get('X-Pika-Scan-Viewer') === '1'
  return servePaperSubmissionScan({ ...actor, testId, studentId, query, audience: 'teacher', viewer })
}, { cacheControl: 'private, no-store' })
