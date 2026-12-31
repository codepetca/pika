import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createGradingProvider } from '@/lib/ai-grading-provider'
import { createOpenAiResponsesProvider } from '@/lib/grading/providers/openai-responses'
import { createDeepSeekChatProvider } from '@/lib/grading/providers/deepseek-chat'
import { withPaperDispatchWatch } from '@/lib/server/paper-dispatch-watch'
import type { StructuredOutputRequest } from '@/lib/grading/providers/types'

const request: StructuredOutputRequest = {
  model: 'private-model', schemaName: 'grade', jsonSchema: { type: 'object' },
  systemPrompt: 'private-prompt', userPrompt: 'private-answer', reasoningEffort: 'medium',
  initialMaxOutputTokens: 20, fallbackMaxOutputTokens: 40,
}
const open = { input_tokens: 7, output_tokens: 3, total_tokens: 10 }
const chat = { prompt_tokens: 11, completion_tokens: 4, total_tokens: 15 }
const fetchMock = vi.fn()
const info = vi.fn()
const lane = (attempts = 0, unknown = 0, knownInputTokens = 0, knownOutputTokens = 0) =>
  ({ attempts, unknown, knownInputTokens, knownOutputTokens })
function events(tag = '[paper-token-coverage]') {
  return info.mock.calls.filter(([key]) => key === tag).map(([, value]) => JSON.parse(value))
}
const run = () => withPaperDispatchWatch(() => createGradingProvider().generate(request))
const valid = (usage: unknown = open) => Response.json({ usage, output_text: 'private-result' })
const incomplete = () => Response.json({
  usage: open, status: 'incomplete', incomplete_details: { reason: 'max_output_tokens' },
})
const deep = (reason = 'stop') => Response.json({
  choices: [{ finish_reason: reason, message: { content: 'private-result' } }], usage: chat,
})

describe('paper response token coverage', () => {
  beforeEach(() => {
    fetchMock.mockReset()
    info.mockReset()
    vi.stubGlobal('fetch', fetchMock)
    vi.spyOn(console, 'info').mockImplementation(info)
    vi.stubEnv('PIKA_PAPER_HANDWRITING_ENABLED', 'true')
    vi.stubEnv('PIKA_PAPER_USAGE_TELEMETRY_ENABLED', 'true')
    vi.stubEnv('PIKA_PAPER_DISPATCH_REVIEW_LIMIT', '4')
    vi.stubEnv('PIKA_PAPER_TOKEN_COVERAGE_ENABLED', 'true')
    vi.stubEnv('PIKA_AI_API_ENABLED', 'true')
    vi.stubEnv('PIKA_AI_GRADING_PROVIDER', 'openai')
    vi.stubEnv('OPENAI_API_KEY', 'private-key')
    vi.stubEnv('DEEPSEEK_API_KEY', 'private-key')
  })
  afterEach(() => {
    vi.unstubAllGlobals()
    vi.unstubAllEnvs()
    vi.restoreAllMocks()
  })

  it('keeps known retries separate from the rejected request and from fallback', async () => {
    fetchMock.mockResolvedValueOnce(incomplete()).mockResolvedValueOnce(Response.json({
      error: { code: 'project_spend_limit_exceeded', message: 'private-error' }, usage: open,
    }, { status: 429 })).mockResolvedValueOnce(deep('length')).mockResolvedValueOnce(deep())
    expect(await run()).toMatchObject({
      outputText: 'private-result', providerUsed: 'deepseek', requestCount: 4,
      tokenUsage: { inputTokens: null, outputTokens: null, totalTokens: null },
    })
    expect(fetchMock).toHaveBeenCalledTimes(4)
    expect(events()).toEqual([{
      openAiImage: lane(), openAiText: lane(2, 1, 7, 3), deepSeekText: lane(2, 0, 22, 8),
    }])
    expect(events('[paper-dispatch-watch]')).toEqual([{
      openAiImage: 0, openAiText: 2, deepSeekText: 2, attempts: 4, httpFailures: 1,
      transportFailures: 0, limit: 4, overLimit: false,
    }])
    expect(JSON.stringify(info.mock.calls)).not.toContain('private')
  })

  it('counts both failed attempts when no grade can be used', async () => {
    fetchMock.mockResolvedValueOnce(incomplete()).mockResolvedValueOnce(incomplete())
    await expect(run()).rejects.toMatchObject({ kind: 'bad_response' })
    expect(events()[0].openAiText).toEqual(lane(2, 0, 14, 6))
  })

  it('includes the DeepSeek effort downgrade with earlier length retries', async () => {
    vi.stubEnv('PIKA_AI_GRADING_PROVIDER', 'deepseek')
    fetchMock.mockResolvedValueOnce(deep('length')).mockResolvedValueOnce(deep('length')).mockResolvedValueOnce(deep())
    expect(await run()).toMatchObject({ requestCount: 3, tokenUsage: { totalTokens: 45 } })
    expect(events()[0].deepSeekText).toEqual(lane(3, 0, 33, 12))
  })

  it.each([null, {}, { ...open, input_tokens: '7' }, { ...open, total_tokens: 11 },
    { input_tokens: -2, output_tokens: 3, total_tokens: 1 },
    { input_tokens: 0, output_tokens: 0, total_tokens: 0 },
    { input_tokens: 1.5, output_tokens: 2.5, total_tokens: 4 },
    { input_tokens: 2 ** 53, output_tokens: 0, total_tokens: 2 ** 53 },
  ])('leaves invalid counts unknown (%j)', async usage => {
    fetchMock.mockResolvedValueOnce(valid(usage))
    expect((await run()).outputText).toBe('private-result')
    expect(events()[0].openAiText).toEqual(lane(1, 1))
  })

  it('never rounds overflowing totals into measured usage', async () => {
    fetchMock.mockResolvedValueOnce(incomplete()).mockResolvedValueOnce(valid({
      input_tokens: Number.MAX_SAFE_INTEGER - 3, output_tokens: 3, total_tokens: Number.MAX_SAFE_INTEGER,
    }))
    await run()
    expect(events()[0].openAiText).toEqual(lane(2, 1, 7, 3))
  })

  it('isolates simultaneous suggestions and excludes unrelated grading', async () => {
    fetchMock.mockResolvedValueOnce(valid()).mockResolvedValueOnce(new Response('private-broken'))
      .mockRejectedValueOnce(new Error('private-timeout')).mockResolvedValueOnce(valid())
    await Promise.allSettled([run(), run(), run(), createGradingProvider().generate(request)])
    expect(events().map(e => e.openAiText)).toEqual(expect.arrayContaining([lane(1, 0, 7, 3), lane(1, 1)]))
    expect(events().filter(e => e.openAiText.unknown === 1)).toHaveLength(2)
    expect(events()).toHaveLength(3)
    expect(JSON.stringify(info.mock.calls)).not.toContain('private')
  })

  it.each([
    ['PIKA_PAPER_TOKEN_COVERAGE_ENABLED', undefined], ['PIKA_PAPER_TOKEN_COVERAGE_ENABLED', 'TRUE'],
    ['PIKA_PAPER_USAGE_TELEMETRY_ENABLED', 'false'], ['PIKA_PAPER_DISPATCH_REVIEW_LIMIT', '01'],
  ])('requires all settings from the start (%s, %s)', async (name, value) => {
    vi.stubEnv(name!, value)
    fetchMock.mockImplementationOnce(async () => {
      vi.stubEnv(name!, name === 'PIKA_PAPER_DISPATCH_REVIEW_LIMIT' ? '4' : 'true')
      return valid()
    })
    await run()
    expect(events()).toEqual([])
  })

  it('honors revocation, emits nothing for no work, and isolates a broken sink', async () => {
    await withPaperDispatchWatch(async () => {})
    fetchMock.mockImplementationOnce(async () => {
      vi.stubEnv('PIKA_PAPER_TOKEN_COVERAGE_ENABLED', 'false')
      return valid()
    })
    await run()
    expect(events()).toEqual([])
    expect(events('[paper-dispatch-watch]')).toHaveLength(1)
    vi.stubEnv('PIKA_PAPER_TOKEN_COVERAGE_ENABLED', 'true')
    info.mockImplementation(() => { throw new Error('private') })
    fetchMock.mockResolvedValueOnce(valid())
    expect((await run()).outputText).toBe('private-result')
    expect(fetchMock).toHaveBeenCalledTimes(2)
  })

  it.each([createOpenAiResponsesProvider, createDeepSeekChatProvider])(
    'isolates an observer that mutates its copy and throws', async create => {
      const onResponseUsage = vi.fn(usage => {
        usage.totalTokens = 999
        throw new Error('private')
      })
      const provider = create({ apiKey: 'private-key', fetchImpl: fetchMock, onResponseUsage })
      const isChat = create === createDeepSeekChatProvider
      fetchMock.mockResolvedValueOnce(isChat ? deep() : valid())
      const result = await provider.generate(request)
      expect(result.tokenUsage.totalTokens).toBe(isChat ? 15 : 10)
      expect(onResponseUsage).toHaveBeenCalledTimes(1)
      expect(fetchMock).toHaveBeenCalledTimes(1)
    },
  )
})
