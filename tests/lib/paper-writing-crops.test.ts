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
