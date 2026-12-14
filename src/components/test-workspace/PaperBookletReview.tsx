'use client'

import { forwardRef, useEffect, useId, useImperativeHandle, useRef, useState } from 'react'
import { Button, FormField, Input, Select } from '@/ui'
import { QuestionMarkdown } from '@/components/QuestionMarkdown'
import type { ScanBooklet } from '@/lib/paper-scan'
import { suggestedChoice, paperReadingLabel, type BubbleSuggestion } from '@/lib/paper-bubble-review'
import { parsePaperReviewDraft } from '@/lib/paper-review-draft'

type Question = { id: string; question_text: string; question_type: 'multiple_choice' | 'open_response'; options: string[]; points: number; pageOrdinals?: number[]; reading?: BubbleSuggestion }
type Draft = { selectedOption: string; responseText: string; score: string; feedback: string }
type Writing = { reason: string | null; images: string[]; resolved: boolean; failed?: boolean; manualScore?: boolean; manualFeedback?: boolean }
export type BookletReviewHandle = { readWriting: () => Promise<void>; save: () => Promise<void>; isClean: () => boolean; isBusy: () => boolean }
type Props = {
  base: string
  batchId: string
  version: number
  booklet: ScanBooklet
  studentName: string
  studentOptions: { value: string; label: string }[]
  resolving: boolean
  onChangeStudent: (studentId: string) => Promise<boolean>
  onImported?: (studentId: string) => void
  onReadinessChange?: () => void
}

export const PaperBookletReview = forwardRef<BookletReviewHandle, Props>(function PaperBookletReview({ base, batchId, version, booklet, studentName, studentOptions, resolving, onChangeStudent, onImported, onReadinessChange }, ref) {
  const url = `${base}/${encodeURIComponent(batchId)}/booklets/${encodeURIComponent(`${booklet.form}.${booklet.booklet}`)}/import`
  const [questions, setQuestions] = useState<Question[] | null>(null)
  const [writing, setWriting] = useState<Record<string, Writing>>({})
  const [drafts, setDrafts] = useState<Record<string, Draft>>({})
  const [showAll, setShowAll] = useState(false)
  const [justImported, setImported] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [changingStudent, setChangingStudent] = useState(false)
  const [nextStudent, setNextStudent] = useState('')
  const changeButton = useRef<HTMLButtonElement>(null)
  const studentPicker = useRef<HTMLSelectElement>(null)
  const studentEditorId = useId()
  const imported = booklet.imported || justImported
  const controlsDisabled = busy || resolving
  const choices = questions?.filter(q => q.question_type === 'multiple_choice') ?? []
  const suggested = choices.filter(q => suggestedChoice(q) !== '').length
  const pending = choices.filter(q => !drafts[q.id]?.selectedOption).length
  const readings = Object.values(writing)
  const writingPending = readings.filter(reading => !reading.resolved).length
  const teacherEdits = useRef(new Set<string>())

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
          ? !writing[question.id].failed || writing[question.id].resolved
          : draft?.responseText || draft?.score || draft?.feedback)) continue
        try {
          const response = await fetch(url.replace(/\/import$/, '/writing'), { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ version, studentId: booklet.studentId, questionId: question.id }) })
          const body = await response.json()
          if (!response.ok) throw new Error(body.error || 'Could not read this answer.')
          setDrafts(current => ({ ...current, [question.id]: { ...current[question.id], responseText: body.responseText, score: body.score == null ? '' : String(body.score), feedback: body.feedback } }))
          setWriting(current => ({ ...current, [question.id]: { reason: body.reason, images: body.images, resolved: !body.reason && body.score != null && !body.retryable, failed: Boolean(body.retryable) } }))
        } catch (cause) {
          setWriting(current => ({ ...current, [question.id]: { reason: cause instanceof Error ? cause.message : 'Could not read this answer.', images: [], resolved: false, failed: true } }))
        }
      }
    } finally { setBusy(false) }
  }

  function isClean() {
    return !imported && !changingStudent && !!questions && questions.every(question => {
      const draft = drafts[question.id]
      if (!draft) return false
      if (question.question_type === 'multiple_choice') return draft.selectedOption !== ''
      return !!writing[question.id]?.resolved && !writing[question.id]?.failed && draft.score.trim() !== '' && Number.isFinite(Number(draft.score)) && Number(draft.score) >= 0 && Number(draft.score) <= question.points
    })
  }

  useImperativeHandle(ref, () => ({ readWriting, save, isClean, isBusy: () => busy || changingStudent }))

  async function save() {
    if (!questions) return
    for (const question of questions) {
      const draft = drafts[question.id]
      if (question.question_type === 'open_response' && writing[question.id] && !writing[question.id].resolved) {
        setError('Resolve each uncertain written answer before importing.'); return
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
    try {
      const answers = questions.map(question => {
        const draft = drafts[question.id]
        return question.question_type === 'multiple_choice'
          ? { questionId: question.id, selectedOption: draft.selectedOption === 'blank' ? null : Number(draft.selectedOption) }
          : { questionId: question.id, responseText: draft.responseText,
            ...(draft.score.trim() ? { score: Number(draft.score), feedback: draft.feedback } : {}) }
      })
      const response = await fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ version, studentId: booklet.studentId, answers }) })
      const body = await response.json()
      if (!response.ok) throw new Error(body.error || 'Could not import this booklet.')
      setImported(true)
      if (typeof body.studentId === 'string') onImported?.(body.studentId)
    } catch (cause) { setError(cause instanceof Error ? cause.message : 'Could not import this booklet.') }
    finally { setBusy(false) }
  }

  function update(id: string, change: Partial<Draft>) {
    teacherEdits.current.add(id)
    const reading = writing[id]
    if (reading) {
      const edited = { ...reading }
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
    setDrafts(current => ({ ...current, [id]: { ...current[id], ...change } }))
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

  return <section className="space-y-3 rounded-control bg-surface-2 p-3">
    <h3 className="break-words text-sm font-semibold">{studentName} · <span className="inline-block">{booklet.form} · Booklet {booklet.booklet}</span></h3>
    <div className="flex flex-wrap gap-x-3">
      {booklet.pages.filter(page => page.selected !== null).map(page => <a key={page.page} className="inline-flex min-h-11 items-center text-sm text-primary underline" href={`${base}/${encodeURIComponent(batchId)}/file?page=${page.selected}`} target="_blank" rel="noreferrer">View page {page.page}</a>)}
    </div>
    {!imported && <div className="flex flex-wrap gap-2">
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
        <Button disabled={controlsDisabled || !nextStudent || nextStudent === booklet.studentId} onClick={() => void onChangeStudent(nextStudent)}>Save student</Button>
        <Button variant="secondary" disabled={controlsDisabled} onClick={stopChangingStudent}>Cancel</Button>
      </div>
    </div>}
    {error && <p role="alert" className="text-sm text-danger">{error}</p>}
    {imported && <p role="status" className="text-sm">Imported. Continue grading in Tests.</p>}
    {questions && !imported && !changingStudent && <div className="space-y-4">
      {(choices.length > 0 || readings.length > 0) && <div className="flex flex-wrap items-center justify-between gap-2">
        <p role="status" className="text-sm font-medium">
          {choices.length > 0 && <span className="block">{suggested} of {choices.length} bubbles read · {pending} to review</span>}
          {readings.length > 0 && <span className="block">{readings.length - writingPending} of {readings.length} written answers ready · {writingPending} to review</span>}
        </p>
        {(suggested > 0 || readings.length > 0) && <Button variant="secondary" disabled={controlsDisabled}
          onClick={() => setShowAll(value => !value)}>{showAll ? 'Hide prefilled answers' : 'Show all answers'}</Button>}
      </div>}
      {readings.length === 0 && <p className="text-sm text-text-muted">Multiple choice is scored from the answer key when you approve. Scores and comments for written answers are optional.</p>}
      {(!readings.length || showAll) && <>
      <a className="inline-flex min-h-11 items-center text-sm text-primary underline" download={`paper-review-${booklet.form}-${booklet.booklet}.json`} href={`data:application/json;charset=utf-8,${encodeURIComponent(JSON.stringify({
        format: 'pika-paper-review-v1', form: booklet.form, booklet: booklet.booklet, studentId: booklet.studentId,
        answers: questions.map(question => question.question_type === 'multiple_choice'
          ? { questionId: question.id }
          : { questionId: question.id, responseText: '', score: null, feedback: null }),
      }, null, 2))}`}>Download review template</a>
      <FormField label="Load reviewed answers (optional)"><Input type="file" accept="application/json,.json" disabled={controlsDisabled} onChange={event => { void loadDraft(event.target.files?.[0]); event.target.value = '' }} /></FormField>
      </>}
      {questions.map((question, index) => !showAll && (suggestedChoice(question) || (question.question_type === 'open_response' && writing[question.id]?.resolved)) ? null : <div key={question.id} className="space-y-2 rounded-control bg-surface p-3">
        <p className="text-sm font-semibold">Q{index + 1} · {question.points} {question.points === 1 ? 'point' : 'points'}</p>
        <QuestionMarkdown content={question.question_text} />
        {question.question_type === 'multiple_choice' && <p className="text-sm text-text-muted">{paperReadingLabel(question)}</p>}
        {question.pageOrdinals?.map(ordinal => <a key={ordinal} className="mr-3 inline-flex min-h-11 items-center text-sm text-primary underline" href={`${base}/${encodeURIComponent(batchId)}/file?page=${ordinal}`} target="_blank" rel="noreferrer">View scanned page {ordinal}</a>)}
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
          {writing[question.id] && !writing[question.id].resolved && <Button variant="secondary" disabled={controlsDisabled} onClick={() => setWriting(current => ({ ...current, [question.id]: { ...current[question.id], resolved: true, failed: false, reason: null } }))}>Confirm written answer</Button>}
        </>}
      </div>)}
      <Button disabled={controlsDisabled} loading={busy} onClick={() => void save()}>Approve and import answers</Button>
    </div>}
  </section>
})
