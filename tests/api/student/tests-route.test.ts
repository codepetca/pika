import { beforeEach, describe, expect, it, vi } from 'vitest'
import { NextRequest } from 'next/server'
import { GET } from '@/app/api/student/tests/route'
import { assertStudentCanAccessClassroom } from '@/lib/server/classrooms'
import { expectContentFreeDiagnostic, privateDiagnosticError } from '../../helpers/diagnostics'

vi.mock('@/lib/supabase', () => ({
  getServiceRoleClient: vi.fn(() => mockSupabaseClient),
}))

vi.mock('@/lib/auth', () => ({
  requireRole: vi.fn(async () => ({
    id: 'student-1',
    email: 'student1@example.com',
    role: 'student',
  })),
}))

vi.mock('@/lib/server/classrooms', () => ({
  assertStudentCanAccessClassroom: vi.fn(async () => ({
    ok: true,
    classroom: { id: 'classroom-1' },
  })),
}))

const mockSupabaseClient = { from: vi.fn() }

describe('GET /api/student/tests', () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  it('loads calendar labels without requesting student work or statistics', async () => {
    const fields: string[] = []
    mockSupabaseClient.from = vi.fn((table: string) => {
      expect(table).toBe('tests')
      let status = 'active'
      const query = {
        select(value: string) { fields.push(value); return query },
        eq(key: string, value: string) { if (key === 'status') status = value; return query },
        order() { return query },
        then(resolve: (value: unknown) => void) {
          resolve({ data: [{ id: status, status, title: 'Quiz', test_date: null, documents: ['private'] }], error: null })
        },
      }
      return query
    })
    const response = await GET(new NextRequest('http://localhost/api/student/tests?classroom_id=classroom-1&calendar=1'))
    expect(response.status).toBe(200)
    const statuses = ['active', 'closed']
    expect(await response.json()).toEqual({ tests: statuses.map(status => ({ id: status, status, title: 'Quiz', test_date: null })) })
    expect(fields).toEqual(statuses.map(() => 'id,title,test_date,status'))
    expect(assertStudentCanAccessClassroom).toHaveBeenCalledWith('student-1', 'classroom-1')
  })

  it('starts both status reads before either finishes', async () => {
    const pending: Record<string, (value: unknown) => void> = {}
    const starts: string[] = []
    mockSupabaseClient.from = vi.fn(() => {
      let status = ''
      const builder: any = {
        select: () => builder,
        eq: (column: string, value: string) => { if (column === 'status') status = value; return builder },
        order: () => builder,
        then: (resolve: (value: unknown) => void) => { starts.push(status); pending[status] = resolve },
      }
      return builder
    })
    const request = GET(new NextRequest('http://localhost/api/student/tests?classroom_id=classroom-1'))
    await vi.waitFor(() => expect(starts).toEqual(['active', 'closed']))
    pending.closed({ data: [], error: null })
    pending.active({ data: [], error: null })
    expect((await request).status).toBe(200)
    expect(mockSupabaseClient.from).toHaveBeenCalledTimes(2)
  })

  it('does not read tests when classroom access is denied', async () => {
    vi.mocked(assertStudentCanAccessClassroom).mockResolvedValueOnce({ ok: false, error: 'Forbidden', status: 403 } as any)
    const response = await GET(new NextRequest('http://localhost/api/student/tests?classroom_id=classroom-1'))
    expect(response.status).toBe(403)
    expect(mockSupabaseClient.from).not.toHaveBeenCalled()
  })

  it('prioritizes the active migration response over a rejected closed read', async () => {
    mockSupabaseClient.from = vi.fn(() => {
      let status = ''
      const builder: any = {
        select: () => builder,
        eq: (column: string, value: string) => { if (column === 'status') status = value; return builder },
        order: () => builder,
        then: (resolve: (value: unknown) => void, reject: (reason: unknown) => void) => {
          if (status === 'active') resolve({ data: null, error: { code: 'PGRST205' } })
          else reject(new Error('closed read failed'))
        },
      }
      return builder
    })
    const response = await GET(new NextRequest('http://localhost/api/student/tests?classroom_id=classroom-1'))
    expect(response.status).toBe(200)
    expect(await response.json()).toEqual({ tests: [], migration_required: true })
  })

  it('returns the active failure without waiting for a stalled closed read', async () => {
    const log = vi.spyOn(console, 'error').mockImplementation(() => {})
    mockSupabaseClient.from = vi.fn(() => {
      let status = ''
      const builder: any = {
        select: () => builder,
        eq: (column: string, value: string) => { if (column === 'status') status = value; return builder },
        order: () => builder,
        then: (resolve: (value: unknown) => void) => {
          if (status === 'active') resolve({ data: null, error: privateDiagnosticError })
        },
      }
      return builder
    })
    const response = await GET(new NextRequest('http://localhost/api/student/tests?classroom_id=classroom-1'))
    expect(response.status).toBe(500)
    expectContentFreeDiagnostic(log.mock.calls, 'test.student_list_active')
    log.mockRestore()
  })

  it('handles an active thenable rejection without waiting for the closed read', async () => {
    const log = vi.spyOn(console, 'error').mockImplementation(() => {})
    mockSupabaseClient.from = vi.fn(() => {
      let status = ''
      const builder: any = { select: () => builder,
        eq: (column: string, value: string) => { if (column === 'status') status = value; return builder },
        order: () => builder,
        then: () => { if (status === 'active') throw new Error('active thenable failed') },
      }
      return builder
    })
    const response = await GET(new NextRequest('http://localhost/api/student/tests?classroom_id=classroom-1'))
    expect(response.status).toBe(500)
    log.mockRestore()
  })

  it('handles a synchronous closed builder failure after an active migration response', async () => {
    let calls = 0
    mockSupabaseClient.from = vi.fn(() => {
      if (++calls === 2) throw new Error('closed builder failed')
      const builder: any = { select: () => builder, eq: () => builder, order: () => builder,
        then: (resolve: (value: unknown) => void) => resolve({ data: null, error: { code: 'PGRST205' } }) }
      return builder
    })
    const response = await GET(new NextRequest('http://localhost/api/student/tests?classroom_id=classroom-1'))
    expect(await response.json()).toEqual({ tests: [], migration_required: true })
  })

  it('returns 500 instead of a partial list when reading closed tests fails', async () => {
    const log = vi.spyOn(console, 'error').mockImplementation(() => {})
    ;(mockSupabaseClient.from as any) = vi.fn((table: string) => {
      if (table !== 'tests') throw new Error(`Unexpected table: ${table}`)

      let statusFilter: string | null = null
      const builder: any = {
        select: vi.fn(() => builder),
        eq: vi.fn((column: string, value: string) => {
          if (column === 'status') statusFilter = value
          return builder
        }),
        order: vi.fn(() => builder),
        then: vi.fn((resolve: any) => {
          if (statusFilter === 'active') {
            resolve({ data: [{ id: 'test-active', status: 'active' }], error: null })
            return
          }
          resolve({ data: null, error: privateDiagnosticError })
        }),
      }
      return builder
    })

    const response = await GET(
      new NextRequest('http://localhost:3000/api/student/tests?classroom_id=classroom-1')
    )
    const data = await response.json()

    expect(response.status).toBe(500)
    expect(data.error).toBe('Failed to fetch tests')
    expectContentFreeDiagnostic(log.mock.calls, 'test.student_list_closed')
    log.mockRestore()
  })

  it('returns 500 when reading submitted test responses fails', async () => {
    ;(mockSupabaseClient.from as any) = vi.fn((table: string) => {
      if (table === 'tests') {
        let statusFilter: string | null = null
        const builder: any = {
          select: vi.fn(() => builder),
          eq: vi.fn((column: string, value: string) => {
            if (column === 'status') statusFilter = value
            return builder
          }),
          order: vi.fn(() => builder),
          then: vi.fn((resolve: any) => {
            if (statusFilter === 'active') {
              resolve({ data: [{ id: 'test-1', status: 'active', title: 'T1' }], error: null })
              return
            }
            resolve({ data: [], error: null })
          }),
        }
        return builder
      }

      if (table === 'test_attempts') {
        return {
          select: vi.fn(() => ({
            eq: vi.fn().mockReturnThis(),
            in: vi.fn().mockResolvedValue({ data: [], error: null }),
          })),
        }
      }

      if (table === 'test_responses') {
        return {
          select: vi.fn(() => ({
            eq: vi.fn().mockReturnThis(),
            in: vi.fn().mockResolvedValue({
              data: null,
              error: { message: 'Database error' },
            }),
          })),
        }
      }

      throw new Error(`Unexpected table: ${table}`)
    })

    const response = await GET(
      new NextRequest('http://localhost:3000/api/student/tests?classroom_id=classroom-1')
    )
    const data = await response.json()

    expect(response.status).toBe(500)
    expect(data.error).toBe('Failed to fetch tests')
  })

  it('falls back when test_attempts return columns are missing', async () => {
    ;(mockSupabaseClient.from as any) = vi.fn((table: string) => {
      if (table === 'tests') {
        let statusFilter: string | null = null
        const builder: any = {
          select: vi.fn(() => builder),
          eq: vi.fn((column: string, value: string) => {
            if (column === 'status') statusFilter = value
            return builder
          }),
          order: vi.fn(() => builder),
          then: vi.fn((resolve: any) => {
            if (statusFilter === 'active') {
              resolve({
                data: [
                  {
                    id: 'test-1',
                    classroom_id: 'classroom-1',
                    title: 'Unit Test',
                    status: 'active',
                    show_results: false,
                    position: 0,
                    points_possible: 10,
                    include_in_final: true,
                    created_by: 'teacher-1',
                    created_at: '2026-02-01T00:00:00.000Z',
                    updated_at: '2026-02-01T00:00:00.000Z',
                  },
                ],
                error: null,
              })
              return
            }
            resolve({ data: [], error: null })
          }),
        }
        return builder
      }

      if (table === 'test_attempts') {
        return {
          select: vi.fn((columns: string) => ({
            eq: vi.fn().mockReturnThis(),
            in: vi.fn().mockResolvedValue(
              columns.includes('returned_at')
                ? {
                    data: null,
                    error: {
                      code: 'PGRST204',
                      message: "Could not find column 'returned_at'",
                    },
                  }
                : {
                    data: [{ test_id: 'test-1', is_submitted: true }],
                    error: null,
                  }
            ),
          })),
        }
      }

      if (table === 'test_responses') {
        return {
          select: vi.fn(() => ({
            eq: vi.fn().mockReturnThis(),
            in: vi.fn().mockResolvedValue({ data: [{ test_id: 'test-1' }], error: null }),
          })),
        }
      }

      if (table === 'test_questions') {
        return {
          select: vi.fn(() => ({
            in: vi.fn().mockResolvedValue({ data: [], error: null }),
          })),
        }
      }

      throw new Error(`Unexpected table: ${table}`)
    })

    const response = await GET(
      new NextRequest('http://localhost:3000/api/student/tests?classroom_id=classroom-1')
    )
    const data = await response.json()

    expect(response.status).toBe(200)
    expect(data).not.toHaveProperty('quizzes')
    expect(data.tests).toHaveLength(1)
    expect(data.tests[0].id).toBe('test-1')
  })

  it('computes test student_status from returned state for closed responded tests', async () => {
    ;(mockSupabaseClient.from as any) = vi.fn((table: string) => {
      if (table === 'tests') {
        let statusFilter: string | null = null
        const builder: any = {
          select: vi.fn(() => builder),
          eq: vi.fn((column: string, value: string) => {
            if (column === 'status') statusFilter = value
            return builder
          }),
          order: vi.fn(() => builder),
          then: vi.fn((resolve: any) => {
            if (statusFilter === 'active') {
              resolve({ data: [], error: null })
              return
            }
            resolve({
              data: [
                {
                  id: 'test-closed-returned',
                  classroom_id: 'classroom-1',
                  title: 'Returned Test',
                  status: 'closed',
                  show_results: false,
                  position: 0,
                  points_possible: 10,
                  include_in_final: true,
                  created_by: 'teacher-1',
                  created_at: '2026-02-01T00:00:00.000Z',
                  updated_at: '2026-02-01T00:00:00.000Z',
                },
                {
                  id: 'test-closed-responded',
                  classroom_id: 'classroom-1',
                  title: 'Pending Return Test',
                  status: 'closed',
                  show_results: false,
                  position: 1,
                  points_possible: 10,
                  include_in_final: true,
                  created_by: 'teacher-1',
                  created_at: '2026-02-01T00:00:00.000Z',
                  updated_at: '2026-02-01T00:00:00.000Z',
                },
              ],
              error: null,
            })
          }),
        }
        return builder
      }

      if (table === 'test_attempts') {
        return {
          select: vi.fn(() => ({
            eq: vi.fn().mockReturnThis(),
            in: vi.fn().mockResolvedValue({
              data: [
                {
                  test_id: 'test-closed-returned',
                  is_submitted: true,
                  returned_at: '2026-03-05T12:00:00.000Z',
                },
                {
                  test_id: 'test-closed-responded',
                  is_submitted: true,
                  returned_at: null,
                },
              ],
              error: null,
            }),
          })),
        }
      }

      if (table === 'test_responses') {
        return {
          select: vi.fn(() => ({
            eq: vi.fn().mockReturnThis(),
            in: vi.fn().mockResolvedValue({ data: [], error: null }),
          })),
        }
      }

      throw new Error(`Unexpected table: ${table}`)
    })

    const response = await GET(
      new NextRequest('http://localhost:3000/api/student/tests?classroom_id=classroom-1')
    )
    const data = await response.json()

    expect(response.status).toBe(200)
    expect(data.tests).toHaveLength(2)
    const byId = Object.fromEntries(
      (data.tests as Array<{ id: string; student_status: string }>).map((test) => [test.id, test.student_status])
    )
    expect(byId['test-closed-returned']).toBe('can_view_results')
    expect(byId['test-closed-responded']).toBe('responded')
  })

  it('shows a closed test to a selected student when their access is opened', async () => {
    ;(mockSupabaseClient.from as any) = vi.fn((table: string) => {
      if (table === 'tests') {
        let statusFilter: string | null = null
        const builder: any = {
          select: vi.fn(() => builder),
          eq: vi.fn((column: string, value: string) => {
            if (column === 'status') statusFilter = value
            return builder
          }),
          order: vi.fn(() => builder),
          then: vi.fn((resolve: any) => {
            if (statusFilter === 'active') {
              resolve({ data: [], error: null })
              return
            }
            resolve({
              data: [
                {
                  id: 'test-closed-opened',
                  classroom_id: 'classroom-1',
                  title: 'Opened For One Student',
                  status: 'closed',
                  show_results: false,
                  position: 0,
                  points_possible: 10,
                  include_in_final: true,
                  created_by: 'teacher-1',
                  created_at: '2026-02-01T00:00:00.000Z',
                  updated_at: '2026-02-01T00:00:00.000Z',
                },
              ],
              error: null,
            })
          }),
        }
        return builder
      }

      if (table === 'test_attempts') {
        return {
          select: vi.fn(() => ({
            eq: vi.fn().mockReturnThis(),
            in: vi.fn().mockResolvedValue({ data: [], error: null }),
          })),
        }
      }

      if (table === 'test_responses') {
        return {
          select: vi.fn(() => ({
            eq: vi.fn().mockReturnThis(),
            in: vi.fn().mockResolvedValue({ data: [], error: null }),
          })),
        }
      }

      if (table === 'test_student_availability') {
        return {
          select: vi.fn(() => ({
            eq: vi.fn().mockReturnThis(),
            in: vi.fn().mockResolvedValue({
              data: [{ test_id: 'test-closed-opened', state: 'open' }],
              error: null,
            }),
          })),
        }
      }

      throw new Error(`Unexpected table: ${table}`)
    })

    const response = await GET(
      new NextRequest('http://localhost:3000/api/student/tests?classroom_id=classroom-1')
    )
    const data = await response.json()

    expect(response.status).toBe(200)
    expect(data.tests).toHaveLength(1)
    expect(data.tests[0]).toMatchObject({
      id: 'test-closed-opened',
      student_status: 'not_started',
      access_state: 'open',
      effective_access: 'open',
    })
  })

  it('keeps active tests first while requesting each status bucket in descending position order', async () => {
    const orderCalls: Array<{ status: string | null; column: string; ascending: boolean | undefined }> = []

    ;(mockSupabaseClient.from as any) = vi.fn((table: string) => {
      if (table === 'tests') {
        let statusFilter: string | null = null
        const builder: any = {
          select: vi.fn(() => builder),
          eq: vi.fn((column: string, value: string) => {
            if (column === 'status') statusFilter = value
            return builder
          }),
          order: vi.fn((column: string, options?: { ascending?: boolean }) => {
            orderCalls.push({ status: statusFilter, column, ascending: options?.ascending })
            return builder
          }),
          then: vi.fn((resolve: any) => {
            if (statusFilter === 'active') {
              resolve({
                data: [
                  {
                    id: 'test-active-new',
                    classroom_id: 'classroom-1',
                    title: 'Newest Active',
                    status: 'active',
                    show_results: false,
                    position: 4,
                    points_possible: 10,
                    include_in_final: true,
                    created_by: 'teacher-1',
                    created_at: '2026-03-04T00:00:00.000Z',
                    updated_at: '2026-03-04T00:00:00.000Z',
                  },
                  {
                    id: 'test-active-old',
                    classroom_id: 'classroom-1',
                    title: 'Older Active',
                    status: 'active',
                    show_results: false,
                    position: 2,
                    points_possible: 10,
                    include_in_final: true,
                    created_by: 'teacher-1',
                    created_at: '2026-03-02T00:00:00.000Z',
                    updated_at: '2026-03-02T00:00:00.000Z',
                  },
                ],
                error: null,
              })
              return
            }
            resolve({
              data: [
                {
                  id: 'test-closed-new',
                  classroom_id: 'classroom-1',
                  title: 'Newest Closed',
                  status: 'closed',
                  show_results: false,
                  position: 5,
                  points_possible: 10,
                  include_in_final: true,
                  created_by: 'teacher-1',
                  created_at: '2026-03-05T00:00:00.000Z',
                  updated_at: '2026-03-05T00:00:00.000Z',
                },
                {
                  id: 'test-closed-hidden',
                  classroom_id: 'classroom-1',
                  title: 'Hidden Closed',
                  status: 'closed',
                  show_results: false,
                  position: 1,
                  points_possible: 10,
                  include_in_final: true,
                  created_by: 'teacher-1',
                  created_at: '2026-03-01T00:00:00.000Z',
                  updated_at: '2026-03-01T00:00:00.000Z',
                },
              ],
              error: null,
            })
          }),
        }
        return builder
      }

      if (table === 'test_attempts') {
        return {
          select: vi.fn(() => ({
            eq: vi.fn().mockReturnThis(),
            in: vi.fn().mockResolvedValue({
              data: [
                { test_id: 'test-closed-new', is_submitted: true, returned_at: '2026-03-06T00:00:00.000Z' },
              ],
              error: null,
            }),
          })),
        }
      }

      if (table === 'test_responses') {
        return {
          select: vi.fn(() => ({
            eq: vi.fn().mockReturnThis(),
            in: vi.fn().mockResolvedValue({ data: [], error: null }),
          })),
        }
      }

      throw new Error(`Unexpected table: ${table}`)
    })

    const response = await GET(
      new NextRequest('http://localhost:3000/api/student/tests?classroom_id=classroom-1')
    )
    const data = await response.json()

    expect(response.status).toBe(200)
    expect(orderCalls).toEqual([
      { status: 'active', column: 'position', ascending: false },
      { status: 'closed', column: 'position', ascending: false },
      { status: 'draft', column: 'id', ascending: true },
    ])
    expect((data.tests as Array<{ id: string }>).map((test) => test.id)).toEqual([
      'test-active-new',
      'test-active-old',
      'test-closed-new',
      'test-closed-hidden',
    ])
  })

  it.each([false, true])('serves Test metadata without reference documents when the test is closed or submitted (%s)', async submitted => {
    const testSelects: string[] = []
    ;(mockSupabaseClient.from as any) = vi.fn((table: string) => {
      if (table === 'tests') {
        let statusFilter: string | null = null
        const builder: any = {
          select: vi.fn((columns: string) => {
            testSelects.push(columns)
            return builder
          }),
          eq: vi.fn((column: string, value: string) => {
            if (column === 'status') statusFilter = value
            return builder
          }),
          order: vi.fn(() => builder),
          then: vi.fn((resolve: any) => {
            if (statusFilter !== 'active') {
              resolve({ data: [], error: null })
              return
            }
            resolve({
              data: [{
                id: 'test-active-unavailable',
                classroom_id: 'classroom-1',
                title: 'Visible but closed',
                status: 'active',
                show_results: false,
                position: 0,
                documents: [{
                  id: 'secret-document',
                  title: 'Exam reference',
                  source: 'text',
                  content: 'Do not expose before access opens',
                  managed_object_id: 'managed-object-secret',
                  snapshot_path: 'private/snapshot-secret.pdf',
                  snapshot_managed_object_id: 'snapshot-object-secret',
                }],
              }],
              error: null,
            })
          }),
        }
        return builder
      }

      if (table === 'test_attempts') {
        return {
          select: vi.fn(() => ({
            eq: vi.fn().mockReturnThis(),
            in: vi.fn().mockResolvedValue({ data: submitted
              ? [{ test_id: 'test-active-unavailable', is_submitted: true, returned_at: null, closed_for_grading_at: null }]
              : [], error: null }),
          })),
        }
      }

      if (table === 'test_responses') {
        return {
          select: vi.fn(() => ({
            eq: vi.fn().mockReturnThis(),
            in: vi.fn().mockResolvedValue({ data: [], error: null }),
          })),
        }
      }

      if (table === 'test_student_availability') {
        return {
          select: vi.fn(() => ({
            eq: vi.fn().mockReturnThis(),
            in: vi.fn().mockResolvedValue({
              data: [{ test_id: 'test-active-unavailable', state: submitted ? 'open' : 'closed' }],
              error: null,
            }),
          })),
        }
      }

      throw new Error(`Unexpected table: ${table}`)
    })

    const response = await GET(
      new NextRequest('http://localhost:3000/api/student/tests?classroom_id=classroom-1')
    )
    const data = await response.json()

    expect(response.status).toBe(200)
    expect(testSelects).toHaveLength(3)
    expect(testSelects[2]).toBe('id,position,title')
    expect(testSelects).not.toContain('*')
    expect(data.tests).toEqual([
      expect.objectContaining({
        id: 'test-active-unavailable',
        title: 'Visible but closed',
        student_status: submitted ? 'responded' : 'not_started',
        effective_access: submitted ? 'open' : 'closed',
        documents: [],
      }),
    ])
    expect(JSON.stringify(data)).not.toContain('secret')
  })

  it('does not treat placeholder graded rows as responded tests', async () => {
    ;(mockSupabaseClient.from as any) = vi.fn((table: string) => {
      if (table === 'tests') {
        let statusFilter: string | null = null
        const builder: any = {
          select: vi.fn(() => builder),
          eq: vi.fn((column: string, value: string) => {
            if (column === 'status') statusFilter = value
            return builder
          }),
          order: vi.fn(() => builder),
          then: vi.fn((resolve: any) => {
            if (statusFilter === 'active') {
              resolve({ data: [], error: null })
              return
            }
            resolve({
              data: [
                {
                  id: 'test-closed-placeholder',
                  classroom_id: 'classroom-1',
                  title: 'Placeholder Only',
                  status: 'closed',
                  show_results: false,
                  position: 0,
                  points_possible: 10,
                  include_in_final: true,
                  created_by: 'teacher-1',
                  created_at: '2026-02-01T00:00:00.000Z',
                  updated_at: '2026-02-01T00:00:00.000Z',
                },
              ],
              error: null,
            })
          }),
        }
        return builder
      }

      if (table === 'test_attempts') {
        return {
          select: vi.fn(() => ({
            eq: vi.fn().mockReturnThis(),
            in: vi.fn().mockResolvedValue({ data: [], error: null }),
          })),
        }
      }

      if (table === 'test_responses') {
        return {
          select: vi.fn(() => ({
            eq: vi.fn().mockReturnThis(),
            in: vi.fn().mockResolvedValue({
              data: [{ test_id: 'test-closed-placeholder', selected_option: null, response_text: '   ' }],
              error: null,
            }),
          })),
        }
      }

      throw new Error(`Unexpected table: ${table}`)
    })

    const response = await GET(
      new NextRequest('http://localhost:3000/api/student/tests?classroom_id=classroom-1')
    )
    const data = await response.json()

    expect(response.status).toBe(200)
    expect(data.tests).toHaveLength(1)
    expect(data.tests[0]).toMatchObject({
      id: 'test-closed-placeholder',
      student_status: 'not_started',
      effective_access: 'closed',
    })
  })
})

describe('student Test calendar date list payload', () => {
  beforeEach(() => vi.clearAllMocks())
  it.each([false, true])('keeps dates and codes with document opt-out %s', async omitDocuments => {
    const selected: string[] = []
    mockSupabaseClient.from = vi.fn((table: string) => {
      if (table === 'tests') {
        let status = 'active'; let columns: string[] = []
        const query: any = {
          select: vi.fn((value: string) => { selected.push(value); columns = value.split(',').map(column => column.trim()); return query }),
          eq: vi.fn((column: string, value: string) => { if (column === 'status') status = value; return query }),
          order: vi.fn(() => query),
          then: (resolve: any) => {
            const row = { id: `test-${status}`, classroom_id: 'classroom-1', title: status, status, show_results: false,
              test_date: status === 'active' ? '2026-10-20' : '2026-10-21', position: status === 'closed' ? 4 : 0, documents: [{ id: 'ref', source: 'text', title: 'Guide', content: 'detail only' }] }
            // Match PostgREST projection: an omitted select field must disappear.
            resolve({ data: [Object.fromEntries(Object.entries(row).filter(([key]) => columns.includes(key)))], error: null })
          },
        }
        return query
      }
      const query: any = { select: vi.fn(() => query), eq: vi.fn(() => query), in: vi.fn(async () => ({ data: [], error: null })) }
      return query
    })
    const response = await GET(new NextRequest('http://localhost/api/student/tests?classroom_id=classroom-1' + (omitDocuments ? '&documents=0' : '')))
    expect(response.status).toBe(200)
    const { tests } = await response.json()
    expect(tests.map((test: any) => [test.status, test.test_date])).toEqual([['active', '2026-10-20'], ['closed', '2026-10-21']])
    expect(selected).toHaveLength(3)
    expect(selected.slice(0, 2).map(fields => fields.includes('documents'))).toEqual([!omitDocuments, !omitDocuments])
    expect(tests[0].documents).toHaveLength(omitDocuments ? 0 : 1)
    expect(tests[1].documents).toEqual([])
    expect(selected[2]).toBe('id,position,title')
    expect(tests.map((test: any) => test.gradebook_code)).toEqual(['T1', 'T3'])
    expect(selected.slice(0, 2).every(columns => columns.split(',').map(column => column.trim()).includes('test_date'))).toBe(true)
  })
})
