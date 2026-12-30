import { NextResponse } from 'next/server'
import { ApiError, withErrorHandler } from '@/lib/api-handler'
import { shareAssignment } from '@/lib/server/assignment-sharing'

export const dynamic = 'force-dynamic'

async function payload(request: Request): Promise<unknown> {
  const raw = await request.text()
  if (new TextEncoder().encode(raw).length > 2_000_000) throw new ApiError(413, 'Assignment changes are too large.')
  try {
    return JSON.parse(raw)
  } catch {
    throw new ApiError(400, 'Invalid assignment request.')
  }
}

export const POST = withErrorHandler('PostTeacherAssignmentSharing', async request => {
  return NextResponse.json(await shareAssignment(() => payload(request)))
}, { cacheControl: 'no-store' })
