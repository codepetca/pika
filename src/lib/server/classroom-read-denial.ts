import { ApiError } from '@/lib/api-error'
import type { getServiceRoleClient } from '@/lib/supabase'
import { classroomExistenceEnvelopeSchema } from '@/lib/validations/classroom-read'

/**
 * Only classify a missing first actor-bound root. A restored relationship
 * during this lookup can never authorize a retry or release any payload.
 */
export async function classifyClassroomReadDenial(
  supabase: ReturnType<typeof getServiceRoleClient>,
  classroomId: string,
  unavailable: () => ApiError,
): Promise<ApiError> {
  try {
    const result = await supabase.from('classrooms').select('id').eq('id', classroomId).maybeSingle()
    const probe = classroomExistenceEnvelopeSchema.safeParse(result)
    if (!probe.success) return unavailable()
    if (probe.data.data === null) return new ApiError(404, 'Classroom not found')
    if (probe.data.data.id !== classroomId) return unavailable()
    return new ApiError(403, 'Forbidden')
  } catch {
    return unavailable()
  }
}
