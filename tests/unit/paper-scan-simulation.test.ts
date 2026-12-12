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
    expect(run.multipleChoice.map(b => [b.correctAgainstTestKey, b.safeSinglesCorrectAgainstTestKey])).toEqual([[38, 37], [38, 37]])
    expect(run.multipleChoice.map(b => b.rows.filter(r => r.state === 'multiple').map(r => [r.question, r.markedOptions]))).toEqual([[[8, ['A', 'B']]], [[16, ['A', 'B']]]])
    expect(run.multipleChoice.every(b => b.rows.every(r => r.darkness.length === 4))).toBe(true)
    expect(run.multipleChoice.map(b => b.rows.filter(r => r.unsafeSingle).map(r => r.question))).toEqual([[42], [39]])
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

  it('preserves blank ruling from the fixture margin while excluding written pixels', () => {
    const data = new Uint8Array(612 * 792).fill(255)
    for (let x = 43; x < 566; x++) data[150 * 612 + x] = 190
    data[140 * 612 + 100] = 0
    const pixels = { width: 612, height: 792, data }
    const blank = writingCrop(pixels, 1, 46, 'blank')
    const ruled = writingCrop(pixels, 1, 46, 'ruled-blank')
    expect(blank.pixels.every(p => p === 255)).toBe(true)
    expect(ruled.pixels.filter(p => p === 190)).toHaveLength(ruled.width)
    expect(ruled.pixels).not.toContain(0)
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
