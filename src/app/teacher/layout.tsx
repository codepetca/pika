import { redirect } from 'next/navigation'
import { getCurrentUser } from '@/lib/auth'
import { getServerLoginRedirectPath } from '@/lib/server/auth-redirect'
import { AppNavigation, type AppNavigationItem } from '@/components/AppNavigation'
import { AppShell } from '@/components/AppShell'

const teacherNavigationItems: AppNavigationItem[] = [
  { href: '/classrooms?view=classrooms', label: 'Classrooms' },
  { href: '/teacher/blueprints', label: 'Blueprints', match: 'prefix' },
  { href: '/teacher/calendar', label: 'Calendar', match: 'prefix' },
]

export default async function TeacherLayout({
  children,
}: {
  children: React.ReactNode
}) {
  const user = await getCurrentUser()

  if (!user) {
    redirect(await getServerLoginRedirectPath())
  }

  if (user.role !== 'teacher') {
    redirect('/classrooms')
  }

  return (
    <AppShell initialNow={Date.now()}
      user={{ id: user.id, email: user.email, role: user.role }}
      mainClassName="max-w-7xl mx-auto px-4 pt-0 pb-8"
      navigation={
        <AppNavigation
          label="Teacher tools"
          items={teacherNavigationItems}
        />
      }
    >
      {children}
    </AppShell>
  )
}
