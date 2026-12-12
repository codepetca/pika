import { afterEach, describe, expect, it, vi } from 'vitest'
import { loadPaperScanMetadata } from '@/lib/paper-scan-metadata'

afterEach(() => vi.unstubAllGlobals())
describe('paper scan metadata', () => {
  it('returns a private scan link when available', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue({ ok: true, json: async () => ({ paper_scan: { url: '/private', page_count: 2 } }) }))
    await expect(loadPaperScanMetadata('/metadata')).resolves.toEqual({ url: '/private', page_count: 2 })
  })
  it('leaves ordinary results usable if the scan is unavailable', async () => {
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new Error('offline')))
    await expect(loadPaperScanMetadata('/metadata')).resolves.toBeNull()
  })
})
