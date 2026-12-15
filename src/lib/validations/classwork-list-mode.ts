import { z } from 'zod'

/** The optional list mode may appear at most once. */
export const classworkListModeQuerySchema = z.object({
  summary: z.array(z.literal('1')).max(1),
}).strict()

export const assignmentListModeSchema = classworkListModeQuerySchema.extend({
  calendar: z.array(z.literal('1')).max(1),
}).refine(({ summary, calendar }) => !summary.length || !calendar.length)

export function assignmentListMode(params: URLSearchParams) {
  return assignmentListModeSchema.safeParse({ summary: params.getAll('summary'), calendar: params.getAll('calendar') })
}
