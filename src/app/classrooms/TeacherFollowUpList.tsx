'use client'

import { useId } from 'react'
import { ChevronRight } from 'lucide-react'
import { followUpSections, type FollowUpDetails, type FollowUpReason, type FollowUpStudent } from '@/lib/teacher-follow-up'
import { followUpDate, followUpName } from '@/lib/teacher-follow-up-email'
import { Button, TableSelectionCheckbox } from '@/ui'

const reasonOptions: Array<{ value: FollowUpReason | null; label: string }> = [
  { value: null, label: 'All' },
  { value: 'missing', label: 'Missing work' },
  { value: 'missed', label: 'Missed tests' },
  { value: 'below60', label: 'Below 60%' },
]
type Row = FollowUpDetails['enrollments'][number]

export function FollowUpFilters({ reason, counts, busy, onChange }: {
  reason: FollowUpReason | null; counts: (reason: FollowUpReason | null) => number
  busy: boolean; onChange: (reason: FollowUpReason | null) => void
}) {
  return <div role="group" aria-label="Reasons" className="grid shrink-0 grid-cols-[0.65fr_1.2fr_1.1fr_1.05fr] border-b border-border px-1 sm:px-2">
    {reasonOptions.map(option => <Button key={option.label} type="button" variant="ghost" size="sm" disabled={busy}
      aria-pressed={reason === option.value} onClick={() => onChange(option.value)}
      className="min-h-11 min-w-11 flex-col-reverse gap-0 whitespace-normal rounded-none border-0 border-b-2 border-transparent px-0 py-1 text-xs text-text-muted aria-pressed:border-primary-solid aria-pressed:text-primary sm:flex-row sm:gap-1.5 sm:text-sm">
      <span>{option.label}</span>
      <span className="text-base font-semibold sm:text-sm">{counts(option.value)}</span>
    </Button>)}
  </div>
}

export function TeacherFollowUpList({ grouped, rowsFor, room, roomTitle, selected, busy, onSelect, onDetail }: {
  grouped: FollowUpStudent[]; rowsFor: (id: string) => Row[]; room: string | null
  roomTitle: (id: string) => string; selected: string[]; busy: boolean
  onSelect: (ids: string[]) => void; onDetail: (id: string) => void
}) {
  const { eligible, multiple, single, recent } = followUpSections(grouped, Date.now())
  const countId = useId()
  const recentId = useId()
  const allSelected = eligible.length > 0 && eligible.every(id => selected.includes(id))
  const sections = [
    { title: 'Multiple concerns', students: multiple, highlight: true },
    { title: 'One concern', students: single },
    { title: 'Recently contacted', students: recent },
  ]
  return <>
    <label className="flex min-h-11 items-center gap-2 px-3.5 py-1 text-sm">
      <TableSelectionCheckbox ariaLabel="Select all eligible students"
        aria-describedby={recent.length ? `${countId} ${recentId}` : countId}
        disabled={busy || !eligible.length} checked={allSelected}
        onChange={checked => onSelect(checked ? eligible : selected.filter(id => !eligible.includes(id)))} />
      <span id={countId} className="sr-only">{eligible.length} eligible.</span>
      <span className="shrink-0">Select all ({eligible.length})</span>
      {recent.length > 0 && <span id={recentId} className="ml-auto text-right text-xs text-text-muted">
        {recent.length} recent {recent.length === 1 ? 'contact' : 'contacts'} excluded<span className="sr-only"> from Select all for seven days</span>
      </span>}
    </label>
    {!grouped.length && <p className="px-3 py-4 text-text-muted">No students need follow up in this view.</p>}
    {sections.map(({ title, students, highlight }) => students.length > 0 && <section key={title}>
      <h3 className={`px-3.5 py-1.5 text-xs font-semibold ${highlight ? 'bg-info-bg text-primary' : 'bg-surface-hover text-text-muted'}`}>
        {title} ({students.length})
      </h3>
      <div className="divide-y divide-border">
        {students.map(student => <StudentRow key={student.studentId}
          student={student} rows={rowsFor(student.studentId)} roomTitle={room ? undefined : roomTitle}
          selected={selected.includes(student.studentId)} busy={busy}
          onCheck={checked => onSelect(checked ? [...selected, student.studentId] : selected.filter(id => id !== student.studentId))}
          onDetail={() => onDetail(student.studentId)} />)}
      </div>
    </section>)}
  </>
}

function StudentRow({ student, rows, roomTitle, selected, busy, onCheck, onDetail }: {
  student: FollowUpStudent; rows: Row[]; roomTitle?: (id: string) => string
  selected: boolean; busy: boolean; onCheck: (checked: boolean) => void; onDetail: () => void
}) {
  const first = rows[0]
  if (!first) return null
  const lastContact = rows.flatMap(row => row.lastContact ? [row.lastContact.contacted_at] : []).sort().at(-1)
  const grades = [...new Set(rows.flatMap(row =>
    row.reasons.includes('below60') && row.finalPercent != null ? [row.finalPercent] : []
  ))]
  const reasons = [student.reasons.includes('missing') && 'Missing work', student.reasons.includes('missed') && 'Missed test'].filter(Boolean).join(' · ')
  return <div className={`flex items-stretch ${selected ? 'bg-surface-selected' : ''}`}>
    <label className="flex min-h-11 min-w-11 items-center justify-center">
      <TableSelectionCheckbox ariaLabel={`Select ${followUpName(first)}`} disabled={busy} checked={selected}
        onChange={onCheck} />
    </label>
    <Button type="button" variant="ghost" size="sm" disabled={busy} className="min-h-11 min-w-0 flex-1 justify-start gap-1.5 whitespace-normal rounded-none py-1.5 pl-0 pr-3 text-left" onClick={onDetail}>
      <span className="min-w-0 flex-1 text-xs font-normal text-text-muted [overflow-wrap:anywhere]">
        <span className="flex flex-wrap items-baseline justify-between gap-x-2">
          <span className="text-sm font-semibold text-text-default">{followUpName(first)}</span>
          {roomTitle && <span className="font-medium">{[...new Set(rows.map(row => roomTitle(row.classroomId)))].join(', ')}</span>}
        </span>
        <span className="block">{reasons}{grades.map((grade, index) => <span key={grade} className="font-semibold text-warning">{reasons || index > 0 ? ' · ' : ''}{grade}%</span>)}</span>
        {lastContact && <span className="block">Last contacted {followUpDate(lastContact)}</span>}
      </span>
      <ChevronRight aria-hidden="true" className="h-4 w-4 shrink-0 text-text-muted" />
    </Button>
  </div>
}
