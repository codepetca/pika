import { describe, expect, it } from 'vitest'
import { simulate } from '../../scripts/paper-scan-sim/simulate'
import { preparePencilCrop, transcribeLines, writingCrop } from '../../scripts/paper-scan-sim/handwriting'

describe('frozen paper scan rehearsal', () => {
  it('regroups the exact uploaded PDF and measures every MC row before looking at expected answers', async () => {
    const run = await simulate(false)
    expect(run.failures).toEqual([])
    expect(run.intake.booklets.map(b => [b.booklet, b.pages.map(p => p.selected)])).toEqual([
      [1, [2, 6, 4]], [2, [5, 1, 3]],
    ])
    expect(run.intake.booklets.every(b => b.needsStudent && !b.ready)).toBe(true)
    expect(run.multipleChoice.map(b => b.rows.length)).toEqual([45, 45])
    expect(run.handwritingEngine).toBe('not run')
    expect(run.writing).toEqual([])
  }, 30_000)

  it('keeps changes in indentation and operators visible in the OCR candidate', () => {
    const lines = [
      { x: 0.01, top: 0.03, confidence: 1, text: 'def odd(n):' },
      { x: 0.05, top: 0.1, confidence: 0.99, text: 'if n % 2 = 1:' },
      { x: 0.09, top: 0.2, confidence: 1, text: 'refurn True' },
    ]
    expect(transcribeLines(lines, 523)).toBe('def odd(n):\n    if n % 2 = 1:\n        refurn True')
    expect(transcribeLines([], 523)).toBe('')
  })

  it('applies independent handwriting variations to the same answer crop without including the identity fields', () => {
    const pixels = { width: 612, height: 792, data: new Uint8Array(612 * 792).fill(255) }
    pixels.data.fill(0, 0, 70 * 612)
    pixels.data[105 * 612 + 100] = 52
    const raw = writingCrop(pixels, 1, 46, 'original')
    const light = writingCrop(pixels, 1, 46, 'light-pencil')
    const blank = writingCrop(pixels, 1, 46, 'blank')
    const cross = writingCrop(pixels, 1, 46, 'crossed-line')
    expect(raw.pixels.filter(p => p < 255)).toHaveLength(1)
    expect(Math.min(...light.pixels.subarray(9 * raw.width, 10 * raw.width))).toBeGreaterThan(52)
    expect(blank.pixels.every(p => p === 255)).toBe(true)
    expect(cross.pixels.filter(p => p < 255).length).toBeGreaterThan(100)
    expect(preparePencilCrop(raw).pixels).not.toEqual(raw.pixels)
    expect(raw.pixels.filter(p => p < 255)).toHaveLength(1)
  })
})
