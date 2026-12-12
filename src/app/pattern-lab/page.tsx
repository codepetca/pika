import { notFound, redirect } from 'next/navigation'
import { getCurrentUser } from '@/lib/auth'
import { getServerLoginRedirectPath } from '@/lib/server/auth-redirect'
import { AppShell } from '@/components/AppShell'
import { BillingPage } from '../billing/BillingPage'
import { UiGallery } from '../__ui/UiGallery'

export const dynamic = 'force-dynamic'
export const revalidate = 0

export default async function PatternLabPage({
  searchParams,
}: {
  searchParams?: Promise<{ role?: string; fixture?: string }>
}) {
  if (process.env.NODE_ENV === 'production' || process.env.ENABLE_UI_GALLERY !== 'true') {
    notFound()
  }

  const resolvedSearchParams = await searchParams

  if (process.env.PIKA_E2E_FIXTURES === 'true') {
    const fixtureRole = resolvedSearchParams?.role === 'student' ? 'student' : 'teacher'
    const scheduledBilling = resolvedSearchParams?.fixture === 'billing-scheduled'
    const paidBilling = resolvedSearchParams?.fixture === 'billing-paid' || scheduledBilling
    if (paidBilling || resolvedSearchParams?.fixture === 'billing-trial') {
      // The browser supplies synthetic billing responses. Never render an
      // actionable fixture in a real signed-in session.
      if (fixtureRole !== 'teacher' || await getCurrentUser()) notFound()
      const user = { id: 'pattern-billing-teacher', email: 'teacher@example.invalid', role: 'teacher' as const }
      return <AppShell user={user} billingAvailable initialNow={Date.now()}>
        <BillingPage userId={user.id} purchaseAvailable={paidBilling} portalAvailable={paidBilling} portalCancellationAvailable={paidBilling}
          scheduledBillingAvailable={scheduledBilling} />
      </AppShell>
    }
    // Give the lazy client gallery a stable server parent without changing layout.
    return <div className="contents"><UiGallery role={fixtureRole}
      assignmentControllerFixture={resolvedSearchParams?.fixture === 'assignment-controller'}
      assignmentAttachmentsFixture={resolvedSearchParams?.fixture === 'assignment-attachments'}
      testControllerFixture={resolvedSearchParams?.fixture === 'test-controller'}
      createClassroomControllerFixture={resolvedSearchParams?.fixture === 'create-classroom-controller'}
    /></div>
  }

  const user = await getCurrentUser()
  if (!user) {
    redirect(await getServerLoginRedirectPath())
  }

  const referenceRole = resolvedSearchParams?.role === 'student'
    ? 'student'
    : resolvedSearchParams?.role === 'teacher'
      ? 'teacher'
      : user.role

  return <div className="contents"><UiGallery role={referenceRole} /></div>
}
