import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { NextRequest } from 'next/server'
import { AuthenticationError, requireAuth } from '@/lib/auth'
import { getServiceRoleClient } from '@/lib/supabase'
import { resolveClassroomAccess } from '@/lib/server/classroom-access'
import { GET as teacherGet } from '@/app/api/teacher/classrooms/[id]/materials/route'
import { GET as studentGet } from '@/app/api/student/classrooms/[id]/materials/route'
import type { AuthenticatedUser } from '@/types'

vi.mock('@/lib/auth', async (importOriginal) => ({
  ...await importOriginal<typeof import('@/lib/auth')>(),
  requireAuth: vi.fn(),
  requireRole: vi.fn(),
}))
vi.mock('@/lib/supabase', () => ({ getServiceRoleClient: vi.fn() }))
vi.mock('@/lib/server/classroom-access', () => ({ resolveClassroomAccess: vi.fn() }))
vi.mock('@/lib/server/classrooms', () => ({
  assertStudentCanAccessClassroom: vi.fn(),
  assertTeacherCanMutateClassroom: vi.fn(),
  assertTeacherOwnsClassroom: vi.fn(),
}))

const actorId = '11111111-1111-4111-8111-111111111111'
const classroomId = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'
const request = new NextRequest('http://localhost/api/classrooms/invalid/materials')
const routes = [
  { name: 'teacher', handler: teacherGet, expectedRole: 'teacher', callerRole: 'student' },
  { name: 'student', handler: studentGet, expectedRole: 'student', callerRole: 'teacher' },
] as const

function deferredParams(id: string) {
  const then = vi.fn((resolve: (value: { id: string }) => unknown) => (
    Promise.resolve(resolve({ id }))
  ))
  return {
    context: { params: { then } as unknown as Promise<{ id: string }> },
    then,
  }
}

function materialsBuilder() {
  let joined = false
  const classroom = { id: classroomId, teacher_id: actorId, archived_at: null }
  const builder = {
    select: vi.fn((fields: string) => { joined = fields.includes('materials:'); return builder }),
    eq: vi.fn(() => builder),
    order: vi.fn(() => builder),
    limit: vi.fn(() => builder),
    maybeSingle: vi.fn(async () => ({ data: joined ? { ...classroom, materials: [] } : classroom, error: null, status: 200 })),
  }
  return builder
}

describe('classroom material route authentication order', () => {
  beforeEach(() => {
    vi.resetAllMocks()
    vi.stubEnv('PIKA_CLASSROOM_MATERIALS_ACCESS_ENABLED', 'true')
    vi.stubEnv('PIKA_CLASSROOM_MATERIALS_ACCESS_PAIRS', JSON.stringify([{
      userId: actorId,
      classroomId,
    }]))
  })

  afterEach(() => {
    vi.unstubAllEnvs()
    vi.restoreAllMocks()
  })

  it.each(routes)('does not resolve $name route params before rejected authentication', async ({ handler }) => {
    const params = deferredParams('invalid')
    vi.mocked(requireAuth).mockRejectedValue(new AuthenticationError())

    const response = await handler(request, params.context)

    expect(response.status).toBe(401)
    expect(params.then).not.toHaveBeenCalled()
    expect(resolveClassroomAccess).not.toHaveBeenCalled()
    expect(getServiceRoleClient).not.toHaveBeenCalled()
  })

  it.each(routes)(
    'preserves the legacy $expectedRole-role 403 for a wrong-role malformed $name request',
    async ({ handler, callerRole }) => {
      const params = deferredParams('invalid')
      vi.mocked(requireAuth).mockResolvedValue({
        id: actorId,
        email: 'private@example.com',
        role: callerRole,
      } as AuthenticatedUser)

      const response = await handler(request, params.context)

      expect(response.status).toBe(403)
      expect(await response.json()).toEqual({ error: 'Forbidden' })
      expect(params.then).toHaveBeenCalledTimes(1)
      expect(resolveClassroomAccess).not.toHaveBeenCalled()
      expect(getServiceRoleClient).not.toHaveBeenCalled()
    }
  )

  it.each(routes)('fails closed for invalid shared admission after authentication and before params for $name', async ({ handler, callerRole }) => {
    vi.stubEnv('PIKA_CLASSROOM_EXPERIENCE_ADMISSION', 'not-json')
    const params = deferredParams('invalid')
    vi.mocked(requireAuth).mockResolvedValue({
      id: actorId,
      email: 'private@example.com',
      role: callerRole,
    } as AuthenticatedUser)

    const response = await handler(request, params.context)

    expect(response.status).toBe(503)
    expect(params.then).not.toHaveBeenCalled()
    expect(resolveClassroomAccess).not.toHaveBeenCalled()
    expect(getServiceRoleClient).not.toHaveBeenCalled()
  })

  it('uses the real shared admission gate before the teacher material read', async () => {
    vi.stubEnv('PIKA_CLASSROOM_EXPERIENCE_ADMISSION', JSON.stringify({
      version: 1,
      admittedUserIds: [actorId],
    }))
    vi.stubEnv('PIKA_CLASSROOM_MATERIALS_ACCESS_ENABLED', 'false')
    vi.mocked(requireAuth).mockResolvedValue({
      id: actorId,
      email: 'private@example.com',
      role: 'student',
    } as AuthenticatedUser)
    const builder = materialsBuilder()
    vi.mocked(getServiceRoleClient).mockReturnValue({
      from: vi.fn(() => builder),
    } as unknown as ReturnType<typeof getServiceRoleClient>)

    const response = await teacherGet(new NextRequest(`http://localhost/api/classrooms/${classroomId}/materials`), {
      params: Promise.resolve({ id: classroomId }),
    })

    expect(response.status).toBe(200)
    expect(await response.json()).toEqual({ materials: [] })
    expect(resolveClassroomAccess).not.toHaveBeenCalled()
    expect(builder.eq).toHaveBeenCalledWith('id', classroomId)
    expect(builder.eq).toHaveBeenCalledWith('teacher_id', actorId)
    expect(builder.select).toHaveBeenCalledWith(expect.stringContaining('materials:classwork_materials!classwork_materials_classroom_id_fkey('))
    expect(requireAuth).toHaveBeenCalledTimes(1)
    expect(requireAuth).toHaveBeenCalledBefore(builder.select)
    expect(builder.select).toHaveBeenCalledTimes(1)
    expect(builder.maybeSingle).toHaveBeenCalledTimes(1)
  })
})
