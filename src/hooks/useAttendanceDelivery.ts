import { useState } from 'react'
import { addDays, format, parseISO } from 'date-fns'
import { getTodayInToronto } from '@/lib/timezone'

export type ScheduleWindow = { start: string; end: string }

export function timingWindows(date: string): ScheduleWindow[] {
  const start = getTodayInToronto()
  const end = format(addDays(parseISO(start), 90), 'yyyy-MM-dd')
  const windows = [{ start, end }]
  if (date < start || date > end) windows.push({ start: date, end: date })
  return windows
}

function covers(outer: ScheduleWindow, inner: ScheduleWindow) {
  return outer.start <= inner.start && outer.end >= inner.end
}

// Keep the warning and its retry together across date changes. Only remember
// request bounds. Bara sync resolves the current saved schedules on the server.
export function useAttendanceDelivery(classroomId: string, date: string) {
  const [pending, setPending] = useState<Record<string, ScheduleWindow[]>>({})
  const owner = `${classroomId}:${date}`

  function record(windows: ScheduleWindow[], confirmedCount: number) {
    const confirmed = windows.slice(0, confirmedCount)
    const missing = windows.slice(confirmedCount)
    setPending(previous => {
      const next = { ...previous }
      for (const [key, outstanding] of Object.entries(previous)) {
        if (!key.startsWith(`${classroomId}:`)) continue
        const remaining = outstanding.filter(saved => !confirmed.some(sent => covers(sent, saved)))
        if (remaining.length) next[key] = remaining
        else delete next[key]
      }
      for (const window of missing) {
        const outstanding = next[owner] ?? []
        if (!outstanding.some(saved => covers(saved, window))) {
          next[owner] = [...outstanding.filter(saved => !covers(window, saved)), window]
        }
      }
      return next
    })
    return missing.length === 0
  }

  return { pending: pending[owner] ?? null, record }
}
