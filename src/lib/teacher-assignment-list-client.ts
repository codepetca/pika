import { invalidateCachedJSON } from '@/lib/request-cache'

export function teacherAssignmentSummaryRead(classroomId: string) {
  return {
    key: `teacher-assignments-summary:${classroomId}`,
    url: `/api/teacher/assignments?classroom_id=${encodeURIComponent(classroomId)}&summary=1`,
    ttlMs: 5_000,
  }
}

export function invalidateTeacherAssignmentList(classroomId: string) {
  invalidateCachedJSON(`teacher-assignments:${classroomId}`)
  invalidateCachedJSON(teacherAssignmentSummaryRead(classroomId).key)
}
