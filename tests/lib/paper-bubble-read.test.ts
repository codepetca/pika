import { createRequire } from 'node:module'
import { describe, expect, it } from 'vitest'
import { readPaperBubbles } from '@/lib/paper-bubble-read'
import { layoutPaperBubblePages, type PaperGrid } from '@/lib/paper-grid'

type Ink = { row: number; option: number; gray: number; shape?: 'dot' | 'check' | 'slash'; offset?: number; radius?: number }

function form(rows: string[]): PaperGrid {
  return {
    version: 2,
    rows: rows.map((labels, index) => ({
      questionId: `question-${index + 1}`, labels,
      x: 75 + 137 * Math.floor(index / 25), y: 122 + 25.6 * (index % 25), step: 18,
    })),
  }
}

function scan(
  grid: PaperGrid, marks: Ink[] = [],
  { angle = 0, shear = 0, qrNoise = 0, gray = 255, omit, cut = 0 }: {
    angle?: number; shear?: number; qrNoise?: number; gray?: number; omit?: { row: number; option?: number }; cut?: number
  } = {},
) {
  const scale = 2.2, width = 1346, height = 1742 - cut
  const a = Math.cos(angle) * scale, b = Math.sin(angle) * scale, c = -b + shear * scale, d = a
  const point = (x: number, y: number) => ({ x: a * (x - 306) + c * (y - 396) + width / 2, y: b * (x - 306) + d * (y - 396) + (height + cut) / 2 })
  const qrOrigin = point(530.98, 31.73)
  const corners = {
    topLeft: qrOrigin, topRight: point(561.31, 31.73),
    bottomLeft: point(530.98, 62.06), bottomRight: point(561.31, 62.06),
  }
  corners.topRight.y += qrNoise
  const data = new Uint8Array(width * height).fill(gray)
  function paint(x: number, y: number, sample: (x: number, y: number) => number) {
    const center = point(x, y), det = a * d - b * c
    const reach = Math.ceil(8 * scale)
    for (let row = Math.max(0, Math.floor(center.y) - reach); row < Math.min(height, center.y + reach); row++) {
      for (let col = Math.max(0, Math.floor(center.x) - reach); col < Math.min(width, center.x + reach); col++) {
        const px = col - center.x, py = row - center.y
        const tone = sample((d * px - c * py) / det, (-b * px + a * py) / det)
        const index = row * width + col
        data[index] = Math.min(data[index], tone)
      }
    }
  }
  for (const [i, row] of grid.rows.entries()) {
    for (let option = 0; option < row.labels.length; option++) {
      if (omit?.row === i && (omit.option === undefined || omit.option === option)) continue
      paint(row.x + row.step * option, row.y, (x, y) => {
        const edge = Math.abs(Math.hypot(x, y) - 4.375)
        return Math.round(Math.min(gray, Math.max(0, edge - 0.2) * 730))
      })
    }
  }
  for (const mark of marks) {
    const row = grid.rows[mark.row]
    paint(row.x + row.step * mark.option + (mark.offset ?? 0), row.y, (x, y) => {
      if (mark.shape === 'dot') return Math.hypot(x, y) <= 1.1 ? mark.gray : 255
      if (mark.shape === 'slash') return Math.abs(x) <= 0.6 && Math.abs(y) <= 2.45 ? mark.gray : 255
      if (mark.shape === 'check') return (x >= -3 && x <= 5 && Math.abs(y - (x < -1 ? x + 3 : 1 - x)) < 0.5) ? mark.gray : 255
      return Math.hypot(x, y) <= (mark.radius ?? 3.5) ? mark.gray : 255
    })
  }
  return { image: { width, height, data }, corners, point }
}

describe('readPaperBubbles', () => {
  it('reads the issued option order across 100 rotated, slightly skewed rows', () => {
    const grid = form(Array.from({ length: 100 }, (_, i) => ['FT', 'ABC', 'ABCD', 'ABCDE', 'ABCDEF'][i % 5]))
    const marks = grid.rows.map((row, index) => ({ row: index, option: index % row.labels.length, gray: index % 2 ? 155 : 47 }))
    const { image, corners, point } = scan(grid, marks, { angle: 0.014, shear: 0.005, qrNoise: 0.55, gray: 250 })
    const readings = readPaperBubbles(image, grid, corners)
    expect(readings?.map(({ questionId, state, selectedOption }) => [questionId, state, selectedOption])).toEqual(
      marks.map((mark, index) => [grid.rows[index].questionId, 'single', mark.option]),
    )
    const row = grid.rows[74], result = readings![74]
    const start = point(row.x, row.y), next = point(row.x + row.step, row.y)
    expect(Math.abs(result.x * image.width - start.x)).toBeLessThan(2)
    expect(Math.abs(result.y * image.height - start.y)).toBeLessThan(2)
    expect(Math.abs(result.dx * image.width - (next.x - start.x))).toBeLessThan(0.4)
    expect(Math.abs(result.dy * image.height - (next.y - start.y))).toBeLessThan(0.4)
    expect(result.r * image.width).toBeCloseTo(9.625, 0)
  })

  it('distinguishes a blank, a light fill, two fills, erasure, faint ink, dots, and checks', () => {
    const grid = form(['FT', 'ABC', 'ABCDE', 'ABCD', 'ABCDE', 'ABCDEF', 'FT'])
    const { image, corners } = scan(grid, [
      { row: 1, option: 2, gray: 166 },
      { row: 2, option: 1, gray: 29 }, { row: 2, option: 3, gray: 96 },
      { row: 3, option: 0, gray: 43 }, { row: 3, option: 3, gray: 249, radius: 2.6, offset: 0.6 },
      { row: 4, option: 0, gray: 194 },
      { row: 5, option: 2, gray: 8, shape: 'dot' },
      { row: 6, option: 1, gray: 56, shape: 'check' },
    ], { angle: -0.011, qrNoise: 0.9 })
    expect(readPaperBubbles(image, grid, corners)?.map(({ state, selectedOption }) => [state, selectedOption])).toEqual([
      ['blank', null], ['single', 2], ['multiple', null], ['uncertain', null], ['uncertain', null],
      ['uncertain', null], ['uncertain', null],
    ])
  })

  it.each([[0, 255], [37, 237]])('keeps two-tone scans (%i/%i) in review, even with a clear dark fill', (ink, paper) => {
    const grid = form(['FT', 'ABCDE'])
    const { image, corners } = scan(grid, [{ row: 1, option: 3, gray: 23 }])
    for (let i = 0; i < image.data.length; i++) image.data[i] = image.data[i] < 160 ? ink : paper
    expect(readPaperBubbles(image, grid, corners)?.map(({ state, selectedOption }) => [state, selectedOption])).toEqual([
      ['uncertain', null], ['uncertain', null],
    ])
  })

  it('keeps off-centre competing dots and slashes in review', () => {
    const grid = form(['ABCDE', 'ABCDE', 'ABCDE'])
    const { image, corners } = scan(grid, [
      { row: 0, option: 0, gray: 25 }, { row: 0, option: 1, gray: 28, shape: 'dot', offset: 2.8 },
      { row: 1, option: 0, gray: 25 }, { row: 1, option: 3, gray: 24, shape: 'slash', offset: 3 },
      { row: 2, option: 0, gray: 25 },
    ])
    expect(readPaperBubbles(image, grid, corners)?.map(({ state, selectedOption }) => [state, selectedOption])).toEqual([
      ['uncertain', null], ['uncertain', null], ['single', 0],
    ])
  })

  it.each([-0.013, 0, 0.013])('detects competing marks with registration noise at angle %f', angle => {
    const grid = layoutPaperBubblePages(Array.from({ length: 45 }, (_, index) => ({
      questionId: String(index), labels: 'ABCDE',
    })))[0].grid
    const marks: Ink[] = grid.rows.map((_, row) => ({ row, option: 0, gray: 25 }))
    for (const offset of [-3, -2.8, 2.8, 3]) {
      const shape = Math.abs(offset) === 3 ? 'slash' : 'dot'
      const competing: Ink[] = grid.rows.map((_, row) => ({
        row, option: 1, shape, offset, gray: shape === 'dot' ? 165 : 24,
      }))
      for (const qty of [1, competing.length]) {
        const { image, corners } = scan(grid, [...marks, ...competing.slice(0, qty)], { angle, qrNoise: -0.5 })
        const rows = readPaperBubbles(image, grid, corners)
        expect(rows?.slice(0, qty).filter(read => read.selectedOption !== null), shape).toEqual([])
        expect(rows?.slice(qty).filter(read => read.selectedOption === 0)).toHaveLength(45 - qty)
      }
    }
  })

  it.each([60, 75, 86, 95])('keeps thresholded scans re-encoded as quality %i JPEG in review', async (quality) => {
    const sharp = createRequire(require.resolve('next/package.json'))('sharp')
    const grid = form(Array.from({ length: 25 }, () => 'ABCDE'))
    const { image, corners } = scan(grid, [
      { row: 0, option: 0, gray: 32 }, { row: 0, option: 3, gray: 195 }, { row: 1, option: 1, gray: 32 },
    ])
    const raw = { width: image.width, height: image.height, channels: 1 } as const
    async function roundTrip(data: Uint8Array) {
      const jpeg = await sharp(data, { raw }).greyscale().jpeg({ quality }).toBuffer()
      return sharp(jpeg).greyscale().raw().toBuffer()
    }
    const gray = await roundTrip(image.data)
    expect(readPaperBubbles({ ...image, data: gray }, grid, corners)?.slice(0, 2)).toMatchObject([
      { state: 'uncertain', selectedOption: null },
      { state: 'single', selectedOption: 1 },
    ])
    const dense = scan(grid, grid.rows.map((_, row) => ({ row, option: 0, gray: 32 })))
    for (const source of [image, dense.image]) {
      for (const [ink, paper] of [[0, 255], [37, 237], [58, 222]]) {
        const binary = await roundTrip(source.data.map(pixel => pixel < 160 ? ink : paper))
        expect(readPaperBubbles({ ...source, data: binary }, grid, corners)?.map(row => [row.state, row.selectedOption])).toEqual(
          Array.from({ length: 25 }, () => ['uncertain', null]),
        )
      }
    }
  })

  it('supports one row and scales its search using page coordinates', () => {
    const grid = form(['TF'])
    const { image, corners } = scan(grid, [{ row: 0, option: 1, gray: 135 }], { angle: 0.013, qrNoise: -0.5 })
    expect(readPaperBubbles(image, grid, corners)?.[0]).toMatchObject({ state: 'single', selectedOption: 1 })
  })

  it('rejects a missing middle row, a clipped sheet, or an incompatible grid', () => {
    const grid = form(Array.from({ length: 75 }, () => 'ABCDE'))
    const missing = scan(grid, [], { omit: { row: 42 } })
    expect(readPaperBubbles(missing.image, grid, missing.corners)).toBeNull()
    const clipped = scan(grid, [], { cut: 122 })
    expect(readPaperBubbles(clipped.image, grid, clipped.corners)).toBeNull()
    const ordinary = scan(grid)
    const wrong = { ...grid, rows: grid.rows.map(row => ({ ...row, x: row.x + row.step })) }
    expect(readPaperBubbles(ordinary.image, wrong, ordinary.corners)).toBeNull()
  })

  it('sends a damaged option to review while retaining independent neighboring rows', () => {
    const grid = form(Array.from({ length: 20 }, () => 'ABCDE'))
    const mark = { option: 1, gray: 46 }
    const { image, corners } = scan(grid, [{ ...mark, row: 7 }, { ...mark, row: 8 }], { omit: { row: 7, option: 2 } })
    expect(readPaperBubbles(image, grid, corners)?.slice(7, 9)).toMatchObject([
      { state: 'uncertain', selectedOption: null },
      { state: 'single', selectedOption: 1 },
    ])
  })

  it('rejects invalid geometry and oversized work without sampling', () => {
    const grid = form(['FT'])
    const { image, corners } = scan(grid)
    expect(readPaperBubbles({ ...image, data: new Uint8Array(1) }, grid, corners)).toBeNull()
    expect(readPaperBubbles(image, grid, { ...corners, bottomLeft: corners.topRight })).toBeNull()
    expect(readPaperBubbles(image, { ...grid, rows: Array(101).fill(grid.rows[0]) }, corners)).toBeNull()
    expect(readPaperBubbles(image, { ...grid, rows: [{ ...grid.rows[0], x: NaN }] }, corners)).toBeNull()
  })
})
