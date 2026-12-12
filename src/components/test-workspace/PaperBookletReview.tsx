'use client'

import { useState } from 'react'
import { Button, FormField, Input, Select } from '@/ui'
import { QuestionMarkdown } from '@/components/QuestionMarkdown'
import type { ScanBooklet } from '@/lib/paper-scan'
import { parsePaperReviewDraft } from '@/lib/paper-review-draft'

type Question = { id: string; question_text: string; question_type: 'multiple_choice' | 'open_response'; options: string[]; points: number; pageOrdinals?: number[] }
type Draft = { selectedOption: string; responseText: string; score: string; feedback: string }
type Props = { base: string; batchId: string; version: number; booklet: ScanBooklet; studentName: string; onImported?: (studentId: string) => void }

export function PaperBookletReview({ base, batchId, version, booklet, studentName, onImported }: Props) {
  const url = `${base}/${encodeURIComponent(batchId)}/booklets/${encodeURIComponent(`${booklet.form}.${booklet.booklet}`)}/import`
  const [questions, setQuestions] = useState<Question[] | null>(null)
  const [drafts, setDrafts] = useState<Record<string, Draft>>({})
  const [imported, setImported] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  async function open() {
    setBusy(true); setError('')
    try {
      const response = await fetch(url)
      const body = await response.json()
      if (!response.ok) throw new Error(body.error || 'Could not load this booklet.')
      setImported(Boolean(body.imported))
      setQuestions(body.questions)
      setDrafts(Object.fromEntries((body.questions as Question[]).map(question => [question.id, {
        selectedOption: '', responseText: '', score: '', feedback: '',
      }])))
    } catch (cause) { setError(cause instanceof Error ? cause.message : 'Could not load this booklet.') }
    finally { setBusy(false) }
  }

  async function save() {
    if (!questions) return
    for (const question of questions) {
      const draft = drafts[question.id]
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
    setDrafts(current => ({ ...current, [id]: { ...current[id], ...change } }))
  }

  async function loadDraft(file: File | undefined) {
    if (!file || !questions || !booklet.studentId) return
    setError('')
    try {
      const answers = parsePaperReviewDraft(JSON.parse(await file.text()), {
        form: booklet.form, booklet: booklet.booklet, studentId: booklet.studentId,
        questionIds: questions.map(question => question.id),
      })
      setDrafts(Object.fromEntries(answers.map(answer => [answer.questionId, {
        selectedOption: answer.selectedOption === null ? 'blank' : String(answer.selectedOption ?? ''),
        responseText: answer.responseText ?? '', score: answer.score == null ? '' : String(answer.score),
        feedback: answer.feedback ?? '',
      }])))
    } catch (cause) { setError(cause instanceof Error ? cause.message : 'Could not load the reviewed answers.') }
  }

  return <section className="space-y-3 rounded-control bg-surface-2 p-3">
    <h3 className="text-sm font-semibold">{studentName} · {booklet.form} · Booklet {booklet.booklet}</h3>
    <div className="flex flex-wrap gap-x-3">
      {booklet.pages.filter(page => page.selected !== null).map(page => <a key={page.page} className="inline-flex min-h-11 items-center text-sm text-primary underline" href={`${base}/${encodeURIComponent(batchId)}/file#page=${page.selected}`} target="_blank" rel="noreferrer">View page {page.page}</a>)}
    </div>
    {!questions && <Button variant="secondary" disabled={busy} onClick={() => void open()}>Review answers</Button>}
    {error && <p role="alert" className="text-sm text-danger">{error}</p>}
    {imported && <p role="status" className="text-sm">Imported. Continue grading in Tests.</p>}
    {questions && !imported && <div className="space-y-4">
      <p className="text-sm text-text-muted">Check the scan and enter the student’s answers. Multiple choice is scored from the answer key. Scores and comments for open answers are optional.</p>
      <a className="inline-flex min-h-11 items-center text-sm text-primary underline" download={`paper-review-${booklet.form}-${booklet.booklet}.json`} href={`data:application/json;charset=utf-8,${encodeURIComponent(JSON.stringify({
        format: 'pika-paper-review-v1', form: booklet.form, booklet: booklet.booklet, studentId: booklet.studentId,
        answers: questions.map(question => question.question_type === 'multiple_choice'
          ? { questionId: question.id }
          : { questionId: question.id, responseText: '', score: null, feedback: null }),
      }, null, 2))}`}>Download review template</a>
      <FormField label="Load reviewed answers (optional)"><Input type="file" accept="application/json,.json" disabled={busy} onChange={event => { void loadDraft(event.target.files?.[0]); event.target.value = '' }} /></FormField>
      {questions.map((question, index) => <div key={question.id} className="space-y-2 rounded-control bg-surface p-3">
        <p className="text-sm font-semibold">Q{index + 1} · {question.points} points</p>
        <QuestionMarkdown content={question.question_text} />
        {question.pageOrdinals?.map(ordinal => <a key={ordinal} className="mr-3 inline-flex min-h-11 items-center text-sm text-primary underline" href={`${base}/${encodeURIComponent(batchId)}/file#page=${ordinal}`} target="_blank" rel="noreferrer">View scanned page {ordinal}</a>)}
        {question.question_type === 'multiple_choice' ? <FormField label={`Answer for question ${index + 1}`}>
          <Select value={drafts[question.id]?.selectedOption || ''} placeholder="Select an answer" options={[...question.options.map((option, i) => ({ value: String(i), label: option })), { value: 'blank', label: 'Confirmed blank' }]} disabled={busy} onChange={event => update(question.id, { selectedOption: event.target.value })} />
        </FormField> : <>
          <FormField label={`Answer for question ${index + 1}`}><textarea className="min-h-24 w-full rounded-control border border-border bg-surface px-3 py-2 text-sm text-text-default focus-visible:outline focus-visible:outline-2 focus-visible:outline-focus" value={drafts[question.id]?.responseText || ''} disabled={busy} onChange={event => update(question.id, { responseText: event.target.value })} /></FormField>
          <FormField label={`Score for question ${index + 1}`}><Input type="number" min="0" max={question.points} step="0.25" value={drafts[question.id]?.score || ''} disabled={busy} onChange={event => update(question.id, { score: event.target.value })} /></FormField>
          <FormField label={`Comment for question ${index + 1}`}><textarea className="min-h-20 w-full rounded-control border border-border bg-surface px-3 py-2 text-sm text-text-default focus-visible:outline focus-visible:outline-2 focus-visible:outline-focus" value={drafts[question.id]?.feedback || ''} disabled={busy} onChange={event => update(question.id, { feedback: event.target.value })} /></FormField>
        </>}
      </div>)}
      <Button disabled={busy} loading={busy} onClick={() => void save()}>Approve and import answers</Button>
    </div>}
  </section>
}
