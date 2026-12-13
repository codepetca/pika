import { NextResponse } from 'next/server'
import { requireRepoLightActor } from '@/lib/server/repolight-access'
import { withErrorHandler } from '@/lib/api-handler'
import { repoLightCommentFormat } from '@/lib/repolight-comment-summary'
import { repoLightRunRouteParamsSchema } from '@/lib/validations/repolight'
import { getAssignmentRepoLightReport } from '@/lib/server/assignment-repolight-runs'
export const dynamic = 'force-dynamic'
export const maxDuration = 30
export const GET = withErrorHandler('ReadTeacherRepoLightReport', async (request, context) => {
  const actor = await requireRepoLightActor()
  const params = repoLightRunRouteParamsSchema.parse(await context.params)
  const target = { assignmentId: params.id, studentId: params.studentId }
  const query = request.nextUrl.searchParams
  const reply = query.get('batch') === '1' || query.get('importReceipt') === '1'
    ? await getAssignmentRepoLightReport(actor.id, target, params.runId, undefined, { includeImportReceipt: true })
    : await getAssignmentRepoLightReport(actor.id, target, params.runId)
  const headers = { 'Cache-Control': 'no-store' }
  const summary = reply.report.assignmentSummary
  if (summary?.legacyText && request.headers.get(repoLightCommentFormat.header) !== repoLightCommentFormat.inline) {
    // An already-open teacher tab still parses the original strict response shape.
    const { legacyText, ...legacySummary } = summary
    return NextResponse.json({
      ...reply,
      report: { ...reply.report, assignmentSummary: { ...legacySummary, text: legacyText } },
    }, { headers })
  }
  return NextResponse.json(reply, { headers })
})
