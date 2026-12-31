'use client'

import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { LessonSharing } from '@/components/LessonSharing'
import type { LessonShareOffer } from '@/lib/lesson-sharing-client'
import { Button } from '@/ui'
import { CalendarDayTarget, CalendarMoves, type CalendarMoveHandle } from '@/components/CalendarMoves'
import { TeacherCalendarChip } from '@/components/TeacherCalendarChip'
import { useTeacherTimetable } from '@/hooks/use-teacher-timetable'
import { getClassroomThemeStyle } from '@/lib/classroom-theme'
import { formatPeriodRange, periodRoomTitle } from '@/lib/teacher-today-periods'
import { hasWeekActivity, includeWeekend, teacherWeekDates, teacherWeekStart, type TeacherWeek, type TeacherWeekDay, type TeacherWeekRoom } from '@/lib/teacher-week'

const dateFormat = (date: string, options: Intl.DateTimeFormatOptions) => new Intl.DateTimeFormat('en-CA', { ...options, timeZone: 'UTC' }).format(new Date(`${date}T00:00:00Z`))
const dayName = (date: string) => dateFormat(date, { weekday: 'short' })
const fullDayName = (date: string) => dateFormat(date, { weekday: 'long' })
const dateLabel = (date: string) => dateFormat(date, { month: 'short', day: 'numeric' })
const dayNumber = (date: string) => String(Number(date.slice(-2)))
const inTerm = (room: TeacherWeekRoom, date: string) => (!room.start_date || date >= room.start_date) && (!room.end_date || date <= room.end_date)

export function TeacherWeekSchedule({ data, userId, today, showWeekends, account, periodsEnabled, onLesson, onMoveBusyChange, scrollRequest = null, share }: {
  data: TeacherWeek; userId: string; today: string; showWeekends: boolean; account: boolean; periodsEnabled: boolean
  scrollRequest?: { date: string } | null
  onLesson: (room: TeacherWeekRoom, day: TeacherWeekDay) => void
  onMoveBusyChange?: (busy: boolean) => void
  share?: { offer: LessonShareOffer; onChange: () => void; onEmpty: () => void } | null
}) {
  // Keep the session and dialog mounted when the responsive row host changes.
  const [stripHost, setStripHost] = useState<HTMLDivElement | null>(null)
  const source = share?.offer.source
  const moves = useRef<CalendarMoveHandle>(null)
  const agenda = useRef<HTMLDivElement>(null)
  const lastJump = useRef<typeof scrollRequest | undefined>(undefined)
  const [desktop, setDesktop] = useState<boolean | null>(null)
  const { config } = useTeacherTimetable(userId, today, account, false, data.rooms.map(room => room.id))
  useEffect(() => {
    const query = window.matchMedia('(width >= 768px)')
    const update = () => setDesktop(query.matches)
    update()
    query.addEventListener('change', update)
    return () => query.removeEventListener('change', update)
  }, [])
  const incomplete = !data.rooms.length || data.partial || data.limited || data.rooms.some(room => room.partial)
  useLayoutEffect(() => {
    // A refresh, rotation or midnight rollover must not replay an earlier jump.
    if (desktop === null || lastJump.current === scrollRequest) return
    lastJump.current = scrollRequest
    if (desktop || !agenda.current) return
    // Keep empty and incomplete schedule notices visible on entry.
    if (!scrollRequest && (incomplete || teacherWeekStart(today) !== data.start)) return
    const date = scrollRequest?.date ?? today
    const target = agenda.current.querySelector<HTMLElement>(`[data-week-day="${date}"]`)
    const toolbar = agenda.current.closest('.teacher-week')?.querySelector<HTMLElement>('.teacher-week-toolbar')
    if (!target || !toolbar) return
    const inset = parseFloat(getComputedStyle(toolbar).top) + toolbar.offsetHeight
    target.style.scrollMarginTop = `${inset + 8}px`
    target.scrollIntoView?.({ block: 'start' })
    if (scrollRequest) target.focus({ preventScroll: true })
  }, [desktop, data.start, today, scrollRequest, incomplete])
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
  const active = (date: string) => hasWeekActivity(data, date)
  const visible = (date: string) => includeWeekend(showWeekends, today, date, active(date))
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
      {[...day.assignments, ...day.tests].map(item => <TeacherCalendarChip showTooltip={desktop === true} key={`${'due_at' in item ? 'a' : 't'}:${item.id}`} item={item} onClick={() => moves.current?.open(item)} />)}
    </>
  }
  const targetClass = (date: string) => date === today ? 'bg-info-bg' : [0, 6].includes(new Date(`${date}T00:00:00Z`).getUTCDay()) ? 'bg-surface-hover' : 'bg-surface'
  return <CalendarMoves rooms={rooms} ref={moves} onBusyChange={onMoveBusyChange}>
    {share && <LessonSharing teacherId={userId} {...share} stripHost={stripHost} focusFallback={() => stripHost?.parentElement?.querySelector('a')} />}
    {desktop === true && <div className="space-y-4">
      {[0, 1].map(week => {
        const weekDates = dates.slice(week * 7, week * 7 + 7).filter(visible)
        const columns = `clamp(7rem, 13vw, 8.75rem) ${weekDates.map(date => [0, 6].includes(new Date(`${date}T00:00:00Z`).getUTCDay()) && !active(date) ? '60px' : 'minmax(0, 1fr)').join(' ')}`
        const label = weekName(dates[week * 7], dates[week * 7 + 6])
        return <section key={week} aria-label={label} className="overflow-hidden rounded-card border border-border">
          <div className="grid min-h-11 bg-surface-hover" style={{ gridTemplateColumns: columns }}>
            <div className="px-3 py-1 text-xs font-semibold"><div>{label}</div><div className="text-text-muted">{dateLabel(dates[week * 7])} – {dateLabel(dates[week * 7 + 6])}</div></div>
            {weekDates.map(date => <div key={date} aria-current={date === today ? 'date' : undefined} className={`teacher-week-heading flex min-w-0 items-center justify-center gap-1 border-l border-border text-xs ${targetClass(date)} ${date < today ? 'teacher-week-past' : ''} ${date === today ? 'teacher-week-current font-semibold text-primary' : ''}`}>
              <span className={date === tomorrow ? 'font-semibold' : ''}>
                {(date === today || date === tomorrow) && <span className="teacher-week-relative">{date === today ? 'Today' : 'Tomorrow'} · </span>}
                {dayName(date)}
              </span>
              <span className={date === today ? 'rounded-full bg-primary-solid px-1.5 py-0.5 font-semibold text-text-inverse' : ''}>{dayNumber(date)}</span>
            </div>)}
          </div>
          {ordered.map(({ room, period, times }) => <div key={room.id}>
          <div className="grid min-h-20 border-t border-border" style={{ gridTemplateColumns: columns }}>
            <div className="classroom-theme min-w-0 bg-[var(--classroom-accent-soft)] px-3 py-2" data-classroom-theme-color={room.theme} style={getClassroomThemeStyle(room.theme)}><a href={`/classrooms/${encodeURIComponent(room.id)}?tab=calendar`} className="inline-flex min-h-11 items-center break-words text-sm font-semibold text-[var(--classroom-accent-text)] hover:underline focus-visible:outline focus-visible:outline-2 focus-visible:outline-primary">{periodRoomTitle(room, period)}</a>{times && <div className="text-xs text-text-muted">{formatPeriodRange(times.start, times.end)}</div>}</div>
            {weekDates.map(date => <CalendarDayTarget key={date} data-calendar-date={inTerm(room, date) ? date : undefined} data-calendar-room={room.id} className={`min-w-0 space-y-1 border-l border-border px-1 py-2 lg:px-2 ${date < today ? 'teacher-week-past' : date === today ? 'teacher-week-now' : ''} ${date !== today && room.days.find(day => day.date === date)?.classDay === false ? 'bg-surface-hover' : targetClass(date)}`}>{cell(room, date)}</CalendarDayTarget>)}
          </div>{source?.classroom_id === room.id && weekDates.includes(source.date) && <div ref={setStripHost} />}</div>)}
        </section>
      })}
    </div>}
    {desktop === false && <div ref={agenda} className="min-w-0 space-y-2" onFocusCapture={event => {
      // Reverse tabbing can otherwise put a focused lesson behind the pinned dates.
      const target = event.target
      if (!target.matches('a:focus-visible, button:focus-visible') || !event.currentTarget.contains(target)) return
      const toolbar = event.currentTarget.closest('.teacher-week')?.querySelector('.teacher-week-toolbar')
      if (toolbar && target.getBoundingClientRect().top < toolbar.getBoundingClientRect().bottom) {
        target.scrollIntoView?.({ block: 'center' })
      }
    }}>
      {dates.filter(visible).map((date, index, visibleDates) => {
        const weekday = new Date(`${date}T00:00:00Z`).getUTCDay()
        const emptyWeekend = (weekday === 0 || weekday === 6) && !active(date) && date !== today
        const previous = visibleDates[index - 1]
        const next = visibleDates[index + 1]
        const pairedPrevious = emptyWeekend && weekday === 0 && previous && new Date(`${previous}T00:00:00Z`).getUTCDay() === 6 && !active(previous) && previous !== today
        if (pairedPrevious) return null
        const pairedNext = emptyWeekend && weekday === 6 && next && new Date(`${next}T00:00:00Z`).getUTCDay() === 0 && !active(next) && next !== today
        return <section key={date} data-week-day={date} tabIndex={-1} aria-label={pairedNext ? `${dayName(date)} ${dateLabel(date)} and ${dayName(next)} ${dateLabel(next)}` : `${dayName(date)} ${dateLabel(date)}`} className="min-w-0 overflow-hidden rounded-card border border-border bg-surface">
          <div className={`flex min-h-9 items-center justify-between gap-2 px-3 text-sm font-semibold ${date === today ? 'bg-info-bg text-primary' : 'bg-surface-hover text-text-muted'}`}><span>{pairedNext ? `Sat ${dayNumber(date)} | Sun ${dayNumber(next)}` : date === today ? 'Today' : date === tomorrow ? 'Tomorrow' : fullDayName(date)}</span>{!pairedNext && <time dateTime={date}>{(date === today || date === tomorrow) && `${dayName(date)}, `}{dateLabel(date)}</time>}</div>
          {!emptyWeekend && ordered.map(({ room, period }) => <div key={room.id}><CalendarDayTarget data-calendar-date={inTerm(room, date) ? date : undefined} data-calendar-room={room.id} className="flex min-w-0 items-center gap-2 border-t border-border px-2 py-0.5">
            <a href={`/classrooms/${encodeURIComponent(room.id)}?tab=calendar`} data-classroom-theme-color={room.theme} style={getClassroomThemeStyle(room.theme)} className="classroom-theme inline-flex min-h-11 w-20 shrink-0 items-center break-words rounded-control bg-[var(--classroom-accent-soft)] px-1.5 text-xs font-semibold text-[var(--classroom-accent-text)] hover:underline focus-visible:outline focus-visible:outline-2 focus-visible:outline-primary">{periodRoomTitle(room, period)}</a>
            <div className="teacher-week-items flex min-w-0 flex-1 flex-wrap items-center gap-1 [&>*]:max-w-full">{cell(room, date)}</div>
          </CalendarDayTarget>{source?.classroom_id === room.id && source.date === date && <div ref={setStripHost} />}</div>)}
        </section>
      })}
    </div>}
  </CalendarMoves>
}
