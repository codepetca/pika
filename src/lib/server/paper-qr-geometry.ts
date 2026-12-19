import { createHash } from 'node:crypto'
import { readCompactPaperQr, type PaperScanPixels, type PaperScanQrCorners } from '@/lib/paper-scan-qr'

// Repeated questions on one page can arrive in separate requests. Keep only
// geometry for successful decodes in this process, never pixels or identifiers.
const MAX_PAGES = 128
const REUSE_MS = 5 * 60_000
const geometry = new Map<string, { turns: number; corners: PaperScanQrCorners; expires: number }>()

// A recovered symbol must never count as a direct read for overlays or orientation.
export function paperQrGeometryKey(mode: 'direct' | 'recovered', pixels: PaperScanPixels, expected: string) {
  return createHash('sha256')
    .update(JSON.stringify([mode, pixels.width, pixels.height, expected]))
    .update(pixels.data)
    .digest('hex')
}

export function getPaperQrGeometry(digest: string) {
  const saved = geometry.get(digest)
  if (saved && saved.expires > performance.now()) {
    return { turns: saved.turns, corners: structuredClone(saved.corners) }
  }
}

export function rememberPaperQrGeometry(digest: string, turns: number, corners: PaperScanQrCorners) {
  geometry.delete(digest)
  if (geometry.size >= MAX_PAGES) geometry.delete(geometry.keys().next().value!)
  geometry.set(digest, { turns, corners: structuredClone(corners), expires: performance.now() + REUSE_MS })
}

export async function readExpectedPaperQr(pixels: PaperScanPixels, expected: string) {
  const digest = paperQrGeometryKey('direct', pixels, expected)
  const saved = getPaperQrGeometry(digest)
  if (saved) return { barcode: expected, ...saved }

  const qr = await readCompactPaperQr(pixels)
  if (qr && qr !== 'unresolved' && qr.barcode === expected) {
    rememberPaperQrGeometry(digest, qr.turns, qr.corners)
  }
  return qr
}
