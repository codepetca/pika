import { projectAssignmentReleaseStates } from '@/lib/server/billing/assignment-release-state'
import { assignmentListMode } from '@/lib/validations/classwork-list-mode'
import { NextRequest, NextResponse } from 'next/server'
import { logServerError } from '@/lib/server/diagnostics'
import { getServiceRoleClient } from '@/lib/supabase'
import {
  assertTeacherCanMutateClassroom,
  assertTeacherOwnsClassroom,
  getClassroomStudentIds,
} from '@/lib/server/classrooms'
import { buildAssignmentInstructionFields, getAssignmentInstructionsMarkdown } from '@/lib/assignment-instructions'
import { calculateAssignmentStats } from '@/lib/assignments'
import { withErrorHandler } from '@/lib/api-handler'
import type { TableInsert } from '@/types/database'
import { isMissingAssignmentTeacherClearedAtColumnError } from '@/lib/server/assignments'
import { isMissingSurveysTableError } from '@/lib/server/surveys'
import {
  loadAssignmentSubmissionRequirementsForList,
  replaceAssignmentSubmissionRequirements,
} from '@/lib/server/assignment-submission-artifacts'
import { loadChunkedRows } from '@/lib/server/query-chunks'
import { ApiError } from '@/lib/api-error'
import {
  assertContextualAssignmentStatsDocs,
  authorizeClassroomAssignmentRequest,
  loadContextualClassroomStudentIds,
} from '@/lib/server/classroom-assignment-access'
import { authorizeContextualClassworkCreationRequest } from '@/lib/server/contextual-classwork-creation-access'
import { createAssignmentForOwner } from '@/lib/server/contextual-assignment-creation'
import { teacherAssignmentCreateSchema } from '@/lib/validations/assignment-authoring'
import type { Json } from '@/types/database.generated'
import { authorizeSharedAssignmentListReadActor, readContextualAssignmentList, toCalendarAssignment } from '@/lib/server/contextual-assignment-list-read'
import { contextualAssignmentListQuerySchema } from '@/lib/validations/contextual-assignment-list-read'

export const dynamic = 'force-dynamic'
export const revalidate = 0

function isMissingClassworkMaterialPositionError(error: any) {
  const message = String(error?.message || '')
  return (
    error?.code === 'PGRST205' ||
    error?.code === 'PGRST204' ||
    message.includes('classwork_materials') ||
    (message.includes('position') && message.includes('schema cache'))
  )
}

type AssignmentStatsDocRow = {
  assignment_id: string
  student_id: string
  is_submitted: boolean
  submitted_at: string | null
  graded_at: string | null
  score_completion: number | null
  score_thinking: number | null
  score_workflow: number | null
  returned_at: string | null
  teacher_cleared_at: string | null
}

const ASSIGNMENT_LIST_STATS_FILTER_CHUNK_SIZE = 50
const ASSIGNMENT_LIST_STATS_PAGE_SIZE = 1000
const ASSIGNMENT_LIST_STATS_COLUMNS =
  'assignment_id, student_id, is_submitted, submitted_at, graded_at, score_completion, score_thinking, score_workflow, returned_at, teacher_cleared_at'
const ASSIGNMENT_LIST_STATS_FALLBACK_COLUMNS =
  'assignment_id, student_id, is_submitted, submitted_at, graded_at, score_completion, score_thinking, score_workflow, returned_at'

async function loadAssignmentDocsForListStats(
  supabase: any,
  assignmentIds: string[],
  studentIds: string[],
  options: { requireDataArray?: boolean } = {},
): Promise<{ docs: AssignmentStatsDocRow[]; error: any }> {
  if (assignmentIds.length === 0 || studentIds.length === 0) {
    return { docs: [], error: null }
  }

  const filters = [
    { column: 'assignment_id', values: assignmentIds },
    { column: 'student_id', values: studentIds },
  ]
  const withMailboxTracking = await loadChunkedRows<AssignmentStatsDocRow>({
    supabase,
    table: 'assignment_docs',
    select: ASSIGNMENT_LIST_STATS_COLUMNS,
    filters,
    chunkSize: ASSIGNMENT_LIST_STATS_FILTER_CHUNK_SIZE,
    pageSize: ASSIGNMENT_LIST_STATS_PAGE_SIZE,
    pageOrderColumn: 'id',
    requireDataArray: options.requireDataArray,
  })

  if (!withMailboxTracking.error) {
    return { docs: withMailboxTracking.rows, error: null }
  }

  if (!isMissingAssignmentTeacherClearedAtColumnError(withMailboxTracking.error)) {
    return { docs: [], error: withMailboxTracking.error }
  }

  const fallback = await loadChunkedRows<Omit<AssignmentStatsDocRow, 'teacher_cleared_at'>>({
    supabase,
    table: 'assignment_docs',
    select: ASSIGNMENT_LIST_STATS_FALLBACK_COLUMNS,
    filters,
    chunkSize: ASSIGNMENT_LIST_STATS_FILTER_CHUNK_SIZE,
    pageSize: ASSIGNMENT_LIST_STATS_PAGE_SIZE,
    pageOrderColumn: 'id',
    requireDataArray: options.requireDataArray,
  })

  if (fallback.error) {
    return { docs: [], error: fallback.error }
  }

  return {
    docs: fallback.rows.map((doc) => ({
      ...doc,
      teacher_cleared_at: null,
    })),
    error: null,
  }
}

// GET /api/teacher/assignments?classroom_id=xxx - List assignments for a classroom
export const GET = withErrorHandler('GetTeacherAssignments', async (request, context) => {
  const shared = await authorizeSharedAssignmentListReadActor()
  const resolveClassroomId = () => new URL(request.url).searchParams.get('classroom_id')
  const readOwnerList = async (actorId: string, classroomId: string | null) => {
    const input = contextualAssignmentListQuerySchema.parse({ classroomId })
    const mode = assignmentListMode(new URL(request.url).searchParams)
    const summaryOnly = mode.success && mode.data.summary.length === 1
    const result = await readContextualAssignmentList({
      supabase: getServiceRoleClient(), actorId, classroomId: input.classroomId,
      permission: 'owner', includeReleaseSchedule: true, ...(summaryOnly ? { ownerSummary: true } : {}),
      ...(!mode.success ? { authorizeOnly: true } : mode.data.calendar.length ? { calendarOnly: true } : {}),
    })
    if (!mode.success) throw mode.error
    return NextResponse.json(summaryOnly ? { ...result, summary_only: true } : result)
  }
  if (shared.mode === 'shared') return readOwnerList(shared.user.id, resolveClassroomId())

  const assignmentAccess = await authorizeClassroomAssignmentRequest(resolveClassroomId, {
    legacyRole: 'teacher',
    permission: 'owner',
  })
  const classroomId = resolveClassroomId()
  if (['contextual'].includes(assignmentAccess.mode)) return readOwnerList(assignmentAccess.user.id, classroomId)

  if (!classroomId) {
    return NextResponse.json(
      { error: 'classroom_id is required' },
      { status: 400 }
    )
  }

  if (assignmentAccess.mode === 'legacy') {
    const ownership = await assertTeacherOwnsClassroom(assignmentAccess.user.id, classroomId)
    if (!ownership.ok) {
      return NextResponse.json(
        { error: ownership.error },
        { status: ownership.status }
      )
    }
  }

  const mode = assignmentListMode(new URL(request.url).searchParams)
  if (!mode.success) throw mode.error
  const { summary, calendar } = mode.data
  const fields = calendar.length ? 'id,title,due_at,is_draft,released_at,updated_at' : '*'
  const supabase = getServiceRoleClient()

  let assignments: any[] | null = null
  const withPosition = await supabase
    .from('assignments')
    .select(fields)
    .eq('classroom_id', classroomId)
    .order('position', { ascending: true })
    .order('due_at', { ascending: true })

  if (withPosition.error) {
    const fallback = await supabase
      .from('assignments')
      .select(fields)
      .eq('classroom_id', classroomId)
      .order('due_at', { ascending: true })

    if (fallback.error) {
      logServerError('assignment.list', fallback.error)
      return NextResponse.json({ error: 'Failed to fetch assignments' }, { status: 500 })
    }

    assignments = fallback.data
  } else {
    assignments = withPosition.data
  }

  assignments = await projectAssignmentReleaseStates(supabase, assignmentAccess.user.id, classroomId, assignments || [])

  if (calendar.length) return NextResponse.json({ assignments: assignments.map(toCalendarAssignment) })

  // Summary reads are owner-authorized above and intentionally omit roster and statistics.
  if (summary.length === 1) {
    return NextResponse.json({ assignments: assignments || [], summary_only: true })
  }

  const assignmentIds = (assignments || [])
    .map((assignment) => assignment.id)
    .filter((id): id is string => typeof id === 'string')
  // Settle the parallel read immediately so roster/docs failures retain precedence.
  const requirementsRead = loadAssignmentSubmissionRequirementsForList(supabase, assignmentIds)
    .then((value) => ({ ok: true as const, value }), (error: unknown) => ({ ok: false as const, error }))

  const classroomStudentsResult = assignmentAccess.mode === 'contextual'
    ? { ...await loadContextualClassroomStudentIds(supabase, classroomId), error: null }
    : await getClassroomStudentIds(supabase, classroomId)
  if (classroomStudentsResult.error) {
    logServerError('assignment.list_enrollments', classroomStudentsResult.error)
    return NextResponse.json({ error: 'Failed to fetch classroom enrollments' }, { status: 500 })
  }

  const { docs: assignmentDocs, error: assignmentDocsError } = await loadAssignmentDocsForListStats(
    supabase,
    assignmentIds,
    classroomStudentsResult.studentIds,
    { requireDataArray: assignmentAccess.mode === 'contextual' },
  )

  if (assignmentDocsError) {
    if (assignmentAccess.mode === 'contextual') {
      throw new ApiError(503, 'Unable to verify assignment statistics')
    }
    logServerError('assignment.list_documents', assignmentDocsError)
    return NextResponse.json({ error: 'Failed to fetch assignment stats' }, { status: 500 })
  }

  if (assignmentAccess.mode === 'contextual') {
    assertContextualAssignmentStatsDocs(
      assignmentIds,
      classroomStudentsResult.studentIds,
      assignmentDocs,
    )
  }

  const docsByAssignmentId = new Map<string, AssignmentStatsDocRow[]>()
  for (const doc of assignmentDocs) {
    if (!classroomStudentsResult.studentIdSet.has(doc.student_id)) continue
    if (!docsByAssignmentId.has(doc.assignment_id)) {
      docsByAssignmentId.set(doc.assignment_id, [])
    }
    docsByAssignmentId.get(doc.assignment_id)!.push(doc)
  }

  const requirementsResult = await requirementsRead
  if (!requirementsResult.ok) throw requirementsResult.error
  const requirementsByAssignmentId = requirementsResult.value
  const assignmentsWithStats = (assignments || []).map((assignment) => {
      const stats = calculateAssignmentStats(
        assignment.due_at,
        docsByAssignmentId.get(assignment.id) || [],
        classroomStudentsResult.totalStudents
      )
      return {
        ...assignment,
        instructions_markdown: getAssignmentInstructionsMarkdown(assignment).markdown,
        submission_requirements: requirementsByAssignmentId.get(assignment.id) || [],
        stats,
      }
    })

  return NextResponse.json({ assignments: assignmentsWithStats })
})

// POST /api/teacher/assignments - Create a new assignment
export const POST = withErrorHandler('PostTeacherAssignments', async (request, context) => {
  let bodyPromise: Promise<unknown> | null = null
  const resolveRawBody = () => {
    bodyPromise ??= request.json()
    return bodyPromise
  }
  const resolveClassroomId = async () => {
    const rawBody = await resolveRawBody()
    if (!rawBody || typeof rawBody !== 'object' || !('classroom_id' in rawBody)) return ''
    const classroomId = (rawBody as { classroom_id?: unknown }).classroom_id
    return typeof classroomId === 'string' ? classroomId : ''
  }
  const assignmentAccess = await authorizeContextualClassworkCreationRequest(resolveClassroomId)
  const rawBody = await resolveRawBody()
  const body = assignmentAccess.mode === 'contextual'
    ? teacherAssignmentCreateSchema.parse(rawBody)
    : rawBody as any
  const {
    classroom_id,
    title,
    instructions_markdown,
    rich_instructions,
    due_at,
    submission_requirements,
  } = body
  const user = assignmentAccess.user

  if (assignmentAccess.mode === 'legacy') {
    if (!classroom_id) {
      return NextResponse.json(
        { error: 'classroom_id is required' },
        { status: 400 }
      )
    }
    if (!title || !title.trim()) {
      return NextResponse.json(
        { error: 'Title is required' },
        { status: 400 }
      )
    }
    if (!due_at) {
      return NextResponse.json(
        { error: 'Due date is required' },
        { status: 400 }
      )
    }
  }

  const instructionFields = buildAssignmentInstructionFields(
    typeof instructions_markdown === 'string'
      ? instructions_markdown
      : getAssignmentInstructionsMarkdown({
          instructions_markdown: null,
          rich_instructions: rich_instructions ?? null,
          description: '',
        }).markdown
  )

  const supabase = getServiceRoleClient()
  if (assignmentAccess.mode === 'contextual') {
    const created = await createAssignmentForOwner({
      supabase,
      actorId: user.id,
      classroomId: assignmentAccess.classroomId,
      title,
      description: instructionFields.description,
      instructionsMarkdown: instructionFields.instructions_markdown,
      richInstructions: instructionFields.rich_instructions as unknown as Json,
      dueAt: due_at,
      requirements: submission_requirements,
    })
    return NextResponse.json({
      assignment: {
        ...created.assignment,
        submission_requirements: created.submissionRequirements,
      },
    }, { status: 201 })
  }

  const ownership = await assertTeacherCanMutateClassroom(user.id, classroom_id)
  if (!ownership.ok) {
    return NextResponse.json(
      { error: ownership.error },
      { status: ownership.status }
    )
  }

  const [lastAssignmentResult, lastMaterialResult, lastSurveyResult] = await Promise.all([
    supabase
      .from('assignments')
      .select('position')
      .eq('classroom_id', classroom_id)
      .order('position', { ascending: false })
      .limit(1)
      .maybeSingle(),
    supabase
      .from('classwork_materials')
      .select('position')
      .eq('classroom_id', classroom_id)
      .order('position', { ascending: false })
      .limit(1)
      .maybeSingle(),
    supabase
      .from('surveys')
      .select('position')
      .eq('classroom_id', classroom_id)
      .order('position', { ascending: false })
      .limit(1)
      .maybeSingle(),
  ])

  const lastAssignmentPosition =
    typeof lastAssignmentResult.data?.position === 'number' ? lastAssignmentResult.data.position : -1
  const lastMaterialPosition =
    !lastMaterialResult.error && typeof lastMaterialResult.data?.position === 'number'
      ? lastMaterialResult.data.position
      : -1
  const lastSurveyPosition =
    !lastSurveyResult.error && typeof lastSurveyResult.data?.position === 'number'
      ? lastSurveyResult.data.position
      : -1

  if (lastAssignmentResult.error) {
    logServerError('assignment.create_assignment_position', lastAssignmentResult.error)
    return NextResponse.json({ error: 'Failed to create assignment' }, { status: 500 })
  }

  if (lastMaterialResult.error && !isMissingClassworkMaterialPositionError(lastMaterialResult.error)) {
    logServerError('assignment.create_material_position', lastMaterialResult.error)
    return NextResponse.json({ error: 'Failed to create assignment' }, { status: 500 })
  }

  if (lastSurveyResult.error && !isMissingSurveysTableError(lastSurveyResult.error)) {
    logServerError('assignment.create_survey_position', lastSurveyResult.error)
    return NextResponse.json({ error: 'Failed to create assignment' }, { status: 500 })
  }

  const nextPosition = Math.max(lastAssignmentPosition, lastMaterialPosition, lastSurveyPosition) + 1

  const insertBody: TableInsert<'assignments'> = {
    classroom_id,
    title: title.trim(),
    instructions_markdown: instructionFields.instructions_markdown,
    rich_instructions: instructionFields.rich_instructions,
    description: instructionFields.description,
    due_at,
    created_by: user.id,
    track_authenticity: true,
  }

  if (isMissingClassworkMaterialPositionError(lastMaterialResult.error)) {
    insertBody.position = lastAssignmentPosition + 1
  } else {
    insertBody.position = nextPosition
  }

  const { data: assignment, error } = await supabase
    .from('assignments')
    .insert(insertBody)
    .select()
    .single()

  if (error || !assignment) {
    logServerError('assignment.create', error)
    return NextResponse.json(
      { error: 'Failed to create assignment' },
      { status: 500 }
    )
  }

  const submissionRequirements = Array.isArray(submission_requirements)
    ? await replaceAssignmentSubmissionRequirements(supabase, assignment.id, submission_requirements)
    : []

  return NextResponse.json({
    assignment: {
      ...assignment,
      submission_requirements: submissionRequirements,
    },
  }, { status: 201 })
})
