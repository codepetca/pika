import { useLayoutEffect, useState } from 'react'
import type { TeacherAttendanceMark } from '@/hooks/useTeacherAttendanceController'
import { safeLocalGetJson, safeLocalSetJson } from '@/lib/client-storage'
import type { SortDirection } from '@/lib/table-sort'

type NameColumn = 'first_name' | 'last_name'
type TemporaryColumn = 'id' | 'log' | 'check_in'
type TemporarySort = {
  column: TemporaryColumn | 'attendance_status'
  direction: SortDirection
  status: TeacherAttendanceMark | null
}

// Only explicit name choices persist. The Pattern Lab example has no teacher.
export function useDailyStudentSort(teacherId?: string) {
  const key = teacherId ? `teacher-daily:name-sort:${teacherId}` : null
  const [nameColumn, setNameColumn] = useState<NameColumn>('last_name')
  const [temporarySort, setTemporarySort] = useState<TemporarySort | null>(null)

  useLayoutEffect(() => {
    // Older preferences also stored a direction. Both name fields are now A–Z.
    const saved = key ? safeLocalGetJson<{ column: NameColumn }>(key) : null
    setNameColumn(saved?.column === 'first_name' ? 'first_name' : 'last_name')
    setTemporarySort(null)
  }, [key])

  const alternate = nameColumn === 'first_name' ? 'last_name' : 'first_name'
  const nameAction = temporarySort
    ? 'Restore alphabetical order'
    : alternate === 'first_name' ? 'Sort by first name' : 'Sort by last name'
  const sortDirection: SortDirection = temporarySort?.direction ?? 'asc'

  function handleStudentSort() {
    if (temporarySort) {
      setTemporarySort(null)
      return
    }
    setNameColumn(alternate)
    if (key) safeLocalSetJson(key, { column: alternate })
  }

  function handleSort(column: TemporaryColumn) {
    setTemporarySort(current => ({
      column,
      direction: current?.column === column && current.direction === 'asc' ? 'desc' : 'asc',
      status: null,
    }))
  }

  function handleAttendanceStatusSort(status: TeacherAttendanceMark) {
    setTemporarySort({ column: 'attendance_status', direction: 'asc', status })
  }

  return {
    nameColumn,
    nameLabel: nameColumn === 'first_name' ? 'First' : 'Last',
    nameAction,
    sortColumn: temporarySort?.column ?? nameColumn,
    sortDirection,
    sortStatus: temporarySort?.status ?? null,
    handleStudentSort,
    handleSort,
    handleAttendanceStatusSort,
  }
}
