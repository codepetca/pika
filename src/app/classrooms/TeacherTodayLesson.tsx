'use client'

import { useEffect, useRef, useState, type ReactNode } from 'react'
import { useRouter } from 'next/navigation'
import { formatInTimeZone } from 'date-fns-tz'
import { Pencil } from 'lucide-react'
import { Button, FormField, IconButton } from '@/ui'
import { AutoGrowingTextarea } from '@/components/assessment/AutoGrowingTextarea'
import { LessonConflict, readTodayLesson, saveTodayLesson } from '@/lib/teacher-today-lesson'

type Props = { userId: string; roomId: string; title: string; date: string; editing: boolean; disabled: boolean; onEditingChange: (editing: boolean) => void; children: ReactNode }

export function TeacherTodayLesson({ userId, roomId, title, date, editing, disabled, onEditingChange, children }: Props) {
  const router = useRouter()
  const [source, setSource] = useState<Awaited<ReturnType<typeof readTodayLesson>> | null>(null)
  const [sourceKey, setSourceKey] = useState('')
  const [draft, setDraft] = useState('')
  const [busy, setBusy] = useState(false)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')
  const [conflict, setConflict] = useState(false)
  const generation = useRef(0)
  const identity = useRef(`${roomId}:${date}`)
  identity.current = `${roomId}:${date}`

  useEffect(() => {
    if (!editing || (!saving && (!source || draft === source.markdown))) return
    const warn = (event: BeforeUnloadEvent) => {
      event.preventDefault()
      event.returnValue = ''
    }
    window.addEventListener('beforeunload', warn)
    return () => window.removeEventListener('beforeunload', warn)
  }, [editing, saving, source, draft])

  useEffect(() => {
    const current = ++generation.current
    setSource(null); setSourceKey(''); setDraft(''); setError(''); setConflict(false); setBusy(false); setSaving(false)
    if (editing) {
      setBusy(true)
      readTodayLesson(roomId, date).then(plan => {
        if (generation.current === current) { setSource(plan); setSourceKey(`${roomId}:${date}`); setDraft(plan.markdown) }
      }).catch(err => { if (generation.current === current) setError(err instanceof Error ? err.message : 'Could not load the lesson. Try again.') })
        .finally(() => { if (generation.current === current) setBusy(false) })
    }
    return () => { if (generation.current === current) generation.current = current + 1 }
  }, [editing, roomId, date])

  async function reload() {
    const current = generation.current
    setBusy(true); setError('')
    try {
      const plan = await readTodayLesson(roomId, date)
      if (generation.current === current) { setSource(plan); setSourceKey(`${roomId}:${date}`); setDraft(plan.markdown); setConflict(false) }
    } catch (err) { if (generation.current === current) setError(err instanceof Error ? err.message : 'Could not load the lesson. Try again.') }
    finally { if (generation.current === current) setBusy(false) }
  }

  async function save() {
    if (!source || sourceKey !== `${roomId}:${date}` || busy || disabled || conflict) return
    if (formatInTimeZone(new Date(), 'America/Toronto', 'yyyy-MM-dd') !== date) {
      setError('The day has changed. Close the editor to refresh.')
      return
    }
    const current = generation.current
    const key = `${roomId}:${date}`
    setBusy(true); setSaving(true); setError('')
    try {
      await saveTodayLesson(roomId, date, source, draft, userId)
      if (generation.current === current && identity.current === key) { onEditingChange(false); router.refresh() }
    } catch (err) {
      if (generation.current === current && identity.current === key) {
        if (err instanceof LessonConflict) setConflict(true)
        setError(err instanceof Error ? err.message : 'Could not save the lesson')
      }
    } finally { if (generation.current === current && identity.current === key) { setBusy(false); setSaving(false) } }
  }

  if (!editing) return <div className="flex items-center">{children}<IconButton label={`Edit lesson for ${title}`} icon={Pencil} variant="ghost" disabled={disabled} onClick={() => onEditingChange(true)} /></div>
  return <div className="space-y-2 px-2 py-1">
    {busy && !source && <p role="status" className="text-sm text-text-muted">Loading lesson…</p>}
    {source && <FormField label={`Lesson for ${title}`} hideLabel collapseHiddenLabel><AutoGrowingTextarea autoFocus rows={4} value={draft} disabled={busy || disabled} onChange={event => setDraft(event.target.value)} className="max-h-64 min-h-11 w-full overflow-y-auto rounded-control border border-border-strong bg-surface px-3 py-2 text-sm leading-relaxed text-text-default focus-visible:outline focus-visible:outline-2 focus-visible:outline-primary" /></FormField>}
    {error && <p role="alert" className="text-sm text-danger">{error}</p>}
    <div className="flex flex-wrap items-center justify-end gap-2">
      <a className="mr-auto inline-flex min-h-11 items-center px-2 text-sm text-primary underline" href={`/classrooms/${encodeURIComponent(roomId)}?tab=calendar`}>Calendar</a>
      <Button type="button" size="sm" variant="ghost" disabled={busy} onClick={() => onEditingChange(false)}>Cancel</Button>
      {(!source || conflict) ? <Button type="button" size="sm" variant="secondary" disabled={busy || disabled} onClick={reload}>{conflict ? 'Reload lesson' : 'Retry'}</Button> : <Button type="button" size="sm" disabled={busy || disabled || !draft.trim()} onClick={save}>{error ? 'Retry' : 'Save'}</Button>}
    </div>
  </div>
}
