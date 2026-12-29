import { testCodes } from '@/lib/assignment-labels'
import { NextRequest, NextResponse } from 'next/server'
import { testCalendarViewSchema } from '@/lib/validations/test-calendar-date'
import { getServiceRoleClient } from '@/lib/supabase'
import { logServerError } from '@/lib/server/diagnostics'
import { requireRole } from '@/lib/auth'
import { assertStudentCanAccessClassroom } from '@/lib/server/classrooms'
import {
  getEffectiveStudentTestAccess,
  isMissingTestAttemptClosureColumnsError,
  isMissingTestAttemptReturnColumnsError,
  isMissingTestStudentAvailabilityError,
} from '@/lib/server/tests'
import { getStudentTestStatus } from '@/lib/tests'
import { normalizeTestDocuments } from '@/lib/test-documents'
import { hasMeaningfulTestResponse } from '@/lib/test-responses'
import { withErrorHandler } from '@/lib/api-handler'
import { authorizeSharedStudentTestListReadActor, readContextualStudentTestList, studentTestListFields, studentTestListFieldsWithoutDocuments } from '@/lib/server/contextual-student-test-list-read'
import { contextualStudentTestListQuerySchema, studentTestListDocumentsSchema } from '@/lib/validations/contextual-student-test-list-read'

export const dynamic = 'force-dynamic'
export const revalidate = 0

// GET /api/student/tests?classroom_id=xxx - List tests for student
export const GET = withErrorHandler('GetStudentTests', async (request, context) => {
  const shared = await authorizeSharedStudentTestListReadActor()
  if (shared.mode === 'shared') {
    const params = new URL(request.url).searchParams
    const calendar = testCalendarViewSchema.parse(params.get('calendar'))
    const omitDocuments = studentTestListDocumentsSchema.parse(params.get('documents')) === '0'
    const input = contextualStudentTestListQuerySchema.parse({ classroomId: params.get('classroom_id') })
    return NextResponse.json(await readContextualStudentTestList({
      supabase: getServiceRoleClient(),
      actorId: shared.user.id,
      classroomId: input.classroomId,
      ...(calendar && { calendarOnly: true }),
      ...(omitDocuments && { omitDocuments: true }),
    }))
  }
  const user = await requireRole('student')
  const { searchParams } = new URL(request.url)
  const classroomId = searchParams.get('classroom_id')

  if (!classroomId) {
    return NextResponse.json({ error: 'classroom_id is required' }, { status: 400 })
  }
  const requestedClassroomId = classroomId

  const calendar = testCalendarViewSchema.parse(searchParams.get('calendar'))
  const omitDocuments = studentTestListDocumentsSchema.parse(searchParams.get('documents')) === '0'
  const supabase = getServiceRoleClient()

  const access = await assertStudentCanAccessClassroom(user.id, classroomId)
  if (!access.ok) {
    return NextResponse.json({ error: access.error }, { status: access.status })
  }

  async function fetchByStatus(status: 'active' | 'closed') {
    const tests = supabase.from('tests')
    if (calendar) {
      return tests.select('id,title,test_date,status')
        .eq('classroom_id', requestedClassroomId).eq('status', status).order('position', { ascending: false })
    }
    // Supabase infers each projection from a single literal select string.
    if (omitDocuments) {
      return tests.select(studentTestListFieldsWithoutDocuments)
        .eq('classroom_id', requestedClassroomId).eq('status', status).order('position', { ascending: false })
    }
    return tests.select(studentTestListFields)
      .eq('classroom_id', requestedClassroomId).eq('status', status).order('position', { ascending: false })
  }

  // Start both authorized reads together, while handling the active result first.
  // Settle the closed read immediately so a rejection cannot go unhandled when
  // the active read fails or requires a migration response.
  const activeRead = fetchByStatus('active')
  const closedRead = fetchByStatus('closed').then(
    (value) => ({ ok: true, value } as const),
    (error: unknown) => ({ ok: false, error } as const),
  )
  const { data: activeTests, error: activeError } = await activeRead

  if (activeError) {
    if (activeError.code === 'PGRST205') {
      return NextResponse.json({ tests: [], migration_required: true })
    }
    logServerError('test.student_list_active', activeError)
    return NextResponse.json({ error: 'Failed to fetch tests' }, { status: 500 })
  }

  const closedResult = await closedRead
  if (!closedResult.ok) throw closedResult.error
  const { data: closedTests, error: closedError } = closedResult.value

  if (closedError) {
    logServerError('test.student_list_closed', closedError)
    return NextResponse.json({ error: 'Failed to fetch tests' }, { status: 500 })
  }

  if (calendar) {
    const tests = [...(activeTests ?? []), ...(closedTests ?? [])]
    return NextResponse.json({ tests: tests.map(({ id, title, test_date, status }) => ({ id, title, test_date, status })) })
  }

  const classroomTestIds = [
    ...(activeTests || []).map((t) => t.id),
    ...(closedTests || []).map((t) => t.id),
  ]

  const respondedTestIds = new Set<string>()
  const returnedTestIds = new Set<string>()
  const lockedTestIds = new Set<string>()
  const availabilityByTestId = new Map<string, 'open' | 'closed'>()
  if (classroomTestIds.length > 0) {
    type AttemptRow = {
      test_id: string
      is_submitted: boolean
      returned_at: string | null
      closed_for_grading_at: string | null
    }
    let attempts: AttemptRow[] | null = null
    let attemptsError: { code?: string; message?: string; details?: string; hint?: string } | null = null

    {
      const latestAttemptsResult = await supabase
        .from('test_attempts')
        .select('test_id, is_submitted, returned_at, closed_for_grading_at')
        .eq('student_id', user.id)
        .in('test_id', classroomTestIds)

      attempts = (latestAttemptsResult.data as AttemptRow[] | null) || null
      attemptsError = latestAttemptsResult.error
    }

    if (attemptsError && isMissingTestAttemptReturnColumnsError(attemptsError)) {
      const legacyAttemptsResult = await supabase
        .from('test_attempts')
        .select('test_id, is_submitted')
        .eq('student_id', user.id)
        .in('test_id', classroomTestIds)

      attempts = ((legacyAttemptsResult.data as Array<{ test_id: string; is_submitted: boolean }> | null) || [])
        .map((attempt) => ({
          ...attempt,
          returned_at: null,
          closed_for_grading_at: null,
        }))
      attemptsError = legacyAttemptsResult.error
    }

    if (attemptsError && isMissingTestAttemptClosureColumnsError(attemptsError)) {
      const legacyAttemptsResult = await supabase
        .from('test_attempts')
        .select('test_id, is_submitted, returned_at')
        .eq('student_id', user.id)
        .in('test_id', classroomTestIds)

      attempts = ((legacyAttemptsResult.data as Array<{
        test_id: string
        is_submitted: boolean
        returned_at: string | null
      }> | null) || [])
        .map((attempt) => ({
          ...attempt,
          closed_for_grading_at: null,
        }))
      attemptsError = legacyAttemptsResult.error
    }

    if (attemptsError && attemptsError.code !== 'PGRST205') {
      logServerError('test.student_list_attempts', attemptsError)
      return NextResponse.json({ error: 'Failed to fetch tests' }, { status: 500 })
    }

    for (const attempt of attempts || []) {
      if (attempt.is_submitted) {
        respondedTestIds.add(attempt.test_id)
      }
      if (attempt.returned_at) {
        returnedTestIds.add(attempt.test_id)
      }
      if (attempt.closed_for_grading_at) {
        lockedTestIds.add(attempt.test_id)
      }
    }

    // Only query test_responses for tests not already marked responded via test_attempts.
    // Avoids fetching all response content for tests already confirmed submitted.
    const remainingTestIds = classroomTestIds.filter((id) => !respondedTestIds.has(id))

    if (remainingTestIds.length > 0) {
      const { data: allResponses, error: allResponsesError } = await supabase
        .from('test_responses')
        .select('test_id, selected_option, response_text')
        .eq('student_id', user.id)
        .in('test_id', remainingTestIds)

      if (allResponsesError) {
        logServerError('test.student_list_responses', allResponsesError)
        return NextResponse.json({ error: 'Failed to fetch tests' }, { status: 500 })
      }

      for (const response of allResponses || []) {
        if (!hasMeaningfulTestResponse(response)) continue
        respondedTestIds.add(response.test_id)
      }
    }
  }

  if (classroomTestIds.length > 0) {
    let availabilityRows: Array<{ test_id: string; state: unknown }> | null = null
    let availabilityError: any = null
    try {
      const availabilityResult = await supabase
        .from('test_student_availability')
        .select('test_id, state')
        .eq('student_id', user.id)
        .in('test_id', classroomTestIds)
      availabilityRows = availabilityResult.data
      availabilityError = availabilityResult.error
    } catch (error) {
      availabilityError = error
    }

    const mockMissingAvailability =
      `${availabilityError?.message || availabilityError || ''}`.includes('Unexpected table: test_student_availability')
    if (availabilityError && !isMissingTestStudentAvailabilityError(availabilityError) && !mockMissingAvailability) {
      logServerError('test.student_list_access', availabilityError)
      return NextResponse.json({ error: 'Failed to fetch tests' }, { status: 500 })
    }

    for (const row of availabilityRows || []) {
      if (row.state === 'open' || row.state === 'closed') {
        availabilityByTestId.set(row.test_id, row.state)
      }
    }
  }

  // Publication controls visibility; per-student access controls whether the
  // published Test can be opened. Draft Tests never enter the student projection.
  const allTests = [...(activeTests || []), ...(closedTests || [])]

  if (!allTests.length) return NextResponse.json({ tests: [] })
  // Only the server needs ordering keys for drafts. Reserve their Gradebook
  // numbers even when published rows have gaps or tied positions.
  const { data: draftKeys, error: orderError } = await supabase.from('tests')
    .select('id,position,title').eq('classroom_id', classroomId).eq('status', 'draft').order('id', { ascending: true })
  if (orderError || !draftKeys || !allTests.every((test): test is typeof test & { position: number } =>
    'position' in test && typeof test.position === 'number')) {
    return NextResponse.json({ error: 'Failed to verify test order' }, { status: 503 })
  }
  const codes = testCodes([...allTests, ...draftKeys])
  const testsWithStatus = allTests.map((test) => {
    const hasResponded = respondedTestIds.has(test.id)
    const isReturned = returnedTestIds.has(test.id)
    const access = getEffectiveStudentTestAccess({
      testStatus: test.status,
      accessState: availabilityByTestId.get(test.id) ?? null,
      hasSubmitted: hasResponded,
      returnedAt: isReturned ? 'returned' : null,
      isLockedForGrading: lockedTestIds.has(test.id),
    })
    const studentStatus =
      (hasResponded || lockedTestIds.has(test.id)) && isReturned && access.effective_access === 'closed'
        ? 'can_view_results'
        : lockedTestIds.has(test.id)
          ? 'responded'
          : getStudentTestStatus(test, hasResponded, isReturned)

    return {
      ...test,
      gradebook_code: codes.get(test.id),
      assessment_type: 'test' as const,
      documents: !omitDocuments && access.can_start_or_continue
        ? normalizeTestDocuments((test as { documents?: unknown }).documents)
        : [],
      student_status: studentStatus,
      access_state: access.access_state,
      effective_access: access.effective_access,
    }
  })

  return NextResponse.json({ tests: testsWithStatus })
})
