import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { paperDispatchFetch, withPaperDispatchWatch } from '@/lib/server/paper-dispatch-watch'

describe('per-answer dispatch diagnostics', () => {
  const request = vi.fn<typeof fetch>()
  beforeEach(() => {
    request.mockReset().mockImplementation(async () => new Response('private answer'))
    vi.stubGlobal('fetch', request)
    vi.stubEnv('PIKA_AI_API_ENABLED', 'true')
    vi.stubEnv('PIKA_PAPER_HANDWRITING_ENABLED', 'true')
    vi.stubEnv('PIKA_PAPER_USAGE_TELEMETRY_ENABLED', 'true')
    vi.stubEnv('PIKA_PAPER_DISPATCH_REVIEW_LIMIT', '2')
  })
  afterEach(() => {
    vi.restoreAllMocks()
    vi.unstubAllGlobals()
    vi.unstubAllEnvs()
  })

  it.each([undefined, '', '0', '-2', '1.2', '1e2', '01', '2 ', '9007199254740992'])(
    'does not instrument when the limit is unset or invalid (%s)', async limit => {
      vi.stubEnv('PIKA_PAPER_DISPATCH_REVIEW_LIMIT', limit)
      const info = vi.spyOn(console, 'info').mockImplementation(() => {})
      await withPaperDispatchWatch(async () => {
        const dispatch = paperDispatchFetch('openAiImage')
        await dispatch('mock')
        vi.stubEnv('PIKA_PAPER_HANDWRITING_ENABLED', 'false')
        await expect(dispatch('mock')).rejects.toThrow('Handwriting suggestions are disabled')
      })
      expect(request).toHaveBeenCalledTimes(1)
      expect(info).not.toHaveBeenCalled()
    },
  )

  it.each(['TRUE', 'false', undefined])('requires exact telemetry opt-in (%s)', async enabled => {
    vi.stubEnv('PIKA_PAPER_USAGE_TELEMETRY_ENABLED', enabled)
    const info = vi.spyOn(console, 'info').mockImplementation(() => {})
    await withPaperDispatchWatch(async () => {
      await paperDispatchFetch('openAiImage')('mock')
    })
    expect(request).toHaveBeenCalledTimes(1)
    expect(info).not.toHaveBeenCalled()
  })

  it('keeps ordinary grading available while a concurrent paper suggestion is stopped', async () => {
    const info = vi.spyOn(console, 'info').mockImplementation(() => {})
    const paper = withPaperDispatchWatch(async () => {
      const dispatch = paperDispatchFetch('openAiText')
      await Promise.resolve()
      await expect(dispatch('paper')).rejects.toThrow('Handwriting suggestions are disabled')
    })
    vi.stubEnv('PIKA_PAPER_HANDWRITING_ENABLED', 'false')
    await Promise.all([paper, paperDispatchFetch('openAiText')('ordinary')])
    expect(request.mock.calls).toEqual([['ordinary']])
    expect(info).not.toHaveBeenCalled()
  })

  it('isolates overlapping suggestions and excludes work outside a suggestion', async () => {
    const info = vi.spyOn(console, 'info').mockImplementation(() => {})
    await Promise.all([
      withPaperDispatchWatch(async () => {
        await paperDispatchFetch('openAiImage')('private-url')
        await paperDispatchFetch('openAiText')('mock')
      }),
      withPaperDispatchWatch(async () => {
        await paperDispatchFetch('deepSeekText')('mock')
      }),
      paperDispatchFetch('openAiText')('mock'),
    ])
    expect(request).toHaveBeenCalledTimes(4)
    expect(paperDispatchFetch('deepSeekText')).toBe(request)
    expect(info).toHaveBeenCalledTimes(2)
    const counters = info.mock.calls.map(([, payload]) => JSON.parse(payload))
    expect(counters).toEqual(expect.arrayContaining([
      expect.objectContaining({ attempts: 2, openAiImage: 1, openAiText: 1, deepSeekText: 0 }),
      expect.objectContaining({ attempts: 1, openAiImage: 0, openAiText: 0, deepSeekText: 1 }),
    ]))
    expect(JSON.stringify(info.mock.calls)).not.toContain('private')
  })

  it('preserves the response body and original errors even if logging fails', async () => {
    vi.spyOn(console, 'info').mockImplementation(() => { throw new Error('sink failed') })
    const response = await withPaperDispatchWatch(() => paperDispatchFetch('openAiText')('mock'))
    expect(await response.text()).toBe('private answer')
    const failure = new Error('private response')
    request.mockRejectedValueOnce(failure)
    await expect(withPaperDispatchWatch(() => paperDispatchFetch('openAiImage')('mock'))).rejects.toBe(failure)
    expect(request).toHaveBeenCalledTimes(2)
  })

  it('does not publish when the opt-in is revoked during a suggestion', async () => {
    const info = vi.spyOn(console, 'info').mockImplementation(() => {})
    await withPaperDispatchWatch(async () => {
      await paperDispatchFetch('openAiImage')('mock')
      vi.stubEnv('PIKA_PAPER_USAGE_TELEMETRY_ENABLED', 'false')
    })
    expect(info).not.toHaveBeenCalled()
  })
})
