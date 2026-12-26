'use client'

import { useEffect, useId, useRef, type ReactNode } from 'react'
import type { TeacherTestGradingStudentRow } from '@/lib/test-api-contract'
import { testStudentLabel } from '@/lib/teacher-test-roster'
import { getTestExitCount } from '@/lib/tests'
import { Button, DialogPanel } from '@/ui'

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
      <li key={`group-${group}`} className={group === 'earlier' && toReview.length > 0 ? 'pt-4' : ''}>
        <h3 className="pb-1 text-sm font-medium text-text-muted">{label} ({groupStudents.length})</h3>
      </li>
    )
    groupStudents.forEach((student, index) => {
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
          className={`py-2 focus:outline-none focus-visible:ring-2 focus-visible:ring-focus rounded-control ${index > 0 ? 'border-t border-border' : ''}`}
        >
          <div className="grid grid-cols-[minmax(0,1fr)_auto] grid-rows-[auto_1fr] gap-x-2">
            <div className="min-w-0 break-words text-sm">
              <h4 id={nameId} className="inline font-semibold text-text-default">{name}</h4>
              {newCount > 0 && <span className="ml-2 whitespace-nowrap rounded-badge bg-warning-bg px-2 py-0.5 text-xs font-medium text-warning">{newCount} new</span>}
            </div>
            {newCount > 0 && (
              <Button
                variant="ghost" size="xs" className="col-start-2 row-span-2 row-start-1 -my-0.5 self-start text-primary"
                aria-label={`Mark reviewed for ${name}`}
                onClick={() => {
                  // Keep focus on the same keyed row when its action disappears.
                  rows.current.get(student.student_id)?.focus({ preventScroll: true })
                  onReview(student.student_id, total)
                }}
              >Mark reviewed</Button>
            )}
            <p className="col-start-1 text-pretty text-xs leading-5 text-text-muted">
              {countLabel(total, 'exit')}
              {(summary?.away_total_seconds ?? 0) > 0 && ` · ${awayDuration(summary!.away_total_seconds)} away in total`}
            </p>
          </div>
          {reasons.map(reason => <p key={reason} className="text-xs leading-5 text-text-muted">{reason}</p>)}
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
      <p className="mt-3 shrink-0 border-t border-border pt-3 text-xs leading-5 text-text-muted">
        Pika records changes in test activity. It can’t tell why they happened.
      </p>
    </DialogPanel>
  )
}
