import { afterEach, describe, expect, it, vi } from 'vitest'
import { confirmOnlineOnly, loadPaperScanMetadata } from '@/lib/paper-scan-metadata'

afterEach(() => vi.unstubAllGlobals())
describe('paper scan metadata', () => {
  it('returns a private scan link when available', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue({ ok: true, json: async () => ({ paper_scan: { url: '/private', page_count: 2 } }) }))
    await expect(loadPaperScanMetadata('/metadata')).resolves.toEqual({ url: '/private', page_count: 2 })
  })
  it('distinguishes absent teacher scans from failed or malformed metadata', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValueOnce(Response.json({ paper_scan: null }))
      .mockResolvedValueOnce(new Response(null, { status: 503 })).mockResolvedValueOnce(Response.json({})))
    await expect(loadPaperScanMetadata('/metadata', true)).resolves.toBeNull()
    await expect(loadPaperScanMetadata('/metadata', true)).rejects.toThrow()
    await expect(loadPaperScanMetadata('/metadata', true)).rejects.toThrow()
  })
  it('requires fresh confirmation before falling back to online-only wording', async () => {
    const fetch = vi.fn().mockResolvedValueOnce(Response.json({ has_paper: false }))
      .mockResolvedValueOnce(Response.json({ has_paper: true })).mockResolvedValueOnce(new Response(null, { status: 503 }))
    vi.stubGlobal('fetch', fetch)
    await expect(confirmOnlineOnly('test')).resolves.toBe(true)
    await expect(confirmOnlineOnly('test')).resolves.toBe(false)
    await expect(confirmOnlineOnly('test')).resolves.toBe(false)
    expect(fetch).toHaveBeenCalledWith('/api/teacher/tests/test/paper/review', { cache: 'no-store' })
  })
  it('leaves ordinary results usable if the scan is unavailable', async () => {
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new Error('offline')))
    await expect(loadPaperScanMetadata('/metadata')).resolves.toBeNull()
  })
})
