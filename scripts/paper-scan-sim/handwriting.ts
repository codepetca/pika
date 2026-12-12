import { spawnSync } from 'node:child_process'
import { join } from 'node:path'

interface Raster { width: number; height: number; data: Uint8Array }
export const WRITING_CASES = ['original', 'light-pencil', 'crossed-line', 'blank', 'ruled-blank'] as const
export type WritingCase = (typeof WRITING_CASES)[number]
export type HandwritingCrop = { id: string; width: number; height: number; pixels: Buffer; widthInPoints: number }
export interface VisionLine { text: string; x: number; top: number; confidence: number }

// Coordinates on the issued ICS3C Letter form, in upright points. Exclude headings and identity fields.
const regions: Record<number, [number, number, number, number]> = {
  46: [43, 96, 566, 407], 47: [43, 439, 566, 750], 48: [43, 96, 566, 750],
}

export function writingCrop(pixels: Raster, booklet: number, question: number, style: WritingCase): HandwritingCrop {
  const [left, top, right, bottom] = regions[question]
  const sx = pixels.width / 612, sy = pixels.height / 792
  const x0 = Math.round(left * sx), y0 = Math.round(top * sy)
  const width = Math.round(right * sx) - x0, height = Math.round(bottom * sy) - y0
  const data = Buffer.alloc(width * height, 255)
  if (style === 'ruled-blank') {
    // This fixed synthetic fixture has no writing in the right-hand strip
    // x=490..550 points of each response region. Reflect it across each row
    // to preserve printed rules and scanner texture without copying responses.
    const stripStart = Math.round(490 * sx), stripEnd = Math.round(550 * sx)
    const stripWidth = stripEnd - stripStart
    if (stripWidth < 2 || stripEnd > pixels.width) throw new Error('Unsupported ruled-blank raster')
    for (let row = 0; row < height; row++) for (let x = 0; x < width; x++) {
      const phase = x % (2 * stripWidth)
      const offset = phase < stripWidth ? phase : 2 * stripWidth - phase - 1
      data[row * width + x] = pixels.data[(y0 + row) * pixels.width + stripStart + offset]
    }
  } else if (style !== 'blank') {
    for (let row = 0; row < height; row++) {
      const start = (y0 + row) * pixels.width + x0
      data.set(pixels.data.subarray(start, start + width), row * width)
    }
    if (style === 'light-pencil') {
      for (let i = 0; i < data.length; i++) data[i] = 255 - Math.round((255 - data[i]) * 0.42)
    }
    if (style === 'crossed-line') {
      // Strike through the first answer line. The source pixels, including its original writing, remain underneath.
      for (let x = Math.round(5 * sx); x < Math.min(width, 152 * sx); x++) {
        const y = Math.round((11 + 0.5 * Math.sin(x / (10 * sx))) * sy)
        for (let dy = 0; dy < Math.ceil(sy); dy++) data[(y + dy) * width + x] = 55
      }
    }
  }
  return { id: [booklet, question, style].join('/'), width, height, pixels: data, widthInPoints: right - left }
}

export function runLocalVision(crops: HandwritingCrop[], scriptDirectory: string) {
  if (process.platform !== 'darwin') throw new Error('Vision requires macOS. Run the base simulation without --vision on this host.')
  const input = crops.map(({ id, width, height, pixels }) => ({ id, width, height, pixels: pixels.toString('base64') }))
  const proc = spawnSync('swift', [join(scriptDirectory, 'recognize.swift')], {
    input: JSON.stringify(input), encoding: 'utf8', timeout: 180_000, maxBuffer: 4_000_000,
  })
  if (proc.error || proc.status !== 0) throw new Error(`Local Vision failed: ${proc.error?.message ?? proc.stderr.slice(-1200)}`)
  const results: Array<{ id: string; lines: VisionLine[] }> = JSON.parse(proc.stdout)
  const byId = new Map(results.map(result => [result.id, result.lines]))
  if (byId.size !== crops.length || crops.some(crop => !byId.has(crop.id))) throw new Error('Incomplete local Vision result set.')
  return byId
}

/** Preserve OCR punctuation. Inferred indentation is a candidate for review, never a grading decision. */
export function transcribeLines(lines: VisionLine[], cropWidthInPoints: number): string {
  if (!lines.length) return ''
  const left = Math.min(...lines.map(line => line.x))
  return lines.map(line => {
    const indentation = Math.min(12, Math.max(0, Math.round((line.x - left) * cropWidthInPoints / 21)))
    return '    '.repeat(indentation) + line.text.trim()
  }).join('\n')
}

// A second local pass removes long, pale printed rules before increasing pencil contrast.
// A glyph alone is too short to trigger the full-width ruling test.
export function preparePencilCrop(crop: HandwritingCrop): HandwritingCrop {
  const { width, height, pixels } = crop
  const cleaned = Buffer.alloc(pixels.length)
  for (let y = 0; y < height; y++) {
    const start = width * y
    let ruleSamples = 0
    let total = 0
    for (let x = 0; x < width; x += 4) {
      const shade = pixels[start + x]
      if (shade >= 125 && shade <= 241) ruleSamples++
      total++
    }
    const isRule = ruleSamples / total > 0.36
    for (let x = 0; x < width; x++) {
      const value = pixels[start + x]
      cleaned[start + x] = isRule && value >= 125 ? 255 : Math.min(255, Math.max(0, 255 - (248 - value) * 1.6))
    }
  }
  return { ...crop, id: crop.id + '/contrast', pixels: cleaned }
}
