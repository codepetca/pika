import { ApiError } from '@/lib/api-error'

// An optional precondition for dashboard callers. Never use this value to choose the actor.
export function checkDashboardActor(request: Request, admittedId: string | undefined) {
  const expected = request.headers?.get('x-pika-expected-user')
  if (expected == null) return false
  if (!admittedId || expected !== admittedId) throw new ApiError(403, 'Forbidden')
  return true
}
