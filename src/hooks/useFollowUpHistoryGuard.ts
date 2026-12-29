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

    const pop = (notification: Event) => {
      const event = (notification as CustomEvent<PopStateEvent>).detail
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
        onBackRef.current()
        return
      } else {
        // Without entry keys the direction is unknowable. Restore a Back without
        // inserting an entry; Forward is best effort on these older engines.
        restoring = true
        try {
          window.history.go(1)
        } catch {
          restoring = false
          onBackRef.current()
        }
      }
    }
    window.addEventListener('pika:follow-up-popstate', pop)
    return () => window.removeEventListener('pika:follow-up-popstate', pop)
  }, [dirty])
}
