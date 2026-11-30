type TabSwitchTiming = {
  tab: string
  generation: number
  startedAt: number
  durationMs: number
}

export type ClassroomTabContentOutcome = 'data' | 'empty' | 'error'
export type OnClassroomTabContentSettled = (outcome: ClassroomTabContentOutcome) => void

type TabSwitchFeedbackMetric = TabSwitchTiming & { feedbackAt: number }
type TabSwitchContentMetric = TabSwitchTiming & {
  settledAt: number
  outcome: ClassroomTabContentOutcome
}

declare global {
  interface Window {
    // First frame after a committed tab switch. Content can still be loading.
    __classroomTabMetrics?: TabSwitchFeedbackMetric[]
    __classroomTabContentMetrics?: TabSwitchContentMetric[]
  }
}

let latestGeneration = 0

export function startClassroomTabSwitch(tab: string, startedAt = performance.now()) {
  const generation = ++latestGeneration
  let cancelled = false
  let feedbackRecorded = false
  let contentRecorded = false
  const isCurrent = () => !cancelled && generation === latestGeneration

  return {
    tab,
    cancel() {
      cancelled = true
    },
    recordFeedback() {
      if (!isCurrent() || feedbackRecorded) return
      feedbackRecorded = true
      const feedbackAt = performance.now()
      window.__classroomTabMetrics = [
        ...(window.__classroomTabMetrics ?? []).slice(-19),
        { tab, generation, startedAt, feedbackAt, durationMs: Math.max(0, feedbackAt - startedAt) },
      ]
    },
    recordContent(outcome: ClassroomTabContentOutcome) {
      if (!isCurrent() || contentRecorded) return
      contentRecorded = true
      const settledAt = performance.now()
      window.__classroomTabContentMetrics = [
        ...(window.__classroomTabContentMetrics ?? []).slice(-19),
        { tab, generation, startedAt, settledAt, outcome, durationMs: Math.max(0, settledAt - startedAt) },
      ]
    },
  }
}

export type ClassroomTabSwitch = ReturnType<typeof startClassroomTabSwitch>
