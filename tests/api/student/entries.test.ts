/**
 * API tests for GET/POST /api/student/entries
 * Tests student journal entry creation and retrieval
 */

import { afterEach, describe, it, expect, vi, beforeEach } from 'vitest'
import { GET, POST, PATCH } from '@/app/api/student/entries/route'
import { NextRequest } from 'next/server'
import { mockAuthenticationError } from '../setup'
import { createJsonPatch } from '@/lib/json-patch'
import { EXPECTED_DAILY_LOG_STUDENT_HEADER } from '@/lib/contracts/daily-log-request'
import type { TiptapContent } from '@/types'
import { expectContentFreeDiagnostic, privateDiagnosticError } from '../../helpers/diagnostics'

const { mockAttemptImmediatePalEventDelivery } = vi.hoisted(() => ({
  mockAttemptImmediatePalEventDelivery: vi.fn(async () => 'delivered'),
}))

// Mock modules
vi.mock('@/lib/supabase', () => ({
  getServiceRoleClient: vi.fn(() => mockSupabaseClient),
}))

vi.mock('@/lib/auth', () => ({
  requireAuth: vi.fn(async () => ({ id: 'student-1', email: 'test@student.com', role: 'student' })),
  requireRole: vi.fn(async (role: string) => {
    if (role === 'student') {
      return { id: 'student-1', email: 'test@student.com', role: 'student' }
    }
    throw new Error('Unauthorized')
  }),
}))

vi.mock('@/lib/timezone', () => ({
  isOnTime: vi.fn((now: Date, date: string) => {
    // Mock: entries created before midnight Toronto time are on time
    const entryDate = new Date(date)
    return now.getTime() <= entryDate.getTime() + 24 * 60 * 60 * 1000
  }),
  getTodayInToronto: vi.fn(() => '2024-10-15'),
}))
vi.mock('@/lib/server/classrooms', () => ({
  assertStudentCanAccessClassroom: vi.fn(async () => ({
    ok: true,
    classroom: { id: '22222222-2222-4222-8222-222222222222', archived_at: null },
  })),
}))
vi.mock('@/lib/server/pal-outbox', () => ({
  attemptImmediatePalEventDelivery: mockAttemptImmediatePalEventDelivery,
}))

const mockSupabaseClient = { from: vi.fn() }
const guardedPalEntry = {
  student_id: '11111111-1111-4111-8111-111111111111',
  classroom_id: '22222222-2222-4222-8222-222222222222',
  date: '2024-10-15',
  on_time: true,
  minutes_reported: null,
  mood: null,
  created_at: '2024-10-15T12:00:00Z',
  updated_at: '2024-10-15T12:00:00Z',
}

async function authenticateGuardedPalStudent() {
  const { requireRole } = await import('@/lib/auth')
  vi.mocked(requireRole).mockResolvedValueOnce({ id: guardedPalEntry.student_id, email: 'test@student.com', role: 'student' })
}

afterEach(() => {
  vi.unstubAllEnvs()
  delete (mockSupabaseClient as any).rpc
})

describe('GET /api/student/entries', () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  describe('authorization', () => {
    it('should return 401 when user is not authenticated', async () => {
      const { requireRole } = await import('@/lib/auth')
      ;(requireRole as any).mockRejectedValueOnce(mockAuthenticationError())

      const request = new NextRequest('http://localhost:3000/api/student/entries')

      const response = await GET(request)
      const data = await response.json()

      expect(response.status).toBe(401)
      expect(data.error).toBe('Unauthorized')
    })

    it.each([['GET', GET], ['POST', POST], ['PATCH', PATCH]] as const)(
      'requires a matching expected student before %s accesses entries',
      async (method, handle) => {
        const response = await handle(new NextRequest('http://localhost/api/student/entries', {
          method, headers: { [EXPECTED_DAILY_LOG_STUDENT_HEADER]: 'student-2' },
        }))
        expect(response.status).toBe(401)
        expect(await response.json()).toEqual({ error: expect.any(String) })
        expect(mockSupabaseClient.from).not.toHaveBeenCalled()
      },
    )
  })

  describe('fetching entries', () => {
    it('selects the exact requested class dates from a large history and preserves the full-history response', async () => {
      const classroomId = guardedPalEntry.classroom_id
      const history = Array.from({ length: 180 }, (_, index) => ({
        ...guardedPalEntry,
        student_id: 'student-1',
        id: `entry-${index}`,
        date: new Date(Date.UTC(2024, 9, 15 - index)).toISOString().slice(0, 10),
        text: `Daily log ${index}`,
      }))
      const indexes = [0, 1, 4, 5, 6, 7, 8, 11, 12, 13, 14]
      const dates = indexes.map(index => history[index].date)
      const query = {
        select: vi.fn().mockReturnThis(),
        eq: vi.fn().mockReturnThis(),
        in: vi.fn().mockReturnThis(),
        limit: vi.fn().mockReturnThis(),
        order: vi.fn(async () => {
          const dateFilter = query.in.mock.lastCall?.[1] as string[] | undefined
          return { data: dateFilter ? history.filter(entry => dateFilter.includes(entry.date)) : history, error: null }
        }),
      }
      mockSupabaseClient.from.mockReturnValue(query)
      const read = (search: string) => GET(new NextRequest(`http://localhost/api/student/entries?${search}`))

      const bounded = await read(`classroom_id=${classroomId}&${dates.map(date => `date=${date}`).join('&')}`)
      expect(bounded.status).toBe(200)
      expect(query.eq).toHaveBeenCalledWith('student_id', 'student-1')
      expect(query.eq).toHaveBeenCalledWith('classroom_id', classroomId)
      expect(query.in).toHaveBeenCalledExactlyOnceWith('date', dates)
      expect(query.limit).not.toHaveBeenCalled()
      expect(await bounded.json()).toEqual({ entries: indexes.map(index => history[index]) })

      query.in.mockClear()
      const full = await read(`classroom_id=${classroomId}`)
      expect(full.status).toBe(200)
      expect(query.in).not.toHaveBeenCalled()
      expect(query.limit).not.toHaveBeenCalled()
      expect(await full.json()).toEqual({ entries: history })
    })

    it('defaults broad active-classroom entry reads to a safe limit', async () => {
      const limitMock = vi.fn((limit: number) => ({
        order: vi.fn().mockResolvedValue({
          data: [
            {
              id: '33333333-3333-4333-8333-333333333333',
              student_id: 'student-1',
              classroom_id: '22222222-2222-4222-8222-222222222222',
              date: '2024-10-15',
              text: 'Entry 1',
              on_time: true,
            },
            {
              id: '33333333-3333-4333-8333-333333333332',
              student_id: 'student-1',
              classroom_id: '22222222-2222-4222-8222-222222222222',
              date: '2024-10-14',
              text: 'Entry 2',
              on_time: true,
            },
          ],
          error: null,
        }),
      }))
      const mockFrom = vi.fn((table: string) => {
        if (table === 'classroom_enrollments') {
          return {
            select: vi.fn(() => ({
              eq: vi.fn(() => ({
                is: vi.fn(() => ({
                  data: [{ classroom_id: '22222222-2222-4222-8222-222222222222' }],
                  error: null,
                })),
              })),
            })),
          }
        }
        if (table === 'entries') {
          return {
            select: vi.fn(() => ({
              eq: vi.fn(() => ({
                in: vi.fn(() => ({
                  limit: limitMock,
                })),
              })),
            })),
          }
        }
      })
      ;(mockSupabaseClient.from as any) = mockFrom

      const request = new NextRequest('http://localhost:3000/api/student/entries')

      const response = await GET(request)
      const data = await response.json()

      expect(response.status).toBe(200)
      expect(data.entries).toHaveLength(2)
      expect(data.entries[0].id).toBe('33333333-3333-4333-8333-333333333333')
      expect(limitMock).toHaveBeenCalledWith(100)
    })

    it('caps explicit broad active-classroom entry limits at 100', async () => {
      const limitMock = vi.fn((limit: number) => ({
        order: vi.fn().mockResolvedValue({
          data: [],
          error: null,
        }),
      }))
      const mockFrom = vi.fn((table: string) => {
        if (table === 'classroom_enrollments') {
          return {
            select: vi.fn(() => ({
              eq: vi.fn(() => ({
                is: vi.fn(() => ({
                  data: [{ classroom_id: '22222222-2222-4222-8222-222222222222' }],
                  error: null,
                })),
              })),
            })),
          }
        }
        if (table === 'entries') {
          return {
            select: vi.fn(() => ({
              eq: vi.fn(() => ({
                in: vi.fn(() => ({
                  limit: limitMock,
                })),
              })),
            })),
          }
        }
      })
      ;(mockSupabaseClient.from as any) = mockFrom

      const request = new NextRequest('http://localhost:3000/api/student/entries?limit=500')

      const response = await GET(request)

      expect(response.status).toBe(200)
      expect(limitMock).toHaveBeenCalledWith(100)
    })

    it('should filter entries by classroom_id when provided', async () => {
      // Create a mock query object that is both chainable and thenable
      const mockQuery = {
        eq: vi.fn().mockReturnThis(),
        limit: vi.fn().mockReturnThis(),
        order: vi.fn().mockReturnThis(),
        then: vi.fn((resolve: any) => resolve({
          data: [{ id: '33333333-3333-4333-8333-333333333333', classroom_id: '22222222-2222-4222-8222-222222222223' }],
          error: null
        }))
      }

      const mockFrom = vi.fn(() => ({
        select: vi.fn(() => mockQuery),
      }))
      ;(mockSupabaseClient.from as any) = mockFrom

      const request = new NextRequest('http://localhost:3000/api/student/entries?classroom_id=22222222-2222-4222-8222-222222222223')

      await GET(request)

      // Verify eq was called twice: once for student_id, once for classroom_id
      expect(mockQuery.eq).toHaveBeenCalledWith('student_id', 'student-1')
      expect(mockQuery.eq).toHaveBeenCalledWith('classroom_id', '22222222-2222-4222-8222-222222222223')
      expect(mockQuery.limit).not.toHaveBeenCalled()
    })

    it('applies explicit classroom-scoped limits', async () => {
      const mockQuery = {
        eq: vi.fn().mockReturnThis(),
        limit: vi.fn().mockReturnThis(),
        order: vi.fn().mockReturnThis(),
        then: vi.fn((resolve: any) => resolve({
          data: [{ id: '33333333-3333-4333-8333-333333333333', classroom_id: '22222222-2222-4222-8222-222222222223' }],
          error: null,
        })),
      }

      const mockFrom = vi.fn(() => ({
        select: vi.fn(() => mockQuery),
      }))
      ;(mockSupabaseClient.from as any) = mockFrom

      const request = new NextRequest('http://localhost:3000/api/student/entries?classroom_id=22222222-2222-4222-8222-222222222223&limit=12')

      await GET(request)

      expect(mockQuery.limit).toHaveBeenCalledWith(12)
    })

    it('should return 500 when database query fails', async () => {
      const limitMock = vi.fn((limit: number) => ({
        order: vi.fn().mockResolvedValue({
          data: null,
          error: { message: 'Database error' },
        }),
      }))
      const mockFrom = vi.fn((table: string) => {
        if (table === 'classroom_enrollments') {
          return {
            select: vi.fn(() => ({
              eq: vi.fn(() => ({
                is: vi.fn(() => ({
                  data: [{ classroom_id: '22222222-2222-4222-8222-222222222222' }],
                  error: null,
                })),
              })),
            })),
          }
        }
        if (table === 'entries') {
          return {
            select: vi.fn(() => ({
              eq: vi.fn(() => ({
                in: vi.fn(() => ({
                  limit: limitMock,
                })),
              })),
            })),
          }
        }
      })
      ;(mockSupabaseClient.from as any) = mockFrom

      const request = new NextRequest('http://localhost:3000/api/student/entries')

      const response = await GET(request)
      const data = await response.json()

      expect(response.status).toBe(500)
      expect(data.error).toBe('Failed to fetch entries')
    })
  })
})

describe('POST /api/student/entries', () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  describe('authorization', () => {
    it('should return 401 when user is not authenticated', async () => {
      const { requireRole } = await import('@/lib/auth')
      ;(requireRole as any).mockRejectedValueOnce(mockAuthenticationError())

      const request = new NextRequest('http://localhost:3000/api/student/entries', {
        method: 'POST',
        body: JSON.stringify({
          classroom_id: '22222222-2222-4222-8222-222222222222',
          date: '2024-10-15',
          text: 'Test entry',
        }),
      })

      const response = await POST(request)
      const data = await response.json()

      expect(response.status).toBe(401)
      expect(data.error).toBe('Unauthorized')
    })

    it('returns 401 for an unauthenticated malformed body without parsing it', async () => {
      const { requireRole } = await import('@/lib/auth')
      ;(requireRole as any).mockRejectedValueOnce(mockAuthenticationError())
      const request = new NextRequest('http://localhost:3000/api/student/entries', { method: 'POST', body: '{' })
      const json = vi.spyOn(request, 'json')

      expect((await POST(request)).status).toBe(401)
      expect(json).not.toHaveBeenCalled()
    })

    it('returns 403 for a wrong-role malformed body without parsing it', async () => {
      const { requireRole } = await import('@/lib/auth')
      ;(requireRole as any).mockRejectedValueOnce(Object.assign(new Error('Forbidden'), { name: 'AuthorizationError' }))
      const request = new NextRequest('http://localhost:3000/api/student/entries', { method: 'POST', body: '{' })
      const json = vi.spyOn(request, 'json')

      expect((await POST(request)).status).toBe(403)
      expect(json).not.toHaveBeenCalled()
    })

    it('returns terminal shared-admission configuration failure before parsing a body', async () => {
      const { requireAuth } = await import('@/lib/auth')
      ;(requireAuth as any).mockResolvedValueOnce({ id: 'student-1', email: 'test@student.com', role: 'student' })
      vi.stubEnv('PIKA_CLASSROOM_EXPERIENCE_ADMISSION', 'not-json')
      const request = new NextRequest('http://localhost:3000/api/student/entries', { method: 'POST', body: '{' })
      const json = vi.spyOn(request, 'json')

      expect((await POST(request)).status).toBe(503)
      expect(json).not.toHaveBeenCalled()
    })
  })

  describe('validation', () => {
    it('should return 400 when classroom_id is missing', async () => {
      const request = new NextRequest('http://localhost:3000/api/student/entries', {
        method: 'POST',
        body: JSON.stringify({
          date: '2024-10-15',
          text: 'Test entry',
        }),
      })

      const response = await POST(request)
      const data = await response.json()

      expect(response.status).toBe(400)
      expect(data.error).toMatch(/classroom_id:|date:/)
    })

    it('should return 400 when date is missing', async () => {
      const request = new NextRequest('http://localhost:3000/api/student/entries', {
        method: 'POST',
        body: JSON.stringify({
          classroom_id: '22222222-2222-4222-8222-222222222222',
          text: 'Test entry',
        }),
      })

      const response = await POST(request)
      const data = await response.json()

      expect(response.status).toBe(400)
      expect(data.error).toMatch(/classroom_id:|date:/)
    })

    it('should return 400 when date format is invalid', async () => {
      const request = new NextRequest('http://localhost:3000/api/student/entries', {
        method: 'POST',
        body: JSON.stringify({
          classroom_id: '22222222-2222-4222-8222-222222222222',
          date: '10/15/2024',
          text: 'Test entry',
        }),
      })

      const response = await POST(request)
      const data = await response.json()

      expect(response.status).toBe(400)
      expect(data.error).toContain('Invalid date format (use YYYY-MM-DD)')
    })

    it('should return 400 when mood is invalid', async () => {
      const request = new NextRequest('http://localhost:3000/api/student/entries', {
        method: 'POST',
        body: JSON.stringify({
          classroom_id: '22222222-2222-4222-8222-222222222222',
          date: '2024-10-15',
          text: 'Test entry',
          mood: '😡', // Invalid mood
        }),
      })

      const response = await POST(request)
      const data = await response.json()

      expect(response.status).toBe(400)
      expect(data.error).toContain('Invalid mood value')
    })

    it('should accept valid moods (😊, 🙂, 😐)', async () => {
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
        } else if (table === 'class_days') {
          return {
            select: vi.fn(() => ({
              eq: vi.fn().mockReturnThis(),
              single: vi.fn().mockResolvedValue({
                data: { is_class_day: true },
                error: null,
              }),
            })),
          }
        } else if (table === 'entries') {
          return {
            select: vi.fn(() => ({
              eq: vi.fn().mockReturnThis(),
              single: vi.fn().mockResolvedValue({ data: null, error: null }),
            })),
            insert: vi.fn(() => ({
              select: vi.fn(() => ({
                single: vi.fn().mockResolvedValue({
                  data: { id: '33333333-3333-4333-8333-333333333333', mood: '😊' },
                  error: null,
                }),
              })),
            })),
          }
        }
      })
      ;(mockSupabaseClient.from as any) = mockFrom

      const request = new NextRequest('http://localhost:3000/api/student/entries', {
        method: 'POST',
        body: JSON.stringify({
          classroom_id: '22222222-2222-4222-8222-222222222222',
          date: '2024-10-15',
          text: 'Test entry',
          mood: '😊',
        }),
      })

      const response = await POST(request)
      expect(response.status).toBe(200)
    })
  })

  describe('enrollment verification', () => {
    it('should return 403 when student is not enrolled in classroom', async () => {
      const { assertStudentCanAccessClassroom } = await import('@/lib/server/classrooms')
      ;(assertStudentCanAccessClassroom as any).mockResolvedValueOnce({
        ok: false,
        status: 403,
        error: 'Not enrolled in this classroom',
      })

      const request = new NextRequest('http://localhost:3000/api/student/entries', {
        method: 'POST',
        body: JSON.stringify({
          classroom_id: '22222222-2222-4222-8222-222222222999',
          date: '2024-10-15',
          text: 'Test entry',
        }),
      })

      const response = await POST(request)
      const data = await response.json()

      expect(response.status).toBe(403)
      expect(data.error).toBe('Not enrolled in this classroom')
    })
  })

  describe('date + class day enforcement', () => {
    it('should return 400 when date is in the future (Toronto)', async () => {
      const { getTodayInToronto } = await import('@/lib/timezone')
      ;(getTodayInToronto as any).mockReturnValueOnce('2024-10-14')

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
        }
      })
      ;(mockSupabaseClient.from as any) = mockFrom

      const request = new NextRequest('http://localhost:3000/api/student/entries', {
        method: 'POST',
        body: JSON.stringify({
          classroom_id: '22222222-2222-4222-8222-222222222222',
          date: '2024-10-15',
          text: 'Test entry',
        }),
      })

      const response = await POST(request)
      const data = await response.json()

      expect(response.status).toBe(400)
      expect(data.error).toBe('Cannot submit entries for future dates')
    })

    it('should return 400 when date is not a class day', async () => {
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
        } else if (table === 'class_days') {
          return {
            select: vi.fn(() => ({
              eq: vi.fn().mockReturnThis(),
              single: vi.fn().mockResolvedValue({
                data: { is_class_day: false },
                error: null,
              }),
            })),
          }
        }
      })
      ;(mockSupabaseClient.from as any) = mockFrom

      const request = new NextRequest('http://localhost:3000/api/student/entries', {
        method: 'POST',
        body: JSON.stringify({
          classroom_id: '22222222-2222-4222-8222-222222222222',
          date: '2024-10-15',
          text: 'Test entry',
        }),
      })

      const response = await POST(request)
      const data = await response.json()

      expect(response.status).toBe(400)
      expect(data.error).toBe('Not a class day')
    })
  })

  describe('entry creation', () => {
    it('should create new entry when none exists', async () => {
      const mockInsert = vi.fn(() => ({
        select: vi.fn(() => ({
          single: vi.fn().mockResolvedValue({
            data: {
              id: '33333333-3333-4333-8333-333333333335',
              student_id: 'student-1',
              classroom_id: '22222222-2222-4222-8222-222222222222',
              date: '2024-10-15',
              text: 'Test entry',
              on_time: true,
            },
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
        } else if (table === 'class_days') {
          return {
            select: vi.fn(() => ({
              eq: vi.fn().mockReturnThis(),
              single: vi.fn().mockResolvedValue({
                data: { is_class_day: true },
                error: null,
              }),
            })),
          }
        } else if (table === 'entries') {
          return {
            select: vi.fn(() => ({
              eq: vi.fn().mockReturnThis(),
              single: vi.fn().mockResolvedValue({ data: null, error: null }),
            })),
            insert: mockInsert,
          }
        }
      })
      ;(mockSupabaseClient.from as any) = mockFrom

      const request = new NextRequest('http://localhost:3000/api/student/entries', {
        method: 'POST',
        body: JSON.stringify({
          classroom_id: '22222222-2222-4222-8222-222222222222',
          date: '2024-10-15',
          text: 'Test entry',
          minutes_reported: 60,
        }),
      })

      const response = await POST(request)
      const data = await response.json()

      expect(response.status).toBe(200)
      expect(data.entry.id).toBe('33333333-3333-4333-8333-333333333335')
      expect(mockInsert).toHaveBeenCalledWith({
        student_id: 'student-1',
        classroom_id: '22222222-2222-4222-8222-222222222222',
        date: '2024-10-15',
        text: 'Test entry',
        rich_content: {
          type: 'doc',
          content: [
            {
              type: 'paragraph',
              content: [{ type: 'text', text: 'Test entry' }],
            },
          ],
        },
        minutes_reported: 60,
        mood: undefined,
        on_time: expect.any(Boolean),
      })
    })

    it('should update existing entry when one exists', async () => {
      const updateQuery = {
        eq: vi.fn().mockReturnThis(),
        select: vi.fn().mockReturnThis(),
        maybeSingle: vi.fn().mockResolvedValue({ data: { id: '33333333-3333-4333-8333-333333333334', text: 'Updated entry', on_time: true }, error: null }),
      }
      const mockUpdate = vi.fn(() => updateQuery)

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
        } else if (table === 'class_days') {
          return {
            select: vi.fn(() => ({
              eq: vi.fn().mockReturnThis(),
              single: vi.fn().mockResolvedValue({
                data: { is_class_day: true },
                error: null,
              }),
            })),
          }
        } else if (table === 'entries') {
          return {
            select: vi.fn(() => ({
              eq: vi.fn().mockReturnThis(),
              single: vi.fn().mockResolvedValueOnce({
                data: { id: '33333333-3333-4333-8333-333333333334' },
                error: null,
              }),
            })),
            update: mockUpdate,
          }
        }
      })
      ;(mockSupabaseClient.from as any) = mockFrom

      const request = new NextRequest('http://localhost:3000/api/student/entries', {
        method: 'POST',
        body: JSON.stringify({
          classroom_id: '22222222-2222-4222-8222-222222222222',
          date: '2024-10-15',
          text: 'Updated entry',
        }),
      })

      const response = await POST(request)
      const data = await response.json()

      expect(response.status).toBe(200)
      expect(data.entry.id).toBe('33333333-3333-4333-8333-333333333334')
      expect(data.entry.text).toBe('Updated entry')
      expect(mockUpdate).toHaveBeenCalledWith({
        text: 'Updated entry',
        rich_content: {
          type: 'doc',
          content: [
            {
              type: 'paragraph',
              content: [{ type: 'text', text: 'Updated entry' }],
            },
          ],
        },
        minutes_reported: undefined,
        mood: undefined,
        on_time: expect.any(Boolean),
        version: expect.any(Number),
      })
    })

    it('should calculate on_time status using isOnTime', async () => {
      const { isOnTime } = await import('@/lib/timezone')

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
        } else if (table === 'class_days') {
          return {
            select: vi.fn(() => ({
              eq: vi.fn().mockReturnThis(),
              single: vi.fn().mockResolvedValue({
                data: { is_class_day: true },
                error: null,
              }),
            })),
          }
        } else if (table === 'entries') {
          return {
            select: vi.fn(() => ({
              eq: vi.fn().mockReturnThis(),
              single: vi.fn().mockResolvedValue({ data: null, error: null }),
            })),
            insert: vi.fn(() => ({
              select: vi.fn(() => ({
                single: vi.fn().mockResolvedValue({
                  data: { id: '33333333-3333-4333-8333-333333333333' },
                  error: null,
                }),
              })),
            })),
          }
        }
      })
      ;(mockSupabaseClient.from as any) = mockFrom

      const request = new NextRequest('http://localhost:3000/api/student/entries', {
        method: 'POST',
        body: JSON.stringify({
          classroom_id: '22222222-2222-4222-8222-222222222222',
          date: '2024-10-15',
          text: 'Test entry',
        }),
      })

      await POST(request)

      expect(isOnTime).toHaveBeenCalledWith(expect.any(Date), '2024-10-15')
    })

    it('should recalculate on_time when updating entry', async () => {
      const { isOnTime } = await import('@/lib/timezone')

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
        } else if (table === 'class_days') {
          return {
            select: vi.fn(() => ({
              eq: vi.fn().mockReturnThis(),
              single: vi.fn().mockResolvedValue({
                data: { is_class_day: true },
                error: null,
              }),
            })),
          }
        } else if (table === 'entries') {
          return {
            select: vi.fn(() => ({
              eq: vi.fn().mockReturnThis(),
              single: vi.fn().mockResolvedValueOnce({
                data: { id: '33333333-3333-4333-8333-333333333333' },
                error: null,
              }),
            })),
            update: vi.fn(() => ({
              eq: vi.fn(() => ({
                select: vi.fn(() => ({
                  single: vi.fn().mockResolvedValue({
                    data: { id: '33333333-3333-4333-8333-333333333333' },
                    error: null,
                  }),
                })),
              })),
            })),
          }
        }
      })
      ;(mockSupabaseClient.from as any) = mockFrom

      const request = new NextRequest('http://localhost:3000/api/student/entries', {
        method: 'POST',
        body: JSON.stringify({
          classroom_id: '22222222-2222-4222-8222-222222222222',
          date: '2024-10-15',
          text: 'Updated entry',
        }),
      })

      await POST(request)

      expect(isOnTime).toHaveBeenCalledWith(expect.any(Date), '2024-10-15')
    })
  })

  describe('error handling', () => {
    it('should return 500 when creating entry fails', async () => {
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
        } else if (table === 'class_days') {
          return {
            select: vi.fn(() => ({
              eq: vi.fn().mockReturnThis(),
              single: vi.fn().mockResolvedValue({
                data: { is_class_day: true },
                error: null,
              }),
            })),
          }
        } else if (table === 'entries') {
          return {
            select: vi.fn(() => ({
              eq: vi.fn().mockReturnThis(),
              single: vi.fn().mockResolvedValue({ data: null, error: null }),
            })),
            insert: vi.fn(() => ({
              select: vi.fn(() => ({
                single: vi.fn().mockResolvedValue({
                  data: null,
                  error: privateDiagnosticError,
                }),
              })),
            })),
          }
        }
      })
      ;(mockSupabaseClient.from as any) = mockFrom

      const request = new NextRequest('http://localhost:3000/api/student/entries', {
        method: 'POST',
        body: JSON.stringify({
          classroom_id: '22222222-2222-4222-8222-222222222222',
          date: '2024-10-15',
          text: 'Test entry',
        }),
      })

      const diagnostic = vi.spyOn(console, 'error').mockImplementation(() => {})
      try {
        const response = await POST(request)
        expect(response.status).toBe(500)
        expect(await response.json()).toEqual({ error: 'Failed to create entry' })
        expectContentFreeDiagnostic(diagnostic.mock.calls, 'daily_log.create')
      } finally {
        diagnostic.mockRestore()
      }
    })

    it('preserves omitted mood and minutes on a Pal-enabled POST update', async () => {
      await authenticateGuardedPalStudent()
      vi.stubEnv('PAL_ENABLED', 'true')
      vi.stubEnv('PAL_API_URL', 'https://pal.example.test')
      vi.stubEnv('PAL_INTEGRATION_SECRET', 'integration-secret-32-characters-long')
      vi.stubEnv('PAL_PSEUDONYM_SECRET', 'pseudonym-secret-32-characters-long')

      const mockRpc = vi.fn().mockResolvedValue({
        data: {
          ok: true,
          created: false,
          entry: {
            ...guardedPalEntry,
            id: '33333333-3333-4333-8333-333333333333',
            version: 2,
            text: 'Updated reflection',
            rich_content: null,
            minutes_reported: 30,
            mood: '😊',
          },
        },
        error: null,
      })
      ;(mockSupabaseClient as any).rpc = mockRpc
      ;(mockSupabaseClient.from as any) = vi.fn((table: string) => {
        if (table === 'class_days') {
          return {
            select: vi.fn(() => ({
              eq: vi.fn().mockReturnThis(),
              single: vi.fn().mockResolvedValue({
                data: { is_class_day: true },
                error: null,
              }),
            })),
          }
        }
        if (table === 'entries') {
          return {
            select: vi.fn(() => ({
              eq: vi.fn().mockReturnThis(),
              single: vi.fn().mockResolvedValue({
                data: {
                  id: '33333333-3333-4333-8333-333333333333',
                  version: 1,
                  minutes_reported: 30,
                  mood: '😊',
                },
                error: null,
              }),
            })),
          }
        }
      })

      const response = await POST(new NextRequest(
        'http://localhost:3000/api/student/entries',
        {
          method: 'POST',
          body: JSON.stringify({
            classroom_id: '22222222-2222-4222-8222-222222222222',
            date: '2024-10-15',
            text: 'Updated reflection',
          }),
        },
      ))

      expect(response.status).toBe(200)
      expect(mockRpc).toHaveBeenCalledWith(
        'save_daily_log_for_member_v1',
        expect.objectContaining({
          p_expected_entry_id: '33333333-3333-4333-8333-333333333333',
          p_expected_version: 1,
          p_minutes_reported: 30,
          p_mood: '😊',
          p_pal_event: expect.objectContaining({
            event_type: 'daily_log.completed',
          }),
        }),
      )
    })

    it('should return 500 when updating entry fails', async () => {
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
        } else if (table === 'class_days') {
          return {
            select: vi.fn(() => ({
              eq: vi.fn().mockReturnThis(),
              single: vi.fn().mockResolvedValue({
                data: { is_class_day: true },
                error: null,
              }),
            })),
          }
        } else if (table === 'entries') {
          return {
            select: vi.fn(() => ({
              eq: vi.fn().mockReturnThis(),
              single: vi.fn().mockResolvedValueOnce({
                data: { id: '33333333-3333-4333-8333-333333333333' },
                error: null,
              }),
            })),
            update: vi.fn(() => ({
              eq: vi.fn().mockReturnThis(),
              select: vi.fn().mockReturnThis(),
              maybeSingle: vi.fn().mockResolvedValue({ data: null, error: { message: 'Update failed' } }),
            })),
          }
        }
      })
      ;(mockSupabaseClient.from as any) = mockFrom

      const request = new NextRequest('http://localhost:3000/api/student/entries', {
        method: 'POST',
        body: JSON.stringify({
          classroom_id: '22222222-2222-4222-8222-222222222222',
          date: '2024-10-15',
          text: 'Updated entry',
        }),
      })

      const response = await POST(request)
      const data = await response.json()

      expect(response.status).toBe(500)
      expect(data.error).toBe('Failed to update entry')
    })
  })
})

describe('PATCH /api/student/entries', () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  it.each([[false, false], [true, false], [true, true]])('atomically creates the first autosaved log with its Pal fact (classroom %s, identity %s)', async (classroomRequested, identityEnabled) => {
    await authenticateGuardedPalStudent()
    vi.stubEnv('PAL_CLASSROOM_ENABLED', String(classroomRequested))
    vi.stubEnv('PAL_MEMBERSHIP_IDENTITY_ENABLED', String(identityEnabled))
    vi.stubEnv('PAL_ENABLED', 'true')
    vi.stubEnv('PAL_API_URL', 'https://pal.example.test')
    vi.stubEnv('PAL_INTEGRATION_SECRET', 'integration-secret-32-characters-long')
    vi.stubEnv('PAL_PSEUDONYM_SECRET', 'pseudonym-secret-32-characters-long')

    const content: TiptapContent = {
      type: 'doc',
      content: [{
        type: 'paragraph',
        content: [{ type: 'text', text: 'First autosaved log' }],
      }],
    }
    const mockRpc = vi.fn().mockResolvedValue({
      data: {
        ok: true,
        created: true,
        entry: {
          ...guardedPalEntry,
          id: '33333333-3333-4333-8333-333333333333',
          version: 1,
          text: 'First autosaved log',
          rich_content: content,
        },
      },
      error: null,
    })
    ;(mockSupabaseClient as any).rpc = mockRpc
    ;(mockSupabaseClient.from as any) = vi.fn((table: string) => {
      if (table === 'class_days') {
        return {
          select: vi.fn(() => ({
            eq: vi.fn().mockReturnThis(),
            single: vi.fn().mockResolvedValue({
              data: { is_class_day: true },
              error: null,
            }),
          })),
        }
      }
      if (table === 'entries') {
        return {
          select: vi.fn(() => ({
            eq: vi.fn().mockReturnThis(),
            single: vi.fn().mockResolvedValue({
              data: null,
              error: { code: 'PGRST116' },
            }),
          })),
        }
      }
    })

    const response = await PATCH(new NextRequest(
      'http://localhost:3000/api/student/entries',
      {
        method: 'PATCH',
        body: JSON.stringify({
          classroom_id: '22222222-2222-4222-8222-222222222222',
          date: '2024-10-15',
          version: 1,
          rich_content: content,
        }),
      },
    ))

    expect(response.status).toBe(200)
    await expect(response.json()).resolves.toMatchObject({
      entry: { id: '33333333-3333-4333-8333-333333333333' },
      pal_delivery: 'delivered',
    })
    expect(mockRpc).toHaveBeenCalledWith(
      'save_daily_log_for_member_v1',
      expect.objectContaining({
        p_actor_id: guardedPalEntry.student_id,
        p_classroom_id: '22222222-2222-4222-8222-222222222222',
        p_date: '2024-10-15',
      }),
    )
    const [, payload] = mockRpc.mock.calls[0]
    expect(payload).not.toHaveProperty('p_expected_version')
    expect(payload).not.toHaveProperty('p_expected_entry_id')
    if (classroomRequested) {
      expect(payload).not.toHaveProperty('p_pal_event')
    } else {
      expect(payload.p_pal_event).toEqual(expect.objectContaining({
          event_type: 'daily_log.completed',
          metadata: expect.objectContaining({ activity_day: '2024-10-15' }),
      }))
    }
    expect(mockAttemptImmediatePalEventDelivery).toHaveBeenCalledWith({
      membership: { studentId: guardedPalEntry.student_id, classroomId: '22222222-2222-4222-8222-222222222222' },
      event: classroomRequested ? null : expect.objectContaining({ event_type: 'daily_log.completed' }),
      supabase: mockSupabaseClient,
    })
  })

  it('atomically saves an empty autosave without emitting a completion fact', async () => {
    await authenticateGuardedPalStudent()
    vi.stubEnv('PAL_ENABLED', 'true')
    vi.stubEnv('PAL_API_URL', 'https://pal.example.test')
    vi.stubEnv('PAL_INTEGRATION_SECRET', 'integration-secret-32-characters-long')
    vi.stubEnv('PAL_PSEUDONYM_SECRET', 'pseudonym-secret-32-characters-long')

    const content: TiptapContent = {
      type: 'doc',
      content: [{ type: 'paragraph' }],
    }
    const mockRpc = vi.fn().mockResolvedValue({
      data: {
        ok: true,
        created: true,
        entry: { ...guardedPalEntry, id: '33333333-3333-4333-8333-333333333336', version: 1, text: '', rich_content: content },
      },
      error: null,
    })
    ;(mockSupabaseClient as any).rpc = mockRpc
    ;(mockSupabaseClient.from as any) = vi.fn((table: string) => {
      if (table === 'class_days') {
        return {
          select: vi.fn(() => ({
            eq: vi.fn().mockReturnThis(),
            single: vi.fn().mockResolvedValue({
              data: { is_class_day: true },
              error: null,
            }),
          })),
        }
      }
      if (table === 'entries') {
        return {
          select: vi.fn(() => ({
            eq: vi.fn().mockReturnThis(),
            single: vi.fn().mockResolvedValue({
              data: null,
              error: { code: 'PGRST116' },
            }),
          })),
        }
      }
    })

    const response = await PATCH(new NextRequest(
      'http://localhost:3000/api/student/entries',
      {
        method: 'PATCH',
        body: JSON.stringify({
          classroom_id: '22222222-2222-4222-8222-222222222222',
          date: '2024-10-15',
          version: 1,
          rich_content: content,
        }),
      },
    ))

    expect(response.status).toBe(200)
    expect(mockRpc).toHaveBeenCalledWith(
      'save_daily_log_for_member_v1',
      expect.objectContaining({
        p_actor_id: guardedPalEntry.student_id,
      }),
    )
    expect(mockRpc.mock.calls[0][1]).not.toHaveProperty('p_pal_event')
    expect(mockRpc.mock.calls[0][1]).not.toHaveProperty('p_expected_version')
  })

  it('atomically emits the fact when an existing empty autosave gains content', async () => {
    vi.stubEnv('PAL_ENABLED', 'true')
    vi.stubEnv('PAL_API_URL', 'https://pal.example.test')
    vi.stubEnv('PAL_INTEGRATION_SECRET', 'integration-secret-32-characters-long')
    vi.stubEnv('PAL_PSEUDONYM_SECRET', 'pseudonym-secret-32-characters-long')

    const emptyContent: TiptapContent = {
      type: 'doc',
      content: [{ type: 'paragraph' }],
    }
    const nextContent: TiptapContent = {
      type: 'doc',
      content: [{
        type: 'paragraph',
        content: [{ type: 'text', text: 'Now this qualifies' }],
      }],
    }
    const mockRpc = vi.fn().mockResolvedValue({
      data: {
        ok: true,
        created: false,
        entry: {
          id: '33333333-3333-4333-8333-333333333333',
          version: 2,
          text: 'Now this qualifies',
          rich_content: nextContent,
        },
      },
      error: null,
    })
    ;(mockSupabaseClient as any).rpc = mockRpc
    ;(mockSupabaseClient.from as any) = vi.fn((table: string) => {
      if (table === 'class_days') {
        return {
          select: vi.fn(() => ({
            eq: vi.fn().mockReturnThis(),
            single: vi.fn().mockResolvedValue({
              data: { is_class_day: true },
              error: null,
            }),
          })),
        }
      }
      if (table === 'entries') {
        return {
          select: vi.fn(() => ({
            eq: vi.fn().mockReturnThis(),
            single: vi.fn().mockResolvedValue({
              data: {
                id: '33333333-3333-4333-8333-333333333333',
                version: 1,
                text: '',
                rich_content: emptyContent,
                minutes_reported: 45,
                mood: '🙂',
              },
              error: null,
            }),
          })),
        }
      }
    })

    const response = await PATCH(new NextRequest(
      'http://localhost:3000/api/student/entries',
      {
        method: 'PATCH',
        body: JSON.stringify({
          classroom_id: '22222222-2222-4222-8222-222222222222',
          date: '2024-10-15',
          entry_id: '33333333-3333-4333-8333-333333333333',
          version: 1,
          rich_content: nextContent,
        }),
      },
    ))

    expect(response.status).toBe(200)
    expect(mockRpc).toHaveBeenCalledWith(
      'upsert_student_entry_with_pal_event_atomic',
      expect.objectContaining({
        p_expected_version: 1,
        p_minutes_reported: 45,
        p_mood: '🙂',
        p_pal_event: expect.objectContaining({
          event_type: 'daily_log.completed',
        }),
      }),
    )
  })

  it('should apply patch and increment version', async () => {
    const baseContent: TiptapContent = {
      type: 'doc',
      content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Hello' }] }],
    }
    const nextContent: TiptapContent = {
      type: 'doc',
      content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Hello world' }] }],
    }
    const patch = createJsonPatch(baseContent, nextContent)

    const mockUpdate = vi.fn(() => ({
      eq: vi.fn().mockReturnThis(),
      select: vi.fn(() => ({
          maybeSingle: vi.fn().mockResolvedValue({
            data: {
              id: '33333333-3333-4333-8333-333333333333',
              version: 3,
              text: 'Hello world',
              rich_content: nextContent,
              on_time: true,
            },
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
      } else if (table === 'class_days') {
        return {
          select: vi.fn(() => ({
            eq: vi.fn().mockReturnThis(),
            single: vi.fn().mockResolvedValue({
              data: { is_class_day: true },
              error: null,
            }),
          })),
        }
      } else if (table === 'entries') {
        return {
          select: vi.fn(() => ({
            eq: vi.fn().mockReturnThis(),
            single: vi.fn().mockResolvedValue({
              data: {
                id: '33333333-3333-4333-8333-333333333333',
                version: 2,
                text: 'Hello',
                rich_content: baseContent,
              },
              error: null,
            }),
          })),
          update: mockUpdate,
        }
      }
    })
    ;(mockSupabaseClient.from as any) = mockFrom

    const request = new NextRequest('http://localhost:3000/api/student/entries', {
      method: 'PATCH',
      body: JSON.stringify({
        classroom_id: '22222222-2222-4222-8222-222222222222',
        date: '2024-10-15',
        entry_id: '33333333-3333-4333-8333-333333333333',
        version: 2,
        patch,
      }),
    })

    const response = await PATCH(request)
    const data = await response.json()

    expect(response.status).toBe(200)
    expect(data.entry.version).toBe(3)
    expect(mockUpdate).toHaveBeenCalledWith({
      text: 'Hello world',
      rich_content: nextContent,
      on_time: expect.any(Boolean),
      version: 3,
    })
  })

  it('should return 409 when version does not match', async () => {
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
      } else if (table === 'class_days') {
        return {
          select: vi.fn(() => ({
            eq: vi.fn().mockReturnThis(),
            single: vi.fn().mockResolvedValue({
              data: { is_class_day: true },
              error: null,
            }),
          })),
        }
      } else if (table === 'entries') {
        return {
          select: vi.fn(() => ({
            eq: vi.fn().mockReturnThis(),
            single: vi.fn().mockResolvedValue({
              data: {
                id: '33333333-3333-4333-8333-333333333333',
                version: 3,
                text: 'Server entry',
                rich_content: {
                  type: 'doc',
                  content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Server entry' }] }],
                },
              },
              error: null,
            }),
          })),
        }
      }
    })
    ;(mockSupabaseClient.from as any) = mockFrom

    const request = new NextRequest('http://localhost:3000/api/student/entries', {
      method: 'PATCH',
      body: JSON.stringify({
        classroom_id: '22222222-2222-4222-8222-222222222222',
        date: '2024-10-15',
        version: 2,
        rich_content: {
          type: 'doc',
          content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Local entry' }] }],
        },
      }),
    })

    const response = await PATCH(request)
    const data = await response.json()

    expect(response.status).toBe(409)
    expect(data.error).toBe('Entry has been updated elsewhere')
  })

  it('rejects an update when its version changes after the initial read', async () => {
    const baseContent = { type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Original' }] }] }
    const nextContent = { type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'New text' }] }] }
    const versionFilter = vi.fn().mockReturnThis()
    const updateQuery = {
      eq: versionFilter,
      select: vi.fn(() => ({ maybeSingle: vi.fn().mockResolvedValue({ data: null, error: null }) })),
    }
    let reads = 0
    ;(mockSupabaseClient.from as any) = vi.fn((table: string) => {
      if (table === 'class_days') return {
        select: vi.fn(() => ({ eq: vi.fn().mockReturnThis(), single: vi.fn().mockResolvedValue({ data: { is_class_day: true }, error: null }) })),
      }
      if (table === 'entries') return {
        select: vi.fn(() => ({
          eq: vi.fn().mockReturnThis(),
          single: vi.fn().mockImplementation(async () => ({
            data: { id: '33333333-3333-4333-8333-333333333333', version: 2, text: 'Original', rich_content: baseContent }, error: null,
          })),
          maybeSingle: vi.fn().mockImplementation(async () => {
            reads += 1
            return { data: { id: '33333333-3333-4333-8333-333333333333', version: 3, text: 'Other tab', rich_content: baseContent }, error: null }
          }),
        })),
        update: vi.fn(() => updateQuery),
      }
      throw new Error(`Unexpected table: ${table}`)
    })

    const response = await PATCH(new NextRequest('http://localhost:3000/api/student/entries', {
      method: 'PATCH',
      body: JSON.stringify({
        classroom_id: '22222222-2222-4222-8222-222222222222', date: '2024-10-15', entry_id: '33333333-3333-4333-8333-333333333333',
        version: 2, rich_content: nextContent,
      }),
    }))

    expect(response.status).toBe(409)
    expect(versionFilter).toHaveBeenCalledWith('version', 2)
    expect(reads).toBe(1)
  })
})

describe('Daily Log write boundary and legacy POST concurrency', () => {
  const classroomId = '22222222-2222-4222-8222-222222222222'
  const entryId = '33333333-3333-4333-8333-333333333333'
  const body = { classroom_id: classroomId, date: '2024-10-15', text: 'My reflection' }
  beforeEach(() => vi.clearAllMocks())
  it.each([null, 1, [], { ...body, minutes_reported: -1 }, { ...body, minutes_reported: 1.5 },
    { ...body, minutes_reported: '30' }, { ...body, minutes_reported: 1441 }, { ...body, date: '2024-02-30' }, { ...body, classroom_id: 'invalid' }, { ...body, text: 42 }, { ...body, rich_content: { type: 'doc', content: [null] } },
  ])('rejects malformed POST %j before database access', async payload => {
    const response = await POST(new NextRequest('http://localhost/api/student/entries', { method: 'POST', body: JSON.stringify(payload) }))
    expect(response.status).toBe(400)
    expect(mockSupabaseClient.from).not.toHaveBeenCalled()
  })
  it.each([
    { version: '1', rich_content: { type: 'doc', content: [] } },
    { version: 1, patch: [{ op: 'replace', path: '/content' }] },
    { version: 1, patch: [{ op: 'move', path: '/content' }] },
    { version: 1, patch: Array.from({ length: 2001 }, () => ({ op: 'remove', path: '/content/0' })) },
    { version: 1, patch: [{ op: 'add', path: '/attrs', value: 'x'.repeat(60_001) }] },
    { version: 1, rich_content: { type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'x'.repeat(2001) }] }] } },
  ])('rejects malformed or oversized PATCH before database access', async payload => {
    const response = await PATCH(new NextRequest('http://localhost/api/student/entries', { method: 'PATCH', body: JSON.stringify({ classroom_id: classroomId, date: body.date, ...payload }) }))
    expect(response.status).toBe(400)
    expect(mockSupabaseClient.from).not.toHaveBeenCalled()
  })

  it.each(['POST', 'PATCH'] as const)('authenticates %s before reading an invalid body', async method => {
    const { requireRole } = await import('@/lib/auth')
    vi.mocked(requireRole).mockRejectedValueOnce(mockAuthenticationError())
    const input = new NextRequest('http://localhost/api/student/entries', { method, body: 'null' })
    const read = vi.spyOn(input, 'json')
    expect((await (method === 'POST' ? POST : PATCH)(input)).status).toBe(401)
    expect(read).not.toHaveBeenCalled()
  })

  it('rejects a supplied stale POST version before legacy or Pal persistence', async () => {
    const update = vi.fn()
    mockSupabaseClient.from.mockImplementation((table: string) => ({
      select: vi.fn().mockReturnThis(), eq: vi.fn().mockReturnThis(), update,
      single: vi.fn(async () => ({ data: table === 'class_days' ? { is_class_day: true } : { id: entryId, version: 3 }, error: null })),
    }))
    const input = new NextRequest('http://localhost/api/student/entries', { method: 'POST', body: JSON.stringify({ ...body, entry_id: entryId, version: 2 }) })
    const read = vi.spyOn(input, 'json')
    const response = await POST(input)
    expect(response.status).toBe(409)
    expect((await response.json()).entry).toMatchObject({ id: entryId, version: 3 })
    expect(update).not.toHaveBeenCalled()
    expect(read).toHaveBeenCalledTimes(1)
  })

  it.each([
    ['POST', 'update'],
    ['POST', 'create'],
    ['PATCH', 'create'],
  ] as const)('returns the competing entry after a legacy %s %s race', async (method, mode) => {
    const latest = { id: entryId, version: 3, text: 'Other tab', rich_content: { type: 'doc', content: [] } }
    const versionFilter = vi.fn().mockReturnThis()
    const update = vi.fn(() => ({ eq: versionFilter, select: vi.fn(() => ({ maybeSingle: vi.fn(async () => ({ data: null, error: null })), single: vi.fn(async () => ({ data: null, error: null })) })) }))
    const insert = vi.fn(() => ({ select: vi.fn(() => ({ single: vi.fn(async () => ({ data: null, error: { code: '23505' } })) })) }))
    mockSupabaseClient.from.mockImplementation((table: string) => {
      if (table === 'class_days') return { select: vi.fn().mockReturnThis(), eq: vi.fn().mockReturnThis(), single: vi.fn(async () => ({ data: { is_class_day: true }, error: null })) }
      if (table === 'entries') return {
        select: vi.fn().mockReturnThis(), eq: vi.fn().mockReturnThis(),
        single: vi.fn(async () => ({ data: mode === 'update' ? { id: entryId, version: 2 } : null, error: null })),
        maybeSingle: vi.fn(async () => ({ data: latest, error: null })), update, insert,
      }
      throw new Error(`Unexpected table ${table}`)
    })
    const handler = method === 'POST' ? POST : PATCH
    const payload = method === 'POST' ? body : { classroom_id: classroomId, date: body.date, version: 1, rich_content: { type: 'doc', content: [] } }
    const response = await handler(new NextRequest('http://localhost/api/student/entries', { method, body: JSON.stringify(payload) }))
    expect(response.status).toBe(409)
    expect((await response.json()).entry).toEqual(latest)
    if (mode === 'update') expect(versionFilter).toHaveBeenCalledWith('version', 2)
    expect(mode === 'update' ? insert : update).not.toHaveBeenCalled()
  })
})
