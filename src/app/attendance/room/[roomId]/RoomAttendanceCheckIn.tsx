'use client'

import { type ReactNode, useCallback, useEffect, useRef, useState } from 'react'
import Link from 'next/link'
import { AlertCircle, CheckCircle2 } from 'lucide-react'
import { Button, Card, buttonVariants } from '@/ui'
import { studentAttendanceCheckInViewSchema, type StudentAttendanceCheckInView } from '@/lib/validations/student-attendance'
import { isCurrentAttendanceConfirmation } from '@/lib/student-attendance-confirmation'
import { invalidateStudentAttendanceStatus, preserveAuthoritativeStudentAttendanceConfirmation } from '@/lib/student-attendance-client'
import styles from './RoomAttendanceCheckIn.module.css'

function AttendanceCard({ children }: { children: ReactNode }) {
  return (
    <main className="flex min-h-screen items-center justify-center bg-page px-4 py-10">
      <Card className="flex min-h-96 w-full max-w-md flex-col justify-center p-6 text-center sm:p-8">
        <p className="text-xl font-semibold text-primary">Pika attendance</p>
        {children}
      </Card>
    </main>
  )
}

export function RoomCheckInPending({ submitted = false }: { submitted?: boolean }) {
  return (
    <AttendanceCard>
      {/* Reserve the icon, class/time and link space without rendering a verdict. */}
      <div className="pt-6" role="status">
        <div className="h-16" />
        <h1 className="mt-3 text-2xl font-semibold">
          <span className={submitted ? styles.submitted : styles.checking}>Checking you in…</span>
        </h1>
        <div className="h-16" />
      </div>
      <div className="mt-8 min-h-control" />
    </AttendanceCard>
  )
}

type View = { kind: 'confirm' } | { kind: 'loading' } | { kind: 'unavailable' } | { kind: 'result'; results: StudentAttendanceCheckInView[] | null }
export function RoomAttendanceCheckIn({ roomId, scanId, requireConfirmation = false }: {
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
  if (view.kind === 'loading') return <RoomCheckInPending submitted />
  return (
    <AttendanceCard>
      {view.kind === 'confirm' ? <div className="pt-6"><h1 className="text-xl font-semibold text-text-default">Check in to attendance</h1><Button className="mt-6 w-full" onClick={() => void run()}>Check in</Button></div>
        : view.kind === 'unavailable' ? <div className="pt-6" role="alert"><AlertCircle className="mx-auto h-12 w-12 text-warning" aria-hidden="true" /><h1 className="mt-4 text-xl font-semibold text-text-default">Unable to confirm check-in</h1><Button className="mt-6 w-full" onClick={() => void run()}>Try again</Button></div>
        : !scanId ? <div className="pt-6" role="status"><AlertCircle className="mx-auto h-12 w-12 text-warning" aria-hidden="true" /><h1 className="mt-4 text-xl font-semibold text-text-default">Check-in is closed</h1><p className="mt-2 text-sm text-text-muted">Scan the current room QR when check-in opens.</p></div>
        : !view.results?.length ? <div className="pt-6" role="alert"><AlertCircle className="mx-auto h-12 w-12 text-warning" aria-hidden="true" /><h1 className="mt-4 text-xl font-semibold text-text-default">Unable to check in</h1><p className="mt-2 text-sm text-text-muted">Scan the current room QR again, or ask your teacher for help.</p></div>
        : <div className={`space-y-6 pt-6 ${styles.reveal}`} aria-live="polite">{view.results.map((result, index) => {
          const positive = result.state === 'checked_in' || result.state === 'already_checked_in'
          const Icon = positive ? CheckCircle2 : AlertCircle
          return (
            <div key={index}>
              <Icon className={`mx-auto h-16 w-16 ${positive ? 'text-success' : 'text-warning'}`} aria-hidden="true" />
              <h1 className={`mt-3 text-2xl font-semibold ${positive ? 'text-success' : 'text-text-default'}`}>{result.title}</h1>
              {'classroomName' in result && result.classroomName ? <p className="mt-2 break-words text-base text-text-muted">{result.classroomName}</p> : null}
              {positive && result.recordedAt && (
                <time className="mt-1 block text-lg text-text-default" dateTime={result.recordedAt}>
                  {new Date(result.recordedAt).toLocaleTimeString('en-US', {
                    hour: 'numeric', minute: '2-digit', timeZone: 'America/Toronto',
                  })}
                </time>
              )}
              {!positive && result.description ? <p className="mt-2 text-sm text-text-muted">{result.description}</p> : null}
            </div>
          )
        })}
        {view.results.some(result => result.state === 'needs_staff') &&
          <Button variant="secondary" onClick={() => void run()}>Try again</Button>}
        </div>}
      <Link prefetch={false} className={buttonVariants({ variant: 'ghost', size: 'sm', className: `mt-8 ${styles.reveal}` })} href="/classrooms">Back to classrooms</Link>
    </AttendanceCard>
  )
}
