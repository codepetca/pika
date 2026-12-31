'use client'

import { useId } from 'react'
import { Check, ChevronDown, Copy } from 'lucide-react'
import { Button, Input } from '@/ui'
import type { FollowUpDraftPayload } from '@/lib/validations/teacher-follow-up'

const order = ['addresses', 'subject', 'body'] as const
export type CopyField = typeof order[number]

export function TeacherFollowUpEmail({ payload, addresses, classroom, busy, copied, copying, recipientNotice, onChange, onCopy }: {
  payload: FollowUpDraftPayload; addresses: string[]; classroom: string; busy: boolean
  copied: Partial<Record<CopyField, boolean>>; copying: CopyField | null; recipientNotice: string
  onChange: (field: 'subject' | 'body', value: string) => void; onCopy: (kind: CopyField) => void
}) {
  const id = useId()
  const next = order.find(field => !copied[field])
  const copyButton = (kind: CopyField, field: string) => {
    const done = copied[kind]
    const statusId = `${id}-${kind}-status`
    const action = copying === kind ? 'Copying' : done ? 'Copied' : 'Copy'
    const Icon = done ? Check : Copy
    return <Button type="button" variant="ghost" size="sm" aria-label={action + ' ' + field} aria-describedby={statusId}
      aria-disabled={busy} onClick={() => { if (!busy) onCopy(kind) }}
      className={`min-w-20 shrink-0 gap-1.5 whitespace-nowrap px-2 sm:min-w-24 ${done ? 'text-success hover:text-success' : kind === next ? 'bg-surface-selected font-semibold text-primary' : 'text-primary'}`}>
      <Icon className="h-4 w-4" aria-hidden="true" />
      {action}
      <span id={statusId} role="status" className="sr-only">
        {copying === kind ? 'Working' : done ? 'Select to copy again.' : kind === next ? 'Next to copy' : ''}
      </span>
    </Button>
  }
  return <div className="px-3 pb-3 sm:px-4 sm:pb-4">
    <div className={`flex items-start justify-between gap-2 border-t border-border py-2 text-sm ${recipientNotice ? '' : 'border-b'}`}>
      <div className="min-w-0 flex-1">
        {payload.personalized ? <p className="break-all py-1 font-semibold">{addresses[0] ?? 'Address unavailable'}</p> : addresses.length === 0 ? <p>Addresses unavailable</p> : <details className="group">
          <summary className="flex min-h-11 cursor-pointer flex-wrap items-center gap-1 font-semibold">
            BCC · <span>{addresses.length} {addresses.length === 1 ? 'student' : 'students'}</span>
            <ChevronDown className="h-4 w-4 group-open:rotate-180" aria-hidden="true" />
          </summary>
          <ul className="mb-2 break-all text-xs">{addresses.map(address => <li key={address}>{address}</li>)}</ul>
        </details>}
        <p className="break-words text-xs text-text-muted">{classroom}{payload.selection.reason && ` · ${{ missing: 'Missing work', missed: 'Missed tests', below60: 'Below 60%' }[payload.selection.reason]}`}</p>
      </div>
      {copyButton('addresses', payload.personalized ? 'address' : 'BCC')}
    </div>
    {recipientNotice && <p role="status" className="rounded-control bg-surface-3 px-3 py-2 text-sm text-text-muted">{recipientNotice}</p>}
    {(['subject', 'body'] as const).map(kind => <div key={kind} className="mt-2 text-sm">
      <div className="mb-1 flex items-center justify-between">
        <label htmlFor={`${id}-${kind}`} className="font-semibold">{kind === 'subject' ? 'Subject' : 'Message'}</label>
        {copyButton(kind, kind === 'body' ? 'message' : 'subject')}
      </div>
      {kind === 'subject' ? <Input id={`${id}-${kind}`} disabled={busy} value={payload.subject} maxLength={500} onChange={event => onChange(kind, event.target.value)} /> :
        <textarea id={`${id}-${kind}`} className="block w-full rounded-control border border-border bg-surface px-3 py-2 text-sm text-text-default" disabled={busy} value={payload.body} rows={8} maxLength={30000} onChange={event => onChange(kind, event.target.value)} />}
    </div>)}
  </div>
}
