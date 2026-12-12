/** Offline evaluation of the fixed 45-row ICS3C rehearsal form only.
 * Coordinates are top-left-origin PDF points. This is not a production OMR reader.
 */
export type GrayImage = { width: number; height: number; data: Uint8Array | Uint8ClampedArray }
/** template points -> normalized raster pixels: x'=a*x+c*y+e; y'=b*x+d*y+f. */
export type TemplateTransform = { a: number; b: number; c: number; d: number; e: number; f: number }
export type BubbleReading = {
  question: number
  state: 'single' | 'multiple' | 'blank' | 'uncertain'
  selectedOption: number | null
  markedOptions: number[]
  darkness: number[]
}
export type MultipleChoiceRead = { alignment: 'verified' | 'unsupported'; readings: BubbleReading[] }

function pixel(image: GrayImage, transform: TemplateTransform, x: number, y: number): number | null {
  const px = Math.round(transform.a * x + transform.c * y + transform.e)
  const py = Math.round(transform.b * x + transform.d * y + transform.f)
  if (px < 0 || py < 0 || px >= image.width || py >= image.height) return null
  return image.data[py * image.width + px] / 255
}

function center(question: number, option: number): [number, number] {
  return [75 + 170 * Math.floor((question - 1) / 15) + 21 * option, 190 + 32 * ((question - 1) % 15)]
}

function disk(image: GrayImage, transform: TemplateTransform, x: number, y: number): number | null {
  let total = 0, count = 0
  // Stay well inside the printed outline, even with small registration errors.
  for (let dy = -3; dy <= 3; dy++) for (let dx = -3; dx <= 3; dx++) {
    if (dx * dx + dy * dy > 9) continue
    const value = pixel(image, transform, x + dx, y + dy)
    if (value === null) return null
    total += 1 - value; count++
  }
  return total / count
}

function ringContrast(image: GrayImage, transform: TemplateTransform, x: number, y: number): number | null {
  let edge = 0, outside = 0
  for (let i = 0; i < 32; i++) {
    const angle = 2 * Math.PI * i / 32
    const cosine = Math.cos(angle), sine = Math.sin(angle)
    // Sample both sides of the nominal outline to tolerate rasterization.
    const values = [5.5, 6, 6.5].map(r => pixel(image, transform, x + r * cosine, y + r * sine))
    const background = pixel(image, transform, x + 8 * cosine, y + 8 * sine)
    if (values.some(v => v === null) || background === null) return null
    edge += Math.min(...values as number[]); outside += background
  }
  return (outside - edge) / 32
}

/** The caller must derive the transform from a recognized form's geometry; QR alone
 * cannot establish full-page alignment. We additionally inspect distributed outlines
 * and reject clipped, skewed, distorted or otherwise unverified pages. */
export function readIcs3cMultipleChoice(image: GrayImage, transform: TemplateTransform): MultipleChoiceRead {
  const unsupported = (): MultipleChoiceRead => ({ alignment: 'unsupported', readings: [] })
  if (!Number.isInteger(image.width) || !Number.isInteger(image.height) || image.width <= 0 || image.height <= 0 || image.data.length !== image.width * image.height || Object.values(transform).some(v => !Number.isFinite(v))) return unsupported()
  const sx = Math.hypot(transform.a, transform.b), sy = Math.hypot(transform.c, transform.d)
  const dot = transform.a * transform.c + transform.b * transform.d
  if (sx < 1 || sy < 1 || sx > 10 || sy > 10 || Math.abs(sx / sy - 1) > 0.02 || Math.abs(dot / (sx * sy)) > 0.02 || transform.a * transform.d - transform.b * transform.c <= 0) return unsupported()
  const checks: number[] = []
  for (const q of [1, 8, 15, 16, 23, 30, 31, 38, 45]) for (const opt of [0, 3]) {
    const [x, y] = center(q, opt)
    const contrast = ringContrast(image, transform, x, y)
    if (contrast === null) return unsupported()
    checks.push(contrast)
  }
  if (checks.filter(v => v >= 0.20).length < 16) return unsupported()
  const readings: BubbleReading[] = []
  for (let question = 1; question <= 45; question++) {
    const darkness: number[] = []
    for (let opt = 0; opt < 4; opt++) {
      const [x, y] = center(question, opt)
      const value = disk(image, transform, x, y)
      if (value === null) return unsupported()
      darkness.push(value)
    }
    const strong = darkness.flatMap((v, i) => v >= 0.18 ? [i] : [])
    const faint = darkness.some(v => v >= 0.025 && v < 0.18)
    const state = strong.length > 1 ? 'multiple' : faint ? 'uncertain' : strong.length === 1 ? 'single' : 'blank'
    readings.push({ question, state, selectedOption: state === 'single' ? strong[0] : null, markedOptions: strong, darkness })
  }
  return { alignment: 'verified', readings }
}

export type Point = { x: number; y: number }
/** Register this rehearsal form from its compact QR; distributed printed rings
 * refine and independently validate registration. Nothing here identifies a form. */
export function registerIcs3cFromQr(image: GrayImage, corners: { topLeft: Point; topRight: Point }): TemplateTransform | null {
  const { topLeft: tl, topRight: tr } = corners
  if (!Number.isInteger(image.width) || !Number.isInteger(image.height) || image.width <= 0 || image.height <= 0 || image.data.length !== image.width * image.height || ![tl.x, tl.y, tr.x, tr.y].every(Number.isFinite)) return null
  // Outer QR corners measured from the blank Letter rehearsal PDF at 144 dpi.
  const tx = 530.98, ty = 31.73, dx = 30.33, dy = -0.045
  const vx = tr.x - tl.x, vy = tr.y - tl.y, denom = dx * dx + dy * dy
  let a = (vx * dx + vy * dy) / denom, b = (vy * dx - vx * dy) / denom
  let e = tl.x - a * tx + b * ty, f = tl.y - b * tx - a * ty
  const make = (): TemplateTransform => ({ a, b, c: -b, d: a, e, f })
  if (Math.hypot(a, b) < 1 || Math.hypot(a, b) > 10) return null
  const initialA = a, initialB = b, scale = Math.hypot(a, b)
  const objective = () => {
    const t = make()
    // Do not slide a repeating bubble grid onto a neighboring option or row.
    if (Math.hypot(a * tx - b * ty + e - tl.x, b * tx + a * ty + f - tl.y) > 2 * scale || Math.hypot(a - initialA, b - initialB) > 0.03 * scale) return -Infinity
    let score = 0
    for (const q of [1, 8, 15, 16, 23, 30, 31, 38, 45]) for (const opt of [0, 3]) {
      const [x, y] = center(q, opt)
      score += ringContrast(image, t, x, y) ?? -1
    }
    return score
  }
  // Coordinate descent starts from the QR and varies similarity about its top-left.
  // An out-of-range or badly distorted page fails the separate outline gate below.
  let best = objective()
  // The tiny QR's measured angle can be noisy; seek a distributed-ring peak
  // around its initial scale and rotation before the local refinement.
  const initial = [a, b, e, f]
  let winner = initial.slice()
  for (let ia = -8; ia <= 8; ia++) for (let ib = -8; ib <= 8; ib++) {
    const da = ia * 0.005, db = ib * 0.005
    a = initial[0] + da; b = initial[1] + db
    e = initial[2] - da * tx + db * ty; f = initial[3] - db * tx - da * ty
    const score = objective()
    if (score > best) { best = score; winner = [a, b, e, f] }
  }
  ;[a, b, e, f] = winner
  for (const step of [0.01, 0.004, 0.0015, 0.0005]) {
    for (let iteration = 0; iteration < 8; iteration++) {
      let improved = false
      for (const [da, db, de, df] of [[step, 0, 0, 0], [-step, 0, 0, 0], [0, step, 0, 0], [0, -step, 0, 0], [0, 0, step * 200, 0], [0, 0, -step * 200, 0], [0, 0, 0, step * 200], [0, 0, 0, -step * 200]]) {
        const old = [a, b, e, f]
        a += da; b += db; e += de - da * tx + db * ty; f += df - db * tx - da * ty
        const score = objective()
        if (score > best) { best = score; improved = true } else [a, b, e, f] = old
      }
      if (!improved) break
    }
  }
  const transform = make()
  return readIcs3cMultipleChoice(image, transform).alignment === 'verified' ? transform : null
}
