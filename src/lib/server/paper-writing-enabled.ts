import { assertAIOutboundEnabled } from '@/lib/ai-outbound-gate'

export function isPaperWritingAiEnabled(): boolean {
  if (process.env.PIKA_PAPER_HANDWRITING_ENABLED !== 'true') return false
  try {
    assertAIOutboundEnabled()
    return true
  } catch {
    return false
  }
}
