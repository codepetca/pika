import { z } from 'zod'

export const teacherTestResultsQuerySchema = z.discriminatedUnion('view', [
  z.object({ view: z.literal('full'), student_id: z.undefined() }),
  z.object({ view: z.literal('roster'), student_id: z.undefined() }),
  z.object({ view: z.literal('student'), student_id: z.string().uuid().transform((id) => id.toLowerCase()) }),
])

export function parseTeacherTestResultsQuery(request: Request) {
  const params = new URL(request.url).searchParams
  return teacherTestResultsQuerySchema.parse({
    view: params.get('view') ?? 'full',
    student_id: params.get('student_id') ?? undefined,
  })
}

export type TeacherTestResultsQuery = z.infer<typeof teacherTestResultsQuerySchema>
