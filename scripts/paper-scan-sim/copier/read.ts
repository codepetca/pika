import { spawnSync } from 'node:child_process'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { readPaperScan, type PaperScanImageObservation, type PaperScanJpegDecoder } from '@/lib/paper-scan-read'
import { preparePencilCrop, runLocalVision, transcribeLines, writingCrop, type HandwritingCrop } from '../handwriting'
import { readIcs3cMultipleChoice, registerIcs3cFromQr, type BubbleReading } from '../multiple-choice'
import { rectifyPilotWriting, registerPilotWriting } from './writing-registration'

const directory = dirname(fileURLToPath(import.meta.url))
const maxScanPages = 12
const maxJpegBytes = 16 * 1024 * 1024
const issuedToken = /^P1\|xz7FOxz6SjzU\|00([12])\|([1-3])\|3$/
const pageNumbers = [1, 2, 3] as const

type PageNumber = (typeof pageNumbers)[number]
type PageSource = 'intake-raster' | 'local-imageio-jpeg'
type PageIssue = 'unresolved-or-unsupported' | 'outside-pilot' | 'unselected' | 'duplicate' | 'incomplete-booklet' | 'unsupported-layout' | 'jpeg-decode-failed'

function pilotPage(barcode: string | null) {
  const match = barcode && issuedToken.exec(barcode)
  return match ? { booklet: Number(match[1]), page: Number(match[2]) as PageNumber } : null
}

const decodeLocalJpeg: PaperScanJpegDecoder = async ({ jpeg, width, height }) => {
  if (jpeg.length > maxJpegBytes) return null
  const proc = spawnSync('/usr/bin/swift', [join(directory, 'decode-jpeg.swift'), String(width), String(height)], {
    input: jpeg, timeout: 15_000, maxBuffer: width * height + 65_536,
  })
  return !proc.error && proc.status === 0 && proc.stdout.length === width * height ? proc.stdout : null
}

/** Read only the photo evidence from the two issued Letter booklets, with no answer labels. */
export async function readPilotScan(file: File, options: { vision: boolean; booklets: number[] }) {
  if (options.booklets.length < 1 || options.booklets.some(booklet => booklet !== 1 && booklet !== 2) ||
      options.booklets.length !== new Set(options.booklets).size) throw new Error('Choose booklet 1, booklet 2, or both.')
  const tracked = new Set(options.booklets)
  const certified = new Map<number, PaperScanImageObservation>()
  const observedOrdinals = new Set<number>()
  const jpegAttempts = new Map<number, boolean>()
  const pages = await readPaperScan(file, (done, total) => {
    if (done === 0 && total > maxScanPages) throw new Error(`This pilot accepts at most ${maxScanPages} scanned Letter pages.`)
  }, observation => {
    observedOrdinals.add(observation.ordinal)
    const issued = pilotPage(observation.barcode)
    if (issued && tracked.has(issued.booklet) && observation.format === 'compact-qr' && observation.qrCorners) {
      certified.set(observation.ordinal, observation)
    }
  }, process.platform === 'darwin' ? async image => {
    const gray = await decodeLocalJpeg(image)
    jpegAttempts.set(image.ordinal, gray !== null)
    return gray
  } : undefined)

  const byCode = new Map<string, number[]>()
  for (const page of pages) {
    const issued = pilotPage(page.barcode)
    if (!issued || !tracked.has(issued.booklet)) continue
    const code = `${issued.booklet}/${issued.page}`
    const ordinals = byCode.get(code) ?? []
    ordinals.push(page.ordinal)
    byCode.set(code, ordinals)
  }
  const booklets = options.booklets.map(booklet => {
    const ordinals = (page: PageNumber) => byCode.get(`${booklet}/${page}`) ?? []
    return {
      booklet,
      missingPages: pageNumbers.filter(page => !ordinals(page).some(ordinal => certified.has(ordinal))),
      duplicatePages: pageNumbers.filter(page => ordinals(page).length > 1),
    }
  })

  const bubbles: Array<{ booklet: number; question: number; state: BubbleReading['state']; selection: string | null }> = []
  const crops: Array<{ booklet: number; question: number; crop: HandwritingCrop }> = []
  const pageDiagnostics: Array<{ ordinal: number; source: PageSource | null; issue: PageIssue | null }> = []
  for (const page of pages) {
    const observation = certified.get(page.ordinal)
    const attemptedJpeg = jpegAttempts.get(page.ordinal)
    // Local JPEG decoding reports success directly. The intake observer reports only identified images.
    const source = attemptedJpeg ? 'local-imageio-jpeg' : observedOrdinals.has(page.ordinal) ? 'intake-raster' : null
    const issued = pilotPage(page.barcode)
    const booklet = issued && booklets.find(book => book.booklet === issued.booklet)
    const note = (issue: PageIssue | null) => pageDiagnostics.push({ ordinal: page.ordinal, source, issue })
    if (!issued) {
      note(page.barcode ? 'outside-pilot' : attemptedJpeg === false ? 'jpeg-decode-failed' : 'unresolved-or-unsupported')
      continue
    }
    if (!booklet) { note('unselected'); continue }
    if (booklet.duplicatePages.includes(issued.page)) { note('duplicate'); continue }
    if (booklet.missingPages.length || booklet.duplicatePages.length) { note('incomplete-booklet'); continue }
    if (!observation?.qrCorners) { note('unresolved-or-unsupported'); continue }
    const { pixels, qrCorners } = observation
    if (issued.page === 1) {
      const transform = registerIcs3cFromQr(pixels, qrCorners)
      const result = transform && readIcs3cMultipleChoice(pixels, transform)
      if (!result || result.alignment !== 'verified') { note('unsupported-layout'); continue }
      for (const row of result.readings) {
        bubbles.push({ booklet: issued.booklet, question: row.question, state: row.state,
          selection: row.selectedOption === null ? null : 'ABCD'[row.selectedOption] })
      }
    } else {
      const transform = registerPilotWriting(pixels, qrCorners, issued.page)
      if (!transform) { note('unsupported-layout'); continue }
      if (options.vision) {
        const rectified = rectifyPilotWriting(pixels, transform)
        const questions = issued.page === 2 ? [46, 47] : [48]
        for (const question of questions) {
          crops.push({ booklet: issued.booklet, question, crop: writingCrop(rectified, issued.booklet, question, 'original') })
        }
      }
    }
    note(null)
  }

  const writing: Array<{ booklet: number; question: number; raw: string; contrast: string }> = []
  if (crops.length) {
    const pairs = crops.map(item => ({ ...item, contrast: preparePencilCrop(item.crop) }))
    const candidates = runLocalVision(pairs.flatMap(({ crop, contrast }) => [crop, contrast]), join(directory, '..'))
    for (const { booklet, question, crop, contrast } of pairs) {
      writing.push({ booklet, question, raw: transcribeLines(candidates.get(crop.id)!, crop.widthInPoints),
        contrast: transcribeLines(candidates.get(contrast.id)!, contrast.widthInPoints) })
    }
  }
  const inQuestionOrder = (left: { booklet: number; question: number }, right: { booklet: number; question: number }) =>
    left.booklet - right.booklet || left.question - right.question
  return {
    pages, writing: writing.sort(inQuestionOrder), bubbles: bubbles.sort(inQuestionOrder),
    diagnostics: { pages: pageDiagnostics, booklets,
      handwritingEngine: crops.length ? 'macOS Vision' : options.vision ? 'no verified writing crops' : 'not run' },
  }
}
