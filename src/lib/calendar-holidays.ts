import { formatInTimeZone, toZonedTime } from 'date-fns-tz'
import Holidays from 'date-holidays'

const TIMEZONE = 'America/Toronto'
const NOON_UTC_HOUR = 12
const ontarioHolidayCalendar = new Holidays('CA', 'ON')
ontarioHolidayCalendar.setTimezone(TIMEZONE)
const publicHolidayCache = new Map<number, string[]>()

/**
 * Gets Ontario statutory holidays and school breaks for a date range
 * Uses date-holidays library for automatic calculation
 */
export function getOntarioHolidays(startDate: Date, endDate: Date): string[] {
  const holidays: string[] = []
  const normalizedStartDate = toUtcNoon(startDate)
  const normalizedEndDate = toUtcNoon(endDate)
  const startDateKey = formatInTimeZone(normalizedStartDate, TIMEZONE, 'yyyy-MM-dd')
  const endDateKey = formatInTimeZone(normalizedEndDate, TIMEZONE, 'yyyy-MM-dd')

  const startYear = normalizedStartDate.getUTCFullYear()
  const endYear = normalizedEndDate.getUTCFullYear()
  const startMonth = normalizedStartDate.getUTCMonth()
  const endMonth = normalizedEndDate.getUTCMonth()

  for (let year = startYear; year <= endYear; year++) {
    for (const holiday of getPublicOntarioHolidaysForYear(year)) {
      if (holiday >= startDateKey && holiday <= endDateKey) {
        holidays.push(holiday)
      }
    }
  }

  // Add school-specific breaks (Winter Break and March Break)
  // These are not statutory holidays but are days when school is closed

  // Winter Break: Dec 22 - Jan 3 (approximately)
  // Check if date range includes December
  // Range includes December if:
  // 1. Start month is December (11), OR
  // 2. End month is December (11), OR
  // 3. Start is before December and end is in next year (spans December)
  if (startMonth === 11 || endMonth === 11 || (startMonth < 11 && endYear > startYear)) {
    for (let day = 22; day <= 31; day++) {
      holidays.push(`${startYear}-12-${String(day).padStart(2, '0')}`)
    }
  }

  // Check if date range includes January (Jan 2-3 winter break)
  const includesJanuaryInStartYear = startMonth === 0
  const includesJanuaryInEndYear = endMonth === 0
  const spansYearBoundary = endYear > startYear

  if (includesJanuaryInStartYear) {
    holidays.push(`${startYear}-01-02`)
    holidays.push(`${startYear}-01-03`)
  }

  if (includesJanuaryInEndYear || spansYearBoundary) {
    holidays.push(`${endYear}-01-02`)
    holidays.push(`${endYear}-01-03`)
  }

  // March Break: Second full week of March (Mon-Fri)
  // Check if date range includes March
  if (startMonth <= 2 && (endYear > startYear || endMonth >= 2)) {
    const marchYear = endMonth === 2 ? endYear : startYear
    // Find second Monday of March
    const marchFirst = new Date(Date.UTC(marchYear, 2, 1, NOON_UTC_HOUR)) // March 1
    const marchFirstToronto = toZonedTime(marchFirst, TIMEZONE)
    const marchFirstDay = marchFirstToronto.getDay()
    const offsetToMonday = marchFirstDay === 1 ? 0 : (8 - marchFirstDay) % 7
    const firstMonday = addDaysUtc(marchFirst, offsetToMonday)
    const secondMonday = addDaysUtc(firstMonday, 7)

    // Add Monday through Friday of March Break
    for (let i = 0; i < 5; i++) {
      const breakDay = addDaysUtc(secondMonday, i)
      holidays.push(formatInTimeZone(breakDay, TIMEZONE, 'yyyy-MM-dd'))
    }
  }

  return [...new Set(holidays)]
}

function toUtcNoon(date: Date): Date {
  return new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate(), NOON_UTC_HOUR))
}

function addDaysUtc(date: Date, days: number): Date {
  return new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate() + days, NOON_UTC_HOUR))
}

function getPublicOntarioHolidaysForYear(year: number): string[] {
  const cached = publicHolidayCache.get(year)
  if (cached) return cached

  const holidays = ontarioHolidayCalendar
    .getHolidays(year)
    .filter((holiday) => holiday.type === 'public')
    .map((holiday) => {
      if (typeof holiday.date === 'string' && holiday.date.length > 0) {
        return holiday.date.split(' ')[0]
      }

      if (holiday.start instanceof Date) {
        return formatInTimeZone(holiday.start, TIMEZONE, 'yyyy-MM-dd')
      }

      return String(holiday.date).split(' ')[0]
    })

  const deduped = [...new Set(holidays)]
  publicHolidayCache.set(year, deduped)
  return deduped
}
