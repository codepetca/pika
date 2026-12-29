import { z } from 'zod'
import { lessonPlanDateSchema, lessonPlanMutationVersionSchema } from '@/lib/validations/lesson-plan-mutations'

const uuid = z.string().uuid().transform(value => value.toLowerCase())
const revision = z.string().datetime({ offset: true })
export const lessonShareIdentitySchema = z.object({ classroom_id: uuid, id: uuid, date: lessonPlanDateSchema, updated_at: revision }).strict()
export const lessonShareSourceSchema = lessonShareIdentitySchema.extend({ source_artifact_id: uuid, source_blueprint_version_id: uuid }).strict()
export const lessonShareTargetSchema = lessonShareIdentitySchema.extend({ title: z.string(), markdown: z.string() }).strict()
export type LessonShareSource = z.infer<typeof lessonShareSourceSchema>
export type LessonShareTarget = z.infer<typeof lessonShareTargetSchema>
export const lessonSharePreviewSchema = z.object({ source: lessonShareSourceSchema }).strict()
export const lessonShareWriteSchema = z.object({ source: lessonShareSourceSchema, target: lessonShareIdentitySchema, content_markdown: z.string().refine(value => value.trim().length > 0), mutation: lessonPlanMutationVersionSchema }).strict().refine(value => value.source.classroom_id !== value.target.classroom_id, { message: 'Choose a different classroom', path: ['target'] })
export type LessonShareWrite = z.infer<typeof lessonShareWriteSchema>
