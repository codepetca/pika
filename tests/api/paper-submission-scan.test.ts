// @vitest-environment node
import { NextRequest } from 'next/server'
import { ApiError } from '@/lib/api-error'
import { createHash } from 'node:crypto'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { GET as student } from '@/app/api/student/tests/[id]/paper/route'
import { GET as teacher } from '@/app/api/teacher/tests/[id]/students/[studentId]/paper/route'

const { rpc, selectPages, render, renderImage, renderLegacy, readSource, profile, eq } = vi.hoisted(() => ({
  rpc: vi.fn(), selectPages: vi.fn(), render: vi.fn(), renderImage: vi.fn(), renderLegacy: vi.fn(),
  readSource: vi.fn(), profile: vi.fn(), eq: vi.fn(),
}))
vi.mock('@/lib/supabase', () => ({
  getServiceRoleClient: () => ({ rpc, from: () => ({ select: () => ({ eq }) }) }),
}))
vi.mock('@/lib/server/paper-submission-pdf', () => ({
  buildIndexedPaperSubmissionPdf: render, buildPaperSubmissionPdf: renderLegacy, buildStudentScanImage: renderImage,
}))
vi.mock('@/lib/server/paper-scan-page-ranges', () => ({ loadPaperPageRanges: selectPages }))
vi.mock('@/lib/server/contextual-test-detail-read', () => ({ authorizeSharedTestDetailReadActor: async () => ({mode:'existing'}) }))
vi.mock('@/lib/auth', () => ({ requireRole: async (audience: string) => ({id: audience === 'teacher' ? owner : self}) }))
const self = '11111111-1111-4111-8111-111111111111'
const owner = '22222222-2222-4222-8222-222222222222'
const testId = '33333333-3333-4333-8333-333333333333'
const bytes = 'PDF test batch'
const hash = createHash('sha256').update(bytes).digest('hex')
const binding = {attemptId: self, sha256: hash, storagePath: `${testId}/${hash}/${self}.pdf`, pageOrdinals:[3,1]}
const reviewedBinding = { ...binding, reviewEnabled: true }
const path = `http://localhost/api/student/tests/${testId}/paper`
const ctx = {params: Promise.resolve({id:testId})}
const viewer = { 'user-agent': 'Mozilla/5.0 (X11; CrOS x86_64) Chrome/130.0', 'X-Pika-Scan-Viewer': '1' }
const view = (suffix = '?page=1', headers: Record<string, string> = viewer) =>
  student(new NextRequest(path + suffix, { headers }), ctx)
beforeEach(() => {
  vi.resetAllMocks()
  eq.mockReturnValue({ maybeSingle: profile })
  profile.mockResolvedValue({ data: { first_name: 'Ava', last_name: 'Lee' } })
  renderImage.mockResolvedValue(Uint8Array.of(7))
  rpc.mockImplementation(async (_name, params) => ({
    data: params.p_audience === 'student' ? reviewedBinding : binding,
  }))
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
  it('rejects pre-policy student bindings for both metadata and images before reading storage', async () => {
    rpc.mockResolvedValue({ data: binding })
    for (const suffix of ['?metadata=1', '?page=1']) {
      const result = await view(suffix)
      expect(result.status).toBe(503)
      expect(result.headers.get('Content-Type')).toContain('application/json')
    }
    expect(selectPages).not.toHaveBeenCalled()
  })
  it('keeps reviewed student bindings incompatible with the original strict PDF contract', async () => {
    const { paperSubmissionBindingSchema } = await import('@/lib/validations/paper-submission-scan')
    expect(paperSubmissionBindingSchema.safeParse(reviewedBinding).success).toBe(false)
    expect(paperSubmissionBindingSchema.safeParse(binding).success).toBe(true)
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
  it('renders only the requested teacher image and rechecks the binding before delivery', async () => {
    const fetchMarked = () => teacher(new NextRequest(path + '?page=2', { headers: viewer }), {
      params: Promise.resolve({id:testId, studentId:self}),
    })
    const result = await fetchMarked()
    expect(result.headers.get('Content-Type')).toBe('image/jpeg')
    expect(result.headers.get('Cache-Control')).toBe('private, no-store')
    expect(selectPages).toHaveBeenCalledWith(expect.objectContaining({ testId }), [1])
    expect(render).not.toHaveBeenCalled()
    rpc.mockResolvedValueOnce({ data: binding }).mockResolvedValueOnce({ data: null })
    expect((await fetchMarked()).status).toBe(409)
  })
  it('denies old student PDFs, direct navigation, and mobile image requests before reading storage', async () => {
    expect((await view('')).status).toBe(403)
    for (const headers of [
      {}, { 'user-agent': viewer['user-agent'] }, { ...viewer, 'sec-fetch-site': 'cross-site' },
      { ...viewer, 'sec-ch-ua-mobile': '?1' }, { ...viewer, 'sec-fetch-dest': 'document' },
      { ...viewer, 'user-agent': 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X)' },
      { ...viewer, 'user-agent': 'Mozilla/5.0 (Linux; Android 13; Pixel Tablet)' },
      { ...viewer, 'user-agent': 'Mozilla/5.0 (iPad; CPU OS 17_0 like Mac OS X)' },
    ]) expect((await view('?page=1', headers)).status).toBe(403)
    expect(selectPages).not.toHaveBeenCalled()
    expect(profile).not.toHaveBeenCalled()
  })
  it('enforces identity and uses only the confirmed page with a server-owned watermark', async () => {
    expect((await view('?page=1&studentId=' + owner)).status).toBe(403)
    expect((await view('?page=3')).status).toBe(404)
    expect((await view('?page=1&name=Other')).status).toBe(400)
    expect(selectPages).not.toHaveBeenCalled()
    selectPages.mockResolvedValue({ pages: [{ offset: 34 }], readRange: vi.fn() })
    const res = await view('?page=2&studentId=' + self)
    expect(res.status).toBe(200)
    expect(res.headers.get('Content-Type')).toBe('image/jpeg')
    expect(res.headers.get('Cache-Control')).toBe('private, no-store')
    expect(res.headers.get('Cross-Origin-Resource-Policy')).toBe('same-origin')
    expect(selectPages).toHaveBeenCalledWith(expect.objectContaining({ testId }), [1])
    expect(eq).toHaveBeenCalledWith('user_id', self)
    expect(renderImage).toHaveBeenCalledWith({ page: { offset: 34 }, readRange: expect.any(Function) },
      expect.stringMatching(/^Ava Lee · \d{4}-\d{2}-\d{2} · [A-F0-9]{8}$/), expect.any(Function))
    expect(render).not.toHaveBeenCalled()
    expect(renderLegacy).not.toHaveBeenCalled()
  })
  it('watermarks a verified historical page even if the student has no profile', async () => {
    profile.mockResolvedValue({ data: null })
    selectPages.mockResolvedValue({ pages: [null], readVerifiedSource: readSource })
    const verified = Uint8Array.of(8, 9)
    readSource.mockResolvedValue(verified)
    const res = await view()
    expect(res.status).toBe(200)
    expect(renderImage).toHaveBeenCalledWith({ bytes: verified, ordinal: 3 }, expect.stringMatching(/^Student · .+ · [A-F0-9]{8}$/), expect.any(Function))
    expect(new Uint8Array(await res.arrayBuffer())).toEqual(Uint8Array.of(7))
    expect(renderLegacy).not.toHaveBeenCalled()
    expect(rpc).toHaveBeenCalledTimes(2)
  })
  it('keeps the historical teacher PDF route and the full confirmed page order', async () => {
    selectPages.mockResolvedValue({ pages: [null, null], readVerifiedSource: readSource })
    const verified = Uint8Array.of(8, 9)
    readSource.mockResolvedValue(verified)
    renderLegacy.mockResolvedValue(Uint8Array.of(7))
    const res = await teacher(new NextRequest(path), { params: Promise.resolve({ id: testId, studentId: self }) })
    expect(res.headers.get('Content-Type')).toBe('application/pdf')
    expect(renderLegacy).toHaveBeenCalledWith(verified, [3, 1])
    expect(profile).not.toHaveBeenCalled()
  })
  it('keeps a failed indexed read from falling back to the original file', async () => {
    selectPages.mockResolvedValue({ pages: [{}], readRange: vi.fn(), readVerifiedSource: readSource })
    renderImage.mockRejectedValue(new ApiError(409, 'Scan changed.'))
    expect((await view()).status).toBe(409)
    expect(readSource).not.toHaveBeenCalled()
    expect(renderLegacy).not.toHaveBeenCalled()
  })
  it('rechecks release before sending pixels and verifies exact original scan bytes', async () => {
    selectPages.mockResolvedValue({ pages: [{}], readRange: vi.fn() })
    rpc.mockResolvedValueOnce({ data: reviewedBinding }).mockResolvedValueOnce({ error: { code: 'PT403' } })
    const res = await view()
    expect(res.status).toBe(403)
    expect(res.headers.get('Content-Type')).toContain('application/json')
    selectPages.mockRejectedValueOnce(new ApiError(409, 'Scan changed.'))
    expect((await view()).status).toBe(409)
    expect(renderImage).toHaveBeenCalledTimes(1)
  })
})

it('binds teacher preview labels to the receipt and leaves student metadata unchanged', async () => {
  const labels = [{ question_id: self, question_text: 'As printed', options: ['A', 'B'] }]
  rpc.mockResolvedValueOnce({ data: { paper: true, attempt_id: binding.attemptId, page_count: 2, questions: labels } })
  const res = await teacher(new NextRequest(path + '?metadata=1', { headers: viewer }), { params: Promise.resolve({ id: testId, studentId: self }) })
  expect((await res.json()).paper_scan.questions).toEqual(labels)
  expect(rpc).toHaveBeenLastCalledWith('paper_scan_intake_v1', expect.objectContaining({
    p_actor_id: owner, p_operation: 'teacher_labels', p_input: { studentId: self },
  }))
  expect((await (await view('?metadata=1')).json()).paper_scan.questions).toBeUndefined()
})

it('distinguishes a retired paper with printed prompts from an online result', async () => {
  const questions = [{ question_id: self, question_text: 'As printed', options: ['A', 'B'] }]
  const metadata = () => teacher(new NextRequest(path + '?metadata=1', { headers: viewer }), { params: Promise.resolve({ id: testId, studentId: self }) })
  rpc.mockResolvedValueOnce({ data: { paper: true, attempt_id: binding.attemptId, page_count: 0, questions } }).mockResolvedValueOnce({ data: { paper: false } })
  expect(await (await metadata()).json()).toEqual({ paper_scan: null, printed_questions: questions })
  expect(await (await metadata()).json()).toEqual({ paper_scan: null })
})

it('rejects a replaced submission before delivering a scan or unverified wording', async () => {
  const params = Promise.resolve({ id: testId, studentId: self })
  rpc.mockResolvedValueOnce({ error: { code: 'PT409', message: 'paper_results_changed' } })
  const headers = { ...viewer, 'X-Pika-Response-Set': 'a'.repeat(64) }
  const changed = await teacher(new NextRequest(path + '?metadata=1', { headers }), { params })
  expect(changed.status).toBe(409)
  expect(await changed.json()).toEqual({ changed: true })
  expect(rpc).toHaveBeenLastCalledWith('paper_scan_intake_v1', expect.objectContaining({
    p_input: { studentId: self, responseSet: 'a'.repeat(64) },
  }))
  rpc.mockResolvedValueOnce({ data: binding })
  expect((await teacher(new NextRequest(path + '?attemptId=' + owner + '&page=1', { headers }), { params })).status).toBe(409)
})
