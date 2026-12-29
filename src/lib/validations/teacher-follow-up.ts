import { z } from 'zod'

export const followUpUuidSchema = z.string().uuid().transform(value => value.toLowerCase())
export const followUpReasonSchema = z.enum(['missing', 'missed', 'below60'])
export const followUpAudienceSchema = z.enum(['student', 'guardian'])
export const followUpSelectionSchema = z.object({
  enrollmentIds: z.array(followUpUuidSchema).min(1).max(300).refine(ids => new Set(ids).size === ids.length),
  classroomId: followUpUuidSchema.nullable(), reason: followUpReasonSchema.nullable(), audience: followUpAudienceSchema,
}).strict()
export const followUpDraftPayloadSchema = z.object({
  selection: followUpSelectionSchema,
  targets: z.array(z.object({ enrollmentId: followUpUuidSchema, binding: z.string().regex(/^[a-f0-9]{64}$/) }).strict()).min(1).max(300),
  subject: z.string().max(500), body: z.string().max(30000), personalized: z.boolean(),
}).strict()
export const followUpCommandSchema = z.discriminatedUnion('action', [
  z.object({ action: z.literal('details') }).strict(),
  z.object({ action: z.literal('prepare'), selection: followUpSelectionSchema }).strict(),
  z.object({ action: z.literal('save'), id: followUpUuidSchema.nullable(), revision: followUpUuidSchema.nullable(), payload: followUpDraftPayloadSchema }).strict(),
  z.object({ action: z.literal('open'), id: followUpUuidSchema }).strict(),
  z.object({ action: z.literal('delete'), id: followUpUuidSchema, revision: followUpUuidSchema }).strict(),
  z.object({ action: z.literal('mark'), id: followUpUuidSchema, revision: followUpUuidSchema }).strict(),
  z.object({ action: z.literal('undo'), batchId: followUpUuidSchema }).strict(),
])
export type FollowUpCommand = z.infer<typeof followUpCommandSchema>
export type FollowUpSelection = z.infer<typeof followUpSelectionSchema>
export type FollowUpDraftPayload = z.infer<typeof followUpDraftPayloadSchema>
