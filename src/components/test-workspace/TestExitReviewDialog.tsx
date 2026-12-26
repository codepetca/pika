'use client'

import { Check } from 'lucide-react'
import { useEffect, useId, useRef, type ReactNode } from 'react'
import type { TeacherTestGradingStudentRow } from '@/lib/test-api-contract'
import { testStudentLabel } from '@/lib/teacher-test-roster'
import { getTestExitCount } from '@/lib/tests'
import { Card, DialogPanel, IconButton } from '@/ui'

export interface TestExitReviewDialogProps {
  isOpen: boolean
  onClose: () => void
  students: TeacherTestGradingStudentRow[]
  pending: ReadonlyMap<string, number>
  /** The acknowledged count is the total displayed, rather than the new-exit delta. */
  onReview: (studentId: string, displayedExitCount: number) => void
  initialStudentId: string | null
}

function countLabel(count: number, singular: string, plural = `${singular}s`) {
  return `${count} ${count === 1 ? singular : plural}`
}

function awayDuration(seconds: number) {
  const total = Number.isFinite(seconds) ? Math.max(0, Math.round(seconds)) : 0
  const minutes = Math.floor(total / 60)
  const remainder = total % 60
  return minutes > 0 ? `${minutes}m ${remainder}s` : `${remainder}s`
}

export function TestExitReviewDialog({
  isOpen, onClose, students, pending, onReview, initialStudentId,
}: TestExitReviewDialogProps) {
  const titleId = useId()
  const rows = useRef(new Map<string, HTMLLIElement>())
  const locatedStudent = useRef<string | null>(null)

  useEffect(() => {
    if (!isOpen) {
      locatedStudent.current = null
      return
    }
    if (!initialStudentId || locatedStudent.current === initialStudentId) return
    const row = rows.current.get(initialStudentId)
    if (!row) return
    locatedStudent.current = initialStudentId
    row.scrollIntoView?.({ block: 'nearest' })
    row.focus({ preventScroll: true })
  }, [isOpen, initialStudentId, students])

  const withExits = students.filter(student => getTestExitCount(student.focus_summary) > 0)
  const toReview = withExits.filter(student => (pending.get(student.student_id) ?? 0) > 0)
  const earlier = withExits.filter(student => !pending.get(student.student_id))
  const contents: ReactNode[] = []

  for (const [group, label, groupStudents] of [
    ['pending', 'To review', toReview],
    ['earlier', 'Earlier', earlier],
  ] as const) {
    if (groupStudents.length === 0) continue
    contents.push(
      <li key={`group-${group}`} className={group === 'earlier' && toReview.length > 0 ? 'mt-4 border-t border-border pt-3' : ''}>
        <h3 className="pb-2 text-sm font-medium text-text-muted">{label} ({groupStudents.length})</h3>
      </li>
    )
    groupStudents.forEach(student => {
      const total = getTestExitCount(student.focus_summary)
      const newCount = pending.get(student.student_id) ?? 0
      const summary = student.focus_summary
      const name = testStudentLabel(student)
      const nameId = `${titleId}-${encodeURIComponent(student.student_id)}`
      const reasons: string[] = []
      if (summary?.away_count) reasons.push(`Test lost focus ${summary.away_count === 1 ? 'once' : `${summary.away_count} times`}`)
      if (summary?.window_unmaximize_attempts) reasons.push(summary.window_unmaximize_attempts === 1
        ? 'Window or full-screen change' : `${summary.window_unmaximize_attempts} window or full-screen changes`)
      if (summary?.route_exit_attempts) reasons.push(summary.route_exit_attempts === 1
        ? 'Navigation attempt' : `${summary.route_exit_attempts} navigation attempts`)

      contents.push(
        <li
          key={`student-${student.student_id}`}
          ref={node => { if (node) rows.current.set(student.student_id, node); else rows.current.delete(student.student_id) }}
          tabIndex={-1}
          aria-labelledby={nameId}
          className="group/exit mb-2 last:mb-0 focus:outline-none"
        >
          <Card
            interactive={newCount > 0}
            tone={newCount > 0 ? 'default' : 'muted'}
            padding="none"
            className="relative flex items-center gap-2 border border-border px-3 py-2 shadow-none group-focus-visible/exit:ring-2 group-focus-visible/exit:ring-inset group-focus-visible/exit:ring-focus"
          >
            <div id={`${nameId}-details`} className="min-w-0 flex-1">
              <div className="break-words text-sm">
                <h4 id={nameId} className="inline font-semibold text-text-default">{name}</h4>
                {newCount > 0 && <span className="ml-2 whitespace-nowrap rounded-badge bg-warning-bg px-2 py-0.5 text-xs font-medium text-warning">{newCount} new</span>}
              </div>
              <p className="text-pretty text-xs leading-5 text-text-muted">
                {countLabel(total, 'exit')}
                {(summary?.away_total_seconds ?? 0) > 0 && ` · ${awayDuration(summary!.away_total_seconds)} away in total`}
              </p>
              {reasons.map(reason => <p key={reason} className="text-xs leading-5 text-text-muted">{reason}</p>)}
            </div>
            {newCount > 0 && (
              // Stretch the button's hit area to the card without a second focus stop.
              <IconButton
                variant="ghost"
                icon={Check}
                label={`Mark reviewed for ${name}`}
                tooltip="Mark reviewed"
                aria-describedby={`${nameId}-details`}
                className="-mr-1 cursor-pointer rounded-full bg-info-bg text-primary after:absolute after:inset-0 after:rounded-card hover:bg-info-bg-hover hover:text-primary"
                onClick={() => {
                  // Keep focus on the same keyed row when its action disappears.
                  rows.current.get(student.student_id)?.focus({ preventScroll: true })
                  onReview(student.student_id, total)
                }}
              />
            )}
          </Card>
        </li>
      )
    })
  }

  return (
    <DialogPanel isOpen={isOpen} onClose={onClose} maxWidth="max-w-md" ariaLabelledBy={titleId}>
      <h2 id={titleId} className="text-base font-semibold text-text-default">Test exits</h2>
      <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain">
        {contents.length > 0 ? <ul>{contents}</ul> : <p className="py-2 text-sm text-text-muted">No test exits recorded.</p>}
      </div>
      {withExits.length > 0 && (
        <p className="mt-2 shrink-0 text-xs leading-5 text-text-muted">Exits don’t show intent.</p>
      )}
    </DialogPanel>
  )
}
