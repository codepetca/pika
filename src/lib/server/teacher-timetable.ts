import { createHash, randomUUID } from 'crypto'
import { z } from 'zod'
import { ApiError } from '@/lib/api-error'
import { loadAuthorizedTodayRooms, isTeacherTodayEnabled } from '@/lib/server/teacher-today'
import type { getServiceRoleClient } from '@/lib/supabase'
import { teacherPeriodConfigSchema, type PeriodConfig } from '@/lib/teacher-today-periods'
import { teacherTodayWindow } from '@/lib/teacher-today'
import type { AuthenticatedUser } from '@/types'

const uuid = z.string().uuid().transform(value => value.toLowerCase())
const date = z.iso.date()
const wireRevision = z.string().regex(/^[0-9a-f]{64}$/)
export const teacherTimetableWriteSchema = z.union([
  z.object({ revision: wireRevision.nullable(), config: teacherPeriodConfigSchema.nullable(), date }).strict(),
  z.object({ action: z.literal('apply'), revision: wireRevision, date, schedule: z.enum(['regular', 'short']) }).strict(),
])
const storedRowSchema = z.object({ teacher_id: uuid, revision: uuid, config: teacherPeriodConfigSchema.nullable() }).strict()
type Client = ReturnType<typeof getServiceRoleClient>
type Write = z.infer<typeof teacherTimetableWriteSchema>
const unavailable = () => new ApiError(503, 'Timetable unavailable')
const conflict = () => new ApiError(409, 'Timetable changed')
const staleDay = () => new ApiError(412, 'Day changed')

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

function projectedRevision(revision: string, config: PeriodConfig | null, ids: Set<string>): string {
  const visible = [...new Set((config?.periods ?? []).flatMap(period => period.roomIds).filter(id => ids.has(id)))].sort()
  return createHash('sha256').update(JSON.stringify([revision, visible])).digest('hex')
}

async function roomsFor(user: AuthenticatedUser, supabase: Client) {
  const result = await loadAuthorizedTodayRooms({ user, supabase })
  if (result.limited) throw unavailable()
  return new Set(result.rooms.map(room => room.id.toLowerCase()))
}

export async function readTeacherTimetable(user: AuthenticatedUser, supabase: Client, now: Date) {
  const ids = await roomsFor(user, supabase)
  let result
  try { result = await supabase.from('teacher_today_timetables').select('teacher_id,revision,config').eq('teacher_id', user.id.toLowerCase()).maybeSingle() } catch { throw unavailable() }
  if (result.error) throw unavailable()
  if (result.data === null) return { revision: null, config: null }
  const row = storedRowSchema.safeParse(result.data)
  if (!row.success || row.data.teacher_id !== user.id.toLowerCase()) throw unavailable()
  return { revision: projectedRevision(row.data.revision, row.data.config, ids), config: filterRooms(normalize(row.data.config, teacherTodayWindow(now).date), ids) }
}

function mergeHidden(saved: PeriodConfig | null, edited: PeriodConfig | null, ids: Set<string>): PeriodConfig | null {
  const periods = edited?.periods.map(period => ({ ...period, roomIds: [...period.roomIds] })) ?? []
  for (const original of saved?.periods ?? []) {
    const hidden = original.roomIds.filter(id => !ids.has(id))
    if (!hidden.length) continue
    const visible = original.roomIds.filter(id => ids.has(id))
    const matches = visible.length ? periods.filter(period => period.roomIds.length === visible.length && visible.every(id => period.roomIds.includes(id))) : []
    // A unique exact visible group is the only safe anchor for hidden members.
    if (matches.length === 1) matches[0].roomIds = [...original.roomIds]
    else periods.push({ ...original, roomIds: hidden })
  }
  if (!periods.length) return null
  const merged = teacherPeriodConfigSchema.safeParse({ periods, override: edited?.override ?? null })
  if (!merged.success) throw new ApiError(400, 'Timetable exceeds limits')
  return merged.data
}

export async function writeTeacherTimetable(user: AuthenticatedUser, supabase: Client, input: Write, now: () => Date = () => new Date()) {
  const today = teacherTodayWindow(now()).date
  if (input.date !== today) throw staleDay()
  if ('config' in input && input.config?.override && input.config.override.date > today) throw conflict()
  const ids = await roomsFor(user, supabase)
  let result
  try { result = await supabase.from('teacher_today_timetables').select('teacher_id,revision,config').eq('teacher_id', user.id.toLowerCase()).maybeSingle() } catch { throw unavailable() }
  if (result.error) throw unavailable()
  let saved: PeriodConfig | null = null
  let storedRevision: string | null = null
  if (result.data) {
    const row = storedRowSchema.safeParse(result.data)
    if (!row.success || row.data.teacher_id !== user.id.toLowerCase()) throw unavailable()
    saved = row.data.config
    storedRevision = row.data.revision
  }
  const currentRevision = storedRevision === null ? null : projectedRevision(storedRevision, saved, ids)
  if (currentRevision !== input.revision) throw conflict()
  if ('config' in input && input.config?.periods.some(period => period.roomIds.some(id => !ids.has(id.toLowerCase())))) throw new ApiError(400, 'Unknown classroom')
  let config: PeriodConfig | null
  if ('action' in input) {
    if (!saved || !saved.periods.some(period => period[input.schedule] && period.roomIds.some(id => ids.has(id)))) throw new ApiError(400, 'No available periods for schedule')
    config = { ...saved, override: { date: today, schedule: input.schedule } }
  } else {
    const normalizedSaved = normalize(saved, today)
    config = mergeHidden(normalizedSaved, input.config, ids)
    if (config) {
      const override = normalizedSaved?.override ?? null
      config.override = override?.schedule === 'short' && !config.periods.some(period => period.short) ? null : override
    }
  }
  const revision = randomUUID()
  if (teacherTodayWindow(now()).date !== today) throw staleDay()
  try {
    if (storedRevision === null) {
      const result = await supabase.from('teacher_today_timetables').insert({ teacher_id: user.id.toLowerCase(), revision, config }).select('teacher_id,revision,config').single()
      if (result.error) { if (result.error.code === '23505') throw conflict(); throw unavailable() }
      const row = storedRowSchema.safeParse(result.data)
      if (!row.success || row.data.teacher_id !== user.id.toLowerCase() || row.data.revision !== revision) throw unavailable()
    } else {
      const result = await supabase.from('teacher_today_timetables').update({ revision, config }).eq('teacher_id', user.id.toLowerCase()).eq('revision', storedRevision).select('teacher_id,revision,config').maybeSingle()
      if (result.error) throw unavailable()
      if (!result.data) throw conflict()
      const row = storedRowSchema.safeParse(result.data)
      if (!row.success || row.data.teacher_id !== user.id.toLowerCase() || row.data.revision !== revision) throw unavailable()
    }
  } catch (error) { if (error instanceof ApiError) throw error; throw unavailable() }
  return { revision: projectedRevision(revision, config, ids), config: filterRooms(config, ids) }
}
