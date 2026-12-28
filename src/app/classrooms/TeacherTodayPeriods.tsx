'use client'

import { useEffect, useState, type ReactNode } from 'react'
import { ChevronDown } from 'lucide-react'
import { Button, DialogPanel, FormField, Input } from '@/ui'
import { formatPeriodRange, periodGroups, periodsKey, selectedSchedule, validatePeriods, type PeriodConfig, type PeriodDraft } from '@/lib/teacher-today-periods'
import type { TeacherTodayRoom } from '@/lib/server/teacher-today'

const blank = (): PeriodDraft => ({ name: '', roomIds: [], regular: { start: '', end: '' }, short: null })

export function TeacherTodayPeriods({ userId, date, rooms, renderRoom }: { userId: string; date: string; rooms: TeacherTodayRoom[]; renderRoom: (room: TeacherTodayRoom) => ReactNode }) {
  const [config, setConfig] = useState<PeriodConfig | null>(null)
  const [loaded, setLoaded] = useState(false)
  const [now, setNow] = useState(() => new Date())
  const [dialog, setDialog] = useState<'choose' | 'edit' | null>(null)
  const [draft, setDraft] = useState<PeriodDraft[]>([])
  const [choice, setChoice] = useState<'regular' | 'short'>('regular')
  const [error, setError] = useState('')
  useEffect(() => {
    setConfig(null)
    try {
      const raw = localStorage.getItem(periodsKey(userId))
      if (raw) { const parsed = validatePeriods(JSON.parse(raw)); if (parsed.success) setConfig(parsed.data) }
    } catch { /* The preview works for this session when storage is unavailable. */ }
    setLoaded(true)
  }, [userId])
  useEffect(() => {
    const update = () => setNow(new Date())
    const timer = window.setInterval(update, 60_000)
    document.addEventListener('visibilitychange', update)
    return () => { window.clearInterval(timer); document.removeEventListener('visibilitychange', update) }
  }, [])
  const persist = (value: PeriodConfig) => {
    setConfig(value)
    try { localStorage.setItem(periodsKey(userId), JSON.stringify(value)); return true } catch { return false }
  }
  const edit = () => {
    setDraft(config ? config.periods.map(item => ({ ...item, roomIds: [...item.roomIds], regular: { ...item.regular }, short: item.short && { ...item.short } })) : [blank()])
    setError(''); setDialog('edit')
  }
  const open = () => { setError(''); if (config) { setChoice(selectedSchedule(config, date)); setDialog('choose') } else edit() }
  const save = () => {
    const parsed = validatePeriods({ periods: draft, override: config?.override ?? null })
    if (!parsed.success) { setError('Give each period a short name, valid start and end times, and at least one classroom. Assign each classroom only once.'); return }
    const saved = persist(parsed.data)
    setError(saved ? '' : 'Storage is unavailable. Changes last only until this page closes.')
    setDialog(saved ? null : 'choose')
    setChoice(selectedSchedule(parsed.data, date))
  }
  const apply = () => {
    if (!config) return
    const saved = persist({ ...config, override: { date, schedule: choice } })
    if (saved) setDialog(null)
    else setError('Storage is unavailable. This choice lasts only until this page closes.')
  }
  const update = (index: number, patch: Partial<PeriodDraft>) => setDraft(items => items.map((item, i) => i === index ? { ...item, ...patch } : item))
  const groups = config ? periodGroups(config, rooms, date, now) : []
  const grouped = new Set(groups.flatMap(group => group.rooms.map(room => room.id)))
  return <>
    <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
      <h1 className="text-xl font-semibold text-text-default">{new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Toronto', weekday: 'long', month: 'short', day: 'numeric' }).format(new Date(`${date}T12:00:00Z`))}</h1>
      <Button variant="ghost" size="sm" onClick={open} disabled={!loaded}>{config ? <>{selectedSchedule(config, date) === 'regular' ? 'Regular' : 'Short day'} <ChevronDown className="h-4 w-4" aria-hidden="true" /></> : 'Set periods'}</Button>
    </div>
    <div className="space-y-3">
      {groups.map(group => <section key={group.index} aria-label={group.name} className="space-y-2 rounded-card bg-surface-2 p-2 sm:p-3">
        <h2 className="flex flex-wrap items-baseline gap-x-2 gap-y-1 px-1 text-sm font-semibold text-text-default"><span>{group.name}</span><span className="font-normal text-text-muted">{formatPeriodRange(group.times.start, group.times.end)}</span>{group.indicator && <span className="text-xs text-primary">{group.indicator}</span>}</h2>
        {group.rooms.map(renderRoom)}
      </section>)}
      {rooms.filter(room => !grouped.has(room.id)).map(renderRoom)}
    </div>
    <DialogPanel isOpen={dialog !== null} onClose={() => { setDialog(null); setError('') }} maxWidth="max-w-lg" ariaLabelledBy="today-periods-title">
      <h2 id="today-periods-title" className="text-lg font-semibold text-text-default">{dialog === 'edit' ? 'Edit periods' : 'Schedule for today'}</h2>
      <div className="min-h-0 flex-1 space-y-4 overflow-y-auto py-3">
        {dialog === 'choose' && config && <>
          <fieldset className="space-y-2"><legend className="sr-only">Schedule</legend>{(['regular', 'short'] as const).map(option => <label key={option} className="flex min-h-11 items-center gap-2 text-sm text-text-default"><input type="radio" name="today-schedule" checked={choice === option} onChange={() => setChoice(option)} />{option === 'regular' ? 'Regular' : 'Short day'}</label>)}</fieldset>
          <ul className="space-y-2 text-sm text-text-muted">{config.periods.map((item, i) => <li key={i}><span className="font-medium text-text-default">{item.name}</span> · {item[choice] ? formatPeriodRange(item[choice]!.start, item[choice]!.end) : 'Hours not set'}<br />{item.roomIds.map(id => rooms.find(room => room.id === id)?.title).filter(Boolean).join(', ')}</li>)}</ul>
          <Button variant="secondary" size="sm" onClick={edit}>Edit periods</Button>
        </>}
        {dialog === 'edit' && <><p className="text-sm text-text-muted">On this device</p>{draft.map((item, i) => <fieldset key={i} className="space-y-3 rounded-card border border-border p-3"><legend className="px-1 text-sm font-medium text-text-default">Period {i + 1}</legend>
          <FormField label="Period name"><Input value={item.name} maxLength={30} onChange={event => update(i, { name: event.target.value })} /></FormField>
          <div className="grid grid-cols-2 gap-2"><FormField label="Start"><Input type="time" value={item.regular.start} onChange={event => update(i, { regular: { ...item.regular, start: event.target.value } })} /></FormField><FormField label="End"><Input type="time" value={item.regular.end} onChange={event => update(i, { regular: { ...item.regular, end: event.target.value } })} /></FormField></div>
          <fieldset><legend className="text-sm font-medium text-text-default">Classrooms</legend>{rooms.map(room => <label key={room.id} className="flex min-h-11 items-center gap-2 text-sm text-text-default"><input type="checkbox" checked={item.roomIds.includes(room.id)} disabled={!item.roomIds.includes(room.id) && draft.some((other, j) => j !== i && other.roomIds.includes(room.id))} onChange={event => update(i, { roomIds: event.target.checked ? [...item.roomIds, room.id] : item.roomIds.filter(id => id !== room.id) })} /><span className="break-words">{room.title}</span></label>)}</fieldset>
          <label className="flex min-h-11 items-center gap-2 text-sm text-text-default"><input type="checkbox" checked={item.short !== null} onChange={event => update(i, { short: event.target.checked ? { start: '', end: '' } : null })} />Set short day hours</label>
          {item.short && <div className="grid grid-cols-2 gap-2"><FormField label="Short day start"><Input type="time" value={item.short.start} onChange={event => update(i, { short: { ...item.short!, start: event.target.value } })} /></FormField><FormField label="Short day end"><Input type="time" value={item.short.end} onChange={event => update(i, { short: { ...item.short!, end: event.target.value } })} /></FormField></div>}
          <Button variant="ghost" size="sm" onClick={() => setDraft(items => items.filter((_, j) => i !== j))}>Remove period</Button>
        </fieldset>)}<Button variant="secondary" size="sm" onClick={() => setDraft(items => [...items, blank()])}>Add period</Button></>}
        {error && <p role="alert" className="text-sm text-danger">{error}</p>}
      </div>
      <div className="flex flex-wrap justify-end gap-2 pt-2"><Button variant="secondary" size="sm" onClick={() => { setDialog(dialog === 'edit' && config ? 'choose' : null); setError('') }}>{dialog === 'edit' && config ? 'Back' : 'Cancel'}</Button><Button size="sm" onClick={dialog === 'edit' ? save : apply}>{dialog === 'edit' ? 'Save periods' : 'Apply for today'}</Button></div>
    </DialogPanel>
  </>
}
