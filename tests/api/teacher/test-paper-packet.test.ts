import { NextRequest } from 'next/server'
import { PDFDocument } from 'pdf-lib'
import { unzipSync } from 'fflate'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { POST } from '@/app/api/teacher/tests/[id]/paper/route'
import { ApiError } from '@/lib/api-error'
import { authorizePaperTestActor, readPaperTestSource } from '@/lib/server/paper-test-source'

const { rpc } = vi.hoisted(() => ({ rpc: vi.fn() }))
vi.mock('@/lib/supabase', () => ({ getServiceRoleClient: () => ({ rpc }) }))
vi.mock('@/lib/server/paper-test-source', async importOriginal => ({
  ...await importOriginal<typeof import('@/lib/server/paper-test-source')>(),
  authorizePaperTestActor: vi.fn(),
  readPaperTestSource: vi.fn(),
}))

const testId = '30000000-0000-4000-8000-000000000001'
const source = {
  testId, classroomId: 'classroom', sourceUpdatedAt: '2026-01-01T12:00:00Z', title: 'Loop test',
  references: [], questions: [{
    id: 'question', questionType: 'multiple_choice' as const, text: 'Choose an answer', options: ['First', 'Second'],
    points: 1, correctOption: 0, answerKey: null, sampleSolution: null, responseMonospace: false, responseMaxChars: 5000,
  }],
}
function generate(body: unknown) {
  return POST(new NextRequest('http://localhost/api/teacher/tests/' + testId + '/paper', {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body),
  }), { params: Promise.resolve({ id: testId }) })
}

describe('teacher paper Test issuance', () => {
  beforeEach(() => {
    vi.resetAllMocks()
    vi.mocked(authorizePaperTestActor).mockResolvedValue({ actorId: 'teacher', actorMode: 'existing' })
    vi.mocked(readPaperTestSource).mockResolvedValue(source)
    rpc.mockImplementation(async (_name, args) => ({ data: args.p_form_code, error: null }))
  })

  it('returns two PDFs bound to the saved source and issue, with fresh codes on a new batch', async () => {
    const response = await generate({ copies: 4 })
    expect(response.status).toBe(200)
    expect(response.headers.get('Cache-Control')).toContain('no-store')
    const files = unzipSync(new Uint8Array(await response.arrayBuffer()))
    expect(Object.keys(files).sort()).toEqual(['answer-sheets.pdf', 'question-booklet.pdf'])
    expect((await PDFDocument.load(files['question-booklet.pdf'])).getPageCount()).toBe(1)
    expect((await PDFDocument.load(files['answer-sheets.pdf'])).getPageCount()).toBe(4)
    expect(rpc).toHaveBeenCalledWith('issue_paper_test_form_v1', expect.objectContaining({
      p_actor_id: 'teacher', p_actor_mode: 'existing', p_test_id: testId, p_copies: 4, p_source: source,
      p_answer_pages: [{
        page: 1,
        regions: [expect.objectContaining({ questionId: 'question', optionCount: 2 })],
        grid: { version: 2, rows: [{ questionId: 'question', x: 280.5, y: 122, step: 18, labels: 'AB' }] },
      }],
    }))
    await generate({ copies: 4 })
    expect(rpc.mock.calls[0][1].p_form_code).not.toBe(rpc.mock.calls[1][1].p_form_code)
  })

  it('passes contextual admission mode to the atomic issue boundary', async () => {
    vi.mocked(authorizePaperTestActor).mockResolvedValueOnce({ actorId: 'owner', actorMode: 'shared' })
    expect((await generate({ copies: 1 })).status).toBe(200)
    expect(rpc).toHaveBeenCalledWith('issue_paper_test_form_v1', expect.objectContaining({ p_actor_id: 'owner', p_actor_mode: 'shared' }))
  })

  it.each([0, 1.5, 101, '10'])('rejects invalid count %s before reading the test', async copies => {
    expect((await generate({ copies })).status).toBe(400)
    expect(readPaperTestSource).not.toHaveBeenCalled()
    expect(rpc).not.toHaveBeenCalled()
  })

  it('requires a verified owner and withholds generated PDFs if the source changed or persistence failed', async () => {
    vi.mocked(readPaperTestSource).mockRejectedValueOnce(new ApiError(403, 'Forbidden'))
    expect((await generate({ copies: 1 })).status).toBe(403)
    expect(rpc).not.toHaveBeenCalled()
    for (const [code, status] of [['PT403', 403], ['PT409', 409], ['PGRST202', 503]] as const) {
      rpc.mockResolvedValueOnce({ data: null, error: { code } })
      const response = await generate({ copies: 1 })
      expect(response.status).toBe(status)
      expect(response.headers.get('Content-Type')).toContain('application/json')
    }
  })
})
