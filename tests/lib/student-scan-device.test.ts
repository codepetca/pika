import { describe, expect, it } from 'vitest'
import { isDesktopScanBrowser, isDesktopReviewRequest } from '@/lib/student-scan-device'

describe('desktop eligibility for detailed paper review', () => {
  const linux = 'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/119.0.0.0 Safari/537.36'
  it('does not advertise desktop review for touch tablets reporting Linux or macOS', () => {
    expect(isDesktopScanBrowser(linux, 1)).toBe(false)
    expect(isDesktopScanBrowser(linux, 5)).toBe(false)
    expect(isDesktopScanBrowser('Mozilla/5.0 (Macintosh; Intel Mac OS X)', 5)).toBe(false)
    expect(isDesktopScanBrowser('Mozilla/5.0 (Linux; Android 10; K)', 0)).toBe(false)
  })
  it('retains desktop and touch Chromebook access', () => {
    expect(isDesktopScanBrowser(linux, 0)).toBe(true)
    expect(isDesktopScanBrowser('Mozilla/5.0 (X11; CrOS x86_64 1234)', 5)).toBe(true)
    expect(isDesktopScanBrowser('Mozilla/5.0 (Windows NT 10.0; Win64; x64)', 5)).toBe(true)
  })
  it('requires the desktop signal and rejects explicit tablet hints', () => {
    const headers = new Headers({ 'user-agent': linux, 'sec-ch-ua-platform': '"Linux"', 'sec-ch-ua-mobile': '?0' })
    expect(isDesktopReviewRequest(headers)).toBe(false)
    headers.set('x-pika-scan-viewer', '1')
    expect(isDesktopReviewRequest(headers)).toBe(true)
    headers.set('sec-ch-ua-form-factors', '"Tablet"')
    expect(isDesktopReviewRequest(headers)).toBe(false)
  })
})
