import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import ClassroomsIndexPage from '@/app/classrooms/page'
import { TeacherClassroomsIndex } from '@/app/classrooms/TeacherClassroomsIndex'
import { StudentClassroomsIndex } from '@/app/classrooms/StudentClassroomsIndex'
import { ClassroomAdmissionOffer, ClassroomAdmissionOfferUnavailable } from '@/app/classrooms/ClassroomAdmissionOffer'
import { ClassroomBillingNotice } from '@/components/billing/ClassroomBillingNotice'
import type { ReactElement } from 'react'

const mocks = vi.hoisted(() => ({
  user: vi.fn(), teacher: vi.fn(), from: vi.fn(), redirect: vi.fn(), display: vi.fn(),
  homeAdmission: vi.fn(), experienceAdmission: vi.fn(), home: vi.fn(), visibility: vi.fn(), creation: vi.fn(), legacyCreation: vi.fn(),
  autoEnabled: vi.fn(), registryConfigured: vi.fn(), eligibility: vi.fn(), billingAvailable: vi.fn(),
  cookies: vi.fn(), cookieGet: vi.fn(),
}))
vi.mock('@/lib/auth', () => ({ getCurrentUser: mocks.user }))
vi.mock('@/lib/supabase', () => ({ getServiceRoleClient: () => ({ from: mocks.from }) }))
vi.mock('@/lib/server/classroom-order', () => ({ listActiveTeacherClassrooms: mocks.teacher }))
vi.mock('@/lib/user-profile', () => ({ getUserDisplayInfo: mocks.display }))
vi.mock('@/lib/server/auth-redirect', () => ({ getServerLoginRedirectPath: async () => '/login' }))
vi.mock('next/headers', () => ({ cookies: mocks.cookies }))
vi.mock('next/navigation', () => ({ redirect: mocks.redirect }))
vi.mock('@/integrations/pal', () => ({ StudentPalAmbientSurfaces: () => null }))
vi.mock('@/lib/server/pal-config', () => ({ getPalApiUrl: () => undefined }))
vi.mock('@/lib/server/billing/purchase-config', () => ({ isBillingPurchaseAvailable: mocks.billingAvailable }))
vi.mock('@/components/billing/ClassroomBillingNotice', () => ({ ClassroomBillingNotice: () => null }))
vi.mock('@/components/AppShell', () => ({ AppShell: () => null }))
vi.mock('@/app/classrooms/TeacherClassroomsIndex', () => ({ TeacherClassroomsIndex: () => null }))
vi.mock('@/app/classrooms/StudentClassroomsIndex', () => ({ StudentClassroomsIndex: () => null }))
vi.mock('@/lib/server/classrooms', async importOriginal => ({
  ...await importOriginal<typeof import('@/lib/server/classrooms')>(),
  hydrateClassroomRecords: (data: unknown) => data,
}))
vi.mock('@/lib/server/contextual-classroom-home', () => ({ isContextualClassroomHomeAdmitted: mocks.homeAdmission, loadContextualClassroomHome: mocks.home }))
vi.mock('@/lib/server/classroom-experience-admission', () => ({ resolveClassroomExperienceAdmission: mocks.experienceAdmission, isClassroomExperienceRegistryConfigured: mocks.registryConfigured }))
vi.mock('@/lib/server/verified-classroom-auto-admission', () => ({ isVerifiedClassroomAutoAdmissionEnabled: mocks.autoEnabled, canRequestVerifiedClassroomAdmission: mocks.eligibility }))
vi.mock('@/lib/server/classroom-home-visibility', () => ({ readClassroomHomeVisibility: mocks.visibility }))
vi.mock('@/lib/server/classroom-home-creation', () => ({ loadClassroomHomeCreationAccess: mocks.creation, loadLegacyTeacherCreationState: mocks.legacyCreation }))

const failure = { data: null, error: { message: 'PRIVATE DATABASE DETAIL' } }
const success = (data: unknown[]) => ({ data, error: null })
function query(result: unknown) {
  const chain: Record<string, unknown> = {}
  for (const method of ['select', 'eq', 'in', 'is', 'order']) chain[method] = vi.fn(() => chain)
  chain.then = (resolve: (value: unknown) => unknown) => Promise.resolve(result).then(resolve)
  return chain
}
async function indexProps() {
  const shell = await ClassroomsIndexPage({}) as ReactElement<{ children: ReactElement | ReactElement[] }>
  const children = Array.isArray(shell.props.children) ? shell.props.children : [shell.props.children]
  return children.find(child => child?.type === TeacherClassroomsIndex || child?.type === StudentClassroomsIndex)!.props as { initialReadError?: boolean; initialClassrooms: unknown[]; studentId?: string }
}

describe('classroom index required server reads', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mocks.user.mockResolvedValue({ id: 'owner-id', role: 'student', email: 'owner@example.test' })
    mocks.display.mockResolvedValue({})
    mocks.redirect.mockImplementation(() => { throw new Error('REDIRECT') })
    mocks.homeAdmission.mockReturnValue(false)
    mocks.experienceAdmission.mockReturnValue({ status: 'not-admitted' })
    mocks.legacyCreation.mockResolvedValue('allowed')
    mocks.autoEnabled.mockReturnValue(false)
    mocks.billingAvailable.mockReturnValue(false)
    mocks.registryConfigured.mockReturnValue(true)
    mocks.eligibility.mockResolvedValue(false)
  })

  describe('teacher home selection', () => {
    const teacherId = '123e4567-e89b-42d3-a456-426614174000'

    beforeEach(() => {
      vi.stubEnv('PIKA_TEACHER_TODAY_ENABLED', 'true')
      mocks.user.mockResolvedValue({ id: teacherId, role: 'teacher', email: 'teacher@example.test' })
      mocks.teacher.mockResolvedValue(success([]))
      mocks.cookies.mockResolvedValue({ get: mocks.cookieGet })
      mocks.cookieGet.mockReturnValue(undefined)
    })

    afterEach(() => vi.unstubAllEnvs())

    it('loads creation evidence for the signed-in legacy teacher without losing their list', async () => {
      const rooms = [{ id: 'kept' }]
      mocks.teacher.mockResolvedValue(success(rooms))
      mocks.legacyCreation.mockResolvedValue('unavailable')
      expect(await indexProps()).toMatchObject({ initialClassrooms: rooms, legacyCreationState: 'unavailable', initialReadError: false })
      expect(mocks.legacyCreation).toHaveBeenCalledExactlyOnceWith(teacherId, expect.anything())
      expect(mocks.creation).not.toHaveBeenCalled()
    })

    it('defaults an enabled teacher to Classrooms', async () => {
      const shell = await ClassroomsIndexPage({}) as ReactElement<{ teacherHomeView?: string }>
      expect(shell.props.teacherHomeView).toBe('classrooms')
      expect(mocks.cookieGet).toHaveBeenCalledWith(`pika-teacher-home-${teacherId}`)
    })

    it.each([
      ['today', 'classrooms'],
      ['classrooms', 'today'],
    ])('uses explicit %s over the saved %s view', async (view, saved) => {
      mocks.cookieGet.mockReturnValue({ value: saved })
      const shell = await ClassroomsIndexPage({ searchParams: Promise.resolve({ view }) }) as ReactElement<{ teacherHomeView?: string }>
      expect(shell.props.teacherHomeView).toBe(view)
      expect(mocks.cookies).not.toHaveBeenCalled()
    })

    it('uses the saved preference on a bare request', async () => {
      mocks.cookieGet.mockReturnValue({ value: 'today' })
      const shell = await ClassroomsIndexPage({}) as ReactElement<{ teacherHomeView?: string }>
      expect(shell.props.teacherHomeView).toBe('today')
    })

    it('ignores the saved preference for a billing query', async () => {
      mocks.cookieGet.mockReturnValue({ value: 'today' })
      const shell = await ClassroomsIndexPage({ searchParams: Promise.resolve({ billing: 'success' }) }) as ReactElement<{ teacherHomeView?: string }>
      expect(shell.props.teacherHomeView).toBe('classrooms')
      expect(mocks.cookies).not.toHaveBeenCalled()
    })

    it('does not select Today when the flag is disabled', async () => {
      vi.stubEnv('PIKA_TEACHER_TODAY_ENABLED', 'false')
      const shell = await ClassroomsIndexPage({ searchParams: Promise.resolve({ view: 'today' }) }) as ReactElement<{ teacherHomeView?: string }>
      expect(shell.props.teacherHomeView).toBeUndefined()
      expect(mocks.cookies).not.toHaveBeenCalled()
      expect(mocks.teacher).toHaveBeenCalledOnce()
    })

    it('does not let a student select Today', async () => {
      mocks.user.mockResolvedValue({ id: teacherId, role: 'student' })
      mocks.from.mockReturnValue(query(success([])))
      const shell = await ClassroomsIndexPage({ searchParams: Promise.resolve({ view: 'today' }) }) as ReactElement<{ teacherHomeView?: string; children: ReactElement[] }>
      expect(shell.props.teacherHomeView).toBeUndefined()
      expect(shell.props.children.some(child => child?.type === StudentClassroomsIndex)).toBe(true)
      expect(mocks.cookies).not.toHaveBeenCalled()
    })
  })

  it('passes a generic failure status for a failed teacher list', async () => {
    mocks.user.mockResolvedValue({ id: 'owner-id', role: 'teacher' })
    mocks.teacher.mockResolvedValue(failure)
    expect(await indexProps()).toEqual({ initialClassrooms: [], initialReadError: true, legacyCreationState: 'allowed' })
    expect(mocks.teacher).toHaveBeenCalledWith(expect.anything(), 'owner-id')
  })

  it('seeds the required shell clock when the student enrollment read fails', async () => {
    const serverNow = Date.parse('2026-10-06T03:59:59.000Z')
    const now = vi.spyOn(Date, 'now').mockReturnValue(serverNow)
    try {
      mocks.from.mockReturnValue(query(failure))
      const shell = await ClassroomsIndexPage({}) as ReactElement<{ initialNow: number }>
      expect(shell.props.initialNow).toBe(serverNow)
    } finally {
      now.mockRestore()
    }
  })

  it('does not mistake failed enrollment for a successful empty list or query classrooms', async () => {
    const enrollment = query(failure)
    mocks.from.mockReturnValue(enrollment)
    expect(await indexProps()).toEqual({ initialClassrooms: [], initialReadError: true, studentId: 'owner-id' })
    expect(mocks.from).toHaveBeenCalledExactlyOnceWith('classroom_enrollments')
    expect(enrollment.eq).toHaveBeenCalledWith('student_id', 'owner-id')
  })

  it('recovers in one ordered enrollment read and only returns active student records', async () => {
    const classroom = { id: 'classroom-id', title: 'Recovered', archived_at: null }
    const row = { student_id: 'owner-id', classroom_id: classroom.id, classroom }
    const joined = query(success([
      { ...row, classroom: null },
      { ...row, student_id: 'someone-else' },
      { ...row, classroom_id: 'different' },
      { ...row, classroom: { ...classroom, archived_at: '2026-01-01' } },
      { ...row, classroom: { ...classroom, authoring_guidance_version_id: 'private' } },
    ]))
    mocks.from.mockReturnValueOnce(query(failure)).mockReturnValueOnce(joined)
    expect((await indexProps()).initialReadError).toBe(true)
    expect(await indexProps()).toEqual({ initialClassrooms: [classroom], initialReadError: false, studentId: 'owner-id' })
    expect(mocks.from).toHaveBeenCalledTimes(2)
    expect(joined.eq).toHaveBeenCalledWith('student_id', 'owner-id')
    expect(joined.is).toHaveBeenCalledWith('classroom.archived_at', null)
    expect(joined.order).toHaveBeenCalledWith('classroom(updated_at)', { ascending: false, nullsFirst: false })
  })

  it('preserves successful student zero enrollments as empty', async () => {
    mocks.from.mockReturnValue(query(success([])))
    expect(await indexProps()).toEqual({ initialClassrooms: [], studentId: 'owner-id' })
    expect(mocks.from).toHaveBeenCalledOnce()
  })

  it('preserves successful teacher lists and successful zero results', async () => {
    mocks.user.mockResolvedValue({ id: 'owner-id', role: 'teacher' })
    mocks.teacher.mockResolvedValueOnce(success([{ id: 'classroom-id' }])).mockResolvedValueOnce(success([]))
    expect((await indexProps()).initialClassrooms).toEqual([{ id: 'classroom-id' }])
    expect(await indexProps()).toEqual({ initialClassrooms: [], initialReadError: false, legacyCreationState: 'allowed' })
  })

  it('offers explicit admission only for a server-eligible actor and retains the existing Home', async () => {
    vi.stubEnv('PIKA_CLASSROOM_HOME_ACCESS_ENABLED', 'true')
    try {
      mocks.autoEnabled.mockReturnValue(true)
      mocks.eligibility.mockResolvedValue(true)
      mocks.from.mockReturnValue(query(success([])))
      const shell = await ClassroomsIndexPage({}) as ReactElement<{ children: ReactElement[] }>
      expect(shell.props.children.some(child => child?.type === ClassroomAdmissionOffer)).toBe(true)
      expect(shell.props.children.some(child => child?.type === StudentClassroomsIndex)).toBe(true)
      expect(mocks.eligibility).toHaveBeenCalledExactlyOnceWith('owner-id')
    } finally { vi.unstubAllEnvs() }
  })

  it('hides the offer when the server eligibility decision is false, including exclusion or prior grant', async () => {
    vi.stubEnv('PIKA_CLASSROOM_HOME_ACCESS_ENABLED', 'true')
    try {
      mocks.autoEnabled.mockReturnValue(true)
      mocks.eligibility.mockResolvedValue(false)
      mocks.from.mockReturnValue(query(success([])))
      const shell = await ClassroomsIndexPage({}) as ReactElement<{ children: ReactElement[] }>
      expect(shell.props.children.some(child => child?.type === ClassroomAdmissionOffer)).toBe(false)
      expect(shell.props.children.some(child => child?.type === ClassroomAdmissionOfferUnavailable)).toBe(false)
    } finally { vi.unstubAllEnvs() }
  })

  it('shows only a generic no-action status when eligibility is unavailable', async () => {
    vi.stubEnv('PIKA_CLASSROOM_HOME_ACCESS_ENABLED', 'true')
    try {
      mocks.autoEnabled.mockReturnValue(true)
      mocks.eligibility.mockRejectedValue(new Error('private detail'))
      mocks.from.mockReturnValue(query(success([])))
      const shell = await ClassroomsIndexPage({}) as ReactElement<{ children: ReactElement[] }>
      expect(shell.props.children.some(child => child?.type === ClassroomAdmissionOffer)).toBe(false)
      expect(shell.props.children.some(child => child?.type === ClassroomAdmissionOfferUnavailable)).toBe(true)
    } finally { vi.unstubAllEnvs() }
  })

  it('keeps the unauthenticated redirect ahead of classroom reads', async () => {
    mocks.user.mockResolvedValue(null)
    await expect(ClassroomsIndexPage({})).rejects.toThrow('REDIRECT')
    expect(mocks.redirect).toHaveBeenCalledWith('/login')
    expect(mocks.from).not.toHaveBeenCalled()
    expect(mocks.teacher).not.toHaveBeenCalled()
  })

  it.each(['teacher', 'student'])('renders the same live home for admitted %s accounts without changing session identity', async (role) => {
    mocks.user.mockResolvedValue({ id: 'actor', role })
    mocks.homeAdmission.mockReturnValue(true)
    mocks.experienceAdmission.mockReturnValue({ status: 'admitted' })
    mocks.teacher.mockResolvedValue(success([{ id: 'owned' }]))
    mocks.home.mockResolvedValue({ owned: [{ id: 'owned' }], joined: [
      { id: 'visible', enrollment_id: 'membership-a' }, { id: 'hidden', enrollment_id: 'membership-b' },
    ] })
    mocks.visibility.mockResolvedValue({ actor_id: 'actor', hidden_enrollment_ids: ['membership-b'] })
    mocks.creation.mockResolvedValue({ canCreate: true })
    mocks.billingAvailable.mockReturnValue(true)
    const shell = await ClassroomsIndexPage({}) as ReactElement<{ user: { id: string; role: string }; children: (ReactElement | null)[] }>
    expect(shell.props.user).toMatchObject({ id: 'actor', role })
    expect(shell.props.children.some(child => child?.type === ClassroomBillingNotice)).toBe(role === 'teacher')
    const home = shell.props.children.find(child => child?.type === TeacherClassroomsIndex)
    expect(home?.props).toMatchObject({
      initialClassrooms: [{ id: 'owned' }],
      contextualHome: { joined: [{ id: 'visible', enrollment_id: 'membership-a' }], hidden: [{ id: 'hidden', enrollment_id: 'membership-b' }], canCreate: true, canImportBlueprint: role === 'teacher' },
    })
    expect(mocks.teacher).not.toHaveBeenCalled()
    expect(mocks.eligibility).not.toHaveBeenCalled()
  })

  it('does not fall back to a role-based list when live persistence is unavailable', async () => {
    mocks.homeAdmission.mockReturnValue(true)
    mocks.experienceAdmission.mockReturnValue({ status: 'admitted' })
    mocks.teacher.mockResolvedValue(success([]))
    mocks.home.mockResolvedValue({ owned: [], joined: [] })
    mocks.creation.mockResolvedValue({ canCreate: false })
    mocks.visibility.mockRejectedValue(new Error('PRIVATE DETAIL'))
    expect(await indexProps()).toMatchObject({ initialClassrooms: [], initialReadError: true, contextualHome: { joined: [], hidden: [], canCreate: false } })
    expect(mocks.from).not.toHaveBeenCalled()
  })

  it.each(['teacher', 'student'])('fails closed then recovers %s Home without replacing retained admission', async role => {
    mocks.user.mockResolvedValue({ id: 'actor', role })
    mocks.homeAdmission.mockReturnValue(true)
    mocks.experienceAdmission.mockReturnValue({ status: 'admitted' })
    mocks.home.mockResolvedValue({ owned: [{ id: 'owned' }], joined: [
      { id: 'joined', enrollment_id: 'membership-a' },
      { id: 'hidden', enrollment_id: 'membership-b' },
    ] })
    mocks.visibility.mockResolvedValue({ actor_id: 'actor', hidden_enrollment_ids: ['membership-b'] })
    mocks.creation.mockResolvedValue({ canCreate: false })
    const disabled = await indexProps()
    expect(disabled).toMatchObject({ initialClassrooms: [{ id: 'owned' }], initialReadError: false,
      contextualHome: { joined: [{ id: 'joined', enrollment_id: 'membership-a' }],
        hidden: [{ id: 'hidden', enrollment_id: 'membership-b' }], canCreate: false } })
    mocks.creation.mockRejectedValueOnce(new Error('PRIVATE capability source failure'))
    const unavailable = await indexProps()
    expect(unavailable).toMatchObject({ initialClassrooms: [], initialReadError: true,
      contextualHome: { joined: [], hidden: [], canCreate: false } })
    expect(JSON.stringify(unavailable)).not.toContain('PRIVATE')
    expect(await indexProps()).toEqual(disabled)
    expect(mocks.homeAdmission).toHaveBeenCalledTimes(3)
    expect(mocks.experienceAdmission).toHaveBeenCalledTimes(3)
    expect(mocks.teacher).not.toHaveBeenCalled()
    expect(mocks.from).not.toHaveBeenCalled()
  })
})
