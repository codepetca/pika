import { z } from 'zod'
import { postDateSchema } from './post-date'

const common = { classroomId: z.uuid(), id: z.uuid() }
const timestamp = z.iso.datetime({ offset: true })
export const calendarMoveSchema = z.discriminatedUnion('kind', [
  z.object({
    ...common, kind: z.literal('assignment'), expected: timestamp, next: timestamp,
    status: z.enum(['draft', 'published']), confirmedCount: z.number().int().min(-1).max(2147483647),
  }).strict(),
  z.object({
    ...common, kind: z.literal('test'), expected: postDateSchema, next: postDateSchema,
    status: z.enum(['draft', 'closed', 'active']),
  }).strict(),
])

export const calendarMoveResult = z.discriminatedUnion('applied', [
  z.object({ applied: z.literal(true), id: z.string(), date: z.string(), canUndo: z.boolean() }).strict(),
  z.object({ applied: z.literal(false), affected: z.number().int().nonnegative() }).strict(),
])
