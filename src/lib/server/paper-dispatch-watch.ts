import { AsyncLocalStorage } from 'node:async_hooks'
import { isPaperWritingAiEnabled } from '@/lib/server/paper-writing-enabled'

type Lane = 'openAiImage' | 'openAiText' | 'deepSeekText'
type Counters = Record<Lane, number> & {
  httpFailures: number
  transportFailures: number
}

// Only numeric counters travel with the work. Never retain a request, response,
// identifier, model string, error or prompt in this context.
// undefined is ordinary grading. null marks a paper suggestion with counters off.
const paperScope = new AsyncLocalStorage<Counters | null>()

function reviewLimit(): number | null {
  if (process.env.PIKA_PAPER_USAGE_TELEMETRY_ENABLED !== 'true') return null
  const value = process.env.PIKA_PAPER_DISPATCH_REVIEW_LIMIT
  if (!value || !/^[1-9][0-9]*$/.test(value)) return null
  const limit = Number(value)
  return Number.isSafeInteger(limit) ? limit : null
}

/** Scope one uncached suggestion so even unobserved retries respect the paper stop. */
export async function withPaperDispatchWatch<T>(work: () => Promise<T>): Promise<T> {
  const limit = reviewLimit()
  if (limit === null) return paperScope.run(null, work)
  const counts: Counters = {
    openAiImage: 0, openAiText: 0, deepSeekText: 0, httpFailures: 0, transportFailures: 0,
  }
  try {
    return await paperScope.run(counts, work)
  } finally {
    const attempts = counts.openAiImage + counts.openAiText + counts.deepSeekText
    if (attempts > 0 && reviewLimit() === limit) {
      try {
        console.info('[paper-dispatch-watch]', JSON.stringify({
          ...counts, attempts, limit, overLimit: attempts > limit,
        }))
      } catch {
        // An unavailable diagnostic sink must not change the suggestion or trigger a retry.
      }
    }
  }
}

/** Wrap only the existing provider transport. Never consume the body or schedule additional work. */
export function paperDispatchFetch(lane: Lane): typeof fetch {
  const counts = paperScope.getStore()
  const send = fetch
  if (counts === undefined) return send
  return async (...args) => {
    // A provider may reuse this transport for a later retry. Check at send
    // time, before recording an attempt or handing anything to fetch.
    if (!isPaperWritingAiEnabled()) throw new Error('Handwriting suggestions are disabled')
    if (counts === null) return send(...args)
    counts[lane] += 1
    try {
      const response = await send(...args)
      if (!response.ok) counts.httpFailures += 1
      return response
    } catch (error) {
      counts.transportFailures += 1
      throw error
    }
  }
}
