import { assignmentCodes } from '@/lib/assignment-labels'
import { NextRequest, NextResponse } from 'next/server'
import { logServerError } from '@/lib/server/diagnostics'
import { getServiceRoleClient } from '@/lib/supabase'
import { calculateStudentAssignmentStatus, sanitizeDocForStudent } from '@/lib/assignments'
import { assertStudentCanAccessClassroom } from '@/lib/server/classrooms'
import { isAssignmentVisibleToStudents } from '@/lib/server/assignments'
import { withErrorHandler } from '@/lib/api-handler'
import { ApiError } from '@/lib/api-error'
import {
  assertContextualAssignmentRows,
  assertContextualStudentAssignmentDocs,
  authorizeClassroomAssignmentRequest,
} from '@/lib/server/classroom-assignment-access'
import { assignmentListMode } from '@/lib/validations/classwork-list-mode'
import { authorizeSharedAssignmentListReadActor, readContextualAssignmentList, toCalendarAssignment } from '@/lib/server/contextual-assignment-list-read'
import { contextualAssignmentListQuerySchema } from '@/lib/validations/contextual-assignment-list-read'

export const dynamic = 'force-dynamic'
export const revalidate = 0

// GET /api/student/assignments?classroom_id=xxx - List assignments for student
export const GET = withErrorHandler('GetStudentAssignments', async (request, context) => {
  const shared = await authorizeSharedAssignmentListReadActor()
  const resolveClassroomId = () => new URL(request.url).searchParams.get('classroom_id')
  // The student endpoint historically ignored summary-only parameters.
  const readMode = () => {
    const params = new URL(request.url).searchParams
    if (!params.has('calendar')) params.delete('summary')
    return assignmentListMode(params)
  }
  const readMemberList = async (actorId: string, classroomId: string | null) => {
    const input = contextualAssignmentListQuerySchema.parse({ classroomId })
    const mode = readMode()
    const result = await readContextualAssignmentList({
      supabase: getServiceRoleClient(), actorId, classroomId: input.classroomId, permission: 'member',
      ...(!mode.success ? { authorizeOnly: true } : mode.data.calendar.length ? { calendarOnly: true } : {}),
    })
    if (!mode.success) throw mode.error
    return NextResponse.json(result)
  }
  if (shared.mode === 'shared') return readMemberList(shared.user.id, resolveClassroomId())
  const assignmentAccess = await authorizeClassroomAssignmentRequest(resolveClassroomId, {
    legacyRole: 'student',
    permission: 'member',
  })
  const classroomId = resolveClassroomId()

  if (['contextual'].includes(assignmentAccess.mode)) return readMemberList(assignmentAccess.user.id, classroomId)

  if (!classroomId) {
    return NextResponse.json(
      { error: 'classroom_id is required' },
      { status: 400 }
    )
  }

  const supabase = getServiceRoleClient()

  if (assignmentAccess.mode === 'legacy') {
    const access = await assertStudentCanAccessClassroom(assignmentAccess.user.id, classroomId)
    if (!access.ok) {
      return NextResponse.json(
        { error: access.error },
        { status: access.status }
      )
    }
  }

  const mode = readMode()
  if (!mode.success) throw mode.error
  if (mode.data.calendar.length) {
    const { data, error } = await supabase.from('assignments')
      .select('id,title,due_at,is_draft,released_at')
      .eq('classroom_id', classroomId).eq('is_draft', false).order('due_at', { ascending: true })
    if (error) {
      logServerError('assignment.student_list', error)
      return NextResponse.json({ error: 'Failed to fetch assignments' }, { status: 500 })
    }
    return NextResponse.json({ assignments: (data ?? []).filter(row => isAssignmentVisibleToStudents(row)).map(toCalendarAssignment) })
  }

  const { data: assignments, error } = await supabase
    .from('assignments')
    .select('*')
    .eq('classroom_id', classroomId)
    .eq('is_draft', false)
    .order('due_at', { ascending: true })

  if (error) {
    logServerError('assignment.student_list', error)
    return NextResponse.json(
      { error: 'Failed to fetch assignments' },
      { status: 500 }
    )
  }

  if (assignmentAccess.mode === 'contextual') {
    assertContextualAssignmentRows(classroomId, assignments, { publishedOnly: true })
  }

  const assignmentIds = assignments?.map((assignment) => assignment.id) || []
  const { data: docs, error: docsError } = await supabase
    .from('assignment_docs')
    .select('*')
    .eq('student_id', assignmentAccess.user.id)
    .in('assignment_id', assignmentIds)

  if (assignmentAccess.mode === 'contextual') {
    if (docsError) throw new ApiError(503, 'Unable to verify student assignment documents')
    assertContextualStudentAssignmentDocs(assignmentAccess.user.id, assignmentIds, docs)
  }

  const docMap = new Map(docs?.map((doc) => [doc.assignment_id, doc]) || [])

  // The legacy list already contains scheduled releases but excludes drafts.
  // Keep draft ordering keys server-side, separate from the visible projection.
  const { data: drafts, error: orderError } = await supabase
    .from('assignments')
    .select('id,position,title')
    .eq('classroom_id', classroomId)
    .eq('is_draft', true)
  if (orderError || !drafts) throw new ApiError(503, 'Unable to verify assignment order')
  const codes = assignmentCodes([...(assignments ?? []), ...drafts])

  const assignmentsWithStatus = (assignments || [])
    .filter((assignment) => isAssignmentVisibleToStudents(assignment))
    .map((assignment) => {
      const doc = docMap.get(assignment.id)

      return {
        ...assignment,
        gradebook_code: codes.get(assignment.id),
        status: calculateStudentAssignmentStatus(assignment, doc),
        doc: doc ? sanitizeDocForStudent(doc) : null,
      }
    })
    .filter(Boolean)

  return NextResponse.json({ assignments: assignmentsWithStatus })
})
