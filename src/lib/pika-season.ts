export type PikaSeason = 'everyday' | 'christmas' | 'new-year'

/** A Toronto calendar date (yyyy-MM-dd), independent of the device's time zone. */
export function getPikaSeason(today: string): PikaSeason {
  const monthDay = today.slice(5)
  if (monthDay >= '12-27' || monthDay <= '01-02') return 'new-year'
  if (monthDay < '12-18') return 'everyday'

  // The Sunday strictly before Christmas, even when the 25th itself is Sunday.
  const christmas = new Date(Date.UTC(Number(today.slice(0, 4)), 11, 25))
  const firstDay = 25 - (christmas.getUTCDay() || 7)
  return Number(today.slice(8)) >= firstDay ? 'christmas' : 'everyday'
}
