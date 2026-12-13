import { PAPER_GRID_BUBBLE_RADIUS as BUBBLE_RADIUS, PAPER_GRID_QR, type PaperGrid } from '@/lib/paper-grid'
import type { PaperScanPixels, PaperScanQrCorners } from '@/lib/paper-scan-qr'

export type PaperBubbleRead = {
  questionId: string
  state: 'single' | 'blank' | 'multiple' | 'uncertain'
  selectedOption: number | null
  x: number
  y: number
  dx: number
  dy: number
  r: number
}

type Point = { x: number; y: number }
// Template points relative to the QR's upper-left corner -> oriented raster pixels.
type Transform = { a: number; b: number; shear: number; stretch: number; x: number; y: number }

const { x: QR_X, y: QR_Y, size: QR_SIZE } = PAPER_GRID_QR
const PAPER_SAMPLE_RADIUS = 6.375
const MAX_ROWS = 100
const MAX_PIXELS = 20_000_000
const VALID_LABELS = new Set(['TF', 'FT', 'AB', 'ABC', 'ABCD', 'ABCDE', 'ABCDEF'])

function project(transform: Transform, x: number, y: number): Point {
  const { a, b, shear, stretch } = transform
  return { x: transform.x + a * x + (shear - b) * y, y: transform.y + b * x + (a + stretch) * y }
}

function covered(image: PaperScanPixels, transform: Transform, center: Point) {
  const { a, b, shear, stretch } = transform
  const reachX = PAPER_SAMPLE_RADIUS * Math.hypot(a, shear - b) + 1
  const reachY = PAPER_SAMPLE_RADIUS * Math.hypot(b, a + stretch) + 1
  return center.x >= reachX && center.y >= reachY && center.x + reachX < image.width && center.y + reachY < image.height
}

function sample(image: PaperScanPixels, x: number, y: number): number {
  return image.data[Math.round(y) * image.width + Math.round(x)]
}

function interpolated(image: PaperScanPixels, x: number, y: number): number {
  const left = Math.floor(x), top = Math.floor(y)
  const dx = x - left, dy = y - top, i = top * image.width + left
  return (image.data[i] * (1 - dx) + image.data[i + 1] * dx) * (1 - dy) +
    (image.data[i + image.width] * (1 - dx) + image.data[i + image.width + 1] * dx) * dy
}

function rayDirections(count: number) {
  return Array.from({ length: count }, (_, i) => {
    const angle = 2 * Math.PI * (i + 0.5) / count
    return { x: Math.cos(angle), y: Math.sin(angle) }
  })
}

const SEARCH_RAYS = rayDirections(12)
const VERIFY_RAYS = rayDirections(24)

function ringRays(transform: Transform, directions: Point[]) {
  const { a, b, shear, stretch } = transform
  return directions.map(({ x, y }) => ({ x: a * x + (shear - b) * y, y: b * x + (a + stretch) * y }))
}

function ringInk(image: PaperScanPixels, cx: number, cy: number, { x, y }: Point) {
  return Math.min(
    sample(image, cx + x * (BUBBLE_RADIUS - 0.5), cy + y * (BUBBLE_RADIUS - 0.5)),
    sample(image, cx + x * BUBBLE_RADIUS, cy + y * BUBBLE_RADIUS),
    sample(image, cx + x * (BUBBLE_RADIUS + 0.5), cy + y * (BUBBLE_RADIUS + 0.5)),
  )
}

function outlined(image: PaperScanPixels, rays: Point[], center: Point) {
  // Requiring edge evidence in each quadrant distinguishes printed rings
  // from stray strokes and straight table rules.
  const perQuadrant = rays.length / 4
  let matches = 0
  for (let i = 0; i < rays.length; i++) {
    const ray = rays[i]
    const paper = sample(image, center.x + ray.x * PAPER_SAMPLE_RADIUS, center.y + ray.y * PAPER_SAMPLE_RADIUS)
    if (paper - ringInk(image, center.x, center.y, ray) >= 45) matches++
    if ((i + 1) % perQuadrant === 0) {
      if (matches < 2) return false
      matches = 0
    }
  }
  return true
}

function registrationAnchors(rows: PaperGrid['rows']): Point[] {
  // Spaced samples put the first and last rows in the fit. The independent
  // final pass checks every row, including rows between these anchors.
  const count = Math.min(10, rows.length)
  const anchors: Point[] = []
  for (let i = 0; i < count; i++) {
    const row = rows[Math.round(i * (rows.length - 1) / Math.max(1, count - 1))]
    anchors.push(
      { x: row.x - QR_X, y: row.y - QR_Y },
      { x: row.x + row.step * (row.labels.length - 1) - QR_X, y: row.y - QR_Y },
    )
  }
  return anchors
}

function fitGrid(image: PaperScanPixels, anchors: Point[], corners: PaperScanQrCorners): Transform | null {
  const { topLeft, topRight, bottomLeft, bottomRight } = corners
  const a = (topRight.x - topLeft.x) / QR_SIZE
  const b = (topRight.y - topLeft.y) / QR_SIZE
  const scale = Math.hypot(a, b)
  if (scale < 1 || scale > 10 || a <= 0 || Math.abs(b) > a * .25 ||
    (topRight.x - topLeft.x) * (bottomLeft.y - topLeft.y) <= (topRight.y - topLeft.y) * (bottomLeft.x - topLeft.x)) return null

  const seed: Transform = { a, b, shear: 0, stretch: 0, x: topLeft.x, y: topLeft.y }
  const otherCorners: Array<[Point, number, number]> = [
    [topRight, QR_SIZE, 0], [bottomLeft, 0, QR_SIZE], [bottomRight, QR_SIZE, QR_SIZE],
  ]
  function objective(transform: Transform): number {
    if (Math.hypot(transform.x - seed.x, transform.y - seed.y) > 2 * scale ||
      Math.hypot(transform.a - a, transform.b - b) > 0.032 * scale ||
      Math.hypot(transform.shear, transform.stretch) > 0.018 * scale) return -Infinity
    for (const [expected, x, y] of otherCorners) {
      const actual = project(transform, x, y)
      if (Math.hypot(actual.x - expected.x, actual.y - expected.y) > 2.8 * scale) return -Infinity
    }
    const rays = ringRays(transform, SEARCH_RAYS)
    let score = 0
    for (const anchor of anchors) {
      const center = project(transform, anchor.x, anchor.y)
      if (!covered(image, transform, center)) return -Infinity
      for (const ray of rays) {
        const paper = sample(image, center.x + ray.x * PAPER_SAMPLE_RADIUS, center.y + ray.y * PAPER_SAMPLE_RADIUS)
        score += Math.max(0, paper - ringInk(image, center.x, center.y, ray))
      }
    }
    return score
  }

  let best = seed
  let bestScore = objective(seed)
  function consider(candidate: Transform) {
    const score = objective(candidate)
    if (score <= bestScore) return false
    best = candidate
    bestScore = score
    return true
  }

  // The small QR has measurable pixel error after skew or resampling. Search
  // around its pose first, then refine with bounded independent-axis adjustments.
  const pitch = 0.0035 * scale
  for (let da = -8; da <= 8; da++) {
    for (let db = -8; db <= 8; db++) consider({ ...seed, a: a + da * pitch, b: b + db * pitch })
  }
  for (const step of [0.003, 0.0014, 0.0006]) {
    const moves: Array<[keyof Transform, number]> = [
      ['a', step], ['b', step], ['shear', step], ['stretch', step], ['x', 160 * step], ['y', 160 * step],
    ]
    for (let pass = 0; pass < 8; pass++) {
      let improved = false
      for (const [key, delta] of moves) {
        for (const direction of [-1, 1]) {
          if (consider({ ...best, [key]: best[key] + direction * delta * scale })) improved = true
        }
      }
      if (!improved) break
    }
  }

  return Number.isFinite(bestScore) ? best : null
}

const INK_SAMPLES: Point[] = []
for (let y = -4; y <= 4; y++) {
  for (let x = -4; x <= 4; x++) {
    if (x * x + y * y <= 16) INK_SAMPLES.push({ x: 0.55 * x, y: 0.55 * y })
  }
}

type Mark = 'full' | 'trace' | 'clear'

function readMark(image: PaperScanPixels, transform: Transform, center: Point, rays: Point[]): Mark {
  const paper = rays.map(ray => interpolated(image, center.x + ray.x * PAPER_SAMPLE_RADIUS, center.y + ray.y * PAPER_SAMPLE_RADIUS)).sort((a, b) => a - b)
  const background = paper[Math.floor(paper.length / 2)]
  let darkness = 0, coverage = 0, trace = 0
  for (const { x, y } of INK_SAMPLES) {
    const px = center.x + transform.a * x + (transform.shear - transform.b) * y
    const py = center.y + transform.b * x + (transform.a + transform.stretch) * y
    const ink = Math.max(0, background - interpolated(image, px, py))
    darkness += ink
    if (ink >= 25) coverage++
    if (ink >= 6) trace++
  }
  const mean = darkness / INK_SAMPLES.length
  // A dense pencil fill extends beyond the central disk. A tiny dark dot or
  // check can have high mean darkness without enough of that wider coverage.
  if (mean >= 70 && coverage >= 0.69 * INK_SAMPLES.length) {
    let outsideCore = 0
    for (const ray of rays) {
      if (background - interpolated(image, center.x + ray.x * 2.35, center.y + ray.y * 2.35) >= 25) outsideCore++
    }
    if (outsideCore >= 0.40 * rays.length) return 'full'
  }
  if (mean >= 2.4 && trace >= 0.12 * INK_SAMPLES.length) return 'trace'
  // Find the printed ring again locally. A small registration error can
  // push an off-centre pencil stroke out of the predicted inner disk.
  let best = -Infinity
  let cx = center.x, cy = center.y
  const step = Math.hypot(transform.a, transform.b) * 0.25
  for (let i = -3; i <= 3; i++) for (let j = -3; j <= 3; j++) {
    const x = center.x + i * step, y = center.y + j * step
    let score = 0
    for (const ray of rays) {
      score += background - interpolated(image, x + ray.x * BUBBLE_RADIUS, y + ray.y * BUBBLE_RADIUS)
    }
    if (score > best) {
      best = score
      cx = x
      cy = y
    }
  }
  // Look for a contiguous patch at two depths. A printed outline on its
  // own should not darken these samples, even if the outer edge is fuzzy.
  let previous = false
  for (let i = 0; i <= rays.length; i++) {
    const { x, y } = rays[i % rays.length]
    const ink = background - interpolated(image, cx + x * 2.8, cy + y * 2.8) >= 38 &&
      background - interpolated(image, cx + x * 3, cy + y * 3) >= 38
    if (ink && previous) return 'trace'
    previous = ink
  }
  return 'clear'
}

function inkRange({ data }: PaperScanPixels) {
  // Thresholding can erase a second pencil mark while retaining a dark fill.
  // Require evidence of intermediate tones, including when a two-tone raster's
  // ink and paper values differ from 0 and 255.
  const histogram = new Uint32Array(256)
  const stride = Math.max(1, Math.ceil(data.length / 64000))
  for (let i = 0; i < data.length; i += stride) histogram[data[i]]++
  const low = histogram.findIndex(count => count >= 4)
  const high = histogram.findLastIndex(count => count >= 4)
  if (low < 0 || high - low < 42) return null
  // JPEG ringing produces pixels above and below the two plateaus. Use
  // robust ink/paper percentiles within each band, not their extremes.
  const split = Math.floor(low + (high - low) * 0.4)
  function percentile(start: number, end: number, fraction: number) {
    let population = 0
    for (let i = start; i <= end; i++) population += histogram[i]
    let remaining = population * fraction
    for (let i = start; i <= end; i++) {
      remaining -= histogram[i]
      if (remaining <= 0) return i
    }
    return end
  }
  const ink = percentile(low, split, 0.35)
  const paper = percentile(split + 1, high, 0.5)
  return { min: ink + 17, max: paper - 24 }
}

function hasGrayInk(image: PaperScanPixels, transform: Transform, point: Point, range: { min: number; max: number }) {
  // JPEG can add intermediate tones around the edges of a thresholded scan.
  // Look for sustained gray ink deep inside a mark, clear of those edges.
  let gray = 0
  for (const x of [-0.55, 0, 0.55]) {
    for (const y of [-0.55, 0, 0.55]) {
      const px = point.x + transform.a * x + (transform.shear - transform.b) * y
      const py = point.y + transform.b * x + (transform.a + transform.stretch) * y
      const tone = sample(image, px, py)
      if (tone >= range.min && tone <= range.max) gray++
    }
  }
  return gray >= 7
}

function validGrid({ version, rows }: PaperGrid) {
  const ids = new Set<string>()
  if (version !== 2 || rows.length < 1 || rows.length > MAX_ROWS) return false
  for (const row of rows) {
    if (!row.questionId || ids.has(row.questionId) || !VALID_LABELS.has(row.labels) ||
      ![row.x, row.y, row.step].every(Number.isFinite) || row.step < 14 || row.step > 50 ||
      row.x <= PAPER_SAMPLE_RADIUS || row.x + (row.labels.length - 1) * row.step >= 612 - PAPER_SAMPLE_RADIUS ||
      row.y <= PAPER_SAMPLE_RADIUS || row.y >= 792 - PAPER_SAMPLE_RADIUS) return false
    ids.add(row.questionId)
  }
  return true
}

/** Register the issued grid against an oriented raster after QR identity verification.
 * Positions and radii are fractions of the indicated raster axis. */
export function readPaperBubbles(
  image: PaperScanPixels, grid: PaperGrid, corners: PaperScanQrCorners,
): PaperBubbleRead[] | null {
  const { width, height, data } = image
  if (!Number.isInteger(width) || !Number.isInteger(height) || width < 1 || height < 1 ||
    width * height > MAX_PIXELS || data.length !== width * height ||
    !Object.values(corners).every(({ x, y }) => Number.isFinite(x) && Number.isFinite(y) && x >= 0 && y >= 0 && x < width && y < height) ||
    !validGrid(grid)) return null
  const transform = fitGrid(image, registrationAnchors(grid.rows), corners)
  if (!transform) return null
  const rays = ringRays(transform, VERIFY_RAYS)
  const range = inkRange(image)
  let grayInk = false
  const readings: PaperBubbleRead[] = []
  let unavailable = 0, options = 0
  for (const row of grid.rows) {
    const center = project(transform, row.x - QR_X, row.y - QR_Y)
    const marked: number[] = []
    let traces = false
    let missing = 0
    for (let option = 0; option < row.labels.length; option++) {
      const at = { x: center.x + transform.a * row.step * option, y: center.y + transform.b * row.step * option }
      if (!covered(image, transform, at)) return null
      if (!outlined(image, rays, at)) {
        missing++
        continue
      }
      if (!range) continue
      const mark = readMark(image, transform, at, rays)
      if (!grayInk && mark !== 'clear') grayInk = hasGrayInk(image, transform, at, range)
      if (mark === 'full') marked.push(option)
      if (mark === 'trace') traces = true
    }
    if (missing >= row.labels.length / 2) return null
    unavailable += missing
    options += row.labels.length
    let state: PaperBubbleRead['state'] = 'uncertain'
    if (missing === 0) {
      if (marked.length > 1) state = 'multiple'
      else if (!traces) state = marked.length === 1 ? 'single' : 'blank'
    }
    readings.push({
      questionId: row.questionId, state, selectedOption: state === 'single' ? marked[0] : null,
      x: center.x / width, y: center.y / height,
      dx: transform.a * row.step / width, dy: transform.b * row.step / height,
      r: Math.hypot(transform.a, transform.b) * BUBBLE_RADIUS / width,
    })
  }
  if (unavailable > 0.06 * options) return null
  if (!grayInk) {
    for (const reading of readings) {
      reading.state = 'uncertain'
      reading.selectedOption = null
    }
  }
  return readings
}
