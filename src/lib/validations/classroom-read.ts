import { z } from 'zod'

// Only a successful maybeSingle GET can establish an absent classroom root.
// The SDK can normalize an empty HTTP 404 into a 204 with null data and no error.
export function classroomReadEnvelope<T extends z.ZodTypeAny>(data: T) {
  return z.unknown().refine(value => (
    typeof value === 'object' && value !== null && !Array.isArray(value)
    && Object.hasOwn(value, 'data') && Object.hasOwn(value, 'error') && Object.hasOwn(value, 'status')
  )).pipe(z.object({
    data: data.nullable(),
    error: z.null(),
    count: z.number().nullable().optional(),
    status: z.literal(200),
    statusText: z.string().optional(),
  }).strict())
}

export const classroomExistenceEnvelopeSchema = classroomReadEnvelope(z.object({
  id: z.string().uuid().transform(value => value.toLowerCase()),
}).strict())
