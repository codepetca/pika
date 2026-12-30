'use client'

import { createPortal } from 'react-dom'
import { useId, useLayoutEffect, useRef } from 'react'
import { ArrowRight, Check, X } from 'lucide-react'
import { AutoGrowingTextarea } from '@/components/assessment/AutoGrowingTextarea'
import { useLessonSharing } from '@/hooks/useLessonSharing'
import { lessonShareChangedLines, type LessonShareOffer } from '@/lib/lesson-sharing-client'
import { Button, DialogPanel, FormField, IconButton } from '@/ui'

const dateLabel = new Intl.DateTimeFormat('en-CA', {
  weekday: 'short', month: 'short', day: 'numeric', timeZone: 'UTC',
})

function LessonDate({ date }: { date: string }) {
  return <time className="text-text-muted" dateTime={date}>{dateLabel.format(new Date(`${date}T12:00:00Z`))}</time>
}

type Props = { focusFallback?: () => HTMLElement | null | undefined; stripHost?: HTMLElement | null; teacherId: string; offer: LessonShareOffer; onChange: () => void; onEmpty?: () => void }

export function LessonSharing(props: Props) {
  const { teacherId, offer } = props
  return <SharingSession key={`${teacherId}:${offer.source.id}:${offer.source.updated_at}`} {...props} />
}

function SharingSession({ focusFallback, stripHost, teacherId, offer, onChange, onEmpty }: Props) {
  const state = useLessonSharing(teacherId, offer, onChange, onEmpty)
  const titleId = useId()
  const comparing = state.comparison
  const change = comparing && lessonShareChangedLines(offer.before, offer.after)
  const currentLayout = useRef({ stripHost, focusFallback })
  useLayoutEffect(() => { currentLayout.current = { stripHost, focusFallback } }, [stripHost, focusFallback])
  function restoreFocus() {
    // The modal normally returns to its opener. Keep original removes it,
    // and rotating Week replaces it with the other layout's button.
    const fallback = currentLayout.current.focusFallback?.()
    requestAnimationFrame(() => {
      if (document.activeElement !== document.body) return
      const action = currentLayout.current.stripHost?.querySelector<HTMLElement>(`[data-share-target="${comparing?.target.classroom_id}"]`)
      for (const target of [action, currentLayout.current.focusFallback?.(), fallback]) {
        if (!target?.isConnected || target.closest('[inert], [hidden], [aria-hidden="true"], :disabled')) continue
        target.focus()
        if (document.activeElement === target) break
      }
    })
  }
  const strip = <>
    {state.rows.map(row => {
      const { title, date, classroom_id } = row.target
      const matches = row.original === offer.before
      const action = row.updated ? 'Undo' : matches ? 'Apply' : 'Compare changes'
      const destination = title + ', ' + dateLabel.format(new Date(date + 'T12:00:00Z'))
      const prompt = row.updated ? `${title} updated` : matches ? `Also update ${title}?` : `${title} has edits`
      return (
        <div key={classroom_id} className="flex min-w-0 flex-wrap items-center justify-center gap-x-1 border-t border-border bg-info-bg px-2 py-1 text-sm text-text-default sm:gap-x-2">
          <div role="status" className="min-w-0 flex-1 break-words pl-1 sm:max-w-lg sm:flex-none">
            <span className="font-medium">{row.updated && <Check aria-hidden="true" className="mr-1 inline size-4" />}{prompt}</span>
            <span className="block text-xs sm:ml-2 sm:inline sm:text-sm"><LessonDate date={date} /></span>
          </div>
          <Button aria-label={action + ' — ' + destination} data-share-target={classroom_id} type="button" variant="surface" size="sm" className="min-h-11 px-2 text-primary sm:px-3" disabled={state.busy || state.blocked.includes(classroom_id)}
            onClick={() => row.updated ? void state.update(row, row.original, true) : matches ? void state.update(row, offer.after) : state.compare(row)}>
            {action}
          </Button>
          <IconButton label={`Dismiss ${destination}`} tooltip="Dismiss" icon={X} variant="ghost" disabled={state.busy} onClick={() => state.dismiss(row)} />
        </div>
      )
    })}
    {state.error && !comparing && <div className="flex items-center justify-center gap-2 bg-info-bg px-3 text-sm">
      <p role="alert" className="text-danger">{state.error}</p>
      <IconButton label="Dismiss error" tooltip="Dismiss" icon={X} variant="ghost" onClick={() => { state.setError(''); if (!state.rows.length) onEmpty?.() }} />
    </div>}
  </>
  return <>
    {stripHost === undefined ? strip : stripHost && createPortal(strip, stripHost)}
    {comparing && change && (
      <DialogPanel isOpen onClose={() => { restoreFocus(); state.setComparison(null) }} closeDisabled={state.busy} ariaLabelledBy={titleId} maxWidth="max-w-lg">
        <div className="break-words pr-8">
          <h2 id={titleId} className="text-lg font-semibold">Update {comparing.target.title}?</h2>
          <div className="text-sm"><LessonDate date={comparing.target.date} /></div>
        </div>
        <div className="min-h-0 space-y-4 overflow-y-auto py-3 text-sm">
          <div className="flex flex-wrap items-center gap-2 whitespace-pre-wrap break-words rounded-control bg-info-bg px-3 py-2">
            <span className="min-w-0"><span className="sr-only">Before </span>{change.before || 'Added'}</span>
            <ArrowRight className="size-4 shrink-0" aria-hidden="true" />
            <span className="min-w-0 font-medium"><span className="sr-only">After </span>{change.after || 'Removed'}</span>
          </div>
          <div>
            <p className="font-medium">Current lesson</p>
            <div className="mt-1 whitespace-pre-wrap break-words rounded-control bg-surface-2 px-3 py-2">{comparing.original}</div>
          </div>
          <FormField label="Proposed lesson">
            <AutoGrowingTextarea rows={4} className="max-h-64 min-h-24 w-full overflow-y-auto rounded-control border border-border-strong bg-surface px-3 py-2 text-text-default focus-visible:outline focus-visible:outline-2 focus-visible:outline-primary"
              value={state.draft} disabled={state.busy} onChange={event => state.setDraft(event.target.value)} />
          </FormField>
          {state.error && <p role="alert" className="text-danger">{state.error}</p>}
        </div>
        <div className="flex flex-wrap justify-end gap-2">
          <Button type="button" size="sm" className="min-h-11" variant="ghost" disabled={state.busy} onClick={() => { restoreFocus(); state.setComparison(null); state.dismiss(comparing) }}>Keep original</Button>
          <Button type="button" size="sm" className="min-h-11" disabled={state.busy || state.blocked.includes(comparing.target.classroom_id) || !state.draft.trim() || state.draft === comparing.original} onClick={() => void state.update(comparing, state.draft).then(restoreFocus)}>Update lesson</Button>
        </div>
      </DialogPanel>
    )}
  </>
}
