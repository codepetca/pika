import { NextRequest, NextResponse } from 'next/server'
import { z } from 'zod'
import { withErrorHandler, ApiError } from '@/lib/api-handler'
import { requireRole } from '@/lib/auth'
import { isTeacherTodayEnabled } from '@/lib/server/teacher-today'
import { loadTeacherWeek } from '@/lib/server/teacher-week'
import { getServiceRoleClient } from '@/lib/supabase'
import { isWeekStart } from '@/lib/teacher-week'

export const dynamic = 'force-dynamic'
const querySchema = z.object({ start: z.string().refine(isWeekStart) }).strict()

export const GET = withErrorHandler('GetTeacherWeek', async (request: NextRequest) => {
  const user = await requireRole('teacher')
  if (!isTeacherTodayEnabled(user)) throw new ApiError(404, 'Not found')
  const header = z.string().uuid().safeParse(request.headers.get('x-pika-teacher'))
  if (!header.success || header.data.toLowerCase() !== user.id.toLowerCase()) throw new ApiError(403, 'Account changed')
  const params = request.nextUrl.searchParams
  if ([...params.keys()].length !== 1 || params.getAll('start').length !== 1) throw new ApiError(400, 'Invalid query')
  const { start } = querySchema.parse(Object.fromEntries(params))
  let supabase: ReturnType<typeof getServiceRoleClient>
  try { supabase = getServiceRoleClient() } catch { throw new ApiError(503, 'Unable to load teacher week') }
  return NextResponse.json(await loadTeacherWeek({ user, supabase, start }))
}, { cacheControl: 'no-store' })
