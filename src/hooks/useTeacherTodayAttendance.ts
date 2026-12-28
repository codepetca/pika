'use client'

import { useCallback, useEffect, useState } from 'react'
import { parseTodayRoster, type TodayRoster } from '@/lib/teacher-today-attendance'

export function useTeacherTodayAttendance(roomId: string, date: string, userId: string, disabled: boolean) {
  const [roster, setRoster] = useState<TodayRoster | null>(null)
  const [error, setError] = useState(false)
  const [loading, setLoading] = useState(true)
  const [{ version, requiredVersion }, setRequest] = useState({ version: 0, requiredVersion: 0 })
  const [authorizedVersion, setAuthorizedVersion] = useState(-1)
  const retry = useCallback((background = false) => setRequest(current => ({
    version: current.version + 1, requiredVersion: background ? current.requiredVersion : current.version + 1,
  })), [])
  useEffect(() => {
    if (disabled) { setRoster(null); return }
    const abort = new AbortController()
    setError(false)
    setLoading(true)
    const params = new URLSearchParams({ classroom_id: roomId, date })
    void fetch(`/api/teacher/today/roster?${params}`, {
      cache: 'no-store', headers: { 'X-Pika-Teacher': userId }, signal: abort.signal,
    }).then(async response => {
      if (!response.ok) throw new Error('Roster unavailable')
      const parsed = parseTodayRoster(await response.json(), roomId, date, userId)
      if (!parsed) throw new Error('Invalid roster')
      if (!abort.signal.aborted) { setRoster(parsed); setAuthorizedVersion(version); setLoading(false) }
    }).catch(() => { if (!abort.signal.aborted) { setAuthorizedVersion(-1); setError(true); setLoading(false) } })
    return () => abort.abort()
  }, [roomId, date, userId, disabled, version])
  const scopedRoster = roster?.classroomId === roomId && roster.date === date && roster.teacherId === userId && !disabled ? roster : null
  return { roster: scopedRoster, error, loading, authorized: Boolean(scopedRoster) && authorizedVersion >= requiredVersion, current: Boolean(scopedRoster) && !loading && !error && authorizedVersion === version, retry }
}
