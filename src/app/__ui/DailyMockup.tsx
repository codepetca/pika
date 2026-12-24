'use client'

import styles from '@/app/classrooms/[classroomId]/TeacherAttendanceTab.module.css'
import { useEffect, useId, useMemo, useRef, useState } from 'react'
import { format, parseISO } from 'date-fns'
import { Check, Clock3, Download, MoreVertical, Printer, QrCode as QrCodeIcon, RotateCcw, Settings } from 'lucide-react'
import {
  ATTENDANCE_STATUS_DOT_CLASSES,
  ATTENDANCE_STATUS_LABELS,
  AttendanceStatusSortChip,
  AttendanceMarkButton,
  attendanceTimeLabels,
  useCompactAttendanceDate,
  SORTABLE_ATTENDANCE_STATUSES,
} from '@/app/classrooms/[classroomId]/TeacherAttendanceControls'
import { LogSummaryContent } from '@/app/classrooms/[classroomId]/LogSummary'
import { DateNavigator } from '@/components/DateNavigator'
import {
  TeacherWorkSurfaceIconMenuButton,
  type TeacherWorkSurfaceActionItem,
} from '@/components/teacher-work-surface/TeacherWorkSurfaceActionCluster'
import { TeacherWorkSurfaceContextBar } from '@/components/teacher-work-surface/TeacherWorkSurfaceContextBar'
import { TeacherWorkSurfaceShell } from '@/components/teacher-work-surface/TeacherWorkSurfaceShell'
import { TeacherWorkSurfaceTableFrame } from '@/components/teacher-work-surface/TeacherWorkSurfaceTableFrame'
import { addDaysToDateString, getPastRelativeDateLabel } from '@/lib/date-string'
import {
  ATTENDANCE_SESSION_TOO_LONG_MESSAGE,
  MAX_ATTENDANCE_SESSION_MINUTES,
  attendanceSessionDurationMinutes,
} from '@/lib/attendance-session-duration'
import type { TeacherAttendanceStatus } from '@/lib/teacher-attendance'
import {
  Button,
  Card,
  ConfirmDialog,
  ContentDialog,
  DataTable,
  DataTableBody,
  DataTableCell,
  DataTableHead,
  DataTableHeaderCell,
  DataTableRow,
  DialogPanel,
  FormField,
  IconButton,
  Input,
  QrCode,
  SegmentedControl,
  SortableHeaderCell,
  TableSelectionCheckbox,
  Tooltip,
  cn,
} from '@/ui'

const REFERENCE_TODAY = '2026-09-16'

const DAILY_STUDENTS = [
  { id: 'maya', first: 'Maya', last: 'Chen', checkIn: '8:52 AM', log: 'Compared shade and sunlight plots.', automaticStatus: 'present' as const, status: 'present' as const },
  { id: 'noah', first: 'Noah', last: 'Williams', checkIn: '9:07 AM', log: 'Recorded soil moisture and insects.', automaticStatus: 'present' as const, status: 'late' as const },
  { id: 'sana', first: 'Sana', last: 'Patel', checkIn: null, log: null, automaticStatus: 'unmarked' as const, status: 'absent' as const },
  { id: 'theo', first: 'Theo', last: 'Martin', checkIn: '8:48 AM', log: 'Mapped the edge of the pond habitat.', automaticStatus: 'present' as const, status: 'present' as const },
]

type DailyStudentId = (typeof DAILY_STUDENTS)[number]['id']
type SortKey = 'first' | 'last'
type AttendanceMark = (typeof SORTABLE_ATTENDANCE_STATUSES)[number]
type AttendanceTime = { startsAt: string; endsAt: string }
export type DailyAttendanceMode = 'qr' | 'manual'
type ManualAttendanceMode = 'log' | 'manual'

function initialStudentRecord<T>(getValue: (student: (typeof DAILY_STUDENTS)[number]) => T) {
  return Object.fromEntries(DAILY_STUDENTS.map((student) => [student.id, getValue(student)])) as Record<DailyStudentId, T>
}

function clampMinutes(value: number, maximum: number) {
  if (!Number.isFinite(value)) return 0
  return Math.min(Math.max(value, 0), maximum)
}

export function DailyMockup({
  attendanceMode = 'qr',
  onPrototypeAction,
}: {
  attendanceMode?: DailyAttendanceMode
  onPrototypeAction: (action: string) => void
}) {
  const classroomQrTitleId = useId()
  const mockupRef = useRef<HTMLDivElement>(null)
  const [summaryStudentId, setSummaryStudentId] = useState<DailyStudentId | null>(null)
  const hasQrCheckIn = attendanceMode === 'qr'
  const [date, setDate] = useState('2026-09-16')
  const compactDate = useCompactAttendanceDate()
  const [showRelativeDate, setShowRelativeDate] = useState(true)
  const [isAttendanceOpen, setIsAttendanceOpen] = useState(true)
  const [isClassroomQrOpen, setIsClassroomQrOpen] = useState(false)
  const [isRotateQrOpen, setIsRotateQrOpen] = useState(false)
  const [manualAttendanceMode, setManualAttendanceMode] = useState<ManualAttendanceMode>('manual')
  const [isBatchDialogOpen, setIsBatchDialogOpen] = useState(false)
  const [isTimeDialogOpen, setIsTimeDialogOpen] = useState(false)
  const [attendanceTime, setAttendanceTime] = useState<AttendanceTime | null>({ startsAt: '09:00', endsAt: '10:00' })
  const { full: timeLabel, compact: compactTimeLabel } = attendanceTimeLabels(attendanceTime?.startsAt, attendanceTime?.endsAt)
  const [draftStartsAt, setDraftStartsAt] = useState('09:00')
  const [draftEndsAt, setDraftEndsAt] = useState('10:00')
  const [entryOpensMinutesBefore, setEntryOpensMinutesBefore] = useState(10)
  const [presentGraceMinutes, setPresentGraceMinutes] = useState(5)
  const [entryClosesMinutesBeforeEnd, setEntryClosesMinutesBeforeEnd] = useState(0)
  const [absentMinutesBeforeEnd, setAbsentMinutesBeforeEnd] = useState(0)
  const [sessionEndDay, setSessionEndDay] = useState<'same' | 'next'>('same')
  const [opensAutomatically, setOpensAutomatically] = useState(true)
  const [sort, setSort] = useState<{ key: SortKey; direction: 'asc' | 'desc' }>({ key: 'last', direction: 'asc' })
  const [statusSort, setStatusSort] = useState<AttendanceMark | null>(null)
  const [automaticStatuses, setAutomaticStatuses] = useState<Record<DailyStudentId, TeacherAttendanceStatus>>(() => (
    initialStudentRecord((student) => (
      hasQrCheckIn ? student.automaticStatus : manualAttendanceMode === 'log' && student.log ? 'present' : 'unmarked'
    ))
  ))
  const [statuses, setStatuses] = useState<Record<DailyStudentId, TeacherAttendanceStatus>>(() => (
    initialStudentRecord((student) => student.status)
  ))
  const [manualChanges, setManualChanges] = useState<Record<DailyStudentId, boolean>>(() => (
    initialStudentRecord((student) => student.status !== (
      hasQrCheckIn ? student.automaticStatus : manualAttendanceMode === 'log' && student.log ? 'present' : 'unmarked'
    ))
  ))
  const [checkIns, setCheckIns] = useState<Record<DailyStudentId, string | null>>(() => (
    initialStudentRecord((student) => student.checkIn)
  ))
  const attendanceDuration = attendanceSessionDurationMinutes(
    draftStartsAt,
    draftEndsAt,
    sessionEndDay === 'next' ? 1 : 0,
  ) ?? 0
  const timingRuleMaxMinutes = Math.min(
    MAX_ATTENDANCE_SESSION_MINUTES,
    Math.max(0, attendanceDuration),
  )
  const attendanceTimeValidationError = !draftStartsAt || !draftEndsAt
    ? 'Choose both session times.'
    : attendanceDuration <= 0
      ? 'Session end must be after session start.'
      : attendanceDuration > MAX_ATTENDANCE_SESSION_MINUTES
        ? ATTENDANCE_SESSION_TOO_LONG_MESSAGE
        : ''

  useEffect(() => {
    setPresentGraceMinutes((current) => clampMinutes(current, timingRuleMaxMinutes))
    setEntryClosesMinutesBeforeEnd((current) => clampMinutes(current, timingRuleMaxMinutes))
    setAbsentMinutesBeforeEnd((current) => clampMinutes(current, timingRuleMaxMinutes))
  }, [timingRuleMaxMinutes])

  const students = useMemo(() => [...DAILY_STUDENTS].sort((a, b) => {
    if (statusSort) {
      const statusDifference = Number(statuses[b.id] === statusSort) - Number(statuses[a.id] === statusSort)
      if (statusDifference !== 0) return statusDifference
    }
    const direction = sort.direction === 'asc' ? 1 : -1
    return direction * a[sort.key].localeCompare(b[sort.key])
  }), [sort, statuses, statusSort])
  const statusCounts = useMemo(() => Object.values(statuses).reduce((counts, status) => {
    if (status !== 'unmarked') counts[status] += 1
    return counts
  }, { present: 0, late: 0, absent: 0 }), [statuses])

  const toggleSort = (key: SortKey) => {
    setStatusSort(null)
    setSort((current) => ({
      key,
      direction: current.key === key && current.direction === 'asc' ? 'desc' : 'asc',
    }))
  }
  const markStudent = (studentId: DailyStudentId, status: AttendanceMark) => {
    setStatuses((current) => ({ ...current, [studentId]: status }))
    setManualChanges((current) => ({ ...current, [studentId]: true }))
  }
  const undoStudent = (studentId: DailyStudentId) => {
    setStatuses((current) => ({ ...current, [studentId]: automaticStatuses[studentId] }))
    setManualChanges((current) => ({ ...current, [studentId]: false }))
    onPrototypeAction('Revert manual attendance change')
  }
  const markAll = (status: AttendanceMark) => {
    setStatuses(initialStudentRecord(() => status))
    setManualChanges(initialStudentRecord(() => true))
    setIsBatchDialogOpen(false)
    onPrototypeAction(`Mark all students ${status}`)
  }
  const revertManualChanges = () => {
    setStatuses({ ...automaticStatuses })
    setManualChanges(initialStudentRecord(() => false))
    setIsBatchDialogOpen(false)
    onPrototypeAction('Revert all manual attendance changes')
  }
  const clearQrCheckIns = () => {
    const clearedAutomaticStatuses = initialStudentRecord<TeacherAttendanceStatus>(() => 'unmarked')
    setCheckIns(initialStudentRecord(() => null))
    setAutomaticStatuses(clearedAutomaticStatuses)
    setStatuses((current) => initialStudentRecord((student) => (
      manualChanges[student.id] ? current[student.id] : 'unmarked'
    )))
    setIsBatchDialogOpen(false)
    onPrototypeAction('Clear QR check-ins')
  }
  const selectManualAttendanceMode = (mode: ManualAttendanceMode) => {
    const nextAutomaticStatuses = initialStudentRecord<TeacherAttendanceStatus>((student) => (
      mode === 'log'
        ? student.log ? 'present' : 'unmarked'
        : 'unmarked'
    ))
    setManualAttendanceMode(mode)
    setAutomaticStatuses(nextAutomaticStatuses)
    setStatuses(initialStudentRecord((student) => student.status))
    setManualChanges(initialStudentRecord((student) => student.status !== nextAutomaticStatuses[student.id]))
    onPrototypeAction(mode === 'log' ? 'Turn on attendance from log' : 'Turn off attendance from log')
  }
  const openTimeDialog = () => {
    setDraftStartsAt(attendanceTime?.startsAt ?? '09:00')
    setDraftEndsAt(attendanceTime?.endsAt ?? '10:00')
    setIsTimeDialogOpen(true)
  }
  const saveAttendanceTime = () => {
    if (attendanceTimeValidationError) return
    setAttendanceTime({ startsAt: draftStartsAt, endsAt: draftEndsAt })
    setIsTimeDialogOpen(false)
    onPrototypeAction('Save attendance time')
  }
  const clearAttendanceTime = () => {
    setAttendanceTime(null)
    setIsTimeDialogOpen(false)
    onPrototypeAction('Clear attendance time')
  }

  const moreActions: TeacherWorkSurfaceActionItem[] = [
    ...(hasQrCheckIn ? [{
      id: 'attendance-open',
      label: isAttendanceOpen ? 'Close attendance' : 'Open attendance',
      description: isAttendanceOpen ? 'Stop accepting QR check-ins' : 'Allow QR check-ins for this date',
      checked: isAttendanceOpen,
      checkedRole: 'menuitemcheckbox',
      onSelect: () => {
        setIsAttendanceOpen((current) => !current)
        onPrototypeAction(isAttendanceOpen ? 'Close attendance' : 'Open attendance')
      },
    } satisfies TeacherWorkSurfaceActionItem] : []),
    {
      id: 'edit-time',
      label: 'Edit time',
      icon: <Clock3 className="h-4 w-4" aria-hidden="true" />,
      onSelect: openTimeDialog,
    },
    ...(!hasQrCheckIn ? [
      {
        id: 'attendance-from-log',
        label: 'Attendance from log',
        description: 'A completed log marks the student Present',
        checked: manualAttendanceMode === 'log',
        checkedRole: 'menuitemcheckbox' as const,
        dividerBefore: true,
        onSelect: () => selectManualAttendanceMode(manualAttendanceMode === 'log' ? 'manual' : 'log'),
      },
    ] : []),
    {
      id: 'mark-all',
      label: 'Edit attendance',
      dividerBefore: true,
      onSelect: () => setIsBatchDialogOpen(true),
    },
    {
      id: 'relative-date',
      label: showRelativeDate ? 'Hide relative date' : 'Show relative date',
      checked: showRelativeDate,
      checkedRole: 'menuitemcheckbox',
      onSelect: () => setShowRelativeDate((current) => !current),
    },
    { id: 'sort-first', label: 'Sort by first name', onSelect: () => { setStatusSort(null); setSort({ key: 'first', direction: 'asc' }) } },
    { id: 'sort-last', label: 'Sort by last name', onSelect: () => { setStatusSort(null); setSort({ key: 'last', direction: 'asc' }) } },
    {
      id: 'markdown',
      label: 'Edit all logs in Markdown',
      dividerBefore: true,
      onSelect: () => onPrototypeAction('Edit Daily logs in Markdown'),
    },
  ]
  const posterActions: TeacherWorkSurfaceActionItem[] = [
    {
      id: 'print-poster',
      label: 'Print poster',
      icon: <Printer className="h-4 w-4" aria-hidden="true" />,
      onSelect: () => onPrototypeAction('Print classroom QR poster'),
    },
    {
      id: 'download-svg',
      label: 'Download SVG',
      icon: <Download className="h-4 w-4" aria-hidden="true" />,
      onSelect: () => onPrototypeAction('Download classroom QR SVG'),
    },
    {
      id: 'rotate-qr',
      label: 'Rotate QR',
      icon: <RotateCcw className="h-4 w-4" aria-hidden="true" />,
      onSelect: () => setIsRotateQrOpen(true),
    },
  ]

  const actionBar = (
    <TeacherWorkSurfaceContextBar
      ariaLabel="Daily mockup controls"
      className="grid-cols-[minmax(0,1fr)_auto] gap-0 px-0 sm:grid-cols-[minmax(0,1fr)_auto_minmax(min-content,1fr)] sm:gap-2 sm:px-3"
      contextClassName="hidden sm:block"
      primary={(
        <div className="flex min-w-0 items-center gap-1">
          <DateNavigator
            joined
            label={format(parseISO(date), hasQrCheckIn && compactDate ? 'MMM d' : 'EEE MMM d')}
            subtitle={showRelativeDate ? getPastRelativeDateLabel(date, REFERENCE_TODAY) : null}
            reserveSubtitleSpace={showRelativeDate}
            onPrev={() => setDate((current) => addDaysToDateString(current, -1))}
            onNext={() => setDate((current) => addDaysToDateString(current, 1))}
            onLabelClick={() => setDate(REFERENCE_TODAY)}
            labelAriaLabel="Return to reference Daily date"
            prevAriaLabel="Previous Daily date"
            nextAriaLabel="Next Daily date"
            labelClassName={cn("min-w-0 px-1 sm:min-w-28 sm:px-3", hasQrCheckIn ? styles.qrDateLabel : "min-w-20")}
          />
          <div
            role="group"
            aria-label={hasQrCheckIn ? 'Attendance time and QR check-in' : 'Attendance time'}
            className="inline-flex shrink-0 overflow-hidden rounded-control border border-border-strong bg-surface"
          >
            {hasQrCheckIn ? (
              <IconButton
                label="Check in for attendance"
                tooltip="Check in for attendance"
                icon={QrCodeIcon}
                variant="primary"
                size="sm"
                className="h-11 w-11 rounded-none border-0"
                onClick={() => setIsClassroomQrOpen(true)}
              />
            ) : null}
            <Tooltip content={attendanceTime ? `Attendance time, ${timeLabel}` : 'Set attendance time'}>
              <Button
                type="button"
                variant="ghost"
                size="sm"
                aria-label={attendanceTime
                  ? hasQrCheckIn
                    ? `Edit attendance time, attendance ${isAttendanceOpen ? 'open' : 'closed'}, ${timeLabel}`
                    : `Edit attendance time, manual attendance, ${timeLabel}`
                  : hasQrCheckIn
                    ? `Set attendance time, attendance ${isAttendanceOpen ? 'open' : 'closed'}`
                    : 'Set attendance time, manual attendance'}
                onClick={openTimeDialog}
                title={attendanceTime ? `Attendance time, ${timeLabel}` : 'Set attendance time'}
                className={cn(
                  'min-h-control rounded-none border-0 px-2 text-xs font-medium sm:px-3 sm:text-sm',
                  hasQrCheckIn && 'border-l border-border-strong',
                  hasQrCheckIn && isAttendanceOpen
                    ? 'bg-success-bg text-success hover:bg-success-bg-muted'
                    : 'bg-surface text-text-muted',
                )}
              >
                <Clock3 className="h-4 w-4 shrink-0" aria-hidden="true" />
                {!hasQrCheckIn && compactTimeLabel ? (
                  <span className={styles.manualTime}>{compactTimeLabel}</span>
                ) : null}
                <span className="hidden sm:inline">{timeLabel}</span>
              </Button>
            </Tooltip>
          </div>
        </div>
      )}
      actions={(
        <TeacherWorkSurfaceIconMenuButton
          ariaLabel="More actions"
          tooltip="More actions"
          icon={<MoreVertical className="h-4 w-4" aria-hidden="true" />}
          items={moreActions}
          menuAriaLabel="Daily more actions"
          menuAlign="end"
        />
      )}
    />
  )

  return (
    <div ref={mockupRef} className="-mx-3 space-y-3 sm:mx-0" data-testid="daily-mockup">
      <TeacherWorkSurfaceShell
        state="workspace"
        primary={actionBar}
        summary={null}
        workspaceFrame="standalone"
        workspaceFrameClassName="min-h-96 rounded-none border-0 bg-page"
        workspace={(
          <div className="flex min-h-0 flex-1 flex-col gap-3">
            <TeacherWorkSurfaceTableFrame className="max-h-80 border border-border">
              <DataTable density="tight" className="w-full table-fixed">
                <colgroup>
                  <col className="md:w-52" />
                  <col className="w-9 md:hidden" />
                  <col className="w-11" /><col className="w-11" /><col className="w-11" /><col className="w-11" />
                  <col className="hidden md:table-column" />
                  {hasQrCheckIn ? <col className="hidden w-24 md:table-column" /> : null}
                </colgroup>
                <DataTableHead sticky className="bg-surface-3">
                  <DataTableRow>
                    <SortableHeaderCell label={sort.key === 'first' ? 'Sort by first name' : 'Sort by last name'} visualLabel="Student" isActive={!statusSort} direction={sort.direction} onClick={() => toggleSort(sort.key)} density="tight" />
                    <DataTableHeaderCell density="tight" className="md:hidden !p-0" align="center">Log</DataTableHeaderCell>
                    {SORTABLE_ATTENDANCE_STATUSES.map((status) => (
                      <DataTableHeaderCell
                        key={status}
                        density="tight"
                        className="!p-0 bg-surface-3 text-center"
                      >
                        <span className="sr-only">{ATTENDANCE_STATUS_LABELS[status]}</span>
                        <AttendanceStatusSortChip
                          showInitial
                          status={status}
                          count={statusCounts[status]}
                          active={statusSort === status}
                          tooltipContent={`${statusCounts[status]} ${ATTENDANCE_STATUS_LABELS[status]}`}
                          onClick={() => {
                            setStatusSort(status)
                            onPrototypeAction(`Sort ${status} first`)
                          }}
                        />
                      </DataTableHeaderCell>
                    ))}
                    <DataTableHeaderCell density="tight" className="!p-0 bg-surface-3"><span className="sr-only">Undo override</span></DataTableHeaderCell>
                    <DataTableHeaderCell density="tight" className="hidden md:table-cell">Log</DataTableHeaderCell>
                    {hasQrCheckIn ? <DataTableHeaderCell density="tight" className="hidden md:table-cell" aria-label="Time of scan"><Clock3 className="h-4 w-4" aria-hidden="true" /></DataTableHeaderCell> : null}
                  </DataTableRow>
                </DataTableHead>
                <DataTableBody>
                  {students.map((student) => (
                    <DataTableRow key={student.id} data-summary-student-id={student.id} tabIndex={-1} aria-selected={summaryStudentId === student.id} className={cn('group', summaryStudentId === student.id ? 'bg-info-bg hover:bg-info-bg-hover' : 'hover:bg-surface-hover')}>
                      <DataTableCell density="tight" className="!pl-2 !pr-0 md:!pr-2"><span className="block whitespace-normal break-words">{student.first} {student.last}</span>{hasQrCheckIn && checkIns[student.id] ? <span className="block text-xs text-text-muted md:hidden">{checkIns[student.id]}</span> : null}</DataTableCell>
                      <DataTableCell density="tight" className="!p-0 text-center text-text-muted md:hidden">{student.log ? <Check className="mx-auto h-4 w-4" aria-label="Complete" /> : <span aria-label="No log for this date">—</span>}</DataTableCell>
                      {SORTABLE_ATTENDANCE_STATUSES.map((status) => (
                        <DataTableCell
                          key={status}
                          density="tight"
                          className="!p-0 bg-surface text-center leading-none group-hover:bg-surface-hover"
                        >
                          <AttendanceMarkButton
                            studentName={`${student.first} ${student.last}`}
                            status={status}
                            disabled={false}
                            active={statuses[student.id] === status}
                            onClick={() => markStudent(student.id, status)}
                          />
                        </DataTableCell>
                      ))}
                      <DataTableCell density="tight" className="!p-0 bg-surface text-center leading-none group-hover:bg-surface-hover">
                        {manualChanges[student.id] ? (
                          <IconButton
                            label={`Undo override for ${student.first} ${student.last}`}
                            tooltip="Undo override"
                            icon={RotateCcw}
                            variant="ghost"
                            size="xs"
                            className="h-11 min-h-11 w-11 min-w-11 md:h-8 md:min-h-8 md:w-8 md:min-w-8"
                            onClick={() => undoStudent(student.id)}
                          />
                        ) : null}
                      </DataTableCell>
                      <DataTableCell density="tight" className="hidden text-text-muted md:table-cell"><span className="block truncate">{student.log ?? '—'}</span></DataTableCell>
                      {hasQrCheckIn ? <DataTableCell density="tight" className="hidden text-text-muted md:table-cell">{checkIns[student.id] ?? <span aria-label="No QR check-in">—</span>}</DataTableCell> : null}
                    </DataTableRow>
                  ))}
                </DataTableBody>
              </DataTable>
            </TeacherWorkSurfaceTableFrame>
            <section aria-label="Class Log Summary" className="min-h-0 shrink-0 rounded-lg bg-surface">
              <LogSummaryContent actionItems={[
                { studentName: 'Maya Chen', text: 'Maya Chen has a question.', detail: 'asks whether the lab report needs a graph.' },
                { studentName: 'Noah Williams', text: 'Noah Williams has a question.', detail: 'asks when the habitat observations are due.' },
                { studentName: 'Theo Martin', text: 'Theo Martin has a question.', detail: 'asks how to label the pond-edge observations.' },
              ]} onStudentClick={(name) => {
                const student = DAILY_STUDENTS.find((item) => `${item.first} ${item.last}` === name)
                if (!student) return
                setSummaryStudentId(student.id)
                const row = mockupRef.current?.querySelector<HTMLElement>(`[data-summary-student-id="${student.id}"]`)
                row?.focus({ preventScroll: true })
                row?.scrollIntoView({ block: 'center', inline: 'nearest', behavior: 'auto' })
                onPrototypeAction(`Jump to ${name}`)
              }} />
            </section>
          </div>
        )}
      />
      <p className="text-xs leading-5 text-text-muted">
        {hasQrCheckIn
          ? 'Daily uses one classroom QR entry point. The reusable poster opens from the middle control; session and class-wide attendance commands stay in More actions.'
          : manualAttendanceMode === 'log'
            ? 'Attendance from log automatically marks students Present when they complete a log that day. Manual overrides can be reverted from the row.'
            : 'With Attendance from log off, the optional time stays passive and attendance changes only when a teacher marks it.'}
      </p>

      <ContentDialog
        isOpen={isBatchDialogOpen}
        onClose={() => setIsBatchDialogOpen(false)}
        title="Edit attendance"
        subtitle={format(parseISO(date), 'EEEE, MMMM d')}
        maxWidth="max-w-md"
        showFooterClose={false}
      >
        <div className="space-y-2">
          {SORTABLE_ATTENDANCE_STATUSES.map((status) => (
            <Button key={status} type="button" variant="secondary" className="w-full justify-start" onClick={() => markAll(status)}>
              <span className={cn('h-3 w-3 shrink-0 rounded-full', ATTENDANCE_STATUS_DOT_CLASSES[status])} aria-hidden="true" />
              Mark all {status}
            </Button>
          ))}
          <Button type="button" variant="secondary" className="w-full justify-start" onClick={revertManualChanges}>
            <RotateCcw className="h-4 w-4" aria-hidden="true" />
            Revert manual changes
          </Button>
          {hasQrCheckIn ? (
            <Button type="button" variant="danger" className="w-full justify-start" onClick={clearQrCheckIns}>
              <QrCodeIcon className="h-4 w-4" aria-hidden="true" />
              Clear QR check-ins
            </Button>
          ) : null}
        </div>
      </ContentDialog>

      <DialogPanel
        isOpen={isClassroomQrOpen}
        onClose={() => setIsClassroomQrOpen(false)}
        ariaLabelledBy={classroomQrTitleId}
        maxWidth="max-w-6xl"
        className="aspect-[2/3] overflow-hidden sm:aspect-video"
      >
        <h2 id={classroomQrTitleId} className="sr-only">Check in for attendance</h2>
        <div className="flex h-full min-h-0 flex-col items-stretch justify-center gap-3 sm:flex-row sm:gap-6">
          <div className="flex w-full min-w-0 shrink-0 flex-col items-center justify-center px-3 text-center sm:w-1/3">
            <p className="text-3xl font-semibold leading-tight text-text-default sm:text-5xl">Environmental Science</p>
            <p className="mt-4 hidden text-xl font-medium leading-tight text-text-default sm:mt-6 sm:block sm:text-3xl">
              Check in for attendance
            </p>
            <p className="mt-2 hidden text-lg font-medium text-text-muted sm:mt-3 sm:block sm:text-2xl">2:00 PM - 3:00 PM</p>
            <div className="mt-8 hidden sm:block">
              <TeacherWorkSurfaceIconMenuButton
                ariaLabel="Poster settings"
                tooltip="Poster settings"
                icon={<Settings className="h-5 w-5" aria-hidden="true" />}
                items={posterActions}
                menuAriaLabel="Poster settings"
                menuAlign="center"
                variant="secondary"
                className="h-11 w-11"
              />
            </div>
          </div>
          <div className="flex min-h-0 flex-none items-center justify-center sm:h-full sm:flex-1">
            <QrCode
              value="https://pika.codepet.ca/attendance/classroom/pattern-lab-stable-poster"
              label="Environmental Science check in for attendance QR code"
              className="aspect-square w-full max-w-64 border-0 bg-qr-background p-[10%] sm:h-full sm:w-auto sm:max-w-full"
              codeClassName="h-full max-w-none"
            />
          </div>
          <div className="absolute left-3 top-3 sm:hidden">
            <TeacherWorkSurfaceIconMenuButton
              ariaLabel="QR options"
              tooltip="QR options"
              icon={<MoreVertical className="h-5 w-5" aria-hidden="true" />}
              items={posterActions}
              menuAlign="start"
              className="h-11 w-11"
            />
          </div>
        </div>
      </DialogPanel>

      <ConfirmDialog
        isOpen={isRotateQrOpen}
        onCancel={() => setIsRotateQrOpen(false)}
        onConfirm={() => {
          setIsRotateQrOpen(false)
          onPrototypeAction('Rotate classroom QR')
        }}
        title="Rotate classroom QR?"
        description="The current printed poster will stop working immediately. Print and replace it after rotating."
        confirmLabel="Rotate QR"
        confirmVariant="danger"
      />

      <ContentDialog
        isOpen={isTimeDialogOpen}
        onClose={() => setIsTimeDialogOpen(false)}
        title="Attendance time"
        subtitle={format(parseISO(date), 'EEEE, MMMM d')}
        maxWidth={hasQrCheckIn ? 'max-w-lg' : 'max-w-sm'}
        showFooterClose={false}
      >
        <form
          className="space-y-4"
          onSubmit={(event) => {
            event.preventDefault()
            saveAttendanceTime()
          }}
        >
          <div className="grid grid-cols-2 gap-3">
            <FormField label="Starts">
              <Input type="time" value={draftStartsAt} onChange={(event) => setDraftStartsAt(event.target.value)} />
            </FormField>
            <FormField label="Ends" error={attendanceTimeValidationError || undefined}>
              <Input type="time" value={draftEndsAt} onChange={(event) => setDraftEndsAt(event.target.value)} />
            </FormField>
          </div>
          {hasQrCheckIn ? (
            <div className="space-y-4">
              <div className="rounded-control border border-border bg-surface-2 p-3">
                <p className="text-sm font-semibold text-text-default">Timing rules</p>
                <div className="mt-3 grid grid-cols-2 gap-3">
                  <FormField label="QR opens before start (min)">
                    <Input
                      type="number"
                      min={0}
                      max={120}
                      value={entryOpensMinutesBefore}
                      onChange={(event) => setEntryOpensMinutesBefore(clampMinutes(Number(event.target.value), 120))}
                    />
                  </FormField>
                  <FormField label="Grace period before late (min)">
                    <Input
                      type="number"
                      min={0}
                      max={timingRuleMaxMinutes}
                      value={presentGraceMinutes}
                      onChange={(event) => setPresentGraceMinutes(clampMinutes(Number(event.target.value), timingRuleMaxMinutes))}
                    />
                  </FormField>
                  <FormField label="QR closes before end (min)">
                    <Input
                      type="number"
                      min={0}
                      max={timingRuleMaxMinutes}
                      value={entryClosesMinutesBeforeEnd}
                      onChange={(event) => setEntryClosesMinutesBeforeEnd(clampMinutes(Number(event.target.value), timingRuleMaxMinutes))}
                    />
                  </FormField>
                  <FormField label="Absent before end (min)">
                    <Input
                      type="number"
                      min={0}
                      max={timingRuleMaxMinutes}
                      value={absentMinutesBeforeEnd}
                      onChange={(event) => setAbsentMinutesBeforeEnd(clampMinutes(Number(event.target.value), timingRuleMaxMinutes))}
                    />
                  </FormField>
                </div>
              </div>
              <FormField label="Session end day">
                <SegmentedControl
                  ariaLabel="Session end day"
                  value={sessionEndDay}
                  onChange={setSessionEndDay}
                  className="grid w-full grid-cols-2"
                  options={[
                    { value: 'same', label: 'Same class day', tooltip: 'Class end on the same day', className: 'w-full' },
                    { value: 'next', label: 'Next day', tooltip: 'Class ends the next day after midnight', className: 'w-full' },
                  ]}
                />
              </FormField>
              <label className="flex min-h-control cursor-pointer items-center gap-3 rounded-control border border-border bg-surface-2 px-3 py-2 text-sm font-medium text-text-default">
                <TableSelectionCheckbox
                  checked={opensAutomatically}
                  ariaLabel="Open and close QR attendance automatically"
                  onChange={setOpensAutomatically}
                />
                <span>Open and close QR attendance automatically</span>
              </label>
            </div>
          ) : null}
          <div className="grid grid-cols-3 gap-2 sm:flex sm:justify-end">
            <Button type="button" variant="ghost" size="sm" className="w-full sm:w-auto" onClick={clearAttendanceTime}>Clear time</Button>
            <Button type="button" variant="secondary" size="sm" className="w-full sm:w-auto" onClick={() => setIsTimeDialogOpen(false)}>Cancel</Button>
            <Button type="submit" size="sm" className="w-full sm:w-auto" disabled={Boolean(attendanceTimeValidationError)}>Save time</Button>
          </div>
        </form>
      </ContentDialog>
    </div>
  )
}
