import { Suspense } from 'react'
import { cookies } from 'next/headers'
import { PageState } from '@/ui'
import { isTeacherTodayEnabled, loadTeacherToday } from '@/lib/server/teacher-today'
import { teacherHomeCookieName, teacherHomeView } from '@/lib/teacher-today'
import { TeacherToday } from './TeacherToday'
import { StudentPalAmbientSurfaces } from '@/integrations/pal'
import { getPalApiUrl } from '@/lib/server/pal-config'
import { redirect } from 'next/navigation'
import { getClassroomRenderUser } from '@/lib/server/classroom-render-user'
import { getServiceRoleClient } from '@/lib/supabase'
import { getUserDisplayInfo } from '@/lib/user-profile'
import { listActiveTeacherClassrooms } from '@/lib/server/classroom-order'
import { getServerLoginRedirectPath } from '@/lib/server/auth-redirect'
import { classroomStudentRecord, hydrateClassroomRecords } from '@/lib/server/classrooms'
import { AppShell } from '@/components/AppShell'
import { ClassroomBillingNotice } from '@/components/billing/ClassroomBillingNotice'
import { TeacherClassroomsIndex } from './TeacherClassroomsIndex'
import { StudentClassroomsIndex } from './StudentClassroomsIndex'
import { isContextualClassroomHomeAdmitted, loadContextualClassroomHome } from '@/lib/server/contextual-classroom-home'
import { isClassroomExperienceRegistryConfigured, resolveClassroomExperienceAdmission } from '@/lib/server/classroom-experience-admission'
import { canRequestVerifiedClassroomAdmission, isVerifiedClassroomAutoAdmissionEnabled } from '@/lib/server/verified-classroom-auto-admission'
import { ClassroomAdmissionOffer, ClassroomAdmissionOfferUnavailable } from './ClassroomAdmissionOffer'
import { readClassroomHomeVisibility } from '@/lib/server/classroom-home-visibility'
import { loadClassroomHomeCreationAccess, loadLegacyTeacherCreationState } from '@/lib/server/classroom-home-creation'
import { getAttendanceScannerPilot } from '@/lib/server/attendance-scanner-pilot'
import type { ClassroomHomePresentation } from '@/lib/contracts/classroom-home'
import type { Classroom } from '@/types'
import { isBillingPurchaseAvailable } from '@/lib/server/billing/purchase-config'
import { isBillingLivePaymentAvailable, isBillingLiveTrialAvailable } from '@/lib/server/billing/live-target'

export const dynamic = 'force-dynamic'
export const revalidate = 0

const TODAY_HREF = '/classrooms?view=today'

async function TodayContent({ user, supabase }: { user: NonNullable<Awaited<ReturnType<typeof getClassroomRenderUser>>>; supabase: ReturnType<typeof getServiceRoleClient> }) {
  try {
    const data = await loadTeacherToday({ user, supabase, now: new Date() })
    return <TeacherToday followUpEnabled={isTeacherTodayEnabled(user) && process.env.PIKA_TEACHER_FOLLOW_UP_ENABLED === 'true'} key={`${user.id}:${data.date}`} data={data} userId={user.id} liveEnabled={process.env.PIKA_TEACHER_LIVE_PERIOD_ENABLED === 'true'} accountTimetable={process.env.PIKA_TEACHER_TODAY_ENABLED === 'true' && process.env.PIKA_TEACHER_TIMETABLE_ENABLED === 'true'} periodsEnabled={(process.env.PIKA_TEACHER_TODAY_ENABLED === 'true' && process.env.PIKA_TEACHER_TIMETABLE_ENABLED === 'true') || (process.env.NODE_ENV === 'development' && process.env.PIKA_TODAY_PERIODS_PREVIEW === 'true')} />
  } catch {
    return <PageState kind="error" title="Could not load today" description="Please try again." action={<a className="text-primary underline" href={TODAY_HREF}>Try again</a>} />
  }
}

export default async function ClassroomsIndexPage(props: { searchParams?: Promise<Record<string, string | string[] | undefined>> }) {
  const user = await getClassroomRenderUser()

  if (!user) {
    redirect(await getServerLoginRedirectPath())
  }

  const todayEnabled = isTeacherTodayEnabled(user)
  let homeView: 'today' | 'classrooms' = 'classrooms'
  if (todayEnabled) {
    const query = (await props?.searchParams) ?? {}
    const explicit = teacherHomeView(query.view)
    const hasOtherQuery = Object.keys(query).some(key => key !== 'view')
    let savedView: 'today' | 'classrooms' | null = null
    if (!hasOtherQuery && !explicit) {
      try {
        savedView = teacherHomeView((await cookies()).get(teacherHomeCookieName(user.id))?.value)
      } catch { /* Cookies are optional. */ }
    }
    homeView = hasOtherQuery ? 'classrooms' : explicit ?? savedView ?? 'classrooms'
  }
  const supabase = getServiceRoleClient()
  const attendanceScannerPilot = getAttendanceScannerPilot(user)
  const billingAvailable = user.role === 'teacher'
    && (isBillingPurchaseAvailable() || isBillingLiveTrialAvailable() || isBillingLivePaymentAvailable())

  if (todayEnabled && homeView === 'today') {
    const displayInfo = await getUserDisplayInfo(user, supabase)
    return <AppShell initialNow={Date.now()} user={{ id: user.id, email: user.email, role: user.role, ...displayInfo }} teacherHomeView="today" billingAvailable={billingAvailable}>
      <Suspense fallback={<div role="status" aria-label="Loading today" className="mx-auto max-w-3xl space-y-3 py-6"><div className="h-6 w-40 animate-pulse rounded bg-surface-2" /><div className="h-24 animate-pulse rounded-card bg-surface-2" /><div className="h-24 animate-pulse rounded-card bg-surface-2" /></div>}><TodayContent user={user} supabase={supabase} /></Suspense>
    </AppShell>
  }

  const contextualHomeAdmitted = await isContextualClassroomHomeAdmitted(user)
  if (contextualHomeAdmitted
    && (await resolveClassroomExperienceAdmission(user)).status === 'admitted') {
    const displayInfo = await getUserDisplayInfo(user, supabase)
    let initialClassrooms: Classroom[] = []
    let initialReadError = false
    let contextualHome: ClassroomHomePresentation = {
      joined: [], hidden: [], canCreate: false, canImportBlueprint: user.role === 'teacher',
    }
    try {
      const [home, visibility, creation] = await Promise.all([
        loadContextualClassroomHome(user.id, { supabase }),
        readClassroomHomeVisibility({ supabase, actorId: user.id }),
        loadClassroomHomeCreationAccess(user.id, supabase),
      ])
      const hidden = new Set(visibility.hidden_enrollment_ids)
      initialClassrooms = hydrateClassroomRecords(home.owned)
      contextualHome = {
        joined: home.joined.filter(row => !row.enrollment_id || !hidden.has(row.enrollment_id)),
        hidden: home.joined.filter(row => row.enrollment_id && hidden.has(row.enrollment_id)),
        canCreate: creation.canCreate,
        canImportBlueprint: user.role === 'teacher',
      }
    } catch {
      // Never substitute the legacy role-based view for uncertain live state.
      initialReadError = true
    }
    return (
      <AppShell initialNow={Date.now()} user={{ id: user.id, email: user.email, role: user.role, ...displayInfo }} pageTitle="Classrooms" teacherHomeView={todayEnabled ? "classrooms" : undefined} billingAvailable={billingAvailable} mainClassName="flex-1 min-h-0 w-full max-w-7xl mx-auto px-4 py-3">
        {billingAvailable ? <ClassroomBillingNotice key={user.id} /> : null}
        <TeacherClassroomsIndex teacherHomeUserId={todayEnabled ? user.id : undefined} initialClassrooms={initialClassrooms} initialReadError={initialReadError} contextualHome={contextualHome} attendanceScannerPilot={attendanceScannerPilot} />
      </AppShell>
    )
  }

  // Advisory display only; the explicit POST rechecks verified identity, exclusion
  // and both policy switches atomically. Existing contextual users never see it.
  let admissionOffer: 'eligible' | 'unavailable' | null = null
  if (isVerifiedClassroomAutoAdmissionEnabled()
    && process.env.PIKA_CLASSROOM_HOME_ACCESS_ENABLED === 'true'
    && isClassroomExperienceRegistryConfigured()) {
    try {
      if (await canRequestVerifiedClassroomAdmission(user.id)) admissionOffer = 'eligible'
    } catch {
      admissionOffer = 'unavailable'
    }
  }
  const offer = admissionOffer === 'eligible'
    ? <ClassroomAdmissionOffer density={user.role} />
    : admissionOffer === 'unavailable' ? <ClassroomAdmissionOfferUnavailable density={user.role} /> : null

  if (user.role === 'teacher') {
    const [{ data: classrooms, error }, displayInfo, legacyCreationState] = await Promise.all([
      listActiveTeacherClassrooms(supabase, user.id),
      getUserDisplayInfo(user, supabase),
      loadLegacyTeacherCreationState(user.id, supabase),
    ])

    return (
      <AppShell initialNow={Date.now()} user={{ id: user.id, email: user.email, role: user.role, ...displayInfo }} pageTitle="Classrooms" teacherHomeView={todayEnabled ? "classrooms" : undefined} billingAvailable={billingAvailable} mainClassName="flex-1 min-h-0 w-full max-w-7xl mx-auto px-4 py-3">
        {offer}
        {billingAvailable ? <ClassroomBillingNotice key={user.id} /> : null}
        <TeacherClassroomsIndex
          teacherHomeUserId={todayEnabled ? user.id : undefined}
          initialClassrooms={error ? [] : hydrateClassroomRecords((classrooms || []) as Record<string, any>[])}
          initialReadError={Boolean(error)}
          legacyCreationState={legacyCreationState}
        />
      </AppShell>
    )
  }

  const [{ data: enrollments, error: enrollmentError }, displayInfo] = await Promise.all([
    supabase
      .from('classroom_enrollments')
      // A left join distinguishes no enrollments from only archived classrooms.
      .select('student_id,classroom_id,classroom:classrooms!classroom_enrollments_classroom_id_fkey(*)')
      .eq('student_id', user.id)
      .is('classroom.archived_at', null)
      .order('classroom(updated_at)', { ascending: false, nullsFirst: false }),
    getUserDisplayInfo(user, supabase),
  ])

  const palAvailable = Boolean(getPalApiUrl())

  if (enrollmentError) {
    return (
      <AppShell initialNow={Date.now()} user={{ id: user.id, email: user.email, role: user.role, ...displayInfo }} pageTitle="Classrooms" mainClassName="flex-1 min-h-0 w-full max-w-7xl mx-auto px-4 py-3">
        {offer}
        <StudentClassroomsIndex initialClassrooms={[]} initialReadError studentId={user.id} />
      </AppShell>
    )
  }

  if (!enrollments?.length) {
    return (
      <AppShell initialNow={Date.now()} user={{ id: user.id, email: user.email, role: user.role, ...displayInfo }} pageTitle="Classrooms" mainClassName="flex-1 min-h-0 w-full max-w-7xl mx-auto px-4 py-3">
        {offer}
        <StudentClassroomsIndex initialClassrooms={[]} studentId={user.id} />
        {palAvailable ? <StudentPalAmbientSurfaces scopeKey="classrooms-index" /> : null}
      </AppShell>
    )
  }

  const classrooms = enrollments.flatMap(({ student_id, classroom_id, classroom }) =>
    student_id === user.id && classroom?.archived_at === null && classroom.id === classroom_id
      ? [classroomStudentRecord(classroom)]
      : [],
  )

  return (
    <AppShell initialNow={Date.now()} user={{ id: user.id, email: user.email, role: user.role, ...displayInfo }}>
      {offer}
      <StudentClassroomsIndex
        initialClassrooms={hydrateClassroomRecords(classrooms)}
        initialReadError={false}
        studentId={user.id}
        attendanceScannerPilot={attendanceScannerPilot}
      />
      {palAvailable ? <StudentPalAmbientSurfaces scopeKey="classrooms-index" /> : null}
    </AppShell>
  )
}
