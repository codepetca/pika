'use client'

import { useCallback, useEffect, useRef, useState } from 'react'
import { CalendarDays, ChevronLeft, ChevronRight, MoreVertical } from 'lucide-react'
import { Button, PageContent, PageLayout, SegmentedControl } from '@/ui'
import { useTeacherWeekends } from '@/hooks/useTeacherWeekends'
import { TEACHER_ASSIGNMENTS_UPDATED_EVENT, TEACHER_TESTS_UPDATED_EVENT } from '@/lib/events'
import { includeWeekend, teacherWeekDates, teacherWeekStart, type TeacherWeek, type TeacherWeekDay, type TeacherWeekRoom } from '@/lib/teacher-week'
import { TeacherWorkSurfaceIconMenuButton } from '@/components/teacher-work-surface/TeacherWorkSurfaceActionCluster'
import { TeacherWeekSchedule } from './TeacherWeekSchedule'
import { TeacherWeekLesson } from './TeacherWeekLesson'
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
  const [scrollRequest, setScrollRequest] = useState(0)
  const [revision, setRevision] = useState(0)
  const [lesson, setLesson] = useState<{ room: TeacherWeekRoom; day: TeacherWeekDay } | null>(null)
  const { showWeekends, toggleWeekends } = useTeacherWeekends(userId)
  const request = useRef(0)
  const previousToday = useRef(today)
  const refresh = useCallback(() => setRevision(value => value + 1), [])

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
  const dates = teacherWeekDates(start).slice(0, 7).filter(date => {
    const active = current?.rooms.some(room => room.days.some(day => day.date === date && (day.classDay === true || !!day.lesson || day.assignments.length > 0 || day.tests.length > 0))) ?? false
    return includeWeekend(showWeekends, today, date, active)
  })
  const firstDate = dates[0] ?? start
  const lastDate = dates[dates.length - 1] ?? start
  return <PageLayout density="teacher" width="full" className="teacher-week mx-auto max-w-[1324px]">
    <PageContent className="teacher-week-content min-w-0">
      <div className="teacher-week-toolbar bg-surface mb-3 flex min-w-0 items-center justify-between gap-0">
        <div className="flex min-w-0 items-center">
          <h1 className="hidden whitespace-nowrap text-xl font-semibold text-text-default sm:block">{weekLabel(firstDate, lastDate)}</h1>
          <button type="button" aria-label="Previous week" disabled={!!lesson} onClick={() => setStart(value => shiftWeek(value, -1))} className="flex h-11 w-11 shrink-0 items-center justify-center rounded-md text-text-default hover:bg-surface-hover focus-visible:outline focus-visible:outline-2 focus-visible:outline-primary disabled:opacity-50"><ChevronLeft className="h-4 w-4" /></button>
          <span className="teacher-week-date whitespace-nowrap text-[11px] font-semibold text-text-default sm:hidden"><span className="teacher-week-date-full">{weekLabel(firstDate, lastDate)}</span><span className="teacher-week-date-short">{new Date(`${firstDate}T12:00:00Z`).toLocaleString('en-CA', { month: 'short', day: 'numeric', timeZone: 'UTC' })}</span></span>
          <button type="button" aria-label="Next week" disabled={!!lesson} onClick={() => setStart(value => shiftWeek(value, 1))} className="flex h-11 w-11 shrink-0 items-center justify-center rounded-md text-text-default hover:bg-surface-hover focus-visible:outline focus-visible:outline-2 focus-visible:outline-primary disabled:opacity-50"><ChevronRight className="h-4 w-4" /></button>
          <Button variant="ghost" size="sm" className="teacher-week-today min-h-11 px-1 sm:px-3" disabled={!!lesson} aria-label="Today" title="Today" onClick={() => { setStart(teacherWeekStart(today)); setScrollRequest(value => value + 1) }}><CalendarDays className="teacher-week-today-icon h-4 w-4" aria-hidden="true" /><span className="teacher-week-today-label">Today</span></Button>
        </div>
        <div className="flex items-center">
          <SegmentedControl ariaLabel="Today view" value="week" onChange={value => { if (value === 'day' && !lesson) onDay() }} options={[{ value: 'day', label: 'Day', disabled: !!lesson, className: 'px-1.5 sm:px-3' }, { value: 'week', label: 'Week', className: 'px-1.5 sm:px-3' }]} />
          <TeacherWorkSurfaceIconMenuButton ariaLabel="More" tooltip="More" icon={<MoreVertical className="h-4 w-4" aria-hidden="true" />} menuAlign="end" items={[{ id: 'weekends', label: 'Show empty weekends', checked: showWeekends, checkedRole: 'menuitemcheckbox', onSelect: toggleWeekends }]} />
        </div>
      </div>
      {loading && !current && <p role="status" className="text-sm text-text-muted">Loading week…</p>}
      {error && <p role="alert" className="text-sm text-danger">Could not load the week. <Button variant="ghost" size="sm" className="min-h-11" onClick={refresh}>Retry</Button></p>}
      {current && <>
        {(current.partial || current.limited || current.rooms.some(room => room.partial)) && <p role="status" className="mb-3 text-sm text-text-muted">Some classrooms or items may be missing. Open a classroom for details.</p>}
        {!current.rooms.length && !current.partial && !current.limited && <p className="text-sm text-text-muted">No classrooms yet.</p>}
        <TeacherWeekSchedule scrollRequest={scrollRequest} data={current} userId={userId} today={today} showWeekends={showWeekends} account={account} periodsEnabled={periodsEnabled} onLesson={(room, day) => setLesson({ room, day })} />
      </>}
      {lesson && <TeacherWeekLesson key={`${userId}:${lesson.room.id}:${lesson.day.date}`} userId={userId} room={lesson.room} day={lesson.day} onClose={saved => { setLesson(null); if (saved) refresh() }} />}
    </PageContent>
  </PageLayout>
}
