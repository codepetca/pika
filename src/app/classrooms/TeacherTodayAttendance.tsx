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
  roomId: string; title: string; date: string; userId: string; open: boolean; disabled: boolean
  onOpen: () => void
  onState: (roomId: string, state: { complete: boolean; pending: boolean }) => void
  children: (summary: ReactNode, panel: ReactNode) => ReactNode
}

export function TeacherTodayAttendance(props: Props) {
  const { roster, error, retry } = useTeacherTodayAttendance(props.roomId, props.date, props.userId, props.disabled)
  const ids = useMemo(() => roster?.students.map(student => student.id) ?? [], [roster])
  const bara = useTeacherAttendanceController({ classroom: { id: props.roomId, archived_at: null }, selectedDate: props.date,
    enabled: !props.disabled && roster?.mode === 'bara', isActive: true, visibleStudentIds: ids })
  const manual = useTeacherManualAttendanceController({ classroomId: props.roomId, selectedDate: props.date,
    enabled: !props.disabled && roster?.mode === 'manual', isActive: true, archived: false, visibleStudentIds: ids })
  const { nameColumn } = useDailyStudentSort(props.userId)
  const [kept, setKept] = useState<Set<string>>(new Set())
  // The shared controllers expose optimistic views but not a confirmed base for both modes.
  const [changed, setChanged] = useState(false)
  const stateRef = useRef(props.onState)
  stateRef.current = props.onState
  useEffect(() => () => stateRef.current(props.roomId, { complete: false, pending: false }), [props.roomId])
  useEffect(() => { if (!props.open) setKept(new Set()) }, [props.open])


  const isBara = roster?.mode === 'bara'
  const viewValid = isBara
    ? Boolean(bara.view && bara.view.classroomId === props.roomId && bara.view.classDate === props.date
      && bara.attendanceReady && !bara.hasUnconfirmedView && bara.view.sync.state !== 'pending' && !bara.error && !bara.loading
      && roster?.students.every(student => bara.studentsById.has(student.id)))
    : Boolean(roster && manual.view && manual.view.classroomId === props.roomId && manual.view.classDate === props.date
      && !manual.loading && !manual.error)
  const rows = (roster?.students ?? []).map(student => {
    const b = bara.studentsById.get(student.id)
    const override = manual.overridesByStudentId.get(student.id)
    return { ...student, status: isBara ? b?.status : deriveManualAttendanceStatus({ sourceMode: manual.settings.sourceMode,
      hasCompletedLog: student.hasLog, override }), override: isBara ? Boolean(b?.hasManualOverride) : Boolean(override),
      blocked: isBara ? bara.blockedStudentIds.has(student.id) : false, failed: isBara ? Boolean(b?.commandFailed) : false }
  }).sort((a, b) => compareByNameFields({ ...a, id: a.id }, { ...b, id: b.id }, nameColumn, 'asc'))
  const pendingIds = isBara ? bara.pendingStudentIds : manual.pendingStudentIds
  const pending = pendingIds.size > 0 || Boolean(isBara ? bara.activeCommand : manual.activeCommand)
  useEffect(() => {
    const refresh = () => { if (document.visibilityState === 'visible' && !pending) retry() }
    document.addEventListener('visibilitychange', refresh)
    return () => document.removeEventListener('visibilitychange', refresh)
  }, [retry, pending])
  const unmarked = rows.filter(row => row.status === 'unmarked').length
  const complete = Boolean(!props.disabled && viewValid && rows.length && unmarked === 0 && !pending && !changed && !rows.some(row => row.failed))
  useEffect(() => { stateRef.current(props.roomId, { complete, pending }) }, [props.roomId, complete, pending])
  const available = !props.disabled && Boolean(roster) && viewValid
  const retryAll = () => { retry() }
  const mark = (id: string, status: TeacherAttendanceMark | 'automatic') => {
    setChanged(true)
    setKept(current => new Set(current).add(id))
    void (isBara ? bara.submitMarks([id], status) : manual.submitMarks([id], status))
  }
  const summary = !props.open && available && !changed ? (
    <Button type="button" variant="ghost" className="min-h-11" onClick={props.onOpen} aria-label={`${props.title}: ${complete ? 'All marked' : `${unmarked} unmarked`}`}>
      {complete ? <span className="inline-flex items-center gap-1 text-text-muted"><Check size={16} /> All marked</span> : <span className="text-primary">{unmarked} unmarked</span>}
    </Button>
  ) : null
  const failure = error || (roster && (isBara ? bara.error || (!bara.loading && (!bara.attendanceReady || bara.hasUnconfirmedView || (bara.view && !roster.students.every(student => bara.studentsById.has(student.id))))) : manual.error))
  const counts = SORTABLE_ATTENDANCE_STATUSES.map(status => rows.filter(row => row.status === status).length)
  const panel = props.open ? <div className="rounded-lg bg-surface p-3">
    {failure ? <div role="alert">Attendance unavailable. <Button type="button" variant="ghost" onClick={retryAll}>Retry</Button></div>
      : !available ? <p className="text-text-muted">{props.disabled ? 'Attendance unavailable' : 'Loading attendance…'}</p>
      : <>
        <div className="flex items-center justify-between gap-2"><span>{unmarked} unmarked</span><div className="flex pr-11">{SORTABLE_ATTENDANCE_STATUSES.map((status, index) => <span key={status} className={`flex h-11 w-11 items-center justify-center text-xs font-semibold ${status === 'present' ? 'text-attendance-present-text' : status === 'late' ? 'text-attendance-late-text' : 'text-attendance-absent-text'}`}><span className={`rounded-badge px-1 ${status === 'present' ? 'bg-attendance-present' : status === 'late' ? 'bg-attendance-late' : 'bg-attendance-absent'}`}>{status[0].toUpperCase()} {counts[index]}</span></span>)}</div></div>
        {rows.filter(row => row.status === 'unmarked' || kept.has(row.id)).map(row => {
          const name = `${row.firstName} ${row.lastName}`.trim()
          const editable = !props.disabled && (isBara ? bara.canMark && !bara.activeCommand : manual.canMark && !manual.activeCommand) && !row.blocked && !pendingIds.has(row.id)
          return <div key={row.id} className="flex items-center justify-between gap-2"><span className="min-w-0 break-words">{name}{row.failed ? <span className="text-text-muted"> · Save failed</span> : null}</span><div className="flex shrink-0">{SORTABLE_ATTENDANCE_STATUSES.map(status => <AttendanceMarkButton key={status} studentName={name} status={status} active={row.status === status} disabled={!editable} onClick={() => { if (row.status !== status) mark(row.id, status) }} />)}{row.override ? <IconButton label={`Undo override for ${name}`} tooltip="Undo override" icon={RotateCcw} variant="ghost" size="xs" className="h-11 min-h-11 w-11 min-w-11" disabled={!editable} onClick={() => mark(row.id, 'automatic')} /> : <span className="w-11" />}</div></div>
        })}
      </>}
    <div className="mt-2 flex justify-end"><Button type="button" variant="ghost" disabled={pending} onClick={props.onOpen}>Done</Button></div>
  </div> : null
  return <>{props.children(summary, panel)}</>
}
