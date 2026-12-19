import { lunarDoodle } from './pika-lunar-dates'

// Meteorological seasons give each design a fixed date without overlapping Santa.
const calendarDays = {
  '02-14': 'valentines',
  '03-01': 'spring',
  '03-14': 'pi-day',
  '03-17': 'st-patricks',
  '04-01': 'april-fools',
  '04-22': 'earth-day',
  '05-04': 'may-the-fourth',
  '06-01': 'summer',
  '09-01': 'autumn',
  '12-01': 'winter',
} as const

export type PikaSeason = typeof calendarDays[keyof typeof calendarDays]
  | 'everyday' | 'christmas' | 'new-year' | 'halloween' | 'mid-autumn' | 'chinese-new-year'

function sundayOnOrBefore(year: number, month: number, day: number): number {
  return day - new Date(Date.UTC(year, month - 1, day)).getUTCDay()
}

/** A Toronto calendar date (yyyy-MM-dd), independent of the device's time zone. */
export function getPikaSeason(today: string): PikaSeason {
  const [year, month, day] = today.split('-').map(Number)

  const monthDay = today.slice(5)
  const fixed = calendarDays[monthDay as keyof typeof calendarDays]
  if (fixed) return fixed
  if (month === 10 && day >= 25) return 'halloween'

  if (month === 1 || month === 2 || month === 9 || month === 10) {
    const festival = lunarDoodle(year, monthDay)
    if (festival) return festival
  }
  if (month === 1) {
    // The first Sunday starts the first full Monday–Friday week after January 1.
    const friday = sundayOnOrBefore(year, 1, 7) + 5
    return day <= friday ? 'new-year' : 'everyday'
  }
  if (month !== 12) return 'everyday'
  if (day >= 27) return 'new-year'

  // December 19 is six days before Christmas.
  return day >= sundayOnOrBefore(year, 12, 19) ? 'christmas' : 'everyday'
}
