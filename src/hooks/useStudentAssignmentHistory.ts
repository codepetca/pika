import { useCallback, useEffect, useRef, useState } from 'react'
import { fetchJSON } from '@/lib/request-cache'
import type { AssignmentDocHistoryEntry } from '@/types'

type Entry = AssignmentDocHistoryEntry

// PostgreSQL retains microseconds when coalescing saves. Date.parse stops at milliseconds.
function compareVersions(a: Entry, b: Entry) {
  const difference = Date.parse(a.created_at) - Date.parse(b.created_at)
  if (difference) return difference
  const fraction = (date: string) => Number((date.match(/\.(\d+)/)?.[1] ?? '').padEnd(6, '0'))
  return fraction(a.created_at) - fraction(b.created_at)
}

function mergeHistory(history: Entry[], saves: Entry[]) {
  if (!saves.length) return history
  const versions = new Map(history.map(entry => [entry.id, entry]))
  // An autosave may update the latest version in place.
  for (const save of saves) {
    const existing = versions.get(save.id)
    if (!existing || compareVersions(save, existing) > 0) versions.set(save.id, save)
  }
  return [...versions.values()].sort((a, b) => compareVersions(b, a))
}

export function useStudentAssignmentHistory(assignmentId: string, docId: string | null, isOpen: boolean) {
  const [historyEntries, setHistoryEntries] = useState<Entry[]>([])
  const [loadedOwner, setLoadedOwner] = useState<string | null>(null)
  const [historyError, setHistoryError] = useState('')
  // Keep pending and successful reads (including empty results) local to this editor.
  const readRef = useRef<{ assignmentId: string; docId: string } | null>(null)

  const loadHistory = useCallback(async (expectedDocId: string) => {
    const read = { assignmentId, docId: expectedDocId }
    readRef.current = read
    setLoadedOwner(null)
    setHistoryError('')
    // Only confirmed saves arriving during this read should override its result.
    setHistoryEntries([])
    try {
      const data = await fetchJSON<{ history: Entry[]; docId: string | null }>(
        `/api/assignment-docs/${assignmentId}/history`,
        { errorMessage: 'Failed to load history' },
      )
      if (readRef.current !== read) return
      // The session may have changed since this editor opened in a shared browser.
      if (data.docId !== expectedDocId || data.history.some(row => row.assignment_doc_id !== expectedDocId)) {
        throw new Error('Failed to load history')
      }
      setHistoryEntries(saves => mergeHistory(data.history, saves))
    } catch (error) {
      if (readRef.current !== read) return
      readRef.current = null
      setHistoryError(error instanceof Error ? error.message : 'Failed to load history')
    }
    setLoadedOwner(expectedDocId)
  }, [assignmentId])

  useEffect(() => {
    if (readRef.current?.assignmentId !== assignmentId || readRef.current.docId !== docId) {
      readRef.current = null
      if (isOpen && docId) void loadHistory(docId)
    }
  }, [assignmentId, docId, isOpen, loadHistory])

  const refreshHistory = useCallback(async () => {
    const read = readRef.current
    if (read?.assignmentId === assignmentId) await loadHistory(read.docId)
  }, [assignmentId, loadHistory])

  const recordHistorySave = useCallback((entry: Entry) => {
    const read = readRef.current
    if (read?.assignmentId === assignmentId && read.docId === entry.assignment_doc_id) {
      setHistoryEntries(previous => mergeHistory(previous, [entry]))
    }
  }, [assignmentId])

  return {
    historyEntries: docId && loadedOwner === docId ? historyEntries : [],
    historyLoading: !!docId && loadedOwner !== docId,
    historyError: docId && loadedOwner === docId ? historyError : '',
    setHistoryError,
    refreshHistory,
    recordHistorySave,
  }
}
