// @vitest-environment node
import { NextRequest } from 'next/server'
import { ApiError } from '@/lib/api-error'
import { createHash } from 'node:crypto'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { GET as student } from '@/app/api/student/tests/[id]/paper/route'
import { GET as teacher } from '@/app/api/teacher/tests/[id]/students/[studentId]/paper/route'

const { rpc, selectPages, render, renderLegacy, readSource } = vi.hoisted(() => ({ rpc: vi.fn(), selectPages: vi.fn(), render: vi.fn(), renderLegacy: vi.fn(), readSource: vi.fn() }))
vi.mock('@/lib/supabase', () => ({ getServiceRoleClient: () => ({rpc}) }))
vi.mock('@/lib/server/paper-submission-pdf', () => ({ buildIndexedPaperSubmissionPdf: render, buildPaperSubmissionPdf: renderLegacy }))
vi.mock('@/lib/server/paper-scan-page-ranges', () => ({ loadPaperPageRanges: selectPages }))
vi.mock('@/lib/server/contextual-test-detail-read', () => ({ authorizeSharedTestDetailReadActor: async () => ({mode:'existing'}) }))
vi.mock('@/lib/auth', () => ({ requireRole: async (audience: string) => ({id: audience === 'teacher' ? owner : self}) }))
const self = '11111111-1111-4111-8111-111111111111'
const owner = '22222222-2222-4222-8222-222222222222'
const testId = '33333333-3333-4333-8333-333333333333'
const bytes = 'PDF test batch'
const hash = createHash('sha256').update(bytes).digest('hex')
const binding = {attemptId: self, sha256: hash, storagePath: `${testId}/${hash}/${self}.pdf`, pageOrdinals:[3,1]}
const path = `http://localhost/api/student/tests/${testId}/paper`
const ctx = {params: Promise.resolve({id:testId})}
beforeEach(() => {
  vi.resetAllMocks()
  rpc.mockResolvedValue({data: binding})
  selectPages.mockResolvedValue({ pages: [], readRange: vi.fn(), readVerifiedSource: readSource })
  render.mockResolvedValue(new Uint8Array([1,2]))
})
describe('paper submission scan delivery', () => {
  it('refuses another student URL for both PDF and metadata without reading storage', async () => {
    for (const suffix of ['', '&metadata=1']) {
      const res = await student(new NextRequest(path + '?studentId=' + owner + suffix), ctx)
      expect(res.status).toBe(403)
      expect(res.headers.get('Cache-Control')).toBe('private, no-store')
    }
    expect(rpc).not.toHaveBeenCalled()
    expect(selectPages).not.toHaveBeenCalled()
  })
  it('keeps teacher-only batch locators out of the metadata contract', async () => {
    const res = await student(new NextRequest(path + '?metadata=1'), ctx)
    expect(await res.json()).toEqual({paper_scan:{page_count:2,url:`/api/student/tests/${testId}/paper?studentId=${self}`}})
    expect(selectPages).not.toHaveBeenCalled()
  })
  it('uses the owner and subject binding and renders only the requested confirmed page', async () => {
    const res = await teacher(new NextRequest(path + '?page=2'), {params:Promise.resolve({id:testId, studentId:self})})
    expect(res.status).toBe(200)
    expect(res.headers.get('Content-Type')).toBe('application/pdf')
    expect(selectPages).toHaveBeenCalledWith(expect.objectContaining({ testId, storagePath: binding.storagePath, sha256: hash }), [1])
    expect(render).toHaveBeenCalledWith([], expect.any(Function))
    expect(rpc).toHaveBeenCalledWith('paper_test_submission_scan_v1', expect.objectContaining({
      p_actor_id:owner, p_test_id:testId, p_student_id:self, p_audience:'teacher',
    }))
  })
  it('uses the verified historical renderer only for already bound pages without an index descriptor', async () => {
    selectPages.mockResolvedValue({ pages: [null], readVerifiedSource: readSource })
    const verified = Uint8Array.of(8, 9)
    readSource.mockResolvedValue(verified)
    renderLegacy.mockResolvedValue(Uint8Array.of(7))
    const res = await student(new NextRequest(path + '?page=1'), ctx)
    expect(res.status).toBe(200)
    expect(renderLegacy).toHaveBeenCalledExactlyOnceWith(verified, [3])
    expect(new Uint8Array(await res.arrayBuffer())).toEqual(Uint8Array.of(7))
    expect(render).not.toHaveBeenCalled()
    expect(rpc).toHaveBeenCalledTimes(2)
  })
  it('keeps a failed indexed read from falling back to the original file', async () => {
    render.mockRejectedValue(new ApiError(409, 'Scan changed.'))
    expect((await student(new NextRequest(path), ctx)).status).toBe(409)
    expect(readSource).not.toHaveBeenCalled()
    expect(renderLegacy).not.toHaveBeenCalled()
  })
  it('rechecks release before sending pixels and verifies exact original scan bytes', async () => {
    rpc.mockResolvedValueOnce({data:binding}).mockResolvedValueOnce({error:{code:'PT403'}})
    const res = await student(new NextRequest(path), ctx)
    expect(res.status).toBe(403)
    expect(res.headers.get('Content-Type')).toContain('application/json')
    selectPages.mockRejectedValueOnce(new ApiError(409, 'Scan changed.'))
    expect((await student(new NextRequest(path), ctx)).status).toBe(409)
    expect(render).toHaveBeenCalledTimes(1)
  })
})
