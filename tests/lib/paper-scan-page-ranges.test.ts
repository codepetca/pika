// @vitest-environment node
import { createHash } from 'node:crypto'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { loadPaperPageRanges } from '@/lib/server/paper-scan-page-ranges'
import { buildPaperPageIndex } from '@/lib/server/paper-submission-pdf'
import type { PaperPageRange } from '@/lib/validations/paper-page-index'

vi.mock('@/lib/server/paper-submission-pdf', () => ({buildPaperPageIndex: vi.fn()}))

const page: PaperPageRange = {offset: 9, length: 2, width: 2, height: 1, turns: 0, sha256: 'a'.repeat(64),
  bits: 8, color: 'DeviceGray', filter: null, inverted: false, predictor: null}
function fixture() {
  const data = new Uint8Array(64)
  const rpc = vi.fn().mockResolvedValue({data: {size: data.length, pages: [page]}})
  const download = vi.fn().mockResolvedValue({data: new Blob([data])})
  const sign = vi.fn().mockResolvedValue({data: {signedUrl: 'https://storage.invalid/private'}})
  const source = {supabase: {rpc, storage: {from: () => ({download, createSignedUrl: sign})}} as never,
    testId: 'synthetic', storagePath: 'private-batch', sha256: createHash('sha256').update(data).digest('hex')}
  return {source, data, rpc, download, sign}
}

afterEach(() => { vi.unstubAllGlobals(); vi.clearAllMocks() })

describe('private scan range delivery', () => {
  it('reads only the selected bytes of an indexed batch, retaining the private URL server-side', async () => {
    const { source, download } = fixture()
    const fetchRange = vi.fn().mockResolvedValue(new Response(Uint8Array.of(4,5), {status: 206,
      headers: {'content-range': 'bytes 9-10/64', 'content-length': '2'}}))
    vi.stubGlobal('fetch',fetchRange)
    const { pages, readRange } = await loadPaperPageRanges(source, [2])
    expect(pages).toEqual([page])
    expect(await readRange(page)).toEqual(Uint8Array.of(4,5))
    expect(fetchRange.mock.calls[0][1].headers.Range).toBe('bytes=9-10')
    expect(download).not.toHaveBeenCalled()
  })
  it.each([[200,''],[206,'bytes 8-9/64'],[206,'bytes 9-10/640']])('rejects an ignored or mismatched Range (%i, %s)',async (status,contentRange) => {
    const { source, download } = fixture()
    const response = new Response(Uint8Array.of(4,5), {status,headers:{'content-range':contentRange,'content-length':'2'}})
    const cancel = vi.spyOn(response.body!, 'cancel')
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(response))
    const {readRange} = await loadPaperPageRanges(source,[1])
    await expect(readRange(page)).rejects.toMatchObject({statusCode:503})
    expect(cancel).toHaveBeenCalled()
    expect(download).not.toHaveBeenCalled()
  })
  it.each([1, 2, 3])('bounds a chunked range of %i bytes without trusting Content-Length', async length => {
    const { source } = fixture()
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response(new Uint8Array(length), {
      status: 206, headers: { 'content-range': 'bytes 9-10/64' },
    })))
    const { readRange } = await loadPaperPageRanges(source, [1])
    if (length === page.length) expect(await readRange(page)).toHaveLength(length)
    else await expect(readRange(page)).rejects.toMatchObject({statusCode:503})
  })
  it('indexes a legacy batch once, uses its verified bytes immediately, and skips a second download',async () => {
    const { source, data, rpc, download, sign } = fixture()
    rpc.mockResolvedValueOnce({data: {size: data.length, pages: null}})
    vi.mocked(buildPaperPageIndex).mockReturnValue({version:1,sourceSize:data.length,pages:[page]})
    const first = await loadPaperPageRanges(source,[1])
    expect(await first.readRange(page)).toEqual(data.slice(9,11))
    expect(sign).not.toHaveBeenCalled()
    expect(rpc.mock.calls[1][1].p_new_index).toEqual([page])
    const second = await loadPaperPageRanges(source,[1])
    expect(sign).not.toHaveBeenCalled()
    vi.stubGlobal('fetch', vi.fn(async () => new Response(data.slice(9,11), {
      status: 206, headers: { 'content-range': 'bytes 9-10/64' },
    })))
    const reads = await Promise.all([second.readRange(page), second.readRange(page)])
    expect(reads).toEqual([data.slice(9,11), data.slice(9,11)])
    expect(download).toHaveBeenCalledTimes(1)
    expect(sign).toHaveBeenCalledTimes(1)
  })
  it('fails closed before fetching when the private URL is unavailable', async () => {
    const { source, sign } = fixture()
    sign.mockResolvedValueOnce({ data: null, error: new Error('unavailable') })
    vi.stubGlobal('fetch', vi.fn())
    const { readRange } = await loadPaperPageRanges(source, [1])
    await expect(readRange(page)).rejects.toMatchObject({ statusCode: 503 })
    expect(fetch).not.toHaveBeenCalled()
  })
  it('rejects a changed legacy source before indexing or reading pages',async () => {
    const { source, data, rpc } = fixture()
    rpc.mockResolvedValueOnce({data:{size:data.length,pages:null}})
    await expect(loadPaperPageRanges({...source,sha256:'0'.repeat(64)},[1])).rejects.toMatchObject({statusCode:409})
    expect(buildPaperPageIndex).not.toHaveBeenCalled()
  })
})
