import { PDFDocument } from 'pdf-lib'
import { resolve } from 'node:path'
import type { getSharp } from 'next/dist/server/image-optimizer'
import { ApiError } from '@/lib/api-error'
import { openPaperScanPdf } from '@/lib/paper-scan-pdf'
import { openIndexedPaperImage } from '@/lib/server/paper-page-range'
import { paperPageRangeSchema, type PaperPageRange } from '@/lib/validations/paper-page-index'
import { readExpectedPaperQr } from '@/lib/server/paper-qr-geometry'
import { recoverSelectedPageQr } from '@/lib/server/paper-selected-page-qr'
import type { PaperScanPixels } from '@/lib/paper-scan-qr'
import { PaperCodeConflict, readVisiblePaperPage, type PaperQrObservation } from '@/lib/paper-scan-read'

export { buildPaperPageIndex } from '@/lib/server/paper-page-range'

const MAX_RESPONSE_BYTES = 4 * 1024 * 1024

// Next already installs the platform-specific Sharp binary for image optimization.
export function scanImageProcessor(): ReturnType<typeof getSharp> {
  const load = process.getBuiltinModule('module').createRequire(resolve('package.json'))
  const entry = process.env.PIKA_PAPER_IMAGE_ENTRY
  return load(entry ? resolve(entry) : load.resolve('sharp', { paths: [load.resolve('next/package.json')] }))
}

type ObserveQr = (page: PaperQrObservation) => void

export class PaperPageCodeConflict extends ApiError {
  constructor() {
    super(409, 'The printed code conflicts with the selected page. Check the booklet and page number before importing.')
  }
}

function confirmedPageReader(bytes: Uint8Array, ordinals: number[]) {
  const { reader, pageCount } = openPaperScanPdf(bytes)
  if (!ordinals.length || new Set(ordinals).size !== ordinals.length ||
      ordinals.some(ordinal => !Number.isInteger(ordinal) || ordinal < 1 || ordinal > pageCount)) {
    throw new ApiError(409, 'The confirmed pages do not match this scan.')
  }
  const sharp = scanImageProcessor()
  return async (ordinal: number, orientByCode = false, observeQr?: ObserveQr, expectedCode?: string) => {
    const pixels = await readVisiblePaperPage(reader, ordinal, async ({ jpeg, width, height }) =>
      sharp(jpeg, { limitInputPixels: 20_000_000, failOn: 'warning' }).resize(width, height, { fit: 'fill' })
        .greyscale().raw().toBuffer(),
      orientByCode, observeQr, expectedCode, readExpectedPaperQr,
    ).catch(error => {
      if (error instanceof PaperCodeConflict) throw new PaperPageCodeConflict()
      return null
    })
    if (!pixels) throw new ApiError(422, 'This page needs a flattened image scan before it can be shared.')
    return pixels
  }
}

/** Intake uses exactly the same pixel boundary as delivery before saving the first mark. */
export async function validatePaperSubmissionPages(bytes: Uint8Array, ordinals: number[]) {
  const read = confirmedPageReader(bytes, ordinals)
  for (const ordinal of ordinals) await read(ordinal)
}

/** Re-encode pixels, never copy PDF objects or original JPEG bytes. In particular
 * an embedded thumbnail, text layer or appended attachment stays in the batch. */
export async function buildPaperSubmissionPdf(bytes: Uint8Array, ordinals: number[]) {
  const read = confirmedPageReader(bytes, ordinals)
  return encodeAnswerPdf(ordinals, ordinal => read(ordinal, true))
}

type ReadImageRange = (page: PaperPageRange) => Promise<Uint8Array>

async function indexedPagePixels(
  page: PaperPageRange | null, readRange: ReadImageRange, orientByCode = false, observeQr?: ObserveQr, expectedCode?: string,
) {
  const parsed = paperPageRangeSchema.safeParse(page)
  if (!parsed.success) throw new ApiError(422, 'This page needs a flattened image scan before it can be shared.')
  const source = await openIndexedPaperImage(parsed.data, await readRange(parsed.data))
  return confirmedPageReader(source, [1])(1, orientByCode, observeQr, expectedCode)
}

export async function observeIndexedPaperPage(
  page: PaperPageRange | null, readRange: ReadImageRange, expectedCode: string, options?: { retryMissingQr: boolean },
) {
  if (!page) return
  return (await checkedIndexedPage(page, readRange, expectedCode, options?.retryMissingQr)).observed
}

async function checkedIndexedPage(
  page: PaperPageRange, readRange: ReadImageRange, expectedCode: string, retryMissingQr = false,
) {
  let observed: PaperQrObservation | undefined
  // Contrary or ambiguous evidence throws before we ever retry a missing QR.
  const pixels = await indexedPagePixels(page, readRange, true, value => { observed = value }, expectedCode)
  const direct = observed
  if (!observed && retryMissingQr) {
    const recovered = await recoverSelectedPageQr(pixels, expectedCode)
    if (recovered === 'conflict') throw new PaperPageCodeConflict()
    observed = recovered
  }
  return { pixels, observed, direct }
}

/** Reconstruct a single approved page, then burn its label into fresh raster pixels. */
export async function buildStudentScanImage(
  source: { page: PaperPageRange; readRange: ReadImageRange; expectedCode?: string } | { bytes: Uint8Array; ordinal: number },
  label: string,
  observeQr?: ObserveQr,
): Promise<Uint8Array> {
  let pixels: PaperScanPixels
  if ('bytes' in source) {
    pixels = await confirmedPageReader(source.bytes, [source.ordinal])(source.ordinal, true, observeQr)
  } else if (source.expectedCode) {
    const checked = await checkedIndexedPage(source.page, source.readRange, source.expectedCode, true)
    pixels = checked.pixels
    // A recovered code can reject a conflicting page, but only the primary read
    // drives overlays, as in the returned student's viewer.
    if (checked.direct) observeQr?.(checked.direct)
  } else {
    pixels = await indexedPagePixels(source.page, source.readRange, true, observeQr)
  }
  const { width, height, data } = pixels
  // Make low-resolution scans readable without exceeding the existing pixel cap.
  const scale = Math.max(1, Math.min(
    480 / Math.min(width, height),
    2400 / Math.max(width, height),
    Math.sqrt(3_000_000 / (width * height)),
  ))
  const outputWidth = Math.floor(width * scale)
  const outputHeight = Math.floor(height * scale)
  if (Math.min(outputWidth, outputHeight) < 160) throw new ApiError(422, 'This page needs a readable image scan before it can be shared.')
  const { scanWatermark } = await import('@/lib/server/paper-scan-watermark')
  const jpeg = await scanImageProcessor()(data, { raw: { width, height, channels: 1 } })
    .resize(outputWidth, outputHeight, { fit: 'fill' })
    .composite([{ input: scanWatermark(outputWidth, outputHeight, label) }])
    .toColourspace('b-w')
    .jpeg({ quality: 86 })
    .toBuffer()
  if (jpeg.length > MAX_RESPONSE_BYTES) throw new ApiError(413, 'This scan page is too large to display.')
  return new Uint8Array(jpeg)
}

export async function validateIndexedPaperPages(
  pages: readonly (PaperPageRange | null)[], readRange: ReadImageRange, expectedCodes: readonly string[],
) {
  if (!pages.length || expectedCodes.length !== pages.length) throw new ApiError(409, 'The confirmed pages do not match this scan.')
  for (const [index, page] of pages.entries()) {
    if (!page) throw new ApiError(422, 'This page needs a flattened image scan before it can be shared.')
    // A genuinely missing code still allows manual placement. Recheck the
    // same evidence as writing review even if the teacher marked by hand.
    await observeIndexedPaperPage(page, readRange, expectedCodes[index], { retryMissingQr: true })
  }
}

export async function buildIndexedPaperSubmissionPdf(pages: readonly (PaperPageRange | null)[], readRange: ReadImageRange) {
  if (!pages.length) throw new ApiError(409, 'The confirmed pages do not match this scan.')
  return encodeAnswerPdf(pages, page => indexedPagePixels(page, readRange, true))
}

async function encodeAnswerPdf<T>(pages: readonly T[], read: (page: T) => Promise<PaperScanPixels>) {
  const sharp = scanImageProcessor()
  const pdf = await PDFDocument.create()
  let size = 0
  for (const entry of pages) {
    const { width, height, data } = await read(entry)
    const jpeg = await sharp(data, { raw: { width, height, channels: 1 } }).jpeg({ quality: 86 }).toBuffer()
    size += jpeg.length
    if (size > MAX_RESPONSE_BYTES) throw new ApiError(413, 'This booklet is too large for one PDF. Open one page at a time.')
    const image = await pdf.embedJpg(new Uint8Array(jpeg))
    const scale = 792 / Math.max(height, width)
    const page = pdf.addPage([width * scale, height * scale])
    page.drawImage(image, { width: page.getWidth(), height: page.getHeight() })
  }
  return pdf.save()
}
