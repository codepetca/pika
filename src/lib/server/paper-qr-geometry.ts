import { createHash } from 'node:crypto'
import { readCompactPaperQr, type PaperScanPixels, type PaperScanQrCorners } from '@/lib/paper-scan-qr'

// Repeated questions on one page can arrive in separate requests. Keep only
// geometry for successful decodes in this process, never pixels or identifiers.
const MAX_PAGES = 128
const REUSE_MS = 5 * 60_000
const geometry = new Map<string, { turns: number; corners: PaperScanQrCorners; expires: number }>()

export async function readExpectedPaperQr(pixels: PaperScanPixels, expected: string) {
  const digest = createHash('sha256')
    .update(JSON.stringify([pixels.width, pixels.height, expected]))
    .update(pixels.data)
    .digest('hex')
  const saved = geometry.get(digest)
  if (saved && saved.expires > performance.now()) {
    return { barcode: expected, turns: saved.turns, corners: structuredClone(saved.corners) }
  }

  const qr = await readCompactPaperQr(pixels)
  if (qr && qr !== 'unresolved' && qr.barcode === expected) {
    geometry.delete(digest)
    if (geometry.size >= MAX_PAGES) geometry.delete(geometry.keys().next().value!)
    geometry.set(digest, {
      turns: qr.turns, corners: structuredClone(qr.corners), expires: performance.now() + REUSE_MS,
    })
  }
  return qr
}
