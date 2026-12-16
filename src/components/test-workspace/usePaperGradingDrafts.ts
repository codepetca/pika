import { useCallback, useEffect, useMemo, useState } from 'react'
import { fetchJSON } from '@/lib/request-cache'
import type { TeacherTestGradingStudentRow } from '@/lib/test-api-contract'
import type { PaperGradingDraftIndex as DraftIndex } from '@/lib/paper-grading-preview'
import type { PaperEdits } from './PaperBookletReview'

type Draft = DraftIndex['drafts'][number]

export function usePaperGradingDrafts(testId: string | null, students: TeacherTestGradingStudentRow[], refresh: number) {
  const [availability, setAvailability] = useState<{ id: string; available: boolean } | null>(null)
  const [index, setIndex] = useState<{ key: string; data?: DraftIndex } | null>(null)
  const [retry, setRetry] = useState(0)
  const onPaperAvailable = useCallback((id: string, available: boolean) => setAvailability({ id, available }), [])
  const hasPaper = availability?.id === testId ? availability.available : undefined
  const key = testId && hasPaper ? testId + ':' + refresh + ':' + retry : null
  // Retain only explicit edits while switching students in this Test. Never persist
  // scan images, or apply an edit to a different match, page selection or copy.
  const session = useMemo(() => ({ testId, localEdits: new Map<string, PaperEdits>() }), [testId])
  const { localEdits } = session
  useEffect(() => {
    const warn = (event: BeforeUnloadEvent) => {
      if (![...localEdits.values()].some(edits => edits.size)) return
      event.preventDefault()
      event.returnValue = true
    }
    window.addEventListener('beforeunload', warn)
    return () => window.removeEventListener('beforeunload', warn)
  }, [localEdits])

  useEffect(() => {
    if (!key || !testId) {
      setIndex(null)
      return
    }
    const controller = new AbortController()
    const { signal } = controller
    void fetchJSON<DraftIndex>(`/api/teacher/tests/${encodeURIComponent(testId)}/paper/drafts`, {
      init: { cache: 'no-store', signal },
    }).then(data => {
      if (!signal.aborted) setIndex({ key, data })
    }).catch(() => {
      if (!signal.aborted) setIndex({ key })
    })
    return () => controller.abort()
  }, [key, testId])

  const current = key && index?.key === key ? index : null
  const drafts = new Map<string, Draft & { key: string; edits: PaperEdits }>()
  let needsReview = current?.data?.needsReview
  for (const draft of current?.data?.drafts ?? []) {
    const student = students.find(row => row.student_id === draft.studentId)
    if (!student) continue
    if (student.status !== 'not_started' || student.last_activity_at || student.submitted_at) {
      needsReview = true
      continue
    }
    // A decision on a different booklet can advance this batch's version.
    // Rebind only when the exact immutable pages and student are unchanged.
    const scope = JSON.stringify([session.testId, draft.studentId, draft.batchId, draft.form, draft.booklet, draft.pages])
    const edits = localEdits.get(scope) ?? new Map()
    localEdits.set(scope, edits)
    drafts.set(draft.studentId, { ...draft, key: scope + draft.version, edits })
  }
  const hasEdits = () => [...localEdits.values()].some(edits => edits.size)
  const discardEdits = () => {
    for (const edits of localEdits.values()) edits.clear()
    setRetry(n => n + 1)
  }
  return { drafts, hasPaper, onPaperAvailable, needsReview, hasEdits, discardEdits, overlaps: current?.data?.overlaps, failed: !!current && !current.data, reload: () => setRetry(n => n + 1) }
}
