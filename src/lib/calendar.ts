import { parse, isWeekend } from 'date-fns'
import { formatInTimeZone, toZonedTime } from 'date-fns-tz'
import type { Semester, SemesterRange } from '@/types'

const TIMEZONE = 'America/Toronto'
const NOON_UTC_HOUR = 12

// Semester date ranges
export const SEMESTER_RANGES: Record<Semester, SemesterRange> = {
  semester1: {
    start: '09-01', // September 1
    end: '01-31',   // January 31
  },
  semester2: {
    start: '02-01', // February 1
    end: '06-30',   // June 30
  },
}

/**
 * Gets the start and end dates for a semester in a specific year
 */
export function getSemesterDates(semester: Semester, year: number): { start: Date; end: Date } {
  const range = SEMESTER_RANGES[semester]

  let startYear = year
  let endYear = year

  // Semester 1 spans two calendar years (Sept -> Jan)
  if (semester === 'semester1') {
    endYear = year + 1
  }

  const start = toUtcNoon(parse(`${startYear}-${range.start}`, 'yyyy-MM-dd', new Date()))
  const end = toUtcNoon(parse(`${endYear}-${range.end}`, 'yyyy-MM-dd', new Date()))

  return { start, end }
}

/**
 * Generates the initial class-day draft for a date range.
 *
 * Every Monday-Friday is included intentionally. School holidays, PA days,
 * exam days, and local schedule exceptions vary too much to infer reliably;
 * teachers review and toggle those dates in Classroom Settings.
 */
export function generateClassDaysFromRange(startDate: Date, endDate: Date): string[] {
  const allDates = getUtcNoonRange(startDate, endDate)

  return allDates
    .filter(date => !isWeekend(toZonedTime(date, TIMEZONE)))
    .map(date => formatInTimeZone(date, TIMEZONE, 'yyyy-MM-dd'))
}

/**
 * Provides the next standard school-term boundary for first-day-only setup.
 * January-June dates use June 30; July-December dates use January 31 of the
 * following year. If June 30 itself is selected, the next January 31 is used
 * so the end remains after the start. Teachers can edit this in Settings.
 */
export function getDefaultClassroomEndDate(startDate: string): string {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(startDate)
  if (!match) return ''

  const year = Number(match[1])
  const monthIndex = Number(match[2]) - 1
  const day = Number(match[3])
  const parsed = new Date(Date.UTC(year, monthIndex, day, NOON_UTC_HOUR))
  if (
    parsed.getUTCFullYear() !== year ||
    parsed.getUTCMonth() !== monthIndex ||
    parsed.getUTCDate() !== day
  ) {
    return ''
  }

  if (monthIndex < 5 || (monthIndex === 5 && day < 30)) {
    return `${year}-06-30`
  }

  return `${year + 1}-01-31`
}

/**
 * Generates every Monday-Friday in a semester for teacher review.
 */
export function generateClassDays(semester: Semester, year: number): string[] {
  const { start, end } = getSemesterDates(semester, year)
  return generateClassDaysFromRange(start, end)
}

/**
 * Determines which semester a date belongs to
 */
export function getSemesterForDate(date: Date, year: number): Semester | null {
  const normalizedDate = toUtcNoon(date)
  const sem1 = getSemesterDates('semester1', year)
  const sem2 = getSemesterDates('semester2', year)

  if (normalizedDate >= sem1.start && normalizedDate <= sem1.end) {
    return 'semester1'
  }

  if (normalizedDate >= sem2.start && normalizedDate <= sem2.end) {
    return 'semester2'
  }

  return null
}

/**
 * Gets the current semester
 */
export function getCurrentSemester(): { semester: Semester; year: number } | null {
  const now = new Date()
  const currentYear = now.getFullYear()

  // Check current year
  let semester = getSemesterForDate(now, currentYear)
  if (semester) {
    return { semester, year: currentYear }
  }

  // Check previous year (for semester 1 in Jan)
  semester = getSemesterForDate(now, currentYear - 1)
  if (semester) {
    return { semester, year: currentYear - 1 }
  }

  return null
}

function toUtcNoon(date: Date): Date {
  return new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate(), NOON_UTC_HOUR))
}

function addDaysUtc(date: Date, days: number): Date {
  return new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate() + days, NOON_UTC_HOUR))
}

function getUtcNoonRange(startDate: Date, endDate: Date): Date[] {
  const dates: Date[] = []
  let current = toUtcNoon(startDate)
  const end = toUtcNoon(endDate)

  while (current <= end) {
    dates.push(current)
    current = addDaysUtc(current, 1)
  }

  return dates
}
