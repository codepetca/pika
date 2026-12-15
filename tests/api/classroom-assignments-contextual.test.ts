import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { NextRequest } from 'next/server'
import { ApiError } from '@/lib/api-error'
import { AuthenticationError, requireAuth } from '@/lib/auth'
import { getServiceRoleClient } from '@/lib/supabase'
import { authorizeClassroomAssignmentRequest } from '@/lib/server/classroom-assignment-access'
import { readContextualAssignmentList } from '@/lib/server/contextual-assignment-list-read'
import { GET as teacherGet } from '@/app/api/teacher/assignments/route'
import { GET as studentGet } from '@/app/api/student/assignments/route'
import type { AuthenticatedUser } from '@/types'

vi.mock('@/lib/auth', () => ({ requireAuth: vi.fn(), requireRole: vi.fn(), AuthenticationError: class AuthenticationError extends Error { name = 'AuthenticationError' } }))
vi.mock('@/lib/supabase', () => ({ getServiceRoleClient: vi.fn() }))
vi.mock('@/lib/server/classroom-assignment-access', async original => ({
  ...await original<typeof import('@/lib/server/classroom-assignment-access')>(), authorizeClassroomAssignmentRequest: vi.fn(),
}))
vi.mock('@/lib/server/contextual-assignment-list-read', async original => ({
  ...await original<typeof import('@/lib/server/contextual-assignment-list-read')>(), readContextualAssignmentList: vi.fn(),
}))

const actorId = '11111111-1111-4111-8111-111111111111'
const classroomId = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'
const user = (role: 'student' | 'teacher') => ({ id: actorId, role } as AuthenticatedUser)
const request = () => new NextRequest(`http://localhost/api/assignments?classroom_id=${classroomId}`)
const routes = [{ get: teacherGet, permission: 'owner' }, { get: studentGet, permission: 'member' }] as const
const admission = (ids = [actorId]) => JSON.stringify({ version: 1, admittedUserIds: ids })

describe('assignment list shared admission and existing exact-pair routing', () => {
  beforeEach(() => {
    vi.clearAllMocks(); vi.unstubAllEnvs()
    vi.mocked(getServiceRoleClient).mockReturnValue({ from: vi.fn() } as any)
    vi.mocked(requireAuth).mockResolvedValue(user('student'))
    vi.mocked(readContextualAssignmentList).mockResolvedValue({ assignments: [{ id: 'result' }] })
  })
  afterEach(() => vi.unstubAllEnvs())

  it.each(routes)('binds the calendar projection to the same $permission reader', async ({ get, permission }) => {
    for (const shared of [true, false]) {
      vi.stubEnv('PIKA_CLASSROOM_EXPERIENCE_ADMISSION', shared ? admission() : undefined)
      vi.mocked(authorizeClassroomAssignmentRequest).mockResolvedValue({ mode: 'contextual', user: user('student'), context: {} } as any)
      const calendar = new NextRequest(request().url + '&calendar=1')
      expect((await get(calendar)).status).toBe(200)
      expect(readContextualAssignmentList).toHaveBeenLastCalledWith(expect.objectContaining({ actorId, classroomId, permission, calendarOnly: true }))
      for (const suffix of ['&calendar=0', '&calendar=1&calendar=1', '&calendar=1&summary=1']) {
        const malformed = new NextRequest(request().url + suffix)
        expect((await get(malformed)).status).toBe(400)
        expect(readContextualAssignmentList).toHaveBeenLastCalledWith(expect.objectContaining({ permission, authorizeOnly: true }))
        vi.mocked(readContextualAssignmentList).mockRejectedValueOnce(new ApiError(403, 'Forbidden'))
        expect((await get(malformed)).status).toBe(403)
      }
      vi.mocked(readContextualAssignmentList).mockRejectedValueOnce(new ApiError(403, 'Forbidden'))
      expect((await get(calendar)).status).toBe(403)
    }
  })

  it.each(routes)('uses the bound $permission list reader for both role labels in the admitted cohort', async ({ get, permission }) => {
    vi.stubEnv('PIKA_CLASSROOM_EXPERIENCE_ADMISSION', admission())
    for (const role of ['student', 'teacher'] as const) {
      vi.mocked(requireAuth).mockResolvedValue(user(role))
      const response = await get(request())
      expect(response.status).toBe(200)
      expect(await response.json()).toEqual({ assignments: [{ id: 'result' }] })
      expect(readContextualAssignmentList).toHaveBeenLastCalledWith({ supabase: getServiceRoleClient(), actorId, classroomId, permission, ...(permission === 'owner' ? { includeReleaseSchedule: true } : {}) })
    }
    expect(authorizeClassroomAssignmentRequest).not.toHaveBeenCalled()
  })
  it.each(['shared', 'contextual'])('projects owner %s lists and leaves learner reads untouched', async mode => {
    if (mode === 'shared') vi.stubEnv('PIKA_CLASSROOM_EXPERIENCE_ADMISSION', admission())
    else vi.mocked(authorizeClassroomAssignmentRequest).mockResolvedValue({ mode: 'contextual', user: user('teacher'), context: {} } as any)
    const assignment = { id: 'item', is_draft: true, released_at: null, updated_at: '2026-11-08T10:00:00Z' }
    const schedule = { id: 'dddddddd-dddd-4ddd-8ddd-dddddddddddd', scheduled_for: '2026-11-09T10:00:00Z', state: 'pending', notice_code: null }
    const rpc = vi.fn().mockResolvedValue({ data: [{ assignment_id: assignment.id, updated_at: assignment.updated_at, release_schedule: schedule }], error: null })
    vi.mocked(getServiceRoleClient).mockReturnValue({ rpc } as any)
    vi.mocked(readContextualAssignmentList).mockResolvedValueOnce({ assignments: [{ ...assignment, release_schedule: schedule }] }).mockResolvedValueOnce({ assignments: [assignment] })
    const owner = await teacherGet(request())
    expect(owner.status).toBe(200)
    expect((await owner.json()).assignments).toEqual([{ ...assignment, release_schedule: schedule }])
    expect(readContextualAssignmentList).toHaveBeenLastCalledWith(expect.objectContaining({ permission: 'owner', includeReleaseSchedule: true }))
    expect(rpc).not.toHaveBeenCalled()
    const member = await studentGet(request())
    expect(member.status).toBe(200)
    expect((await member.json()).assignments).toEqual([assignment])
    expect(rpc).not.toHaveBeenCalled()
  })
  it.each(['shared', 'contextual'])('requests the lightweight %s owner list only for summary=1', async mode => {
    if (mode === 'shared') vi.stubEnv('PIKA_CLASSROOM_EXPERIENCE_ADMISSION', admission())
    else vi.mocked(authorizeClassroomAssignmentRequest).mockResolvedValue({ mode: 'contextual', user: user('teacher'), context: {} } as any)

    const response = await teacherGet(new NextRequest(`${request().url}&summary=1`))
    expect(await response.json()).toEqual({ assignments: [{ id: 'result' }], summary_only: true })
    expect(readContextualAssignmentList).toHaveBeenCalledWith(expect.objectContaining({ permission: 'owner', ownerSummary: true, includeReleaseSchedule: true }))

    const invalid = new NextRequest(`${request().url}&summary=1&summary=1`)
    expect((await teacherGet(invalid)).status).toBe(400)
    vi.mocked(readContextualAssignmentList).mockRejectedValueOnce(new ApiError(403, 'Forbidden'))
    expect((await teacherGet(invalid)).status).toBe(403)
  })

  it.each(routes)('retains the old pair decision when shared admission is absent or does not admit the actor ($permission)', async ({ get, permission }) => {
    vi.mocked(authorizeClassroomAssignmentRequest).mockResolvedValue({ mode: 'contextual', user: user('teacher'), context: {} } as any)
    for (const config of [undefined, admission([]), admission(['bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb'])]) {
      if (config !== undefined) vi.stubEnv('PIKA_CLASSROOM_EXPERIENCE_ADMISSION', config)
      expect((await get(request())).status).toBe(200)
      expect(authorizeClassroomAssignmentRequest).toHaveBeenLastCalledWith(expect.any(Function), { legacyRole: permission === 'owner' ? 'teacher' : 'student', permission })
      expect(readContextualAssignmentList).toHaveBeenLastCalledWith(expect.objectContaining({ actorId, classroomId, permission }))
    }
  })
  it.each(routes)('authenticates before malformed configuration and request discovery ($permission)', async ({ get }) => {
    for (const config of ['', '{}', 'null', '{', admission([actorId, actorId]), JSON.stringify({ version: 2, admittedUserIds: [actorId] }), 'x'.repeat(20001)]) {
      vi.stubEnv('PIKA_CLASSROOM_EXPERIENCE_ADMISSION', config)
      const url = vi.fn(() => { throw new Error('request discovery occurred') })
      const req = { get url() { return url() } } as unknown as NextRequest
      expect((await get(req)).status).toBe(503)
      expect(url).not.toHaveBeenCalled()
    }
    expect(requireAuth).toHaveBeenCalledTimes(7)
    expect(getServiceRoleClient).not.toHaveBeenCalled()
    expect(authorizeClassroomAssignmentRequest).not.toHaveBeenCalled()
    expect(readContextualAssignmentList).not.toHaveBeenCalled()
  })
  it.each(routes)('keeps authentication and bound-reader denials fail closed ($permission)', async ({ get }) => {
    vi.stubEnv('PIKA_CLASSROOM_EXPERIENCE_ADMISSION', admission())
    vi.mocked(requireAuth).mockRejectedValueOnce(new AuthenticationError('Unauthorized'))
    expect((await get(request())).status).toBe(401)
    expect(readContextualAssignmentList).not.toHaveBeenCalled()
    for (const statusCode of [403, 404, 503]) {
      vi.mocked(readContextualAssignmentList).mockRejectedValueOnce(new ApiError(statusCode, 'Denied'))
      expect((await get(request())).status).toBe(statusCode)
    }
    expect(authorizeClassroomAssignmentRequest).not.toHaveBeenCalled()
  })
  it.each(routes)('validates contextual query UUIDs after authentication ($permission)', async ({ get }) => {
    vi.stubEnv('PIKA_CLASSROOM_EXPERIENCE_ADMISSION', admission())
    expect((await get(new NextRequest('http://localhost/api/assignments?classroom_id=invalid'))).status).toBe(400)
    expect((await get(new NextRequest('http://localhost/api/assignments'))).status).toBe(400)
    expect(requireAuth).toHaveBeenCalledTimes(2)
    expect(readContextualAssignmentList).not.toHaveBeenCalled()
  })
})
