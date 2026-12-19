import { notFound } from 'next/navigation'
import { PikaMark } from '@/components/PikaMark'
import { TeacherRoomFixture } from './TeacherRoomFixture'
import { RoomAttendanceCheckIn } from '@/app/attendance/room/[roomId]/RoomAttendanceCheckIn'
import { MoveRoom } from '@/app/attendance/room/[roomId]/move/MoveRoom'

export const dynamic = 'force-dynamic'
const roomId = 'room1234567890123456'
export default async function AttendanceRoomFixture({ searchParams }: { searchParams: Promise<{ view?: string }> }) {
  if (process.env.NODE_ENV === 'production' && process.env.PIKA_E2E_FIXTURES !== 'true') notFound()
  const { view } = await searchParams
  const mouse = <PikaMark decorative season="everyday" className="h-10 w-10" />
  if (view === 'closed') return <RoomAttendanceCheckIn mouse={mouse} roomId={roomId} scanId={null} />
  if (view === 'poster') return <RoomAttendanceCheckIn mouse={mouse} roomId={roomId} scanId="30000000-0000-4000-8000-000000000003" requireConfirmation />
  if (view === 'student') return <RoomAttendanceCheckIn mouse={mouse} roomId={roomId} scanId="30000000-0000-4000-8000-000000000003" />
  if (view === 'move') return <MoveRoom roomId={roomId} />
  return <main><TeacherRoomFixture schedules={view === 'schedules'} /></main>
}
