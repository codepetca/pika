export const DEFAULT_OPENAI_MODEL = 'gpt-6.2-sol'
export const DEFAULT_OPENAI_REASONING_EFFORT = 'high'

export function defaultOpenAiReasoning(model: string) {
  return model === DEFAULT_OPENAI_MODEL
    ? { reasoning: { effort: DEFAULT_OPENAI_REASONING_EFFORT } }
    : {}
}
