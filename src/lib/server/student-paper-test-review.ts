import { z } from 'zod'
import { ApiError } from '@/lib/api-error'
import { isDesktopReviewRequest } from '@/lib/student-scan-device'
import type { getServiceRoleClient } from '@/lib/supabase'

const studentPaperTestReviewSchema = z.object({
  mode: z.enum(['online', 'marks', 'review']),
}).strict()

type StudentPaperTestReviewMode = z.infer<typeof studentPaperTestReviewSchema>['mode']

export async function readStudentPaperTestReview(input: {
  supabase: ReturnType<typeof getServiceRoleClient>
  actorId: string
  testId: string
  actorMode: 'existing' | 'shared'
  expectedAttemptId?: string
  requireReturn?: boolean
  signal?: AbortSignal
}): Promise<StudentPaperTestReviewMode> {
  if (input.requireReturn && !input.expectedAttemptId) {
    throw new ApiError(503, 'Unable to verify test review access')
  }
  const { data, error } = await input.supabase.rpc('paper_test_review_v1', {
    p_actor_id: input.actorId,
    p_test_id: input.testId,
    p_actor_mode: input.actorMode,
    p_audience: 'student',
    ...(input.expectedAttemptId === undefined ? {} : { p_expected_attempt_id: input.expectedAttemptId }),
    ...(input.requireReturn ? { p_require_return: true } : {}),
  }).abortSignal(input.signal ? AbortSignal.any([input.signal, AbortSignal.timeout(5000)]) : AbortSignal.timeout(5000))

  if (error?.code === 'PT403') throw new ApiError(403, 'Forbidden')
  if (error?.code === 'PT404') throw new ApiError(404, 'Test not found')
  if (error?.code === 'PT409') throw new ApiError(409, 'Test access changed; reload and retry')
  const parsed = studentPaperTestReviewSchema.safeParse(data)
  if (error || !parsed.success) throw new ApiError(503, 'Unable to verify test review access')
  return parsed.data.mode
}

export function getStudentPaperReviewPresentation(mode: StudentPaperTestReviewMode, headers: Headers) {
  if (mode === 'online') return null
  if (mode === 'marks') return 'marks'
  return isDesktopReviewRequest(headers) ? 'full' : 'desktop'
}

export function projectPaperQuestionMarks(
  { question_id, points, score, feedback }: { question_id: string; points: number; score: number | null; feedback: string | null },
) {
  return { question_id, points, score, feedback }
}

export const studentPaperReviewHeaders = { 'Cache-Control': 'private, no-store' }

/** A legacy revision conflict can include a submitted attempt. Check its
 * source after the RPC, then verify that the same snapshot still exists. */
export async function assertLegacyStudentTestSnapshotAccess(input: {
  supabase: ReturnType<typeof getServiceRoleClient>
  actorId: string
  testId: string
  attempt: { id: string; draft_revision: number; is_submitted: boolean }
  signal: AbortSignal
}) {
  if (!input.attempt.is_submitted) return
  if (await readStudentPaperTestReview({ ...input, actorMode: 'existing', expectedAttemptId: input.attempt.id }) !== 'online') {
    throw new ApiError(403, 'This paper test is available through returned results')
  }
  const { data, error } = await input.supabase.from('test_attempts').select('id')
    .eq('test_id', input.testId).eq('student_id', input.actorId)
    .eq('id', input.attempt.id).eq('draft_revision', input.attempt.draft_revision).maybeSingle()
  if (error) throw new ApiError(503, 'Unable to verify the current Test revision')
  if (!data) throw new ApiError(409, 'Test access changed; reload and retry')
}

const printedQuestions = z.array(z.object({
  question_id: z.string().min(1),
  question_text: z.string().min(1).max(20000),
  options: z.array(z.string().max(10000)).max(6),
}).strict()).min(1).max(200)

// Only full returned review needs question content. Recheck the release and
// bind both sets of labels to the same receipt, even after scan retirement.
export async function withPrintedQuestionLabels<
  Answer extends { question_id: string }, Aggregate extends { question_id: string },
>(input: {
  supabase: ReturnType<typeof getServiceRoleClient>
  actorId: string
  actorMode: 'existing' | 'shared'
  testId: string
  attemptId?: string
  signal: AbortSignal
  question_results: Answer[]
  results: Aggregate[]
}) {
  const unavailable = () => new ApiError(409, 'Test access changed; reload and retry')
  if (!input.attemptId) throw unavailable()
  const { data, error } = await input.supabase.rpc('paper_returned_questions_v1', {
    p_actor_id: input.actorId, p_actor_mode: input.actorMode,
    p_test_id: input.testId, p_attempt_id: input.attemptId,
  }).abortSignal(AbortSignal.any([input.signal, AbortSignal.timeout(5000)]))
  if (error?.code === 'PT403') throw new ApiError(403, 'Forbidden')
  if (error?.code === 'PT409') throw unavailable()
  const parsed = printedQuestions.safeParse(data)
  if (error || !parsed.success) throw new ApiError(503, 'Unable to verify the printed questions')
  const byId = new Map(parsed.data.map(q => [q.question_id, q]))
  if (byId.size !== parsed.data.length || byId.size !== input.question_results.length ||
      new Set(input.question_results.map(q => q.question_id)).size !== byId.size) throw unavailable()
  function label<T extends { question_id: string }>(row: T) {
    const question = byId.get(row.question_id)
    if (!question) throw unavailable()
    return { ...row, question_text: question.question_text, options: question.options }
  }
  return { question_results: input.question_results.map(label), results: input.results.map(label) }
}
