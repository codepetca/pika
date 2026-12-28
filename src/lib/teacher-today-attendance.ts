export type TodayRoster = {
  classroomId: string
  date: string
  teacherId: string
  mode: 'bara' | 'manual'
  students: { id: string; firstName: string; lastName: string; hasLog: boolean }[]
}

const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

export function parseTodayRoster(value: unknown, roomId: string, date: string, userId: string): TodayRoster | null {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null
  const roster = value as Record<string, unknown>
  if (roster.classroomId !== roomId || roster.date !== date || roster.teacherId !== userId
    || !uuid.test(roomId) || !uuid.test(userId) || !/^\d{4}-\d{2}-\d{2}$/.test(date)
    || (roster.mode !== 'bara' && roster.mode !== 'manual') || !Array.isArray(roster.students)) return null
  const ids = new Set<string>()
  for (const item of roster.students) {
    if (!item || typeof item !== 'object' || Array.isArray(item)) return null
    const student = item as Record<string, unknown>
    if (typeof student.id !== 'string' || !uuid.test(student.id) || ids.has(student.id.toLowerCase())
      || typeof student.firstName !== 'string' || typeof student.lastName !== 'string'
      || typeof student.hasLog !== 'boolean') return null
    ids.add(student.id.toLowerCase())
  }
  return roster as TodayRoster
}
