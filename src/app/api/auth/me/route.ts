import { NextResponse } from 'next/server'
import { getCurrentUser, SessionLookupError } from '@/lib/auth'
import { ApiError, withErrorHandler } from '@/lib/api-handler'

export const dynamic = 'force-dynamic'
export const revalidate = 0
const privateNoStoreHeaders = { 'Cache-Control': 'private, no-store' }

// GET /api/auth/me - Get current user info
export const GET = withErrorHandler('GetCurrentUser', async () => {
  let user
  try {
    user = await getCurrentUser({ throwOnSessionLookupError: true })
  } catch (error) {
    if (error instanceof SessionLookupError) {
      throw new ApiError(503, 'Unable to verify session')
    }
    throw error
  }

  if (!user) {
    return NextResponse.json(
      { error: 'Not authenticated' },
      { status: 401, headers: privateNoStoreHeaders }
    )
  }

  return NextResponse.json(
    {
      user: {
        id: user.id,
        email: user.email,
        role: user.role
      }
    },
    { headers: privateNoStoreHeaders },
  )
}, { cacheControl: privateNoStoreHeaders['Cache-Control'] })
