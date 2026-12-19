import { isPalEnabled } from '@/lib/server/pal-config'

export async function recordPalAuthenticatedSession(input: {
  studentId: string
  sessionId: string
  occurredAt?: Date
}): Promise<void> {
  try {
    if (!isPalEnabled()) return
    // Ordinary session reads never need the Pal delivery stack.
    const [{ buildSessionStartedEvent }, { attemptImmediatePalEventDelivery, enqueueStandalonePalEvent }] =
      await Promise.all([import('@/lib/server/pal-events'), import('@/lib/server/pal-outbox')])
    const event = buildSessionStartedEvent({
      learnerId: input.studentId,
      sessionId: input.sessionId,
      occurredAt: input.occurredAt ?? new Date(),
    })
    await enqueueStandalonePalEvent({
      studentId: input.studentId,
      sourceKind: 'authenticated_session',
      sourceId: input.sessionId,
      event,
    })
    await attemptImmediatePalEventDelivery({ event })
  } catch (error) {
    // A Pal adapter problem must never invalidate a genuine Pika login.
    console.error('Failed to record Pal authenticated session:', error)
  }
}
