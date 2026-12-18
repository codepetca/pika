import { randomUUID } from 'node:crypto'
import { redirect } from 'next/navigation'
import { getClassroomRenderUser } from '@/lib/server/classroom-render-user'
import { getServerLoginRedirectPath } from '@/lib/server/auth-redirect'
import { StudentPalExperience } from '@/integrations/pal'
import { getPalApiUrl, isClassroomPalRequested } from '@/lib/server/pal-config'

/**
 * Minimal layout for classrooms - just handles auth check.
 * AppShell component (used in child pages) provides the header and layout.
 */
export default async function ClassroomsLayout({
  children,
}: {
  children: React.ReactNode
}) {
  const user = await getClassroomRenderUser()

  if (!user) {
    redirect(await getServerLoginRedirectPath())
  }

  const palApiUrl = user.role === 'student' ? getPalApiUrl() : null

  if (palApiUrl && !isClassroomPalRequested()) {
    return (
      <StudentPalExperience apiBaseUrl={palApiUrl} scopeKey={randomUUID()} showAmbientSurfaces={false}>
        {children}
      </StudentPalExperience>
    )
  }

  return <>{children}</>
}
