import { createHash } from 'node:crypto'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { gradeSynthetic } from '../../scripts/paper-scan-sim/grade-synthetic'

const simulate = vi.hoisted(() => vi.fn())
vi.mock('../../scripts/paper-scan-sim/simulate', () => ({ simulate }))

describe('synthetic paper grading calibration', () => {
  beforeEach(() => {
    vi.stubEnv('PIKA_AI_GRADING_PROVIDER', 'deepseek')
    vi.stubEnv('DEEPSEEK_API_KEY', 'test-key')
    vi.stubEnv('PIKA_AI_API_ENABLED', 'true')
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue({ ok: true, json: async () => ({
      choices: [{ message: { content: '{"score":4,"feedback":"Check the return value."}' }, finish_reason: 'stop' }],
    }) }))
  })
  afterEach(() => { vi.unstubAllGlobals(); vi.unstubAllEnvs() })

  it('passes only the six fixed texts through the real Pika grading adapter', async () => {
    const results = await gradeSynthetic('reference')
    expect(results).toHaveLength(6)
    expect(results.every(row => row.status === 'suggestion')).toBe(true)
    expect(results[0]).toMatchObject({ submission: 'synthetic-1', question: 46, maxPoints: 5, score: 4, comment: 'Check the return value.', provider: 'deepseek', model: 'deepseek-flash' })
    expect(results[2]).toMatchObject({ question: 48, maxPoints: 10 })
    const fetchMock = vi.mocked(fetch)
    expect(fetchMock).toHaveBeenCalledTimes(6)
    const sent = fetchMock.mock.calls.map(([, init]) => String(init?.body)).join('\n')
    for (const sensitive of ['Mara', 'Bellamy', 'Elliot', 'Navarro', '726419385', '638205714', '7MP4-01', '7MP4-02']) expect(sent).not.toContain(sensitive)
    expect(sent).toContain('Synthetic rubric')
    expect(sent).toContain('def double(n)')
    expect(sent).toContain('def double(x)')
  })

  it('grades only observed original OCR text and abstains on missing crops', async () => {
    simulate.mockResolvedValueOnce({ failures: [], fixtureSha256: 'synthetic-pdf-hash', writing: [
      { booklet: '7MP4-01', question: 46, style: 'original', processing: 'raw', candidate: 'retum n * 2' },
      { booklet: '7MP4-01', question: 47, style: 'original', processing: 'raw', candidate: '' },
      { booklet: '7MP4-02', question: 48, style: 'blank', processing: 'raw', candidate: 'DO_NOT_SEND' },
    ] })
    const result = await gradeSynthetic('ocr')
    expect(fetch).toHaveBeenCalledTimes(1)
    expect(result[0]).toMatchObject({
      candidate: 'retum n * 2', candidateSha256: createHash('sha256').update('retum n * 2').digest('hex'),
      inputFixtureSha256: 'synthetic-pdf-hash', provenance: { promptVersion: expect.any(String), providerRequestCount: 1 },
    })
    const payload = String(vi.mocked(fetch).mock.calls[0][1]?.body)
    expect(payload).toContain('retum n * 2')
    expect(payload).not.toContain('DO_NOT_SEND')
    expect(payload).not.toContain('def double(n)')
    expect(result.slice(1).every(r => r.status === 'not_attempted' && !('score' in r))).toBe(true)
  })

  it('honors the AI stop gate before any call', async () => {
    vi.stubEnv('PIKA_AI_API_ENABLED', 'false')
    const results = await gradeSynthetic('reference')
    expect(fetch).not.toHaveBeenCalled()
    expect(results[0]).toMatchObject({ status: 'error' })
    expect(results.slice(1).every(row => row.status === 'not_attempted')).toBe(true)
  })

  it('stops on an invalid provider response without fabricating a grade', async () => {
    vi.mocked(fetch).mockResolvedValueOnce({ ok: true, json: async () => ({ choices: [{ message: { content: 'not-json' }, finish_reason: 'stop' }] }) } as Response)
    const results = await gradeSynthetic('reference')
    expect(fetch).toHaveBeenCalledTimes(1)
    expect(results[0].status).toBe('error')
    expect(results.every(row => !('score' in row))).toBe(true)
    expect(results.slice(1).every(row => row.status === 'not_attempted')).toBe(true)
  })
})
