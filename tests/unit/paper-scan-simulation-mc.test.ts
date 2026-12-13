import { describe, expect, it } from 'vitest'
import { readIcs3cMultipleChoice, registerIcs3cFromQr, type GrayImage, type TemplateTransform } from '../../scripts/paper-scan-sim/multiple-choice'

const identity: TemplateTransform = { a: 2, b: 0, c: 0, d: 2, e: 0, f: 0 }

function image(): GrayImage {
  const width = 1224, height = 1584, data = new Uint8Array(width * height).fill(255)
  for (let q = 1; q <= 45; q++) for (let option = 0; option < 4; option++) {
    const cx = (75 + 170 * Math.floor((q - 1) / 15) + 21 * option) * 2
    const cy = (190 + 32 * ((q - 1) % 15)) * 2
    for (let y = -14; y <= 14; y++) for (let x = -14; x <= 14; x++) {
      const radius = Math.hypot(x, y)
      if (radius >= 11 && radius <= 13) data[(cy + y) * width + cx + x] = 0
      const ink = q === 1 && option === 1 ? 0 : q === 2 && option < 2 ? 0 : q === 4 && option === 2 ? 235 : 255
      if (radius <= 6 && ink !== 255) data[(cy + y) * width + cx + x] = ink
    }
  }
  return { width, height, data }
}

describe('offline ICS3C bubble evaluation', () => {
  it('reports zero-based selection, multiple marks, blank, and faint marks without assigning scores', () => {
    const read = readIcs3cMultipleChoice(image(), identity)
    expect(read.alignment).toBe('verified')
    expect(read.readings.slice(0, 4).map(({ state, selectedOption }) => [state, selectedOption])).toEqual([
      ['single', 1], ['multiple', null], ['blank', null], ['uncertain', null],
    ])
    expect(read.readings[1].markedOptions).toEqual([0, 1])
    expect(read.readings[1].darkness).toHaveLength(4)
    expect(read.readings).toHaveLength(45)
  })

  it('reads an upside-down image with a supplied rotation transform', () => {
    const scan = image()
    const rotated = { ...scan, data: new Uint8Array(scan.data).reverse() }
    const read = readIcs3cMultipleChoice(rotated, { a: -2, b: 0, c: 0, d: -2, e: 1223, f: 1583 })
    expect(read.alignment).toBe('verified')
    expect(read.readings[0].selectedOption).toBe(1)
    expect(read.readings[1].state).toBe('multiple')
  })

  it('refines QR-based registration against distributed outlines', () => {
    const scan = image()
    const transform = registerIcs3cFromQr(scan, { topLeft: { x: 1062.3, y: 63.2 }, topRight: { x: 1123.0, y: 63.1 } })
    expect(transform).not.toBeNull()
    expect(readIcs3cMultipleChoice(scan, transform!).alignment).toBe('verified')
    expect(registerIcs3cFromQr(scan, { topLeft: { x: 800, y: 50 }, topRight: { x: 860, y: 50 } })).toBeNull()
    // Shifts matching a repeated option or row must not be accepted.
    for (const [dx, dy] of [[42, 0], [0, 64]]) {
      expect(registerIcs3cFromQr(scan, { topLeft: { x: 1061.96 + dx, y: 63.46 + dy }, topRight: { x: 1122.62 + dx, y: 63.37 + dy } })).toBeNull()
    }
  })

  it('fails closed on shifted, skewed, clipped and malformed geometry', () => {
    const scan = image()
    expect(readIcs3cMultipleChoice(scan, { ...identity, e: 16 }).alignment).toBe('unsupported')
    expect(readIcs3cMultipleChoice(scan, { ...identity, c: 0.2 }).alignment).toBe('unsupported')
    expect(readIcs3cMultipleChoice({ ...scan, width: 100 }, identity).alignment).toBe('unsupported')
    expect(readIcs3cMultipleChoice(scan, { ...identity, e: Number.NaN }).alignment).toBe('unsupported')
  })
})
