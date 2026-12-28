import { formatInTimeZone } from 'date-fns-tz'
import { z } from 'zod'

const clock = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/)
const hours = z.object({ start: clock, end: clock }).strict().refine(value => value.start < value.end)
const period = z.object({
  name: z.string().trim().min(1).max(30).regex(/^[\p{L}\p{N} .'-]+$/u),
  roomIds: z.array(z.string().uuid()).min(1).max(50),
  regular: hours,
  short: hours.nullable(),
}).strict()
export const teacherPeriodConfigSchema = z.object({
  periods: z.array(period).min(1).max(30),
  override: z.object({ date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/), schedule: z.enum(['regular', 'short']) }).strict().nullable(),
}).strict().superRefine((value, context) => {
  const ids = value.periods.flatMap(item => item.roomIds.map(id => id.toLowerCase()))
  if (ids.length > 50) context.addIssue({ code: 'custom', message: 'At most 50 classrooms are allowed.' })
  if (new Set(ids).size !== ids.length) context.addIssue({ code: 'custom', message: 'Each classroom can belong to only one period.' })
})
export type PeriodConfig = z.infer<typeof teacherPeriodConfigSchema>
export type PeriodDraft = { name: string; roomIds: string[]; regular: { start: string; end: string }; short: { start: string; end: string } | null }
export const validatePeriods = (value: unknown) => teacherPeriodConfigSchema.safeParse(value)
export const periodsKey = (userId: string) => `pika:teacher-periods:${userId}`
export function selectedSchedule(config: PeriodConfig, date: string): 'regular' | 'short' {
  return config.override?.date === date ? config.override.schedule : 'regular'
}
export function eligiblePeriodRooms<T extends { id: string; classDay: boolean | 'unknown' }>(period: PeriodDraft, rooms: T[], schedule: 'regular' | 'short'): T[] {
  if (!period[schedule]) return []
  return period.roomIds.flatMap(id => {
    const room = rooms.find(room => room.classDay === true && id.toLowerCase() === room.id.toLowerCase())
    return room ? [room] : []
  })
}
export function hasEligiblePeriods<T extends { id: string; classDay: boolean | 'unknown' }>(periods: PeriodDraft[], rooms: T[], schedule: 'regular' | 'short'): boolean {
  return periods.some(item => eligiblePeriodRooms(item, rooms, schedule).length > 0)
}
export function effectiveSchedule<T extends { id: string; classDay: boolean | 'unknown' }>(config: PeriodConfig, rooms: T[], date: string): 'regular' | 'short' {
  const selected = selectedSchedule(config, date)
  const uncertain = config.periods.some(period => period.short && period.roomIds.some(id => rooms.some(room => room.id.toLowerCase() === id.toLowerCase() && room.classDay === 'unknown')))
  return selected === 'short' && !uncertain && !hasEligiblePeriods(config.periods, rooms, 'short') ? 'regular' : selected
}
export function periodGroups<T extends { id: string; classDay: boolean | 'unknown' }>(config: PeriodConfig, rooms: T[], date: string, now: Date) {
  const schedule = effectiveSchedule(config, rooms, date)
  const clockDate = formatInTimeZone(now, 'America/Toronto', 'yyyy-MM-dd')
  const time = formatInTimeZone(now, 'America/Toronto', 'HH:mm')
  const groups = config.periods.flatMap((item, index) => {
    const times = item[schedule]
    const targets = eligiblePeriodRooms(item, rooms, schedule)
    if (!times || !targets.length) return []
    const status: 'now' | 'upcoming' | 'finished' | 'unknown' = clockDate !== date ? 'unknown' : time >= times.start && time < times.end ? 'now' : time < times.start ? 'upcoming' : 'finished'
    return [{ index, name: item.name, times, rooms: targets, status }]
  })
  const rank = { now: 0, upcoming: 1, finished: 2, unknown: 3 }
  groups.sort((a, b) => rank[a.status] - rank[b.status] || a.times.start.localeCompare(b.times.start) || a.index - b.index)
  const indicator = groups.find(group => group.status === 'now') ?? groups.find(group => group.status === 'upcoming')
  return groups.map(group => ({ ...group, indicator: group === indicator ? (group.status === 'now' ? 'Now' : 'Up next') : null }))
}
export function formatPeriodTime(time: string) {
  const [hour, minute] = time.split(':').map(Number)
  return `${hour % 12 || 12}:${String(minute).padStart(2, '0')} ${hour < 12 ? 'AM' : 'PM'}`
}
export function formatPeriodRange(start: string, end: string) {
  const a = formatPeriodTime(start), b = formatPeriodTime(end)
  return `${a.slice(-2) === b.slice(-2) ? a.slice(0, -3) : a} – ${b}`
}
