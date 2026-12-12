import { describe, expect, it } from 'vitest'
import { parsePaperReviewDraft } from '@/lib/paper-review-draft'

const identity = { form: 'ABCD12345678', booklet: 2, studentId: '04000000-0000-4000-8000-000000000001' }
const questionId = '04000000-0000-4000-8000-000000000002'
const expected = { ...identity, questionIds: [questionId] }
const file = { format: 'pika-paper-review-v1', ...identity, answers: [{ questionId, responseText: 'A synthetic answer', score: 0 }] }

describe('reviewed paper prefill', () => {
  it('preserves a zero mark and rejects other booklets, students and question sets', () => {
    expect(parsePaperReviewDraft(file, expected)).toEqual(file.answers)
    expect(() => parsePaperReviewDraft({ ...file, booklet: 3 }, expected)).toThrow()
    expect(() => parsePaperReviewDraft({ ...file, studentId: questionId }, expected)).toThrow()
    expect(() => parsePaperReviewDraft({ ...file, answers: [...file.answers, ...file.answers] }, expected)).toThrow()
    expect(() => parsePaperReviewDraft(file, { ...expected, questionIds: [identity.studentId] })).toThrow()
  })
})
