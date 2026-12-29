'use client'

import { Button } from '@/ui'
import type { FollowUpDetails, FollowUpReason } from '@/lib/teacher-follow-up'
import type { FollowUpSelection } from '@/lib/validations/teacher-follow-up'
import { followUpDate } from '@/lib/teacher-follow-up-email'

type Row = FollowUpDetails['enrollments'][number]
export function TeacherFollowUpDetail({ rows, roomTitle, reason, busy, onEmail }: {
  rows: Row[]; roomTitle: (id: string) => string; reason: FollowUpReason | null; busy: boolean
  onEmail: (selection: FollowUpSelection, personalized: boolean) => void
}) {
  return <div className="px-4">{rows.map(row => <section key={row.enrollmentId} className="space-y-2 border-b border-border py-3 text-sm">
    <h3 className="font-semibold">{roomTitle(row.classroomId)}</h3>
    {row.missing.map(item => <p key={item.id}><strong>{item.title}</strong><span className="block text-text-muted">Due {followUpDate(item.due_at)} · No submission</span></p>)}
    {row.missed.map(item => <p key={item.id}><strong>{item.title}</strong><span className="block text-text-muted">No attempt</span></p>)}
    {row.reasons.includes('below60') && row.finalPercent != null && <p>Grade: {row.finalPercent}%</p>}
    {row.lastContact && <p className="text-xs text-text-muted">Last contacted {followUpDate(row.lastContact.contacted_at)} · {row.lastContact.audience}</p>}
    <div className="flex gap-2">{(['student', 'guardian'] as const).map(audience => <Button key={audience} variant="secondary" size="sm" disabled={busy || (audience === 'guardian' && !row.guardianAvailable)} onClick={() => onEmail({ enrollmentIds: [row.enrollmentId], classroomId: row.classroomId, reason, audience }, true)}>Email {audience}</Button>)}</div>
    {!row.guardianAvailable && <p className="text-xs text-text-muted">Guardian address unavailable or ambiguous. Review it in Roster.</p>}
  </section>)}</div>
}
