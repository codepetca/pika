import { z } from 'zod'
import { lessonShareIdentitySchema, lessonShareSourceSchema, lessonShareTargetSchema, type LessonShareSource, type LessonShareTarget } from '@/lib/lesson-sharing'
import { allocateTeacherLessonPlanMutationVersion, enqueueTeacherLessonPlanMutation } from '@/lib/teacher-lesson-plan-mutation-queue'
import { invalidateTeacherLessonPlansForClassroom } from '@/lib/teacher-lesson-plans-client'

export type LessonShareOffer = { source: LessonShareSource; before: string; after: string }

export type CalendarShareSession = { teacher: string; room: string; date: string; id: string | null; before: string; draft: string; generation: number | null; finished: boolean; acknowledged: LessonShareOffer | null; offered: boolean }

export function changeCalendarShare(session: CalendarShareSession, draft: string, generation: number) {
  session.draft = draft
  session.generation = generation
  session.acknowledged = null
  session.finished = false
}

export function lessonShareChangedLines(before: string, after: string): { before: string; after: string } {
  const left = before.split('\n'), right = after.split('\n')
  let start = 0, end = 0
  while (start < left.length && start < right.length && left[start] === right[start]) start++
  while (end < left.length - start && end < right.length - start && left[left.length - 1 - end] === right[right.length - 1 - end]) end++
  const excerpt = (lines: string[]) => {
    const result = lines.slice(start, end ? -end : undefined).join('\n')
    return result.length > 2000 ? `${result.slice(0, 2000)}…` : result
  }
  return { before: excerpt(left), after: excerpt(right) }
}

export function acknowledgeCalendarShare(session: CalendarShareSession, generation: number, draft: string, applied: boolean, plan: unknown) {
  if (!applied || session.generation !== generation || session.draft !== draft) return
  session.acknowledged = lessonShareOfferFromSave(plan, session.room, session.date, session.id, session.before, draft)
}

export function finishCalendarShare(session: CalendarShareSession, draft: string) {
  if (session.draft === draft) session.finished = true
}

export function takeCalendarShare(session: CalendarShareSession): LessonShareOffer | null {
  if (session.offered || !session.finished || !session.acknowledged) return null
  session.offered = true
  return session.acknowledged
}

/** Construct an offer only from a confirmed response for an existing changed lesson. */
export function lessonShareOfferFromSave(plan: unknown, roomId: string, date: string, expectedId: string | null, before: string, after: string): LessonShareOffer | null {
  if (!expectedId || !before.trim() || !after.trim() || before === after || !plan || typeof plan !== 'object') return null
  const row = plan as Record<string, unknown>
  const parsed = lessonShareSourceSchema.safeParse({ classroom_id: row.classroom_id, id: row.id, date: row.date, updated_at: row.updated_at, source_artifact_id: row.source_artifact_id, source_blueprint_version_id: row.source_blueprint_version_id })
  if (!parsed.success || parsed.data.classroom_id !== roomId.toLowerCase() || parsed.data.date !== date || parsed.data.id !== expectedId.toLowerCase() || row.content_markdown !== after.replace(/\r\n?/g, '\n')) return null
  return { source: parsed.data, before, after: after.replace(/\r\n?/g, '\n') }
}

const previewSchema = z.object({ targets: z.array(lessonShareTargetSchema).max(50) }).strict()
const writeResponseSchema = z.object({ target: lessonShareTargetSchema }).strict()
const teacherSchema = z.string().uuid().transform(value => value.toLowerCase())

export async function previewLessonSharing(teacher: string, source: LessonShareSource): Promise<LessonShareTarget[]> {
  const validatedSource = lessonShareSourceSchema.parse(source)
  const response = await fetch('/api/teacher/lesson-sharing', { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Pika-Teacher': teacherSchema.parse(teacher) }, body: JSON.stringify({ source: validatedSource }) })
  if (!response.ok) throw new Error('Lesson saved, but related lessons could not be checked.')
  const { targets } = previewSchema.parse(await response.json())
  if (targets.some(target => target.classroom_id === validatedSource.classroom_id) || new Set(targets.map(target => target.classroom_id)).size !== targets.length) throw new Error('Invalid related lessons response')
  return targets
}

export async function writeLessonSharing(teacher: string, source: LessonShareSource, target: LessonShareTarget, markdown: string): Promise<LessonShareTarget> {
  const validatedSource = lessonShareSourceSchema.parse(source)
  const validatedTarget = lessonShareTargetSchema.parse(target)
  const identity = lessonShareIdentitySchema.parse({ classroom_id: validatedTarget.classroom_id, id: validatedTarget.id, date: validatedTarget.date, updated_at: validatedTarget.updated_at })
  if (identity.classroom_id === validatedSource.classroom_id || !markdown.trim()) throw new Error('Invalid lesson update')
  const actor = teacherSchema.parse(teacher)
  const mutation = allocateTeacherLessonPlanMutationVersion()
  return enqueueTeacherLessonPlanMutation(identity.classroom_id, async () => {
    let response: Response
    try {
      response = await fetch('/api/teacher/lesson-sharing', { method: 'PUT', headers: { 'Content-Type': 'application/json', 'X-Pika-Teacher': actor }, body: JSON.stringify({ source: validatedSource, target: identity, content_markdown: markdown, mutation }) })
    } catch {
      invalidateTeacherLessonPlansForClassroom(identity.classroom_id)
      throw new Error('Update could not be confirmed. Re-open the lesson to continue.')
    }
    // A stale revision or an unconfirmed write must not reuse a cached snapshot.
    invalidateTeacherLessonPlansForClassroom(identity.classroom_id)
    if (response.status >= 500) throw new Error('Update could not be confirmed. Re-open the lesson to continue.')
    if (response.status === 409) throw new Error('Lesson changed elsewhere. Re-open the lesson to continue.')
    if (!response.ok) throw new Error('Could not update the lesson. Your draft is preserved.')
    let saved: LessonShareTarget
    try { saved = writeResponseSchema.parse(await response.json()).target } catch { throw new Error('Update could not be confirmed. Re-open the lesson to continue.') }
    if (saved.classroom_id !== identity.classroom_id || saved.id !== identity.id || saved.date !== identity.date || Date.parse(saved.updated_at) <= Date.parse(identity.updated_at) || saved.markdown !== markdown.replace(/\r\n?/g, '\n')) throw new Error('Update could not be confirmed. Re-open the lesson to continue.')
    return saved
  })
}
