import { formatDayInZone } from '@/lib/contracts/repolight/engine/time'

const dayMs = 86_400_000
const maxBarWidth = 10
const shortDate = new Intl.DateTimeFormat('en-US', { timeZone: 'UTC', month: 'short', day: 'numeric' })
const datedYear = new Intl.DateTimeFormat('en-US', { timeZone: 'UTC', month: 'short', day: 'numeric', year: 'numeric' })

function calendarDay(instant: number, timezone: string) {
  return Date.parse(`${formatDayInZone(new Date(instant).toISOString(), timezone)}T00:00:00Z`)
}

function daysPerBin(dayCount: number) {
  if (dayCount <= 7) return 1
  if (dayCount < 28) return Math.max(2, Math.ceil(dayCount / 8))
  return 7 * Math.ceil(dayCount / 56)
}

function dateRange(first: number, last: number, includeYear = false) {
  if (includeYear) {
    return first === last ? datedYear.format(first) : datedYear.formatRange(first, last)
  }
  const label = shortDate.format(first)
  if (first === last) return label
  const from = new Date(first)
  const to = new Date(last)
  const endLabel = from.getUTCMonth() === to.getUTCMonth() && from.getUTCFullYear() === to.getUTCFullYear()
    ? to.getUTCDate() : shortDate.format(last)
  return `${label}–${endLabel}`
}

export function activityHistogram({ start, end, captured, timezone, daily, complete, startFromCreation = false, showMarkers = true }: {
  start: number
  end: number
  captured: number
  timezone: string
  daily: ReadonlyMap<string, number>
  complete: boolean
  startFromCreation?: boolean
  showMarkers?: boolean
}, layout: 'inline' | 'legacy' = 'inline') {
  const firstDay = calendarDay(start, timezone)
  const lastDay = calendarDay(end - 1, timezone)
  const dueDay = calendarDay(end, timezone)
  const capturedDay = calendarDay(captured, timezone)
  const width = daysPerBin((lastDay - firstDay) / dayMs + 1) * dayMs
  const isEarly = captured < end
  const crossesYear = new Date(firstDay).getUTCFullYear() !== new Date(dueDay).getUTCFullYear()
  const boundaryDate = crossesYear ? datedYear : shortDate
  const startLabel = startFromCreation ? 'Start (created)' : 'Start'
  const bins: {label: string; count: number; value: string; markers: string}[] = []

  for (let first = firstDay; first <= lastDay; first += width) {
    const last = Math.min(first + width - dayMs, lastDay)
    let count = 0
    for (let day = first; day <= last; day += dayMs) {
      count += daily.get(new Date(day).toISOString().slice(0, 10)) ?? 0
    }
    const upcoming = isEarly && (captured < start || first > capturedDay)
    const verifiedEmpty = complete && (!isEarly || last < capturedDay)
    const value = upcoming ? 'Upcoming' : verifiedEmpty || count > 0 ? String(count) : '?'
    const firstBin = first === firstDay
    const lastBin = last === lastDay
    const markers = layout === 'legacy' || !showMarkers ? '' :
      (firstBin ? `  . ${startLabel}` : '') +
      (lastBin ? (last === dueDay ? '  . Due' : `  . Due ${boundaryDate.format(dueDay)}`) : '')
    bins.push({ label: dateRange(first, last, layout === 'inline' && crossesYear && (firstBin || lastBin)), count, value, markers })
  }

  const peak = Math.max(1, ...bins.map(bin => bin.count))
  const labelWidth = Math.max(...bins.map(bin => bin.label.length))
  const barWidth = Math.min(peak, maxBarWidth)
  const rows = bins.map(({label, count, value, markers}) => {
    const blocks = count === 0 ? 0 : Math.max(1, Math.round(count * barWidth / peak))
    // An em space keeps a blank cell the width of a block in proportional comments.
    return `${label.padEnd(labelWidth)}  ${'█'.repeat(blocks)}${'\u2003'.repeat(barWidth - blocks)}  ${value}${markers}`
  })
  const legacyStartLabel = startFromCreation ? 'start (created)' : 'release'
  return {
    text: (layout === 'legacy' ? [`${boundaryDate.format(firstDay)} · ${legacyStartLabel}`, ...rows, `${boundaryDate.format(dueDay)} · due`] : rows).join('\n'),
    through: isEarly ? boundaryDate.format(capturedDay) : null,
    hasUnknown: bins.some(bin => bin.value === '?'),
  }
}
