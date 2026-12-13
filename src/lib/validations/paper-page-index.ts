import { z } from 'zod'
import { PAPER_SCAN_MAX_BYTES, PAPER_SCAN_MAX_PAGES } from '@/lib/paper-scan'

const dimension = z.number().int().min(1).max(20_000)
const bits = z.union([z.literal(1), z.literal(8)])
const streamFilter = z.enum([
  'FlateDecode', 'ASCIIHexDecode', 'AHx', 'ASCII85Decode', 'A85',
  'LZWDecode', 'LZW', 'RunLengthDecode', 'RL',
])

// These are the only PDF decoding parameters persisted for a page. Original
// content streams, resources, OCR text and image dictionaries are never stored here.
export const paperPageRangeSchema = z.object({
  offset: z.number().int().nonnegative().lt(PAPER_SCAN_MAX_BYTES),
  length: z.number().int().positive().max(PAPER_SCAN_MAX_BYTES),
  sha256: z.string().regex(/^[a-f0-9]{64}$/),
  width: dimension,
  height: dimension,
  turns: z.number().int().min(0).max(3),
  color: z.enum(['DeviceGray', 'DeviceRGB']),
  bits,
  filter: z.union([z.null(), z.literal('DCTDecode'), z.literal('FlateDecode'), z.array(streamFilter).min(1).max(8)]),
  inverted: z.boolean(),
  predictor: z.object({
    Predictor: z.number().int().min(10).max(15),
    Columns: dimension,
    Colors: z.number().int().min(1).max(4),
    BitsPerComponent: z.union([z.literal(1), z.literal(2), z.literal(4), z.literal(8), z.literal(16)]),
  }).strict().nullable(),
}).strict().refine(page => page.width * page.height <= 20_000_000 && page.offset + page.length <= PAPER_SCAN_MAX_BYTES &&
  (page.bits === 8 || page.color === 'DeviceGray') && (!page.inverted || page.color === 'DeviceGray') &&
  (page.filter !== 'DCTDecode' || (page.bits === 8 && !page.inverted)) &&
  (!page.predictor || page.filter === 'FlateDecode'))

export type PaperPageRange = z.infer<typeof paperPageRangeSchema>
export const paperPageIndexSchema = z.object({
  version: z.literal(1),
  sourceSize: z.number().int().positive().max(PAPER_SCAN_MAX_BYTES),
  pages: z.array(paperPageRangeSchema.nullable()).min(1).max(PAPER_SCAN_MAX_PAGES),
}).strict().refine(index => index.pages.every(page => !page || page.offset + page.length <= index.sourceSize))
export type PaperPageIndex = z.infer<typeof paperPageIndexSchema>
