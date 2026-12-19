import { z } from 'zod'
import { ApiError } from '@/lib/api-error'
import { AuthorizationError, requireAuth, requireRole } from '@/lib/auth'
import type { getServiceRoleClient } from '@/lib/supabase'
import { isClassroomExperienceAdmissionConfigured, resolveClassroomExperienceAdmission } from '@/lib/server/classroom-experience-admission'
import { notificationUuidSchema as uuid } from '@/lib/validations/student-notifications'

const DEADLINE_MS = 20000
type Client = ReturnType<typeof getServiceRoleClient>

export async function authorizeStudentNotificationsActor() {
  if (!isClassroomExperienceAdmissionConfigured()) {
    return { mode: 'existing' as const, user: await requireRole('student') }
  }
  const user = await requireAuth({ classroomAdmission: true })
  if ((await resolveClassroomExperienceAdmission(user)).status === 'admitted') {
    return { mode: 'shared' as const, user }
  }
  if (user.role !== 'student') throw new AuthorizationError('Forbidden: student role required')
  return { mode: 'existing' as const, user }
}

const countsSchema = z.object({
  hasTodayEntry: z.boolean(),
  unviewedAssignmentsCount: z.number().int().nonnegative(),
  activeTestsCount: z.number().int().nonnegative(),
  unreadAnnouncementsCount: z.number().int().nonnegative(),
}).strict()

const countsResponseSchema = z.union([
  countsSchema.extend({ ok: z.literal(true) }),
  z.object({ ok: z.literal(false), status: z.union([z.literal(403), z.literal(404), z.literal(503)]) }).strict(),
])

function withAbort<T>(pending: PromiseLike<T>, signal: AbortSignal): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const abort = () => reject(new ApiError(503, 'Unable to verify classroom notifications'))
    signal.addEventListener('abort', abort, { once: true })
    Promise.resolve(pending).then(resolve, reject).finally(() => signal.removeEventListener('abort', abort))
  })
}

export async function readContextualStudentNotifications(input: {
  supabase: Client
  actorId: string
  classroomId: string
}) {
  const { supabase, actorId, classroomId } = input
  const controller = new AbortController(), deadline = Date.now() + DEADLINE_MS
  const timer = setTimeout(() => controller.abort(), DEADLINE_MS)
  try {
    const rpc = supabase.rpc('read_student_notification_counts_v1', {
      p_actor_id: uuid.parse(actorId),
      p_classroom_id: uuid.parse(classroomId),
    }).abortSignal(controller.signal)
    const { data, error } = await withAbort(rpc, controller.signal)
    if (controller.signal.aborted || Date.now() >= deadline) throw new ApiError(503, 'Unable to verify classroom notifications')

    if (error?.code === 'PGRST202' && /\bpublic\.read_student_notification_counts_v1\s*\(/.test(error.message)) {
      const { readContextualStudentNotificationsBeforeMigration } = await withAbort(
        import('./contextual-student-notifications'), controller.signal,
      )
      return await readContextualStudentNotificationsBeforeMigration(input, controller, deadline)
    }
    if (error) throw new ApiError(503, 'Unable to verify classroom notifications')

    const parsed = countsResponseSchema.safeParse(data)
    if (!parsed.success) throw new ApiError(503, 'Unable to verify classroom notifications')
    if (!parsed.data.ok) {
      const { status } = parsed.data
      const message = {
        403: 'Forbidden',
        404: 'Classroom not found',
        503: 'Unable to verify classroom notifications',
      }[status]
      throw new ApiError(status, message)
    }
    const { ok: _, ...counts } = parsed.data
    return counts
  } finally { clearTimeout(timer); controller.abort() }
}
