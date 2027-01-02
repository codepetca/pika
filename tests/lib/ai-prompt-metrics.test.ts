import { afterEach, describe, expect, it, vi } from 'vitest'
import { logAiPromptTelemetry, type AiPromptTelemetryEvent } from '@/lib/ai-prompt-metrics'

const valid = {
  feature: 'test_auto_grade', operation: 'batch_grade', model: 'deepseek-flash',
  promptProfile: 'bulk', providerRequestCount: 2, responseCount: 8, actualInputTokens: 124, actualOutputTokens: 0,
}

describe('AI operational diagnostics', () => {
  afterEach(() => {
    vi.restoreAllMocks()
    vi.unstubAllEnvs()
  })

  it('keeps calls distinct from graded responses and strips caller metadata', () => {
    const info = vi.spyOn(console, 'info').mockImplementation(() => {})
    const event = {
      ...valid, studentId: 'private-id', runId: 'private-run', classroomId: 'private-classroom',
      feedback: 'private-answer', toJSON: () => 'private-object',
    }
    logAiPromptTelemetry(event)
    expect(info).toHaveBeenCalledTimes(1)
    expect(JSON.parse(info.mock.calls[0][1])).toMatchObject({ ...valid, actualTotalTokens: null })
    expect(JSON.stringify(info.mock.calls)).not.toContain('private')
  })

  it('rejects unexpected strings and malformed numbers even inside known fields', () => {
    const info = vi.spyOn(console, 'info').mockImplementation(() => {})
    const event = Object.fromEntries(Object.keys(valid).map(key => [key, 'private-text']))
    logAiPromptTelemetry({
      ...event, attempt: -1, actualTotalTokens: Infinity, responseCount: 1.2, status: 'private-status',
      errorClass: 'private-error', requestedStrategy: 'private-strategy', resolvedStrategy: 'private-strategy',
      cacheStatus: 'private-cache', sampleSolutionIncluded: { toJSON: () => 'private-object' },
    } as unknown as AiPromptTelemetryEvent)
    expect(JSON.stringify(info.mock.calls)).not.toContain('private')
    expect(JSON.parse(info.mock.calls[0][1])).toMatchObject({
      feature: 'other', errorClass: 'other', actualInputTokens: null, attempt: null,
      actualTotalTokens: null, responseCount: null, sampleSolutionIncluded: null,
    })
  })

  it('never propagates a logging failure into the grading or retry path', () => {
    vi.spyOn(console, 'info').mockImplementation(() => { throw new Error('private error') })
    expect(() => logAiPromptTelemetry(valid)).not.toThrow()
  })
})
