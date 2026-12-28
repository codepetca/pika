import { addDays, format, parseISO } from 'date-fns'
import { formatInTimeZone, fromZonedTime } from 'date-fns-tz'

const TORONTO = 'America/Toronto'
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

/** The half-open UTC interval for the Toronto calendar day containing now. */
export function teacherTodayWindow(now: Date) {
  const date = formatInTimeZone(now, TORONTO, 'yyyy-MM-dd')
  const nextDate = format(addDays(parseISO(date), 1), 'yyyy-MM-dd')
  return {
    date,
    start: fromZonedTime(`${date}T00:00:00`, TORONTO).toISOString(),
    end: fromZonedTime(`${nextDate}T00:00:00`, TORONTO).toISOString(),
  }
}

export type TeacherHomeView = 'today' | 'classrooms'
export function teacherHomeView(value: unknown): TeacherHomeView | null {
  return value === 'today' || value === 'classrooms' ? value : null
}

// Only stable, top-level destinations may be persisted; never URLs or workspace state.
const TEACHER_TABS = ['daily', 'assignments', 'tests', 'gradebook', 'calendar', 'resources', 'announcements', 'roster', 'settings', 'blueprint'] as const
export type TeacherClassroomTab = typeof TEACHER_TABS[number]
type TabStorage = Pick<Storage, 'getItem' | 'setItem'>

function tabKey(userId: string, classroomId: string): string | null {
  if (!UUID.test(userId) || !UUID.test(classroomId)) return null
  return `pika:teacher-tab:${userId.toLowerCase()}:${classroomId.toLowerCase()}`
}

function safeTab(value: unknown): value is TeacherClassroomTab {
  return typeof value === 'string' && (TEACHER_TABS as readonly string[]).includes(value)
}

export function readTeacherClassroomTab(
  storage: TabStorage, userId: string, classroomId: string, available: readonly string[],
): TeacherClassroomTab {
  const key = tabKey(userId, classroomId)
  if (!key) return 'daily'
  try {
    const value = storage.getItem(key)
    return safeTab(value) && available.includes(value) ? value : 'daily'
  } catch {
    return 'daily'
  }
}

export function rememberTeacherClassroomTab(
  storage: TabStorage, userId: string, classroomId: string, tab: unknown,
): void {
  const key = tabKey(userId, classroomId)
  if (!key || !safeTab(tab)) return
  try { storage.setItem(key, tab) } catch { /* Storage can be unavailable. */ }
}

export function teacherHomeCookieName(userId: string): string {
  return `pika-teacher-home-${userId.toLowerCase()}`
}
