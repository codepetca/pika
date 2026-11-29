import { notFound } from 'next/navigation'
import { StudentClassroomsIndex } from '@/app/classrooms/StudentClassroomsIndex'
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

export default async function MobileAttendanceScannerFixture({ searchParams }: { searchParams: Promise<{ pilot?: string }> }) {
  if (process.env.PIKA_E2E_FIXTURES !== 'true') notFound()
  const { pilot } = await searchParams
  return (
    <main className="min-h-screen bg-canvas p-4">
      <StudentClassroomsIndex initialClassrooms={[classroom]} studentId={studentId}
        attendanceScannerPilot={pilot === 'off' ? undefined : { studentId, baraOrigin: 'https://bara.example' }} />
    </main>
  )
}
