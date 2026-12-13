import { NextResponse, type NextRequest } from 'next/server'
import { ApiError, withErrorHandler } from '@/lib/api-handler'
import { authorizePaperTestActor } from '@/lib/server/paper-test-source'
import { getServiceRoleClient } from '@/lib/supabase'
import { contextualTestDetailQuerySchema } from '@/lib/validations/contextual-test-detail-read'
import { readContextualTestOwnerBody, TEST_OWNER_WORKFLOW_DEADLINE_MS } from '@/lib/validations/contextual-test-owner-workflow'
import { changePaperReviewSchema, paperReviewSettingSchema } from '@/lib/validations/paper-review-setting'

export const dynamic = 'force-dynamic'

async function reviewSetting(request: NextRequest, params: Promise<Record<string, string>>, write: boolean) {
  const { actorId, actorMode } = await authorizePaperTestActor()
  const { testId } = contextualTestDetailQuerySchema.parse({ testId: (await params).id })
  const change = write ? changePaperReviewSchema.parse(await readContextualTestOwnerBody(
    request, Date.now() + TEST_OWNER_WORKFLOW_DEADLINE_MS,
  )) : null
  const { data, error } = await getServiceRoleClient().rpc('paper_test_review_v1', {
    p_actor_id: actorId, p_actor_mode: actorMode, p_test_id: testId, p_audience: 'teacher',
    ...(change && { p_enabled: change.enabled }),
  })
  if (error?.code === 'PT403') throw new ApiError(403, 'Paper review unavailable.')
  if (error?.code === 'PT409') throw new ApiError(409, 'Paper review cannot be changed right now.')
  const result = paperReviewSettingSchema.safeParse(data)
  if (error || !result.success || (change && change.enabled !== result.data.enabled)) {
    throw new ApiError(503, 'Unable to confirm the paper review setting.')
  }
  return NextResponse.json(result.data)
}

export const GET = withErrorHandler('GetPaperReview', (request, { params }) =>
  reviewSetting(request, params, false), { cacheControl: 'private, no-store' })

export const PATCH = withErrorHandler('SetPaperReview', (request, { params }) =>
  reviewSetting(request, params, true), { cacheControl: 'private, no-store' })
