import { expect, it } from 'vitest'
import { paperGradingPreview, type PaperReviewQuestion } from '@/lib/paper-grading-preview'

it('distinguishes unresolved, confirmed blank, incorrect and corrected choices using the printed points', () => {
  const question: PaperReviewQuestion = { id: 'mc', question_text: 'Printed', question_type: 'multiple_choice', options: ['A', 'B'], points: 3, correctOption: 0 }
  const preview = (selectedOption: string) => paperGradingPreview([question], { mc: { selectedOption, responseText: '', score: '', feedback: '' } })[0]
  expect(preview('')).toMatchObject({ is_correct: null, selected_option: null, score: null })
  expect(preview('blank')).toMatchObject({ is_correct: false, selected_option: null, score: 0 })
  expect(preview('1')).toMatchObject({ is_correct: false, selected_option: 1, score: 0 })
  expect(preview('0')).toMatchObject({ is_correct: true, selected_option: 0, score: 3 })
})

it('leaves pending or invalid written marks out of the preview total', () => {
  const question: PaperReviewQuestion = { id: 'code', question_text: 'Python', question_type: 'open_response', options: [], points: 3 }
  const preview = (score: string) => paperGradingPreview([question], { code: { selectedOption: '', responseText: 'x', score, feedback: 'Check' } })[0]
  for (const mark of ['', '-1', '3.01', 'NaN']) expect(preview(mark).score).toBeNull()
  expect(preview('2.5')).toMatchObject({ score: 2.5, feedback: 'Check', is_correct: null })
})
