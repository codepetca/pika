'use client'

import { useLayoutEffect, useRef, useState } from 'react'
import { z } from 'zod'
import { safeSessionGetJson, safeSessionRemove, safeSessionSetJson } from '@/lib/client-storage'
import { executeRepoLightBatch, type RepoLightBatchProgress, type RepoLightBatchResult, type RepoLightBatchStudent } from '@/lib/repolight-batch'

type Student = RepoLightBatchStudent & { name: string }
type Checkpoint = { students: RepoLightBatchStudent[]; quotaResetsAt?: string }
const checkpointSchema = z.strictObject({
  students: z.array(z.strictObject({ studentId: z.uuid(), expectedDocUpdatedAt: z.iso.datetime({ offset: true }) }))
    .min(1).max(100).refine(students => new Set(students.map(student => student.studentId)).size === students.length),
  quotaResetsAt: z.iso.datetime({ offset: true }).optional(),
})

type State = {
  owner: string
  open: boolean
  running: boolean
  progress: RepoLightBatchProgress | null
  results: RepoLightBatchResult[]
  names: Record<string, string>
  checkpoint: Checkpoint | null
  checkpointStored: boolean
}

function emptyState(owner: string): State {
  return { owner, open: false, running: false, progress: null, results: [], names: {}, checkpoint: null, checkpointStored: false }
}

function mergeResult(results: RepoLightBatchResult[], result: RepoLightBatchResult) {
  return [...results.filter(previous => previous.studentId !== result.studentId), result]
}

/** Own one repository batch for one signed-in teacher, classroom and assignment. */
export function useRepoLightBatchController({ actorId, classroomId, assignmentId, assignmentTitle, onComplete, onError }: {
  actorId?: string
  classroomId: string
  assignmentId: string | null
  assignmentTitle?: string
  onComplete: () => void
  onError: (message: string) => void
}) {
  const owner = JSON.stringify([actorId, classroomId, assignmentId])
  const storageKey = [actorId, classroomId, assignmentId].every(id => z.uuid().safeParse(id).success)
    ? `pika:repolight-batch:v1:${owner}` : null
  const [state, setState] = useState(() => emptyState(owner))
  const active = useRef<AbortController | null>(null)
  const callbacks = useRef({ onComplete, onError })
  callbacks.current = { onComplete, onError }

  // Layout cleanup retires the prior owner before async work can update the view or checkpoint.
  useLayoutEffect(() => {
    const saved = storageKey ? checkpointSchema.safeParse(safeSessionGetJson(storageKey)) : null
    const checkpoint = saved?.success ? saved.data : null
    setState({ ...emptyState(owner), checkpoint, checkpointStored: !!checkpoint })
    return () => {
      const previous = active.current
      active.current = null
      previous?.abort()
    }
  }, [owner, storageKey])

  const visible = state.owner === owner ? state : emptyState(owner)

  function save(checkpoint: Checkpoint | null) {
    if (!storageKey) return false
    if (checkpoint) {
      const parsed = checkpointSchema.safeParse(checkpoint)
      return parsed.success && safeSessionSetJson(storageKey, parsed.data)
    }
    // A null tombstone provides a success check before removing the key. Either
    // outcome prevents an older checkpoint from being restored on reload.
    if (!safeSessionSetJson(storageKey, null)) return false
    safeSessionRemove(storageKey)
    return true
  }

  async function run(students: Student[], resume: boolean, previousResults: RepoLightBatchResult[] = []) {
    if (!assignmentId || active.current) return
    const controller = new AbortController()
    active.current = controller
    const inputs = students.map(({ studentId, expectedDocUpdatedAt }) => ({ studentId, expectedDocUpdatedAt }))
    let pending = resume ? visible.checkpoint : null
    const hadStoredCheckpoint = resume && visible.checkpointStored
    let storageFailed = false
    let displayedResults = previousResults
    const names = Object.fromEntries(students.map(student => [student.studentId, student.name]))
    setState({ ...visible, owner, open: true, running: true, progress: null, results: displayedResults, names: { ...visible.names, ...names } })

    function consume(studentId: string) {
      if (active.current !== controller || storageFailed) return false
      if (!pending?.students.some(student => student.studentId === studentId)) return true
      const remaining = pending.students.filter(student => student.studentId !== studentId)
      const next = remaining.length ? { ...pending, students: remaining } : null
      if (hadStoredCheckpoint && !save(next)) {
        storageFailed = true
        controller.abort()
        callbacks.current.onError('Deferred rows could not be updated in this tab.')
        return false
      }
      pending = next
      return true
    }

    function trackResult(result: RepoLightBatchResult) {
      if (resume && result.status !== 'deferred' && !result.stoppedBeforeWrite) consume(result.studentId)
      displayedResults = mergeResult(displayedResults, result)
    }

    try {
      if (resume && pending) {
        const chosen = new Set(inputs.map(student => student.studentId))
        for (const student of pending.students) {
          if (!chosen.has(student.studentId) && consume(student.studentId)) {
            displayedResults = mergeResult(displayedResults, { studentId: student.studentId, status: 'skipped', reason: 'This student is no longer in the assignment.' })
          }
        }
      }
      const results = inputs.length > 0 && !storageFailed ? await executeRepoLightBatch({
        assignmentId,
        assignmentTitle,
        students: inputs,
        signal: controller.signal,
        ...(resume ? { resume: { beforeWrite: consume } } : {}),
        onProgress: progress => {
          if (active.current !== controller) return
          if (progress.result) trackResult(progress.result)
          const currentResults = displayedResults
          setState(previous => previous.owner !== owner ? previous : { ...previous, progress, results: currentResults })
        },
      }) : []
      if (active.current !== controller) return
      for (const result of results) trackResult(result)
      const deferred = new Set(results.filter(result => result.status === 'deferred').map(result => result.studentId))
      const remaining = new Set(pending?.students.map(student => student.studentId))
      const deferredStudents = inputs.filter(student => deferred.has(student.studentId) || remaining.has(student.studentId))
      const quotaResetsAt = deferred.size
        ? results.find(result => result.status === 'deferred' && result.quotaResetsAt)?.quotaResetsAt
        : pending?.quotaResetsAt
      const checkpoint = storageFailed ? pending : deferredStudents.length ? { students: deferredStudents, quotaResetsAt } : null
      const checkpointStored = storageFailed ? hadStoredCheckpoint : !!checkpoint && save(checkpoint)
      setState(previous => previous.owner === owner ? { ...previous, results: displayedResults, checkpoint, checkpointStored } : previous)
    } catch (caught) {
      if (active.current === controller) {
        setState(previous => previous.owner === owner ? { ...previous, checkpoint: pending } : previous)
        callbacks.current.onError(caught instanceof Error ? caught.message : 'Repository analysis could not start.')
      }
    } finally {
      if (active.current === controller) {
        active.current = null
        setState(previous => previous.owner === owner ? { ...previous, running: false } : previous)
        callbacks.current.onComplete()
      }
    }
  }

  function reviewDeferred(students: Student[]) {
    if (!visible.checkpoint || active.current) return
    const roster = new Map(students.map(student => [student.studentId, student.name]))
    const names = { ...visible.names }
    let results = visible.results
    for (const { studentId } of visible.checkpoint.students) {
      const name = roster.get(studentId)
      if (name) names[studentId] = name
      else delete names[studentId]
      results = mergeResult(results, { studentId, status: 'deferred', reason: 'Deferred by the daily analysis limit.' })
    }
    setState({ ...visible, open: true, names, results })
  }

  return {
    ...visible,
    start: (students: Student[]) => {
      if (students.length && !visible.checkpoint) return run(students, false)
    },
    reviewDeferred,
    resume: (students: Student[]) => {
      if (!visible.checkpoint) return
      const roster = new Map(students.map(student => [student.studentId, student.name]))
      const candidates = visible.checkpoint.students.flatMap(student => {
        const name = roster.get(student.studentId)
        return name ? [{ ...student, name }] : []
      })
      return run(candidates, true, visible.results.filter(result => result.status !== 'deferred'))
    },
    stop: () => active.current?.abort(),
    close: () => setState(previous => previous.owner === owner && !previous.running ? { ...previous, open: false } : previous),
  }
}
