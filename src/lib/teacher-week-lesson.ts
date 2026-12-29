import { LessonConflict, parsePlan } from '@/lib/teacher-today-lesson'
import { allocateTeacherLessonPlanMutationVersion, enqueueTeacherLessonPlanMutation } from '@/lib/teacher-lesson-plan-mutation-queue'
import { invalidateTeacherLessonPlansForClassroom } from '@/lib/teacher-lesson-plans-client'
import { lessonShareOfferFromSave, type LessonShareOffer } from '@/lib/lesson-sharing-client'

type Source = ReturnType<typeof parsePlan>

export async function readWeekLesson(roomId: string, date: string, expectedExisting: boolean): Promise<Source | null> {
  const response = await fetch(`/api/teacher/classrooms/${encodeURIComponent(roomId)}/lesson-plans?start=${encodeURIComponent(date)}&end=${encodeURIComponent(date)}`, { cache: 'no-store' })
  if (!response.ok) throw new Error('Could not load the lesson')
  const data: unknown = await response.json()
  if (!data || typeof data !== 'object' || !('lesson_plans' in data) || !Array.isArray(data.lesson_plans)) throw new Error('Invalid lesson response')
  if (data.lesson_plans.length === 0) {
    if (expectedExisting) throw new LessonConflict('Lesson changed elsewhere. Reload to continue.')
    return null
  }
  if (data.lesson_plans.length !== 1) throw new Error('Lesson unavailable or changed')
  return parsePlan(data.lesson_plans[0], roomId, date)
}

export async function saveWeekLesson(roomId: string, date: string, source: Source | null, draft: string, userId: string): Promise<LessonShareOffer | null> {
  if (!draft.trim()) throw new Error('A lesson cannot be empty. Use Calendar to remove it.')
  const mutation = allocateTeacherLessonPlanMutationVersion()
  return enqueueTeacherLessonPlanMutation(roomId, async () => {
    const fresh = await readWeekLesson(roomId, date, source !== null)
    if (fresh?.id !== source?.id || fresh?.updatedAt !== source?.updatedAt || fresh?.markdown !== source?.markdown) throw new LessonConflict('Lesson changed elsewhere. Reload to continue.')
    const response = await fetch('/api/teacher/today/week/lesson', {
      method: 'PUT', headers: { 'Content-Type': 'application/json', 'X-Pika-Teacher': userId },
      body: JSON.stringify({ classroom_id: roomId, date, content_markdown: draft, mutation, ...(source ? { expected_id: source.id, expected_updated_at: source.updatedAt } : {}) }),
    })
    if (response.status === 409) throw new LessonConflict('Lesson changed elsewhere. Reload to continue.')
    if (!response.ok) throw new Error('Could not save the lesson')
    invalidateTeacherLessonPlansForClassroom(roomId)
    try {
      const data: unknown = await response.json()
      if (data && typeof data === 'object' && 'applied' in data && data.applied === false) throw new LessonConflict('Lesson changed elsewhere. Reload to continue.')
      if (!data || typeof data !== 'object' || !('applied' in data) || data.applied !== true || !('lesson_plan' in data)) throw new Error()
      const saved = parsePlan(data.lesson_plan, roomId, date)
      if ((source && saved.id !== source.id) || saved.markdown !== draft.replace(/\r\n?/g, '\n')) throw new Error()
      return lessonShareOfferFromSave(data.lesson_plan, roomId, date, source?.id ?? null, source?.markdown ?? '', draft)
    } catch (error) {
      if (error instanceof LessonConflict) throw error
      throw new LessonConflict('Save could not be confirmed. Reload the lesson before trying again.')
    }
  })
}
