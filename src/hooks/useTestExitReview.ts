'use client'

import { useCallback, useRef, useState } from 'react'
import type { TeacherTestGradingStudentRow } from '@/lib/test-api-contract'
import { getTestExitCount } from '@/lib/tests'

type ExitRecord = { total: number; reviewedThrough: number }

/** Session-only acknowledgement of exits received after this workspace's baseline. */
export function useTestExitReview() {
  const owner = useRef<string | null>(null)
  const records = useRef(new Map<string, ExitRecord>())
  const [pending, setPending] = useState<ReadonlyMap<string, number>>(() => new Map())

  const publish = useCallback(() => {
    const next = new Map<string, number>()
    records.current.forEach(({ total, reviewedThrough }, studentId) => {
      if (total > reviewedThrough) next.set(studentId, total - reviewedThrough)
    })
    setPending(previous => previous.size === next.size &&
      [...next].every(([id, count]) => previous.get(id) === count) ? previous : next)
  }, [])

  const reset = useCallback(() => {
    owner.current = null
    records.current = new Map()
    publish()
  }, [publish])

  const record = useCallback((testId: string, students: TeacherTestGradingStudentRow[]) => {
    const previous = owner.current === testId ? records.current : new Map<string, ExitRecord>()
    owner.current = testId
    const next = new Map<string, ExitRecord>()
    for (const student of students) {
      // The canonical count already deduplicates overlapping focus/window signals.
      const total = getTestExitCount(student.focus_summary)
      const existing = previous.get(student.student_id)
      next.set(student.student_id, {
        total,
        // First observations are historical. A corrected lower total rebases safely.
        reviewedThrough: Math.min(existing?.reviewedThrough ?? total, total),
      })
    }
    records.current = next
    publish()
  }, [publish])

  const review = useCallback((studentId: string, displayedExitCount: number) => {
    const existing = records.current.get(studentId)
    if (!existing || !Number.isFinite(displayedExitCount)) return
    // Acknowledge only the total rendered to the teacher, preserving newer arrivals.
    const reviewedThrough = Math.max(existing.reviewedThrough,
      Math.min(existing.total, Math.max(0, Math.trunc(displayedExitCount))))
    records.current.set(studentId, { ...existing, reviewedThrough })
    publish()
  }, [publish])

  return { pending, record, reset, review }
}
