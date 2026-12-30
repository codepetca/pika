'use client'

import { useEffect, useRef, useState } from 'react'
import { ArrowLeft, BookOpen, Reply, Undo2 } from 'lucide-react'
import { Button, ConfirmDialog, DialogPanel, TableSelectionCheckbox } from '@/ui'
import { useFollowUpHistoryGuard } from '@/hooks/useFollowUpHistoryGuard'
import { ASSIGNMENT_GRADING_BATCH_LIMIT } from '@/lib/assignment-grading-limits'
import {
  returnDraft, returnEdit, returnRecipients, reviewedReturnRequest, type Recipient, type ReturnDraft,
} from '@/lib/reviewed-return'
import { SubmissionPreview } from '../TeacherStudentWorkPanel'
import { ReviewPager } from './AssignmentReviewControls'
import { AutoGrowFeedbackTextarea, ScoreInput } from './TeacherWorkInspector'
import type { TeacherAssignmentStudentRow } from './TeacherAssignmentStudentTable'
import type { StudentWorkData } from './types'

type Props = {
  visible?: boolean
  assignmentId: string
  classroomId: string
  onClose: () => void
  onReturned: (count: number) => void
}

const rubric = [
  ['score_completion', 'Completion'], ['score_thinking', 'Thinking'], ['score_workflow', 'Workflow'],
] as const

export function AssignmentReturnReviewDialog({ visible = true, assignmentId, classroomId, onClose, onReturned }: Props) {
  const [roster, setRoster] = useState<{ title: string; rows: Recipient[] } | null>(null)
  const [selected, setSelected] = useState(new Set<string>())
  const [review, setReview] = useState<{ rows: Recipient[]; index: number } | null>(null)
  const [work, setWork] = useState<StudentWorkData | null>(null)
  const [drafts, setDrafts] = useState<Record<string, ReturnDraft>>({})
  const [discard, setDiscard] = useState(false)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const posting = useRef(false)
  const url = '/api/teacher/assignments/' + assignmentId
  const current = review?.rows[review.index]
  const rows = roster?.rows ?? []
  const recipients = rows.filter(row => selected.has(row.id))
  const count = recipients.length
  const original = work?.doc && work.student.id === current?.id ? returnDraft(work.doc) : null
  const draft = current && original ? drafts[current.id] ?? original : null
  const invalid = !!draft && !returnEdit(draft)
  const dirty = Object.keys(drafts).length > 0
  // Same-document Back can leave the classroom without firing beforeunload.
  useFollowUpHistoryGuard(visible && dirty, close)
  useEffect(() => {
    if (!dirty) return
    const warn = (event: BeforeUnloadEvent) => {
      event.preventDefault()
      event.returnValue = true
    }
    window.addEventListener('beforeunload', warn)
    return () => window.removeEventListener('beforeunload', warn)
  }, [dirty])

  const excludedEdits = Object.keys(drafts).some(id => !selected.has(id))

  useEffect(() => {
    if (!current && roster) return
    const controller = new AbortController()
    const { signal } = controller
    async function load() {
      const response = await fetch(current ? url + '/students/' + current.id : url, { cache: 'no-store', signal })
      if (!response.ok) throw new Error()
      const data = await response.json()
      if (signal.aborted) return
      if (data.assignment.id !== assignmentId || data.assignment.classroom_id !== classroomId) throw new Error()
      if (current) {
        if (data.student.id !== current.id || data.doc?.student_id !== current.id ||
            data.doc.assignment_id !== assignmentId || data.doc.updated_at !== current.revision) {
          setError('This submission changed. Close and reopen Return to review the latest work.')
          return
        }
        setWork(data)
      } else {
        if (['queued', 'running'].includes(data.active_ai_grading_run?.status)) {
          setError('Grading is in progress. Reopen Return when it finishes.')
          return
        }
        const ready = returnRecipients<TeacherAssignmentStudentRow>(data.students, row =>
          [row.student_first_name, row.student_last_name].filter(Boolean).join(' ').trim() || row.student_email)
        setRoster({ title: data.assignment.title, rows: ready })
        setSelected(new Set(ready.map(row => row.id)))
      }
    }
    void load().catch(() => {
      if (!signal.aborted) setError('Could not load student work. Close and reopen Return to try again.')
    })
    return () => controller.abort()
  }, [url, classroomId, assignmentId, current, roster])

  function change(next: ReturnDraft) {
    if (!current || !original) return
    const updated = { ...drafts }
    if (JSON.stringify(original) === JSON.stringify(next)) delete updated[current.id]
    else updated[current.id] = next
    setDrafts(updated)
  }

  function toggle(id: string, include: boolean) {
    const next = new Set(selected)
    if (include) next.add(id)
    else next.delete(id)
    setSelected(next)
  }

  function navigate(index?: number) {
    setWork(null)
    setReview(index == null ? null : { rows: review?.rows ?? recipients, index })
  }

  function close() {
    if (posting.current) return
    if (dirty) setDiscard(true)
    else onClose()
  }

  async function send() {
    if (posting.current || !count || error || review || count > ASSIGNMENT_GRADING_BATCH_LIMIT) return
    posting.current = true
    setBusy(true)
    try {
      const response = await fetch(url + '/return', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(reviewedReturnRequest(recipients, drafts)),
      })
      const result = await response.json()
      if (!response.ok) {
        setError(response.status === 409
          ? 'Work changed or grading is in progress. Nothing was returned. Reopen Return to check the latest submissions.'
          : result.error || 'Could not return work. Reopen Return to check the latest submissions.')
        return
      }
      const ids = result.returned_student_ids
      if (!Array.isArray(ids) || ids.length !== count || !recipients.every(row => ids.includes(row.id))) throw new Error()
      onReturned(count)
    } catch {
      setError('Return could not be confirmed. Check Classwork before trying again.')
    } finally {
      posting.current = false
      setBusy(false)
    }
  }

  const selection = (row: Recipient, label: string) => (
    <TableSelectionCheckbox ariaLabel={label} disabled={busy} checked={selected.has(row.id)}
      onChange={checked => toggle(row.id, checked)} />
  )
  // A warm tab can be hidden by browser Back. Preserve its private review
  // until the teacher comes back, explicitly discards it, or the owner changes.
  if (!visible) return null
  const back = () => navigate()
  const edit = draft && returnEdit(draft)

  return (
    <>
      <DialogPanel isOpen onClose={close} closeDisabled={busy} ariaLabelledBy="return-heading"
        className="gap-4 !w-full !p-4 sm:!p-6" maxWidth={review ? '!max-w-xl' : '!max-w-lg'}>
        {review && current ? (
          <>
            <Button variant="ghost" size="sm" className="self-start px-0 text-primary" disabled={invalid} onClick={back}>
              <ArrowLeft size={16} /> Back to recipients
            </Button>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="min-w-0 break-words">
                <h2 id="return-heading" className="text-lg font-semibold">{current.name}</h2>
                <p className="text-sm text-text-muted">{roster?.title}</p>
              </div>
              <ReviewPager index={review.index} count={review.rows.length} disabled={invalid || !!error}
                onPrevious={() => navigate(review.index - 1)} onNext={() => navigate(review.index + 1)} />
            </div>
            <div className="min-h-0 space-y-3 overflow-auto text-sm" key={current.id}>
              {work && draft && original ? (
                <>
                  <h3 className="font-medium text-text-muted">Student work</h3>
                  <SubmissionPreview data={work} />
                  <div className="flex items-center justify-between">
                    <strong>Mark {edit && (edit.score_completion + edit.score_thinking + edit.score_workflow) + '/30'}</strong>
                    {drafts[current.id] && <Button variant="ghost" size="sm" onClick={() => change(original)}>
                      <Undo2 size={15} /> Undo edits
                    </Button>}
                  </div>
                  {rubric.map(([field, label]) => <ScoreInput key={field} label={label} value={draft[field]}
                    onChange={value => change({ ...draft, [field]: value })} />)}
                  {invalid && <p role="alert" className="text-danger">Enter whole scores from 0 to 10.</p>}
                  <label className="block font-medium">Feedback
                    <AutoGrowFeedbackTextarea ariaLabel="Feedback" value={draft.feedback}
                      onChange={feedback => change({ ...draft, feedback })} hasFreshAIDraft={false} onFocus={() => {}} />
                  </label>
                  <p className="text-xs text-text-muted">Edits stay in this dialog until you return the work.</p>
                </>
              ) : !error && <p role="status">Loading work…</p>}
            </div>
            <div className="flex items-center justify-between gap-2">
              <label className="flex items-center gap-2 text-sm">{selection(current, 'Include in return')} Include in return</label>
              <Button disabled={invalid} onClick={back}>Done</Button>
            </div>
          </>
        ) : (
          <>
            <h2 id="return-heading" className="text-lg font-semibold">
              {count ? 'Return work to ' + count + (count === 1 ? ' student?' : ' students?') : 'Return work'}
            </h2>
            {roster ? <p className="break-words text-sm text-text-muted"><strong>{roster.title}</strong> · {rows.length
              ? 'Selected students will see their marks and feedback.' : 'No graded submissions are ready to return.'}</p>
              : !error && <p role="status">Checking submissions…</p>}
            {rows.length > 0 && (
              <>
                <div className="min-h-0 overflow-auto text-sm">
                  <label className="sticky top-0 flex items-center gap-3 rounded-control bg-surface-2 p-2 font-medium">
                    <TableSelectionCheckbox ariaLabel="Select all recipients" checked={count === rows.length}
                      indeterminate={count > 0 && count < rows.length} disabled={busy}
                      onChange={all => setSelected(new Set(all ? rows.map(row => row.id) : []))} />
                    {count} of {rows.length} selected <span className="ml-auto">Mark</span>
                  </label>
                  {rows.map(row => {
                    const changed = drafts[row.id] && returnEdit(drafts[row.id])
                    return (
                      <label key={row.id} className="flex min-h-11 items-center gap-3 rounded-control p-2 hover:bg-surface-hover">
                        {selection(row, row.name)}
                        <span className="min-w-0 break-words">{row.name}</span>
                        {changed && <span className="text-xs text-primary">Edited</span>}
                        <span className="ml-auto tabular-nums">{changed
                          ? changed.score_completion + changed.score_thinking + changed.score_workflow : row.total}/30</span>
                      </label>
                    )
                  })}
                </div>
                {excludedEdits && <p className="text-sm text-warning">Returning now will discard edits for unchecked students.</p>}
                {count > ASSIGNMENT_GRADING_BATCH_LIMIT && <p role="alert">Select up to {ASSIGNMENT_GRADING_BATCH_LIMIT} students.</p>}
                <div className="flex flex-wrap items-center justify-end gap-2">
                  <Button size="sm" className="mr-auto" variant="surface" disabled={!count || busy || !!error} onClick={() => navigate(0)}>
                    <BookOpen size={16} /> Review work
                  </Button>
                  <Button size="sm" variant="surface" className="hidden sm:inline-flex" onClick={close} disabled={busy}>Cancel</Button>
                  <Button size="sm" loading={busy} disabled={!count || !!error || count > ASSIGNMENT_GRADING_BATCH_LIMIT} onClick={send}>
                    <Reply size={16} /> Return {count}
                  </Button>
                </div>
              </>
            )}
          </>
        )}
        {error && <p role="alert" className="text-sm text-danger">{error}</p>}
      </DialogPanel>
      {discard && <ConfirmDialog isOpen title="Discard review edits?" description="Your changes have not been returned."
        confirmLabel="Discard edits" confirmVariant="danger" onConfirm={onClose} onCancel={() => setDiscard(false)} />}
    </>
  )
}
