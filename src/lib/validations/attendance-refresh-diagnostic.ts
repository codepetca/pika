import { z } from 'zod'

export const attendanceRefreshDiagnosticHeader = 'x-pika-attendance-refresh-diagnostic'

const common = {
  observedAt: z.number().int().positive(),
  elapsedMs: z.number().int().min(0).max(1_800_000),
  online: z.boolean(),
}

export const attendanceRefreshDiagnosticSchema = z.discriminatedUnion('reason', [
  z.object({ ...common, reason: z.literal('http'), status: z.number().int().min(300).max(599) }).strict(),
  z.object({ ...common, reason: z.enum(['transport', 'invalid_json', 'invalid_policy']) }).strict(),
])

export type AttendanceRefreshDiagnostic = z.infer<typeof attendanceRefreshDiagnosticSchema>

export function readAttendanceRefreshDiagnostic(value: string | null, now: number) {
  if (!value || value.length > 192) return null
  try {
    const parsed = attendanceRefreshDiagnosticSchema.safeParse(JSON.parse(value))
    if (!parsed.success) return null
    const age = now - parsed.data.observedAt
    return age >= -60_000 && age <= 1_800_000 ? parsed.data : null
  } catch {
    return null
  }
}
