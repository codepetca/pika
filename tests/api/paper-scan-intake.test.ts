import { NextRequest } from 'next/server'
import { describe, expect, it, vi, beforeEach } from 'vitest'
import { ApiError } from '@/lib/api-error'
import { GET as viewFile } from '@/app/api/teacher/tests/[id]/paper/scans/[batchId]/file/route'
import { POST as upload } from '@/app/api/teacher/tests/[id]/paper/scans/route'
import { DELETE as remove, PATCH as patch } from '@/app/api/teacher/tests/[id]/paper/scans/[batchId]/route'
import { authorizePaperTestActor } from '@/lib/server/paper-test-source'
import { deletePaperScanBatch, getPaperScanBatch, getPaperScanContext, updatePaperScanBatch } from '@/lib/server/paper-scan-store'
import { buildPrivateStorageRedirect } from '@/lib/server/direct-storage-delivery'

vi.mock('@/lib/server/paper-test-source')
vi.mock('@/lib/server/paper-scan-store')
vi.mock('@/lib/supabase', () => ({ getServiceRoleClient: () => ({}) }))
vi.mock('@/lib/server/direct-storage-delivery')
const id = '03400000-0000-4000-8000-000000000001'
const batchId = '03400000-0000-4000-8000-000000000002'
const actor = { actorId: '03400000-0000-4000-8000-000000000003', actorMode: 'existing' as const }
const context = { params: Promise.resolve({ id, batchId }) }
const path = 'http://localhost/api/teacher/tests/' + id + '/paper/scans'
beforeEach(() => {
  vi.resetAllMocks()
  vi.mocked(authorizePaperTestActor).mockResolvedValue(actor)
})
describe('paper scan API boundaries', () => {
  it('denies a student before reading a malformed upload', async () => {
    vi.mocked(authorizePaperTestActor).mockRejectedValue(new ApiError(403, 'Forbidden'))
    const response = await upload(new NextRequest(path, { method: 'POST', body: 'bad JSON' }), context)
    expect(response.status).toBe(403)
    expect(getPaperScanContext).not.toHaveBeenCalled()
  })
  it('cannot issue a mixed PDF URL without the live owner-scoped batch read', async () => {
    vi.mocked(getPaperScanBatch).mockRejectedValue(new ApiError(403, 'Test unavailable'))
    const response = await viewFile(new NextRequest(path + '/' + batchId + '/file'), context)
    expect(response.status).toBe(403)
    expect(response.headers.get('cache-control')).toBe('private, no-store')
    expect(getPaperScanBatch).toHaveBeenCalledWith(expect.objectContaining({ ...actor, testId: id, batchId }))
    expect(buildPrivateStorageRedirect).not.toHaveBeenCalled()
  })
  it('rejects a forged file path and duplicate physical ordinals', async () => {
    const evidence = { ordinal: 1, barcode: null, name: null }
    for (const body of [
      { action: 'prepare', size: 10, hash: '9'.repeat(64), path: 'another-test/file.pdf' },
      { action: 'finish', size: 10, hash: '9'.repeat(64), pages: [evidence, evidence] },
    ]) {
      const response = await upload(new NextRequest(path, { method: 'POST', body: JSON.stringify(body) }), context)
      expect(response.status).toBe(400)
    }
    expect(getPaperScanContext).not.toHaveBeenCalled()
  })
  it('undoes only the identified saved decision and rejects a stale undo', async () => {
    const batch = {
      id: batchId, version: 2, pages: [{ordinal:1, barcode:null, name:null}],
      resolutions: [{kind:'exclude' as const, ordinal:1}], sha256:'9'.repeat(64),
      storagePath:'private', createdAt:'', updatedAt:'', pageCount:1,
    }
    vi.mocked(getPaperScanBatch).mockResolvedValue(batch)
    vi.mocked(getPaperScanContext).mockResolvedValue({forms:[], roster:[], batches:[]})
    vi.mocked(updatePaperScanBatch).mockResolvedValue({...batch, version:3, resolutions:[]})
    const undo = (version: number, index: number) => patch(new NextRequest(path + '/' + batchId, {
      method:'PATCH', body:JSON.stringify({version, action:{kind:'undo', index}}),
    }), context)
    expect((await undo(1,0)).status).toBe(409)
    expect((await undo(2,1)).status).toBe(409)
    expect(updatePaperScanBatch).not.toHaveBeenCalled()
    const result = await undo(2,0)
    expect(result.status).toBe(200)
    expect(await result.json()).toMatchObject({decisions:[], unassigned:[{ordinal:1}], version:3})
    expect(updatePaperScanBatch).toHaveBeenCalledWith(expect.objectContaining({
      expectedVersion:2, resolutions:[], ...actor, testId:id, batchId,
    }))
  })

  it('replaces a ready booklet match at the current version and locks it on import', async () => {
    const form = 'SCANFORM0001'
    const wrongStudent = '03400000-0000-4000-8000-000000000004'
    const rightStudent = '03400000-0000-4000-8000-000000000005'
    const roster = [{ id: wrongStudent, name: 'Wrong Match' }, { id: rightStudent, name: 'Correct Match' }]
    const original = { kind: 'student' as const, form, booklet: 1, studentId: wrongStudent }
    const corrected = { ...original, studentId: rightStudent }
    const batch = {
      id: batchId, version: 2, pages: [{ ordinal: 1, barcode: `P1|${form}|001|1|1`, name: 'Wrong Match' }],
      resolutions: [original], sha256: '9'.repeat(64), storagePath: 'private', createdAt: '', updatedAt: '', pageCount: 1,
    }
    vi.mocked(getPaperScanContext).mockResolvedValue({ forms: [{ code: form, copies: 1, pageCount: 1 }], roster, batches: [] })
    vi.mocked(getPaperScanBatch).mockResolvedValue(batch)
    vi.mocked(updatePaperScanBatch).mockResolvedValue({ ...batch, version: 3, resolutions: [corrected] })
    const decide = (version: number, action: unknown) => patch(new NextRequest(`${path}/${batchId}`, {
      method: 'PATCH', body: JSON.stringify({ version, action }),
    }), context)

    expect((await decide(1, corrected)).status).toBe(409)
    expect((await decide(2, { ...corrected, studentId: actor.actorId })).status).toBe(409)
    expect(updatePaperScanBatch).not.toHaveBeenCalled()
    const success = await decide(2, corrected)
    expect(success.status).toBe(200)
    expect(await success.json()).toMatchObject({ version: 3, booklets: [{ studentId: rightStudent, ready: true }] })
    expect(updatePaperScanBatch).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ expectedVersion: 2, resolutions: [corrected] }))

    vi.mocked(getPaperScanBatch).mockResolvedValue({
      ...batch, version: 3, resolutions: [corrected], importedBooklets: [{ form, booklet: 1, studentId: rightStudent }],
    })
    expect((await decide(3, original)).status).toBe(409)
    expect((await decide(3, { kind: 'undo', index: 0 })).status).toBe(409)
    expect(updatePaperScanBatch).toHaveBeenCalledTimes(1)
  })
  it('keeps a departed student’s imported decision and removes their stale unimported match', async () => {
    const form = 'SCANFORM0001'
    const departed = '03400000-0000-4000-8000-000000000004'
    const remaining = '03400000-0000-4000-8000-000000000005'
    const historical = { kind: 'student' as const, form, booklet: 1, studentId: departed }
    const stale = { ...historical, booklet: 3 }
    const corrected = { ...historical, booklet: 2, studentId: remaining }
    const pages = [1, 2, 3].map(ordinal => ({
      ordinal, barcode: `P1|${form}|00${ordinal}|1|1`, name: null,
    }))
    const batch = {
      id: batchId, version: 2, pages, resolutions: [historical, stale], sha256: '9'.repeat(64),
      storagePath: 'private', createdAt: '', updatedAt: '', pageCount: 3,
      importedBooklets: [{ form, booklet: 1, studentId: departed }],
    }
    vi.mocked(getPaperScanContext).mockResolvedValue({
      forms: [{ code: form, copies: 3, pageCount: 1 }], roster: [{ id: remaining, name: 'Current Learner' }], batches: [],
    })
    vi.mocked(getPaperScanBatch).mockResolvedValue(batch)
    vi.mocked(updatePaperScanBatch).mockResolvedValue({ ...batch, version: 3, resolutions: [historical, corrected] })
    const response = await patch(new NextRequest(`${path}/${batchId}`, {
      method: 'PATCH', body: JSON.stringify({ version: 2, action: corrected }),
    }), context)
    expect(response.status).toBe(200)
    expect(updatePaperScanBatch).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({
      expectedVersion: 2, resolutions: [historical, corrected],
    }))
    expect(await response.json()).toMatchObject({
      booklets: [{ imported: true, studentId: departed }, { ready: true, studentId: remaining }, { needsStudent: true }],
    })
  })

  it('requires an explicit retirement option before removing attached scans', async () => {
    const removeBatch = (query = '') => remove(new NextRequest(path + '/' + batchId + query, { method: 'DELETE' }), context)
    vi.mocked(deletePaperScanBatch).mockRejectedValueOnce(new ApiError(409, 'Confirm removal of attached scans.'))
    expect((await removeBatch()).status).toBe(409)
    expect(deletePaperScanBatch).toHaveBeenCalledWith(expect.objectContaining({ ...actor, testId: id, batchId }), false)
    expect((await removeBatch('?retireImported=yes')).status).toBe(400)
    vi.mocked(deletePaperScanBatch).mockResolvedValueOnce({ deleted: true })
    const response = await removeBatch('?retireImported=true')
    expect(await response.json()).toEqual({ deleted: true })
    expect(deletePaperScanBatch).toHaveBeenLastCalledWith(expect.objectContaining({ ...actor, testId: id, batchId }), true)
  })

  it('rejects a resolution that supplies its own actor or student evidence', async () => {
    const body = { version: 1, action: { kind: 'exclude', ordinal: 1, actorId: id } }
    const response = await patch(new NextRequest(path + '/' + batchId, { method: 'PATCH', body: JSON.stringify(body) }), context)
    expect(response.status).toBe(400)
    expect(getPaperScanBatch).not.toHaveBeenCalled()
  })
})
