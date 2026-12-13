import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { NextRequest } from 'next/server'
import { expectContentFreeDiagnostic, privateDiagnosticError } from '../../helpers/diagnostics'
import { GET } from '@/app/api/student/tests/[id]/history/route'
import * as serverTests from '@/lib/server/tests'

vi.mock('@/lib/supabase', () => ({
  getServiceRoleClient: vi.fn(() => mockSupabaseClient),
}))

vi.mock('@/lib/auth', () => ({
  requireAuth: vi.fn(async () => ({
    id: 'student-1',
    email: 'student1@example.com',
    role: 'student',
  })),
}))

vi.mock('@/lib/server/tests', async () => {
  const actual = await vi.importActual<any>('@/lib/server/tests')
  return {
    ...actual,
    assertStudentCanAccessTest: vi.fn(async () => ({
      ok: true,
      test: { id: 'test-1', classroom_id: 'classroom-1', status: 'active' },
    })),
    assertTeacherOwnsTest: vi.fn(async () => ({
      ok: true,
      test: { id: 'test-1', classroom_id: 'classroom-1', status: 'draft' },
    })),
    getTestStudentAvailabilityState: vi.fn(async () => ({
      state: null,
      missingTable: false,
      error: null,
    })),
  }
})

const rpc = vi.fn()
const mockSupabaseClient = { from: vi.fn(), rpc }

function mockMaybeSingle(result: { data: unknown; error: unknown }) {
  const query = {
    select: vi.fn(() => ({
      eq: vi.fn().mockReturnThis(),
      maybeSingle: vi.fn().mockResolvedValue(result),
    })),
  }
  return query
}

function mockThenableRows(result: { data: unknown; error: unknown }) {
  const chain = {
    eq: vi.fn(() => chain),
    then: vi.fn((resolve: (value: typeof result) => unknown) => resolve(result)),
  }
  return {
    select: vi.fn(() => chain),
  }
}

function mockHistoryRows(result: { data: unknown; error: unknown }) {
  return {
    select: vi.fn(() => ({
      eq: vi.fn().mockReturnThis(),
      order: vi.fn().mockResolvedValue(result),
    })),
  }
}

function mockSingle(result: { data: unknown; error: unknown }) {
  return {
    select: vi.fn(() => ({
      eq: vi.fn().mockReturnThis(),
      single: vi.fn().mockResolvedValue(result),
    })),
  }
}

describe('GET /api/student/tests/[id]/history', () => {
  afterEach(() => vi.restoreAllMocks())
  beforeEach(() => {
    vi.clearAllMocks()
    rpc.mockReturnValue({ abortSignal: async () => ({ data: { mode: 'online' }, error: null }) })
    vi.mocked(serverTests.assertStudentCanAccessTest).mockResolvedValue({
      ok: true,
      test: { id: 'test-1', classroom_id: 'classroom-1', status: 'active' },
    } as any)
    vi.mocked(serverTests.assertTeacherOwnsTest).mockResolvedValue({
      ok: true,
      test: { id: 'test-1', classroom_id: 'classroom-1', status: 'draft' },
    } as any)
    vi.mocked(serverTests.getTestStudentAvailabilityState).mockResolvedValue({
      state: null,
      missingTable: false,
      error: null,
    })
  })

  it('returns empty history when no attempt exists', async () => {
    ;(mockSupabaseClient.from as any) = vi.fn((table: string) => {
      if (table === 'test_attempts') {
        return mockMaybeSingle({ data: null, error: null })
      }
      if (table === 'test_responses') {
        return mockThenableRows({ data: [], error: null })
      }
      throw new Error(`Unexpected table: ${table}`)
    })

    const response = await GET(
      new NextRequest('http://localhost:3000/api/student/tests/test-1/history'),
      { params: Promise.resolve({ id: 'test-1' }) }
    )
    const data = await response.json()

    expect(response.status).toBe(200)
    expect(data.history).toEqual([])
    expect(data.attemptId).toBeNull()
  })

  it('does not disclose history for a submitted paper attempt', async () => {
    rpc.mockReturnValueOnce({ abortSignal: async () => ({ data: { mode: 'review' }, error: null }) })
    mockSupabaseClient.from.mockImplementation((table: string) => {
      if (table === 'test_attempts') {
        return mockMaybeSingle({ data: { id: 'attempt-1', is_submitted: true, returned_at: null }, error: null })
      }
      if (table === 'test_responses') return mockThenableRows({ data: [], error: null })
      throw new Error(`Unexpected table: ${table}`)
    })
    const response = await GET(new NextRequest('http://localhost/api/student/tests/test-1/history'), {
      params: Promise.resolve({ id: 'test-1' }),
    })
    expect(response.status).toBe(200)
    expect(await response.json()).toEqual({ history: [], attemptId: null })
    expect(rpc).toHaveBeenCalledWith('paper_test_review_v1', {
      p_actor_id: 'student-1', p_test_id: 'test-1', p_actor_mode: 'existing', p_audience: 'student',
      p_expected_attempt_id: 'attempt-1',
    })
    expect(mockSupabaseClient.from).not.toHaveBeenCalledWith('test_attempt_history')
  })

  it.each(['attempt', 'responses', 'availability', 'read'] as const)('keeps history %s failures private and fails closed', async (failure) => {
    const consoleError = vi.spyOn(console, 'error').mockImplementation(() => {})
    mockSupabaseClient.from = vi.fn((table: string) => {
      if (table === 'test_attempts') {
        return mockMaybeSingle({
          data: { id: 'attempt-1', is_submitted: true, returned_at: null, closed_for_grading_at: null },
          error: failure === 'attempt' ? privateDiagnosticError : null,
        })
      }
      if (table === 'test_responses') {
        return mockThenableRows({ data: [], error: failure === 'responses' ? privateDiagnosticError : null })
      }
      if (table === 'test_attempt_history') {
        return mockHistoryRows({ data: null, error: privateDiagnosticError })
      }
      throw new Error(`Unexpected table: ${table}`)
    })
    if (failure === 'availability') {
      vi.mocked(serverTests.getTestStudentAvailabilityState).mockResolvedValueOnce({
        state: null, missingTable: false, error: privateDiagnosticError,
      })
    }
    const response = await GET(new NextRequest('http://localhost:3000/api/student/tests/test-1/history'), {
      params: Promise.resolve({ id: 'test-1' }),
    })
    expect(response.status).toBe(500)
    await expect(response.json()).resolves.toEqual({ error: 'Failed to fetch history' })
    expectContentFreeDiagnostic(consoleError.mock.calls, `test.history_${failure}`)
    const queriedTables = mockSupabaseClient.from.mock.calls.map(([table]) => table)
    expect(queriedTables).toEqual(failure === 'attempt' ? ['test_attempts']
      : failure === 'read' ? ['test_attempts', 'test_responses', 'test_attempt_history']
        : ['test_attempts', 'test_responses'])
  })

  it('hides draft tests from student history', async () => {
    vi.mocked(serverTests.assertStudentCanAccessTest).mockResolvedValueOnce({
      ok: true,
      test: { id: 'test-1', classroom_id: 'classroom-1', status: 'draft' },
    } as any)
    ;(mockSupabaseClient.from as any) = vi.fn()

    const response = await GET(
      new NextRequest('http://localhost:3000/api/student/tests/test-1/history'),
      { params: Promise.resolve({ id: 'test-1' }) }
    )
    const data = await response.json()

    expect(response.status).toBe(404)
    expect(data.error).toBe('Test not found')
    expect(mockSupabaseClient.from).not.toHaveBeenCalled()
  })

  it('hides active tests that are closed for this student before submission', async () => {
    vi.mocked(serverTests.getTestStudentAvailabilityState).mockResolvedValueOnce({
      state: 'closed',
      missingTable: false,
      error: null,
    })
    ;(mockSupabaseClient.from as any) = vi.fn((table: string) => {
      if (table === 'test_attempts') {
        return mockMaybeSingle({
          data: {
            id: 'attempt-1',
            is_submitted: false,
            returned_at: null,
            closed_for_grading_at: null,
          },
          error: null,
        })
      }
      if (table === 'test_responses') {
        return mockThenableRows({ data: [], error: null })
      }
      throw new Error(`Unexpected table: ${table}`)
    })

    const response = await GET(
      new NextRequest('http://localhost:3000/api/student/tests/test-1/history'),
      { params: Promise.resolve({ id: 'test-1' }) }
    )
    const data = await response.json()

    expect(response.status).toBe(404)
    expect(data.error).toBe('Test not found')
  })

  it('returns history for a submitted closed test', async () => {
    vi.mocked(serverTests.assertStudentCanAccessTest).mockResolvedValueOnce({
      ok: true,
      test: { id: 'test-1', classroom_id: 'classroom-1', status: 'closed' },
    } as any)
    ;(mockSupabaseClient.from as any) = vi.fn((table: string) => {
      if (table === 'test_attempts') {
        return mockMaybeSingle({
          data: {
            id: 'attempt-1',
            is_submitted: true,
            returned_at: null,
            closed_for_grading_at: null,
          },
          error: null,
        })
      }
      if (table === 'test_responses') {
        return mockThenableRows({ data: [], error: null })
      }
      if (table === 'test_attempt_history') {
        return mockHistoryRows({
          data: [{ id: 'history-1', test_attempt_id: 'attempt-1', patch: [], snapshot: {} }],
          error: null,
        })
      }
      throw new Error(`Unexpected table: ${table}`)
    })

    const response = await GET(
      new NextRequest('http://localhost:3000/api/student/tests/test-1/history'),
      { params: Promise.resolve({ id: 'test-1' }) }
    )
    const data = await response.json()

    expect(response.status).toBe(200)
    expect(data.attemptId).toBe('attempt-1')
    expect(data.history).toHaveLength(1)
  })

  it('requires student_id for teacher requests', async () => {
    const { requireAuth } = await import('@/lib/auth')
    ;(requireAuth as any).mockResolvedValueOnce({
      id: 'teacher-1',
      email: 'teacher@example.com',
      role: 'teacher',
    })

    const response = await GET(
      new NextRequest('http://localhost:3000/api/student/tests/test-1/history'),
      { params: Promise.resolve({ id: 'test-1' }) }
    )
    const data = await response.json()

    expect(response.status).toBe(400)
    expect(data.error).toBe('student_id is required')
  })

  it('blocks teacher history reads for tests they do not own', async () => {
    const { requireAuth } = await import('@/lib/auth')
    ;(requireAuth as any).mockResolvedValueOnce({
      id: 'teacher-2',
      email: 'teacher2@example.com',
      role: 'teacher',
    })
    vi.mocked(serverTests.assertTeacherOwnsTest).mockResolvedValueOnce({
      ok: false,
      status: 403,
      error: 'Forbidden',
    } as any)
    ;(mockSupabaseClient.from as any) = vi.fn()

    const response = await GET(
      new NextRequest('http://localhost:3000/api/student/tests/test-1/history?student_id=student-1'),
      { params: Promise.resolve({ id: 'test-1' }) }
    )
    const data = await response.json()

    expect(response.status).toBe(403)
    expect(data.error).toBe('Forbidden')
    expect(mockSupabaseClient.from).not.toHaveBeenCalled()
  })

  it('blocks teacher history reads for students outside the test classroom', async () => {
    const { requireAuth } = await import('@/lib/auth')
    ;(requireAuth as any).mockResolvedValueOnce({
      id: 'teacher-1',
      email: 'teacher@example.com',
      role: 'teacher',
    })
    ;(mockSupabaseClient.from as any) = vi.fn((table: string) => {
      if (table === 'classroom_enrollments') {
        return mockSingle({ data: null, error: null })
      }
      throw new Error(`Unexpected table: ${table}`)
    })

    const response = await GET(
      new NextRequest('http://localhost:3000/api/student/tests/test-1/history?student_id=student-2'),
      { params: Promise.resolve({ id: 'test-1' }) }
    )
    const data = await response.json()

    expect(response.status).toBe(403)
    expect(data.error).toBe('Not enrolled in this classroom')
    expect(mockSupabaseClient.from).toHaveBeenCalledTimes(1)
    expect(mockSupabaseClient.from).toHaveBeenCalledWith('classroom_enrollments')
  })

  it('keeps teacher-owned history access independent from student availability state', async () => {
    const { requireAuth } = await import('@/lib/auth')
    ;(requireAuth as any).mockResolvedValueOnce({
      id: 'teacher-1',
      email: 'teacher@example.com',
      role: 'teacher',
    })
    ;(mockSupabaseClient.from as any) = vi.fn((table: string) => {
      if (table === 'classroom_enrollments') {
        return mockSingle({ data: { id: 'enrollment-1' }, error: null })
      }
      if (table === 'test_attempts') {
        return mockMaybeSingle({
          data: {
            id: 'attempt-1',
            is_submitted: false,
            returned_at: null,
            closed_for_grading_at: null,
          },
          error: null,
        })
      }
      if (table === 'test_attempt_history') {
        return mockHistoryRows({
          data: [{ id: 'history-1', test_attempt_id: 'attempt-1', patch: [], snapshot: {} }],
          error: null,
        })
      }
      throw new Error(`Unexpected table: ${table}`)
    })

    const response = await GET(
      new NextRequest('http://localhost:3000/api/student/tests/test-1/history?student_id=student-1'),
      { params: Promise.resolve({ id: 'test-1' }) }
    )
    const data = await response.json()

    expect(response.status).toBe(200)
    expect(data.attemptId).toBe('attempt-1')
    expect(serverTests.getTestStudentAvailabilityState).not.toHaveBeenCalled()
  })
})
