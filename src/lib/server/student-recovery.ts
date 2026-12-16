import { ApiError } from '@/lib/api-error'
import { getServiceRoleClient } from '@/lib/supabase'
import { rosterActorSchema } from '@/lib/validations/roster-mutations'
import { recoveryListSchema, recoveryReceiptSchema, type RecoverySelection } from '@/lib/validations/student-recovery'

const unavailable = () => new ApiError(503, 'Unable to verify recovery. Refresh the roster before trying again.')

async function recoveryRequest(actorId: string, classroomId: string, selection?: RecoverySelection) {
  const actor = rosterActorSchema.safeParse(actorId)
  if (!actor.success) throw unavailable()
  const scope = { p_actor_id: actor.data, p_classroom_id: classroomId }
  const client = getServiceRoleClient()
  let response
  try {
    response = selection
      ? await client.rpc('restore_classroom_student_v1', {
          ...scope, p_roster_id: selection.roster_id, p_generation_id: selection.generation_id,
        })
      : await client.rpc('list_recoverable_students_v1', scope)
  } catch {
    // A disconnect can follow a committed restore. Require a fresh roster read.
    throw unavailable()
  }
  const { data, error, status, count } = response
  if (error) {
    if (error.code === '42501') throw new ApiError(403, 'Only the classroom owner can recover students.')
    if (['PT409', '40001', '40P01', '55P03', '55000', '23505'].includes(error.code)) {
      throw new ApiError(409, 'Recovery is unavailable for this selection. Refresh the roster.')
    }
    throw unavailable()
  }
  if (error !== null || (status !== undefined && (status < 200 || status >= 300)) ||
      (count != null && count !== 1)) throw unavailable()
  return { data, actorId: actor.data }
}

export async function listRecoverableStudents(actorId: string, classroomId: string) {
  const response = await recoveryRequest(actorId, classroomId)
  const result = recoveryListSchema.safeParse(response.data)
  if (!result.success || result.data.actor_id !== response.actorId ||
      result.data.classroom_id !== classroomId) throw unavailable()
  return { students: result.data.students }
}

export async function restoreClassroomStudent(actorId: string, classroomId: string, selection: RecoverySelection) {
  const response = await recoveryRequest(actorId, classroomId, selection)
  const result = recoveryReceiptSchema.safeParse(response.data)
  if (!result.success || result.data.actor_id !== response.actorId ||
      result.data.classroom_id !== classroomId || result.data.roster_id !== selection.roster_id ||
      result.data.generation_id !== selection.generation_id) throw unavailable()
  return { success: true }
}
