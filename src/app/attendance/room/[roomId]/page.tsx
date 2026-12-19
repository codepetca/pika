import { Suspense, type ReactNode } from 'react'
import { cookies } from 'next/headers'
import { roomCookieName, roomCookieSchema } from '@/lib/server/room-attendance-student'
import { redirect } from 'next/navigation'
import { z } from 'zod'
import { PikaMark } from '@/components/PikaMark'
import { getPikaSeason } from '@/lib/pika-season'
import { getTodayInToronto } from '@/lib/timezone'
import { getCurrentUser } from '@/lib/auth'
import { RoomAttendanceCheckIn, RoomCheckInPending } from './RoomAttendanceCheckIn'

export const dynamic = 'force-dynamic'
export default async function RoomPage({ params, searchParams }: {
  params: Promise<{ roomId: string }>
  searchParams: Promise<{ scan?: string }>
}) {
  const { roomId } = await params
  const scanId = z.string().uuid().safeParse((await searchParams).scan).data ?? null
  let raw: unknown
  try { raw = JSON.parse((await cookies()).get(roomCookieName)?.value ?? 'null') } catch { raw = null }
  const cookie = roomCookieSchema.safeParse(raw).data
  const matched = cookie?.roomId === roomId && cookie.scanId === scanId
  // Render just today's artwork. The browser needs no image fetch or seasonal calendar.
  const mouse = <PikaMark season={getPikaSeason(getTodayInToronto())} decorative className="h-10 w-10" />
  // Stream only the non-interactive shell during the account lookup. A poster
  // still starts at its explicit confirmation, and the cookie stays server-side.
  if (matched && !cookie.poster && scanId) {
    return (
      <Suspense key={scanId} fallback={<RoomCheckInPending mouse={mouse} />}>
        <AuthorizedRoom mouse={mouse} roomId={roomId} scanId={scanId} requireConfirmation={false} />
      </Suspense>
    )
  }
  return AuthorizedRoom({ mouse, roomId, scanId, requireConfirmation: matched && cookie.poster === true })
}

async function AuthorizedRoom({ mouse, roomId, scanId, requireConfirmation }: {
  mouse: ReactNode
  roomId: string
  scanId: string | null
  requireConfirmation: boolean
}) {
  const path = `/attendance/room/${encodeURIComponent(roomId)}`
  const user = await getCurrentUser()
  if (!user) {
    const next = scanId ? `${path}?scan=${scanId}` : path
    redirect(`/login?next=${encodeURIComponent(next)}`)
  }
  if (user.role === 'teacher') redirect(`${path}/move`)
  return <RoomAttendanceCheckIn key={scanId} mouse={mouse} roomId={roomId} scanId={scanId} requireConfirmation={requireConfirmation} />
}
