import { dashboardRequest, STUDENT_SCHEDULE_TTL_MS, type StudentDashboard } from '@/lib/student-dashboard-client'
import type { ClassDay } from '@/types'
import { fetchJSON, fetchJSONWithCache, invalidateCachedJSON, invalidateCachedJSONMatching } from '@/lib/request-cache'

type ClassDaysResponse = {
  class_days: ClassDay[]
}

const CLASS_DAYS_CACHE_TTL_MS = 20_000

export function getClassDaysCacheKey(classroomId: string): string {
  return `class-days:${classroomId}`
}

export async function fetchClassDaysForClassroom(classroomId: string, dashboard?: StudentDashboard): Promise<ClassDay[]> {
  const data = await fetchJSONWithCache<ClassDaysResponse>(
    getClassDaysCacheKey(classroomId) + (dashboard ? ':' + dashboard.actorId : ''),
    async () => {
      const standalone = () => fetchJSON<ClassDaysResponse>(`/api/classrooms/${classroomId}/class-days`, {
        init: dashboardRequest(dashboard?.actorId),
        errorMessage: 'Failed to load class days',
      })
      const data = dashboard ? await dashboard.read('schedule', standalone) : await standalone()
      if (!data || typeof data !== 'object' || !('class_days' in data) || !Array.isArray(data.class_days)) {
        throw new Error('Failed to load class days')
      }
      return { class_days: data.class_days as ClassDay[] }
    },
    dashboard ? STUDENT_SCHEDULE_TTL_MS : CLASS_DAYS_CACHE_TTL_MS,
  )

  return data.class_days
}

export function invalidateClassDaysForClassroom(classroomId: string) {
  invalidateCachedJSON(getClassDaysCacheKey(classroomId))
  invalidateCachedJSONMatching(getClassDaysCacheKey(classroomId) + ':')
  invalidateCachedJSONMatching(`student-lesson-plans:${classroomId}:`)
}
