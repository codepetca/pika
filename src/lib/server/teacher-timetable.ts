import { randomUUID } from 'crypto'
import { z } from 'zod'
import { ApiError } from '@/lib/api-error'
import { loadAuthorizedTodayRooms, isTeacherTodayEnabled } from '@/lib/server/teacher-today'
import type { getServiceRoleClient } from '@/lib/supabase'
import { teacherPeriodConfigSchema, type PeriodConfig } from '@/lib/teacher-today-periods'
import { teacherTodayWindow } from '@/lib/teacher-today'
import type { AuthenticatedUser } from '@/types'

const uuid = z.string().uuid().transform(value => value.toLowerCase())
const date = z.iso.date()
export const teacherTimetableWriteSchema = z.object({ revision: uuid.nullable(), config: teacherPeriodConfigSchema.nullable(), date }).strict()
const storedRowSchema = z.object({ teacher_id: uuid, revision: uuid, config: teacherPeriodConfigSchema.nullable() }).strict()
type Client = ReturnType<typeof getServiceRoleClient>
type Write = z.infer<typeof teacherTimetableWriteSchema>
const unavailable = () => new ApiError(503, 'Timetable unavailable')
const conflict = () => new ApiError(409, 'Timetable or day changed')

export function checkTeacherTimetableAccess(user: AuthenticatedUser, expected: string | null) {
  if (!isTeacherTodayEnabled(user) || process.env.PIKA_TEACHER_TIMETABLE_ENABLED !== 'true') throw new ApiError(404, 'Not found')
  const header = uuid.safeParse(expected)
  if (!header.success || header.data !== user.id.toLowerCase()) throw new ApiError(403, 'Account changed')
}

function normalize(config: PeriodConfig | null, today: string): PeriodConfig | null {
  if (!config) return null
  return { ...config, override: config.override?.date === today ? config.override : null }
}

function filterRooms(config: PeriodConfig | null, ids: Set<string>): PeriodConfig | null {
  if (!config) return null
  const periods = config.periods.map(period => ({ ...period, roomIds: period.roomIds.filter(id => ids.has(id.toLowerCase())) })).filter(period => period.roomIds.length)
  return periods.length ? { ...config, periods } : null
}

async function roomsFor(user: AuthenticatedUser, supabase: Client) {
  const result = await loadAuthorizedTodayRooms({ user, supabase })
  if (result.limited) throw unavailable()
  return new Set(result.rooms.map(room => room.id))
}

export async function readTeacherTimetable(user: AuthenticatedUser, supabase: Client, now: Date) {
  const ids = await roomsFor(user, supabase)
  let result
  try { result = await supabase.from('teacher_today_timetables').select('teacher_id,revision,config').eq('teacher_id', user.id.toLowerCase()).maybeSingle() } catch { throw unavailable() }
  if (result.error) throw unavailable()
  if (result.data === null) return { revision: null, config: null }
  const row = storedRowSchema.safeParse(result.data)
  if (!row.success || row.data.teacher_id !== user.id.toLowerCase()) throw unavailable()
  return { revision: row.data.revision, config: filterRooms(normalize(row.data.config, teacherTodayWindow(now).date), ids) }
}

export async function writeTeacherTimetable(user: AuthenticatedUser, supabase: Client, input: Write, now: () => Date = () => new Date()) {
  const today = teacherTodayWindow(now()).date
  if (input.date !== today || (input.config?.override && input.config.override.date > today)) throw conflict()
  const ids = await roomsFor(user, supabase)
  if (input.config?.periods.some(period => period.roomIds.some(id => !ids.has(id.toLowerCase())))) throw new ApiError(400, 'Unknown classroom')
  const config = normalize(input.config, today)
  const revision = randomUUID()
  if (teacherTodayWindow(now()).date !== today) throw conflict()
  try {
    if (input.revision === null) {
      const result = await supabase.from('teacher_today_timetables').insert({ teacher_id: user.id.toLowerCase(), revision, config }).select('teacher_id,revision,config').single()
      if (result.error) { if (result.error.code === '23505') throw conflict(); throw unavailable() }
      const row = storedRowSchema.safeParse(result.data)
      if (!row.success || row.data.teacher_id !== user.id.toLowerCase() || row.data.revision !== revision) throw unavailable()
    } else {
      const result = await supabase.from('teacher_today_timetables').update({ revision, config }).eq('teacher_id', user.id.toLowerCase()).eq('revision', input.revision).select('teacher_id,revision,config').maybeSingle()
      if (result.error) throw unavailable()
      if (!result.data) throw conflict()
      const row = storedRowSchema.safeParse(result.data)
      if (!row.success || row.data.teacher_id !== user.id.toLowerCase() || row.data.revision !== revision) throw unavailable()
    }
  } catch (error) { if (error instanceof ApiError) throw error; throw unavailable() }
  return { revision, config }
}
