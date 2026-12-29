'use client'

import { useEffect, useRef } from 'react'

type NavigationHistory = {
  currentEntry: { key: string } | null
  traverseTo: (key: string) => { finished: Promise<unknown> }
}

export function useFollowUpHistoryGuard(dirty: boolean, onBack: () => void) {
  const onBackRef = useRef(onBack)
  onBackRef.current = onBack

  useEffect(() => {
    if (!dirty) return
    const navigation = (window as Window & { navigation?: NavigationHistory }).navigation
    const originalKey = navigation?.currentEntry?.key
    let restoring = false

    const pop = (event: PopStateEvent) => {
      // The router must never process either the attempted traversal or its restoration.
      event.stopImmediatePropagation()
      if (navigation && originalKey) {
        if (navigation.currentEntry?.key === originalKey) {
          if (restoring) { restoring = false; onBackRef.current() }
          return
        }
        restoring = true
        try {
          void navigation.traverseTo(originalKey).finished.catch(() => {
            if (restoring) { restoring = false; onBackRef.current() }
          })
        } catch {
          restoring = false
          onBackRef.current()
        }
        return
      } else if (restoring) {
        restoring = false
        return
      } else {
        // Without entry keys the direction is unknowable. Restore a Back without
        // inserting an entry; Forward is best effort on these older engines.
        restoring = true
        window.history.go(1)
      }
      onBackRef.current()
    }
    window.addEventListener('popstate', pop, true)
    return () => window.removeEventListener('popstate', pop, true)
  }, [dirty])
}
