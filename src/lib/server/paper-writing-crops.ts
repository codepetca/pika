import { z } from 'zod'
import { captureWritingOverflow } from '@/lib/server/paper-writing-overflow'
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
  y: number, edge: number, direction: 1 | -1, span: number, registered: () => boolean,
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
  // Require a verified baseline, a continuous tip with comparable tone and
  // stronger full-width evidence in a narrower band for that case.
  // For a faded line even light pencil beyond the endpoint is ambiguous.
  if (uneven && (margin < 210 || Math.min(sx, sy) < 2 || faded > 1 ||
    tipTotal / tip > darkest + 40 || total / length > darkest + 45 || !registered())) return false
  let matches = 0
  for (let i = 1; i <= 100; i++) {
    const value = lineTone(Math.round(span * i / 101), uneven ? radius : Math.floor(sy))
    if (value <= darkest + (uneven ? 70 : 85)) matches++
  }
  return matches >= (uneven ? 90 : 85)
}

// Only recover a tiny, light, isolated fleck straddling the top boundary.
// Find a white gap on BOTH sides of the fleck over the full width. Move
// inward only, never include a pixel outside the issued answer space.
function insetAfterFleck(pixels: PaperQrObservation['pixels'], first: number, left: number, right: number) {
  const { width, height, data } = pixels
  const sx = width / 612, sy = height / 792
  if (Math.min(sx, sy) < 2) throw manual()
  const gap = Math.floor(sy)
  const pad = Math.ceil(3 * sx)
  let min = right, max = left
  const spans = new Map<number, [number, number]>()
  const occupied = (y: number) => {
    let start = -1, last = -1
    for (let x = left - pad; x <= right + pad; x++) {
      const value = data[y * width + x]
      if (value >= 210) continue
      if (value < 80 || x < left + pad || x >= right - pad) throw manual()
      if (last !== -1 && x !== last + 1) throw manual()
      if (start === -1) start = x
      last = x
      min = Math.min(min, x)
      max = Math.max(max, x)
    }
    if (last === -1) return false
    const adjacent = spans.get(y < first ? y + 1 : y - 1)
    if (adjacent && (start > adjacent[1] + 1 || last < adjacent[0] - 1)) throw manual()
    spans.set(y, [start, last])
    return true
  }
  let above = first - 1, below = first + 1
  occupied(first)
  const limit = Math.floor(1.5 * sy)
  while (occupied(above)) {
    above--
    if (first - above > limit + 1) throw manual()
  }
  while (occupied(below)) {
    below++
    if (below - first > limit) throw manual()
  }
  if (max - min + 1 > Math.ceil(2 * sx) || above === first - 1 || below === first + 1) throw manual()
  for (let i = 1; i < gap; i++) if (occupied(above - i) || occupied(below + i)) throw manual()
  return below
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
  // Some duplex sheets add more rules between the registration anchors.
  // A faded tip off the standard grid must have a pair of equally spaced
  // neighbours, visible in all four columns inside this same answer.
  const registeredGuide = (y: number) => {
    const line = Math.round((y - top) / 26)
    if (line >= 1 && line < space.lineCount && Math.abs(y - top - line * 26) <= 1) return true
    for (let spacing = 19; spacing <= 21; spacing++) {
      if (y - spacing < top + 5 || y + spacing > bottom - 5) continue
      if (columns.every(x => anchor(x, y - spacing) && anchor(x, y + spacing))) return true
    }
    return false
  }
  const left = Math.round(space.x * sx), right = Math.round((space.x + space.width) * sx)
  const first = Math.round(top * sy), end = Math.round(bottom * sy)
  // A stroke in the inset guard band can be fully inside a high-resolution
  // crop. Require a paper-white row on the inside of the actual cut and
  // a clean outer strip for the unchanged rectangular crop.
  const cleanCut = (row: number, direction: -1 | 1) => {
    if (Math.min(sx, sy) < 2) return false
    for (let n = 0; n <= Math.ceil(4 * sy); n++) {
      const offset = (row + n * direction) * width
      for (let x = left - 1; x <= right + 1; x++) if (data[offset + x] < 210) return false
    }
    return true
  }
  // The left guard tests one extra column inside the crop. The right
  // guard starts at the last included pixel, so it has no inset to recover.
  const clearLeftCut = (y: number) => {
    if (Math.min(sx, sy) < 2) return false
    for (let dy = -Math.ceil(2 * sy); dy <= Math.ceil(2 * sy); dy++) {
      const offset = (y + dy) * width + left
      for (let n = 0; n <= Math.ceil(3 * sx); n++) if (data[offset - n] < 210) return false
    }
    return true
  }
  function recover() {
    // A lifted final baseline distinguishes supported layouts from
    // legacy sheets where a printed rule coincides with the bottom cut.
    if (cropTop !== first || space.lineCount < 3 ||
        columns.filter(x => anchor(x, bottom - 7)).length < 3) throw manual()
    const recovered = captureWritingOverflow(pixels, { left, right, top: first, bottom: end }, space.y <= 128)
    if (!recovered) throw manual()
    return recovered === true ? first : recovered
  }
  let cropTop = first
  for (let y = first; y <= Math.round((bottom + 4) * sy); y++) {
    const hasInk = (start: number, end: number) => {
      for (let x = start; x <= end; x++) if (data[y * width + x] < 120) return true
      return false
    }
    if (y <= top * sy + 1 || y >= (bottom - 1) * sy) {
      if (!hasInk(left - 1, right + 1)) continue
      if (y === first) {
        cropTop = insetAfterFleck(pixels, first, left, right)
        y = cropTop - 1
        continue
      }
      if (y >= end - 1) return recover()
      const clear = y <= top * sy + 1 ? cleanCut(first, -1) : cleanCut(end - 1, 1)
      if (!clear) {
        if (y <= top * sy + 1) throw manual()
        return recover()
      }
      // A horizontal guard is too close to the cut to infer a printed
      // rule at either corner. Keep both sides clear, including faint ink.
      const pad = Math.ceil(3 * sx)
      for (const edge of [left, right - 1]) {
        for (let x = edge - pad; x <= edge + pad; x++) if (data[y * width + x] < 210) throw manual()
      }
      continue
    }
    const registered = () => registeredGuide(y / sy)
    if (hasInk(left - 1, left + 1) && !clearLeftCut(y) && !isCopiedGuide(pixels, y, left, 1, right - left, registered)) return recover()
    // Sharp excludes the right column. Measure both tips from the first
    // pixel inside the crop, keeping the outside ink check conservative.
    if (hasInk(right - 1, right + 1) && !isCopiedGuide(pixels, y, right - 1, -1, right - left, registered)) return recover()
  }
  return cropTop
}

export async function cropPaperWriting(observation: PaperQrObservation, space: Region) {
  return (await extractWritingCrop(observation, space)).image
}

async function extractWritingCrop({ pixels, corners }: PaperQrObservation, space: Region) {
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
  const crop = checkWritingArea(pixels, space)
  if (typeof crop !== 'number') {
    const image = await scanImageProcessor()(crop.data, { raw: { width: crop.width, height: crop.height, channels: 1 } })
      .greyscale().png().toBuffer()
    return { image, adjusted: false }
  }
  const top = crop
  const adjusted = top !== Math.round((792 - space.y - space.height) * sy)
  const left = Math.round(space.x * sx)
  const image = await scanImageProcessor()(pixels.data, { raw: { width: pixels.width, height: pixels.height, channels: 1 } })
    .extract({ left, top, width: Math.round((space.x + space.width) * sx) - left, height: Math.round((792 - space.y) * sy) - top })
    .greyscale().png().toBuffer()
  return { image, adjusted }
}

// Owned by one authorized batch. Keep only its last verified raster, never
// the crops, signed URL or an observation from a different request.
export type WritingPageReuse = { last?: { key: string; observation: PaperQrObservation } }

export async function readWritingCrops(access: PaperScanAccess, batch: PaperScanBatch, booklet: ScanBooklet, regions: Region[], options?: { indexedOnly: boolean; reuse?: WritingPageReuse }) {
  const selected = regions.map(space => {
    const ordinal = booklet.pages.find(p => p.page === space.page)?.selected
    if (!ordinal) throw manual()
    return { ordinal, space, code: expectedPageCode(booklet, space.page) }
  })
  const { pages, readRange } = await loadPaperPageRanges({
    supabase: access.supabase, testId: access.testId, storagePath: batch.storagePath, sha256: batch.sha256,
  }, selected.map(page => page.ordinal), { indexedOnly: !!options?.indexedOnly })
  const images: Buffer[] = []
  let adjustedCrop = false
  for (const [index, { code, space }] of selected.entries()) {
    const reuse = options?.indexedOnly ? options.reuse : undefined
    const key = JSON.stringify([batch.sha256, batch.storagePath, selected[index].ordinal, code, pages[index]])
    let observation = reuse?.last?.key === key ? reuse.last.observation : undefined
    if (!observation) {
      if (reuse) reuse.last = undefined
      observation = await observeIndexedPaperPage(pages[index], readRange, code, { retryMissingQr: true })
      if (!observation || observation.barcode !== code) throw manual()
      if (reuse) reuse.last = { key, observation }
    }
    const crop = await extractWritingCrop(observation, space)
    images.push(crop.image)
    adjustedCrop ||= crop.adjusted
  }
  // Keep the teacher response, including base64 encoding, below the API limit.
  if (images.reduce((sum, image) => sum + image.length, 0) > 3_000_000) throw manual()
  return { images, adjustedCrop }
}
