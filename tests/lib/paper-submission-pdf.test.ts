// @vitest-environment node
import { describe, expect, it, vi } from 'vitest'
import { readFileSync } from 'node:fs'
import { readCompactPaperQr } from '@/lib/paper-scan-qr'
import { readVisiblePaperPage } from '@/lib/paper-scan-read'
import { PDFDocument, PDFName, PDFRawStream } from 'pdf-lib'
import { getSharp } from 'next/dist/server/image-optimizer'
import { openPdf, isStream, isDict } from 'pdfnative'
import { buildIndexedPaperSubmissionPdf, buildPaperPageIndex, buildPaperSubmissionPdf, buildStudentScanImage, validateIndexedPaperPages, validatePaperSubmissionPages } from '@/lib/server/paper-submission-pdf'

import type { PaperPageRange } from '@/lib/validations/paper-page-index'

const sharp = getSharp(undefined)
function fetchRange(source: Uint8Array) {
  return vi.fn(async (page: PaperPageRange) => source.subarray(page.offset, page.offset + page.length))
}
async function batch() {
  const pdf = await PDFDocument.create()
  for (const shade of [30, 185, 75]) {
    const page = pdf.addPage([48, 64])
    const jpeg = await sharp(Buffer.alloc(48 * 64, shade), { raw: { width: 48, height: 64, channels: 1 } })
      .jpeg().toBuffer()
    // Production copier PDFs commonly contain hidden text and classification metadata.
    const image = await pdf.embedJpg(new Uint8Array(jpeg))
    page.drawImage(image, { x: 0, y: 0, width: 48, height: 64 })
  }
  pdf.setSubject('private metadata from the whole class')
  await pdf.attach(new TextEncoder().encode('synthetic unrelated student answers'), 'mixed-class.txt')
  return pdf
}

describe('private answer PDF reconstruction', () => {
  it.each(['full PDF', 'indexed ranges'])('returns selected visible pixels in booklet order and strips metadata from %s', async mode => {
    const input = await (await batch()).save()
    const index = buildPaperPageIndex(input)
    expect(index.pages.every(Boolean)).toBe(true)
    const selection = [index.pages[2], index.pages[0]]
    const fetch = fetchRange(input)
    const bytes = mode === 'indexed ranges'
      ? await buildIndexedPaperSubmissionPdf(selection, fetch)
      : await buildPaperSubmissionPdf(input, [3, 1])
    if (mode === 'indexed ranges') {
      expect(fetch.mock.calls.map(([page]) => page.offset)).toEqual(selection.map(page => page!.offset))
      expect(selection[0]!.length + selection[1]!.length).toBeLessThan(input.length)
    }
    const output = await PDFDocument.load(bytes)
    expect(output.getPageCount()).toBe(2)
    expect(output.catalog.get(PDFName.of('Names'))).toBeUndefined()
    expect(output.getSubject()).toBeUndefined()
    const reader = openPdf(bytes)
    // Decode the returned images independently, including actual JPEG bytes.
    for (const [index, expectedShade] of [75, 30].entries()) {
      const resource = reader.resolveValue(reader.getPage(index).get('Resources')!)
      if (!isDict(resource)) throw new Error('Missing page resources')
      const images = reader.resolveValue(resource.get('XObject')!)
      if (!isDict(images)) throw new Error('Missing images')
      expect(images.size).toBe(1)
      const stream = reader.resolveValue([...images.values()][0])
      if (!isStream(stream)) throw new Error('Missing JPEG')
      const { data } = await sharp(stream.data).greyscale().raw().toBuffer({ resolveWithObject: true })
      expect(Math.abs(data[0] - expectedShade)).toBeLessThan(3)
    }
  })
  it('returns an upright writing page when the feeder rotated its pixels', { timeout: 10_000 }, async () => {
    // Shuffled source side 3 is booklet 2's second page, scanned upside-down.
    const bytes = readFileSync('scripts/paper-scan-sim/copier/fixture/simulated.pdf')
    const input = await readVisiblePaperPage(openPdf(bytes), 3, async () => null)
    expect(input).not.toBeNull()
    const original = await readCompactPaperQr(input!)
    expect(original).toMatchObject({ turns: 2 })
    const index = buildPaperPageIndex(bytes)
    expect(index.pages[2]).not.toBeNull()
    const isolated = await buildIndexedPaperSubmissionPdf([index.pages[2]], fetchRange(bytes))
    const output = await readVisiblePaperPage(openPdf(isolated), 1, async ({jpeg}) =>
      sharp(jpeg).greyscale().raw().toBuffer())
    const returned = await readCompactPaperQr(output!)
    expect(returned).toMatchObject({ barcode: (original as {barcode:string}).barcode, turns: 0 })
  })

  it('rejects an otherwise shareable page with a contrary visible booklet code', { timeout: 10_000 }, async () => {
    const bytes = readFileSync('scripts/paper-scan-sim/copier/fixture/simulated.pdf')
    const page = buildPaperPageIndex(bytes).pages[2]
    const pixels = await readVisiblePaperPage(openPdf(bytes), 3, async () => null)
    const qr = await readCompactPaperQr(pixels!)
    if (!qr || qr === 'unresolved') throw new Error('Expected a readable compact page')
    const wrong = qr.barcode.replace('|002|', '|001|')
    expect(wrong).not.toBe(qr.barcode)
    await expect(validateIndexedPaperPages([page], fetchRange(bytes), [wrong])).rejects.toMatchObject({ statusCode: 409 })
    const read = fetchRange(bytes)
    await expect(validateIndexedPaperPages([page], read, [qr.barcode])).resolves.toBeUndefined()
    await expect(validateIndexedPaperPages([page], read, [qr.barcode])).resolves.toBeUndefined()
    await expect(validateIndexedPaperPages([page], read, [wrong])).rejects.toMatchObject({ statusCode: 409 })
    expect(read).toHaveBeenCalledTimes(3)
  })

  it('refuses a clipped or visually annotated page and invalid selections', async () => {
    const pdf = await batch()
    pdf.getPage(0).setCropBox(0, 0, 20, 20)
    pdf.getPage(1).node.set(PDFName.of('Annots'), pdf.context.obj([{ Type: 'Annot', Subtype: 'Square' }]))
    const source = await pdf.save()
    const index = buildPaperPageIndex(source)
    expect(index.pages.slice(0, 2)).toEqual([null, null])
    const fetch = fetchRange(source)
    await expect(buildIndexedPaperSubmissionPdf([index.pages[0]], fetch)).rejects.toMatchObject({statusCode:422})
    expect(fetch).not.toHaveBeenCalled()
    await expect(validateIndexedPaperPages([index.pages[2]], fetch, ['manual'])).resolves.toBeUndefined()
    for (const ordinal of [1, 2]) {
      await expect(validatePaperSubmissionPages(source, [ordinal])).rejects.toMatchObject({statusCode:422})
    }
    for (const selection of [[], [3, 3], [0], [4]]) {
      await expect(buildPaperSubmissionPdf(source, selection)).rejects.toMatchObject({statusCode:409})
    }
  })

  it('strips metadata embedded inside a selected JPEG byte range', async () => {
    const pdf = await PDFDocument.create()
    const original = await sharp(Buffer.alloc(32 * 32, 255), { raw: {width:32,height:32,channels:1} }).jpeg().toBuffer()
    const privateText = Buffer.from('Synthetic unrelated scan note in JPEG COM')
    const segment = Buffer.concat([Buffer.from([0xff, 0xfe, 0, privateText.length + 2]), privateText])
    const jpeg = Buffer.concat([original.subarray(0, 2), segment, original.subarray(2)])
    const img = await pdf.embedJpg(Uint8Array.from(jpeg))
    pdf.addPage([32, 32]).drawImage(img, {width:32,height:32})
    const source = await pdf.save()
    const [selected] = buildPaperPageIndex(source).pages
    expect(selected).toBeTruthy()
    expect(Buffer.from(source.subarray(selected!.offset, selected!.offset + selected!.length)).includes(privateText)).toBe(true)
    const result = await buildIndexedPaperSubmissionPdf([selected], fetchRange(source))
    expect(Buffer.from(result).includes(privateText)).toBe(false)
  })
  it('rejects short or substituted byte ranges before decoding or returning them', async () => {
    const source = await (await batch()).save()
    const [descriptor] = buildPaperPageIndex(source).pages
    expect(descriptor).toBeTruthy()
    const wrong = new Uint8Array(descriptor!.length)
    await expect(validateIndexedPaperPages([descriptor], async () => wrong, ['manual'])).rejects.toMatchObject({statusCode:409})
    await expect(buildIndexedPaperSubmissionPdf([descriptor], async () => wrong.slice(1))).rejects.toMatchObject({statusCode:409})
  })
  it('preserves rotated, inverted one-bit Flate pixels with a PNG row predictor', async () => {
    const pdf = await PDFDocument.create()
    const page = pdf.addPage([8, 4])
    const rows = Uint8Array.of(0, 0xff, 0, 0xf0, 0, 0xf0, 0, 0x00)
    const image = pdf.context.register(pdf.context.flateStream(rows, {
      Type:'XObject', Subtype:'Image', Width:8, Height:4, ColorSpace:'DeviceGray', BitsPerComponent:1,
      Decode:[1, 0], DecodeParms:{ Predictor:15, Columns:8, Colors:1, BitsPerComponent:1 },
    }))
    page.node.set(PDFName.of('Rotate'), pdf.context.obj(90))
    page.node.set(PDFName.of('Resources'), pdf.context.obj({XObject:{Scan:image}}))
    page.node.set(PDFName.of('Contents'), pdf.context.register(pdf.context.stream('q 8 0 0 4 0 0 cm /Scan Do Q')))
    const source = await pdf.save()
    const [descriptor] = buildPaperPageIndex(source).pages
    expect(descriptor).toMatchObject({turns:1,bits:1,inverted:true,predictor:{Predictor:15}})
    const decode = (bytes: Uint8Array) => readVisiblePaperPage(openPdf(bytes), 1, async ({jpeg}) => sharp(jpeg).greyscale().raw().toBuffer())
    const full = await decode(await buildPaperSubmissionPdf(source, [1]))
    expect(full).toMatchObject({width:4,height:8})
    const indexed = await decode(await buildIndexedPaperSubmissionPdf([descriptor], fetchRange(source)))
    expect(indexed).toEqual(full)
  })
  it('rejects ICCBased visible-page color interpretations and drawn overlays', async () => {
    const pdf = await batch()
    pdf.getPage(0).drawRectangle({ x:0, y:0, width:24, height:64 })
    const page = pdf.getPage(1)
    const profile = pdf.context.register(pdf.context.flateStream(new Uint8Array(132), { N:1 }))
    const img = pdf.context.register(pdf.context.flateStream(new Uint8Array(48 * 64), {
      Type:'XObject', Subtype:'Image', Width:48, Height:64, ColorSpace:['ICCBased', profile], BitsPerComponent:8,
    }))
    page.node.set(PDFName.of('Resources'), pdf.context.obj({XObject:{Scan:img}}))
    page.node.set(PDFName.of('Contents'), pdf.context.register(pdf.context.stream('q 48 0 0 64 0 0 cm /Scan Do Q')))
    const source = await pdf.save()
    expect(buildPaperPageIndex(source).pages.slice(0,2)).toEqual([null,null])
    for (const i of [1,2]) await expect(validatePaperSubmissionPages(source, [i])).rejects.toMatchObject({statusCode:422})
  })
  it.each(['scalar', 'array null', 'array identity', 'array indirect identity', 'ASCIIHex then Flate'])('accepts Flate grayscale encoded as %s', async mode => {
    const pdf = await PDFDocument.create()
    const page = pdf.addPage([100, 100])
    let encoded = pdf.context.flateStream(new Uint8Array(10000).fill(110), {
      Type:'XObject', Subtype:'Image', Width:100, Height:100, ColorSpace:'DeviceGray', BitsPerComponent:8
    })
    if (mode !== 'scalar') {
      const identity = pdf.context.obj({ Predictor: 1, Columns: 100, Colors: 1, BitsPerComponent: 8 })
      const parameter = mode === 'array null' ? null : mode === 'array indirect identity' ? pdf.context.register(identity) : identity
      if (mode === 'ASCIIHex then Flate') {
        const ascii = new TextEncoder().encode(Buffer.from(encoded.getContents()).toString('hex') + '>')
        encoded = PDFRawStream.of(encoded.dict, ascii)
        encoded.dict.set(PDFName.of('Filter'), pdf.context.obj(['ASCIIHexDecode', 'FlateDecode']))
        encoded.dict.set(PDFName.of('DecodeParms'), pdf.context.obj([null, parameter]))
      } else {
        encoded.dict.set(PDFName.of('Filter'), pdf.context.obj(['FlateDecode']))
        encoded.dict.set(PDFName.of('DecodeParms'), pdf.context.obj([parameter]))
      }
    }
    const image = pdf.context.register(encoded)
    page.node.set(PDFName.of('Resources'), pdf.context.obj({XObject:{Scan:image}}))
    page.node.set(PDFName.of('Contents'), pdf.context.register(PDFRawStream.of(pdf.context.obj({}),
      new TextEncoder().encode('q 100 0 0 100 0 0 cm /Scan Do Q'))))
    const source = await pdf.save()
    await expect(validatePaperSubmissionPages(source, [1])).resolves.toBeUndefined()
    const [selected] = buildPaperPageIndex(source).pages
    await expect(validateIndexedPaperPages([selected], fetchRange(source), ['manual'])).resolves.toBeUndefined()
    const decode = (bytes: Uint8Array) => readVisiblePaperPage(openPdf(bytes), 1, async ({jpeg}) => sharp(jpeg).greyscale().raw().toBuffer())
    const indexed = await decode(await buildIndexedPaperSubmissionPdf([selected], fetchRange(source)))
    const expected = await decode(await buildPaperSubmissionPdf(source, [1]))
    expect(indexed).toEqual(expected)

    if (mode === 'array identity') {
      encoded.dict.set(PDFName.of('DecodeParms'), pdf.context.obj([{Predictor:2}]))
      expect(buildPaperPageIndex(await pdf.save()).pages).toEqual([null])
    }
  })
})

const studentLabel = 'Zoë D’Arcy · 2026-12-13 · C0A1F13D'

describe('private student scan image', () => {
  it('returns the same newly encoded upright JPEG from an indexed range or a verified legacy page', async () => {
    const bytes = readFileSync('scripts/paper-scan-sim/copier/fixture/simulated.pdf')
    const page = buildPaperPageIndex(bytes).pages[2]!
    const readRange = fetchRange(bytes)
    const indexed = await buildStudentScanImage({ page, readRange }, studentLabel)
    const legacy = await buildStudentScanImage({ bytes, ordinal: 3 }, studentLabel)
    expect(readRange).toHaveBeenCalledExactlyOnceWith(page)
    // Compare the bytes directly without recursively walking every pixel byte under coverage.
    expect(Buffer.from(indexed).equals(legacy)).toBe(true)
    expect(indexed.byteLength).toBeLessThan(4 * 1024 * 1024)
    const { data, info: { width, height } } = await sharp(legacy).greyscale().raw().toBuffer({ resolveWithObject: true })
    const original = await readVisiblePaperPage(openPdf(bytes), 3, async () => null)
    const originalCode = await readCompactPaperQr(original!)
    expect(originalCode).toMatchObject({ turns: 2 })
    expect(await readCompactPaperQr({ data, width, height })).toMatchObject({
      barcode: (originalCode as { barcode: string }).barcode, turns: 0,
    })
  }, 20_000)

  it('bakes in repeated personalized pixels while retaining dark ink and dropping source metadata', async () => {
    const width = 480, height = 640
    const raster = Buffer.alloc(width * height, 255)
    raster.fill(0, 40 * width, 48 * width)
    const image = await sharp(raster, { raw: { width, height, channels: 1 } }).jpeg().toBuffer()
    const privateText = Buffer.from('Synthetic description in the original JPEG')
    const segment = Buffer.concat([Buffer.from([0xff, 0xfe, 0, privateText.length + 2]), privateText])
    const pdf = await PDFDocument.create()
    const jpeg = Uint8Array.from(Buffer.concat([image.subarray(0, 2), segment, image.subarray(2)]))
    const embedded = await pdf.embedJpg(jpeg)
    pdf.addPage([width, height]).drawImage(embedded, { width, height })
    pdf.setSubject('synthetic class batch metadata')
    const bytes = await pdf.save()
    const original = { bytes, ordinal: 1 }
    const stamped = await buildStudentScanImage(original, 'Zoë & <D’Arcy> · 2026-12-13 · C0A1F13D')
    const changedReference = await buildStudentScanImage(original, 'Zoë & <D’Arcy> · 2026-12-13 · FFC7BB00')
    expect(stamped).not.toEqual(changedReference)
    const metadata = await sharp(stamped).metadata()
    expect(metadata).toMatchObject({ format: 'jpeg', width, height })
    expect(metadata.exif).toBeUndefined()
    expect(Buffer.from(stamped).includes(privateText)).toBe(false)
    const data = await sharp(stamped).greyscale().raw().toBuffer()
    expect(data[44 * width + 240]).toBeLessThan(20)
    for (const [left, top] of [[0, 0], [240, 0], [0, 320], [240, 320]]) {
      let stampedPixels = 0
      for (let y = top; y < top + 320; y++) {
        for (let x = left; x < left + 240; x++) {
          const pixel = data[y * width + x]
          if (pixel > 160 && pixel < 237) stampedPixels++
        }
      }
      expect(stampedPixels).toBeGreaterThan(700)
    }
  })

  it('keeps the original parse and range verification boundaries for student images', async () => {
    const pdf = await batch()
    pdf.getPage(0).setCropBox(0, 0, 20, 20)
    const bytes = await pdf.save()
    const page = buildPaperPageIndex(bytes).pages[1]!
    await expect(buildStudentScanImage({ bytes, ordinal: 1 }, studentLabel)).rejects.toMatchObject({ statusCode: 422 })
    await expect(buildStudentScanImage({ bytes, ordinal: 4 }, studentLabel)).rejects.toMatchObject({ statusCode: 409 })
    const readRange = async () => new Uint8Array(page.length)
    await expect(buildStudentScanImage({ page, readRange }, studentLabel)).rejects.toMatchObject({ statusCode: 409 })
  })
})
