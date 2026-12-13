import { beforeEach, describe, expect, it, vi } from 'vitest'
import { NextRequest } from 'next/server'
import { GET } from '@/app/api/student/tests/[id]/route'
import { assertStudentCanAccessTest } from '@/lib/server/tests'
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

vi.mock('@/lib/server/tests', async () => {
  const actual = await vi.importActual<any>('@/lib/server/tests')
  return {
    ...actual,
    isMissingTestAttemptReturnColumnsError: vi.fn((error: { code?: string; message?: string } | null | undefined) => {
      if (!error) return false
      const message = (error.message || '').toLowerCase()
      return error.code === 'PGRST204' && message.includes('returned_at')
    }),
    assertStudentCanAccessTest: vi.fn(async () => ({
      ok: true,
      test: {
        id: 'test-1',
        classroom_id: 'classroom-1',
        title: 'Unit Test',
        status: 'active',
        show_results: false,
        position: 0,
        created_at: '2026-01-01T00:00:00.000Z',
        updated_at: '2026-01-01T00:00:00.000Z',
      },
    })),
  }
})

const rpc = vi.fn()
const mockSupabaseClient = { from: vi.fn(), rpc }

describe('GET /api/student/tests/[id]', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    rpc.mockReturnValue({ abortSignal: async () => ({ data: { mode: 'online' }, error: null }) })
  })

  it.each(['marks', 'review', 'replaced'])('protects a loaded paper attempt when the review policy is %s', async mode => {
    let detailResponseRead = false
    rpc.mockImplementationOnce((_name, args) => ({ abortSignal: async () => {
      if (mode === 'replaced' && detailResponseRead && args.p_expected_attempt_id === 'attempt-1') {
        return { data: null, error: { code: 'PT409' } }
      }
      return { data: { mode: detailResponseRead && mode !== 'replaced' ? mode : 'online' }, error: null }
    } }))
    mockSupabaseClient.from.mockImplementation((table: string) => {
      const query = { eq: vi.fn().mockReturnThis() }
      if (table === 'test_attempts') {
        return { select: () => ({ ...query, maybeSingle: async () => ({ data: {
          id: 'attempt-1', responses: { q: { response_text: 'Paper transcription' } }, is_submitted: true,
          returned_at: null, closed_for_grading_at: null, draft_revision: 7,
        }, error: null }) }) }
      }
      if (table === 'test_responses') {
        return { select: (columns: string) => ({ ...query, then: (resolve: (value: unknown) => void) => {
          detailResponseRead ||= columns.includes('question_id')
          resolve({ data: [{ question_id: 'question-1', response_text: 'Paper transcription' }], error: null })
        } }) }
      }
      if (table === 'test_questions' || table === 'test_focus_events') {
        return { select: () => ({ ...query, order: async () => ({ data: [], error: null }) }) }
      }
      throw new Error(`Unexpected table: ${table}`)
    })
    const response = await GET(new NextRequest('http://localhost/api/student/tests/test-1'), {
      params: Promise.resolve({ id: 'test-1' }),
    })
    const result = await response.json()
    if (mode === 'replaced') {
      expect(response.status).toBe(409)
      expect(result).toEqual({ error: 'Test access changed; reload and retry' })
    } else {
      expect(response.status).toBe(200)
      expect(result).toMatchObject({
        test: { documents: [], returned_at: null, student_status: 'responded' },
        questions: [], student_responses: {}, draft_revision: null,
      })
    }
    expect(detailResponseRead).toBe(true)
    expect(rpc).toHaveBeenCalledExactlyOnceWith('paper_test_review_v1', {
      p_actor_id: 'student-1', p_test_id: 'test-1', p_actor_mode: 'existing', p_audience: 'student',
      p_expected_attempt_id: 'attempt-1',
    })
  })

  it.each(['retained', 'deleted', 'replaced'])('checks the response identity when no attempt was loaded and work was %s', async change => {
    let checked = false
    rpc.mockImplementationOnce(() => ({ abortSignal: async () => {
      checked = true
      return { data: { mode: 'online' }, error: null }
    } }))
    mockSupabaseClient.from.mockImplementation((table: string) => {
      const query = { eq: vi.fn().mockReturnThis() }
      if (table === 'test_attempts') return { select: () => ({ ...query, maybeSingle: async () => ({ data: null, error: null }) }) }
      if (table === 'test_responses') {
        return { select: () => ({ ...query, then: (resolve: (value: unknown) => void) => {
          const id = checked && change === 'replaced' ? 'new' : 'original'
          const data = checked && change === 'deleted' ? [] : [{ id, question_id: 'q', response_text: 'Private answer' }]
          resolve({ data, error: null })
        } }) }
      }
      if (table === 'test_questions' || table === 'test_focus_events') {
        return { select: () => ({ ...query, order: async () => ({ data: [], error: null }) }) }
      }
      throw new Error(`Unexpected table: ${table}`)
    })
    const response = await GET(new NextRequest('http://localhost/api/student/tests/test-1'), {
      params: Promise.resolve({ id: 'test-1' }),
    })
    expect(checked).toBe(true)
    expect(response.status).toBe(change === 'retained' ? 200 : 409)
    if (change === 'retained') expect(await response.json()).toMatchObject({ student_responses: { q: { response_text: 'Private answer' } } })
    else expect(await response.json()).toEqual({ error: 'Test access changed; reload and retry' })
  })

  it('returns 500 when checking submitted test responses fails', async () => {
    const log = vi.spyOn(console, 'error').mockImplementation(() => {})
    ;(mockSupabaseClient.from as any) = vi.fn((table: string) => {
      if (table === 'test_attempts') {
        return {
          select: vi.fn(() => ({
            eq: vi.fn().mockReturnThis(),
            maybeSingle: vi.fn().mockResolvedValue({ data: null, error: null }),
          })),
        }
      }
      if (table === 'test_responses') {
        return {
          select: vi.fn(() => ({
            eq: vi.fn().mockReturnThis(),
            then: vi.fn((resolve: any) => resolve({
              data: null,
              error: privateDiagnosticError,
            })),
          })),
        }
      }
      throw new Error(`Unexpected table: ${table}`)
    })

    const response = await GET(
      new NextRequest('http://localhost:3000/api/student/tests/test-1'),
      { params: Promise.resolve({ id: 'test-1' }) }
    )
    const data = await response.json()

    expect(response.status).toBe(500)
    expect(data.error).toBe('Failed to fetch test progress')
    expectContentFreeDiagnostic(log.mock.calls, 'test.student_detail_responses')
    log.mockRestore()
  })

  it('returns 500 when loading submitted response details fails', async () => {
    let responseReadCount = 0

    ;(mockSupabaseClient.from as any) = vi.fn((table: string) => {
      if (table === 'test_attempts') {
        return {
          select: vi.fn(() => ({
            eq: vi.fn().mockReturnThis(),
            maybeSingle: vi.fn().mockResolvedValue({
              data: { id: 'attempt-1', responses: {}, is_submitted: true, draft_revision: 7 },
              error: null,
            }),
          })),
        }
      }
      if (table === 'test_responses') {
        responseReadCount += 1
        if (responseReadCount === 1) {
          return {
            select: vi.fn(() => ({
              eq: vi.fn().mockReturnThis(),
              then: vi.fn((resolve: any) =>
                resolve({
                  data: [{ selected_option: 0, response_text: null }],
                  error: null,
                })
              ),
            })),
          }
        }
        return {
          select: vi.fn(() => ({
            eq: vi.fn().mockReturnThis(),
            then: vi.fn((resolve: any) =>
              resolve({ data: null, error: { message: 'Database error' } })
            ),
          })),
        }
      }
      if (table === 'test_questions') {
        return {
          select: vi.fn(() => ({
            eq: vi.fn().mockReturnThis(),
            order: vi.fn().mockResolvedValue({ data: [], error: null }),
          })),
        }
      }
      throw new Error(`Unexpected table: ${table}`)
    })

    const response = await GET(
      new NextRequest('http://localhost:3000/api/student/tests/test-1'),
      { params: Promise.resolve({ id: 'test-1' }) }
    )
    const data = await response.json()

    expect(response.status).toBe(500)
    expect(data.error).toBe('Failed to fetch test progress')
  })

  it('falls back when test_attempts return columns are missing', async () => {
    let questionSelectColumns = ''
    let focusSelectColumns = ''
    ;(mockSupabaseClient.from as any) = vi.fn((table: string) => {
      if (table === 'test_attempts') {
        return {
          select: vi.fn((columns: string) => ({
            eq: vi.fn().mockReturnThis(),
            maybeSingle: vi.fn().mockResolvedValue(
              columns.includes('returned_at')
                ? {
                    data: null,
                    error: {
                      code: 'PGRST204',
                      message: "Could not find column 'returned_at'",
                    },
                  }
                : {
                    data: {
                      id: 'attempt-1',
                      responses: {},
                      is_submitted: true,
      draft_revision: 7,
                    },
                    error: null,
                  }
            ),
          })),
        }
      }
      if (table === 'test_responses') {
        return {
          select: vi.fn((columns: string) => ({
            eq: vi.fn().mockReturnThis(),
            then: vi.fn((resolve: any) =>
              resolve(
                columns.includes('question_id')
                  ? { data: [], error: null }
                  : { data: [], error: null }
              )
            ),
          })),
        }
      }
      if (table === 'test_questions') {
        return {
          select: vi.fn((columns: string) => {
            questionSelectColumns = columns
            return ({
            eq: vi.fn().mockReturnThis(),
            order: vi.fn().mockResolvedValue({
              data: [
                {
                  id: 'question-1',
                  test_id: 'test-1',
                  question_type: 'multiple_choice',
                  question_text: 'Q1',
                  options: ['A', 'B'],
                  points: 1,
                  response_max_chars: 5000,
                  response_monospace: false,
                  position: 0,
                  created_at: '2026-01-01T00:00:00.000Z',
                  updated_at: '2026-01-01T00:00:00.000Z',
                },
              ],
              error: null,
            }),
          })}),
        }
      }
      if (table === 'test_focus_events') {
        return {
          select: vi.fn((columns: string) => {
            focusSelectColumns = columns
            return ({
            eq: vi.fn().mockReturnThis(),
            order: vi.fn().mockResolvedValue({
              data: [
                {
                  event_type: 'away_start',
                  session_id: 'session-1',
                  occurred_at: '2026-01-01T00:00:00.000Z',
                  metadata: {
                    detector_version: 2,
                    incident_id: 'incident-1',
                    client_event_id: 'event-1',
                    client_occurred_at: '2026-01-01T00:00:00.000Z',
                  },
                },
                {
                  event_type: 'window_unmaximize_attempt',
                  session_id: 'session-1',
                  occurred_at: '2026-01-01T00:00:00.200Z',
                  metadata: {
                    detector_version: 2,
                    incident_id: 'incident-1',
                    client_event_id: 'event-2',
                    client_occurred_at: '2026-01-01T00:00:00.200Z',
                  },
                },
              ],
              error: null,
            }),
          })}),
        }
      }
      throw new Error(`Unexpected table: ${table}`)
    })

    const response = await GET(
      new NextRequest('http://localhost:3000/api/student/tests/test-1'),
      { params: Promise.resolve({ id: 'test-1' }) }
    )
    const data = await response.json()

    expect(response.status).toBe(200)
    expect(data).not.toHaveProperty('quiz')
    expect(data.test.id).toBe('test-1')
    expect(data.test.returned_at).toBeNull()
    expect(questionSelectColumns).not.toContain('correct_option')
    expect(questionSelectColumns).not.toContain('answer_key')
    expect(focusSelectColumns).toContain('session_id')
    expect(focusSelectColumns).toContain('metadata')
    expect(data.focus_summary.exit_count).toBe(1)
    expect(data.focus_summary.away_count).toBe(1)
    expect(data.focus_summary.window_unmaximize_attempts).toBe(1)
    expect(data.questions[0].correct_option).toBeUndefined()
    expect(data.questions[0].answer_key).toBeUndefined()
  })

  it('returns student_status=responded when closed test is submitted but not returned', async () => {
    const serverTests = await import('@/lib/server/tests')
    vi.mocked(serverTests.assertStudentCanAccessTest).mockResolvedValueOnce({
      ok: true,
      test: {
        id: 'test-1',
        classroom_id: 'classroom-1',
        title: 'Unit Test',
        status: 'closed',
        show_results: false,
        position: 0,
        created_at: '2026-01-01T00:00:00.000Z',
        updated_at: '2026-01-01T00:00:00.000Z',
      },
    } as any)

    ;(mockSupabaseClient.from as any) = vi.fn((table: string) => {
      if (table === 'test_attempts') {
        return {
          select: vi.fn(() => ({
            eq: vi.fn().mockReturnThis(),
            maybeSingle: vi.fn().mockResolvedValue({
              data: { id: 'attempt-1', responses: {}, is_submitted: true,
      draft_revision: 7, returned_at: null },
              error: null,
            }),
          })),
        }
      }
      if (table === 'test_responses') {
        return {
          select: vi.fn(() => ({
            eq: vi.fn().mockReturnThis(),
            then: vi.fn((resolve: any) =>
              resolve({ data: [], error: null })
            ),
          })),
        }
      }
      if (table === 'test_questions') {
        return {
          select: vi.fn(() => ({
            eq: vi.fn().mockReturnThis(),
            order: vi.fn().mockResolvedValue({ data: [], error: null }),
          })),
        }
      }
      if (table === 'test_focus_events') {
        return {
          select: vi.fn(() => ({
            eq: vi.fn().mockReturnThis(),
            order: vi.fn().mockResolvedValue({ data: [], error: null }),
          })),
        }
      }
      throw new Error(`Unexpected table: ${table}`)
    })

    const response = await GET(
      new NextRequest('http://localhost:3000/api/student/tests/test-1'),
      { params: Promise.resolve({ id: 'test-1' }) }
    )
    const data = await response.json()

    expect(response.status).toBe(200)
    expect(data.student_status).toBe('responded')
    expect(data.test.student_status).toBe('responded')
  })

  it('returns student_status=can_view_results when closed test has been returned', async () => {
    const serverTests = await import('@/lib/server/tests')
    vi.mocked(serverTests.assertStudentCanAccessTest).mockResolvedValueOnce({
      ok: true,
      test: {
        id: 'test-1',
        classroom_id: 'classroom-1',
        title: 'Unit Test',
        status: 'closed',
        show_results: false,
        position: 0,
        created_at: '2026-01-01T00:00:00.000Z',
        updated_at: '2026-01-01T00:00:00.000Z',
      },
    } as any)

    ;(mockSupabaseClient.from as any) = vi.fn((table: string) => {
      if (table === 'test_attempts') {
        return {
          select: vi.fn(() => ({
            eq: vi.fn().mockReturnThis(),
            maybeSingle: vi.fn().mockResolvedValue({
              data: {
                id: 'attempt-1',
                responses: {},
                is_submitted: true,
      draft_revision: 7,
                returned_at: '2026-03-05T12:00:00.000Z',
              },
              error: null,
            }),
          })),
        }
      }
      if (table === 'test_responses') {
        return {
          select: vi.fn(() => ({
            eq: vi.fn().mockReturnThis(),
            then: vi.fn((resolve: any) =>
              resolve({ data: [], error: null })
            ),
          })),
        }
      }
      if (table === 'test_questions') {
        return {
          select: vi.fn(() => ({
            eq: vi.fn().mockReturnThis(),
            order: vi.fn().mockResolvedValue({ data: [], error: null }),
          })),
        }
      }
      if (table === 'test_focus_events') {
        return {
          select: vi.fn(() => ({
            eq: vi.fn().mockReturnThis(),
            order: vi.fn().mockResolvedValue({ data: [], error: null }),
          })),
        }
      }
      throw new Error(`Unexpected table: ${table}`)
    })

    const response = await GET(
      new NextRequest('http://localhost:3000/api/student/tests/test-1'),
      { params: Promise.resolve({ id: 'test-1' }) }
    )
    const data = await response.json()

    expect(response.status).toBe(200)
    expect(data.student_status).toBe('can_view_results')
    expect(data.test.student_status).toBe('can_view_results')
  })

  it('does not expose closed test when only placeholder graded rows exist', async () => {
    const serverTests = await import('@/lib/server/tests')
    vi.mocked(serverTests.assertStudentCanAccessTest).mockResolvedValueOnce({
      ok: true,
      test: {
        id: 'test-1',
        classroom_id: 'classroom-1',
        title: 'Unit Test',
        status: 'closed',
        show_results: false,
        position: 0,
        created_at: '2026-01-01T00:00:00.000Z',
        updated_at: '2026-01-01T00:00:00.000Z',
      },
    } as any)

    ;(mockSupabaseClient.from as any) = vi.fn((table: string) => {
      if (table === 'test_attempts') {
        return {
          select: vi.fn(() => ({
            eq: vi.fn().mockReturnThis(),
            maybeSingle: vi.fn().mockResolvedValue({
              data: null,
              error: null,
            }),
          })),
        }
      }
      if (table === 'test_responses') {
        return {
          select: vi.fn(() => ({
            eq: vi.fn().mockReturnThis(),
            then: vi.fn((resolve: any) =>
              resolve({
                data: [{ selected_option: null, response_text: '   ' }],
                error: null,
              })
            ),
          })),
        }
      }
      throw new Error(`Unexpected table: ${table}`)
    })

    const response = await GET(
      new NextRequest('http://localhost:3000/api/student/tests/test-1'),
      { params: Promise.resolve({ id: 'test-1' }) }
    )
    const data = await response.json()

    expect(response.status).toBe(404)
    expect(data.error).toBe('Test not found')
  })
})

 it('fails closed when migration 244 revision column is unavailable', async () => {
  mockSupabaseClient.from.mockImplementation(() => ({ select: () => ({ eq: vi.fn().mockReturnThis(), maybeSingle: async () => ({ data: null, error: { code: '42703', message: 'column draft_revision does not exist' } }) }) }))
  const response = await GET(new NextRequest('http://localhost/api/student/tests/test-1'), { params: Promise.resolve({ id: 'test-1' }) })
  expect(response.status).toBe(503)
  expect(await response.json()).toEqual({ error: 'Test lifecycle migration 244 is required' })
})

describe('student Test calendar date detail payload', () => {
  beforeEach(() => vi.clearAllMocks())
  it.each(['2026-10-20', null])('preserves date metadata %s without changing participation access', async test_date => {
    vi.mocked(assertStudentCanAccessTest).mockResolvedValueOnce({ ok: true, test: {
      id: 'test-1', classroom_id: 'classroom-1', title: 'Unit Test', status: 'active', test_date,
      show_results: false, position: 0, created_at: '2026-10-01T00:00:00Z', updated_at: '2026-10-01T00:00:00Z', documents: [],
    } as any })
    mockSupabaseClient.from = vi.fn(() => {
      const query: any = { select: vi.fn(() => query), eq: vi.fn(() => query), in: vi.fn(() => query),
        maybeSingle: vi.fn(async () => ({ data: null, error: null })),
        order: vi.fn(async () => ({ data: [], error: null })),
        then: (resolve: any) => resolve({ data: [], error: null }),
      }
      return query
    })
    const response = await GET(new NextRequest('http://localhost/api/student/tests/test-1'), { params: Promise.resolve({ id: 'test-1' }) })
    expect(response.status).toBe(200)
    const payload = await response.json()
    expect(payload.test.test_date).toBe(test_date)
    expect(payload.test.status).toBe('active')
  })
})
