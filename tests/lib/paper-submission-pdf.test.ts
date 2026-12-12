// @vitest-environment node
import { describe, expect, it } from 'vitest'
import { readFileSync } from 'node:fs'
import { readCompactPaperQr } from '@/lib/paper-scan-qr'
import { readVisiblePaperPage } from '@/lib/paper-scan-read'
import { PDFDocument, PDFName, PDFRawStream } from 'pdf-lib'
import { getSharp } from 'next/dist/server/image-optimizer'
import { openPdf, isStream, isDict } from 'pdfnative'
import { buildPaperSubmissionPdf, validatePaperSubmissionPages } from '@/lib/server/paper-submission-pdf'

const sharp = getSharp(undefined)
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
  it('returns exactly the selected visible pixels in booklet order and drops entire-file metadata', async () => {
    const input = await (await batch()).save()
    const bytes = await buildPaperSubmissionPdf(input, [3, 1])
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
  it('returns an upright writing page when the feeder rotated its pixels', async () => {
    // Shuffled source side 3 is booklet 2's second page, scanned upside-down.
    const bytes = readFileSync('scripts/paper-scan-sim/copier/fixture/simulated.pdf')
    const input = await readVisiblePaperPage(openPdf(bytes), 3, async () => null)
    expect(input).not.toBeNull()
    const original = await readCompactPaperQr(input!)
    expect(original).toMatchObject({ turns: 2 })
    const isolated = await buildPaperSubmissionPdf(bytes, [3])
    const output = await readVisiblePaperPage(openPdf(isolated), 1, async ({jpeg}) =>
      sharp(jpeg).greyscale().raw().toBuffer())
    const returned = await readCompactPaperQr(output!)
    expect(returned).toMatchObject({ barcode: (original as {barcode:string}).barcode, turns: 0 })
  })

  it('refuses a clipped or visually annotated page and invalid selections', async () => {
    const pdf = await batch()
    pdf.getPage(0).setCropBox(0, 0, 20, 20)
    pdf.getPage(1).node.set(PDFName.of('Annots'), pdf.context.obj([{ Type: 'Annot', Subtype: 'Square' }]))
    const source = await pdf.save()
    for (const ordinal of [1, 2]) {
      await expect(validatePaperSubmissionPages(source, [ordinal])).rejects.toMatchObject({statusCode:422})
    }
    for (const selection of [[], [3, 3], [0], [4]]) {
      await expect(buildPaperSubmissionPdf(source, selection)).rejects.toMatchObject({statusCode:409})
    }
  })
  it('accepts a plain Flate grayscale scanner page', async () => {
    const pdf = await PDFDocument.create()
    const page = pdf.addPage([100, 100])
    const image = pdf.context.register(pdf.context.flateStream(new Uint8Array(10000).fill(110), {
      Type:'XObject', Subtype:'Image', Width:100, Height:100, ColorSpace:'DeviceGray', BitsPerComponent:8
    }))
    page.node.set(PDFName.of('Resources'), pdf.context.obj({XObject:{Scan:image}}))
    page.node.set(PDFName.of('Contents'), pdf.context.register(PDFRawStream.of(pdf.context.obj({}),
      new TextEncoder().encode('q 100 0 0 100 0 0 cm /Scan Do Q'))))
    await expect(validatePaperSubmissionPages(await pdf.save(), [1])).resolves.toBeUndefined()
  })
})
