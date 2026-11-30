export const DEFAULT_OPENAI_MODEL = 'gpt-6.2-sol'
export const DEFAULT_OPENAI_REASONING_EFFORT = 'high'

export function defaultOpenAiReasoning(model: string) {
  if (model === DEFAULT_OPENAI_MODEL) return { reasoning: { effort: DEFAULT_OPENAI_REASONING_EFFORT } }
  if (model === 'gpt-6.1-sol') return { reasoning: { effort: 'low' } }
  return {}
}
