import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { observePaperUsage } from '@/lib/server/paper-usage-windows'

describe('paper suggestion review thresholds', () => {
  const rpc = vi.fn()
  const abortSignal = vi.fn()
  const client = { rpc } as unknown as Parameters<typeof observePaperUsage>[0]
  const run = () => observePaperUsage(client, {
    batchId: 'batch', testId: 'test', version: 1, fingerprint: 'private-fingerprint', lease: 'private-lease',
  })
  const info = vi.fn()
  beforeEach(() => {
    vi.resetAllMocks()
    vi.spyOn(console, 'info').mockImplementation(info)
    vi.stubEnv('PIKA_PAPER_USAGE_WINDOWS_ENABLED', 'true')
    vi.stubEnv('PIKA_PAPER_OWNER_DAILY_REVIEW_LIMIT', '2')
    vi.stubEnv('PIKA_PAPER_SHARED_DAILY_REVIEW_LIMIT', '5')
    rpc.mockReturnValue({ abortSignal })
  })
  afterEach(() => { vi.restoreAllMocks(); vi.unstubAllEnvs() })

  it.each([undefined, 'false', 'TRUE', '1', ' true'])('makes no call unless explicitly enabled (%s)', async flag => {
    vi.stubEnv('PIKA_PAPER_USAGE_WINDOWS_ENABLED', flag)
    await run()
    expect(rpc).not.toHaveBeenCalled()
    expect(info).not.toHaveBeenCalled()
  })

  it.each([undefined, '0', '-2', '01', '3 ', '2.0', '2e5', '9007199254740992'])(
    'refuses invalid review limits (%s) without a write', async value => {
      vi.stubEnv('PIKA_PAPER_SHARED_DAILY_REVIEW_LIMIT', value)
      await run()
      expect(rpc).not.toHaveBeenCalled()
      expect(info).toHaveBeenCalledWith('[paper-usage-windows]', '{"status":"configuration"}')
    },
  )

  it.each([
    [2, 5, false, false], [3, 5, true, false], [1, 6, false, true], [4, 8, true, true],
  ] as const)('emits only flags for owner %i and shared %i', async (ownerCount, sharedCount, ownerOver, sharedOver) => {
    abortSignal.mockResolvedValue({ data: { recorded: true, ownerCount, sharedCount }, error: null })
    await run()
    expect(abortSignal).toHaveBeenCalledWith(expect.any(AbortSignal))
    expect(rpc).toHaveBeenCalledTimes(1)
    expect(info.mock.calls).toEqual([['[paper-usage-windows]', JSON.stringify({ status: 'observed', ownerOver, sharedOver })]])
  })

  it.each([
    { data: null, error: { message: 'private' } },
    { data: { recorded: true, ownerCount: 3, sharedCount: 2 } },
    { data: { recorded: true, ownerCount: 0, sharedCount: 1 } },
    { data: { recorded: true, ownerCount: 1, sharedCount: 2, extra: 'secret' } },
    { data: { recorded: false, extra: 'secret' } },
  ])('treats incomplete or unexpected results as unknown', async reply => {
    abortSignal.mockResolvedValue(reply)
    await run()
    expect(info.mock.calls).toEqual([['[paper-usage-windows]', '{"status":"unavailable"}']])
  })

  it('never interprets a duplicate as a fresh observation', async () => {
    abortSignal.mockResolvedValue({ data: { recorded: false }, error: null })
    await run()
    expect(info.mock.calls).toEqual([['[paper-usage-windows]', '{"status":"duplicate"}']])
  })

  it('does not change grading or initiate another request if transport and logging fail', async () => {
    abortSignal.mockRejectedValue(new Error('private timeout'))
    info.mockImplementation(() => { throw new Error('sink unavailable') })
    await expect(run()).resolves.toBeUndefined()
    expect(rpc).toHaveBeenCalledTimes(1)
    expect(info.mock.calls).toEqual([['[paper-usage-windows]', '{"status":"unavailable"}']])
  })
})
