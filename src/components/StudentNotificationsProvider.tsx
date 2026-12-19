'use client'

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react'
import { dashboardRequest, StudentDashboardContext, type StudentNotificationsResponse } from '@/lib/student-dashboard-client'
import { fetchJSON, fetchJSONWithCache, invalidateCachedJSON } from '@/lib/request-cache'
import {
  normalizeClassroomFeatureVisibility,
  type ClassroomFeatureVisibility,
} from '@/lib/classroom-feature-visibility'

type NotificationState = {
  hasTodayEntry: boolean
  unviewedAssignmentsCount: number
  activeTestsCount: number
  unreadAnnouncementsCount: number
  loading: boolean
  refresh: () => Promise<void>
  markTodayComplete: () => void
  decrementUnviewedCount: () => void
  decrementActiveTestsCount: () => void
  markAnnouncementsRead: () => void
}

const NotificationsContext = createContext<NotificationState | null>(null)
const NOTIFICATIONS_CACHE_TTL_MS = 15_000

export function StudentNotificationsProvider({
  classroomId,
  featureVisibility,
  children,
}: {
  classroomId: string
  featureVisibility?: ClassroomFeatureVisibility
  children: ReactNode
}) {
  const dashboard = useContext(StudentDashboardContext)
  const cacheKey = `student-notifications:${classroomId}` + (dashboard ? ':' + dashboard.actorId : '')
  const normalizedFeatureVisibility = useMemo(
    () => normalizeClassroomFeatureVisibility(featureVisibility),
    [featureVisibility],
  )
  const [hasTodayEntry, setHasTodayEntry] = useState(true) // Assume complete to avoid flash
  const [unviewedAssignmentsCount, setUnviewedAssignmentsCount] = useState(0)
  const [activeTestsCount, setActiveTestsCount] = useState(0)
  const [unreadAnnouncementsCount, setUnreadAnnouncementsCount] = useState(0)
  const [loading, setLoading] = useState(true)
  const lastFetchRef = useRef(0)
  const generation = useRef(0)
  const inFlight = useRef(false)
  const FOCUS_COOLDOWN_MS = 120_000

  const fetchNotifications = useCallback(async () => {
    const current = ++generation.current
    inFlight.current = true
    try {
      const standalone = () => fetchJSON<StudentNotificationsResponse>(
        `/api/student/notifications?classroom_id=${classroomId}`,
        { init: dashboardRequest(dashboard?.actorId), errorMessage: 'Failed to fetch notifications' },
      )
      const data = await fetchJSONWithCache(
        cacheKey,
        () => dashboard ? dashboard.read('notifications', standalone) : standalone(),
        NOTIFICATIONS_CACHE_TTL_MS,
      )
      if (current !== generation.current) return
      setHasTodayEntry(data.hasTodayEntry)
      setUnviewedAssignmentsCount(
        normalizedFeatureVisibility.classwork ? data.unviewedAssignmentsCount : 0,
      )
      setActiveTestsCount(normalizedFeatureVisibility.tests ? (data.activeTestsCount ?? 0) : 0)
      setUnreadAnnouncementsCount(
        normalizedFeatureVisibility.announcements ? (data.unreadAnnouncementsCount ?? 0) : 0,
      )
      lastFetchRef.current = Date.now()
    } catch (error) {
      console.error('Error fetching notifications:', error)
    } finally {
      if (current === generation.current) {
        inFlight.current = false
        setLoading(false)
      }
    }
  }, [cacheKey, classroomId, dashboard, normalizedFeatureVisibility])

  useEffect(() => {
    fetchNotifications()
  }, [fetchNotifications])

  // Refresh notifications when window regains focus, with cooldown
  useEffect(() => {
    const onFocus = () => {
      if (Date.now() - lastFetchRef.current < FOCUS_COOLDOWN_MS) return
      lastFetchRef.current = Date.now()
      fetchNotifications()
    }
    window.addEventListener('focus', onFocus)
    return () => window.removeEventListener('focus', onFocus)
  }, [fetchNotifications, FOCUS_COOLDOWN_MS])

  const invalidateNotificationsCache = useCallback(() => {
    generation.current += 1
    invalidateCachedJSON(cacheKey)
  }, [cacheKey])

  const reconcileMutation = useCallback(() => {
    invalidateNotificationsCache()
    // An interrupted initial load still owes the other badges a fresh value.
    if (inFlight.current) void fetchNotifications()
  }, [fetchNotifications, invalidateNotificationsCache])

  const refresh = useCallback(async () => {
    invalidateNotificationsCache()
    setLoading(true)
    await fetchNotifications()
  }, [fetchNotifications, invalidateNotificationsCache])

  const markTodayComplete = useCallback(() => {
    reconcileMutation()
    setHasTodayEntry(true)
  }, [reconcileMutation])

  const decrementUnviewedCount = useCallback(() => {
    reconcileMutation()
    setUnviewedAssignmentsCount((prev) => Math.max(0, prev - 1))
  }, [reconcileMutation])

  const decrementActiveTestsCount = useCallback(() => {
    reconcileMutation()
    setActiveTestsCount((prev) => Math.max(0, prev - 1))
  }, [reconcileMutation])

  const markAnnouncementsRead = useCallback(() => {
    reconcileMutation()
    setUnreadAnnouncementsCount(0)
  }, [reconcileMutation])

  const value = useMemo<NotificationState>(
    () => ({
      hasTodayEntry,
      unviewedAssignmentsCount,
      activeTestsCount,
      unreadAnnouncementsCount,
      loading,
      refresh,
      markTodayComplete,
      decrementUnviewedCount,
      decrementActiveTestsCount,
      markAnnouncementsRead,
    }),
    [
      hasTodayEntry,
      unviewedAssignmentsCount,
      activeTestsCount,
      unreadAnnouncementsCount,
      loading,
      refresh,
      markTodayComplete,
      decrementUnviewedCount,
      decrementActiveTestsCount,
      markAnnouncementsRead,
    ]
  )

  return (
    <NotificationsContext.Provider value={value}>
      {children}
    </NotificationsContext.Provider>
  )
}

export function useStudentNotifications() {
  return useContext(NotificationsContext)
}
