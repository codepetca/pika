import { NextRequest, NextResponse } from 'next/server'
import { ZodError } from 'zod'
import { ApiError, withErrorHandler } from '@/lib/api-handler'
import { requireRole } from '@/lib/auth'
import { getServiceRoleClient } from '@/lib/supabase'
import { checkTeacherFollowUpAccess, readFollowUpSummary, runFollowUpCommand } from '@/lib/server/teacher-follow-up'
import { followUpCommandSchema } from '@/lib/validations/teacher-follow-up'

export const dynamic = 'force-dynamic'
export const revalidate = 0
function serviceClient() { try { return getServiceRoleClient() } catch { throw new ApiError(503, 'Follow-up unavailable') } }
async function actor(request: NextRequest) {
  const user = await requireRole('teacher')
  checkTeacherFollowUpAccess(user, request.headers.get('x-pika-teacher'))
  return user
}
async function body(request: NextRequest) {
  if (!/^application\/json(?:\s*;|\s*$)/i.test(request.headers.get('content-type') ?? '')) throw new ApiError(415, 'Expected application/json')
  const length = request.headers.get('content-length')
  if (length && (!/^\d+$/.test(length) || Number(length) > 65536)) throw new ApiError(413, 'Request too large')
  if (!request.body) throw new ApiError(400, 'Missing body')
  const reader = request.body.getReader(), chunks: Uint8Array[] = []
  let size = 0
  while (true) {
    const part = await reader.read()
    if (part.done) break
    size += part.value.byteLength
    if (size > 65536) { await reader.cancel(); throw new ApiError(413, 'Request too large') }
    chunks.push(part.value)
  }
  try { return JSON.parse(Buffer.concat(chunks).toString('utf8')) as unknown } catch { throw new ApiError(400, 'Invalid JSON') }
}
async function privateFailure<T>(run: () => Promise<T>): Promise<T> {
  try { return await run() } catch (error) {
    if (error instanceof ApiError || error instanceof ZodError || (error instanceof Error && ['AuthenticationError', 'AuthorizationError'].includes(error.name))) throw error
    throw new ApiError(503, 'Follow-up unavailable')
  }
}
export const GET = withErrorHandler('GetTeacherFollowUp', async (request: NextRequest) => privateFailure(async () => {
  const user = await actor(request)
  if ([...request.nextUrl.searchParams].length) throw new ApiError(400, 'Unexpected query')
  return NextResponse.json(await readFollowUpSummary(user, serviceClient(), request.signal))
}), { cacheControl: 'private, no-store' })
export const POST = withErrorHandler('PostTeacherFollowUp', async (request: NextRequest) => privateFailure(async () => {
  const user = await actor(request)
  if ([...request.nextUrl.searchParams].length) throw new ApiError(400, 'Unexpected query')
  const command = followUpCommandSchema.parse(await body(request))
  return NextResponse.json(await runFollowUpCommand(user, serviceClient(), command, request.signal))
}), { cacheControl: 'private, no-store' })
