import type { BubbleSuggestion } from '@/lib/paper-bubble-review'

export type PaperGradingDraftIndex = {
  needsReview: boolean
  overlaps: string[]
  drafts: {
    batchId: string
    version: number
    studentId: string
    form: string
    booklet: number
    pages: { page: number; selected: number | null }[]
  }[]
}

export type PaperReviewQuestion = {
  id: string
  question_text: string
  question_type: 'multiple_choice' | 'open_response'
  options: string[]
  points: number
  pageOrdinals?: number[]
  reading?: BubbleSuggestion
  correctOption?: number
}
export type PaperAnswerEdit = { selectedOption: string; responseText: string; score: string; feedback: string }

/** Project the editor into the same scan results used after Return. An
 * unresolved reading is neither an incorrect answer nor a confirmed blank. */
export function paperGradingPreview(questions: PaperReviewQuestion[], answers: Record<string, PaperAnswerEdit>) {
  return questions.map(question => {
    const { id, question_type, question_text, options, points } = question
    const answer = answers[id]
    const choice = answer?.selectedOption
    const selected = choice && choice !== 'blank' ? Number(choice) : null
    const correct = question.correctOption ?? null
    const matched = choice && correct !== null ? selected === correct : null
    const mark = answer?.score.trim() ? Number(answer.score) : NaN
    return {
      question_id: id, question_type, question_text, options, points,
      correct_option: correct, selected_option: selected, is_correct: matched,
      score: question_type === 'multiple_choice'
        ? (matched === null ? null : matched ? points : 0)
        : (mark >= 0 && mark <= points ? mark : null),
      feedback: answer?.feedback || null,
    }
  })
}
