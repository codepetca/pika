import { useCallback, useEffect, useRef, useState } from 'react'
import { fetchJSON } from '@/lib/request-cache'
import type { AssignmentDocHistoryEntry } from '@/types'

type Entry = AssignmentDocHistoryEntry

function mergeHistory(history: Entry[], saves: Entry[]) {
  if (!saves.length) return history
  const versions = new Map(history.map(entry => [entry.id, entry]))
  // An autosave may update the latest version in place.
  for (const save of saves) versions.set(save.id, save)
  return [...versions.values()].sort((a, b) => b.created_at.localeCompare(a.created_at))
}

export function useStudentAssignmentHistory(assignmentId: string, isOpen: boolean) {
  const [historyEntries, setHistoryEntries] = useState<Entry[]>([])
  const [loadedOwner, setLoadedOwner] = useState<string | null>(null)
  const [historyError, setHistoryError] = useState('')
  // Keep pending and successful reads (including empty results) local to this editor.
  const readRef = useRef<{ assignmentId: string } | null>(null)

  const loadHistory = useCallback(async () => {
    const read = { assignmentId }
    readRef.current = read
    setLoadedOwner(null)
    setHistoryError('')
    // Only confirmed saves arriving during this read should override its result.
    setHistoryEntries([])
    try {
      const { history } = await fetchJSON<{ history?: Entry[] }>(
        `/api/assignment-docs/${assignmentId}/history`,
        { errorMessage: 'Failed to load history' },
      )
      if (readRef.current !== read) return
      setHistoryEntries(saves => mergeHistory(history ?? [], saves))
    } catch (error) {
      if (readRef.current !== read) return
      readRef.current = null
      setHistoryError(error instanceof Error ? error.message : 'Failed to load history')
    }
    setLoadedOwner(assignmentId)
  }, [assignmentId])

  useEffect(() => {
    if (readRef.current?.assignmentId !== assignmentId) {
      readRef.current = null
      if (isOpen) void loadHistory()
    }
  }, [assignmentId, isOpen, loadHistory])

  const refreshHistory = useCallback(async () => {
    if (readRef.current?.assignmentId === assignmentId) await loadHistory()
  }, [assignmentId, loadHistory])

  const recordHistorySave = useCallback((entry: Entry) => {
    if (readRef.current?.assignmentId === assignmentId) {
      setHistoryEntries(previous => mergeHistory(previous, [entry]))
    }
  }, [assignmentId])

  return {
    historyEntries,
    historyLoading: loadedOwner !== assignmentId,
    historyError,
    setHistoryError,
    refreshHistory,
    recordHistorySave,
  }
}
