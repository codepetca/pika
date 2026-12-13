import { isDeepStrictEqual } from 'node:util'
import { NextResponse } from 'next/server'
import { handleContextualTestLearnerRequest } from '@/lib/server/contextual-test-learner-workflow'
import { getServiceRoleClient } from '@/lib/supabase'
import { logServerError } from '@/lib/server/diagnostics'
import { requireRole } from '@/lib/auth'
import { getStudentTestStatus, summarizeTestFocusEvents } from '@/lib/tests'
import {
  assertStudentCanAccessTest,
  getEffectiveStudentTestAccess,
  getTestStudentAvailabilityState,
  isMissingTestAttemptClosureColumnsError,
  isMissingTestAttemptReturnColumnsError,
} from '@/lib/server/tests'
import { normalizeTestResponses, type TestResponses } from '@/lib/test-attempts'
import { resolveTestDocumentUploadContentTypes } from '@/lib/server/test-document-content-types'
import { readStudentPaperTestReview, studentPaperReviewHeaders } from '@/lib/server/student-paper-test-review'
import { hasAnyMeaningfulTestResponse } from '@/lib/test-responses'
import { withErrorHandler } from '@/lib/api-handler'

export const dynamic = 'force-dynamic'
export const revalidate = 0

// GET /api/student/tests/[id] - Get test with questions
export const GET = withErrorHandler('GetStudentTest', async (request, context) => {
  const contextual = await handleContextualTestLearnerRequest('detail', request, context.params)
  if (contextual) return contextual
  const user = await requireRole('student')
  const { id: testId } = await context.params

  const access = await assertStudentCanAccessTest(user.id, testId)
  if (!access.ok) {
    return NextResponse.json({ error: access.error }, { status: access.status })
  }
  const test = access.test
  const supabase = getServiceRoleClient()

  type AttemptRow = {
    id: string
    draft_revision: number
    responses: unknown
    is_submitted: boolean
    returned_at: string | null
    closed_for_grading_at: string | null
  }

  let attempt: AttemptRow | null = null
  let attemptError: { code?: string; message?: string; details?: string; hint?: string } | null = null

  {
    const attemptWithReturnResult = await supabase
      .from('test_attempts')
      .select('id, responses, is_submitted, returned_at, closed_for_grading_at, draft_revision')
      .eq('test_id', testId)
      .eq('student_id', user.id)
      .maybeSingle()

    attempt = (attemptWithReturnResult.data as AttemptRow | null) || null
    attemptError = attemptWithReturnResult.error
  }

  if (attemptError && (attemptError.code === 'PGRST205' || ((attemptError.code === '42703' || attemptError.code === 'PGRST204') && `${attemptError.message ?? ''} ${attemptError.details ?? ''}`.includes('draft_revision')))) {
    return NextResponse.json({ error: 'Test lifecycle migration 244 is required' }, { status: 503 })
  }

  if (
    attemptError &&
    (isMissingTestAttemptReturnColumnsError(attemptError) ||
      isMissingTestAttemptClosureColumnsError(attemptError))
  ) {
    const legacyAttemptResult = await supabase
      .from('test_attempts')
      .select('id, responses, is_submitted, draft_revision')
      .eq('test_id', testId)
      .eq('student_id', user.id)
      .maybeSingle()

    attempt = (legacyAttemptResult.data
      ? {
          ...legacyAttemptResult.data,
          returned_at: null,
          closed_for_grading_at: null,
        }
      : null)
    attemptError = legacyAttemptResult.error
  }

  if (attemptError && attemptError.code !== 'PGRST205') {
    logServerError('test.student_detail_attempt', attemptError)
    return NextResponse.json({ error: 'Failed to fetch test progress' }, { status: 500 })
  }

  if (attempt && (!attempt.id || !Number.isSafeInteger(attempt.draft_revision) || attempt.draft_revision < 1)) {
    return NextResponse.json({ error: 'Unable to load the current Test revision' }, { status: 503 })
  }

  const draftResponses = normalizeTestResponses(attempt?.responses)

  const { data: responses, error: responsesError } = await supabase
    .from('test_responses')
    .select('selected_option, response_text')
    .eq('test_id', testId)
    .eq('student_id', user.id)

  if (responsesError) {
    logServerError('test.student_detail_responses', responsesError)
    return NextResponse.json({ error: 'Failed to fetch test progress' }, { status: 500 })
  }

  const isLockedForGrading = Boolean(attempt?.closed_for_grading_at)
  const hasSubmitted = Boolean(attempt?.is_submitted) || (!isLockedForGrading && hasAnyMeaningfulTestResponse(responses))
  const availabilityResult = await getTestStudentAvailabilityState(supabase, testId, user.id)
  if (availabilityResult.error && !availabilityResult.missingTable) {
    logServerError('test.student_detail_access', availabilityResult.error)
    return NextResponse.json({ error: 'Failed to fetch test access' }, { status: 500 })
  }
  const accessState = getEffectiveStudentTestAccess({
    testStatus: test.status,
    accessState: availabilityResult.state,
    hasSubmitted,
    returnedAt: attempt?.returned_at || null,
    isLockedForGrading,
  })

  if (test.status === 'draft') {
    return NextResponse.json({ error: 'Test not found' }, { status: 404 })
  }
  if (!accessState.can_start_or_continue && !accessState.can_view_submitted) {
    return NextResponse.json({ error: 'Test not found' }, { status: 404 })
  }

  const studentStatus =
    (hasSubmitted || isLockedForGrading) && attempt?.returned_at && accessState.effective_access === 'closed'
      ? 'can_view_results'
      : isLockedForGrading
        ? 'responded'
        : getStudentTestStatus(test, hasSubmitted, attempt?.returned_at)
  const responseTest = {
    id: test.id,
    classroom_id: test.classroom_id,
    title: test.title,
    test_date: test.test_date ?? null,
    assessment_type: 'test' as const,
    status: test.status,
    show_results: test.show_results,
    position: test.position,
    student_status: studentStatus,
    returned_at: attempt?.returned_at || null,
    access_state: accessState.access_state,
    effective_access: accessState.effective_access,
    created_at: test.created_at,
    updated_at: test.updated_at,
  }

  const { data: questions, error: questionsError } = await supabase
    .from('test_questions')
    .select('id, test_id, question_type, question_text, options, points, response_max_chars, response_monospace, position, created_at, updated_at')
    .eq('test_id', testId)
    .order('position', { ascending: true })

  if (questionsError) {
    logServerError('test.student_detail_questions', questionsError)
    return NextResponse.json({ error: 'Failed to fetch questions' }, { status: 500 })
  }

  let studentResponses: TestResponses = draftResponses
  const loadResponses = () => supabase.from('test_responses')
    .select('id, question_id, selected_option, response_text')
    .eq('test_id', testId)
    .eq('student_id', user.id)
  let legacyResponses: Map<string, unknown> | undefined
  if (hasSubmitted || isLockedForGrading) {
    const { data: allResponses, error: allResponsesError } = await loadResponses()

    if (allResponsesError) {
      logServerError('test.student_detail_submitted_responses', allResponsesError)
      return NextResponse.json({ error: 'Failed to fetch test progress' }, { status: 500 })
    }

    if (!attempt) legacyResponses = new Map((allResponses ?? []).map(row => [row.id, row]))
    const submittedResponses: TestResponses = {}
    for (const response of allResponses || []) {
      if (typeof response.selected_option === 'number') {
        submittedResponses[response.question_id] = {
          question_type: 'multiple_choice',
          selected_option: response.selected_option,
        }
        continue
      }
      if (typeof response.response_text === 'string') {
        submittedResponses[response.question_id] = {
          question_type: 'open_response',
          response_text: response.response_text,
        }
      }
    }
    if (Object.keys(submittedResponses).length > 0) {
      studentResponses = submittedResponses
    }
  }

  const { data: focusEvents } = await supabase
    .from('test_focus_events')
    .select('event_type, session_id, occurred_at, metadata')
    .eq('test_id', testId)
    .eq('student_id', user.id)
    .order('occurred_at', { ascending: true })

  // An import can complete between the legacy attempt and response reads.
  const paperReview = await readStudentPaperTestReview({
    supabase, actorId: user.id, testId, actorMode: 'existing', expectedAttemptId: attempt?.id, signal: request.signal,
  })
  if (paperReview !== 'online') {
    return NextResponse.json({
      test: { ...responseTest, documents: [] },
      questions: [],
      student_status: studentStatus,
      student_responses: {},
      draft_revision: null,
      focus_summary: summarizeTestFocusEvents([]),
    }, { headers: studentPaperReviewHeaders })
  }

  if (legacyResponses) {
    // Historical responses can predate attempts. Confirm the rows survived
    // classification in case a paper import and its deletion raced this read.
    const { data, error } = await loadResponses()
    if (error || !isDeepStrictEqual(legacyResponses, new Map((data ?? []).map(row => [row.id, row])))) {
      return NextResponse.json({ error: 'Test access changed; reload and retry' }, { status: 409 })
    }
  }
  return NextResponse.json({
    test: { ...responseTest, documents: await resolveTestDocumentUploadContentTypes(test.documents, test.classroom_id, supabase) },
    questions: questions || [],
    student_status: studentStatus,
    student_responses: studentResponses,
    draft_revision: attempt?.draft_revision ?? null,
    focus_summary: summarizeTestFocusEvents(focusEvents || []),
  })
})
