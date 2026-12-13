import { z } from 'zod'

export const changePaperReviewSchema = z.object({ enabled: z.boolean() }).strict()
export const paperReviewSettingSchema = changePaperReviewSchema.extend({ has_paper: z.boolean() })
export type PaperReviewSettingState = z.infer<typeof paperReviewSettingSchema>
