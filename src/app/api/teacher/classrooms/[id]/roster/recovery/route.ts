import { NextResponse } from 'next/server'
import { withErrorHandler } from '@/lib/api-handler'
import { requireSameOriginPost } from '@/lib/server/workos-logout'
import { requireRole } from '@/lib/auth'
import { authorizeSharedRosterMutationActor } from '@/lib/server/contextual-roster-mutation'
import { listRecoverableStudents, restoreClassroomStudent } from '@/lib/server/student-recovery'
import { rosterClassParamsSchema } from '@/lib/validations/roster-mutations'
import { recoverySelectionSchema } from '@/lib/validations/student-recovery'

export const dynamic = 'force-dynamic'
const noStore = { cacheControl: 'private, no-store' }

// Both database functions check current classroom ownership in the same transaction.
async function recoveryActor() {
  const actor = await authorizeSharedRosterMutationActor()
  return actor.mode === 'shared' ? actor.user : requireRole('teacher')
}

export const GET = withErrorHandler('ListRecoverableStudents', async (_request, context) => {
  const actor = await recoveryActor()
  const { id } = rosterClassParamsSchema.parse(await context.params)
  return NextResponse.json(await listRecoverableStudents(actor.id, id))
}, noStore)

export const POST = withErrorHandler('RestoreClassroomStudent', async (request, context) => {
  const actor = await recoveryActor()
  const { id } = rosterClassParamsSchema.parse(await context.params)
  requireSameOriginPost(request)
  const selection = recoverySelectionSchema.parse(await request.json())
  return NextResponse.json(await restoreClassroomStudent(actor.id, id, selection))
}, noStore)
