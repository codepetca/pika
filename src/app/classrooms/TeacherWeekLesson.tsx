'use client'

import { useEffect, useId, useRef, useState } from 'react'
import { AutoGrowingTextarea } from '@/components/assessment/AutoGrowingTextarea'
import { LessonConflict } from '@/lib/teacher-today-lesson'
import { readWeekLesson, saveWeekLesson } from '@/lib/teacher-week-lesson'
import type { TeacherWeekDay, TeacherWeekRoom } from '@/lib/teacher-week'
import { Button, DialogPanel, FormField } from '@/ui'
import type { LessonShareOffer } from '@/lib/lesson-sharing-client'

type Source = Awaited<ReturnType<typeof readWeekLesson>>

export function TeacherWeekLesson({ userId, room, day, onClose }: { userId: string; room: TeacherWeekRoom; day: TeacherWeekDay; onClose: (saved: boolean, offer?: LessonShareOffer | null) => void }) {
  const titleId = useId()
  const [source, setSource] = useState<Source>(null)
  const [loaded, setLoaded] = useState(false)
  const [draft, setDraft] = useState('')
  const [busy, setBusy] = useState(true)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')
  const [conflict, setConflict] = useState(false)
  const generation = useRef(0)
  const pending = useRef(false)
  const identity = `${userId}:${room.id}:${day.date}`
  const currentIdentity = useRef(identity)
  currentIdentity.current = identity

  useEffect(() => {
    const current = ++generation.current
    pending.current = true
    setBusy(true); setLoaded(false); setSource(null); setDraft(''); setError(''); setConflict(false)
    readWeekLesson(room.id, day.date, day.lesson !== null).then(plan => {
      if (generation.current === current) { setSource(plan); setDraft(plan?.markdown ?? ''); setLoaded(true) }
    }).catch(err => {
      if (generation.current === current) { setError(err instanceof Error ? err.message : 'Could not load the lesson'); setConflict(err instanceof LessonConflict) }
    }).finally(() => { if (generation.current === current) { pending.current = false; setBusy(false) } })
    return () => { generation.current++ }
  }, [userId, room.id, day.date, day.lesson])

  async function reload() {
    if (pending.current) return
    const current = generation.current
    pending.current = true; setBusy(true); setError('')
    try {
      const plan = await readWeekLesson(room.id, day.date, !conflict && (day.lesson !== null || source !== null))
      if (generation.current === current && currentIdentity.current === identity) { setSource(plan); setDraft(plan?.markdown ?? ''); setLoaded(true); setConflict(false) }
    } catch (err) {
      if (generation.current === current && currentIdentity.current === identity) { setError(err instanceof Error ? err.message : 'Could not load the lesson'); if (err instanceof LessonConflict) setConflict(true) }
    } finally { if (generation.current === current && currentIdentity.current === identity) { pending.current = false; setBusy(false) } }
  }

  async function save() {
    if (pending.current || !loaded || conflict || !draft.trim()) return
    const current = generation.current
    pending.current = true; setBusy(true); setSaving(true); setError('')
    try {
      const offer = await saveWeekLesson(room.id, day.date, source, draft, userId)
      if (generation.current === current && currentIdentity.current === identity) {
        if (offer) onClose(true, offer)
        else onClose(true)
      }
    } catch (err) {
      if (generation.current === current && currentIdentity.current === identity) { setError(err instanceof Error ? err.message : 'Could not save the lesson'); if (err instanceof LessonConflict) setConflict(true) }
    } finally { if (generation.current === current && currentIdentity.current === identity) { pending.current = false; setBusy(false); setSaving(false) } }
  }

  const dateLabel = new Intl.DateTimeFormat('en-CA', { weekday: 'long', month: 'long', day: 'numeric', year: 'numeric', timeZone: 'UTC' }).format(new Date(`${day.date}T00:00:00Z`))
  return <DialogPanel isOpen onClose={() => onClose(false)} closeDisabled={saving} maxWidth="max-w-lg" ariaLabelledBy={titleId}>
    <h2 id={titleId} className="text-lg font-semibold text-text-default">{room.title} — {dateLabel}</h2>
    <div className="min-h-0 overflow-y-auto space-y-3 py-3">
      {busy && !loaded && <p role="status" className="text-sm text-text-muted">Loading lesson…</p>}
      {loaded && <FormField label="Lesson"><AutoGrowingTextarea autoFocus rows={4} value={draft} disabled={busy} onChange={event => setDraft(event.target.value)} className="max-h-64 min-h-11 w-full overflow-y-auto rounded-control border border-border-strong bg-surface px-3 py-2 text-sm leading-relaxed text-text-default focus-visible:outline focus-visible:outline-2 focus-visible:outline-primary" /></FormField>}
      {error && <p role="alert" className="text-sm text-danger">{error}</p>}
    </div>
    <div className="flex flex-wrap justify-end gap-2">
      <Button type="button" size="sm" className="min-h-11" variant="ghost" disabled={saving} onClick={() => onClose(false)}>Cancel</Button>
      {!busy && (!loaded || conflict) && <Button type="button" size="sm" className="min-h-11" variant="secondary" disabled={busy} onClick={reload}>{conflict ? 'Reload lesson' : 'Retry'}</Button>}
      <Button type="button" size="sm" className="min-h-11" disabled={busy || !loaded || conflict || !draft.trim()} onClick={save}>Save</Button>
    </div>
  </DialogPanel>
}
