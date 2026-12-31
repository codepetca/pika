'use client'

import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react'
import { formatInTimeZone } from 'date-fns-tz'
import { BookOpen, Check, ChevronDown, ChevronRight, ClipboardCheck, Settings2 } from 'lucide-react'
import { Button, FormField, Input, SegmentedControl } from '@/ui'
import { effectiveSchedule, formatPeriodRange, hasEligiblePeriods, periodGroups, validatePeriods, type PeriodDraft } from '@/lib/teacher-today-periods'
import { useTeacherTimetable } from '@/hooks/use-teacher-timetable'
import { attendanceLabels, TeacherTodayAttendanceNav } from './TeacherTodayAttendanceNav'
import { TeacherTodayAttendance, type AttendanceState } from './TeacherTodayAttendance'
import { TeacherScheduleDialog } from './TeacherScheduleDialog'
import { TeacherTodayLesson } from './TeacherTodayLesson'
import { getClassroomThemeStyle } from '@/lib/classroom-theme'
import type { TeacherTodayRoom } from '@/lib/server/teacher-today'

export type TodayRoomSlots = {
  summary?: ReactNode
  panel?: ReactNode
  lesson?: (link: ReactNode) => ReactNode
  open?: boolean
  splitLabel?: ReturnType<typeof attendanceLabels>[number]
  columns?: ReactNode
}

const blank = (): PeriodDraft => ({ name: '', roomIds: [], regular: { start: '', end: '' }, short: null })

export function TeacherTodayPeriods({ userId, date, rooms, renderRoom, account = false, liveEnabled = false, onDialogChange, viewControl }: { userId: string; date: string; account?: boolean; liveEnabled?: boolean; onDialogChange?: (open: boolean) => void; viewControl?: ReactNode; rooms: TeacherTodayRoom[]; renderRoom: (room: TeacherTodayRoom, slots?: TodayRoomSlots) => ReactNode }) {
  const [now, setNow] = useState(() => new Date())
  const [clock, setClock] = useState(() => new Date())
  const [dialog, setDialog] = useState<'choose' | 'edit' | null>(null)
  const [attendanceOpen, setAttendanceOpen] = useState(false)
  const [editingRoom, setEditingRoom] = useState<string | null>(null)
  const [attendanceStates, setAttendanceStates] = useState<Record<string, AttendanceState>>({})
  const onAttendanceState = useCallback((roomId: string, state: AttendanceState) => {
    setAttendanceStates(previous => {
      const current = previous[roomId]
      if (current?.complete === state.complete && current.pending === state.pending && current.progress === state.progress) return previous
      return { ...previous, [roomId]: state }
    })
  }, [])
  const actionOpen = attendanceOpen || editingRoom !== null || Object.values(attendanceStates).some(state => state.pending)
  const { config, loaded, error: accountError, staleApply, saving, save: persist, reload, clearSaveError, canOpen } = useTeacherTimetable(userId, date, account, dialog !== null || actionOpen, rooms.map(room => room.id))
  useEffect(() => { onDialogChange?.(dialog !== null || actionOpen || saving) }, [dialog, actionOpen, saving, onDialogChange])
  const [draft, setDraft] = useState<PeriodDraft[]>([])
  const [active, setActive] = useState(0)
  const [choice, setChoice] = useState<'regular' | 'short'>('regular')
  const [error, setError] = useState('')
  const [focusRequest, setFocusRequest] = useState(0)
  const nameRef = useRef<HTMLInputElement>(null)
  const addRef = useRef<HTMLButtonElement>(null)
  const editRef = useRef<HTMLButtonElement>(null)
  const [focusBack, setFocusBack] = useState(false)

  useEffect(() => {
    let timer: number
    const update = () => {
      window.clearTimeout(timer)
      const current = new Date()
      setClock(current)
      if (!actionOpen) setNow(current)
      timer = window.setTimeout(update, 60_000 - current.getTime() % 60_000)
    }
    update()
    document.addEventListener('visibilitychange', update)
    return () => { window.clearTimeout(timer); document.removeEventListener('visibilitychange', update) }
  }, [actionOpen])
  useEffect(() => {
    if (dialog === 'edit' && focusRequest) (draft.length ? nameRef.current : addRef.current)?.focus()
  }, [dialog, focusRequest, draft.length])
  useEffect(() => {
    if (dialog === 'choose' && focusBack) {
      editRef.current?.focus()
      setFocusBack(false)
    }
  }, [dialog, focusBack])
  const focusEditor = () => setFocusRequest(value => value + 1)

  const availableRooms = new Set(rooms.map(room => room.id.toLowerCase()))
  const roomsChanged = account && !!config?.periods.some(period => period.roomIds.some(id => !availableRooms.has(id.toLowerCase())))
  const recoveryBlocked = actionOpen || saving
  const refreshToday = <div role="alert" className="mb-3 text-sm text-danger">Classrooms changed. <Button variant="ghost" size="sm" className="min-h-11" disabled={recoveryBlocked} onClick={() => { if (!recoveryBlocked) window.location.reload() }}>Refresh Today</Button></div>

  const edit = () => {
    if (roomsChanged) return
    setDraft(config ? config.periods.map(item => ({ ...item, roomIds: [...item.roomIds], regular: { ...item.regular }, short: item.short && { ...item.short } })) : [blank()])
    setActive(0)
    setError('')
    setDialog('edit')
    focusEditor()
  }
  const open = () => {
    if (roomsChanged || !canOpen()) return
    setError('')
    if (config) { setChoice(effectiveSchedule(config, rooms, date)); setDialog('choose') }
    else edit()
  }
  const save = async () => {
    if (roomsChanged) return
    if (!draft.length) {
      const result = persist(null)
      const saved = typeof result === 'boolean' ? result : await result
      if (saved) setDialog(null)
      if (!account) setError(saved ? '' : 'Storage is unavailable. Changes last only until this page closes.')
      return
    }
    const today = formatInTimeZone(new Date(), 'America/Toronto', 'yyyy-MM-dd')
    const override = config?.override?.date !== today ? null : config?.override?.schedule === 'short' && !draft.some(period => period.short !== null) ? null : config?.override ?? null
    const parsed = validatePeriods({ periods: draft, override })
    if (!parsed.success) {
      setError('Give each period a short name, valid start and end times, and at least one classroom. Assign each classroom only once.')
      return
    }
    const result = persist(parsed.data)
    const saved = typeof result === 'boolean' ? result : await result
    if (!account) setError(saved ? '' : 'Storage is unavailable. Changes last only until this page closes.')
    if (saved) setDialog(null)
    setChoice(effectiveSchedule(parsed.data, rooms, date))
  }
  const staleDay = formatInTimeZone(now, 'America/Toronto', 'yyyy-MM-dd') !== date || staleApply
  const canApply = config ? hasEligiblePeriods(config.periods, rooms, choice) : false
  const apply = async () => {
    if (!config || !canApply || staleDay || roomsChanged) return
    const result = persist({ ...config, override: { date, schedule: choice } }, choice)
    const saved = typeof result === 'boolean' ? result : await result
    if (saved) setDialog(null)
    else if (!account) setError('Storage is unavailable. This choice lasts only until this page closes.')
  }
  const update = (index: number, patch: Partial<PeriodDraft>) => setDraft(items => items.map((item, i) => i === index ? { ...item, ...patch } : item))
  const currentDay = formatInTimeZone(clock, 'America/Toronto', 'yyyy-MM-dd') === date
  const currentGroups = config ? periodGroups(config, rooms, date, now) : []
  const heldGroups = useRef(currentGroups)
  if (!actionOpen) heldGroups.current = currentGroups
  const groups = actionOpen ? heldGroups.current : currentGroups
  const grouped = new Set(groups.flatMap(group => group.rooms.map(room => room.id)))
  const entryBlocked = saving || dialog !== null || roomsChanged || !loaded
  const canStartAction = () => !entryBlocked && canOpen()

  return <>
    <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
      <h1 className="text-base font-semibold text-text-default sm:text-xl">{new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Toronto', weekday: 'long', month: 'short', day: 'numeric' }).format(new Date(`${date}T12:00:00Z`))}</h1>
      <div className="flex flex-wrap items-center gap-1">{rooms.length > 0 && <Button variant="ghost" size="sm" className="min-h-11" onClick={open} disabled={!loaded || saving || roomsChanged || actionOpen}>{config ? <>{effectiveSchedule(config, rooms, date) === 'regular' ? 'Regular' : 'Short day'} <ChevronDown className="h-4 w-4" aria-hidden="true" /></> : 'Set periods'}</Button>}{viewControl}</div>
    </div>
    {roomsChanged && dialog === null && refreshToday}
    {account && !roomsChanged && (accountError === 'unavailable' || accountError === 'conflict') && dialog === null && <div role="alert" className="mb-3 text-sm text-danger">{accountError === 'conflict' ? 'Schedule changed on another device.' : 'Timetable unavailable.'} <Button variant="ghost" size="sm" className="min-h-11" disabled={recoveryBlocked} onClick={() => { if (!recoveryBlocked) void reload(true) }}>{accountError === 'conflict' ? 'Reload latest' : 'Retry'}</Button></div>}
    {error && dialog === null && <p role="alert" className="mb-3 text-sm text-danger">{error}</p>}
    <div className="space-y-3">
      {groups.map(group => {
        const live = liveEnabled && account && (!roomsChanged || actionOpen) && group.indicator === 'Now'
        const hasLive = liveEnabled && account && (!roomsChanged || actionOpen) && groups.some(item => item.indicator === 'Now')
        const unknownClassDay = config?.periods[group.index]?.roomIds.some(id => rooms.some(room => room.id.toLowerCase() === id.toLowerCase() && room.classDay === 'unknown')) ?? false
        const complete = !unknownClassDay && group.rooms.length > 0 && group.rooms.every(room => attendanceStates[room.id]?.complete)
        const pending = group.rooms.some(room => attendanceStates[room.id]?.pending)
        const split = live && attendanceOpen && group.rooms.length > 1
        const labels = split ? attendanceLabels(group.name, group.rooms) : undefined
        const cards = live ? group.rooms.map((room, index) => (
          <TeacherTodayAttendance
            key={`${userId}:${date}:${room.id}`}
            roomId={room.id}
            title={room.title}
            date={date}
            userId={userId}
            open={attendanceOpen}
            split={split}
            disabled={editingRoom !== null || (!attendanceOpen && !pending && (entryBlocked || !currentDay || unknownClassDay))}
            onOpen={() => {
              if (!unknownClassDay && canStartAction() && formatInTimeZone(new Date(), 'America/Toronto', 'yyyy-MM-dd') === date) setAttendanceOpen(true)
            }}
            onState={onAttendanceState}
          >
            {(summary, panel, columns) => renderRoom(room, {
              columns,
              splitLabel: labels?.[index],
              summary,
              panel,
              open: attendanceOpen,
              lesson: room.lesson && room.tabs.includes('calendar') && !room.unavailable.includes('plans')
                ? link => (
                  <TeacherTodayLesson
                    userId={userId}
                    roomId={room.id}
                    title={room.title}
                    date={date}
                    editing={editingRoom === room.id}
                    disabled={attendanceOpen || pending || (editingRoom !== room.id && (entryBlocked || !currentDay || unknownClassDay || editingRoom !== null))}
                    onEditingChange={editing => { if (!editing || (!unknownClassDay && canStartAction())) setEditingRoom(editing ? room.id : null) }}
                  >
                    {link}
                  </TeacherTodayLesson>
                )
                : undefined,
            })}
          </TeacherTodayAttendance>
        )) : group.rooms.map(room => renderRoom(room))
        if (hasLive && group.status === 'upcoming') return <details key={group.index} className="group classroom-theme classroom-theme-card rounded-card bg-surface px-3 shadow-elevated" data-classroom-theme-color={group.rooms[0].theme} style={getClassroomThemeStyle(group.rooms[0].theme)}>
          <summary className="flex min-h-11 cursor-pointer items-center gap-2 rounded-md py-2 text-sm text-text-default focus-visible:outline focus-visible:outline-2 focus-visible:outline-primary">
            <span className="flex min-w-0 flex-1 flex-wrap items-baseline gap-x-3">
              <span className="font-semibold">{group.rooms.length === 1 ? group.rooms[0].title : group.name}</span>
              {group.rooms.length === 1 && <span className="sr-only">{group.name}</span>}
              <span className="text-text-muted">{formatPeriodRange(group.times.start, group.times.end)}</span>
              {group.rooms.length === 1 && group.rooms[0].lesson && <span className="flex basis-full items-start gap-2 sm:basis-auto">
                <BookOpen className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
                <span className="min-w-0 break-words">{group.rooms[0].lesson}</span>
              </span>}
            </span>
            <ChevronRight className="h-4 w-4 shrink-0 transition-transform group-open:rotate-90" aria-hidden="true" />
          </summary>
          <div className="space-y-2 pb-2">{cards}</div>
        </details>
        return <section key={group.index} aria-label={group.name} className={`space-y-2 rounded-card bg-surface-2 p-2 sm:p-3 ${split ? '-mx-3 sm:mx-0' : ''}`}>
          <div className={split
            ? 'sticky top-12 z-local-menu flex h-12 items-center gap-1 bg-surface-2 sm:gap-2'
            : `flex flex-wrap justify-between gap-2 px-1 ${live ? 'items-start' : 'items-center'}`}>
            {labels ? (
              <TeacherTodayAttendanceNav labels={labels} name={group.name} rooms={group.rooms} states={attendanceStates} />
            ) : <h2 className={`flex flex-wrap items-baseline gap-x-2 gap-y-1 text-sm font-semibold text-text-default ${live ? 'min-w-0 flex-1' : ''}`}>
              <span className="min-w-0 break-words">{group.name}</span>
              {live && <span className="rounded-full bg-primary/10 px-2 py-0.5 text-xs text-primary">Now</span>}
              <span className={`${live ? 'basis-full sm:basis-auto' : ''} font-normal text-text-muted`}>{formatPeriodRange(group.times.start, group.times.end)}</span>
              {!live && group.indicator && <span className="text-xs text-primary">{group.indicator}</span>}
            </h2>}
            {live && <Button
              variant={complete && !attendanceOpen ? 'secondary' : 'primary'}
              size="sm"
              className={`ml-auto min-h-11 shrink-0 ${split ? 'gap-1 px-1 sm:gap-2 sm:px-3' : ''}`}
              disabled={editingRoom !== null || (pending && !attendanceOpen) || (!attendanceOpen && (entryBlocked || !currentDay || unknownClassDay))}
              onClick={() => setAttendanceOpen(value => value ? false : !unknownClassDay && canStartAction() && formatInTimeZone(new Date(), 'America/Toronto', 'yyyy-MM-dd') === date)}
            >
              {attendanceOpen || complete ? <Check className="h-4 w-4" aria-hidden="true" /> : <ClipboardCheck className="h-4 w-4" aria-hidden="true" />}
              {attendanceOpen ? 'Done' : 'Attendance'}
            </Button>}
          </div>
          {cards}
        </section>
      })}
      {rooms.filter(room => !grouped.has(room.id)).map(room => renderRoom(room))}
    </div>
    <TeacherScheduleDialog
      isOpen={dialog !== null}
      busy={saving}
      onClose={() => { setDialog(null); setError(''); clearSaveError() }}
      title={dialog === 'edit' ? 'Edit periods' : 'Teaching periods'}
      context={dialog === 'choose' ? `${formatInTimeZone(`${date}T12:00:00Z`, 'America/Toronto', 'EEE, MMM d')} · All scheduled classes` : undefined}
      footer={<>
        {roomsChanged && refreshToday}
        {account && !roomsChanged && accountError === 'conflict' && <div role="alert" className="flex flex-wrap items-center justify-between gap-x-2 text-sm text-danger"><span>Schedule changed on another device.</span><Button variant="ghost" size="sm" className="min-h-11" disabled={recoveryBlocked} onClick={async () => { if (!recoveryBlocked && await reload(true)) { setDraft([]); setError(''); setDialog(null) } }}>Reload latest</Button></div>}
        {account && !roomsChanged && accountError === 'save' && <p role="alert" className="self-center text-sm text-danger">Could not save. Try again.</p>}
        {dialog === 'choose' && config && <Button ref={editRef} variant="ghost" size="sm" className="mr-auto min-h-11 gap-1 px-0 sm:gap-2 sm:px-1" disabled={saving || roomsChanged} onClick={edit}>
          <Settings2 aria-hidden="true" className="h-4 w-4" />Edit periods
        </Button>}
        {accountError !== 'conflict' && dialog === 'edit' && config && <Button variant="secondary" size="sm" className="min-h-11" disabled={saving} onClick={() => { setDialog('choose'); setError(''); clearSaveError(); setFocusBack(true) }}>Back</Button>}
        {accountError !== 'conflict' && <Button size="sm" className="min-h-11" disabled={saving || roomsChanged || (dialog === 'choose' && (!canApply || staleDay))} onClick={dialog === 'edit' ? save : apply}>{dialog === 'edit' ? 'Save periods' : 'Apply for today'}</Button>}
      </>}
    >
      <fieldset disabled={saving || roomsChanged} className="min-w-0 space-y-3">
        {dialog === 'choose' && config && <>
          <SegmentedControl ariaLabel="Schedule" className="grid w-full grid-cols-2" value={choice} onChange={setChoice} options={[
            { value: 'regular', label: 'Regular', className: 'w-full text-sm' },
            { value: 'short', label: 'Short day', className: 'w-full text-sm' },
          ]} />
          {staleDay && <p role="status" className="text-sm text-text-muted">The day has changed. Close to refresh.</p>}
          {!canApply && <p className="text-sm text-text-muted">No periods with {choice === 'short' ? 'short day' : 'regular'} hours meet today.</p>}
          <ul className="divide-y divide-border text-sm">{config.periods.map((item, i) => {
            const titles = item.roomIds.flatMap(id => rooms.filter(room => room.id.toLowerCase() === id.toLowerCase()).map(room => room.title))
            if (!titles.length) return null
            const hours = item[choice]
            return <li key={i} className="min-w-0 py-3 first:pt-0 last:pb-0"><div className="flex flex-wrap justify-between gap-x-3"><span className="min-w-0 break-words font-medium text-text-default">{item.name}</span><span className="font-medium tabular-nums text-text-default">{hours ? formatPeriodRange(hours.start, hours.end) : 'Hours not set'}</span></div><p className="break-words text-text-muted">{titles.join(', ')}</p></li>
          })}</ul>
          <p className="text-sm text-text-muted">Attendance hours stay the same.</p>
        </>}
        {dialog === 'edit' && <>
          {!account && <p className="text-sm text-text-muted">On this device</p>}
          {draft.map((item, i) => <div key={i} className="min-w-0 rounded-card border border-border p-3">
            {active !== i ? <button type="button" className="flex min-h-11 w-full flex-wrap items-center justify-between gap-x-3 text-left text-sm text-text-default" onClick={() => { setActive(i); focusEditor() }}><span className="min-w-0 break-words font-medium">{item.name || 'New period'}</span><span className="text-text-muted">{item.regular.start && item.regular.end ? formatPeriodRange(item.regular.start, item.regular.end) : 'Hours not set'}</span></button> : <div className="min-w-0 space-y-3">
              <FormField label="Period name"><Input ref={nameRef} value={item.name} placeholder="Period 3" maxLength={30} onChange={event => update(i, { name: event.target.value })} /></FormField>
              <div className="grid min-w-0 grid-cols-[repeat(auto-fit,minmax(min(100%,8.25rem),1fr))] gap-2">
                <FormField label="Start"><Input className="min-w-0 max-w-full" type="time" value={item.regular.start} onChange={event => update(i, { regular: { ...item.regular, start: event.target.value } })} /></FormField>
                <FormField label="End"><Input className="min-w-0 max-w-full" type="time" value={item.regular.end} onChange={event => update(i, { regular: { ...item.regular, end: event.target.value } })} /></FormField>
              </div>
              <fieldset><legend className="text-sm font-medium text-text-default">Classrooms</legend>{rooms.filter(room => item.roomIds.includes(room.id) || !draft.some((other, j) => j !== i && other.roomIds.includes(room.id))).map(room => <label key={room.id} className="flex min-h-11 items-center gap-2 text-sm text-text-default"><input type="checkbox" checked={item.roomIds.includes(room.id)} onChange={event => update(i, { roomIds: event.target.checked ? [...item.roomIds, room.id] : item.roomIds.filter(id => id !== room.id) })} /><span className="min-w-0 break-words">{room.title}</span></label>)}</fieldset>
              <label className="flex min-h-11 items-center gap-2 text-sm text-text-default"><input type="checkbox" checked={item.short !== null} onChange={event => update(i, { short: event.target.checked ? { start: '', end: '' } : null })} />Set short day hours</label>
              {item.short && <div className="grid min-w-0 grid-cols-[repeat(auto-fit,minmax(min(100%,8.25rem),1fr))] gap-2">
                <FormField label="Short day start"><Input className="min-w-0 max-w-full" type="time" value={item.short.start} onChange={event => update(i, { short: { ...item.short!, start: event.target.value } })} /></FormField>
                <FormField label="Short day end"><Input className="min-w-0 max-w-full" type="time" value={item.short.end} onChange={event => update(i, { short: { ...item.short!, end: event.target.value } })} /></FormField>
              </div>}
              <Button variant="ghost" size="sm" className="min-h-11" onClick={() => { setDraft(items => items.filter((_, j) => i !== j)); setActive(Math.max(0, i - 1)); focusEditor() }}>Remove period</Button>
            </div>}
          </div>)}
          <Button ref={addRef} variant="secondary" size="sm" className="min-h-11" onClick={() => { setActive(draft.length); setDraft(items => [...items, blank()]); focusEditor() }}>Add period</Button>
        </>}
        {error && <p role="alert" className="text-sm text-danger">{error}</p>}
      </fieldset>
    </TeacherScheduleDialog>
  </>
}
