import { z } from 'zod'
import { rosterTimestampSchema } from '@/lib/validations/roster-mutations'

const uuid = z.string().uuid().transform(value => value.toLowerCase())
export const recoverySelectionSchema = z.object({
  roster_id: uuid,
  generation_id: uuid,
}).strict()

const student = recoverySelectionSchema.extend({
  first_name: z.string().nullable(),
  last_name: z.string().nullable(),
  removed_at: rosterTimestampSchema,
  expires_at: rosterTimestampSchema,
}).refine(row => Date.parse(row.expires_at) > Date.parse(row.removed_at))

const scope = z.object({ actor_id: uuid, classroom_id: uuid }).strict()
export const recoveryListSchema = scope.extend({
  students: z.array(student).refine(rows =>
    new Set(rows.map(row => row.roster_id)).size === rows.length &&
    new Set(rows.map(row => row.generation_id)).size === rows.length),
})
export const recoveryReceiptSchema = scope.extend({
  ...recoverySelectionSchema.shape,
  restored: z.literal(true),
})
export type RecoverySelection = z.infer<typeof recoverySelectionSchema>
