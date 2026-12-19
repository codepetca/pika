import { GET as getDays } from '@/app/api/classrooms/[classroomId]/class-days/route'
import { GET as getLessons } from '@/app/api/student/classrooms/[id]/lesson-plans/route'
import { GET as getCounts } from '@/app/api/student/notifications/route'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { NextRequest } from 'next/server'
import { GET } from '@/app/api/student/classrooms/[id]/dashboard/route'
import { requireAuth } from '@/lib/auth'
import { ApiError } from '@/lib/api-error'
import { getServiceRoleClient } from '@/lib/supabase'
import { readContextualStudentNotifications } from '@/lib/server/student-notification-counts'
import type { AuthenticatedUser } from '@/types'

vi.mock('@/lib/auth', async original => ({ ...await original<typeof import('@/lib/auth')>(), requireAuth: vi.fn() }))
vi.mock('@/lib/supabase', () => ({ getServiceRoleClient: vi.fn() }))
vi.mock('@/lib/server/student-notification-counts', async original => ({
  ...await original<typeof import('@/lib/server/student-notification-counts')>(),
  readContextualStudentNotifications: vi.fn(),
}))

const actorId = '11111111-1111-4111-8111-111111111111'
const classroomId = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'
const other = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb'
const member = { id: classroomId, teacher_id: other, archived_at: null,
  membership: [{ student_id: actorId, classroom_id: classroomId }] }
const counts = { hasTodayEntry: false, activeTestsCount: 1, unviewedAssignmentsCount: 0, unreadAnnouncementsCount: 2 }

async function call(id = classroomId, expected = actorId, query = '') {
  const request = new NextRequest('http://localhost/api/student/classrooms/' + id + '/dashboard' + query, {
    headers: { 'x-pika-expected-user': expected },
  })
  const response = await GET(request, { params: Promise.resolve({ id }) })
  expect(response.headers.get('cache-control')).toBe('private, no-store')
  return response
}

describe('shared student dashboard', () => {
  const maybeSingle = vi.fn()
  beforeEach(() => {
    vi.resetAllMocks()
    vi.stubEnv('PIKA_CLASSROOM_EXPERIENCE_ADMISSION', JSON.stringify({ version: 1, admittedUserIds: [actorId] }))
    vi.mocked(requireAuth).mockResolvedValue({ id: actorId, role: 'teacher' } as AuthenticatedUser)
    vi.mocked(readContextualStudentNotifications).mockResolvedValue(counts)
    const chain = vi.fn().mockReturnThis()
    vi.mocked(getServiceRoleClient).mockReturnValue({
      from: chain, select: chain, eq: chain, neq: chain, is: chain, order: chain, limit: chain, maybeSingle,
    } as unknown as ReturnType<typeof getServiceRoleClient>)
    maybeSingle.mockResolvedValue({ data: { ...member, class_days: [] }, error: null })
  })
  afterEach(() => vi.unstubAllEnvs())

  it('uses one admitted identity and checks membership independently of global role', async () => {
    maybeSingle.mockResolvedValueOnce({ data: member, error: null })
    const response = await call()
    expect(await response.json()).toEqual({ schedule: { class_days: [] }, notifications: counts })
    expect(requireAuth).toHaveBeenCalledTimes(1)
    expect(readContextualStudentNotifications).toHaveBeenCalledWith({ actorId, classroomId, supabase: expect.anything() }, expect.any(AbortController))
  })

  it('rejects stale identity, invalid input and unadmitted accounts before data access', async () => {
    expect((await call(classroomId, other)).status).toBe(403)
    expect((await call('bad')).status).toBe(400)
    expect((await call(classroomId, actorId, '?extra=1')).status).toBe(400)
    vi.stubEnv('PIKA_CLASSROOM_EXPERIENCE_ADMISSION', JSON.stringify({ version: 1, admittedUserIds: [] }))
    expect((await call()).status).toBe(403)
    expect(getServiceRoleClient).not.toHaveBeenCalled()
  })

  it.each([{ teacher_id: actorId }, { membership: [] }, { archived_at: '2026-12-19T00:00:00Z' }])(
    'withholds both resources for owner, outsider or archived class %o', patch => {
      maybeSingle.mockResolvedValueOnce({ data: { ...member, ...patch }, error: null })
      return expect(call()).resolves.toHaveProperty('status', 403)
    },
  )

  it('fails closed on notification denial but isolates a service outage', async () => {
    maybeSingle.mockResolvedValueOnce({ data: member, error: null })
    vi.mocked(readContextualStudentNotifications).mockRejectedValueOnce(new ApiError(403, 'Forbidden'))
    expect((await call()).status).toBe(403)
    maybeSingle.mockResolvedValueOnce({ data: member, error: null })
    vi.mocked(readContextualStudentNotifications).mockRejectedValueOnce(new ApiError(503, 'Unavailable'))
    expect(await (await call()).json()).toEqual({ schedule: { class_days: [] }, notifications: null })
  })

  it('rejects another signed-in member on each standalone read before touching data', async () => {
    const request = new NextRequest('http://localhost/api/?classroom_id=' + classroomId, {
      headers: { 'x-pika-expected-user': other },
    })
    const context = { params: Promise.resolve({ id: classroomId, classroomId }) }
    for (const handler of [getDays, getLessons, getCounts]) {
      const response = await handler(request, context)
      expect(response.status).toBe(403)
      expect(response.headers.get('cache-control')).toBe('private, no-store')
    }
    expect(getServiceRoleClient).not.toHaveBeenCalled()
  })

  it.each([true, false])('allows counts retry when stalled with schedule available=%s', async available => {
    vi.useFakeTimers()
    try {
      maybeSingle.mockResolvedValueOnce(available ? { data: member, error: null } : { data: null, error: {} })
      vi.mocked(readContextualStudentNotifications).mockImplementationOnce((_, controller) =>
        new Promise((_, reject) => controller!.signal.addEventListener('abort', () => reject(new ApiError(503, 'Timeout')))))
      const pending = call()
      await vi.advanceTimersByTimeAsync(750)
      const response = await pending
      expect(response.status).toBe(200)
      expect(await response.json()).toEqual({ schedule: available ? { class_days: [] } : null, notifications: null })
    } finally {
      vi.useRealTimers()
    }
  })
})
