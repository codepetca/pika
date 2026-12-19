import { createHash } from 'node:crypto'
import { z } from 'zod'
import { ApiError } from '@/lib/api-error'
import { PAPER_SCAN_MAX_BYTES, PAPER_SCAN_MAX_PAGES } from '@/lib/paper-scan'
import { PAPER_SCAN_BUCKET, type PaperScanAccess } from '@/lib/server/paper-scan-store'
import { buildPaperPageIndex } from '@/lib/server/paper-submission-pdf'
import { paperPageRangeSchema, type PaperPageRange } from '@/lib/validations/paper-page-index'

type Source = Pick<PaperScanAccess, 'supabase' | 'testId'> & { storagePath: string; sha256: string }
const selectionSchema = z.object({
  size: z.number().int().positive().max(PAPER_SCAN_MAX_BYTES),
  pages: z.array(paperPageRangeSchema.nullable()).max(PAPER_SCAN_MAX_PAGES).nullable(),
}).strict()

async function selectPages(source: Source, ordinals: number[], newIndex?: (PaperPageRange | null)[]) {
  const { data, error } = await source.supabase.rpc('paper_scan_page_index_v1', {
    p_test_id: source.testId, p_storage_path: source.storagePath, p_sha256: source.sha256,
    p_ordinals: ordinals, ...(newIndex ? { p_new_index: newIndex } : {}),
  })
  if (error?.code === 'PT409') throw new ApiError(409, 'Scan access changed. Reopen the booklet.')
  const result = selectionSchema.safeParse(data)
  if (error || !result.success || (result.data.pages && result.data.pages.length !== ordinals.length)) {
    throw new ApiError(503, 'The scan page index is unavailable.')
  }
  return result.data
}

/** Called only with the exact bytes that passed intake's whole-object SHA check. */
export async function storeVerifiedPaperPageIndex(source: Source, bytes: Uint8Array) {
  await selectPages(source, [], buildPaperPageIndex(bytes).pages)
}

function unavailable() {
  return new ApiError(503, 'Could not read the selected scan page. Please try again.')
}

export async function loadPaperPageRanges(source: Source, ordinals: number[], options?: { indexedOnly: boolean }) {
  let selection = await selectPages(source, ordinals)
  // Draft previews are read-only. Never backfill an index or fetch a whole
  // classroom PDF for a request scoped to a single indexed page.
  if (options?.indexedOnly && (!selection.pages || selection.pages.some(page => !page))) {
    throw new ApiError(422, 'This scan page is unavailable for preview.')
  }
  const bucket = source.supabase.storage.from(PAPER_SCAN_BUCKET)
  let verifiedBytes: Uint8Array | undefined
  async function readVerifiedSource() {
    if (verifiedBytes) return verifiedBytes
    const { data, error } = await bucket.download(source.storagePath)
    if (error || !data || data.size !== selection.size) throw unavailable()
    const bytes = new Uint8Array(await data.arrayBuffer())
    if (createHash('sha256').update(bytes).digest('hex') !== source.sha256) {
      throw new ApiError(409, 'The stored scan differs from the confirmed booklet.')
    }
    verifiedBytes = bytes
    return bytes
  }
  if (!selection.pages) {
    // Older batches acquire a write-once index on first use.
    const index = buildPaperPageIndex(await readVerifiedSource())
    selection = await selectPages(source, ordinals, index.pages)
  }
  if (!selection.pages) throw unavailable()
  if (verifiedBytes || selection.pages.some(page => !page)) {
    // New imports reject unsupported descriptors. An already-confirmed historical
    // scan can use the original strict pixel renderer with the verified source.
    const readRange = async (page: PaperPageRange) =>
      (await readVerifiedSource()).subarray(page.offset, page.offset + page.length)
    return { pages: selection.pages, readRange, readVerifiedSource }
  }
  // A neighboring answer may already have its verified raster. Still validate
  // the index above, but sign only if this selection actually reads bytes.
  const path = source.storagePath
  async function sign() {
    const { data, error } = await bucket.createSignedUrl(path, 300)
    if (error || !data?.signedUrl) throw unavailable()
    return data.signedUrl
  }
  let pendingUrl: Promise<string> | undefined
  // This server-only URL permits ranges on the original private object. Never
  // return it to a student. The codec verifies the SHA of every selected range.
  async function readRange(page: PaperPageRange) {
    const end = page.offset + page.length - 1
    if (end >= selection.size) throw unavailable()
    pendingUrl ??= sign()
    const response = await fetch(await pendingUrl, {
      headers: { Range: `bytes=${page.offset}-${end}`, 'Accept-Encoding': 'identity' },
      cache: 'no-store', redirect: 'error',
    }).catch(() => { throw unavailable() })
    const length = response.headers.get('content-length')
    if (!response.body || response.status !== 206 || response.headers.get('content-range') !== `bytes ${page.offset}-${end}/${selection.size}`
        || (length !== null && Number(length) !== page.length)) {
      await response.body?.cancel()
      throw unavailable()
    }
    const reader = response.body.getReader()
    const bytes = new Uint8Array(page.length)
    let offset = 0
    try {
      for (;;) {
        const { done, value } = await reader.read()
        if (done) break
        if (value.length > bytes.length - offset) {
          await reader.cancel()
          throw unavailable()
        }
        bytes.set(value, offset)
        offset += value.length
      }
    } finally {
      reader.releaseLock()
    }
    if (offset !== bytes.length) throw unavailable()
    return bytes
  }
  return { pages: selection.pages, readRange, readVerifiedSource }
}
