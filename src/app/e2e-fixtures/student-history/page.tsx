import { notFound } from 'next/navigation'
import HistoryPage from '@/app/student/history/page'
import { StudentSessionProvider } from '@/app/student/StudentSessionProvider'
import { STUDENT_HISTORY_FIXTURE_STUDENT_ID } from './identity'

export const dynamic = 'force-dynamic'

export default function StudentHistoryFixturePage() {
  if (process.env.NODE_ENV === 'production' || process.env.PIKA_E2E_FIXTURES !== 'true') {
    notFound()
  }

  return (
    <main className="min-h-screen bg-page p-4 sm:p-8">
      <StudentSessionProvider studentId={STUDENT_HISTORY_FIXTURE_STUDENT_ID}>
        <HistoryPage />
      </StudentSessionProvider>
    </main>
  )
}
