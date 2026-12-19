import { createTokenizer, dictGetName, dictGetNum, extractText, getMaxInflateOutputSize, helveticaWidth, isDict, isName, isStream, parseJPEG, setMaxInflateOutputSize, type ExtractedTextRun, type ParsedDict as PdfDict, type PdfReader, type PdfStream, type PdfValue } from 'pdfnative'
import { PAPER_SCAN_MAX_BYTES } from '@/lib/paper-scan'
import { openPaperScanPdf } from '@/lib/paper-scan-pdf'
import { orientPaperScanPixels, readCompactPaperQr, type PaperScanPixels, type PaperScanQrCorners } from '@/lib/paper-scan-qr'

export interface PaperScanPageRead { ordinal: number; barcode: string | null; name: string | null }
type GrayPixels = PaperScanPixels
export interface PaperScanImageObservation {
  ordinal: number
  barcode: string
  format: 'compact-qr' | 'code128'
  pixels: PaperScanPixels
  qrCorners: PaperScanQrCorners | null
}
export type PaperScanJpegDecoder = (image: {
  ordinal: number
  jpeg: Uint8Array
  width: number
  height: number
}) => Promise<Uint8Array | null>
const MAX_IMAGE_PIXELS = 20_000_000
const MAX_WORK_PIXELS = 3_000_000
const MAX_STREAM_BYTES = 64 * 1024 * 1024
const CODE = /^P1\|[A-Za-z0-9_-]{1,12}\|[A-Za-z0-9_-]{1,12}\|[1-9]\d{0,2}\|[1-9]\d{0,2}$/
function isPhase1Code(value: string): boolean {
  if (!CODE.test(value)) return false
  const parts = value.split('|')
  return Number(parts[3]) <= Number(parts[4])
}
// ISO/IEC 15417 run widths, indexed by Code 128 symbol value.
const PATTERNS = ('212222 222122 222221 121223 121322 131222 122213 122312 132212 221213 221312 231212 112232 122132 122231 113222 123122 123221 223211 221132 221231 213212 223112 312131 311222 321122 321221 312212 322112 322211 212123 212321 232121 111323 131123 131321 112313 132113 132311 211313 231113 231311 112133 112331 132131 113123 113321 133121 313121 211331 231131 213113 213311 213131 311123 311321 331121 312113 312311 332111 314111 221411 431111 111224 111422 121124 121421 141122 141221 112214 112412 122114 122411 142112 142211 241211 221114 413111 241112 134111 111242 121142 121241 114212 124112 124211 411212 421112 421211 212141 214121 412121 111143 111341 131141 114113 114311 411113 411311 113141 114131 311141 411131 211412 211214 211232 2331112').split(' ').map(p => [...p].map(Number))

function symbolAt(runs: number[], offset: number, stop = false, start = false): number | null {
  const length = stop ? 7 : 6
  if (offset + length > runs.length) return null
  let span = 0
  for (let i = 0; i < length; i++) span += runs[offset + i]
  const unit = span / (stop ? 13 : 11)
  if (unit < 0.75) return null
  let best: number | null = null, error = 0.32
  for (let value = stop ? 106 : start ? 103 : 0; value <= (stop ? 106 : 105); value++) {
    // Reject the pattern on its first out-of-tolerance run. Keep the
    // same summation order and strict tie break for possible matches.
    let total = 0
    for (let i = 0; i < length; i++) {
      const distance = Math.abs(runs[offset + i] / unit - PATTERNS[value][i])
      if (distance > 0.85) {
        total = Infinity
        break
      }
      total += distance
    }
    const candidate = total / length
    if (candidate < error) { best = value; error = candidate }
  }
  return best
}

function decodeSymbols(symbols: number[]): string | null {
  if (symbols.length < 4 || ![103, 104, 105].includes(symbols[0]) || symbols.at(-1) !== 106) return null
  const checksum = symbols.at(-2)
  let sum = symbols[0]
  for (let i = 1; i < symbols.length - 2; i++) sum += i * symbols[i]
  if (sum % 103 !== checksum) return null
  let mode = symbols[0] === 105 ? 'C' : symbols[0] === 103 ? 'A' : 'B', value = ''
  for (const symbol of symbols.slice(1, -2)) {
    if (mode === 'C' && symbol < 100) { value += `${symbol}`.padStart(2, '0'); continue }
    if (symbol === 99) { mode = 'C'; continue }
    if (symbol === 100) { mode = 'B'; continue }
    if (symbol === 101) { mode = 'A'; continue }
    if (symbol > 95) return null // No FNC/SHIFT in Phase 1 tokens.
    value += String.fromCharCode(mode === 'A' && symbol >= 64 ? symbol - 64 : symbol + 32)
  }
  return isPhase1Code(value) ? value : null
}

function lineCodes(line: Uint8Array): string[] {
  const runs: number[] = [], starts: number[] = []
  let black = line[0] < 150, start = 0
  for (let i = 1; i <= line.length; i++) {
    if (i === line.length || (line[i] < 150) !== black) {
      runs.push(i - start); starts.push(start)
      start = i; black = !black
    }
  }
  const firstBlack = line[0] < 150 ? 0 : 1
  const codes: string[] = []
  for (let i = firstBlack; i + 25 < runs.length; i += 2) {
    const first = symbolAt(runs, i, false, true)
    if (first === null || first < 103) continue
    const unit = runs.slice(i, i + 6).reduce((a, b) => a + b) / 11
    if (i === 0 || runs[i - 1] < unit * 5) continue
    const symbols = [first]
    for (let at = i + 6; at < runs.length && symbols.length < 90; at += 6) {
      if (symbolAt(runs, at, true) === 106) {
        const trailing = runs[at + 7] ?? line.length - (starts[at + 6] + runs[at + 6])
        if (trailing >= unit * 5) {
          const code = decodeSymbols([...symbols, 106])
          if (code) codes.push(code)
        }
        break
      }
      const next = symbolAt(runs, at)
      if (next === null) break
      symbols.push(next)
    }
  }
  return codes
}

type Code128Read = { barcode: string; turns: number; singleOrientation: boolean }
function readCode128(image: GrayPixels): Code128Read | 'unresolved' | null {
  if (!Number.isInteger(image.width) || !Number.isInteger(image.height) || image.width < 1 || image.height < 1 || image.width * image.height > MAX_IMAGE_PIXELS || image.data.length !== image.width * image.height) return null
  const found = new Map<string, Set<number>>()
  const record = (code: string, turns: number) => {
    const orientations = found.get(code) ?? new Set<number>()
    orientations.add(turns)
    found.set(code, orientations)
  }
  for (let vertical = 0; vertical < 2; vertical++) {
    const length = vertical ? image.height : image.width, breadth = vertical ? image.width : image.height
    const line = new Uint8Array(length)
    for (let sample = 1; sample < 100; sample++) {
      const cross = Math.floor(breadth * sample / 100)
      for (let i = 0; i < length; i++) line[i] = image.data[vertical ? i * image.width + cross : cross * image.width + i]
      for (const code of lineCodes(line)) record(code, vertical ? 3 : 0)
      line.reverse()
      for (const code of lineCodes(line)) record(code, vertical ? 1 : 2)
      if (found.size > 1) return 'unresolved'
    }
  }
  const entry = found.entries().next().value
  return entry ? { barcode: entry[0], turns: [...entry[1]].at(-1)!, singleOrientation: entry[1].size === 1 } : null
}

/** Checksums and Phase 1 grammar are mandatory; conflicting valid codes stay unresolved. */
export function readPaperBarcodePixels(image: GrayPixels): { barcode: string | null; turns: number } {
  const read = readCode128(image)
  return read && read !== 'unresolved' ? { barcode: read.barcode, turns: read.turns } : { barcode: null, turns: 0 }
}

function boundedDecode<T>(read: () => T, limit = MAX_STREAM_BYTES): T {
  const previous = getMaxInflateOutputSize()
  // pdfnative's inflate bound is global; change it only around synchronous parsing.
  setMaxInflateOutputSize(Math.min(previous, limit))
  try { return read() } finally { setMaxInflateOutputSize(previous) }
}
function resolve(reader: PdfReader, value: PdfValue | undefined): PdfValue | undefined { return value === undefined ? undefined : reader.resolveValue(value) }
function inherited(reader: PdfReader, page: PdfDict, key: string): PdfValue | undefined {
  let node: PdfValue | undefined = page
  for (let depth = 0; depth < 20 && node && isDict(node); depth++) {
    const value = node.get(key)
    if (value !== undefined) return resolve(reader, value)
    node = resolve(reader, node.get('Parent'))
  }
  return undefined
}
function pageXObjects(reader: PdfReader, page: PdfDict): PdfDict | null {
  const resources = inherited(reader, page, 'Resources')
  if (!resources || !isDict(resources)) return null
  const objects = resolve(reader, resources.get('XObject'))
  return objects && isDict(objects) ? objects : null
}
function uprightAxes([a, b, c, d]: readonly (number | string)[]): boolean {
  return typeof a === 'number' && Number.isFinite(a) && a > 0 && b === 0 && c === 0
    && typeof d === 'number' && Number.isFinite(d) && d > 0
}
function scanImage(reader: PdfReader, page: PdfDict, placement?: { turns: number; requireUprightText?: boolean }): PdfStream | null {
  const objects = pageXObjects(reader, page)
  if (!objects || objects.size !== 1) return null
  const [resource, value] = [...objects.entries()][0]
  const image = resolve(reader, value)
  if (!image || !isStream(image) || dictGetName(image.dict, 'Subtype') !== 'Image' || image.dict.has('OC')) return null
  const contents = resolve(reader, page.get('Contents'))
  const streams = Array.isArray(contents) ? contents.map(value => resolve(reader, value)) : [contents]
  if (streams.length > 20) return null
  const visible = inherited(reader, page, 'CropBox') ?? inherited(reader, page, 'MediaBox')
  if (!Array.isArray(visible) || visible.length !== 4 || !visible.every(v => typeof v === 'number' && Number.isFinite(v))) return null
  const [x0, y0, x1, y1] = visible as number[]
  if (x1 <= x0 || y1 <= y0) return null
  type Matrix = [number, number, number, number, number, number]
  let matrix: Matrix = [1, 0, 0, 1, 0, 0], inText = false, textMode = 0, drawn = 0, fillAlpha = 1, strokeAlpha = 1
  const stack: Array<{ matrix: Matrix; fillAlpha: number; strokeAlpha: number; textMode: number }> = []
  for (const stream of streams) {
    if (!stream || !isStream(stream)) return null
    const bytes = boundedDecode(() => reader.decodeStream(stream))
    if (bytes.length > 100_000) return null
    const tokens = createTokenizer(bytes), operands: Array<string | number> = []
    for (let token = tokens.next(); token; token = tokens.next()) {
      if (token.type !== 'keyword') { operands.push(token.value); if (operands.length > 5000) return null; continue }
      const operator = token.value
      if (operator === 'BT') inText = true
      else if (operator === 'ET') inText = false
      else if (operator === 'Tr') { textMode = Number(operands.at(-1)); if (![0, 1, 2, 3].includes(textMode)) return null }
      else if (operator === 'gs') {
        const resources = inherited(reader, page, 'Resources')
        const states = resources && isDict(resources) ? resolve(reader, resources.get('ExtGState')) : undefined
        const state = states && isDict(states) && typeof operands.at(-1) === 'string' ? resolve(reader, states.get(String(operands.at(-1)))) : undefined
        if (!state || !isDict(state) || [...state.keys()].some(key => !['Type', 'ca', 'CA', 'BM'].includes(key))) return null
        const blend = dictGetName(state, 'BM')
        if (blend !== undefined && blend !== 'Normal' && blend !== 'Compatible') return null
        fillAlpha = dictGetNum(state, 'ca') ?? fillAlpha
        strokeAlpha = dictGetNum(state, 'CA') ?? strokeAlpha
        if (![fillAlpha, strokeAlpha].every(value => Number.isFinite(value) && value >= 0 && value <= 1)) return null
      }
      else if (['Tj', 'TJ', "'", '"'].includes(String(operator))) {
        const invisible = textMode === 3 || (textMode === 0 && fillAlpha === 0) || (textMode === 1 && strokeAlpha === 0) || (textMode === 2 && fillAlpha === 0 && strokeAlpha === 0)
        if (!inText || !invisible || (placement?.requireUprightText && !uprightAxes(matrix))) return null
      }
      else if (inText) {
        if (!['Tf', 'Td', 'TD', 'Tm', 'T*', 'Tc', 'Tw', 'Tz', 'TL', 'Ts', 'cs', 'CS', 'scn', 'SCN', 'sc', 'SC', 'g', 'G', 'rg', 'RG', 'k', 'K'].includes(String(operator))) return null
        if (placement?.requireUprightText) {
          if (operator === 'Tm' && !uprightAxes(operands)) return null
          if ((operator === 'Tf' || operator === 'Tz') && !(Number(operands.at(-1)) > 0)) return null
        }
      } else if (operator === 'q') { if (stack.length > 20) return null; stack.push({ matrix: [...matrix], fillAlpha, strokeAlpha, textMode }) }
      else if (operator === 'Q') { const previous = stack.pop(); if (!previous) return null; matrix = previous.matrix; fillAlpha = previous.fillAlpha; strokeAlpha = previous.strokeAlpha; textMode = previous.textMode }
      else if (operator === 'cm') {
        if (operands.length !== 6 || !operands.every(v => typeof v === 'number' && Number.isFinite(v))) return null
        const [a, b, c, d, e, f] = operands as number[], [aa, bb, cc, dd, ee, ff] = matrix
        matrix = [aa * a + cc * b, bb * a + dd * b, aa * c + cc * d, bb * c + dd * d, aa * e + cc * f + ee, bb * e + dd * f + ff]
      } else if (operator === 'Do') {
        if (operands.length !== 1 || operands[0] !== resource || ++drawn !== 1 || fillAlpha !== 1) return null
        const [a, b, c, d, e, f] = matrix
        // A full visible page, with axis-aligned edges. Cropped, skewed, masked,
        // transparent, hidden or tiled images are intentionally unsupported.
        if (![a, b, c, d, e, f].every(Number.isFinite) || a * d - b * c <= 0 ||
            !((Math.abs(b) < .01 && Math.abs(c) < .01) || (Math.abs(a) < .01 && Math.abs(d) < .01))) return null
        const xs = [e, a + e, c + e, a + c + e], ys = [f, b + f, d + f, b + d + f]
        const margin = placement ? 1e-7 : .025
        const toleranceX = (x1 - x0) * margin, toleranceY = (y1 - y0) * margin
        if (Math.abs(Math.min(...xs) - x0) > toleranceX || Math.abs(Math.max(...xs) - x1) > toleranceX || Math.abs(Math.min(...ys) - y0) > toleranceY || Math.abs(Math.max(...ys) - y1) > toleranceY) return null
        if (placement) {
          // Device-space positive Y points up, but raster row order points down.
          const pageRotation = inherited(reader, page, 'Rotate') ?? 0
          if (typeof pageRotation !== 'number' || !Number.isInteger(pageRotation / 90)) return null
          const imageRotation = Math.round(Math.atan2(b, a) / (Math.PI / 2))
          placement.turns = ((pageRotation / 90 - imageRotation) % 4 + 4) % 4
        }
      } else if (!['ri', 'cs', 'CS', 'scn', 'SCN', 'sc', 'SC', 'g', 'G', 'rg', 'RG', 'k', 'K'].includes(String(operator))) return null
      operands.length = 0
    }
  }
  return drawn === 1 ? image : null
}
function dimensions(image: PdfStream) {
  const width = dictGetNum(image.dict, 'Width') ?? 0, height = dictGetNum(image.dict, 'Height') ?? 0
  if (!Number.isInteger(width) || !Number.isInteger(height) || width < 1 || height < 1 || width > 20000 || height > 20000 || width * height > MAX_IMAGE_PIXELS) return null
  return { width, height }
}
function shrinkGray(source: Uint8Array, width: number, height: number, channels: number): GrayPixels {
  const scale = Math.min(1, Math.sqrt(MAX_WORK_PIXELS / (width * height)), 2400 / width, 2400 / height)
  const w = Math.max(1, Math.floor(width * scale)), h = Math.max(1, Math.floor(height * scale))
  const data = new Uint8Array(w * h)
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const i = (Math.floor(y / scale) * width + Math.floor(x / scale)) * channels
    data[y * w + x] = channels === 1 ? source[i] : Math.round(source[i] * .299 + source[i + 1] * .587 + source[i + 2] * .114)
  }
  return { width: w, height: h, data }
}
/** Support the ordinary monotonic Gray ICC profiles exported by raster scanners.
 * Other colorspaces and profile lookup tables require a full color-managed renderer.
 */
function isGrayProfile(reader: PdfReader, image: PdfStream): boolean {
  const colorSpace = resolve(reader, image.dict.get('ColorSpace'))
  if (!Array.isArray(colorSpace) || colorSpace.length !== 2 || !isName(colorSpace[0]) || colorSpace[0].value !== 'ICCBased') return false
  const profile = resolve(reader, colorSpace[1])
  if (!profile || !isStream(profile) || profile.data.length > 32768 || dictGetNum(profile.dict, 'N') !== 1 ||
      profile.dict.has('Range') || ![undefined, 'DeviceGray'].includes(dictGetName(profile.dict, 'Alternate'))) return false
  const bytes = boundedDecode(() => reader.decodeStream(profile), 32768)
  if (bytes.length < 132 || bytes.length > 32768) return false
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  const tagCount = view.getUint32(128)
  const tableEnd = 132 + tagCount * 12
  // Profile size, GRAY data color space and standard acsp signature.
  if (view.getUint32(0) !== bytes.length || view.getUint32(16) !== 0x47524159 || view.getUint32(36) !== 0x61637370 || tableEnd > bytes.length) return false
  const text = new TextDecoder('ascii')
  let curveOffset: number | undefined, curveLength = 0
  for (let i = 132; i < tableEnd; i += 12) {
    const tag = text.decode(bytes.subarray(i, i + 4))
    const offset = view.getUint32(i + 4), length = view.getUint32(i + 8)
    if (offset < tableEnd || offset + length > bytes.length || !['desc', 'cprt', 'wtpt', 'bkpt', 'kTRC', 'chad'].includes(tag)) return false
    if (tag !== 'kTRC') continue
    if (curveOffset !== undefined) return false
    curveOffset = offset
    curveLength = length
  }
  if (curveOffset === undefined || curveLength < 12 || view.getUint32(curveOffset) !== 0x63757276) return false // curv
  const count = view.getUint32(curveOffset + 8)
  if (12 + count * 2 > curveLength) return false
  if (count === 0) return true // Identity curve.
  if (count === 1) return view.getUint16(curveOffset + 12) > 0 // Positive gamma.
  let previous = view.getUint16(curveOffset + 12)
  if (previous !== 0) return false
  for (let i = 1; i < count; i++) {
    const sample = view.getUint16(curveOffset + 12 + i * 2)
    if (sample < previous) return false
    previous = sample
  }
  return previous === 65535
}
async function imagePixels(reader: PdfReader, image: PdfStream, ordinal: number, decodeJpeg?: PaperScanJpegDecoder): Promise<GrayPixels | null> {
  const size = dimensions(image)
  if (!size || image.dict.has('SMask') || image.dict.has('Mask') || image.dict.has('ImageMask')) return null
  const filter = dictGetName(image.dict, 'Filter')
  if (filter === 'DCTDecode') {
    if (image.dict.has('Decode')) return null
    const jpeg = parseJPEG(image.data)
    if (jpeg.width !== size.width || jpeg.height !== size.height) return null
    const scale = Math.min(1, Math.sqrt(MAX_WORK_PIXELS / (size.width * size.height)), 2400 / size.width, 2400 / size.height)
    const width = Math.max(1, Math.floor(size.width * scale)), height = Math.max(1, Math.floor(size.height * scale))
    if (decodeJpeg) {
      const color = dictGetName(image.dict, 'ColorSpace')
      // External decoders receive only native-approved visible image bytes. Decline
      // PDF-specific image interpretations that a standalone JPEG cannot reproduce.
      if (image.dict.has('DecodeParms') || (color !== 'DeviceGray' && color !== 'DeviceRGB') ||
          jpeg.colorSpace !== `/${color}` || jpeg.bitsPerComponent !== 8 || dictGetNum(image.dict, 'BitsPerComponent') !== 8) return null
      const data = await decodeJpeg({ ordinal, jpeg: image.data, width, height })
      return data?.length === width * height ? { width, height, data } : null
    }
    if (typeof createImageBitmap !== 'function' || typeof document === 'undefined') return null
    const bitmap = await createImageBitmap(new Blob([Uint8Array.from(image.data)], { type: 'image/jpeg' }))
    const canvas = document.createElement('canvas')
    try {
      canvas.width = width; canvas.height = height
      const context = canvas.getContext('2d', { willReadFrequently: true })
      if (!context) return null
      context.drawImage(bitmap, 0, 0, canvas.width, canvas.height)
      return shrinkGray(new Uint8Array(context.getImageData(0, 0, canvas.width, canvas.height).data.buffer), canvas.width, canvas.height, 4)
    } finally { bitmap.close(); canvas.width = 0; canvas.height = 0 }
  }
  const colorSpace = dictGetName(image.dict, 'ColorSpace')
  const channels = colorSpace === 'DeviceRGB' ? 3
    : colorSpace === 'DeviceGray' || isGrayProfile(reader, image) ? 1 : 0
  const bits = dictGetNum(image.dict, 'BitsPerComponent')
  if (!channels || (bits !== 8 && !(bits === 1 && channels === 1)) || (filter !== undefined && filter !== 'FlateDecode')) return null
  const decode = resolve(reader, image.dict.get('Decode'))
  let inverted = false
  if (decode !== undefined) {
    if (channels !== 1 || !Array.isArray(decode) || decode.length !== 2 || !((decode[0] === 0 && decode[1] === 1) || (decode[0] === 1 && decode[1] === 0))) return null
    inverted = decode[0] === 1
  }
  const bytes = boundedDecode(() => reader.decodeStream(image))
  const stride = Math.ceil(size.width * channels * bits / 8)
  if (bytes.length !== stride * size.height) return null
  if (bits === 8) {
    const pixels = shrinkGray(bytes, size.width, size.height, channels)
    if (inverted) for (let i = 0; i < pixels.data.length; i++) pixels.data[i] = 255 - pixels.data[i]
    return pixels
  }
  const scale = Math.min(1, Math.sqrt(MAX_WORK_PIXELS / (size.width * size.height)), 2400 / size.width, 2400 / size.height)
  const width = Math.max(1, Math.floor(size.width * scale)), height = Math.max(1, Math.floor(size.height * scale))
  const data = new Uint8Array(width * height)
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
    const sourceX = Math.floor(x / scale), sourceY = Math.floor(y / scale)
    const bit = (bytes[sourceY * stride + (sourceX >> 3)] >> (7 - (sourceX & 7))) & 1
    data[y * width + x] = (inverted ? 1 - bit : bit) * 255
  }
  return { width, height, data }
}

/** Only the visible pixels of a single confirmed scan page may leave the batch.
 * Ignore its hidden OCR, metadata and other resources; reject overlays, clipping
 * and annotations that would make the original image an unsafe substitute. */
export function getVisiblePaperImage(reader: PdfReader, ordinal: number) {
  const page = reader.getPage(ordinal - 1)
  const annots = resolve(reader, page.get('Annots'))
  const media = inherited(reader, page, 'MediaBox')
  const crop = inherited(reader, page, 'CropBox')
  if (crop !== undefined && (!Array.isArray(crop) || !Array.isArray(media) ||
      crop.length !== 4 || media.length !== 4 || !crop.every((v, i) => v === media[i]))) return null
  if (page.has('Group') || (annots !== undefined && (!Array.isArray(annots) || annots.length > 0))) return null
  const placement = { turns: 0 }
  const image = scanImage(reader, page, placement)
  if (!image || !['DeviceGray', 'DeviceRGB'].includes(dictGetName(image.dict, 'ColorSpace') ?? '')) return null
  if (['Alternates', 'OPI', 'F', 'SMaskInData'].some(key => image.dict.has(key))) return null
  const resources = inherited(reader, page, 'Resources')
  const colors = resources && isDict(resources) ? resolve(reader, resources.get('ColorSpace')) : undefined
  if (colors !== undefined && (!isDict(colors) || colors.has('DefaultGray') || colors.has('DefaultRGB'))) return null
  return { image, turns: placement.turns }
}

/** A missing symbol permits manual location. Positive contrary evidence never does. */
export class PaperCodeConflict extends Error {}

export type PaperQrObservation = { barcode: string; corners: PaperScanQrCorners; pixels: PaperScanPixels }

export async function readVisiblePaperPage(
  reader: PdfReader, ordinal: number, decodeJpeg: PaperScanJpegDecoder, orientByCode = false,
  observeQr?: (page: PaperQrObservation) => void,
  expectedCode?: string,
  readExpectedQr?: (pixels: PaperScanPixels, expected: string) => ReturnType<typeof readCompactPaperQr>,
) {
  const source = getVisiblePaperImage(reader, ordinal)
  if (!source) return null
  const pixels = await imagePixels(reader, source.image, ordinal, decodeJpeg)
  if (!pixels) return null
  const visible = orientPaperScanPixels(pixels, source.turns)
  if (!orientByCode && !expectedCode) return visible

  // Some feeders bake the wrong orientation into an otherwise valid full-page image.
  // An unreadable/conflicting code keeps the angle the original PDF displays.
  const qr = expectedCode && readExpectedQr
    ? await readExpectedQr(visible, expectedCode)
    : await readCompactPaperQr(visible)
  const linear = readCode128(visible)
  if (qr === 'unresolved' || linear === 'unresolved' ||
      (qr && linear && (qr.barcode !== linear.barcode || (linear.singleOrientation && qr.turns !== linear.turns)))) {
    if (expectedCode) throw new PaperCodeConflict()
    return visible
  }
  const observedCode = qr?.barcode ?? linear?.barcode
  if (expectedCode && observedCode && observedCode !== expectedCode) throw new PaperCodeConflict()
  const oriented = orientPaperScanPixels(visible, qr?.turns ?? (linear?.singleOrientation ? linear.turns : 0))
  if (qr) observeQr?.({ barcode: qr.barcode, corners: qr.corners, pixels: oriented })
  return oriented
}

type NameRun = Pick<ExtractedTextRun, 'text' | 'x' | 'y' | 'fontSize'>
const NAME_FIELD_ORDER = ['first', 'last'] as const
type NameField = typeof NAME_FIELD_ORDER[number]
interface HeaderNameRead { name: string | null; allowDeviceOCR: boolean }
const NAME_FIELDS = { first: { labelMin: 35, labelMax: 80, inkMinX: 93, inkMaxX: 246 }, last: { labelMin: 235, labelMax: 275, inkMinX: 298, inkMaxX: 455 } }
const COMPACT_NAME_FIELDS = {
  first: { labelMin: 86, labelMax: 92, inkMinX: 113, inkMaxX: 193 },
  last: { labelMin: 199, labelMax: 205, inkMinX: 225, inkMaxX: 311 },
}

function nameValue(text: string): string | null {
  const value = text.replace(/_/g, ' ').trim().replace(/\s+/g, ' ')
  return /^[\p{L}\p{M}][\p{L}\p{M}'’ .-]{0,70}$/u.test(value) ? value : null
}

function validNameRun(run: NameRun): boolean {
  return Number.isFinite(run.fontSize) && run.fontSize >= 4 && run.fontSize <= 24 && !/[\r\n\x00-\x1f]/.test(run.text)
}

function combineNamePieces(pieces: NameRun[], labelY: number, inkMaxX: number, allowLegacyOverlap = false): string | null {
  if (!pieces.length || Math.max(...pieces.map(run => run.y)) - Math.min(...pieces.map(run => run.y)) > 6) return null
  const allowedOverlap = allowLegacyOverlap ? 2 : 0
  let previousEnd = -Infinity
  const words: string[] = []
  for (const run of pieces.toSorted((a, b) => a.x - b.x)) {
    const value = nameValue(run.text)
    if (!value || Math.abs(run.y - labelY) > 9 || run.x < previousEnd - allowedOverlap) return null
    previousEnd = run.x + helveticaWidth(allowLegacyOverlap ? value : run.text, run.fontSize)
    if (previousEnd > inkMaxX) return null
    words.push(value)
  }
  return nameValue(words.join(' '))
}

/** Use the printed fields rather than PDF content-stream order. OCR alternatives
 * that overlap, span several baselines or add unsupported header text need review. */
function readHeaderName(allRuns: readonly NameRun[]): HeaderNameRead {
  const runs = allRuns.filter(run => Number.isFinite(run.x) && Number.isFinite(run.y) && run.y >= 705 && run.y <= 724 && run.x >= 35 && run.x <= 570 && run.text.trim())
  const failed = { name: null, allowDeviceOCR: false }
  if (!runs.length) return { name: null, allowDeviceOCR: true }
  const labels: Record<NameField, number[]> = { first: [], last: [] }
  const values: Record<NameField, NameRun[]> = { first: [], last: [] }
  const ink: NameRun[] = []
  const addLabel = (field: NameField, run: NameRun, text: string) => {
    labels[field].push(run.y)
    if (text.replace(/_/g, '').trim()) values[field].push({ ...run, x: NAME_FIELDS[field].inkMinX + 4, text })
  }
  for (const run of runs) {
    if (!validNameRun(run)) return failed
    const text = run.text.trim()
    const combined = /^First\s+name\s*:\s*(.*?)\s+Last\s+name\s*:\s*(.*?)$/iu.exec(text)
    if (combined) {
      if (run.x < NAME_FIELDS.first.labelMin || run.x > NAME_FIELDS.first.labelMax) return failed
      addLabel('first', run, combined[1]); addLabel('last', run, combined[2])
      continue
    }
    const single = /^(First|Last)\s+name\s*:\s*(.*?)$/iu.exec(text)
    if (single) {
      const field = single[1].toLowerCase() as NameField, box = NAME_FIELDS[field]
      if (run.x < box.labelMin || run.x > box.labelMax) return failed
      addLabel(field, run, single[2])
      continue
    }
    if (text.replace(/_/g, '').trim()) ink.push(run)
  }
  if (labels.first.length !== 1 || labels.last.length !== 1) return failed
  for (const run of ink) {
    const field = NAME_FIELD_ORDER.find(key => run.x >= NAME_FIELDS[key].inkMinX && run.x <= NAME_FIELDS[key].inkMaxX)
    if (!field) return failed
    values[field].push(run)
  }
  const parts: string[] = []
  for (const field of NAME_FIELD_ORDER) {
    if (!values[field].length) continue
    const value = combineNamePieces(values[field], labels[field][0], NAME_FIELDS[field].inkMaxX + 4, true)
    if (!value) return failed
    parts.push(value)
  }
  if (parts.length === 2) return { name: parts.join(' '), allowDeviceOCR: false }
  // A genuinely blank printed field can use local device OCR, if available.
  return { name: null, allowDeviceOCR: true }
}

function readCompactHeaderName(allRuns: readonly NameRun[]): string | null {
  const labels: Partial<Record<NameField, number>> = {}
  const values: Record<NameField, NameRun[]> = { first: [], last: [] }
  for (const run of allRuns) {
    if (!Number.isFinite(run.x) || !Number.isFinite(run.y) || run.y < 731 || run.y > 754 || run.x >= 318 || !run.text.trim()) continue
    const endX = run.x + helveticaWidth(run.text, run.fontSize)
    if (endX <= 84) continue // The test title ends before the first label.
    if (!validNameRun(run)) return null
    const label = NAME_FIELD_ORDER.find(key => {
      const field = COMPACT_NAME_FIELDS[key]
      return run.text.trim().toLowerCase() === key && run.x >= field.labelMin && run.x <= field.labelMax
        && Math.abs(run.y - 741.5) <= 4 && run.fontSize <= 12
    })
    if (label) {
      if (labels[label] !== undefined) return null
      labels[label] = run.y
      continue
    }
    const field = NAME_FIELD_ORDER.find(key => run.x >= COMPACT_NAME_FIELDS[key].inkMinX && endX <= COMPACT_NAME_FIELDS[key].inkMaxX)
    if (!field) return null
    if (!run.text.replace(/_/g, '').trim()) continue
    if (run.text.includes('_')) return null
    values[field].push(run)
  }
  if (labels.first === undefined || labels.last === undefined) return null
  const first = combineNamePieces(values.first, labels.first, COMPACT_NAME_FIELDS.first.inkMaxX)
  const last = combineNamePieces(values.last, labels.last, COMPACT_NAME_FIELDS.last.inkMaxX)
  return first && last ? `${first} ${last}` : null
}

function hasUprightCompactHeader(reader: PdfReader, page: PdfDict): boolean {
  const format = [0, 0, 612, 792]
  const bounds = inherited(reader, page, 'CropBox') ?? inherited(reader, page, 'MediaBox')
  const rotation = inherited(reader, page, 'Rotate') ?? 0
  if (!Array.isArray(bounds) || bounds.length !== 4 || bounds.some((value, index) => value !== format[index])
    || typeof rotation !== 'number' || rotation % 360 !== 0) return false
  const placement = { turns: 0, requireUprightText: true }
  return scanImage(reader, page, placement) !== null && placement.turns === 0
}

async function localName(image: GrayPixels, turns: number): Promise<string | null> {
  const Detector = (globalThis as unknown as { TextDetector?: new () => { detect(source: HTMLCanvasElement): Promise<Array<{ rawValue: string; boundingBox?: { x: number; y: number; width: number; height: number } }>> } }).TextDetector
  if (!Detector || typeof document === 'undefined') return null
  const canvas = document.createElement('canvas'), crop = document.createElement('canvas')
  try {
    canvas.width = turns % 2 ? image.height : image.width; canvas.height = turns % 2 ? image.width : image.height
    const context = canvas.getContext('2d'), target = crop.getContext('2d')
    if (!context || !target) return null
    const pixels = context.createImageData(canvas.width, canvas.height)
    for (let y = 0; y < image.height; y++) for (let x = 0; x < image.width; x++) {
      const [rx, ry] = turns === 1 ? [image.height - 1 - y, x] : turns === 2 ? [image.width - 1 - x, image.height - 1 - y] : turns === 3 ? [y, image.width - 1 - x] : [x, y]
      const at = (ry * canvas.width + rx) * 4, value = image.data[y * image.width + x]
      pixels.data[at] = value; pixels.data[at + 1] = value; pixels.data[at + 2] = value; pixels.data[at + 3] = 255
    }
    context.putImageData(pixels, 0, 0)
    crop.width = Math.ceil(canvas.width * .9); crop.height = Math.ceil(canvas.height * .065)
    target.drawImage(canvas, canvas.width * .055, canvas.height * .065, crop.width, crop.height, 0, 0, crop.width, crop.height)
    const readings = await new Detector().detect(crop)
    // Device OCR is optional. Without positioned readings it cannot safely
    // distinguish the two fields, so leave the teacher to match the page.
    if (readings.some(reading => !reading.boundingBox)) return null
    return readHeaderName(readings.map(reading => {
      const box = reading.boundingBox!
      return { text: reading.rawValue, x: 612 * (.055 + box.x / canvas.width), y: 792 * (1 - .065 - (box.y + box.height * .8) / canvas.height), fontSize: 792 * box.height / canvas.height }
    })).name
  } catch { return null } finally { canvas.width = 0; canvas.height = 0; crop.width = 0; crop.height = 0 }
}

/** Local sequential scan inspection. Unsupported pages remain unresolved for teacher review.
 * The optional evaluation observer receives verified, upright raster evidence in memory.
 */
export async function readPaperScan(
  file: File,
  onProgress?: (done: number, total: number) => void,
  observeImage?: (image: PaperScanImageObservation) => void | Promise<void>,
  decodeJpeg?: PaperScanJpegDecoder,
): Promise<PaperScanPageRead[]> {
  if (!file || !Number.isFinite(file.size) || file.size < 5 || file.size > PAPER_SCAN_MAX_BYTES) throw new Error('Choose a PDF up to 50 MiB.')
  const bytes = new Uint8Array(await file.arrayBuffer())
  if (bytes.length > PAPER_SCAN_MAX_BYTES || new TextDecoder('ascii').decode(bytes.subarray(0, 5)) !== '%PDF-') throw new Error('Choose a valid PDF scan.')
  const { reader, pageCount } = openPaperScanPdf(bytes)
  const results: PaperScanPageRead[] = []
  onProgress?.(0, pageCount)
  for (let index = 0; index < pageCount; index++) {
    let barcode: string | null = null, name: string | null = null
    let observation: PaperScanImageObservation | undefined
    try {
      const page = reader.getPage(index)
      const annotations = resolve(reader, page.get('Annots'))
      if (annotations !== undefined && (!Array.isArray(annotations) || annotations.length)) {
        throw new Error('Annotated scan page requires review.')
      }
      const image = scanImage(reader, page)
      let text: ReturnType<typeof extractText>[number] | undefined
      try {
        text = boundedDecode(() => extractText(bytes, {
          pages: [index], includeRuns: true, maxTextLength: 8000, onStreamError: 'throw',
        }))[0]
      } catch { /* A failed text layer does not invalidate a visible barcode. */ }
      const runs = text?.runs ?? []
      if (image) {
        const pixels = await imagePixels(reader, image, index + 1, decodeJpeg)
        if (pixels) {
          const linear = readCode128(pixels), qr = await readCompactPaperQr(pixels)
          if (linear !== 'unresolved' && qr !== 'unresolved' && (!linear || !qr || linear.barcode === qr.barcode)) {
            const code = qr ?? linear
            barcode = code?.barcode ?? null
            if (qr && qr.turns === 0) {
              // OCR uses the original page coordinates. The QR can identify a
              // turned page, but it cannot establish the OCR layer's alignment.
              const compactName = readCompactHeaderName(runs)
              if (compactName && hasUprightCompactHeader(reader, page)) name = compactName
            } else if (!qr && (!linear || linear.singleOrientation)) {
              // Preserve a validated legacy name when a teacher must locate an unreadable barcode.
              const header = readHeaderName(runs)
              name = header.name
              if (linear && !name && header.allowDeviceOCR) name = await localName(pixels, linear.turns)
            }
            if (observeImage && code && (qr || linear?.singleOrientation)) {
              observation = {
                ordinal: index + 1, barcode: code.barcode, format: qr ? 'compact-qr' : 'code128',
                pixels: orientPaperScanPixels(pixels, code.turns), qrCorners: qr?.corners ?? null,
              }
            }
          }
        }
      } else if (!pageXObjects(reader, page)?.size) {
        name = readHeaderName(runs).name
        const codes = new Set(runs.filter(run => run.x >= 100 && run.x <= 110 && run.y >= 648 && run.y <= 652).map(run => run.text.trim()).filter(isPhase1Code))
        if (codes.size === 1) barcode = [...codes][0]
      }
    } catch { /* A failed/unsupported page is retained in the scan review queue. */ }
    results.push({ ordinal: index + 1, barcode, name })
    if (observation) await observeImage?.(observation)
    onProgress?.(index + 1, pageCount)
    // Yield between pages rather than retaining image buffers for the whole batch.
    await new Promise<void>(resolve => setTimeout(resolve, 0))
  }
  return results
}
