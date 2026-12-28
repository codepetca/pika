'use client'

import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { Check, RotateCcw } from 'lucide-react'
import { AttendanceMarkButton, SORTABLE_ATTENDANCE_STATUSES } from '@/app/classrooms/[classroomId]/TeacherAttendanceControls'
import { useDailyStudentSort } from '@/hooks/useDailyStudentSort'
import { useTeacherAttendanceController, type TeacherAttendanceMark } from '@/hooks/useTeacherAttendanceController'
import { useTeacherManualAttendanceController } from '@/hooks/useTeacherManualAttendanceController'
import { useTeacherTodayAttendance } from '@/hooks/useTeacherTodayAttendance'
import { deriveManualAttendanceStatus } from '@/lib/manual-attendance'
import { compareByNameFields } from '@/lib/table-sort'
import { Button, IconButton } from '@/ui'

type Props = {
  roomId: string
  title: string
  date: string
  userId: string
  open: boolean
  disabled: boolean
  onOpen: () => void
  onState: (roomId: string, state: { complete: boolean; pending: boolean }) => void
  children: (summary: ReactNode, panel: ReactNode) => ReactNode
}

export function TeacherTodayAttendance(props: Props) {
  const { roster, error, retry } = useTeacherTodayAttendance(props.roomId, props.date, props.userId, props.disabled)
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
    const b = bara.studentsById.get(student.id)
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
  const pending = pendingIds.size > 0 || Boolean(controller.activeCommand)
  const uncertain = Boolean(rows.length === 0 || (roster && !scopedView && !controller.loading) || controller.hasUnconfirmedMarks || rows.some(row => row.blocked || row.failed || !row.status)
    || (isBara && (!bara.attendanceReady || bara.hasUnconfirmedView || bara.view?.sync.state !== 'current')))
  const valid = scopedView && !controller.loading && !controller.error && !error && !uncertain
  const unmarked = rows.filter(row => row.status === 'unmarked').length
  const complete = Boolean(!props.disabled && valid && rows.length && unmarked === 0 && !pending)
  useEffect(() => { stateRef.current(props.roomId, { complete, pending }) }, [props.roomId, complete, pending])
  useEffect(() => {
    const refresh = () => { if (document.visibilityState === 'visible' && !pending) retry() }
    document.addEventListener('visibilitychange', refresh)
    return () => document.removeEventListener('visibilitychange', refresh)
  }, [retry, pending])

  const retryAll = () => {
    retry()
    if (roster && !pending) void controller.loadView(true)
  }
  const mark = (id: string, status: TeacherAttendanceMark | 'automatic') => {
    setKept(current => new Set(current).add(id))
    void controller.submitMarks([id], status)
  }
  const summary = !props.open && !props.disabled ? (
    <Button type="button" variant="ghost" className="min-h-11" onClick={props.onOpen}
      aria-label={`${props.title}: ${valid && !pending ? (complete ? 'All marked' : `${unmarked} unmarked`) : 'Attendance pending'}`}>
      {valid && !pending ? (complete
        ? <span className="inline-flex items-center gap-1 text-text-muted"><Check size={16} /> All marked</span>
        : <span className="text-primary">{unmarked} unmarked</span>)
        : <span className="text-text-muted">Attendance pending</span>}
    </Button>
  ) : null
  const counts = SORTABLE_ATTENDANCE_STATUSES.map(status => rows.filter(row => row.status === status).length)
  const showRows = scopedView && rows.length > 0
  const needsAttention = Boolean(error || controller.error || (roster && !controller.loading && uncertain))
  const panel = props.open ? (
    <div className="rounded-lg border border-border bg-surface p-3">
      {needsAttention && (
        <div role="status" className="flex items-center gap-1 text-sm text-text-muted">
          Attendance pending. <Button type="button" variant="ghost" className="min-h-11" onClick={retryAll} disabled={pending}>Retry refresh</Button>
        </div>
      )}
      {!showRows && !needsAttention && <p className="text-sm text-text-muted">{props.disabled ? 'Attendance unavailable' : 'Loading attendance…'}</p>}
      {showRows && (
        <>
          <div className="flex items-center justify-between gap-1">
            <span className="min-w-0 text-xs text-text-muted">{valid && !pending ? `${unmarked} unmarked` : 'Attendance pending'}</span>
            <div className="flex shrink-0">
              {SORTABLE_ATTENDANCE_STATUSES.map((status, index) => (
                <span key={status} className={`flex h-11 w-11 items-center justify-center text-xs font-semibold ${status === 'present' ? 'text-attendance-present-text' : status === 'late' ? 'text-attendance-late-text' : 'text-attendance-absent-text'}`}>
                  <span className={`rounded-badge px-1 ${status === 'present' ? 'bg-attendance-present' : status === 'late' ? 'bg-attendance-late' : 'bg-attendance-absent'}`}>
                    {status[0].toUpperCase()} {counts[index]}
                  </span>
                </span>
              ))}
            </div>
          </div>
          {rows.filter(row => row.status === 'unmarked' || kept.has(row.id)).map(row => {
            const name = `${row.firstName} ${row.lastName}`.trim()
            const editable = !props.disabled && controller.canMark && !controller.activeCommand && !row.blocked && !pendingIds.has(row.id)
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
                    <AttendanceMarkButton key={status} studentName={name} status={status} active={row.status === status}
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
  return <>{props.children(summary, panel)}</>
}
