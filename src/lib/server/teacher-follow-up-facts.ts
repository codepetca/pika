import { z } from 'zod'
import { ApiError } from '@/lib/api-error'
import { getAvailableClassroomTabs, normalizeClassroomFeatureVisibility } from '@/lib/classroom-feature-visibility'
import { authorizeSharedGradebookActor, readContextualGradebookOwner } from '@/lib/server/contextual-gradebook'
import { loadTeacherGradebook } from '@/lib/server/gradebook'
import { loadAuthorizedTodayRooms } from '@/lib/server/teacher-today'
import { isBelowFollowUpThreshold, type FollowUpReason } from '@/lib/teacher-follow-up'
import type { getServiceRoleClient } from '@/lib/supabase'
import type { AuthenticatedUser } from '@/types'

const uuid = z.string().uuid().transform(value => value.toLowerCase())
const timestamp = z.string().datetime({ offset: true })
export const followUpFactSchema = z.object({
  enrollment_id: uuid, classroom_id: uuid, student_id: uuid,
  first_name: z.string().max(500).nullable(), last_name: z.string().max(500).nullable(), email: z.string().max(320),
  guardians: z.array(z.object({ roster_id: uuid, counselor_email: z.string().max(320).nullable() }).strict()).max(100),
  missing: z.array(z.object({ id: uuid, title: z.string().max(500), due_at: timestamp }).strict()).max(1000),
  missed: z.array(z.object({ id: uuid, title: z.string().max(500) }).strict()).max(1000),
  last_contact: z.object({ contacted_at: timestamp, audience: z.enum(['student', 'guardian']) }).strict().nullable(),
}).strict()
export type FollowUpFact = z.infer<typeof followUpFactSchema> & { reasons: FollowUpReason[]; finalPercent: number | null }
type Client = ReturnType<typeof getServiceRoleClient>
const unavailable = () => new ApiError(503, 'Follow-up unavailable')

/** Facts stay server-side: callers must explicitly project names and contact details. */
export async function loadFollowUpFacts(user: AuthenticatedUser, supabase: Client, signal?: AbortSignal, classroomIds?: string[]) {
  const { rooms, limited } = await loadAuthorizedTodayRooms({ user, supabase })
  if (limited) throw unavailable()
  const enabled = rooms.map(room => ({ ...room, tabs: getAvailableClassroomTabs('teacher', normalizeClassroomFeatureVisibility(room.feature_visibility), false) }))
    .filter(room => room.tabs.some(tab => ['assignments', 'tests', 'gradebook'].includes(tab)) && (!classroomIds || classroomIds.includes(room.id)))
  if (!enabled.length) return { facts: [] as FollowUpFact[], rooms: enabled }
  const ids = enabled.map(room => room.id)
  const result = await supabase.rpc('teacher_follow_up_facts_v1', { p_teacher_id: user.id, p_classroom_ids: ids })
  if (result.error) throw unavailable()
  const parsed = z.array(followUpFactSchema).max(15000).safeParse(result.data)
  if (!parsed.success) throw unavailable()
  const seen = new Set<string>()
  for (const row of parsed.data) {
    if (!ids.includes(row.classroom_id) || seen.has(row.enrollment_id)) throw unavailable()
    seen.add(row.enrollment_id)
  }
  const actor = await authorizeSharedGradebookActor()
  if (actor.mode === 'shared' && actor.user.id.toLowerCase() !== user.id.toLowerCase()) throw unavailable()
  const grades = new Map<string, Map<string, number>>()
  const gradeRooms = enabled.filter(room => room.tabs.includes('gradebook') && parsed.data.some(row => row.classroom_id === room.id))
  // A failed room makes the whole result unavailable, never a false zero.
  for (let i = 0; i < gradeRooms.length; i += 2) {
    await Promise.all(gradeRooms.slice(i, i + 2).map(async room => {
      const book = actor.mode === 'shared'
        ? await readContextualGradebookOwner({ actorId: user.id, classroomId: room.id, selectedStudentId: null, signal })
        : await loadTeacherGradebook({ teacherId: user.id, classroomId: room.id, selectedStudentId: null })
      grades.set(room.id, new Map(book.students.filter(student => isBelowFollowUpThreshold(student.final_percent)).map(student => [student.student_id.toLowerCase(), student.final_percent as number])))
    }))
  }
  // Gradebook reads can be slow. Re-authorize scope and fetch identities only
  // after they finish so stale roster or enrollment data is never projected.
  const latest = await loadAuthorizedTodayRooms({ user, supabase })
  if (latest.limited) throw unavailable()
  const finalRooms = latest.rooms.map(room => ({ ...room, tabs: getAvailableClassroomTabs('teacher', normalizeClassroomFeatureVisibility(room.feature_visibility), false) }))
    .filter(room => room.tabs.some(tab => ['assignments', 'tests', 'gradebook'].includes(tab)) && (!classroomIds || classroomIds.includes(room.id)))
  const scope = (items: typeof enabled) => items.map(room => `${room.id}:${room.tabs.slice().sort().join(',')}`).sort().join('|')
  if (scope(enabled) !== scope(finalRooms)) throw unavailable()
  const finalResult = await supabase.rpc('teacher_follow_up_facts_v1', { p_teacher_id: user.id, p_classroom_ids: ids })
  if (finalResult.error) throw unavailable()
  const finalParsed = z.array(followUpFactSchema).max(15000).safeParse(finalResult.data)
  if (!finalParsed.success) throw unavailable()
  const finalSeen = new Set<string>()
  for (const row of finalParsed.data) {
    if (!ids.includes(row.classroom_id) || finalSeen.has(row.enrollment_id)) throw unavailable()
    finalSeen.add(row.enrollment_id)
  }
  // Gradebook results must not be associated with a newly enrolled identity.
  const initialIdentities = new Map(parsed.data.map(row => [row.enrollment_id, `${row.classroom_id}:${row.student_id}`]))
  for (const row of finalParsed.data) {
    if (initialIdentities.get(row.enrollment_id) !== `${row.classroom_id}:${row.student_id}`) throw unavailable()
  }
  const facts = finalParsed.data.map(row => {
    const room = enabled.find(item => item.id === row.classroom_id)!
    const reasons: FollowUpReason[] = []
    if (room.tabs.includes('assignments') && row.missing.length) reasons.push('missing')
    if (room.tabs.includes('tests') && row.missed.length) reasons.push('missed')
    const finalPercent = grades.get(room.id)?.get(row.student_id) ?? null
    if (finalPercent !== null) reasons.push('below60')
    return { ...row, missing: room.tabs.includes('assignments') ? row.missing : [], missed: room.tabs.includes('tests') ? row.missed : [], finalPercent, reasons }
  })
  return { facts, rooms: finalRooms }
}
