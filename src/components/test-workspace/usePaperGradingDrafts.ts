import { useCallback, useEffect, useMemo, useState } from 'react'
import { fetchJSON } from '@/lib/request-cache'
import type { TeacherTestGradingStudentRow } from '@/lib/test-api-contract'
import type { PaperGradingDraftIndex as DraftIndex } from '@/lib/paper-grading-preview'
import { PaperDraftSession } from '@/lib/paper-draft-session'

type Draft = DraftIndex['drafts'][number]

export function usePaperGradingDrafts(testId: string | null, students: TeacherTestGradingStudentRow[], refresh: number) {
  const [paperTest, setPaperTest] = useState<string | null>(null)
  const [index, setIndex] = useState<{ key: string; data?: DraftIndex } | null>(null)
  const [retry, setRetry] = useState(0)
  const onPaperAvailable = useCallback((id: string, available: boolean) => setPaperTest(available ? id : null), [])
  const key = testId && paperTest === testId ? testId + ':' + refresh + ':' + retry : null
  // Retain only explicit edits while switching students in this Test. Never persist
  // scan images, or apply an edit to a different match, page selection or copy.
  const session = useMemo(() => ({ testId, sessions: new Map<string, PaperDraftSession>() }), [testId])
  const { sessions } = session
  useEffect(() => {
    const warn = (event: BeforeUnloadEvent) => {
      if (![...sessions.values()].some(draft => draft.edits.size || draft.snapshot().status === 'pending')) return
      event.preventDefault()
      event.returnValue = true
    }
    window.addEventListener('beforeunload', warn)
    return () => window.removeEventListener('beforeunload', warn)
  }, [sessions])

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
  const drafts = new Map<string, Draft & { key: string; draftSession: PaperDraftSession }>()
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
    const draftSession = sessions.get(scope) ?? new PaperDraftSession()
    sessions.set(scope, draftSession)
    drafts.set(draft.studentId, { ...draft, key: scope + draft.version, draftSession })
  }
  const hasEdits = () => [...sessions.values()].some(draft => draft.edits.size || draft.snapshot().status === 'pending')
  const discardEdits = () => {
    for (const draft of sessions.values()) draft.discard()
    setRetry(n => n + 1)
  }
  return { drafts, onPaperAvailable, needsReview, hasEdits, discardEdits, overlaps: current?.data?.overlaps, failed: !!current && !current.data, reload: () => setRetry(n => n + 1) }
}
