import { NextResponse } from 'next/server'
import { withErrorHandler } from '@/lib/api-handler'
import { authorizeContextualLessonPlanMutationActor, preflightContextualLessonPlanMutation } from '@/lib/server/contextual-lesson-plan-mutation'
import { checkTeacherWeekLessonAccess, saveTeacherWeekLesson, teacherWeekLessonSaveSchema } from '@/lib/server/teacher-week-lesson'

export const dynamic = 'force-dynamic'
export const revalidate = 0

export const PUT = withErrorHandler('PutTeacherWeekLesson', async request => {
  const { user } = await authorizeContextualLessonPlanMutationActor()
  const input = teacherWeekLessonSaveSchema.parse(await request.json())
  checkTeacherWeekLessonAccess(user, request.headers.get('x-pika-teacher'))
  const scope = await preflightContextualLessonPlanMutation({ actorId: user.id, params: { id: input.classroom_id, date: input.date } })
  return NextResponse.json(await saveTeacherWeekLesson(scope.actorId, input))
}, { cacheControl: 'no-store' })
