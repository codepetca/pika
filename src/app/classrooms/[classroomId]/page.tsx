import { isTeacherTodayEnabled } from '@/lib/server/teacher-today'
import { isBaraRoomAttendanceConfigured } from '@/lib/server/bara-attendance-client'
import { redirect, notFound } from 'next/navigation'
import { getClassroomRenderUser } from '@/lib/server/classroom-render-user'
import { getServiceRoleClient } from '@/lib/supabase'
import { getUserDisplayInfo } from '@/lib/user-profile'
import { listActiveTeacherClassrooms } from '@/lib/server/classroom-order'
import { classroomStudentRecord, hydrateClassroomRecord, hydrateClassroomRecords } from '@/lib/server/classrooms'
import { ClassroomPageClient } from './ClassroomPageClient'
import type { Classroom } from '@/types'
import { getPalApiUrl, isClassroomPalRequested } from '@/lib/server/pal-config'
import { resolvePalClassroomContext } from '@/lib/server/pal-classroom'
import { resolveContextualPalClassroomContext } from '@/lib/server/contextual-pal-classroom'
import { StudentPalExperience } from '@/integrations/pal'
import { getServerLoginRedirectPath } from '@/lib/server/auth-redirect'
import {
  isClassroomTabAvailable,
  normalizeClassroomFeatureVisibility,
} from '@/lib/classroom-feature-visibility'
import { getBaraAttendanceClassroomAccess } from '@/lib/server/bara-attendance-scope'
import { getAttendanceScannerPilot } from '@/lib/server/attendance-scanner-pilot'
import { ApiError } from '@/lib/api-error'
import { resolveClassroomExperienceAdmission } from '@/lib/server/classroom-experience-admission'
import {
  resolveClassroomPagePilotAccess,
  type ClassroomPagePilotAccess,
} from '@/lib/server/classroom-page-access'

// Force dynamic rendering (no caching) since data is user-specific
export const dynamic = 'force-dynamic'
export const revalidate = 0

interface PageProps {
  params: Promise<{ classroomId: string }>
  searchParams: Promise<Record<string, string | string[] | undefined>>
}

export default async function ClassroomPage({ params, searchParams }: PageProps) {
  const { classroomId } = await params
  const rawSearchParams = await searchParams
  const initialSearchParams = Object.fromEntries(
    Object.entries(rawSearchParams).map(([key, value]) => [
      key,
      Array.isArray(value) ? value[0] : value,
    ])
  ) as Record<string, string | undefined>
  const tab = initialSearchParams.tab

  // 1. Auth check - runs on server
  const user = await getClassroomRenderUser()
  if (!user) {
    redirect(await getServerLoginRedirectPath())
  }

  const testExperienceMode = (await resolveClassroomExperienceAdmission(user)).status === 'admitted' ? 'shared' : 'existing'
  const supabase = getServiceRoleClient()

  let pageAccess: ClassroomPagePilotAccess
  try {
    pageAccess = await resolveClassroomPagePilotAccess(user, classroomId, { supabase })
  } catch (error) {
    if (
      error instanceof ApiError
      && (error.statusCode === 400 || error.statusCode === 403 || error.statusCode === 404)
    ) {
      notFound()
    }
    throw error
  }

  const classroomRole = pageAccess.mode === 'contextual'
    ? pageAccess.context.relationship === 'owner' ? 'teacher' : 'student'
    : user.role

  // 2. Fetch data based on the admitted classroom relationship. The actual session
  // role remains unchanged and is still passed to AppShell/AuthSessionWatcher.
  if (classroomRole === 'teacher') {
    // Parallel fetch: current classroom + all teacher's classrooms + display info
    const [classroomResult, classroomsResult, displayInfo] = await Promise.all([
      supabase
        .from('classrooms')
        .select('*')
        .eq('id', classroomId)
        .eq('teacher_id', user.id)
        .single(),
      pageAccess.mode === 'contextual'
        ? Promise.resolve({ data: [], error: null })
        : listActiveTeacherClassrooms(supabase, user.id),
      getUserDisplayInfo(user, supabase),
    ])

    if (classroomResult.error || !classroomResult.data) {
      notFound()
    }

    const classroom = hydrateClassroomRecord(classroomResult.data as Record<string, any>)
    const palEnabled = getPalApiUrl() !== null
    const attendanceAvailable = !classroom.archived_at
      && (await getBaraAttendanceClassroomAccess({
        supabase,
        teacherId: user.id,
        classroomId,
      })).state === 'ready'
    const effectiveFeatureVisibility = {
      ...normalizeClassroomFeatureVisibility(classroom.feature_visibility),
      attendance: attendanceAvailable
        && normalizeClassroomFeatureVisibility(classroom.feature_visibility).attendance,
    }
    if (
      tab &&
      !isClassroomTabAvailable(
        'teacher',
        tab,
        effectiveFeatureVisibility,
        palEnabled,
      )
    ) {
      redirect(`/classrooms/${classroomId}?tab=daily`)
    }
    const allClassrooms = hydrateClassroomRecords((classroomsResult.data || []) as Record<string, any>[]) as Classroom[]

    // If viewing archived classroom, only show that one in sidebar
    const teacherClassrooms = classroom.archived_at
      ? [classroom]
      : pageAccess.mode === 'contextual' ? [classroom] : allClassrooms

    // 3. Render with data already loaded - no spinner needed!
    return (
      <ClassroomPageClient initialNow={Date.now()}
        classroom={classroom}
        user={{
          id: user.id,
          email: user.email,
          role: user.role,
          ...displayInfo,
        }}
        followUpEnabled={isTeacherTodayEnabled(user) && user.role === 'teacher' && !classroom.archived_at && process.env.PIKA_TEACHER_FOLLOW_UP_ENABLED === 'true'}
        teacherTodayEnabled={isTeacherTodayEnabled(user)}
        classroomRole={classroomRole}
        testExperienceMode={testExperienceMode}
        teacherClassrooms={teacherClassrooms}
        initialTab={tab}
        initialSearchParams={initialSearchParams}
        palEnabled={palEnabled}
        attendanceAvailable={attendanceAvailable}
        classroomQrAvailable={attendanceAvailable}
        roomAttendanceAvailable={user.role === 'teacher' && attendanceAvailable && isBaraRoomAttendanceConfigured()}
      />
    )
  }

  // Student flow
  // Parallel fetch: enrollment check + display info
  const [enrollmentResult, displayInfo] = await Promise.all([
    supabase
      .from('classroom_enrollments')
      .select('student_id,classroom_id,classroom:classrooms!classroom_enrollments_classroom_id_fkey!inner(*)')
      .eq('student_id', user.id)
      .eq('classroom_id', classroomId)
      .is('classroom.archived_at', null)
      .single(),
    getUserDisplayInfo(user, supabase),
  ])

  const enrollment = enrollmentResult.data
  const classroom = enrollment?.classroom
  if (
    enrollmentResult.error || !enrollment || !classroom ||
    enrollment.student_id !== user.id ||
    enrollment.classroom_id !== classroomId.toLowerCase() ||
    classroom.id !== enrollment.classroom_id ||
    classroom.archived_at !== null
  ) {
    notFound()
  }

  const palApiUrl = getPalApiUrl()
  const sharedMemberPal = testExperienceMode === 'shared' && pageAccess.mode === 'contextual'
  const resolveMembershipPal = sharedMemberPal ? resolveContextualPalClassroomContext : resolvePalClassroomContext
  const membershipContext = palApiUrl && isClassroomPalRequested()
    ? await resolveMembershipPal({ studentId: user.id, classroomId }).catch(() => null)
    : null
  // The legacy account provider is mounted only by the student-valued layout.
  // Admission never provisions an account-level provider for a mixed-role member.
  const legacyAccountPalAvailable = !sharedMemberPal || user.role === 'student'
  const palEnabled = palApiUrl !== null && (isClassroomPalRequested()
    ? membershipContext !== null : legacyAccountPalAvailable)
  const hydratedClassroom = hydrateClassroomRecord(classroomStudentRecord(classroom))
  if (
    tab &&
    !isClassroomTabAvailable(
      'student',
      tab,
      normalizeClassroomFeatureVisibility(hydratedClassroom.feature_visibility),
      palEnabled,
    )
  ) {
    redirect(`/classrooms/${classroomId}?tab=today`)
  }

  const studentPage = (
    <ClassroomPageClient initialNow={Date.now()}
      teacherTodayEnabled={isTeacherTodayEnabled(user)}
      classroom={hydratedClassroom}
      user={{
        id: user.id,
        email: user.email,
        role: user.role,
        ...displayInfo,
      }}
      classroomRole={classroomRole}
      testExperienceMode={testExperienceMode}
      teacherClassrooms={[]} // Students don't need this
      initialTab={tab}
      initialSearchParams={initialSearchParams}
      palEnabled={palEnabled}
      attendanceScannerPilot={getAttendanceScannerPilot(user)}
    />
  )
  if (palApiUrl && membershipContext) {
    return (
      <StudentPalExperience key={membershipContext.scope_key} apiBaseUrl={palApiUrl}
        scopeKey={membershipContext.scope_key} showAmbientSurfaces={false}
        membership={{ classroomId, scopeKey: membershipContext.scope_key }}>
        {studentPage}
      </StudentPalExperience>
    )
  }
  return studentPage
}
