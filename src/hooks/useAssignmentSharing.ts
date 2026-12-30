'use client'

import { useEffect, useMemo, useState } from 'react'
import type { Assignment } from '@/types'
import { ApiError } from '@/lib/api-error'
import { invalidateAssignmentLists } from '@/lib/calendar-assignments'
import { getAssignmentInstructionsMarkdown } from '@/lib/assignment-instructions'
import { formatDateInToronto } from '@/lib/timezone'
import { matchesSharedContent, planAssignmentShare, type ShareContent, type SharePreview, type ShareTarget } from '@/lib/assignment-sharing'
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

type Selected = { target: ShareTarget; content: ShareContent }

// A response can be lost after commit. Reconcile the actual editor records,
// including local requirement IDs, without sending a second mutation.
export async function applySharedEdit(source: AssignmentShareSource, classroomId: string, revision: string,
  after: ShareContent, dueDate: string, targets: Selected[]) {
  try {
    const response = await requestAssignmentSharing<{ item: Assignment }>({
      action: 'apply', sourceId: source.id, sourceRevision: source.revision, revision,
      targets: targets.map(({ target, content }) => ({ ...assignmentShareIdentity(target), content })),
    }, 'Unable to apply changes to the selected sections')
    return response.item
  } catch (cause) {
    if (cause instanceof ApiError && cause.statusCode < 500 && cause.statusCode !== 408) throw cause
    const records = [
      { id: source.id, room: classroomId, draft: false, content: after, deadline: null },
      ...targets.map(({ target, content }) => ({
        id: target.id, room: target.classroom_id, draft: target.is_draft, content, deadline: target.due_at,
      })),
    ]
    const saved = await Promise.all(records.map(async ({ id, room, content, draft, deadline }) => {
      const value = await fetchJSON<{ item: Assignment; draft: unknown; sourceRevision: string }>(
        `/api/teacher/classrooms/${room}/classwork-authoring/assignment/${id}`, { init: { cache: 'no-store' } })
      const { item } = value
      if (value.draft !== null || item.id !== id || item.classroom_id !== room || item.is_draft !== draft) return null
      if (deadline ? Date.parse(item.due_at) !== Date.parse(deadline)
        : value.sourceRevision === source.revision || formatDateInToronto(new Date(item.due_at)) !== dueDate) return null
      return matchesSharedContent(content, { title: item.title, instructions_markdown: getAssignmentInstructionsMarkdown(item).markdown,
        submission_requirements: item.submission_requirements ?? [] }) ? item : null
    })).catch(() => null)
    if (saved?.[0] && saved.every(Boolean)) return saved[0]
    throw new ApiError(409, 'Could not confirm the save. Reopen the assignments to check both sections.')
  } finally {
    for (const room of [classroomId, ...targets.map(({ target }) => target.classroom_id)]) {
      invalidateAssignmentLists('teacher', room)
      invalidateAssignmentLists('student', room)
    }
  }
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
