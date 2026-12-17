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
    const along = vertical ? width : 1
    const destAlong = vertical ? stride : 1
    const outward = vertical ? (edge === 'left' ? -1 : 1) : width
    const destOut = vertical ? outward : stride
    const inset = Math.ceil(3 * scale)
    const depth = inset + room
    const seen = new Uint8Array(length * depth)
    const queue = new Int32Array(seen.length)
    const tone = (i: number, d: number) => data[origin + i * along + d * outward]
    for (let start = 0; start < length; start++) {
      const seed = start * depth + inset - 1
      if (seen[seed] || tone(start, -1) >= 210) continue
      let count = 0, anchored = false, clipped = false, darkest = 255, extent = -1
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
        if (d <= -Math.ceil(1.5 * scale) && value < 180) anchored = true
        if (d >= -1) darkest = Math.min(darkest, value)
        if (d >= 0) {
          out[dest + i * destAlong + d * destOut] = value
          extent = Math.max(extent, d)
        }
        if (d >= -1 && (i < scale || i >= length - scale || d >= room - Math.ceil(scale))) clipped = true
        for (let j = Math.max(0, i - 1); j <= Math.min(length - 1, i + 1); j++) {
          for (let k = Math.max(-inset, d - 1); k <= Math.min(room - 1, d + 1); k++) visit(j, k)
        }
      }
      if ((extent >= 0 || darkest < (vertical ? 120 : 180)) && (!anchored || clipped)) return false
    }
    // A disconnected dark mark exactly at the cut cannot be attributed.
    for (let i = 0; i < length; i++) {
      for (let d = 0; d < 2; d++) {
        if (!seen[i * depth + inset + d] && tone(i, d) < 120) return false
      }
    }
    return true
  }

  if (!trace('left') || !trace('right') || !trace('bottom')) return null
  return { data: out, width: stride, height: rows + down }
}
