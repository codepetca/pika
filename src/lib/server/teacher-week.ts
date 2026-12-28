import { formatInTimeZone, fromZonedTime } from 'date-fns-tz'
import { z } from 'zod'
import { ApiError } from '@/lib/api-error'
import { getAvailableClassroomTabs, normalizeClassroomFeatureVisibility } from '@/lib/classroom-feature-visibility'
import { normalizeClassroomThemeColor } from '@/lib/classroom-theme'
import { limitedMarkdownToPlainText } from '@/lib/limited-markdown'
import { getLessonPlanMarkdown } from '@/lib/lesson-plan-content'
import { isValidTiptapContent, parseContentField } from '@/lib/tiptap-content'
import { loadAuthorizedTodayRooms } from '@/lib/server/teacher-today'
import { isWeekStart, teacherWeekDates, type TeacherWeek } from '@/lib/teacher-week'
import type { getServiceRoleClient } from '@/lib/supabase'
import type { AuthenticatedUser } from '@/types'

const uuid = z.string().uuid().transform(value => value.toLowerCase())
const date = z.iso.date()
const root = z.object({ id: uuid, teacher_id: uuid, archived_at: z.null(), feature_visibility: z.record(z.string(), z.boolean()).nullable() })
const term = root.extend({ start_date: date.nullable(), end_date: date.nullable() })
const schemas = {
  class_days: z.object({ id: uuid, classroom_id: uuid, date, is_class_day: z.boolean() }),
  plans: z.object({ id: uuid, classroom_id: uuid, date, content_markdown: z.string().nullable(), content: z.unknown(), blueprint_archived_at: z.null() }),
  assignments: z.object({ id: uuid, classroom_id: uuid, title: z.string().max(500), due_at: z.string().datetime({ offset: true }), is_draft: z.boolean(), blueprint_archived_at: z.null() }),
  tests: z.object({ id: uuid, classroom_id: uuid, title: z.string().max(500), test_date: date, status: z.enum(['draft', 'active', 'closed']), blueprint_archived_at: z.null() }),
}
type Kind = keyof typeof schemas
const relations: Record<Kind, string> = {
  class_days: 'class_days:class_days!class_days_classroom_id_fkey(id,classroom_id,date,is_class_day)',
  plans: 'plans:lesson_plans!lesson_plans_classroom_id_fkey(id,classroom_id,date,content_markdown,content,blueprint_archived_at)',
  assignments: 'assignments:assignments!assignments_classroom_id_fkey(id,classroom_id,title,due_at,is_draft,blueprint_archived_at)',
  tests: 'tests:tests!tests_classroom_id_fkey(id,classroom_id,title,test_date,status,blueprint_archived_at)',
}
const LIMIT = 280
const ZONE = 'America/Toronto'
type Client = ReturnType<typeof getServiceRoleClient>

export async function loadTeacherWeek({ user, supabase, start }: { user: AuthenticatedUser; supabase: Client; start: string }): Promise<TeacherWeek> {
  if (!isWeekStart(start)) throw new ApiError(400, 'Invalid start')
  const identity = uuid.parse(user.id)
  const dates = teacherWeekDates(start)
  const end = new Date(`${dates[13]}T00:00:00Z`)
  end.setUTCDate(end.getUTCDate() + 1)
  const endDate = end.toISOString().slice(0, 10)
  const from = fromZonedTime(`${start}T00:00:00`, ZONE).toISOString()
  const until = fromZonedTime(`${endDate}T00:00:00`, ZONE).toISOString()
  const authorized = await loadAuthorizedTodayRooms({ user, supabase })
  const rooms: TeacherWeek['rooms'] = authorized.rooms.map(room => ({
    id: room.id, title: room.title, theme: normalizeClassroomThemeColor(room.theme_color),
    tabs: getAvailableClassroomTabs('teacher', normalizeClassroomFeatureVisibility(room.feature_visibility), false),
    start_date: null, end_date: null, partial: false,
    days: dates.map(date => ({ date, classDay: 'unknown', lesson: null, assignments: [], tests: [] })),
  }))
  if (!rooms.length) return { start, rooms, partial: authorized.limited, limited: authorized.limited }
  const ids = rooms.map(room => room.id)
  const initial = new Map(authorized.rooms.map(room => [room.id, room]))
  function validRoot(value: unknown) {
    const parsed = root.safeParse(value)
    if (!parsed.success || parsed.data.teacher_id !== identity) return null
    const original = initial.get(parsed.data.id)
    if (!original || JSON.stringify(normalizeClassroomFeatureVisibility(original.feature_visibility)) !== JSON.stringify(normalizeClassroomFeatureVisibility(parsed.data.feature_visibility))) return null
    return parsed.data.id
  }
  async function readTerms() {
    try {
      const result = await supabase.from('classrooms').select('id,teacher_id,archived_at,feature_visibility,start_date,end_date').eq('teacher_id', identity).is('archived_at', null).in('id', ids).limit(50)
      if (result.error || !Array.isArray(result.data) || result.data.length !== ids.length) return null
      const values = new Map<string, z.infer<typeof term>>()
      for (const row of result.data) {
        const parsed = term.safeParse(row); const id = validRoot(row)
        if (!parsed.success || !id || values.has(id) || (parsed.data.start_date && parsed.data.end_date && parsed.data.start_date > parsed.data.end_date)) return null
        values.set(id, parsed.data)
      }
      return values
    } catch { return null }
  }
  async function read(kind: Kind): Promise<Map<string, z.infer<(typeof schemas)[Kind]>[]> | null> {
    try {
      const field = kind === 'assignments' ? 'due_at' : kind === 'tests' ? 'test_date' : 'date'
      let query = supabase.from('classrooms').select(`id,teacher_id,archived_at,feature_visibility,${relations[kind]}`)
        .eq('teacher_id', identity).is('archived_at', null).in('id', ids).order('id')
        .gte(`${kind}.${field}`, kind === 'assignments' ? from : start).lt(`${kind}.${field}`, kind === 'assignments' ? until : endDate)
      if (kind !== 'class_days') query = query.is(`${kind}.blueprint_archived_at`, null)
      const result = await query.order(field, { referencedTable: kind }).order('id', { referencedTable: kind }).limit(LIMIT + 1, { referencedTable: kind }).limit(50)
      if (result.error || !Array.isArray(result.data) || result.data.length !== ids.length) return null
      const values = new Map<string, z.infer<(typeof schemas)[Kind]>[]>()
      for (const row of result.data as unknown[]) {
        const id = validRoot(row)
        if (!id || values.has(id)) return null
        const children = (row as Record<string, unknown>)[kind]
        const parsed = z.array(schemas[kind]).max(LIMIT + 1).safeParse(children)
        if (!parsed.success || parsed.data.some(child => child.classroom_id !== id) || new Set(parsed.data.map(child => child.id)).size !== parsed.data.length) return null
        for (const child of parsed.data) {
          const day = 'due_at' in child ? formatInTimeZone(new Date(child.due_at), ZONE, 'yyyy-MM-dd') : 'test_date' in child ? child.test_date : child.date
          if (!dates.includes(day)) return null
        }
        values.set(id, parsed.data)
      }
      return values
    } catch { return null }
  }
  const kinds: Kind[] = ['class_days', 'plans', 'assignments', 'tests']
  const [terms, ...batches] = await Promise.all([readTerms(), ...kinds.map(read)])
  let limited = authorized.limited
  for (const room of rooms) {
    const roomTerm = terms?.get(room.id)
    if (roomTerm) { room.start_date = roomTerm.start_date; room.end_date = roomTerm.end_date } else room.partial = true
    kinds.forEach((kind, index) => {
      if ((kind === 'plans' && !room.tabs.includes('calendar')) || (kind === 'assignments' && !room.tabs.includes('assignments')) || (kind === 'tests' && !room.tabs.includes('tests'))) return
      const batch = batches[index]
      if (!batch) { room.partial = true; return }
      const items = batch.get(room.id) ?? []
      if (items.length > LIMIT) { limited = true; room.partial = true }
      const seenDays = new Set<string>()
      for (const item of items.slice(0, LIMIT)) {
        const dayDate = 'due_at' in item ? formatInTimeZone(new Date(item.due_at), ZONE, 'yyyy-MM-dd') : 'test_date' in item ? item.test_date : item.date
        const day = room.days.find(value => value.date === dayDate)!
        if (kind === 'class_days' && 'is_class_day' in item) {
          if (seenDays.has(dayDate)) { day.classDay = 'unknown'; room.partial = true } else { seenDays.add(dayDate); day.classDay = item.is_class_day }
        } else if (kind === 'plans' && 'content_markdown' in item && !day.lesson) {
          let markdown = item.content_markdown ?? ''
          if (!markdown.trim()) {
            try {
              const serialized = JSON.stringify(item.content)
              if (serialized === undefined || serialized.length > 20000) throw new Error('Invalid content')
              if (typeof item.content === 'string') JSON.parse(item.content)
              const content = parseContentField(item.content)
              if (!isValidTiptapContent(content)) throw new Error('Invalid content')
              markdown = getLessonPlanMarkdown({ content_markdown: null, content }).markdown
            } catch { room.partial = true; continue }
          }
          day.lesson = limitedMarkdownToPlainText(markdown.slice(0, 20000)).split('\n').map(line => line.trim()).find(Boolean)?.slice(0, 160) ?? null
        } else if (kind === 'assignments' && 'due_at' in item) {
          day.assignments.push({ id: item.id, title: item.title, due_at: item.due_at, is_draft: item.is_draft })
        } else if (kind === 'tests' && 'test_date' in item) {
          day.tests.push({ id: item.id, title: item.title, status: item.status, test_date: item.test_date })
        }
      }
    })
  }
  return { start, rooms, partial: limited || rooms.some(room => room.partial), limited }
}
