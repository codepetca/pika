import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { NextRequest } from 'next/server'
import { GET } from '@/app/api/student/notifications/route'
import { AUTH_SESSION_VERSION } from '@/lib/auth-session-policy'

const fallbackImports = vi.hoisted(() => new Set<string>())
vi.mock('@/lib/server/assignments', async original => {
  fallbackImports.add('legacy assignments')
  return original()
})
vi.mock('@/lib/validations/contextual-assignment-list-read', async original => {
  fallbackImports.add('assignment list validation')
  return original()
})

const database = vi.hoisted(() => ({
  readSession: vi.fn(),
  readClassroom: vi.fn(),
  readEnrollment: vi.fn(),
  readFilters: vi.fn(),
  rpc: vi.fn(),
}))
const studentId = '10000000-0000-4000-8000-000000000001'
const classroomId = '20000000-0000-4000-8000-000000000001'
const admissionVariable = 'PIKA_CLASSROOM_EXPERIENCE_ADMISSION'

vi.mock('iron-session', () => ({
  getIronSession: async () => ({ auth: { token: 'synthetic-session', version: AUTH_SESSION_VERSION } }),
}))
vi.mock('next/headers', () => ({ cookies: async () => new Map() }))
vi.mock('@/lib/supabase', () => ({
  getServiceRoleClient: () => ({
    from: (table: string) => {
      const query = {
        select: () => query,
        gt: () => query,
        eq: (column: string, value: string) => {
          database.readFilters(table, column, value)
          return query
        },
        single: () => {
          if (table === 'classrooms') return database.readClassroom()
          if (table === 'classroom_enrollments') return database.readEnrollment()
          throw new Error(`Unexpected single read from ${table}`)
        },
        maybeSingle: () => {
          if (table === 'auth_sessions') return database.readSession()
          if (table === 'class_days') return Promise.resolve({ data: null, error: null })
          throw new Error(`Unexpected maybeSingle read from ${table}`)
        },
      }
      return query
    },
    rpc: database.rpc,
  }),
}))

function sessionRow(role: 'student' | 'teacher' = 'student') {
  return {
    user_id: studentId,
    auth_source: 'password',
    workos_user_id: null,
    credential_version: 1,
    expires_at: '2027-01-01T00:00:00.000Z',
    users: {
      id: studentId,
      email: 'student@example.invalid',
      role,
      workos_user_id: null,
      auth_credential_version: 1,
    },
  }
}

const counts = {
  hasTodayEntry: true,
  unviewedAssignmentsCount: 0,
  activeTestsCount: 0,
  unreadAnnouncementsCount: 0,
}

function setAdmission(admittedUserIds: string[]) {
  vi.stubEnv(admissionVariable, JSON.stringify({ version: 1, admittedUserIds }))
}

function getNotifications(query = `classroom_id=${classroomId}`) {
  const request = new NextRequest(`http://localhost/api/student/notifications?${query}`)
  return GET(request, { params: Promise.resolve({}) })
}

describe('student notifications session and access checks', () => {
  beforeEach(() => {
    vi.resetAllMocks()
    vi.stubEnv('WORKOS_MAGIC_AUTH_PILOT', 'false')
    setAdmission([])
    database.readSession.mockResolvedValue({ data: sessionRow(), error: null, status: 200 })
    database.readClassroom.mockResolvedValue({
      data: {
        id: classroomId,
        archived_at: null,
        feature_visibility: { classwork: false, tests: false, announcements: false },
      },
      error: null,
    })
    database.readEnrollment.mockResolvedValue({ data: { id: 'synthetic-enrollment' }, error: null })
  })

  afterEach(() => vi.unstubAllEnvs())

  it('looks up the fallback session once and reads notifications for its enrolled student', async () => {
    const response = await getNotifications()
    expect(response.status).toBe(200)
    expect(await response.json()).toEqual(counts)
    expect(database.readSession).toHaveBeenCalledOnce()
    expect(database.readFilters).toHaveBeenCalledWith('classroom_enrollments', 'classroom_id', classroomId)
    expect(database.readFilters).toHaveBeenCalledWith('classroom_enrollments', 'student_id', studentId)
    expect(database.rpc).not.toHaveBeenCalled()
  })

  it.each(['combined', 'separate'])('checks enrollment after %s registry fallback', async mode => {
    const manifest = 'a'.repeat(64)
    vi.stubEnv('PIKA_SEPARATE_SESSION_READS', mode === 'separate' ? '1' : '0')
    vi.stubEnv(admissionVariable, JSON.stringify({
      version: 2, source: 'registry', bootstrapManifestSha256: manifest,
    }))
    const admission = {
      version: 2, registry_revision: 1, bootstrap_manifest_sha256: manifest,
      actor_id: studentId, admitted: false, bootstrap_member: false,
    }
    database.rpc.mockResolvedValue({
      data: mode === 'separate' ? admission : {
        s: { id: studentId, v: 1, source: 'password', workos: null, expiry: '2100-01-01T00:00:00Z' },
        u: { id: studentId, v: 1, email: sessionRow().users.email, role: 'student', workos: null },
        a: admission,
      },
      status: 200,
      error: null,
    })
    expect((await getNotifications()).status).toBe(200)
    if (mode === 'separate') {
      expect(database.rpc).toHaveBeenCalledExactlyOnceWith('read_classroom_experience_admission_v2', {
        p_actor_id: studentId,
      })
      expect(database.readSession).toHaveBeenCalledOnce()
    } else {
      expect(database.rpc).toHaveBeenCalledExactlyOnceWith('read_session_admission_v1', expect.anything())
      expect(database.readSession).not.toHaveBeenCalled()
    }
    expect(database.readEnrollment).toHaveBeenCalledOnce()
  })

  it('looks up the session once when admission is unconfigured', async () => {
    vi.stubEnv(admissionVariable, undefined)
    expect((await getNotifications()).status).toBe(200)
    expect(database.readSession).toHaveBeenCalledOnce()
    expect(database.readEnrollment).toHaveBeenCalledOnce()
  })

  it('looks up the session once and keeps the scoped RPC for an admitted actor', async () => {
    setAdmission([studentId])
    database.rpc.mockReturnValue({
      abortSignal: async () => ({ data: { ok: true, ...counts }, error: null }),
    })
    const response = await getNotifications()
    expect(response.status).toBe(200)
    expect(await response.json()).toEqual(counts)
    expect(database.readSession).toHaveBeenCalledOnce()
    expect(database.rpc).toHaveBeenCalledExactlyOnceWith('read_student_notification_counts_v1', {
      p_actor_id: studentId,
      p_classroom_id: classroomId,
    })
    expect(database.readClassroom).not.toHaveBeenCalled()
    expect([...fallbackImports]).toEqual([])
  })

  it('denies a fallback teacher before query validation or classroom access', async () => {
    database.readSession.mockResolvedValue({ data: sessionRow('teacher'), error: null, status: 200 })
    const response = await getNotifications('')
    expect(response.status).toBe(403)
    expect(await response.json()).toEqual({ error: 'Forbidden' })
    expect(database.readSession).toHaveBeenCalledOnce()
    expect(database.readClassroom).not.toHaveBeenCalled()
    expect(database.rpc).not.toHaveBeenCalled()
  })

  it('denies a student without enrollment without reading notification data', async () => {
    database.readEnrollment.mockResolvedValue({ data: null, error: null })
    const response = await getNotifications()
    expect(response.status).toBe(403)
    expect(await response.json()).toEqual({ error: 'Not enrolled in this classroom' })
    expect(database.readSession).toHaveBeenCalledOnce()
    expect(database.readFilters).not.toHaveBeenCalledWith('class_days', expect.anything(), expect.anything())
  })

  it('denies an archived classroom before reading enrollment', async () => {
    database.readClassroom.mockResolvedValue({
      data: { id: classroomId, archived_at: '2026-11-30T12:00:00.000Z' },
      error: null,
    })
    const response = await getNotifications()
    expect(response.status).toBe(403)
    expect(await response.json()).toEqual({ error: 'Classroom is archived' })
    expect(database.readSession).toHaveBeenCalledOnce()
    expect(database.readEnrollment).not.toHaveBeenCalled()
  })

  it('checks the same cookie again and denies the next request after revocation', async () => {
    expect((await getNotifications()).status).toBe(200)
    database.readSession.mockResolvedValue({ data: null, error: null, status: 200 })
    const response = await getNotifications()
    expect(response.status).toBe(401)
    expect(database.readSession).toHaveBeenCalledTimes(2)
    expect(database.readClassroom).toHaveBeenCalledOnce()
    expect(database.readEnrollment).toHaveBeenCalledOnce()
  })
})
