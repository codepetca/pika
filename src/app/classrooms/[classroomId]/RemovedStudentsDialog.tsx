'use client'

import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { Button, ConfirmDialog, ContentDialog } from '@/ui'

interface Student {
  roster_id: string
  generation_id: string
  first_name: string | null
  last_name: string | null
  removed_at: string
  expires_at: string
}

const dateTime = new Intl.DateTimeFormat('en-CA', {
  timeZone: 'America/Toronto', year: 'numeric', month: 'short', day: 'numeric',
  hour: 'numeric', minute: '2-digit', second: '2-digit', timeZoneName: 'short',
})
const displayName = (student: Student) => [student.first_name, student.last_name].filter(Boolean).join(' ').replace(/\s+/g, ' ').trim()
const normalizedName = (student: Student) => displayName(student).toLocaleLowerCase('en-CA')
const formatDate = (value: string) => dateTime.format(new Date(value))

function isStudent(value: unknown): value is Student {
  if (!value || typeof value !== 'object') return false
  const row = value as Record<string, unknown>
  return typeof row.roster_id === 'string' && row.roster_id.length > 0
    && typeof row.generation_id === 'string' && row.generation_id.length > 0
    && (row.first_name === null || typeof row.first_name === 'string')
    && (row.last_name === null || typeof row.last_name === 'string')
    && typeof row.removed_at === 'string' && Number.isFinite(Date.parse(row.removed_at))
    && typeof row.expires_at === 'string' && Number.isFinite(Date.parse(row.expires_at))
}

export function RemovedStudentsDialog({ classroomId, onClose, onRestored }: {
  classroomId: string
  onClose: () => void
  onRestored: () => void
}) {
  const [students, setStudents] = useState<Student[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [target, setTarget] = useState<Student | null>(null)
  const [busy, setBusy] = useState(false)
  const [version, setVersion] = useState(0)
  const activeRef = useRef(false)
  const url = `/api/teacher/classrooms/${classroomId}/roster/recovery`

  useLayoutEffect(() => {
    activeRef.current = true
    return () => { activeRef.current = false }
  }, [])

  useEffect(() => {
    const controller = new AbortController()
    setLoading(true)
    setError('')
    setStudents([])
    async function load() {
      try {
        const response = await fetch(url, { cache: 'no-store', signal: controller.signal })
        const data: unknown = await response.json()
        if (!response.ok || !data || typeof data !== 'object' || !('students' in data)
          || !Array.isArray(data.students) || !data.students.every(isStudent)) throw new Error()
        if (!controller.signal.aborted) setStudents(data.students)
      } catch {
        if (!controller.signal.aborted) setError('Could not load removed students. Please refresh the list.')
      } finally {
        if (!controller.signal.aborted) setLoading(false)
      }
    }
    void load()
    return () => controller.abort()
  }, [url, version])

  async function restore() {
    if (!target || busy) return
    setBusy(true)
    setError('')
    try {
      const response = await fetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ roster_id: target.roster_id, generation_id: target.generation_id }),
      })
      const data: unknown = await response.json()
      if (!response.ok || !data || typeof data !== 'object' || !('success' in data) || data.success !== true) throw new Error()
      if (!activeRef.current) return
      setTarget(null)
      onRestored()
      setVersion(value => value + 1)
    } catch {
      if (!activeRef.current) return
      setTarget(null)
      setStudents([])
      setError('Could not confirm restoration. Check the roster and refresh this list before trying again.')
    } finally {
      if (activeRef.current) setBusy(false)
    }
  }

  return (
    <>
      <ContentDialog isOpen onClose={onClose} closeDisabled={busy} title="Removed students" maxWidth="max-w-xl" showFooterClose={false}>
        <div className="space-y-4 text-text-default">
          <p className="text-sm text-text-muted">Eligible students may be restored for up to 30 days after removal. Recovery is not guaranteed.</p>
          {loading && <p role="status">Loading removed students…</p>}
          {error && (
            <div role="alert" className="text-sm text-danger">
              {error}{' '}
              <Button size="sm" variant="secondary" onClick={() => setVersion(value => value + 1)}>Refresh list</Button>
            </div>
          )}
          {!loading && !error && students.length === 0 && <p>No students are currently eligible for recovery.</p>}
          {!loading && !error && students.map(student => {
            const label = displayName(student)
            const ambiguous = !label || students.some(other => other !== student && normalizedName(other) === normalizedName(student))
            return (
              <div key={`${student.roster_id}:${student.generation_id}`} className="flex flex-wrap items-center justify-between gap-3 rounded-card border border-border p-3">
                <div className="min-w-0">
                  <p className="break-words font-medium">{label || 'Unnamed student'}</p>
                  <p className="text-sm text-text-muted">Removed {formatDate(student.removed_at)}</p>
                  <p className="text-sm text-text-muted">Expires {formatDate(student.expires_at)}</p>
                  {ambiguous && <p className="text-sm text-text-muted">This student cannot be identified uniquely for restoration.</p>}
                </div>
                <Button size="sm" variant="secondary" disabled={ambiguous || busy} onClick={() => setTarget(student)} aria-label={`Restore ${label || 'unnamed student'}, removed ${formatDate(student.removed_at)}`}>
                  Restore
                </Button>
              </div>
            )
          })}
          <div className="flex justify-end"><Button variant="secondary" onClick={onClose} disabled={busy}>Close</Button></div>
        </div>
      </ContentDialog>
      <ConfirmDialog
        isOpen={!!target}
        title="Restore student?"
        description={target ? `Restore ${displayName(target)}, removed ${formatDate(target.removed_at)}? They will regain access to this class and their retained coursework.` : undefined}
        confirmLabel={busy ? 'Restoring…' : 'Restore student'}
        cancelLabel="Cancel"
        isConfirmDisabled={busy}
        isCancelDisabled={busy}
        onCancel={() => { if (!busy) setTarget(null) }}
        onConfirm={restore}
      />
    </>
  )
}
