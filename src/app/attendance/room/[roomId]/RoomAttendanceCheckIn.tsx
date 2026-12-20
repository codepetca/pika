'use client'

import { type ReactNode, useCallback, useEffect, useRef, useState } from 'react'
import Link from 'next/link'
import { AlertCircle, CheckCircle2, Circle } from 'lucide-react'
import { Button, Card } from '@/ui'
import { studentAttendanceCheckInViewSchema, type StudentAttendanceCheckInView } from '@/lib/validations/student-attendance'
import { isCurrentAttendanceConfirmation } from '@/lib/student-attendance-confirmation'
import { invalidateStudentAttendanceStatus, preserveAuthoritativeStudentAttendanceConfirmation } from '@/lib/student-attendance-client'
import styles from './RoomAttendanceCheckIn.module.css'

function AttendanceCard({ children }: { children: ReactNode }) {
  return (
    <main className="relative flex min-h-screen items-center justify-center bg-page px-4 py-10">
      <Card className="w-full max-w-md px-6 py-12 text-center">
        {children}
      </Card>
    </main>
  )
}

const ring = { size: 88, strokeWidth: 1.55 }

export function RoomCheckInPending({ mouse, submitted = false }: { mouse: ReactNode; submitted?: boolean }) {
  const arc = <Circle {...ring} className={`-rotate-90 ${submitted ? styles.submitted : styles.checking}`} />
  return (
    <AttendanceCard>
      {/* Reserve the class and time so the heading stays put on confirmation. */}
      <div role="status" className="pb-20 text-text-muted">
        <div className="relative flex items-center justify-center" aria-hidden="true">
          <Circle {...ring} className="text-border" />
          <div className="absolute">{arc}</div>
          <div className={`absolute ${styles.shimmer}`}>{arc}</div>
          <div className="absolute">{mouse}</div>
        </div>
        <h1 className="mt-3.5 text-2xl font-semibold">Checking you in</h1>
      </div>
    </AttendanceCard>
  )
}

function RoomResult({ result, single, mouse }: {
  result: StudentAttendanceCheckInView
  single: boolean
  mouse: ReactNode
}) {
  if (result.state !== 'checked_in' && result.state !== 'already_checked_in') {
    return (
      <div>
        <AlertCircle className="mx-auto h-16 w-16 text-warning" aria-hidden="true" />
        <h1 className="mt-3 text-2xl font-semibold text-text-default">{result.title}</h1>
        {'classroomName' in result && result.classroomName && <p className="mt-2 break-words text-text-muted">{result.classroomName}</p>}
        {result.description && <p className="mt-2 text-sm text-text-muted">{result.description}</p>}
      </div>
    )
  }

  // A single confirmation links the whole page. With multiple results, keep
  // each target inside its own result so it cannot cover another class or retry.
  return (
    <div className={single ? undefined : 'relative'}>
      <div className="relative flex items-center justify-center" aria-hidden="true">
        <CheckCircle2 {...ring} className={`text-success ${styles.confirmed}`} />
        {single && <div className={`absolute ${styles.outgoing}`}>{mouse}</div>}
      </div>
      <div className={styles.reveal}>
        <h1 className="mt-3.5 text-2xl font-semibold text-success">{result.title}</h1>
        {result.classroomName && (
          <p className={`mt-3 break-words font-semibold leading-7 text-text-default ${styles.course}`}>
            {result.classroomName}
          </p>
        )}
        {result.recordedAt && (
          <time className={`mt-1 block font-medium tabular-nums leading-9 text-text-default ${styles.time}`} dateTime={result.recordedAt}>
            {new Date(result.recordedAt).toLocaleTimeString('en-US', {
              hour: 'numeric', minute: '2-digit', timeZone: 'America/Toronto',
            })}
          </time>
        )}
      </div>
      <Link
        href={`/classrooms/${result.classroomId}?tab=today`}
        prefetch={false}
        aria-label={result.classroomName ? `Open ${result.classroomName} classroom` : 'Open classroom'}
        className="absolute inset-0 focus-visible:outline-none focus-visible:ring-foundation focus-visible:ring-inset focus-visible:ring-focus"
      />
    </div>
  )
}

type View = { kind: 'confirm' } | { kind: 'loading' } | { kind: 'unavailable' } | { kind: 'result'; results: StudentAttendanceCheckInView[] | null }
export function RoomAttendanceCheckIn({ mouse, roomId, scanId, requireConfirmation = false }: {
  mouse: ReactNode
  roomId: string
  scanId: string | null
  requireConfirmation?: boolean
}) {
  const [view, setView] = useState<View>(scanId ? (requireConfirmation ? { kind: 'confirm' } : { kind: 'loading' }) : { kind: 'result', results: null })
  const attempt = useRef<string | null>(null)
  const run = useCallback(async (signal?: AbortSignal) => {
    if (!scanId) { setView({ kind: 'result', results: null }); return }
    attempt.current ??= crypto.randomUUID()
    setView({ kind: 'loading' })
    try {
      const response = await fetch('/api/student/attendance/room-check-in', { method: 'POST', cache: 'no-store', signal,
        headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ roomId, scanId, attemptId: attempt.current }) })
      const body = await response.json()
      const parsed = body.results === null ? null : Array.isArray(body.results)
        ? body.results.map((value: unknown) => studentAttendanceCheckInViewSchema.parse(value)) : undefined
      if (!response.ok || parsed === undefined) throw new Error('unavailable')
      for (const result of parsed ?? []) {
        if (result.state === 'checked_in' || result.state === 'already_checked_in') {
          if (!isCurrentAttendanceConfirmation(result)) throw new Error('expired confirmation')
          preserveAuthoritativeStudentAttendanceConfirmation({ studentId: result.studentId, classroomId: result.classroomId,
            occurrenceBinding: result.occurrenceBinding, attendanceStatus: result.attendanceStatus,
            confirmedAt: result.recordedAt, classDate: result.classDate })
          invalidateStudentAttendanceStatus(result.studentId)
        }
      }
      setView({ kind: 'result', results: parsed })
    } catch (error) {
      if (!(error instanceof DOMException && error.name === 'AbortError')) setView({ kind: 'unavailable' })
    }
  }, [roomId, scanId])
  useEffect(() => {
    const controller = new AbortController()
    if (!requireConfirmation) void run(controller.signal)
    return () => controller.abort()
  }, [run, requireConfirmation])
  useEffect(() => {
    if (view.kind !== 'result' || !view.results?.some(result => result.state === 'checked_in' || result.state === 'already_checked_in')) return
    const suspend = () => setView({ kind: 'unavailable' })
    const visibility = () => { if (document.visibilityState === 'hidden') suspend() }
    document.addEventListener('visibilitychange', visibility)
    window.addEventListener('pagehide', suspend)
    const expiries = view.results.flatMap(result => 'validUntil' in result && result.validUntil ? [Date.parse(result.validUntil)] : [])
    const timer = window.setTimeout(suspend, Math.max(0, Math.min(...expiries) - Date.now()))
    return () => { document.removeEventListener('visibilitychange', visibility); window.removeEventListener('pagehide', suspend); window.clearTimeout(timer) }
  }, [view])
  if (view.kind === 'loading') return <RoomCheckInPending mouse={mouse} submitted />
  return (
    <AttendanceCard>
      {view.kind === 'confirm' ? (
        <>
          <h1 className="text-xl font-semibold text-text-default">Check in to attendance</h1>
          <Button className="mt-6 w-full" onClick={() => void run()}>Check in</Button>
        </>
      ) : view.kind === 'unavailable' ? (
        <div role="alert">
          <AlertCircle className="mx-auto h-12 w-12 text-warning" aria-hidden="true" />
          <h1 className="mt-4 text-xl font-semibold text-text-default">Unable to confirm check-in</h1>
          <Button className="mt-6 w-full" onClick={() => void run()}>Try again</Button>
        </div>
      ) : !scanId ? (
        <div role="status">
          <AlertCircle className="mx-auto h-12 w-12 text-warning" aria-hidden="true" />
          <h1 className="mt-4 text-xl font-semibold text-text-default">Check-in is closed</h1>
          <p className="mt-2 text-sm text-text-muted">Scan the current room QR when check-in opens.</p>
        </div>
      ) : !view.results?.length ? (
        <div role="alert">
          <AlertCircle className="mx-auto h-12 w-12 text-warning" aria-hidden="true" />
          <h1 className="mt-4 text-xl font-semibold text-text-default">Unable to check in</h1>
          <p className="mt-2 text-sm text-text-muted">Scan the current room QR again, or ask your teacher for help.</p>
        </div>
      ) : (
        <div className="space-y-6" aria-live="polite">
          {view.results.map((result, index, results) => (
            <RoomResult key={index} result={result} single={results.length === 1} mouse={mouse} />
          ))}
          {view.results.some(result => result.state === 'needs_staff') && (
            <Button variant="secondary" onClick={() => void run()}>Try again</Button>
          )}
        </div>
      )}
    </AttendanceCard>
  )
}
