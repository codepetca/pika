'use client'

import { useEffect, useState, type FocusEvent, type ReactNode } from 'react'
import { useRouter } from 'next/navigation'
import { formatInTimeZone } from 'date-fns-tz'
import { BookOpen, CalendarDays, ChevronRight, ClipboardCheck, ClipboardList, FileQuestion, ListChecks } from 'lucide-react'
import { Button, PageContent, PageLayout, PageState, SegmentedControl, Tooltip } from '@/ui'
import { useTorontoToday } from '@/hooks/use-toronto-today'
import { getClassroomThemeStyle } from '@/lib/classroom-theme'
import { readTeacherClassroomTab } from '@/lib/teacher-today'
import { TeacherFollowUp } from './TeacherFollowUp'
import type { FollowUpSummary } from '@/lib/teacher-follow-up'
import { loadFollowUpSummary } from '@/lib/teacher-follow-up-client'
import { TeacherTodayPeriods, type TodayRoomSlots } from './TeacherTodayPeriods'
import { TeacherTodayWeek } from './TeacherTodayWeek'
import type { TeacherToday as TodayData, TeacherTodayRoom } from '@/lib/server/teacher-today'

const rowClass = 'flex min-h-11 w-full items-center gap-3 rounded-md px-2 py-2 text-sm text-text-default transition-colors hover:bg-surface-hover focus-visible:outline focus-visible:outline-2 focus-visible:outline-primary'

function testStatus(status: string) {
  if (status === 'draft') return 'Draft'
  if (status === 'open' || status === 'active') return 'Open'
  if (status === 'closed') return 'Closed'
  return status.replace(/[_-]+/g, ' ').replace(/^\w/, letter => letter.toUpperCase())
}

// Reverse Tab can land on a mark inside the viewport but behind a sticky
// header. Only move the page when keyboard focus would actually be covered.
function revealRosterFocus({ currentTarget, target }: FocusEvent<HTMLElement>) {
  if (!target.matches(':focus-visible') || !document.elementFromPoint) return
  const rect = target.getBoundingClientRect()
  const hit = document.elementFromPoint(rect.left + rect.width / 2, rect.top + 2)
  if (hit && target.contains(hit)) return
  const destination = target.closest('a') ? currentTarget : target
  destination.scrollIntoView({ block: 'start' })
}

function roomRank(room: TeacherTodayRoom) {
  if (room.classDay === true) return 0
  return room.lesson || room.assignments.length || room.tests.length ? 1 : 2
}

export function TeacherToday({ data, userId, periodsEnabled = false, accountTimetable = false, liveEnabled = false, followUpEnabled = false }: { data: TodayData; userId: string; periodsEnabled?: boolean; accountTimetable?: boolean; liveEnabled?: boolean; followUpEnabled?: boolean }) {
  return <TeacherTodayForUser key={userId} data={data} userId={userId} periodsEnabled={periodsEnabled} accountTimetable={accountTimetable} liveEnabled={liveEnabled} followUpEnabled={followUpEnabled} />
}

function TeacherTodayForUser({ data, userId, periodsEnabled = false, accountTimetable = false, liveEnabled = false, followUpEnabled = false }: { data: TodayData; userId: string; periodsEnabled?: boolean; accountTimetable?: boolean; liveEnabled?: boolean; followUpEnabled?: boolean }) {
  const router = useRouter()
  const today = useTorontoToday()
  const [followOpen, setFollowOpen] = useState(false)
  const [followSummary, setFollowSummary] = useState<FollowUpSummary | null>(null)
  const [followFailed, setFollowFailed] = useState(false)
  const [followSaved, setFollowSaved] = useState(false)
  const [followRefresh, setFollowRefresh] = useState(0)
  useEffect(() => { if (!followUpEnabled) return; let active = true; loadFollowUpSummary(userId).then(s => { if (active) { setFollowSummary(s); setFollowFailed(false) } }).catch(() => { if (active) { setFollowSummary(null); setFollowFailed(true) } }); return () => { active = false } }, [followUpEnabled, userId, followRefresh])
  const [periodDialogOpen, setPeriodDialogOpen] = useState(false)
  const [view, setView] = useState<'day' | 'week'>('day')
  const [savedTabs, setSavedTabs] = useState<Record<string, string>>({})
  useEffect(() => {
    const tabs: Record<string, string> = {}
    try {
      for (const room of data.rooms) tabs[room.id] = readTeacherClassroomTab(window.localStorage, userId, room.id, room.tabs)
    } catch { /* Use Daily when storage is blocked. */ }
    setSavedTabs(tabs)
  }, [data.rooms, userId])
  useEffect(() => {
    if (today === data.date || periodDialogOpen || followOpen || view === 'week') return
    router.refresh()
    let retries = 0
    const timer = window.setInterval(() => {
      if (++retries >= 3) window.clearInterval(timer)
      router.refresh()
    }, 30_000)
    return () => window.clearInterval(timer)
  }, [today, data.date, router, periodDialogOpen, followOpen, view])

  const rooms = [...data.rooms].sort((a, b) => roomRank(a) - roomRank(b))

  const renderRoom = (room: TeacherTodayRoom, slots?: TodayRoomSlots) => {
  const split = slots?.splitLabel
  const base = `/classrooms/${room.id}`
  const hasLesson = Boolean(room.lesson) && !room.unavailable.includes('plans')
  const lessonOpensCalendar = hasLesson && room.tabs.includes('calendar')
  const resume = (event: React.MouseEvent<HTMLAnchorElement>) => {
    try {
      const tab = readTeacherClassroomTab(window.localStorage, userId, room.id, room.tabs)
      event.currentTarget.href = `${base}?tab=${tab}`
    } catch { /* Use Daily when storage is blocked. */ }
  }
  const lessonLink = <a key="daily" className={rowClass} href={`${base}?tab=${lessonOpensCalendar ? 'calendar' : 'daily'}`}>
      <BookOpen className="h-4 w-4 shrink-0" aria-hidden="true" />
      <span className="line-clamp-2 min-w-0 break-words font-medium">
        {room.unavailable.includes('plans') ? 'Daily · Lesson unavailable' : room.lesson ? (lessonOpensCalendar ? room.lesson : `Daily · ${room.lesson}`) : (room.classDay === true ? 'Daily · No lesson planned' : 'Daily')}
      </span>
    </a>
  const items = [
    slots?.lesson ? <div key="lesson">{slots.lesson(lessonLink)}</div> : lessonLink,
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
    <section key={room.id} id={split ? `today-roster-${room.id}` : undefined}
      onFocusCapture={split ? revealRosterFocus : undefined}
      className={`classroom-theme classroom-theme-card rounded-card bg-surface px-3 shadow-elevated sm:px-4 ${split ? 'scroll-mt-24 pb-2' : 'py-2'}`} data-classroom-theme-color={room.theme} style={getClassroomThemeStyle(room.theme)}>
      <div className={split
        ? 'classroom-theme-card sticky top-24 z-sticky-table -mx-3 flex min-h-12 items-center rounded-t-card pl-1 pr-5 sm:-mx-4 sm:pl-4 sm:pr-7'
        : 'flex items-center justify-between gap-2'}>
        <a aria-label={split?.full} title={split?.full} href={`${base}?tab=${savedTabs[room.id] ?? 'daily'}`} onMouseDown={resume} onClick={resume} className={`flex min-h-11 min-w-0 items-center gap-1 rounded-md font-semibold text-text-default hover:underline focus-visible:outline focus-visible:outline-2 focus-visible:outline-primary ${split ? 'text-sm tracking-tight sm:px-2 sm:text-base sm:tracking-normal' : 'px-2'}`}>
          <span className="line-clamp-2 min-w-0 break-words">{split?.heading ?? room.title}</span>
          <ChevronRight className={`h-4 w-4 shrink-0 ${split ? 'hidden sm:block' : ''}`} aria-hidden="true" />
        </a>
        {slots?.summary ?? (slots?.open || lessonOpensCalendar ? (
          <Tooltip content="Daily">
            <a href={`${base}?tab=daily`} aria-label={`Daily for ${room.title}`} className="flex h-11 min-w-11 shrink-0 items-center justify-center gap-1 rounded-md px-2 text-sm text-text-muted hover:bg-surface-hover hover:text-text-default focus-visible:outline focus-visible:outline-2 focus-visible:outline-primary">
              <ClipboardCheck className="h-4 w-4" aria-hidden="true" />
              <span className={split ? 'hidden sm:inline' : undefined}>Daily</span>
              {slots?.open && <ChevronRight className={split ? 'hidden h-4 w-4 sm:block' : 'h-4 w-4'} aria-hidden="true" />}
            </a>
          </Tooltip>
        ) : room.tabs.includes('calendar') && (
          <Tooltip content="Calendar">
            <a href={`${base}?tab=calendar`} aria-label={`Calendar for ${room.title}`} className="flex h-11 w-11 shrink-0 items-center justify-center rounded-md text-text-muted hover:bg-surface-hover hover:text-text-default focus-visible:outline focus-visible:outline-2 focus-visible:outline-primary">
              <CalendarDays className="h-4 w-4" aria-hidden="true" />
            </a>
          </Tooltip>
        ))}
        {split && <div className="ml-auto shrink-0 border-x border-transparent">{slots?.columns}</div>}
      </div>
      {slots?.open ? slots.panel : <><div>{items.slice(0, 3)}</div>
      {items.length > 3 && (
        <details>
          <summary className="min-h-11 cursor-pointer rounded-md px-2 py-3 text-sm text-text-muted hover:text-text-default focus-visible:outline focus-visible:outline-2 focus-visible:outline-primary">
            More ({items.length - 3})
          </summary>
          {items.slice(3)}
        </details>
      )}</>}
    </section>
  )
  }

  const viewControl = <SegmentedControl ariaLabel="Today view" value={view} onChange={next => { if (!periodDialogOpen) setView(next) }} options={[{ value: 'day', label: 'Day' }, { value: 'week', label: 'Week', disabled: periodDialogOpen }]} />
  if (view === 'week') return <TeacherTodayWeek key={userId} userId={userId} today={today} initialDate={data.date} account={accountTimetable} periodsEnabled={periodsEnabled} onDay={() => { setView('day'); router.refresh() }} />


  return (
    <PageLayout density="teacher" width="reading">
      <PageContent>
        {!periodsEnabled && <div className="mb-4 flex flex-wrap items-center justify-between gap-2"><h1 className="text-xl font-semibold text-text-default">
          {formatInTimeZone(new Date(`${data.date}T12:00:00Z`), 'America/Toronto', 'EEEE, MMM d')}
        </h1>{viewControl}</div>}
        {(data.partial || data.limited) && (
          <p role="status" className="mb-3 text-sm text-text-muted">
            Some classrooms or items may be missing. Open a classroom for details.
          </p>
        )}
        {rooms.some(room => room.classDay === 'unknown') && (
          <p className="mb-3 text-sm text-text-muted">Some class days are unavailable.</p>
        )}
        {periodsEnabled ? <TeacherTodayPeriods key={`${userId}:${data.date}:${accountTimetable}`} account={accountTimetable} liveEnabled={accountTimetable && liveEnabled} onDialogChange={setPeriodDialogOpen} viewControl={viewControl} userId={userId} date={data.date} rooms={rooms} renderRoom={renderRoom} /> : null}
        {followUpEnabled && <>
          <Button type="button" variant="ghost" size="sm" className="mt-3 flex min-h-11 w-full justify-start items-center gap-3 rounded-card bg-surface px-4 py-3 text-left shadow-elevated hover:bg-surface-hover" onClick={() => { setFollowSaved(false); setFollowOpen(true) }}><ListChecks className="h-5 w-5" aria-hidden="true" /><span className="flex-1 font-medium">Follow up</span><span className="text-sm text-text-muted">{followSummary ? `${followSummary.count} students` : 'Open'}</span><ChevronRight className="h-4 w-4" aria-hidden="true" /></Button>
          {followFailed && <Button type="button" variant="ghost" size="sm" className="min-h-11 text-sm text-primary underline" onClick={() => setFollowRefresh(n => n + 1)}>Retry follow up</Button>}
          {Boolean(followSummary?.drafts.length) && <Button type="button" variant="ghost" size="sm" className="mt-2 flex min-h-11 w-full justify-start items-center gap-3 rounded-card bg-surface px-4 py-2 text-left text-sm shadow-elevated hover:bg-surface-hover" onClick={() => { setFollowSaved(true); setFollowOpen(true) }}><span className="flex-1">Saved email{followSummary!.drafts.length === 1 ? '' : 's'} ({followSummary!.drafts.length})</span><ChevronRight className="h-4 w-4" aria-hidden="true" /></Button>}
          {followOpen && <TeacherFollowUp key={userId} userId={userId} initialSummary={followSummary} initialDraftId={followSaved && followSummary?.drafts.length === 1 ? followSummary.drafts[0].id : undefined} showSavedInitially={followSaved && (followSummary?.drafts.length ?? 0) > 1} onClose={() => setFollowOpen(false)} onChanged={() => setFollowRefresh(n => n + 1)} />}
        </>}
        {!rooms.length ? (
          data.partial || data.limited ? null : <PageState kind="empty" title="No classrooms yet" description="Your classrooms will appear here." />
        ) : !periodsEnabled ? (
          <div className="space-y-2">
            {rooms.map(room => renderRoom(room))}
          </div>
        ) : null}
      </PageContent>
    </PageLayout>
  )
}
