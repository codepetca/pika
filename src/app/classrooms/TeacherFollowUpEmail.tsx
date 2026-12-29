'use client'

import { formatInTimeZone } from 'date-fns-tz'
import { ChevronDown } from 'lucide-react'
import type { FollowUpDetails } from '@/lib/teacher-follow-up'
import type { FollowUpDraftPayload } from '@/lib/validations/teacher-follow-up'

export const followUpName = (row: FollowUpDetails['enrollments'][number]) => [row.firstName, row.lastName].filter(Boolean).join(' ') || 'Student'
export function followUpDate(value: string) {
  const date = new Date(value)
  return Number.isFinite(date.getTime()) ? formatInTimeZone(date, 'America/Toronto', 'MMM d, yyyy') : 'Date unavailable'
}
export function emailTemplate(selection: FollowUpDraftPayload['selection'], personalized: boolean) {
  const topic = selection.reason === 'missing' ? 'missing work' : selection.reason === 'missed' ? 'missed tests' : selection.reason === 'below60' ? 'progress' : 'schoolwork'
  const greeting = personalized && selection.audience === 'guardian' ? 'Hello,' : 'Hi,'
  return { subject: `${topic[0].toUpperCase()}${topic.slice(1)} reminder`, body: `${greeting}\n\nPlease check Classwork in Pika for ${topic}. ${selection.audience === 'guardian' ? 'Please let me know if your student needs help or more time.' : 'Submit it when you can, or let me know if you need help or more time.'}\n\nThank you!` }
}
export function TeacherFollowUpEmail({ payload, addresses, classroom, busy, onChange, onCopy }: {
  payload: FollowUpDraftPayload; addresses: string[]; classroom: string; busy: boolean
  onChange: (patch: Partial<FollowUpDraftPayload>) => void; onCopy: (kind: 'addresses' | 'subject' | 'body') => void
}) {
  const copyClass = 'text-xs font-semibold text-primary underline disabled:opacity-50'
  const fieldClass = 'mt-1 w-full rounded-control border border-border bg-surface px-3 py-2 text-sm text-text-default'
  return <div className="space-y-4 p-4">
    <div className="rounded-control bg-surface-selected p-3 text-sm">
      {payload.personalized ? <p className="break-all">{addresses[0] ?? 'Address unavailable'}</p> : <details><summary className="flex cursor-pointer items-center gap-1 font-semibold">{addresses.length} students <ChevronDown className="h-4 w-4" aria-hidden="true" /></summary><ul className="mt-2 break-all text-xs">{addresses.map(address => <li key={address}>{address}</li>)}</ul></details>}
      <p className="mt-1 text-xs text-text-muted">{classroom} · {payload.selection.reason ? ({ missing: 'Missing work', missed: 'Missed tests', below60: 'Below 60%' } as const)[payload.selection.reason] : 'All reasons'}</p>
      <button type="button" className={`${copyClass} mt-2`} disabled={busy} onClick={() => onCopy('addresses')}>{payload.personalized ? 'Copy address' : 'Copy BCC'}</button>
    </div>
    {(['subject', 'body'] as const).map(kind => <label key={kind} className="block text-sm font-medium">
      <span className="flex items-center justify-between">{kind === 'subject' ? 'Subject' : 'Message'}<button type="button" className={copyClass} disabled={busy} onClick={() => onCopy(kind)}>Copy {kind === 'body' ? 'message' : 'subject'}</button></span>
      {kind === 'subject' ? <input className={fieldClass} disabled={busy} value={payload.subject} maxLength={500} onChange={event => onChange({ subject: event.target.value })} /> : <textarea className={fieldClass} disabled={busy} value={payload.body} rows={8} maxLength={30000} onChange={event => onChange({ body: event.target.value })} />}
    </label>)}
    {!payload.personalized && <p className="text-xs text-text-muted">Paste addresses into BCC in school email.</p>}
  </div>
}
