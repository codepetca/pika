import React from 'react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { TeacherRosterTab } from '@/app/classrooms/[classroomId]/TeacherRosterTab'
import type { Classroom } from '@/types'
import { AppMessageProvider, TooltipProvider } from '@/ui'
import { invalidateCachedJSONMatching } from '@/lib/request-cache'

const modalCallbacks = vi.hoisted(() => ({
  add: null as ((classroomId: string) => void | Promise<void>) | null,
  upload: null as ((classroomId: string) => void | Promise<void>) | null,
}))

vi.mock('@/components/AddStudentsModal', () => ({
  AddStudentsModal: ({ onSuccess }: { onSuccess: (classroomId: string) => void | Promise<void> }) => {
    modalCallbacks.add = onSuccess
    return null
  },
}))

vi.mock('@/components/UploadRosterModal', () => ({
  UploadRosterModal: ({ onSuccess }: { onSuccess: (classroomId: string) => void | Promise<void> }) => {
    modalCallbacks.upload = onSuccess
    return null
  },
}))

const classroom: Classroom = {
  id: 'classroom-1',
  teacher_id: 'teacher-1',
  title: 'Roster Classroom',
  class_code: 'ABC123',
  theme_color: 'blue',
  term_label: null,
  allow_enrollment: true,
  start_date: null,
  end_date: null,
  lesson_plan_visibility: 'hidden',
  archived_at: null,
  created_at: '2026-01-01T00:00:00.000Z',
  updated_at: '2026-01-01T00:00:00.000Z',
}

const rosterRow = {
  id: 'roster-1',
  email: 'ada@example.com',
  first_name: 'Ada',
  last_name: 'Lovelace',
  student_number: '1001',
  counselor_email: 'counselor@example.com',
  created_at: '2026-01-02T00:00:00.000Z',
  updated_at: '2026-01-02T00:00:00.000Z',
  joined: true,
  student_id: 'student-1',
  joined_at: '2026-01-03T00:00:00.000Z',
}

const secondRosterRow = {
  id: 'roster-2',
  email: 'grace@example.com',
  first_name: 'Grace',
  last_name: 'Hopper',
  student_number: '1002',
  counselor_email: null,
  created_at: '2026-01-02T00:00:00.000Z',
  updated_at: '2026-01-02T00:00:00.000Z',
  joined: true,
  student_id: 'student-2',
  joined_at: '2026-01-03T00:00:00.000Z',
}

const invitedRosterRow = {
  ...rosterRow,
  joined: false,
  student_id: null,
  joined_at: null,
}

const secondInvitedRosterRow = {
  ...secondRosterRow,
  joined: false,
  student_id: null,
  joined_at: null,
}

function mockJson(data: unknown, ok = true) {
  return Promise.resolve({
    ok,
    status: ok ? 200 : 500,
    json: () => Promise.resolve(data),
  }) as any
}

function mockRosterFetch() {
  const fetchMock = vi.fn((input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input)
    const method = init?.method ?? 'GET'

    if (url === `/api/teacher/classrooms/${classroom.id}/roster` && method === 'GET') {
      return mockJson({ roster: [rosterRow, secondRosterRow] })
    }

    if (url === `/api/teacher/classrooms/${classroom.id}/roster/remove` && method === 'POST') {
      return mockJson({ success: true })
    }

    throw new Error(`Unhandled fetch: ${method} ${url}`)
  })
  vi.stubGlobal('fetch', fetchMock)
  return fetchMock
}

function mockInvitationRosterFetch() {
  const fetchMock = vi.fn((input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input)
    const method = init?.method ?? 'GET'

    if (url === `/api/teacher/classrooms/${classroom.id}/roster` && method === 'GET') {
      return mockJson({ roster: [invitedRosterRow, secondInvitedRosterRow] })
    }

    if (url === `/api/teacher/classrooms/${classroom.id}/roster/remove` && method === 'POST') {
      return mockJson({ success: true })
    }

    throw new Error(`Unhandled fetch: ${method} ${url}`)
  })
  vi.stubGlobal('fetch', fetchMock)
  return fetchMock
}

function renderRoster(targetClassroom = classroom) {
  return render(
    <TooltipProvider>
      <AppMessageProvider>
        <TeacherRosterTab classroom={targetClassroom} />
      </AppMessageProvider>
    </TooltipProvider>,
  )
}

function renderRosterElement(targetClassroom = classroom) {
  return (
    <TooltipProvider>
      <AppMessageProvider>
        <TeacherRosterTab classroom={targetClassroom} />
      </AppMessageProvider>
    </TooltipProvider>
  )
}

function renderRosterWithFetch(
  implementation: (input: RequestInfo | URL, init?: RequestInit) => Promise<any>,
) {
  vi.stubGlobal('fetch', vi.fn(implementation))
  return renderRoster()
}

function getIndividualDeleteCalls(fetchMock: ReturnType<typeof vi.fn>) {
  return fetchMock.mock.calls.filter(([input, init]) => {
    return (
      String(input).startsWith(`/api/teacher/classrooms/${classroom.id}/roster/`) &&
      (init as RequestInit | undefined)?.method === 'DELETE'
    )
  })
}

function getRemovalCalls(fetchMock: ReturnType<typeof vi.fn>) {
  return fetchMock.mock.calls.filter(([input, init]) => {
    return (
      String(input) === `/api/teacher/classrooms/${classroom.id}/roster/remove` &&
      (init as RequestInit | undefined)?.method === 'POST'
    )
  })
}

function getRequestBody(call: unknown[]) {
  return JSON.parse(String((call[1] as RequestInit).body))
}

// Long-roster scrolling is covered in the experience matrix browser suite.
describe('TeacherRosterTab', () => {
  it('opens one selected contact, saves through the guarded editor, and returns focus', async () => {
    const user = userEvent.setup()
    const update = vi.fn(() => mockJson({ roster: { updated_at: '2026-01-04T00:00:00.000Z' } }))
    vi.stubGlobal('fetch', vi.fn((input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input)
      if (url.endsWith('/roster')) return mockJson({ roster: [rosterRow, secondRosterRow] })
      if (url.endsWith('/roster/roster-1') && init?.method === 'PATCH') return update()
      throw new Error(`Unexpected request ${url}`)
    }))
    renderRoster()

    expect(screen.queryByRole('button', { name: 'View student contact details' })).not.toBeInTheDocument()
    await user.click(await screen.findByRole('checkbox', { name: 'Select Ada Lovelace' }))
    const opener = screen.getByRole('button', { name: 'View student contact details' })
    await user.click(opener)
    const dialog = screen.getByRole('dialog', { name: 'Student contact details' })
    expect(within(dialog).getByText(rosterRow.email)).toBeInTheDocument()
    expect(within(dialog).getByText(rosterRow.counselor_email)).toBeInTheDocument()

    await user.click(within(dialog).getByRole('button', { name: 'Edit guardian email' }))
    const field = within(dialog).getByRole('textbox', { name: 'Guardian email' })
    expect(field).toHaveFocus()
    await user.clear(field)
    await user.type(field, 'new-guardian@example.invalid')
    await user.click(within(dialog).getByRole('button', { name: 'Save', exact: true }))
    expect(await within(dialog).findByText('new-guardian@example.invalid')).toBeInTheDocument()
    expect(update).toHaveBeenCalledOnce()

    await user.keyboard('{Escape}')
    expect(screen.queryByRole('dialog', { name: 'Student contact details' })).not.toBeInTheDocument()
    expect(opener).toHaveFocus()
    await user.click(screen.getByRole('checkbox', { name: 'Select Grace Hopper' }))
    expect(screen.queryByRole('button', { name: 'View student contact details' })).not.toBeInTheDocument()
  })

  it('retains a selected Details opener across a guardian write conflict', async () => {
    const user = userEvent.setup()
    const refreshed = { ...rosterRow, updated_at: '2026-01-04T00:00:00.000Z' }
    let reads = 0
    vi.stubGlobal('fetch', vi.fn((input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input)
      if (url.endsWith('/roster')) return mockJson({ roster: [reads++ === 0 ? rosterRow : refreshed, secondRosterRow] })
      if (url.endsWith('/roster/roster-1') && init?.method === 'PATCH') {
        return Promise.resolve({ ok: false, status: 409, json: async () => ({ error: 'Roster changed' }) })
      }
      throw new Error(`Unexpected request ${url}`)
    }))
    renderRoster()
    const rowSelection = await screen.findByRole('checkbox', { name: 'Select Ada Lovelace' })
    await user.click(rowSelection)
    const opener = screen.getByRole('button', { name: 'View student contact details' })
    await user.click(opener)
    const dialog = screen.getByRole('dialog', { name: 'Student contact details' })
    await user.click(within(dialog).getByRole('button', { name: 'Edit guardian email' }))
    await user.click(within(dialog).getByRole('button', { name: 'Save', exact: true }))
    expect(await within(dialog).findByText('Roster changed')).toBeInTheDocument()
    expect(reads).toBe(2)
    await user.keyboard('{Escape}')
    expect(rowSelection).toBeChecked()
    expect(opener).toHaveFocus()
  })

  it('shows the Toronto join date beside the joined status', async () => {
    mockRosterFetch()
    renderRoster()
    const row = (await screen.findByText('Ada')).closest('tr')!
    expect(within(row).getByText('Jan 2')).toHaveAttribute('datetime', rosterRow.joined_at)
    expect(within(row).getByText('Jan 2').closest('td')?.querySelector('svg')).toBeNull()
    expect(within(row).getByText('Joined')).toBeInTheDocument()
  })

  it('keeps joined status with no date and leaves unjoined rows empty', async () => {
    renderRosterWithFetch(() => mockJson({ roster: [
      { ...rosterRow, joined_at: null },
      secondInvitedRosterRow,
    ] }))
    const joinedRow = (await screen.findByText('Ada')).closest('tr')!
    expect(within(joinedRow).getByText('Joined')).toBeInTheDocument()
    expect(within(joinedRow).getByText('Joined').closest('td')?.querySelector('svg')).toHaveAttribute('aria-hidden', 'true')
    expect(joinedRow.querySelector('time')).toBeNull()
    const invitedRow = screen.getByText('Grace').closest('tr')!
    expect(within(invitedRow).queryByText('Joined')).not.toBeInTheDocument()
    expect(invitedRow.querySelector('time')).toBeNull()
  })

  afterEach(() => {
    cleanup()
    window.localStorage.clear()
    invalidateCachedJSONMatching('teacher-roster:')
    invalidateCachedJSONMatching('auth-me:')
    vi.unstubAllGlobals()
    modalCallbacks.add = null
    modalCallbacks.upload = null
  })

  it('toggles student gridlines from an unchecked More actions item using the keyboard', async () => {
    mockRosterFetch()
    const user = userEvent.setup()
    const { container } = renderRoster()
    await screen.findByText('Ada')
    const body = container.querySelector('tbody')!
    expect(body).not.toHaveClass('divide-y')
    const trigger = screen.getByRole('button', { name: 'More actions' })
    trigger.focus()
    await user.keyboard('{Enter}')
    const toggle = screen.getByRole('menuitemcheckbox', { name: 'Show gridlines' })
    expect(toggle).toHaveAttribute('aria-checked', 'false')
    toggle.focus()
    await user.keyboard(' ')
    expect(body).toHaveClass('divide-y')
    expect(trigger).toHaveFocus()
    await user.click(trigger)
    expect(screen.getByRole('menuitemcheckbox', { name: 'Show gridlines' })).toHaveAttribute('aria-checked', 'true')
    await user.click(screen.getByRole('menuitemcheckbox', { name: 'Show gridlines' }))
    expect(body).not.toHaveClass('divide-y')
  })

  it('ignores stale roster loads after switching classrooms', async () => {
    const secondClassroom = { ...classroom, id: 'classroom-2', title: 'Second Roster' }
    let resolveFirstRoster: (() => void) | null = null

    const fetchMock = vi.fn((input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input)
      const method = init?.method ?? 'GET'

      if (url === `/api/teacher/classrooms/${classroom.id}/roster` && method === 'GET') {
        return new Promise((resolve) => {
          resolveFirstRoster = () => resolve({
            ok: true,
            status: 200,
            json: () => Promise.resolve({ roster: [rosterRow] }),
          })
        })
      }

      if (url === `/api/teacher/classrooms/${secondClassroom.id}/roster` && method === 'GET') {
        return mockJson({ roster: [secondRosterRow] })
      }

      throw new Error(`Unhandled fetch: ${method} ${url}`)
    })
    vi.stubGlobal('fetch', fetchMock)

    const view = renderRoster()

    await waitFor(() => {
      expect(resolveFirstRoster).toEqual(expect.any(Function))
    })

    view.rerender(renderRosterElement(secondClassroom))

    expect(await screen.findByText('Grace')).toBeInTheDocument()

    await act(async () => {
      resolveFirstRoster?.()
    })

    expect(screen.getByText('Grace')).toBeInTheDocument()
    expect(screen.queryByText('Ada')).not.toBeInTheDocument()
  })

  it('keeps the committed roster load active after an abandoned classroom transition', async () => {
    const secondClassroom = { ...classroom, id: 'classroom-2', title: 'Second Roster' }
    let resolveRoster: (() => void) | null = null
    vi.stubGlobal('fetch', vi.fn((input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input)
      const method = init?.method ?? 'GET'
      if (url === `/api/teacher/classrooms/${classroom.id}/roster` && method === 'GET') {
        return new Promise((resolve) => {
          resolveRoster = () => resolve({
            ok: true,
            status: 200,
            json: () => Promise.resolve({ roster: [rosterRow] }),
          })
        })
      }
      throw new Error(`Unhandled fetch: ${method} ${url}`)
    }))
    const suspended = new Promise<never>(() => {})

    function SuspendSecondClassroom({ classroomId }: { classroomId: string }) {
      if (classroomId === secondClassroom.id) throw suspended
      return null
    }

    function Harness() {
      const [targetClassroom, setTargetClassroom] = React.useState(classroom)
      return (
        <>
          <button
            type="button"
            onClick={() => React.startTransition(() => setTargetClassroom(secondClassroom))}
          >
            Switch classroom
          </button>
          <React.Suspense fallback={<div>Switching</div>}>
            {renderRosterElement(targetClassroom)}
            <SuspendSecondClassroom classroomId={targetClassroom.id} />
          </React.Suspense>
        </>
      )
    }

    render(<Harness />)
    await waitFor(() => expect(resolveRoster).toEqual(expect.any(Function)))
    fireEvent.click(screen.getByRole('button', { name: 'Switch classroom' }))
    expect(screen.queryByText('Switching')).not.toBeInTheDocument()

    await act(async () => {
      resolveRoster?.()
    })

    expect(await screen.findByText('Ada')).toBeInTheDocument()
    expect(screen.getByRole('region', { name: 'Classroom roster' })).toBeInTheDocument()
  })

  it('keeps a committed counselor save active after an abandoned classroom transition', async () => {
    const user = userEvent.setup()
    const secondClassroom = { ...classroom, id: 'classroom-2', title: 'Second Roster' }
    let resolveSave: (() => void) | null = null
    vi.stubGlobal('fetch', vi.fn((input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input)
      const method = init?.method ?? 'GET'
      if (url === `/api/teacher/classrooms/${classroom.id}/roster` && method === 'GET') {
        return mockJson({ roster: [rosterRow] })
      }
      if (url === `/api/teacher/classrooms/${classroom.id}/roster/${rosterRow.id}` && method === 'PATCH') {
        return new Promise((resolve) => {
          resolveSave = () => resolve({
            ok: true,
            status: 200,
            json: () => Promise.resolve({
              roster: {
                id: rosterRow.id,
                counselor_email: 'updated@example.com',
                updated_at: '2026-08-16T14:00:00.000Z',
              },
            }),
          })
        })
      }
      throw new Error(`Unhandled fetch: ${method} ${url}`)
    }))
    const suspended = new Promise<never>(() => {})

    function SuspendSecondClassroom({ classroomId }: { classroomId: string }) {
      if (classroomId === secondClassroom.id) throw suspended
      return null
    }

    function Harness() {
      const [targetClassroom, setTargetClassroom] = React.useState(classroom)
      return (
        <>
          <button
            type="button"
            onClick={() => React.startTransition(() => setTargetClassroom(secondClassroom))}
          >
            Switch classroom
          </button>
          <React.Suspense fallback={<div>Switching</div>}>
            {renderRosterElement(targetClassroom)}
            <SuspendSecondClassroom classroomId={targetClassroom.id} />
          </React.Suspense>
        </>
      )
    }

    render(<Harness />)
    await user.click(await screen.findByRole('button', {
      name: 'Edit guardian email for Ada Lovelace',
    }))
    const input = screen.getByRole('textbox', { name: 'Guardian email for Ada Lovelace' })
    expect(input).toHaveAttribute('placeholder', 'guardian@example.com')
    await user.clear(input)
    await user.type(input, 'updated@example.com')
    await user.click(screen.getByRole('button', { name: 'Save guardian email for Ada Lovelace' }))
    await waitFor(() => expect(resolveSave).toEqual(expect.any(Function)))

    fireEvent.click(screen.getByRole('button', { name: 'Switch classroom' }))
    expect(screen.queryByText('Switching')).not.toBeInTheDocument()

    await act(async () => {
      resolveSave?.()
    })

    expect(await screen.findByRole('button', {
      name: 'Edit guardian email for Ada Lovelace',
    })).toHaveTextContent('updated@example.com')
  })

  it.each(['add', 'upload'] as const)(
    'ignores a stale %s success callback while the next classroom loads',
    async (callbackName) => {
      const secondClassroom = { ...classroom, id: 'classroom-2', title: 'Second Roster' }
      let resolveSecondRoster: (() => void) | null = null
      vi.stubGlobal('fetch', vi.fn((input: RequestInfo | URL, init?: RequestInit) => {
        const url = String(input)
        const method = init?.method ?? 'GET'

        if (url === `/api/teacher/classrooms/${classroom.id}/roster` && method === 'GET') {
          return mockJson({ roster: [rosterRow] })
        }
        if (url === `/api/teacher/classrooms/${secondClassroom.id}/roster` && method === 'GET') {
          return new Promise((resolve) => {
            resolveSecondRoster = () => resolve({
              ok: true,
              status: 200,
              json: () => Promise.resolve({ roster: [secondRosterRow] }),
            })
          })
        }

        throw new Error(`Unhandled fetch: ${method} ${url}`)
      }))

      const view = renderRoster()
      expect(await screen.findByText('Ada')).toBeInTheDocument()
      const staleSuccess = modalCallbacks[callbackName]
      expect(staleSuccess).toEqual(expect.any(Function))

      view.rerender(renderRosterElement(secondClassroom))
      await waitFor(() => expect(resolveSecondRoster).toEqual(expect.any(Function)))
      act(() => staleSuccess?.(classroom.id))

      await act(async () => {
        resolveSecondRoster?.()
      })

      expect(await screen.findByText('Grace')).toBeInTheDocument()
      expect(screen.queryByText('Ada')).not.toBeInTheDocument()
      expect(screen.getByRole('button', { name: 'Add students' })).toBeEnabled()
    },
  )

  it('hides the current roster while the next classroom roster loads', async () => {
    const secondClassroom = { ...classroom, id: 'classroom-2', title: 'Second Roster' }
    let resolveSecondRoster: (() => void) | null = null

    const fetchMock = vi.fn((input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input)
      const method = init?.method ?? 'GET'

      if (url === `/api/teacher/classrooms/${classroom.id}/roster` && method === 'GET') {
        return mockJson({ roster: [rosterRow] })
      }

      if (url === `/api/teacher/classrooms/${secondClassroom.id}/roster` && method === 'GET') {
        return new Promise((resolve) => {
          resolveSecondRoster = () => resolve({
            ok: true,
            status: 200,
            json: () => Promise.resolve({ roster: [secondRosterRow] }),
          })
        })
      }

      throw new Error(`Unhandled fetch: ${method} ${url}`)
    })
    vi.stubGlobal('fetch', fetchMock)

    const view = renderRoster()

    expect(await screen.findByText('Ada')).toBeInTheDocument()

    view.rerender(renderRosterElement(secondClassroom))

    expect(screen.queryByText('Ada')).not.toBeInTheDocument()

    await waitFor(() => {
      expect(resolveSecondRoster).toEqual(expect.any(Function))
    })
    await act(async () => {
      resolveSecondRoster?.()
    })

    expect(await screen.findByText('Grace')).toBeInTheDocument()
    expect(screen.queryByText('Ada')).not.toBeInTheDocument()
  })

  it('distinguishes a failed roster read from an empty roster and retries in place', async () => {
    const user = userEvent.setup()
    let resolveRetry: (() => void) | null = null
    let rosterAttempts = 0
    vi.stubGlobal('fetch', vi.fn((input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input)
      const method = init?.method ?? 'GET'

      if (url === `/api/teacher/classrooms/${classroom.id}/roster` && method === 'GET') {
        rosterAttempts += 1
        if (rosterAttempts === 1) {
          return mockJson({ error: 'Roster service unavailable' }, false)
        }
        return new Promise((resolve) => {
          resolveRetry = () => resolve({
            ok: true,
            status: 200,
            json: () => Promise.resolve({ roster: [rosterRow, secondRosterRow] }),
          })
        })
      }

      throw new Error(`Unhandled fetch: ${method} ${url}`)
    }))

    renderRoster()

    expect(await screen.findByRole('alert')).toHaveTextContent('Roster unavailable')
    expect(screen.queryByText('No students on the roster')).not.toBeInTheDocument()

    const retry = screen.getByRole('button', { name: 'Retry loading roster' })
    retry.focus()
    await user.click(retry)

    expect(screen.getByRole('button', { name: 'Retrying roster' })).toHaveFocus()
    expect(screen.getByRole('button', { name: 'Retrying roster' })).toHaveAttribute(
      'aria-disabled',
      'true',
    )

    await act(async () => {
      resolveRetry?.()
    })

    expect(await screen.findByText('Ada')).toBeInTheDocument()
    expect(screen.getByRole('region', { name: 'Classroom roster' })).toHaveFocus()
  })

  it('renders a successful empty roster without an error', async () => {
    vi.stubGlobal('fetch', vi.fn((input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input)
      const method = init?.method ?? 'GET'

      if (url === `/api/teacher/classrooms/${classroom.id}/roster` && method === 'GET') {
        return mockJson({ roster: [] })
      }

      throw new Error(`Unhandled fetch: ${method} ${url}`)
    }))

    renderRoster()

    expect(await screen.findByText('No students on the roster')).toBeInTheDocument()
    expect(screen.queryByRole('alert')).not.toBeInTheDocument()
  })

  it('keeps retry focus when another cold roster read fails', async () => {
    const user = userEvent.setup()
    let resolveRetry: (() => void) | null = null
    let rosterAttempts = 0
    vi.stubGlobal('fetch', vi.fn((input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input)
      const method = init?.method ?? 'GET'

      if (url === `/api/teacher/classrooms/${classroom.id}/roster` && method === 'GET') {
        rosterAttempts += 1
        if (rosterAttempts === 1) {
          return mockJson({ error: 'Roster service unavailable' }, false)
        }
        return new Promise((resolve) => {
          resolveRetry = () => resolve({
            ok: false,
            status: 500,
            json: () => Promise.resolve({ error: 'Still unavailable' }),
          })
        })
      }

      throw new Error(`Unhandled fetch: ${method} ${url}`)
    }))

    renderRoster()
    const retry = await screen.findByRole('button', { name: 'Retry loading roster' })
    retry.focus()
    await user.click(retry)

    await act(async () => {
      resolveRetry?.()
    })

    const failedRetry = await screen.findByRole('button', { name: 'Retry loading roster' })
    expect(failedRetry).toHaveFocus()
    expect(screen.getByRole('alert')).toHaveTextContent('Still unavailable')
  })

  it('renders the roster without a summary inspector pane', async () => {
    mockRosterFetch()

    renderRoster()

    const firstName = await screen.findByRole('cell', { name: 'Ada' })
    expect(firstName).toHaveAttribute('title', 'Ada')
    expect(within(firstName).getByText('Ada')).toHaveClass('truncate')
    const contextBar = screen.getByRole('region', { name: 'Roster controls' })
    const addStudentsButton = screen.getByRole('button', { name: 'Add students' })
    const moreActionsButton = screen.getByRole('button', { name: 'More actions' })
    expect(contextBar).toHaveClass('grid', 'relative', 'z-floating')
    expect(contextBar.children[1].contains(addStudentsButton)).toBe(true)
    expect(contextBar.children[2].contains(moreActionsButton)).toBe(true)
    expect(addStudentsButton).toHaveTextContent('')
    expect(moreActionsButton).toHaveAttribute('aria-haspopup', 'menu')
    expect(moreActionsButton.closest('.fixed')).toBeNull()
    expect(screen.getByRole('region', { name: 'Classroom roster' })).toHaveAttribute(
      'aria-keyshortcuts',
      'ArrowUp ArrowDown Home End Escape',
    )
    fireEvent.click(screen.getByText('Ada'))
    const selectedRow = screen.getByRole('row', { name: /Ada Lovelace/ })
    expect(selectedRow).toHaveAttribute('id', 'roster-student-row-roster-1')
    expect(selectedRow).toHaveAttribute('aria-selected', 'true')
    expect(selectedRow).toHaveAttribute('tabindex', '-1')
    expect(screen.queryByText('Roster Summary')).not.toBeInTheDocument()
    expect(screen.queryByRole('separator', { name: 'Resize Roster panes' })).not.toBeInTheDocument()
  })

  it('uses shared sorting, selection, and resizable column behavior', async () => {
    const user = userEvent.setup()
    mockRosterFetch()

    renderRoster()

    await screen.findByText('Ada')

    expect(screen.getByRole('separator', { name: 'Resize First column' })).toHaveAttribute(
      'aria-valuenow',
      '96',
    )
    expect(screen.getByRole('separator', { name: 'Resize Email (main) column' })).toBeInTheDocument()
    expect(screen.getByRole('separator', { name: 'Resize Guardian email column' })).toBeInTheDocument()
    expect(screen.getByRole('columnheader', { name: 'Guardian email' })).toHaveClass(
      'hidden',
      'md:table-cell',
    )
    expect(screen.getByRole('table').querySelectorAll('col')[4]).toHaveClass(
      'hidden',
      'md:table-column',
    )

    fireEvent.keyDown(screen.getByRole('separator', { name: 'Resize First column' }), { key: 'Home' })
    expect(screen.getByRole('separator', { name: 'Resize First column' })).toHaveAttribute(
      'aria-valuenow',
      '64',
    )

    await user.click(screen.getByRole('checkbox', { name: 'Select Ada Lovelace' }))
    expect(screen.getByRole('checkbox', { name: 'Select all students' })).toHaveAttribute(
      'aria-checked',
      'mixed',
    )

    await user.click(screen.getByRole('button', { name: 'Email (main)' }))
    expect(screen.getByRole('columnheader', { name: 'Email (main)' })).toHaveAttribute(
      'aria-sort',
      'ascending',
    )
    await user.click(screen.getByRole('button', { name: 'Email (main)' }))
    expect(screen.getByRole('columnheader', { name: 'Email (main)' })).toHaveAttribute(
      'aria-sort',
      'descending',
    )
  })

  it('sorts Joined groups by last name, first name, then roster ID', async () => {
    const user = userEvent.setup()
    const rows = [
      { ...rosterRow, id: 'joined-zulu', email: 'joined-zulu@example.com', last_name: 'Zulu', first_name: 'Amy', joined: true },
      { ...rosterRow, id: 'invited-same-b', email: 'invited-same-b@example.com', last_name: 'Same', first_name: 'Amy', joined: false },
      { ...rosterRow, id: 'joined-alpha', email: 'joined-alpha@example.com', last_name: 'Alpha', first_name: 'Bea', joined: true },
      { ...rosterRow, id: 'invited-same-a', email: 'invited-same-a@example.com', last_name: 'Same', first_name: 'Amy', joined: false },
      { ...rosterRow, id: 'invited-alpha', email: 'invited-alpha@example.com', last_name: 'Alpha', first_name: 'Bea', joined: false },
    ]
    renderRosterWithFetch((input, init) => {
      if (String(input) === `/api/teacher/classrooms/${classroom.id}/roster` && (init?.method ?? 'GET') === 'GET') {
        return mockJson({ roster: rows })
      }
      throw new Error(`Unhandled fetch: ${init?.method ?? 'GET'} ${String(input)}`)
    })

    await screen.findByText('joined-zulu@example.com')
    const displayedRowIds = () => Array.from(
      screen.getByRole('table').querySelectorAll('tbody tr'),
      (row) => row.id,
    )

    const joinedSortButton = screen.getByRole('button', { name: /^Joined/ })
    await user.click(joinedSortButton)
    expect(displayedRowIds()).toEqual([
      'roster-student-row-invited-alpha',
      'roster-student-row-invited-same-a',
      'roster-student-row-invited-same-b',
      'roster-student-row-joined-alpha',
      'roster-student-row-joined-zulu',
    ])

    await user.click(joinedSortButton)
    expect(displayedRowIds()).toEqual([
      'roster-student-row-joined-alpha',
      'roster-student-row-joined-zulu',
      'roster-student-row-invited-alpha',
      'roster-student-row-invited-same-a',
      'roster-student-row-invited-same-b',
    ])
  })

  it('supports direct roster row navigation and Escape focus recovery', async () => {
    mockRosterFetch()
    renderRoster()

    await screen.findByText('Ada')
    const rosterRegion = screen.getByRole('region', { name: 'Classroom roster' })
    rosterRegion.focus()

    fireEvent.keyDown(rosterRegion, { key: 'ArrowDown' })
    await waitFor(() => {
      expect(screen.getByRole('row', { name: /Grace Hopper/ })).toHaveFocus()
    })
    expect(screen.getByRole('row', { name: /Grace Hopper/ })).toHaveAttribute(
      'aria-selected',
      'true',
    )

    fireEvent.keyDown(screen.getByRole('row', { name: /Grace Hopper/ }), { key: 'ArrowDown' })
    await waitFor(() => {
      expect(screen.getByRole('row', { name: /Ada Lovelace/ })).toHaveFocus()
    })

    fireEvent.keyDown(screen.getByRole('row', { name: /Ada Lovelace/ }), { key: 'Escape' })
    expect(rosterRegion).toHaveFocus()
    expect(screen.getByRole('row', { name: /Ada Lovelace/ })).toHaveAttribute(
      'aria-selected',
      'false',
    )
  })

  it('keeps a failed counselor save scoped to its editor and restores focus after retry', async () => {
    const user = userEvent.setup()
    let counselorAttempts = 0
    vi.stubGlobal('fetch', vi.fn((input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input)
      const method = init?.method ?? 'GET'

      if (url === `/api/teacher/classrooms/${classroom.id}/roster` && method === 'GET') {
        return mockJson({ roster: [rosterRow, secondRosterRow] })
      }
      if (url === `/api/teacher/classrooms/${classroom.id}/roster/${rosterRow.id}` && method === 'PATCH') {
        counselorAttempts += 1
        return counselorAttempts === 1
          ? mockJson({ error: 'Counselor save failed' }, false)
          : mockJson({ id: rosterRow.id, counselor_email: 'new-counselor@example.com' })
      }

      throw new Error(`Unhandled fetch: ${method} ${url}`)
    }))

    renderRoster()
    await user.click(await screen.findByRole('button', {
      name: 'Edit guardian email for Ada Lovelace',
    }))

    const input = screen.getByRole('textbox', { name: 'Guardian email for Ada Lovelace' })
    expect(input).toHaveClass('min-h-control')
    await user.clear(input)
    await user.type(input, 'new-counselor@example.com')
    await user.click(screen.getByRole('button', { name: 'Save guardian email for Ada Lovelace' }))

    const editorAlert = await screen.findByRole('alert')
    expect(editorAlert).toHaveTextContent('Counselor save failed')
    const failedInput = screen.getByRole('textbox', { name: 'Guardian email for Ada Lovelace' })
    expect(failedInput).toHaveValue('new-counselor@example.com')
    expect(failedInput).toHaveAttribute('aria-describedby', editorAlert.id)
    expect(failedInput).toHaveAttribute('aria-invalid', 'true')

    await user.click(screen.getByRole('button', { name: 'Save guardian email for Ada Lovelace' }))

    const editTrigger = await screen.findByRole('button', {
      name: 'Edit guardian email for Ada Lovelace',
    })
    await waitFor(() => expect(editTrigger).toHaveFocus())
    expect(editTrigger).toHaveTextContent('new-counselor@example.com')
  })

  it('refreshes a conflicting counselor revision before retrying the preserved draft', async () => {
    const user = userEvent.setup()
    const initialRevision = '2026-08-16T12:00:00.000Z'
    const refreshedRevision = '2026-08-16T12:01:00.000Z'
    const savedRevision = '2026-08-16T12:02:00.000Z'
    let rosterLoads = 0
    let counselorAttempts = 0
    const fetchMock = vi.fn((input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input)
      const method = init?.method ?? 'GET'

      if (url === `/api/teacher/classrooms/${classroom.id}/roster` && method === 'GET') {
        rosterLoads += 1
        return mockJson({
          roster: [{
            ...rosterRow,
            counselor_email: rosterLoads === 1 ? 'counselor@example.com' : 'server@example.com',
            updated_at: rosterLoads === 1 ? initialRevision : refreshedRevision,
          }],
        })
      }
      if (url === `/api/teacher/classrooms/${classroom.id}/roster/${rosterRow.id}` && method === 'PATCH') {
        counselorAttempts += 1
        if (counselorAttempts === 1) {
          return Promise.resolve({
            ok: false,
            status: 409,
            json: () => Promise.resolve({ error: 'Guardian email changed elsewhere.' }),
          })
        }
        return mockJson({
          roster: {
            id: rosterRow.id,
            counselor_email: 'attempted@example.com',
            updated_at: savedRevision,
          },
        })
      }
      throw new Error(`Unhandled fetch: ${method} ${url}`)
    })
    vi.stubGlobal('fetch', fetchMock)

    renderRoster()
    await user.click(await screen.findByRole('button', {
      name: 'Edit guardian email for Ada Lovelace',
    }))
    const input = screen.getByRole('textbox', { name: 'Guardian email for Ada Lovelace' })
    await user.clear(input)
    await user.type(input, 'attempted@example.com')
    await user.click(screen.getByRole('button', { name: 'Save guardian email for Ada Lovelace' }))

    expect(await screen.findByRole('alert')).toHaveTextContent('Guardian email changed elsewhere.')
    expect(screen.getByRole('textbox', { name: 'Guardian email for Ada Lovelace' }))
      .toHaveValue('attempted@example.com')
    expect(rosterLoads).toBe(2)

    await user.click(screen.getByRole('button', { name: 'Save guardian email for Ada Lovelace' }))
    expect(await screen.findByRole('button', {
      name: 'Edit guardian email for Ada Lovelace',
    })).toHaveTextContent('attempted@example.com')

    const patchBodies = fetchMock.mock.calls
      .filter(([, init]) => (init as RequestInit | undefined)?.method === 'PATCH')
      .map((call) => getRequestBody(call))
    expect(patchBodies).toEqual([
      { counselor_email: 'attempted@example.com', expected_updated_at: initialRevision },
      { counselor_email: 'attempted@example.com', expected_updated_at: refreshedRevision },
    ])
  })

  it('does not let a stale counselor conflict supersede the next classroom load', async () => {
    const user = userEvent.setup()
    const secondClassroom = { ...classroom, id: 'classroom-2', title: 'Second Roster' }
    let firstClassroomLoads = 0
    let resolveConflict: (() => void) | null = null
    let resolveSecondRoster: (() => void) | null = null
    vi.stubGlobal('fetch', vi.fn((input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input)
      const method = init?.method ?? 'GET'

      if (url === `/api/teacher/classrooms/${classroom.id}/roster` && method === 'GET') {
        firstClassroomLoads += 1
        return mockJson({ roster: [rosterRow] })
      }
      if (url === `/api/teacher/classrooms/${classroom.id}/roster/${rosterRow.id}` && method === 'PATCH') {
        return new Promise((resolve) => {
          resolveConflict = () => resolve({
            ok: false,
            status: 409,
            json: () => Promise.resolve({ error: 'Guardian email changed elsewhere.' }),
          })
        })
      }
      if (url === `/api/teacher/classrooms/${secondClassroom.id}/roster` && method === 'GET') {
        return new Promise((resolve) => {
          resolveSecondRoster = () => resolve({
            ok: true,
            status: 200,
            json: () => Promise.resolve({ roster: [secondRosterRow] }),
          })
        })
      }
      throw new Error(`Unhandled fetch: ${method} ${url}`)
    }))

    const view = renderRoster()
    await user.click(await screen.findByRole('button', {
      name: 'Edit guardian email for Ada Lovelace',
    }))
    await user.click(screen.getByRole('button', { name: 'Save guardian email for Ada Lovelace' }))
    await waitFor(() => expect(resolveConflict).toEqual(expect.any(Function)))

    view.rerender(renderRosterElement(secondClassroom))
    await waitFor(() => expect(resolveSecondRoster).toEqual(expect.any(Function)))
    await act(async () => {
      resolveConflict?.()
    })

    expect(firstClassroomLoads).toBe(1)
    await act(async () => {
      resolveSecondRoster?.()
    })
    expect(await screen.findByText('Grace')).toBeInTheDocument()
    expect(screen.getByRole('region', { name: 'Classroom roster' })).toBeInTheDocument()
  })

  it('does not refresh a counselor conflict after the roster unmounts', async () => {
    const user = userEvent.setup()
    let rosterLoads = 0
    let resolveConflict: (() => void) | null = null
    vi.stubGlobal('fetch', vi.fn((input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input)
      const method = init?.method ?? 'GET'

      if (url === `/api/teacher/classrooms/${classroom.id}/roster` && method === 'GET') {
        rosterLoads += 1
        return mockJson({ roster: [rosterRow] })
      }
      if (url === `/api/teacher/classrooms/${classroom.id}/roster/${rosterRow.id}` && method === 'PATCH') {
        return new Promise((resolve) => {
          resolveConflict = () => resolve({
            ok: false,
            status: 409,
            json: () => Promise.resolve({ error: 'Guardian email changed elsewhere.' }),
          })
        })
      }
      throw new Error(`Unhandled fetch: ${method} ${url}`)
    }))

    const view = renderRoster()
    await user.click(await screen.findByRole('button', {
      name: 'Edit guardian email for Ada Lovelace',
    }))
    await user.click(screen.getByRole('button', { name: 'Save guardian email for Ada Lovelace' }))
    await waitFor(() => expect(resolveConflict).toEqual(expect.any(Function)))

    view.unmount()
    await act(async () => {
      resolveConflict?.()
    })

    expect(rosterLoads).toBe(1)
  })

  it('does not let an older counselor save close a newer row editor', async () => {
    const user = userEvent.setup()
    let resolveAdaSave: (() => void) | null = null
    vi.stubGlobal('fetch', vi.fn((input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input)
      const method = init?.method ?? 'GET'

      if (url === `/api/teacher/classrooms/${classroom.id}/roster` && method === 'GET') {
        return mockJson({ roster: [rosterRow, secondRosterRow] })
      }
      if (url === `/api/teacher/classrooms/${classroom.id}/roster/${rosterRow.id}` && method === 'PATCH') {
        return new Promise((resolve) => {
          resolveAdaSave = () => resolve({
            ok: true,
            status: 200,
            json: () => Promise.resolve({ id: rosterRow.id, counselor_email: 'ada-new@example.com' }),
          })
        })
      }

      throw new Error(`Unhandled fetch: ${method} ${url}`)
    }))

    renderRoster()
    await user.click(await screen.findByRole('button', {
      name: 'Edit guardian email for Ada Lovelace',
    }))
    const adaInput = screen.getByRole('textbox', { name: 'Guardian email for Ada Lovelace' })
    await user.clear(adaInput)
    await user.type(adaInput, 'ada-new@example.com')
    await user.click(screen.getByRole('button', { name: 'Save guardian email for Ada Lovelace' }))

    await user.click(screen.getByRole('button', {
      name: 'Edit guardian email for Grace Hopper',
    }))
    expect(screen.getByRole('textbox', { name: 'Guardian email for Grace Hopper' })).toBeInTheDocument()

    await act(async () => {
      resolveAdaSave?.()
    })

    expect(screen.getByRole('textbox', { name: 'Guardian email for Grace Hopper' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Edit guardian email for Ada Lovelace' }))
      .toHaveTextContent('ada-new@example.com')
  })

  it('prevents a second save for the same counselor row while its request is pending', async () => {
    const user = userEvent.setup()
    let resolveAdaSave: (() => void) | null = null
    const fetchMock = vi.fn((input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input)
      const method = init?.method ?? 'GET'

      if (url === `/api/teacher/classrooms/${classroom.id}/roster` && method === 'GET') {
        return mockJson({ roster: [rosterRow, secondRosterRow] })
      }
      if (url === `/api/teacher/classrooms/${classroom.id}/roster/${rosterRow.id}` && method === 'PATCH') {
        return new Promise((resolve) => {
          resolveAdaSave = () => resolve({
            ok: true,
            status: 200,
            json: () => Promise.resolve({ id: rosterRow.id, counselor_email: 'pending@example.com' }),
          })
        })
      }

      throw new Error(`Unhandled fetch: ${method} ${url}`)
    })
    vi.stubGlobal('fetch', fetchMock)

    renderRoster()
    await user.click(await screen.findByRole('button', {
      name: 'Edit guardian email for Ada Lovelace',
    }))
    const adaInput = screen.getByRole('textbox', { name: 'Guardian email for Ada Lovelace' })
    await user.clear(adaInput)
    await user.type(adaInput, 'pending@example.com')
    await user.click(screen.getByRole('button', { name: 'Save guardian email for Ada Lovelace' }))

    await user.click(screen.getByRole('button', {
      name: 'Edit guardian email for Grace Hopper',
    }))
    const pendingAdaEdit = screen.getByRole('button', {
      name: 'Edit guardian email for Ada Lovelace',
    })
    expect(pendingAdaEdit).toBeDisabled()
    await user.click(pendingAdaEdit)
    expect(screen.queryByRole('textbox', { name: 'Guardian email for Ada Lovelace' }))
      .not.toBeInTheDocument()
    expect(fetchMock.mock.calls.filter(([input, init]) => (
      String(input) === `/api/teacher/classrooms/${classroom.id}/roster/${rosterRow.id}`
      && (init as RequestInit | undefined)?.method === 'PATCH'
    ))).toHaveLength(1)

    await act(async () => {
      resolveAdaSave?.()
    })
  })

  it('does not let a retained refresh overwrite a newer counselor save', async () => {
    const user = userEvent.setup()
    let rosterLoads = 0
    let resolveRefresh: (() => void) | null = null
    vi.stubGlobal('fetch', vi.fn((input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input)
      const method = init?.method ?? 'GET'

      if (url === `/api/teacher/classrooms/${classroom.id}/roster` && method === 'GET') {
        rosterLoads += 1
        if (rosterLoads === 1) return mockJson({ roster: [rosterRow, secondInvitedRosterRow] })
        return new Promise((resolve) => {
          resolveRefresh = () => resolve({
            ok: true,
            status: 200,
            json: () => Promise.resolve({ roster: [rosterRow, secondInvitedRosterRow] }),
          })
        })
      }
      if (url === `/api/teacher/classrooms/${classroom.id}/roster/remove` && method === 'POST') {
        return mockJson({ success: true })
      }
      if (url === `/api/teacher/classrooms/${classroom.id}/roster/${rosterRow.id}` && method === 'PATCH') {
        return mockJson({ id: rosterRow.id, counselor_email: 'newest@example.com' })
      }

      throw new Error(`Unhandled fetch: ${method} ${url}`)
    }))

    renderRoster()
    await user.click(await screen.findByText('Grace'))
    await user.click(screen.getByRole('button', { name: '1 selected' }))
    await user.click(screen.getByRole('menuitem', { name: 'Remove student' }))
    await user.click(within(screen.getByRole('dialog', { name: 'Remove student from class?' }))
      .getByRole('button', { name: 'Remove from class' }))
    await waitFor(() => expect(resolveRefresh).toEqual(expect.any(Function)))

    await user.click(screen.getByRole('button', {
      name: 'Edit guardian email for Ada Lovelace',
    }))
    const input = screen.getByRole('textbox', { name: 'Guardian email for Ada Lovelace' })
    await user.clear(input)
    await user.type(input, 'newest@example.com')
    await user.click(screen.getByRole('button', { name: 'Save guardian email for Ada Lovelace' }))
    expect(await screen.findByRole('button', {
      name: 'Edit guardian email for Ada Lovelace',
    })).toHaveTextContent('newest@example.com')

    await act(async () => {
      resolveRefresh?.()
    })

    expect(screen.getByRole('button', { name: 'Edit guardian email for Ada Lovelace' }))
      .toHaveTextContent('newest@example.com')
    expect(screen.queryByText('Grace')).not.toBeInTheDocument()
  })

  it('rejects a counselor save from an earlier visit to the same classroom', async () => {
    const user = userEvent.setup()
    const secondClassroom = { ...classroom, id: 'classroom-2', title: 'Second Roster' }
    let resolveOldSave: (() => void) | null = null
    let firstClassroomLoads = 0
    const view = renderRosterWithFetch((input, init) => {
      const url = String(input)
      const method = init?.method ?? 'GET'

      if (url === `/api/teacher/classrooms/${classroom.id}/roster` && method === 'GET') {
        firstClassroomLoads += 1
        return mockJson({
          roster: [{
            ...rosterRow,
            counselor_email: firstClassroomLoads === 1
              ? 'counselor@example.com'
              : 'current@example.com',
          }],
        })
      }
      if (url === `/api/teacher/classrooms/${secondClassroom.id}/roster` && method === 'GET') {
        return mockJson({ roster: [secondRosterRow] })
      }
      if (url === `/api/teacher/classrooms/${classroom.id}/roster/${rosterRow.id}` && method === 'PATCH') {
        return new Promise((resolve) => {
          resolveOldSave = () => resolve({
            ok: true,
            status: 200,
            json: () => Promise.resolve({ id: rosterRow.id, counselor_email: 'stale@example.com' }),
          })
        })
      }
      throw new Error(`Unhandled fetch: ${method} ${url}`)
    })

    await user.click(await screen.findByRole('button', {
      name: 'Edit guardian email for Ada Lovelace',
    }))
    const input = screen.getByRole('textbox', { name: 'Guardian email for Ada Lovelace' })
    await user.clear(input)
    await user.type(input, 'stale@example.com')
    await user.click(screen.getByRole('button', { name: 'Save guardian email for Ada Lovelace' }))

    view.rerender(renderRosterElement(secondClassroom))
    expect(await screen.findByText('Grace')).toBeInTheDocument()
    invalidateCachedJSONMatching(`teacher-roster:${classroom.id}`)
    view.rerender(renderRosterElement(classroom))
    expect(await screen.findByText('current@example.com')).toBeInTheDocument()

    await act(async () => {
      resolveOldSave?.()
    })

    expect(screen.getByText('current@example.com')).toBeInTheDocument()
    expect(screen.queryByText('stale@example.com')).not.toBeInTheDocument()
  })

  it('uses row revisions so an earlier classroom visit cannot overwrite a newer save', async () => {
    const user = userEvent.setup()
    const secondClassroom = { ...classroom, id: 'classroom-2', title: 'Second Roster' }
    const initialRevision = '2026-08-16T12:00:00.000Z'
    const newestRevision = '2026-08-16T12:01:00.000Z'
    const finalRevision = '2026-08-16T12:02:00.000Z'
    let firstClassroomLoads = 0
    let counselorSaves = 0
    let resolveOldSave: (() => void) | null = null
    const fetchMock = vi.fn((input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input)
      const method = init?.method ?? 'GET'

      if (url === `/api/teacher/classrooms/${classroom.id}/roster` && method === 'GET') {
        firstClassroomLoads += 1
        return mockJson({
          roster: [{
            ...rosterRow,
            counselor_email: firstClassroomLoads < 3
              ? 'counselor@example.com'
              : 'final@example.com',
            updated_at: firstClassroomLoads < 3 ? initialRevision : finalRevision,
          }],
        })
      }
      if (url === `/api/teacher/classrooms/${secondClassroom.id}/roster` && method === 'GET') {
        return mockJson({ roster: [secondRosterRow] })
      }
      if (url === `/api/teacher/classrooms/${classroom.id}/roster/${rosterRow.id}` && method === 'PATCH') {
        counselorSaves += 1
        if (counselorSaves === 1) {
          return new Promise((resolve) => {
            resolveOldSave = () => resolve({
              ok: false,
              status: 409,
              json: () => Promise.resolve({ error: 'Guardian email changed elsewhere.' }),
            })
          })
        }
        const isNewestSave = counselorSaves === 2
        return mockJson({
          success: true,
          roster: {
            id: rosterRow.id,
            counselor_email: isNewestSave ? 'newest@example.com' : 'final@example.com',
            updated_at: isNewestSave ? newestRevision : finalRevision,
          },
        })
      }

      throw new Error(`Unhandled fetch: ${method} ${url}`)
    })
    vi.stubGlobal('fetch', fetchMock)

    const view = renderRoster()
    await user.click(await screen.findByRole('button', {
      name: 'Edit guardian email for Ada Lovelace',
    }))
    let input = screen.getByRole('textbox', { name: 'Guardian email for Ada Lovelace' })
    await user.clear(input)
    await user.type(input, 'old-request@example.com')
    await user.click(screen.getByRole('button', { name: 'Save guardian email for Ada Lovelace' }))

    view.rerender(renderRosterElement(secondClassroom))
    expect(await screen.findByText('Grace')).toBeInTheDocument()
    invalidateCachedJSONMatching(`teacher-roster:${classroom.id}`)
    view.rerender(renderRosterElement(classroom))
    await user.click(await screen.findByRole('button', {
      name: 'Edit guardian email for Ada Lovelace',
    }))
    input = screen.getByRole('textbox', { name: 'Guardian email for Ada Lovelace' })
    await user.clear(input)
    await user.type(input, 'newest@example.com')
    await user.click(screen.getByRole('button', { name: 'Save guardian email for Ada Lovelace' }))
    expect(await screen.findByRole('button', {
      name: 'Edit guardian email for Ada Lovelace',
    })).toHaveTextContent('newest@example.com')

    await user.click(screen.getByRole('button', {
      name: 'Edit guardian email for Ada Lovelace',
    }))
    input = screen.getByRole('textbox', { name: 'Guardian email for Ada Lovelace' })
    await user.clear(input)
    await user.type(input, 'final@example.com')
    await user.click(screen.getByRole('button', { name: 'Save guardian email for Ada Lovelace' }))
    expect(await screen.findByRole('button', {
      name: 'Edit guardian email for Ada Lovelace',
    })).toHaveTextContent('final@example.com')

    const patchBodies = fetchMock.mock.calls
      .filter(([, init]) => (init as RequestInit | undefined)?.method === 'PATCH')
      .map((call) => getRequestBody(call))
    expect(patchBodies).toEqual([
      { counselor_email: 'old-request@example.com', expected_updated_at: initialRevision },
      { counselor_email: 'newest@example.com', expected_updated_at: initialRevision },
      { counselor_email: 'final@example.com', expected_updated_at: newestRevision },
    ])

    await act(async () => {
      resolveOldSave?.()
    })
    expect(screen.getByRole('button', { name: 'Edit guardian email for Ada Lovelace' }))
      .toHaveTextContent('final@example.com')

    view.rerender(renderRosterElement(secondClassroom))
    expect(await screen.findByText('Grace')).toBeInTheDocument()
    invalidateCachedJSONMatching(`teacher-roster:${classroom.id}`)
    view.rerender(renderRosterElement(classroom))
    expect(await screen.findByText('final@example.com')).toBeInTheDocument()
  })

  it.each(['add', 'upload'] as const)(
    'refreshes the roster after a %s success so the guardian email is visible',
    async (callbackName) => {
      let rosterLoads = 0
      const importedRow = {
        ...secondRosterRow,
        counselor_email: 'secondary@example.com',
      }
      vi.stubGlobal('fetch', vi.fn((input: RequestInfo | URL, init?: RequestInit) => {
        const url = String(input)
        const method = init?.method ?? 'GET'
        if (url === `/api/teacher/classrooms/${classroom.id}/roster` && method === 'GET') {
          rosterLoads += 1
          return mockJson({ roster: rosterLoads === 1 ? [rosterRow] : [rosterRow, importedRow] })
        }
        throw new Error(`Unhandled fetch: ${method} ${url}`)
      }))

      renderRoster()
      await screen.findByText('Ada')
      const onSuccess = modalCallbacks[callbackName]
      expect(onSuccess).toEqual(expect.any(Function))

      await act(async () => {
        await onSuccess?.(classroom.id)
      })

      expect(await screen.findByRole('button', {
        name: 'Edit guardian email for Grace Hopper',
      })).toHaveTextContent('secondary@example.com')
      expect(rosterLoads).toBe(2)
    },
  )

  it('removes an unjoined invitation from Student Actions without opening the purge flow', async () => {
    const user = userEvent.setup()
    const fetchMock = mockInvitationRosterFetch()

    renderRoster()

    await screen.findByText('Ada')

    await user.click(screen.getByText('Ada'))

    expect(screen.queryByRole('button', { name: /^Remove$/ })).not.toBeInTheDocument()

    await user.click(screen.getByRole('button', { name: '1 selected' }))
    await user.click(screen.getByRole('menuitem', { name: 'Remove student' }))

    expect(getRemovalCalls(fetchMock)).toHaveLength(0)

    const dialog = screen.getByRole('dialog', { name: 'Remove student from class?' })
    expect(dialog).toBeInTheDocument()
    expect(within(dialog).getByText(/ada@example\.com/)).toBeInTheDocument()
    expect(dialog).toHaveTextContent(/lose access to this class and leave the roster/i)
    expect(dialog).toHaveTextContent(/This cannot be undone/i)
    expect(dialog).toHaveTextContent('The system handles any required live-data cleanup separately.')
    expect(dialog).not.toHaveTextContent('will permanently delete')

    await user.click(within(dialog).getByRole('button', { name: 'Remove from class' }))

    await waitFor(() => {
      expect(getRemovalCalls(fetchMock)).toHaveLength(1)
    })
    expect(getRequestBody(getRemovalCalls(fetchMock)[0]).roster_ids).toEqual([rosterRow.id])
    expect(getIndividualDeleteCalls(fetchMock)).toHaveLength(0)
    expect(fetchMock.mock.calls.filter(([input]) => String(input).includes('/purge'))).toHaveLength(0)
    expect(await screen.findByText('Student removed from class')).toBeInTheDocument()
  })

  it('does not offer teacher-directed cleanup for a removed membership', async () => {
    const user = userEvent.setup()
    const target = { student_id: '20000000-0000-4000-8000-000000000001',
      generation_id: '30000000-0000-4000-8000-000000000001', email: 'removed@example.com', name: 'Removed Student' }
    const fetchMock = vi.fn((input: RequestInfo | URL) => {
      if (String(input).endsWith('/roster')) return mockJson({ roster: [rosterRow], live_cleanup_targets: [target] })
      throw new Error('Unexpected request')
    })
    vi.stubGlobal('fetch', fetchMock)
    renderRoster()
    await screen.findByText('Ada')
    await user.click(screen.getByRole('button', { name: 'More actions' }))
    expect(screen.queryByRole('menuitem', { name: /Clean up live class data/ })).not.toBeInTheDocument()
    expect(screen.queryByRole('dialog', { name: 'Clean up live class data' })).not.toBeInTheDocument()
    expect(fetchMock.mock.calls.every(([input]) => !String(input).includes('/purge'))).toBe(true)
  })

  it('allows joined student removal without permanent-deletion rollout access', async () => {
    const user = userEvent.setup()
    const fetchMock = mockRosterFetch()

    renderRoster()
    await user.click(await screen.findByText('Ada'))
    await user.click(screen.getByRole('button', { name: '1 selected' }))

    const removeStudent = screen.getByRole('menuitem', { name: /Remove student/ })
    expect(removeStudent).toBeEnabled()
    expect(screen.queryByRole('menuitem', { name: /Permanently delete class data/ })).not.toBeInTheDocument()
    await user.click(removeStudent)
    const dialog = screen.getByRole('dialog', { name: 'Remove student from class?' })
    expect(dialog).toHaveTextContent('This cannot be undone.')
    expect(dialog).toHaveTextContent('Their account and other classes are unaffected.')
    await user.click(within(dialog).getByRole('button', { name: 'Remove from class' }))
    expect(await screen.findByText('Student removed from class')).toBeInTheDocument()
    expect(getRequestBody(getRemovalCalls(fetchMock)[0]).roster_ids).toEqual([rosterRow.id])
    expect(fetchMock.mock.calls.filter(([input]) => String(input).includes('/purge'))).toHaveLength(0)
  })

  it('retains the finality confirmation after a legacy joined-student conflict refresh', async () => {
    const user = userEvent.setup()
    let rosterLoads = 0
    vi.stubGlobal('fetch', vi.fn((input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input)
      const method = init?.method ?? 'GET'
      if (url === `/api/teacher/classrooms/${classroom.id}/roster` && method === 'GET') {
        rosterLoads += 1
        return mockJson(rosterLoads === 1
          ? { roster: [invitedRosterRow], student_purge_enabled_ids: [] }
          : { roster: [rosterRow], student_purge_enabled_ids: [rosterRow.student_id] })
      }
      if (url === `/api/teacher/classrooms/${classroom.id}/roster/remove` && method === 'POST') {
        return Promise.resolve({
          ok: false,
          status: 409,
          json: () => Promise.resolve({
            code: 'joined_students_require_comprehensive_removal',
            error: 'This student has joined the class.',
          }),
        }) as any
      }
      if (url === `/api/teacher/classrooms/${classroom.id}/students/${rosterRow.student_id}/purge`) {
        return mockJson({ impact: {
          classroom_id: '10000000-0000-4000-8000-000000000001',
          classroom_title: classroom.title,
          student_id: '20000000-0000-4000-8000-000000000001',
          student_email: rosterRow.email,
          source_revision: 1,
          storage_inventory_sha256: 'a'.repeat(64),
          relational_inventory_sha256: 'b'.repeat(64),
          relational_row_count: 2,
          managed_file_count: 0,
          managed_file_bytes: 0,
          archive_count: 0,
          gradex_extract_count: 0,
          resource_counts: {},
          storage_counts: {},
          conflicting_operation: null,
          deletion_available: true,
          unavailable_reason: null,
        }, operation: null })
      }
      throw new Error(`Unhandled fetch: ${method} ${url}`)
    }))

    renderRoster()
    await user.click(await screen.findByText('Ada'))
    await user.click(screen.getByRole('button', { name: '1 selected' }))
    await user.click(screen.getByRole('menuitem', { name: 'Remove student' }))
    await user.click(within(screen.getByRole('dialog', { name: 'Remove student from class?' }))
      .getByRole('button', { name: 'Remove from class' }))

    expect(await screen.findByText(/student just joined the class/i)).toBeInTheDocument()
    await waitFor(() => expect(rosterLoads).toBe(2))
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()

    await user.click(screen.getByRole('button', { name: '1 selected' }))
    await user.click(screen.getByRole('menuitem', { name: 'Remove student' }))
    expect(await screen.findByRole('dialog', { name: 'Remove student from class?' })).toHaveTextContent('This cannot be undone')
  })

  it('keeps archived roster edits disabled and does not offer new live cleanup', async () => {
    const user = userEvent.setup()
    vi.stubGlobal('fetch', vi.fn((input: RequestInfo | URL) => {
      const url = String(input)
      if (url === `/api/teacher/classrooms/${classroom.id}/roster`) {
        return mockJson({ roster: [rosterRow], student_purge_enabled_ids: [rosterRow.student_id] })
      }
      throw new Error(`Unhandled fetch: ${url}`)
    }))
    renderRoster({ ...classroom, archived_at: '2026-08-01T00:00:00.000Z' })
    await user.click(await screen.findByText('Ada'))
    expect(screen.getByRole('button', { name: 'Add students' })).toBeDisabled()
    await user.click(screen.getByRole('button', { name: '1 selected' }))
    expect(screen.getByRole('menuitem', { name: 'Remove student' })).toBeDisabled()
    expect(screen.queryByRole('menuitem', { name: /Permanently delete class data|Clean up live class data/ })).not.toBeInTheDocument()
    expect(screen.queryByRole('menuitem', { name: 'Purge classroom data' })).not.toBeInTheDocument()
  })

  it('shows and confirms removal for multiple unjoined invitations from Student Actions', async () => {
    const user = userEvent.setup()
    const fetchMock = mockInvitationRosterFetch()

    renderRoster()

    await screen.findByText('Ada')

    await user.click(screen.getByRole('checkbox', { name: 'Select Ada Lovelace' }))
    await user.click(screen.getByRole('checkbox', { name: 'Select Grace Hopper' }))
    await user.click(screen.getByRole('button', { name: '2 selected' }))
    await user.click(screen.getByRole('menuitem', { name: 'Remove students' }))

    expect(getRemovalCalls(fetchMock)).toHaveLength(0)

    const dialog = screen.getByRole('dialog', { name: 'Remove students from class?' })
    expect(dialog).toHaveTextContent('The system handles any required live-data cleanup separately.')
    expect(dialog).not.toHaveTextContent('will permanently delete')
    expect(dialog).toBeInTheDocument()
    expect(within(dialog).getByText(/ada@example\.com/)).toBeInTheDocument()
    expect(within(dialog).getByText(/grace@example\.com/)).toBeInTheDocument()

    await user.click(within(dialog).getByRole('button', { name: 'Remove from class' }))

    await waitFor(() => {
      expect(getRemovalCalls(fetchMock)).toHaveLength(1)
    })
    expect(getRequestBody(getRemovalCalls(fetchMock)[0]).roster_ids).toEqual(
      expect.arrayContaining([rosterRow.id, secondRosterRow.id])
    )
    expect(getIndividualDeleteCalls(fetchMock)).toHaveLength(0)
  })

  it.each(['joined', 'mixed'] as const)('removes a %s selection together without invoking permanent deletion', async (selection) => {
    const user = userEvent.setup()
    const fetchMock = vi.fn((input: RequestInfo | URL, init?: RequestInit) => {
      if (String(input).endsWith('/roster') && !init?.method) {
        return mockJson({ roster: [rosterRow, selection === 'mixed' ? secondInvitedRosterRow : secondRosterRow] })
      }
      if (String(input).endsWith('/roster/remove') && init?.method === 'POST') return mockJson({ success: true })
      throw new Error(`Unexpected request: ${String(input)}`)
    })
    vi.stubGlobal('fetch', fetchMock)

    renderRoster()
    await screen.findByText('Ada')
    await user.click(screen.getByRole('checkbox', { name: 'Select Ada Lovelace' }))
    await user.click(screen.getByRole('checkbox', { name: 'Select Grace Hopper' }))
    await user.click(screen.getByRole('button', { name: '2 selected' }))

    const removeStudents = screen.getByRole('menuitem', { name: /Remove students/ })
    expect(removeStudents).toBeEnabled()
    await user.click(removeStudents)
    const dialog = screen.getByRole('dialog', { name: 'Remove students from class?' })
    expect(dialog).toHaveTextContent('This cannot be undone')
    await user.click(within(dialog).getByRole('button', { name: 'Remove from class' }))
    expect(await screen.findByText('Students removed from class')).toBeInTheDocument()
    expect(getRequestBody(getRemovalCalls(fetchMock)[0]).roster_ids).toEqual(expect.arrayContaining([rosterRow.id, secondRosterRow.id]))
    expect(fetchMock.mock.calls.filter(([input]) => String(input).includes('/purge'))).toHaveLength(0)
  })

  it('keeps student-scoped actions in the centered Student Actions menu', async () => {
    const user = userEvent.setup()
    mockRosterFetch()
    const writeText = vi.fn().mockResolvedValue(undefined)
    Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText } })

    renderRoster()

    await screen.findByText('Ada')

    const studentActionsButton = screen.getByRole('button', { name: 'Student Actions' })
    expect(studentActionsButton).toBeDisabled()
    expect(studentActionsButton).toHaveClass('w-36')
    expect(screen.getByRole('region', { name: 'Roster controls' }).children[1].contains(studentActionsButton)).toBe(true)

    await user.click(screen.getByRole('checkbox', { name: 'Select Ada Lovelace' }))
    await user.click(screen.getByRole('checkbox', { name: 'Select Grace Hopper' }))

    expect(screen.getByRole('button', { name: 'Add students' })).toBeInTheDocument()
    const selectedStudentActionsButton = screen.getByRole('button', { name: '2 selected' })
    expect(selectedStudentActionsButton).toBeEnabled()
    expect(selectedStudentActionsButton).toHaveClass('w-36')

    await user.click(selectedStudentActionsButton)
    const studentActionsMenu = screen.getByRole('menu', { name: 'Student actions' })
    expect(within(studentActionsMenu).getByRole('menuitem', { name: 'Copy emails (primary)' })).toBeEnabled()
    expect(within(studentActionsMenu).getByRole('menuitem', { name: 'Copy guardian emails' })).toBeEnabled()
    expect(within(studentActionsMenu).getByRole('menuitem', { name: /Remove students/ })).toBeEnabled()

    await user.click(within(studentActionsMenu).getByRole('menuitem', { name: 'Copy emails (primary)' }))
    expect(writeText).toHaveBeenCalledWith('grace@example.com, ada@example.com')
    expect(await screen.findByText('Primary emails copied')).toBeInTheDocument()

    await user.click(screen.getByRole('button', { name: '2 selected' }))
    await user.click(screen.getByRole('menuitem', { name: 'Copy guardian emails' }))
    expect(writeText).toHaveBeenLastCalledWith('counselor@example.com')
    expect(await screen.findByText('Guardian emails copied')).toBeInTheDocument()

    await user.click(screen.getByRole('button', { name: 'More actions' }))
    expect(screen.getByRole('menuitem', { name: 'Add from CSV' })).toBeInTheDocument()
    expect(screen.queryByRole('menuitem', { name: 'Remove students' })).not.toBeInTheDocument()
    expect(screen.queryByRole('menuitem', { name: 'Copy emails (primary)' })).not.toBeInTheDocument()
    expect(screen.queryByRole('menuitem', { name: 'Copy guardian emails' })).not.toBeInTheDocument()
    expect(screen.queryByRole('menuitem', { name: 'Copy main emails (2)' })).not.toBeInTheDocument()
    expect(screen.queryByRole('menuitem', { name: 'Gmail' })).not.toBeInTheDocument()
    expect(screen.queryByRole('menuitem', { name: 'Outlook' })).not.toBeInTheDocument()
  })

  it('keeps the full selected set pending when bulk removal fails', async () => {
    const user = userEvent.setup()
    let failBulkOnce = true
    const fetchMock = vi.fn((input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input)
      const method = init?.method ?? 'GET'

      if (url === `/api/teacher/classrooms/${classroom.id}/roster` && method === 'GET') {
        return mockJson({ roster: [invitedRosterRow, secondInvitedRosterRow] })
      }

      if (url === `/api/teacher/classrooms/${classroom.id}/roster/remove` && method === 'POST') {
        if (failBulkOnce) {
          failBulkOnce = false
          return mockJson({ error: 'Failed to remove students' }, false)
        }
        return mockJson({ success: true })
      }

      throw new Error(`Unhandled fetch: ${method} ${url}`)
    })
    vi.stubGlobal('fetch', fetchMock)

    renderRoster()

    await screen.findByText('Ada')

    await user.click(screen.getByRole('checkbox', { name: 'Select Ada Lovelace' }))
    await user.click(screen.getByRole('checkbox', { name: 'Select Grace Hopper' }))
    await user.click(screen.getByRole('button', { name: '2 selected' }))
    await user.click(screen.getByRole('menuitem', { name: 'Remove students' }))

    const multiDialog = screen.getByRole('dialog', { name: 'Remove students from class?' })
    await user.click(within(multiDialog).getByRole('button', { name: 'Remove from class' }))

    await waitFor(() => {
      expect(screen.getByText('Failed to remove students')).toBeInTheDocument()
    })

    const retryDialog = screen.getByRole('dialog', { name: 'Remove students from class?' })
    expect(within(retryDialog).getByRole('alert')).toHaveTextContent('Failed to remove students')
    expect(screen.getByText('Ada')).toBeInTheDocument()
    expect(screen.getByText('Grace')).toBeInTheDocument()
    expect(retryDialog).toHaveTextContent('This cannot be undone')
    expect(retryDialog).toContainElement(document.activeElement as HTMLElement)
    expect(within(retryDialog).getByText(/ada@example\.com/)).toBeInTheDocument()
    expect(within(retryDialog).getByText(/grace@example\.com/)).toBeInTheDocument()

    await user.click(within(retryDialog).getByRole('button', { name: 'Remove from class' }))

    await waitFor(() => {
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    })

    expect(getRemovalCalls(fetchMock)).toHaveLength(2)
    expect(getIndividualDeleteCalls(fetchMock)).toHaveLength(0)
  })

  it('keeps the committed post-removal roster visible when its refresh fails', async () => {
    const user = userEvent.setup()
    let rosterLoads = 0
    vi.stubGlobal('fetch', vi.fn((input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input)
      const method = init?.method ?? 'GET'

      if (url === `/api/teacher/classrooms/${classroom.id}/roster` && method === 'GET') {
        rosterLoads += 1
        return rosterLoads === 1
          ? mockJson({ roster: [invitedRosterRow, secondInvitedRosterRow] })
          : mockJson({ error: 'Roster refresh failed' }, false)
      }
      if (url === `/api/teacher/classrooms/${classroom.id}/roster/remove` && method === 'POST') {
        return mockJson({ success: true })
      }

      throw new Error(`Unhandled fetch: ${method} ${url}`)
    }))

    renderRoster()
    await user.click(await screen.findByText('Ada'))
    await user.click(screen.getByRole('button', { name: '1 selected' }))
    await user.click(screen.getByRole('menuitem', { name: 'Remove student' }))
    await user.click(within(screen.getByRole('dialog', { name: 'Remove student from class?' }))
      .getByRole('button', { name: 'Remove from class' }))

    expect(await screen.findByRole('alert')).toHaveTextContent('Roster refresh failed')
    expect(screen.queryByText('Ada')).not.toBeInTheDocument()
    expect(screen.getByText('Grace')).toBeInTheDocument()
    expect(screen.queryByText('No students on the roster')).not.toBeInTheDocument()
  })
  it('opens separate repository-report cleanup from validated removed targets across every discovery page',async()=>{
    const first={student_id:'20000000-0000-4000-8000-000000000001',generation_id:'30000000-0000-4000-8000-000000000001',email:'first@example.invalid',name:'First removed',scope:'repolight_only',report_cleanup_available:true}
    const second={...first,student_id:'20000000-0000-4000-8000-000000000002',generation_id:'30000000-0000-4000-8000-000000000002',email:'second@example.invalid',name:'Second removed'}
    const fetchMock=vi.fn(async(input:RequestInfo|URL,init?:RequestInit)=>{
      const url=String(input)
      if(url.includes('/repolight-cleanup'))return mockJson({targets:url.includes('afterStudentId')?[second]:[first],enabled:true,nextStudentId:url.includes('afterStudentId')?null:first.student_id})
      return mockJson({roster:[rosterRow]})
    })
    vi.stubGlobal('fetch',fetchMock);renderRoster()
    await waitFor(()=>expect(fetchMock.mock.calls.some(([url])=>String(url).includes(`afterStudentId=${first.student_id}`))).toBe(true))
    fireEvent.click(await screen.findByRole('button',{name:'More actions'}))
    fireEvent.click(await screen.findByText('Remove repository reports'))
    expect(screen.getByRole('dialog',{name:'Remove repository reports'})).toBeInTheDocument()
    expect(screen.getByRole('option',{name:'Second removed · second@example.invalid'})).toBeInTheDocument()
    expect(screen.queryByRole('button',{name:'Delete live class data'})).not.toBeInTheDocument()
    expect(fetchMock.mock.calls.some(([,init])=>init?.method==='POST')).toBe(false)
  })

  it('discards the entire report-cleanup projection when a later discovery page fails',async()=>{
    const target={student_id:'20000000-0000-4000-8000-000000000001',generation_id:'30000000-0000-4000-8000-000000000001',email:'first@example.invalid',name:'First removed',scope:'repolight_only',report_cleanup_available:true}
    const fetchMock=vi.fn(async(input:RequestInfo|URL)=>String(input).includes('/repolight-cleanup') ? String(input).includes('afterStudentId') ? {ok:false,status:503,json:async()=>({error:'unavailable'})} : mockJson({targets:[target],enabled:true,nextStudentId:target.student_id}) : mockJson({roster:[rosterRow]}))
    vi.stubGlobal('fetch',fetchMock);renderRoster()
    await waitFor(()=>expect(fetchMock.mock.calls.some(([url])=>String(url).includes('afterStudentId'))).toBe(true))
    fireEvent.click(await screen.findByRole('button',{name:'More actions'}))
    expect(screen.queryByText('Remove repository reports')).not.toBeInTheDocument()
  })

})
