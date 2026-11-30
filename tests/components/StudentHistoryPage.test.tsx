import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import HistoryPageComponent from '@/app/student/history/page'
import { fetchClassDaysForClassroom, invalidateClassDaysForClassroom } from '@/lib/class-days-client'
import { fetchStudentClassrooms, invalidateStudentClassrooms } from '@/lib/student-classrooms-client'
import { fetchStudentEntriesForClassroom, invalidateStudentEntriesForClassroom } from '@/lib/student-entries-client'
import type { Classroom } from '@/types'
import JoinClassroomPage from '@/app/join/[code]/page'
import { StudentSessionProvider } from '@/app/student/StudentSessionProvider'

function HistoryPage() {
  return (
    <StudentSessionProvider studentId="student-1">
      <HistoryPageComponent />
    </StudentSessionProvider>
  )
}

const push = vi.fn()
const navigation = { code: 'OPEN42', profileRequired: false }

vi.mock('next/navigation', () => ({
  useRouter: () => ({ push }),
  useParams: () => ({ code: navigation.code }),
  useSearchParams: () => ({
    get: (name: string) => name === 'profile' && navigation.profileRequired ? 'required' : null,
  }),
}))

vi.mock('@/components/Spinner', () => ({
  Spinner: () => <div>Loading...</div>,
}))

vi.mock('@/lib/timezone', () => ({
  getTodayInToronto: () => '2025-05-10',
}))

vi.mock('@/lib/class-days-client', () => ({
  fetchClassDaysForClassroom: vi.fn(),
  invalidateClassDaysForClassroom: vi.fn(),
}))

vi.mock('@/lib/student-classrooms-client', () => ({
  fetchStudentClassrooms: vi.fn(),
  invalidateStudentClassrooms: vi.fn(),
}))

vi.mock('@/lib/student-entries-client', () => ({
  fetchStudentEntriesForClassroom: vi.fn(),
  invalidateStudentEntriesForClassroom: vi.fn(),
}))

const classroom: Classroom = {
  id: 'classroom-1',
  teacher_id: 'teacher-1',
  title: 'History Class',
  class_code: 'ABC123',
  theme_color: 'blue',
  term_label: null,
  allow_enrollment: true,
  start_date: null,
  end_date: null,
  lesson_plan_visibility: 'hidden',
  archived_at: null,
  created_at: '2025-01-01T00:00:00Z',
  updated_at: '2025-01-01T00:00:00Z',
}

function jsonResponse(body: unknown, ok = true): Response {
  return {
    ok,
    json: async () => body,
  } as Response
}

describe('HistoryPage', () => {
  beforeEach(() => {
    vi.mocked(fetchClassDaysForClassroom).mockResolvedValue([
      { id: 'day-1', classroom_id: classroom.id, date: '2025-05-09', prompt_text: null, is_class_day: true },
    ])
    vi.mocked(fetchStudentEntriesForClassroom).mockResolvedValue([])
    vi.mocked(fetchStudentClassrooms).mockResolvedValue([classroom])
    vi.mocked(invalidateStudentClassrooms).mockClear()
    vi.mocked(invalidateClassDaysForClassroom).mockClear()
    vi.mocked(invalidateStudentEntriesForClassroom).mockClear()
    push.mockClear()
    navigation.code = 'OPEN42'
    navigation.profileRequired = false
    vi.stubGlobal('fetch', vi.fn())
  })

  afterEach(() => {
    vi.unstubAllGlobals()
    vi.restoreAllMocks()
    cleanup()
  })

  it('loads student classrooms through the shared cached client', async () => {
    render(<HistoryPage />)

    await waitFor(() => {
      expect(screen.getAllByText('History Class')).toHaveLength(2)
    })
    expect(screen.getByText('My Classes')).toBeInTheDocument()
    expect(fetchStudentClassrooms).toHaveBeenCalledOnce()
    await waitFor(() => {
      expect(fetchClassDaysForClassroom).toHaveBeenCalledWith(classroom.id)
      expect(fetchStudentEntriesForClassroom).toHaveBeenCalledWith(classroom.id, { studentId: 'student-1', revalidate: true })
    })
  })

  it('separates classroom load failures from empty state and retries', async () => {
    vi.mocked(fetchStudentClassrooms).mockRejectedValueOnce(new Error('Classrooms unavailable'))
    const consoleError = vi.spyOn(console, 'error').mockImplementation(() => undefined)

    render(<HistoryPage />)

    expect(await screen.findByRole('alert')).toHaveTextContent('Could not load your classrooms')
    expect(screen.getByRole('heading', { level: 1, name: 'Could not load your classrooms' })).toBeInTheDocument()
    expect(screen.queryByText('No Classes Yet')).not.toBeInTheDocument()

    fireEvent.click(screen.getByRole('button', { name: 'Try again' }))

    await waitFor(() => expect(screen.getAllByText('History Class')).toHaveLength(2))
    expect(screen.getByRole('region', { name: 'Student attendance' })).toHaveFocus()
    expect(invalidateStudentClassrooms).toHaveBeenCalledOnce()
    expect(consoleError).toHaveBeenCalled()
  })

  it('shows an explicit history error with retry instead of an empty list', async () => {
    vi.mocked(fetchClassDaysForClassroom).mockRejectedValueOnce(new Error('History unavailable'))
    const consoleError = vi.spyOn(console, 'error').mockImplementation(() => undefined)

    render(<HistoryPage />)

    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Could not load attendance history',
    )
    expect(screen.queryByText('No class days yet')).not.toBeInTheDocument()

    fireEvent.click(screen.getByRole('button', { name: 'Try again' }))

    expect(await screen.findByText('Fri May 9')).toBeInTheDocument()
    expect(screen.queryByText('Could not load attendance history')).not.toBeInTheDocument()
    expect(screen.getByRole('region', { name: 'Student attendance' })).toHaveFocus()
    expect(invalidateClassDaysForClassroom).toHaveBeenCalledWith(classroom.id)
    expect(invalidateStudentEntriesForClassroom).toHaveBeenCalledWith(classroom.id, 'student-1')
    expect(consoleError).toHaveBeenCalled()
  })

  it('invalidates cached student classrooms after joining a class from the empty state', async () => {
    const joinedClassroom = { ...classroom, id: 'classroom-2', title: 'Joined Class', class_code: 'JOIN42' }
    vi.mocked(fetchStudentClassrooms).mockResolvedValue([])
    vi.stubGlobal('fetch', vi.fn((input: RequestInfo | URL) => {
      const url = String(input)
      if (url === '/api/student/classrooms/join') {
        return Promise.resolve(jsonResponse({ classroom: joinedClassroom }))
      }
      return Promise.reject(new Error(`Unexpected fetch: ${url}`))
    }) as any)

    render(<HistoryPage />)

    expect(await screen.findByText('No Classes Yet')).toBeInTheDocument()

    fireEvent.change(screen.getByRole('textbox', { name: /class code/i }), {
      target: { value: 'join42' },
    })
    fireEvent.click(screen.getByRole('button', { name: 'Join Class' }))

    await waitFor(() => {
      expect(invalidateStudentClassrooms).toHaveBeenCalledOnce()
    })
    await waitFor(() => {
      expect(screen.getAllByText('Joined Class')).toHaveLength(2)
    })
    await waitFor(() => {
      expect(fetchClassDaysForClassroom).toHaveBeenCalledWith(joinedClassroom.id)
    })
  })

  it.each([false, true])('shows the server join retry delay with existing classrooms=%s', async (hasClassrooms) => {
    vi.mocked(fetchStudentClassrooms).mockResolvedValue(hasClassrooms ? [classroom] : [])
    const fetcher = vi.fn().mockResolvedValue(jsonResponse({
      code: 'rate_limited',
      error: 'Too many attempts',
      retryAfterSeconds: 45,
    }, false))
    vi.stubGlobal('fetch', fetcher)

    render(<HistoryPage />)
    if (hasClassrooms) {
      fireEvent.click(await screen.findByRole('button', { name: '+ Join' }))
    }
    const codeInput = await screen.findByRole('textbox', { name: /class code/i })
    fireEvent.change(codeInput, { target: { value: ' OPEN42 ' } })
    fireEvent.click(screen.getByRole('button', { name: hasClassrooms ? 'Join' : 'Join Class', exact: true }))

    const message = 'Too many attempts. Wait 45 seconds before trying again.'
    expect(await screen.findByText(message)).toBeVisible()
    expect(codeInput).toHaveAccessibleDescription(message)
    expect(codeInput).toHaveValue(' OPEN42 ')
    expect(fetcher).toHaveBeenCalledOnce()
    expect(push).not.toHaveBeenCalled()
    expect(invalidateStudentClassrooms).not.toHaveBeenCalled()
  })

  it('continues an open join with one transient retry inside the three-attempt budget', async () => {
    vi.mocked(fetchStudentClassrooms).mockResolvedValue([])
    const fetcher = vi.fn()
      .mockResolvedValueOnce(jsonResponse({
        code: 'profile_required',
        error: 'Enter your name to join this classroom.',
      }, false))
      .mockResolvedValueOnce(jsonResponse({ error: 'Temporary failure' }, false))
      .mockResolvedValueOnce(jsonResponse({
        classroom: { id: 'classroom-2', title: 'Open Biology' },
      }))
    vi.stubGlobal('fetch', fetcher as any)

    render(<HistoryPage />)

    expect(await screen.findByText('No Classes Yet')).toBeInTheDocument()
    fireEvent.change(screen.getByRole('textbox', { name: /class code/i }), {
      target: { value: ' open42 ' },
    })
    fireEvent.click(screen.getByRole('button', { name: 'Join Class' }))

    await waitFor(() => expect(push).toHaveBeenCalledWith('/join/%20OPEN42%20?profile=required'))
    expect(screen.queryByText('Enter your name to join this classroom.')).not.toBeInTheDocument()

    cleanup()
    navigation.code = ' OPEN42 '
    navigation.profileRequired = true
    render(<JoinClassroomPage />)

    expect(await screen.findByRole('heading', { name: 'Tell your teacher who you are' })).toBeVisible()
    expect(fetcher).toHaveBeenCalledOnce()
    fireEvent.change(screen.getByLabelText('First name'), { target: { value: 'Ada' } })
    fireEvent.change(screen.getByLabelText('Last name'), { target: { value: 'Lovelace' } })
    fireEvent.click(screen.getByRole('button', { name: 'Join classroom' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('safe to try again')
    fireEvent.click(screen.getByRole('button', { name: 'Join classroom' }))

    expect(await screen.findByRole('heading', { name: 'You joined this classroom' })).toBeVisible()
    expect(fetcher).toHaveBeenCalledTimes(3)
    for (const call of fetcher.mock.calls.slice(1)) {
      expect(JSON.parse(call[1]?.body as string)).toMatchObject({
        classCode: ' OPEN42 ',
        firstName: 'Ada',
        lastName: 'Lovelace',
      })
    }
  })

  it('opens a submitted log in the shared dialog and returns focus on close', async () => {
    vi.mocked(fetchStudentEntriesForClassroom).mockResolvedValue([
      {
        id: 'entry-1',
        student_id: 'student-1',
        classroom_id: classroom.id,
        date: '2025-05-09',
        text: 'Completed the lesson.',
        rich_content: null,
        version: 1,
        minutes_reported: null,
        mood: null,
        created_at: '2025-05-09T12:00:00Z',
        updated_at: '2025-05-09T12:00:00Z',
        on_time: true,
      },
    ])

    render(<HistoryPage />)

    const logButton = await screen.findByRole('button', {
      name: 'Fri May 9: Present. View log',
    })
    logButton.focus()
    fireEvent.click(logButton)

    expect(await screen.findByRole('dialog')).toHaveTextContent('Completed the lesson.')
    fireEvent.click(screen.getByRole('button', { name: 'Close' }))

    await waitFor(() => expect(logButton).toHaveFocus())
  })
})
