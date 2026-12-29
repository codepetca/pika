'use client'

import { ChevronRight } from 'lucide-react'
import { selectNotRecentlyContacted, type FollowUpDetails, type FollowUpReason, type FollowUpStudent } from '@/lib/teacher-follow-up'
import { followUpDate, followUpName } from './TeacherFollowUpEmail'

export const reasonOptions: Array<{ value: FollowUpReason | null; label: string; short: string }> = [
  { value: null, label: 'All', short: 'All' },
  { value: 'missing', label: 'Missing work', short: 'Missing' },
  { value: 'missed', label: 'Missed tests', short: 'Missed' },
  { value: 'below60', label: 'Below 60%', short: '<60%' },
]
type Row = FollowUpDetails['enrollments'][number]

export function FollowUpFilters({ reason, counts, busy, onChange }: {
  reason: FollowUpReason | null; counts: (reason: FollowUpReason | null) => number
  busy: boolean; onChange: (reason: FollowUpReason | null) => void
}) {
  return <div aria-label="Reasons" className="flex shrink-0 gap-1 border-b border-border px-2 pb-2">
    {reasonOptions.map(option => <button key={option.label} type="button" disabled={busy}
      aria-pressed={reason === option.value} onClick={() => onChange(option.value)}
      className={`min-w-0 flex-[1_1_auto] whitespace-nowrap rounded-control px-1 py-2 text-xs font-semibold focus-visible:outline focus-visible:outline-2 focus-visible:outline-primary ${reason === option.value ? 'bg-primary-solid text-text-inverse' : 'bg-surface-selected text-text-default'}`}>
      <span className="sm:hidden">{option.short}</span><span className="hidden sm:inline">{option.label}</span> {counts(option.value)}
    </button>)}
  </div>
}

export function TeacherFollowUpList({ grouped, rowsFor, room, roomTitle, selected, busy, onSelect, onDetail }: {
  grouped: FollowUpStudent[]; rowsFor: (id: string) => Row[]; room: string | null
  roomTitle: (id: string) => string; selected: string[]; busy: boolean
  onSelect: (ids: string[]) => void; onDetail: (id: string) => void
}) {
  const eligible = selectNotRecentlyContacted(grouped, Date.now())
  const allSelected = eligible.length > 0 && eligible.every(id => selected.includes(id))
  return <>
    <label className="flex min-h-11 items-center gap-2 px-3 py-2 text-sm">
      <input type="checkbox" disabled={busy || !eligible.length} checked={allSelected}
        onChange={event => onSelect(event.target.checked ? eligible : selected.filter(id => !eligible.includes(id)))} />
      <span>Select all ({eligible.length}){eligible.length < grouped.length && <span className="block text-xs text-text-muted">Recently contacted students skipped</span>}</span>
    </label>
    {!grouped.length && <p className="px-3 py-4 text-text-muted">No students need follow up in this view.</p>}
    <div className="divide-y divide-border">
      {grouped.map(student => {
        const rows = rowsFor(student.studentId)
        const first = rows[0]
        if (!first) return null
        const lastContact = rows.map(row => row.lastContact?.contacted_at).filter((value): value is string => Boolean(value)).sort().at(-1)
        const grades = [...new Set(rows.filter(row => row.reasons.includes('below60') && row.finalPercent != null).map(row => row.finalPercent))]
        const selectedRow = selected.includes(student.studentId)
        return <div key={student.studentId} className={`flex items-center ${selectedRow ? 'bg-surface-selected' : ''}`}>
          <label className="flex min-h-11 min-w-11 items-center justify-center">
            <input aria-label={`Select ${followUpName(first)}`} type="checkbox" disabled={busy} className="h-5 w-5" checked={selectedRow}
              onChange={event => onSelect(event.target.checked ? [...selected, student.studentId] : selected.filter(id => id !== student.studentId))} />
          </label>
          <button type="button" disabled={busy} className="flex min-h-11 min-w-0 flex-1 items-center gap-2 py-2 pr-3 text-left hover:bg-surface-hover focus-visible:outline focus-visible:outline-2 focus-visible:outline-primary" onClick={() => onDetail(student.studentId)}>
            <span className="min-w-0 flex-1"><span className="block text-sm font-bold">{followUpName(first)}</span>
              {!room && <span className="block text-xs text-text-muted">{[...new Set(rows.map(row => roomTitle(row.classroomId)))].join(', ')}</span>}
              <span className="block text-xs text-text-muted">{[student.reasons.includes('missing') && 'Missing work', student.reasons.includes('missed') && 'Missed test'].filter(Boolean).join(' · ')}{grades.map(grade => <span key={grade} className="text-warning">{student.reasons.includes('missing') || student.reasons.includes('missed') ? ' · ' : ''}{grade}%</span>)}</span>
              {lastContact && <span className="block text-xs text-text-muted">Last contacted {followUpDate(lastContact)}</span>}
            </span><ChevronRight aria-hidden="true" className="h-4 w-4 shrink-0" />
          </button>
        </div>
      })}
    </div>
  </>
}
