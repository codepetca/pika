import type { CalendarAssignment, CalendarTest } from '@/types'
import type { ClassroomThemeColor } from '@/lib/classroom-theme'
import type { ClassroomTabId } from '@/lib/classroom-feature-visibility'

export interface TeacherWeekDay {
  date: string
  classDay: boolean | 'unknown'
  lesson: string | null
  assignments: CalendarAssignment[]
  tests: CalendarTest[]
}

export interface TeacherWeekRoom {
  id: string
  title: string
  theme: ClassroomThemeColor
  tabs: ClassroomTabId[]
  start_date: string | null
  end_date: string | null
  days: TeacherWeekDay[]
  partial: boolean
}

export interface TeacherWeek {
  start: string
  rooms: TeacherWeekRoom[]
  partial: boolean
  limited: boolean
}

// Plain calendar dates are represented at UTC midnight to avoid DST and host timezone shifts.
function parseDate(value: string): Date | null {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return null
  const date = new Date(`${value}T00:00:00.000Z`)
  return Number.isNaN(date.getTime()) || date.toISOString().slice(0, 10) !== value ? null : date
}

function requireDate(value: string): Date {
  const date = parseDate(value)
  if (!date) throw new RangeError('Expected a valid YYYY-MM-DD date')
  return date
}

function formatDate(date: Date): string {
  return date.toISOString().slice(0, 10)
}

export function teacherWeekStart(date: string): string {
  const day = requireDate(date)
  day.setUTCDate(day.getUTCDate() - day.getUTCDay())
  return formatDate(day)
}

export function teacherWeekDates(start: string): string[] {
  const day = requireDate(teacherWeekStart(start))
  return Array.from({ length: 14 }, () => {
    const value = formatDate(day)
    day.setUTCDate(day.getUTCDate() + 1)
    return value
  })
}

export function isWeekStart(value: string): boolean {
  const date = parseDate(value)
  return date !== null && date.getUTCFullYear() >= 1900 && date.getUTCFullYear() <= 2100 && date.getUTCDay() === 0
}

export function includeWeekend(show: boolean, today: string, date: string, active: boolean): boolean {
  const weekday = requireDate(date).getUTCDay()
  return (weekday !== 0 && weekday !== 6) || show || active || date === today
}

export function hasWeekActivity(week: TeacherWeek | null, date: string): boolean {
  return week?.rooms.some(room => room.days.some(day =>
    day.date === date && (day.classDay === true || !!day.lesson || day.assignments.length > 0 || day.tests.length > 0)
  )) ?? false
}
