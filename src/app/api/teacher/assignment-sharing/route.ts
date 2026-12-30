import { NextResponse } from 'next/server'
import { ApiError, withErrorHandler } from '@/lib/api-handler'
import { shareAssignment } from '@/lib/server/assignment-sharing'

export const dynamic = 'force-dynamic'

export const POST = withErrorHandler('PostTeacherAssignmentSharing', async request => {
  const raw = await request.text()
  if (new TextEncoder().encode(raw).length > 2_000_000) throw new ApiError(413, 'Assignment changes are too large.')
  let body: unknown
  try {
    body = JSON.parse(raw)
  } catch {
    throw new ApiError(400, 'Invalid assignment request.')
  }
  return NextResponse.json(await shareAssignment(body))
}, { cacheControl: 'no-store' })
