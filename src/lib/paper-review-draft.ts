import { z } from 'zod'
import { paperBookletImportSchema } from '@/lib/validations/paper-test-import'

const reviewedBooklet = z.object({
  format: z.literal('pika-paper-review-v1'),
  form: z.string().regex(/^[\w-]{12}$/),
  booklet: z.number().int().min(1).max(100),
  studentId: z.string().uuid(),
  answers: paperBookletImportSchema.shape.answers,
}).strict()

/** Local prefill only. The authenticated import rechecks the issued form, question types and marks. */
export function parsePaperReviewDraft(value: unknown, expected: {
  form: string
  booklet: number
  studentId: string
  questionIds: string[]
}) {
  const parsed = reviewedBooklet.safeParse(value)
  if (!parsed.success) throw new Error('Choose a valid Pika paper review file.')
  const { form, booklet, studentId, answers } = parsed.data
  if (form !== expected.form || booklet !== expected.booklet || studentId !== expected.studentId) {
    throw new Error('This review belongs to a different form, booklet, or student.')
  }
  const ids = new Set(answers.map(answer => answer.questionId))
  if (ids.size !== answers.length || ids.size !== expected.questionIds.length || expected.questionIds.some(id => !ids.has(id))) {
    throw new Error('The reviewed questions do not match this printed Test.')
  }
  return answers
}
