import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { NextRequest } from 'next/server'
import { requireAuth } from '@/lib/auth'
import { getServiceRoleClient } from '@/lib/supabase'
import { GET as teacherGet } from '@/app/api/teacher/classrooms/[id]/materials/route'
import { GET as studentGet } from '@/app/api/student/classrooms/[id]/materials/route'
import type { AuthenticatedUser } from '@/types'

vi.mock('@/lib/auth', async (importOriginal) => ({
  ...await importOriginal<typeof import('@/lib/auth')>(),
  requireAuth: vi.fn(),
  requireRole: vi.fn(),
}))
vi.mock('@/lib/supabase', () => ({ getServiceRoleClient: vi.fn() }))
vi.mock('@/lib/server/classrooms', () => ({
  assertStudentCanAccessClassroom: vi.fn(),
  assertTeacherCanMutateClassroom: vi.fn(),
  assertTeacherOwnsClassroom: vi.fn(),
}))

const ownerA = 'a1111111-1111-4111-8111-111111111111'
const memberB = 'b2222222-2222-4222-8222-222222222222'
const outsiderC = 'c3333333-3333-4333-8333-333333333333'
const classroomId = 'd4444444-4444-4444-8444-444444444444'
const materialId = 'e5555555-5555-4555-8555-555555555555'
const timestamp = '2026-10-03T12:00:00.123456+00:00'

type Classroom = { id: string; teacher_id: string; archived_at: string | null }
type Enrollment = { classroom_id: string; student_id: string } | null

function user(id: string, role: 'student' | 'teacher'): AuthenticatedUser {
  return { id, role, email: `${id}@private.example` } as AuthenticatedUser
}

function materialRows(isDraft = false) {
  return [{
    id: materialId,
    classroom_id: classroomId,
    title: 'Bound material',
    content: { type: 'doc', content: [] },
    is_draft: isDraft,
    released_at: isDraft ? null : timestamp,
    created_by: ownerA,
    created_at: timestamp,
    updated_at: timestamp,
    position: 1,
    artifact_id: materialId,
    source_artifact_id: null,
    blueprint_archived_at: null,
    source_blueprint_version_id: null,
  }]
}

function database({ classroom, enrollment, rows = [] }: {
  classroom: Classroom
  enrollment: Enrollment
  rows?: unknown
}) {
  let page = 0
  const payloads: ReturnType<typeof payloadBuilder>[] = []
  function payloadBuilder(fields: string) {
    const member = fields.includes('membership:')
    const filters = new Map<string, unknown>()
    const payload = {
      fields,
      eq: vi.fn((column: string, value: unknown) => { filters.set(column, value); return payload }),
      neq: vi.fn((column: string, value: unknown) => { filters.set('neq.' + column, value); return payload }),
      is: vi.fn((column: string, value: unknown) => { filters.set(column, value); return payload }),
      or: vi.fn(() => payload),
      order: vi.fn(() => payload),
      limit: vi.fn(() => payload),
      maybeSingle: vi.fn(async () => {
        // An inner enrollment join drops the entire classroom when no actor matches.
        const matches = filters.get('id') === classroom.id && (member
          ? classroom.teacher_id !== filters.get('neq.teacher_id')
            && classroom.archived_at === filters.get('archived_at')
            && enrollment?.classroom_id === classroom.id
            && enrollment.student_id === filters.get('membership.student_id')
          : classroom.teacher_id === filters.get('teacher_id'))
        return {
          data: matches ? { ...classroom, materials: page++ === 0 ? rows : [], ...(member ? { membership: [enrollment] } : {}) } : null,
          error: null, count: null, status: 200, statusText: 'OK',
        }
      }),
    }
    payloads.push(payload)
    return payload
  }
  const classrooms = {
    select: vi.fn((fields: string) => fields.includes('materials:') ? payloadBuilder(fields) : classrooms),
    eq: vi.fn(() => classrooms),
    maybeSingle: vi.fn().mockResolvedValue({ data: { id: classroom.id }, error: null, status: 200 }),
  }
  const from = vi.fn((table: string) => {
    if (table === 'classrooms') return classrooms
    throw new Error(`Unexpected table: ${table}`)
  })
  return { client: { from }, from, classrooms, payloads }
}

function expectMemberQuery(payload: ReturnType<typeof database>['payloads'][number], id: string, actorId: string) {
  expect(payload.fields).toContain('membership:classroom_enrollments!classroom_enrollments_classroom_id_fkey!inner(classroom_id,student_id)')
  expect(payload.eq).toHaveBeenCalledWith('id', id)
  expect(payload.neq).toHaveBeenCalledWith('teacher_id', actorId)
  expect(payload.is).toHaveBeenCalledWith('archived_at', null)
  expect(payload.eq).toHaveBeenCalledWith('membership.student_id', actorId)
  expect(payload.eq).toHaveBeenCalledWith('materials.is_draft', false)
  expect(payload.or).toHaveBeenCalledWith(expect.stringMatching(/^released_at\.is\.null,released_at\.lte\./), { referencedTable: 'materials' })
}

async function expectDeniedMember(response: Response, db: ReturnType<typeof database>, id: string, actorId: string) {
  expect(response.status).toBe(403)
  expect(await response.json()).toEqual({ error: 'Forbidden' })
  expect(db.payloads).toHaveLength(1)
  expectMemberQuery(db.payloads[0], id, actorId)
  expect(db.from.mock.calls).toEqual([['classrooms'], ['classrooms']])
  expect(db.classrooms.select).toHaveBeenNthCalledWith(2, 'id')
  expect(db.classrooms.eq).toHaveBeenCalledWith('id', id)
  expect(db.classrooms.maybeSingle).toHaveBeenCalledTimes(1)
}

function configureSharedAdmission(actorId: string) {
  vi.stubEnv('PIKA_CLASSROOM_EXPERIENCE_ADMISSION', JSON.stringify({
    version: 1,
    admittedUserIds: [actorId],
  }))
  vi.stubEnv('PIKA_CLASSROOM_MATERIALS_ACCESS_ENABLED', 'false')
}

function context(id = classroomId) {
  return { params: Promise.resolve({ id }) }
}

describe('actual shared-admission classroom material reads', () => {
  beforeEach(() => {
    vi.resetAllMocks()
  })

  afterEach(() => {
    vi.unstubAllEnvs()
    vi.restoreAllMocks()
  })

  it('uses one unchanged admitted account as owner of A, member of B, and outsider to C', async () => {
    const actor = user(ownerA, 'teacher')
    const classroomB = 'f6666666-6666-4666-8666-666666666666'
    const classroomC = 'a7777777-7777-4777-8777-777777777777'
    configureSharedAdmission(actor.id)
    vi.mocked(requireAuth).mockResolvedValue(actor)

    const cases = [
      { id: classroomId, owner: actor.id, enrolled: true, handler: teacherGet, status: 200, draft: true },
      { id: classroomB, owner: memberB, enrolled: true, handler: studentGet, status: 200, draft: false },
      { id: classroomC, owner: memberB, enrolled: false, handler: studentGet, status: 403, draft: false },
    ]
    for (const scenario of cases) {
      vi.mocked(requireAuth).mockClear()
      const rows = materialRows(scenario.draft).map((row) => ({ ...row, classroom_id: scenario.id }))
      const db = database({
        classroom: { id: scenario.id, teacher_id: scenario.owner, archived_at: null },
        enrollment: scenario.enrolled ? { classroom_id: scenario.id, student_id: actor.id } : null,
        rows,
      })
      vi.mocked(getServiceRoleClient).mockReturnValue(db.client as ReturnType<typeof getServiceRoleClient>)
      const response = await scenario.handler(new NextRequest(`http://localhost/api/classrooms/${scenario.id}/materials`), context(scenario.id))

      expect(response.status).toBe(scenario.status)
      expect(requireAuth).toHaveBeenCalledTimes(1)
      expect(requireAuth).toHaveBeenCalledBefore(db.from)
      expect(db.from).not.toHaveBeenCalledWith('classroom_enrollments')
      if (scenario.status === 200) {
        expect(await response.json()).toEqual({ materials: rows })
        expect(db.classrooms.maybeSingle).not.toHaveBeenCalled()
        expect(db.payloads).toHaveLength(2)
        for (const payload of db.payloads) {
          expect(payload.eq).toHaveBeenCalledWith('id', scenario.id)
          if (scenario.owner === actor.id) {
            expect(payload.eq).toHaveBeenCalledWith('teacher_id', actor.id)
          } else {
            expectMemberQuery(payload, scenario.id, actor.id)
          }
        }
      } else {
        await expectDeniedMember(response, db, scenario.id, actor.id)
      }
      expect(db.from).not.toHaveBeenCalledWith('classwork_materials')
      expect(actor).toEqual(user(ownerA, 'teacher'))
    }
  })

  it('keeps owner A as the owner despite a historical self-enrollment and returns the owner projection', async () => {
    configureSharedAdmission(ownerA)
    vi.mocked(requireAuth).mockResolvedValue(user(ownerA, 'student'))
    const db = database({
      classroom: { id: classroomId, teacher_id: ownerA, archived_at: null },
      enrollment: { classroom_id: classroomId, student_id: ownerA },
      rows: materialRows(true),
    })
    vi.mocked(getServiceRoleClient).mockReturnValue(db.client as ReturnType<typeof getServiceRoleClient>)

    const response = await teacherGet(new NextRequest(`http://localhost/api/teacher/classrooms/${classroomId}/materials`), context())

    expect(response.status).toBe(200)
    expect(await response.json()).toEqual({ materials: materialRows(true) })
    expect(requireAuth).toHaveBeenCalledTimes(1)
    expect(db.classrooms.maybeSingle).not.toHaveBeenCalled()
    expect(db.from).not.toHaveBeenCalledWith('classroom_enrollments')
    expect(db.payloads).toHaveLength(2)
    for (const payload of db.payloads) {
      expect(payload.eq).toHaveBeenCalledWith('id', classroomId)
      expect(payload.eq).toHaveBeenCalledWith('teacher_id', ownerA)
    }
    expect(db.from).not.toHaveBeenCalledWith('classwork_materials')
  })

  it('keeps member B as the member and returns only the published member projection', async () => {
    configureSharedAdmission(memberB)
    vi.mocked(requireAuth).mockResolvedValue(user(memberB, 'teacher'))
    const db = database({
      classroom: { id: classroomId, teacher_id: ownerA, archived_at: null },
      enrollment: { classroom_id: classroomId, student_id: memberB },
      rows: materialRows(),
    })
    vi.mocked(getServiceRoleClient).mockReturnValue(db.client as ReturnType<typeof getServiceRoleClient>)

    const response = await studentGet(new NextRequest(`http://localhost/api/student/classrooms/${classroomId}/materials`), context())

    expect(response.status).toBe(200)
    expect(await response.json()).toEqual({ materials: materialRows() })
    expect(requireAuth).toHaveBeenCalledTimes(1)
    expect(db.classrooms.maybeSingle).not.toHaveBeenCalled()
    expect(db.from).not.toHaveBeenCalledWith('classroom_enrollments')
    expect(db.payloads).toHaveLength(2)
    for (const payload of db.payloads) {
      expectMemberQuery(payload, classroomId, memberB)
    }
    expect(db.from).not.toHaveBeenCalledWith('classwork_materials')
  })

  it('denies admitted outsider C without returning materials', async () => {
    configureSharedAdmission(outsiderC)
    vi.mocked(requireAuth).mockResolvedValue(user(outsiderC, 'student'))
    const db = database({
      classroom: { id: classroomId, teacher_id: ownerA, archived_at: null },
      enrollment: null,
      rows: materialRows(),
    })
    vi.mocked(getServiceRoleClient).mockReturnValue(db.client as ReturnType<typeof getServiceRoleClient>)

    const response = await studentGet(new NextRequest(`http://localhost/api/student/classrooms/${classroomId}/materials`), context())

    await expectDeniedMember(response, db, classroomId, outsiderC)
  })

  it('permits an admitted archived owner read while denying an archived member', async () => {
    const archivedAt = '2026-09-01T00:00:00.000Z'
    configureSharedAdmission(ownerA)
    vi.mocked(requireAuth).mockResolvedValue(user(ownerA, 'student'))
    const ownerDatabase = database({
      classroom: { id: classroomId, teacher_id: ownerA, archived_at: archivedAt },
      enrollment: { classroom_id: classroomId, student_id: ownerA },
      rows: materialRows(true),
    })
    vi.mocked(getServiceRoleClient).mockReturnValue(ownerDatabase.client as ReturnType<typeof getServiceRoleClient>)

    expect((await teacherGet(new NextRequest(`http://localhost/api/teacher/classrooms/${classroomId}/materials`), context())).status)
      .toBe(200)
    expect(ownerDatabase.payloads).toHaveLength(2)
    for (const payload of ownerDatabase.payloads) {
      expect(payload.eq).toHaveBeenCalledWith('teacher_id', ownerA)
      expect(payload.is).not.toHaveBeenCalledWith('archived_at', null)
    }
    expect(ownerDatabase.from).not.toHaveBeenCalledWith('classwork_materials')

    configureSharedAdmission(memberB)
    vi.mocked(requireAuth).mockResolvedValue(user(memberB, 'teacher'))
    const memberDatabase = database({
      classroom: { id: classroomId, teacher_id: ownerA, archived_at: archivedAt },
      enrollment: { classroom_id: classroomId, student_id: memberB },
      rows: materialRows(),
    })
    vi.mocked(getServiceRoleClient).mockReturnValue(memberDatabase.client as ReturnType<typeof getServiceRoleClient>)

    const response = await studentGet(new NextRequest(`http://localhost/api/student/classrooms/${classroomId}/materials`), context())
    await expectDeniedMember(response, memberDatabase, classroomId, memberB)
  })

  it('does not reinterpret a self-enrolled owner as a member for the student projection', async () => {
    configureSharedAdmission(ownerA)
    vi.mocked(requireAuth).mockResolvedValue(user(ownerA, 'teacher'))
    const db = database({
      classroom: { id: classroomId, teacher_id: ownerA, archived_at: null },
      enrollment: { classroom_id: classroomId, student_id: ownerA },
      rows: materialRows(),
    })
    vi.mocked(getServiceRoleClient).mockReturnValue(db.client as ReturnType<typeof getServiceRoleClient>)

    const response = await studentGet(new NextRequest(`http://localhost/api/student/classrooms/${classroomId}/materials`), context())

    await expectDeniedMember(response, db, classroomId, ownerA)
  })
})
