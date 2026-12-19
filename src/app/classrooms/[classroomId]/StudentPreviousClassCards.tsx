'use client'

import { dashboardRequest, studentLessonKey, StudentDashboardContext, STUDENT_SCHEDULE_TTL_MS } from '@/lib/student-dashboard-client'
import { useContext, useEffect, useRef, useState } from 'react'
import { format, parseISO } from 'date-fns'
import { CalendarSourceErrors } from '@/components/CalendarSourceErrors'
import { Spinner } from '@/components/Spinner'
import { StudentCalendarDateContent } from '@/components/StudentCalendarDateContent'
import { getCalendarAnnouncementDate, getCalendarAssignmentDate } from '@/lib/calendar-items'
import { fetchCachedJSON } from '@/lib/request-cache'
import type { Announcement, CalendarAssignment, LessonPlan } from '@/types'

export function StudentPreviousClassCards({
  classroomId,
  dates,
  latestPlan,
  latestLoading,
  assignments,
  announcements,
  onAssignmentClick,
  onAnnouncementClick,
}: {
  classroomId: string
  dates: string[]
  latestPlan: LessonPlan | null
  latestLoading: boolean
  assignments: CalendarAssignment[]
  announcements: Announcement[]
  onAssignmentClick: (assignment: CalendarAssignment) => void
  onAnnouncementClick: () => void
}) {
  const historyRef = useRef<HTMLDivElement>(null)
  const dashboardActorId = useContext(StudentDashboardContext)?.actorId
  const [olderPlans, setOlderPlans] = useState<LessonPlan[] | 'error' | null>(null)
  const [attempt, setAttempt] = useState(0)
  // The Daily workspace already has the newest previous lesson.
  const start = dates.at(-1)
  const end = dates[1]

  useEffect(() => {
    if (!start || !end) return
    let active = true
    fetchCachedJSON<{ lesson_plans?: LessonPlan[]; lessonPlans?: LessonPlan[] }>(
      studentLessonKey(classroomId, start, end, dashboardActorId),
      `/api/student/classrooms/${classroomId}/lesson-plans?start=${start}&end=${end}`,
      { init: dashboardRequest(dashboardActorId), ttlMs: dashboardActorId ? STUDENT_SCHEDULE_TTL_MS : 30_000 },
    ).then(data => {
      if (active) setOlderPlans(data.lesson_plans ?? data.lessonPlans ?? [])
    }).catch(() => {
      if (active) setOlderPlans('error')
    })
    return () => { active = false }
  }, [dashboardActorId, attempt, classroomId, end, start])

  const plans = Array.isArray(olderPlans) ? olderPlans : []

  return (
    <div ref={historyRef} tabIndex={-1}>
      {olderPlans === 'error' && (
        <CalendarSourceErrors
          message="Earlier lessons could not be loaded."
          failures={[{
            id: 'earlier-lessons',
            label: 'earlier lessons',
            isRetrying: false,
            onRetry: () => {
              historyRef.current?.focus()
              setOlderPlans(null)
              setAttempt(current => current + 1)
            },
          }]}
        />
      )}
      {end && olderPlans === null && (
        <div role="status" className="flex items-center gap-2 text-sm text-text-muted">
          <Spinner size="sm" />
          <span>Loading earlier lessons</span>
        </div>
      )}
      {dates.map((date, index) => (
        <section key={date} className="flex flex-col gap-1 rounded-lg bg-surface px-6 py-4">
          <h2 className="text-sm font-semibold text-text-muted">
            <time dateTime={date}>{format(parseISO(date), 'EEE MMM d')}</time>
          </h2>
          {index === 0 && latestLoading && <Spinner size="sm" />}
          <StudentCalendarDateContent
            lessonPlan={index === 0 ? latestPlan : plans.find(plan => plan.date === date) ?? null}
            assignments={assignments.filter(assignment => getCalendarAssignmentDate(assignment) === date)}
            announcements={announcements.filter(announcement => getCalendarAnnouncementDate(announcement) === date)}
            onAssignmentClick={onAssignmentClick}
            onAnnouncementClick={onAnnouncementClick}
          />
        </section>
      ))}
    </div>
  )
}
