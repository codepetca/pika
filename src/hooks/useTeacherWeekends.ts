'use client'

import { useCallback, useEffect, useState } from 'react'
import { useIsBreakpoint } from '@/hooks/use-is-breakpoint'

const prefix = 'pika:teacher-weekends:v1:'
const eventName = 'pika:teacher-weekends-change'

type Preference = { teacherId: string; value: boolean | null }

function readPreference(teacherId: string): boolean | null {
  if (!teacherId || typeof window === 'undefined') return null
  try {
    const value = window.localStorage.getItem(prefix + teacherId)
    return value === 'true' ? true : value === 'false' ? false : null
  } catch {
    return null
  }
}

export function useTeacherWeekends(teacherId: string) {
  const desktop = useIsBreakpoint('min', 768)
  const [preference, setPreference] = useState<Preference>({ teacherId: '', value: null })
  const value = teacherId && preference.teacherId === teacherId ? preference.value : null
  const showWeekends = value ?? desktop

  useEffect(() => {
    setPreference({ teacherId, value: readPreference(teacherId) })
    if (!teacherId) return

    const onStorage = (event: StorageEvent) => {
      if (event.key !== null && event.key !== prefix + teacherId) return
      try {
        if (event.storageArea && event.storageArea !== window.localStorage) return
      } catch { return }
      setPreference({ teacherId, value: readPreference(teacherId) })
    }
    const onChange = (event: Event) => {
      const detail = (event as CustomEvent<Preference>).detail
      if (detail?.teacherId === teacherId) setPreference(detail)
    }
    window.addEventListener('storage', onStorage)
    window.addEventListener(eventName, onChange)
    return () => {
      window.removeEventListener('storage', onStorage)
      window.removeEventListener(eventName, onChange)
    }
  }, [teacherId])

  const toggleWeekends = useCallback(() => {
    const next = !showWeekends
    if (!teacherId) return
    const detail = { teacherId, value: next }
    setPreference(detail)
    try { window.localStorage.setItem(prefix + teacherId, String(next)) } catch { /* Keep the choice for this session. */ }
    window.dispatchEvent(new CustomEvent(eventName, { detail }))
  }, [teacherId, showWeekends])

  return { showWeekends, toggleWeekends }
}
