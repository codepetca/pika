import { NextResponse } from 'next/server'
import { ApiError, withErrorHandler } from '@/lib/api-handler'
import { requireAuth, requireRole } from '@/lib/auth'
import { getServiceRoleClient } from '@/lib/supabase'
import { authorizeContextualAssignmentOwnerMutationRequest } from '@/lib/server/contextual-assignment-owner-mutation-access'
import { authorizeSharedTestDetailReadActor } from '@/lib/server/contextual-test-detail-read'
import { calendarMoveSchema, calendarMoveResult } from '@/lib/validations/calendar-move'
import { ASSIGNMENT_SCHEDULE_DUE_DATE_ERROR } from '@/lib/assignment-schedule-validation'

export const PATCH = withErrorHandler('MoveCalendarItem', async request => {
  // Admission depends on the item kind. Authenticate before reading either payload.
  await requireAuth()
  const input = calendarMoveSchema.parse(await request.json())
  // Preserve the same admission as each workspace. The RPC checks ownership,
  // parent, archive state, source date and impact inside one transaction.
  const actor = input.kind === 'assignment'
    ? (await authorizeContextualAssignmentOwnerMutationRequest(input.id)).user
    : await testActor()
  const { data, error } = await getServiceRoleClient().rpc('move_calendar_item_for_owner_v1', {
    p_actor_id: actor.id, p_classroom_id: input.classroomId, p_item_id: input.id,
    p_kind: input.kind, p_expected: input.expected, p_status: input.status, p_next: input.next,
    p_confirmed_count: input.kind === 'assignment' ? input.confirmedCount : -1,
  })
  if (error) {
    if (error.message === 'before_release') throw new ApiError(400, ASSIGNMENT_SCHEDULE_DUE_DATE_ERROR)
    if (error.message === 'test_in_use') throw new ApiError(409, 'Tests with student activity or open access cannot move to a future day.')
    if (['42501', '55000', 'PT403'].includes(error.code)) throw new ApiError(403, 'You cannot edit this calendar.')
    if (['P0002', 'PT404'].includes(error.code)) throw new ApiError(404, 'Calendar item not found.')
    if (['PT409', '40001', '55P03', '40P01'].includes(error.code)) throw new ApiError(409, 'This item changed or is busy. Check its date and try again.')
    if (['PT400', '22007', '22008'].includes(error.code)) throw new ApiError(400, 'Choose a different date.')
    throw new ApiError(503, 'Unable to verify the date change.')
  }
  const result = calendarMoveResult.safeParse(data)
  if (!result.success || (result.data.applied
    ? result.data.id !== input.id || result.data.date !== input.next
    : input.kind !== 'assignment')) throw new ApiError(503, 'Unable to verify the date change.')
  return NextResponse.json(result.data)
})

async function testActor() {
  const access = await authorizeSharedTestDetailReadActor()
  return access.mode === 'shared' ? access.user : requireRole('teacher')
}
