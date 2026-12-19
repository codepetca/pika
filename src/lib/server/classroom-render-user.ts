import { cache } from 'react'
import { getCurrentUser } from '@/lib/auth'

// The classroom layout and page authenticate the same incoming render. React
// scopes this promise to that render. Outside RSC (including ordinary React 18
// Node jobs), fall back to a fresh lookup. API and focus checks stay independent.
function readUser() {
  return getCurrentUser()
}

export const getClassroomRenderUser = typeof cache === 'function' ? cache(readUser) : readUser
