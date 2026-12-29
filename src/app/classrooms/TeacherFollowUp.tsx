'use client'

import { useEffect, useId, useMemo, useRef, useState } from 'react'
import { formatInTimeZone } from 'date-fns-tz'
import { Button, ConfirmDialog, DialogPanel } from '@/ui'
import { followUpRequest, loadFollowUpDetails, loadFollowUpSummary, prepareFollowUp } from '@/lib/teacher-follow-up-client'
import { groupFollowUpStudents, selectNotRecentlyContacted, type FollowUpDetails, type FollowUpPrepared, type FollowUpReason, type FollowUpSummary } from '@/lib/teacher-follow-up'
import type { FollowUpDraftPayload, FollowUpSelection } from '@/lib/validations/teacher-follow-up'

type Draft = { id: string; revision: string; payload: FollowUpDraftPayload; removedCount: number; stale?: boolean }
type Saved = { id: string; revision: string }
const reasons: Array<{value: FollowUpReason | null; label: string}> = [{value:null,label:'All'}, {value:'missing',label:'Missing work'}, {value:'missed',label:'Missed tests'}, {value:'below60',label:'Below 60%'}]
const control = 'min-h-11 rounded-control border border-border bg-surface px-3 text-text-default'
const date = (value: string) => { const d = new Date(value); return Number.isFinite(d.getTime()) ? formatInTimeZone(d, 'America/Toronto', 'MMM d, yyyy') : 'Date unavailable' }
const name = (row: FollowUpDetails['enrollments'][number]) => [row.firstName, row.lastName].filter(Boolean).join(' ') || 'Student'
const message = (error: unknown) => error instanceof Error ? `${error.message}. Please retry or refresh the list.` : 'Something went wrong. Please retry.'

export function TeacherFollowUp({ userId, initialClassroomId, onClose, onChanged }: { userId: string; initialClassroomId?: string; onClose: () => void; onChanged?: () => void }) {
  const titleId = useId()
  const alive = useRef(true)
  const operation = useRef(0)
  const pending = useRef(false)
  const [recipientCount, setRecipientCount] = useState<number | null>(null)
  const [closeDialog, setCloseDialog] = useState(false)
  const [details, setDetails] = useState<FollowUpDetails | null>(null)
  const [summary, setSummary] = useState<FollowUpSummary | null>(null)
  const [room, setRoom] = useState<string | null>(initialClassroomId ?? null)
  const [reason, setReason] = useState<FollowUpReason | null>(null)
  const [selected, setSelected] = useState<string[]>([])
  const [detail, setDetail] = useState<string | null>(null)
  const [payload, setPayload] = useState<FollowUpDraftPayload | null>(null)
  const [saved, setSaved] = useState<Saved | null>(null)
  const [dirty, setDirty] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [confirm, setConfirm] = useState<'close' | 'mark' | 'delete' | null>(null)
  const [batch, setBatch] = useState<string | null>(null)
  const [fallback, setFallback] = useState('')
  useEffect(() => { alive.current = true; return () => { alive.current = false; operation.current++; pending.current = false } }, [])
  const run = async (action: () => Promise<void>) => {
    if (pending.current) return
    pending.current = true
    const token = ++operation.current; setBusy(true); setError(''); setFallback('')
    try { await action() } catch (e) { if (alive.current && token === operation.current) setError(message(e)) }
    finally { if (alive.current && token === operation.current) { pending.current = false; setBusy(false) } }
  }
  const refresh = async () => { const [d, s] = await Promise.all([loadFollowUpDetails(userId), loadFollowUpSummary(userId)]); if (alive.current) { setDetails(d); setSummary(s) } }
  useEffect(() => { void run(refresh) }, [userId]) // mounted per actor
  const enrollments = details?.enrollments ?? []
  const mapped = useMemo(() => enrollments.map(e => ({...e, lastContactAt: e.lastContact?.contacted_at ?? null})), [enrollments])
  const grouped = useMemo(() => groupFollowUpStudents(mapped, room, reason), [mapped, room, reason])
  const counts = (r: FollowUpReason | null, classroom = room) => groupFollowUpStudents(mapped, classroom, r).length
  const roomTitle = (id: string) => details?.classrooms?.find(c => c.id === id)?.title ?? 'Classroom'
  const rowsFor = (student: string) => enrollments.filter(e => e.studentId === student && (!room || e.classroomId === room) && e.reasons.length && (!reason || e.reasons.includes(reason)))
  const close = () => { if (busy) return; if (dirty) { setCloseDialog(true); setConfirm('close') } else onClose() }
  const begin = (selection: FollowUpSelection, personalized: boolean) => run(async () => {
    const prepared = await prepareFollowUp(userId, selection)
    if (!alive.current) return
    setRecipientCount(prepared.addresses.length)
    setPayload({ selection, targets: prepared.targets, personalized, subject: 'A reminder about your schoolwork', body: personalized ? 'Hello,\n\nI am writing to follow up on your progress. Please review your outstanding work and contact me if you need support.\n\nThank you.' : 'Hello,\n\nPlease review your outstanding schoolwork and contact your teacher if you need support.\n\nThank you.' })
    setSaved(null); setDirty(true); setDetail(null); setNotice(''); setBatch(null)
  })
  const verify = async (p: FollowUpDraftPayload): Promise<FollowUpPrepared> => {
    const current = await prepareFollowUp(userId, p.selection)
    if (current.targets.length !== p.targets.length || current.targets.some(t => !p.targets.some(old => old.enrollmentId === t.enrollmentId && old.binding === t.binding))) throw new Error('Recipients changed; return to the list and prepare a new email')
    if (!current.addresses.length) throw new Error('No recipients are available')
    return current
  }
  const save = async (p: FollowUpDraftPayload) => {
    await verify(p)
    const result = await followUpRequest<Saved>(userId, {action:'save', id:saved?.id ?? null, revision:saved?.revision ?? null, payload:p})
    if (alive.current) { setSaved(result); setDirty(false); setNotice('Saved for school.'); onChanged?.() }
    return result
  }
  const copy = (kind: 'addresses' | 'subject' | 'body') => run(async () => {
    if (!payload) return
    // Never expose addresses until the current bindings have been checked.
    const text = kind === 'addresses' ? (await verify(payload)).addresses.join('; ') : payload[kind]
    if (!alive.current) return
    try { await navigator.clipboard.writeText(text); if (alive.current) setNotice('Copied.') }
    catch { if (alive.current) { setFallback(text); setError('Clipboard unavailable. Select the text below and copy it.') } }
  })
  const openDraft = (id: string) => run(async () => {
    const result = await followUpRequest<Draft>(userId, {action:'open', id})
    if (!alive.current) return
    const prepared = await prepareFollowUp(userId, result.payload.selection)
    if (!alive.current) return
    if (prepared.targets.length !== result.payload.targets.length || prepared.targets.some(t => !result.payload.targets.some(old => old.enrollmentId === t.enrollmentId && old.binding === t.binding))) throw new Error('Recipients changed; reopen the draft')
    setRecipientCount(prepared.addresses.length)
    setPayload(result.payload); setSaved({id:result.id, revision:result.revision}); setDirty(Boolean(result.stale)); setDetail(null)
    setNotice(result.removedCount ? `${result.removedCount} resolved or unavailable recipient(s) removed.` : result.stale ? 'Some recipients are no longer eligible and were removed.' : 'Draft opened.')
  })
  const mark = () => { setConfirm(null); void run(async () => {
    if (!payload) return
    const current = dirty || !saved ? await save(payload) : saved
    const result = await followUpRequest<{batchId:string}>(userId, {action:'mark', id:current.id, revision:current.revision})
    if (!alive.current) return
    setBatch(result.batchId); setPayload(null); setDirty(false); setSaved(null); setSelected([])
    try { await followUpRequest(userId, {action:'delete', id:current.id, revision:current.revision}); if (alive.current) setNotice('Contact recorded.'); }
    catch { if (alive.current) setNotice('Contact recorded, but the saved draft could not be deleted. Delete it from saved emails.') }
    await refresh(); onChanged?.()
  }) }
  const remove = () => { setConfirm(null); void run(async () => { if (!saved) return; await followUpRequest(userId, {action:'delete', id:saved.id, revision:saved.revision}); if (!alive.current) return; setPayload(null); setSaved(null); setDirty(false); setNotice('Draft deleted.'); await refresh(); onChanged?.() }) }
  const change = (patch: Partial<FollowUpDraftPayload>) => { setPayload(p => p && ({...p,...patch})); setDirty(true); setNotice('') }
  return <>
    <DialogPanel isOpen onClose={close} ariaLabelledBy={titleId} maxWidth="max-w-3xl" closeDisabled={busy}>
      <div className="flex min-h-11 flex-wrap items-center gap-3 pr-12"><h2 id={titleId} className="text-lg font-semibold">Follow up</h2>{!payload && !detail && <label className="ml-auto"><span className="sr-only">Classroom</span><select disabled={busy} className={control} value={room ?? ''} onChange={e => {setRoom(e.target.value || null); setSelected([])}}><option value="">All classrooms ({counts(null, null)})</option>{details?.classrooms?.map(c => <option key={c.id} value={c.id}>{c.title} ({counts(null,c.id)})</option>)}</select></label>}</div>
      <div className="min-h-0 flex-1 overflow-y-auto py-3">
        {error && <p role="alert" className="mb-3 text-sm text-danger">{error} {!details && <button className="underline" onClick={() => void run(refresh)}>Retry</button>}</p>}
        {notice && <p role="status" className="mb-3 text-sm text-text-muted">{notice}</p>}
        {fallback && <label className="block text-sm">Copy manually<textarea readOnly value={fallback} className={`${control} w-full`} rows={3} onFocus={e => e.currentTarget.select()} /></label>}
        {busy && <p role="status" className="text-sm text-text-muted">Working…</p>}
        {!payload && !detail && details && <>
          <div className="flex flex-wrap gap-1" aria-label="Reasons">{reasons.map(r => <button key={r.label} type="button" disabled={busy} aria-pressed={reason === r.value} className={`${control} ${reason === r.value ? 'bg-surface-selected font-semibold' : ''}`} onClick={() => {setReason(r.value); setSelected([])}}>{r.label} ({counts(r.value)})</button>)}</div>
          {summary?.drafts.length ? <details className="mt-3"><summary className="min-h-11 cursor-pointer py-3">Saved emails ({summary.drafts.length})</summary>{summary.drafts.map(d => <div key={d.id} className="flex gap-2"><button className={`${control} mb-1 flex-1 text-left`} onClick={() => openDraft(d.id)} disabled={busy}>Open saved email · {date(d.updatedAt)}{d.stale ? ' · review needed' : ''}</button><button className={control} disabled={busy} onClick={() => {setSaved({id:d.id,revision:d.revision}); setConfirm('delete')}}>Delete</button></div>)}</details> : null}
          <label className="flex min-h-11 items-center gap-2 text-sm"><input disabled={busy} type="checkbox" checked={grouped.length > 0 && selectNotRecentlyContacted(grouped, Date.now()).length > 0 && selectNotRecentlyContacted(grouped, Date.now()).every(id => selected.includes(id))} onChange={e => setSelected(e.target.checked ? selectNotRecentlyContacted(grouped, Date.now()) : [])} /> Select all except contacted in last 7 days</label>
          {grouped.length === 0 && <p className="py-4 text-text-muted">No students need follow up in this view.</p>}
          <div className="divide-y divide-border">{grouped.map(student => { const rows = rowsFor(student.studentId); const first = rows[0]; return <div key={student.studentId} className="flex items-center gap-2 py-1"><input aria-label={`Select ${name(first)}`} type="checkbox" disabled={busy} className="h-5 w-5" checked={selected.includes(student.studentId)} onChange={e => setSelected(e.target.checked ? [...selected,student.studentId] : selected.filter(id => id !== student.studentId))}/><button disabled={busy} className="min-h-11 flex-1 rounded-control p-2 text-left hover:bg-surface-hover" onClick={() => setDetail(student.studentId)}><span className="font-medium">{name(first)}</span><span className="block text-sm text-text-muted">{!room && `${[...new Set(rows.map(r => roomTitle(r.classroomId)))].join(', ')} · `}{student.reasons.map(r => reasons.find(x => x.value === r)?.label).join(', ')}{rows.some(r => r.lastContact) && ` · Last contacted ${date(rows.map(r => r.lastContact?.contacted_at).filter((x): x is string => !!x).sort().at(-1)!)}`}</span></button></div> })}</div>
        </>}
        {!payload && detail && <><button className={control} onClick={() => setDetail(null)}>Back</button>{rowsFor(detail).map(row => <section key={row.enrollmentId} className="border-b border-border py-3"><h3 className="font-semibold">{name(row)} · {roomTitle(row.classroomId)}</h3>{row.missing.map(item => <p key={item.id}>Missing: {item.title} · Due {date(item.due_at)}</p>)}{row.missed.map(item => <p key={item.id}>Missed test: {item.title}</p>)}<p>Grade: {row.finalPercent == null ? 'Unavailable' : `${row.finalPercent}%`}</p>{row.lastContact && <p>Last contacted {date(row.lastContact.contacted_at)} · {row.lastContact.audience}</p>}<div className="flex flex-wrap gap-2 py-2">{(['student','guardian'] as const).map(audience => <Button key={audience} variant="secondary" disabled={busy || (audience === 'guardian' && !row.guardianAvailable)} onClick={() => begin({enrollmentIds:[row.enrollmentId], classroomId:row.classroomId, reason, audience}, true)}>Email {audience}</Button>)}</div>{!row.guardianAvailable && <p className="text-sm text-text-muted">Guardian address unavailable or ambiguous. Review it in Roster.</p>}</section>)}</>}
        {payload && <><button className={control} onClick={() => { if (dirty) {setCloseDialog(false); setConfirm('close')} else {setPayload(null); setSaved(null)} }}>Back</button><p className="my-3 text-sm text-text-muted">{payload.personalized ? `Individual ${payload.selection.audience} email` : `Group reminder · ${recipientCount ?? '—'} unique addresses`}. Copy into your email app; Pika does not send email.</p>{!payload.personalized && <details><summary className="min-h-11 cursor-pointer py-3">Review recipients</summary>{payload.selection.enrollmentIds.map(id => {const row = enrollments.find(e => e.enrollmentId === id); return row ? <p key={id}>{name(row)} · {roomTitle(row.classroomId)}</p> : null})}</details>}<div className="space-y-3"><Button variant="secondary" disabled={busy} onClick={() => copy('addresses')}>{payload.personalized ? 'Copy address' : 'Copy BCC'}</Button><label className="block text-sm font-medium">Subject<input disabled={busy} className={`${control} mt-1 w-full`} value={payload.subject} maxLength={500} onChange={e => change({subject:e.target.value})}/></label><Button variant="secondary" disabled={busy} onClick={() => copy('subject')}>Copy subject</Button><label className="block text-sm font-medium">Message<textarea disabled={busy} className={`${control} mt-1 w-full py-2`} rows={8} value={payload.body} maxLength={30000} onChange={e => change({body:e.target.value})}/></label><Button variant="secondary" disabled={busy} onClick={() => copy('body')}>Copy message</Button></div></>}
      </div>
      <div className="flex flex-wrap items-center justify-end gap-2 border-t border-border pt-3">{batch && <Button variant="secondary" disabled={busy} onClick={() => void run(async () => { await followUpRequest(userId,{action:'undo',batchId:batch}); if (alive.current) {setBatch(null); setNotice('Contact undone.')} await refresh(); onChanged?.() })}>Undo contact</Button>}{payload ? <><Button variant="secondary" disabled={busy} onClick={() => void run(() => save(payload).then(() => undefined))}>Save for school</Button>{saved && <Button variant="secondary" disabled={busy} onClick={() => setConfirm('delete')}>Delete draft</Button>}<Button disabled={busy} onClick={() => setConfirm('mark')}>Mark contacted</Button></> : !detail && <><span className="text-sm text-text-muted">{selected.length} selected</span><Button disabled={!selected.length || busy} onClick={() => {const ids = grouped.filter(s => selected.includes(s.studentId)).flatMap(s => s.enrollments.map(e => e.enrollmentId)); if (ids.length) begin({enrollmentIds:ids, classroomId:room, reason, audience:'student'}, selected.length === 1 && ids.length === 1)}}>Prepare email</Button></>}</div>
    </DialogPanel>
    <ConfirmDialog isOpen={confirm !== null} title={confirm === 'mark' ? 'Mark contacted?' : confirm === 'delete' ? 'Delete saved email?' : 'Discard unsaved changes?'} description={confirm === 'mark' ? 'Confirm that you sent this email outside Pika. This records contact for the selected recipients.' : confirm === 'delete' ? 'This removes the saved email.' : 'Your unsaved changes will be lost.'} confirmLabel={confirm === 'mark' ? 'Yes, I sent it' : confirm === 'delete' ? 'Delete' : 'Discard'} onCancel={() => setConfirm(null)} onConfirm={() => {if (confirm === 'mark') mark(); else if (confirm === 'delete') remove(); else {setConfirm(null); setDirty(false); if (closeDialog) onClose(); else {setPayload(null); setSaved(null)}} }} />
  </>
}
