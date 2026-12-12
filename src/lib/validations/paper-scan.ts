import { z } from 'zod'
import { PAPER_SCAN_MAX_BYTES, PAPER_SCAN_MAX_PAGES } from '@/lib/paper-scan'

export const paperScanTestParamsSchema = z.object({ id: z.string().uuid() })
export const paperScanBatchParamsSchema = paperScanTestParamsSchema.extend({ batchId: z.string().uuid() })
export const paperScanFileQuerySchema = z.object({
  page: z.string().regex(/^[1-9]\d{0,2}$/).transform(Number).pipe(z.number().max(PAPER_SCAN_MAX_PAGES)).optional(),
}).strict()
export const removePaperScanSchema = z.object({ retireImported: z.literal('true').nullable() }).strict()
const packet = {
  hash: z.string().regex(/^[a-f0-9]{64}$/),
  size: z.number().int().min(1).max(PAPER_SCAN_MAX_BYTES),
}
const positive = z.number().int().positive().max(PAPER_SCAN_MAX_PAGES)
const identity = { form: z.string().regex(/^[\w-]{12}$/), booklet: positive.max(100) }
export const paperScanDecisionSchema = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('student'), ...identity, studentId: z.string().uuid() }).strict(),
  z.object({ kind: z.literal('duplicate'), ...identity, page: positive, ordinal: positive }).strict(),
  z.object({ kind: z.literal('missing'), ...identity, page: positive }).strict(),
  z.object({ kind: z.literal('locate'), ...identity, page: positive, ordinal: positive }).strict(),
  z.object({ kind: z.literal('exclude'), ordinal: positive }).strict(),
  z.object({ kind: z.literal('discardBooklet'), ...identity }).strict(),
])
export const paperScanPatchSchema = z.object({
  version: z.number().int().positive(),
  action: z.union([
    paperScanDecisionSchema,
    z.object({ kind: z.literal('undo'), index: z.number().int().min(0).max(2399) }).strict(),
  ]),
}).strict()
export const paperScanPageEvidenceSchema = z.object({
  ordinal: positive, barcode: z.string().max(100).nullable(), name: z.string().trim().min(1).max(200).nullable(),
}).strict()
export const paperScanPagesSchema = z.array(paperScanPageEvidenceSchema).min(1).max(PAPER_SCAN_MAX_PAGES).refine(
  pages => pages.every((page, i) => page.ordinal === i + 1),
  'Every scanned page must appear once in upload order.',
)
export const paperScanUploadSchema = z.discriminatedUnion('action', [
  z.object({ action: z.literal('prepare'), ...packet }).strict(),
  z.object({ action: z.literal('finish'), ...packet, pages: paperScanPagesSchema }).strict(),
])
