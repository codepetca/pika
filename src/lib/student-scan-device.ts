// A sharing deterrent, independent of authorization. Browser-reported device
// hints can be spoofed, and iPadOS may identify as a desktop Mac.
export function isDesktopScanBrowser(userAgent: string, maxTouchPoints = 0) {
  if (/mobile|android|iphone|ipad|ipod|tablet|kindle|silk\/|windows phone/i.test(userAgent)) return false
  // Chrome on large Android tablets can report desktop Linux by default.
  // Keep touch Chromebooks and Windows laptops eligible.
  if (maxTouchPoints > 0 && /Macintosh|Linux|X11/i.test(userAgent) && !/CrOS/i.test(userAgent)) return false
  return /Windows NT|Macintosh|CrOS|X11|Linux (x86_64|i686)/i.test(userAgent)
}

export function isDesktopReviewRequest(headers: Headers) {
  const site = headers.get('sec-fetch-site')
  const destination = headers.get('sec-fetch-dest')
  return headers.get('x-pika-scan-viewer') === '1' &&
    (!site || site === 'same-origin') && (!destination || destination === 'empty') &&
    headers.get('sec-ch-ua-mobile') !== '?1' &&
    !/tablet|mobile/i.test(headers.get('sec-ch-ua-form-factors') ?? '') &&
    !/android|ios|ipados/i.test(headers.get('sec-ch-ua-platform') ?? '') &&
    isDesktopScanBrowser(headers.get('user-agent') ?? '')
}
