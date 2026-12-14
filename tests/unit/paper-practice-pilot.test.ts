import { afterEach, describe, expect, it, vi } from 'vitest'
import { practiceCases, readSyntheticInk, verifiedInk } from '../../scripts/paper-scan-sim/practice/read'
import { pilot, triage } from '../../scripts/paper-scan-sim/practice/run'

const fakeGrade = vi.hoisted(() => vi.fn())
vi.mock('@/lib/ai-test-grading', () => ({ suggestTestOpenResponseGradesBatch: fakeGrade }))

const good = { status: 'clear' as const, text: 'return value;' }
const response = (reading: unknown) => ({
  ok: true, json: async () => ({
    status: 'completed',
    output: [{ type: 'message', content: [{ type: 'output_text', text: JSON.stringify(reading) }] }],
  }),
})
function stubReading() {
  vi.stubEnv('OPENAI_API_KEY', 'synthetic-key')
  vi.stubEnv('PIKA_AI_GRADING_PROVIDER', 'openai')
  vi.stubEnv('PIKA_AI_API_ENABLED', 'true')
  const fetchMock = vi.fn().mockResolvedValue(response(good))
  vi.stubGlobal('fetch', fetchMock)
  return fetchMock
}
afterEach(() => {
  vi.unstubAllEnvs()
  vi.unstubAllGlobals()
  fakeGrade.mockReset()
})

describe('synthetic crop boundary', () => {
  it('validates the entire inventory and disallows arbitrary input before egress', async () => {
    const fetch = stubReading()
    const cases = practiceCases()
    expect(new Set(cases.map(c => c.id)).size).toBe(36)
    for (const { id } of cases) expect(verifiedInk(id).data.length).toBeGreaterThan(0)
    await expect(readSyntheticInk('../../file', 0)).rejects.toThrow('Unknown synthetic item')
    vi.stubEnv('PIKA_AI_API_ENABLED', 'false')
    await expect(readSyntheticInk('java-1-6', 1)).rejects.toThrow()
    expect(fetch).not.toHaveBeenCalled()
  })
  it('sends just one pinned crop without question, key, code, identity or provider storage', async () => {
    const fetch = stubReading()
    expect(await readSyntheticInk('java-1-6', 0)).toEqual(good)
    const [url, request] = fetch.mock.calls[0]
    expect(url).toBe('https://api.openai.com/v1/responses')
    expect(request.redirect).toBe('error')
    const body = JSON.parse(request.body)
    expect(body.store).toBe(false)
    expect(body.input).toHaveLength(2)
    expect(body.input[1].content).toEqual([
      { type: 'input_text', text: 'Read this handwritten java answer.' },
      { type: 'input_image', detail: 'high', image_url: 'data:image/png;base64,' + verifiedInk('java-1-6').data.toString('base64') },
    ])
    expect(body.input[0].content).not.toMatch(/roundScore|points\[|java-1-6/)
  })
  it('stops on untrusted output, exposes no diagnostic payload and never generates a grade', async () => {
    const fetch = stubReading()
    fetch.mockResolvedValue(response({ ...good, secret: 'private-provider-diagnostic' }))
    const report = await pilot('holdout')
    expect(report.failed).toBe(true)
    expect(JSON.stringify(report)).not.toContain('private-provider-diagnostic')
    expect(report.results.every(r => r.status === 'review')).toBe(true)
    expect(fetch).toHaveBeenCalledTimes(1)
    expect(fakeGrade).not.toHaveBeenCalled()
  })
})

describe('synthetic paper workflow', () => {
  it('retains earned partial credit and holds conflicting grades across reversed batches', async () => {
    stubReading()
    fakeGrade.mockImplementation(async ({ responses }) => responses.map(({ responseId }: { responseId: string }, i: number) => ({
      responseId, score: responseId.endsWith('-1-6') && i === 0 ? 3 : 2, feedback: 'Check the total.',
    })))
    const report = await pilot('development')
    expect(report.failed).toBe(false)
    expect(report.results.filter(r => r.status === 'review')).toHaveLength(2)
    expect(report.results.filter(r => r.status === 'suggestion')).toHaveLength(14)
    expect(fakeGrade).toHaveBeenCalledTimes(8)
  })
  it('never uses a mismatched or duplicate result in place of a missing one', async () => {
    stubReading()
    fakeGrade.mockResolvedValue(Array(4).fill({ responseId: 'java-1-6', score: 3, feedback: 'feedback' }))
    const report = await pilot('development')
    expect(report.failed).toBe(true)
    expect(report.results.every(r => r.status === 'review')).toBe(true)
  })
  it('withholds the best guess if a symbol is obscured and never routes it to grading', async () => {
    const fetch = stubReading()
    fetch.mockResolvedValue(response({ text: 'return 2;', status: 'uncertain' }))
    const report = await pilot('challenge')
    expect(report.results.every(r => r.status === 'review' && !r.transcript)).toBe(true)
    expect(fakeGrade).not.toHaveBeenCalled()
    const item = practiceCases()[0]
    expect(triage(item, [good, good], [])).toMatchObject({ status: 'review', transcript: 'return value;' })
  })
})

it('reports wrong marks and automatic decisions on obscured samples separately from holds', async () => {
  const { measure } = await import('../../scripts/paper-scan-sim/practice/measure')
  expect(measure({split:'holdout', failed:false, results:[
    { id:'python-6-7', status:'suggestion', score:3, transcript:'x', feedback:'Check' },
    { id:'java-5-6', status:'review', reason:'Check' },
    { id:'java-6-6', status:'blank', score:0, feedback:'Blank.' },
  ]})).toMatchObject({total:3, review:1, blanks:1, missedAmbiguities:['python-6-7'], markDisagreements:['python-6-7']})
})
