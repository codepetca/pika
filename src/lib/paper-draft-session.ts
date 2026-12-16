import type { PaperAnswerEdit } from './paper-grading-preview'

export type WritingReview = {
  reason: string | null
  resolved: boolean
  failed?: boolean
  uncached?: boolean
  manualScore?: boolean
  manualFeedback?: boolean
}

type SaveState =
  | { status: 'idle' | 'pending' | 'saved' }
  | { status: 'failed'; message: string; staleVersion?: number }

// Owned by the grading roster, scoped to one student and one exact set of
// scanned pages. A remounted editor must observe the original save's outcome.
export class PaperDraftSession {
  readonly edits = new Map<string, { draft: PaperAnswerEdit; reading?: WritingReview }>()
  private state: SaveState = { status: 'idle' }
  private listeners = new Set<() => void>()

  snapshot = () => this.state
  subscribe = (notify: () => void) => {
    this.listeners.add(notify)
    return () => { this.listeners.delete(notify) }
  }

  setSave(state: SaveState) {
    this.state = state
    if (state.status === 'saved') this.edits.clear()
    for (const notify of this.listeners) notify()
  }

  discard() {
    if (this.state.status === 'pending') return
    this.edits.clear()
    if (this.state.status === 'failed') this.setSave({ status: 'idle' })
  }
}
