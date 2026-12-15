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

// Copiers can make the printed guides as dark as handwriting. At a side
// only, require a thin stroke across the page with a clean endpoint.
// Use physical dimensions so the checks scale with scanner resolution.
function isCopiedGuide(
  { data, width, height }: PaperQrObservation['pixels'],
  y: number, edge: number, direction: 1 | -1, span: number, registered: boolean,
) {
  const sx = width / 612, sy = height / 792
  const radius = Math.floor(sy / 2)
  const tone = (x: number, dy: number) => data[(y + dy) * width + edge + direction * x]
  let darkest = 255, margin = 255
  for (let x = -Math.ceil(3 * sx); x <= Math.ceil(2 * sx); x++) {
    for (let dy = -Math.ceil(2 * sy); dy <= Math.ceil(2 * sy); dy++) {
      const value = tone(x, dy)
      if (x < 0) margin = Math.min(margin, value)
      if (x < 0 || Math.abs(dy) > radius) {
        if (value < 120) return false
      } else darkest = Math.min(darkest, value)
    }
  }
  // Reject strong pen marks even if directly on top of a rule.
  if (darkest < 55) return false
  // A short gap can separate an isolated edge mark from a printed rule.
  // Check the adjacent segment as well as the full-width samples.
  const lineTone = (x: number, tolerance: number) => {
    const background = Math.min(tone(x, -Math.round(2 * sy)), tone(x, Math.round(2 * sy)))
    let line = 255
    for (let dy = -tolerance; dy <= tolerance; dy++) line = Math.min(line, tone(x, dy))
    return background - line >= 30 ? line : 255
  }
  // Check every adjacent column. A faded guide farther along cannot
  // justify a disconnected or substantially darker pencil mark here.
  const length = Math.ceil(6 * sx)
  const tip = Math.ceil(3 * sx)
  let total = 0, faded = 0, tipTotal = 0
  for (let x = 1; x <= length; x++) {
    const local = lineTone(x, radius)
    if (local > darkest + 90) faded++
    if (local === 255) return false
    total += local
    if (x <= tip) tipTotal += local
  }
  const uneven = faded > 0 || total / length > darkest + 40
  // A high-resolution guide can fade as it crosses a copier halftone.
  // Require an issued baseline, a continuous tip with comparable tone and
  // stronger full-width evidence in a narrower band for that case.
  // For a faded line even light pencil beyond the endpoint is ambiguous.
  if (uneven && (margin < 210 || !registered || Math.min(sx, sy) < 2 || faded > 1 ||
    tipTotal / tip > darkest + 40 || total / length > darkest + 45)) return false
  let matches = 0
  for (let i = 1; i <= 100; i++) {
    const value = lineTone(Math.round(span * i / 101), uneven ? radius : Math.floor(sy))
    if (value <= darkest + (uneven ? 70 : 85)) matches++
  }
  return matches >= (uneven ? 90 : 85)
}

// A small rotation about the QR can move the far edge by a full line.
// Check ruled lines near both margins and in the middle, including the
// last interior line. Never infer alignment from answer text alone.
function checkWritingArea(pixels: PaperQrObservation['pixels'], space: Region) {
  const { width, height, data } = pixels
  const sx = width / 612, sy = height / 792
  const bottom = 792 - space.y, top = bottom - space.height
  const tone = (x: number, y: number) => data[Math.round(y * sy) * width + Math.round(x * sx)]
  const anchor = (start: number, y: number) => {
    for (let offset = -Math.floor(2 * sy); offset <= Math.floor(2 * sy); offset++) {
      let contrast = 0
      for (let x = start; x < start + 46; x++) {
        const background = Math.min(tone(x, y - 5), tone(x, y + 5))
        if (background - tone(x, y + offset / sy) >= 14) contrast++
      }
      if (contrast >= 28) return true
    }
    return false
  }
  const lines = Math.max(1, space.lineCount - 1)
  // A written word may cover one sample. Require a majority along
  // each line and evidence at every horizontal position across lines.
  const columns = [52, 205, 360, 510]
  const seen = new Set<number>()
  for (const line of new Set([1, Math.ceil(lines / 2), lines])) {
    const matches = columns.filter(x => anchor(x, top + line * 26))
    if (matches.length < 3) throw manual()
    for (const x of matches) seen.add(x)
  }
  if (seen.size !== columns.length) throw manual()
  // Ink at a cut line can be a descender, symbol or overflow. Hold it
  // locally instead of widening the provider crop into the next question.
  const left = Math.round(space.x * sx), right = Math.round((space.x + space.width) * sx)
  for (let y = Math.round(top * sy); y <= Math.round((bottom + 4) * sy); y++) {
    const edge = y <= top * sy + 1 || y >= (bottom - 1) * sy
    const hasInk = (start: number, end: number) => {
      for (let x = start; x <= end; x++) if (data[y * width + x] < 120) return true
      return false
    }
    if (edge) {
      if (hasInk(left - 1, right + 1)) throw manual()
      continue
    }
    const line = Math.round((y / sy - top) / 26)
    const registered = line >= 1 && line < space.lineCount && Math.abs(y / sy - top - line * 26) <= 1
    if (hasInk(left - 1, left + 1) && !isCopiedGuide(pixels, y, left, 1, right - left, registered)) throw manual()
    // Sharp excludes the right column. Measure both tips from the first
    // pixel inside the crop, keeping the outside ink check conservative.
    if (hasInk(right - 1, right + 1) && !isCopiedGuide(pixels, y, right - 1, -1, right - left, registered)) throw manual()
  }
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
  checkWritingArea(pixels, space)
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
    const observation = await observeIndexedPaperPage(pages[index], readRange, code, { retryMissingQr: true })
    if (!observation || observation.barcode !== code) throw manual()
    images.push(await cropPaperWriting(observation, space))
  }
  // Keep the teacher response, including base64 encoding, below the API limit.
  if (images.reduce((sum, image) => sum + image.length, 0) > 3_000_000) throw manual()
  return images
}
