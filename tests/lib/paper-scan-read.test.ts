import { describe, expect, it } from 'vitest'
import { PDFDocument, PDFName, PDFRawStream, degrees } from 'pdf-lib'
import { deflateSync } from 'node:zlib'
import { encodeCode128, renderCode128 } from 'pdfnative'
import { readPaperScan, readPaperBarcodePixels } from '@/lib/paper-scan-read'

function raster(code: string, turns = 0) {
  const width = 1224, height = 1584
  const pixels = new Uint8Array(width * height).fill(255)
  for (const match of renderCode128(code, 212, 190, 800, 56).matchAll(/([\d.]+) ([\d.]+) ([\d.]+) ([\d.]+) re f/g)) {
    const [x, y, w, h] = match.slice(1).map(Number)
    for (let row = Math.ceil(y); row < y + h; row++) for (let col = Math.ceil(x); col < x + w; col++) pixels[row * width + col] = 0
  }
  if (!turns) return { width, height, data: pixels }
  const rotatedWidth = turns % 2 ? height : width, rotatedHeight = turns % 2 ? width : height
  const rotated = new Uint8Array(pixels.length)
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
    const [rx, ry] = turns === 1 ? [height - 1 - y, x] : turns === 2 ? [width - 1 - x, height - 1 - y] : [y, width - 1 - x]
    rotated[ry * rotatedWidth + rx] = pixels[y * width + x]
  }
  return { width: rotatedWidth, height: rotatedHeight, data: rotated }
}
type HeaderRun = { text: string; x: number; y?: number }
async function scanPdf(pages: Array<{ code: string; turns?: number; rotation?: number; content?: string; name?: string; opacity?: number; bits?: number; invert?: boolean; header?: HeaderRun[] }>) {
  const doc = await PDFDocument.create()
  for (const entry of pages) {
    const image = raster(entry.code, entry.turns)
    let data = image.data
    if (entry.bits === 1) {
      const stride = Math.ceil(image.width / 8)
      data = new Uint8Array(stride * image.height)
      for (let y = 0; y < image.height; y++) for (let x = 0; x < image.width; x++) {
        const white = image.data[y * image.width + x] > 127
        if (entry.invert ? !white : white) data[y * stride + (x >> 3)] |= 1 << (7 - (x & 7))
      }
    }
    const ref = doc.context.register(PDFRawStream.of(doc.context.obj({ Type: 'XObject', Subtype: 'Image', Width: image.width, Height: image.height, ColorSpace: 'DeviceGray', BitsPerComponent: entry.bits ?? 8, Filter: 'FlateDecode', ...(entry.invert ? { Decode: [1, 0] } : {}) }), deflateSync(data)))
    const page = doc.addPage([612, 792])
    page.node.set(PDFName.of('Resources'), doc.context.obj({ XObject: { Scan: ref } }))
    let source = entry.content ?? 'q 612 0 0 792 0 0 cm /Scan Do Q'
    if (entry.name || entry.header) {
      const fonts = doc.context.obj({ F1: doc.context.register(doc.context.obj({ Type: 'Font', Subtype: 'Type1', BaseFont: 'Helvetica' })) })
      page.node.Resources()!.set(PDFName.of('Font'), fonts)
      if (entry.opacity !== undefined) page.node.Resources()!.set(PDFName.of('ExtGState'), doc.context.obj({ OCR: doc.context.register(doc.context.obj({ Type: 'ExtGState', ca: entry.opacity })) }))
      if (entry.header) source += entry.header.map(run => ` BT /F1 10 Tf 3 Tr 1 0 0 1 ${run.x} ${run.y ?? 714} Tm (${run.text}) Tj ET`).join(' ')
      if (entry.name) source += entry.opacity === undefined ? ` BT /F1 10 Tf 3 Tr 1 0 0 1 45 714 Tm (${entry.name}) Tj ET` : ` q /OCR gs BT 0 0 0 rg /F1 10 Tf 1 0 0 1 45 714 Tm (${entry.name}) Tj ET Q`
    }
    page.node.set(PDFName.of('Contents'), doc.context.register(PDFRawStream.of(doc.context.obj({}), new TextEncoder().encode(source))))
    if (entry.rotation) page.setRotation(degrees(entry.rotation))
  }
  return new File([Uint8Array.from(await doc.save())], 'synthetic-scan.pdf', { type: 'application/pdf' })
}

describe('paper scan pixel reader', () => {
  it('reads shuffled image-only PDF pages at all quarter turns and preserves 1-based scan order', async () => {
    const pages = [3, 1, 2, 1].map((page, turns) => ({ code: `P1|form_123|b${turns}|${page}|3`, turns, rotation: turns * 90 }))
    const progress: number[] = []
    const result = await readPaperScan(await scanPdf(pages), done => progress.push(done))
    expect(result).toEqual(pages.map((page, index) => ({ ordinal: index + 1, barcode: page.code, name: null })))
    expect(progress).toEqual([0, 1, 2, 3, 4])
  })

  it('reads a synthetic raster rotated by 1.5 degrees without claiming a physical scanner check', () => {
    const source = raster('P1|skew|synthetic|1|1')
    const data = new Uint8Array(source.data.length).fill(255)
    const angle = 1.5 * Math.PI / 180, cos = Math.cos(angle), sin = Math.sin(angle)
    const centerX = source.width / 2, centerY = source.height / 2
    for (let y = 0; y < source.height; y++) for (let x = 0; x < source.width; x++) {
      const originalX = Math.round((x - centerX) * cos + (y - centerY) * sin + centerX)
      const originalY = Math.round(-(x - centerX) * sin + (y - centerY) * cos + centerY)
      if (originalX >= 0 && originalX < source.width && originalY >= 0 && originalY < source.height) data[y * source.width + x] = source.data[originalY * source.width + originalX]
    }
    expect(readPaperBarcodePixels({ ...source, data }).barcode).toBe('P1|skew|synthetic|1|1')
  })

  it('decodes monochrome Flate scanner pages with normal and inverted bit polarity', async () => {
    const pages = [false, true].map((invert, index) => ({ code: `P1|mono|b${index}|1|1`, bits: 1, invert }))
    expect((await readPaperScan(await scanPdf(pages))).map(page => page.barcode)).toEqual(pages.map(page => page.code))
  })

  it('does not trust a barcode with a corrupted checksum or non-Pika content', () => {
    const image = raster('P1|form|book|1|2')
    // Splice a different valid symbol into only the checksum position.
    const other = raster('P1|form|boox|1|2')
    const count = encodeCode128('P1|form|book|1|2').length
    const moduleWidth = 800 / ((count - 1) * 11 + 15)
    const start = 212 + moduleWidth * (1 + (count - 2) * 11), end = start + moduleWidth * 11
    for (let y = 190; y < 246; y++) for (let x = Math.ceil(start); x < end; x++) image.data[y * image.width + x] = other.data[y * image.width + x]
    expect(readPaperBarcodePixels(image).barcode).toBeNull()
    expect(readPaperBarcodePixels(raster('a different barcode')).barcode).toBeNull()
  })

  it('leaves conflicting valid barcodes on one raster unresolved', () => {
    const first = raster('P1|form|student1|1|1'), second = raster('P1|form|student2|1|1')
    for (let y = 190; y < 246; y++) first.data.set(second.data.subarray(y * second.width, (y + 1) * second.width), (y + 400) * first.width)
    expect(readPaperBarcodePixels(first).barcode).toBeNull()
  })

  it('leaves blank and unsupported vector pages reviewable', async () => {
    const doc = await PDFDocument.create()
    doc.addPage([612, 792]).drawText('P1|fake|text|1|1', { x: 50, y: 300 })
    const file = new File([Uint8Array.from(await doc.save())], 'blank.pdf')
    expect(await readPaperScan(file)).toEqual([{ ordinal: 1, barcode: null, name: null }])
  })

  it('ignores unused, hidden, clipped, thumbnail and covered image resources', async () => {
    const file = await scanPdf([
      { code: 'P1|form|b1|1|1', content: '' },
      { code: 'P1|form|b2|1|1', content: 'q 100 0 0 100 0 0 cm /Scan Do Q' },
      { code: 'P1|form|b3|1|1', content: 'q 0 0 10 10 re W n 612 0 0 792 0 0 cm /Scan Do Q' },
      { code: 'P1|form|b4|1|1', content: 'q /Hidden gs 612 0 0 792 0 0 cm /Scan Do Q' },
      { code: 'P1|form|b5|1|1', content: 'q 612 0 0 792 0 0 cm /Scan Do Q 1 g 0 0 612 792 re f' },
    ])
    expect((await readPaperScan(file)).every(page => page.barcode === null && page.name === null)).toBe(true)
  })

  it('reads a full name only from actual header OCR text, without inventing absent fields', async () => {
    const result = await readPaperScan(await scanPdf([
      { code: 'P1|form|b1|1|1', name: 'First name: Ada Last name: Lovelace' },
      { code: 'P1|form|b2|1|1', name: 'First name: _____ Last name: _____' },
      { code: 'P1|form|b3|1|1', name: 'First name: Ada Last name: _____' },
      { code: 'P1|form|b4|1|1', name: 'First name: Alex Last name: Ng', opacity: 0 },
      { code: 'P1|form|b5|1|1', name: 'First name: Fake Last name: Overlay', opacity: 1 },
    ]))
    expect(result.map(page => page.name)).toEqual(['Ada Lovelace', null, null, 'Alex Ng', null])
  })

  it('reads positioned field ink independently of PDF stream order and small baseline offsets', async () => {
    const labels = [{ text: 'First name: __________________________   Last name: __________________________', x: 45 }]
    const ink = [{ text: 'Alex', x: 101, y: 718 }, { text: 'Page', x: 305, y: 711 }]
    const pages = [
      { code: 'P1|form|b1|1|1', header: [...ink, ...labels] },
      { code: 'P1|form|b2|1|1', header: [...labels, ...ink.toReversed()] },
    ]
    expect((await readPaperScan(await scanPdf(pages))).map(page => page.name)).toEqual(['Alex Page', 'Alex Page'])
  })

  it('orders compound names within each printed field and accepts separate combined label-value runs', async () => {
    const result = await readPaperScan(await scanPdf([
      { code: 'P1|form|b1|1|1', header: [
        { text: 'Cruz', x: 334, y: 716 }, { text: 'Jane', x: 130, y: 715 },
        { text: 'Last name:', x: 250 }, { text: 'First name:', x: 45 },
        { text: 'Mary', x: 100, y: 716 }, { text: 'de la', x: 303, y: 714 },
      ] },
      { code: 'P1|form|b2|1|1', header: [{ text: 'Last name: Page', x: 250 }, { text: 'First name: Alex', x: 45 }] },
    ]))
    expect(result.map(page => page.name)).toEqual(['Mary Jane de la Cruz', 'Alex Page'])
  })

  it('leaves conflicting, duplicated, unsupported or incomplete header readings unresolved', async () => {
    const labels = [{ text: 'First name:', x: 45 }, { text: 'Last name:', x: 250 }]
    const good = [{ text: 'Alex', x: 100 }, { text: 'Page', x: 305 }]
    const headers = [
      [...labels, ...good, { text: 'Alec', x: 100, y: 718 }],
      [...labels, ...good, { text: 'Page', x: 305 }],
      [...labels, ...good, { text: 'other header', x: 490 }],
      [...labels, { text: 'Alex', x: 100 }],
      [{ text: 'Full name: Alex Page', x: 45 }],
      [...labels, { text: 'Alex / Alec', x: 100 }, { text: 'Page', x: 305 }],
      [...labels, { text: 'Alex', x: 100, y: 707 }, { text: 'Alec', x: 130, y: 721 }, { text: 'Page', x: 305 }],
    ]
    expect((await readPaperScan(await scanPdf(headers.map((header, index) => ({ code: `P1|form|b${index}|1|1`, header }))))).map(page => page.name)).toEqual(headers.map(() => null))
  })

  it('accepts the exact Phase 1 printed barcode line only in its header region', async () => {
    const doc = await PDFDocument.create()
    doc.addPage([612, 792]).drawText('P1|printform|b1|1|1', { x: 106, y: 650, size: 8 })
    const result = await readPaperScan(new File([Uint8Array.from(await doc.save())], 'digital-print.pdf'))
    expect(result[0].barcode).toBe('P1|printform|b1|1|1')
  })

  it('rejects oversized and non-PDF input before decoding', async () => {
    await expect(readPaperScan({ size: 51 * 1024 * 1024 } as File)).rejects.toThrow(/50/)
    await expect(readPaperScan(new File(['not a PDF'], 'bad.pdf'))).rejects.toThrow(/PDF/)
  })

  it('does not allocate declared enormous scan images', async () => {
    const doc = await PDFDocument.create()
    const page = doc.addPage([612, 792])
    const ref = doc.context.register(PDFRawStream.of(doc.context.obj({ Type: 'XObject', Subtype: 'Image', Width: 900000, Height: 900000, ColorSpace: 'DeviceGray', BitsPerComponent: 8 }), new Uint8Array([0])))
    page.node.set(PDFName.of('Resources'), doc.context.obj({ XObject: { Scan: ref } }))
    expect(await readPaperScan(new File([Uint8Array.from(await doc.save())], 'huge.pdf'))).toEqual([{ ordinal: 1, barcode: null, name: null }])
  })
})
