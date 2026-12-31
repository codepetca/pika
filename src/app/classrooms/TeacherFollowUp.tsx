'use client'

import { useCallback, useEffect, useId, useMemo, useRef, useState } from 'react'
import { ArrowLeft, Bookmark, Mail } from 'lucide-react'
import { TeacherFollowUpList, FollowUpFilters } from './TeacherFollowUpList'
import { TeacherFollowUpDetail } from './TeacherFollowUpDetail'
import { TeacherFollowUpEmail, type CopyField } from './TeacherFollowUpEmail'
import { removedRecipientNotice, emailTemplate, followUpDateTime, followUpName } from '@/lib/teacher-follow-up-email'
import { Button, ConfirmDialog, DialogPanel, Select } from '@/ui'
import { useFollowUpHistoryGuard } from '@/hooks/useFollowUpHistoryGuard'
import { followUpRequest, loadFollowUpDetails, loadFollowUpSummary, prepareFollowUp } from '@/lib/teacher-follow-up-client'
import { groupFollowUpStudents, type FollowUpDetails, type FollowUpPrepared, type FollowUpReason, type FollowUpSummary } from '@/lib/teacher-follow-up'
import type { FollowUpDraftPayload, FollowUpSelection } from '@/lib/validations/teacher-follow-up'

type Draft = { id: string; revision: string; payload: FollowUpDraftPayload; removedCount: number; addresses: string[]; stale?: boolean }
type Saved = { id: string; revision: string; updatedAt?: string }
const message = (error: unknown) => error instanceof Error ? `${error.message}. Please retry or refresh the list.` : 'Something went wrong. Please retry.'

export function TeacherFollowUp({ userId, initialClassroomId, onClose, onChanged, initialSummary,
  initialDraftId, showSavedInitially = false }: {
  userId: string; initialClassroomId?: string; onClose: () => void; onChanged?: () => void
  initialSummary?: FollowUpSummary | null; initialDraftId?: string; showSavedInitially?: boolean
}) {
  const titleId = useId()
  const alive = useRef(true)
  const operation = useRef(0)
  const pending = useRef(false)
  const markedDrafts = useRef(new Set<string>())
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
  const [draftChanged, setDraftChanged] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [confirm, setConfirm] = useState<'close' | 'mark' | 'delete' | null>(null)
  const [batch, setBatch] = useState<string | null>(null)
  const manualCopy = useRef<HTMLPreElement>(null)
  const [fallback, setFallback] = useState<{ text: string } | null>(null)
  useEffect(() => {
    const field = manualCopy.current
    if (!fallback || !field) return
    field.focus()
    // CSS user-select alone does not create a selection for keyboard copying.
    const selection = window.getSelection()
    if (!selection) return
    const range = document.createRange()
    range.selectNodeContents(field)
    selection.removeAllRanges()
    selection.addRange(range)
  }, [fallback])
  const [addresses, setAddresses] = useState<string[]>([])
  const [copied, setCopied] = useState<Partial<Record<CopyField, boolean>>>({})
  const [copying, setCopying] = useState<CopyField | null>(null)
  const [recipientNotice, setRecipientNotice] = useState('')
  const [showSaved, setShowSaved] = useState(showSavedInitially)
  const [historyBackPending, setHistoryBackPending] = useState(false)
  useFollowUpHistoryGuard(dirty, () => {
    if (busy) setHistoryBackPending(true)
    else { setCloseDialog(true); setConfirm('close') }
  })
  useEffect(() => {
    if (!busy && historyBackPending) {
      setHistoryBackPending(false)
      if (dirty) { setCloseDialog(true); setConfirm('close') }
    }
  }, [busy, dirty, historyBackPending])
  const initialSummaryRef = useRef(initialSummary)
  const initialDraftRef = useRef(initialDraftId)
  const loadVersion = useRef(0)
  useEffect(() => { alive.current = true; return () => { alive.current = false; pending.current = false } }, [])
  const run = useCallback(async (action: () => Promise<void>) => {
    if (pending.current) return
    pending.current = true
    const token = ++operation.current; setBusy(true); setError(''); setFallback(null)
    try { await action() } catch (e) { if (alive.current && token === operation.current) setError(message(e)) }
    finally { if (alive.current && token === operation.current) { pending.current = false; setBusy(false) } }
  }, [])
  const refresh = async (checkConflict = false) => {
    ++loadVersion.current
    const [d, s] = await Promise.all([loadFollowUpDetails(userId), loadFollowUpSummary(userId)])
    if (alive.current) {
      setDetails(d); setSummary(s)
      if (checkConflict && payload && dirty && saved) {
        setDraftChanged(!s.drafts.some(draft => draft.id === saved.id && draft.revision === saved.revision))
      }
    }
  }
  useEffect(() => {
    let active = true
    const version = loadVersion.current
    const load = async () => {
      try {
        const [d, s] = await Promise.all([loadFollowUpDetails(userId), initialSummaryRef.current ? Promise.resolve(initialSummaryRef.current) : loadFollowUpSummary(userId)])
        if (active && version === loadVersion.current) {
          setDetails(d)
          setSummary(previous => {
            if (!previous) return s
            const drafts = [...previous.drafts, ...s.drafts.filter(draft => !previous.drafts.some(item => item.id === draft.id))]
            return { ...s, hasMoreDrafts: Boolean(previous.hasMoreDrafts || s.hasMoreDrafts || drafts.length > 300), drafts: drafts.slice(0, 300) }
          })
        }
      } catch (e) { if (active && version === loadVersion.current) setError(message(e)) }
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
  const grouped = useMemo(() => {
    const students = groupFollowUpStudents(mapped, room, reason)
    const sortKey = (student: typeof students[number]) => {
      const contact = student.enrollments.map(e => e.lastContactAt).filter(Boolean).sort().at(-1)
      const row = enrollments.find(e => e.studentId === student.studentId)
      return { contact: contact ?? '', name: row ? followUpName(row) : '' }
    }
    return students.sort((a, b) => {
      const left = sortKey(a); const right = sortKey(b)
      return left.contact.localeCompare(right.contact) || left.name.localeCompare(right.name)
    })
  }, [mapped, room, reason, enrollments])
  const counts = (r: FollowUpReason | null, classroom = room) => groupFollowUpStudents(mapped, classroom, r).length
  const roomTitle = (id: string) => details?.classrooms?.find(c => c.id === id)?.title ?? 'Classroom'
  const rowsFor = (student: string) => enrollments.filter(e => e.studentId === student && (!room || e.classroomId === room) && e.reasons.length && (!reason || e.reasons.includes(reason)))
  const close = () => { if (busy) return; if (dirty) { setCloseDialog(true); setConfirm('close') } else onClose() }
  const begin = (selection: FollowUpSelection, personalized: boolean) => run(async () => {
    const prepared = await prepareFollowUp(userId, selection)
    if (!alive.current) return
    setCopied({}); setRecipientNotice('')
    setAddresses([...new Set(prepared.addresses)])
    setPayload({ selection, targets: prepared.targets, personalized, ...emailTemplate(selection, personalized) })
    setSaved(null); setDraftChanged(false); setDirty(true); setDetail(null); setNotice(''); setBatch(null)
  })
  const clearRecipients = () => {
    setAddresses([]); setFallback(null); setNotice('')
    setCopied(previous => ({ ...previous, addresses: false }))
  }
  const verify = async (p: FollowUpDraftPayload): Promise<FollowUpPrepared> => {
    let current: FollowUpPrepared
    try { current = await prepareFollowUp(userId, p.selection) }
    catch (error) { if (alive.current) { clearRecipients() }; throw error }
    const changed = current.targets.length !== p.targets.length || current.targets.some(target =>
      !p.targets.some(old => old.enrollmentId === target.enrollmentId && old.binding === target.binding))
    if (changed) { clearRecipients(); throw new Error('Recipients changed; return to the list and prepare a new email') }
    if (!current.addresses.length) { clearRecipients(); throw new Error('No recipients are available') }
    if (alive.current) {
      const verified = [...new Set(current.addresses)]
      if (verified.length !== addresses.length || verified.some((address, i) => address !== addresses[i])) {
        setCopied(previous => ({ ...previous, addresses: false }))
      }
      setAddresses(verified)
    }
    return current
  }
  const save = async (p: FollowUpDraftPayload, asNew = false) => {
    await verify(p)
    let result: Saved
    try { result = await followUpRequest<Saved>(userId, {action:'save', id:asNew ? null : saved?.id ?? null, revision:asNew ? null : saved?.revision ?? null, payload:p}) }
    catch (error) { if (alive.current) { clearRecipients() }; throw error }
    if (alive.current) {
      setSaved(result)
      setSummary(previous => {
        const entry = { id: result.id, revision: result.revision, updatedAt: result.updatedAt ?? new Date().toISOString(), stale: false }
        const drafts = previous?.drafts ?? []
        const updated = [entry, ...drafts.filter(d => d.id !== result.id)]
        return { count: previous?.count ?? 0, hasMoreDrafts: Boolean(previous?.hasMoreDrafts || updated.length > 300), drafts: updated.slice(0, 300) }
      })
      setDirty(false); setRecipientNotice(''); setNotice('Draft saved.'); onChanged?.()
    }
    return result
  }
  const copy = (kind: CopyField) => run(async () => {
    if (!payload) return
    setNotice(''); setCopying(kind)
    try {
      // Revalidate even on repeat copies. Only a successful clipboard write counts.
      const text = kind === 'addresses' ? (await verify(payload)).addresses.join('; ') : payload[kind]
      if (!alive.current) return
      try {
        await navigator.clipboard.writeText(text)
        if (alive.current) setCopied(previous => ({ ...previous, [kind]: true }))
      } catch {
        if (!alive.current) return
        setCopied(previous => ({ ...previous, [kind]: false }))
        const bcc = kind === 'addresses' && !payload.personalized
        setFallback({ text })
        setError(bcc ? 'Clipboard unavailable. Copy the addresses below and paste into BCC.' : 'Clipboard unavailable. Copy the text below.')
      }
    } finally {
      if (alive.current) setCopying(null)
    }
  })
  const openDraft = useCallback((id: string) => run(async () => {
    setShowSaved(true)
    const result = await followUpRequest<Draft>(userId, {action:'open', id})
    if (!alive.current) return
    setAddresses([...new Set(result.addresses)])
    setDraftChanged(false); setPayload(result.payload); setSaved({id:result.id, revision:result.revision}); setDirty(Boolean(result.stale)); setDetail(null)
    setCopied({})
    setRecipientNotice(removedRecipientNotice(result.removedCount, result.payload.selection.classroomId, result.stale))
    setNotice('')
  }), [run, userId])
  useEffect(() => { if (initialDraftRef.current) openDraft(initialDraftRef.current) }, [openDraft])
  const mark = () => { setConfirm(null); void run(async () => {
    if (!payload) return
    const current = dirty || !saved ? await save(payload) : (await verify(payload), saved)
    let result: {batchId:string}
    try { result = await followUpRequest<{batchId:string}>(userId, {action:'mark', id:current.id, revision:current.revision}) }
    catch (error) { if (alive.current) { clearRecipients() }; throw error }
    if (!alive.current) return
    markedDrafts.current.add(current.id)
    setBatch(result.batchId); setPayload(null); setDraftChanged(false); setDirty(false); setSaved(null); setSelected([]); setShowSaved(false); setAddresses([]); setFallback(null)
    setNotice('Contact recorded.')
    await refresh(); onChanged?.()
  }) }
  const remove = () => {
    setConfirm(null)
    void run(async () => {
      if (!saved) return
      await followUpRequest(userId, { action: 'delete', id: saved.id, revision: saved.revision })
      if (!alive.current) return
      setPayload(null); setSaved(null); setDraftChanged(false); setDirty(false); setAddresses([]); setFallback(null)
      setNotice('Draft deleted.')
      await refresh(); onChanged?.()
    })
  }
  const change = (field: 'subject' | 'body', value: string) => {
    setPayload(p => p && ({ ...p, [field]: value }))
    setCopied(previous => ({ ...previous, [field]: false }))
    if (fallback) { setFallback(null); setError('') }
    setDirty(true); setNotice('')
  }
  const back = () => {
    setFallback(null); setError(''); setNotice('')
    if (payload) {
      if (dirty) { setCloseDialog(false); setConfirm('close') }
      else { setPayload(null); setSaved(null); setDraftChanged(false) }
    } else if (detail) setDetail(null)
    else setShowSaved(false)
  }
  const selectedEnrollmentIds = grouped.filter(student => selected.includes(student.studentId)).flatMap(student => student.enrollments.map(enrollment => enrollment.enrollmentId))
  const detailRows = detail ? rowsFor(detail) : []
  const reviewing = !payload && !detail && !showSaved
  const title = payload ? `${payload.selection.audience === 'guardian' ? 'Guardian' : 'Student'} email` : detailRows[0] ? followUpName(detailRows[0]) : showSaved ? 'Saved emails' : 'Follow up'
  return <>
    <DialogPanel isOpen onClose={close} ariaLabelledBy={titleId} closeDisabled={busy}
      viewportPaddingClassName="p-2" className={`!p-0 !w-full ${reviewing ? '!max-w-xl' : '!max-w-lg'}`}>
      <div className={`flex shrink-0 items-center pl-2 pr-14 ${payload ? 'h-16' : 'h-14'} ${reviewing ? 'gap-2 max-sm:pr-12 [@media(width<=360px)]:gap-1 [@media(width<=360px)]:pl-1' : 'gap-1'}`}>
        {(payload || detail || showSaved) && <Button type="button" variant="ghost" size="sm" aria-label="Back" disabled={busy} onClick={back} className="shrink-0 px-1"><ArrowLeft className="h-5 w-5" aria-hidden="true" /></Button>}
        <div className="min-w-0 pl-2">
          <h2 id={titleId} className="truncate text-lg font-semibold">{title}</h2>
          {payload && <p className="text-xs text-text-muted">Send from school email</p>}
        </div>
        {reviewing && <Select
          aria-label="Classroom" disabled={busy || !details} className="ml-auto min-w-0 max-w-48 flex-1 truncate px-1 text-sm [@media(width<=360px)]:text-xs sm:max-w-56 sm:px-2"
          value={room ?? ''} onChange={event => { setRoom(event.target.value || null); setSelected([]) }}
          options={[{ value: '', label: `All classrooms${counts(null, null) ? ` (${counts(null, null)})` : ''}` }, ...(details?.classrooms ?? []).map(c => ({ value: c.id, label: `${c.title}${counts(null, c.id) ? ` (${counts(null, c.id)})` : ''}` }))]}
        />}
      </div>
      {reviewing && details && <FollowUpFilters reason={reason} counts={counts} busy={busy} onChange={value => { setReason(value); setSelected([]) }} />}
      <div key={JSON.stringify([room, reason])} className="min-h-0 flex-1 overflow-y-auto">
        {error && <p id={`${titleId}-error`} role="alert" className="px-3 py-2 text-sm text-danger">{error} {!fallback && <Button variant="ghost" size="sm" disabled={busy} className="underline" onClick={() => void run(() => refresh(true))}>{details ? "Refresh list" : "Retry"}</Button>}</p>}
        {payload && draftChanged && <div className="px-3 py-2 text-sm text-text-muted">
          This saved email changed or is no longer in the list. Your edits are retained.
          <Button variant="ghost" size="sm" disabled={busy} onClick={() => void run(async () => {
            await save(payload, true)
            if (alive.current) { setDraftChanged(false); setNotice('Saved as a new email.') }
          })}>Save as new</Button>
        </div>}
        {(notice || batch) && <div className="flex items-center gap-1 px-3 py-2">
          {notice && <p role="status" className="text-sm text-text-muted">{notice}</p>}
          {batch && <Button variant="ghost" size="sm" disabled={busy} onClick={() => void run(async () => {
            await followUpRequest(userId, { action: 'undo', batchId: batch })
            if (alive.current) { setBatch(null); setNotice('Contact undone.') }
            await refresh(); onChanged?.()
          })}>Undo contact</Button>}
        </div>}
        {fallback && <div className="px-3 pb-3 text-sm"><pre ref={manualCopy} aria-label="Copy manually" aria-describedby={`${titleId}-error`} tabIndex={0} className="select-all whitespace-pre-wrap break-words rounded-control border border-border bg-surface p-2 font-sans">{fallback.text}</pre></div>}
        {((busy && !copying) || (!details && !error)) && <p role="status" className="px-3 text-sm text-text-muted">Working…</p>}
        {reviewing && details && <>
          {Boolean(summary?.drafts.length) && <Button type="button" variant="ghost" size="sm" className="text-primary underline" onClick={() => { setFallback(null); setError(''); setShowSaved(true) }}>Saved emails ({summary?.drafts.length})</Button>}
          <TeacherFollowUpList grouped={grouped} rowsFor={rowsFor} room={room} roomTitle={roomTitle} selected={selected} busy={busy} onSelect={setSelected} onDetail={setDetail} />
        </>}
        {showSaved && !payload && <div className="divide-y divide-border">{summary?.hasMoreDrafts && <p className="px-3 py-2 text-sm text-text-muted">Showing the newest 300 saved emails. Delete one to reveal older emails.</p>}{summary?.drafts.map(d => <div key={d.id} className="flex items-center gap-2 px-3">
          <Button type="button" variant="ghost" size="sm" className="min-w-0 flex-1 justify-start text-left" disabled={busy || markedDrafts.current.has(d.id)} onClick={() => { setFallback(null); openDraft(d.id) }}>
            Open saved email · {followUpDateTime(d.updatedAt)}{markedDrafts.current.has(d.id) ? ' · contact recorded' : d.stale ? ' · review needed' : ''}
          </Button>
          <Button type="button" variant="ghost" size="sm" className="text-danger" disabled={busy} onClick={() => { setSaved({ id: d.id, revision: d.revision }); setConfirm('delete') }}>Delete</Button>
        </div>)}</div>}
        {!payload && detail && <TeacherFollowUpDetail rows={detailRows} roomTitle={roomTitle} reason={reason} busy={busy} onEmail={begin} />}
        {payload && <TeacherFollowUpEmail payload={payload} addresses={addresses} copied={copied} copying={copying} recipientNotice={recipientNotice} classroom={payload.selection.classroomId ? roomTitle(payload.selection.classroomId) : 'All classrooms'} busy={busy} onChange={change} onCopy={copy} />}
      </div>
      <div className={`flex shrink-0 items-center justify-between gap-1 border-t border-border py-2 ${payload ? 'px-3 sm:px-4' : 'px-2'}`}>
        {payload ? <>
          <Button type="button" variant="ghost" size="sm" disabled={busy || draftChanged} className="whitespace-nowrap px-1 text-sm" onClick={() => setConfirm('mark')}>Mark contacted</Button>
          <Button size="sm" className="whitespace-nowrap px-2 text-sm" disabled={busy || draftChanged} onClick={() => void run(async () => { await save(payload) })}>
            <Bookmark className="h-4 w-4" aria-hidden="true" />Save draft
          </Button>
        </> : reviewing && <>
          <span className="text-sm text-text-muted">{selected.length} selected{selectedEnrollmentIds.length > 300 && <span className="block" role="alert">Select at most 300 classroom selections. A student in two classrooms can count twice. Select a smaller subset or narrow the classroom.</span>}</span>
          <Button size="sm" className="whitespace-nowrap px-2 text-sm" disabled={!selected.length || selectedEnrollmentIds.length > 300 || busy} onClick={() => {
            const ids = selectedEnrollmentIds
            if (ids.length) begin({ enrollmentIds: ids, classroomId: room, reason, audience: 'student' }, selected.length === 1 && ids.length === 1)
          }}><Mail className="hidden h-4 w-4 sm:block" aria-hidden="true" />Prepare email</Button>
        </>}
      </div>
    </DialogPanel>
    <ConfirmDialog
      isOpen={confirm !== null}
      title={confirm === 'mark' ? 'Mark contacted?' : confirm === 'delete' ? 'Delete saved email?' : 'Discard unsaved changes?'}
      description={confirm === 'mark'
        ? 'Confirm that you sent this email outside Pika. This records contact for the selected recipients.'
        : confirm === 'delete' ? 'This removes the saved email.' : 'Your unsaved changes will be lost.'}
      confirmLabel={confirm === 'mark' ? 'Yes, I sent it' : confirm === 'delete' ? 'Delete' : 'Discard'}
      onCancel={() => { setConfirm(null) }}
      onConfirm={() => {
        if (confirm === 'mark') mark()
        else if (confirm === 'delete') remove()
        else {
          setConfirm(null); setDirty(false); setDraftChanged(false); setFallback(null); setError('')
          if (closeDialog) onClose()
          else { setPayload(null); setSaved(null); setDraftChanged(false) }
        }
      }}
    />
  </>
}
