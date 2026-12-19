import { beforeEach, expect, it, vi } from 'vitest'
const mocks = vi.hoisted(() => ({ cookie: vi.fn(), user: vi.fn() }))
vi.mock('next/headers', () => ({ cookies: async () => ({ get: mocks.cookie }) }))
vi.mock('@/lib/auth', () => ({ getCurrentUser: mocks.user }))
import RoomPage from '@/app/attendance/room/[roomId]/page'

vi.mock('@/lib/timezone', () => ({ getTodayInToronto: () => '2026-12-19' }))

const roomId = 'room1234567890123456'
const scanId = '30000000-0000-4000-8000-000000000003'
const cookie = { roomId, scanId, continuation: 'a'.repeat(40), browserKey: 'b'.repeat(43), poster: true }
const renderPage = () => RoomPage({ params: Promise.resolve({ roomId }), searchParams: Promise.resolve({ scan: scanId }) })
beforeEach(() => { mocks.user.mockResolvedValue({ role: 'student' }); mocks.cookie.mockReturnValue({ value: JSON.stringify(cookie) }) })
it('requires confirmation only for the matching validated poster cookie', async () => {
  expect((await renderPage()).props.requireConfirmation).toBe(true)
  mocks.cookie.mockReturnValue({ value: JSON.stringify({ ...cookie, roomId: 'anotherroom123456789' }) })
  expect((await renderPage()).props.requireConfirmation).toBe(false)
  mocks.cookie.mockReturnValue({ value: JSON.stringify({ ...cookie, scanId: '30000000-0000-4000-8000-000000000004' }) })
  expect((await renderPage()).props.requireConfirmation).toBe(false)
  mocks.cookie.mockReturnValue({ value: JSON.stringify({ ...cookie, poster: false }) })
  expect((await renderPage()).props.requireConfirmation).toBe(false)
})

it('offers the live scan loading screen before waiting for the account, without leaking the continuation', async () => {
  const { Suspense } = await import('react')
  const { renderToStaticMarkup } = await import('react-dom/server')
  const live = { ...cookie, poster: undefined }
  mocks.cookie.mockReturnValue({ value: JSON.stringify(live) })
  const page = await renderPage()
  expect(page.type).toBe(Suspense)
  const loading = renderToStaticMarkup(page.props.fallback)
  expect(loading).toContain('Checking you in')
  expect(loading).not.toContain('progressbar')
  expect(loading).toContain('data-pika-season="christmas"')
  expect(loading).not.toContain('lucide-circle-check')
  expect(loading).not.toContain('Pika attendance')
  expect(loading).not.toContain('href=')
  expect(loading).not.toContain(live.browserKey)
  expect(loading).not.toContain(live.continuation)
  const { type, props } = page.props.children
  const student = await type(props)
  expect(student.props).toMatchObject({ roomId, scanId, requireConfirmation: false })
  expect(renderToStaticMarkup(student.props.mouse)).toContain('data-pika-season="christmas"')
  mocks.user.mockResolvedValueOnce(null)
  await expect(type(props)).rejects.toMatchObject({ digest: expect.stringContaining('/login?next=') })
  mocks.user.mockResolvedValueOnce({ role: 'teacher' })
  await expect(type(props)).rejects.toMatchObject({ digest: expect.stringContaining('/move') })
})
