import { afterEach, describe, expect, it, vi } from 'vitest'
import { getAttendanceScannerPilot } from '@/lib/server/attendance-scanner-pilot'

vi.mock('@/lib/server/bara-attendance-client', () => ({ getBaraRoomDisplayOrigin: () => 'https://bara.example' }))

const studentId = '30000000-0000-4000-8000-000000000004'
const anotherId = '30000000-0000-4000-8000-000000000005'
const student = { role: 'student', id: studentId } as const

describe('mobile attendance scanner pilot admission', () => {
  afterEach(() => vi.unstubAllEnvs())

  it('requires an exact allowlisted student account', () => {
    vi.stubEnv('PIKA_MOBILE_ATTENDANCE_SCANNER_STUDENT_IDS', ` ${studentId}, ${anotherId} `)
    expect(getAttendanceScannerPilot(student)).toEqual({ studentId, baraOrigin: 'https://bara.example' })
    expect(getAttendanceScannerPilot({ ...student, role: 'teacher' })).toBeUndefined()
    expect(getAttendanceScannerPilot({ ...student, id: anotherId.slice(0, -1) })).toBeUndefined()
  })

  it('defaults to off', () => {
    vi.stubEnv('PIKA_MOBILE_ATTENDANCE_SCANNER_STUDENT_IDS', '')
    expect(getAttendanceScannerPilot(student)).toBeUndefined()
  })
})
