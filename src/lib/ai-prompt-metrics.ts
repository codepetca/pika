export interface AiPromptMetrics {
  systemChars: number
  userChars: number
  totalChars: number
  estimatedInputTokens: number
}

export interface OpenAIResponseUsage {
  inputTokens: number | null
  outputTokens: number | null
  totalTokens: number | null
}

export interface AiPromptTelemetryEvent {
  feature: string
  operation: string
  model: string
  promptProfile: string
  status?: 'success' | 'error'
  errorClass?: string | null
  providerRequestCount?: number
  attempt?: number | null
  requestedStrategy?: string | null
  resolvedStrategy?: string | null
  questionType?: 'coding' | 'non-coding' | 'n/a'
  responseCount?: number | null
  cacheStatus?: 'hit' | 'miss' | 'not_applicable'
  sampleSolutionIncluded?: boolean | null
  systemChars?: number
  userChars?: number
  promptChars?: number
  estimatedInputTokens?: number
  actualInputTokens?: number | null
  actualOutputTokens?: number | null
  actualTotalTokens?: number | null
}

const ESTIMATED_CHARS_PER_TOKEN = 4

function toOptionalNumber(value: unknown): number | null {
  return typeof value === 'number' && Number.isFinite(value) ? value : null
}

export function estimatePromptMetrics(systemPrompt: string, userPrompt: string): AiPromptMetrics {
  const systemChars = systemPrompt.length
  const userChars = userPrompt.length
  const totalChars = systemChars + userChars

  return {
    systemChars,
    userChars,
    totalChars,
    estimatedInputTokens: Math.ceil(totalChars / ESTIMATED_CHARS_PER_TOKEN),
  }
}

export function extractOpenAIResponseUsage(payload: any): OpenAIResponseUsage {
  const usage = payload?.usage ?? payload ?? {}

  return {
    inputTokens: toOptionalNumber(usage?.input_tokens),
    outputTokens: toOptionalNumber(usage?.output_tokens),
    totalTokens: toOptionalNumber(usage?.total_tokens),
  }
}

const strategies = ['single', 'batch', 'background_chunked', 'reference_generation', 'manual', 'balanced']

function category(value: unknown, allowed: readonly string[]) {
  if (value == null) return null
  return typeof value === 'string' && allowed.includes(value) ? value : 'other'
}

function count(value: unknown) {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= 0 ? value : null
}

// This is a diagnostic, never a billing record. Rebuild from primitives at
// the sink. Caller metadata, identifiers and provider strings are untrusted.
export function logAiPromptTelemetry(event: AiPromptTelemetryEvent): void {
  try {
    if (event.feature === 'paper_writing' && process.env.PIKA_PAPER_USAGE_TELEMETRY_ENABLED !== 'true') return
    console.info('[ai-prompt-telemetry]', JSON.stringify({
      feature: category(event.feature, ['assignment_auto_grade', 'test_auto_grade', 'test_ai_suggest', 'paper_writing']),
      operation: category(event.operation, ['single_grade', 'batch_grade', 'background_batch_item', 'reference_generation', 'read_writing']),
      model: category(event.model, ['gpt-6.2-sol', 'gpt-6.1-sol', 'deepseek-flash']),
      promptProfile: category(event.promptProfile, ['default', 'manual', 'bulk']),
      status: category(event.status, ['success', 'error']),
      errorClass: category(event.errorClass, ['config', 'timeout', 'network', 'rate_limit', 'server', 'bad_response', 'invalid_output']),
      providerRequestCount: count(event.providerRequestCount),
      attempt: count(event.attempt),
      requestedStrategy: category(event.requestedStrategy, strategies),
      resolvedStrategy: category(event.resolvedStrategy, strategies),
      questionType: category(event.questionType, ['coding', 'non-coding', 'n/a']),
      responseCount: count(event.responseCount),
      cacheStatus: category(event.cacheStatus, ['hit', 'miss', 'not_applicable']),
      sampleSolutionIncluded: typeof event.sampleSolutionIncluded === 'boolean' ? event.sampleSolutionIncluded : null,
      systemChars: count(event.systemChars),
      userChars: count(event.userChars),
      promptChars: count(event.promptChars),
      estimatedInputTokens: count(event.estimatedInputTokens),
      actualInputTokens: count(event.actualInputTokens),
      actualOutputTokens: count(event.actualOutputTokens),
      actualTotalTokens: count(event.actualTotalTokens),
    }))
  } catch {
    // Telemetry failure must not affect a grade or trigger another paid call.
  }
}
