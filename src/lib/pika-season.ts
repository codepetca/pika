export type PikaSeason = 'everyday' | 'christmas' | 'new-year'

function sundayOnOrBefore(year: number, month: number, day: number): number {
  return day - new Date(Date.UTC(year, month - 1, day)).getUTCDay()
}

/** A Toronto calendar date (yyyy-MM-dd), independent of the device's time zone. */
export function getPikaSeason(today: string): PikaSeason {
  const [year, month, day] = today.split('-').map(Number)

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
