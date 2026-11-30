import { NextRequest, NextResponse } from 'next/server'
import { getServiceRoleClient } from '@/lib/supabase'
import { requireRole } from '@/lib/auth'
import { assertTeacherCanMutateClassroom } from '@/lib/server/classrooms'
import { withErrorHandler } from '@/lib/api-handler'
import { logServerError } from '@/lib/server/diagnostics'
import { assertStudentsCanBeAddedToRoster, throwIfRemovedStudentRosterError } from '@/lib/server/classroom-student-removal'
import { authorizeSharedRosterMutationActor, upsertContextualRoster } from '@/lib/server/contextual-roster-mutation'
import { rosterClassParamsSchema, rosterManualBodySchema } from '@/lib/validations/roster-mutations'

export const dynamic = 'force-dynamic'
export const revalidate = 0

// Add invitations, never restore a removed membership.
export const POST = withErrorHandler('PostAddRosterStudents', async (request, context) => {
  const shared = await authorizeSharedRosterMutationActor()
  if (shared.mode === 'shared') {
    const { id } = rosterClassParamsSchema.parse(await context.params)
    const { students, errors } = rosterManualBodySchema.parse(await request.json())
    const result = await upsertContextualRoster({ actorId: shared.user.id, classroomId: id, students, mode: 'manual' })
    return NextResponse.json({ ...result, errors: errors.length > 0 ? errors : undefined })
  }
  const user = await requireRole('teacher')
  const { id: classroomId } = await context.params
  const body = await request.json()
  const { students } = body // Array of { email, firstName, lastName, studentNumber, counselorEmail }

  if (!students || !Array.isArray(students) || students.length === 0) {
    return NextResponse.json(
      { error: 'Students array is required' },
      { status: 400 }
    )
  }

  const supabase = getServiceRoleClient()

  const ownership = await assertTeacherCanMutateClassroom(user.id, classroomId)
  if (!ownership.ok) {
    return NextResponse.json(
      { error: ownership.error },
      { status: ownership.status }
    )
  }

  const errors = []
  const rosterRows = []

  for (const student of students) {
    const { email, firstName, lastName, studentNumber, counselorEmail } = student

    if (!email || !firstName || !lastName) {
      errors.push({ email, error: 'Missing required fields' })
      continue
    }

    const normalizedEmail = email.toLowerCase().trim()
    rosterRows.push({
      classroom_id: classroomId,
      email: normalizedEmail,
      first_name: firstName,
      last_name: lastName,
      student_number: studentNumber || null,
      counselor_email: counselorEmail?.toLowerCase().trim() || null,
      join_source: 'manual',
    })
  }

  if (rosterRows.length === 0) {
    return NextResponse.json(
      { error: 'No valid students to add' },
      { status: 400 }
    )
  }

  await assertStudentsCanBeAddedToRoster(classroomId, rosterRows.map((row) => row.email))
  const { data: upserted, error: upsertError } = await supabase
    .from('classroom_roster')
    .upsert(rosterRows, { onConflict: 'classroom_id,email' })
    .select('id, email')

  if (upsertError) {
    throwIfRemovedStudentRosterError(upsertError)
    logServerError('roster.manual_upsert', upsertError)
    return NextResponse.json(
      { error: 'Failed to add students' },
      { status: 500 }
    )
  }

  return NextResponse.json({
    success: true,
    upsertedCount: upserted?.length ?? 0,
    errors: errors.length > 0 ? errors : undefined,
  })
})
