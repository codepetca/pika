import { notFound } from 'next/navigation'
import { StudentClassroomsIndex } from '@/app/classrooms/StudentClassroomsIndex'
import { TeacherClassroomsIndex } from '@/app/classrooms/TeacherClassroomsIndex'
import type { Classroom } from '@/types'

export const dynamic = 'force-dynamic'

const studentId = '30000000-0000-4000-8000-000000000004'
const classroom = {
  id: '30000000-0000-4000-8000-000000000001',
  title: 'Biology 11',
  theme_color: 'slate',
  start_date: null,
  end_date: null,
  term_label: null,
  updated_at: '2026-08-28T12:00:00Z',
} as Classroom

const closedClassroom = { ...classroom, id: '30000000-0000-4000-8000-000000000002', title: 'Chemistry 11', theme_color: 'violet' } as Classroom

export default async function MobileAttendanceScannerFixture({ searchParams }: {
  searchParams: Promise<{ pilot?: string; home?: string }>
}) {
  if (process.env.PIKA_E2E_FIXTURES !== 'true') notFound()
  const { pilot, home } = await searchParams
  const attendanceScannerPilot = pilot === 'off' ? undefined : { studentId, baraOrigin: 'https://bara.example' }
  return (
    <main className="min-h-screen bg-canvas p-4">
      {home === 'joined' ? (
        <TeacherClassroomsIndex initialClassrooms={[]} attendanceScannerPilot={attendanceScannerPilot}
          contextualHome={{
            joined: [classroom, closedClassroom].map((item, index) => ({
              ...item,
              relationship: 'member',
              enrollment_id: `30000000-0000-4000-8000-00000000001${index}`,
              enrolled_at: '2026-08-28T12:00:00Z',
            })),
            hidden: [],
            canCreate: false,
            canImportBlueprint: false,
          }} />
      ) : (
        <StudentClassroomsIndex initialClassrooms={[classroom, closedClassroom]} studentId={studentId}
          attendanceScannerPilot={attendanceScannerPilot} />
      )}
    </main>
  )
}
