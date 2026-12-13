import { readFileSync } from 'node:fs'
import { inflateSync, deflateSync } from 'node:zlib'
import { PDFDict, PDFDocument, PDFName, PDFNumber, PDFRawStream, PDFRef } from 'pdf-lib'
import { describe, expect, it, vi } from 'vitest'
import { readPaperScan } from '@/lib/paper-scan-read'
import { measurePilot, type PilotLabels } from '../../scripts/paper-scan-sim/copier/measure'
import { readPilotScan } from '../../scripts/paper-scan-sim/copier/read'
import { registerPilotWriting } from '../../scripts/paper-scan-sim/copier/writing-registration'

const scan = () => readFileSync(new URL('../../scripts/paper-scan-sim/copier/fixture/simulated.pdf', import.meta.url))
const pdfFile = (data: Uint8Array) => new File([Uint8Array.from(data)], 'scan.pdf', { type: 'application/pdf' })

async function selectPages(indices: number[]) {
  const source = await PDFDocument.load(scan())
  const pdf = await PDFDocument.create()
  const pages = await pdf.copyPages(source, indices)
  for (const page of pages) pdf.addPage(page)
  return pdfFile(await pdf.save())
}

// One 12 × 16 grayscale JPEG is enough to exercise routing without an encoder.
const grayJpeg = Buffer.from('/9j/4AAQSkZJRgABAQAAAQABAAD/2wBDAAgGBgcGBQgHBwcJCQgKDBQNDAsLDBkSEw8UHRofHh0aHBwgJC4nICIsIxwcKDcpLDAxNDQ0Hyc5PTgyPC4zNDL/wAALCAAQAAwBAREA/8QAFQABAQAAAAAAAAAAAAAAAAAAAAf/xAAUEAEAAAAAAAAAAAAAAAAAAAAA/9oACAEBAAA/AL+A/9k=', 'base64')

async function jpegScan(issue?: 'color-transform' | 'annotation') {
  const pdf = await PDFDocument.create()
  // pdf-lib reads from the start of the ArrayBuffer. Node Buffers can share a larger slab.
  const image = await pdf.embedJpg(Uint8Array.from(grayJpeg))
  const page = pdf.addPage([612, 792])
  page.drawImage(image, { x: 0, y: 0, width: 612, height: 792 })
  if (issue === 'color-transform') {
    await pdf.flush()
    const stream = pdf.context.lookup(image.ref)
    if (!(stream instanceof PDFRawStream)) throw new Error('Missing JPEG stream')
    stream.dict.set(PDFName.of('DecodeParms'), pdf.context.obj({ ColorTransform: 0 }))
  }
  if (issue === 'annotation') {
    page.node.set(PDFName.of('Annots'), pdf.context.obj([{ Type: 'Annot', Subtype: 'Text', Rect: [0, 0, 12, 16] }]))
  }
  return pdfFile(await pdf.save())
}

describe('offline copier pilot reader', () => {
  it('reads the selected synthetic booklet and records the other issued pages as unselected', async () => {
    const result = await readPilotScan(pdfFile(scan()), { vision: false, booklets: [1] })
    expect(result.pages.map(p => p.barcode?.split('|').slice(2, 4).join('/')))
      .toEqual(['002/3', '001/1', '002/2', '001/3', '002/1', '001/2'])
    expect(result.pages.every(p => p.name === null)).toBe(true)
    expect(result.diagnostics.pages.filter(p => p.issue === 'unselected').map(p => p.ordinal)).toEqual([1, 3, 5])
    expect(result.diagnostics.pages.every(p => p.source === 'intake-raster')).toBe(true)
    expect(result.bubbles).toHaveLength(45)
    expect(result.bubbles.every(b => b.booklet === 1)).toBe(true)
    expect(result.writing).toEqual([])
  }, 30_000)

  it('withholds a very faint mark and counts an erasure misread as a single', async () => {
    // Use a separate in-memory variation. Never modify the frozen PDF or the reader thresholds.
    const doc = await PDFDocument.load(scan())
    const resources = doc.getPage(1).node.Resources()!
    const images = resources.lookup(PDFName.of('XObject'), PDFDict)
    const ref = images.get(PDFName.of('Im0'))
    if (!(ref instanceof PDFRef)) throw new Error('Expected the frozen grayscale scan stream.')
    const image = doc.context.lookup(ref)
    if (!(image instanceof PDFRawStream)) throw new Error('Expected a raw image stream.')
    const width = image.dict.lookup(PDFName.of('Width'), PDFNumber).asNumber()
    const height = image.dict.lookup(PDFName.of('Height'), PDFNumber).asNumber()
    const pixels = inflateSync(image.contents)
    function shade(xPt: number, yPt: number, gray: number) {
      const x = Math.round(xPt * width / 612), y = Math.round(yPt * height / 792)
      const radius = Math.round(4.5 * width / 612)
      for (let dy = -radius; dy <= radius; dy++) for (let dx = -radius; dx <= radius; dx++) {
        if (dx * dx + dy * dy <= radius * radius) pixels[(y + dy) * width + x + dx] = gray
      }
    }
    shade(266, 222, 235) // Q17 B is faint enough to need review.
    shade(245, 414, 251) // Q23 A is almost fully erased. The C mark remains.
    doc.context.assign(ref, PDFRawStream.of(image.dict.clone(), deflateSync(pixels)))
    const read = await readPilotScan(pdfFile(await doc.save()), { vision: false, booklets: [1] })
    const labels: PilotLabels = JSON.parse(readFileSync(new URL('../../scripts/paper-scan-sim/copier/fixture/labels.json', import.meta.url), 'utf8'))
    const actual = { ...labels, bubbles: labels.bubbles.map(row =>
      row.booklet === 1 && row.question === 17 ? { ...row, mark: 'B' as const } : row) }
    const { bubbles, workload } = measurePilot(actual, read, [1], false).booklets[0]
    expect(bubbles[16]).toMatchObject({ state: 'uncertain', disposition: 'review' })
    expect(bubbles[22]).toMatchObject({ shadowChoice: 'C', shadowEvaluation: 'unsafe-erasure' })
    expect(workload.unsafeErasureShadowSingles).toBe(1)
  }, 30_000)

  it('does not expose readings for an incomplete or duplicated booklet', async () => {
    const result = await readPilotScan(await selectPages([3, 1, 1, 5, 0, 4]), { vision: true, booklets: [1, 2] })
    expect(result.diagnostics.booklets).toEqual([
      { booklet: 1, missingPages: [], duplicatePages: [1] },
      { booklet: 2, missingPages: [2], duplicatePages: [] },
    ])
    expect(result.diagnostics.pages.filter(p => p.issue === 'duplicate').map(p => p.ordinal)).toEqual([2, 3])
    expect(result.pages[1].barcode).toBe(result.pages[2].barcode)
    expect(result.bubbles).toEqual([])
    expect(result.writing).toEqual([])
  }, 30_000)

  it('uses supporting ruled lines to distinguish the two writing pages independently of their QR', { timeout: 10_000 }, async () => {
    const file = await selectPages([5, 3])
    const alignments: boolean[][] = []
    await readPaperScan(file, undefined, observation => {
      const qr = observation.qrCorners!
      alignments.push([!!registerPilotWriting(observation.pixels, qr, 2), !!registerPilotWriting(observation.pixels, qr, 3)])
    })
    expect(alignments).toEqual([[true, false], [false, true]])
  }, 30_000)

  it('passes exact visible JPEG bytes to an opt-in decoder and declines changed color semantics or annotations', async () => {
    const decode = vi.fn(async () => new Uint8Array(12 * 16).fill(255))
    await readPaperScan(await jpegScan(), undefined, undefined, decode)
    expect(decode).toHaveBeenCalledExactlyOnceWith({
      ordinal: 1, jpeg: Uint8Array.from(grayJpeg), width: 12, height: 16,
    })
    decode.mockClear()
    await readPaperScan(await jpegScan('color-transform'), undefined, undefined, decode)
    await readPaperScan(await jpegScan('annotation'), undefined, undefined, decode)
    expect(decode).not.toHaveBeenCalled()
    const result = await readPilotScan(await jpegScan('color-transform'), { vision: false, booklets: [1] })
    expect(result.diagnostics.pages).toEqual([{ ordinal: 1, source: null, issue: 'unresolved-or-unsupported' }])
  })

  it.skipIf(process.platform !== 'darwin')('reports that local ImageIO decoded a JPEG without guessing its booklet', async () => {
    const result = await readPilotScan(await jpegScan(), { vision: false, booklets: [1] })
    expect(result.diagnostics.pages).toEqual([{ ordinal: 1, source: 'local-imageio-jpeg', issue: 'unresolved-or-unsupported' }])
    expect(result.pages).toEqual([{ ordinal: 1, barcode: null, name: null }])
  })
})
