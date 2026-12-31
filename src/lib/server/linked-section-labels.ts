import { periodRoomTitle, validatePeriods } from '@/lib/teacher-today-periods'
import type { getServiceRoleClient } from '@/lib/supabase'

export const labelKey = (title: string) => title.normalize('NFKC').trim().replace(/\s+/g, ' ').toLowerCase()

// Read only the owner's schedule when classroom names collide. Keep the same
// period labels as Week and never expose join codes to identify a destination.
export async function labelSections<T extends { classroom_id: string; title: string }>(db: ReturnType<typeof getServiceRoleClient>, actorId: string, sections: T[]) {
  const names = sections.map(section => labelKey(section.title))
  if (new Set(names).size === names.length || process.env.PIKA_TEACHER_TODAY_ENABLED !== 'true' ||
      process.env.PIKA_TEACHER_TIMETABLE_ENABLED !== 'true') return sections
  try {
    const result = await db.from('teacher_today_timetables').select('teacher_id,config').eq('teacher_id', actorId).maybeSingle()
    if (result.error || result.data?.teacher_id !== actorId) return sections
    const config = validatePeriods(result.data.config)
    if (!config.success) return sections
    return sections.map(section => {
      const period = config.data.periods.find(item => item.roomIds.includes(section.classroom_id))
      return { ...section, title: periodRoomTitle(section, period) }
    })
  } catch { return sections }
}
