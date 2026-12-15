// @vitest-environment node
import { readFileSync } from 'node:fs'
import { NextRequest } from 'next/server'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { GET } from '@/app/api/teacher/tests/[id]/paper/scans/[batchId]/booklets/[booklet]/preview/route'
import { ApiError } from '@/lib/api-error'
import { authorizePaperTestActor } from '@/lib/server/paper-test-source'
import { buildPaperPageIndex, buildStudentScanImage } from '@/lib/server/paper-submission-pdf'
import { scanWatermark } from '@/lib/server/paper-scan-watermark'
import { readPaperBubbles } from '@/lib/paper-bubble-read'

const { rpc, sign, download } = vi.hoisted(() => ({ rpc: vi.fn(), sign: vi.fn(), download: vi.fn() }))
vi.mock('@/lib/supabase', () => ({ getServiceRoleClient: () => ({
  rpc, storage: { from: () => ({ createSignedUrl: sign, download }) },
}) }))
vi.mock('@/lib/server/paper-test-source')
vi.mock('@/lib/server/paper-submission-pdf', { spy: true })
vi.mock('@/lib/server/paper-scan-watermark', { spy: true })
vi.mock('@/lib/paper-bubble-read')

const id = '03490000-0000-4000-8000-000000000001'
const batchId = '03490000-0000-4000-8000-000000000002'
const actorId = '03490000-0000-4000-8000-000000000003'
const studentId = '03490000-0000-4000-8000-000000000004'
const questionId = '03490000-0000-4000-8000-000000000005'
const form = 'xz7FOxz6SjzU'
const params = Promise.resolve({ id, batchId, booklet: form + '.1' })
const query = 'studentId=' + studentId + '&version=2&page=1'
function preview(search = query, viewer = '1') {
  return GET(new NextRequest('http://localhost/preview?' + search, {
    headers: { 'X-Pika-Scan-Viewer': viewer },
  }), { params })
}

// Keep the real range validation, visible-code decoder and JPEG renderer.
const pdf = readFileSync('scripts/paper-scan-sim/copier/fixture/simulated.pdf')
const index = buildPaperPageIndex(pdf)
const sha256 = '408fcbfcab70fc3161f0d96d5693e3d12c90b08916b42b8ee817948113c910a7'
const roster = [{ id: studentId, name: 'Mara Bellamy', label: 'Private roster label' }]
const context = { roster, forms: [{ code: form, copies: 2, pageCount: 3 }], batches: [] }
const batch = {
  id: batchId, sha256, version: 2, pageCount: 6, storagePath: id + '/' + sha256 + '/' + batchId + '.pdf',
  createdAt: '2026-12-01T00:00:00Z', updatedAt: '2026-12-01T00:00:00Z',
  pages: [6, 1, 5, 3, 4, 2].map((sheet, i) => ({
    ordinal: i + 1, barcode: 'P1|' + form + '|00' + Math.ceil(sheet / 3) + '|' + ((sheet - 1) % 3 + 1) + '|3', name: null,
  })),
  resolutions: [{ kind: 'student', form, booklet: 1, studentId }], importedBooklets: [],
}
const grid = { version: 2, rows: [{ questionId, x: 90, y: 120, labels: 'ABCD', step: 18 }] }
const range = vi.fn()
const state: { batch?: unknown; context?: unknown; review?: unknown; pages?: unknown } = {}

beforeEach(() => {
  vi.clearAllMocks()
  vi.mocked(authorizePaperTestActor).mockResolvedValue({ actorId, actorMode: 'shared' })
  vi.mocked(readPaperBubbles).mockReturnValue([{ questionId, x: .2, y: .3, dx: .04, dy: 0, r: .01, state: 'single', selectedOption: 2 }])
  state.batch = batch
  state.context = context
  state.review = { data: { imported: false, questions: [] } }
  state.pages = [index.pages[1]]
  rpc.mockImplementation(async (name, args) => {
    if (name === 'paper_scan_intake_v1') return { data: args.p_operation === 'grading_context' ? state.context : state.batch }
    if (name === 'paper_test_booklet_import_v1') return state.review
    if (name === 'paper_scan_page_index_v1') return { data: { size: pdf.length, pages: state.pages } }
    if (name === 'paper_test_grid_v1') return { data: { pageCount: 3, pages: [{ page: 1, grid }] } }
    throw new Error('Unexpected RPC')
  })
  sign.mockResolvedValue({ data: { signedUrl: 'https://storage.invalid/private' } })
  range.mockImplementation(async (_url, { headers }) => {
    const [start, end] = headers.Range.slice(6).split('-').map(Number)
    return new Response(pdf.subarray(start, end + 1), {
      status: 206, headers: { 'content-range': 'bytes ' + start + '-' + end + '/' + pdf.length },
    })
  })
  vi.stubGlobal('fetch', range)
})
afterEach(() => {
  vi.unstubAllGlobals()
  expect(download).not.toHaveBeenCalled()
})

describe('teacher draft marked scan preview', () => {
  it('serves a watermarked JPEG of only the selected shuffled page and emits geometry alone', async () => {
    const response = await preview()
    expect(response.status).toBe(200)
    expect(response.headers.get('content-type')).toBe('image/jpeg')
    expect(response.headers.get('cache-control')).toBe('private, no-store')
    expect(response.headers.get('cross-origin-resource-policy')).toBe('same-origin')
    expect(response.headers.get('x-content-type-options')).toBe('nosniff')
    expect(response.headers.get('location')).toBeNull()
    expect(JSON.parse(response.headers.get('x-pika-grid')!)).toEqual([[questionId, 2000, 3000, 400, 0, 100]])
    expect(new Uint8Array(await response.arrayBuffer()).slice(0, 3)).toEqual(Uint8Array.of(255, 216, 255))
    expect(scanWatermark).toHaveBeenCalledWith(expect.any(Number), expect.any(Number),
      expect.stringMatching(/^Mara Bellamy · \d{4}-\d{2}-\d{2} · [A-F0-9]{8}$/))
    expect(range).toHaveBeenCalledTimes(1)
    expect(rpc).toHaveBeenCalledWith('paper_scan_page_index_v1', {
      p_test_id: id, p_storage_path: batch.storagePath, p_sha256: sha256, p_ordinals: [2],
    })
    expect(rpc).toHaveBeenCalledWith('paper_test_grid_v1', { p_test_id: id, p_form_code: form, p_booklet: 1 })
    expect(rpc.mock.calls.filter(([, args]) => args.p_operation === 'review')).toHaveLength(2)
    expect(rpc).toHaveBeenCalledWith('paper_scan_intake_v1', expect.objectContaining({
      p_actor_id: actorId, p_actor_mode: 'shared', p_test_id: id, p_operation: 'grading_batch', p_input: { batchId },
    }))
  })

  it('denies direct navigation, malformed queries, wrong students and stale reviews before storage', async () => {
    vi.mocked(authorizePaperTestActor).mockRejectedValueOnce(new ApiError(403, 'Forbidden'))
    expect((await preview()).status).toBe(403)
    expect((await preview(query, '')).status).toBe(403)
    for (const invalid of [query + '&page=2', query + '&name=Other', query.slice(0, -7),
      query.replace('page=1', 'page=0'), query.replace('version=2', 'version=2.5')]) {
      expect((await preview(invalid)).status).toBe(400)
    }
    expect((await preview(query.replace(studentId, actorId))).status).toBe(409)
    expect((await preview(query.replace('version=2', 'version=1'))).status).toBe(409)
    expect((await preview(query.replace('page=1', 'page=4'))).status).toBe(404)
    state.batch = { ...batch, resolutions: [] }
    expect((await preview()).status).toBe(409)
    state.batch = { ...batch, importedBooklets: [{ form, booklet: 1, studentId }] }
    expect((await preview()).status).toBe(409)
    state.batch = batch
    state.review = { error: { code: 'PT409', message: 'paper_booklet_already_imported' } }
    expect((await preview()).status).toBe(409)
    expect(sign).not.toHaveBeenCalled()
  })

  it('rejects missing descriptors and never writes an index or falls back to the shared file', async () => {
    for (const missing of [null, [null]]) {
      state.pages = missing
      const response = await preview()
      expect(response.status).toBe(422)
      expect(response.headers.get('cache-control')).toBe('private, no-store')
    }
    expect(sign).not.toHaveBeenCalled()
    expect(rpc.mock.calls.some(([, args]) => 'p_new_index' in args)).toBe(false)
  })

  it('rejects a conflicting visible QR even when review metadata claims a matching page', async () => {
    state.pages = [index.pages[4]]
    const response = await preview()
    expect(response.status).toBe(409)
    expect(response.headers.get('x-pika-grid')).toBeNull()
    expect(readPaperBubbles).not.toHaveBeenCalled()
  })

  it('uses selected-page positions, preserving printed numbers for QR checks across accepted gaps', async () => {
    state.batch = {
      ...batch, pages: batch.pages.map(row => row.ordinal === 2 ? { ...row, barcode: null } : row),
      resolutions: [...batch.resolutions, { kind: 'missing', form, booklet: 1, page: 1 }],
    }
    state.pages = [index.pages[5]]
    const response = await preview()
    expect(response.status).toBe(200)
    expect(response.headers.get('x-pika-grid')).toBeNull()
    expect(buildStudentScanImage).toHaveBeenCalledWith(expect.objectContaining({
      expectedCode: 'P1|' + form + '|001|2|3',
    }), expect.any(String), expect.any(Function))
    expect(rpc).toHaveBeenCalledWith('paper_scan_page_index_v1', expect.objectContaining({ p_ordinals: [6] }))
    expect(readPaperBubbles).not.toHaveBeenCalled()
  })

  it.each([
    ['role revoked', () => vi.mocked(authorizePaperTestActor).mockRejectedValueOnce(new ApiError(403, 'Forbidden')), 403],
    ['new actor', () => vi.mocked(authorizePaperTestActor).mockResolvedValueOnce({ actorId: studentId, actorMode: 'shared' }), 409],
    ['roster changed', () => { state.context = { ...context, roster: [{ id: studentId, name: 'New Name' }] } }, 409],
    ['version changed', () => { state.batch = { ...batch, version: 3 } }, 409],
    ['student removed', () => { state.context = { ...context, roster: [] } }, 409],
    ['another upload imported', () => { state.review = { data: { imported: true } } }, 409],
    ['selection changed', () => {
      state.batch = { ...batch, pages: batch.pages.map((row, i) => ({
        ...row, barcode: batch.pages[i === 1 ? 4 : i === 4 ? 1 : i].barcode,
      })) }
    }, 409],
  ] as const)('withholds pixels if %s during rendering', async (_reason, change, status) => {
    vi.mocked(buildStudentScanImage).mockImplementationOnce(async () => {
      change()
      return Uint8Array.of(255, 216, 255)
    })
    const response = await preview()
    expect(response.status).toBe(status)
    expect(response.headers.get('content-type')).toContain('application/json')
    expect(response.headers.get('cache-control')).toBe('private, no-store')
    expect(response.headers.get('x-pika-grid')).toBeNull()
  })
})
