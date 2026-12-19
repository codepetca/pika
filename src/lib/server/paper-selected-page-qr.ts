import { readCompactPaperQr, type PaperScanPixels, type PaperScanQrCorners } from '@/lib/paper-scan-qr'
import { getPaperQrGeometry, paperQrGeometryKey, rememberPaperQrGeometry } from '@/lib/server/paper-qr-geometry'
import type { PaperQrObservation } from '@/lib/paper-scan-read'

// jsQR thresholds in 8-pixel blocks. Try the other horizontal origins on
// upright, ordinary-resolution Letter scans only. Use full pages so every
// pass retains the decoder's duplicate-symbol and geometry checks.
export async function recoverSelectedPageQr(pixels: PaperScanPixels, expected: string): Promise<PaperQrObservation | 'conflict' | undefined> {
  const { width, height, data } = pixels
  if (width < 612 || height < 792 || width * height > 4_000_000 || Math.abs((width / 612) / (height / 792) - 1) > 0.013) return
  const digest = paperQrGeometryKey('recovered', pixels, expected)
  const saved = getPaperQrGeometry(digest)
  if (saved) return { barcode: expected, corners: saved.corners, pixels }

  const stride = width + 8
  const padded = new Uint8Array(stride * height)
  const scan = (source: Uint8Array, shift: number) => {
    padded.fill(255)
    for (let y = 0; y < height; y++) {
      padded.set(source.subarray(y * width, (y + 1) * width), y * stride + shift)
    }
    return readCompactPaperQr({ width: stride, height, data: padded })
  }
  let recovered: PaperScanQrCorners | undefined
  const missed = [0]
  for (let shift = 1; shift < 8; shift++) {
    const qr = await scan(data, shift)
    if (!qr) {
      missed.push(shift)
      continue
    }
    if (qr === 'unresolved' || qr.turns !== 0 || qr.barcode !== expected) return 'conflict'
    // Never choose between different locations, even for the same payload.
    for (const key of Object.keys(qr.corners) as (keyof PaperScanQrCorners)[]) {
      const point = qr.corners[key]
      point.x -= shift
      if (recovered && Math.hypot(point.x - recovered[key].x, point.y - recovered[key].y) > 2) return 'conflict'
    }
    recovered ??= qr.corners
  }
  if (!recovered) return
  // Successful scans already mask and recheck. On a missed pass, the first
  // finder pattern can hide another QR readable only at that origin.
  const points = Object.values(recovered)
  const xs = points.map(p => p.x), ys = points.map(p => p.y)
  const left = Math.max(0, Math.floor(Math.min(...xs)) - 3)
  const right = Math.min(width, Math.ceil(Math.max(...xs)) + 3)
  const top = Math.max(0, Math.floor(Math.min(...ys)) - 3)
  const bottom = Math.min(height, Math.ceil(Math.max(...ys)) + 3)
  const masked = new Uint8Array(data)
  for (let y = top; y < bottom; y++) masked.fill(255, y * width + left, y * width + right)
  for (const shift of missed) if (await scan(masked, shift)) return 'conflict'
  // Save only after every origin and masked duplicate check succeeded.
  rememberPaperQrGeometry(digest, 0, recovered)
  // The cropper checks the unpadded corners against the issued layout.
  return { barcode: expected, corners: recovered, pixels }
}
