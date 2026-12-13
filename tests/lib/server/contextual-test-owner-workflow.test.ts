import { createClient } from '@supabase/supabase-js'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { Database } from '@/types/database'
import { createContextualTestOwnerWorkflow } from '@/lib/server/contextual-test-owner-workflow'
import { contextualTestOwnerMetadataSchema, contextualTestOwnerStudentAccessSchema } from '@/lib/validations/contextual-test-owner-workflow'

const actor = '11111111-1111-4111-8111-111111111111'
const classroom = '22222222-2222-4222-8222-222222222222'
const testId = '33333333-3333-4333-8333-333333333333'
const learner = '44444444-4444-4444-8444-444444444444'
const stamp = '2026-10-09T12:00:00Z'
const test = { id: testId, classroom_id: classroom, title: 'Test', status: 'closed', show_results: false, documents: [],
  position: 0, points_possible: 100, include_in_final: true, created_by: learner, created_at: stamp, updated_at: stamp,
  artifact_id: learner, source_artifact_id: null, source_blueprint_version_id: null, blueprint_archived_at: null,
  gradebook_category_id: null, gradebook_maximum_override: null, test_date: null, gradebook_score_scale: 1, gradebook_weight: 10, questions_locked_at: null }
let reply: unknown
let error: { code: string; message: string } | null
let network: ReturnType<typeof vi.fn<typeof fetch>>

function workflow() {
  return createContextualTestOwnerWorkflow({ actorId: actor, testId,
    supabase: createClient<Database>('https://example.test', 'offline-key', { global: { fetch: network }, auth: { persistSession: false, autoRefreshToken: false } }) })
}
const witness = (operation = 'inspect', result: unknown = null) => ({ version: 1, actor_id: actor, classroom_id: classroom, test_id: testId, operation, test, result })

describe('contextual owner Test workflow transaction boundary', () => {
  beforeEach(() => {
    vi.useFakeTimers(); vi.setSystemTime(stamp); error = null; reply = witness()
    network = vi.fn<typeof fetch>(async () => new Response(JSON.stringify(error ?? reply), { status: error ? 400 : 200, headers: { 'Content-Type': 'application/json' } }))
  })
  afterEach(() => vi.useRealTimers())
  it('binds the admitted actor and discovered Class to every subsequent transaction', async () => {
    const flow = workflow(); expect(await flow.inspect()).toEqual(test)
    reply = witness('update', null); await flow.run('update', { title: 'Renamed' })
    expect(network).toHaveBeenCalledTimes(2)
    const args = JSON.parse(String(network.mock.calls[1][1]?.body))
    expect(args).toMatchObject({ p_actor_id: actor, p_test_id: testId, p_classroom_id: classroom, p_operation: 'update', p_payload: { title: 'Renamed' }, p_expected_test: test })
    expect(String(network.mock.calls[1][0])).toContain('/rpc/test_owner_workflow_v1')
  })
  it('keeps the first discovered Test as the CAS source across snapshot phases', async () => {
    const flow = workflow(); await flow.inspect()
    reply = { ...witness('reserve'), test: { ...test, title: 'Concurrent edit' } }
    await flow.run('reserve', {})
    reply = witness('sync'); await flow.run('sync', {})
    expect(JSON.parse(String(network.mock.calls[2][1]?.body)).p_expected_test).toEqual(test)
  })
  it.each(['results', 'manual-save', 'clear-open-grades', 'return', 'unsubmit-plan', 'unsubmit', 'delete-single', 'delete-bulk'] as const)('binds the new %s operation to the original owner/Test/parent witness', async operation => {
    const flow = workflow(); await flow.inspect()
    const payload = operation === 'results' ? {} : { student_ids: [learner] }
    reply = witness(operation, { student_ids: [learner] }); await flow.run(operation, payload)
    expect(JSON.parse(String(network.mock.calls[1][1]?.body))).toMatchObject({ p_operation: operation, p_payload: payload,
      p_actor_id: actor, p_test_id: testId, p_classroom_id: classroom, p_expected_test: test })
    reply = witness('inspect', { student_ids: [learner] })
    await expect(flow.run(operation, payload)).rejects.toMatchObject({ statusCode: 503 })
    expect(network).toHaveBeenCalledTimes(3)
  })
  it('rejects a results reply over the shared byte budget without retrying', async () => {
    const flow = workflow(); await flow.inspect()
    reply = witness('results', { padding: 'x'.repeat(4 * 1024 * 1024) })
    await expect(flow.run('results')).rejects.toMatchObject({ statusCode: 503 })
    expect(network).toHaveBeenCalledTimes(2)
  })
  it.each(['actor_id', 'classroom_id', 'test_id', 'operation', 'version'] as const)('rejects forged %s acknowledgements', async key => {
    reply = { ...witness(), [key]: key === 'version' ? 2 : learner }
    await expect(workflow().inspect()).rejects.toMatchObject({ statusCode: 503 })
  })
  it('rejects a reparented nested Test and unknown returned fields', async () => {
    reply = { ...witness(), test: { ...test, classroom_id: learner } }
    await expect(workflow().inspect()).rejects.toMatchObject({ statusCode: 503 })
    reply = { ...witness(), secret: 'unexpected' }
    await expect(workflow().inspect()).rejects.toMatchObject({ statusCode: 503 })
  })
  it.each([['PT400', 400], ['PT403', 403], ['PT404', 404], ['PT409', 409], ['42501', 503], ['40001', 503], ['PGRST202', 503]])('maps %s without private database details', async (code, status) => {
    error = { code: String(code), message: 'private diagnostic' }
    await expect(workflow().inspect()).rejects.toMatchObject({ statusCode: status })
    await expect(workflow().inspect()).rejects.not.toThrow('private diagnostic')
  })
  it('reports an atomic paper Unsubmit conflict without retrying', async () => {
    const flow = workflow()
    await flow.inspect()
    network.mockResolvedValueOnce(new Response(JSON.stringify({ code: 'PT409', message: 'paper_test_unsubmit_forbidden' }), {
      status: 409, headers: { 'Content-Type': 'application/json' },
    }))
    await expect(flow.run('unsubmit', {})).rejects.toMatchObject({
      statusCode: 409, message: expect.stringContaining('All attempts kept their submitted status and grades.'),
    })
    expect(network).toHaveBeenCalledTimes(2)
  })
  it('does not retry an ambiguous or failed acknowledgement', async () => {
    reply = null; await expect(workflow().inspect()).rejects.toMatchObject({ statusCode: 503 }); expect(network).toHaveBeenCalledTimes(1)
  })
  it('retries a confirmed rolled-back busy mutation with the same witness and payload', async () => {
    const flow = workflow(); await flow.inspect()
    network.mockImplementationOnce(async () => new Response(JSON.stringify({ code: 'PT409', message: 'test_owner_busy' }), { status: 409, headers: { 'Content-Type': 'application/json' } }))
    reply = witness('update')
    const pending = flow.run('update', { title: 'Renamed' })
    await vi.advanceTimersByTimeAsync(200)
    await pending
    expect(network).toHaveBeenCalledTimes(3)
    expect(JSON.parse(String(network.mock.calls[1][1]?.body))).toEqual(JSON.parse(String(network.mock.calls[2][1]?.body)))
  })
  it('bounds busy retries and does not retry other conflicts or ambiguous failures', async () => {
    network.mockImplementation(async () => new Response(JSON.stringify({ code: 'PT409', message: 'test_owner_busy' }), { status: 409, headers: { 'Content-Type': 'application/json' } }))
    const pending = expect(workflow().inspect()).rejects.toMatchObject({ statusCode: 409, message: 'Test is busy. Try again.' })
    await vi.advanceTimersByTimeAsync(10000); await pending
    expect(network).toHaveBeenCalledTimes(11)
    network.mockClear().mockImplementation(async () => new Response(JSON.stringify({ code: 'PT409', message: 'test_owner_changed' }), { status: 409, headers: { 'Content-Type': 'application/json' } }))
    await expect(workflow().inspect()).rejects.toMatchObject({ statusCode: 409, message: 'Test changed; reload and retry' })
    expect(network).toHaveBeenCalledTimes(1)
  })
  it('survives ten busy discovery responses and retains the fixed witness for a subsequent operation', async () => {
    let calls = 0
    network.mockImplementation(async () => ++calls <= 10
      ? new Response(JSON.stringify({ code: 'PT409', message: 'test_owner_busy' }), { status: 409, headers: { 'Content-Type': 'application/json' } })
      : new Response(JSON.stringify(reply), { status: 200, headers: { 'Content-Type': 'application/json' } }))
    const flow = workflow(); const pending = flow.inspect()
    await vi.advanceTimersByTimeAsync(10000); expect(await pending).toEqual(test)
    reply = witness('update'); await flow.run('update', { title: 'Renamed' })
    expect(network).toHaveBeenCalledTimes(12)
    expect(JSON.parse(String(network.mock.calls[11][1]?.body))).toMatchObject({ p_expected_test: test, p_classroom_id: classroom })
  })
  it('reserves a statement for dependent work and enforces the shared RPC limit', async () => {
    const flow = workflow(); await flow.inspect(); reply = witness('update')
    for (let i = 0; i < 13; i++) await flow.run('update')
    network.mockImplementationOnce(async () => new Response(JSON.stringify({ code: 'PT409', message: 'test_owner_busy' }), { status: 409, headers: { 'Content-Type': 'application/json' } }))
    await expect(flow.run('update')).rejects.toMatchObject({ statusCode: 409 })
    expect(network).toHaveBeenCalledTimes(15)
    await flow.run('update'); expect(network).toHaveBeenCalledTimes(16)
    await expect(flow.run('update')).rejects.toMatchObject({ statusCode: 503 })
    expect(network).toHaveBeenCalledTimes(16)
  })
  it('stops a busy retry when the request is aborted', async () => {
    const controller = new AbortController()
    network.mockImplementation(async () => new Response(JSON.stringify({ code: 'PT409', message: 'test_owner_busy' }), { status: 409, headers: { 'Content-Type': 'application/json' } }))
    const flow = createContextualTestOwnerWorkflow({ actorId: actor, testId, signal: controller.signal,
      supabase: createClient<Database>('https://example.test', 'offline-key', { global: { fetch: network }, auth: { persistSession: false, autoRefreshToken: false } }) })
    const pending = expect(flow.inspect()).rejects.toMatchObject({ statusCode: 503 })
    await vi.advanceTimersByTimeAsync(1); controller.abort(); await pending
    await vi.advanceTimersByTimeAsync(200)
    expect(network).toHaveBeenCalledTimes(1)
    expect(vi.getTimerCount()).toBe(0)
  })
  it('uses one deadline and aborts a hung installed-SDK request', async () => {
    network.mockImplementation(() => new Promise(() => {}))
    const pending = expect(workflow().inspect()).rejects.toMatchObject({ statusCode: 503 }); await vi.advanceTimersByTimeAsync(30000)
    await pending; expect(vi.getTimerCount()).toBe(0)
  })
  it('does not mutate before authoritative discovery', async () => {
    await expect(workflow().run('update', { title: 'Renamed' })).rejects.toMatchObject({ statusCode: 503 })
    expect(network).not.toHaveBeenCalled()
  })
  it('keeps draft publication and question authoring outside metadata transport', () => {
    expect(contextualTestOwnerMetadataSchema.safeParse({ status: 'closed', draft_version: 1 }).success).toBe(false)
    expect(contextualTestOwnerMetadataSchema.safeParse({ questions: [] }).success).toBe(false)
    expect(contextualTestOwnerMetadataSchema.safeParse({}).success).toBe(false)
    expect(contextualTestOwnerMetadataSchema.parse({ title: '  Renamed  ', show_results: false })).toEqual({ title: 'Renamed', show_results: false })
  })
  it('preserves max100 selection and deduplicates only after bounding input', () => {
    expect(contextualTestOwnerStudentAccessSchema.parse({ state: 'open', student_ids: [learner, learner] })).toEqual({ state: 'open', student_ids: [learner] })
    expect(contextualTestOwnerStudentAccessSchema.safeParse({ state: 'open', student_ids: Array(101).fill(learner) }).success).toBe(false)
  })
})
