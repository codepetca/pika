import { NextResponse } from 'next/server'
import { ApiError, withErrorHandler } from '@/lib/api-handler'
import { readContextualClassDays } from '@/lib/server/contextual-class-day-read'
import { authorizeStudentNotificationsActor, readContextualStudentNotifications } from '@/lib/server/student-notification-counts'
import { getServiceRoleClient } from '@/lib/supabase'
import { contextualClassDayReadIdentitySchema } from '@/lib/validations/contextual-class-day-read'

export const dynamic = 'force-dynamic'

// Keep independent service failures local to their panel. Access denials fail the entire read.
function unavailable(error: unknown): null {
  if (error instanceof ApiError && error.statusCode === 503) return null
  throw error
}

export const GET = withErrorHandler('StudentDashboard', async (request, context) => {
  const actor = await authorizeStudentNotificationsActor()
  if (actor.mode !== 'shared' || request.headers.get('x-pika-expected-user') !== actor.user.id) {
    throw new ApiError(403, 'Forbidden')
  }
  const identity = contextualClassDayReadIdentitySchema.safeParse({
    actorId: actor.user.id, classroomId: (await context.params).id,
  })
  if (!identity.success || request.nextUrl.searchParams.size) throw new ApiError(400, 'Invalid dashboard request')

  const input = { ...identity.data, supabase: getServiceRoleClient() }
  // A slow badge RPC must not keep Daily waiting for its schedule. Abort the
  // optional read and let the client retry just that read with its normal budget.
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), 750)
  try {
    const [schedule, notifications] = await Promise.all([
      readContextualClassDays({ ...input, memberOnly: true }).catch(unavailable),
      readContextualStudentNotifications(input, controller).catch(unavailable),
    ])
    if (!schedule && !notifications) throw new ApiError(503, 'Dashboard unavailable')
    return NextResponse.json({ schedule, notifications })
  } finally {
    clearTimeout(timer)
    controller.abort()
  }
}, { cacheControl: 'private, no-store' })
