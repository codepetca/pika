'use client'

import { useCallback, useEffect, useId, useMemo, useRef, useState } from 'react'
import { ArrowLeft, Bookmark, Mail } from 'lucide-react'
import { TeacherFollowUpList, FollowUpFilters } from './TeacherFollowUpList'
import { TeacherFollowUpDetail } from './TeacherFollowUpDetail'
import { TeacherFollowUpEmail, emailTemplate, followUpDate, followUpName } from './TeacherFollowUpEmail'
import { Button, ConfirmDialog, DialogPanel } from '@/ui'
import { followUpRequest, loadFollowUpDetails, loadFollowUpSummary, prepareFollowUp } from '@/lib/teacher-follow-up-client'
import { groupFollowUpStudents, type FollowUpDetails, type FollowUpPrepared, type FollowUpReason, type FollowUpSummary } from '@/lib/teacher-follow-up'
import type { FollowUpDraftPayload, FollowUpSelection } from '@/lib/validations/teacher-follow-up'

type Draft = { id: string; revision: string; payload: FollowUpDraftPayload; removedCount: number; stale?: boolean }
type Saved = { id: string; revision: string }
const message = (error: unknown) => error instanceof Error ? `${error.message}. Please retry or refresh the list.` : 'Something went wrong. Please retry.'

export function TeacherFollowUp({ userId, initialClassroomId, onClose, onChanged, initialSummary, initialDraftId, showSavedInitially = false }: { userId: string; initialClassroomId?: string; onClose: () => void; onChanged?: () => void; initialSummary?: FollowUpSummary | null; initialDraftId?: string; showSavedInitially?: boolean }) {
  const titleId = useId()
  const alive = useRef(true)
  const operation = useRef(0)
  const pending = useRef(false)
  const [closeDialog, setCloseDialog] = useState(false)
  const [details, setDetails] = useState<FollowUpDetails | null>(null)
  const [summary, setSummary] = useState<FollowUpSummary | null>(initialSummary ?? null)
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
  const [addresses, setAddresses] = useState<string[]>([])
  const [showSaved, setShowSaved] = useState(showSavedInitially)
  const initialSummaryRef = useRef(initialSummary)
  useEffect(() => { alive.current = true; return () => { alive.current = false; pending.current = false } }, [])
  const run = useCallback(async (action: () => Promise<void>) => {
    if (pending.current) return
    pending.current = true
    const token = ++operation.current; setBusy(true); setError(''); setFallback('')
    try { await action() } catch (e) { if (alive.current && token === operation.current) setError(message(e)) }
    finally { if (alive.current && token === operation.current) { pending.current = false; setBusy(false) } }
  }, [])
  const refresh = async () => { const [d, s] = await Promise.all([loadFollowUpDetails(userId), loadFollowUpSummary(userId)]); if (alive.current) { setDetails(d); setSummary(s) } }
  useEffect(() => {
    let active = true
    const load = async () => {
      try {
        const [d, s] = await Promise.all([loadFollowUpDetails(userId), initialSummaryRef.current ? Promise.resolve(initialSummaryRef.current) : loadFollowUpSummary(userId)])
        if (active) { setDetails(d); setSummary(s) }
      } catch (e) { if (active) setError(message(e)) }
    }
    void load()
    return () => { active = false }
  }, [userId])
  useEffect(() => {
    if (!dirty) return
    const guard = (event: BeforeUnloadEvent) => { event.preventDefault(); event.returnValue = '' }
    const guardLink = (event: MouseEvent) => {
      const link = (event.target as Element | null)?.closest('a[href]')
      if (link && !window.confirm('Discard unsaved changes?')) { event.preventDefault(); event.stopPropagation() }
    }
    window.addEventListener('beforeunload', guard)
    document.addEventListener('click', guardLink, true)
    return () => { window.removeEventListener('beforeunload', guard); document.removeEventListener('click', guardLink, true) }
  }, [dirty])
  const enrollments = useMemo(() => details?.enrollments ?? [], [details])
  const mapped = useMemo(() => enrollments.map(e => ({...e, lastContactAt: e.lastContact?.contacted_at ?? null})), [enrollments])
  const grouped = useMemo(() => groupFollowUpStudents(mapped, room, reason), [mapped, room, reason])
  const counts = (r: FollowUpReason | null, classroom = room) => groupFollowUpStudents(mapped, classroom, r).length
  const roomTitle = (id: string) => details?.classrooms?.find(c => c.id === id)?.title ?? 'Classroom'
  const rowsFor = (student: string) => enrollments.filter(e => e.studentId === student && (!room || e.classroomId === room) && e.reasons.length && (!reason || e.reasons.includes(reason)))
  const close = () => { if (busy) return; if (dirty) { setCloseDialog(true); setConfirm('close') } else onClose() }
  const begin = (selection: FollowUpSelection, personalized: boolean) => run(async () => {
    const prepared = await prepareFollowUp(userId, selection)
    if (!alive.current) return
    setAddresses([...new Set(prepared.addresses)])
    setPayload({ selection, targets: prepared.targets, personalized, ...emailTemplate(selection, personalized) })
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
  const openDraft = useCallback((id: string) => run(async () => {
    const result = await followUpRequest<Draft>(userId, {action:'open', id})
    if (!alive.current) return
    const prepared = await prepareFollowUp(userId, result.payload.selection)
    if (!alive.current) return
    if (prepared.targets.length !== result.payload.targets.length || prepared.targets.some(t => !result.payload.targets.some(old => old.enrollmentId === t.enrollmentId && old.binding === t.binding))) throw new Error('Recipients changed; reopen the draft')
    setAddresses([...new Set(prepared.addresses)])
    setPayload(result.payload); setSaved({id:result.id, revision:result.revision}); setDirty(Boolean(result.stale)); setDetail(null)
    setNotice(result.removedCount ? `${result.removedCount} resolved or unavailable recipient(s) removed.` : result.stale ? 'Some recipients are no longer eligible and were removed.' : 'Draft opened.')
  }), [run, userId])
  useEffect(() => { if (initialDraftId) openDraft(initialDraftId) }, [initialDraftId, openDraft])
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
  const remove = () => { setConfirm(null); void run(async () => { if (!saved) return; await followUpRequest(userId, {action:'delete', id:saved.id, revision:saved.revision}); if (!alive.current) return; if (payload) setPayload(null); setSaved(null); setDirty(false); setNotice('Draft deleted.'); await refresh(); onChanged?.() }) }
  const change = (patch: Partial<FollowUpDraftPayload>) => { setPayload(p => p && ({...p,...patch})); setDirty(true); setNotice('') }
  const back = () => {
    setFallback(''); setError(''); setNotice('')
    if (payload) {
      if (dirty) { setCloseDialog(false); setConfirm('close') }
      else { setPayload(null); setSaved(null) }
    } else if (detail) setDetail(null)
    else setShowSaved(false)
  }
  const detailRows = detail ? rowsFor(detail) : []
  const title = payload ? `${payload.selection.audience === 'guardian' ? 'Guardian' : 'Student'} email` : detailRows[0] ? followUpName(detailRows[0]) : showSaved ? 'Saved emails' : 'Follow up'
  return <>
    <DialogPanel isOpen onClose={close} ariaLabelledBy={titleId} closeDisabled={busy}
      viewportPaddingClassName="p-2" className="!p-0 !max-w-lg !w-full !max-h-[calc(100dvh-1rem)]">
      <div className="flex h-14 shrink-0 items-center gap-1 pl-2 pr-14">
        {(payload || detail || showSaved) && <button type="button" aria-label="Back" disabled={busy} onClick={back} className="flex h-11 w-11 shrink-0 items-center justify-center rounded-control focus-visible:outline focus-visible:outline-2 focus-visible:outline-primary"><ArrowLeft className="h-5 w-5" /></button>}
        <h2 id={titleId} className="min-w-0 truncate pl-2 text-lg font-semibold">{title}</h2>
        {!payload && !detail && !showSaved && <label className="relative ml-auto min-w-0 max-w-[55%] flex-1 rounded-control focus-within:ring-2 focus-within:ring-primary"><span className="sr-only">Classroom</span><span aria-hidden="true" className="pointer-events-none absolute inset-0 flex items-center truncate rounded-control border border-border bg-surface px-2 pr-6 text-sm">{room ? roomTitle(room) : 'All classrooms'}</span><select disabled={busy} className="relative h-11 w-full cursor-pointer opacity-0" value={room ?? ''} onChange={event => { setRoom(event.target.value || null); setSelected([]) }}><option value="">All classrooms ({counts(null, null)})</option>{details?.classrooms?.map(c => <option key={c.id} value={c.id}>{c.title} ({counts(null, c.id)})</option>)}</select></label>}
      </div>
      {!payload && !detail && !showSaved && details && <FollowUpFilters reason={reason} counts={counts} busy={busy} onChange={value => { setReason(value); setSelected([]) }} />}
      <div className="min-h-0 flex-1 overflow-y-auto">
        {error && <p role="alert" className="px-3 py-2 text-sm text-danger">{error} {!details && <button className="underline" onClick={() => void run(refresh)}>Retry</button>}</p>}
        {notice && <p role="status" className="px-3 py-2 text-sm text-text-muted">{notice}</p>}
        {fallback && <label className="block px-3 text-sm">Copy manually<textarea readOnly value={fallback} className="w-full rounded-control border border-border bg-surface p-2" rows={3} onFocus={event => event.currentTarget.select()} /></label>}
        {busy && <p role="status" className="px-3 text-sm text-text-muted">Working…</p>}
        {!payload && !detail && !showSaved && details && <>
          {Boolean(summary?.drafts.length) && <button type="button" className="min-h-11 px-3 text-sm text-primary underline" onClick={() => setShowSaved(true)}>Saved emails ({summary?.drafts.length})</button>}
          <TeacherFollowUpList grouped={grouped} rowsFor={rowsFor} room={room} roomTitle={roomTitle} selected={selected} busy={busy} onSelect={setSelected} onDetail={setDetail} />
        </>}
        {showSaved && !payload && <div className="divide-y divide-border">{summary?.drafts.map(d => <div key={d.id} className="flex items-center gap-2 px-3"><button type="button" className="min-h-11 flex-1 text-left text-sm" disabled={busy} onClick={() => { setFallback(''); openDraft(d.id) }}>Open saved email · {followUpDate(d.updatedAt)}{d.stale ? ' · review needed' : ''}</button><button type="button" className="min-h-11 text-sm text-danger" disabled={busy} onClick={() => { setSaved({ id: d.id, revision: d.revision }); setConfirm('delete') }}>Delete</button></div>)}</div>}
        {!payload && detail && <TeacherFollowUpDetail rows={detailRows} roomTitle={roomTitle} reason={reason} busy={busy} onEmail={begin} />}
        {payload && <><TeacherFollowUpEmail payload={payload} addresses={addresses} classroom={payload.selection.classroomId ? roomTitle(payload.selection.classroomId) : 'All classrooms'} busy={busy} onChange={change} onCopy={copy} />{saved && <button type="button" disabled={busy} className="mx-4 mb-3 min-h-11 text-sm text-danger underline" onClick={() => setConfirm('delete')}>Delete draft</button>}</>}
      </div>
      <div className="flex shrink-0 items-center justify-between gap-2 border-t border-border px-3 py-2">
        {batch && <Button variant="secondary" disabled={busy} onClick={() => void run(async () => { await followUpRequest(userId, { action: 'undo', batchId: batch }); if (alive.current) { setBatch(null); setNotice('Contact undone.') } await refresh(); onChanged?.() })}>Undo contact</Button>}
        {payload ? <><button type="button" disabled={busy} className="min-h-11 whitespace-nowrap text-sm text-text-muted underline" onClick={() => setConfirm('mark')}>Mark contacted</button><Button disabled={busy} onClick={() => void run(() => save(payload).then(() => undefined))}><Bookmark className="mr-1 h-4 w-4" aria-hidden="true" />Save for school</Button></> : !detail && !showSaved && <><span className="text-sm text-text-muted">{selected.length} selected</span><Button disabled={!selected.length || busy} onClick={() => { const ids = grouped.filter(s => selected.includes(s.studentId)).flatMap(s => s.enrollments.map(e => e.enrollmentId)); if (ids.length) begin({ enrollmentIds: ids, classroomId: room, reason, audience: 'student' }, selected.length === 1 && ids.length === 1) }}><Mail className="mr-1 h-4 w-4" aria-hidden="true" />Prepare email</Button></>}
      </div>
    </DialogPanel>
    <ConfirmDialog isOpen={confirm !== null} title={confirm === 'mark' ? 'Mark contacted?' : confirm === 'delete' ? 'Delete saved email?' : 'Discard unsaved changes?'} description={confirm === 'mark' ? 'Confirm that you sent this email outside Pika. This records contact for the selected recipients.' : confirm === 'delete' ? 'This removes the saved email.' : 'Your unsaved changes will be lost.'} confirmLabel={confirm === 'mark' ? 'Yes, I sent it' : confirm === 'delete' ? 'Delete' : 'Discard'} onCancel={() => setConfirm(null)} onConfirm={() => {if (confirm === 'mark') mark(); else if (confirm === 'delete') remove(); else {setConfirm(null); setDirty(false); setFallback(''); setError(''); if (closeDialog) onClose(); else {setPayload(null); setSaved(null)}} }} />
  </>
}
