import type { PaperScanPixels } from '@/lib/paper-scan-qr'

type Bounds = { left: number; right: number; top: number; bottom: number }

// A verified multi-line space has a raised last rule and a free gutter.
// Look for connected strokes, never send a wider rectangle of the scan.
// The top is immutable: the question label sits immediately above it.
export function captureWritingOverflow(
  { width, height, data }: PaperScanPixels,
  { left, right, top, bottom }: Bounds,
  lastSpace: boolean,
) {
  const sx = width / 612, sy = height / 792
  if (Math.min(sx, sy) < 2) return null
  const side = Math.floor(8 * sx)
  // With one or zero ruled slots left, no other question fits on the
  // issued page. Otherwise leave the next question's entire label clear.
  const down = Math.floor((lastSpace ? 18 : 5) * sy)
  const span = right - left, rows = bottom - top
  const stride = span + side * 2
  const out = Buffer.alloc(stride * (rows + down), 255)
  for (let row = 0; row < rows; row++) {
    const start = (top + row) * width + left
    out.set(data.subarray(start, start + span), row * stride + side)
  }

  let verifiedTip = false, extended = false
  // Across each edge, depth -1 is the last included pixel. Trace a
  // narrow strip on both sides. No corner wrapping or disconnected marks.
  function trace(edge: 'left' | 'right' | 'bottom') {
    const vertical = edge !== 'bottom'
    const length = vertical ? rows : span
    const room = vertical ? side : down
    const scale = vertical ? sx : sy
    const startX = edge === 'left' ? left - 1 : edge === 'right' ? right : left
    const startY = vertical ? top : bottom
    const origin = startY * width + startX
    const dest = (startY - top) * stride + startX - left + side
    const along = edge === 'bottom' ? 1 : width
    const destAlong = vertical ? stride : 1
    const outward = vertical ? (edge === 'left' ? -1 : 1) : width
    const destOut = vertical ? outward : stride
    const inset = Math.ceil(3 * scale)
    const depth = inset + room
    const seen = new Uint8Array(length * depth)
    const queue = new Int32Array(seen.length)
    const tone = (i: number, d: number) => data[origin + i * along + d * outward]
    // Detect the actual position of printed rules, including the more
    // closely spaced ones. A rule must never connect margin ink to an
    // answer. Use broad evidence for exclusion, stronger for a clean tip.
    const support = new Map<number, number>()
    function ruleSupport(i: number) {
      if (support.has(i)) return support.get(i)!
      let hits = 0
      for (let j = 1; j <= 100; j++) {
        const d = -Math.round(j * span / 101)
        const background = Math.min(tone(i - Math.ceil(4 * sy), d), tone(i + Math.ceil(4 * sy), d))
        for (let offset = -Math.floor(sy); offset <= Math.floor(sy); offset++) {
          if (background - tone(i + offset, d) >= 14) { hits++; break }
        }
      }
      support.set(i, hits)
      return hits
    }
    // A registered line can slope up to four points between opposite
    // anchors. Veto export near even a faint or partly obscured line.
    // Do not use a fixed background sample: it can land on the rule.
    function nearRule(low: number, high: number) {
      const margin = Math.ceil(5 * sy)
      let hits = 0
      for (let j = 1; j <= 100; j++) {
        const d = -Math.round(j * span / 101)
        for (let i = low - margin; i <= high + margin; i++) {
          if (tone(i, d) < 242) { hits++; break }
        }
        if (hits >= 40) return true
      }
      return false
    }
    for (let start = 0; start < length; start++) {
      const seed = start * depth + inset - 1
      if (seen[seed] || tone(start, -1) >= 210) continue
      let count = 0, anchored = false, clipped = false, darkest = 255, extent = -1
      let low = start, high = start, outside = 255, guide = 0
      function visit(i: number, d: number) {
        const index = i * depth + d + inset
        if (seen[index] || tone(i, d) >= 210) return
        seen[index] = 1
        queue[count++] = index
      }
      visit(start, -1)
      for (let next = 0; next < count; next++) {
        const i = Math.floor(queue[next] / depth), d = queue[next] % depth - inset
        const value = tone(i, d)
        low = Math.min(low, i)
        high = Math.max(high, i)
        if (vertical && d < 0) guide = Math.max(guide, ruleSupport(i))
        if (d <= -Math.ceil(1.5 * scale) && value < 180) anchored = true
        if (d >= -1) darkest = Math.min(darkest, value)
        if (d >= 0) {
          outside = Math.min(outside, value)
          extent = Math.max(extent, d)
        }
        if (d >= -1 && (i < scale || i >= length - scale || d >= room - Math.ceil(scale))) clipped = true
        for (let j = Math.max(0, i - 1); j <= Math.min(length - 1, i + 1); j++) {
          for (let k = Math.max(-inset, d - 1); k <= Math.min(room - 1, d + 1); k++) visit(j, k)
        }
      }
      if (extent < 0 && darkest >= (vertical ? 120 : 180)) continue
      if (clipped || !anchored) return false
      if (guide >= 50) {
        // A thin, full-width rule may bleed one light pixel past its
        // printed endpoint. Keep the original rectangle, never that pixel.
        if (guide < 85 || high - low + 1 > Math.ceil(1.5 * sy) ||
            extent > 0 || outside < 120 || darkest < 55) return false
        verifiedTip = true
        continue
      }
      if (extent < 0 || (vertical && nearRule(low, high))) return false
      for (let next = 0; next < count; next++) {
        const i = Math.floor(queue[next] / depth), d = queue[next] % depth - inset
        if (d >= 0) out[dest + i * destAlong + d * destOut] = tone(i, d)
      }
      extended = true
    }
    // Account for all dark marks in the original guard, even after a
    // valid crossing elsewhere. Never silently drop part of a symbol.
    const guard = vertical ? 1 : Math.ceil(4 * sy)
    for (let i = 0; i < length; i++) {
      for (let d = 0; d <= guard; d++) {
        if (!seen[i * depth + inset + d] && tone(i, d) < 120) return false
      }
    }
    return true
  }

  for (let d = 0; d <= Math.ceil(4 * sy); d++) {
    const offset = (bottom + d) * width
    if (data[offset + left - 1] < 120 || data[offset + right] < 120 || data[offset + right + 1] < 120) return null
  }
  if (!trace('left') || !trace('right') || !trace('bottom')) return null
  if (!extended) return verifiedTip ? true : null
  return { data: out, width: stride, height: rows + down }
}
