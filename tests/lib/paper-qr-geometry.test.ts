// @vitest-environment node
import { describe, expect, it, vi } from 'vitest'
import { readCompactPaperQr } from '@/lib/paper-scan-qr'
import { recoverSelectedPageQr } from '@/lib/server/paper-selected-page-qr'
import { readExpectedPaperQr } from '@/lib/server/paper-qr-geometry'

vi.mock('@/lib/paper-scan-qr', () => ({ readCompactPaperQr: vi.fn() }))
const decode = vi.mocked(readCompactPaperQr)
const expected = 'P1|example|001|1|2'
const qr = {
  barcode: expected, turns: 1,
  corners: {
    topLeft: { x: 1, y: 1 }, topRight: { x: 3, y: 1 },
    bottomLeft: { x: 1, y: 3 }, bottomRight: { x: 3, y: 3 },
  },
}

describe('server QR geometry reuse', () => {
  it('reuses only an exact match and isolates the saved corners from callers', async () => {
    const page = { width: 4, height: 6, data: new Uint8Array(24) }
    decode.mockResolvedValue(structuredClone(qr))
    const first = await readExpectedPaperQr(page, expected)
    if (!first || first === 'unresolved') throw new Error('Missing QR')
    first.corners.topLeft.x = -1
    expect(await readExpectedPaperQr(structuredClone(page), expected)).toEqual(qr)
    expect(decode).toHaveBeenCalledTimes(1)
    decode.mockResolvedValue('unresolved')
    expect(await readExpectedPaperQr(page, 'other')).toBe('unresolved')
    expect(await readExpectedPaperQr({ ...page, width: 6, height: 4 }, expected)).toBe('unresolved')
    page.data[23] = 1
    expect(await readExpectedPaperQr(page, expected)).toBe('unresolved')
    expect(decode).toHaveBeenCalledTimes(4)
  })

  it('expires old geometry and caps the number of distinct pages', async () => {
    const page = { width: 2, height: 2, data: new Uint8Array(4) }
    const clock = vi.spyOn(performance, 'now').mockReturnValue(0)
    try {
      decode.mockClear().mockResolvedValue(qr)
      await readExpectedPaperQr(page, expected)
      clock.mockReturnValue(300_000)
      await readExpectedPaperQr(page, expected)
      expect(decode).toHaveBeenCalledTimes(2)
      for (let i = 1; i <= 128; i++) {
        page.data[0] = i
        await readExpectedPaperQr(page, expected)
      }
      page.data[0] = 0
      await readExpectedPaperQr(page, expected)
      expect(decode).toHaveBeenCalledTimes(131)
    } finally {
      clock.mockRestore()
    }
  })

  it('never substitutes a match for missing, ambiguous, contrary or failed reads', async () => {
    const page = { width: 3, height: 3, data: new Uint8Array(9) }
    decode.mockResolvedValueOnce(null).mockResolvedValueOnce('unresolved')
      .mockResolvedValueOnce({ ...qr, barcode: 'other' }).mockRejectedValueOnce(new Error('failed'))
      .mockResolvedValueOnce(qr)
    expect(await readExpectedPaperQr(page, expected)).toBeNull()
    expect(await readExpectedPaperQr(page, expected)).toBe('unresolved')
    expect(await readExpectedPaperQr(page, expected)).toHaveProperty('barcode', 'other')
    await expect(readExpectedPaperQr(page, expected)).rejects.toThrow('failed')
    expect(await readExpectedPaperQr(page, expected)).toEqual(qr)
  })
})

describe('faint QR recovery', () => {
  it('reuses only fully verified geometry, keeps direct reads independent and uses fresh pixels', async () => {
    const page = { width: 612, height: 792, data: new Uint8Array(612 * 792) }
    decode.mockReset().mockResolvedValue(null).mockResolvedValueOnce({ ...structuredClone(qr), turns: 0 })
    const first = await recoverSelectedPageQr(page, expected)
    if (!first || first === 'conflict') throw new Error('Missing recovered QR')
    first.corners.topLeft.x = -1
    const copy = structuredClone(page)
    decode.mockClear()
    const second = await recoverSelectedPageQr(copy, expected)
    if (!second || second === 'conflict') throw new Error('Missing recovered QR')
    expect(second.pixels).toBe(copy)
    expect(second.corners.topLeft.x).toBe(0)
    expect(decode).not.toHaveBeenCalled()
    expect(await readExpectedPaperQr(copy, expected)).toBeNull()
    expect(await recoverSelectedPageQr(copy, 'other')).toBeUndefined()
    copy.data[0] = 1
    expect(await recoverSelectedPageQr(copy, expected)).toBeUndefined()
  })

  it('never saves provisional corners if a masked pass reveals another code', async () => {
    const page = { width: 612, height: 792, data: new Uint8Array(612 * 792).fill(127) }
    decode.mockReset().mockResolvedValue(null).mockResolvedValueOnce({ ...structuredClone(qr), turns: 0 })
    for (let i = 2; i < 8; i++) decode.mockResolvedValueOnce(null)
    decode.mockResolvedValueOnce('unresolved')
    expect(await recoverSelectedPageQr(page, expected)).toBe('conflict')
    expect(await recoverSelectedPageQr(page, expected)).toBeUndefined()
  })
})
