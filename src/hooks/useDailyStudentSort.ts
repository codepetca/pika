import { useLayoutEffect, useState } from 'react'
import type { TeacherWorkSurfaceActionItem } from '@/components/teacher-work-surface/TeacherWorkSurfaceActionCluster'
import type { TeacherAttendanceMark } from '@/hooks/useTeacherAttendanceController'
import { safeLocalGetJson, safeLocalSetJson } from '@/lib/client-storage'
import { toggleSort, type SortDirection } from '@/lib/table-sort'

type NameColumn = 'first_name' | 'last_name'
type NameSort = { column: NameColumn; direction: SortDirection }
type TemporaryColumn = 'id' | 'log' | 'check_in'
type TemporarySort = {
  column: TemporaryColumn | 'attendance_status'
  direction: SortDirection
  status: TeacherAttendanceMark | null
}

const defaultSort: NameSort = { column: 'last_name', direction: 'asc' }

// Only explicit name choices persist. The Pattern Lab example has no teacher.
export function useDailyStudentSort(teacherId?: string) {
  const key = teacherId ? `teacher-daily:name-sort:${teacherId}` : null
  const [nameSort, setNameSort] = useState(defaultSort)
  const [temporarySort, setTemporarySort] = useState<TemporarySort | null>(null)

  useLayoutEffect(() => {
    const saved = key ? safeLocalGetJson<NameSort>(key) : null
    setNameSort(saved && (saved.column === 'first_name' || saved.column === 'last_name')
      && (saved.direction === 'asc' || saved.direction === 'desc') ? saved : defaultSort)
    setTemporarySort(null)
  }, [key])

  function chooseNameSort(next: NameSort) {
    setTemporarySort(null)
    setNameSort(next)
    if (key) safeLocalSetJson(key, next)
  }

  function handleStudentSort() {
    if (temporarySort) setTemporarySort(null)
    else chooseNameSort(toggleSort(nameSort, nameSort.column))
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

  const nameSortActions: TeacherWorkSurfaceActionItem[] = (['first_name', 'last_name'] as const).map(column => ({
    id: `sort-${column}`,
    groupLabel: 'Sort by',
    dividerBefore: column === 'first_name',
    label: column === 'first_name' ? 'First name' : 'Last name',
    checkedRole: 'menuitemradio',
    checked: nameSort.column === column,
    onSelect: () => chooseNameSort(column === nameSort.column ? nameSort : { column, direction: 'asc' }),
  }))

  return {
    nameSort,
    nameSortActions,
    sortColumn: temporarySort?.column ?? nameSort.column,
    sortDirection: temporarySort?.direction ?? nameSort.direction,
    sortStatus: temporarySort?.status ?? null,
    handleStudentSort,
    handleSort,
    handleAttendanceStatusSort,
  }
}
