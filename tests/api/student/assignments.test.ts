/**
 * API tests for GET /api/student/assignments
 * Tests listing assignments with status for enrolled students
 */

import { describe, it, expect, vi, beforeEach } from 'vitest'
import { GET } from '@/app/api/student/assignments/route'
import { NextRequest } from 'next/server'
import { mockAuthenticationError } from '../setup'

vi.mock('@/lib/supabase', () => ({
  getServiceRoleClient: vi.fn(() => mockSupabaseClient),
}))

vi.mock('@/lib/auth', () => ({
  requireRole: vi.fn(async (role: string) => {
    if (role === 'student') {
      return { id: 'student-1', email: 'test@student.com', role: 'student' }
    }
    throw new Error('Unauthorized')
  }),
}))
vi.mock('@/lib/server/classrooms', () => ({
  assertStudentCanAccessClassroom: vi.fn(async () => ({
    ok: true,
    classroom: { id: 'classroom-1', archived_at: null },
  })),
}))

vi.mock('@/lib/assignments', async () => {
  const actual = await vi.importActual<any>('@/lib/assignments')
  return {
    ...actual,
    calculateAssignmentStatus: vi.fn((assignment, doc) => {
      if (doc?.is_submitted) return 'submitted'
      if (doc) return 'in-progress'
      return 'not-started'
    }),
    calculateStudentAssignmentStatus: vi.fn((assignment, doc) => {
      if (doc?.returned_at) return 'returned'
      if (doc?.is_submitted) return 'submitted_on_time'
      if (doc) return 'in_progress'
      return 'not_started'
    }),
    isAssignmentVisibleToStudents: vi.fn((assignment) => (
      !assignment.is_draft &&
      (!assignment.released_at || new Date(assignment.released_at).getTime() <= Date.now())
    )),
  }
})

const mockSupabaseClient = { from: vi.fn() }

function withDraftOrder(from: (table: string) => any) {
  return (table: string) => {
    const query = from(table)
    if (table !== 'assignments') return query
    return {
      select: (fields: string) => fields === 'id,position,title'
        ? { eq: () => ({ eq: () => ({ data: [{ id: 'draft', position: 0, title: 'Hidden' }], error: null }) }) }
        : query.select(fields),
    }
  }
}

describe('GET /api/student/assignments', () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  it('projects calendar rows without reading student work or exposing instructions', async () => {
    const item = { id: 'item-1', title: 'Essay', due_at: '2026-11-05T00:00:00Z', is_draft: false }
    const data = [{ ...item, description: 'not for the calendar', released_at: null },
      { ...item, id: 'draft', is_draft: true, released_at: null, updated_at: '2026-11-01T00:00:00Z' },
      { ...item, id: 'later', released_at: '2099-01-01T00:00:00Z' }]
    const chain: any = { select: vi.fn(() => chain), eq: () => chain, order: () => chain,
      then: (resolve: (value: unknown) => void) => resolve({ data, error: null }) }
    mockSupabaseClient.from.mockReturnValueOnce(chain)
    const response = await GET(new NextRequest('http://localhost/api/student/assignments?classroom_id=c1&calendar=1'))
    expect(response.status).toBe(200)
    expect((await response.json()).assignments).toEqual([item])
    expect(mockSupabaseClient.from).toHaveBeenCalledTimes(1)
    expect(chain.select.mock.calls[0][0]).not.toMatch(/[*]|description|instructions/)
  })

  describe('authorization', () => {
    it('should return 401 when user is not authenticated', async () => {
      const { requireRole } = await import('@/lib/auth')
      ;(requireRole as any).mockRejectedValueOnce(mockAuthenticationError())

      const request = new NextRequest('http://localhost:3000/api/student/assignments?classroom_id=classroom-1')

      const response = await GET(request)
      const data = await response.json()

      expect(response.status).toBe(401)
      expect(data.error).toBe('Unauthorized')
    })
  })

  describe('validation', () => {
    it('should return 400 when classroom_id is missing', async () => {
      const request = new NextRequest('http://localhost:3000/api/student/assignments')

      const response = await GET(request)
      const data = await response.json()

      expect(response.status).toBe(400)
      expect(data.error).toBe('classroom_id is required')
    })
  })

  describe('enrollment verification', () => {
    it('should return 403 when student is not enrolled', async () => {
      const { assertStudentCanAccessClassroom } = await import('@/lib/server/classrooms')
      ;(assertStudentCanAccessClassroom as any).mockResolvedValueOnce({
        ok: false,
        status: 403,
        error: 'Not enrolled in this classroom',
      })

      const request = new NextRequest('http://localhost:3000/api/student/assignments?classroom_id=classroom-999')

      const response = await GET(request)
      const data = await response.json()

      expect(response.status).toBe(403)
      expect(data.error).toBe('Not enrolled in this classroom')
    })
  })

  describe('draft filtering', () => {
    it('should filter out draft assignments from student view', async () => {
      // The student API should only return released assignments (is_draft = false)
      // This test verifies the .eq('is_draft', false) filter is applied
      const mockEq = vi.fn()
        .mockImplementationOnce(() => ({ // .eq('classroom_id', ...)
          eq: vi.fn(() => ({ // .eq('is_draft', false)
            order: vi.fn().mockResolvedValue({
              data: [
                { id: 'assignment-1', title: 'Released Assignment', is_draft: false, position: 1 },
              ],
              error: null,
            }),
          })),
        }))

      const mockFrom = vi.fn((table: string) => {
        if (table === 'classroom_enrollments') {
          return {
            select: vi.fn(() => ({
              eq: vi.fn().mockReturnThis(),
              single: vi.fn().mockResolvedValue({
                data: { id: 'enrollment-1' },
                error: null,
              }),
            })),
          }
        } else if (table === 'assignments') {
          return {
            select: vi.fn(() => ({
              eq: mockEq,
            })),
          }
        } else if (table === 'assignment_docs') {
          return {
            select: vi.fn(() => ({
              eq: vi.fn(() => ({
                in: vi.fn().mockResolvedValue({
                  data: [],
                  error: null,
                }),
              })),
            })),
          }
        }
      })
      ;(mockSupabaseClient.from as any) = withDraftOrder(mockFrom)

      const request = new NextRequest('http://localhost:3000/api/student/assignments?classroom_id=classroom-1')

      const response = await GET(request)
      const data = await response.json()

      expect(response.status).toBe(200)
      expect(data.assignments[0].gradebook_code).toBe('A2')
      expect(JSON.stringify(data)).not.toContain('Hidden')
      // Verify that the query filters by is_draft = false
      expect(mockEq).toHaveBeenCalledWith('classroom_id', 'classroom-1')
    })
  })

  describe('fetching assignments', () => {
    it('should return empty array when no assignments exist', async () => {
      const mockFrom = vi.fn((table: string) => {
        if (table === 'classroom_enrollments') {
          return {
            select: vi.fn(() => ({
              eq: vi.fn().mockReturnThis(),
              single: vi.fn().mockResolvedValue({
                data: { id: 'enrollment-1' },
                error: null,
              }),
            })),
          }
        } else if (table === 'assignments') {
          return {
            select: vi.fn(() => ({
              eq: vi.fn(() => ({
                eq: vi.fn(() => ({  // Added for is_draft filter
                  order: vi.fn().mockResolvedValue({
                    data: [],
                    error: null,
                  }),
                })),
              })),
            })),
          }
        } else if (table === 'assignment_docs') {
          return {
            select: vi.fn(() => ({
              eq: vi.fn(() => ({
                in: vi.fn().mockResolvedValue({
                  data: [],
                  error: null,
                }),
              })),
            })),
          }
        }
      })
      ;(mockSupabaseClient.from as any) = withDraftOrder(mockFrom)

      const request = new NextRequest('http://localhost:3000/api/student/assignments?classroom_id=classroom-1')

      const response = await GET(request)
      const data = await response.json()

      expect(response.status).toBe(200)
      expect(data.assignments).toEqual([])
    })

    it('should return assignments with status', async () => {
      const mockFrom = vi.fn((table: string) => {
        if (table === 'classroom_enrollments') {
          return {
            select: vi.fn(() => ({
              eq: vi.fn().mockReturnThis(),
              single: vi.fn().mockResolvedValue({
                data: { id: 'enrollment-1' },
                error: null,
              }),
            })),
          }
        } else if (table === 'assignments') {
          return {
            select: vi.fn(() => ({
              eq: vi.fn(() => ({
                eq: vi.fn(() => ({  // Added for is_draft filter
                  order: vi.fn().mockResolvedValue({
                    data: [
                      {
                        id: 'assignment-1',
                        classroom_id: 'classroom-1',
                        title: 'Essay 1',
                        due_at: '2024-10-20T23:59:59-04:00',
                      },
                      {
                        id: 'assignment-2',
                        classroom_id: 'classroom-1',
                        title: 'Essay 2',
                        due_at: '2024-10-25T23:59:59-04:00',
                      },
                    ],
                    error: null,
                  }),
                })),
              })),
            })),
          }
        } else if (table === 'assignment_docs') {
          return {
            select: vi.fn(() => ({
              eq: vi.fn(() => ({
                in: vi.fn().mockResolvedValue({
                  data: [
                    {
                      id: 'doc-1',
                      assignment_id: 'assignment-1',
                      student_id: 'student-1',
                      is_submitted: true,
                    },
                  ],
                  error: null,
                }),
              })),
            })),
          }
        }
      })
      ;(mockSupabaseClient.from as any) = withDraftOrder(mockFrom)

      const request = new NextRequest('http://localhost:3000/api/student/assignments?classroom_id=classroom-1')

      const response = await GET(request)
      const data = await response.json()

      expect(response.status).toBe(200)
      expect(data.assignments).toHaveLength(2)
      expect(data.assignments[0]).toHaveProperty('status')
      expect(data.assignments[0]).toHaveProperty('doc')
    })

    it('should calculate status using calculateStudentAssignmentStatus', async () => {
      const { calculateStudentAssignmentStatus } = await import('@/lib/assignments')

      const mockFrom = vi.fn((table: string) => {
        if (table === 'classroom_enrollments') {
          return {
            select: vi.fn(() => ({
              eq: vi.fn().mockReturnThis(),
              single: vi.fn().mockResolvedValue({
                data: { id: 'enrollment-1' },
                error: null,
              }),
            })),
          }
        } else if (table === 'assignments') {
          return {
            select: vi.fn(() => ({
              eq: vi.fn(() => ({
                eq: vi.fn(() => ({  // Added for is_draft filter
                  order: vi.fn().mockResolvedValue({
                    data: [{ id: 'assignment-1', title: 'Test' }],
                    error: null,
                  }),
                })),
              })),
            })),
          }
        } else if (table === 'assignment_docs') {
          return {
            select: vi.fn(() => ({
              eq: vi.fn(() => ({
                in: vi.fn().mockResolvedValue({
                  data: [],
                  error: null,
                }),
              })),
            })),
          }
        }
      })
      ;(mockSupabaseClient.from as any) = withDraftOrder(mockFrom)

      const request = new NextRequest('http://localhost:3000/api/student/assignments?classroom_id=classroom-1')

      await GET(request)

      expect(calculateStudentAssignmentStatus).toHaveBeenCalled()
    })

    it('should order assignments by due_at ascending', async () => {
      const mockOrder = vi.fn().mockResolvedValue({ data: [], error: null })
      const mockFrom = vi.fn((table: string) => {
        if (table === 'classroom_enrollments') {
          return {
            select: vi.fn(() => ({
              eq: vi.fn().mockReturnThis(),
              single: vi.fn().mockResolvedValue({
                data: { id: 'enrollment-1' },
                error: null,
              }),
            })),
          }
        } else if (table === 'assignments') {
          return {
            select: vi.fn(() => ({
              eq: vi.fn(() => ({
                eq: vi.fn(() => ({  // Added for is_draft filter
                  order: mockOrder,
                })),
              })),
            })),
          }
        } else if (table === 'assignment_docs') {
          return {
            select: vi.fn(() => ({
              eq: vi.fn(() => ({
                in: vi.fn().mockResolvedValue({ data: [], error: null }),
              })),
            })),
          }
        }
      })
      ;(mockSupabaseClient.from as any) = withDraftOrder(mockFrom)

      const request = new NextRequest('http://localhost:3000/api/student/assignments?classroom_id=classroom-1')

      await GET(request)

      expect(mockOrder).toHaveBeenCalledWith('due_at', { ascending: true })
    })

    it('should include doc in response when exists', async () => {
      const mockFrom = vi.fn((table: string) => {
        if (table === 'classroom_enrollments') {
          return {
            select: vi.fn(() => ({
              eq: vi.fn().mockReturnThis(),
              single: vi.fn().mockResolvedValue({
                data: { id: 'enrollment-1' },
                error: null,
              }),
            })),
          }
        } else if (table === 'assignments') {
          return {
            select: vi.fn(() => ({
              eq: vi.fn(() => ({
                eq: vi.fn(() => ({  // Added for is_draft filter
                  order: vi.fn().mockResolvedValue({
                    data: [{ id: 'assignment-1', title: 'Test' }],
                    error: null,
                  }),
                })),
              })),
            })),
          }
        } else if (table === 'assignment_docs') {
          return {
            select: vi.fn(() => ({
              eq: vi.fn(() => ({
                in: vi.fn().mockResolvedValue({
                  data: [{ id: 'doc-1', assignment_id: 'assignment-1' }],
                  error: null,
                }),
              })),
            })),
          }
        }
      })
      ;(mockSupabaseClient.from as any) = withDraftOrder(mockFrom)

      const request = new NextRequest('http://localhost:3000/api/student/assignments?classroom_id=classroom-1')

      const response = await GET(request)
      const data = await response.json()

      expect(data.assignments[0].doc).not.toBeNull()
      expect(data.assignments[0].doc.id).toBe('doc-1')
    })

    it('should sanitize returned docs before sending them to students', async () => {
      const mockFrom = vi.fn((table: string) => {
        if (table === 'classroom_enrollments') {
          return {
            select: vi.fn(() => ({
              eq: vi.fn().mockReturnThis(),
              single: vi.fn().mockResolvedValue({
                data: { id: 'enrollment-1' },
                error: null,
              }),
            })),
          }
        } else if (table === 'assignments') {
          return {
            select: vi.fn(() => ({
              eq: vi.fn(() => ({
                eq: vi.fn(() => ({
                  order: vi.fn().mockResolvedValue({
                    data: [{ id: 'assignment-1', title: 'Test' }],
                    error: null,
                  }),
                })),
              })),
            })),
          }
        } else if (table === 'assignment_docs') {
          return {
            select: vi.fn(() => ({
              eq: vi.fn(() => ({
                in: vi.fn().mockResolvedValue({
                  data: [
                    {
                      id: 'doc-1',
                      assignment_id: 'assignment-1',
                      student_id: 'student-1',
                      is_submitted: true,
                      submitted_at: '2024-10-20T12:00:00Z',
                      returned_at: '2024-10-21T12:00:00Z',
                      score_completion: 8,
                      score_thinking: 7,
                      score_workflow: 9,
                      feedback: 'Released feedback',
                      teacher_feedback_draft: 'Teacher-only draft',
                      teacher_feedback_draft_updated_at: '2024-10-21T11:00:00Z',
                      ai_feedback_suggestion: 'AI suggestion',
                      ai_feedback_suggested_at: '2024-10-21T11:30:00Z',
                      ai_feedback_model: 'gpt-5-nano',
                    },
                  ],
                  error: null,
                }),
              })),
            })),
          }
        }
      })
      ;(mockSupabaseClient.from as any) = withDraftOrder(mockFrom)

      const request = new NextRequest('http://localhost:3000/api/student/assignments?classroom_id=classroom-1')

      const response = await GET(request)
      const data = await response.json()

      expect(response.status).toBe(200)
      expect(data.assignments[0].doc).toEqual(
        expect.objectContaining({
          score_completion: 8,
          score_thinking: 7,
          score_workflow: 9,
          feedback: 'Released feedback',
          returned_at: '2024-10-21T12:00:00Z',
          teacher_feedback_draft: null,
          teacher_feedback_draft_updated_at: null,
          ai_feedback_suggestion: null,
          ai_feedback_suggested_at: null,
          ai_feedback_model: null,
        })
      )
    })

    it('should include null doc when none exists', async () => {
      const mockFrom = vi.fn((table: string) => {
        if (table === 'classroom_enrollments') {
          return {
            select: vi.fn(() => ({
              eq: vi.fn().mockReturnThis(),
              single: vi.fn().mockResolvedValue({
                data: { id: 'enrollment-1' },
                error: null,
              }),
            })),
          }
        } else if (table === 'assignments') {
          return {
            select: vi.fn(() => ({
              eq: vi.fn(() => ({
                eq: vi.fn(() => ({  // Added for is_draft filter
                  order: vi.fn().mockResolvedValue({
                    data: [{ id: 'assignment-1', title: 'Test' }],
                    error: null,
                  }),
                })),
              })),
            })),
          }
        } else if (table === 'assignment_docs') {
          return {
            select: vi.fn(() => ({
              eq: vi.fn(() => ({
                in: vi.fn().mockResolvedValue({
                  data: [],
                  error: null,
                }),
              })),
            })),
          }
        }
      })
      ;(mockSupabaseClient.from as any) = withDraftOrder(mockFrom)

      const request = new NextRequest('http://localhost:3000/api/student/assignments?classroom_id=classroom-1')

      const response = await GET(request)
      const data = await response.json()

      expect(data.assignments[0].doc).toBeNull()
    })
  })

  describe('error handling', () => {
    it('should return 500 when fetching assignments fails', async () => {
      const mockFrom = vi.fn((table: string) => {
        if (table === 'classroom_enrollments') {
          return {
            select: vi.fn(() => ({
              eq: vi.fn().mockReturnThis(),
              single: vi.fn().mockResolvedValue({
                data: { id: 'enrollment-1' },
                error: null,
              }),
            })),
          }
        } else if (table === 'assignments') {
          return {
            select: vi.fn(() => ({
              eq: vi.fn(() => ({
                eq: vi.fn(() => ({  // Added for is_draft filter
                  order: vi.fn().mockResolvedValue({
                    data: null,
                    error: { message: 'Database error' },
                  }),
                })),
              })),
            })),
          }
        }
      })
      ;(mockSupabaseClient.from as any) = withDraftOrder(mockFrom)

      const request = new NextRequest('http://localhost:3000/api/student/assignments?classroom_id=classroom-1')

      const response = await GET(request)
      const data = await response.json()

      expect(response.status).toBe(500)
      expect(data.error).toBe('Failed to fetch assignments')
    })
  })
})
