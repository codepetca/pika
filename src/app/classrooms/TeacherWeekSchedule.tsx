'use client'

import { useEffect, useMemo, useRef, useState } from 'react'
import { LessonSharing } from '@/components/LessonSharing'
import type { LessonShareOffer } from '@/lib/lesson-sharing-client'
import { Button } from '@/ui'
import { CalendarDayTarget, CalendarMoves, type CalendarMoveHandle } from '@/components/CalendarMoves'
import { TeacherCalendarChip } from '@/components/TeacherCalendarChip'
import { useTeacherTimetable } from '@/hooks/use-teacher-timetable'
import { getClassroomThemeStyle } from '@/lib/classroom-theme'
import { formatPeriodRange } from '@/lib/teacher-today-periods'
import { includeWeekend, teacherWeekDates, teacherWeekStart, type TeacherWeek, type TeacherWeekDay, type TeacherWeekRoom } from '@/lib/teacher-week'

const dateFormat = (date: string, options: Intl.DateTimeFormatOptions) => new Intl.DateTimeFormat('en-CA', { ...options, timeZone: 'UTC' }).format(new Date(`${date}T00:00:00Z`))
const dayName = (date: string) => dateFormat(date, { weekday: 'short' })
const fullDayName = (date: string) => dateFormat(date, { weekday: 'long' })
const dateLabel = (date: string) => dateFormat(date, { month: 'short', day: 'numeric' })
const dayNumber = (date: string) => String(Number(date.slice(-2)))
const hasActivity = (day?: TeacherWeekDay) => !!day && (day.classDay === true || !!day.lesson || day.assignments.length > 0 || day.tests.length > 0)
const inTerm = (room: TeacherWeekRoom, date: string) => (!room.start_date || date >= room.start_date) && (!room.end_date || date <= room.end_date)

export function TeacherWeekSchedule({ data, userId, today, showWeekends, account, periodsEnabled, onLesson, onMoveBusyChange, scrollRequest = 0, share }: {
  data: TeacherWeek; userId: string; today: string; showWeekends: boolean; account: boolean; periodsEnabled: boolean
  scrollRequest?: number
  onLesson: (room: TeacherWeekRoom, day: TeacherWeekDay) => void
  onMoveBusyChange?: (busy: boolean) => void
  share?: { offer: LessonShareOffer; onChange: () => void; onEmpty: () => void } | null
}) {
  // Keep the session and dialog mounted when the responsive row host changes.
  const [stripHost, setStripHost] = useState<HTMLDivElement | null>(null)
  const source = share?.offer.source
  const moves = useRef<CalendarMoveHandle>(null)
  const todayRef = useRef<HTMLElement>(null)
  const [desktop, setDesktop] = useState<boolean | null>(null)
  const { config } = useTeacherTimetable(userId, today, account, false, data.rooms.map(room => room.id))
  useEffect(() => {
    const query = window.matchMedia('(width >= 768px)')
    const update = () => setDesktop(query.matches)
    update()
    query.addEventListener('change', update)
    return () => query.removeEventListener('change', update)
  }, [])
  useEffect(() => {
    if (desktop !== false || teacherWeekStart(today) !== data.start || !todayRef.current) return
    const target = todayRef.current
    let parent = target.parentElement
    while (parent && !/(auto|scroll)/.test(getComputedStyle(parent).overflowY)) parent = parent.parentElement
    if (parent && parent.scrollHeight > parent.clientHeight) {
      const toolbar = target.closest('.teacher-week')?.querySelector<HTMLElement>('.teacher-week-toolbar')
      parent.scrollTop += target.getBoundingClientRect().top - parent.getBoundingClientRect().top - (toolbar?.offsetHeight ?? 0) - 12
    }
  }, [desktop, data.start, today, scrollRequest])
  const rooms = useMemo(() => data.rooms.map(room => ({ ...room, items: room.days.flatMap(day => [...day.assignments, ...day.tests]) })), [data.rooms])
  const ordered = useMemo(() => {
    const periodFor = (id: string) => periodsEnabled ? config?.periods.find(period => period.roomIds.some(roomId => roomId.toLowerCase() === id.toLowerCase())) : undefined
    return data.rooms.map((room, index) => {
      const period = periodFor(room.id)
      const times = period?.regular
      return { room, index, period, times, periodIndex: period ? config!.periods.indexOf(period) : Number.MAX_SAFE_INTEGER }
    }).sort((a, b) => (a.times?.start ?? '99:99').localeCompare(b.times?.start ?? '99:99') || a.periodIndex - b.periodIndex || a.index - b.index)
  }, [data.rooms, config, periodsEnabled])
  const dates = teacherWeekDates(data.start)
  const tomorrowDate = new Date(`${today}T00:00:00Z`)
  tomorrowDate.setUTCDate(tomorrowDate.getUTCDate() + 1)
  const tomorrow = tomorrowDate.toISOString().slice(0, 10)
  const active = (date: string) => data.rooms.some(room => hasActivity(room.days.find(day => day.date === date)))
  const visible = (date: string) => includeWeekend(showWeekends, today, date, active(date))
  const roomTitle = (room: TeacherWeekRoom, period?: { name: string }) => {
    if (!period) return room.title
    const periodNumber = period.name.match(/^period\s+(\d+)$/i)?.[1]
    const alreadyNamed = room.title.toLocaleLowerCase().includes(period.name.toLocaleLowerCase()) || (periodNumber && new RegExp(`^P\\s*${periodNumber}(?:\\b|(?=[A-Z]))`, 'i').test(room.title))
    return alreadyNamed ? room.title : `${period.name} ${room.title}`
  }
  const weekName = (start: string, end: string) => start === teacherWeekStart(today) ? 'This week' : start === teacherWeekDates(teacherWeekStart(today))[7] ? 'Next week' : `${dateLabel(start)} – ${dateLabel(end)}`
  const cell = (room: TeacherWeekRoom, date: string) => {
    const day = room.days.find(row => row.date === date)
    if (!day) return null
    const editable = !data.partial && !room.partial && inTerm(room, date) && day.classDay === true && room.tabs.includes('calendar')
    const lesson = day.lesson?.split(/\r?\n/)[0]
    return <>
      {lesson ? editable ? <Button type="button" variant="ghost" size="sm" className="w-full justify-start whitespace-normal break-words p-0 text-left font-normal text-text-default hover:bg-transparent hover:underline" onClick={() => onLesson(room, day)}>{lesson}</Button> : <p className="break-words text-sm">{lesson}</p>
        : editable ? <Button type="button" variant="ghost" size="sm" className="justify-start p-0 text-left font-normal text-primary hover:bg-transparent hover:text-primary hover:underline" onClick={() => onLesson(room, day)}>+ Add lesson</Button>
          : day.classDay === false && ![0, 6].includes(new Date(`${date}T00:00:00Z`).getUTCDay()) && inTerm(room, date) ? <span className="text-sm text-text-muted">No class</span> : null}
      {source?.classroom_id === room.id && source.date === date && <span className="block text-xs text-text-muted">Saved</span>}
      {[...day.assignments, ...day.tests].map(item => <TeacherCalendarChip key={`${'due_at' in item ? 'a' : 't'}:${item.id}`} item={item} onClick={() => moves.current?.open(item)} />)}
    </>
  }
  const targetClass = (date: string) => date === today ? 'bg-info-bg' : [0, 6].includes(new Date(`${date}T00:00:00Z`).getUTCDay()) ? 'bg-surface-hover' : 'bg-surface'
  return <CalendarMoves rooms={rooms} ref={moves} onBusyChange={onMoveBusyChange}>
    {share && <LessonSharing teacherId={userId} {...share} stripHost={stripHost} />}
    {desktop === true && <div className="space-y-6">
      {[0, 1].map(week => {
        const weekDates = dates.slice(week * 7, week * 7 + 7).filter(visible)
        const columns = `140px ${weekDates.map(date => [0, 6].includes(new Date(`${date}T00:00:00Z`).getUTCDay()) && !active(date) ? '60px' : 'minmax(0, 1fr)').join(' ')}`
        const label = weekName(dates[week * 7], dates[week * 7 + 6])
        return <section key={week} aria-label={label} className="overflow-hidden rounded-card border border-border">
          <div className="grid min-h-11 bg-surface-hover" style={{ gridTemplateColumns: columns }}>
            <div className="px-3 py-1 text-xs font-semibold"><div>{label}</div><div className="text-text-muted">{dateLabel(dates[week * 7])} – {dateLabel(dates[week * 7 + 6])}</div></div>
            {weekDates.map(date => <div key={date} className={`flex min-w-0 items-center justify-center gap-1 border-l border-border text-xs ${targetClass(date)}`}><span className={date === today ? 'font-semibold text-primary' : ''}>{date === today ? 'Today' : dayName(date)}</span><span className={date === today ? 'rounded-full bg-primary-solid px-1.5 py-0.5 font-semibold text-text-inverse' : ''}>{dayNumber(date)}</span></div>)}
          </div>
          {ordered.map(({ room, period, times }) => <div key={room.id}>
          <div className="grid min-h-24 border-t border-border" style={{ gridTemplateColumns: columns }}>
            <div className="classroom-theme min-w-0 bg-[var(--classroom-accent-soft)] p-3" data-classroom-theme-color={room.theme} style={getClassroomThemeStyle(room.theme)}><a href={`/classrooms/${encodeURIComponent(room.id)}?tab=calendar`} className="inline-flex min-h-11 items-center break-words text-sm font-semibold text-[var(--classroom-accent-text)] hover:underline focus-visible:outline focus-visible:outline-2 focus-visible:outline-primary">{roomTitle(room, period)}</a>{times && <div className="text-xs text-text-muted">{formatPeriodRange(times.start, times.end)}</div>}</div>
            {weekDates.map(date => <CalendarDayTarget key={date} data-calendar-date={inTerm(room, date) ? date : undefined} data-calendar-room={room.id} className={`min-w-0 space-y-1 border-l border-border p-2 ${date !== today && room.days.find(day => day.date === date)?.classDay === false ? 'bg-surface-hover' : targetClass(date)}`}>{cell(room, date)}</CalendarDayTarget>)}
          </div>{source?.classroom_id === room.id && weekDates.includes(source.date) && <div ref={setStripHost} />}</div>)}
        </section>
      })}
    </div>}
    {desktop === false && <div className="min-w-0 space-y-2">
      {dates.filter(visible).map((date, index, visibleDates) => {
        const weekday = new Date(`${date}T00:00:00Z`).getUTCDay()
        const emptyWeekend = (weekday === 0 || weekday === 6) && !active(date) && date !== today
        const previous = visibleDates[index - 1]
        const next = visibleDates[index + 1]
        const pairedPrevious = emptyWeekend && weekday === 0 && previous && new Date(`${previous}T00:00:00Z`).getUTCDay() === 6 && !active(previous) && previous !== today
        if (pairedPrevious) return null
        const pairedNext = emptyWeekend && weekday === 6 && next && new Date(`${next}T00:00:00Z`).getUTCDay() === 0 && !active(next) && next !== today
        return <section key={date} ref={date === today ? todayRef : undefined} aria-label={pairedNext ? `${dayName(date)} ${dateLabel(date)} and ${dayName(next)} ${dateLabel(next)}` : `${dayName(date)} ${dateLabel(date)}`} className="min-w-0 scroll-mt-24 overflow-hidden rounded-card border border-border bg-surface">
          <div className={`flex min-h-11 items-center justify-between gap-2 px-3 text-sm font-semibold ${date === today ? 'bg-info-bg text-primary' : 'bg-surface-hover text-text-muted'}`}><span>{pairedNext ? `Sat ${dayNumber(date)} | Sun ${dayNumber(next)}` : date === today ? 'Today' : date === tomorrow ? 'Tomorrow' : fullDayName(date)}</span>{!pairedNext && <time dateTime={date}>{dateLabel(date)}</time>}</div>
          {!emptyWeekend && ordered.map(({ room, period }) => <div key={room.id}><CalendarDayTarget data-calendar-date={inTerm(room, date) ? date : undefined} data-calendar-room={room.id} className="flex min-w-0 items-start gap-2 border-t border-border px-3 py-1">
            <a href={`/classrooms/${encodeURIComponent(room.id)}?tab=calendar`} data-classroom-theme-color={room.theme} style={getClassroomThemeStyle(room.theme)} className="classroom-theme inline-flex min-h-11 w-20 shrink-0 items-center rounded-control bg-[var(--classroom-accent-soft)] px-2 text-xs font-semibold text-[var(--classroom-accent-text)] hover:underline focus-visible:outline focus-visible:outline-2 focus-visible:outline-primary">{roomTitle(room, period)}</a>
            <div className="min-w-0 flex-1 space-y-1">{cell(room, date)}</div>
          </CalendarDayTarget>{source?.classroom_id === room.id && source.date === date && <div ref={setStripHost} />}</div>)}
        </section>
      })}
    </div>}
  </CalendarMoves>
}
