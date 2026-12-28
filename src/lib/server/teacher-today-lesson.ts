import { z } from 'zod'
import { ApiError } from '@/lib/api-error'
import { buildLessonPlanContentFields } from '@/lib/lesson-plan-content'
import { isRetryableDatabaseContention } from '@/lib/server/database-contention'
import { isTeacherTodayEnabled } from '@/lib/server/teacher-today'
import { teacherTodayWindow } from '@/lib/teacher-today'
import { getServiceRoleClient } from '@/lib/supabase'
import { contextualLessonPlanRpcEnvelopeSchema, lessonPlanDateSchema, lessonPlanMutationVersionSchema } from '@/lib/validations/lesson-plan-mutations'
import type { AuthenticatedUser } from '@/types'
import type { Json } from '@/types/database.generated'

const uuid = z.string().uuid().transform(value => value.toLowerCase())
export const teacherTodayLessonSaveSchema = z.object({
  classroom_id: uuid,
  date: lessonPlanDateSchema,
  expected_id: uuid,
  expected_updated_at: z.string().datetime({ offset: true }),
  mutation: lessonPlanMutationVersionSchema,
  content_markdown: z.string().refine(value => value.trim().length > 0),
}).strict()

type SaveInput = z.infer<typeof teacherTodayLessonSaveSchema>
export function checkTeacherTodayLessonAccess(user: AuthenticatedUser, header: string | null, date: string) {
  if (!isTeacherTodayEnabled(user) || process.env.PIKA_TEACHER_TIMETABLE_ENABLED !== 'true'
    || process.env.PIKA_TEACHER_LIVE_PERIOD_ENABLED !== 'true') throw new ApiError(404, 'Not found')
  if (header !== null && (!uuid.safeParse(header).success || header.toLowerCase() !== user.id.toLowerCase())) throw new ApiError(403, 'Account changed')
  if (date !== teacherTodayWindow(new Date()).date) throw new ApiError(412, 'Day changed')
}

export async function saveTeacherTodayLesson(actorId: string, input: SaveInput) {
  const fields = buildLessonPlanContentFields(input.content_markdown)
  let response: unknown
  try {
    // The RPC and its generated types are supplied by the coordinated database slice.
    const client = getServiceRoleClient()
    const rpc = client.rpc.bind(client) as unknown as (name: string, args: Record<string, unknown>) => PromiseLike<unknown>
    response = await rpc('save_today_lesson_for_owner_v1', {
      p_actor_id: actorId, p_classroom_id: input.classroom_id, p_date: input.date,
      p_content_markdown: fields.content_markdown, p_content: fields.content as unknown as Json,
      p_client_id: input.mutation.client_id, p_sequence: input.mutation.sequence,
      p_expected_id: input.expected_id, p_expected_updated_at: input.expected_updated_at,
    })
  } catch { throw new ApiError(503, 'Unable to save lesson plan') }
  const envelope = contextualLessonPlanRpcEnvelopeSchema.safeParse(response)
  if (!envelope.success) throw new ApiError(503, 'Unable to verify lesson-plan save')
  if (envelope.data.error) {
    const error = envelope.data.error
    if (error.code === '42501') throw new ApiError(403, 'Forbidden')
    if (error.code === 'P0002') throw new ApiError(404, 'Classroom not found')
    if (error.code === '22023') throw new ApiError(400, 'Invalid lesson-plan save request')
    if (error.code === 'PT409' || isRetryableDatabaseContention(error)) throw new ApiError(409, 'Lesson changed elsewhere')
    throw new ApiError(503, 'Unable to save lesson plan')
  }
  const result = envelope.data.data
  const plan = result.lesson_plan
  if ((result.applied && !plan) || (plan && (plan.id !== input.expected_id || plan.classroom_id !== input.classroom_id || plan.date !== input.date))) {
    throw new ApiError(503, 'Unable to verify lesson-plan save')
  }
  return result
}
