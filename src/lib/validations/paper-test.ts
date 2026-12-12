import { z } from 'zod'

export const paperTestRequestSchema = z.object({
  copies: z.number().int().min(1).max(100),
}).strict()
