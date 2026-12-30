'use client'

import { useEffect, useState } from 'react'
import { format } from 'date-fns'
import { Button, SegmentedControl, Tooltip, cn } from '@/ui'
import type { TeacherAttendanceStatus } from '@/lib/teacher-attendance'
import type { TeacherAttendanceMark } from '@/hooks/useTeacherAttendanceController'

export const ATTENDANCE_STATUS_LABELS: Record<TeacherAttendanceStatus, string> = {
  unmarked: 'Unmarked',
  present: 'Present',
  late: 'Late',
  absent: 'Absent',
}

export const SORTABLE_ATTENDANCE_STATUSES: TeacherAttendanceMark[] = [
  'present',
  'late',
  'absent',
]

export function useCompactAttendanceDate() {
  const [compactDate, setCompactDate] = useState(false)
  useEffect(() => {
    if (typeof window.matchMedia !== 'function') return
    const query = window.matchMedia('(width < 22.5rem)')
    const update = () => setCompactDate(query.matches)
    update()
    query.addEventListener('change', update)
    return () => query.removeEventListener('change', update)
  }, [])
  return compactDate
}

function timeOfDay(time: string) {
  const [hours, minutes] = time.split(':').map(Number)
  return new Date(2000, 0, 1, hours, minutes)
}

export function attendanceTimeLabels(startsAt?: string | null, endsAt?: string | null) {
  if (!startsAt || !endsAt) return { full: null, compact: null }
  const start = timeOfDay(startsAt)
  const end = timeOfDay(endsAt)
  const samePeriod = format(start, 'a') === format(end, 'a')
  const startLabel = format(start, samePeriod ? 'h:mm' : 'h:mm a')
  const endLabel = format(end, 'h:mm a')
  return {
    full: `${startLabel} - ${endLabel}`,
    // Keep the clock alone when both AM and PM are needed.
    compact: samePeriod ? `${startLabel}–${endLabel}` : null,
  }
}

const STATUS_CHIP_CLASSES: Record<TeacherAttendanceMark, string> = {
  present: 'bg-attendance-present text-attendance-present-text',
  late: 'bg-attendance-late text-attendance-late-text',
  absent: 'bg-attendance-absent text-attendance-absent-text',
}

export const ATTENDANCE_STATUS_DOT_CLASSES: Record<TeacherAttendanceMark, string> = {
  present: 'bg-attendance-present',
  late: 'bg-attendance-late',
  absent: 'bg-attendance-absent',
}

const STATUS_BUTTON_CLASSES: Record<TeacherAttendanceMark, string> = {
  present: 'bg-transparent hover:bg-transparent after:bg-attendance-present',
  late: 'bg-transparent hover:bg-transparent after:bg-attendance-late',
  absent: 'bg-transparent hover:bg-transparent after:bg-attendance-absent',
}

export function AttendanceMarkButton({
  comfortable = false,
  studentName,
  status,
  active,
  disabled,
  onClick,
}: {
  comfortable?: boolean
  studentName: string
  status: TeacherAttendanceMark
  active: boolean
  disabled: boolean
  onClick: () => void
}) {
  const label = ATTENDANCE_STATUS_LABELS[status]
  return (
    <Tooltip content={label}>
      <Button
        type="button"
        variant="ghost"
        size="xs"
        className={cn(
          'group/mark h-11 min-h-11 w-11 min-w-11 rounded-full bg-transparent p-0 hover:bg-transparent',
          !comfortable && 'md:h-8 md:min-h-8 md:w-8 md:min-w-8',
        )}
        aria-label={`Mark ${studentName} ${label.toLowerCase()}`}
        aria-pressed={active}
        disabled={disabled}
        onClick={onClick}
      >
        <span
          aria-hidden="true"
          className={cn(
            'inline-flex h-5 w-5 items-center justify-center rounded-full text-xs font-semibold',
            STATUS_CHIP_CLASSES[status],
            active
              ? 'ring-2 ring-primary ring-offset-1 ring-offset-surface-2 shadow-sm'
              : 'opacity-[0.12] group-hover/mark:opacity-40',
          )}
        >
          {active ? label[0] : null}
        </span>
      </Button>
    </Tooltip>
  )
}

export function AttendanceStatusSortChip({
  status,
  count,
  active,
  onClick,
  tooltipContent,
  showInitial = false,
}: {
  status: TeacherAttendanceMark
  count: number
  active: boolean
  onClick: () => void
  tooltipContent?: string
  showInitial?: boolean
}) {
  const label = ATTENDANCE_STATUS_LABELS[status]
  const studentLabel = count === 1 ? 'student' : 'students'

  return (
    <Tooltip content={tooltipContent ?? `${count} ${studentLabel} ${label.toLowerCase()}. Sort ${label.toLowerCase()} first`}>
      <Button
        type="button"
        variant="ghost"
        size="xs"
        className="rounded-badge px-0 py-0"
        aria-label={`Sort ${label} first, ${count} ${studentLabel}`}
        aria-pressed={active}
        onClick={onClick}
      >
        <span
          aria-hidden="true"
          className={cn(
            'inline-flex h-5 items-center justify-center rounded-badge px-0 text-xs font-semibold tabular-nums',
            showInitial ? 'w-9' : 'w-7',
            STATUS_CHIP_CLASSES[status],
            active && 'ring-foundation ring-focus ring-offset-2 ring-offset-surface',
          )}
        >
          {showInitial ? `${label[0]} ${count}` : count}
        </span>
      </Button>
    </Tooltip>
  )
}

export function AttendanceStatusControl({
  studentName,
  status,
  disabled,
  onChange,
}: {
  studentName: string
  status: TeacherAttendanceStatus
  disabled: boolean
  onChange: (status: TeacherAttendanceMark) => void
}) {
  return (
    <SegmentedControl<TeacherAttendanceStatus>
      ariaLabel={`Attendance status for ${studentName}`}
      value={status}
      iconOnly
      className="gap-0 bg-transparent p-0"
      options={SORTABLE_ATTENDANCE_STATUSES.map((optionStatus) => ({
        value: optionStatus,
        label: ATTENDANCE_STATUS_LABELS[optionStatus],
        disabled,
        className: cn(
          "relative h-11 w-11 min-h-11 min-w-11 rounded-full after:pointer-events-none after:absolute after:h-5 after:w-5 after:rounded-full after:content-['']",
          STATUS_BUTTON_CLASSES[optionStatus],
        ),
        activeClassName: 'after:opacity-100 after:ring-2 after:ring-primary after:ring-offset-1 after:ring-offset-surface-2 after:shadow-sm',
        inactiveClassName: 'after:opacity-[0.12] hover:after:opacity-40',
      }))}
      onChange={(nextStatus) => {
        if (nextStatus !== 'unmarked') onChange(nextStatus)
      }}
    />
  )
}
