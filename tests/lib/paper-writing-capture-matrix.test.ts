import { describe, expect, it } from 'vitest'
import { PAPER_GRID_QR } from '@/lib/paper-grid'
import { cropPaperWriting } from '@/lib/server/paper-writing-crops'
import { scanImageProcessor } from '@/lib/server/paper-submission-pdf'

// Synthetic scan pixels only: no handwriting or identities from real students.
type Case = { count: number; y: number; scale: number; dense?: boolean; shift?: number; skew?: number; ink: number }
const cases: Case[] = [
  { count: 9, y: 388, scale: 1, ink: 45 },
  { count: 9, y: 388, scale: 2, dense: true, ink: 150 },
  { count: 9, y: 388, scale: 1275 / 612, dense: true, shift: 1, ink: 70 },
  { count: 6, y: 440, scale: 2, shift: -1, ink: 145 },
  { count: 4, y: 492, scale: 1, ink: 35 },
  { count: 12, y: 310, scale: 2, ink: 110 },
  { count: 9, y: 388, scale: 2, skew: 0.001, ink: 55 },
]
const qr = PAPER_GRID_QR
function fixture(c: Case) {
  const width = Math.round(612 * c.scale), height = Math.round(792 * c.scale)
  const sx = width / 612, sy = height / 792
  const data = new Uint8Array(width * height).fill(255)
  const region = { page: 1, x: 45, y: c.y, width: 522, height: 26 * c.count, firstLine: 1, lineCount: c.count }
  const top = 792 - region.y - region.height
  const left = Math.round(45 * sx), right = Math.round(567 * sx)
  const first = Math.round(top * sy), end = Math.round((792 - c.y) * sy)
  const corners = {
    topLeft: { x: qr.x * sx, y: qr.y * sy }, topRight: { x: (qr.x + qr.size) * sx, y: qr.y * sy },
    bottomLeft: { x: qr.x * sx, y: (qr.y + qr.size) * sy }, bottomRight: { x: (qr.x + qr.size) * sx, y: (qr.y + qr.size) * sy },
  }
  // Nominal anchors remain 26 points apart; the dense packet adds guides.
  const lines = c.dense ? [26, 45.5, 65, 84.5, 104, 124.8, 145.6, 166.4, 187.2, 208, 227]
    : Array.from({ length: c.count - 1 }, (_, i) => (i + 1) * 26)
  for (const offset of lines) for (let x = left; x < right; x++) {
    const row = Math.round((top + offset + (c.shift ?? 0) + (x / sx - 306) * (c.skew ?? 0)) * sy)
    data[row * width + x] = 166
  }
  // Distinct outside patterns exercise header, footer and neighbouring answers.
  data.fill(19, 10 * width, 11 * width)
  data.fill(21, (height - 11) * width, (height - 10) * width)
  for (let row = first + 8; row < Math.min(first + 20, end - 3); row++) {
    data[row * width + left - 8] = 23
    data[row * width + right + 8] = 24
  }
  // English-like loops, indented code-like strokes and a math-like diagonal.
  const mark = (x: number, y: number) => { data[(first + Math.round(y * sy)) * width + left + Math.round(x * sx)] = c.ink }
  for (let i = 0; i < 9; i++) { mark(35 + i, 8); mark(35 + i, 15); mark(35, 8 + i) }
  for (let i = 0; i < 12; i++) { mark(105 + i, 35); mark(115, 35 + i) }
  for (let i = 0; i < 10; i++) mark(200 + i, 60 + i)
  return { region, data, width, height, left, right, first, end, corners,
    observation: { barcode: 'synthetic', corners, pixels: { width, height, data } } }
}

async function rawCrop(page: ReturnType<typeof fixture>) {
  const png = await cropPaperWriting(page.observation, page.region)
  return scanImageProcessor()(png).greyscale().raw().toBuffer({ resolveWithObject: true })
}

describe('synthetic paper writing capture matrix', () => {
  it.each(cases)('preserves exactly the issued answer pixels: %j', async c => {
    const page = fixture(c)
    const { data, info } = await rawCrop(page)
    const expected = Buffer.alloc((page.right - page.left) * (page.end - page.first))
    for (let y = page.first; y < page.end; y++) {
      expected.set(page.data.subarray(y * page.width + page.left, y * page.width + page.right),
        (y - page.first) * (page.right - page.left))
    }
    expect([info.width, info.height]).toEqual([page.right - page.left, page.end - page.first])
    expect(data.equals(expected)).toBe(true)
    expect(data.includes(c.ink)).toBe(true)
    for (const privateTone of [19, 21, 23, 24]) expect(data.includes(privateTone)).toBe(false)
  })

  it('holds a page with missing guide anchors', async () => {
    const page = fixture(cases[0])
    page.data.fill(255, (page.first + 25) * page.width, (page.first + 28) * page.width)
    await expect(rawCrop(page)).rejects.toMatchObject({ statusCode: 422 })
  })
  it.each(['displaced', 'tilted', 'wrong QR location'] as const)('holds %s registration', async kind => {
    const page = fixture(cases[0])
    if (kind === 'displaced') for (const point of Object.values(page.corners)) point.x += 8
    if (kind === 'tilted') page.corners.bottomRight.y += 8
    if (kind === 'wrong QR location') for (const point of Object.values(page.corners)) point.y += 30
    await expect(rawCrop(page)).rejects.toMatchObject({ statusCode: 422 })
  })
})

// Strokes can continue into the gutter only on an independently registered
// page with a raised last rule. Everything else in that gutter stays white.
describe('connected handwriting at the cut', () => {
  function crossing(y = 388, scale = 2) {
    const page = fixture({ count: 9, y, scale, dense: true, ink: 48 })
    const { width, end, left, right, first, data } = page
    const row = first + Math.round(36 * scale)
    // A pair of horizontal strokes and a diagonal tail crossing the bottom.
    data.fill(51, row * width + left - 7, row * width + left + 10)
    data.fill(52, row * width + right - 10, row * width + right + 7)
    for (let i = -9; i <= 5; i++) data[(end + i) * width + left + 200 + i] = 53
    // Unrelated ink inside the search band, near but detached from the strokes.
    data[(row + 4) * width + left - 6] = 11
    data[(row + 4) * width + right + 6] = 12
    data[(end + Math.ceil(4 * scale) + 1) * width + left + 216] = 13
    return { ...page, row }
  }

  it.each([2, 1275 / 612, 2.25, 3])('keeps exactly connected pixels at scale %s', async scale => {
    const page = crossing(388, scale)
    const { left, right, first, end, row, width } = page
    const { data, info } = await rawCrop(page)
    const side = Math.floor(8 * scale)
    const expected = Buffer.alloc(info.width * info.height, 255)
    expect(info.width).toBe(right - left + 2 * side)
    for (let y = first; y < end; y++) {
      expected.set(page.data.subarray(y * width + left, y * width + right), (y - first) * info.width + side)
    }
    const edge = (row - first) * info.width + side
    expected.fill(51, edge - 7, edge)
    expected.fill(52, edge + right - left, edge + right - left + 7)
    for (let i = 0; i <= 5; i++) expected[(end - first + i) * info.width + side + 200 + i] = 53
    expect(data.equals(expected)).toBe(true)
  })

  it.each([166, 85])('never exports margin writing attached to a guide of tone %i', async tone => {
    for (const side of ['left', 'right']) {
      const page = crossing()
      const { first, left, right, width, data } = page
      const line = first + 52
      data.fill(tone, line * width + left, line * width + right)
      const x = side === 'left' ? left - 4 : right
      for (let i = -7; i <= 7; i++) data.fill(23, (line + i) * width + x, (line + i) * width + x + 4)
      await expect(rawCrop(page)).rejects.toMatchObject({ statusCode: 422 })
    }
  })

  it.each([-0.006, 0.006])('rejects an outside stroke carried by a sloping rule at skew %s', async skew => {
    for (const side of ['left', 'right']) {
      const page = fixture({ ...cases[1], skew })
      const { first, left, right, width, data } = page
      const x = side === 'left' ? left - 4 : right
      for (let i = -7; i <= 7; i++) {
        const start = (first + 52 + i) * width + x
        data.fill(23, start, start + 4)
      }
      await expect(rawCrop(page)).rejects.toMatchObject({ statusCode: 422 })
    }
  })

  it('keeps a copied rule inside the cut without exporting its light tip', async () => {
    const page = fixture(cases[1])
    const { first, left, right, width, data } = page
    const line = first + 52
    data.fill(92, line * width + left, line * width + right)
    data[line * width + right] = 155
    const image = await rawCrop(page)
    expect(image.info.width).toBe(right - left)
    expect(image.data.includes(155)).toBe(false)
    expect(image.data.includes(92)).toBe(true)
  })

  it.each([false, true])('holds a split equals sign even with another crossing: %s', async other => {
    const page = other ? crossing() : fixture(cases[1])
    for (const y of [-5, -4, 3, 4]) {
      const start = (page.end + y) * page.width + 220
      page.data.fill(45, start, start + 30)
    }
    await expect(rawCrop(page)).rejects.toMatchObject({ statusCode: 422 })
  })

  it('holds writing ending on the cut without a crossing or a printed rule', async () => {
    const page = fixture(cases[1])
    const finish = (page.first + 33) * page.width + page.right
    page.data.fill(51, finish - 10, finish)
    await expect(rawCrop(page)).rejects.toMatchObject({ statusCode: 422 })
  })

  it('uses the deeper gutter only when no next question fits', async () => {
    for (const y of [388, 154, 128, 102]) {
      const page = crossing(y)
      for (let i = 5; i < 24; i++) page.data[(page.end + i) * page.width + page.left + 205] = 54
      if (y > 128) await expect(rawCrop(page)).rejects.toMatchObject({ statusCode: 422 })
      else expect((await rawCrop(page)).data.includes(54)).toBe(true)
    }
  })

  it.each(['corner', 'top', 'side limit', 'bottom limit', 'orphan', 'no raised rule', 'no first guide', 'low dpi'])(
    'holds an unsafe overflow at %s', async kind => {
      const page = crossing(388, kind === 'low dpi' ? 1 : 2)
      const { data, left, right, first, end, width, row } = page
      if (kind === 'top') for (let i = -4; i <= 9; i++) data[(first + i) * width + left + 90] = 47
      if (kind === 'corner') data.fill(44, (end - 1) * width + right - 10, (end - 1) * width + right + 4)
      if (kind === 'side limit') data.fill(33, row * width + left - 15, row * width + left)
      if (kind === 'bottom limit') for (let i = 5; i < 10; i++) data[(end + i) * width + left + 205] = 22
      if (kind === 'orphan') data[(row + 8) * width + right] = 47
      if (kind === 'no raised rule') data.fill(255, (end - 17) * width, (end - 11) * width)
      if (kind === 'no first guide') data.fill(255, (first + 47) * width, (first + 57) * width)
      await expect(rawCrop(page)).rejects.toMatchObject({ statusCode: 422 })
    })
})
