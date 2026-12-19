import { useEffect } from 'react'
import { act, render, waitFor, cleanup } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { AppShell } from '@/components/AppShell'
import { AuthSessionWatcher } from '@/components/AuthSessionWatcher'
import { getCurrentUserId } from '@/lib/client-identity'
import { fetchStudentClassrooms, invalidateStudentClassrooms } from '@/lib/student-classrooms-client'
import { fetchTeacherClassrooms, invalidateTeacherClassrooms } from '@/lib/teacher-classrooms-client'

vi.mock('@/components/AppHeader', () => ({ AppHeader: () => null }))

const redirectToLoginForReauthMock = vi.hoisted(() => vi.fn())

vi.mock('@/lib/client-auth', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/lib/client-auth')>()
  return {
    ...actual,
    redirectToLoginForReauth: redirectToLoginForReauthMock,
  }
})

function mockResponse(status: number, body: unknown) {
  return Promise.resolve({
    ok: status >= 200 && status < 300,
    status,
    json: () => Promise.resolve(body),
  }) as any
}

describe('AuthSessionWatcher', () => {
  beforeEach(() => {
    redirectToLoginForReauthMock.mockClear()
    vi.spyOn(document, 'hasFocus').mockReturnValue(true)
  })

  afterEach(() => {
    cleanup()
    invalidateStudentClassrooms()
    invalidateTeacherClassrooms()
    vi.unstubAllGlobals()
    vi.restoreAllMocks()
    vi.useRealTimers()
  })

  it('redirects when the session endpoint reports unauthenticated', async () => {
    vi.stubGlobal('fetch', vi.fn(() => mockResponse(401, { error: 'Not authenticated' })))

    render(<AuthSessionWatcher />)

    await waitFor(() => {
      expect(redirectToLoginForReauthMock).toHaveBeenCalled()
    })
  })

  it('redirects when the active session role does not match the page role', async () => {
    vi.stubGlobal('fetch', vi.fn(() => mockResponse(200, {
      user: { id: 'student-1', email: 'student@example.com', role: 'student' },
    })))

    render(<AuthSessionWatcher expectedUserId="teacher-1" expectedRole="teacher" />)

    await waitFor(() => {
      expect(redirectToLoginForReauthMock).toHaveBeenCalledWith(undefined, 'session-changed')
    })
  })

  it('redirects with an account-change reason when a same-role session belongs to another user', async () => {
    vi.stubGlobal('fetch', vi.fn(() => mockResponse(200, {
      user: { id: 'teacher-2', email: 'other@example.com', role: 'teacher' },
    })))

    render(<AuthSessionWatcher expectedUserId="teacher-1" expectedRole="teacher" />)

    await waitFor(() => {
      expect(redirectToLoginForReauthMock).toHaveBeenCalledWith(undefined, 'session-changed')
    })
  })

  it('keeps the page mounted when the session is valid for the expected role', async () => {
    vi.stubGlobal('fetch', vi.fn(() => mockResponse(200, {
      user: { id: 'teacher-1', email: 'teacher@example.com', role: 'teacher' },
    })))

    render(<AuthSessionWatcher expectedUserId="teacher-1" expectedRole="teacher" />)

    await waitFor(() => {
      expect(fetch).toHaveBeenCalledWith('/api/auth/me', { cache: 'no-store' })
    })
    expect(redirectToLoginForReauthMock).not.toHaveBeenCalled()
  })

  it('keeps the page mounted for authorization and server failures', async () => {
    const fetchMock = vi.fn()
      .mockImplementationOnce(() => mockResponse(403, { error: 'Forbidden' }))
      .mockImplementationOnce(() => mockResponse(500, { error: 'Internal server error' }))
    vi.stubGlobal('fetch', fetchMock)

    const firstRender = render(
      <AuthSessionWatcher expectedUserId="teacher-1" expectedRole="teacher" />,
    )
    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(1))
    expect(redirectToLoginForReauthMock).not.toHaveBeenCalled()

    firstRender.unmount()
    render(<AuthSessionWatcher expectedUserId="teacher-1" expectedRole="teacher" />)
    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(2))
    expect(redirectToLoginForReauthMock).not.toHaveBeenCalled()
  })

  it('pauses hidden checks and coalesces return, focus, and timer without missing a second return', async () => {
    vi.useFakeTimers()
    let visibility: DocumentVisibilityState = 'visible'
    vi.spyOn(document, 'visibilityState', 'get').mockImplementation(() => visibility)
    const fetchMock = vi.fn(() => mockResponse(200, {
      user: { id: 'teacher-1', email: 'teacher@example.com', role: 'teacher' },
    }))
    vi.stubGlobal('fetch', fetchMock)

    render(<AuthSessionWatcher expectedUserId="teacher-1" expectedRole="teacher" intervalMs={60_000} />)
    await act(async () => { await Promise.resolve() })
    expect(fetchMock).toHaveBeenCalledTimes(1)

    visibility = 'hidden'
    act(() => { document.dispatchEvent(new Event('visibilitychange')) })
    await act(async () => { await vi.advanceTimersByTimeAsync(120_000) })
    expect(fetchMock).toHaveBeenCalledTimes(1)

    visibility = 'visible'
    act(() => {
      document.dispatchEvent(new Event('visibilitychange'))
      window.dispatchEvent(new Event('focus'))
    })
    await act(async () => { await Promise.resolve() })
    expect(fetchMock).toHaveBeenCalledTimes(2)

    visibility = 'hidden'
    act(() => { document.dispatchEvent(new Event('visibilitychange')) })
    visibility = 'visible'
    act(() => {
      document.dispatchEvent(new Event('visibilitychange'))
      window.dispatchEvent(new Event('focus'))
    })
    await act(async () => { await Promise.resolve() })
    expect(fetchMock).toHaveBeenCalledTimes(3)
  })

  it('rechecks after 503, accepts recovery, and still redirects on a later 401', async () => {
    vi.useFakeTimers()
    const fetchMock = vi.fn()
      .mockImplementationOnce(() => mockResponse(503, { error: 'Unable to verify session' }))
      .mockImplementationOnce(() => mockResponse(200, {
        user: { id: 'teacher-1', email: 'teacher@example.com', role: 'teacher' },
      }))
      .mockImplementationOnce(() => mockResponse(401, { error: 'Not authenticated' }))
    vi.stubGlobal('fetch', fetchMock)

    render(<AuthSessionWatcher expectedUserId="teacher-1" expectedRole="teacher" intervalMs={60_000} />)
    await act(async () => { await Promise.resolve() })
    expect(fetchMock).toHaveBeenCalledTimes(1)
    expect(redirectToLoginForReauthMock).not.toHaveBeenCalled()

    await act(async () => { await vi.advanceTimersByTimeAsync(60_000) })
    expect(fetchMock).toHaveBeenCalledTimes(2)
    expect(redirectToLoginForReauthMock).not.toHaveBeenCalled()

    await act(async () => { await vi.advanceTimersByTimeAsync(60_000) })
    expect(fetchMock).toHaveBeenCalledTimes(3)
    expect(redirectToLoginForReauthMock).toHaveBeenCalledTimes(1)
  })

  it('checks again on return after a hidden network failure', async () => {
    vi.useFakeTimers()
    let visibility: DocumentVisibilityState = 'hidden'
    vi.spyOn(document, 'visibilityState', 'get').mockImplementation(() => visibility)
    const fetchMock = vi.fn()
      .mockRejectedValueOnce(new Error('offline'))
      .mockImplementation(() => mockResponse(401, {}))
    vi.stubGlobal('fetch', fetchMock)

    render(<AuthSessionWatcher intervalMs={60_000} />)
    await act(async () => { await vi.advanceTimersByTimeAsync(120_000) })
    expect(fetchMock).not.toHaveBeenCalled()

    visibility = 'visible'
    act(() => { document.dispatchEvent(new Event('visibilitychange')) })
    await act(async () => { await Promise.resolve() })
    expect(fetchMock).toHaveBeenCalledTimes(1)
    expect(redirectToLoginForReauthMock).not.toHaveBeenCalled()

    visibility = 'hidden'
    act(() => { document.dispatchEvent(new Event('visibilitychange')) })
    visibility = 'visible'
    act(() => { document.dispatchEvent(new Event('visibilitychange')) })
    await act(async () => { await Promise.resolve() })
    expect(fetchMock).toHaveBeenCalledTimes(2)
    expect(redirectToLoginForReauthMock).toHaveBeenCalledTimes(1)
  })

  it('starts a fresh return check while an older request is pending and ignores its late result', async () => {
    let visibility: DocumentVisibilityState = 'visible'
    vi.spyOn(document, 'visibilityState', 'get').mockImplementation(() => visibility)
    let finishFirst!: (response: Awaited<ReturnType<typeof mockResponse>>) => void
    const first = new Promise<Awaited<ReturnType<typeof mockResponse>>>(
      (resolve) => { finishFirst = resolve },
    )
    const fetchMock = vi.fn()
      .mockReturnValueOnce(first)
      .mockImplementation(() => mockResponse(200, {
        user: { id: 'teacher-1', email: 'teacher@example.com', role: 'teacher' },
      }))
    vi.stubGlobal('fetch', fetchMock)

    render(<AuthSessionWatcher expectedUserId="teacher-1" expectedRole="teacher" />)
    expect(fetchMock).toHaveBeenCalledTimes(1)
    visibility = 'hidden'
    act(() => { document.dispatchEvent(new Event('visibilitychange')) })
    visibility = 'visible'
    act(() => { document.dispatchEvent(new Event('visibilitychange')) })
    expect(fetchMock).toHaveBeenCalledTimes(2)

    finishFirst(await mockResponse(401, {}))
    await act(async () => { await Promise.resolve() })
    expect(redirectToLoginForReauthMock).not.toHaveBeenCalled()
  })

  it.each([
    { name: 'ordinary pages', props: {}, interval: 180_000 },
    { name: 'ordinary classroom tabs', props: { currentClassroomId: 'c1', isTestWorkspace: false }, interval: 180_000 },
    { name: 'a classroom with unknown test state', props: { currentClassroomId: 'c1' }, interval: 60_000 },
    { name: 'Tests before the exam header loads', props: { currentClassroomId: 'c1', isTestWorkspace: true }, interval: 60_000 },
    {
      name: 'an active exam header',
      props: { isTestWorkspace: false, examModeHeader: { testTitle: 'Test', exitsCount: 0, awayTotalSeconds: 0 } },
      interval: 60_000,
    },
  ])('checks every $interval ms on $name while visible and focused', async ({ props, interval }) => {
    vi.useFakeTimers()
    const user = { id: 'student-1', role: 'student' as const, email: 'student@example.com' }
    const fetchMock = vi.fn(() => mockResponse(200, { user }))
    vi.stubGlobal('fetch', fetchMock)
    render(<AppShell initialNow={0} user={user} {...props}>Content</AppShell>)
    await act(async () => { await vi.advanceTimersByTimeAsync(interval - 1) })
    expect(fetchMock).toHaveBeenCalledTimes(1)
    await act(async () => { await vi.advanceTimersByTimeAsync(1) })
    expect(fetchMock).toHaveBeenCalledTimes(2)
  })

  it('rechecks immediately when entering Tests and detects revocation one minute later', async () => {
    vi.useFakeTimers()
    const user = { id: 'student-1', role: 'student' as const, email: 'student@example.com' }
    const fetchMock = vi.fn()
      .mockImplementationOnce(() => mockResponse(200, { user }))
      .mockImplementationOnce(() => mockResponse(200, { user }))
      .mockImplementationOnce(() => mockResponse(401, {}))
    vi.stubGlobal('fetch', fetchMock)
    const shell = (isTestWorkspace: boolean) => (
      <AppShell initialNow={0} user={user} currentClassroomId="c1" isTestWorkspace={isTestWorkspace}>
        Content
      </AppShell>
    )
    const view = render(shell(false))
    await act(async () => { await vi.advanceTimersByTimeAsync(80_000) })
    expect(fetchMock).toHaveBeenCalledTimes(1)
    view.rerender(shell(true))
    expect(fetchMock).toHaveBeenCalledTimes(2)
    await act(async () => { await vi.advanceTimersByTimeAsync(60_000) })
    expect(redirectToLoginForReauthMock).toHaveBeenCalledOnce()
  })

  it('pauses checks in a visible unfocused window and validates immediately on focus', async () => {
    vi.useFakeTimers()
    let focused = true
    vi.mocked(document.hasFocus).mockImplementation(() => focused)
    const fetchMock = vi.fn(() => mockResponse(200, { user: { id: 'teacher-1', role: 'teacher' } }))
    vi.stubGlobal('fetch', fetchMock)
    render(<AuthSessionWatcher expectedUserId="teacher-1" expectedRole="teacher" />)
    await act(async () => { await Promise.resolve() })

    focused = false
    act(() => { window.dispatchEvent(new Event('blur')) })
    await act(async () => { await vi.advanceTimersByTimeAsync(180_000) })
    expect(fetchMock).toHaveBeenCalledTimes(1)
    // The focus event itself authorizes the immediate check even if hasFocus
    // has not caught up yet in the browser.
    act(() => { window.dispatchEvent(new Event('focus')) })
    await act(async () => { await Promise.resolve() })
    expect(fetchMock).toHaveBeenCalledTimes(2)
    expect(fetchMock).toHaveBeenLastCalledWith('/api/auth/me', { cache: 'no-store' })
  })

  it('waits for focus when mounted in a visible unfocused window', async () => {
    vi.mocked(document.hasFocus).mockReturnValue(false)
    const fetchMock = vi.fn(() => mockResponse(200, { user: { id: 'teacher-1', role: 'teacher' } }))
    vi.stubGlobal('fetch', fetchMock)
    render(<AuthSessionWatcher expectedUserId="teacher-1" expectedRole="teacher" />)
    expect(fetchMock).not.toHaveBeenCalled()
    act(() => { window.dispatchEvent(new Event('focus')) })
    await act(async () => { await Promise.resolve() })
    expect(fetchMock).toHaveBeenCalledTimes(1)
  })

  it.each([
    { status: 401, body: {}, reason: undefined },
    { status: 200, body: { user: { id: 'teacher-2', role: 'teacher' } }, reason: 'session-changed' },
  ])('validates the resumed session after blur (status $status)', async ({ status, body, reason }) => {
    const fetchMock = vi.fn()
      .mockImplementationOnce(() => mockResponse(200, { user: { id: 'teacher-1', role: 'teacher' } }))
      .mockImplementation(() => mockResponse(status, body))
    vi.stubGlobal('fetch', fetchMock)
    render(<AuthSessionWatcher expectedUserId="teacher-1" expectedRole="teacher" />)
    await act(async () => { await Promise.resolve() })
    act(() => {
      window.dispatchEvent(new Event('blur'))
      window.dispatchEvent(new Event('focus'))
    })
    await act(async () => { await Promise.resolve() })
    expect(fetchMock).toHaveBeenCalledTimes(2)
    if (reason) {
      expect(redirectToLoginForReauthMock).toHaveBeenCalledWith(undefined, reason)
    } else {
      expect(redirectToLoginForReauthMock).toHaveBeenCalledWith()
    }
  })

  it('ignores a late pre-blur response while a fresh focus check runs', async () => {
    let finishFirst!: (response: Awaited<ReturnType<typeof mockResponse>>) => void
    const first = new Promise<Awaited<ReturnType<typeof mockResponse>>>(
      (resolve) => { finishFirst = resolve },
    )
    const fetchMock = vi.fn()
      .mockReturnValueOnce(first)
      .mockImplementation(() => mockResponse(200, { user: { id: 'teacher-1', role: 'teacher' } }))
    vi.stubGlobal('fetch', fetchMock)
    render(<AuthSessionWatcher expectedUserId="teacher-1" expectedRole="teacher" />)
    act(() => {
      window.dispatchEvent(new Event('blur'))
      window.dispatchEvent(new Event('focus'))
    })
    expect(fetchMock).toHaveBeenCalledTimes(2)
    finishFirst(await mockResponse(401, {}))
    await act(async () => { await Promise.resolve() })
    expect(redirectToLoginForReauthMock).not.toHaveBeenCalled()
  })

  it.each([
    { role: 'teacher', load: fetchTeacherClassrooms },
    { role: 'student', load: fetchStudentClassrooms },
  ] as const)('shares the fresh shell check with the mounted $role classroom list', async ({ role, load }) => {
    const user = { id: `${role}-1`, role, email: `${role}@example.com` }
    const fetchMock = vi.fn((url: string) => url === '/api/auth/me'
      ? mockResponse(200, { user })
      : mockResponse(200, { classrooms: [{ id: 'class-1' }] }))
    vi.stubGlobal('fetch', fetchMock)

    let list!: ReturnType<typeof load>
    function ClassroomList() {
      useEffect(() => { list = load() }, [])
      return null
    }

    render(<AppShell user={user} initialNow={0}><ClassroomList /></AppShell>)
    await expect(list).resolves.toEqual([{ id: 'class-1' }])
    expect(fetchMock.mock.calls.map(([url]) => url)).toEqual(['/api/auth/me', `/api/${role}/classrooms`])
    expect(redirectToLoginForReauthMock).not.toHaveBeenCalled()

    // A later list read must recheck identity even when it can reuse the verified list.
    await expect(load()).resolves.toEqual([{ id: 'class-1' }])
    expect(fetchMock).toHaveBeenCalledTimes(3)
    expect(fetchMock).toHaveBeenLastCalledWith('/api/auth/me', { cache: 'no-store' })
  })

  it.each([
    { status: 401, id: 'teacher-1', role: 'teacher', redirect: true },
    { status: 503, id: 'teacher-1', role: 'teacher', redirect: false },
    { status: 200, id: 'teacher-2', role: 'teacher', redirect: true },
    { status: 200, id: 'teacher-1', role: 'student', redirect: true },
  ])('withholds the list cache key for $status $id $role', async ({ status, id, role, redirect }) => {
    const fetchMock = vi.fn(() => mockResponse(status, { user: { id, role } }))
    vi.stubGlobal('fetch', fetchMock)
    render(<AuthSessionWatcher expectedUserId="teacher-1" expectedRole="teacher" />)
    await expect(getCurrentUserId()).resolves.toBeNull()
    expect(fetchMock).toHaveBeenCalledTimes(1)
    expect(redirectToLoginForReauthMock).toHaveBeenCalledTimes(redirect ? 1 : 0)
  })

  it('discards a shared pre-blur result and starts fresh on the next turn while it is pending', async () => {
    let finish!: (response: Response) => void
    const first = new Promise<Response>((resolve) => { finish = resolve })
    const fetchMock = vi.fn()
      .mockReturnValueOnce(first)
      .mockImplementation(() => mockResponse(200, { user: { id: 'teacher-2', role: 'teacher' } }))
    vi.stubGlobal('fetch', fetchMock)
    render(<AuthSessionWatcher expectedUserId="teacher-1" expectedRole="teacher" />)
    const shared = getCurrentUserId()
    expect(fetchMock).toHaveBeenCalledTimes(1)
    await Promise.resolve()
    await expect(getCurrentUserId()).resolves.toBe('teacher-2')
    act(() => { window.dispatchEvent(new Event('blur')) })
    finish(await mockResponse(200, { user: { id: 'teacher-1', role: 'teacher' } }))
    await expect(shared).resolves.toBeNull()
    expect(fetchMock).toHaveBeenCalledTimes(2)
    expect(redirectToLoginForReauthMock).not.toHaveBeenCalled()
  })

  it('keeps watcher checks independent of a pending list identity batch', async () => {
    let finishIdentity!: (response: Response) => void
    const listIdentity = new Promise<Response>((resolve) => { finishIdentity = resolve })
    const fetchMock = vi.fn((url: string) => {
      if (url === '/api/auth/me') {
        return mockResponse(200, { user: { id: 'teacher-1', role: 'teacher' } })
      }
      return mockResponse(200, { classrooms: [] })
    }).mockReturnValueOnce(listIdentity)
    vi.stubGlobal('fetch', fetchMock)

    const list = fetchTeacherClassrooms()
    const view = render(<AuthSessionWatcher expectedUserId="teacher-1" expectedRole="teacher" />)
    expect(fetchMock).toHaveBeenCalledTimes(2)
    act(() => {
      window.dispatchEvent(new Event('blur'))
      window.dispatchEvent(new Event('focus'))
    })
    expect(fetchMock).toHaveBeenCalledTimes(3)
    view.unmount()
    finishIdentity(await mockResponse(200, { user: { id: 'teacher-1', role: 'teacher' } }))
    await expect(list).resolves.toEqual([])
    expect(redirectToLoginForReauthMock).not.toHaveBeenCalled()
  })

  it('ignores the previous expected actor response after switching the mounted actor', async () => {
    let finishFirst!: (response: Awaited<ReturnType<typeof mockResponse>>) => void
    const first = new Promise<Awaited<ReturnType<typeof mockResponse>>>(
      (resolve) => { finishFirst = resolve },
    )
    const fetchMock = vi.fn()
      .mockReturnValueOnce(first)
      .mockImplementation(() => mockResponse(200, { user: { id: 'teacher-2', role: 'teacher' } }))
    vi.stubGlobal('fetch', fetchMock)
    const view = render(<AuthSessionWatcher expectedUserId="teacher-1" expectedRole="teacher" />)
    const previousIdentity = getCurrentUserId()
    view.rerender(<AuthSessionWatcher expectedUserId="teacher-2" expectedRole="teacher" />)
    await expect(getCurrentUserId()).resolves.toBe('teacher-2')
    expect(fetchMock).toHaveBeenCalledTimes(2)
    finishFirst(await mockResponse(401, {}))
    await expect(previousIdentity).resolves.toBeNull()
    await act(async () => { await Promise.resolve() })
    expect(redirectToLoginForReauthMock).not.toHaveBeenCalled()
  })

})
