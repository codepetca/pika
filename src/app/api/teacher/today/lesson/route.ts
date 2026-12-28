import { NextResponse } from 'next/server'
import { withErrorHandler } from '@/lib/api-handler'
import { authorizeContextualLessonPlanMutationActor, preflightContextualLessonPlanMutation } from '@/lib/server/contextual-lesson-plan-mutation'
import { checkTeacherTodayLessonAccess, saveTeacherTodayLesson, teacherTodayLessonSaveSchema } from '@/lib/server/teacher-today-lesson'

export const dynamic = 'force-dynamic'
export const revalidate = 0

export const PUT = withErrorHandler('PutTeacherTodayLesson', async request => {
  const { user } = await authorizeContextualLessonPlanMutationActor()
  const input = teacherTodayLessonSaveSchema.parse(await request.json())
  checkTeacherTodayLessonAccess(user, request.headers.get('x-pika-teacher'), input.date)
  const scope = await preflightContextualLessonPlanMutation({ actorId: user.id, params: { id: input.classroom_id, date: input.date } })
  return NextResponse.json(await saveTeacherTodayLesson(scope.actorId, input))
}, { cacheControl: 'no-store' })
