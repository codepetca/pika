'use client'

import { useCallback, useEffect, useRef } from 'react'

const marker = '__pikaFollowUpGuard'

// The entry contains only an opaque marker and the router's existing state.
export function useFollowUpHistoryGuard(dirty: boolean, busy: boolean, onBack: () => void) {
  const owned = useRef(false)
  const guardedUrl = useRef('')
  const active = useRef(dirty)
  const busyRef = useRef(busy)
  const onBackRef = useRef(onBack)
  const cleanupTimer = useRef<ReturnType<typeof setTimeout> | null>(null)
  active.current = dirty
  busyRef.current = busy
  onBackRef.current = onBack

  const arm = useCallback(() => {
    if (!active.current || owned.current) return
    guardedUrl.current = window.location.href
    window.history.pushState({ ...window.history.state, [marker]: true }, '', guardedUrl.current)
    owned.current = true
  }, [])

  useEffect(() => {
    if (!dirty) return
    if (cleanupTimer.current) clearTimeout(cleanupTimer.current)
    arm()
    return () => {
      // Deferring cleanup lets StrictMode's immediate setup reuse the same entry.
      cleanupTimer.current = setTimeout(() => {
        if (owned.current && window.location.href === guardedUrl.current && window.history.state?.[marker]) {
          owned.current = false
          window.history.back()
        } else owned.current = false
      }, 0)
    }
  }, [dirty, arm])

  useEffect(() => {
    const pop = (event: PopStateEvent) => {
      if (!active.current || !owned.current || event.state?.[marker]) return
      owned.current = false
      if (window.location.href !== guardedUrl.current) return
      // While an operation is running, retain protection until it completes.
      if (busyRef.current) arm()
      onBackRef.current()
    }
    window.addEventListener('popstate', pop)
    return () => window.removeEventListener('popstate', pop)
  }, [arm])

  return arm
}
