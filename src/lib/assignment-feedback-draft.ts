import type { AssignmentDoc } from '@/types'

type FeedbackDraftDoc = Pick<AssignmentDoc, 'teacher_feedback_draft' | 'teacher_feedback_draft_updated_at' |
  'feedback' | 'feedback_returned_at' | 'returned_at' | 'ai_feedback_suggestion' | 'ai_feedback_suggested_at'>

export function getAssignmentFeedbackDraft(doc: FeedbackDraftDoc, mergeBaseDraft?: string | null) {
  const baseDraft = mergeBaseDraft ?? doc.teacher_feedback_draft
    ?? (doc.feedback_returned_at || doc.returned_at ? '' : doc.feedback ?? '')
  return mergeFeedbackDraft(baseDraft, doc.ai_feedback_suggestion, {
    draftUpdatedAt: doc.teacher_feedback_draft_updated_at,
    suggestionUpdatedAt: doc.ai_feedback_suggested_at,
  })
}

function parseOptionalTimestamp(value: string | null | undefined) {
  if (!value) return null
  const parsed = Date.parse(value)
  return Number.isFinite(parsed) ? parsed : null
}

function isFreshAiFeedbackSuggestion({
  draftUpdatedAt,
  suggestionUpdatedAt,
}: {
  draftUpdatedAt: string | null | undefined
  suggestionUpdatedAt: string | null | undefined
}) {
  const draftTime = parseOptionalTimestamp(draftUpdatedAt)
  const suggestionTime = parseOptionalTimestamp(suggestionUpdatedAt)

  if (draftTime === null || suggestionTime === null) return true

  return draftTime <= suggestionTime
}

function mergeFeedbackDraft(
  baseDraft: string | null | undefined,
  aiSuggestion: string | null | undefined,
  timestamps?: {
    draftUpdatedAt: string | null | undefined
    suggestionUpdatedAt: string | null | undefined
  },
) {
  const base = (baseDraft ?? '').trim()
  const suggestion = (aiSuggestion ?? '').trim()

  if (!suggestion) return { value: baseDraft ?? '', hasFreshAI: false }
  if (timestamps && !isFreshAiFeedbackSuggestion(timestamps)) {
    return { value: baseDraft ?? '', hasFreshAI: false }
  }
  if (!base) return { value: suggestion, hasFreshAI: true }
  if (base.includes(suggestion)) return { value: baseDraft ?? base, hasFreshAI: false }

  return { value: `${suggestion}\n\n${base}`, hasFreshAI: true }
}
