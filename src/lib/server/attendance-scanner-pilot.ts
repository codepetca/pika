import type { AuthenticatedUser } from '@/types'
import { getBaraRoomDisplayOrigin } from '@/lib/server/bara-attendance-client'

export function getAttendanceScannerPilot(user: Pick<AuthenticatedUser, 'id' | 'role'>) {
  const raw = process.env.PIKA_MOBILE_ATTENDANCE_SCANNER_STUDENT_IDS
  if (user.role !== 'student' || !raw?.split(',').some(id => id.trim() === user.id)) return undefined
  return { studentId: user.id, baraOrigin: getBaraRoomDisplayOrigin() }
}
