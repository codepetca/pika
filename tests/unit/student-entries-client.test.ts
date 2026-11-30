import { afterEach, describe, expect, it, vi } from 'vitest'
import { fetchStudentEntriesForClassroom, invalidateStudentEntriesForClassroom } from '@/lib/student-entries-client'
import { EXPECTED_DAILY_LOG_STUDENT_HEADER } from '@/lib/contracts/daily-log-request'

const studentId = 'student-1'
const otherStudentId = 'student-2'

function entry(id: string, classroomId = 'classroom-1', ownerId = studentId) {
  return { id, classroom_id: classroomId, student_id: ownerId, date: '2025-12-16' }
}

describe('student-entries-client', () => {
  afterEach(() => {
    invalidateStudentEntriesForClassroom('classroom-1', studentId)
    invalidateStudentEntriesForClassroom('classroom-2', studentId)
    invalidateStudentEntriesForClassroom('classroom-1', otherStudentId)
    vi.unstubAllGlobals()
    vi.restoreAllMocks()
  })

  const invalidBodies = [
    ['null envelope', null],
    ['number envelope', 7],
    ['string envelope', 'unexpected'],
    ['boolean envelope', true],
    ['array envelope', []],
    ['missing field', {}],
    ['null field', { entries: null }],
    ['object field', { entries: {} }],
    ['string field', { entries: 'unexpected' }],
    ['number field', { entries: 7 }],
    ['boolean field', { entries: false }],
  ] as const

  it.each(invalidBodies)('rejects %s without caching and recovers on the next read', async (_label, body) => {
    const fetchMock = vi.fn()
      .mockResolvedValueOnce(Response.json(body))
      .mockResolvedValueOnce(Response.json({ entries: [entry('recovered')] }))
    vi.stubGlobal('fetch', fetchMock)

    await expect(fetchStudentEntriesForClassroom('classroom-1', { studentId })).rejects.toThrow()
    await expect(fetchStudentEntriesForClassroom('classroom-1', { studentId })).resolves.toEqual([entry('recovered')])
    expect(fetchMock).toHaveBeenCalledTimes(2)
  })

  it.each(['invalid JSON', 'consumed body'])('rejects an unreadable successful %s body without caching', async (kind) => {
    const unreadable = kind === 'invalid JSON' ? new Response('<html>failed</html>') : Response.json({ entries: [] })
    if (kind === 'consumed body') await unreadable.json()
    const fetchMock = vi.fn()
      .mockResolvedValueOnce(unreadable)
      .mockResolvedValueOnce(Response.json({ entries: [entry('recovered')] }))
    vi.stubGlobal('fetch', fetchMock)

    await expect(fetchStudentEntriesForClassroom('classroom-1', { studentId })).rejects.toBeInstanceOf(kind === 'consumed body' ? TypeError : SyntaxError)
    await expect(fetchStudentEntriesForClassroom('classroom-1', { studentId })).resolves.toEqual([entry('recovered')])
    expect(fetchMock).toHaveBeenCalledTimes(2)
  })

  it.each([{ records: [] }, { records: [entry('present')] }])('caches a legitimate list $records', async ({ records }) => {
    const fetchMock = vi.fn().mockImplementation(async () => Response.json({ entries: records }))
    vi.stubGlobal('fetch', fetchMock)

    await expect(fetchStudentEntriesForClassroom('classroom-1', { studentId })).resolves.toEqual(records)
    await expect(fetchStudentEntriesForClassroom('classroom-1', { studentId })).resolves.toEqual(records)
    expect(fetchMock).toHaveBeenCalledTimes(1)
  })

  it.each([
    ['readable error', () => Response.json({ error: 'Specific failure' }, { status: 503 }), 'Specific failure'],
    ['unreadable error', () => new Response('<html>failed</html>', { status: 503 }), 'Failed to load entries'],
    ['null error', () => Response.json(null, { status: 503 }), 'Failed to load entries'],
    ['non-string error', () => Response.json({ error: 7 }, { status: 503 }), 'Failed to load entries'],
  ])('preserves %s HTTP failure and permits retry', async (_label, response, message) => {
    const fetchMock = vi.fn()
      .mockResolvedValueOnce(response())
      .mockResolvedValueOnce(Response.json({ entries: [] }))
    vi.stubGlobal('fetch', fetchMock)

    await expect(fetchStudentEntriesForClassroom('classroom-1', { studentId })).rejects.toThrow(message)
    await expect(fetchStudentEntriesForClassroom('classroom-1', { studentId })).resolves.toEqual([])
    expect(fetchMock).toHaveBeenCalledTimes(2)
  })

  it('keeps all and limited entry reads separate and invalidates every limit for one classroom', async () => {
    const fetchMock = vi.fn(async (input: string) => Response.json({
      entries: [entry(input, new URL(input, 'https://example.invalid').searchParams.get('classroom_id')!)],
    }))
    vi.stubGlobal('fetch', fetchMock)
    const all = await fetchStudentEntriesForClassroom('classroom-1', { studentId })
    const one = await fetchStudentEntriesForClassroom('classroom-1', { studentId, limit: 1 })
    const two = await fetchStudentEntriesForClassroom('classroom-1', { studentId, limit: 2 })
    const other = await fetchStudentEntriesForClassroom('classroom-2', { studentId, limit: 1 })
    expect(all).toEqual([entry('/api/student/entries?classroom_id=classroom-1')])
    expect(one).toEqual([entry('/api/student/entries?classroom_id=classroom-1&limit=1')])
    expect(two).toEqual([entry('/api/student/entries?classroom_id=classroom-1&limit=2')])
    await expect(fetchStudentEntriesForClassroom('classroom-1', { studentId })).resolves.toEqual(all)
    await expect(fetchStudentEntriesForClassroom('classroom-1', { studentId, limit: 1 })).resolves.toEqual(one)
    await expect(fetchStudentEntriesForClassroom('classroom-1', { studentId, limit: 2 })).resolves.toEqual(two)
    expect(fetchMock).toHaveBeenCalledTimes(4)
    invalidateStudentEntriesForClassroom('classroom-1', studentId)
    await expect(fetchStudentEntriesForClassroom('classroom-2', { studentId, limit: 1 })).resolves.toEqual(other)
    await fetchStudentEntriesForClassroom('classroom-1', { studentId })
    await fetchStudentEntriesForClassroom('classroom-1', { studentId, limit: 1 })
    await fetchStudentEntriesForClassroom('classroom-1', { studentId, limit: 2 })
    expect(fetchMock).toHaveBeenCalledTimes(7)
  })

  it('isolates pending and cached reads by student and invalidates only the requested student', async () => {
    const first = entry('a')
    const second = entry('b', 'classroom-1', otherStudentId)
    let resolveFirst!: (response: Response) => void
    const firstResponse = new Promise<Response>(resolve => { resolveFirst = resolve })
    const fetchMock = vi.fn()
      .mockReturnValueOnce(firstResponse)
      .mockResolvedValueOnce(Response.json({ entries: [second] }))
      .mockResolvedValueOnce(Response.json({ entries: [first] }))
    vi.stubGlobal('fetch', fetchMock)

    const firstRead = fetchStudentEntriesForClassroom('classroom-1', { studentId })
    const duplicate = fetchStudentEntriesForClassroom('classroom-1', { studentId })
    const secondRead = fetchStudentEntriesForClassroom('classroom-1', { studentId: otherStudentId })
    await expect(secondRead).resolves.toEqual([second])
    resolveFirst(Response.json({ entries: [first] }))
    await expect(firstRead).resolves.toEqual([first])
    await expect(duplicate).resolves.toEqual([first])
    expect(fetchMock).toHaveBeenCalledTimes(2)

    invalidateStudentEntriesForClassroom('classroom-1', studentId)
    await expect(fetchStudentEntriesForClassroom('classroom-1', { studentId: otherStudentId })).resolves.toEqual([second])
    await expect(fetchStudentEntriesForClassroom('classroom-1', { studentId })).resolves.toEqual([first])
    expect(fetchMock).toHaveBeenCalledTimes(3)
  })

  it('caches each exact date window separately from full history and retries only that window', async () => {
    const today = entry('today')
    const prior = { ...entry('prior'), date: '2025-12-12' }
    const older = { ...entry('older'), date: '2025-11-17' }
    const records = [today, prior, older]
    const fetchMock = vi.fn(async (_input: string) => Response.json({ entries: records }))
    vi.stubGlobal('fetch', fetchMock)
    const classroomId = 'classroom-1'

    await expect(fetchStudentEntriesForClassroom(classroomId, { studentId })).resolves.toEqual(records)
    await expect(fetchStudentEntriesForClassroom(classroomId, { studentId, dates: [today.date, prior.date] })).resolves.toEqual([today, prior])
    await expect(fetchStudentEntriesForClassroom(classroomId, { studentId, dates: [prior.date, today.date] })).resolves.toEqual([today, prior])
    await expect(fetchStudentEntriesForClassroom(classroomId, { studentId, dates: [older.date] })).resolves.toEqual([older])
    expect(fetchMock).toHaveBeenCalledTimes(3)
    const scopedRequest = new URL(fetchMock.mock.calls[1]?.[0] ?? '', 'http://localhost')
    expect(scopedRequest.searchParams.getAll('date')).toEqual([prior.date, today.date])
    expect(scopedRequest.searchParams.has('limit')).toBe(false)

    invalidateStudentEntriesForClassroom(classroomId, studentId, { dates: [today.date, prior.date] })
    await expect(fetchStudentEntriesForClassroom(classroomId, { studentId })).resolves.toEqual(records)
    await expect(fetchStudentEntriesForClassroom(classroomId, { studentId, dates: [older.date] })).resolves.toEqual([older])
    await expect(fetchStudentEntriesForClassroom(classroomId, { studentId, dates: [prior.date, today.date] })).resolves.toEqual([today, prior])
    expect(fetchMock).toHaveBeenCalledTimes(4)
  })

  it('does not widen an explicit empty date selection to full history', async () => {
    const fetchMock = vi.fn()
    vi.stubGlobal('fetch', fetchMock)
    await expect(fetchStudentEntriesForClassroom('classroom-1', { studentId, dates: [] })).rejects.toThrow()
    expect(fetchMock).not.toHaveBeenCalled()
  })

  it('revalidates a warm window against the expected student without putting the ID in the URL', async () => {
    const fetchMock = vi.fn()
      .mockResolvedValueOnce(Response.json({ entries: [entry('cached')] }))
      .mockResolvedValueOnce(Response.json({ entries: [entry('current')] }))
    vi.stubGlobal('fetch', fetchMock)
    const dates = ['2025-12-16']

    await expect(fetchStudentEntriesForClassroom('classroom-1', { studentId, dates })).resolves.toEqual([entry('cached')])
    await expect(fetchStudentEntriesForClassroom('classroom-1', { studentId, dates, revalidate: true })).resolves.toEqual([entry('current')])
    expect(fetchMock).toHaveBeenCalledTimes(2)
    expect(fetchMock).toHaveBeenLastCalledWith('/api/student/entries?classroom_id=classroom-1&date=2025-12-16', {
      cache: 'no-store', headers: { [EXPECTED_DAILY_LOG_STUDENT_HEADER]: studentId },
    })
  })

  it.each([
    null,
    { id: 'missing-owner', classroom_id: 'classroom-1' },
    entry('different-student', 'classroom-1', otherStudentId),
    entry('different-classroom', 'classroom-2'),
  ])('rejects and does not cache history with an invalid row %#', async (badRow) => {
    const owned = entry('owned')
    const fetchMock = vi.fn()
      .mockResolvedValueOnce(Response.json({ entries: [owned, badRow] }))
      .mockResolvedValueOnce(Response.json({ entries: [owned] }))
    vi.stubGlobal('fetch', fetchMock)

    await expect(fetchStudentEntriesForClassroom('classroom-1', { studentId })).rejects.toThrow('Failed to load entries')
    await expect(fetchStudentEntriesForClassroom('classroom-1', { studentId })).resolves.toEqual([owned])
    expect(fetchMock).toHaveBeenCalledTimes(2)
  })

  it('retains the 15-second TTL', async () => {
    const clock = vi.spyOn(Date, 'now').mockReturnValue(1_000)
    const fetchMock = vi.fn(async () => Response.json({ entries: [] }))
    vi.stubGlobal('fetch', fetchMock)
    await fetchStudentEntriesForClassroom('classroom-1', { studentId })
    clock.mockReturnValue(15_999)
    await fetchStudentEntriesForClassroom('classroom-1', { studentId })
    expect(fetchMock).toHaveBeenCalledTimes(1)
    clock.mockReturnValue(16_000)
    await fetchStudentEntriesForClassroom('classroom-1', { studentId })
    expect(fetchMock).toHaveBeenCalledTimes(2)
  })
})
