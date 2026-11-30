/**
 * API tests for GET/PATCH /api/assignment-docs/[id]
 */

import { afterEach, describe, it, expect, vi, beforeEach } from 'vitest'
import { GET, PATCH } from '@/app/api/assignment-docs/[id]/route'
import { NextRequest } from 'next/server'
import * as auth from '@/lib/auth'
import { saveAssignmentDocAtomic } from '@/lib/server/assignment-doc-submissions'

const { mockAttemptImmediatePalEventDelivery } = vi.hoisted(() => ({
  mockAttemptImmediatePalEventDelivery: vi.fn(async () => 'delivered'),
}))

vi.mock('@/lib/supabase', () => ({ getServiceRoleClient: vi.fn(() => mockSupabaseClient) }))
vi.mock('@/lib/auth', () => ({
  requireAuth: vi.fn(async () => ({ id: 'student-1', role: 'student' })),
  requireRole: vi.fn(async () => ({ id: 'student-1', role: 'student' })),
}))
vi.mock('@/lib/server/classrooms', () => ({
  assertStudentCanAccessClassroom: vi.fn(async () => ({
    ok: true,
    classroom: { id: 'class-1', archived_at: null },
  })),
}))
vi.mock('@/lib/server/assignment-doc-submissions', () => ({
  saveAssignmentDocAtomic: vi.fn(),
}))
vi.mock('@/lib/server/pal-outbox', () => ({
  attemptImmediatePalEventDelivery: mockAttemptImmediatePalEventDelivery,
}))

const mockSupabaseClient = { from: vi.fn() }

afterEach(() => {
  vi.unstubAllEnvs()
  delete (mockSupabaseClient as any).rpc
})

describe('GET /api/assignment-docs/[id]', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    vi.mocked(auth.requireAuth).mockResolvedValue({ id: 'student-1', role: 'student' } as any)
  })

  it('should return 404 when assignment does not exist', async () => {
    const mockFrom = vi.fn((table: string) => {
      if (table === 'assignments') {
        return {
          select: vi.fn(() => ({
            eq: vi.fn(() => ({
              single: vi.fn().mockResolvedValue({ data: null, error: { code: 'PGRST116' } }),
            })),
          })),
        }
      }
    })
    ;(mockSupabaseClient.from as any) = mockFrom

    const request = new NextRequest('http://localhost:3000/api/assignment-docs/assign-999')
    const response = await GET(request, { params: { id: 'assign-999' } })
    expect(response.status).toBe(404)
  })

  it.each([[false, false], [true, false], [true, true]])('atomically creates a first-view doc and immediately delivers its Pal fact (classroom %s, identity %s)', async (classroomRequested, identityEnabled) => {
    vi.stubEnv('PAL_CLASSROOM_ENABLED', String(classroomRequested))
    vi.stubEnv('PAL_MEMBERSHIP_IDENTITY_ENABLED', String(identityEnabled))
    vi.stubEnv('PAL_ENABLED', 'true')
    vi.stubEnv('PAL_API_URL', 'https://pal.example.test')
    vi.stubEnv('PAL_INTEGRATION_SECRET', 'integration-secret-32-characters-long')
    vi.stubEnv('PAL_PSEUDONYM_SECRET', 'pseudonym-secret-32-characters-long')
    const mockRpc = vi.fn().mockResolvedValue({
      data: {
        ok: true,
        created: true,
        doc: {
          id: 'doc-new',
          assignment_id: 'assign-1',
          student_id: 'student-1',
          content: { type: 'doc', content: [] },
          ai_grading_review: { criteria: [{ suggested_score: 4 }] },
        },
      },
      error: null,
    })
    ;(mockSupabaseClient as any).rpc = mockRpc
    const mockFrom = vi.fn((table: string) => {
      if (table === 'assignments') {
        return {
          select: vi.fn(() => ({
            eq: vi.fn(() => ({
              single: vi.fn().mockResolvedValue({
                data: {
                  id: 'assign-1',
                  classroom_id: 'class-1',
                  released_at: '2026-04-01T12:00:00.000Z',
                },
                error: null,
              }),
            })),
          })),
        }
      } else if (table === 'classroom_enrollments') {
        return {
          select: vi.fn(() => ({
            eq: vi.fn().mockReturnThis(),
            single: vi.fn().mockResolvedValue({
              data: { id: 'enroll-1' },
              error: null,
            }),
          })),
        }
      } else if (table === 'assignment_docs') {
        return {
          select: vi.fn(() => ({
            eq: vi.fn().mockReturnThis(),
            single: vi.fn().mockResolvedValue({
              data: null,
              error: { code: 'PGRST116' },
            }),
          })),
          insert: vi.fn(() => ({
            select: vi.fn(() => ({
              single: vi.fn().mockResolvedValue({
                data: { id: 'doc-new', assignment_id: 'assign-1', student_id: 'student-1', content: '' },
                error: null,
              }),
            })),
          })),
        }
      } else if (table === 'assignment_feedback_entries') {
        return {
          select: vi.fn(() => ({
            eq: vi.fn().mockReturnThis(),
            order: vi.fn().mockResolvedValue({
              data: [],
              error: null,
            }),
          })),
        }
      }
    })
    ;(mockSupabaseClient.from as any) = mockFrom

    const request = new NextRequest('http://localhost:3000/api/assignment-docs/assign-1')
    const response = await GET(request, { params: { id: 'assign-1' } })
    const data = await response.json()
    expect(response.status).toBe(200)
    expect(data.doc.id).toBe('doc-new')
    expect(data.doc).not.toHaveProperty('ai_grading_review')
    expect(data.pal_delivery).toBe('delivered')
    expect(mockRpc).toHaveBeenCalledWith(
      'create_assignment_doc_with_pal_event_atomic',
      expect.objectContaining({
        p_assignment_id: 'assign-1',
        p_student_id: 'student-1',
        p_pal_event: classroomRequested ? null : expect.objectContaining({ event_type: 'learning_item.viewed' }),
      }),
    )
    expect(mockAttemptImmediatePalEventDelivery).toHaveBeenCalledWith({
      membership: { studentId: 'student-1', classroomId: 'class-1' },
      event: classroomRequested ? null : expect.objectContaining({ event_type: 'learning_item.viewed' }),
      supabase: mockSupabaseClient,
    })
  })

  it.each([false, true])('projects a newly opened learner document after a direct create (raced=%s)', async raced => {
    vi.stubEnv('PAL_ENABLED', 'false')
    const createdRow = {
      id: 'doc-new',
      assignment_id: 'assign-1',
      student_id: 'student-1',
      content: JSON.stringify({ type: 'doc', content: [] }),
      content_legacy: 'Legacy work',
      ai_grading_provenance: { source: 'private' },
      future_private_column: 'private',
    }
    const missing = { data: null, error: { code: 'PGRST116' } }
    const created = { data: createdRow, error: null }
    const assignment = { id: 'assign-1', classroom_id: 'class-1', is_draft: false }
    const selectDoc = vi.fn().mockResolvedValueOnce(missing).mockResolvedValueOnce(created)
    const insertDoc = vi.fn().mockResolvedValue(raced ? { data: null, error: { code: '23505' } } : created)
    mockSupabaseClient.from.mockImplementation(table => {
      if (table === 'assignments') {
        return { select: () => ({ eq: () => ({ single: async () => ({ data: assignment, error: null }) }) }) }
      }
      if (table === 'assignment_docs') {
        return {
          select: () => ({ eq: () => ({ eq: () => ({ single: selectDoc }) }) }),
          insert: () => ({ select: () => ({ single: insertDoc }) }),
        }
      }
      if (table === 'assignment_feedback_entries') {
        const query = {
          eq: vi.fn().mockReturnThis(),
          order: () => ({ order: async () => ({ data: [], error: null }) }),
        }
        return { select: () => query }
      }
    })

    const request = new NextRequest('http://localhost:3000/api/assignment-docs/assign-1')
    const response = await GET(request, { params: { id: 'assign-1' } })
    const { doc, wasFirstView } = await response.json()

    expect(response.status).toBe(200)
    expect(wasFirstView).toBe(!raced)
    expect(selectDoc).toHaveBeenCalledTimes(raced ? 2 : 1)
    expect(doc).toMatchObject({ id: 'doc-new', content: { type: 'doc', content: [] }, content_legacy: 'Legacy work' })
    expect(doc).not.toHaveProperty('ai_grading_provenance')
    expect(doc).not.toHaveProperty('future_private_column')
  })

  it('refreshes viewed_at when returned feedback is newer than the last view', async () => {
    const refreshedRevision = '2026-01-03T00:00:00.000Z'
    const viewedUpdate = vi.fn(() => ({
      eq: vi.fn(() => ({
        select: vi.fn(() => ({
          single: vi.fn().mockResolvedValue({
            data: { updated_at: refreshedRevision },
            error: null,
          }),
        })),
      })),
    }))
    const existingDoc = {
      id: 'doc-1',
      assignment_id: 'assign-1',
      student_id: 'student-1',
      content: { type: 'doc', content: [] },
      viewed_at: '2026-01-01T00:00:00.000Z',
      returned_at: null,
      feedback_returned_at: '2026-01-02T00:00:00.000Z',
      feedback: 'Released note',
      score_completion: 4,
      ai_grading_review: { criteria: [{ suggested_score: 4 }] },
      ai_grading_provenance: { source: 'private' },
    }
    const mockFrom = vi.fn((table: string) => {
      if (table === 'assignments') {
        return {
          select: vi.fn(() => ({
            eq: vi.fn(() => ({
              single: vi.fn().mockResolvedValue({
                data: { id: 'assign-1', classroom_id: 'class-1' },
                error: null,
              }),
            })),
          })),
        }
      }
      if (table === 'assignment_docs') {
        return {
          select: vi.fn(() => ({
            eq: vi.fn().mockReturnThis(),
            single: vi.fn().mockResolvedValue({ data: existingDoc, error: null }),
          })),
          update: viewedUpdate,
        }
      }
      if (table === 'assignment_feedback_entries') {
        return {
          select: vi.fn(() => ({
            eq: vi.fn().mockReturnThis(),
            order: vi.fn().mockReturnThis(),
            then: vi.fn((resolve: any) => resolve({ data: [], error: null })),
          })),
        }
      }
    })
    ;(mockSupabaseClient.from as any) = mockFrom

    const request = new NextRequest('http://localhost:3000/api/assignment-docs/assign-1')
    const response = await GET(request, { params: { id: 'assign-1' } })
    const data = await response.json()

    expect(response.status).toBe(200)
    expect(data.wasFirstView).toBe(true)
    expect(data.doc.updated_at).toBe(refreshedRevision)
    expect(data.doc.feedback).toBe('Released note')
    expect(data.doc.score_completion).toBeNull()
    expect(data.doc).not.toHaveProperty('ai_grading_review')
    expect(data.doc).not.toHaveProperty('ai_grading_provenance')
    expect(viewedUpdate).toHaveBeenCalledWith({
      viewed_at: expect.stringMatching(/^20/),
    })
  })

  it('lets the classroom teacher read an enrolled student assignment doc without marking it viewed', async () => {
    vi.mocked(auth.requireAuth).mockResolvedValueOnce({ id: 'teacher-1', role: 'teacher' } as any)
    const viewedUpdate = vi.fn()
    const enrollmentFilters: Array<[string, unknown]> = []
    const docFilters: Array<[string, unknown]> = []
    const existingDoc = {
      id: 'doc-1',
      assignment_id: 'assign-1',
      student_id: 'student-1',
      content: JSON.stringify({ type: 'doc', content: [] }),
      viewed_at: null,
      returned_at: null,
      feedback_returned_at: null,
      teacher_feedback_draft: 'Private teacher draft',
    }
    const mockFrom = vi.fn((table: string) => {
      if (table === 'assignments') {
        return {
          select: vi.fn(() => ({
            eq: vi.fn(() => ({
              single: vi.fn().mockResolvedValue({
                data: {
                  id: 'assign-1',
                  classroom_id: 'class-1',
                  is_draft: true,
                  classrooms: { id: 'class-1', teacher_id: 'teacher-1' },
                },
                error: null,
              }),
            })),
          })),
        }
      }
      if (table === 'classroom_enrollments') {
        const enrollmentChain = {
          eq: vi.fn((column: string, value: unknown) => {
            enrollmentFilters.push([column, value])
            return enrollmentChain
          }),
          single: vi.fn().mockResolvedValue({ data: { id: 'enroll-1' }, error: null }),
        }
        return {
          select: vi.fn(() => enrollmentChain),
        }
      }
      if (table === 'assignment_docs') {
        const docChain = {
          eq: vi.fn((column: string, value: unknown) => {
            docFilters.push([column, value])
            return docChain
          }),
          single: vi.fn().mockResolvedValue({ data: existingDoc, error: null }),
        }
        return {
          select: vi.fn(() => docChain),
          update: viewedUpdate,
        }
      }
      if (table === 'assignment_feedback_entries') {
        return {
          select: vi.fn(() => ({
            eq: vi.fn().mockReturnThis(),
            order: vi.fn().mockReturnThis(),
            then: vi.fn((resolve: any) => resolve({ data: [], error: null })),
          })),
        }
      }
    })
    ;(mockSupabaseClient.from as any) = mockFrom

    const request = new NextRequest('http://localhost:3000/api/assignment-docs/assign-1?student_id=student-1')
    const response = await GET(request, { params: { id: 'assign-1' } })
    const data = await response.json()

    expect(response.status).toBe(200)
    expect(data.doc.id).toBe('doc-1')
    expect(data.doc.content).toEqual({ type: 'doc', content: [] })
    expect(data.doc.teacher_feedback_draft).toBe('Private teacher draft')
    expect(data.wasFirstView).toBe(false)
    expect(viewedUpdate).not.toHaveBeenCalled()
    expect(enrollmentFilters).toEqual([
      ['classroom_id', 'class-1'],
      ['student_id', 'student-1'],
    ])
    expect(docFilters).toEqual([
      ['assignment_id', 'assign-1'],
      ['student_id', 'student-1'],
    ])
  })

  it('requires student_id for teacher reads', async () => {
    vi.mocked(auth.requireAuth).mockResolvedValueOnce({ id: 'teacher-1', role: 'teacher' } as any)
    ;(mockSupabaseClient.from as any) = vi.fn((table: string) => {
      if (table === 'assignments') {
        return {
          select: vi.fn(() => ({
            eq: vi.fn(() => ({
              single: vi.fn().mockResolvedValue({
                data: {
                  id: 'assign-1',
                  classroom_id: 'class-1',
                  classrooms: { id: 'class-1', teacher_id: 'teacher-1' },
                },
                error: null,
              }),
            })),
          })),
        }
      }
      throw new Error(`Unexpected table: ${table}`)
    })

    const response = await GET(
      new NextRequest('http://localhost:3000/api/assignment-docs/assign-1'),
      { params: { id: 'assign-1' } }
    )
    const data = await response.json()

    expect(response.status).toBe(400)
    expect(data.error).toBe('student_id is required')
  })

  it('blocks teacher reads for assignments they do not own', async () => {
    vi.mocked(auth.requireAuth).mockResolvedValueOnce({ id: 'teacher-2', role: 'teacher' } as any)
    ;(mockSupabaseClient.from as any) = vi.fn((table: string) => {
      if (table === 'assignments') {
        return {
          select: vi.fn(() => ({
            eq: vi.fn(() => ({
              single: vi.fn().mockResolvedValue({
                data: {
                  id: 'assign-1',
                  classroom_id: 'class-1',
                  classrooms: { id: 'class-1', teacher_id: 'teacher-1' },
                },
                error: null,
              }),
            })),
          })),
        }
      }
      throw new Error(`Unexpected table: ${table}`)
    })

    const response = await GET(
      new NextRequest('http://localhost:3000/api/assignment-docs/assign-1?student_id=student-1'),
      { params: { id: 'assign-1' } }
    )
    const data = await response.json()

    expect(response.status).toBe(403)
    expect(data.error).toBe('Unauthorized')
  })

  it('blocks teacher reads for students outside the assignment classroom', async () => {
    vi.mocked(auth.requireAuth).mockResolvedValueOnce({ id: 'teacher-1', role: 'teacher' } as any)
    ;(mockSupabaseClient.from as any) = vi.fn((table: string) => {
      if (table === 'assignments') {
        return {
          select: vi.fn(() => ({
            eq: vi.fn(() => ({
              single: vi.fn().mockResolvedValue({
                data: {
                  id: 'assign-1',
                  classroom_id: 'class-1',
                  classrooms: { id: 'class-1', teacher_id: 'teacher-1' },
                },
                error: null,
              }),
            })),
          })),
        }
      }
      if (table === 'classroom_enrollments') {
        return {
          select: vi.fn(() => ({
            eq: vi.fn().mockReturnThis(),
            single: vi.fn().mockResolvedValue({ data: null, error: { code: 'PGRST116' } }),
          })),
        }
      }
      throw new Error(`Unexpected table: ${table}`)
    })

    const response = await GET(
      new NextRequest('http://localhost:3000/api/assignment-docs/assign-1?student_id=student-2'),
      { params: { id: 'assign-1' } }
    )
    const data = await response.json()

    expect(response.status).toBe(403)
    expect(data.error).toBe('Not enrolled in this classroom')
  })
})

describe('PATCH /api/assignment-docs/[id]', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    vi.mocked(auth.requireRole).mockResolvedValue({ id: 'student-1', role: 'student' } as any)
  })

  it('should return 403 when trying to update submitted doc', async () => {
    const mockFrom = vi.fn((table: string) => {
      if (table === 'assignment_docs') {
        return {
          select: vi.fn(() => ({
            eq: vi.fn().mockReturnThis(),
            single: vi.fn().mockResolvedValue({
              data: { id: 'doc-1', student_id: 'student-1', is_submitted: true, assignment_id: 'assign-1' },
              error: null,
            }),
          })),
        }
      } else if (table === 'assignments') {
        return {
          select: vi.fn(() => ({
            eq: vi.fn(() => ({
              single: vi.fn().mockResolvedValue({
                data: { id: 'assign-1', classroom_id: 'class-1' },
                error: null,
              }),
            })),
          })),
        }
      } else if (table === 'classroom_enrollments') {
        return {
          select: vi.fn(() => ({
            eq: vi.fn().mockReturnThis(),
            single: vi.fn().mockResolvedValue({
              data: { id: 'enroll-1' },
              error: null,
            }),
          })),
        }
      } else if (table === 'assignment_feedback_entries') {
        return {
          select: vi.fn(() => ({
            eq: vi.fn().mockReturnThis(),
            order: vi.fn().mockResolvedValue({
              data: [],
              error: null,
            }),
          })),
        }
      }
    })
    ;(mockSupabaseClient.from as any) = mockFrom

    const request = new NextRequest('http://localhost:3000/api/assignment-docs/doc-1', {
      method: 'PATCH',
      body: JSON.stringify({
        content: { type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'new content' }] }] },
        expected_updated_at: '2025-01-01T00:00:00.000Z',
        save_session_id: '10000000-0000-4000-8000-000000000001',
        save_sequence: 1,
        metric_session_id: '10000000-0000-4000-8000-000000000002',
      }),
    })

    const response = await PATCH(request, { params: { id: 'doc-1' } })
    expect(response.status).toBe(403)
  })

  it('saves content and history through the atomic assignment operation', async () => {
    const beforeContent = {
      type: 'doc',
      content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Old' }] }],
    }
    const newContent = {
      type: 'doc',
      content: [{ type: 'paragraph', content: [{ type: 'text', text: 'New' }] }],
    }
    const savedRevision = '2025-01-01T00:00:00.000Z'
    const historyEntry = {
      id: 'history-1',
      assignment_doc_id: 'doc-1',
      patch: null,
      snapshot: newContent,
      word_count: 1,
      char_count: 3,
      trigger: 'autosave',
      created_at: '2025-01-01T00:00:05.000Z',
    }
    vi.mocked(saveAssignmentDocAtomic).mockResolvedValueOnce({
      ok: true,
      doc: {
        id: 'doc-1',
        content: newContent,
        updated_at: '2025-01-01T00:00:05.000Z',
        save_session_id: '10000000-0000-4000-8000-000000000001',
        save_sequence: 1,
        teacher_feedback_draft: 'Private teacher draft',
        ai_feedback_suggestion: 'Private AI suggestion',
        ai_grading_review: { criteria: [{ final_score: 9 }] },
        authenticity_score: 91,
      } as any,
      historyEntry: historyEntry as any,
    })

    const mockFrom = vi.fn((table: string) => {
      if (table === 'assignments') {
        return {
          select: vi.fn(() => ({
            eq: vi.fn(() => ({
              single: vi.fn().mockResolvedValue({
                data: { id: 'assign-1', classroom_id: 'class-1' },
                error: null,
              }),
            })),
          })),
        }
      }
      if (table === 'classroom_enrollments') {
        return {
          select: vi.fn(() => ({
            eq: vi.fn().mockReturnThis(),
            single: vi.fn().mockResolvedValue({ data: { id: 'enroll-1' }, error: null }),
          })),
        }
      }
      if (table === 'assignment_docs') {
        return {
          select: vi.fn(() => ({
            eq: vi.fn().mockReturnThis(),
            single: vi.fn().mockResolvedValue({
              data: { id: 'doc-1', student_id: 'student-1', is_submitted: false, content: beforeContent },
              error: null,
            }),
          })),
        }
      }
    })
    ;(mockSupabaseClient.from as any) = mockFrom

    const request = new NextRequest('http://localhost:3000/api/assignment-docs/assign-1', {
      method: 'PATCH',
      body: JSON.stringify({
        content: newContent,
        expected_updated_at: savedRevision,
        save_session_id: '10000000-0000-4000-8000-000000000001',
        save_sequence: 1,
        metric_session_id: '10000000-0000-4000-8000-000000000002',
      }),
    })

    const response = await PATCH(request, { params: { id: 'assign-1' } })
    const data = await response.json()
    expect(response.status).toBe(200)
    expect(data.historyEntry).toEqual(historyEntry)
    expect(data.doc).toEqual(expect.objectContaining({
      save_session_id: '10000000-0000-4000-8000-000000000001',
      save_sequence: 1,
      authenticity_score: null,
    }))
    expect(data.doc).not.toHaveProperty('teacher_feedback_draft')
    expect(data.doc).not.toHaveProperty('ai_feedback_suggestion')
    expect(data.doc).not.toHaveProperty('ai_grading_review')
    expect(saveAssignmentDocAtomic).toHaveBeenCalledWith(expect.objectContaining({
      assignmentId: 'assign-1',
      studentId: 'student-1',
      previousContent: beforeContent,
      content: newContent,
      expectedUpdatedAt: savedRevision,
    }))
  })

  it('does not overwrite a document submitted while its save was in flight', async () => {
    vi.mocked(saveAssignmentDocAtomic).mockResolvedValueOnce({
      ok: false,
      status: 409,
      error: 'This draft changed elsewhere before the save completed. Reload and review the latest version.',
      errorCode: 'assignment_doc_revision_conflict',
    })

    ;(mockSupabaseClient.from as any) = vi.fn((table: string) => {
      if (table === 'assignments') {
        return {
          select: vi.fn(() => ({
            eq: vi.fn(() => ({
              single: vi.fn().mockResolvedValue({
                data: { id: 'assign-1', classroom_id: 'class-1' },
                error: null,
              }),
            })),
          })),
        }
      }

      if (table === 'assignment_docs') {
        return {
          select: vi.fn(() => ({
            eq: vi.fn().mockReturnThis(),
            single: vi.fn().mockResolvedValue({
              data: {
                id: 'doc-1',
                student_id: 'student-1',
                is_submitted: false,
                content: { type: 'doc', content: [] },
              },
              error: null,
            }),
          })),
        }
      }

      throw new Error(`Unexpected table: ${table}`)
    })

    const response = await PATCH(
      new NextRequest('http://localhost:3000/api/assignment-docs/assign-1', {
        method: 'PATCH',
        body: JSON.stringify({
          content: {
            type: 'doc',
            content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Late save' }] }],
          },
          expected_updated_at: '2025-01-01T00:00:00.000Z',
          save_session_id: '10000000-0000-4000-8000-000000000001',
          save_sequence: 1,
          metric_session_id: '10000000-0000-4000-8000-000000000002',
        }),
      }),
      { params: { id: 'assign-1' } },
    )
    const data = await response.json()

    expect(response.status).toBe(409)
    expect(data.error).toBe(
      'This draft changed elsewhere before the save completed. Reload and review the latest version.',
    )
    expect(data.error_code).toBe('assignment_doc_revision_conflict')
    expect(saveAssignmentDocAtomic).toHaveBeenCalledOnce()
  })

  it('adapts a strict legacy save payload during the rollout window', async () => {
    const revision = '2025-01-01T00:00:00.000Z'
    const content = { type: 'doc', content: [] }
    vi.mocked(saveAssignmentDocAtomic).mockResolvedValueOnce({
      ok: true,
      doc: { id: 'doc-1', content, updated_at: revision } as any,
      historyEntry: null,
    })
    ;(mockSupabaseClient.from as any) = vi.fn((table: string) => {
      if (table === 'assignments') {
        return {
          select: vi.fn(() => ({
            eq: vi.fn(() => ({
              single: vi.fn().mockResolvedValue({
                data: { id: 'assign-1', classroom_id: 'class-1' },
                error: null,
              }),
            })),
          })),
        }
      }
      if (table === 'assignment_docs') {
        return {
          select: vi.fn(() => ({
            eq: vi.fn().mockReturnThis(),
            single: vi.fn().mockResolvedValue({
              data: {
                id: 'doc-1',
                student_id: 'student-1',
                is_submitted: false,
                content,
                updated_at: revision,
              },
              error: null,
            }),
          })),
        }
      }
      throw new Error(`Unexpected table: ${table}`)
    })

    const response = await PATCH(
      new NextRequest('http://localhost:3000/api/assignment-docs/assign-1', {
        method: 'PATCH',
        body: JSON.stringify({ content }),
      }),
      { params: { id: 'assign-1' } },
    )

    expect(response.status).toBe(200)
    expect(saveAssignmentDocAtomic).toHaveBeenCalledWith(expect.objectContaining({
      expectedUpdatedAt: revision,
      saveSessionId: expect.stringMatching(/^[0-9a-f-]{36}$/),
      saveSequence: 1,
    }))
  })

  it('keeps assignment doc content updates student-only', async () => {
    const error = new Error('Forbidden: student role required')
    error.name = 'AuthorizationError'
    vi.mocked(auth.requireRole).mockRejectedValueOnce(error)

    const response = await PATCH(
      new NextRequest('http://localhost:3000/api/assignment-docs/assign-1', {
        method: 'PATCH',
        body: JSON.stringify({ content: { type: 'doc', content: [] } }),
      }),
      { params: { id: 'assign-1' } }
    )
    const data = await response.json()

    expect(response.status).toBe(403)
    expect(data.error).toBe('Forbidden')
    expect(mockSupabaseClient.from).not.toHaveBeenCalled()
  })
})
