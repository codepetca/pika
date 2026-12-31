import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { NextRequest } from 'next/server'
import { POST } from '@/app/api/teacher/assignments/[id]/return/route'
import { ApiError } from '@/lib/api-handler'

const { loadTeacherOwnedAssignment, mockSupabaseClient } = vi.hoisted(() => ({
  loadTeacherOwnedAssignment: vi.fn(),
  mockSupabaseClient: {
    rpc: vi.fn(),
  },
}))

vi.mock('@/lib/supabase', () => ({
  getServiceRoleClient: vi.fn(() => mockSupabaseClient),
}))

vi.mock('@/lib/auth', () => ({
  requireAuth: vi.fn(async () => ({
    id: '50000000-0000-4000-8000-000000000001',
    email: 'owner@example.com',
    role: 'student',
  })),
  requireRole: vi.fn(async () => ({
    id: 'teacher-1',
    email: 'teacher@example.com',
    role: 'teacher',
  })),
}))

vi.mock('@/lib/server/assignments', () => ({
  loadTeacherOwnedAssignment,
}))

const student1 = '10000000-0000-4000-8000-000000000001'
const student2 = '10000000-0000-4000-8000-000000000002'
const student3 = '10000000-0000-4000-8000-000000000003'
const student4 = '10000000-0000-4000-8000-000000000004'
const assignmentId = 'a0000000-0000-4000-8000-000000000001'
const reviewedRevision = '2026-12-29T12:00:00.123456Z'
const reviewedEdit = {
  score_completion: 8,
  score_thinking: 9,
  score_workflow: 10,
  feedback: 'Revised comments',
}

const successfulResult = {
  returned_count: 3,
  cleared_count: 3,
  updated_count: 2,
  created_count: 1,
  created_student_ids: [student4],
  returned_student_ids: [student1, student2, student4],
  blocked_count: 1,
  blocked_student_ids: [student3],
  already_returned_count: 0,
  already_returned_student_ids: [],
  missing_count: 0,
  missing_student_ids: [],
  not_enrolled_count: 0,
  not_enrolled_student_ids: [],
  mailbox_tracking_available: true,
}

const reviewedResult = {
  ...successfulResult,
  returned_count: 1,
  cleared_count: 1,
  updated_count: 1,
  returned_student_ids: [student1],
  created_count: 0,
  created_student_ids: [],
  blocked_count: 0,
  blocked_student_ids: [],
}

const reviewedRequest = {
  student_ids: [student1],
  revisions: { [student1]: reviewedRevision },
}

function enableContextualReturn() {
  process.env.PIKA_CLASSROOM_ASSIGNMENT_FEEDBACK_RETURN_ACCESS_ENABLED = 'true'
  process.env.PIKA_CLASSROOM_ASSIGNMENT_FEEDBACK_RETURN_ACCESS_PAIRS = JSON.stringify([{
    userId: '50000000-0000-4000-8000-000000000001',
    assignmentId,
  }])
}

function makeRequest(body: unknown) {
  return new NextRequest('http://localhost:3000/api/teacher/assignments/a0000000-0000-4000-8000-000000000001/return', {
    method: 'POST',
    body: JSON.stringify(body),
  })
}

describe('POST /api/teacher/assignments/[id]/return', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    loadTeacherOwnedAssignment.mockResolvedValue({
      id: 'a0000000-0000-4000-8000-000000000001',
      classroom_id: 'classroom-1',
      classrooms: { teacher_id: 'teacher-1', archived_at: null },
    })
    mockSupabaseClient.rpc.mockResolvedValue({ data: successfulResult, error: null })
  })

  afterEach(() => {
    delete process.env.PIKA_CLASSROOM_ASSIGNMENT_FEEDBACK_RETURN_ACCESS_ENABLED
    delete process.env.PIKA_CLASSROOM_ASSIGNMENT_FEEDBACK_RETURN_ACCESS_PAIRS
  })

  it('authenticates before parsing the request body', async () => {
    const { requireRole } = await import('@/lib/auth')
    const error = new Error('Not authenticated')
    error.name = 'AuthenticationError'
    vi.mocked(requireRole).mockRejectedValueOnce(error)

    const request = new NextRequest('http://localhost:3000/api/teacher/assignments/a0000000-0000-4000-8000-000000000001/return', {
      method: 'POST',
      body: '{',
    })
    const response = await POST(request, { params: Promise.resolve({ id: 'a0000000-0000-4000-8000-000000000001' }) })

    expect(response.status).toBe(401)
    expect(loadTeacherOwnedAssignment).not.toHaveBeenCalled()
  })

  it('rejects a missing student list before authorization or database access', async () => {
    const response = await POST(makeRequest({}), { params: Promise.resolve({ id: 'a0000000-0000-4000-8000-000000000001' }) })
    const data = await response.json()

    expect(response.status).toBe(400)
    expect(data.error).toBe('student_ids array is required')
    expect(loadTeacherOwnedAssignment).not.toHaveBeenCalled()
  })

  it('rejects a batch without string student ids', async () => {
    const response = await POST(makeRequest({ student_ids: [42] }), {
      params: Promise.resolve({ id: 'a0000000-0000-4000-8000-000000000001' }),
    })
    const data = await response.json()

    expect(response.status).toBe(400)
    expect(data.error).toBe('student_ids array is required')
    expect(mockSupabaseClient.rpc).not.toHaveBeenCalled()
  })

  it('rejects batches above 100 students', async () => {
    const response = await POST(makeRequest({
      student_ids: Array.from({ length: 101 }, (_, index) => `student-${index}`),
    }), { params: Promise.resolve({ id: 'a0000000-0000-4000-8000-000000000001' }) })
    const data = await response.json()

    expect(response.status).toBe(400)
    expect(data.error).toBe('Cannot return more than 100 students at once')
  })

  it('normalizes duplicate and non-string ids before the atomic call', async () => {
    const response = await POST(makeRequest({
      student_ids: [student1, student1, 42, student2],
    }), { params: Promise.resolve({ id: 'a0000000-0000-4000-8000-000000000001' }) })

    expect(response.status).toBe(200)
    expect(mockSupabaseClient.rpc).toHaveBeenCalledWith(
      'return_assignment_docs_with_feedback_atomic',
      {
        p_assignment_id: 'a0000000-0000-4000-8000-000000000001',
        p_student_ids: [student1, student2],
        p_teacher_id: 'teacher-1',
        p_now: expect.any(String),
      },
    )
  })

  it('preserves case-variant UUIDs on the disabled legacy path', async () => {
    const lowercaseStudent = 'abcdefab-cdef-4abc-8def-abcdefabcdef'
    const uppercaseStudent = lowercaseStudent.toUpperCase()
    const response = await POST(makeRequest({ student_ids: [uppercaseStudent, lowercaseStudent] }), {
      params: Promise.resolve({ id: 'a0000000-0000-4000-8000-000000000001' }),
    })

    expect(response.status).toBe(200)
    expect(mockSupabaseClient.rpc).toHaveBeenCalledWith(
      'return_assignment_docs_with_feedback_atomic',
      expect.objectContaining({ p_student_ids: [uppercaseStudent, lowercaseStudent] }),
    )
  })

  it('preserves case-variant UUIDs for an unmatched teacher when the gate is enabled', async () => {
    const { requireAuth } = await import('@/lib/auth')
    const contextualOwner = '50000000-0000-4000-8000-000000000001'
    const lowercaseStudent = 'abcdefab-cdef-4abc-8def-abcdefabcdef'
    const uppercaseStudent = lowercaseStudent.toUpperCase()
    vi.mocked(requireAuth).mockResolvedValueOnce({
      id: contextualOwner,
      email: 'owner@example.com',
      role: 'teacher',
    })
    process.env.PIKA_CLASSROOM_ASSIGNMENT_FEEDBACK_RETURN_ACCESS_ENABLED = 'true'
    process.env.PIKA_CLASSROOM_ASSIGNMENT_FEEDBACK_RETURN_ACCESS_PAIRS = JSON.stringify([{
      userId: contextualOwner,
      assignmentId: 'a0000000-0000-4000-8000-000000000002',
    }])

    const response = await POST(makeRequest({ student_ids: [uppercaseStudent, lowercaseStudent] }), {
      params: Promise.resolve({ id: 'a0000000-0000-4000-8000-000000000001' }),
    })

    expect(response.status).toBe(200)
    expect(mockSupabaseClient.rpc).toHaveBeenCalledWith(
      'return_assignment_docs_with_feedback_atomic',
      expect.objectContaining({ p_student_ids: [uppercaseStudent, lowercaseStudent] }),
    )
  })

  it('returns the complete atomic result unchanged', async () => {
    const response = await POST(makeRequest({
      student_ids: [student1, student2, student3, student4],
    }), { params: Promise.resolve({ id: 'a0000000-0000-4000-8000-000000000001' }) })
    const data = await response.json()

    expect(response.status).toBe(200)
    expect(data).toEqual(successfulResult)
    expect(loadTeacherOwnedAssignment).toHaveBeenCalledWith({
      supabase: mockSupabaseClient,
      assignmentId: 'a0000000-0000-4000-8000-000000000001',
      teacherId: 'teacher-1',
    })
  })

  it('sends an edited legacy return through one reviewed RPC after both access gates', async () => {
    const { requireRole } = await import('@/lib/auth')
    const edits = { [student1]: reviewedEdit }
    mockSupabaseClient.rpc.mockResolvedValueOnce({ data: reviewedResult, error: null })

    const response = await POST(makeRequest({ ...reviewedRequest, edits }), {
      params: Promise.resolve({ id: assignmentId }),
    })

    expect(response.status).toBe(200)
    expect(await response.json()).toEqual(reviewedResult)
    expect(requireRole).toHaveBeenCalledTimes(2)
    expect(loadTeacherOwnedAssignment).toHaveBeenCalledWith({
      supabase: mockSupabaseClient,
      assignmentId,
      teacherId: 'teacher-1',
    })
    expect(mockSupabaseClient.rpc).toHaveBeenCalledExactlyOnceWith(
      'return_reviewed_assignment_docs_for_owner_v1',
      {
        p_actor_id: 'teacher-1',
        p_assignment_id: assignmentId,
        p_student_ids: [student1],
        p_revisions: reviewedRequest.revisions,
        p_edits: edits,
        p_now: expect.any(String),
      },
    )
  })

  it('uses a contextual return grant for a student owner with no grade edits', async () => {
    const { requireRole } = await import('@/lib/auth')
    enableContextualReturn()
    mockSupabaseClient.rpc.mockResolvedValueOnce({ data: reviewedResult, error: null })

    const response = await POST(makeRequest(reviewedRequest), {
      params: Promise.resolve({ id: assignmentId }),
    })

    expect(response.status).toBe(200)
    expect(requireRole).not.toHaveBeenCalled()
    expect(loadTeacherOwnedAssignment).not.toHaveBeenCalled()
    expect(mockSupabaseClient.rpc).toHaveBeenCalledExactlyOnceWith(
      'return_reviewed_assignment_docs_for_owner_v1',
      expect.objectContaining({
        p_actor_id: '50000000-0000-4000-8000-000000000001',
        p_edits: {},
      }),
    )
  })

  it('rejects grade edits when the owner has only the contextual return grant', async () => {
    const { requireRole } = await import('@/lib/auth')
    enableContextualReturn()
    const denied = new Error('Forbidden')
    denied.name = 'AuthorizationError'
    vi.mocked(requireRole).mockRejectedValueOnce(denied)

    const response = await POST(makeRequest({ ...reviewedRequest, edits: { [student1]: reviewedEdit } }), {
      params: Promise.resolve({ id: assignmentId }),
    })

    expect(response.status).toBe(403)
    expect(mockSupabaseClient.rpc).not.toHaveBeenCalled()
  })

  it('returns 409 on reviewed work conflict without falling back to an ordinary return', async () => {
    mockSupabaseClient.rpc.mockResolvedValueOnce({
      data: null,
      error: { code: 'PT409', message: 'Reviewed assignment work changed' },
    })

    const response = await POST(makeRequest(reviewedRequest), {
      params: Promise.resolve({ id: assignmentId }),
    })

    expect(response.status).toBe(409)
    expect(mockSupabaseClient.rpc).toHaveBeenCalledExactlyOnceWith(
      'return_reviewed_assignment_docs_for_owner_v1',
      expect.objectContaining({ p_student_ids: [student1] }),
    )
  })

  it('rejects a reviewed success for a different student', async () => {
    mockSupabaseClient.rpc.mockResolvedValueOnce({
      data: { ...reviewedResult, returned_student_ids: [student2] },
      error: null,
    })

    const response = await POST(makeRequest(reviewedRequest), {
      params: Promise.resolve({ id: assignmentId }),
    })

    expect(response.status).toBe(503)
  })

  it('uses the owner-fenced RPC for an exact contextual student-owner pair', async () => {
    const lowercaseStudent = 'abcdefab-cdef-4abc-8def-abcdefabcdef'
    process.env.PIKA_CLASSROOM_ASSIGNMENT_FEEDBACK_RETURN_ACCESS_ENABLED = 'true'
    process.env.PIKA_CLASSROOM_ASSIGNMENT_FEEDBACK_RETURN_ACCESS_PAIRS = JSON.stringify([{
      userId: '50000000-0000-4000-8000-000000000001',
      assignmentId: 'a0000000-0000-4000-8000-000000000001',
    }])

    mockSupabaseClient.rpc.mockResolvedValue({
      data: {
        returned_count: 1,
        cleared_count: 1,
        updated_count: 1,
        created_count: 0,
        created_student_ids: [],
        returned_student_ids: [lowercaseStudent],
        blocked_count: 0,
        blocked_student_ids: [],
        already_returned_count: 0,
        already_returned_student_ids: [],
        missing_count: 0,
        missing_student_ids: [],
        not_enrolled_count: 0,
        not_enrolled_student_ids: [],
        mailbox_tracking_available: true,
      },
      error: null,
    })
    const response = await POST(makeRequest({
      student_ids: [lowercaseStudent.toUpperCase(), lowercaseStudent],
    }), {
      params: Promise.resolve({ id: 'a0000000-0000-4000-8000-000000000001' }),
    })

    expect(response.status).toBe(200)
    expect(loadTeacherOwnedAssignment).not.toHaveBeenCalled()
    expect(mockSupabaseClient.rpc).toHaveBeenCalledWith(
      'return_assignment_docs_for_owner_v1',
      {
        p_actor_id: '50000000-0000-4000-8000-000000000001',
        p_assignment_id: 'a0000000-0000-4000-8000-000000000001',
        p_student_ids: [lowercaseStudent],
        p_now: expect.any(String),
      },
    )
  })

  it('rejects mutation of an archived classroom before the RPC', async () => {
    loadTeacherOwnedAssignment.mockRejectedValueOnce(
      new ApiError(403, 'Classroom is archived'),
    )

    const response = await POST(makeRequest({ student_ids: [student1] }), {
      params: Promise.resolve({ id: 'a0000000-0000-4000-8000-000000000001' }),
    })
    const data = await response.json()

    expect(response.status).toBe(403)
    expect(data.error).toBe('Classroom is archived')
    expect(mockSupabaseClient.rpc).not.toHaveBeenCalled()
  })

  it('returns 500 without exposing a partial result when the RPC fails', async () => {
    mockSupabaseClient.rpc.mockResolvedValue({
      data: null,
      error: { message: 'transaction rolled back' },
    })

    const response = await POST(makeRequest({ student_ids: [student1] }), {
      params: Promise.resolve({ id: 'a0000000-0000-4000-8000-000000000001' }),
    })
    const data = await response.json()

    expect(response.status).toBe(500)
    expect(data.error).toBe('Failed to return docs')
  })

  it('returns a retryable conflict when a missing document is created concurrently', async () => {
    mockSupabaseClient.rpc.mockResolvedValue({
      data: null,
      error: { code: '40001', message: 'Assignment document changed; retry return' },
    })

    const response = await POST(makeRequest({ student_ids: [student1] }), {
      params: Promise.resolve({ id: 'a0000000-0000-4000-8000-000000000001' }),
    })
    const data = await response.json()

    expect(response.status).toBe(409)
    expect(data.error).toBe('Assignment document changed; retry return')
  })

  it('rejects an invalid database response as a server contract failure', async () => {
    mockSupabaseClient.rpc.mockResolvedValue({ data: { returned_count: 1 }, error: null })

    const response = await POST(makeRequest({ student_ids: [student1] }), {
      params: Promise.resolve({ id: 'a0000000-0000-4000-8000-000000000001' }),
    })
    const data = await response.json()

    expect(response.status).toBe(500)
    expect(data.error).toBe('Invalid assignment return result')
  })
})
