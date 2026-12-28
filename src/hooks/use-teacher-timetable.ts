'use client'

import { useCallback, useEffect, useRef, useState } from 'react'
import { z } from 'zod'
import { formatInTimeZone } from 'date-fns-tz'
import { ApiError } from '@/lib/api-error'
import { fetchJSON, fetchJSONWithCache, invalidateCachedJSON } from '@/lib/request-cache'
import { periodsKey, validatePeriods, type PeriodConfig } from '@/lib/teacher-today-periods'

const revisionSchema = z.string().regex(/^[0-9a-f]{64}$/).nullable()
type Snapshot = { revision: string | null; config: PeriodConfig | null }
function snapshot(value: unknown, date: string): Snapshot {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error('Invalid timetable')
  const record = value as Record<string, unknown>
  if (Object.keys(record).sort().join(',') !== 'config,revision' || !revisionSchema.safeParse(record.revision).success) throw new Error('Invalid timetable')
  const parsed = record.config === null ? null : validatePeriods(record.config)
  if (parsed && !parsed.success) throw new Error('Invalid timetable')
  const config = parsed?.success ? parsed.data : null
  if (record.revision === null && config !== null) throw new Error('Invalid timetable')
  return { revision: record.revision as string | null, config: config && config.override?.date !== date ? { ...config, override: null } : config }
}

function currentError(state: { scope: string; error: string | null }, scope: string) {
  return state.scope === scope && state.error === 'conflict'
}

export function useTeacherTimetable(userId: string, date: string, account: boolean, dialogOpen: boolean, roomIds: string[]) {
  const [state, setState] = useState<{ scope: string; config: PeriodConfig | null; revision: string | null; loaded: boolean; error: 'unavailable' | 'save' | 'conflict' | 'stale-day' | null; saving: boolean; staleApply?: boolean }>({ scope: '', config: null, revision: null, loaded: false, error: null, saving: false })
  const scope = `${userId}:${date}:${account}`
  const key = `teacher-timetable:${userId}:${date}`
  const generation = useRef(0)
  const busy = useRef(false)
  const roomIdsRef = useRef(roomIds)
  roomIdsRef.current = roomIds
  const dialogRef = useRef(dialogOpen)
  dialogRef.current = dialogOpen
  const pendingRefresh = useRef(false)
  const conflictRef = useRef(false)
  conflictRef.current = currentError(state, scope)
  const current = state.scope === scope ? state : { scope, config: null, revision: null, loaded: false, error: null, saving: false, staleApply: false }

  const reload = useCallback(async (explicit = false) => {
    if (!explicit && conflictRef.current) return false
    if (!account || busy.current) { if (account && !explicit) pendingRefresh.current = true; return false }
    if (dialogRef.current && !explicit) { pendingRefresh.current = true; return false }
    pendingRefresh.current = false
    busy.current = true
    const request = ++generation.current
    setState(previous => ({ ...(previous.scope === scope ? previous : { scope, config: null, revision: null, loaded: false, error: null }), saving: true }))
    invalidateCachedJSON(key)
    try {
      const value = await fetchJSONWithCache(key, () => fetchJSON<unknown>('/api/teacher/today/timetable', { init: { headers: { 'X-Pika-Teacher': userId }, cache: 'no-store', signal: AbortSignal.timeout(15000) } }), 0)
      const result = snapshot(value, date)
      if (generation.current !== request) return false
      if (dialogRef.current && !explicit) { pendingRefresh.current = true; setState(previous => ({ ...previous, saving: false })); return false }
      conflictRef.current = false
      setState({ scope, ...result, loaded: true, error: null, saving: false })
      const available = new Set(roomIdsRef.current.map(id => id.toLowerCase()))
      return !result.config?.periods.some(period => period.roomIds.some(id => !available.has(id.toLowerCase())))
    } catch {
      if (generation.current === request) setState(previous => ({ ...(previous.scope === scope ? previous : { scope, config: null, revision: null, loaded: false }), saving: false, error: conflictRef.current ? 'conflict' : 'unavailable' }))
      return false
    } finally {
      if (generation.current === request) busy.current = false
    }
  }, [account, date, key, scope, userId])

  useEffect(() => {
    generation.current++
    busy.current = false
    pendingRefresh.current = false
    setState({ scope, config: null, revision: null, loaded: false, error: null, saving: false })
    if (account) void reload()
    else {
      let config: PeriodConfig | null = null
      try {
        const raw = localStorage.getItem(periodsKey(userId))
        if (raw) { const parsed = validatePeriods(JSON.parse(raw)); if (parsed.success) config = parsed.data }
      } catch { /* Preview remains usable without storage. */ }
      setState({ scope, config, revision: null, loaded: true, error: null, saving: false })
    }
    const requestGeneration = generation
    return () => { requestGeneration.current++; invalidateCachedJSON(key) }
  }, [account, key, reload, scope, userId])
  useEffect(() => {
    if (!account) return
    const onVisibility = () => { if (document.visibilityState === 'visible') void reload() }
    document.addEventListener('visibilitychange', onVisibility)
    return () => document.removeEventListener('visibilitychange', onVisibility)
  }, [account, reload])
  useEffect(() => { if (!dialogOpen && pendingRefresh.current && !busy.current) void reload() }, [dialogOpen, reload, current.saving])

  const save = (config: PeriodConfig | null, schedule?: 'regular' | 'short'): boolean | Promise<boolean> => {
    if (busy.current || !current.loaded || (current.error === 'conflict' || (schedule && current.staleApply))) return false
    const writeDate = formatInTimeZone(new Date(), 'America/Toronto', 'yyyy-MM-dd')
    if (schedule && writeDate !== date) {
      setState(previous => ({ ...previous, error: 'stale-day', staleApply: true }))
      return false
    }
    if (schedule && (!config || (account && !current.revision))) return false
    if (!account) {
      setState(previous => ({ ...previous, config }))
      try { if (config) localStorage.setItem(periodsKey(userId), JSON.stringify(config)); else localStorage.removeItem(periodsKey(userId)); return true } catch { return false }
    }
    return (async () => {
    busy.current = true
    const request = ++generation.current
    invalidateCachedJSON(key)
    setState(previous => ({ ...previous, saving: true, error: null }))
    try {
      const normalized = config && config.override?.date !== writeDate ? { ...config, override: null } : config
      const body = schedule ? { action: 'apply', revision: current.revision, date, schedule } : { revision: current.revision, config: normalized, date: writeDate }
      const value = await fetchJSON<unknown>('/api/teacher/today/timetable', { init: { method: 'PUT', headers: { 'Content-Type': 'application/json', 'X-Pika-Teacher': userId }, body: JSON.stringify(body), cache: 'no-store', signal: AbortSignal.timeout(15000) } })
      const result = snapshot(value, writeDate)
      if (generation.current !== request) return false
      setState({ scope, ...result, loaded: true, error: null, saving: false })
      return true
    } catch (error) {
      if (generation.current === request) {
        const conflict = error instanceof ApiError && error.statusCode === 409
        conflictRef.current = conflict
        setState(previous => ({ ...previous, saving: false, staleApply: previous.staleApply || !!(schedule && error instanceof ApiError && error.statusCode === 412), error: conflict ? 'conflict' : schedule && error instanceof ApiError && error.statusCode === 412 ? 'stale-day' : 'save' }))
      }
      return false
    } finally {
      if (generation.current === request) busy.current = false
    }
    })()
  }
  const clearSaveError = () => setState(previous => previous.scope === scope && previous.error === 'save' ? { ...previous, error: null } : previous)
  return { ...current, save, reload, clearSaveError, canOpen: () => !busy.current && current.loaded }
}
