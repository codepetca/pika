'use client'

import { useId } from 'react'
import { ChevronDown, Copy } from 'lucide-react'
import { Button, Input } from '@/ui'
import type { FollowUpDraftPayload } from '@/lib/validations/teacher-follow-up'

export function TeacherFollowUpEmail({ payload, addresses, classroom, busy, onChange, onCopy }: {
  payload: FollowUpDraftPayload; addresses: string[]; classroom: string; busy: boolean
  onChange: (patch: Partial<FollowUpDraftPayload>) => void; onCopy: (kind: 'addresses' | 'subject' | 'body') => void
}) {
  const id = useId()
  const copyButton = (kind: 'addresses' | 'subject' | 'body', label: string) => (
    <Button type="button" variant="ghost" size="sm" className="shrink-0 gap-1 px-1 text-primary" disabled={busy} onClick={() => onCopy(kind)}>
      <Copy className="h-4 w-4" aria-hidden="true" />{label}
    </Button>
  )
  return <div className="space-y-4 p-4">
    <div className="rounded-control bg-surface-selected p-3 text-sm">
      {payload.personalized ? <p className="break-all">{addresses[0] ?? 'Address unavailable'}</p> : addresses.length === 0 ? <p>Addresses unavailable</p> : <details>
        <summary className="flex cursor-pointer items-center gap-1 font-semibold">{addresses.length} {addresses.length === 1 ? 'student' : 'students'} <ChevronDown className="h-4 w-4" aria-hidden="true" /></summary>
        <ul className="mt-2 break-all text-xs">{addresses.map(address => <li key={address}>{address}</li>)}</ul>
      </details>}
      <div className="flex items-center justify-between gap-1">
        <p className="min-w-0 text-xs text-text-muted">{classroom}{payload.selection.reason && ` · ${{ missing: 'Missing work', missed: 'Missed tests', below60: 'Below 60%' }[payload.selection.reason]}`}</p>
        {copyButton('addresses', payload.personalized ? 'Copy address' : 'Copy BCC')}
      </div>
    </div>
    {(['subject', 'body'] as const).map(kind => <div key={kind} className="text-sm">
      <div className="flex items-center justify-between">
        <label htmlFor={`${id}-${kind}`} className="font-medium">{kind === 'subject' ? 'Subject' : 'Message'}</label>
        {copyButton(kind, kind === 'body' ? 'Copy message' : 'Copy subject')}
      </div>
      {kind === 'subject' ? <Input id={`${id}-${kind}`} disabled={busy} value={payload.subject} maxLength={500} onChange={event => onChange({ subject: event.target.value })} /> :
        <textarea id={`${id}-${kind}`} className="w-full rounded-control border border-border bg-surface px-3 py-2 text-sm text-text-default" disabled={busy} value={payload.body} rows={8} maxLength={30000} onChange={event => onChange({ body: event.target.value })} />}
    </div>)}
    {!payload.personalized && <p className="text-xs text-text-muted">Paste addresses into BCC in school email.</p>}
  </div>
}
