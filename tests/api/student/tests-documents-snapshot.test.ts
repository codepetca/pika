import { beforeEach, describe, expect, it, vi } from 'vitest'
import { NextRequest } from 'next/server'
import { GET } from '@/app/api/student/tests/[id]/documents/[docId]/snapshot/route'

vi.mock('@/lib/auth', () => ({
  requireRole: vi.fn(async () => ({
    id: 'student-1',
    email: 'student1@example.com',
    role: 'student',
  })),
}))

const { defaultTest } = vi.hoisted(() => ({
  defaultTest: {
    id: 'test-1',
    status: 'active',
    documents: [
      {
        id: 'doc-1',
        title: 'Node.js API',
        source: 'link',
        url: 'https://nodejs.org/api/fs.html',
        snapshot_path: 'link-docs/teacher-1/test-1/doc-1/snapshot',
        snapshot_content_type: 'text/html',
        synced_at: '2026-04-02T12:00:00.000Z',
      },
    ],
  },
}))

vi.mock('@/lib/server/tests', async () => {
  const actual = await vi.importActual<any>('@/lib/server/tests')
  return {
    ...actual,
    assertStudentCanAccessTest: vi.fn(async () => ({
      ok: true,
      test: defaultTest,
    })),
  }
})

vi.mock('@/lib/supabase', () => ({
  getServiceRoleClient: vi.fn(() => mockSupabase),
}))

const mockDownload = vi.fn()
const mockFrom = vi.fn()
const rpc = vi.fn()
const mockSupabase = {
  rpc,
  from: mockFrom,
  storage: {
    from: vi.fn(() => ({
      download: mockDownload,
    })),
  },
}

function createMockDownloadBody(content: string, contentType: string) {
  const bytes = new TextEncoder().encode(content)
  return {
    type: contentType,
    stream: () =>
      new ReadableStream({
        start(controller) {
          controller.enqueue(bytes)
          controller.close()
        },
      }),
    arrayBuffer: async () => bytes.slice().buffer,
    text: async () => content,
  }
}

async function readResponseText(response: Response) {
  return Buffer.from(await response.arrayBuffer()).toString('utf8')
}

describe('GET /api/student/tests/[id]/documents/[docId]/snapshot', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    rpc.mockReturnValue({ abortSignal: async () => ({ data: { mode: 'online' }, error: null }) })
    mockFrom.mockImplementation((table: string) => {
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
                data: [],
                error: null,
              })
            ),
          })),
        }
      }

      if (table === 'test_student_availability') {
        return {
          select: vi.fn(() => ({
            eq: vi.fn().mockReturnThis(),
            in: vi.fn().mockResolvedValue({
              data: [],
              error: null,
            }),
          })),
        }
      }

      throw new Error(`Unexpected table: ${table}`)
    })
    mockDownload.mockResolvedValue({
      data: createMockDownloadBody('<html><body>Snapshot</body></html>', 'text/html'),
      error: null,
    })
  })

  it('does not open Storage for paper work even when detailed review is enabled', async () => {
    mockFrom.mockImplementationOnce(() => ({ select: () => ({
      eq: vi.fn().mockReturnThis(),
      maybeSingle: async () => ({ data: { id: 'attempt-1', is_submitted: true, returned_at: null }, error: null }),
    }) }))
    rpc.mockReturnValueOnce({ abortSignal: async () => ({ data: { mode: 'review' }, error: null }) })
    const response = await GET(new NextRequest('http://localhost/api/student/tests/test-1/documents/doc-1/snapshot'), {
      params: Promise.resolve({ id: 'test-1', docId: 'doc-1' }),
    })
    expect(response.status).toBe(404)
    expect(rpc).toHaveBeenCalledWith('paper_test_review_v1', {
      p_actor_id: 'student-1', p_test_id: 'test-1', p_actor_mode: 'existing', p_audience: 'student',
      p_expected_attempt_id: 'attempt-1',
    })
    expect(mockDownload).not.toHaveBeenCalled()
  })

  it('streams the stored snapshot', async () => {
    const response = await GET(
      new NextRequest('http://localhost:3000/api/student/tests/test-1/documents/doc-1/snapshot'),
      { params: Promise.resolve({ id: 'test-1', docId: 'doc-1' }) }
    )

    expect(response.status).toBe(200)
    expect(response.headers.get('content-type')).toBe('text/html')
    expect(response.headers.get('content-security-policy')).toContain("script-src 'none'")
    expect(await readResponseText(response)).toContain('Snapshot')
  })

  it('returns 404 when the link doc has no snapshot', async () => {
    const serverTests = await import('@/lib/server/tests')
    vi.mocked(serverTests.assertStudentCanAccessTest).mockResolvedValueOnce({
      ok: true,
      test: {
        ...defaultTest,
        id: 'test-1',
        documents: [
          {
            id: 'doc-1',
            title: 'Node.js API',
            source: 'link',
            url: 'https://nodejs.org/api/fs.html',
          },
        ],
      } as any,
    })

    const response = await GET(
      new NextRequest('http://localhost:3000/api/student/tests/test-1/documents/doc-1/snapshot'),
      { params: Promise.resolve({ id: 'test-1', docId: 'doc-1' }) }
    )
    const data = await response.json()

    expect(response.status).toBe(404)
    expect(data.error).toBe('Snapshot not found')
  })

  it('does not stream snapshots for draft tests', async () => {
    const serverTests = await import('@/lib/server/tests')
    vi.mocked(serverTests.assertStudentCanAccessTest).mockResolvedValueOnce({
      ok: true,
      test: {
        ...defaultTest,
        status: 'draft',
      } as any,
    })

    const response = await GET(
      new NextRequest('http://localhost:3000/api/student/tests/test-1/documents/doc-1/snapshot'),
      { params: Promise.resolve({ id: 'test-1', docId: 'doc-1' }) }
    )
    const data = await response.json()

    expect(response.status).toBe(404)
    expect(data.error).toBe('Snapshot not found')
    expect(mockDownload).not.toHaveBeenCalled()
  })

  it('does not stream snapshots for closed tests before the student has submitted', async () => {
    const serverTests = await import('@/lib/server/tests')
    vi.mocked(serverTests.assertStudentCanAccessTest).mockResolvedValueOnce({
      ok: true,
      test: {
        ...defaultTest,
        status: 'closed',
      } as any,
    })

    const response = await GET(
      new NextRequest('http://localhost:3000/api/student/tests/test-1/documents/doc-1/snapshot'),
      { params: Promise.resolve({ id: 'test-1', docId: 'doc-1' }) }
    )
    const data = await response.json()

    expect(response.status).toBe(404)
    expect(data.error).toBe('Snapshot not found')
    expect(mockDownload).not.toHaveBeenCalled()
  })

  it('does not stream snapshots when selected-student test access is closed', async () => {
    mockFrom.mockImplementation((table: string) => {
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
            then: vi.fn((resolve: any) => resolve({ data: [], error: null })),
          })),
        }
      }

      if (table === 'test_student_availability') {
        return {
          select: vi.fn(() => ({
            eq: vi.fn().mockReturnThis(),
            in: vi.fn().mockResolvedValue({
              data: [{ student_id: 'student-1', state: 'closed' }],
              error: null,
            }),
          })),
        }
      }

      throw new Error(`Unexpected table: ${table}`)
    })

    const response = await GET(
      new NextRequest('http://localhost:3000/api/student/tests/test-1/documents/doc-1/snapshot'),
      { params: Promise.resolve({ id: 'test-1', docId: 'doc-1' }) }
    )
    const data = await response.json()

    expect(response.status).toBe(404)
    expect(data.error).toBe('Snapshot not found')
    expect(mockDownload).not.toHaveBeenCalled()
  })
})
