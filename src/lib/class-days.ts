import type { ClassDay } from '@/types'

export function isClassDayOnDate(classDays: ClassDay[], date: string): boolean {
  const found = classDays.find(day => day.date === date)
  return Boolean(found?.is_class_day)
}

export function getMostRecentClassDayBefore(
  classDays: ClassDay[],
  beforeDate: string
): string | null {
  return getPreviousClassDates(classDays, beforeDate, 1)[0] ?? null
}

export function getPreviousClassDates(classDays: ClassDay[], beforeDate: string, limit: number): string[] {
  return classDays
    .filter(day => day.is_class_day && day.date < beforeDate)
    .map(day => day.date)
    .sort()
    .reverse()
    .slice(0, limit)
}

