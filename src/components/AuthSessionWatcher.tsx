'use client'

import { useEffect } from 'react'
import {
  redirectToLoginForReauth,
  SESSION_CHANGED_REASON,
} from '@/lib/client-auth'
import { startFreshSessionCheck } from '@/lib/client-identity'
import type { UserRole } from '@/types'

type AuthSessionWatcherProps = {
  expectedUserId?: string
  expectedRole?: UserRole
  intervalMs?: number
}

const DEFAULT_INTERVAL_MS = 180_000
const EVENT_BURST_MS = 750

export function AuthSessionWatcher({
  expectedUserId,
  expectedRole,
  intervalMs = DEFAULT_INTERVAL_MS,
}: AuthSessionWatcherProps) {
  useEffect(() => {
    let cancelled = false
    let activityGeneration = 0
    let checkingGeneration = -1
    let lastStartedGeneration = -1
    let lastStartedAt = Number.NEGATIVE_INFINITY

    async function checkSession(fromFocusEvent = false) {
      if (cancelled || document.visibilityState === 'hidden') return
      if (!fromFocusEvent && !document.hasFocus()) return
      if (checkingGeneration === activityGeneration) return
      const now = performance.now()
      if (
        lastStartedGeneration === activityGeneration
        && now - lastStartedAt < Math.min(EVENT_BURST_MS, intervalMs / 2)
      ) return
      checkingGeneration = activityGeneration
      lastStartedGeneration = activityGeneration
      lastStartedAt = now
      const requestGeneration = activityGeneration

      const isCurrent = () => !cancelled && requestGeneration === activityGeneration

      try {
        const { status, ok, matches } = await startFreshSessionCheck({ expectedUserId, expectedRole, isCurrent })
        if (!isCurrent()) return
        if (status === 401) {
          redirectToLoginForReauth()
        } else if (ok && !matches) {
          redirectToLoginForReauth(undefined, SESSION_CHANGED_REASON)
        }
      } catch {
        // Network hiccups should not log users out. The next focus/timer check will retry.
      } finally {
        if (checkingGeneration === requestGeneration) checkingGeneration = -1
      }
    }

    void checkSession()

    const interval = window.setInterval(() => {
      void checkSession()
    }, intervalMs)

    const handleFocus = () => {
      // The event is authoritative even if document.hasFocus() lags behind it.
      void checkSession(true)
    }
    const handleBlur = () => {
      activityGeneration += 1
    }
    const handleVisibilityChange = () => {
      if (document.visibilityState === 'hidden') {
        activityGeneration += 1
      } else {
        void checkSession()
      }
    }

    window.addEventListener('focus', handleFocus)
    window.addEventListener('blur', handleBlur)
    document.addEventListener('visibilitychange', handleVisibilityChange)

    return () => {
      cancelled = true
      activityGeneration += 1
      window.clearInterval(interval)
      window.removeEventListener('focus', handleFocus)
      window.removeEventListener('blur', handleBlur)
      document.removeEventListener('visibilitychange', handleVisibilityChange)
    }
  }, [expectedRole, expectedUserId, intervalMs])

  return null
}
