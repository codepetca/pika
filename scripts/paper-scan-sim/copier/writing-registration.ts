import type { PaperScanQrCorners } from '@/lib/paper-scan-qr'
import type { GrayImage, TemplateTransform } from '../multiple-choice'

// Distributed ruling from the frozen, blank Letter pilot form. Units are
// top-origin PDF points. Page 2 has separate sets of rules around its two answers.
const ruleYs = {
  2: [115, 187, 259, 403, 458, 554, 650, 746],
  3: [122, 218, 290, 386, 482, 578, 674, 746],
} as const
const ruleXs = [55, 101, 147, 193, 239, 285, 331, 377, 423, 469, 515, 557]

type WritingPage = keyof typeof ruleYs

function sample(image: GrayImage, t: TemplateTransform, x: number, y: number): number {
  const rx = t.a * x + t.c * y + t.e
  const ry = t.b * x + t.d * y + t.f
  if (rx < 0 || ry < 0 || rx > image.width - 1 || ry > image.height - 1) return 255
  const left = Math.floor(rx)
  const top = Math.floor(ry)
  const right = Math.min(left + 1, image.width - 1)
  const bottom = Math.min(top + 1, image.height - 1)
  const dx = rx - left
  const dy = ry - top
  const upper = image.data[top * image.width + left] * (1 - dx) + image.data[top * image.width + right] * dx
  const lower = image.data[bottom * image.width + left] * (1 - dx) + image.data[bottom * image.width + right] * dx
  return upper * (1 - dy) + lower * dy
}

function ruleContrast(image: GrayImage, t: TemplateTransform, x: number, y: number, tolerance: number) {
  const line = Math.min(sample(image, t, x, y - tolerance), sample(image, t, x, y), sample(image, t, x, y + tolerance))
  const sides = Math.min(sample(image, t, x, y - 2.5), sample(image, t, x, y + 2.5))
  // Cap individual contributions so a dark pencil stroke cannot fit the form.
  return Math.max(0, Math.min(90, sides - line))
}

export function registerPilotWriting(image: GrayImage, corners: PaperScanQrCorners, page: WritingPage): TemplateTransform | null {
  const points = Object.values(corners)
  if (!points.every(({ x, y }) => Number.isFinite(x) && Number.isFinite(y))) return null
  // The QR in the blank form spans about 30.33 points. All four corners constrain
  // the initial similarity, while the distributed rules verify it independently.
  const { topLeft, topRight, bottomLeft, bottomRight } = corners
  const cx = points.reduce((sum, point) => sum + point.x, 0) / 4
  const cy = points.reduce((sum, point) => sum + point.y, 0) / 4
  const side = 4 * 30.33
  const baseA = (topRight.x - topLeft.x + bottomRight.x - bottomLeft.x + bottomLeft.y - topLeft.y + bottomRight.y - topRight.y) / side
  const baseB = (topRight.y - topLeft.y + bottomRight.y - bottomLeft.y - bottomLeft.x + topLeft.x - bottomRight.x + topRight.x) / side
  const scale = Math.hypot(baseA, baseB)
  if (scale < 1 || scale > 5) return null
  const make = (a: number, b: number, dx: number, dy: number): TemplateTransform =>
    ({ a, b, c: -b, d: a, e: cx + dx - a * 546.18 + b * 46.925, f: cy + dy - b * 546.18 - a * 46.925 })
  const score = (t: TemplateTransform, tolerance: number) =>
    ruleYs[page].reduce((sum, y) => sum + ruleXs.reduce((row, x) => row + ruleContrast(image, t, x, y, tolerance), 0), 0)
  let best: readonly [number, number, number, number] = [baseA, baseB, 0, 0]
  let bestScore = score(make(...best), 1)
  // Search a bounded neighborhood about the QR. Its small size amplifies
  // subpixel corner error at the far edge of the page.
  for (let i = -12; i <= 12; i++) for (let j = -12; j <= 12; j++) {
    const candidate = [baseA + i * 0.003 * scale, baseB + j * 0.003 * scale, 0, 0] as const
    const strength = score(make(...candidate), 1)
    if (strength > bestScore) { best = candidate; bestScore = strength }
  }
  bestScore = score(make(...best), 0.4)
  for (const step of [0.003, 0.001, 0.0004]) {
    for (let iteration = 0; iteration < 6; iteration++) {
      let improved = false
      for (const axis of [0, 1, 2, 3]) for (const direction of [-1, 1]) {
        const shift = direction * step * scale * (axis < 2 ? 1 : 120)
        const offsets = best.map((value, index) => value + (index === axis ? shift : 0))
        const [a, b, dx, dy] = offsets
        if (Math.hypot(a - baseA, b - baseB) > 0.045 * scale || Math.hypot(dx, dy) > 1.8 * scale) continue
        const strength = score(make(a, b, dx, dy), 0.4)
        if (strength > bestScore) { best = [a, b, dx, dy]; bestScore = strength; improved = true }
      }
      if (!improved) break
    }
  }
  const transform = make(...best)
  const supportedRows = ruleYs[page].filter(y => ruleXs.filter(x => ruleContrast(image, transform, x, y, 0.55) >= 10).length >= 9)
  if (supportedRows.length < 7) return null
  // Reject clipped response regions even if some distributed rules are visible.
  const safe = [43, 566].every(x => [96, 750].every(y => {
    const rx = transform.a * x + transform.c * y + transform.e
    const ry = transform.b * x + transform.d * y + transform.f
    return rx >= 0 && ry >= 0 && rx <= image.width - 1 && ry <= image.height - 1
  }))
  return safe ? transform : null
}

/** Reconstruct the Letter coordinate frame consumed by the existing crops. */
export function rectifyPilotWriting(image: GrayImage, transform: TemplateTransform) {
  const width = 1224
  const height = 1584
  const data = new Uint8Array(width * height)
  data.fill(255)
  // Leave the header white, including identity fields, before creating crops.
  for (let y = 192; y < 1500; y++) for (let x = 86; x < 1132; x++) {
    data[y * width + x] = Math.round(sample(image, transform, x / 2, y / 2))
  }
  return { width, height, data }
}
