import { formatInTimeZone } from 'date-fns-tz'
import { z } from 'zod'
import { ApiError } from '@/lib/api-error'
import { getAvailableClassroomTabs, normalizeClassroomFeatureVisibility } from '@/lib/classroom-feature-visibility'
import { type LessonShareSource, type LessonShareTarget, type LessonShareWrite } from '@/lib/lesson-sharing'
import { periodRoomTitle, validatePeriods } from '@/lib/teacher-today-periods'
import { parsePlan } from '@/lib/teacher-today-lesson'
import { getServiceRoleClient } from '@/lib/supabase'
import { saveTeacherWeekLesson } from '@/lib/server/teacher-week-lesson'
import { lessonPlanDateSchema } from '@/lib/validations/lesson-plan-mutations'

const uuid = z.string().uuid().transform(value => value.toLowerCase())
const planSchema = z.object({
  id: uuid, classroom_id: uuid, date: lessonPlanDateSchema, content: z.unknown(),
  content_markdown: z.string(), blueprint_archived_at: z.null(), updated_at: z.string().datetime({ offset: true }),
  source_artifact_id: uuid, source_blueprint_version_id: uuid,
})
const roomSchema = z.object({
  id: uuid, title: z.string(), teacher_id: uuid, archived_at: z.null(), start_date: lessonPlanDateSchema,
  end_date: lessonPlanDateSchema, source_blueprint_id: uuid, feature_visibility: z.record(z.string(), z.boolean()).nullable(),
  plans: z.array(planSchema).max(2),
})
const daySchema = z.object({ classroom_id: uuid, date: lessonPlanDateSchema, is_class_day: z.boolean() })
type Room = z.infer<typeof roomSchema>
const conflict = () => new ApiError(409, 'Lesson changed elsewhere. Refresh and try again.')
const unavailable = () => new ApiError(503, 'Unable to verify shared lessons')

function identityMatches(plan: { id: string; classroom_id: string; date: string; updated_at: string }, identity: { id: string; classroom_id: string; date: string; updated_at: string }) {
  return plan.id === identity.id && plan.classroom_id === identity.classroom_id && plan.date === identity.date && plan.updated_at === identity.updated_at
}

const labelKey = (title: string) => title.normalize('NFKC').trim().replace(/\s+/g, ' ').toLowerCase()

// Read only the owner's schedule when classroom names collide. Keep the same
// period labels as Week and never expose join codes to identify a destination.
async function labelSections(db: ReturnType<typeof getServiceRoleClient>, actorId: string, sections: LessonShareTarget[]) {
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

async function candidates(actorId: string, source: LessonShareSource): Promise<{ source: LessonShareTarget; targets: LessonShareTarget[] }> {
  const db = getServiceRoleClient()
  let rows: unknown
  try {
    const result = await db.from('classrooms').select('id,title,teacher_id,archived_at,start_date,end_date,source_blueprint_id,feature_visibility,plans:lesson_plans!lesson_plans_classroom_id_fkey!inner(id,classroom_id,date,content,content_markdown,blueprint_archived_at,updated_at,source_artifact_id,source_blueprint_version_id)')
      .eq('teacher_id', actorId).is('archived_at', null).is('plans.blueprint_archived_at', null)
      .eq('plans.source_artifact_id', source.source_artifact_id).eq('plans.source_blueprint_version_id', source.source_blueprint_version_id)
      .limit(2, { referencedTable: 'plans' }).limit(51)
    if (result.error) throw unavailable()
    rows = result.data
  } catch { throw unavailable() }
  const parsed = z.array(roomSchema).max(50).safeParse(rows)
  if (!parsed.success) throw unavailable()
  const rooms = parsed.data
  if (new Set(rooms.map(room => room.id)).size !== rooms.length || rooms.some(room => room.teacher_id !== actorId || room.plans.some(plan => plan.classroom_id !== room.id || plan.source_artifact_id !== source.source_artifact_id || plan.source_blueprint_version_id !== source.source_blueprint_version_id))) throw unavailable()
  const sourceRoom = rooms.find(room => room.id === source.classroom_id)
  if (!sourceRoom || sourceRoom.plans.length !== 1 || !identityMatches(sourceRoom.plans[0], source)) throw conflict()
  const today = formatInTimeZone(new Date(), 'America/Toronto', 'yyyy-MM-dd')
  function eligible(room: Room): boolean {
    const plan = room.plans[0]
    return room.plans.length === 1 && room.start_date <= room.end_date && plan.date >= room.start_date && plan.date <= room.end_date &&
      room.source_blueprint_id === sourceRoom!.source_blueprint_id && room.start_date <= sourceRoom!.end_date && room.end_date >= sourceRoom!.start_date &&
      getAvailableClassroomTabs('teacher', normalizeClassroomFeatureVisibility(room.feature_visibility), false).includes('calendar')
  }
  if (!eligible(sourceRoom)) throw conflict()
  const relevant = rooms.filter(room => eligible(room) && (room.id === source.classroom_id || room.plans[0].date >= today))
  let days: unknown
  try {
    const result = await db.from('class_days').select('classroom_id,date,is_class_day').in('classroom_id', relevant.map(room => room.id)).in('date', [...new Set(relevant.map(room => room.plans[0].date))]).limit(2501)
    if (result.error) throw unavailable()
    days = result.data
  } catch { throw unavailable() }
  const validatedDays = z.array(daySchema).max(2500).safeParse(days)
  if (!validatedDays.success) throw unavailable()
  const ids = new Set(relevant.map(room => room.id))
  const dates = new Set(relevant.map(room => room.plans[0].date))
  const dayMap = new Map<string, boolean>()
  for (const day of validatedDays.data) {
    const key = `${day.classroom_id}:${day.date}`
    if (!ids.has(day.classroom_id) || !dates.has(day.date) || dayMap.has(key)) throw unavailable()
    dayMap.set(key, day.is_class_day)
  }
  const safe = relevant.flatMap(room => {
    const plan = room.plans[0]
    if (dayMap.get(`${room.id}:${plan.date}`) !== true) return []
    try {
      const parsedPlan = parsePlan(plan, room.id, plan.date)
      return [{ classroom_id: room.id, id: plan.id, date: plan.date, updated_at: plan.updated_at, title: room.title, markdown: parsedPlan.markdown }]
    } catch { return [] }
  })
  const verifiedSource = safe.find(item => identityMatches(item, source))
  if (!verifiedSource) throw conflict()
  const labeled = await labelSections(db, actorId, safe)
  // Compare every candidate, even if one currently has identical text and
  // would be filtered out of the preview. It is still a possible namesake.
  const targets = labeled.filter(item => item.classroom_id !== source.classroom_id &&
    labelKey(item.title) && !labeled.some(other => other.classroom_id !== item.classroom_id &&
      labelKey(other.title) === labelKey(item.title)))
  return { source: verifiedSource, targets }
}

export async function loadLessonShareTargets(actorId: string, source: LessonShareSource): Promise<LessonShareTarget[]> {
  const result = await candidates(actorId, source)
  return result.targets.filter(target => target.markdown !== result.source.markdown)
}

export async function writeSharedLesson(actorId: string, input: LessonShareWrite): Promise<LessonShareTarget> {
  if (input.source.classroom_id === input.target.classroom_id) throw conflict()
  const result = await candidates(actorId, input.source)
  const target = result.targets.find(item => identityMatches(item, input.target))
  if (!target) throw conflict()
  const saved = await saveTeacherWeekLesson(actorId, { classroom_id: target.classroom_id, date: target.date, expected_id: target.id, expected_updated_at: target.updated_at, content_markdown: input.content_markdown, mutation: input.mutation })
  if (!saved.applied) throw conflict()
  const plan = saved.lesson_plan
  if (!plan || plan.id !== target.id || plan.classroom_id !== target.classroom_id || plan.date !== target.date || plan.source_artifact_id !== input.source.source_artifact_id || plan.source_blueprint_version_id !== input.source.source_blueprint_version_id || Date.parse(plan.updated_at) <= Date.parse(target.updated_at)) throw unavailable()
  try {
    const verified = parsePlan(plan, target.classroom_id, target.date)
    if (verified.markdown !== input.content_markdown.replace(/\r\n?/g, '\n')) throw unavailable()
    return { ...target, updated_at: verified.updatedAt, markdown: verified.markdown }
  } catch { throw unavailable() }
}
