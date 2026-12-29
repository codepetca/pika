'use client'

import { useEffect, useRef, useState } from 'react'
import { previewLessonSharing, writeLessonSharing, type LessonShareOffer } from '@/lib/lesson-sharing-client'
import { proposeLessonEdit } from '@/lib/propose-lesson-edit'
import type { LessonShareTarget } from '@/lib/lesson-sharing'

type Row = { target: LessonShareTarget; original: string; updated: boolean }

export function useLessonSharing(teacherId: string, offer: LessonShareOffer, onChange: () => void, onEmpty?: () => void) {
  const [rows, setRows] = useState<Row[]>([])
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const [blocked, setBlocked] = useState<string[]>([])
  const [comparison, setComparison] = useState<Row | null>(null)
  const [draft, setDraft] = useState('')
  const lock = useRef(false)
  const generation = useRef(0)
  const identity = `${teacherId}:${JSON.stringify(offer)}`
  const preview = useRef<{ identity: string; request: ReturnType<typeof previewLessonSharing> } | null>(null)
  const currentIdentity = useRef(identity)
  currentIdentity.current = identity
  const onChangeRef = useRef(onChange)
  onChangeRef.current = onChange
  const onEmptyRef = useRef(onEmpty)
  onEmptyRef.current = onEmpty

  useEffect(() => {
    const current = ++generation.current
    setRows([]); setError(''); setComparison(null); setBusy(false); setBlocked([]); lock.current = false
    if (preview.current?.identity !== identity) {
      preview.current = { identity, request: previewLessonSharing(teacherId, offer.source) }
    }
    preview.current.request.then(targets => {
      if (generation.current === current && currentIdentity.current === identity) {
        if (!targets.length) onEmptyRef.current?.()
        else setRows(targets.map(target => ({ target, original: target.markdown, updated: false })))
      }
    }).catch(() => {
      if (generation.current === current && currentIdentity.current === identity) setError('Lesson saved, but related lessons could not be checked.')
    })
    return () => { generation.current = current + 1 }
    // Identity captures every relevant offer field and avoids fetching on rerenders.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [identity])

  function dismiss(row: Row) {
    if (lock.current) return
    if (rows.length === 1) onEmptyRef.current?.()
    setRows(value => value.filter(item => item.target.classroom_id !== row.target.classroom_id))
    setError('')
  }
  function compare(row: Row) {
    if (lock.current) return
    const tooLarge = [offer.before, offer.after, row.original].some(value => value.length > 32000)
    setDraft(tooLarge ? row.original : proposeLessonEdit(offer.before, offer.after, row.original))
    setComparison(row); setError('')
  }
  async function update(row: Row, markdown: string, undo = false) {
    if (lock.current || blocked.includes(row.target.classroom_id) || !markdown.trim() || (!undo && markdown === row.original)) return
    lock.current = true; setBusy(true); setError('')
    const current = generation.current
    try {
      const saved = await writeLessonSharing(teacherId, offer.source, row.target, markdown)
      if (generation.current !== current || currentIdentity.current !== identity) return
      setRows(value => undo ? value.filter(item => item.target.classroom_id !== row.target.classroom_id) : value.map(item => item.target.classroom_id === row.target.classroom_id ? { ...item, target: saved, updated: true } : item))
      setComparison(null)
      onChangeRef.current()
      if (undo && rows.length === 1) onEmptyRef.current?.()
    } catch (err) {
      if (generation.current === current && currentIdentity.current === identity) {
        const message = err instanceof Error ? err.message : 'Could not update the lesson. Your draft is preserved.'
        setError(message)
        if (/re-open/i.test(message)) setBlocked(value => [...value, row.target.classroom_id])
      }
    } finally {
      if (generation.current === current && currentIdentity.current === identity) { lock.current = false; setBusy(false) }
    }
  }
  return { rows, error, setError, busy, blocked, comparison, setComparison, draft, setDraft, dismiss, compare, update }
}
