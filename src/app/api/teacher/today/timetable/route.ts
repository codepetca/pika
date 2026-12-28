import { NextRequest, NextResponse } from 'next/server'
import { withErrorHandler, ApiError } from '@/lib/api-handler'
import { requireRole } from '@/lib/auth'
import { getServiceRoleClient } from '@/lib/supabase'
import { checkTeacherTimetableAccess, readTeacherTimetable, teacherTimetableWriteSchema, writeTeacherTimetable } from '@/lib/server/teacher-timetable'

export const dynamic = 'force-dynamic'

function serviceClient() {
  try { return getServiceRoleClient() } catch { throw new ApiError(503, 'Timetable unavailable') }
}

const get = withErrorHandler('GetTeacherTimetable', async (request: NextRequest) => {
  const user = await requireRole('teacher')
  checkTeacherTimetableAccess(user, request.headers.get('x-pika-teacher'))
  return NextResponse.json(await readTeacherTimetable(user, serviceClient(), new Date()))
})
const put = withErrorHandler('PutTeacherTimetable', async (request: NextRequest) => {
  const user = await requireRole('teacher')
  checkTeacherTimetableAccess(user, request.headers.get('x-pika-teacher'))
  if (!/^application\/json(?:\s*;|\s*$)/i.test(request.headers.get('content-type') ?? '')) throw new ApiError(415, 'Expected application/json')
  const input = teacherTimetableWriteSchema.parse(await request.json().catch(() => null))
  return NextResponse.json(await writeTeacherTimetable(user, serviceClient(), input))
})

export async function GET(request: NextRequest, context: { params: Promise<Record<string, string>> }) {
  const response = await get(request, context)
  response.headers.set('Cache-Control', 'no-store')
  return response
}
export async function PUT(request: NextRequest, context: { params: Promise<Record<string, string>> }) {
  const response = await put(request, context)
  response.headers.set('Cache-Control', 'no-store')
  return response
}
