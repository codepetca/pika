import { z } from 'zod'
import { ApiError } from '@/lib/api-error'
import { canAccessClassroom } from '@/lib/access/classroom-policy'
import { getAvailableClassroomTabs, normalizeClassroomFeatureVisibility, type ClassroomTabId } from '@/lib/classroom-feature-visibility'
import { normalizeClassroomThemeColor, type ClassroomThemeColor } from '@/lib/classroom-theme'
import { limitedMarkdownToPlainText } from '@/lib/limited-markdown'
import { getLessonPlanMarkdown } from '@/lib/lesson-plan-content'
import { isValidTiptapContent, parseContentField } from '@/lib/tiptap-content'
import { resolveClassroomAccessFromRecord } from '@/lib/server/classroom-access'
import { resolveClassroomExperienceAdmission } from '@/lib/server/classroom-experience-admission'
import { classroomPageAdmission } from '@/lib/server/classroom-page-access'
import type { getServiceRoleClient } from '@/lib/supabase'
import { teacherTodayWindow } from '@/lib/teacher-today'
import type { AuthenticatedUser } from '@/types'

const uuid = z.string().uuid().transform(value => value.toLowerCase())
const roomSchema = z.object({ id: uuid, teacher_id: uuid, archived_at: z.null(), title: z.string().max(500), theme_color: z.string().nullable(), position: z.number(), feature_visibility: z.record(z.string(), z.boolean()).nullable() })
const rootSchema = z.object({ id: uuid, teacher_id: uuid, archived_at: z.null(), feature_visibility: z.record(z.string(), z.boolean()).nullable() })
const daySchema = z.object({ id: uuid, classroom_id: uuid, date: z.string(), is_class_day: z.boolean() })
const lessonSchema = z.object({ id: uuid, classroom_id: uuid, date: z.string(), content_markdown: z.string().nullable(), content: z.unknown(), blueprint_archived_at: z.null() })
const assignmentSchema = z.object({ id: uuid, classroom_id: uuid, title: z.string().max(500), due_at: z.string().datetime({ offset: true }), is_draft: z.boolean(), blueprint_archived_at: z.null() })
const testSchema = z.object({ id: uuid, classroom_id: uuid, title: z.string().max(500), test_date: z.string(), status: z.string().max(100), blueprint_archived_at: z.null() })
const ROOM_LIMIT = 50
const ITEM_LIMIT = 20
const unavailable = () => new ApiError(503, 'Unable to load teacher today')
type Client = ReturnType<typeof getServiceRoleClient>
type Kind = 'class_days' | 'plans' | 'assignments' | 'tests'

export type TeacherTodayRoom = {
  id: string; title: string; theme: ClassroomThemeColor; tabs: ClassroomTabId[]
  classDay: boolean | 'unknown'; lesson: string | null
  assignments: { id: string; title: string; due_at: string; draft: boolean }[]
  tests: { id: string; title: string; status: string }[]
  partial: boolean; limited: boolean; unavailable: Kind[]
}
export type TeacherToday = { date: string; rooms: TeacherTodayRoom[]; partial: boolean; limited: boolean; unavailable: boolean }

/** The caller must supply an actor obtained from the authenticated server session. */
export function isTeacherTodayEnabled(user: Pick<AuthenticatedUser, 'id' | 'role'> | null | undefined): boolean {
  return process.env.PIKA_TEACHER_TODAY_ENABLED === 'true' && user?.role === 'teacher' && uuid.safeParse(user.id).success
}

export async function loadAuthorizedTodayRooms({ user, supabase }: { user: AuthenticatedUser; supabase: Client }) {
  if (!isTeacherTodayEnabled(user)) throw new ApiError(404, 'Not found')
  const identity = uuid.parse(user.id)
  try { await classroomPageAdmission(user); await resolveClassroomExperienceAdmission(user) } catch { throw unavailable() }
  let result: { data: unknown; error: unknown }
  try {
    result = await supabase.from('classrooms').select('id,teacher_id,archived_at,title,theme_color,position,feature_visibility')
      .eq('teacher_id', identity).is('archived_at', null).order('position').order('id').limit(ROOM_LIMIT + 1)
  } catch { throw unavailable() }
  if (result.error) throw unavailable()
  const parsed = z.array(roomSchema).max(ROOM_LIMIT + 1).safeParse(result.data)
  if (!parsed.success || parsed.data.some(row => row.teacher_id !== identity) || new Set(parsed.data.map(row => row.id)).size !== parsed.data.length) throw unavailable()
  const limited = parsed.data.length > ROOM_LIMIT
  const rooms = parsed.data.slice(0, ROOM_LIMIT)
  for (const room of rooms) {
    const context = await resolveClassroomAccessFromRecord(identity, room.id, room, { supabase }).catch(() => { throw unavailable() })
    if (!canAccessClassroom(context, 'manage')) throw unavailable()
  }
  return { rooms, limited }
}

export async function loadTeacherToday({ user, supabase, now }: { user: AuthenticatedUser; supabase: Client; now: Date }): Promise<TeacherToday> {
  if (!isTeacherTodayEnabled(user)) throw new ApiError(404, 'Not found')
  const identity = uuid.parse(user.id)
  if (!(now instanceof Date) || !Number.isFinite(now.getTime())) throw unavailable()
  const window = teacherTodayWindow(now)
  const { rooms, limited } = await loadAuthorizedTodayRooms({ user, supabase })
  const output: TeacherTodayRoom[] = rooms.map(room => ({
    id: room.id, title: room.title, theme: normalizeClassroomThemeColor(room.theme_color),
    tabs: getAvailableClassroomTabs('teacher', normalizeClassroomFeatureVisibility(room.feature_visibility), false),
    classDay: 'unknown', lesson: null, assignments: [], tests: [], partial: false, limited: false, unavailable: [],
  }))
  if (!rooms.length) return { date: window.date, rooms: output, limited, partial: false, unavailable: false }
  const ids = rooms.map(room => room.id)
  const definitions = {
    class_days: { relation: 'class_days:class_days!class_days_classroom_id_fkey(id,classroom_id,date,is_class_day)', date: 'date', schema: daySchema },
    plans: { relation: 'plans:lesson_plans!lesson_plans_classroom_id_fkey(id,classroom_id,date,content_markdown,content,blueprint_archived_at)', date: 'date', schema: lessonSchema },
    assignments: { relation: 'assignments:assignments!assignments_classroom_id_fkey(id,classroom_id,title,due_at,is_draft,blueprint_archived_at)', date: 'due_at', schema: assignmentSchema },
    tests: { relation: 'tests:tests!tests_classroom_id_fkey(id,classroom_id,title,test_date,status,blueprint_archived_at)', date: 'test_date', schema: testSchema },
  } as const
  async function read(kind: Kind): Promise<Map<string, unknown[]> | null> {
    const def = definitions[kind]
    try {
      let query = supabase.from('classrooms').select(`id,teacher_id,archived_at,feature_visibility,${def.relation}`)
        .eq('teacher_id', identity).is('archived_at', null).in('id', ids).order('id')
      if (kind === 'assignments') query = query.gte(`${kind}.${def.date}`, window.start).lt(`${kind}.${def.date}`, window.end)
      else query = query.eq(`${kind}.${def.date}`, window.date)
      if (kind !== 'class_days') query = query.is(`${kind}.blueprint_archived_at`, null)
      if (kind === 'assignments') query = query.order('due_at', { referencedTable: kind })
      const response = await query.order('id', { referencedTable: kind }).limit(ITEM_LIMIT + 1, { referencedTable: kind }).limit(ROOM_LIMIT)
      if (response.error || !Array.isArray(response.data) || response.data.length !== rooms.length) return null
      const rows = new Map<string, unknown[]>()
      for (const value of response.data as unknown[]) {
        const root = rootSchema.safeParse(value)
        if (!root.success || root.data.teacher_id !== identity || !ids.includes(root.data.id) || rows.has(root.data.id)) return null
        const initial = rooms.find(room => room.id === root.data.id)
        if (!initial || JSON.stringify(normalizeClassroomFeatureVisibility(initial.feature_visibility)) !== JSON.stringify(normalizeClassroomFeatureVisibility(root.data.feature_visibility))) return null
        const children = (value as Record<string, unknown>)[kind]
        if (!Array.isArray(children) || children.length > ITEM_LIMIT + 1) return null
        const checked = z.array(def.schema).safeParse(children)
        if (!checked.success || checked.data.some(child => child.classroom_id !== root.data.id)) return null
        if (new Set(checked.data.map(child => child.id)).size !== checked.data.length) return null
        for (const child of checked.data) {
          if (kind === 'assignments') {
            const due = (child as z.infer<typeof assignmentSchema>).due_at
            const time = Date.parse(due)
            if (!Number.isFinite(time) || time < Date.parse(window.start) || time >= Date.parse(window.end)) return null
          } else if ((child as { date?: string; test_date?: string }).date !== window.date && (child as { test_date?: string }).test_date !== window.date) return null
        }
        rows.set(root.data.id, checked.data)
      }
      return rows
    } catch { return null }
  }
  const kinds: Kind[] = ['class_days', 'plans', 'assignments', 'tests']
  const batches = await Promise.all(kinds.map(read))
  for (const room of output) {
    for (let i = 0; i < kinds.length; i++) {
      const kind = kinds[i]
      if ((kind === 'assignments' && !room.tabs.includes('assignments')) || (kind === 'tests' && !room.tabs.includes('tests'))) continue
      const batch = batches[i]
      if (!batch) { room.partial = true; room.unavailable.push(kind); continue }
      const items = batch.get(room.id) ?? []
      if (items.length > ITEM_LIMIT) { room.limited = true; room.partial = true }
      const bounded = items.slice(0, ITEM_LIMIT)
      if (kind === 'class_days') {
        if (bounded.length === 1) room.classDay = (bounded[0] as z.infer<typeof daySchema>).is_class_day
        else if (bounded.length > 1) { room.partial = true; room.unavailable.push(kind) }
      } else if (kind === 'plans') {
        for (const item of bounded as z.infer<typeof lessonSchema>[]) {
          let markdown = item.content_markdown ?? ''
          if (!markdown.trim()) {
            try {
              const serialized = JSON.stringify(item.content)
              if (serialized === undefined || serialized.length > 20_000) throw new Error('Invalid lesson content')
              // parseContentField intentionally hides malformed JSON, so validate strings first.
              if (typeof item.content === 'string') JSON.parse(item.content)
              const content = parseContentField(item.content)
              if (!isValidTiptapContent(content)) throw new Error('Invalid lesson content')
              markdown = getLessonPlanMarkdown({ content_markdown: null, content }).markdown
            } catch { room.partial = true; if (!room.unavailable.includes(kind)) room.unavailable.push(kind) }
          }
          const line = limitedMarkdownToPlainText(markdown.slice(0, 20_000)).split('\n').map(s => s.trim()).find(Boolean)
          if (line) { room.lesson = line.slice(0, 160); break }
        }
      } else if (kind === 'assignments') room.assignments = (bounded as z.infer<typeof assignmentSchema>[]).map(item => ({ id: item.id, title: item.title, due_at: item.due_at, draft: item.is_draft }))
      else room.tests = (bounded as z.infer<typeof testSchema>[]).map(item => ({ id: item.id, title: item.title, status: item.status }))
    }
  }
  return { date: window.date, rooms: output, limited, partial: output.some(room => room.partial), unavailable: false }
}
