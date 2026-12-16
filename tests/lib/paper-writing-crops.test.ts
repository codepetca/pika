import { describe, expect, it } from 'vitest'
import { PAPER_GRID_QR } from '@/lib/paper-grid'
import { cropPaperWriting, writingRegions } from '@/lib/server/paper-writing-crops'
import { scanImageProcessor } from '@/lib/server/paper-submission-pdf'

const topLeft = { x: PAPER_GRID_QR.x, y: PAPER_GRID_QR.y }
const { size } = PAPER_GRID_QR
const corners = { topLeft, topRight: { ...topLeft, x: topLeft.x + size }, bottomLeft: { ...topLeft, y: topLeft.y + size }, bottomRight: { x: topLeft.x + size, y: topLeft.y + size } }
const region = { page: 2, x: 45, y: 388, width: 522, height: 234, firstLine: 1, lineCount: 9 }
function ruled(angle = 0) {
  const data = new Uint8Array(612 * 792).fill(255)
  for (let line = 0; line < 9; line++) {
    for (let x = 45; x < 567; x++) {
      const y = 196 + 26 * line
      const dx = x - 546, dy = y - 47
      const px = Math.round(546 + dx * Math.cos(angle) - dy * Math.sin(angle))
      const py = Math.round(47 + dx * Math.sin(angle) + dy * Math.cos(angle))
      data[py * 612 + px] = 166
    }
  }
  return data
}
const data = ruled()
const observation = { barcode: 'verified', pixels: { width: 612, height: 792, data }, corners }

describe('handwriting crop boundary', () => {
  it('cuts only the requested ruled space from an oriented raster, with no PDF layer, header or next answer', async () => {
    data.fill(77, 0, 150 * 612)
    data.fill(77, 422 * 612)
    data[210 * 612 + 100] = 12
    const png = await cropPaperWriting(observation, region)
    const { data: crop, info } = await scanImageProcessor()(png).greyscale().raw().toBuffer({resolveWithObject:true})
    expect([info.width, info.height]).toEqual([522, 234])
    expect(crop.includes(77)).toBe(false)
    expect(crop.includes(12)).toBe(true)
  })
  it.each([1,5,-1,-5])('rejects a %i degree tilt even when the small QR remains aligned', async degrees => {
    const angle = degrees * Math.PI / 180
    const tilted = { ...observation, pixels: { ...observation.pixels, data: ruled(angle) } }
    await expect(cropPaperWriting(tilted, region)).rejects.toThrow()
  })
  function copied() {
    const data = ruled()
    // A second, denser print layout has additional interior guides.
    for (const y of [196, 215, 253, 378]) data.fill(95, y * 612 + 45, y * 612 + 567)
    return { ...observation, pixels: { ...observation.pixels, data } }
  }
  it('recognizes dark thin guides at the sides without expanding the crop', async () => {
    const png = await cropPaperWriting(copied(), region)
    const { data, info } = await scanImageProcessor()(png).greyscale().raw().toBuffer({ resolveWithObject: true })
    expect([info.width, info.height, data[26 * 522]]).toEqual([522, 234, 95])
  })
  it.each([
    [45, 170], [300, 404], [45, 250], [566, 250], [45, 196], [566, 196], [43, 196], [568, 196],
  ])('holds ink on or beyond a copied guide at %i,%i', async (x, y) => {
    const scan = copied()
    scan.pixels.data[y * 612 + x] = 20
    await expect(cropPaperWriting(scan, region)).rejects.toThrow()
  })
  it.each([
    [1134, 1136, 1132], // dot beyond a gap
    [1131, 1136, 1134], // stroke across the cut
    [1131, 1134, 1134], // darker endpoint on a light rule
    [89, 92, 1134], // overhang on the left
  ])('holds pencil strokes at 144 dpi from x=%i to %i', async (start, end, guideEnd) => {
    const width = 1224, height = 1584
    const data = new Uint8Array(width * height).fill(255)
    for (let y = 392; y <= 808; y += 52) data.fill(166, y * width + 90, y * width + (y === 392 ? guideEnd : 1134))
    for (const y of [391, 392]) data.fill(95, y * width + start, y * width + end)
    const scaled = Object.fromEntries(Object.entries(corners).map(([key, p]) => [key, { x: p.x * 2, y: p.y * 2 }])) as typeof corners
    const scan = { ...observation, corners: scaled, pixels: { width, height, data } }
    await expect(cropPaperWriting(scan, region)).rejects.toThrow()
    data.fill(255, 391 * width, 393 * width)
    data.fill(95, 392 * width + 90, 392 * width + 1134)
    await expect(cropPaperWriting(scan, region)).resolves.toBeInstanceOf(Buffer)
  })
  it('holds an isolated margin mark near a dark guide', async () => {
    const scan = copied()
    scan.pixels.data.fill(255, 196 * 612 + 46, 196 * 612 + 53)
    await expect(cropPaperWriting(scan, region)).rejects.toThrow()
  })
  it('rejects short strokes, thick strokes and marks extending past the margin', async () => {
    for (const [y, from, to] of [[218, 45, 220], [197, 45, 567], [196, 39, 45]]) {
      const scan = copied()
      scan.pixels.data.fill(95, y * 612 + from, y * 612 + to)
      await expect(cropPaperWriting(scan, region)).rejects.toThrow()
    }
  })
  it('holds ink crossing the last baseline instead of grading a clipped character', async () => {
    const data = ruled()
    for (let y = 400; y < 409; y++) data[y * 612 + 80] = 35
    await expect(cropPaperWriting({ ...observation, pixels: { ...observation.pixels, data } }, region)).rejects.toThrow()
  })
  it('does not guess if page scale, alignment, or immutable geometry is inconsistent', async () => {
    await expect(cropPaperWriting({ ...observation, corners: { ...corners, topLeft: { x: 300, y: 20 } } }, region)).rejects.toThrow()
    for (const change of [{ y: 700 }, { height: 300 }, { firstLine: 10 }, { x: 20 }, { width: 500 }]) {
      expect(writingRegions.safeParse([{ ...region, ...change }]).success).toBe(false)
    }
    expect(writingRegions.safeParse([region, { ...region, page: 3, firstLine: 10 }]).success).toBe(true)
    expect(writingRegions.safeParse([region, region]).success).toBe(false)
  })
})

describe('isolated dust at the upper cut', () => {
  const width = 1224, height = 1584
  const scaled = Object.fromEntries(Object.entries(corners).map(([key, p]) =>
    [key, { x: p.x * 2, y: p.y * 2 }])) as typeof corners
  function fixture() {
    const data = new Uint8Array(width * height).fill(255)
    for (let y = 392; y < 808; y += 52) data.fill(166, y * width + 90, y * width + 1134)
    for (let y = 337; y <= 342; y++) data.fill(y < 340 ? 145 : 98, y * width + 160, y * width + 163)
    data[345 * width + 190] = 25
    return { ...observation, pixels: { data, width, height }, corners: scaled }
  }
  it('finds a white gap inside the issued region and preserves the first written stroke', async () => {
    const scan = fixture()
    const png = await cropPaperWriting(scan, region)
    const { data, info } = await scanImageProcessor()(png).greyscale().raw().toBuffer({resolveWithObject:true})
    expect(info.height).toBe(465)
    expect(data[2 * info.width + 100]).toBe(25)
    expect(data.includes(98)).toBe(false)
  })
  it('allows one isolated diagonal fleck at fractional scale but holds a second separate spot', async () => {
    const width = 1275, height = 1650, scale = width / 612
    const data = new Uint8Array(width * height).fill(255)
    const scan = { ...observation, pixels: { data, width, height }, corners: Object.fromEntries(
      Object.entries(corners).map(([key, p]) => [key, { x: p.x * scale, y: p.y * scale }])
    ) as typeof corners }
    for (let y = 196; y < 404; y += 26) {
      const start = Math.round(y * scale) * width
      data.fill(166, start + 94, start + 1181)
    }
    const top = Math.round(170 * scale)
    for (let i = -2; i <= 2; i++) data[(top + i) * width + 200 + i] = 100
    await expect(cropPaperWriting(scan, region)).resolves.toBeDefined()
    data[(top - 2) * width + 198] = 255
    data[(top - 2) * width + 202] = 120
    await expect(cropPaperWriting(scan, region)).rejects.toMatchObject({ statusCode: 422 })
    data[(top - 2) * width + 202] = 255
    data[top * width + 202] = 140
    await expect(cropPaperWriting(scan, region)).rejects.toMatchObject({ statusCode: 422 })
  })
  it.each([[160,343,165], [160,344,165], [160,336,155], [166,340,100], [160,340,25], [89,340,145], [90,480,44], [170,808,25]])(
    'still holds connected, dark, multiple, corner and unrelated edge strokes at %i,%i', async (x,y,tone) => {
      const scan = fixture()
      scan.pixels.data[y * width + x] = tone
      await expect(cropPaperWriting(scan, region)).rejects.toMatchObject({ statusCode: 422 })
    })
})
