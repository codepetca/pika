'use client'

import { useId, useLayoutEffect, useRef, useState } from 'react'
import { ArrowRight, LockKeyhole } from 'lucide-react'
import { AssignmentSubmissionRequirementsEditor } from '@/components/AssignmentSubmissionRequirementsEditor'
import { AssignmentRequirementIcon } from '@/components/AssignmentRequirementIcon'
import { AutoGrowingTextarea } from '@/components/assessment/AutoGrowingTextarea'
import { assignmentShareIdentity, requestAssignmentSharing, type AssignmentShareRow, type AssignmentShareSource } from '@/hooks/useAssignmentSharing'
import { type ShareContent, type ShareTarget } from '@/lib/assignment-sharing'
import {
  DEFAULT_REQUIREMENT_LABELS, LINK_VALIDATION_MODE_LABELS, normalizeAssignmentSubmissionRequirementDrafts,
} from '@/lib/assignment-submission-requirements'
import { invalidateAssignmentLists } from '@/lib/calendar-assignments'
import { lessonShareChangedLines } from '@/lib/lesson-sharing-client'
import { ApiError } from '@/lib/api-error'
import { Button, DialogPanel, FormField, Input, TableSelectionCheckbox, cn } from '@/ui'

const dateLabel = new Intl.DateTimeFormat('en-CA', {
  weekday: 'short', month: 'short', day: 'numeric', timeZone: 'America/Toronto',
})

function DueDate({ target }: { target: ShareTarget }) {
  return <span>{target.is_draft && 'Draft · '}<time dateTime={target.due_at}>Due {dateLabel.format(new Date(target.due_at))}</time></span>
}

function submissionLabel(target: ShareTarget) {
  return target.submitted ? `${target.submitted} of ${target.total} submitted` : 'Has submission history'
}

function RequirementsSummary({ requirements }: { requirements: ShareContent['submission_requirements'] }) {
  const normalized = normalizeAssignmentSubmissionRequirementDrafts(requirements)
  if (!normalized.length) return <p className="text-text-muted">None</p>
  return <ul className="space-y-2">
    {normalized.map((requirement, index) => {
      const policy = requirement.validation_policy_json
      return <li key={requirement.id ?? index} className="flex min-w-0 gap-2">
        <div className="mt-0.5 shrink-0"><AssignmentRequirementIcon type={requirement.type} /></div>
        <div className="min-w-0">
          <span className="font-medium">{requirement.label}</span> · {DEFAULT_REQUIREMENT_LABELS[requirement.type]} · {requirement.required ? 'Required' : 'Optional'}
          {requirement.instructions && <p className="whitespace-pre-wrap">{requirement.instructions}</p>}
          {policy.mode && <p>{LINK_VALIDATION_MODE_LABELS[policy.mode]} {policy.expected_domains?.join(', ')}</p>}
        </div>
      </li>
    })}
  </ul>
}

const textareaClass = 'max-h-56 min-h-28 w-full overflow-y-auto rounded-control border border-border-strong bg-surface px-3 py-2 text-text-default focus-visible:outline focus-visible:outline-2 focus-visible:outline-primary'

type RowsProps = {
  source: AssignmentShareSource
  after: ShareContent
  rows: AssignmentShareRow[]
  disabled: boolean
  onOpenReview: () => void
  onSelect: (target: ShareTarget, content?: ShareContent) => void
  focusFallback: () => HTMLElement | null
}

type FollowUpAttempt = { id: string; content: ShareContent; uncertain: boolean }

export function AssignmentSharingRows({ source, after, rows, disabled, onOpenReview, onSelect, focusFallback }: RowsProps) {
  const [opened, setOpened] = useState<{ id: string; revision: string; mode: 'compare' | 'follow' } | null>(null)
  const [saved, setSaved] = useState<Set<string>>(new Set())
  const attempts = useRef(new Map<string, FollowUpAttempt>())
  const row = opened && rows.find(({ target }) => target.id === opened.id && target.revision === opened.revision)
  const stripRef = useRef<HTMLDivElement>(null)

  function open(target: ShareTarget, mode: 'compare' | 'follow') {
    onOpenReview()
    setOpened({ id: target.id, revision: target.revision, mode })
  }

  function close() {
    setOpened(null)
    requestAnimationFrame(() => {
      if (!stripRef.current?.isConnected) return
      const active = document.activeElement
      if (active !== document.body && active !== stripRef.current.closest('[role="dialog"]')) return
      focusFallback()?.focus()
    })
  }

  return <>
    <div ref={stripRef} className="max-h-36 overflow-y-auto">
      {rows.map(({ target, plan, selected }) => {
        const available = !target.locked && !target.hasDraft
        const checkable = available && (plan.matches || !!selected)
        const followSaved = saved.has(target.id)
        const heading = target.locked ? `${target.section} unchanged`
          : target.hasDraft ? `${target.section} has saved edits`
          : checkable ? `Also update ${target.section}` : `${target.section} has edits`
        const detail = target.locked ? (followSaved ? 'Follow-up draft saved' : submissionLabel(target)) : <DueDate target={target} />
        const headingAndDetail = <span className="min-w-0 flex-1 break-words">
          <span className="block font-medium">{heading}</span>
          <span className="block text-xs text-text-muted" role={followSaved ? 'status' : undefined}>{detail}</span>
        </span>
        return <div key={target.id} className={cn('flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1 border-t border-border px-3 py-1.5 text-sm sm:px-4',
          available ? 'bg-info-bg' : 'bg-surface-2')}>
          {checkable ? <label className="flex min-h-11 min-w-0 flex-1 items-center gap-2">
            <TableSelectionCheckbox ariaLabel={heading} className="shrink-0" checked={!!selected} disabled={disabled}
              onChange={checked => onSelect(target, checked ? plan.proposed : undefined)} />
            {headingAndDetail}
          </label> : <>
            {(target.locked || target.hasDraft) && <LockKeyhole className="size-4 shrink-0" aria-hidden="true" />}
            {headingAndDetail}
          </>}
          {target.locked && !followSaved && <Button type="button" size="sm" variant="surface" className="min-h-11 shrink-0 text-primary"
            disabled={disabled} aria-label={`Draft follow-up for ${target.section}`} onClick={() => open(target, 'follow')}>Draft follow-up</Button>}
          {available && !plan.matches && <Button type="button" size="sm" variant="surface" className="min-h-11 shrink-0 text-primary"
            disabled={disabled} aria-label={`${selected ? 'Review' : 'Compare changes for'} ${target.section}`}
            onClick={() => open(target, 'compare')}>{selected ? 'Review' : 'Compare changes'}</Button>}
        </div>
      })}
    </div>
    {opened && row && (opened.mode === 'compare' ? <CompareAssignmentChanges key={row.target.id} row={row} before={source.content} after={after}
      onClose={close} onSelect={content => { onSelect(row.target, content); close() }} />
      : <AssignmentFollowUp key={row.target.id} source={source} row={row} onClose={close}
        attempts={attempts.current}
        onSave={() => { setSaved(current => new Set(current).add(row.target.id)); close() }} />)}
  </>
}

function comparableRequirements(requirements: ShareContent['submission_requirements']) {
  return JSON.stringify(normalizeAssignmentSubmissionRequirementDrafts(requirements)
    .map(({ id: _id, position: _position, ...values }) => values))
}

function CompareAssignmentChanges({ row, before, after, onClose, onSelect }: {
  row: AssignmentShareRow
  before: ShareContent
  after: ShareContent
  onClose: () => void
  onSelect: (content?: ShareContent) => void
}) {
  const { target, plan, selected } = row
  const [content, setContent] = useState(selected ?? plan.proposed)
  const [editingRequirements, setEditingRequirements] = useState(false)
  const titleId = useId()
  const changedLines = lessonShareChangedLines(before.instructions_markdown, after.instructions_markdown)
  const changed = content.title.trim() !== target.title || content.instructions_markdown !== target.instructions_markdown
    || comparableRequirements(content.submission_requirements) !== comparableRequirements(target.submission_requirements)
  return <DialogPanel isOpen onClose={onClose} ariaLabelledBy={titleId} maxWidth="max-w-lg" viewportPaddingClassName="p-2 sm:p-4">
    <h2 id={titleId} className="break-words text-lg font-semibold">Update {target.section}?</h2>
    <p className="shrink-0 text-sm text-text-muted"><DueDate target={target} /></p>
    <div className="min-h-0 space-y-4 overflow-y-auto break-words py-3 text-sm">
      {plan.instructionsChanged && <div className="flex flex-wrap items-center gap-2 whitespace-pre-wrap rounded-control bg-info-bg px-3 py-2">
        <span className="min-w-0"><span className="sr-only">Source before </span>{changedLines.before || 'No text'}</span>
        <ArrowRight className="size-4 shrink-0" aria-hidden="true" />
        <span className="min-w-0 font-medium"><span className="sr-only">Source after </span>{changedLines.after || 'Removed'}</span>
      </div>}
      {plan.titleChanged && <div className="space-y-2">
        <p className="text-text-muted">Current title · {target.title}</p>
        {after.title !== content.title && <p className="text-text-muted">Source title · {after.title}</p>}
        <FormField label="Proposed title"><Input value={content.title} maxLength={500}
          onChange={event => setContent({ ...content, title: event.target.value })} /></FormField>
      </div>}
      {plan.instructionsChanged && <>
        <div>
          <p className="font-medium">Current {target.section} instructions</p>
          <div className="mt-1 whitespace-pre-wrap rounded-control bg-surface-2 px-3 py-2">{target.instructions_markdown || 'No instructions'}</div>
        </div>
        <FormField label={`Proposed ${target.section} instructions`}>
          <AutoGrowingTextarea rows={4} value={content.instructions_markdown} className={textareaClass}
            onChange={event => setContent({ ...content, instructions_markdown: event.target.value })} />
        </FormField>
      </>}
      {plan.requirementsChanged && <div className="space-y-2">
        <p className="font-medium">Current requirements</p>
        <RequirementsSummary requirements={target.submission_requirements} />
        {comparableRequirements(after.submission_requirements) !== comparableRequirements(content.submission_requirements) && <>
          <p className="font-medium">Source requirements</p>
          <RequirementsSummary requirements={after.submission_requirements} />
        </>}
        <div className="flex items-center justify-between gap-2">
          <p className="font-medium">Proposed requirements</p>
          <Button type="button" size="sm" variant="ghost" className="min-h-11" aria-expanded={editingRequirements}
            onClick={() => setEditingRequirements(!editingRequirements)}>{editingRequirements ? 'Done' : 'Edit'}</Button>
        </div>
        {editingRequirements
          ? <AssignmentSubmissionRequirementsEditor requirements={content.submission_requirements}
              onChange={requirements => setContent({ ...content, submission_requirements: requirements })} />
          : <RequirementsSummary requirements={content.submission_requirements} />}
      </div>}
    </div>
    <div className="flex shrink-0 flex-wrap justify-end gap-2 pt-2">
      <Button type="button" size="sm" className="min-h-11" variant="ghost" aria-label={`Keep ${target.section} as is`}
        onClick={() => onSelect()}>Keep as is</Button>
      <Button type="button" size="sm" className="min-h-11 min-w-0 break-words" disabled={!content.title.trim() || !changed}
        onClick={() => onSelect({ ...content, title: content.title.trim() })}>Include {target.section}</Button>
    </div>
  </DialogPanel>
}

function AssignmentFollowUp({ source, row, attempts, onClose, onSave }: {
  source: AssignmentShareSource
  row: AssignmentShareRow
  attempts: Map<string, FollowUpAttempt>
  onClose: () => void
  onSave: () => void
}) {
  const { target, plan } = row
  const attemptKey = `${target.id}:${target.revision}`
  const [content, setContent] = useState(() => attempts.get(attemptKey)?.content ?? plan.followUp)
  const [uncertain, setUncertain] = useState(() => attempts.get(attemptKey)?.uncertain ?? false)
  const [error, setError] = useState('')
  const uncertainMessage = `The draft save could not be confirmed. Retry the same draft or check Classwork in ${target.section}.`
  const [busy, setBusy] = useState(false)
  const titleId = useId()
  const active = useRef(false)
  const pending = useRef(false)
  useLayoutEffect(() => {
    active.current = true
    return () => { active.current = false }
  }, [])

  async function save() {
    if (pending.current || !content.title.trim() || !content.instructions_markdown.trim()) return
    pending.current = true
    setBusy(true)
    setError('')
    const previous = attempts.get(attemptKey)
    const request = previous?.content === content ? previous : { id: crypto.randomUUID(), content, uncertain: false }
    attempts.set(attemptKey, request)
    try {
      await requestAssignmentSharing<{ id: string }>({ action: 'follow_up', sourceId: source.id, sourceRevision: source.revision,
        target: assignmentShareIdentity(target), requestId: request.id, content: { ...content, title: content.title.trim() } }, 'Unable to save the follow-up draft')
      attempts.delete(attemptKey)
      invalidateAssignmentLists('teacher', target.classroom_id)
      if (active.current) onSave()
    } catch (cause: unknown) {
      const resultUncertain = request.uncertain || !(cause instanceof ApiError) || cause.statusCode >= 500 || cause.statusCode === 408
      if (resultUncertain) attempts.set(attemptKey, { ...request, uncertain: true })
      else attempts.delete(attemptKey)
      if (active.current) {
        setUncertain(resultUncertain)
        setError(cause instanceof ApiError && cause.statusCode < 500 ? cause.message : '')
      }
    } finally {
      pending.current = false
      if (active.current) setBusy(false)
    }
  }

  return <DialogPanel isOpen onClose={onClose} closeDisabled={busy} ariaLabelledBy={titleId} maxWidth="max-w-lg" viewportPaddingClassName="p-2 sm:p-4">
    <h2 id={titleId} className="break-words text-lg font-semibold">{target.section} follow-up</h2>
    <p className="shrink-0 text-sm text-text-muted">Private draft · <DueDate target={target} /></p>
    <div className="min-h-0 space-y-4 overflow-y-auto break-words py-3 text-sm">
      <div className="flex gap-2 rounded-control bg-surface-2 px-3 py-2">
        <LockKeyhole className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
        <div><p className="font-medium">{target.title} stays unchanged</p>
          <p className="text-text-muted">{submissionLabel(target)}. No one needs to resubmit.</p>
        </div>
      </div>
      <FormField label="Title" required><Input value={content.title} maxLength={500} disabled={busy || uncertain}
        onChange={event => setContent({ ...content, title: event.target.value })} /></FormField>
      <FormField label="Instructions" required><AutoGrowingTextarea rows={4} className={textareaClass} value={content.instructions_markdown} disabled={busy || uncertain}
        onChange={event => setContent({ ...content, instructions_markdown: event.target.value })} /></FormField>
      {content.submission_requirements.length > 0 && <div className="space-y-1">
        <p className="font-medium">Requirements</p>
        <RequirementsSummary requirements={content.submission_requirements} />
      </div>}
      {(error || uncertain) && <p role="alert" className="text-danger">{error || uncertainMessage}</p>}
    </div>
    <div className="flex shrink-0 flex-wrap justify-end gap-2 pt-2">
      <Button type="button" variant="ghost" size="sm" className="min-h-11" disabled={busy} onClick={onClose}>Back</Button>
      <Button type="button" size="sm" className="min-h-11" disabled={busy || !content.title.trim() || !content.instructions_markdown.trim()}
        onClick={() => void save()}>{busy ? 'Saving draft…' : uncertain ? 'Retry draft save' : 'Save draft'}</Button>
    </div>
  </DialogPanel>
}
