import { NextRequest, NextResponse } from 'next/server'
import { beforeEach, afterEach, describe, expect, it, vi } from 'vitest'
import { requireAuth } from '@/lib/auth'
import { GET as detail } from '@/app/api/student/tests/[id]/route'
import { POST as start } from '@/app/api/student/tests/[id]/start/route'
import { GET as recover, PATCH as save } from '@/app/api/student/tests/[id]/attempt/route'
import { POST as submit } from '@/app/api/student/tests/[id]/respond/route'
import { GET as session } from '@/app/api/student/tests/[id]/session-status/route'
import { GET as history } from '@/app/api/student/tests/[id]/history/route'
import { POST as focus } from '@/app/api/student/tests/[id]/focus-events/route'
import { GET as results } from '@/app/api/student/tests/[id]/results/route'
import { GET as file } from '@/app/api/student/tests/[id]/documents/[docId]/file/route'
import { GET as snapshot } from '@/app/api/student/tests/[id]/documents/[docId]/snapshot/route'
import { resolveTestDocumentUploadContentTypes } from '@/lib/server/test-document-content-types'
import { buildPrivateStorageRedirect, buildPublicStorageCompatibilityRedirect, getPrivateStorageContentType } from '@/lib/server/direct-storage-delivery'
import { buildSnapshotResponse } from '@/lib/server/test-document-snapshots'
import type { TestLearnerOperation } from '@/lib/validations/contextual-test-learner-workflow'

vi.mock('@/lib/auth', () => ({ requireAuth: vi.fn(), requireRole: vi.fn() }))
const rpc = vi.fn()
const download = vi.fn()
vi.mock('@/lib/supabase', () => ({ getServiceRoleClient: vi.fn(() => ({ rpc, storage: { from: () => ({ download }) } })) }))
vi.mock('@/lib/server/test-document-content-types', () => ({ resolveTestDocumentUploadContentTypes: vi.fn(async documents => documents) }))
vi.mock('@/lib/server/direct-storage-delivery', () => ({ getPrivateStorageContentType: vi.fn(async () => 'application/pdf'),
  buildPrivateStorageRedirect: vi.fn(async () => NextResponse.redirect('https://storage.example.test/signed', 302)),
  buildPublicStorageCompatibilityRedirect: vi.fn(async () => NextResponse.redirect('https://storage.example.test/public', 302)) }))
vi.mock('@/lib/server/test-document-snapshots', () => ({ buildSnapshotResponse: vi.fn(async () => new NextResponse('<p>Safe snapshot</p>', { headers: { 'content-security-policy': "default-src 'none'" } })) }))

const actor = '11111111-1111-4111-8111-111111111111', classroom = '22222222-2222-4222-8222-222222222222'
const testId = '33333333-3333-4333-8333-333333333333', docId = '44444444-4444-4444-8444-444444444444'
const attemptId = '55555555-5555-4555-8555-555555555555', questionId = '66666666-6666-4666-8666-666666666666'
const objectId = '77777777-7777-4777-8777-777777777777', historyId = '88888888-8888-4888-8888-888888888888'
const stamp = '2026-10-10T12:00:00Z'
const answers = { [questionId]: { question_type: 'multiple_choice', selected_option: 1 } }
const attempt = { id: attemptId, test_id: testId, student_id: actor, responses: answers, is_submitted: false, submitted_at: null,
  created_at: stamp, updated_at: stamp, draft_revision: 12 }
const question = { id: questionId, test_id: testId, question_type: 'multiple_choice', question_text: 'Q', options: ['A','B'],
  points: 5, response_max_chars: 5000, response_monospace: false, position: 0, created_at: stamp, updated_at: stamp }
const state = { test: { id: testId, classroom_id: classroom, test_date: null, title: 'T', status: 'active', show_results: true, documents: [],
  position: 0, created_at: stamp, updated_at: stamp }, attempt: { id: attemptId, is_submitted: false, returned_at: null,
  closed_for_grading_at: null, draft_revision: 12 }, access_state: null, has_submitted: false }
const historyEntry = { id: historyId, test_attempt_id: attemptId, patch: null, snapshot: answers, word_count: 1,
  char_count: JSON.stringify(answers).length, paste_word_count: 0, keystroke_count: 0, trigger: 'baseline', created_at: stamp }
const path = `classrooms/${classroom}/tests/${testId}/documents/${docId}/${objectId}.pdf`
const document = { id: docId, title: 'PDF', source: 'upload', storage_bucket: 'test-documents', storage_path: path, managed_object_id: objectId }
const material = { document, content_type: 'application/pdf', object: { id: objectId, classroom_id: classroom,
  storage_path: path, status: 'ready', purpose: 'teacher_test_material', content_type: 'application/pdf' } }
const ctx = { params: Promise.resolve({ id: testId, docId }) }
const req = (method = 'GET', body?: unknown, headers?: HeadersInit) => new NextRequest(`http://localhost/api/student/tests/${testId}`, { method,
  ...(body === undefined ? { headers } : { headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) }) })
type Args = { p_operation: TestLearnerOperation; p_payload: Record<string, unknown> }
let resultFor: (args: Args) => unknown
let errorFor: (args: Args) => string | undefined
let inlineHistoryFor: ((args: Args) => unknown) | undefined
let reviewMode: 'online' | 'marks' | 'review' | 'replaced' | 'recalled' | null
// Legacy flow assertions exclude the definitively missing 335 capability probe.
const calls = () => rpc.mock.calls.filter(([name]) => name !== 'paper_test_review_v1'
  && (inlineHistoryFor || name !== 'test_learner_save_with_history_v1')).map(([,args]) => args.p_operation)
const rpcNames = () => rpc.mock.calls.map(([name]) => name)
const missingMutation = { data: null, status: 404, error: { code: 'PGRST202',
  message: 'Could not find the function public.test_learner_self_mutation_v1(p_actor_id, p_deadline, p_operation, p_payload, p_test_id) in the schema cache' } }
const missingWithHistory = { ...missingMutation, error: { ...missingMutation.error,
  message: missingMutation.error.message.replace('test_learner_self_mutation_v1', 'test_learner_save_with_history_v1') } }
describe('contextual learner Test positive dispatcher and dependent boundaries', () => {
  beforeEach(() => {
    vi.clearAllMocks(); vi.stubEnv('PIKA_CLASSROOM_EXPERIENCE_ADMISSION', JSON.stringify({ version: 1, admittedUserIds: [actor] }))
    vi.mocked(requireAuth).mockResolvedValue({ id: actor, role: 'teacher', email: 'free-member@example.test' })
    errorFor = () => undefined
    inlineHistoryFor = undefined
    reviewMode = 'online'
    resultFor = ({ p_operation }) => ({
      inspect: { access_mode: 'member' }, start: { questions: [question], attempt }, recover: { attempt },
      detail: { state, attempt, questions: [question], submitted_responses: {}, focus_events: [] }, session: { state },
      history: { history: [historyEntry], attemptId }, focus: { event_id: objectId, focus_events: [] },
      save: { created: false, previous_responses: {}, attempt }, submit: { attempt_id: attemptId, submitted_at: stamp, inserted_responses: 1, draft_revision: 12 },
      'history-plan': { attempt, last_history: null }, 'history-write': { historyEntry }, document: material,
      results: { state: { ...state, attempt: { ...state.attempt, returned_at: stamp, is_submitted: true }, access_state: 'closed', has_submitted: true },
        results: [], my_responses: {}, question_results: [], summary: { earned_points: 0, possible_points: 0, percent: 0 } },
    }[p_operation])
    rpc.mockImplementation((_name, args: Args & { p_expected_attempt_id?: string; p_require_return?: boolean }) => ({ abortSignal: async () => {
      if (_name === 'paper_returned_questions_v1') return {
        data: [{ question_id: questionId, question_text: 'Printed', options: ['A', 'B'] }], error: null,
      }
      if (_name === 'paper_test_review_v1') {
        if (reviewMode === 'replaced' || reviewMode === 'recalled') {
          if (args.p_expected_attempt_id === attemptId && (reviewMode === 'replaced' || args.p_require_return)) {
            return { data: null, error: { code: 'PT409' } }
          }
          return { data: { mode: 'online' }, error: null }
        }
        return reviewMode ? { data: { mode: reviewMode }, error: null } : { data: null, error: { code: 'PGRST202' } }
      }
      if (_name === 'read_test_session_for_member_v1') return { data: null, status: 404,
        error: { code: 'PGRST202', message: 'Could not find the function public.read_test_session_for_member_v1' } }
      const withHistory = _name === 'test_learner_save_with_history_v1'
      if (withHistory && !inlineHistoryFor) return missingWithHistory
      const code = errorFor(args)
      // SDK replies are JSON-decoded trees, not aliased fixture object graphs.
      const witness = { version: 1, actor_id: actor, classroom_id: classroom, test_id: testId, subject_id: actor,
        operation: args.p_operation, result: resultFor(args) }
      const plan = withHistory ? inlineHistoryFor?.(args) : null
      const history = typeof plan === 'string' ? plan : plan == null ? null : JSON.stringify(plan)
      return code ? { data: null, error: { code, message: 'private failure' } } : JSON.parse(JSON.stringify({ error: null,
        data: withHistory ? { mutation: witness, history } : witness }))
    } }))
  })
  afterEach(() => vi.unstubAllEnvs())
  it('preserves Start, recovery, focus, history and returned-results response envelopes for a free teacher-role member', async () => {
    expect(await (await start(req('POST'),ctx)).json()).toEqual({ started: true, questions: [question], attempt })
    expect(await (await recover(req(),ctx)).json()).toEqual({ attempt })
    expect(await (await history(req(),ctx)).json()).toEqual({ history: [historyEntry], attemptId })
    expect(await (await focus(req('POST',{ session_id: 's', event_type: 'away_start' }),ctx)).json()).toMatchObject({ success: true })
    const returned = await results(req(),ctx)
    expect(returned.status).toBe(200); expect(await returned.json()).toMatchObject({ test: { returned_at: stamp }, results: [], question_results: [] })
  })
  it('returns safe detail only after the MIME enrichment access recheck', async () => {
    const response = await detail(req(),ctx); const value = await response.json()
    expect(response.status).toBe(200); expect(value).toMatchObject({ questions: [question], student_responses: answers, draft_revision: 12 })
    expect(calls()).toEqual(['inspect','detail','detail']); expect(resolveTestDocumentUploadContentTypes).toHaveBeenCalledOnce()
    expect(JSON.stringify(value)).not.toMatch(/correct_option|sample_solution|score|feedback|ai_reference/)
  })

  it('keeps the contextual paper detail safe and blocks papers from opening as browser attempts', async () => {
    reviewMode = 'review'
    const base = resultFor
    const submitted = { ...attempt, is_submitted: true, submitted_at: stamp }
    resultFor = args => {
      if (args.p_operation === 'recover') return { attempt: submitted }
      if (args.p_operation !== 'detail') return base(args)
      return {
        state: { ...state, has_submitted: true, attempt: { ...state.attempt, is_submitted: true },
          test: { ...state.test, documents: [document] } },
        attempt: submitted, questions: [question], submitted_responses: answers, focus_events: [],
      }
    }
    const response = await detail(req(), ctx)
    expect(response.status).toBe(200)
    expect(await response.json()).toMatchObject({
      test: { documents: [], student_status: 'responded' },
      questions: [], student_responses: {}, draft_revision: null,
    })
    expect(rpc).toHaveBeenCalledWith('paper_test_review_v1', {
      p_actor_id: actor, p_test_id: testId, p_actor_mode: 'shared', p_audience: 'student',
      p_expected_attempt_id: attemptId,
    })
    expect(resolveTestDocumentUploadContentTypes).not.toHaveBeenCalled()
    expect(await (await history(req(), ctx)).json()).toEqual({ history: [], attemptId: null })
    const recovery = await recover(req(), ctx)
    expect(recovery.status).toBe(403)
    expect(await recovery.json()).not.toHaveProperty('attempt')
    expect((await file(req(), ctx)).status).toBe(404)
    expect((await snapshot(req(), ctx)).status).toBe(404)
    expect(buildPrivateStorageRedirect).not.toHaveBeenCalled()
    expect(buildSnapshotResponse).not.toHaveBeenCalled()
  })

  it.each([
    { mode: 'marks', headers: { 'x-pika-scan-viewer': '1', 'user-agent': 'Windows NT' }, expected: 'marks' },
    { mode: 'review', headers: { 'x-pika-scan-viewer': '1', 'user-agent': 'Android' }, expected: 'desktop' },
    { mode: 'review', headers: { 'x-pika-scan-viewer': '1', 'user-agent': 'Windows NT' }, expected: 'full' },
    { mode: 'replaced', headers: {}, expected: 'conflict' },
    { mode: 'recalled', headers: {}, expected: 'conflict' },
    { mode: null, headers: {}, expected: 'unavailable' },
  ] as const)('projects returned paper results for $mode / $expected', async ({ mode, headers, expected }) => {
    reviewMode = mode
    const base = resultFor
    const answer = { question_id: questionId, question_type: 'multiple_choice', question_text: 'Q',
      options: ['A', 'B'], points: 5, response_max_chars: 5000, response_monospace: false, sample_solution: null,
      correct_option: 0, selected_option: 1, response_text: null, score: 0, feedback: 'Review your work',
      graded_at: stamp, is_correct: false }
    const aggregate = { question_id: questionId, question_text: 'Q', options: ['A', 'B'], counts: [2, 1], total_responses: 3 }
    resultFor = args => args.p_operation === 'results' ? { ...base(args) as object,
      question_results: [answer], my_responses: { [questionId]: 1 }, results: [aggregate] } : base(args)
    const response = await results(req('GET', undefined, new Headers(headers)), ctx)
    const result = await response.json()
    expect(rpc).toHaveBeenCalledWith('paper_test_review_v1', {
      p_actor_id: actor, p_test_id: testId, p_actor_mode: 'shared', p_audience: 'student',
      p_expected_attempt_id: attemptId, p_require_return: true,
    })
    if (expected === 'conflict') {
      expect(response.status).toBe(409)
      expect(result).toEqual({ error: 'Test access changed; reload and retry' })
      return
    }
    if (expected === 'unavailable') {
      expect(response.status).toBe(503)
      expect(result).toEqual({ error: 'Unable to verify test review access' })
      return
    }
    expect(response.status).toBe(200)
    expect(response.headers.get('cache-control')).toBe('private, no-store')
    expect(result).toMatchObject({
      paper_review: expected, summary: { earned_points: 0, possible_points: 5, percent: 0 },
    })
    if (expected === 'full') {
      expect(result.question_results).toEqual([{ ...answer, question_text: 'Printed' }])
      expect(result.results).toEqual([{ ...aggregate, question_text: 'Printed' }])
      expect(result.my_responses).toEqual({ [questionId]: 1 })
    } else {
      expect(result.question_results).toEqual([{ question_id: questionId, points: 5, score: 0, feedback: 'Review your work' }])
      expect(result.results).toEqual([])
      expect(result.my_responses).toEqual({})
    }
  })
  it('repeats the entire detail and enrichment after a concurrent change', async () => {
    let detailCalls = 0; const base = resultFor
    resultFor = args => {
      const value = base(args)
      if (args.p_operation !== 'detail') return value
      detailCalls++
      return { ...(value as object), state: { ...state, test: { ...state.test, title: detailCalls === 1 ? 'Old' : 'New' } } }
    }
    vi.mocked(resolveTestDocumentUploadContentTypes).mockResolvedValueOnce([{ title: 'stale' }] as never).mockResolvedValueOnce([])
    const response = await detail(req(),ctx)
    expect(response.status).toBe(200); expect(await response.json()).toMatchObject({ test: { title: 'New', documents: [] } })
    expect(calls()).toEqual(['inspect','detail','detail','detail','detail'])
    expect(resolveTestDocumentUploadContentTypes).toHaveBeenCalledTimes(2)
  })
  it('fails closed after repeated changes and revocation during a retry', async () => {
    let detailCalls = 0; const base = resultFor
    resultFor = args => args.p_operation === 'detail' ? { ...(base(args) as object), state: { ...state,
      test: { ...state.test, title: String(++detailCalls) } } } : base(args)
    const changed = await detail(req(),ctx)
    expect(changed.status).toBe(409); expect(await changed.json()).not.toHaveProperty('questions')
    expect(detailCalls).toBe(6)
    detailCalls = 0; rpc.mockClear()
    errorFor = ({ p_operation }) => p_operation === 'detail' && detailCalls === 2 ? 'PT403' : undefined
    const revoked = await detail(req(),ctx)
    expect(revoked.status).toBe(403); expect(await revoked.json()).not.toHaveProperty('questions')
    expect(calls()).toEqual(['inspect','detail','detail','detail'])
  })
  it('does not disclose enriched detail after membership is revoked during Storage work', async () => {
    let detailCalls = 0; errorFor = ({ p_operation }) => p_operation === 'detail' && ++detailCalls === 2 ? 'PT403' : undefined
    const response = await detail(req(),ctx)
    expect(response.status).toBe(403); expect(await response.json()).not.toHaveProperty('questions')
  })
  it('preserves selected closed-session saved-draft messaging', async () => {
    const base = resultFor; resultFor = args => args.p_operation === 'session' ? { state: { ...state, access_state: 'closed' } } : base(args)
    const response = await session(req(),ctx)
    expect(await response.json()).toMatchObject({ can_continue: false, message: expect.stringContaining('saved draft is preserved') })
  })
  it('separately CAS-writes successful save history at the exact post-save revision', async () => {
    const response = await save(req('PATCH',{ responses: answers, expected_revision: 11 }),ctx)
    expect(response.status).toBe(200); expect(await response.json()).toEqual({ attempt, historyEntry })
    expect(calls()).toEqual(['save','history-plan','history-write'])
    expect(rpcNames().slice(0,2)).toEqual(['test_learner_save_with_history_v1','test_learner_self_mutation_v1'])
    expect(rpc.mock.calls[1][1]).not.toHaveProperty('p_classroom_id')
    expect(rpc.mock.calls[0][1]).toEqual(rpc.mock.calls[1][1])
    expect(rpc).toHaveBeenLastCalledWith('test_learner_workflow_v1', expect.objectContaining({ p_classroom_id: classroom, p_payload: expect.objectContaining({
      attempt_id: attemptId, draft_revision: 12, expected_last: null, collapse: false, patch: null, snapshot: answers, trigger: 'baseline' }) }))
  })
  it.each(['save','submit'] as const)('uses the in-transaction history plan for %s without a separate read', async operation => {
    const prior = { ...historyEntry, created_at: new Date().toISOString() }
    const submitted = operation === 'submit'
    inlineHistoryFor = () => ({ attempt_id: attemptId, draft_revision: 12, last_history: prior, ...(submitted ? { responses: answers } : {}) })
    const response = await (submitted ? submit : save)(req(submitted ? 'POST' : 'PATCH', { responses: answers, expected_revision: 11 }),ctx)
    expect(response.status).toBe(submitted ? 201 : 200)
    expect(calls()).toEqual([operation,'history-write'])
    expect(rpcNames()).toEqual(['test_learner_save_with_history_v1','test_learner_workflow_v1'])
    expect(rpc.mock.lastCall?.[1]).toMatchObject({ p_classroom_id: classroom, p_payload: {
      attempt_id: attemptId, draft_revision: 12, expected_last: prior, collapse: !submitted, snapshot: answers,
      trigger: submitted ? 'submit' : 'autosave',
    } })
    expect(await response.json()).not.toHaveProperty('history')
  })
  it.each([
    null, 'invalid JSON text', {}, { attempt_id: objectId, draft_revision: 12, last_history: null },
    { attempt_id: attemptId, draft_revision: 11, last_history: null },
    { attempt_id: attemptId, draft_revision: 12, last_history: { ...historyEntry, test_attempt_id: objectId } },
  ])('acknowledges a committed save without guessing, repeating, or using an invalid inline plan %#', async plan => {
    inlineHistoryFor = () => plan
    const response = await save(req('PATCH',{ responses: answers, expected_revision: 11 }),ctx)
    expect(response.status).toBe(200)
    expect(await response.json()).toEqual({ attempt, historyEntry: null })
    expect(rpcNames()).toEqual(['test_learner_save_with_history_v1'])
  })
  it('does not attach history to a submit that lacks matching stored answers', async () => {
    inlineHistoryFor = () => ({ attempt_id: attemptId, draft_revision: 12, last_history: null, responses: {} })
    const response = await submit(req('POST',{ responses: answers, expected_revision: 11 }),ctx)
    expect(response.status).toBe(201)
    expect(rpcNames()).toEqual(['test_learner_save_with_history_v1'])
  })
  it.each(['save','submit'] as const)('acknowledges %s with deeply nested persisted history and omits the history write', async operation => {
    const snapshot = '{"child":'.repeat(12_000) + 'true' + '}'.repeat(12_000)
    const submitted = operation === 'submit'
    inlineHistoryFor = () => JSON.stringify({ attempt_id: attemptId, draft_revision: 12,
      last_history: { ...historyEntry, snapshot: null }, ...(submitted ? { responses: answers } : {}) })
      .replace('"snapshot":null', `"snapshot":${snapshot}`)
    const response = await (submitted ? submit : save)(req(submitted ? 'POST' : 'PATCH', { responses: answers, expected_revision: 11 }),ctx)
    expect(response.status).toBe(submitted ? 201 : 200)
    expect(await response.json()).toEqual(submitted ? { success: true, draft_revision: 12 } : { attempt, historyEntry: null })
    expect(rpcNames()).toEqual(['test_learner_save_with_history_v1'])
  })
  it('retries an inline-history mutation only after the exact rolled-back Busy response', async () => {
    inlineHistoryFor = () => null
    rpc.mockImplementationOnce(() => ({ abortSignal: async () => ({ data: null, status: 409,
      error: { code: 'PT409', message: 'test_learner_busy' } }) }))
    const response = await save(req('PATCH',{ responses: answers, expected_revision: 11 }),ctx)
    expect(response.status).toBe(200)
    expect(rpcNames()).toEqual(['test_learner_save_with_history_v1','test_learner_save_with_history_v1'])
    expect(rpc.mock.calls[0]).toEqual(rpc.mock.calls[1])
  })
  it('returns an inline stale-revision conflict without reading or writing history', async () => {
    inlineHistoryFor = () => null
    resultFor = () => ({ conflict: true, attempt })
    const response = await save(req('PATCH',{ responses: answers, expected_revision: 11 }),ctx)
    expect(response.status).toBe(409)
    expect(await response.json()).toMatchObject({ error_code: 'test_attempt_revision_conflict', attempt })
    expect(rpcNames()).toEqual(['test_learner_save_with_history_v1'])
  })
  it('uses the previous protected path only when the new mutation RPC is definitively missing', async () => {
    rpc.mockImplementationOnce(() => ({ abortSignal: async () => missingMutation }))
    expect((await start(req('POST'),ctx)).status).toBe(200)
    expect(calls()).toEqual(['start','inspect','start'])
    expect(rpc.mock.calls[2][1]).toMatchObject({ p_classroom_id: classroom, p_deadline: rpc.mock.calls[0][1].p_deadline })
  })
  it.each([
    { ...missingWithHistory, status: 503 },
    { ...missingWithHistory, data: {} },
    { ...missingWithHistory, error: { ...missingWithHistory.error, message: 'Could not find the function public.test_learner_save_with_history_v1_other()' } },
    missingMutation,
    { data: null, status: 503, error: { code: '57014', message: 'unknown commit outcome' } },
  ])('does not redispatch a write after an ambiguous gateway reply %#', async reply => {
    rpc.mockImplementationOnce(() => ({ abortSignal: async () => reply }))
    expect((await save(req('PATCH',{ responses: answers, expected_revision: 11 }),ctx)).status).toBe(503)
    expect(rpc).toHaveBeenCalledOnce()
  })
  it('retries a confirmed rolled-back Busy on the direct path with the exact same request', async () => {
    rpc.mockImplementationOnce(() => ({ abortSignal: async () => ({ data: null, status: 409,
      error: { code: 'PT409', message: 'test_learner_busy' } }) }))
    expect((await start(req('POST'),ctx)).status).toBe(200)
    expect(calls()).toEqual(['start','start'])
    expect(rpc.mock.calls[0]).toEqual(rpc.mock.calls[1])
  })
  it('stores a compact patch after the collapse window when unchanged content makes a snapshot larger', async () => {
    const previous = { [questionId]: { question_type: 'multiple_choice', selected_option: 0 },
      [objectId]: { question_type: 'open_response', response_text: 'unchanged '.repeat(500) } }
    const next = { ...previous, [questionId]: answers[questionId] }
    const old = { ...historyEntry, snapshot: previous, created_at: new Date(Date.now()-20000).toISOString() }
    const base = resultFor; resultFor = args => args.p_operation === 'save' ? { created: false, previous_responses: previous, attempt: { ...attempt, responses: next } }
      : args.p_operation === 'history-plan' ? { attempt: { ...attempt, responses: next }, last_history: old } : base(args)
    expect((await save(req('PATCH',{ responses: next, expected_revision: 11 }),ctx)).status).toBe(200)
    expect(rpc).toHaveBeenLastCalledWith('test_learner_workflow_v1', expect.objectContaining({ p_payload: expect.objectContaining({
      expected_last: old, collapse: false, snapshot: null, patch: [{ op: 'replace', path: `/${questionId}/selected_option`, value: 1 }], trigger: 'autosave' }) }))
  })
  it('collapses recent non-submit history into a snapshot and accumulates paste/keystroke metrics', async () => {
    const recent = { ...historyEntry, paste_word_count: 3, keystroke_count: 4, created_at: new Date().toISOString(), trigger: 'blur' }
    const base = resultFor; resultFor = args => args.p_operation === 'history-plan' ? { attempt, last_history: recent } : base(args)
    expect((await save(req('PATCH',{ responses: answers, expected_revision: 11, paste_word_count: 2, keystroke_count: 6 }),ctx)).status).toBe(200)
    expect(rpc).toHaveBeenLastCalledWith('test_learner_workflow_v1', expect.objectContaining({ p_payload: expect.objectContaining({
      expected_last: recent, collapse: true, snapshot: answers, patch: null, trigger: 'autosave', paste_word_count: 5, keystroke_count: 10 }) }))
  })
  it('never collapses a prior submit and always writes the final submit snapshot', async () => {
    const recent = { ...historyEntry, created_at: new Date().toISOString(), trigger: 'submit' }
    const base = resultFor; resultFor = args => args.p_operation === 'history-plan' ? { attempt, last_history: recent } : base(args)
    const response = await submit(req('POST',{ responses: answers, expected_revision: 11 }),ctx)
    expect(response.status).toBe(201)
    expect(rpc).toHaveBeenLastCalledWith('test_learner_workflow_v1', expect.objectContaining({ p_payload: expect.objectContaining({
      expected_last: recent, collapse: false, snapshot: answers, patch: null, trigger: 'submit', word_count: 1 }) }))
  })
  it('does not append autosave history when normalized answers did not change', async () => {
    const base = resultFor; resultFor = args => args.p_operation === 'save' ? { created: false, previous_responses: answers, attempt } : base(args)
    const response = await save(req('PATCH',{ responses: answers, expected_revision: 11 }),ctx)
    expect(await response.json()).toEqual({ attempt, historyEntry: null }); expect(calls()).toEqual(['save'])
  })
  it.each(['attempt','revision','responses','last-entry-attempt'])('skips history without rolling back answers after a %s plan mismatch', async mismatch => {
    const base = resultFor; resultFor = args => args.p_operation === 'history-plan' ? { attempt: { ...attempt,
      ...(mismatch === 'attempt' ? { id: objectId } : mismatch === 'revision' ? { draft_revision: 13 } : mismatch === 'responses' ? { responses: {} } : {}) },
    last_history: mismatch === 'last-entry-attempt' ? { ...historyEntry, test_attempt_id: objectId } : null } : base(args)
    const response = await save(req('PATCH',{ responses: answers, expected_revision: 11 }),ctx)
    expect(response.status).toBe(200); expect(await response.json()).toEqual({ attempt, historyEntry: null })
    expect(calls()).toEqual(['save','history-plan'])
  })
  it.each(['history-plan','history-write'])('preserves successful answers/submission when best-effort %s fails', async failed => {
    errorFor = ({ p_operation }) => p_operation === failed ? 'PT409' : undefined
    const saved = await save(req('PATCH',{ responses: answers, expected_revision: 11 }),ctx)
    expect(saved.status).toBe(200); expect(await saved.json()).toEqual({ attempt, historyEntry: null })
    const submitted = await submit(req('POST',{ responses: answers, expected_revision: 11 }),ctx)
    expect(submitted.status).toBe(201); expect(await submitted.json()).toEqual({ success: true, draft_revision: 12 })
  })
  it('returns a narrow stale-open conflict without history attempts', async () => {
    const base = resultFor; resultFor = args => args.p_operation === 'save' ? { conflict: true, attempt } : base(args)
    const response = await save(req('PATCH',{ responses: answers, expected_revision: 11 }),ctx)
    expect(response.status).toBe(409); expect(await response.json()).toMatchObject({ error_code: 'test_attempt_revision_conflict', attempt })
    expect(calls()).toEqual(['save'])
  })
  it('delivers an exact private file only after the protected post-Storage tuple recheck', async () => {
    const response = await file(req(),ctx)
    expect(response.status).toBe(302); expect(buildPrivateStorageRedirect).toHaveBeenCalledOnce()
    expect(calls()).toEqual(['inspect','document','document'])
  })
  it.each(['revocation','tuple-swap'])('does not deliver a prepared file after %s', async kind => {
    let documentCalls = 0; const base = resultFor
    if (kind === 'revocation') errorFor = ({ p_operation }) => p_operation === 'document' && ++documentCalls === 2 ? 'PT403' : undefined
    else resultFor = args => args.p_operation === 'document' && ++documentCalls === 2 ? { ...material, document: { ...document, title: 'Changed' } } : base(args)
    const response = await file(req(),ctx)
    expect(response.status).toBe(kind === 'revocation' ? 403 : 409); expect(response.headers.has('location')).toBe(false)
    expect(buildPrivateStorageRedirect).toHaveBeenCalledOnce()
  })
  it('retains current attached unmanaged public-file compatibility with the same recheck', async () => {
    const { managed_object_id: _managedObjectId, ...legacyDocument } = document
    const base = resultFor; resultFor = args => args.p_operation === 'document'
      ? { ...material, object: null, document: legacyDocument } : base(args)
    const response = await file(req(),ctx)
    expect(response.status).toBe(302); expect(buildPublicStorageCompatibilityRedirect).toHaveBeenCalledOnce()
    expect(calls()).toEqual(['inspect','document','document'])
  })
  it('retains link snapshot delivery and its protected after-Storage recheck', async () => {
    const base = resultFor; resultFor = args => args.p_operation === 'document' ? { content_type: 'text/html',
      document: { id: docId, title: 'Link', source: 'link', url: 'https://example.test/ref', snapshot_path: path, snapshot_managed_object_id: objectId },
      object: { ...material.object, content_type: 'text/html', purpose: 'test_execution_snapshot' } } : base(args)
    const response = await snapshot(req(),ctx)
    expect(response.status).toBe(200); expect(response.headers.get('content-security-policy')).toBe("default-src 'none'")
    expect(buildSnapshotResponse).toHaveBeenCalledOnce(); expect(calls()).toEqual(['inspect','document','document'])
  })
  it.each(['registered-object', 'unmanaged-metadata'])('normalizes historical HTML charset MIME from %s without weakening the raw tuple recheck', async source => {
    const rawMime = 'text/html; charset=utf-8'
    if (source === 'unmanaged-metadata') vi.mocked(getPrivateStorageContentType).mockResolvedValueOnce(rawMime)
    const actual = await vi.importActual<typeof import('@/lib/server/test-document-snapshots')>('@/lib/server/test-document-snapshots')
    vi.mocked(buildSnapshotResponse).mockImplementationOnce(actual.buildSnapshotResponse)
    download.mockResolvedValueOnce({ data: new Blob(['<p>Historical snapshot</p>']), error: null })
    const legacyDoc = { id: docId, title: 'Historical link', source: 'link', url: 'https://example.test/ref',
      snapshot_path: path, snapshot_content_type: rawMime, synced_at: stamp }
    const base = resultFor; resultFor = args => args.p_operation === 'document' ? {
      document: source === 'registered-object' ? { ...legacyDoc, snapshot_managed_object_id: objectId } : legacyDoc,
      content_type: source === 'registered-object' ? rawMime : null,
      object: source === 'registered-object' ? { ...material.object, content_type: rawMime, purpose: 'test_execution_snapshot' } : null,
    } : base(args)
    const response = await snapshot(req(),ctx)
    expect(response.status).toBe(200)
    expect(response.headers.get('content-security-policy')).toContain("script-src 'none'")
    expect(response.headers.get('content-type')).toBe('text/html')
    expect(await response.text()).toBe('<p>Historical snapshot</p>')
    expect(download).toHaveBeenCalledWith(path)
    expect(buildSnapshotResponse).toHaveBeenCalledWith(expect.objectContaining({ snapshot_content_type: 'text/html', synced_at: stamp }))
    expect(calls()).toEqual(['inspect','document','document'])
    expect(getPrivateStorageContentType).toHaveBeenCalledTimes(source === 'registered-object' ? 0 : 1)
  })
  it('rejects a changed raw HTML charset tuple even when both values normalize to the same supported MIME', async () => {
    let documentCalls = 0; const base = resultFor
    resultFor = args => args.p_operation === 'document' ? { content_type: ++documentCalls === 1 ? 'text/html; charset=utf-8' : 'text/html; charset=iso-8859-1',
      document: { id: docId, title: 'Link', source: 'link', url: 'https://example.test/ref', snapshot_path: path }, object: null } : base(args)
    const response = await snapshot(req(),ctx)
    expect(response.status).toBe(409)
    expect(buildSnapshotResponse).toHaveBeenCalledOnce()
    expect(calls()).toEqual(['inspect','document','document'])
  })
  it('continues to reject unsupported link MIME before preparing delivery', async () => {
    const base = resultFor; resultFor = args => args.p_operation === 'document' ? { content_type: 'application/x-executable',
      document: { id: docId, title: 'Link', source: 'link', url: 'https://example.test/ref', snapshot_path: path }, object: null } : base(args)
    expect((await snapshot(req(),ctx)).status).toBe(404)
    expect(buildSnapshotResponse).not.toHaveBeenCalled()
    expect(calls()).toEqual(['inspect','document'])
  })
})
