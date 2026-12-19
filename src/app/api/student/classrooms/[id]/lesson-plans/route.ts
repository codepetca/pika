import { checkDashboardActor } from '@/lib/server/dashboard-actor'
import { NextResponse } from 'next/server'
import { format } from 'date-fns'
import { getServiceRoleClient } from '@/lib/supabase'
import { assertStudentCanAccessClassroom } from '@/lib/server/classrooms'
import { nowInToronto } from '@/lib/timezone'
import { withErrorHandler } from '@/lib/api-handler'
import type { LessonPlanVisibility } from '@/types'
import { getLessonPlanMarkdown } from '@/lib/lesson-plan-content'
import {
  assertContextualLessonPlanClassroom,
  assertContextualLessonPlanDateRange,
  assertContextualLessonPlanRows,
  authorizeClassroomLessonPlanRequest,
} from '@/lib/server/classroom-lesson-plan-access'
import { authorizeSharedLessonPlanReadActor, readContextualLessonPlans } from '@/lib/server/contextual-lesson-plan-read'
import { lessonPlanReadQuerySchema } from '@/lib/validations/lesson-plan-reads'

export const dynamic = 'force-dynamic'
export const revalidate = 0

/**
 * Get the maximum allowed date for student visibility.
 * - current_week: end of current week (Saturday)
 * - one_week_ahead: end of next week (Saturday)
 * - all: no limit (returns null)
 */
function getMaxAllowedDate(visibility: LessonPlanVisibility): string | null {
  if (visibility === 'all') {
    return null
  }

  // Use Toronto timezone for consistency with the rest of the app
  const now = nowInToronto()
  const dayOfWeek = now.getDay() // 0 = Sunday, 6 = Saturday

  // Find end of current week (Saturday)
  // If today is Saturday, daysUntilSaturday = 0 (we're at the end of the week)
  const daysUntilSaturday = (6 - dayOfWeek + 7) % 7
  const endOfCurrentWeek = new Date(now)
  endOfCurrentWeek.setDate(now.getDate() + daysUntilSaturday)

  if (visibility === 'current_week') {
    return format(endOfCurrentWeek, 'yyyy-MM-dd')
  }

  // one_week_ahead: add 7 more days
  const endOfNextWeek = new Date(endOfCurrentWeek)
  endOfNextWeek.setDate(endOfCurrentWeek.getDate() + 7)
  return format(endOfNextWeek, 'yyyy-MM-dd')
}

// GET /api/student/classrooms/[id]/lesson-plans?start=YYYY-MM-DD&end=YYYY-MM-DD
export const GET = withErrorHandler('GetStudentLessonPlans', async (request, context) => {
  const params = context.params
  const sharedAccess = await authorizeSharedLessonPlanReadActor()
  checkDashboardActor(request, sharedAccess.mode === 'shared' ? sharedAccess.user.id : undefined)
  if (sharedAccess.mode === 'shared') {
    const { id: classroomId } = await params
    const { searchParams } = new URL(request.url)
    const start = searchParams.get('start')
    const end = searchParams.get('end')
    const input = lessonPlanReadQuerySchema.parse({ classroomId, start, end })
    return NextResponse.json(await readContextualLessonPlans({
      supabase: getServiceRoleClient(), actorId: sharedAccess.user.id,
      ...input, permission: 'member',
    }))
  }
  const lessonPlanAccess = await authorizeClassroomLessonPlanRequest(async () => (
    await params
  ).id, {
    legacyRole: 'student',
    permission: 'member',
  })
  const { id: classroomId } = await params
  const { searchParams } = new URL(request.url)
  const start = searchParams.get('start')
  const end = searchParams.get('end')

  if (!start || !end) {
    return NextResponse.json(
      { error: 'start and end query params are required (YYYY-MM-DD)' },
      { status: 400 }
    )
  }

  if (lessonPlanAccess.mode === 'contextual') {
    assertContextualLessonPlanDateRange(start, end)
  }

  if (lessonPlanAccess.mode === 'legacy') {
    const access = await assertStudentCanAccessClassroom(lessonPlanAccess.user.id, classroomId)
    if (!access.ok) {
      return NextResponse.json(
        { error: access.error },
        { status: access.status }
      )
    }
  }

  const supabase = getServiceRoleClient()

  // Get classroom visibility setting
  const { data: classroom, error: classroomError } = await supabase
    .from('classrooms')
    .select('id, lesson_plan_visibility')
    .eq('id', classroomId)
    .single()

  if (classroomError || !classroom) {
    return NextResponse.json(
      { error: 'Classroom not found' },
      { status: 404 }
    )
  }

  if (lessonPlanAccess.mode === 'contextual') {
    assertContextualLessonPlanClassroom(classroomId, classroom)
  }

  const visibility = (classroom.lesson_plan_visibility || 'current_week') as LessonPlanVisibility
  const maxDate = getMaxAllowedDate(visibility)

  // Clamp end date to max allowed if visibility restricts it
  let effectiveEnd = end
  if (maxDate && end > maxDate) {
    effectiveEnd = maxDate
  }

  // Don't return anything if start is beyond max allowed date
  if (maxDate && start > maxDate) {
    return NextResponse.json({ lesson_plans: [], visibility, max_date: maxDate })
  }

  const { data: lessonPlans, error } = await supabase
    .from('lesson_plans')
    .select('*')
    .eq('classroom_id', classroomId)
    .gte('date', start)
    .lte('date', effectiveEnd)
    .order('date', { ascending: true })

  if (error) {
    console.error('Error fetching lesson plans:', error)
    return NextResponse.json(
      { error: 'Failed to fetch lesson plans' },
      { status: 500 }
    )
  }

  if (lessonPlanAccess.mode === 'contextual') {
    assertContextualLessonPlanRows(classroomId, lessonPlans)
  }

  return NextResponse.json({
    lesson_plans: (lessonPlans || []).map((lessonPlan) => ({
      ...lessonPlan,
      content_markdown: getLessonPlanMarkdown(lessonPlan).markdown,
    })),
    visibility,
    max_date: maxDate,
  })
}, { cacheControl: 'private, no-store' })
