import { z } from 'zod'
import { getServiceRoleClient } from '@/lib/supabase'
import { createTargetBoundFetch } from '@/lib/server/supabase-target'
import type { BillingLifecycleRuntime } from './lifecycle-handlers'
import { BillingLifecycleEligibilityError } from './lifecycle-service'

const firstGroup = z.array(z.string().trim().uuid().toLowerCase()).min(1).max(3)

// Placement on the private list represents an independent educator review.
// A verified mailbox, a teacher role or a link alone cannot enroll an account.
export async function canStartLiveBilling(subjectUserId: string, supabaseOrigin: string): Promise<boolean> {
  const raw = process.env.BILLING_LIVE_PILOT_TEACHER_IDS
  if (!raw || raw.length > 256) return false
  const list = firstGroup.safeParse(raw.split(','))
  if (!list.success || new Set(list.data).size !== list.data.length || !list.data.includes(subjectUserId)) return false

  try {
    const client = getServiceRoleClient({ fetch: createTargetBoundFetch(supabaseOrigin) })
    const { data, error } = await client.from('users')
      .select('id')
      .eq('id', subjectUserId)
      .eq('role', 'teacher')
      .not('email_verified_at', 'is', null)
      .abortSignal(AbortSignal.timeout(3000))
      .maybeSingle()
    return !error && data?.id === subjectUserId
  } catch {
    // An unavailable verification read must not interfere with existing access.
    return false
  }
}

export function scopeLiveBillingAdmissions(
  runtime: BillingLifecycleRuntime,
  config: { supabaseOrigin: string; admissionEnabled: boolean; checkoutAdmissionEnabled: boolean },
): BillingLifecycleRuntime {
  return {
    ...runtime,
    async getStatus(input) {
      const status = await runtime.getStatus(input)
      const options = status.customer_options
      if (!options) return status
      const offering = (config.admissionEnabled && options.trial_available)
        || (config.checkoutAdmissionEnabled && options.checkout_available)
      if (offering && await canStartLiveBilling(input.subjectUserId, config.supabaseOrigin)) return status
      return {
        ...status,
        customer_options: { ...options, trial_available: false, checkout_available: false },
      }
    },
    async startTrial(input) {
      if (!config.admissionEnabled || !await canStartLiveBilling(input.subjectUserId, config.supabaseOrigin)) {
        throw new BillingLifecycleEligibilityError()
      }
      return runtime.startTrial(input)
    },
  }
}
