import { createContext } from 'react'
import { fetchJSON } from '@/lib/request-cache'
import type { ClassDay } from '@/types'

export type StudentNotificationsResponse = {
  hasTodayEntry: boolean
  unviewedAssignmentsCount: number
  activeTestsCount?: number
  unreadAnnouncementsCount?: number
}

export function dashboardRequest(actorId?: string): RequestInit | undefined {
  return actorId ? { headers: { 'x-pika-expected-user': actorId }, cache: 'no-store' } : undefined
}

type Snapshot = {
  schedule: { class_days: ClassDay[] } | null
  notifications: StudentNotificationsResponse | null
}

// Scoped to a mounted classroom and actor. Only combine simultaneous cache misses.
// Drop the batch before starting I/O so retries never join a pre-mutation request.
export function createStudentDashboard(classroomId: string, actorId: string) {
  let pending: { first: keyof Snapshot; paired: boolean; result: Promise<Snapshot | null> } | undefined
  async function read<K extends keyof Snapshot>(key: K, standalone: () => Promise<NonNullable<Snapshot[K]>>) {
    if (!pending) {
      const batch = {
        first: key,
        paired: false,
        result: Promise.resolve().then(() => {
          pending = undefined
          if (!batch.paired) return null
          return fetchJSON<Snapshot>(`/api/student/classrooms/${classroomId}/dashboard`, {
            init: dashboardRequest(actorId),
          })
        }),
      }
      pending = batch
    } else if (pending.first !== key) {
      pending.paired = true
    } else {
      return standalone()
    }
    const snapshot = await pending.result
    if (!snapshot) return standalone()
    const value = snapshot[key]
    if (key === 'notifications' && value === null) return standalone()
    if (!value) throw new Error('Dashboard resource unavailable')
    return value
  }
  return { classroomId, actorId, read }
}

export type StudentDashboard = ReturnType<typeof createStudentDashboard>
export const StudentDashboardContext = createContext<StudentDashboard | undefined>(undefined)
export const STUDENT_SCHEDULE_TTL_MS = 60_000

export function studentLessonKey(classroomId: string, start: string, end: string, actorId?: string) {
  return `student-lesson-plans:${classroomId}:${start}:${end}${actorId ? ':' + actorId : ''}`
}
