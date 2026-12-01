'use client'

import { useCallback, useEffect, useMemo, useRef, useState, type MouseEvent, type ReactNode } from 'react'
import { ScanLine } from 'lucide-react'
import { resolveVisibleStudentAttendanceState, useStudentAttendanceStatusView } from '@/components/StudentAttendanceStatus'
import { useIsBreakpoint } from '@/hooks/use-is-breakpoint'
import { createAttendanceQrDecoder, hasAttendanceScannerSupport, resolveAttendanceScanPath } from '@/lib/attendance-scanner'
import type { StudentAttendanceStatusView } from '@/lib/validations/student-attendance'
import { Button, CircularProgress, DialogCloseButton, IconButton, ModalLayer } from '@/ui'

export type AttendanceScannerPilot = { studentId: string; baraOrigin: string | null }
type CheckInWindow = { classroomId: string; key: string; closesAt: number }
type ScannerListProps = {
  pilot?: AttendanceScannerPilot
  classroomIds: string[]
  surface?: 'classrooms' | 'daily'
  children: (scanAction: (classroomId: string) => (() => void) | undefined) => ReactNode
}

function useMobileAttendanceScanner() {
  const narrow = useIsBreakpoint()
  return narrow && window.matchMedia('(pointer: coarse)').matches && hasAttendanceScannerSupport()
}

export function AttendanceScanButton({ classroomTitle, onScan, disabled, fullWidth }: {
  classroomTitle: string
  onScan: () => void
  disabled?: boolean
  fullWidth?: boolean
}) {
  function handleClick(event: MouseEvent<HTMLButtonElement>) {
    event.currentTarget.focus({ preventScroll: true })
    onScan()
  }

  if (fullWidth) {
    return (
      <Button type="button" disabled={disabled} onClick={handleClick}
        className="h-20 w-full gap-3 rounded-card border-0 text-lg focus-visible:ring-inset active:bg-primary-solid-hover">
        <ScanLine className="h-8 w-8" aria-hidden="true" />
        Scan to check in
      </Button>
    )
  }

  return (
    <IconButton
      icon={ScanLine}
      label={`Scan to check in for ${classroomTitle}`}
      tooltip="Scan to check in"
      className="m-2 h-16 w-16 self-center rounded-card shadow-sm active:bg-primary-solid-hover [&_svg]:h-8 [&_svg]:w-8"
      disabled={disabled}
      onClick={handleClick}
    />
  )
}

function readSeenWindows(key: string): Record<string, number> {
  try {
    const seen = JSON.parse(window.localStorage.getItem(key) ?? 'null')?.seen
    return seen && typeof seen === 'object' ? seen : {}
  } catch {
    return {}
  }
}

function rememberWindows(key: string, windows: CheckInWindow[], serverNow: number) {
  const seen = Object.fromEntries(Object.entries(readSeenWindows(key)).filter(([, expiry]) => expiry > serverNow))
  for (const window of windows) seen[window.key] = window.closesAt
  try { window.localStorage.setItem(key, JSON.stringify({ seen })) } catch { /* Camera still works. */ }
}

function CameraPreview({ baraOrigin, onClose, reloadLabel }: {
  baraOrigin: string | null
  onClose: () => void
  reloadLabel: string
}) {
  const videoRef = useRef<HTMLVideoElement>(null)
  const [status, setStatus] = useState<'starting' | 'scanning' | 'invalid' | 'failed'>('starting')

  useEffect(() => {
    const video = videoRef.current
    if (!video) return
    const lifetime = new AbortController()
    let stream: MediaStream | undefined
    let timer: number | undefined
    const stop = () => {
      lifetime.abort()
      window.clearTimeout(timer)
      stream?.getTracks().forEach(track => track.stop())
      video.srcObject = null
    }
    const close = () => {
      stop()
      onClose()
    }
    const failed = () => {
      if (lifetime.signal.aborted) return
      stop()
      setStatus('failed')
    }
    const visibilityChanged = () => {
      if (document.visibilityState !== 'visible') close()
    }
    document.addEventListener('visibilitychange', visibilityChanged, { signal: lifetime.signal })
    window.addEventListener('pagehide', close, { signal: lifetime.signal })

    async function startCamera(preview: HTMLVideoElement) {
      if (document.visibilityState !== 'visible') return close()
      const camera = await navigator.mediaDevices.getUserMedia({ audio: false, video: { facingMode: { ideal: 'environment' } } })
      if (lifetime.signal.aborted) {
        camera.getTracks().forEach(track => track.stop())
        return
      }
      stream = camera
      for (const track of camera.getVideoTracks()) track.addEventListener('ended', failed, { signal: lifetime.signal })
      preview.srcObject = camera
      await preview.play()
      if (lifetime.signal.aborted) return
      const decode = await createAttendanceQrDecoder()
      if (lifetime.signal.aborted) return
      setStatus('scanning')

      async function scan() {
        if (lifetime.signal.aborted) return
        const codes = preview.readyState >= HTMLMediaElement.HAVE_CURRENT_DATA ? await decode(preview) : []
        if (lifetime.signal.aborted) return
        for (const code of codes) {
          const path = resolveAttendanceScanPath(code, window.location.origin, baraOrigin)
          if (!path) continue
          close()
          window.location.assign(path)
          return
        }
        if (codes.length) setStatus('invalid')
        timer = window.setTimeout(() => void scan().catch(failed), 150)
      }
      await scan()
    }

    // Let an immediate effect cleanup cancel startup before requesting camera access.
    queueMicrotask(() => {
      if (!lifetime.signal.aborted) void startCamera(video).catch(failed)
    })
    return stop
  }, [baraOrigin, onClose])

  if (status === 'failed') {
    return (
      <div className="absolute inset-x-4 bottom-4 mx-auto w-fit max-w-full space-y-2 rounded-card bg-surface px-4 py-3 shadow-dialog">
        <p role="alert" className="text-sm text-text-default">Camera unavailable. Check browser permissions or scan with your phone’s camera.</p>
        <Button type="button" variant="secondary" onClick={() => window.location.reload()}>{reloadLabel}</Button>
      </div>
    )
  }

  return (
    <div className="pointer-events-none absolute inset-0 flex flex-col">
      <div className="relative min-h-0 flex-1">
        <video
          ref={videoRef}
          playsInline
          muted
          autoPlay
          aria-label="Camera preview"
          className="absolute inset-0 h-full w-full object-cover"
        />
        {status === 'starting' && (
          <div className="absolute inset-0 grid place-items-center" aria-hidden="true">
            <div className="rounded-full bg-surface p-3"><CircularProgress /></div>
          </div>
        )}
      </div>
      <footer className="flex min-h-24 shrink-0 flex-col items-center justify-center gap-1 bg-surface bg-gradient-to-br from-surface to-surface-selected px-4 py-3 text-center">
        <h2 className="text-lg font-semibold text-text-default">Scan Check-In</h2>
        <p role="status" className="text-sm text-text-muted">
          {status === 'starting' ? 'Opening camera…' : status === 'invalid' ? 'Point at your class or room attendance QR.' : 'Position attendance QR in the frame'}
        </p>
      </footer>
    </div>
  )
}

function AttendanceScannerAction({ pilot, view, now, classroomIds, surface = 'classrooms', children }: ScannerListProps & {
  view: StudentAttendanceStatusView | null
  now: Date
}) {
  const storageKey = `pika:attendance-scanner:${pilot?.studentId ?? ''}`
  const serverNow = now.getTime()
  const currentWindows = useMemo(() => pilot ? (view?.classrooms ?? []).flatMap<CheckInWindow>(state => {
    if (!classroomIds.includes(state.classroomId) || !state.closesAt || resolveVisibleStudentAttendanceState(state, now)?.state !== 'open') return []
    return [{
      classroomId: state.classroomId,
      key: state.occurrenceBinding ?? `${state.classroomId}:${state.opensAt ?? state.closesAt}`,
      closesAt: Date.parse(state.closesAt),
    }]
  }) : [], [classroomIds, now, pilot, view])
  const [sessionWindows, setSessionWindows] = useState<CheckInWindow[] | null>(null)
  const open = sessionWindows?.some(bound => currentWindows.some(current =>
    current.classroomId === bound.classroomId && current.key === bound.key,
  )) ?? false
  const attempted = useRef(new Set<string>())
  const close = useCallback(() => setSessionWindows(null), [])
  const start = useCallback((windows: CheckInWindow[]) => {
    if (document.visibilityState !== 'visible') return
    windows.forEach(window => attempted.current.add(window.key))
    rememberWindows(storageKey, windows, serverNow)
    setSessionWindows(windows)
  }, [serverNow, storageKey])

  useEffect(() => {
    if (surface === 'daily' || sessionWindows || !currentWindows.length || document.visibilityState !== 'visible') return
    let cancelled = false
    function unseenWindows() {
      const seen = readSeenWindows(storageKey)
      return currentWindows.filter(window => !attempted.current.has(window.key) && !(seen[window.key] > serverNow))
    }
    async function maybeOpen() {
      if (!unseenWindows().length) return
      const permission = await navigator.permissions?.query({ name: 'camera' }).catch(() => null)
      // One automatic preview covers only the unseen occurrences eligible now.
      // Later arrivals remain unseen until a subsequent automatic session.
      if (!cancelled && permission?.state === 'granted') {
        const windows = unseenWindows()
        if (windows.length) start(windows)
      }
    }
    void maybeOpen()
    return () => { cancelled = true }
  }, [currentWindows, sessionWindows, serverNow, start, storageKey, surface])

  useEffect(() => {
    if (sessionWindows && !open) close()
  }, [close, open, sessionWindows])

  return (
    <>
      {children(classroomId => {
        const selected = currentWindows.find(window => window.classroomId === classroomId)
        return selected ? () => start([selected]) : undefined
      })}
      {pilot && currentWindows.length > 0 && <ModalLayer
        isOpen={open}
        onClose={close}
        ariaLabel="Scan Check-In"
        closeOnBackdrop={false}
        rootClassName="flex h-dvh px-2.5 py-3"
        panelClassName="relative isolate min-h-0 w-full overflow-hidden rounded-3xl bg-page shadow-dialog"
      >
        <DialogCloseButton
          onClose={close}
          label="Close scanner"
          className="left-3 right-auto rounded-full bg-overlay-scrim [&_button:hover]:bg-overlay-scrim [&_svg]:text-text-inverse"
        />
        {open && <CameraPreview baraOrigin={pilot.baraOrigin} onClose={close}
          reloadLabel={surface === 'daily' ? 'Reload Daily' : 'Reload Classrooms'} />}
      </ModalLayer>}
    </>
  )
}

export function StudentAttendanceScanner(props: Parameters<typeof AttendanceScannerAction>[0]) {
  const available = useMobileAttendanceScanner()
  return <AttendanceScannerAction key={props.pilot?.studentId} {...props} pilot={available ? props.pilot : undefined} />
}

export function ContextualStudentAttendanceScanner({ pilot, classroomIds, children }: ScannerListProps) {
  const available = useMobileAttendanceScanner()
  const { view, now } = useStudentAttendanceStatusView(pilot?.studentId, available && classroomIds.length > 0)
  return <AttendanceScannerAction key={pilot?.studentId} pilot={available ? pilot : undefined}
    classroomIds={classroomIds} view={view} now={now}>{children}</AttendanceScannerAction>
}
