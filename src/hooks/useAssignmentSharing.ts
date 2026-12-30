'use client'

import { useEffect, useMemo, useState } from 'react'
import { planAssignmentShare, type ShareContent, type SharePreview, type ShareTarget } from '@/lib/assignment-sharing'
import { fetchJSON } from '@/lib/request-cache'

export type AssignmentShareSource = { id: string; revision: string; content: ShareContent }
export type AssignmentShareRow = {
  target: ShareTarget
  plan: ReturnType<typeof planAssignmentShare>
  selected?: ShareContent
}

const ENDPOINT = '/api/teacher/assignment-sharing'

export function requestAssignmentSharing<T>(body: object, errorMessage: string, signal?: AbortSignal) {
  return fetchJSON<T>(ENDPOINT, {
    init: { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body), signal },
    errorMessage,
  })
}

export function assignmentShareIdentity(target: ShareTarget) {
  return { id: target.id, classroom_id: target.classroom_id, revision: target.revision }
}

export function useAssignmentSharing(source: AssignmentShareSource | null, after: ShareContent) {
  const [refreshCount, setRefreshCount] = useState(0)
  const [loaded, setLoaded] = useState<{ source: AssignmentShareSource; value: SharePreview; refreshCount: number } | null>(null)
  const [selections, setSelections] = useState<Map<string, ShareContent>>(new Map())
  const preview = source && loaded?.source === source ? loaded.value : null

  // A new editor owner or target snapshot must start with a fresh opt-in.
  useEffect(() => {
    setSelections(new Map())
    if (!source) return
    const abort = new AbortController()
    void requestAssignmentSharing<SharePreview>({ action: 'preview', sourceId: source.id, sourceRevision: source.revision },
      'Unable to check related assignments', abort.signal).then(value => {
      if (abort.signal.aborted || !Array.isArray(value.targets)) return
      const assignments = new Set<string>()
      const classrooms = new Set<string>()
      for (const target of value.targets) {
        if (target.id === source.id || assignments.has(target.id) || classrooms.has(target.classroom_id)) return
        assignments.add(target.id)
        classrooms.add(target.classroom_id)
      }
      setLoaded({ source, value, refreshCount })
    }).catch(() => {
      if (!abort.signal.aborted) setLoaded(null)
    })
    return () => abort.abort()
  }, [source, refreshCount])

  const rows = useMemo<AssignmentShareRow[]>(() => {
    if (!preview || !source || loaded?.refreshCount !== refreshCount) return []
    return preview.targets.flatMap(target => {
      const plan = planAssignmentShare(source.content, after, target)
      if (!plan.changed) return []
      return [{ target, plan, selected: target.locked || target.hasDraft ? undefined : selections.get(target.id) }]
    })
  }, [after, loaded?.refreshCount, preview, refreshCount, selections, source])

  function select(target: ShareTarget, content?: ShareContent) {
    if (target.locked || target.hasDraft) return
    setSelections(current => {
      const next = new Map(current)
      if (content) next.set(target.id, content)
      else next.delete(target.id)
      return next
    })
  }

  function resetSelections() {
    setSelections(current => current.size ? new Map() : current)
  }

  function refresh() {
    resetSelections()
    setRefreshCount(value => value + 1)
  }

  return { preview, rows, select, resetSelections, refresh }
}
