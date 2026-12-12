import { NextRequest } from 'next/server'
import { describe, expect, it, vi, beforeEach } from 'vitest'
import { ApiError } from '@/lib/api-error'
import { GET as viewFile } from '@/app/api/teacher/tests/[id]/paper/scans/[batchId]/file/route'
import { POST as upload } from '@/app/api/teacher/tests/[id]/paper/scans/route'
import { PATCH as patch } from '@/app/api/teacher/tests/[id]/paper/scans/[batchId]/route'
import { authorizePaperTestActor } from '@/lib/server/paper-test-source'
import { getPaperScanBatch, getPaperScanContext } from '@/lib/server/paper-scan-store'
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
  it('rejects a resolution that supplies its own actor or student evidence', async () => {
    const body = { version: 1, action: { kind: 'exclude', ordinal: 1, actorId: id } }
    const response = await patch(new NextRequest(path + '/' + batchId, { method: 'PATCH', body: JSON.stringify(body) }), context)
    expect(response.status).toBe(400)
    expect(getPaperScanBatch).not.toHaveBeenCalled()
  })
})
