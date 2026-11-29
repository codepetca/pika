const entryPath = /^\/attendance\/(?:check-in\/[A-Za-z0-9_-]{80,768}|classroom\/[A-Za-z0-9_-]{43})$/
const pikaRoomPath = /^\/attendance\/room\/([A-Za-z0-9]{16,64})\/scan$/
const baraRoomPath = /^\/rooms\/([A-Za-z0-9]{16,64})\/scan$/

/** QR text is untrusted. Return only canonical, relative Pika attendance paths. */
export function resolveAttendanceScanPath(value: string, pikaOrigin: string, baraOrigin: string | null): string | null {
  if (value.length > 2048) return null
  try {
    const url = new URL(value)
    if (url.username || url.password || url.hash || !['http:', 'https:'].includes(url.protocol)) return null
    const fromPika = url.origin === pikaOrigin
    if (fromPika && !url.search && entryPath.test(url.pathname)) return url.pathname

    // Bara's public room QR can also serve standalone classes. A Pika student
    // opening it from Pika uses the existing Pika room capture and membership checks.
    const roomId = (fromPika ? pikaRoomPath : url.origin === baraOrigin ? baraRoomPath : null)
      ?.exec(url.pathname)?.[1]
    if (!roomId) return null
    if (/^\?proof=[a-f0-9]{64}$|^\?poster=[A-Za-z0-9_-]{40}$/.test(url.search)) {
      return `/attendance/room/${roomId}/scan${url.search}`
    }
  } catch {
    // A non-URL QR is not an attendance entry.
  }
  return null
}

type BrowserQrDetector = {
  detect(source: HTMLVideoElement): Promise<Array<{ rawValue: string }>>
}

type BrowserQrDetectorConstructor = {
  new (options: { formats: string[] }): BrowserQrDetector
  getSupportedFormats(): Promise<string[]>
}

function getBrowserQrDetector() {
  return (globalThis as typeof globalThis & { BarcodeDetector?: BrowserQrDetectorConstructor }).BarcodeDetector
}

export function hasAttendanceScannerSupport() {
  return typeof navigator.mediaDevices?.getUserMedia === 'function' && Boolean(getBrowserQrDetector())
}

export async function createAttendanceQrDecoder(): Promise<(video: HTMLVideoElement) => Promise<string[]>> {
  const Detector = getBrowserQrDetector()
  if (Detector && (await Detector.getSupportedFormats()).includes('qr_code')) {
    const detector = new Detector({ formats: ['qr_code'] })
    return async video => (await detector.detect(video)).map(code => code.rawValue)
  }
  throw new Error('QR detection unavailable')
}
