import { formatInTimeZone } from 'date-fns-tz'
import { buildLessonPlanContentFields, getLessonPlanMarkdown } from '@/lib/lesson-plan-content'
import { allocateTeacherLessonPlanMutationVersion, enqueueTeacherLessonPlanMutation } from '@/lib/teacher-lesson-plan-mutation-queue'
import { invalidateTeacherLessonPlansForClassroom } from '@/lib/teacher-lesson-plans-client'
import type { LessonPlan } from '@/types'

type Source = { id: string; markdown: string; updatedAt: string }

function sameStructure(a: unknown, b: unknown): boolean {
  if (a === b) return true
  if (!a || !b || typeof a !== 'object' || typeof b !== 'object') return false
  if (Array.isArray(a) || Array.isArray(b)) {
    return Array.isArray(a) && Array.isArray(b) && a.length === b.length && a.every((item, index) => sameStructure(item, b[index]))
  }
  const left = a as Record<string, unknown>
  const right = b as Record<string, unknown>
  const keys = Object.keys(left)
  return keys.length === Object.keys(right).length && keys.every(key => Object.prototype.hasOwnProperty.call(right, key) && sameStructure(left[key], right[key]))
}

export function parsePlan(value: unknown, roomId: string, date: string): Source {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error('Invalid lesson response')
  const plan = value as Record<string, unknown>
  if (plan.blueprint_archived_at != null) throw new Error('This lesson is archived. Open Calendar to review it.')
  if (typeof plan.id !== 'string' || !plan.id || plan.classroom_id !== roomId || plan.date !== date ||
      !(typeof plan.content_markdown === 'string' || plan.content_markdown === null) ||
      typeof plan.updated_at !== 'string' || !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?(?:Z|[+-]\d{2}:\d{2})$/.test(plan.updated_at) || Number.isNaN(Date.parse(plan.updated_at))) throw new Error('Invalid lesson response')
  const content = plan.content
  if (!content || typeof content !== 'object' || Array.isArray(content) ||
      (content as Record<string, unknown>).type !== 'doc' || !Array.isArray((content as Record<string, unknown>).content)) {
    throw new Error('Open Calendar to edit this lesson safely')
  }
  // GET normalizes content_markdown, so inspect the original rich content separately.
  const legacy = getLessonPlanMarkdown({ content_markdown: null, content: content as LessonPlan['content'] })
  const result = getLessonPlanMarkdown(plan as unknown as LessonPlan)
  if (legacy.hasLossyConversion || result.hasLossyConversion || !result.markdown.trim() ||
      !sameStructure(content, buildLessonPlanContentFields(result.markdown).content)) throw new Error('Open Calendar to edit this lesson safely')
  return { id: plan.id, markdown: result.markdown, updatedAt: plan.updated_at }
}

export async function readTodayLesson(roomId: string, date: string, missingIsConflict = false): Promise<Source> {
  const response = await fetch(`/api/teacher/classrooms/${encodeURIComponent(roomId)}/lesson-plans?start=${encodeURIComponent(date)}&end=${encodeURIComponent(date)}`, { cache: 'no-store' })
  if (!response.ok) throw new Error('Could not load the lesson')
  const data: unknown = await response.json()
  if (missingIsConflict && data && typeof data === 'object' && 'lesson_plans' in data && Array.isArray(data.lesson_plans) && data.lesson_plans.length === 0) throw new LessonConflict('Lesson changed elsewhere. Reload to continue.')
  if (!data || typeof data !== 'object' || !('lesson_plans' in data) || !Array.isArray(data.lesson_plans) || data.lesson_plans.length !== 1) throw new Error('Lesson unavailable or changed')
  return parsePlan(data.lesson_plans[0], roomId, date)
}

export class LessonConflict extends Error {}

export async function saveTodayLesson(roomId: string, date: string, source: Source, draft: string, userId: string): Promise<void> {
  if (!draft.trim()) throw new Error('A lesson cannot be empty. Use Calendar to remove it.')
  const mutation = allocateTeacherLessonPlanMutationVersion()
  return enqueueTeacherLessonPlanMutation(roomId, async () => {
    if (formatInTimeZone(new Date(), 'America/Toronto', 'yyyy-MM-dd') !== date) throw new Error('The day has changed. Close the editor to refresh.')
    const fresh = await readTodayLesson(roomId, date, true)
    if (fresh.id !== source.id || fresh.updatedAt !== source.updatedAt || fresh.markdown !== source.markdown) throw new LessonConflict('Lesson changed elsewhere. Reload to continue.')
    if (formatInTimeZone(new Date(), 'America/Toronto', 'yyyy-MM-dd') !== date) throw new Error('The day has changed. Close the editor to refresh.')
    const response = await fetch('/api/teacher/today/lesson', {
      method: 'PUT', headers: { 'Content-Type': 'application/json', 'X-Pika-Teacher': userId },
      body: JSON.stringify({ classroom_id: roomId, date, expected_id: source.id, expected_updated_at: source.updatedAt, content_markdown: draft, mutation }),
    })
    if (response.status === 409) throw new LessonConflict('Lesson changed elsewhere. Reload to continue.')
    if (!response.ok) throw new Error('Could not save the lesson')
    const data: unknown = await response.json()
    invalidateTeacherLessonPlansForClassroom(roomId)
    if (data && typeof data === 'object' && 'applied' in data && data.applied === false) throw new LessonConflict('Lesson changed elsewhere. Reload to continue.')
    if (!data || typeof data !== 'object' || !('applied' in data) || data.applied !== true || !('lesson_plan' in data)) throw new Error('Save could not be confirmed. Reload the lesson before trying again.')
    const saved = parsePlan(data.lesson_plan, roomId, date)
    if (saved.id !== source.id || saved.markdown !== draft.replace(/\r\n?/g, '\n')) throw new Error('Save could not be confirmed. Reload the lesson before trying again.')
  })
}
