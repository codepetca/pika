import { z } from 'zod'
import { ApiError } from '@/lib/api-error'
import { PAPER_GRID_QR } from '@/lib/paper-grid'
import type { ScanBooklet } from '@/lib/paper-scan'
import type { PaperQrObservation } from '@/lib/paper-scan-read'
import { expectedPageCode } from '@/lib/server/paper-grid-read'
import { loadPaperPageRanges } from '@/lib/server/paper-scan-page-ranges'
import type { PaperScanAccess, PaperScanBatch } from '@/lib/server/paper-scan-store'
import { observeIndexedPaperPage, scanImageProcessor } from '@/lib/server/paper-submission-pdf'

// Version 1 written spaces use 20 ruled lines, 26 PDF points apart. Refuse
// unknown print layouts rather than sending a wider rectangle to the reader.
const region = z.object({
  page: z.number().int().min(1).max(600),
  x: z.literal(45), width: z.literal(522),
  y: z.number().int().min(102).max(596), height: z.number().int().positive(),
  firstLine: z.number().int().positive(), lineCount: z.number().int().min(1).max(20),
}).strict()
export const writingRegions = z.array(region).min(1).max(4).refine(rows => rows.every((r, i) =>
  r.height === 26 * r.lineCount && r.y + r.height <= 622 && (596 - r.y) % 26 === 0 &&
  (i === 0 ? r.firstLine === 1 : r.page === rows[i-1].page + 1 &&
    r.firstLine === rows[i-1].firstLine + rows[i-1].lineCount)))
type Region = z.infer<typeof region>

function manual() {
  return new ApiError(422, 'Check the full scanned page and enter this answer manually. Its writing area could not be verified.')
}

export async function cropPaperWriting({ pixels, corners }: PaperQrObservation, space: Region) {
  // Scan intake has already oriented the raster by its QR. Check all four
  // corners against Letter geometry. Do not extrapolate a tiny skewed code
  // across the page or accept cropped, displaced or downsized sheets.
  const sx = pixels.width / 612, sy = pixels.height / 792
  const { x, y, size } = PAPER_GRID_QR
  const aligned = (point: {x: number; y: number}, px: number, py: number) =>
    Math.abs(point.x / sx - px) <= 3 && Math.abs(point.y / sy - py) <= 3
  if (Math.min(sx, sy) < 1 || Math.abs(sx / sy - 1) > 0.013 ||
      !aligned(corners.topLeft, x, y) || !aligned(corners.topRight, x + size, y) ||
      !aligned(corners.bottomLeft, x, y + size) || !aligned(corners.bottomRight, x + size, y + size)) throw manual()
  const top = Math.round((792 - space.y - space.height) * sy)
  const left = Math.round(space.x * sx)
  return scanImageProcessor()(pixels.data, { raw: { width: pixels.width, height: pixels.height, channels: 1 } })
    .extract({ left, top, width: Math.round((space.x + space.width) * sx) - left, height: Math.round((792 - space.y) * sy) - top })
    .greyscale().png().toBuffer()
}

export async function readWritingCrops(access: PaperScanAccess, batch: PaperScanBatch, booklet: ScanBooklet, regions: Region[]) {
  const selected = regions.map(space => {
    const ordinal = booklet.pages.find(p => p.page === space.page)?.selected
    if (!ordinal) throw manual()
    return { ordinal, space, code: expectedPageCode(booklet, space.page) }
  })
  const { pages, readRange } = await loadPaperPageRanges({
    supabase: access.supabase, testId: access.testId, storagePath: batch.storagePath, sha256: batch.sha256,
  }, selected.map(page => page.ordinal))
  const images: Buffer[] = []
  for (const [index, { code, space }] of selected.entries()) {
    const observation = await observeIndexedPaperPage(pages[index], readRange, code)
    if (!observation || observation.barcode !== code) throw manual()
    images.push(await cropPaperWriting(observation, space))
  }
  // Keep the teacher response, including base64 encoding, below the API limit.
  if (images.reduce((sum, image) => sum + image.length, 0) > 3_000_000) throw manual()
  return images
}
