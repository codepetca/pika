'use client'

import { useStudentTableGridlines } from '@/hooks/useStudentTableGridlines'

import {
  type CSSProperties,
  forwardRef,
  useCallback,
  useEffect,
  useImperativeHandle,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from 'react'
import {
  ClipboardCopy,
  Clock3,
  MoreVertical,
  QrCode as QrCodeIcon,
  RotateCcw,
} from 'lucide-react'
import { Spinner } from '@/components/Spinner'
import { DateNavigator } from '@/components/DateNavigator'
import { StudentLogHistory } from '@/components/StudentLogHistory'
import { TeacherWorkSurfaceContextBar } from '@/components/teacher-work-surface/TeacherWorkSurfaceContextBar'
import {
  TeacherWorkSurfaceIconMenuButton,
  type TeacherWorkSurfaceActionItem,
} from '@/components/teacher-work-surface/TeacherWorkSurfaceActionCluster'
import { TeacherWorkSurfaceShell } from '@/components/teacher-work-surface/TeacherWorkSurfaceShell'
import { TeacherWorkspaceSplit } from '@/components/teacher-work-surface/TeacherWorkspaceSplit'
import { LogSummary } from './LogSummary'
import { getTodayInToronto } from '@/lib/timezone'
import { addDaysToDateString, getPastRelativeDateLabel } from '@/lib/date-string'
import { isClassDayOnDate } from '@/lib/class-days'
import { entryHasContent } from '@/lib/attendance'
import { useClassDaysContext } from '@/hooks/useClassDays'
import {
  Button,
  ContentDialog,
  DataTable,
  DataTableBody,
  DataTableCell,
  DataTableHead,
  DataTableHeaderCell,
  DataTableRow,
  EmptyStateRow,
  FormField,
  IconButton,
  Input,
  KeyboardNavigableTable,
  PageState,
  QrCode,
  RefreshingIndicator,
  SortableHeaderCell,
  Tooltip,
  cn,
} from '@/ui'
import { useDelayedBusy } from '@/hooks/useDelayedBusy'
import { useScrollPositionMemory } from '@/hooks/useScrollPositionMemory'
import { useTableColumnWidths } from '@/hooks/useTableColumnWidths'
import {
  applyDirection,
  compareByNameFields,
  compareNullableStrings,
  toggleSort,
} from '@/lib/table-sort'
import { fetchCachedJSON, fetchJSON } from '@/lib/request-cache'
import type { BaraRoomResult } from '@/lib/server/bara-attendance-client'
import type { Classroom, Entry } from '@/types'
import { format, parseISO } from 'date-fns'
import { AttendanceWindowDialog } from './AttendanceWindowDialog'
import { TeacherClassroomQrDialog } from './TeacherClassroomQrDialog'
import { useTeacherAttendancePolicy } from '@/hooks/useTeacherAttendancePolicy'
import {
  ATTENDANCE_STATUS_DOT_CLASSES,
  AttendanceMarkButton,
  AttendanceStatusSortChip,
  SORTABLE_ATTENDANCE_STATUSES,
  STICKY_ATTENDANCE_OFFSETS,
} from './TeacherAttendanceControls'
import {
  formatTeacherAttendanceTime,
  useTeacherAttendanceController,
  type TeacherAttendanceMark,
} from '@/hooks/useTeacherAttendanceController'
import { useTeacherManualAttendanceController } from '@/hooks/useTeacherManualAttendanceController'
import { deriveManualAttendanceStatus } from '@/lib/manual-attendance'
import {
  ATTENDANCE_SESSION_TOO_LONG_MESSAGE,
  MAX_ATTENDANCE_SESSION_MINUTES,
  attendanceSessionDurationMinutes,
} from '@/lib/attendance-session-duration'

type SortColumn = 'first_name' | 'last_name' | 'id' | 'log' | 'check_in' | 'attendance_status'
type ResizableColumn = 'first' | 'last' | 'id' | 'checkIn'

const COLUMN_LIMITS: Record<ResizableColumn, { defaultWidth: number; min: number; max: number }> = {
  first: { defaultWidth: 104, min: 60, max: 160 },
  last: { defaultWidth: 104, min: 60, max: 160 },
  id: { defaultWidth: 100, min: 56, max: 180 },
  checkIn: { defaultWidth: 92, min: 76, max: 140 },
}

const getAttendanceStudentRowId = (studentId: string) => `attendance-student-row-${studentId}`

function manualAttendanceTimeDate(time: string) {
  const [hours, minutes] = time.split(':').map(Number)
  return new Date(2000, 0, 1, hours, minutes)
}

function formatManualAttendanceRange(startsAt: string, endsAt: string) {
  const start = manualAttendanceTimeDate(startsAt)
  const end = manualAttendanceTimeDate(endsAt)
  return format(start, 'a') === format(end, 'a')
    ? `${format(start, 'h:mm')} - ${format(end, 'h:mm a')}`
    : `${format(start, 'h:mm a')} - ${format(end, 'h:mm a')}`
}

interface LogRow {
  student_id: string
  student_email: string
  student_first_name: string
  student_last_name: string
  email_username: string
  entry: Entry | null
  history_preview: Entry[]
}

interface Props {
  classroom: Classroom
  attendanceEnabled?: boolean
  classroomQrAvailable?: boolean
  roomAttendanceAvailable?: boolean
  manualAttendanceEnabled?: boolean
  onSelectEntry?: (entry: Entry | null, studentName: string, studentId: string | null) => void
  onDateChange?: (date: string) => void
  isActive?: boolean
}

export interface TeacherAttendanceTabHandle {
  selectStudentByName: (name: string) => void
}

export const TeacherAttendanceTab = forwardRef<TeacherAttendanceTabHandle, Props>(function TeacherAttendanceTab({
  classroom,
  attendanceEnabled = false,
  classroomQrAvailable = false,
  roomAttendanceAvailable = false,
  manualAttendanceEnabled = false,
  onSelectEntry,
  onDateChange,
  isActive = true,
}: Props, ref) {
  const {
    classDays,
    error: classDaysError,
    hasLoadedSnapshot: hasClassDaysSnapshot,
    isLoading: classDaysLoading,
    refresh: refreshClassDays,
  } = useClassDaysContext()
  const { showGridlines, gridlinesAction } = useStudentTableGridlines()
  const [logs, setLogs] = useState<LogRow[]>([])
  const [loading, setLoading] = useState(true)
  const [refreshing, setRefreshing] = useState(false)
  const [logsError, setLogsError] = useState<string | null>(null)
  const [logsRequestVersion, setLogsRequestVersion] = useState(0)
  const [selectedDate, setSelectedDate] = useState<string>('')
  const [selectedStudentId, setSelectedStudentId] = useState<string | null>(null)
  const [summaryHighlightedStudentId, setSummaryHighlightedStudentId] = useState<string | null>(null)
  const [showIdColumn, setShowIdColumn] = useState(true)
  const [showRelativeDate, setShowRelativeDate] = useState(true)
  const dateInputRef = useRef<HTMLInputElement | null>(null)
  const selectedWorkspaceRef = useRef<HTMLDivElement | null>(null)
  const studentTableNavigationRef = useRef<HTMLDivElement | null>(null)
  const pendingKeyboardFocusStudentIdRef = useRef<string | null>(null)
  const pendingKeyboardTableFocusRef = useRef(false)
  const onSelectEntryRef = useRef(onSelectEntry)
  const hasLoadedOnceRef = useRef(false)
  const loadRequestIdRef = useRef(0)
  const currentClassroomIdRef = useRef(classroom.id)
  const currentSelectedDateRef = useRef('')
  const [detailPaneWidth, setDetailPaneWidth] = useState(50)
  const selectedStudentIdRef = useRef<string | null>(null)
  selectedStudentIdRef.current = selectedStudentId
  const [summaryReadyScopeKey, setSummaryReadyScopeKey] = useState<string | null>(null)
  const [isBatchDialogOpen, setIsBatchDialogOpen] = useState(false)
  const [isManualTimeDialogOpen, setIsManualTimeDialogOpen] = useState(false)
  const [manualDraftStartsAt, setManualDraftStartsAt] = useState('09:00')
  const [manualDraftEndsAt, setManualDraftEndsAt] = useState('10:00')
  const { columnWidths, setColumnWidth } = useTableColumnWidths({
    storageKey: 'teacher-daily:v1',
    columns: COLUMN_LIMITS,
  })
  const showBlockingSpinner = useDelayedBusy(loading && logs.length === 0)
  const [today, setToday] = useState(() => getTodayInToronto())
  const refreshToday = useCallback(() => {
    const currentToday = getTodayInToronto()
    setToday(currentToday)
    return currentToday
  }, [])
  const [{ column: sortColumn, direction: sortDirection, status: sortStatus }, setSortState] = useState<{
    column: SortColumn
    direction: 'asc' | 'desc'
    status: TeacherAttendanceMark | null
  }>({ column: 'last_name', direction: 'asc', status: null })
  const visibleStudentIds = useMemo(
    () => logs.map((log) => log.student_id),
    [logs],
  )
  const attendance = useTeacherAttendanceController({
    classroom,
    selectedDate,
    enabled: attendanceEnabled,
    isActive,
    visibleStudentIds,
  })
  const manualAttendance = useTeacherManualAttendanceController({
    classroomId: classroom.id,
    selectedDate,
    enabled: manualAttendanceEnabled,
    isActive,
    archived: Boolean(classroom.archived_at),
    visibleStudentIds,
  })
  const hours = useTeacherAttendancePolicy(classroom.id, attendanceEnabled && isActive && !classroom.archived_at)
  const [scheduleDeliveryFailure, setScheduleDeliveryFailure] = useState<string | null>(null)
  const [classroomQrOpen, setClassroomQrOpen] = useState(false)
  useEffect(() => { setClassroomQrOpen(false) }, [classroom.id, classroomQrAvailable])
  async function openAttendanceQr() {
    const ownerClassroom = classroom.id
    const ownerDate = selectedDate
    const isCurrentOwner = () => currentClassroomIdRef.current === ownerClassroom && currentSelectedDateRef.current === ownerDate
    if (roomAttendanceAvailable) {
      try {
        const rooms = await fetchJSON<BaraRoomResult<'list'>>('/api/teacher/attendance/rooms', {
          init: { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({
            operation: 'list', classroom_id: classroom.id, date: selectedDate,
          }) },
        })
        if (!isCurrentOwner()) return
        if (rooms.meeting?.room_id || (!rooms.meeting && rooms.rooms.some(room => room.room_id === rooms.default_room_id && room.paired))) {
          attendance.setAttendanceHoursOpen(true)
          return
        }
      } catch {
        if (!isCurrentOwner()) return
        attendance.setAttendanceHoursOpen(true)
        return
      }
    }
    if (classroomQrAvailable) setClassroomQrOpen(true)
    else attendance.openQrPresentation()
  }

  const occurrenceStart = formatTeacherAttendanceTime(attendance.view?.session.sessionStartsAt ?? null)
  const occurrenceEnd = formatTeacherAttendanceTime(attendance.view?.session.sessionEndsAt ?? null)
  const qrTimeLabel = occurrenceStart && occurrenceEnd ? `${occurrenceStart} - ${occurrenceEnd}` : hours.label ?? (classroom.archived_at ? attendance.windowLabel : null)
  const hoursActionLabel = qrTimeLabel
    ? `Attendance hours, ${qrTimeLabel.replace(' - ', ' to ')}`
    : hours.state === 'error'
      ? 'Attendance hours unavailable'
      : hours.state === 'loading'
        ? 'Loading attendance hours'
        : 'Set attendance hours'
  const manualTimeLabel = manualAttendance.settings.sessionStartsLocal
    && manualAttendance.settings.sessionEndsLocal
    ? formatManualAttendanceRange(
      manualAttendance.settings.sessionStartsLocal,
      manualAttendance.settings.sessionEndsLocal,
    )
    : null
  const manualDraftDuration = attendanceSessionDurationMinutes(
    manualDraftStartsAt,
    manualDraftEndsAt,
    0,
  )
  const manualTimeValidationError = !manualDraftStartsAt || !manualDraftEndsAt
    ? 'Choose both session times.'
    : manualDraftDuration === null || manualDraftDuration <= 0
      ? 'Session end must be after session start.'
      : manualDraftDuration > MAX_ATTENDANCE_SESSION_MINUTES
        ? ATTENDANCE_SESSION_TOO_LONG_MESSAGE
        : ''
  currentClassroomIdRef.current = classroom.id
  currentSelectedDateRef.current = selectedDate
  onSelectEntryRef.current = onSelectEntry

  useEffect(() => {
    const stored = window.localStorage.getItem('teacher-daily:show-id')
    if (stored === 'false') setShowIdColumn(false)
  }, [])

  useEffect(() => {
    window.localStorage.setItem('teacher-daily:show-id', String(showIdColumn))
    if (!showIdColumn && sortColumn === 'id') {
      setSortState({ column: 'last_name', direction: 'asc', status: null })
    }
  }, [showIdColumn, sortColumn])

  useEffect(() => {
    const stored = window.localStorage.getItem('teacher-daily:show-relative-date')
    if (stored === 'false') setShowRelativeDate(false)
  }, [])

  useEffect(() => {
    window.localStorage.setItem('teacher-daily:show-relative-date', String(showRelativeDate))
  }, [showRelativeDate])

  const isCurrentLogsRequest = useCallback((requestId: number, classroomId: string, date: string) => {
    return (
      loadRequestIdRef.current === requestId &&
      currentClassroomIdRef.current === classroomId &&
      currentSelectedDateRef.current === date
    )
  }, [])

  useEffect(() => {
    loadRequestIdRef.current += 1
    hasLoadedOnceRef.current = false
    setLogs([])
    setLoading(true)
    setRefreshing(false)
    setLogsError(null)
    setSelectedDate('')
    setSelectedStudentId(null)
    onSelectEntryRef.current?.(null, '', null)
  }, [classroom.id])

  // A fresh Daily view starts on Toronto today. Once initialized, explicit
  // teacher navigation remains selected for the lifetime of the mounted tab.
  useEffect(() => {
    if (classDaysLoading || (classDaysError && !hasClassDaysSnapshot)) return
    if (selectedDate) return // Already initialized
    setSelectedDate(today)
    // Do NOT setLoading(false) here — the logs fetch (Effect 3) handles it
  }, [classDaysError, classDaysLoading, hasClassDaysSnapshot, selectedDate, today])

  useEffect(() => {
    function handleVisibilityChange() {
      if (document.visibilityState === 'visible') {
        refreshToday()
      }
    }

    window.addEventListener('focus', refreshToday)
    document.addEventListener('visibilitychange', handleVisibilityChange)
    const intervalId = window.setInterval(refreshToday, 60 * 1000)

    return () => {
      window.removeEventListener('focus', refreshToday)
      document.removeEventListener('visibilitychange', handleVisibilityChange)
      window.clearInterval(intervalId)
    }
  }, [refreshToday])

  // Notify parent of date changes
  useEffect(() => {
    if (selectedDate) {
      onDateChange?.(selectedDate)
    }
  }, [selectedDate, onDateChange])

  // Selection belongs to a classroom/date, not to a refresh of that snapshot.
  useLayoutEffect(() => {
    setSelectedStudentId(null)
    setSummaryHighlightedStudentId(null)
    selectedStudentIdRef.current = null
    onSelectEntryRef.current?.(null, '', null)
  }, [classroom.id, selectedDate])

  // Fetch logs when date changes
  useEffect(() => {
    async function loadLogs() {
      if (!selectedDate) return
      if (!isActive) return
      const classroomId = classroom.id
      const date = selectedDate
      const requestId = loadRequestIdRef.current + 1
      loadRequestIdRef.current = requestId
      setLogsError(null)

      if (!isClassDayOnDate(classDays, date)) {
        if (!isCurrentLogsRequest(requestId, classroomId, date)) return
        setLogs([])
        setLogsError(null)
        hasLoadedOnceRef.current = true
        setSelectedStudentId(null)
        onSelectEntryRef.current?.(null, '', null)
        setLoading(false)
        setRefreshing(false)
        return
      }

      if (hasLoadedOnceRef.current) {
        setRefreshing(true)
      } else {
        setLoading(true)
      }
      try {
        const data = await fetchCachedJSON<{ logs?: LogRow[] }>(
          `teacher-attendance:${classroomId}:${date}`,
          `/api/teacher/logs?classroom_id=${classroomId}&date=${date}`,
          { ttlMs: 0, errorMessage: 'Failed to load attendance' },
        )
        if (!isCurrentLogsRequest(requestId, classroomId, date)) return
        const rawLogs = data.logs || []
        const mappedLogs = rawLogs.map((log: any) => ({
          ...log,
          email_username: log.student_email.split('@')[0],
        }))
        setLogs(mappedLogs)
        setLogsError(null)

        const selectedId = selectedStudentIdRef.current
        if (selectedId) {
          const selectedLog = mappedLogs.find((log: LogRow) => log.student_id === selectedId)
          if (selectedLog) {
            const name = [selectedLog.student_first_name, selectedLog.student_last_name]
              .filter(Boolean).join(' ') || selectedLog.email_username
            onSelectEntryRef.current?.(selectedLog.entry, name, selectedId)
          } else {
            setSelectedStudentId(null)
            onSelectEntryRef.current?.(null, '', null)
          }
        }
        hasLoadedOnceRef.current = true
      } catch (err) {
        if (!isCurrentLogsRequest(requestId, classroomId, date)) return
        console.error('Error loading logs:', err)
        setLogs([])
        setLogsError('The class log could not be loaded for this date.')
        setSelectedStudentId(null)
        onSelectEntryRef.current?.(null, '', null)
      } finally {
        if (!isCurrentLogsRequest(requestId, classroomId, date)) return
        setLoading(false)
        setRefreshing(false)
      }
    }
    loadLogs()
  }, [classroom.id, classDays, selectedDate, isActive, isCurrentLogsRequest, logsRequestVersion])

  const retryLogs = useCallback(() => {
    setLogsError(null)
    setLoading(true)
    setLogsRequestVersion((version) => version + 1)
  }, [])

  const isClassDay = useMemo(() => {
    if (!selectedDate) return true
    return isClassDayOnDate(classDays, selectedDate)
  }, [classDays, selectedDate])

  const attendanceRowsById = useMemo(() => new Map(logs.map((row) => {
    if (attendanceEnabled) {
      const student = attendance.studentsById.get(row.student_id)
      return [row.student_id, student ? {
        status: student.status,
        hasManualOverride: student.hasManualOverride,
        checkedInAt: student.checkedInAt,
        pending: attendance.pendingStudentIds.has(row.student_id),
      } : null] as const
    }
    if (!manualAttendanceEnabled) return [row.student_id, null] as const
    const override = manualAttendance.overridesByStudentId.get(row.student_id)
    return [row.student_id, {
      status: deriveManualAttendanceStatus({
        sourceMode: manualAttendance.settings.sourceMode,
        hasCompletedLog: Boolean(row.entry && entryHasContent(row.entry)),
        override,
      }),
      hasManualOverride: Boolean(override),
      checkedInAt: null,
      pending: manualAttendance.pendingStudentIds.has(row.student_id),
    }] as const
  })), [
    attendance.pendingStudentIds,
    attendance.studentsById,
    attendanceEnabled,
    logs,
    manualAttendance.pendingStudentIds,
    manualAttendanceEnabled,
    manualAttendance.overridesByStudentId,
    manualAttendance.settings.sourceMode,
  ])

  const showAttendance = attendanceEnabled || manualAttendanceEnabled
  const canMarkAttendance = attendanceEnabled
    ? attendance.canMark
    : manualAttendanceEnabled && manualAttendance.canMark
  const attendanceCommandActive = attendanceEnabled
    ? Boolean(attendance.activeCommand)
    : Boolean(manualAttendance.activeCommand)

  const manualSettingsPending = Boolean(manualAttendance.activeCommand)
    || manualAttendance.pendingStudentIds.size > 0
  const attendanceSettingsPending = attendanceEnabled ? attendanceCommandActive : manualSettingsPending

  const submitAttendanceMarks = useCallback((
    studentIds: string[],
    status: TeacherAttendanceMark | 'automatic',
    options?: { successText?: string },
  ) => {
    if (attendanceEnabled) {
      return attendance.submitMarks(studentIds, status, options)
    }
    if (manualAttendanceEnabled) return manualAttendance.submitMarks(studentIds, status, options)
  }, [attendance, attendanceEnabled, manualAttendance, manualAttendanceEnabled])

  const rows = useMemo(() => {
    return [...logs].sort((a, b) => {
      const compareNames = () => compareByNameFields(
        { firstName: a.student_first_name, lastName: a.student_last_name, id: a.email_username },
        { firstName: b.student_first_name, lastName: b.student_last_name, id: b.email_username },
        'last_name',
        'asc',
      )

      if (sortColumn === 'attendance_status') {
        if (!sortStatus) return compareNames()
        const aStatus = attendanceRowsById.get(a.student_id)?.status
        const bStatus = attendanceRowsById.get(b.student_id)?.status
        const statusRank = Number(bStatus === sortStatus) - Number(aStatus === sortStatus)
        return statusRank || compareNames()
      }
      if (sortColumn === 'check_in') {
        const aCheckIn = attendanceRowsById.get(a.student_id)?.checkedInAt ?? null
        const bCheckIn = attendanceRowsById.get(b.student_id)?.checkedInAt ?? null
        return applyDirection(compareNullableStrings(aCheckIn, bCheckIn), sortDirection) || compareNames()
      }
      if (sortColumn === 'log') {
        const rankOf = (row: LogRow) => {
          return row.entry && entryHasContent(row.entry) ? 0 : 1
        }
        const cmp = rankOf(a) - rankOf(b)
        if (cmp !== 0) return applyDirection(cmp, sortDirection)
        return compareByNameFields(
          { firstName: a.student_first_name, lastName: a.student_last_name, id: a.email_username },
          { firstName: b.student_first_name, lastName: b.student_last_name, id: b.email_username },
          'last_name',
          sortDirection
        )
      }
      if (sortColumn === 'id') {
        return applyDirection(a.email_username.localeCompare(b.email_username), sortDirection)
      }
      return compareByNameFields(
        { firstName: a.student_first_name, lastName: a.student_last_name, id: a.email_username },
        { firstName: b.student_first_name, lastName: b.student_last_name, id: b.email_username },
        sortColumn,
        sortDirection
      )
    })
  }, [attendanceRowsById, logs, sortColumn, sortDirection, sortStatus])

  const attendanceStatusCounts = useMemo(() => {
    const counts: Record<TeacherAttendanceMark, number> = { present: 0, late: 0, absent: 0 }
    for (const row of logs) {
      const status = attendanceRowsById.get(row.student_id)?.status
      if (status && status !== 'unmarked') counts[status] += 1
    }
    return counts
  }, [attendanceRowsById, logs])

  const {
    scrollRef: studentTableScrollRef,
    preserveScrollPosition: preserveStudentTableScrollPosition,
  } = useScrollPositionMemory<HTMLDivElement>({
    key: selectedDate ? `${classroom.id}:${selectedDate}` : null,
    enabled: !showBlockingSpinner,
    restoreToken: [
      selectedStudentId ?? 'none',
      rows.length,
      loading ? 'loading' : 'ready',
      refreshing ? 'refreshing' : 'idle',
    ].join(':'),
  })

  function handleSort(column: SortColumn) {
    setSortState((prev) => ({ ...toggleSort(prev, column), status: null }))
  }

  function handleAttendanceStatusSort(status: TeacherAttendanceMark) {
    setSortState({ column: 'attendance_status', direction: 'asc', status })
  }

  function handleRowClick(row: LogRow) {
    setSummaryHighlightedStudentId(null)
    preserveStudentTableScrollPosition()
    const newSelectedId = selectedStudentId === row.student_id ? null : row.student_id
    setSelectedStudentId(newSelectedId)

    if (newSelectedId) {
      const studentName = [row.student_first_name, row.student_last_name].filter(Boolean).join(' ') || row.email_username
      onSelectEntry?.(row.entry, studentName, row.student_id)
    } else {
      onSelectEntry?.(null, '', null)
    }
  }

  const handleDeselect = useCallback(() => {
    pendingKeyboardFocusStudentIdRef.current = null
    preserveStudentTableScrollPosition()
    setSummaryHighlightedStudentId(null)
    setSelectedStudentId(null)
    if (selectedStudentIdRef.current) onSelectEntry?.(null, '', null)
  }, [onSelectEntry, preserveStudentTableScrollPosition])

  const handleKeyboardDeselect = useCallback(() => {
    pendingKeyboardTableFocusRef.current = true
    handleDeselect()
  }, [handleDeselect])

  useEffect(() => {
    if ((!selectedStudentId && !summaryHighlightedStudentId) || !isActive) return

    function handleEscapeKey(event: KeyboardEvent) {
      if (event.key !== 'Escape' || event.defaultPrevented) return
      const hasOpenMenu = Array.from(document.querySelectorAll('[role="menu"]'))
        .some((menu) => !menu.closest('[hidden], [inert], [aria-hidden="true"]'))
      if (hasOpenMenu) return
      event.preventDefault()
      handleKeyboardDeselect()
    }

    window.addEventListener('keydown', handleEscapeKey)
    return () => window.removeEventListener('keydown', handleEscapeKey)
  }, [handleKeyboardDeselect, isActive, selectedStudentId, summaryHighlightedStudentId])

  useEffect(() => {
    if ((!selectedStudentId && !summaryHighlightedStudentId) || !isActive) return

    function handlePointerDown(event: PointerEvent) {
      const selectedWorkspace = selectedWorkspaceRef.current
      if (!selectedWorkspace) return
      if (event.target instanceof Node && selectedWorkspace.contains(event.target)) return
      handleDeselect()
    }

    window.addEventListener('pointerdown', handlePointerDown)
    return () => window.removeEventListener('pointerdown', handlePointerDown)
  }, [handleDeselect, isActive, selectedStudentId, summaryHighlightedStudentId])

  const selectStudentByRow = useCallback(
    (row: LogRow) => {
      setSummaryHighlightedStudentId(null)
      preserveStudentTableScrollPosition()
      setSelectedStudentId(row.student_id)
      const studentName =
        [row.student_first_name, row.student_last_name].filter(Boolean).join(' ') ||
        row.email_username
      onSelectEntry?.(row.entry, studentName, row.student_id)
    },
    [onSelectEntry, preserveStudentTableScrollPosition]
  )

  const selectStudentByName = useCallback(
    (name: string) => {
      const row = logs.find((logRow) => {
        const fullName = [logRow.student_first_name, logRow.student_last_name]
          .filter(Boolean)
          .join(' ')
        return fullName === name
      })
      if (row) {
        selectStudentByRow(row)
      }
    },
    [logs, selectStudentByRow]
  )

  const jumpToSummaryStudent = useCallback((name: string) => {
    const row = logs.find((logRow) =>
      [logRow.student_first_name, logRow.student_last_name].filter(Boolean).join(' ') === name
    )
    if (!row) return
    const rowElement = Array.from(
      studentTableNavigationRef.current?.querySelectorAll<HTMLTableRowElement>('tr[id]') ?? []
    ).find((element) => element.id === getAttendanceStudentRowId(row.student_id))
    if (!rowElement) return

    setSummaryHighlightedStudentId(row.student_id)
    rowElement.focus({ preventScroll: true })
    rowElement.scrollIntoView({ behavior: 'auto', block: 'center', inline: 'nearest' })
    preserveStudentTableScrollPosition()
  }, [logs, preserveStudentTableScrollPosition])

  useEffect(() => {
    if (summaryHighlightedStudentId && !rows.some((row) => row.student_id === summaryHighlightedStudentId)) {
      setSummaryHighlightedStudentId(null)
    }
  }, [rows, summaryHighlightedStudentId])

  // Keyboard navigation handler
  const handleKeyboardSelect = useCallback(
    (studentId: string) => {
      const row = rows.find((r) => r.student_id === studentId)
      if (!row) return
      pendingKeyboardFocusStudentIdRef.current = studentId
      selectStudentByRow(row)
    },
    [rows, selectStudentByRow]
  )

  useImperativeHandle(ref, () => ({
    selectStudentByName(name: string) {
      selectStudentByName(name)
    },
  }), [selectStudentByName])

  // Row keys for keyboard navigation (in sorted order)
  const rowKeys = useMemo(() => rows.map((r) => r.student_id), [rows])
  const selectedRow = useMemo(
    () => rows.find((row) => row.student_id === selectedStudentId) ?? null,
    [rows, selectedStudentId]
  )

  useEffect(() => {
    const pendingStudentId = pendingKeyboardFocusStudentIdRef.current
    if (pendingStudentId && selectedStudentId === pendingStudentId) {
      document.getElementById(getAttendanceStudentRowId(pendingStudentId))?.focus()
      pendingKeyboardFocusStudentIdRef.current = null
      return
    }

    if (!selectedStudentId && pendingKeyboardTableFocusRef.current) {
      studentTableNavigationRef.current?.focus()
      pendingKeyboardTableFocusRef.current = false
    }
  }, [selectedStudentId, summaryHighlightedStudentId])
  const selectedStudentName = selectedRow
    ? [selectedRow.student_first_name, selectedRow.student_last_name].filter(Boolean).join(' ') ||
      selectedRow.email_username
    : ''
  const selectedDateLabel = selectedDate ? format(parseISO(selectedDate), 'EEE MMM d') : 'Select date'
  const relativeDateLabel = selectedDate ? getPastRelativeDateLabel(selectedDate, today) : null
  const summaryFirstNames = useMemo(() => Object.fromEntries(logs.map((row) => [
    [row.student_first_name, row.student_last_name].filter(Boolean).join(' '),
    row.student_first_name ?? '',
  ])), [logs])
  const summaryScopeKey = `${classroom.id}:${selectedDate}`
  const summaryPanelVisible = Boolean(selectedDate && summaryReadyScopeKey === summaryScopeKey)

  useLayoutEffect(() => {
    setSummaryReadyScopeKey(null)
  }, [summaryScopeKey])

  const handleSummaryAvailabilityChange = useCallback((available: boolean) => {
    setSummaryReadyScopeKey((currentScopeKey) => {
      if (available) return summaryScopeKey
      return currentScopeKey === summaryScopeKey ? null : currentScopeKey
    })
  }, [summaryScopeKey])

  const openTimeEditor = () => {
    if (attendanceEnabled) {
      attendance.setAttendanceHoursOpen(true)
      return
    }
    setManualDraftStartsAt(manualAttendance.settings.sessionStartsLocal ?? '09:00')
    setManualDraftEndsAt(manualAttendance.settings.sessionEndsLocal ?? '10:00')
    setIsManualTimeDialogOpen(true)
  }

  const moreActions: TeacherWorkSurfaceActionItem[] = [
    ...(showAttendance ? [{
      id: 'edit-attendance-time',
      label: 'Edit time',
      icon: <Clock3 className="h-4 w-4" aria-hidden="true" />,
      disabled: attendanceSettingsPending || Boolean(classroom.archived_at),
      onSelect: openTimeEditor,
    }] : []),
    ...(manualAttendanceEnabled ? [
      {
        id: 'attendance-from-log',
        label: 'Attendance from log',
        description: 'A completed log marks the student Present',
        checked: manualAttendance.settings.sourceMode === 'log',
        checkedRole: 'menuitemcheckbox' as const,
        dividerBefore: true,
        disabled: attendanceSettingsPending || Boolean(classroom.archived_at),
        onSelect: () => void manualAttendance.saveSettings({
          sourceMode: manualAttendance.settings.sourceMode === 'log' ? 'manual' : 'log',
        }),
      },
    ] : []),
    ...(showAttendance ? [{
      id: 'edit-attendance',
      label: 'Edit attendance',
      dividerBefore: true,
      disabled: !canMarkAttendance || attendanceCommandActive,
      onSelect: () => setIsBatchDialogOpen(true),
    }] : []),
    {
      id: 'toggle-id-column',
      label: showIdColumn ? 'Hide ID column' : 'Show ID column',
      dividerBefore: true,
      onSelect: () => setShowIdColumn((visible) => !visible),
    },
    {
      id: 'toggle-relative-date',
      label: showRelativeDate ? 'Hide relative date' : 'Show relative date',
      onSelect: () => setShowRelativeDate((visible) => !visible),
    },
    gridlinesAction,
  ]
  const qrAvailable = attendanceEnabled
    && attendance.attendanceReady
    && attendance.sessionState === 'open'
    && !attendance.hasUnconfirmedView
    && !attendance.sessionPending
    && !attendance.activeCommand

  const actionBar = (
    <TeacherWorkSurfaceContextBar
      ariaLabel="Daily controls"
      testId="daily-context-bar"
      reserveActionSpace
      primary={(
        <div className="flex min-w-0 flex-wrap items-center justify-center gap-1" data-testid="daily-primary-control">
          <input
            ref={dateInputRef}
            type="date"
            value={selectedDate}
            onChange={(event) => setSelectedDate(event.target.value)}
            className="sr-only"
            tabIndex={-1}
          />
          <DateNavigator
            label={selectedDateLabel}
            subtitle={showRelativeDate ? relativeDateLabel : null}
            reserveSubtitleSpace={showRelativeDate}
            onPrev={() => setSelectedDate((current) => addDaysToDateString(current, -1))}
            onNext={() => setSelectedDate((current) => addDaysToDateString(current, 1))}
            onLabelClick={() => dateInputRef.current?.showPicker()}
            className="shrink-0"
            labelAriaLabel="Select Daily date"
            prevAriaLabel="Previous day"
            nextAriaLabel="Next day"
            labelClassName="min-w-24 px-2 sm:min-w-28 sm:px-3"
            joined
          />
          {showAttendance ? (
            <div
              role="group"
              aria-label={attendanceEnabled ? 'Attendance time and QR check-in' : 'Attendance time'}
              className="inline-flex shrink-0 overflow-hidden rounded-control border border-border-strong bg-surface"
            >
            {attendanceEnabled ? (
              <IconButton
                label={classroomQrAvailable ? 'Check in for attendance' : 'Show attendance QR'}
                tooltip={classroomQrAvailable
                  ? 'Check in for attendance'
                  : qrAvailable
                    ? 'Show attendance QR'
                    : 'QR unavailable until attendance is open'}
                icon={QrCodeIcon}
                variant="primary"
                size="sm"
                className="h-11 w-11 rounded-none border-0"
                disabled={classroomQrAvailable ? Boolean(classroom.archived_at) : !qrAvailable}
                onClick={() => void openAttendanceQr()}
              />
            ) : null}
            <Button
              type="button"
              variant="ghost"
              size="sm"
              aria-label={attendanceEnabled
                ? classroom.archived_at && qrTimeLabel
                  ? `Attendance hours, ${qrTimeLabel.replace(' - ', ' to ')}`
                  : hoursActionLabel
                : `${manualTimeLabel ? 'Edit' : 'Set'} attendance time, manual attendance${manualTimeLabel ? `, ${manualTimeLabel}` : ''}`}
              disabled={attendanceSettingsPending || Boolean(classroom.archived_at)}
              onClick={openTimeEditor}
              className={cn(
                'min-h-control rounded-none border-0 px-2 text-xs font-medium sm:px-3 sm:text-sm',
                attendanceEnabled && 'border-l border-border-strong',
                attendanceEnabled && qrAvailable
                  ? 'bg-success-bg text-success hover:bg-success-bg-muted'
                  : 'bg-surface text-text-muted',
              )}
            >
              <Clock3 className="h-4 w-4 shrink-0" aria-hidden="true" />
              {attendanceEnabled ? qrTimeLabel : manualTimeLabel}
            </Button>
            </div>
          ) : null}
        </div>
      )}
      actions={(
        <TeacherWorkSurfaceIconMenuButton
          ariaLabel="More actions"
          tooltip="More actions"
          variant="ghost"
          icon={<MoreVertical className="h-4 w-4" aria-hidden="true" />}
          items={moreActions}
          menuAriaLabel="Daily more actions"
          menuAlign="end"
        />
      )}
    />
  )

  function renderStudentTable(showLogColumn: boolean) {
    const visibleColumnCount = 3
      + (showIdColumn ? 1 : 0)
      + (attendanceEnabled ? 1 : 0)
      + (showAttendance ? 4 : 0)

    return (
      <KeyboardNavigableTable
        ref={studentTableNavigationRef}
        ariaLabel="Attendance students"
        rowKeys={rowKeys}
        selectedKey={selectedStudentId ?? summaryHighlightedStudentId}
        onSelectKey={handleKeyboardSelect}
        onDeselect={handleKeyboardDeselect}
        getRowId={getAttendanceStudentRowId}
      >
        <div
          className={cn(
            '[--daily-first:min(var(--first-width),4rem)] sm:[--daily-first:var(--first-width)]',
            '[--daily-last:min(var(--last-width),4rem)] sm:[--daily-last:var(--last-width)]',
            attendanceEnabled && '[--daily-id:0px] sm:[--daily-id:var(--id-width)] [--daily-scan:0px] md:[--daily-scan:var(--scan-width)]',
          )}
          // Leave at least 4rem for Log beside the visible columns and four pinned attendance controls.
          style={{
            '--first-width': columnWidths.first + 'px',
            '--last-width': columnWidths.last + 'px',
            '--id-width': (showIdColumn ? columnWidths.id : 0) + 'px',
            '--scan-width': (attendanceEnabled ? columnWidths.checkIn : 0) + 'px',
            '--attendance-width': showAttendance ? '11rem' : '0px',
            '--log-min-width': '4rem',
            minWidth: 'calc(var(--daily-first) + var(--daily-last) + var(--daily-id, var(--id-width)) + var(--daily-scan, var(--scan-width)) + var(--attendance-width) + var(--log-min-width))',
          } as CSSProperties}
        >
          {(refreshing || attendance.refreshing || manualAttendance.refreshing) && (
            <RefreshingIndicator />
          )}
          <DataTable density="tight" className="table-fixed">
            <colgroup>
              <col style={{ width: 'var(--daily-first)' }} />
              <col style={{ width: 'var(--daily-last)' }} />
              {showIdColumn ? (
                <col
                  className={attendanceEnabled ? 'hidden sm:table-column' : undefined}
                  style={{ width: `${columnWidths.id}px` }}
                />
              ) : null}
              <col />
              {attendanceEnabled ? (
                <col
                  className="hidden md:table-column"
                  style={{ width: `${columnWidths.checkIn}px` }}
                />
              ) : null}
              {showAttendance ? (
                <>
                  <col className="w-11" />
                  <col className="w-11" />
                  <col className="w-11" />
                  <col className="w-11" />
                </>
              ) : null}
            </colgroup>
            <DataTableHead dividers={showGridlines} sticky className="bg-surface-3">
              <DataTableRow>
                <SortableHeaderCell
                  label="First"
                  className="[&>[role=separator]]:hidden sm:[&>[role=separator]]:flex"
                  isActive={sortColumn === 'first_name'}
                  direction={sortDirection}
                  onClick={() => handleSort('first_name')}
                  buttonClassName="!pl-2 !pr-5"
                  resize={{
                    value: columnWidths.first,
                    min: COLUMN_LIMITS.first.min,
                    max: COLUMN_LIMITS.first.max,
                    onChange: (width) => setColumnWidth('first', width),
                  }}
                />
                <SortableHeaderCell
                  label="Last"
                  className="[&>[role=separator]]:hidden sm:[&>[role=separator]]:flex"
                  isActive={sortColumn === 'last_name'}
                  direction={sortDirection}
                  onClick={() => handleSort('last_name')}
                  buttonClassName="!pl-2 !pr-5"
                  resize={{
                    value: columnWidths.last,
                    min: COLUMN_LIMITS.last.min,
                    max: COLUMN_LIMITS.last.max,
                    onChange: (width) => setColumnWidth('last', width),
                  }}
                />
                {showIdColumn ? (
                  <SortableHeaderCell
                    label="ID"
                    isActive={sortColumn === 'id'}
                    direction={sortDirection}
                    onClick={() => handleSort('id')}
                    buttonClassName="!pl-2 !pr-5"
                    className={attendanceEnabled ? 'hidden sm:table-cell' : undefined}
                    resize={{
                      value: columnWidths.id,
                      min: COLUMN_LIMITS.id.min,
                      max: COLUMN_LIMITS.id.max,
                      onChange: (width) => setColumnWidth('id', width),
                    }}
                  />
                ) : null}
                <SortableHeaderCell
                  label="Log"
                  isActive={sortColumn === 'log'}
                  direction={sortDirection}
                  onClick={() => handleSort('log')}
                  align={showLogColumn ? 'left' : 'center'}
                  className={showLogColumn ? 'min-w-0' : ''}
                />
                {attendanceEnabled ? (
                  <SortableHeaderCell
                    label="Time of scan"
                    visualLabel={<Clock3 className="h-4 w-4" aria-hidden="true" />}
                    tooltipContent="Time of scan"
                    isActive={sortColumn === 'check_in'}
                    direction={sortDirection}
                    onClick={() => handleSort('check_in')}
                    buttonClassName="!pl-2 !pr-5"
                    className="hidden md:table-cell"
                    resize={{
                      value: columnWidths.checkIn,
                      min: COLUMN_LIMITS.checkIn.min,
                      max: COLUMN_LIMITS.checkIn.max,
                      onChange: (width) => setColumnWidth('checkIn', width),
                    }}
                  />
                ) : null}
                {showAttendance ? SORTABLE_ATTENDANCE_STATUSES.map((status) => (
                  <DataTableHeaderCell
                    key={status}
                    className={cn(
                      'sticky z-sticky-table !p-0 bg-surface-3 text-center',
                      STICKY_ATTENDANCE_OFFSETS[status],
                    )}
                    aria-sort={sortColumn === 'attendance_status' && sortStatus === status ? 'other' : 'none'}
                  >
                    <span className="sr-only">{status}</span>
                    <AttendanceStatusSortChip
                      status={status}
                      count={attendanceStatusCounts[status]}
                      active={sortColumn === 'attendance_status' && sortStatus === status}
                      tooltipContent={`${attendanceStatusCounts[status]} ${status === 'absent' ? 'Absent' : status[0].toUpperCase() + status.slice(1)}`}
                      onClick={() => handleAttendanceStatusSort(status)}
                    />
                  </DataTableHeaderCell>
                )) : null}
                {showAttendance ? (
                  <DataTableHeaderCell
                    className="sticky right-0 z-sticky-table !p-0 bg-surface-3"
                  >
                    <span className="sr-only">Undo override</span>
                  </DataTableHeaderCell>
                ) : null}
              </DataTableRow>
            </DataTableHead>
            <DataTableBody dividers={showGridlines}>
              {rows.map((row) => {
                const isSelected = (selectedStudentId ?? summaryHighlightedStudentId) === row.student_id
                const attendanceStudent = attendanceRowsById.get(row.student_id)
                const attendancePending = attendanceStudent?.pending ?? false
                const attendanceEditable = Boolean(
                  attendanceStudent && canMarkAttendance && !attendanceCommandActive
                  && (!attendanceEnabled || !attendance.blockedStudentIds.has(row.student_id))
                )
                const hasLog = Boolean(row.entry && entryHasContent(row.entry))
                const logText = hasLog ? row.entry?.text || '' : ''
                const completionLabel = hasLog ? 'Complete' : 'Incomplete'
                const studentName = [row.student_first_name, row.student_last_name]
                  .filter(Boolean)
                  .join(' ') || row.email_username
                const checkInTime = formatTeacherAttendanceTime(attendanceStudent?.checkedInAt ?? null)
                return (
                  <DataTableRow
                    key={row.student_id}
                    id={getAttendanceStudentRowId(row.student_id)}
                    aria-selected={isSelected}
                    tabIndex={-1}
                    className={[
                      'cursor-pointer transition-colors duration-fast ease-standard motion-reduce:transition-none',
                      isSelected
                        ? 'bg-info-bg hover:bg-info-bg-hover'
                        : 'bg-surface hover:bg-surface-hover',
                    ].join(' ')}
                    onClick={() => handleRowClick(row)}
                  >
                    <DataTableCell className="min-w-0">
                      <span className="block truncate" title={row.student_first_name || undefined}>
                        {row.student_first_name || '—'}
                      </span>
                    </DataTableCell>
                    <DataTableCell className="min-w-0">
                      <span className="block truncate" title={row.student_last_name || undefined}>
                        {row.student_last_name || '—'}
                      </span>
                      {attendanceEnabled && checkInTime ? (
                        <span className="block whitespace-nowrap text-xs tabular-nums text-text-muted md:hidden">
                          {checkInTime}
                        </span>
                      ) : null}
                    </DataTableCell>
                    {showIdColumn ? (
                      <DataTableCell
                        className={attendanceEnabled ? 'hidden text-text-muted sm:table-cell' : 'text-text-muted'}
                      >
                        <span className="block truncate" title={row.email_username}>
                          {row.email_username}
                        </span>
                      </DataTableCell>
                    ) : null}
                    <DataTableCell
                      align={showLogColumn ? 'left' : 'center'}
                      className={showLogColumn ? 'min-w-0 text-text-muted' : ''}
                    >
                      {showLogColumn && hasLog ? (
                        <span className="block truncate" title={logText}>{logText}</span>
                      ) : (
                        <span aria-label={hasLog ? completionLabel : 'No log for this date'}>—</span>
                      )}
                    </DataTableCell>
                    {attendanceEnabled ? (
                      <DataTableCell className="hidden min-w-0 text-text-muted md:table-cell">
                        {checkInTime ? <span>{checkInTime}</span> : <span className="sr-only">No QR check-in</span>}
                      </DataTableCell>
                    ) : null}
                    {showAttendance ? SORTABLE_ATTENDANCE_STATUSES.map((status) => (
                      <DataTableCell
                        key={status}
                        className={cn(
                          'sticky !p-0 bg-inherit text-center',
                          STICKY_ATTENDANCE_OFFSETS[status],
                        )}
                      >
                        {attendanceStudent ? (
                          <span onClick={(event) => event.stopPropagation()}>
                            <AttendanceMarkButton
                              studentName={studentName}
                              status={status}
                              active={attendanceStudent.status === status}
                              disabled={!attendanceEditable}
                              onClick={() => {
                                if (attendanceStudent.status !== status) {
                                  void submitAttendanceMarks([row.student_id], status)
                                }
                              }}
                            />
                          </span>
                        ) : null}
                      </DataTableCell>
                    )) : null}
                    {showAttendance ? (
                    <DataTableCell
                      className="sticky right-0 !p-0 bg-inherit text-center"
                    >
                      {attendanceStudent?.hasManualOverride ? (
                        <span onClick={(event) => event.stopPropagation()}>
                          <IconButton
                            label={`Undo override for ${studentName}`}
                            tooltip="Undo override"
                            icon={RotateCcw}
                            variant="ghost"
                            size="xs"
                            className="h-8 min-h-8 w-8 min-w-8"
                            disabled={!attendanceEditable}
                            onClick={() => void submitAttendanceMarks(
                              [row.student_id],
                              'automatic',
                              { successText: attendanceEnabled
                                ? `${studentName}'s automatic attendance restored`
                                : `${studentName}'s manual change undone` },
                            )}
                          />
                        </span>
                      ) : null}
                      {attendancePending ? <span className="sr-only">Updating attendance</span> : null}
                    </DataTableCell>
                    ) : null}
                  </DataTableRow>
                )
              })}
              {rows.length === 0 && (
                <EmptyStateRow
                  colSpan={visibleColumnCount}
                  message={isClassDay ? 'No students enrolled' : 'Not a class day'}
                />
              )}
            </DataTableBody>
          </DataTable>
        </div>
      </KeyboardNavigableTable>
    )
  }

  const detailPane = selectedRow ? (
    <StudentLogHistory
      studentId={selectedRow.student_id}
      classroomId={classroom.id}
      selectedDate={selectedDate}
      selectedEntry={selectedRow.entry}
      initialEntries={selectedRow.history_preview}
    />
  ) : (
    <div className="p-4 text-sm text-text-muted">
      Select a student to view log history.
    </div>
  )

  const workspaceContent = classDaysError && !hasClassDaysSnapshot ? (
    <PageState
      kind="error"
      title="Class schedule unavailable"
      description={classDaysError}
      compact
      action={(
        <Button type="button" onClick={() => void refreshClassDays()}>
          Try again
        </Button>
      )}
    />
  ) : loading ? (
    showBlockingSpinner ? (
      <div className="flex justify-center py-12">
        <Spinner size="lg" />
      </div>
    ) : (
      <div className="min-h-40" aria-hidden="true" />
    )
  ) : logsError ? (
    <PageState
      kind="error"
      title="Attendance unavailable"
      description={logsError}
      compact
      action={(
        <Button type="button" onClick={retryLogs}>
          Try again
        </Button>
      )}
    />
  ) : (
    <div
      ref={selectedWorkspaceRef}
      className="flex min-h-0 flex-1"
      data-testid={selectedRow ? 'daily-selected-student-workspace' : undefined}
    >
      <TeacherWorkspaceSplit
        className="min-w-0 flex-1"
        splitVariant="gapped"
        animateInspector
        primaryClassName="min-h-0"
        inspectorClassName="flex flex-col rounded-lg bg-surface"
        inspectorCollapsed={!selectedRow}
        inspectorWidth={detailPaneWidth}
        minInspectorPx={280}
        minPrimaryPx={320}
        minInspectorPercent={28}
        maxInspectorPercent={72}
        defaultInspectorWidth={50}
        onInspectorWidthChange={setDetailPaneWidth}
        dividerLabel="Resize Daily panes"
        primary={(
          <div className={cn(
            'flex h-full min-h-0 flex-col overflow-hidden transition-[gap] duration-standard ease-standard motion-reduce:transition-none',
            selectedRow ? 'gap-0' : 'gap-3',
          )}>
            {/* The table remains the same scroll/focus owner in both layouts. */}
            {/* eslint-disable-next-line jsx-a11y/click-events-have-key-events, jsx-a11y/no-static-element-interactions */}
            <div
              ref={studentTableScrollRef}
              className="relative min-h-[180px] flex-1 overflow-auto overscroll-y-contain rounded-lg bg-surface"
              data-testid="daily-student-scroll-pane"
              onScroll={preserveStudentTableScrollPosition}
              onClick={(event) => {
                if ((selectedStudentId || summaryHighlightedStudentId) && (event.target as HTMLElement).closest('table') === null) {
                  handleDeselect()
                }
              }}
            >
              {renderStudentTable(!selectedRow)}
            </div>
            {selectedDate && (
              <section
                role="region"
                aria-label="Class Log Summary"
                hidden={!summaryPanelVisible || !!selectedRow}
                aria-hidden={!!selectedRow || undefined}
                ref={(element) => { element?.toggleAttribute('inert', Boolean(selectedRow)) }}
                className={cn(
                  'min-h-0 shrink-0 overflow-hidden rounded-lg bg-surface',
                  (!summaryPanelVisible || !!selectedRow) && '!hidden',
                )}
              >
                <LogSummary
                  key={summaryScopeKey}
                  classroomId={classroom.id}
                  date={selectedDate}
                  firstNames={summaryFirstNames}
                  onStudentClick={jumpToSummaryStudent}
                  onAvailabilityChange={handleSummaryAvailabilityChange}
                />
              </section>
            )}
          </div>
        )}
        inspector={(
          <>
            <div className="flex min-h-10 items-center px-3 py-2">
              <span className="truncate text-sm font-semibold text-text-default">
                {selectedStudentName}
              </span>
            </div>
            <div className="min-h-0 flex-1 overflow-y-auto">
              {selectedRow ? detailPane : null}
            </div>
          </>
        )}
      />
    </div>
  )

  const attendanceWarning = (manualAttendanceEnabled && manualAttendance.error) ? (
    <div role="alert" className="rounded-md border border-warning bg-warning-bg px-3 py-2 text-sm text-warning">
      {manualAttendance.error}. Daily logs remain available.
    </div>
  ) : attendanceEnabled && (
    hours.error
    || scheduleDeliveryFailure === classroom.id
    || attendance.hasUnconfirmedView
    || attendance.error
    || attendance.view?.integration === 'disabled'
    || attendance.view?.integration === 'not_configured'
    || attendance.view?.session.commandFailed
    || attendance.failedStudentCount > 0
  ) ? (
    <div role="alert" className="rounded-md border border-warning bg-warning-bg px-3 py-2 text-sm text-warning">
      {hours.error
        ? hours.policy
          ? 'The latest attendance hours could not be loaded. Showing the last saved hours; reopen attendance hours to retry.'
          : 'Attendance hours could not be loaded. Open attendance hours to retry. Daily logs remain available.'
        : scheduleDeliveryFailure === classroom.id
          ? 'Hours were saved, but the last save did not confirm schedule delivery. Reopen attendance hours and save to retry.'
          : attendance.hasUnconfirmedView
            ? 'Attendance sync is delayed. The selected day’s check-in status is not confirmed.'
            : attendance.error
              ? `${attendance.error}. Daily logs remain available.`
        : attendance.view?.integration === 'not_configured'
          ? <div className="flex flex-wrap items-center justify-between gap-x-3">
              <span>Attendance hours are not configured. Daily logs remain available.</span>
              {!classroom.archived_at && attendanceEnabled && (
                <Button type="button" variant="surface" size="sm" disabled={attendanceSettingsPending} onClick={openTimeEditor}>
                  Set attendance hours
                </Button>
              )}
            </div>
          : attendance.view?.integration === 'disabled'
            ? 'Attendance is temporarily unavailable. Daily logs remain available.'
            : attendance.view?.session.commandFailed
              ? 'A previous attendance session update failed. Review the current state and try again.'
              : `${attendance.failedStudentCount} previous attendance ${attendance.failedStudentCount === 1 ? 'update' : 'updates'} failed.`}
    </div>
  ) : null

  const workspace = (
    classDaysError && hasClassDaysSnapshot
      ? (
          <div className="flex min-h-0 flex-1 flex-col gap-3">
            <div role="alert" className="flex items-center justify-between gap-3 rounded-md border border-danger bg-danger-bg px-4 py-3">
              <p className="text-sm text-danger">The latest class schedule could not be loaded.</p>
              <Button type="button" size="sm" variant="secondary" onClick={() => void refreshClassDays()}>
                Try again
              </Button>
            </div>
            {attendanceWarning}
            {workspaceContent}
          </div>
        )
      : attendanceWarning
        ? (
            <div className="flex min-h-0 flex-1 flex-col gap-3">
              {attendanceWarning}
              {workspaceContent}
            </div>
          )
        : workspaceContent
  )

  const qrEntryUrl = attendance.qrPresentation && typeof window !== 'undefined'
    ? new URL(attendance.qrPresentation.entryPath, window.location.origin).toString()
    : null

  return (
    <>
      <TeacherWorkSurfaceShell
        state="workspace"
        primary={actionBar}
        summary={null}
        workspace={workspace}
        workspaceFrame="standalone"
        workspaceFrameClassName="min-h-[360px] rounded-none border-0 bg-page"
      />
      <ContentDialog
        isOpen={attendance.qrOpen}
        onClose={() => attendance.setQrOpen(false)}
        title="Check in for attendance"
        subtitle={selectedDate ? `${classroom.title} · ${format(parseISO(selectedDate), 'EEEE, MMMM d')}` : classroom.title}
        maxWidth="max-w-none"
        panelClassName="!h-[96vh] !max-h-[96vh] !max-w-[96vw]"
        showFooterClose={false}
      >
        {attendance.qrLoading ? (
          <PageState kind="loading" title="Loading QR code" compact />
        ) : attendance.qrError ? (
          <PageState
            kind="error"
            title="QR unavailable"
            description={attendance.qrError}
            compact
            action={<Button type="button" onClick={() => void attendance.loadQrPresentation()}>Try again</Button>}
          />
        ) : qrEntryUrl && attendance.qrPresentation ? (
          <div className="flex h-full min-h-0 flex-col items-center justify-center gap-3 text-center">
            <QrCode
              value={qrEntryUrl}
              label="Student attendance check-in QR code"
              className="aspect-square w-[min(80vw,70vh)] shrink-0 max-w-full bg-qr-background p-[min(8vw,7vh)]"
              codeClassName="max-w-none"
            />
            <div>
              <p className="font-medium text-text-default">Scan to check in through Pika</p>
              <p className="mt-1 text-sm text-text-muted">
                Available until {formatTeacherAttendanceTime(attendance.qrPresentation.expiresAt)}
              </p>
            </div>
            <Button type="button" variant="secondary" onClick={() => void attendance.copyQrLink()}>
              <ClipboardCopy className="h-4 w-4" aria-hidden="true" /> Copy link
            </Button>
          </div>
        ) : null}
      </ContentDialog>
      <TeacherClassroomQrDialog
        key={`qr-${classroom.id}`}
        classroomId={classroom.id}
        classroomTitle={classroom.title}
        attendanceHours={qrTimeLabel}
        isOpen={classroomQrOpen && classroomQrAvailable && attendanceEnabled && !classroom.archived_at}
        onClose={() => setClassroomQrOpen(false)}
      />
      {attendanceEnabled ? (
        <AttendanceWindowDialog
          date={selectedDate}
          roomAttendanceAvailable={roomAttendanceAvailable}
          key={classroom.id}
          classroomId={classroom.id}
          isOpen={attendance.attendanceHoursOpen}
          onClose={() => {
            attendance.setAttendanceHoursOpen(false)
            void hours.refresh()
          }}
          onSaved={(policy, scheduleSynced) => {
            hours.acceptSaved(policy)
            setScheduleDeliveryFailure(scheduleSynced ? null : classroom.id)
            void attendance.loadView(true)
          }}
        />
      ) : null}
      <ContentDialog
        isOpen={isBatchDialogOpen}
        onClose={() => setIsBatchDialogOpen(false)}
        title="Edit attendance"
        subtitle={selectedDate ? format(parseISO(selectedDate), 'EEEE, MMMM d') : undefined}
        maxWidth="max-w-md"
        showFooterClose={false}
      >
        <div className="space-y-2">
          {SORTABLE_ATTENDANCE_STATUSES.map((status) => (
            <Button
              key={status}
              type="button"
              variant="secondary"
              className="w-full justify-start"
              disabled={attendanceCommandActive || visibleStudentIds.length === 0}
              onClick={() => {
                setIsBatchDialogOpen(false)
                void submitAttendanceMarks(visibleStudentIds, status)
              }}
            >
              <span className={cn('h-3 w-3 shrink-0 rounded-full', ATTENDANCE_STATUS_DOT_CLASSES[status])} aria-hidden="true" />
              Mark all {status}
            </Button>
          ))}
          <Button
            type="button"
            variant="secondary"
            className="w-full justify-start"
            disabled={attendanceCommandActive || visibleStudentIds.length === 0}
            onClick={() => {
              setIsBatchDialogOpen(false)
              void submitAttendanceMarks(visibleStudentIds, 'automatic')
            }}
          >
            <RotateCcw className="h-4 w-4" aria-hidden="true" />
            Revert manual changes
          </Button>
          {attendanceEnabled ? (
            <Button
              type="button"
              variant="danger"
              className="w-full justify-start"
              disabled={attendanceCommandActive || visibleStudentIds.length === 0}
              onClick={() => {
                setIsBatchDialogOpen(false)
                void attendance.resetCheckIns(visibleStudentIds)
              }}
            >
              <QrCodeIcon className="h-4 w-4" aria-hidden="true" />
              Clear QR check-ins
            </Button>
          ) : null}
        </div>
      </ContentDialog>
      <ContentDialog
        isOpen={isManualTimeDialogOpen}
        onClose={() => setIsManualTimeDialogOpen(false)}
        title="Attendance time"
        subtitle={selectedDate ? format(parseISO(selectedDate), 'EEEE, MMMM d') : undefined}
        maxWidth="max-w-sm"
        showFooterClose={false}
      >
        <form
          className="space-y-4"
          onSubmit={(event) => {
            event.preventDefault()
            if (manualSettingsPending || manualTimeValidationError) return
            void manualAttendance.saveSettings({
              sessionStartsLocal: manualDraftStartsAt,
              sessionEndsLocal: manualDraftEndsAt,
            }).then((saved) => { if (saved) setIsManualTimeDialogOpen(false) })
          }}
        >
          <div className="grid grid-cols-2 gap-3">
            <FormField label="Starts">
              <Input
                type="time"
                value={manualDraftStartsAt}
                disabled={manualSettingsPending}
                onChange={(event) => setManualDraftStartsAt(event.target.value)}
              />
            </FormField>
            <FormField label="Ends" error={manualTimeValidationError || undefined}>
              <Input
                type="time"
                value={manualDraftEndsAt}
                disabled={manualSettingsPending}
                onChange={(event) => setManualDraftEndsAt(event.target.value)}
              />
            </FormField>
          </div>
          <div className="grid grid-cols-3 gap-2 sm:flex sm:justify-end">
            <Button
              type="button"
              variant="ghost"
              size="sm"
              className="w-full sm:w-auto"
              disabled={manualSettingsPending}
              onClick={() => {
                void manualAttendance.saveSettings({
                  sessionStartsLocal: null,
                  sessionEndsLocal: null,
                }).then((saved) => { if (saved) setIsManualTimeDialogOpen(false) })
              }}
            >
              Clear time
            </Button>
            <Button
              type="button"
              variant="secondary"
              size="sm"
              className="w-full sm:w-auto"
              disabled={manualAttendance.activeCommand === 'settings'}
              onClick={() => setIsManualTimeDialogOpen(false)}
            >
              Cancel
            </Button>
            <Button
              type="submit"
              size="sm"
              className="w-full sm:w-auto"
              loading={manualAttendance.activeCommand === 'settings'}
              disabled={manualSettingsPending || Boolean(manualTimeValidationError)}
            >
              Save time
            </Button>
          </div>
        </form>
      </ContentDialog>
    </>
  )
})
