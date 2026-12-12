export interface PaperScanPixels { width: number; height: number; data: Uint8Array }
interface Point { x: number; y: number }
export interface PaperScanQrCorners { topLeft: Point; topRight: Point; bottomLeft: Point; bottomRight: Point }
type CompactQr = { barcode: string; turns: number; corners: PaperScanQrCorners }
const BASE64URL = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_'

/** Compact schema 1 packs the existing 72-bit form ID and three decimal fields. */
export function decodeCompactPaperQr(value: string): string | null {
  if (value.length !== 32 || !/^1[0-9]{31}$/.test(value)) return null
  let form = BigInt(value.slice(1, 23))
  if (form >= (BigInt(1) << BigInt(72))) return null
  let formCode = ''
  for (let i = 0; i < 12; i++) {
    formCode = BASE64URL[Number(form & BigInt(63))] + formCode
    form >>= BigInt(6)
  }
  const booklet = value.slice(23, 26)
  const page = Number(value.slice(26, 29)), count = Number(value.slice(29, 32))
  if (booklet === '000' || page < 1 || page > count) return null
  return `P1|${formCode}|${booklet}|${page}|${count}`
}

function rotatedSize({ width, height }: PaperScanPixels, turns: number) {
  return turns % 2 ? { width: height, height: width } : { width, height }
}

function rotatePoint({ x, y }: Point, { width, height }: PaperScanPixels, turns: number): Point {
  if (turns === 1) return { x: height - 1 - y, y: x }
  if (turns === 2) return { x: width - 1 - x, y: height - 1 - y }
  if (turns === 3) return { x: y, y: width - 1 - x }
  return { x, y }
}

export function orientPaperScanPixels(pixels: PaperScanPixels, turns: number): PaperScanPixels {
  if (!turns) return pixels
  const { width, height } = rotatedSize(pixels, turns)
  const data = new Uint8Array(pixels.data.length)
  for (let y = 0; y < pixels.height; y++) {
    for (let x = 0; x < pixels.width; x++) {
      const point = rotatePoint({ x, y }, pixels, turns)
      data[point.y * width + point.x] = pixels.data[y * pixels.width + x]
    }
  }
  return { width, height, data }
}

function readGeometry(pixels: PaperScanPixels, corners: PaperScanQrCorners) {
  const upper = { x: corners.topRight.x - corners.topLeft.x, y: corners.topRight.y - corners.topLeft.y }
  const left = { x: corners.bottomLeft.x - corners.topLeft.x, y: corners.bottomLeft.y - corners.topLeft.y }
  // A mirrored QR can be decoded by jsQR. It cannot establish the page axes.
  if (upper.x * left.y - upper.y * left.x <= 0) return null
  const quarter = Math.round(Math.atan2(upper.y, upper.x) / (Math.PI / 2))
  const turns = (4 - quarter) % 4
  const oriented = {
    topLeft: rotatePoint(corners.topLeft, pixels, turns),
    topRight: rotatePoint(corners.topRight, pixels, turns),
    bottomLeft: rotatePoint(corners.bottomLeft, pixels, turns),
    bottomRight: rotatePoint(corners.bottomRight, pixels, turns),
  }
  const { width, height } = rotatedSize(pixels, turns)
  const points = Object.values(oriented)
  const xs = points.map(point => point.x / width), ys = points.map(point => point.y / height)
  const sides = [
    [oriented.topLeft, oriented.topRight], [oriented.bottomLeft, oriented.bottomRight],
    [oriented.topLeft, oriented.bottomLeft], [oriented.topRight, oriented.bottomRight],
  ].map(([from, to]) => Math.hypot(to.x - from.x, to.y - from.y) / width)
  const shortest = Math.min(...sides), longest = Math.max(...sides)
  // The compact Letter layout has one square in the upper-right header.
  if (!points.every(point => Number.isFinite(point.x) && Number.isFinite(point.y)) ||
      width / height < .73 || width / height > .82 ||
      Math.min(...xs) < .80 || Math.max(...xs) > .96 ||
      Math.min(...ys) < .015 || Math.max(...ys) > .125 ||
      shortest < .025 || longest > .08 || shortest / longest < .75 ||
      Math.abs(oriented.topRight.y - oriented.topLeft.y) > .25 * (oriented.topRight.x - oriented.topLeft.x) ||
      Math.abs(oriented.bottomLeft.x - oriented.topLeft.x) > .25 * (oriented.bottomLeft.y - oriented.topLeft.y)) return null
  return { turns, corners: oriented }
}

/** A decoded but unsupported or conflicting symbol is different from no QR. */
export async function readCompactPaperQr(pixels: PaperScanPixels): Promise<CompactQr | 'unresolved' | null> {
  const { default: jsQR } = await import('jsqr')
  const { width, height, data } = pixels
  const rgba = new Uint8ClampedArray(data.length * 4)
  for (let i = 0; i < data.length; i++) {
    const at = i * 4
    rgba[at] = rgba[at + 1] = rgba[at + 2] = data[i]
    rgba[at + 3] = 255
  }
  // Compact paper codes use dark ink on light paper.
  const scan = () => jsQR(rgba, width, height, { inversionAttempts: 'dontInvert' })
  const found = scan()
  if (!found) return null
  const barcode = decodeCompactPaperQr(found.data)
  if (!barcode) return 'unresolved'
  const { topLeftCorner, topRightCorner, bottomLeftCorner, bottomRightCorner } = found.location
  const corners = { topLeft: topLeftCorner, topRight: topRightCorner, bottomLeft: bottomLeftCorner, bottomRight: bottomRightCorner }
  const geometry = readGeometry(pixels, corners)
  if (!geometry) return 'unresolved'
  // jsQR returns one result. Mask that symbol, then check for a second.
  const xs = Object.values(corners).map(point => point.x), ys = Object.values(corners).map(point => point.y)
  const fromX = Math.max(0, Math.floor(Math.min(...xs)) - 3), toX = Math.min(width, Math.ceil(Math.max(...xs)) + 3)
  const fromY = Math.max(0, Math.floor(Math.min(...ys)) - 3), toY = Math.min(height, Math.ceil(Math.max(...ys)) + 3)
  for (let y = fromY; y < toY; y++) rgba.fill(255, 4 * (y * width + fromX), 4 * (y * width + toX))
  if (scan()) return 'unresolved'
  return { barcode, ...geometry }
}
