'use client'

import { useCallback, useEffect, useRef, useState } from 'react'
import { CalendarDays, ChevronLeft, ChevronRight, MoreVertical } from 'lucide-react'
import { Button, IconButton, PageContent, PageLayout, SegmentedControl } from '@/ui'
import { useTeacherWeekends } from '@/hooks/useTeacherWeekends'
import { TEACHER_ASSIGNMENTS_UPDATED_EVENT, TEACHER_TESTS_UPDATED_EVENT } from '@/lib/events'
import { hasWeekActivity, includeWeekend, teacherWeekDates, teacherWeekStart, type TeacherWeek, type TeacherWeekDay, type TeacherWeekRoom } from '@/lib/teacher-week'
import { TeacherWorkSurfaceIconMenuButton } from '@/components/teacher-work-surface/TeacherWorkSurfaceActionCluster'
import { TeacherWeekSchedule } from './TeacherWeekSchedule'
import { TeacherWeekLesson } from './TeacherWeekLesson'
import type { LessonShareOffer } from '@/lib/lesson-sharing-client'
import './TeacherWeek.css'

function shiftWeek(start: string, weeks: number) {
  const date = new Date(`${start}T00:00:00Z`)
  date.setUTCDate(date.getUTCDate() + weeks * 7)
  return date.toISOString().slice(0, 10)
}

function weekLabel(first: string, last: string) {
  const from = new Date(`${first}T00:00:00Z`)
  const to = new Date(`${last}T00:00:00Z`)
  const month = (date: Date) => date.toLocaleString('en-CA', { month: 'short', timeZone: 'UTC' })
  return `${month(from)} ${from.getUTCDate()}–${from.getUTCMonth() === to.getUTCMonth() ? '' : `${month(to)} `}${to.getUTCDate()}`
}

export function TeacherTodayWeek({ userId, today, initialDate = today, account, periodsEnabled, onDay }: { userId: string; today: string; initialDate?: string; account: boolean; periodsEnabled: boolean; onDay: () => void }) {
  const [start, setStart] = useState(() => teacherWeekStart(initialDate))
  const [data, setData] = useState<{ userId: string; week: TeacherWeek } | null>(null)
  const [error, setError] = useState(false)
  const [loading, setLoading] = useState(true)
  const [scrollRequest, setScrollRequest] = useState<{ date: string } | null>(null)
  const [revision, setRevision] = useState(0)
  const [lesson, setLesson] = useState<{ room: TeacherWeekRoom; day: TeacherWeekDay } | null>(null)
  const [share, setShare] = useState<{ teacher: string; start: string; offer: LessonShareOffer } | null>(null)
  const [moveBusy, setMoveBusy] = useState(false)
  const { showWeekends, toggleWeekends } = useTeacherWeekends(userId)
  const request = useRef(0)
  const previousToday = useRef(today)
  const refresh = useCallback(() => setRevision(value => value + 1), [])

  useEffect(() => { setShare(null) }, [userId, start])

  useEffect(() => {
    if (previousToday.current !== today) {
      previousToday.current = today
      refresh()
    }
  }, [today, refresh])

  useEffect(() => {
    const current = ++request.current
    const controller = new AbortController()
    setLoading(true)
    setError(false)
    fetch(`/api/teacher/today/week?start=${start}`, { headers: { 'x-pika-teacher': userId }, cache: 'no-store', signal: controller.signal })
      .then(async response => {
        if (!response.ok) throw new Error('Week unavailable')
        const result = await response.json() as TeacherWeek
        if (result.start !== start) throw new Error('Unexpected week')
        if (request.current === current && !controller.signal.aborted) setData({ userId, week: result })
      })
      .catch(() => { if (request.current === current && !controller.signal.aborted) setError(true) })
      .finally(() => { if (request.current === current && !controller.signal.aborted) setLoading(false) })
    return () => controller.abort()
  }, [start, userId, revision])

  useEffect(() => {
    const foreground = () => { if (document.visibilityState === 'visible') refresh() }
    document.addEventListener('visibilitychange', foreground)
    window.addEventListener(TEACHER_ASSIGNMENTS_UPDATED_EVENT, refresh)
    window.addEventListener(TEACHER_TESTS_UPDATED_EVENT, refresh)
    return () => {
      document.removeEventListener('visibilitychange', foreground)
      window.removeEventListener(TEACHER_ASSIGNMENTS_UPDATED_EVENT, refresh)
      window.removeEventListener(TEACHER_TESTS_UPDATED_EVENT, refresh)
    }
  }, [refresh])

  const current = data?.userId === userId && data.week.start === start ? data.week : null
  const range = teacherWeekDates(start)
  const dates = range.slice(0, 7).filter(date => includeWeekend(showWeekends, today, date, hasWeekActivity(current, date)))
  function navigate(weeks: number) {
    setShare(null)
    setScrollRequest(null)
    setStart(value => shiftWeek(value, weeks))
  }
  function goToToday() {
    setShare(null)
    setStart(teacherWeekStart(today))
    // A desktop click may finish loading after rotation. Only phone jumps move focus.
    setScrollRequest(window.matchMedia('(width >= 768px)').matches ? null : { date: today })
  }
  const firstDate = dates[0] ?? start
  const lastDate = dates[dates.length - 1] ?? start
  const navigationDisabled = !!lesson || moveBusy
  return <PageLayout density="teacher" width="full" className="teacher-week mx-auto max-w-7xl">
    <PageContent className="teacher-week-content min-w-0">
      <div className="teacher-week-toolbar top-12 mb-3 min-w-0 max-md:pb-1">
        <div className="teacher-week-controls flex min-w-0 items-center justify-between">
          <div className="flex min-w-0 items-center">
            <h1 className="mr-2 hidden whitespace-nowrap text-lg font-semibold text-text-default md:block">{weekLabel(start, range[13])}</h1>
            <IconButton label="Previous week" icon={ChevronLeft} variant="ghost" className="text-text-default" disabled={navigationDisabled} onClick={() => navigate(-1)} />
            <span className="teacher-week-date whitespace-nowrap text-xs font-semibold text-text-default md:hidden"><span className="teacher-week-date-full">{weekLabel(firstDate, lastDate)}</span><span className="teacher-week-date-short">{new Date(`${firstDate}T12:00:00Z`).toLocaleString('en-CA', { month: 'short', day: 'numeric', timeZone: 'UTC' })}</span></span>
            <IconButton label="Next week" icon={ChevronRight} variant="ghost" className="text-text-default" disabled={navigationDisabled} onClick={() => navigate(1)} />
            <Button variant="ghost" size="sm" className="teacher-week-today min-h-11 px-1 sm:px-3" disabled={navigationDisabled} aria-label="Today" title="Today" onClick={goToToday}><CalendarDays className="teacher-week-today-icon h-4 w-4" aria-hidden="true" /><span className="teacher-week-today-label">Today</span></Button>
          </div>
          <div className="flex items-center">
            <SegmentedControl ariaLabel="Today view" value="week" onChange={value => { if (value === 'day' && !navigationDisabled) { setShare(null); onDay() } }} options={[{ value: 'day', label: 'Day', disabled: navigationDisabled, className: 'px-1.5 sm:px-3' }, { value: 'week', label: 'Week', className: 'px-1.5 sm:px-3' }]} />
            <TeacherWorkSurfaceIconMenuButton ariaLabel="More" tooltip="More" icon={<MoreVertical className="h-4 w-4" aria-hidden="true" />} menuAlign="end" items={[{ id: 'weekends', label: 'Show empty weekends', checked: showWeekends, checkedRole: 'menuitemcheckbox', onSelect: toggleWeekends }]} />
          </div>
        </div>
        {current && <div className="teacher-week-days mt-1 flex md:hidden" role="group" aria-label="Jump to day">
          {dates.map(date => {
            const day = new Date(`${date}T00:00:00Z`)
            const name = day.toLocaleString('en-CA', { weekday: 'short', timeZone: 'UTC' })
            const month = day.toLocaleString('en-CA', { month: 'short', timeZone: 'UTC' })
            return <Button key={date} type="button" variant="ghost" disabled={navigationDisabled}
              className="min-h-11 min-w-11 flex-1 flex-col gap-0 p-0 text-xs text-text-muted aria-[current=date]:bg-info-bg aria-[current=date]:text-primary"
              aria-label={`Jump to ${name} ${month} ${day.getUTCDate()}`} aria-current={date === today ? 'date' : undefined}
              onClick={() => setScrollRequest({ date })}>
              <span>{name}</span>
              <span className={`text-sm font-semibold ${date === today ? '' : 'text-text-default'}`}>{day.getUTCDate()}</span>
            </Button>
          })}
        </div>}
      </div>
      {loading && !current && <p role="status" className="text-sm text-text-muted">Loading week…</p>}
      {error && <p role="alert" className="text-sm text-danger">Could not load the week. <Button variant="ghost" size="sm" className="min-h-11" onClick={refresh}>Retry</Button></p>}
      {current && <>
        {(current.partial || current.limited || current.rooms.some(room => room.partial)) && <p role="status" className="mb-3 text-sm text-text-muted">Some classrooms or items may be missing. Open a classroom for details.</p>}
        {!current.rooms.length && !current.partial && !current.limited && <p className="text-sm text-text-muted">No classrooms yet.</p>}
        <TeacherWeekSchedule scrollRequest={scrollRequest} data={current} userId={userId} today={today} showWeekends={showWeekends} account={account} periodsEnabled={periodsEnabled} onMoveBusyChange={setMoveBusy} onLesson={(room, day) => { setShare(null); setLesson({ room, day }) }} share={share?.teacher === userId && share.start === start ? { offer: share.offer, onChange: refresh, onEmpty: () => setShare(null) } : null} />
      </>}
      {lesson && <TeacherWeekLesson key={`${userId}:${lesson.room.id}:${lesson.day.date}`} userId={userId} room={lesson.room} day={lesson.day} onClose={(saved, offer) => { setLesson(null); if (saved) { if (offer) setShare({ teacher: userId, start, offer }); refresh() } }} />}
    </PageContent>
  </PageLayout>
}
