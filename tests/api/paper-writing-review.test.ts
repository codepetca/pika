import { createHash } from 'node:crypto'
import { NextRequest } from 'next/server'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { POST } from '@/app/api/teacher/tests/[id]/paper/scans/[batchId]/booklets/[booklet]/writing/route'
import { authorizePaperTestActor } from '@/lib/server/paper-test-source'
import { getPaperScanBatch, getPaperScanContext } from '@/lib/server/paper-scan-store'
import { PaperPageCodeConflict } from '@/lib/server/paper-submission-pdf'
import { readWritingCrops } from '@/lib/server/paper-writing-crops'
import { PAPER_PROVISIONAL_REASON, PYTHON_LOOP_REASON, suggestPaperWriting } from '@/lib/server/paper-writing-grader'
import { ApiError } from '@/lib/api-error'

const { rpc, from } = vi.hoisted(() => ({ rpc: vi.fn(), from: vi.fn() }))
vi.mock('@/lib/supabase', () => ({ getServiceRoleClient: () => ({ rpc, from }) }))
vi.mock('@/lib/server/paper-test-source')
vi.mock('@/lib/server/paper-scan-store')
vi.mock('@/lib/server/paper-writing-crops', async original => ({
  ...await original<typeof import('@/lib/server/paper-writing-crops')>(), readWritingCrops: vi.fn(),
}))
vi.mock('@/lib/server/paper-writing-grader', async original => ({
  ...await original<typeof import('@/lib/server/paper-writing-grader')>(),
  suggestPaperWriting: vi.fn(),
}))
vi.mock('@/lib/ai-test-grading', async original => ({
  ...await original<typeof import('@/lib/ai-test-grading')>(),
  getTestOpenResponseGradingModel: () => 'test',
  getTestOpenResponseReferenceFallbackModel: () => null,
}))

const id = '03490000-0000-4000-8000-000000000001'
const batchId = '03490000-0000-4000-8000-000000000002'
const actorId = '03490000-0000-4000-8000-000000000003'
const studentId = '03490000-0000-4000-8000-000000000004'
const questionId = '03490000-0000-4000-8000-000000000005'
const form = 'PRINTFORM001'
const params = Promise.resolve({ id, batchId, booklet: form + '.1' })
const request = { studentId, version: 1, questionId }
const post = (input: unknown = request) => POST(new NextRequest('http://localhost/api/teacher/writing', {
  method: 'POST', body: JSON.stringify(input), headers: { 'content-type': 'application/json' },
}), { params })
const batch = {
  id: batchId, version: 1, sha256: 'd'.repeat(64), storagePath: 'private', pageCount: 1, createdAt: '2026-01-05T12:00:00Z', updatedAt: '',
  pages: [{ ordinal: 1, barcode: 'P1|' + form + '|001|1|1', name: 'Synthetic Learner' }], resolutions: [],
}
const context = { roster: [{ id: studentId, name: 'Synthetic Learner' }], forms: [{code: form, copies: 1, pageCount: 1}], batches: [] }
const snapshot = {
  classroomId: id, testTitle: 'Arrays', questionText: 'Write in Java', maxPoints: 4,
  answerKey: 'secret rubric', sampleSolution: null, responseMonospace: true, responseMaxChars: 2000,
  regions: [{page: 1, x: 45, width: 522, y: 388, height: 234, firstLine: 1, lineCount: 9}],
}
const mark = { responseText: 'return 7;', score: 3, feedback: 'Partial', reason: null,
  provenance: { readerModel: 'vision', gradingModel: 'grader' } }

function rosterQuery(data: unknown[]) {
  return {
    select: vi.fn().mockReturnThis(), eq: vi.fn().mockReturnThis(), gt: vi.fn().mockReturnThis(),
    order: vi.fn().mockReturnThis(), limit: vi.fn().mockResolvedValue({ data, error: null }),
  }
}

afterEach(() => { vi.unstubAllEnvs() })

beforeEach(() => {
  vi.resetAllMocks()
  from.mockReturnValue(rosterQuery([]))
  vi.stubEnv('PIKA_PAPER_HANDWRITING_ENABLED','true')
  vi.stubEnv('PIKA_AI_API_ENABLED','true')
  vi.stubEnv('OPENAI_API_KEY','synthetic')
  vi.mocked(authorizePaperTestActor).mockResolvedValue({ actorId, actorMode: 'existing' })
  vi.mocked(getPaperScanBatch).mockResolvedValue(batch)
  vi.mocked(getPaperScanContext).mockResolvedValue(context)
  vi.mocked(readWritingCrops).mockResolvedValue({ images: [Buffer.from('crop')], adjustedCrop: false })
  vi.mocked(suggestPaperWriting).mockResolvedValue(mark)
  rpc.mockImplementation(async (_, {p_operation}) => ({ data: p_operation === 'source' ? snapshot :
    p_operation === 'claim' ? {claimed:true} : {saved:true}, error:null }))
})

describe('teacher paper writing review', () => {
  describe('optional demand observation', () => {
    const observe = 'observe_paper_usage_v1'
    const onObservation = vi.fn()
    beforeEach(() => {
      vi.stubEnv('PIKA_PAPER_USAGE_WINDOWS_ENABLED', 'true')
      vi.stubEnv('PIKA_PAPER_OWNER_DAILY_REVIEW_LIMIT', '1')
      vi.stubEnv('PIKA_PAPER_SHARED_DAILY_REVIEW_LIMIT', '2')
      vi.spyOn(console, 'info').mockImplementation(() => {})
      onObservation.mockResolvedValue({ data: { recorded: true, ownerCount: 3, sharedCount: 5 }, error: null })
      const ordinary = rpc.getMockImplementation()!
      rpc.mockImplementation((name, args) => name === observe ? { abortSignal: onObservation } : ordinary(name, args))
    })
    afterEach(() => { vi.restoreAllMocks() })

    it('counts one stable claim across compatibility checks without blocking or exposing thresholds', async () => {
      const response = await post()
      expect(response.status).toBe(200)
      const claims = rpc.mock.calls.filter(([, args]) => args.p_operation === 'claim')
      expect(claims.length).toBeGreaterThan(1)
      const { fingerprint, lease } = claims[0][1].p_input
      expect(rpc.mock.calls.filter(([name]) => name === observe)).toEqual([[observe, {
        p_batch_id: batchId, p_version: 1, p_test_id: id, p_fingerprint: fingerprint, p_lease: lease,
      }]])
      expect(suggestPaperWriting).toHaveBeenCalledTimes(1)
      expect(await response.text()).not.toMatch(/ownerOver|sharedOver|ownerCount|sharedCount|observed|fingerprint/)
    })

    it('skips lookups and reusable cached work, including an earlier saved version', async () => {
      const ordinary = rpc.getMockImplementation()!
      let claims = 0
      rpc.mockImplementation((name, args) => {
        if (args.p_operation === 'lookup') return { data: { missing: true }, error: null }
        if (args.p_operation === 'claim' && ++claims === 2) return { data: { suggestion: mark }, error: null }
        return ordinary(name, args)
      })
      expect((await post({ ...request, cacheOnly: true })).status).toBe(200)
      expect((await post()).status).toBe(200)
      expect(onObservation).not.toHaveBeenCalled()
      expect(suggestPaperWriting).not.toHaveBeenCalled()
    })

    it('preserves normal grading on an unavailable counter and never retries the observation', async () => {
      onObservation.mockRejectedValue(new Error('private database failure'))
      expect((await post()).status).toBe(200)
      expect(onObservation).toHaveBeenCalledTimes(1)
      expect(suggestPaperWriting).toHaveBeenCalledTimes(1)
    })

    it('still checks the current binding after observation and releases claims on change', async () => {
      onObservation.mockImplementation(async () => {
        vi.mocked(getPaperScanBatch).mockResolvedValueOnce({ ...batch, version: 2 })
        return { data: { recorded: false }, error: null }
      })
      expect((await post()).status).toBe(409)
      expect(suggestPaperWriting).not.toHaveBeenCalled()
      const operations = rpc.mock.calls.map(([, args]) => args.p_operation)
      expect(operations.filter(op => op === 'release')).toHaveLength(operations.filter(op => op === 'claim').length)
    })
  })

  it('rejects disabled, unauthorized, malformed and stale reads before provider access', async () => {
    vi.stubEnv('PIKA_PAPER_HANDWRITING_ENABLED','false')
    expect((await post()).status).toBe(403)
    vi.stubEnv('PIKA_PAPER_HANDWRITING_ENABLED','true')
    vi.mocked(authorizePaperTestActor).mockRejectedValueOnce(new ApiError(403,'Forbidden'))
    expect((await post()).status).toBe(403)
    expect((await post({...request,images:['fake']})).status).toBe(400)
    expect((await post({...request,studentId:actorId})).status).toBe(409)
    expect((await post({...request,version:2})).status).toBe(409)
    expect(readWritingCrops).not.toHaveBeenCalled()
    expect(suggestPaperWriting).not.toHaveBeenCalled()
  })
  it('does not expose the key or cache the crop, and never imports on read', async () => {
    const response = await post()
    expect(response.status).toBe(200)
    expect(response.headers.get('cache-control')).toContain('no-store')
    const body = await response.json()
    expect(body).toMatchObject({responseText:mark.responseText,score:3,images:['data:image/png;base64,Y3JvcA==']})
    expect(JSON.stringify(body)).not.toContain('secret')
    expect(suggestPaperWriting).toHaveBeenCalledWith(expect.objectContaining({language:'java',question:expect.objectContaining({answerKey:snapshot.answerKey})}))
    expect(rpc.mock.calls.every(([name]) => name === 'paper_writing_review_v1')).toBe(true)
    const saved = rpc.mock.calls.find(([,args]) => args.p_operation === 'finish')?.[1].p_input.suggestion
    expect(saved).toEqual(mark)
  })
  it('keeps a provisional mark unresolved on fresh review and cache hits', async () => {
    const suggestion = { ...mark, reason: PAPER_PROVISIONAL_REASON }
    vi.mocked(suggestPaperWriting).mockResolvedValueOnce(suggestion)
    expect(await (await post()).json()).toMatchObject({ reason: PAPER_PROVISIONAL_REASON, score: 3 })
    const saved = rpc.mock.calls.find(([,args]) => args.p_operation === 'finish')?.[1].p_input.suggestion
    expect(saved).toEqual(suggestion)
    rpc.mockResolvedValueOnce({data:snapshot}).mockResolvedValueOnce({data:{suggestion:saved}})
    expect(await (await post()).json()).toMatchObject({ reason: PAPER_PROVISIONAL_REASON, score: 3 })
    expect(suggestPaperWriting).toHaveBeenCalledTimes(1)
  })

  it.each([{reason: 'Check for partial credit'}, {reason: ''}, {reason: PAPER_PROVISIONAL_REASON, retryable: true},
    {reason: PAPER_PROVISIONAL_REASON, score: 5}, {reason: PAPER_PROVISIONAL_REASON, feedback: ' '}])(
    'rejects invalid scored holds (%o)', async change => {
      vi.mocked(suggestPaperWriting).mockResolvedValueOnce({ ...mark, ...change })
      expect((await post()).status).toBe(503)
      expect(rpc.mock.calls.some(([,args]) => args.p_operation === 'finish')).toBe(false)
    },
  )

  it('rejects an imported booklet, unreadable page, or missing mapping', async () => {
    vi.mocked(getPaperScanBatch).mockResolvedValueOnce({...batch,importedBooklets:[{form,booklet:1,studentId}]})
    expect((await post()).status).toBe(409)
    vi.mocked(readWritingCrops).mockRejectedValueOnce(new ApiError(422,'Manual review'))
    expect((await post()).status).toBe(422)
    rpc.mockResolvedValueOnce({data:{...snapshot,regions:[]}})
    expect((await post()).status).toBe(422)
    expect(suggestPaperWriting).not.toHaveBeenCalled()
  })
  it('invalidates affected privacy holds without changing the issued snapshot or unrelated drafts', async () => {
    const example = { ...snapshot, answerKey: 'Accept approaches such as Math.max.' }
    const claims = []
    for (const source of [snapshot, example, example]) {
      rpc.mockResolvedValueOnce({ data: source })
      expect((await post()).status).toBe(200)
      const claim = rpc.mock.calls.find(([, args]) => args.p_operation === 'claim')?.[1].p_input
      expect(claim.snapshot).toEqual(source)
      claims.push(claim.fingerprint)
      rpc.mockClear()
    }
    const withoutExamples = (source: typeof snapshot) => createHash('sha256').update(JSON.stringify([
      'paper-writing-v5', 'test', null, 'java', actorId, 'existing', id, batchId, form, 1, studentId, 1, questionId,
      batch.sha256, [{ page: 1, ordinals: [1], selected: 1, missingAccepted: false }], { matchedStudent: context.roster[0] }, source,
    ])).update('crop').digest('hex')
    expect(claims[0]).toBe(withoutExamples(snapshot))
    expect(claims[1]).not.toBe(withoutExamples(example))
    expect(claims[2]).toBe(claims[1])
  })
  it.each([null, PAPER_PROVISIONAL_REASON])('retains compatible scored drafts, including review status (%s)', async reason => {
    const prior = { ...mark, reason }
    rpc.mockResolvedValueOnce({ data: snapshot }).mockResolvedValueOnce({ data: { claimed: true } })
      .mockResolvedValueOnce({ data: { claimed: true } })
      .mockResolvedValueOnce({ data: { claimed: true } })
      .mockResolvedValueOnce({ data: { suggestion: prior } })
    const response = await post()
    expect(await response.json()).toMatchObject({ score: 3, feedback: 'Partial', reason })
    expect(suggestPaperWriting).not.toHaveBeenCalled()
    const [, current, stableV4, legacy, previous, finish, release, releaseV4] = rpc.mock.calls.map(([,args]) => args.p_input)
    const fingerprint = createHash('sha256').update(JSON.stringify([
      'paper-writing-v3', 'test', null, 'java', actorId, 'existing', id, batchId, form, 1, studentId, 1, questionId,
      batch.sha256, [{ page: 1, ordinals: [1], selected: 1, missingAccepted: false }], context.roster, snapshot,
    ])).update('crop').digest('hex')
    expect(release).toEqual(legacy)
    expect(releaseV4).toEqual(stableV4)
    expect(previous.fingerprint).toBe(fingerprint)
    expect(current.fingerprint).not.toBe(fingerprint)
    expect(finish).toEqual({ ...current, suggestion: prior })
    rpc.mockResolvedValueOnce({ data: snapshot }).mockResolvedValueOnce({ data: { suggestion: prior } })
    expect((await post()).status).toBe(200)
    expect(rpc).toHaveBeenCalledTimes(10)
    expect(suggestPaperWriting).not.toHaveBeenCalled()
  })

  it('retries previous holds but never reuses or overwrites an invalid scored draft', async () => {
    for (const score of [null, 6]) {
      rpc.mockResolvedValueOnce({ data: snapshot }).mockResolvedValueOnce({ data: { claimed: true } })
        .mockResolvedValueOnce({ data: { claimed: true } })
        .mockResolvedValueOnce({ data: { claimed: true } })
        .mockResolvedValueOnce({ data: { suggestion: { ...mark, score, reason: 'Check' } } })
      expect((await post()).status).toBe(score === null ? 200 : 503)
    }
    expect(suggestPaperWriting).toHaveBeenCalledTimes(1)
    expect(rpc.mock.calls.filter(([,args]) => args.p_operation === 'finish')).toHaveLength(1)
  })

  it('releases only the new lease when an earlier reader is busy', async () => {
    rpc.mockResolvedValueOnce({ data: snapshot }).mockResolvedValueOnce({ data: { claimed: true } })
      .mockResolvedValueOnce({ error: { code: 'PT409', message: 'paper_writing_busy' } })
    expect((await post()).status).toBe(409)
    expect(rpc.mock.calls.map(([,args]) => args.p_operation)).toEqual(['source','claim','claim','release'])
    expect(rpc.mock.calls[3][1].p_input).toEqual(rpc.mock.calls[1][1].p_input)
    expect(suggestPaperWriting).not.toHaveBeenCalled()
  })

  it('rechecks the roster before publishing a compatible draft', async () => {
    rpc.mockResolvedValueOnce({ data: snapshot }).mockResolvedValueOnce({ data: { claimed: true } })
      .mockResolvedValueOnce({ data: { suggestion: mark } })
    vi.mocked(getPaperScanContext).mockResolvedValueOnce(context).mockResolvedValueOnce({ ...context, roster: [] })
    const response = await post()
    expect(response.status).toBe(409)
    expect(await response.text()).not.toContain(mark.responseText)
    expect(rpc.mock.calls.some(([,args]) => args.p_operation === 'finish')).toBe(false)
    expect(suggestPaperWriting).not.toHaveBeenCalled()
  })

  it('reuses the suggestion and refuses duplicate in-flight work', async () => {
    rpc.mockResolvedValueOnce({data:snapshot}).mockResolvedValueOnce({data:{suggestion:mark}})
    expect((await post()).status).toBe(200)
    rpc.mockResolvedValueOnce({data:snapshot}).mockResolvedValueOnce({error:{code:'PT409',message:'paper_writing_busy'}})
    expect((await post()).status).toBe(409)
    expect(suggestPaperWriting).not.toHaveBeenCalled()
  })
  it('rejects a changed enrollment or version while work is in flight', async () => {
    vi.mocked(suggestPaperWriting).mockImplementationOnce(async () => {
      vi.mocked(getPaperScanContext).mockResolvedValue({...context,roster:[]})
      return mark
    })
    expect((await post()).status).toBe(409)
    expect(rpc.mock.calls.some(([,args]) => args.p_operation === 'finish')).toBe(false)
  })
})

describe('teacher cached paper writing review', () => {
  const cacheRequest = { ...request, cacheOnly: true }
  const images = ['data:image/png;base64,Y3JvcA==']
  const operations = () => rpc.mock.calls.map(([,args]) => args.p_operation)

  it.each([false, 'true', null])('only accepts literal true for cache-only requests (%s)', async cacheOnly => {
    expect((await post({ ...request, cacheOnly })).status).toBe(400)
    expect(rpc).not.toHaveBeenCalled()
    expect(readWritingCrops).not.toHaveBeenCalled()
  })

  it.each(['PIKA_PAPER_HANDWRITING_ENABLED', 'PIKA_AI_API_ENABLED'])('honors the %s gate', async flag => {
    vi.stubEnv(flag, 'false')
    expect((await post(cacheRequest)).status).toBe(403)
    expect(rpc).not.toHaveBeenCalled()
    expect(readWritingCrops).not.toHaveBeenCalled()
  })

  it('rejects a different student match before reading the crop or cache', async () => {
    expect((await post({ ...cacheRequest, studentId: actorId })).status).toBe(409)
    expect(rpc).not.toHaveBeenCalled()
    expect(readWritingCrops).not.toHaveBeenCalled()
  })

  const peer = { id: '03490000-0000-4000-8000-000000000006', name: 'Former Peer' }
  const removed = {
    removed_student_id: peer.id,
    student: { profile: { first_name: ' Former ', last_name: 'Peer ' } },
  }
  function legacyKey(roster: typeof context.roster | {matchedStudent: typeof context.roster[number]}, version = 'paper-writing-v4') {
    return createHash('sha256').update(JSON.stringify([
      version, 'test', null, 'java', actorId, 'existing', id, batchId, form, 1, studentId, 1, questionId,
      batch.sha256, [{ page: 1, ordinals: [1], selected: 1, missingAccepted: false }], roster, snapshot,
    ])).update('crop').digest('hex')
  }
  function savedDraft(fingerprint: string, suggestion: unknown, older?: string) {
    const saved = new Map([[fingerprint, suggestion]])
    if (older) saved.set(older, mark)
    rpc.mockImplementation(async (_, {p_operation, p_input}) => ({
      data: p_operation === 'source' ? snapshot :
        saved.has(p_input.fingerprint) && ['lookup','claim'].includes(p_operation) ? { suggestion: saved.get(p_input.fingerprint) } :
        p_operation === 'claim' ? { claimed: true } : p_operation === 'lookup' ? { missing: true } : { saved: true },
    }))
  }

  it.each([
    ['Some writing is unclear. Compare the draft with the scan.', true],
    ['The two reads differ. Check the transcription.', true],
    ['Confirm whether the answer is blank.', false],
    ['The two marks differ. Check the rubric.', false],
  ] as const)('preserves the v4 hold on open and only retries eligible code once (%s)', async (reason, eligible) => {
    const before = { ...mark, responseText:'draft', feedback:'', score:null, reason }
    savedDraft(legacyKey({ matchedStudent: context.roster[0] }), before)
    const opened = await (await post(cacheRequest)).json()
    expect(opened).toMatchObject({ responseText:'draft', score:null, reason })
    expect(!!opened.retryable).toBe(eligible)
    expect(operations()).toEqual(['source','lookup','lookup'])
    expect(suggestPaperWriting).not.toHaveBeenCalled()
    vi.mocked(suggestPaperWriting).mockResolvedValueOnce({ ...mark, reason:PAPER_PROVISIONAL_REASON })
    const expected = eligible ? { score:3, reason:PAPER_PROVISIONAL_REASON } : { score:null, reason }
    expect(await (await post()).json()).toMatchObject(expected)
    const saved = rpc.mock.calls.find(([,args]) => args.p_operation === 'finish')![1].p_input
    expect(saved.fingerprint).not.toBe(legacyKey({ matchedStudent:context.roster[0] }))
    savedDraft(saved.fingerprint, saved.suggestion)
    expect(await (await post()).json()).toMatchObject(expected)
    expect(suggestPaperWriting).toHaveBeenCalledTimes(eligible ? 1 : 0)
  })

  it.each([true, false])('keeps the previous transcript on an empty retry (transient %s)', async retryable => {
    const prior = { ...mark, responseText: 'return count', feedback: '', score: null,
      reason: 'Some writing is unclear. Compare the draft with the scan.' }
    savedDraft(legacyKey(context.roster), prior)
    vi.mocked(suggestPaperWriting).mockResolvedValueOnce({
      responseText: '', score: null, feedback: '', reason: 'Could not complete both handwriting reads.', retryable,
    })
    const result = await (await post()).json()
    expect(result).toMatchObject({ responseText: prior.responseText, score: null, feedback: '', retryable,
      reason: expect.stringMatching(/earlier.*Could not complete both handwriting reads/i) })
    const saved = rpc.mock.calls.find(([,args]) => args.p_operation === 'finish')?.[1].p_input
    expect(Boolean(saved)).toBe(!retryable)
    if (saved) {
      expect(saved.suggestion.provenance).toEqual(prior.provenance)
      savedDraft(saved.fingerprint, saved.suggestion)
    }
    expect(await (await post(cacheRequest)).json()).toMatchObject({
      responseText: prior.responseText, score: null, reason: retryable ? prior.reason : result.reason,
    })
    expect(suggestPaperWriting).toHaveBeenCalledTimes(1)
  })

  it.each([3, null])('directs teachers to the full page for each adjusted crop with score %s', async score => {
    vi.mocked(readWritingCrops).mockResolvedValue({ images: [Buffer.from('inside')], adjustedCrop: true })
    savedDraft('unrelated', mark)
    const reason = score ? PAPER_PROVISIONAL_REASON : 'The two marks differ.'
    const suggestion = { ...mark, score, reason }
    vi.mocked(suggestPaperWriting).mockResolvedValueOnce(suggestion)
    const guidance = expect.stringMatching(/top edge.*full scanned page/i)
    expect(await (await post(cacheRequest)).json()).toMatchObject({ reason: guidance, score: null, retryable: true })
    expect(suggestPaperWriting).not.toHaveBeenCalled()
    expect(await (await post()).json()).toMatchObject({ reason: guidance, score })
    const saved = rpc.mock.calls.find(([,args]) => args.p_operation === 'finish')![1].p_input
    expect(saved.suggestion).toEqual(suggestion)
    savedDraft(saved.fingerprint, saved.suggestion)
    const reopened = await (await post(cacheRequest)).json()
    expect(reopened).toMatchObject({ reason: guidance, score })
    expect(reopened.reason).toContain(reason)
    expect(suggestPaperWriting).toHaveBeenCalledTimes(1)
  })

  it('retries a historical Python digit privacy hold only on an explicit read', async () => {
    const source = { ...snapshot, questionText:'Write a Python function that counts digits' }
    const reason = 'Privacy filtering changes the transcription. Read the scan and enter a mark.'
    from.mockReturnValue(rosterQuery([removed]))
    const old = createHash('sha256').update(JSON.stringify([
      'paper-writing-v4', 'test', null, 'python', actorId, 'existing', id, batchId, form, 1, studentId, 1, questionId,
      batch.sha256, [{ page: 1, ordinals: [1], selected: 1, missingAccepted: false }], [...context.roster, peer], source,
    ])).update('crop').digest('hex')
    savedDraft(old, { ...mark, score:null, responseText:'', feedback:'', reason })
    rpc.mockResolvedValueOnce({data:source})
    expect(await (await post(cacheRequest)).json()).toMatchObject({ score:null, reason, retryable:true })
    expect(suggestPaperWriting).not.toHaveBeenCalled()
    rpc.mockResolvedValueOnce({data:source})
    expect((await post()).status).toBe(200)
    expect(suggestPaperWriting).toHaveBeenCalledTimes(1)
  })

  it.each([
    ['Some writing is unclear. Compare the draft with the scan.', true],
    ['Privacy filtering changes the transcription. Read the scan and enter a mark.', true],
    ['Confirm whether the answer is blank.', false],
    ['The two marks differ. Check the rubric.', false],
    [PAPER_PROVISIONAL_REASON, false],
    [null,false],
  ] as const)('treats prior Python results as a one-time retry only for eligible holds (%s)', async (reason, retry) => {
    const source = { ...snapshot, questionText:'Write a Python function that counts digits' }
    const prior = createHash('sha256').update(JSON.stringify([
      'paper-writing-v5', 'test', null, 'python', actorId, 'existing', id, batchId, form, 1, studentId, 1, questionId,
      batch.sha256, [{page:1,ordinals:[1],selected:1,missingAccepted:false}], { matchedStudent:context.roster[0] }, source,
    ])).update('crop').digest('hex')
    const score = reason === null || reason === PAPER_PROVISIONAL_REASON ? 3 : null
    savedDraft(prior, { ...mark, reason, score })
    rpc.mockResolvedValueOnce({data:source})
    const open = await (await post(cacheRequest)).json()
    expect(open).toMatchObject({reason,score})
    expect(Boolean(open.retryable)).toBe(retry)
    expect(suggestPaperWriting).not.toHaveBeenCalled()
    rpc.mockResolvedValueOnce({data:source})
    if (retry) vi.mocked(suggestPaperWriting).mockResolvedValueOnce({ ...mark, reason, score:null })
    expect(await (await post()).json()).toMatchObject({reason,score})
    const saved = rpc.mock.calls.find(([,args]) => args.p_operation === 'finish')![1].p_input
    expect(saved.fingerprint).not.toBe(prior)
    savedDraft(saved.fingerprint, saved.suggestion)
    rpc.mockResolvedValueOnce({data:source})
    expect((await (await post(cacheRequest)).json()).retryable).toBeUndefined()
    rpc.mockResolvedValueOnce({data:source})
    expect(await (await post()).json()).toMatchObject({reason,score})
    expect(suggestPaperWriting).toHaveBeenCalledTimes(retry ? 1 : 0)
  })

  it.each([
    ['Some writing is unclear. Compare the draft with the scan.', true],
    ['The two reads differ. Check the transcription.', true, 'retun total'],
    ['The two reads differ. Check the transcription.', false, 'return total'],
    ['Some writing is unclear. Compare the draft with the scan.', false, 'retun total', 'Count digits'],
    ['Some writing is unclear. Compare the draft with the scan.', false, 'retun total', 'Write Python or JavaScript'],
    ['The two reads differ. Check the transcription.', false, 'return total + 1'],
    ['The two reads differ. Check the transcription.', false, 'retun other'],
    ['Privacy filtering changes the transcription. Read the scan and enter a mark.',false],
    [PYTHON_LOOP_REASON,false],
    ['Confirm whether the answer is blank.', false],
    ['The two marks differ. Check the rubric.', false],
    [PAPER_PROVISIONAL_REASON, false],
    [null,false],
  ] as const)('treats v6 Python results as a one-time retry only for eligible holds (%s)', async (
    reason, retry, tail = 'retun total', questionText = 'Write a Python function that counts digits',
  ) => {
    const source = { ...snapshot, testTitle:'Python', questionText }
    const prior = createHash('sha256').update(JSON.stringify([
      'paper-writing-v6', 'test', null, 'python', actorId, 'existing', id, batchId, form, 1, studentId, 1, questionId,
      batch.sha256, [{page:1,ordinals:[1],selected:1,missingAccepted:false}], { matchedStudent:context.roster[0] }, source,
    ])).update('crop').digest('hex')
    const score = reason === null || reason === PAPER_PROVISIONAL_REASON || reason === PYTHON_LOOP_REASON ? 3 : null
    const responseText = 'total = 0\n  for n in nums:\n    total += n\n  ' + tail
    savedDraft(prior, { ...mark, responseText, reason, score })
    rpc.mockResolvedValueOnce({data:source})
    const open = await (await post(cacheRequest)).json()
    expect(open).toMatchObject({reason,score})
    expect(Boolean(open.retryable)).toBe(retry)
    expect(suggestPaperWriting).not.toHaveBeenCalled()
    rpc.mockResolvedValueOnce({data:source})
    if (retry) vi.mocked(suggestPaperWriting).mockResolvedValueOnce({ ...mark, reason, score:null })
    expect(await (await post()).json()).toMatchObject({reason,score})
    const saved = rpc.mock.calls.find(([,args]) => args.p_operation === 'finish')![1].p_input
    expect(saved.fingerprint).not.toBe(prior)
    savedDraft(saved.fingerprint, saved.suggestion)
    rpc.mockResolvedValueOnce({data:source})
    expect((await (await post(cacheRequest)).json()).retryable).toBeUndefined()
    rpc.mockResolvedValueOnce({data:source})
    expect(await (await post()).json()).toMatchObject({reason,score})
    expect(suggestPaperWriting).toHaveBeenCalledTimes(retry ? 1 : 0)
  })

  it('keeps a new Python loop mark provisional on save and reopen', async () => {
    const source = { ...snapshot, questionText:'Write a Python function for a running total' }
    savedDraft('unrelated',mark)
    const result = { ...mark, reason:PYTHON_LOOP_REASON }
    vi.mocked(suggestPaperWriting).mockResolvedValueOnce(result)
    rpc.mockResolvedValueOnce({data:source})
    expect(await (await post()).json()).toMatchObject({score:3,reason:PYTHON_LOOP_REASON})
    const saved = rpc.mock.calls.find(([,args]) => args.p_operation === 'finish')![1].p_input
    expect(saved.suggestion).toEqual(result)
    savedDraft(saved.fingerprint,saved.suggestion)
    rpc.mockResolvedValueOnce({data:source})
    expect(await (await post(cacheRequest)).json()).toMatchObject({score:3,reason:PYTHON_LOOP_REASON})
    expect(suggestPaperWriting).toHaveBeenCalledTimes(1)
  })

  it('does not turn a current v5 hold into an endless provider retry', async () => {
    const reason = 'Some writing is unclear. Compare the draft with the scan.'
    savedDraft(legacyKey({matchedStudent:context.roster[0]}, 'paper-writing-v5'), { ...mark, score:null, reason })
    expect((await (await post(cacheRequest)).json()).retryable).toBeUndefined()
    expect(await (await post()).json()).toMatchObject({score:null,reason})
    expect(suggestPaperWriting).not.toHaveBeenCalled()
  })

  it('keeps a new draft across unrelated enrollment changes and rejects different crop bytes', async () => {
    vi.mocked(getPaperScanContext).mockResolvedValue({ ...context, roster: [...context.roster, peer] })
    expect((await post()).status).toBe(200)
    const saved = rpc.mock.calls.find(([,args]) => args.p_operation === 'finish')![1].p_input
    savedDraft(saved.fingerprint, saved.suggestion)
    vi.mocked(getPaperScanContext).mockResolvedValue(context)
    rpc.mockClear()
    expect(await (await post(cacheRequest)).json()).toMatchObject({ score: 3 })
    expect(operations()).toEqual(['source','lookup'])
    vi.mocked(readWritingCrops).mockResolvedValue({ images: [Buffer.from('different')], adjustedCrop: false })
    expect(await (await post(cacheRequest)).json()).toMatchObject({ uncached: true })
    expect(suggestPaperWriting).toHaveBeenCalledTimes(1)
  })

  it.each([true, false])('recovers the exact older roster without changing the match or regrading (cacheOnly=%s)', async cacheOnly => {
    const query = rosterQuery([removed])
    from.mockReturnValue(query)
    const old = legacyKey([...context.roster, peer])
    savedDraft(old, { ...mark, reason: PAPER_PROVISIONAL_REASON })
    const response = await post(cacheOnly ? cacheRequest : request)
    expect(await response.json()).toMatchObject({ score: 3, reason: PAPER_PROVISIONAL_REASON })
    expect(query.select).toHaveBeenCalledWith(expect.stringContaining('student_profiles!student_profiles_user_id_fkey'))
    expect(query.eq).toHaveBeenCalledWith('classroom_id', snapshot.classroomId)
    expect(query.gt).toHaveBeenCalledWith('removed_at', batch.createdAt)
    expect(rpc.mock.calls.every(([,args]) => args.p_student_id === studentId)).toBe(true)
    expect(JSON.stringify(rpc.mock.calls)).not.toContain(peer.id)
    if (cacheOnly) expect(operations().every(op => ['source','lookup'].includes(op))).toBe(true)
    else expect(rpc.mock.calls.find(([,args]) => args.p_operation === 'finish')![1].p_input.fingerprint).not.toBe(old)
    expect(suggestPaperWriting).not.toHaveBeenCalled()
  })

  it('checks the exact current whole-roster draft before older drafts, retaining holds', async () => {
    const roster = [...context.roster, peer]
    vi.mocked(getPaperScanContext).mockResolvedValue({ ...context, roster })
    savedDraft(legacyKey(roster), { ...mark, score: null, reason: 'Check' }, legacyKey(context.roster))
    expect(await (await post(cacheRequest)).json()).toMatchObject({ score: null, reason: 'Check' })
    expect(from).not.toHaveBeenCalled()
    expect(operations()).toEqual(['source','lookup','lookup','lookup'])
  })

  it('does not look behind a current unscored v3 hold for a historical mark', async () => {
    from.mockReturnValue(rosterQuery([removed]))
    savedDraft(legacyKey(context.roster, 'paper-writing-v3'), { ...mark, score: null, reason: 'Check' },
      legacyKey([...context.roster, peer], 'paper-writing-v3'))
    expect(await (await post(cacheRequest)).json()).toEqual({ uncached: true, images })
    expect(from).not.toHaveBeenCalled()
    expect(suggestPaperWriting).not.toHaveBeenCalled()
  })

  it('does not recover an inexact previous roster or expose a draft after access changes', async () => {
    savedDraft(legacyKey([...context.roster, peer]), mark)
    from.mockReturnValueOnce(rosterQuery([{ ...removed, student: { profile: { first_name: 'Different', last_name: 'Peer' } } }]))
    expect(await (await post(cacheRequest)).json()).toEqual({ uncached: true, images })
    from.mockReturnValueOnce(rosterQuery([removed]))
    vi.mocked(getPaperScanContext).mockResolvedValueOnce(context).mockResolvedValueOnce({ ...context, roster: [] })
    expect((await post(cacheRequest)).status).toBe(409)
    expect(suggestPaperWriting).not.toHaveBeenCalled()
  })

  it('backs off when an older worker is reading the same answer after a roster change', async () => {
    from.mockReturnValue(rosterQuery([removed]))
    const busy = legacyKey([...context.roster, peer])
    rpc.mockImplementation(async (_, { p_operation, p_input }) => {
      if (p_operation === 'source') return { data: snapshot }
      if (p_input.fingerprint === busy) return { error: { code: 'PT409', message: 'paper_writing_busy' } }
      return { data: { claimed: true } }
    })
    expect((await post()).status).toBe(409)
    expect(operations()).toEqual(['source','claim','claim','claim','claim','claim','release','release','release','release'])
    const keys = rpc.mock.calls.slice(1).map(([,args]) => args.p_input)
    expect(keys.slice(5)).toEqual(keys.slice(0, 4).reverse())
    expect(suggestPaperWriting).not.toHaveBeenCalled()
  })

  it('releases the stable and both compatibility leases on a failed historical lookup', async () => {
    vi.mocked(getPaperScanContext).mockResolvedValue({ ...context, roster: [...context.roster, peer] })
    const query = rosterQuery([])
    query.limit.mockResolvedValue({ error: { code: 'unavailable' }, data: null })
    from.mockReturnValue(query)
    expect((await post()).status).toBe(503)
    expect(operations()).toEqual(['source','claim','claim','claim','claim','release','release','release','release'])
    const keys = rpc.mock.calls.slice(1).map(([,args]) => args.p_input)
    expect(keys.slice(4)).toEqual(keys.slice(0, 4).reverse())
    expect(suggestPaperWriting).not.toHaveBeenCalled()
  })

  it.each([null, 3])('uses only positive v3 drafts from earlier rosters (score=%s)', async score => {
    from.mockReturnValue(rosterQuery([removed]))
    savedDraft(legacyKey([...context.roster, peer], 'paper-writing-v3'), { ...mark, score })
    const response = await post(cacheRequest)
    expect(await response.json()).toMatchObject(score === null ? { uncached: true } : { score })
    expect(suggestPaperWriting).not.toHaveBeenCalled()
  })

  it('loads a current draft with its crop using only one lookup', async () => {
    rpc.mockResolvedValueOnce({ data: snapshot }).mockResolvedValueOnce({ data: { suggestion: mark } })
    const response = await post(cacheRequest)
    expect(response.status).toBe(200)
    expect(response.headers.get('cache-control')).toBe('private, no-store')
    expect(await response.json()).toEqual({
      responseText: mark.responseText, score: 3, feedback: 'Partial', reason: null, images,
    })
    expect(operations()).toEqual(['source','lookup'])
    expect(rpc.mock.calls[1][1].p_input).toEqual({
      fingerprint: expect.stringMatching(/^[a-f0-9]{64}$/), lease: expect.any(String), snapshot,
    })
    expect(suggestPaperWriting).not.toHaveBeenCalled()
  })

  it('reads a compatible scored v3 draft without promoting it', async () => {
    rpc.mockResolvedValueOnce({ data: snapshot }).mockResolvedValueOnce({ data: { missing: true } })
      .mockResolvedValueOnce({ data: { missing: true } }).mockResolvedValueOnce({ data: { missing: true } })
      .mockResolvedValueOnce({ data: { suggestion: { ...mark, reason: PAPER_PROVISIONAL_REASON } } })
    const response = await post(cacheRequest)
    expect(response.status).toBe(200)
    expect(await response.json()).toMatchObject({ score: 3, reason: PAPER_PROVISIONAL_REASON, images })
    expect(operations()).toEqual(['source','lookup','lookup','lookup','lookup'])
    expect(rpc.mock.calls[4][1].p_input.fingerprint).toBe(legacyKey(context.roster, 'paper-writing-v3'))
    expect(suggestPaperWriting).not.toHaveBeenCalled()
  })

  it.each([{ missing: true }, { suggestion: { ...mark, score: null, reason: 'Check' } }])(
    'returns only the crop when there is no reusable draft (%o)', async prior => {
      rpc.mockResolvedValueOnce({ data: snapshot }).mockResolvedValueOnce({ data: { missing: true } })
        .mockResolvedValueOnce({ data: { missing: true } }).mockResolvedValueOnce({ data: { missing: true } })
        .mockResolvedValueOnce({ data: prior })
      const response = await post(cacheRequest)
      expect(response.status).toBe(200)
      expect(await response.json()).toEqual({ uncached: true, images })
      expect(operations()).toEqual(['source','lookup','lookup','lookup','lookup'])
      expect(suggestPaperWriting).not.toHaveBeenCalled()
    },
  )

  it.each([{ suggestion: mark }, { missing: true }])('rechecks the roster before exposing a draft or crop (%o)', async lookup => {
    rpc.mockResolvedValueOnce({ data: snapshot }).mockResolvedValueOnce({ data: lookup })
      .mockResolvedValueOnce({ data: { missing: true } }).mockResolvedValueOnce({ data: { missing: true } })
      .mockResolvedValueOnce({ data: { missing: true } })
    vi.mocked(getPaperScanContext).mockResolvedValueOnce(context).mockResolvedValueOnce({ ...context, roster: [] })
    const response = await post(cacheRequest)
    expect(response.status).toBe(409)
    const body = await response.text()
    expect(body).not.toContain(mark.responseText)
    expect(body).not.toContain(images[0])
    expect(operations()).toEqual('suggestion' in lookup ? ['source','lookup'] : ['source','lookup','lookup','lookup','lookup'])
    expect(suggestPaperWriting).not.toHaveBeenCalled()
  })

  it('refuses an invalid cached mark and changed ownership without falling through to grading', async () => {
    rpc.mockResolvedValueOnce({ data: snapshot }).mockResolvedValueOnce({ data: { suggestion: { ...mark, score: 5 } } })
    expect((await post(cacheRequest)).status).toBe(503)
    expect(operations()).toEqual(['source','lookup'])

    rpc.mockClear()
    rpc.mockResolvedValueOnce({ data: snapshot }).mockResolvedValueOnce({ error: { code: 'PT403' } })
    expect((await post(cacheRequest)).status).toBe(403)
    expect(operations()).toEqual(['source','lookup'])
    expect(suggestPaperWriting).not.toHaveBeenCalled()
  })
})

it('releases transient failures so retry can grade while keeping the useful reading', async () => {
  vi.mocked(suggestPaperWriting).mockResolvedValueOnce({
    responseText: 'return 7;', feedback: '', score: null, reason: 'Retry', retryable: true,
  })
  const response = await post()
  expect(await response.json()).toMatchObject({ responseText: 'return 7;', score: null, retryable: true })
  expect(rpc.mock.calls.map(([,args]) => args.p_operation)).toEqual(['source','claim','claim','claim','claim','release','release','release','release'])
  const [, active, v4, legacy, prior, dropPrior, dropLegacy, dropV4, dropActive] = rpc.mock.calls.map(([,args]) => args.p_input)
  expect(dropV4).toEqual(v4)
  expect(dropActive).toEqual(active)
  expect(dropPrior).toEqual(prior)
  expect(dropLegacy).toEqual(legacy)
  expect((await post()).status).toBe(200)
  expect(suggestPaperWriting).toHaveBeenCalledTimes(2)
})

it('denies changed ownership at the last write even after a valid suggestion', async () => {
  rpc.mockResolvedValueOnce({data:snapshot}).mockResolvedValueOnce({data:{claimed:true}})
    .mockResolvedValueOnce({data:{claimed:true}}).mockResolvedValueOnce({data:{claimed:true}})
    .mockResolvedValueOnce({data:{claimed:true}}).mockResolvedValueOnce({error:{code:'PT403'}})
  const response = await post()
  expect(response.status).toBe(403)
  expect(await response.text()).not.toContain(mark.responseText)
})

it('never accepts a missing required answer page as an empty response', async () => {
  vi.mocked(readWritingCrops).mockRejectedValueOnce(new ApiError(422,'No writing area'))
  const response = await post()
  expect(response.status).toBe(422)
  expect(suggestPaperWriting).not.toHaveBeenCalled()
  expect(rpc.mock.calls.map(([,args]) => args.p_operation)).toEqual(['source'])
})

it.each([true,false])('resolves online references only for the same unkeyed grading context (valid=%s)', async valid => {
  const { buildTestOpenResponseReferenceCacheKey } = await import('@/lib/ai-test-grading')
  const cacheKey = buildTestOpenResponseReferenceCacheKey({
    testTitle: snapshot.testTitle, questionText: snapshot.questionText, maxPoints: valid ? 4 : 8,
    model: 'test', isCodingQuestion: true,
  })
  const query = {
    select: vi.fn().mockReturnThis(), eq: vi.fn().mockReturnThis(),
    maybeSingle: vi.fn().mockResolvedValue({ data: {
      ai_reference_cache_key: cacheKey, ai_reference_cache_model:'test', ai_reference_cache_answers:['return 7;'],
    } }),
  }
  from.mockReturnValueOnce(query)
  rpc.mockResolvedValueOnce({data:{...snapshot,answerKey:null}})
  expect((await post()).status).toBe(200)
  expect(query.eq).toHaveBeenCalledWith('test_id',id)
  expect(query.eq).toHaveBeenCalledWith('id',questionId)
  expect(vi.mocked(suggestPaperWriting).mock.calls[0][0].question.referenceAnswers).toEqual(valid ? ['return 7;'] : null)
})

describe('saved writing batches', () => {
  const second = '03490000-0000-4000-8000-00000000000a'
  const lookup = { studentId, version: 1, cacheOnly: true, questionIds: [questionId, second] }
  beforeEach(() => {
    rpc.mockImplementation(async (_, { p_operation, p_question_id }) => ({
      data: p_operation === 'source' ? snapshot : p_question_id === second ? { missing: true } : { suggestion: mark },
    }))
  })

  it('rejects mixed, unbounded or non-lookup requests before accessing scans', async () => {
    for (const change of [
      { cacheOnly: undefined }, { cacheOnly: false }, { questionId }, { pages: [1] },
      { questionIds: [questionId] }, { questionIds: [second, second.toUpperCase()] },
      { questionIds: [questionId, 'invalid'] },
      { questionIds: Array.from({ length: 7 }, (_, i) => questionId.slice(0, -1) + i) },
    ]) expect((await post({ ...lookup, ...change })).status).toBe(400)
    expect(getPaperScanBatch).not.toHaveBeenCalled()
    expect(rpc).not.toHaveBeenCalled()
  })

  it('returns only matching drafts and crops with the same single-answer fingerprints, without claims', async () => {
    const single = await Promise.all(lookup.questionIds.map(async id =>
      (await post({ ...request, questionId: id, cacheOnly: true })).json()))
    const fingerprints = () => rpc.mock.calls.filter(([, a]) => a.p_operation === 'lookup')
      .map(([, a]) => [a.p_question_id, a.p_input.fingerprint]).sort()
    const expected = fingerprints()
    rpc.mockClear()
    vi.mocked(getPaperScanContext).mockClear()
    const response = await post(lookup)
    expect(response.status).toBe(200)
    expect(response.headers.get('cache-control')).toContain('no-store')
    expect(await response.json()).toEqual({ readings: lookup.questionIds.map((id, i) => ({ questionId: id, result: single[i] })) })
    expect(single[1]).toMatchObject({ uncached: true })
    expect(fingerprints()).toEqual(expected)
    expect(rpc.mock.calls.every(([, a]) => ['source', 'lookup'].includes(a.p_operation))).toBe(true)
    expect(getPaperScanContext).toHaveBeenCalledTimes(2)
    expect(getPaperScanContext).toHaveBeenLastCalledWith(expect.objectContaining({ gradingRead: true }))
    expect(suggestPaperWriting).not.toHaveBeenCalled()
  })

  it('isolates an unreadable answer without losing its neighbor', async () => {
    vi.mocked(readWritingCrops).mockRejectedValueOnce(new ApiError(422, 'Manual review'))
    const response = await post({ ...lookup, questionIds: [second, questionId] })
    expect(await response.json()).toMatchObject({ readings: [
      { questionId: second, result: { error: 'Manual review' } },
      { questionId, result: { score: 3 } },
    ] })
  })

  it('keeps the first reading when only a split answer has a conflicting continuation QR', async () => {
    const split = { ...snapshot, regions: [...snapshot.regions, { ...snapshot.regions[0], page: 2, firstLine: 10 }] }
    rpc.mockResolvedValueOnce({ data: snapshot }).mockResolvedValueOnce({ data: { suggestion: mark } })
      .mockResolvedValueOnce({ data: split })
    vi.mocked(readWritingCrops).mockImplementation(async (_, _batch, _booklet, regions) => {
      if (regions.some(region => region.page === 2)) throw new PaperPageCodeConflict()
      return { images: [Buffer.from('crop')], adjustedCrop: false }
    })
    const response = await post(lookup)
    expect(response.status).toBe(200)
    const { readings } = await response.json()
    expect(readings[0]).toMatchObject({ questionId, result: { score: 3, images: ['data:image/png;base64,Y3JvcA=='] } })
    expect(readings[1]).toEqual({ questionId: second, result: { error: new PaperPageCodeConflict().message } })
    expect(suggestPaperWriting).not.toHaveBeenCalled()
  })

  it('tags only page-local conflicts on a saved single, preserving its status and message', async () => {
    const conflict = new PaperPageCodeConflict()
    vi.mocked(readWritingCrops).mockRejectedValue(conflict)
    const response = await post({ ...request, cacheOnly: true })
    expect(response.status).toBe(409)
    expect(response.headers.get('cache-control')).toContain('no-store')
    expect(response.headers.get('X-Pika-Paper-Conflict')).toBe('page-code')
    expect(await response.json()).toEqual({ error: conflict.message })
    expect((await post()).headers.has('X-Pika-Paper-Conflict')).toBe(false)
    const stale = await post({ ...request, cacheOnly: true, version: 2 })
    expect(stale.status).toBe(409)
    expect(stale.headers.has('X-Pika-Paper-Conflict')).toBe(false)
  })

  it('rejects the entire batch on a range integrity conflict', async () => {
    vi.mocked(readWritingCrops).mockResolvedValueOnce({ images: [Buffer.from('crop')], adjustedCrop: false })
      .mockRejectedValueOnce(new ApiError(409, 'Scan changed'))
    const response = await post(lookup)
    expect(response.status).toBe(409)
    expect(await response.json()).toEqual({ error: 'Scan changed' })
  })

  it('discards every result on revocation or a change during the batch', async () => {
    rpc.mockResolvedValueOnce({ data: snapshot }).mockResolvedValueOnce({ data: { suggestion: mark } })
      .mockResolvedValueOnce({ error: { code: 'PT403' } })
    const denied = await post(lookup)
    expect(denied.status).toBe(403)
    expect(await denied.text()).not.toContain('data:image')
    vi.mocked(getPaperScanBatch).mockResolvedValueOnce(batch).mockResolvedValueOnce({ ...batch, storagePath: 'changed' })
    const stale = await post(lookup)
    expect(stale.status).toBe(409)
    expect(await stale.text()).not.toContain(mark.responseText)
    expect(suggestPaperWriting).not.toHaveBeenCalled()
  })

  it('rejects an oversized combined response before releasing images', async () => {
    vi.mocked(readWritingCrops).mockResolvedValue({ images: [Buffer.alloc(1_510_000)], adjustedCrop: false })
    const response = await post(lookup)
    expect(response.status).toBe(413)
    expect(await response.text()).not.toContain('data:image')
  })
})
