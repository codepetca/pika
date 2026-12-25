import { useState } from 'react'
import type { ArchiveFeedback } from '@/lib/classroom-archive-feedback'
import { Button } from '@/ui'

export function ArchiveNotice({ feedback, busy, onCheck }: {
  feedback: ArchiveFeedback
  busy: boolean
  onCheck: () => void
}) {
  const [copy, setCopy] = useState<'copied' | 'manual'>()
  const { attempt, status } = feedback
  const restore = attempt.kind === 'restore'
  const messages = {
    restored: 'Restored to Archived. Students still can’t access this classroom.',
    copied: 'Your recovery copy is up to date.',
    blocked: restore
      ? 'Pika couldn’t verify this restore. Contact support before trying again.'
      : 'Pika couldn’t verify this recovery copy. Contact support before trying again.',
    unavailable: restore ? 'Restore is unavailable right now.' : 'Recovery copies are unavailable right now.',
    retry: restore ? 'The archive couldn’t be read. Try restoring it again.' : 'The copy didn’t finish. Try again.',
    reported: restore ? 'Restore completed. Check whether this classroom is ready.' : 'Copy created. Check its status.',
    check: restore ? 'We couldn’t confirm whether this classroom was restored.' : 'We couldn’t confirm the recovery copy.',
  }
  const pending = status === 'check' || status === 'reported'
  const support = pending || status === 'blocked' || status === 'unavailable'
  async function copyReference() {
    try {
      await navigator.clipboard.writeText(attempt.operationId)
      setCopy('copied')
    } catch {
      setCopy('manual')
    }
  }
  return (
    <div className="min-w-0 space-y-1 text-sm lg:col-span-full">
      <p role="status" className="text-text-default">{messages[status]}</p>
      {support && (
        <div className="flex flex-wrap items-center gap-1">
          {pending && (
            <Button type="button" variant="surface" size="sm" disabled={busy} onClick={onCheck}>
              Check status
            </Button>
          )}
          <Button type="button" variant="ghost" size="sm" onClick={() => void copyReference()}>
            Copy support reference
          </Button>
        </div>
      )}
      {support && copy && (
        <span role="status" className="break-all text-xs text-text-muted">
          {copy === 'copied' ? 'Reference copied' : `Support reference: ${attempt.operationId}`}
        </span>
      )}
    </div>
  )
}
