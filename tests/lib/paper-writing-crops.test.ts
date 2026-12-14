import { describe, expect, it } from 'vitest'
import { PAPER_GRID_QR } from '@/lib/paper-grid'
import { cropPaperWriting, writingRegions } from '@/lib/server/paper-writing-crops'
import { scanImageProcessor } from '@/lib/server/paper-submission-pdf'

const topLeft = { x: PAPER_GRID_QR.x, y: PAPER_GRID_QR.y }
const { size } = PAPER_GRID_QR
const corners = { topLeft, topRight: { ...topLeft, x: topLeft.x + size }, bottomLeft: { ...topLeft, y: topLeft.y + size }, bottomRight: { x: topLeft.x + size, y: topLeft.y + size } }
const region = { page: 2, x: 45, y: 388, width: 522, height: 234, firstLine: 1, lineCount: 9 }
const data = new Uint8Array(612 * 792)
const observation = { barcode: 'verified', pixels: { width: 612, height: 792, data }, corners }

describe('handwriting crop boundary', () => {
  it('cuts only the requested ruled space from an oriented raster, with no PDF layer, header or next answer', async () => {
    data.fill(77, 170 * 612, 404 * 612)
    const png = await cropPaperWriting(observation, region)
    const { data: crop, info } = await scanImageProcessor()(png).greyscale().raw().toBuffer({resolveWithObject:true})
    expect([info.width, info.height]).toEqual([522, 234])
    expect(crop.every(value => value === 77)).toBe(true)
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
