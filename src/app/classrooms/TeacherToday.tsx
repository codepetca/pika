'use client'

import { useEffect, useState } from 'react'
import { useRouter } from 'next/navigation'
import { formatInTimeZone } from 'date-fns-tz'
import { BookOpen, CalendarDays, ChevronRight, ClipboardCheck, ClipboardList, FileQuestion } from 'lucide-react'
import { PageContent, PageLayout, PageState, Tooltip } from '@/ui'
import { useTorontoToday } from '@/hooks/use-toronto-today'
import { getClassroomThemeStyle } from '@/lib/classroom-theme'
import { readTeacherClassroomTab } from '@/lib/teacher-today'
import { TeacherTodayPeriods } from './TeacherTodayPeriods'
import type { TeacherToday as TodayData, TeacherTodayRoom } from '@/lib/server/teacher-today'

const rowClass = 'flex min-h-11 w-full items-center gap-3 rounded-md px-2 py-2 text-sm text-text-default transition-colors hover:bg-surface-hover focus-visible:outline focus-visible:outline-2 focus-visible:outline-primary'

function testStatus(status: string) {
  if (status === 'draft') return 'Draft'
  if (status === 'open' || status === 'active') return 'Open'
  if (status === 'closed') return 'Closed'
  return status.replace(/[_-]+/g, ' ').replace(/^\w/, letter => letter.toUpperCase())
}

function roomRank(room: TeacherTodayRoom) {
  if (room.classDay === true) return 0
  return room.lesson || room.assignments.length || room.tests.length ? 1 : 2
}

export function TeacherToday({ data, userId, periodsEnabled = false }: { data: TodayData; userId: string; periodsEnabled?: boolean }) {
  const router = useRouter()
  const today = useTorontoToday()
  const [savedTabs, setSavedTabs] = useState<Record<string, string>>({})
  useEffect(() => {
    const tabs: Record<string, string> = {}
    try {
      for (const room of data.rooms) tabs[room.id] = readTeacherClassroomTab(window.localStorage, userId, room.id, room.tabs)
    } catch { /* Use Daily when storage is blocked. */ }
    setSavedTabs(tabs)
  }, [data.rooms, userId])
  useEffect(() => {
    if (today === data.date) return
    router.refresh()
    let retries = 0
    const timer = window.setInterval(() => {
      if (++retries >= 3) window.clearInterval(timer)
      router.refresh()
    }, 30_000)
    return () => window.clearInterval(timer)
  }, [today, data.date, router])

  const rooms = [...data.rooms].sort((a, b) => roomRank(a) - roomRank(b))

  const renderRoom = (room: TeacherTodayRoom) => {
              const base = `/classrooms/${room.id}`
              const hasLesson = Boolean(room.lesson) && !room.unavailable.includes('plans')
              const lessonOpensCalendar = hasLesson && room.tabs.includes('calendar')
              const resume = (event: React.MouseEvent<HTMLAnchorElement>) => {
                try {
                  const tab = readTeacherClassroomTab(window.localStorage, userId, room.id, room.tabs)
                  event.currentTarget.href = `${base}?tab=${tab}`
                } catch { /* Use Daily when storage is blocked. */ }
              }
              const items = [
                <a key="daily" className={rowClass} href={`${base}?tab=${lessonOpensCalendar ? 'calendar' : 'daily'}`}>
                  <BookOpen className="h-4 w-4 shrink-0" aria-hidden="true" />
                  <span className="line-clamp-2 min-w-0 break-words font-medium">
                    {room.unavailable.includes('plans') ? 'Daily · Lesson unavailable' : room.lesson ? (lessonOpensCalendar ? room.lesson : `Daily · ${room.lesson}`) : (room.classDay === true ? 'Daily · No lesson planned' : 'Daily')}
                  </span>
                </a>,
                ...room.assignments.map(item => (
                  <a key={`assignment-${item.id}`} className={rowClass} href={`${base}?tab=assignments&assignmentId=${encodeURIComponent(item.id)}`}>
                    <ClipboardList className="h-4 w-4 shrink-0" aria-hidden="true" />
                    <span className="line-clamp-2 min-w-0 flex-1 break-words">{item.title}</span>
                    <span className="shrink-0 text-right text-xs text-text-muted">
                      <span className="block">Due {formatInTimeZone(new Date(item.due_at), 'America/Toronto', 'h:mm a')}</span>
                      {item.draft && <span className="block">Draft</span>}
                    </span>
                  </a>
                )),
                ...room.tests.map(item => (
                  <a key={`test-${item.id}`} className={rowClass} href={`${base}?tab=tests&testId=${encodeURIComponent(item.id)}`}>
                    <FileQuestion className="h-4 w-4 shrink-0" aria-hidden="true" />
                    <span className="line-clamp-2 min-w-0 flex-1 break-words">{item.title}</span>
                    <span className="shrink-0 text-right text-xs text-text-muted">{testStatus(item.status)}</span>
                  </a>
                )),
              ]
              return (
                <section key={room.id} className="classroom-theme classroom-theme-card rounded-card bg-surface px-3 py-2 shadow-elevated sm:px-4" data-classroom-theme-color={room.theme} style={getClassroomThemeStyle(room.theme)}>
                  <div className="flex items-center justify-between gap-2">
                    <a href={`${base}?tab=${savedTabs[room.id] ?? 'daily'}`} onMouseDown={resume} onClick={resume} className="flex min-h-11 min-w-0 items-center gap-1 rounded-md px-2 font-semibold text-text-default hover:underline focus-visible:outline focus-visible:outline-2 focus-visible:outline-primary">
                      <span className="line-clamp-2 min-w-0 break-words">{room.title}</span>
                      <ChevronRight className="h-4 w-4 shrink-0" aria-hidden="true" />
                    </a>
                    {lessonOpensCalendar ? (
                      <Tooltip content="Daily">
                        <a href={`${base}?tab=daily`} aria-label={`Daily for ${room.title}`} className="flex h-11 min-w-11 shrink-0 items-center justify-center gap-1 rounded-md px-2 text-sm text-text-muted hover:bg-surface-hover hover:text-text-default focus-visible:outline focus-visible:outline-2 focus-visible:outline-primary">
                          <ClipboardCheck className="h-4 w-4" aria-hidden="true" />
                          <span>Daily</span>
                        </a>
                      </Tooltip>
                    ) : room.tabs.includes('calendar') && (
                      <Tooltip content="Calendar">
                        <a href={`${base}?tab=calendar`} aria-label={`Calendar for ${room.title}`} className="flex h-11 w-11 shrink-0 items-center justify-center rounded-md text-text-muted hover:bg-surface-hover hover:text-text-default focus-visible:outline focus-visible:outline-2 focus-visible:outline-primary">
                          <CalendarDays className="h-4 w-4" aria-hidden="true" />
                        </a>
                      </Tooltip>
                    )}
                  </div>
                  <div>{items.slice(0, 3)}</div>
                  {items.length > 3 && (
                    <details>
                      <summary className="min-h-11 cursor-pointer rounded-md px-2 py-3 text-sm text-text-muted hover:text-text-default focus-visible:outline focus-visible:outline-2 focus-visible:outline-primary">
                        More ({items.length - 3})
                      </summary>
                      {items.slice(3)}
                    </details>
                  )}
                </section>
              )
  }

  return (
    <PageLayout density="teacher" width="reading">
      <PageContent>
        {!periodsEnabled && <h1 className="mb-4 text-xl font-semibold text-text-default">
          {formatInTimeZone(new Date(`${data.date}T12:00:00Z`), 'America/Toronto', 'EEEE, MMM d')}
        </h1>}
        {(data.partial || data.limited) && (
          <p role="status" className="mb-3 text-sm text-text-muted">
            Some classrooms or items may be missing. Open a classroom for details.
          </p>
        )}
        {rooms.some(room => room.classDay === 'unknown') && (
          <p className="mb-3 text-sm text-text-muted">Some class days are unavailable.</p>
        )}
        {periodsEnabled ? <TeacherTodayPeriods userId={userId} date={data.date} rooms={rooms} renderRoom={renderRoom} /> : null}
        {!rooms.length ? (
          data.partial || data.limited ? null : <PageState kind="empty" title="No classrooms yet" description="Your classrooms will appear here." />
        ) : !periodsEnabled ? (
          <div className="space-y-2">
            {rooms.map(renderRoom)}
          </div>
        ) : null}
      </PageContent>
    </PageLayout>
  )
}
