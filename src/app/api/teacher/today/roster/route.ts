import { NextRequest, NextResponse } from 'next/server'
import { withErrorHandler, ApiError } from '@/lib/api-handler'
import { authorizeTeacherDailyReadActor } from '@/lib/server/contextual-teacher-daily-read'
import { checkTeacherTodayRosterAccess, readTeacherTodayRoster, teacherTodayRosterQuerySchema } from '@/lib/server/teacher-today-roster'
import { getServiceRoleClient } from '@/lib/supabase'

export const dynamic = 'force-dynamic'

export const GET = withErrorHandler('GetTeacherTodayRoster', async (request: NextRequest) => {
  const { user } = await authorizeTeacherDailyReadActor({ classroomAdmission: true })
  checkTeacherTodayRosterAccess(user, request.headers.get('x-pika-teacher'))
  const input = teacherTodayRosterQuerySchema.parse(Object.fromEntries(request.nextUrl.searchParams))
  let supabase: ReturnType<typeof getServiceRoleClient>
  try { supabase = getServiceRoleClient() } catch { throw new ApiError(503, 'Unable to verify roster') }
  return NextResponse.json(await readTeacherTodayRoster(user, supabase, input, new Date()))
}, { cacheControl: 'no-store' })
