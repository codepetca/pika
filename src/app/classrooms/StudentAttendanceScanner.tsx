'use client'

import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { ScanQrCode } from 'lucide-react'
import { resolveVisibleStudentAttendanceState, useStudentAttendanceStatusView } from '@/components/StudentAttendanceStatus'
import { SettingsSwitchRow } from '@/components/settings/SettingsSwitchRow'
import { useIsBreakpoint } from '@/hooks/use-is-breakpoint'
import { createAttendanceQrDecoder, hasAttendanceScannerSupport, resolveAttendanceScanPath } from '@/lib/attendance-scanner'
import type { StudentAttendanceStatusView } from '@/lib/validations/student-attendance'
import { Button, CircularProgress, DialogCloseButton, ModalLayer } from '@/ui'

const preferenceLabel = 'Open automatically on this device'

export type AttendanceScannerPilot = { studentId: string; baraOrigin: string | null }
type CheckInWindow = { key: string; closesAt: number }
type ScannerSettings = { autoOpen: boolean; seen: Record<string, number> }

function useMobileAttendanceScanner() {
  const narrow = useIsBreakpoint()
  return narrow && window.matchMedia('(pointer: coarse)').matches && hasAttendanceScannerSupport()
}

function readSettings(key: string): ScannerSettings {
  try {
    const value = JSON.parse(window.localStorage.getItem(key) ?? 'null')
    return {
      autoOpen: value?.autoOpen === true,
      seen: value?.seen && typeof value.seen === 'object' ? value.seen : {},
    }
  } catch {
    return { autoOpen: false, seen: {} }
  }
}

function writeSettings(key: string, settings: ScannerSettings) {
  try { window.localStorage.setItem(key, JSON.stringify(settings)) } catch { /* Camera still works. */ }
}

function rememberWindows(key: string, windows: CheckInWindow[], serverNow: number) {
  const current = readSettings(key)
  const seen = Object.fromEntries(Object.entries(current.seen).filter(([, expiry]) => expiry > serverNow))
  for (const window of windows) seen[window.key] = window.closesAt
  writeSettings(key, { autoOpen: current.autoOpen, seen })
}

function CameraPreview({ baraOrigin, onClose, children }: {
  baraOrigin: string | null
  onClose: () => void
  children: ReactNode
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

  return (
    <>
      {status !== 'failed' && (
        <video
          ref={videoRef}
          playsInline
          muted
          autoPlay
          aria-label="Camera preview"
          className="absolute inset-0 h-full w-full object-cover"
        />
      )}
      <div className="pointer-events-none absolute inset-0 grid place-items-center" aria-hidden="true">
        {status === 'starting' && <div className="rounded-full bg-surface p-3"><CircularProgress /></div>}
        {(status === 'scanning' || status === 'invalid') && (
          <div className="aspect-square w-48 max-w-full rounded-card border-2 border-qr-background shadow-sm" />
        )}
      </div>
      <div className="absolute inset-x-0 bottom-4 px-4">
        <div className="mx-auto w-fit max-w-full space-y-2 rounded-card bg-surface px-4 py-3 shadow-dialog">
          {status === 'failed' ? (
            <div className="space-y-2">
              <p role="alert" className="text-sm text-text-default">Camera unavailable. Check browser permissions or scan with your phone’s camera.</p>
              <Button type="button" variant="secondary" onClick={() => window.location.reload()}>Reload Classrooms</Button>
            </div>
          ) : (
            <p role="status" className="text-sm text-text-default">
              {status === 'starting' ? 'Opening camera…' : status === 'invalid' ? 'Point at your class or room attendance QR.' : 'Point your camera at the attendance QR.'}
            </p>
          )}
          {children}
        </div>
      </div>
    </>
  )
}

function AttendanceScannerAction({ pilot, view, now, classroomIds }: {
  pilot: AttendanceScannerPilot
  view: StudentAttendanceStatusView | null
  now: Date
  classroomIds: string[]
}) {
  const storageKey = `pika:attendance-scanner:${pilot.studentId}`
  const serverNow = now.getTime()
  const currentWindows = useMemo(() => (view?.classrooms ?? []).flatMap<CheckInWindow>(state => {
    if (!classroomIds.includes(state.classroomId) || !state.closesAt || resolveVisibleStudentAttendanceState(state, now)?.state !== 'open') return []
    return [{ key: state.occurrenceBinding ?? `${state.classroomId}:${state.opensAt ?? state.closesAt}`, closesAt: Date.parse(state.closesAt) }]
  }), [classroomIds, now, view])
  const [open, setOpen] = useState(false)
  const [autoOpen, setAutoOpen] = useState(() => readSettings(storageKey).autoOpen)
  const attempted = useRef(new Set<string>())
  const close = useCallback(() => setOpen(false), [])
  const start = useCallback(() => {
    if (document.visibilityState !== 'visible') return
    currentWindows.forEach(window => attempted.current.add(window.key))
    rememberWindows(storageKey, currentWindows, serverNow)
    setOpen(true)
  }, [currentWindows, serverNow, storageKey])

  useEffect(() => {
    if (!autoOpen || open || !currentWindows.some(window => !attempted.current.has(window.key))) return
    let cancelled = false
    async function maybeOpen() {
      const settings = readSettings(storageKey)
      if (!settings.autoOpen || currentWindows.every(window => settings.seen[window.key] > serverNow)) return
      const permission = await navigator.permissions?.query({ name: 'camera' }).catch(() => null)
      if (!cancelled && permission?.state === 'granted') start()
    }
    void maybeOpen()
    return () => { cancelled = true }
  }, [autoOpen, currentWindows, open, serverNow, start, storageKey])

  useEffect(() => {
    if (!currentWindows.length && open) close()
  }, [close, currentWindows, open])

  if (!currentWindows.length) return null
  return (
    <div className="mb-4">
      <Button type="button" onClick={event => {
        event.currentTarget.focus({ preventScroll: true })
        start()
      }}>
        <ScanQrCode className="h-4 w-4" aria-hidden="true" />
        Scan to check in
      </Button>
      <ModalLayer
        isOpen={open}
        onClose={close}
        ariaLabel="Scan attendance"
        closeOnBackdrop={false}
        rootClassName=""
        panelClassName="relative isolate h-dvh w-full overflow-hidden bg-page"
      >
        <DialogCloseButton onClose={close} label="Close scanner" className="rounded-full bg-surface shadow-sm" />
        {open && <CameraPreview baraOrigin={pilot.baraOrigin} onClose={close}>
          <SettingsSwitchRow
            checked={autoOpen}
            onChange={enabled => {
              writeSettings(storageKey, { ...readSettings(storageKey), autoOpen: enabled })
              setAutoOpen(enabled)
            }}
            ariaLabel={preferenceLabel}
          >
            {preferenceLabel}
          </SettingsSwitchRow>
        </CameraPreview>}
      </ModalLayer>
    </div>
  )
}

export function StudentAttendanceScanner(props: Parameters<typeof AttendanceScannerAction>[0]) {
  const available = useMobileAttendanceScanner()
  return available ? <AttendanceScannerAction key={props.pilot.studentId} {...props} /> : null
}

export function ContextualStudentAttendanceScanner({ pilot, classroomIds }: {
  pilot: AttendanceScannerPilot
  classroomIds: string[]
}) {
  const available = useMobileAttendanceScanner()
  const { view, now } = useStudentAttendanceStatusView(pilot.studentId, available && classroomIds.length > 0)
  return available ? <AttendanceScannerAction key={pilot.studentId} pilot={pilot} classroomIds={classroomIds} view={view} now={now} /> : null
}
