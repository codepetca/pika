import { z } from 'zod'
import { attendanceMembershipVersion } from '@/lib/server/attendance-membership-version'
import { ApiError } from '@/lib/api-error'
import { entryHasContent } from '@/lib/attendance'
import { normalizeClassroomFeatureVisibility } from '@/lib/classroom-feature-visibility'
import { compareByNameFields } from '@/lib/table-sort'
import { teacherTodayWindow } from '@/lib/teacher-today'
import { loadAuthorizedTodayRooms, isTeacherTodayEnabled } from '@/lib/server/teacher-today'
import { getBaraAttendanceClassroomAccess } from '@/lib/server/bara-attendance-scope'
import type { getServiceRoleClient } from '@/lib/supabase'
import type { AuthenticatedUser } from '@/types'

const uuid = z.string().uuid().transform(value => value.toLowerCase())
export const teacherTodayRosterQuerySchema = z.object({ classroom_id: uuid, date: z.iso.date() }).strict()
const daySchema = z.object({ id: uuid, classroom_id: uuid, date: z.iso.date(), is_class_day: z.boolean(), classroom: z.object({ id: uuid, teacher_id: uuid, archived_at: z.null() }) })
const entrySchema = z.object({ id: uuid, classroom_id: uuid, student_id: uuid, date: z.iso.date(), text: z.string() })
const enrollmentSchema = z.object({
  id: uuid, classroom_id: uuid, student_id: uuid,
  classroom: z.object({ id: uuid, teacher_id: uuid, archived_at: z.null() }),
  learner: z.object({ id: uuid, email: z.string(), profile: z.object({ user_id: uuid, first_name: z.string(), last_name: z.string() }).nullable(), selected: z.array(entrySchema).max(1) }),
})
const unavailable = () => new ApiError(503, 'Unable to verify roster')

type Client = ReturnType<typeof getServiceRoleClient>
export function checkTeacherTodayRosterAccess(user: AuthenticatedUser, header: string | null) {
  if (!isTeacherTodayEnabled(user)
    || process.env.PIKA_TEACHER_TIMETABLE_ENABLED !== 'true'
    || process.env.PIKA_TEACHER_LIVE_PERIOD_ENABLED !== 'true') throw new ApiError(404, 'Not found')
  const parsed = uuid.safeParse(header)
  if (!parsed.success || parsed.data !== user.id.toLowerCase()) throw new ApiError(403, 'Account changed')
}

export async function readTeacherTodayRoster(user: AuthenticatedUser, supabase: Client, input: z.infer<typeof teacherTodayRosterQuerySchema>, now: Date) {
  const teacherId = uuid.parse(user.id)
  const { classroom_id: classroomId, date } = input
  if (date !== teacherTodayWindow(now).date) throw new ApiError(412, 'Day changed')
  const rooms = await loadAuthorizedTodayRooms({ user, supabase })
  if (rooms.limited) throw unavailable()
  const room = rooms.rooms.find(value => value.id === classroomId)
  if (!room) throw new ApiError(404, 'Classroom not found')
  let dayResult
  try {
    dayResult = await supabase.from('class_days').select('id,classroom_id,date,is_class_day,classroom:classrooms!inner(id,teacher_id,archived_at)')
      .eq('classroom_id', classroomId).eq('date', date).eq('classroom.teacher_id', teacherId).is('classroom.archived_at', null).limit(2)
  } catch { throw unavailable() }
  const days = z.array(daySchema).max(2).safeParse(dayResult.data)
  if (dayResult.error || !days.success || days.data.length > 1 || days.data.some(day => day.classroom_id !== classroomId || day.date !== date || day.classroom.id !== classroomId || day.classroom.teacher_id !== teacherId)) throw unavailable()
  if (!days.data.length || !days.data[0].is_class_day) throw new ApiError(404, 'Not a class day')
  let mode: 'bara' | 'manual'
  try {
    if (!normalizeClassroomFeatureVisibility(room.feature_visibility).attendance) {
      mode = 'manual'
    } else {
      const access = await getBaraAttendanceClassroomAccess({ supabase, teacherId, classroomId, now })
      if (access.state === 'not_configured') throw unavailable()
      mode = access.state === 'ready' ? 'bara' : 'manual'
    }
  } catch { throw unavailable() }
  const students: Array<{ id: string; firstName: string; lastName: string; hasLog: boolean; username: string; enrollmentId: string }> = []
  const seen = new Set<string>()
  let lastId: string | undefined
  for (;;) {
    let result
    try {
      let query = supabase.from('classroom_enrollments').select(`id,classroom_id,student_id,classroom:classrooms!inner(id,teacher_id,archived_at),learner:users!classroom_enrollments_student_id_fkey(id,email,profile:student_profiles!student_profiles_user_id_fkey(user_id,first_name,last_name),selected:entries!entries_student_id_fkey(id,classroom_id,student_id,date,text))`)
        .eq('classroom_id', classroomId).eq('classroom.teacher_id', teacherId).is('classroom.archived_at', null)
        .eq('learner.selected.classroom_id', classroomId).eq('learner.selected.date', date)
      if (lastId) query = query.gt('id', lastId)
      result = await query.order('id', { ascending: true }).limit(2, { referencedTable: 'learner.selected' }).limit(1000)
    } catch { throw unavailable() }
    const page = z.array(enrollmentSchema).max(1000).safeParse(result.data)
    if (result.error || !page.success) throw unavailable()
    for (const row of page.data) {
      if (row.classroom_id !== classroomId || row.classroom.id !== classroomId
        || row.classroom.teacher_id !== teacherId || row.learner.id !== row.student_id
        || (row.learner.profile && row.learner.profile.user_id !== row.student_id)
        || seen.has(row.student_id) || (lastId && row.id <= lastId)
        || row.learner.selected.some(entry => entry.classroom_id !== classroomId
          || entry.student_id !== row.student_id || entry.date !== date)) throw unavailable()
      seen.add(row.student_id); lastId = row.id
      const username = row.learner.email.split('@')[0]
      const firstName = row.learner.profile?.first_name ?? ''
      const lastName = row.learner.profile?.last_name ?? ''
      students.push({ id: row.student_id, enrollmentId: row.id, firstName, lastName, username, hasLog: Boolean(row.learner.selected[0] && entryHasContent(row.learner.selected[0])) })
    }
    if (page.data.length < 1000) break
    if (!lastId) throw unavailable()
  }
  students.sort((a, b) => compareByNameFields({ ...a, id: a.username }, { ...b, id: b.username }, 'last_name', 'asc') || a.id.localeCompare(b.id))
  const membershipVersion = attendanceMembershipVersion(students.map(student => ({ student_id: student.id, id: student.enrollmentId })))
  return { classroomId, date, teacherId, mode, ...(mode === 'manual' ? { membershipVersion } : {}), students: students.map(({ username, enrollmentId, ...student }) => ({ ...student, ...(mode === 'bara' ? { enrollmentId } : {}), firstName: student.firstName || student.lastName ? student.firstName : username })) }
}
