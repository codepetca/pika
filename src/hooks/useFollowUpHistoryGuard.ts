'use client'

import { useEffect, useRef } from 'react'
import { historyPosition } from '@/lib/follow-up-history'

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
    const originalKey = typeof navigation?.traverseTo === 'function' ? navigation.currentEntry?.key : undefined
    const originalPosition = originalKey ? undefined : historyPosition(window.history.state)
    let restoring = false

    const pop = (notification: Event) => {
      const event = (notification as CustomEvent<PopStateEvent>).detail
      if (navigation && originalKey) {
        event.stopImmediatePropagation()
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
      } else {
        const destination = historyPosition(event.state)
        if (originalPosition === undefined || destination === undefined) {
          restoring = false
          return
        }
        if (destination === originalPosition) {
          if (restoring) {
            event.stopImmediatePropagation()
            restoring = false
            onBackRef.current()
          }
          return
        }
        event.stopImmediatePropagation()
        restoring = true
        try {
          window.history.go(originalPosition - destination)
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
