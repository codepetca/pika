import { ApiError } from '@/lib/api-error'
import { requireRole } from '@/lib/auth'
import { authorizeSharedTestDetailReadActor, readContextualTestDetail } from '@/lib/server/contextual-test-detail-read'
import type { getServiceRoleClient } from '@/lib/supabase'

type Client = ReturnType<typeof getServiceRoleClient>

/** Preserve the existing admission dispatch: contextual owners need not have
 * a global teacher role, while unmatched legacy requests do. */
export async function authorizePaperTestActor(): Promise<{ actorId: string; actorMode: 'existing' | 'shared' }> {
  const actor = await authorizeSharedTestDetailReadActor()
  return actor.mode === 'shared' ? { actorId: actor.user.id, actorMode: 'shared' }
    : { actorId: (await requireRole('teacher')).id, actorMode: 'existing' }
}

/** Teacher-only source material. Never send this object to a learner or use it
 * directly as the printable DTO: it contains the key and sample solutions. */
export async function readPaperTestSource(input: { supabase: Client; actorId: string; testId: string }) {
  const first = await readContextualTestDetail(input)
  if (first.classroom.archived_at) throw new ApiError(403, 'Classroom is archived')
  if (first.test.status === 'draft') throw new ApiError(409, 'Publish the Test before printing')
  if (!first.test.title.trim() || first.test.title.length > 500 || first.questions.length < 1 || first.questions.length > 200) {
    throw new ApiError(400, 'Test title or question count is not supported for printing')
  }
  const ids = new Set<string>()
  const questions = first.questions.map(question => {
    if (ids.has(question.id) || !question.question_text.trim() || question.question_text.length > 20000
      || question.options.length > 6 || question.options.some(option => option.length > 10000)
      || !Number.isFinite(question.points) || question.points < 0
      || (question.question_type === 'multiple_choice' && (question.options.length < 2
        || question.correct_option === null || question.correct_option < 0 || question.correct_option >= question.options.length))) {
      throw new ApiError(400, 'Test contains a question that cannot be printed safely')
    }
    ids.add(question.id)
    return { id: question.id, questionType: question.question_type, text: question.question_text,
      options: question.options, points: question.points, correctOption: question.correct_option,
      answerKey: question.answer_key, sampleSolution: question.sample_solution,
      responseMaxChars: question.response_max_chars, responseMonospace: question.response_monospace }
  })
  const references = first.test.documents.map(document => {
    if (document.source !== 'text' || !document.content) {
      throw new ApiError(400, `Reference "${document.title}" cannot be included in print: only text references are currently supported`)
    }
    return { title: document.title, content: document.content }
  })
  // This bounded read is not atomic; persistence must verify the complete
  // source and current ownership in its own transaction.
  return { testId: first.test.id, classroomId: first.test.classroom_id,
    sourceUpdatedAt: first.test.updated_at, title: first.test.title, questions, references }
}

/** Only this deliberately limited projection may be rendered on student paper. */
export function projectPaperTestForPrinting(source: Awaited<ReturnType<typeof readPaperTestSource>>) {
  return { title: source.title, questions: source.questions.map(({ id, questionType, text, options, points }) =>
    ({ id, questionType, text, options, points })), references: source.references }
}
