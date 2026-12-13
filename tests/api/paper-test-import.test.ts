import { NextRequest } from 'next/server'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { GET, POST } from '@/app/api/teacher/tests/[id]/paper/scans/[batchId]/booklets/[booklet]/import/route'
import { authorizePaperTestActor } from '@/lib/server/paper-test-source'
import { getPaperScanBatch, getPaperScanContext, PAPER_SCAN_BUCKET } from '@/lib/server/paper-scan-store'
import { validateIndexedPaperPages } from '@/lib/server/paper-submission-pdf'
import { loadPaperPageRanges } from '@/lib/server/paper-scan-page-ranges'
import { readBookletSuggestions } from '@/lib/server/paper-grid-read'
import { ApiError } from '@/lib/api-error'

const { rpc, download } = vi.hoisted(() => ({ rpc: vi.fn(), download: vi.fn() }))
vi.mock('@/lib/supabase', () => ({ getServiceRoleClient: () => ({ rpc, storage: { from: () => ({ download }) } }) }))
vi.mock('@/lib/server/paper-test-source')
vi.mock('@/lib/server/paper-scan-store', async importOriginal => ({
  ...await importOriginal<typeof import('@/lib/server/paper-scan-store')>(),
  getPaperScanBatch: vi.fn(),
  getPaperScanContext: vi.fn(),
}))
vi.mock('@/lib/server/paper-grid-read', async importOriginal => ({
  ...await importOriginal<typeof import('@/lib/server/paper-grid-read')>(),
  readBookletSuggestions: vi.fn(),
}))
vi.mock('@/lib/server/paper-submission-pdf')
vi.mock('@/lib/server/paper-scan-page-ranges')

const id = '03410000-0000-4000-8000-000000000001'
const batchId = '03410000-0000-4000-8000-000000000002'
const actorId = '03410000-0000-4000-8000-000000000003'
const studentId = '03410000-0000-4000-8000-000000000004'
const otherStudentId = '03410000-0000-4000-8000-000000000009'
const questionId = '03410000-0000-4000-8000-000000000005'
const attemptId = '03410000-0000-4000-8000-000000000006'
const form = 'PRINTFORM001'
const context = { params: Promise.resolve({ id, batchId, booklet: form + '.1' }) }
const url = 'http://localhost/api/teacher/tests/' + id + '/paper/scans/' + batchId + '/booklets/' + form + '.1/import'
const outcome = { studentId, attemptId, alreadyImported: false }
const roster = [{ id: studentId, name: 'Synthetic Learner' }]
const storagePath = id + '/' + 'd'.repeat(64) + '/' + batchId + '.pdf'
const batch = {
  id: batchId, version: 1, sha256: 'd'.repeat(64), storagePath, pageCount: 3, createdAt: '', updatedAt: '',
  pages: [
    { ordinal: 1, barcode: 'P1|' + form + '|001|2|2', name: 'Synthetic Learner' },
    { ordinal: 2, barcode: 'P1|' + form + '|002|1|2', name: null },
    { ordinal: 3, barcode: 'P1|' + form + '|001|1|2', name: 'Synthetic Learner' },
  ],
  resolutions: [],
}
const answer = { questionId, selectedOption: 0 }
const request = (body: unknown) => new NextRequest(url, { method: 'POST', body: JSON.stringify(body) })

beforeEach(() => {
  vi.resetAllMocks()
  vi.mocked(readBookletSuggestions).mockResolvedValue(new Map())
  vi.mocked(authorizePaperTestActor).mockResolvedValue({ actorId, actorMode: 'existing' })
  vi.mocked(getPaperScanBatch).mockResolvedValue(batch)
  vi.mocked(getPaperScanContext).mockResolvedValue({ roster, forms: [{ code: form, copies: 2, pageCount: 2 }], batches: [] })
  rpc.mockResolvedValue({ data: outcome, error: null })
  vi.mocked(loadPaperPageRanges).mockResolvedValue({ pages: [], readRange: vi.fn(), readVerifiedSource: vi.fn() })
})

describe('paper booklet import API', () => {
  it('resolves the current owner before touching an incoming payload', async () => {
    vi.mocked(authorizePaperTestActor).mockRejectedValue(new ApiError(403, 'Forbidden'))
    expect((await POST(request({ actorId }), context)).status).toBe(403)
    expect(getPaperScanBatch).not.toHaveBeenCalled()
    expect(rpc).not.toHaveBeenCalled()
  })

  it('rejects client-supplied evidence, grades without a known identity, and repeated question ids', async () => {
    for (const body of [
      { version: 1, answers: [answer] },
      { version: 1, answers: [{ score: 1 }], studentId },
      { version: 1, answers: [answer, answer], studentId },
      { version: 1, answers: [answer], pageOrdinals: [2], studentId },
    ]) {
      expect((await POST(request(body), context)).status).toBe(400)
    }
    expect(rpc).not.toHaveBeenCalled()
    expect(loadPaperPageRanges).not.toHaveBeenCalled()
  })

  it('sends server-resolved student and page evidence in printed order', async () => {
    const response = await POST(request({ version: 1, answers: [answer], studentId }), context)
    expect(response.status).toBe(200)
    expect(response.headers.get('cache-control')).toBe('private, no-store')
    expect(await response.json()).toEqual(outcome)
    expect(loadPaperPageRanges).toHaveBeenCalledWith(expect.objectContaining({ storagePath, testId: id, sha256: batch.sha256 }), [3, 1])
    expect(PAPER_SCAN_BUCKET).toBe('paper-test-scans')
    expect(validateIndexedPaperPages).toHaveBeenCalledWith([], expect.any(Function), [
      `P1|${form}|001|1|2`, `P1|${form}|001|2|2`,
    ])
    expect(rpc).toHaveBeenCalledWith('paper_test_booklet_import_v1', {
      p_actor_id: actorId, p_actor_mode: 'existing', p_test_id: id, p_batch_id: batchId, p_form_code: form,
      p_booklet: 1, p_operation: 'import',
      p_input: {
        studentId, version: 1,
        answers: [{ ...answer, score: null, feedback: null, responseText: null }],
        witness: { studentId, pageOrdinals: [3, 1], roster },
      },
    })
  })

  it('checks that answers can be returned before attempting a durable save', async () => {
    vi.mocked(validateIndexedPaperPages).mockRejectedValue(new ApiError(422, 'Page requires a flattened scan.'))
    const response = await POST(request({ version: 1, answers: [answer], studentId }), context)
    expect(response.status).toBe(422)
    expect(JSON.stringify(await response.json())).not.toContain('unsupported contents')
    expect(rpc).not.toHaveBeenCalled()
  })

  it('lets the transaction verify an unchanged retry after other booklet decisions', async () => {
    vi.mocked(getPaperScanBatch).mockResolvedValue({
      ...batch, version: 3, importedBooklets: [{ form, booklet: 1, studentId }],
    })
    rpc.mockResolvedValue({ data: { ...outcome, alreadyImported: true }, error: null })
    const response = await POST(request({ version: 1, answers: [answer], studentId }), context)
    expect(await response.json()).toEqual({ ...outcome, alreadyImported: true })
    expect(loadPaperPageRanges).not.toHaveBeenCalled()
    expect(rpc.mock.calls[0][1].p_input.witness).toBeNull()
  })

  it('never constructs a new binding from an unresolved booklet', async () => {
    vi.mocked(getPaperScanContext).mockResolvedValue({ roster: [], forms: [{ code: form, copies: 2, pageCount: 2 }], batches: [] })
    rpc.mockResolvedValue({ data: null, error: { code: 'PT409', message: 'paper_booklet_unresolved' } })
    const response = await POST(request({ version: 1, answers: [answer], studentId }), context)
    expect(response.status).toBe(409)
    expect(loadPaperPageRanges).not.toHaveBeenCalled()
    expect(rpc.mock.calls[0][1].p_input.witness).toBeNull()
  })

  it('rejects a roster name remap even if the scan-review version did not change', async () => {
    vi.mocked(getPaperScanContext).mockResolvedValue({
      roster: [{ id: otherStudentId, name: 'Synthetic Learner' }],
      forms: [{ code: form, copies: 2, pageCount: 2 }],
      batches: [],
    })
    const response = await POST(request({ version: batch.version, answers: [answer], studentId }), context)
    expect(response.status).toBe(409)
    expect(await response.json()).toMatchObject({ error: expect.stringContaining('student match changed') })
    expect(loadPaperPageRanges).not.toHaveBeenCalled()
    expect(rpc).not.toHaveBeenCalled()
  })

  it('does not turn an omitted option into a confirmed blank', async () => {
    rpc.mockResolvedValue({ data: null, error: { code: 'PT400', message: 'paper_invalid_answers' } })
    const response = await POST(request({ version: 1, answers: [{ questionId }], studentId }), context)
    expect(response.status).toBe(400)
    expect(rpc.mock.calls[0][1].p_input.answers[0]).not.toHaveProperty('selectedOption')
  })

  it('verifies actual printed page numbers even when a missing page was accepted', async () => {
    vi.mocked(getPaperScanBatch).mockResolvedValue({
      ...batch, pages: batch.pages.slice(0, 2), resolutions: [{ kind: 'missing', form, booklet: 1, page: 1 }],
    })
    await POST(request({ version: 1, answers: [answer], studentId }), context)
    expect(validateIndexedPaperPages).toHaveBeenCalledWith([], expect.any(Function), [`P1|${form}|001|2|2`])
  })

  it('blocks a contradictory code on direct import without calling the write RPC', async () => {
    vi.mocked(validateIndexedPaperPages).mockRejectedValue(new ApiError(409, 'Code conflict'))
    expect((await POST(request({ version: 1, answers: [answer], studentId }), context)).status).toBe(409)
    expect(rpc).not.toHaveBeenCalled()
  })

  function review() {
    rpc.mockResolvedValue({ error: null, data: { imported: false, questions: [
      { id: questionId, question_text: 'Choose one', question_type: 'multiple_choice', points: 1, options: ['A', 'B'], pages: [1] },
    ] } })
    return GET(new NextRequest(url), context)
  }

  it('never converts a conflicting code into a manual suggestion fallback', async () => {
    vi.mocked(readBookletSuggestions).mockRejectedValue(new ApiError(409, 'Code conflict'))
    expect((await review()).status).toBe(409)
  })

  it.each(['access', 'version', 'roster'] as const)('withholds late readings after a change in %s', async change => {
    let release!: () => void
    const waiting = new Promise<void>(resolve => { release = resolve })
    vi.mocked(readBookletSuggestions).mockImplementationOnce(async () => {
      await waiting
      return new Map([[questionId, { state: 'single', selectedOption: 1 }]])
    })
    const pending = review()
    await vi.waitFor(() => expect(readBookletSuggestions).toHaveBeenCalledOnce())
    if (change === 'access') vi.mocked(getPaperScanBatch).mockRejectedValue(new ApiError(403, 'Forbidden'))
    if (change === 'version') vi.mocked(getPaperScanBatch).mockResolvedValue({ ...batch, version: 2 })
    if (change === 'roster') vi.mocked(getPaperScanContext).mockResolvedValue({
      roster: [{ id: otherStudentId, name: 'Synthetic Learner' }], forms: [{ code: form, copies: 2, pageCount: 2 }], batches: [],
    })
    release()
    const response = await pending
    expect(response.status).toBe(change === 'access' ? 403 : 409)
    expect(await response.text()).not.toContain('selectedOption')
  })

  it('exposes only the printed question fields and matching scanned ordinals', async () => {
    rpc.mockResolvedValue({ error: null, data: { imported: false, questions: [
      { id: questionId, question_text: 'Write an answer', question_type: 'open_response', points: 4, options: [], pages: [1, 2] },
    ] } })
    const response = await GET(new NextRequest(url), context)
    expect(await response.json()).toEqual({ imported: false, questions: [
      { id: questionId, question_text: 'Write an answer', question_type: 'open_response', points: 4, options: [], pageOrdinals: [3, 1] },
    ] })
  })
})
