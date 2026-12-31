import type { GradingTokenUsage } from '@/lib/grading/contracts'

export type PaperLane = 'openAiImage' | 'openAiText' | 'deepSeekText'

function emptyUsage() {
  return { reported: 0, knownInputTokens: 0, knownOutputTokens: 0 }
}

export function createPaperTokenCoverage() {
  if (process.env.PIKA_PAPER_TOKEN_COVERAGE_ENABLED !== 'true') return undefined
  return { openAiImage: emptyUsage(), openAiText: emptyUsage(), deepSeekText: emptyUsage() }
}

type Counts = ReturnType<typeof emptyUsage>

// Only complete, reconciled usage for a single response contributes. The fetch
// counter remains the denominator even when reading or grading fails.
export function addPaperUsage(counts: Counts, usage: Readonly<GradingTokenUsage>) {
  const { inputTokens, outputTokens, totalTokens } = usage
  if (inputTokens == null || outputTokens == null || totalTokens == null ||
      !Number.isSafeInteger(inputTokens) || inputTokens < 0 ||
      !Number.isSafeInteger(outputTokens) || outputTokens < 0 ||
      !Number.isSafeInteger(totalTokens) || totalTokens <= 0 ||
      inputTokens + outputTokens !== totalTokens ||
      !Number.isSafeInteger(counts.knownInputTokens + counts.knownOutputTokens + totalTokens)) return
  counts.reported++
  counts.knownInputTokens += inputTokens
  counts.knownOutputTokens += outputTokens
}

export function logPaperTokenCoverage(
  coverage: ReturnType<typeof createPaperTokenCoverage>,
  attempts: Record<PaperLane, number>,
) {
  if (!coverage || process.env.PIKA_PAPER_TOKEN_COVERAGE_ENABLED !== 'true') return
  function summary(lane: PaperLane, usage: Counts) {
    const { reported, knownInputTokens, knownOutputTokens } = usage
    return { attempts: attempts[lane], unknown: attempts[lane] - reported, knownInputTokens, knownOutputTokens }
  }
  console.info('[paper-token-coverage]', JSON.stringify({
    openAiImage: summary('openAiImage', coverage.openAiImage),
    openAiText: summary('openAiText', coverage.openAiText),
    deepSeekText: summary('deepSeekText', coverage.deepSeekText),
  }))
}
