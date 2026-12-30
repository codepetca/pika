import { NextResponse } from 'next/server'
import { z } from 'zod'
import { withErrorHandler } from '@/lib/api-handler'
import { ApiError } from '@/lib/api-error'
import { lessonSharePreviewSchema, lessonShareWriteSchema } from '@/lib/lesson-sharing'
import { authorizeContextualLessonPlanMutationActor, preflightContextualLessonPlanMutation } from '@/lib/server/contextual-lesson-plan-mutation'
import { loadLessonShareTargets, writeSharedLesson } from '@/lib/server/lesson-sharing'

export const dynamic = 'force-dynamic'
export const revalidate = 0

async function actor(header: string | null) {
  const { user } = await authorizeContextualLessonPlanMutationActor()
  const id = z.string().uuid().transform(value => value.toLowerCase()).safeParse(user.id)
  const supplied = z.string().uuid().transform(value => value.toLowerCase()).safeParse(header)
  if (user.role !== 'teacher' || !id.success || !supplied.success || supplied.data !== id.data) throw new ApiError(403, 'Forbidden')
  return id.data
}

export const POST = withErrorHandler('PostTeacherLessonSharing', async request => {
  const actorId = await actor(request.headers.get('x-pika-teacher'))
  const { source } = lessonSharePreviewSchema.parse(await request.json())
  await preflightContextualLessonPlanMutation({ actorId, params: { id: source.classroom_id, date: source.date } })
  return NextResponse.json({ targets: await loadLessonShareTargets(actorId, source) })
}, { cacheControl: 'no-store' })

export const PUT = withErrorHandler('PutTeacherLessonSharing', async request => {
  const actorId = await actor(request.headers.get('x-pika-teacher'))
  const input = lessonShareWriteSchema.parse(await request.json())
  await preflightContextualLessonPlanMutation({ actorId, params: { id: input.source.classroom_id, date: input.source.date } })
  await preflightContextualLessonPlanMutation({ actorId, params: { id: input.target.classroom_id, date: input.target.date } })
  return NextResponse.json({ target: await writeSharedLesson(actorId, input) })
}, { cacheControl: 'no-store' })
