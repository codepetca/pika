'use client'

import { useEffect } from 'react'
import { useRouter } from 'next/navigation'
import { formatInTimeZone } from 'date-fns-tz'
import { PageContent, PageLayout, PageState } from '@/ui'
import { useTorontoToday } from '@/hooks/use-toronto-today'
import { getClassroomThemeStyle } from '@/lib/classroom-theme'
import { readTeacherClassroomTab } from '@/lib/teacher-today'
import type { TeacherToday as TodayData } from '@/lib/server/teacher-today'

export function TeacherToday({ data, userId }: { data: TodayData; userId: string }) {
  const router = useRouter()
  const today = useTorontoToday()
  useEffect(() => { if (today !== data.date) router.refresh() }, [today, data.date, router])
  if (today !== data.date) return <PageState kind="loading" title="Loading today" />
  const rooms = [...data.rooms].sort((a, b) => {
    const rank = (room: typeof a) => room.classDay === true ? 0 : room.lesson || room.assignments.length || room.tests.length ? 1 : 2
    return rank(a) - rank(b)
  })
  return <PageLayout density="teacher" width="reading"><PageContent>
    <h1 className="mb-4 text-xl font-semibold text-text-default">{formatInTimeZone(new Date(`${data.date}T12:00:00Z`), 'America/Toronto', 'EEEE, MMM d')}</h1>
    {(data.partial || data.limited) && <p role="status" className="mb-3 text-sm text-text-muted">Some items could not be shown. Open a classroom for the full picture.</p>}
    {rooms.some(room => room.classDay === 'unknown') && <p className="mb-3 text-sm text-text-muted">Class days are not set or are unavailable for some classrooms.</p>}
    {!rooms.length ? <PageState kind="empty" title="No classrooms yet" description="Your classrooms will appear here." /> : <div className="space-y-2">{rooms.map(room => {
      const base = `/classrooms/${room.id}`
      return <section key={room.id} className="classroom-theme classroom-theme-card rounded-card bg-surface px-4 py-3 shadow-elevated" data-classroom-theme-color={room.theme} style={getClassroomThemeStyle(room.theme)}>
        <a href={`${base}?tab=daily`} className="font-semibold text-text-default hover:underline" onMouseDown={event => {
          try { const tab = readTeacherClassroomTab(window.localStorage, userId, room.id, room.tabs); event.currentTarget.href = `${base}?tab=${tab}` } catch { /* Use Daily when storage is blocked. */ }
        }} onClick={event => {
          try { const tab = readTeacherClassroomTab(window.localStorage, userId, room.id, room.tabs); event.currentTarget.href = `${base}?tab=${tab}` } catch { /* Use Daily when storage is blocked. */ }
        }}>{room.title}</a>
        <div className="mt-1 space-y-1 text-sm text-text-muted">
          {room.unavailable.includes('plans') ? <p>Lesson unavailable</p> : <p><a className="text-text-default hover:underline" href={`${base}?tab=daily`}>{room.lesson || 'No lesson planned'}</a></p>}
          {room.assignments.map((item, i) => <p key={`a${i}`}><a className="hover:underline" href={`${base}?tab=assignments`}>{item.title}</a> · Due {formatInTimeZone(new Date(item.due_at), 'America/Toronto', 'h:mm a')}{item.draft ? ' · Draft' : ''}</p>)}
          {room.tests.map((item, i) => <p key={`t${i}`}><a className="hover:underline" href={`${base}?tab=tests`}>{item.title}</a> · {item.status}</p>)}
          {room.tabs.includes('calendar') && <a className="inline-flex min-h-11 items-center hover:underline" href={`${base}?tab=calendar`}>Calendar</a>}
        </div>
      </section>
    })}</div>}
  </PageContent></PageLayout>
}
