'use client'

import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { formatInTimeZone } from 'date-fns-tz'
import { Check, RotateCcw } from 'lucide-react'
import { AttendanceMarkButton, SORTABLE_ATTENDANCE_STATUSES } from '@/app/classrooms/[classroomId]/TeacherAttendanceControls'
import { useDailyStudentSort } from '@/hooks/useDailyStudentSort'
import { useTeacherAttendanceController, type TeacherAttendanceMark } from '@/hooks/useTeacherAttendanceController'
import { useTeacherManualAttendanceController } from '@/hooks/useTeacherManualAttendanceController'
import { useTeacherTodayAttendance } from '@/hooks/useTeacherTodayAttendance'
import { deriveManualAttendanceStatus } from '@/lib/manual-attendance'
import { todayMembershipMatches } from '@/lib/teacher-today-attendance'
import { compareByNameFields } from '@/lib/table-sort'
import { Button, IconButton } from '@/ui'

export type AttendanceState = { complete: boolean; pending: boolean; progress?: string }

type Props = {
  split?: boolean
  roomId: string
  title: string
  date: string
  userId: string
  open: boolean
  disabled: boolean
  onOpen: () => void
  onState: (roomId: string, state: AttendanceState) => void
  children: (summary: ReactNode, panel: ReactNode, columns: ReactNode) => ReactNode
}

export function TeacherTodayAttendance(props: Props) {
  const { roster, error, loading: rosterLoading, authorized, current, retry } = useTeacherTodayAttendance(props.roomId, props.date, props.userId, props.disabled)
  const ids = useMemo(() => roster?.students.map(student => student.id) ?? [], [roster])
  const bara = useTeacherAttendanceController({
    classroom: { id: props.roomId, archived_at: null }, selectedDate: props.date,
    enabled: !props.disabled && roster?.mode === 'bara', isActive: true, visibleStudentIds: ids,
  })
  const manual = useTeacherManualAttendanceController({
    classroomId: props.roomId, selectedDate: props.date,
    enabled: !props.disabled && roster?.mode === 'manual', isActive: true, archived: false, visibleStudentIds: ids,
  })
  const { nameColumn } = useDailyStudentSort(props.userId)
  const [localWrites, setLocalWrites] = useState(0)
  const refreshRequested = useRef(false)
  const [pairedRefresh, setPairedRefresh] = useState(false)
  const [deferredRefresh, setDeferredRefresh] = useState(false)
  const wasPending = useRef(false)
  const localRefresh = useRef(false)
  const wasOpen = useRef(false)
  const opening = props.open && !wasOpen.current && Boolean(roster)
  const [kept, setKept] = useState<Set<string>>(new Set())
  const stateRef = useRef(props.onState)
  stateRef.current = props.onState
  useEffect(() => () => stateRef.current(props.roomId, { complete: false, pending: false }), [props.roomId])
  useEffect(() => { if (!props.open) setKept(new Set()) }, [props.open])

  const isBara = roster?.mode === 'bara'
  const controller = isBara ? bara : manual
  const view = controller.view
  const scopedView = Boolean(roster && view && view.classroomId === props.roomId && view.classDate === props.date)
  const rows = (roster?.students ?? []).map(student => {
    const candidate = bara.studentsById.get(student.id)
    const b = candidate && candidate.studentId === student.id ? candidate : undefined
    const override = manual.overridesByStudentId.get(student.id)
    return {
      ...student,
      status: isBara ? b?.status : deriveManualAttendanceStatus({
        sourceMode: manual.settings.sourceMode, hasCompletedLog: student.hasLog, override,
      }),
      override: isBara ? Boolean(b?.hasManualOverride) : Boolean(override),
      blocked: isBara ? bara.blockedStudentIds.has(student.id) : false,
      failed: isBara ? Boolean(b?.commandFailed) : false,
    }
  }).sort((a, b) => compareByNameFields(a, b, nameColumn, 'asc'))
  const pendingIds = controller.pendingStudentIds
  const pending = localWrites > 0 || Boolean(controller.activeCommand) || (!isBara && pendingIds.size > 0)
  const remotePending = isBara && pendingIds.size > 0
  const membershipMatches = Boolean(roster && view && todayMembershipMatches(roster, view))
  const uncertain = Boolean(!membershipMatches || (roster && !scopedView && !controller.loading) || controller.hasUnconfirmedMarks || rows.some(row => row.blocked || row.failed || !row.status)
    || (isBara && (!bara.attendanceReady || bara.hasUnconfirmedView || bara.view?.sync.state !== 'current')))
  const valid = current && !wasPending.current && !opening && !deferredRefresh && !pairedRefresh && scopedView && !controller.refreshing && !controller.loading && !controller.error && !error && !uncertain
  const safeToMark = authorized && !opening && !deferredRefresh && !pairedRefresh && membershipMatches && scopedView && !props.disabled && !(controller.refreshing && !localRefresh.current) && !error && !controller.loading && !controller.error
    && (!isBara || (bara.attendanceReady && !bara.hasUnconfirmedView && bara.view?.sync.state === 'current'
      && (!bara.hasUnconfirmedMarks || localWrites > 0) && rows.every(row => Boolean(row.status))))
  const unmarked = rows.filter(row => row.status === 'unmarked').length
  const complete = Boolean(!props.disabled && valid && rows.length && unmarked === 0 && !pending)
  const needsAttention = Boolean(error || controller.error || (roster && scopedView && !rosterLoading && !controller.loading && !pending && !remotePending && uncertain))
  const summaryText = !valid || pending ? 'Attendance pending'
    : !rows.length ? 'No students' : complete ? 'All marked' : `${unmarked} unmarked`
  const progress = props.open && props.split
    ? needsAttention ? 'Unavailable' : !valid || pending ? 'Pending' : summaryText
    : undefined
  useEffect(() => {
    stateRef.current(props.roomId, { complete, pending, progress })
  }, [props.roomId, complete, pending, progress])
  const refresh = () => {
    if (pending) { refreshRequested.current = true; setDeferredRefresh(true); return }
    refreshRequested.current = false
    setDeferredRefresh(false)
    localRefresh.current = false
    setPairedRefresh(true)
    retry()
    void Promise.resolve(roster ? controller.loadView(true) : undefined).finally(() => setPairedRefresh(false))
  }
  const refreshRef = useRef(refresh)
  refreshRef.current = refresh
  useEffect(() => {
    const foreground = () => { if (document.visibilityState === 'visible') refreshRef.current() }
    document.addEventListener('visibilitychange', foreground)
    return () => document.removeEventListener('visibilitychange', foreground)
  }, [])
  useEffect(() => {
    if (props.open && !wasOpen.current && roster) refreshRef.current()
    wasOpen.current = props.open
  }, [props.open, roster])
  useEffect(() => {
    if (!pending && refreshRequested.current) refreshRef.current()
  }, [pending])

  useEffect(() => {
    if (wasPending.current && !pending && !deferredRefresh) {
      retry(true)
      if (controller.hasUnconfirmedMarks && !controller.refreshing) void controller.loadView(true)
    }
    wasPending.current = pending
  }, [pending, deferredRefresh, controller.hasUnconfirmedMarks, controller.refreshing, controller.loadView, retry])

  useEffect(() => {
    if (!pending && !controller.refreshing && !rosterLoading) localRefresh.current = false
  }, [pending, controller.refreshing, rosterLoading])

  const mark = (id: string, status: TeacherAttendanceMark | 'automatic') => {
    if (formatInTimeZone(new Date(), 'America/Toronto', 'yyyy-MM-dd') !== props.date
      || !safeToMark || !controller.canMark || pendingIds.has(id)) return
    const row = rows.find(item => item.id === id)
    if (!row || row.blocked || row.failed || !row.status) return
    localRefresh.current = true
    setKept(current => new Set(current).add(id))
    setLocalWrites(value => value + 1)
    void Promise.resolve(controller.submitMarks([id], status)).finally(() => setLocalWrites(value => value - 1))
  }
  const summary = !props.open && !props.disabled ? (
    <Button type="button" variant="ghost" className="min-h-11" onClick={props.onOpen}
      aria-label={`${props.title}: ${summaryText}`}>
      {valid && !pending ? (rows.length === 0 ? <span className="text-text-muted">No students</span> : complete
        ? <span className="inline-flex items-center gap-1 text-text-muted"><Check size={16} /> All marked</span>
        : <span className="text-primary">{unmarked} unmarked</span>)
        : <span className="text-text-muted">Pending</span>}
    </Button>
  ) : null
  const counts = SORTABLE_ATTENDANCE_STATUSES.map(status => rows.filter(row => row.status === status).length)
  const showRows = authorized && !opening && !deferredRefresh && scopedView && membershipMatches && !error && !controller.error && rows.length > 0
  const columns = (
    <div className="flex shrink-0">
      {SORTABLE_ATTENDANCE_STATUSES.map((status, index) => (
        <span key={status} className={`flex h-11 w-11 items-center justify-center text-xs font-semibold ${status === 'present' ? 'text-attendance-present-text' : status === 'late' ? 'text-attendance-late-text' : 'text-attendance-absent-text'}`}>
          <span className={`whitespace-nowrap rounded-badge px-1 ${status === 'present' ? 'bg-attendance-present' : status === 'late' ? 'bg-attendance-late' : 'bg-attendance-absent'}`}>
            {status[0].toUpperCase()} {counts[index]}
          </span>
        </span>
      ))}
    </div>
  )
  const panel = props.open ? (
    <div className={props.split
      ? 'rounded-b-lg border border-t-0 border-border bg-surface px-2 pb-1 sm:px-3 [&_button]:scroll-mt-40'
      : 'rounded-lg border border-border bg-surface p-3'}>
      {needsAttention && (
        <div role="status" className="flex items-center gap-1 text-sm text-text-muted">
          Attendance unavailable. <Button type="button" variant="ghost" className="min-h-11" onClick={refresh} disabled={pending}>Retry</Button>
        </div>
      )}
      {!showRows && !needsAttention && <p className="text-sm text-text-muted">{props.disabled ? 'Attendance unavailable' : valid && rows.length === 0 ? 'No students' : 'Loading attendance…'}</p>}
      {showRows && (
        <>
          {!props.split && <div className="flex items-center justify-between gap-1">
            <span className="min-w-0 text-xs text-text-muted">{valid && !pending ? `${unmarked} unmarked` : 'Attendance pending'}</span>
            {columns}
          </div>}
          {rows.filter(row => row.status === 'unmarked' || kept.has(row.id)).map(row => {
            const name = `${row.firstName} ${row.lastName}`.trim()
            const editable = safeToMark && controller.canMark && !controller.activeCommand && !row.blocked && !row.failed && Boolean(row.status) && !pendingIds.has(row.id)
            return (
              <div key={row.id} className="flex items-center justify-between gap-1 border-t border-border">
                <div className="flex min-w-0 items-center">
                  <span className="min-w-0 break-words text-sm">{name}{row.failed && <span className="text-text-muted"> · Save failed</span>}</span>
                  {row.override && (
                    <IconButton label={`Undo override for ${name}`} tooltip="Undo override" icon={RotateCcw}
                      variant="ghost" size="xs" className="h-11 min-h-11 w-11 min-w-11" disabled={!editable}
                      onClick={() => mark(row.id, 'automatic')} />
                  )}
                </div>
                <div className="flex shrink-0">
                  {SORTABLE_ATTENDANCE_STATUSES.map(status => (
                    <AttendanceMarkButton comfortable={props.split} key={status} studentName={name} status={status} active={row.status === status}
                      disabled={!editable} onClick={() => { if (row.status !== status) mark(row.id, status) }} />
                  ))}
                </div>
              </div>
            )
          })}
        </>
      )}
    </div>
  ) : null
  return <>{props.children(summary, panel, showRows ? columns : null)}</>
}
