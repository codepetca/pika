'use client'

import { forwardRef, useEffect, useId, useImperativeHandle, useMemo, useRef, useState, useSyncExternalStore } from 'react'
import { Button, FormField, Input, Select } from '@/ui'
import { QuestionMarkdown } from '@/components/QuestionMarkdown'
import type { ScanBooklet } from '@/lib/paper-scan'
import { suggestedChoice, paperReadingLabel } from '@/lib/paper-bubble-review'
import { parsePaperReviewDraft } from '@/lib/paper-review-draft'
import { summarizeTestQuestionScores } from '@/lib/test-result-summary'
import { GradingScanPage, MarkedScanViewer } from '@/components/MarkedScanViewer'
import { paperGradingPreview, type PaperReviewQuestion as Question, type PaperAnswerEdit as Draft } from '@/lib/paper-grading-preview'
import { PaperDraftSession, type WritingReview } from '@/lib/paper-draft-session'

type Writing = WritingReview & { images: string[] }
export type BookletReviewHandle = { readWriting: () => Promise<void>; save: () => Promise<void>; isClean: () => boolean; isBusy: () => boolean }
type Props = {
  base: string
  batchId: string
  version: number
  studentName: string
  onImported?: (studentId: string) => void
  onReload?: () => void
  overlapping?: boolean
  onReadinessChange?: () => void
} & ({
  inline: true
  draftSession?: PaperDraftSession
  booklet: Pick<ScanBooklet, 'form' | 'booklet' | 'studentId' | 'imported'> & { pages: Pick<ScanBooklet['pages'][number], 'page' | 'selected'>[] }
  studentOptions?: never
  resolving?: never
  onChangeStudent?: never
} | {
  inline?: false
  draftSession?: never
  booklet: ScanBooklet
  studentOptions: { value: string; label: string }[]
  resolving: boolean
  onChangeStudent: (studentId: string) => Promise<boolean>
})

async function fetchWriting(url: string, version: number, studentId: string, questionId: string, mode: { cacheOnly: true; signal: AbortSignal } | { cacheOnly: false }):
  Promise<{ answer?: Partial<Draft>; reading: Writing }> {
  try {
    const response = await fetch(url.replace(/\/import$/, '/writing'), {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, signal: mode.cacheOnly ? mode.signal : undefined,
      body: JSON.stringify({ version, studentId, questionId, ...(mode.cacheOnly ? { cacheOnly: true } : {}) }),
    })
    const body = await response.json()
    if (!response.ok) throw new Error(body.error || 'Could not read this answer.')
    if (body.uncached) return { reading: { reason: 'No saved reading. Grade by hand or read the writing.', images: body.images, resolved: false, uncached: true } }
    return {
      answer: { responseText: body.responseText, score: body.score == null ? '' : String(body.score), feedback: body.feedback },
      reading: { reason: body.reason, images: body.images, resolved: !body.reason && body.score != null && !body.retryable, failed: Boolean(body.retryable) },
    }
  } catch (cause) {
    return { reading: { reason: cause instanceof Error ? cause.message : 'Could not read this answer.', images: [], resolved: false, failed: true } }
  }
}

export function PaperWritingDisclosure() {
  return <p className="text-sm text-text-muted">Only written answer crops are sent to AI for reading. Anything written there, including names, will be visible to OpenAI. Pika sends filtered text and grading materials to the configured AI grader (OpenAI or DeepSeek). You approve the marks.</p>
}

export const PaperBookletReview = forwardRef<BookletReviewHandle, Props>(function PaperBookletReview({ inline = false, draftSession, overlapping = false, onReload, base, batchId, version, booklet, studentName, studentOptions = [], resolving = false, onChangeStudent, onImported, onReadinessChange }, ref) {
  const url = `${base}/${encodeURIComponent(batchId)}/booklets/${encodeURIComponent(`${booklet.form}.${booklet.booklet}`)}/import`
  const [questions, setQuestions] = useState<Question[] | null>(null)
  const [writing, setWriting] = useState<Record<string, Writing>>({})
  const [drafts, setDrafts] = useState<Record<string, Draft>>({})
  const [showAll, setShowAll] = useState(false)
  const [overlap, setOverlap] = useState(false)
  const [page, setPage] = useState<number | null>(null)
  const [localSession] = useState(() => new PaperDraftSession())
  const session = draftSession ?? localSession
  const edits = draftSession?.edits
  const saving = useSyncExternalStore(session.subscribe, session.snapshot, session.snapshot)
  const [loadStale, setStale] = useState(false)
  const stale = loadStale || (saving.status === 'failed' && saving.staleVersion === version)
  const chooseCopy = overlap || overlapping
  const [retry, setRetry] = useState(0)
  const [justImported, setImported] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [changingStudent, setChangingStudent] = useState(false)
  const [nextStudent, setNextStudent] = useState('')
  const changeButton = useRef<HTMLButtonElement>(null)
  const studentPicker = useRef<HTMLSelectElement>(null)
  const studentEditorId = useId()
  const imported = booklet.imported || justImported || saving.status === 'saved'
  const controlsDisabled = busy || resolving || saving.status === 'pending'
  const choices = questions?.filter(q => q.question_type === 'multiple_choice') ?? []
  const suggested = choices.filter(q => suggestedChoice(q) !== '').length
  const pending = choices.filter(q => !drafts[q.id]?.selectedOption).length
  const readings = Object.values(writing)
  const writingPending = readings.filter(reading => !reading.resolved).length
  const teacherEdits = useRef(new Set(edits?.keys()))
  const previewResults = useMemo(() => paperGradingPreview(questions ?? [], drafts), [questions, drafts])
  const summary = summarizeTestQuestionScores(previewResults)
  const match = new URLSearchParams({ studentId: booklet.studentId ?? '', version: String(version) }).toString()
  const availablePages = booklet.pages.filter(sheet => sheet.selected !== null)
  const selectedIndex = availablePages.findIndex(sheet => sheet.selected === page)
  const preview = { url: url.replace(/\/import$/, '/preview') + '?' + match, page_count: availablePages.length }

  // The grading inspector is keyed by test, student, batch, copy and version.
  // Restore only explicit local edits after rechecking that binding on the server.
  useEffect(() => {
    if (!inline) return
    const controller = new AbortController()
    const { signal } = controller
    async function load() {
      setBusy(true)
      setError('')
      try {
        const response = await fetch(url + '?' + match, { signal, cache: 'no-store' })
        const body = await response.json()
        if (response.status === 409 || response.status === 404) setStale(true)
        if (!response.ok || body.imported) throw new Error(body.error || 'Reload the grading roster to see this submission.')
        const items: Question[] = body.questions
        const initial: Record<string, Draft> = {}
        const readings: Record<string, Writing> = {}
        for (const q of items) {
          const edit = edits?.get(q.id)
          initial[q.id] = { selectedOption: suggestedChoice(q), responseText: '', score: '', feedback: '' }
          if (q.question_type === 'open_response' && body.handwritingEnabled) {
            const result = await fetchWriting(url, version, booklet.studentId!, q.id, { cacheOnly: true, signal })
            if (signal.aborted) return
            if (result.answer) Object.assign(initial[q.id], result.answer)
            readings[q.id] = result.reading
          }
          if (edit) {
            initial[q.id] = edit.draft
            if (edit.reading) readings[q.id] = { ...edit.reading, images: readings[q.id]?.images ?? [] }
          }
        }
        if (!signal.aborted) {
          setQuestions(items)
          setDrafts(initial)
          setWriting(readings)
        }
      } catch (cause) {
        if (!signal.aborted) setError(cause instanceof Error ? cause.message : 'Could not load this booklet.')
      } finally {
        if (!signal.aborted) setBusy(false)
      }
    }
    void load()
    return () => controller.abort()
  }, [inline, url, match, version, booklet.studentId, edits, retry])

  useEffect(() => {
    if (changingStudent) studentPicker.current?.focus()
  }, [changingStudent])

  function stopChangingStudent() {
    setChangingStudent(false)
    changeButton.current?.focus()
  }

  function toggleChangingStudent() {
    if (changingStudent) stopChangingStudent()
    else {
      setNextStudent(booklet.studentId || '')
      setChangingStudent(true)
    }
  }

  useEffect(() => { onReadinessChange?.() }, [questions, drafts, writing, imported, changingStudent, busy, onReadinessChange])

  async function open() {
    setBusy(true); setError('')
    try {
      const response = await fetch(url)
      const body = await response.json()
      if (!response.ok) throw new Error(body.error || 'Could not load this booklet.')
      setOverlap(!!body.overlap)
      setImported(Boolean(body.imported))
      setQuestions(body.questions)
      setShowAll(false)
      const initial = Object.fromEntries((body.questions as Question[]).map(question => [question.id, {
        selectedOption: suggestedChoice(question), responseText: '', score: '', feedback: '',
      }]))
      setDrafts(initial)
      return { questions: body.questions as Question[], drafts: initial, imported: Boolean(body.imported) }
    } catch (cause) { setError(cause instanceof Error ? cause.message : 'Could not load this booklet.') }
    finally { setBusy(false) }
  }

  async function readWriting() {
    if (imported || changingStudent || !booklet.studentId) return
    let loadedQuestions = questions
    let loadedDrafts = drafts
    if (!loadedQuestions) {
      const loaded = await open()
      if (!loaded || loaded.imported) return
      loadedQuestions = loaded.questions
      loadedDrafts = loaded.drafts
    }
    setBusy(true); setError('')
    try {
      for (const question of loadedQuestions.filter(item => item.question_type === 'open_response')) {
        // Never overwrite a teacher's existing edits or a previous successful reading.
        const draft = loadedDrafts[question.id]
        if (teacherEdits.current.has(question.id) || (writing[question.id]
          ? (!writing[question.id].failed && !writing[question.id].uncached) || writing[question.id].resolved
          : draft?.responseText || draft?.score || draft?.feedback)) continue
        const result = await fetchWriting(url, version, booklet.studentId, question.id, { cacheOnly: false })
        if (result.answer) setDrafts(current => ({ ...current, [question.id]: { ...current[question.id], ...result.answer } }))
        setWriting(current => ({ ...current, [question.id]: result.reading }))
      }
    } finally { setBusy(false) }
  }

  function isClean() {
    return !chooseCopy && !imported && !changingStudent && !!questions && questions.every(question => {
      const draft = drafts[question.id]
      if (!draft) return false
      if (question.question_type === 'multiple_choice') return draft.selectedOption !== ''
      return !!writing[question.id]?.resolved && !writing[question.id]?.failed && draft.score.trim() !== '' && Number.isFinite(Number(draft.score)) && Number(draft.score) >= 0 && Number(draft.score) <= question.points
    })
  }

  useImperativeHandle(ref, () => ({ readWriting, save, isClean, isBusy: () => busy || changingStudent }))

  async function save() {
    if (!questions || stale || (chooseCopy && inline)) return
    if (session.snapshot().status === 'pending' || session.snapshot().status === 'saved') return
    for (const question of questions) {
      const draft = drafts[question.id]
      if (question.question_type === 'open_response' && writing[question.id] && !writing[question.id].resolved) {
        setError('Resolve each uncertain written answer before saving.'); return
      }
      if (question.question_type === 'multiple_choice' && draft.selectedOption === '') {
        setError('Review each multiple-choice answer and confirm any blank.'); return
      }
      if (draft.score && (!Number.isFinite(Number(draft.score)) || Number(draft.score) < 0 || Number(draft.score) > question.points)) {
        setError(`Score must be between 0 and ${question.points}.`); return
      }
      if (question.question_type === 'open_response' && draft.feedback.trim() && !draft.score.trim()) {
        setError('Enter a score for each comment, or clear the comment.'); return
      }
    }
    setBusy(true); setError('')
    if (inline) session.setSave({ status: 'pending' })
    let staleVersion: number | undefined
    try {
      const answers = questions.map(question => {
        const draft = drafts[question.id]
        return question.question_type === 'multiple_choice'
          ? { questionId: question.id, selectedOption: draft.selectedOption === 'blank' ? null : Number(draft.selectedOption) }
          : { questionId: question.id, responseText: draft.responseText,
            ...(draft.score.trim() ? { score: Number(draft.score), feedback: draft.feedback } : {}) }
      })
      const response = await fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ version, studentId: booklet.studentId, answers, ...(!inline && chooseCopy ? { confirmOverlap: true } : {}) }) })
      const body = await response.json()
      if (!response.ok && (response.status === 409 || response.status === 404)) {
        if (inline) staleVersion = version
        else if (body.error?.includes('Another batch')) setOverlap(true)
      }
      if (!response.ok) throw new Error(body.error || 'Could not import this booklet.')
      if (inline) session.setSave({ status: 'saved' })
      setImported(true)
      if (typeof body.studentId === 'string') onImported?.(body.studentId)
    } catch (cause) {
      const message = cause instanceof Error ? cause.message : 'Could not import this booklet.'
      if (inline) session.setSave({ status: 'failed', message, staleVersion })
      else setError(message)
    } finally { setBusy(false) }
  }

  function update(id: string, change: Partial<Draft>) {
    teacherEdits.current.add(id)
    const reading = writing[id]
    const edited = reading && { ...reading }
    if (edited) {
      if (change.responseText !== undefined) {
        if (!reading.manualScore) change.score = ''
        if (!reading.manualFeedback) change.feedback = ''
        edited.resolved = false
        edited.reason = 'The transcription changed. Review the score and comment.'
      } else {
        if (change.score !== undefined) edited.manualScore = true
        if (change.feedback !== undefined) edited.manualFeedback = true
      }
      setWriting(current => ({ ...current, [id]: edited }))
    }
    remember(id, { ...drafts[id], ...change }, edited)
    setDrafts(current => ({ ...current, [id]: { ...current[id], ...change } }))
  }

  function remember(id: string, draft: Draft, reading?: Writing) {
    if (!edits) return
    const state = reading && { ...reading, images: [] }
    edits.set(id, { draft, reading: state })
  }

  function confirmWriting(id: string) {
    const reading = { ...writing[id], resolved: true, failed: false, reason: null }
    remember(id, drafts[id], reading)
    setWriting(current => ({ ...current, [id]: reading }))
  }

  async function loadDraft(file: File | undefined) {
    if (!file || !questions || !booklet.studentId) return
    setError('')
    setBusy(true)
    try {
      const answers = parsePaperReviewDraft(JSON.parse(await file.text()), {
        form: booklet.form, booklet: booklet.booklet, studentId: booklet.studentId,
        questionIds: questions.map(question => question.id),
      })
      setShowAll(true)
      teacherEdits.current = new Set(answers.map(answer => answer.questionId))
      setWriting({})
      setDrafts(Object.fromEntries(answers.map(answer => [answer.questionId, {
        selectedOption: answer.selectedOption === null ? 'blank' : String(answer.selectedOption ?? ''),
        responseText: answer.responseText ?? '', score: answer.score == null ? '' : String(answer.score),
        feedback: answer.feedback ?? '',
      }])))
    } catch (cause) { setError(cause instanceof Error ? cause.message : 'Could not load the reviewed answers.') }
    finally { setBusy(false) }
  }

  return <section className="space-y-3 rounded-control bg-surface-2 p-3 text-text-default">
    <div className="flex flex-wrap items-baseline justify-between gap-2">
      <h3 className="break-words text-sm font-semibold">{studentName} · <span className="inline-block">{!inline && booklet.form + ' · '}Booklet {booklet.booklet}</span></h3>
      {inline && questions && !imported && <span className="font-semibold tabular-nums">
        {summary.earned_points === null ? 'Pending grading' : `${summary.earned_points} / ${summary.possible_points}`}
      </span>}
    </div>
    {inline && !stale && !questions && (busy ? <p role="status">Loading scanned answers…</p> : error && <Button variant="secondary" onClick={() => onReload ? onReload() : setRetry(n => n + 1)}>Retry</Button>)}
    {inline && questions && !imported && <>
      <div className="flex flex-wrap items-center gap-2">
        {preview.page_count > 0 && <div className="hidden lg:block"><MarkedScanViewer scan={preview} results={previewResults} preview /></div>}
        <Button disabled={controlsDisabled || stale} onClick={() => void save()}>Save grades</Button>
        {(!!edits?.size || saving.status === 'pending') && <span className="text-xs text-text-muted">{saving.status === 'pending' ? 'Saving…' : 'Unsaved changes'}</span>}
      </div>
      <p className="text-sm text-text-muted">Save to record this submission. Return separately to share marks.</p>
      {Object.entries(writing).some(([id, w]) => (w.uncached || w.failed) && !w.resolved && !teacherEdits.current.has(id)) &&
        <div className="space-y-2">
          <PaperWritingDisclosure />
          <Button variant="secondary" disabled={controlsDisabled || stale} onClick={() => void readWriting()}>Read and grade writing</Button>
        </div>}
    </>}
    {!imported && chooseCopy && <p role="status" className="text-sm">Another batch contains this student or booklet. Compare the scans and approve only the intended copy here.</p>}
    {inline && stale && <div className="space-y-2">
      <p className="text-sm">Reload to check the latest match. Corrections stay with the same student and scanned pages only.</p>
      <Button variant="secondary" onClick={() => {
        if (saving.status === 'failed') session.setSave({ status: 'idle' })
        onReload?.()
      }}>Reload paper drafts</Button>
    </div>}
    {inline && <div className="flex flex-wrap gap-2">
      {availablePages.map(sheet =>
        <Button key={sheet.page} variant={sheet.selected === page ? 'primary' : 'secondary'} size="sm" aria-pressed={sheet.selected === page}
          onClick={() => setPage(sheet.selected === page ? null : sheet.selected)}>View page {sheet.page}</Button>)}
      {page && <a className="inline-flex items-center text-sm text-primary underline" href={`${base}/${encodeURIComponent(batchId)}/file?page=${page}`} target="_blank" rel="noreferrer">Open in new tab</a>}
    </div>}
    {!inline && <div className="flex flex-wrap gap-x-3">
      {booklet.pages.filter(page => page.selected !== null).map(page => <a key={page.page} className="inline-flex min-h-11 items-center text-sm text-primary underline" href={`${base}/${encodeURIComponent(batchId)}/file?page=${page.selected}`} target="_blank" rel="noreferrer">View page {page.page}</a>)}
    </div>}
    {!inline && !imported && <div className="flex flex-wrap gap-2">
      {!questions && !changingStudent && <Button variant="secondary" disabled={controlsDisabled} onClick={() => void open()}>{busy ? 'Reading answers…' : 'Review answers'}</Button>}
      <Button ref={changeButton} variant="secondary" disabled={controlsDisabled} aria-expanded={changingStudent}
        aria-controls={changingStudent ? studentEditorId : undefined} onClick={toggleChangingStudent}>Change student</Button>
    </div>}
    {changingStudent && !imported && <div id={studentEditorId} className="space-y-3">
      <FormField label="Student">
        <Select ref={studentPicker} value={nextStudent} options={studentOptions} disabled={controlsDisabled}
          onChange={event => setNextStudent(event.target.value)} />
      </FormField>
      {Object.values(drafts).some(draft => Object.values(draft).some(Boolean)) && (
        <p className="text-sm text-text-muted">Changing the student clears unsaved answers and marks for this booklet.</p>
      )}
      <div className="flex flex-wrap gap-2">
        <Button disabled={controlsDisabled || !nextStudent || nextStudent === booklet.studentId} onClick={() => void onChangeStudent?.(nextStudent)}>Save student</Button>
        <Button variant="secondary" disabled={controlsDisabled} onClick={stopChangingStudent}>Cancel</Button>
      </div>
    </div>}
    {!error && saving.status === 'failed' && <p role="alert" className="text-sm text-danger">{saving.message}</p>}
    {error && <p role="alert" className="text-sm text-danger">{error}</p>}
    {imported && <p role="status" className="text-sm">Imported. Continue grading in Tests.</p>}
    <div className="flex flex-wrap items-start gap-3">
    {inline && selectedIndex >= 0 && !stale && <div className="min-w-0 flex-[1_1_270px]">
      <GradingScanPage url={preview.url + '&page=' + (selectedIndex + 1)} number={availablePages[selectedIndex].page} results={previewResults} />
    </div>}
    {questions && !imported && !changingStudent && <div className="min-w-0 flex-[1_1_270px] space-y-4">
      {(choices.length > 0 || readings.length > 0) && <div className="flex flex-wrap items-center justify-between gap-2">
        <p role="status" className="text-sm font-medium">
          {choices.length > 0 && <span className="block">{suggested} of {choices.length} bubbles read · {pending} to review</span>}
          {readings.length > 0 && <span className="block">{readings.length - writingPending} of {readings.length} written answers ready · {writingPending} to review</span>}
        </p>
        {(suggested > 0 || (!inline && readings.length > 0)) && <Button variant="secondary" disabled={controlsDisabled}
          onClick={() => setShowAll(value => !value)}>{inline ? (showAll ? 'Hide prefilled choices' : 'Show all answers') : showAll ? 'Hide prefilled answers' : 'Show all answers'}</Button>}
      </div>}
      {!inline && readings.length === 0 && <p className="text-sm text-text-muted">Multiple choice is scored from the answer key when you approve. Scores and comments for written answers are optional.</p>}
      {!inline && (!readings.length || showAll) && <>
      <a className="inline-flex min-h-11 items-center text-sm text-primary underline" download={`paper-review-${booklet.form}-${booklet.booklet}.json`} href={`data:application/json;charset=utf-8,${encodeURIComponent(JSON.stringify({
        format: 'pika-paper-review-v1', form: booklet.form, booklet: booklet.booklet, studentId: booklet.studentId,
        answers: questions.map(question => question.question_type === 'multiple_choice'
          ? { questionId: question.id }
          : { questionId: question.id, responseText: '', score: null, feedback: null }),
      }, null, 2))}`}>Download review template</a>
      <FormField label="Load reviewed answers (optional)"><Input type="file" accept="application/json,.json" disabled={controlsDisabled} onChange={event => { void loadDraft(event.target.files?.[0]); event.target.value = '' }} /></FormField>
      </>}
      {questions.map((question, index) => !showAll && (suggestedChoice(question) || (!inline && question.question_type === 'open_response' && writing[question.id]?.resolved)) ? null : <div key={question.id} className="space-y-2 rounded-control bg-surface p-3">
        <p className="text-sm font-semibold">Q{index + 1} · {question.points} {question.points === 1 ? 'point' : 'points'}</p>
        <QuestionMarkdown content={question.question_text} />
        {question.question_type === 'multiple_choice' && <p className="text-sm text-text-muted">{paperReadingLabel(question)}</p>}
        {inline && question.correctOption !== undefined && <p className="text-sm">Correct answer · {question.options[question.correctOption]} · {previewResults[index].score ?? '—'} / {question.points}</p>}
        {!inline && question.pageOrdinals?.map(ordinal => <a key={ordinal} className="mr-3 inline-flex min-h-11 items-center text-sm text-primary underline" href={`${base}/${encodeURIComponent(batchId)}/file?page=${ordinal}`} target="_blank" rel="noreferrer">View scanned page {ordinal}</a>)}
        {/* Private data URLs must stay in the browser and never use an image CDN. */}
        {/* eslint-disable-next-line @next/next/no-img-element */}
        {writing[question.id]?.images.map((image, imageIndex) => <img key={imageIndex} src={image} alt={`Scanned answer for question ${index + 1}, part ${imageIndex + 1}`} className="max-w-full" />)}
        {writing[question.id]?.reason && <p className="text-sm text-text-muted">Needs review: {writing[question.id].reason}</p>}
        {question.question_type === 'multiple_choice' ? <FormField label={`Answer for question ${index + 1}`}>
          <Select value={drafts[question.id]?.selectedOption || ''} placeholder="Select an answer" options={[...question.options.map((option, i) => ({ value: String(i), label: option })), { value: 'blank', label: 'Confirmed blank' }]} disabled={controlsDisabled} onChange={event => update(question.id, { selectedOption: event.target.value })} />
        </FormField> : <>
          <FormField label={`Answer for question ${index + 1}`}><textarea className="font-mono min-h-24 w-full rounded-control border border-border bg-surface px-3 py-2 text-sm text-text-default focus-visible:outline focus-visible:outline-2 focus-visible:outline-focus" value={drafts[question.id]?.responseText || ''} disabled={controlsDisabled} onChange={event => update(question.id, { responseText: event.target.value })} /></FormField>
          <FormField label={`Score for question ${index + 1}`}><Input type="number" min="0" max={question.points} step="0.25" value={drafts[question.id]?.score || ''} disabled={controlsDisabled} onChange={event => update(question.id, { score: event.target.value })} /></FormField>
          <FormField label={`Comment for question ${index + 1}`}><textarea className="min-h-20 w-full rounded-control border border-border bg-surface px-3 py-2 text-sm text-text-default focus-visible:outline focus-visible:outline-2 focus-visible:outline-focus" value={drafts[question.id]?.feedback || ''} disabled={controlsDisabled} onChange={event => update(question.id, { feedback: event.target.value })} /></FormField>
          {writing[question.id] && !writing[question.id].resolved && <Button variant="secondary" disabled={controlsDisabled} onClick={() => confirmWriting(question.id)}>Confirm written answer</Button>}
        </>}
      </div>)}
      {!inline && <Button disabled={controlsDisabled} loading={busy} onClick={() => void save()}>{chooseCopy ? 'Approve this copy and import answers' : 'Approve and import answers'}</Button>}
    </div>}
    </div>
  </section>
})
