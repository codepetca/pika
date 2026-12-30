import { z } from 'zod'
import type { getServiceRoleClient } from '@/lib/supabase'
import type { BillingAccessStatus } from './lifecycle-contracts'

// The access RPC already returns open attempts. Once linked, an attempt can
// disappear from that list before its first invoice has established access.
export async function discoverFirstCheckout(
  client: ReturnType<typeof getServiceRoleClient>,
  stripeAccount: string,
  status: BillingAccessStatus,
): Promise<BillingAccessStatus> {
  const options = status.customer_options
  if (!options?.has_billing_customer || options.pending_checkout_id || options.paid_terms
    || !['free', 'trial', 'synchronization_pending'].includes(status.state)) return status

  try {
    // Start with the unique current binding. Match migration 317's partial
    // index for live attempts, including its exact session predicate.
    const { data, error } = await client.from('stripe_billing_subscription_bindings')
      .select('attempts:stripe_checkout_attempts!subscription_id!inner(id),effects:stripe_billing_invoice_effects!subscription_id()')
      .eq('subject_user_id', status.subject_user_id)
      .eq('provider_mode', 'live')
      .eq('stripe_account', stripeAccount)
      .eq('is_current', true)
      .is('terminal_confirmed_at', null)
      .is('obligations_cleared_at', null)
      .is('last_period_end', null)
      .in('reconcile_state', ['queued', 'retry', 'attention'])
      .is('effects', null)
      .eq('attempts.subject_user_id', status.subject_user_id)
      .eq('attempts.status', 'bound')
      .filter('attempts.stripe_session_id', 'match', '^cs_live_[A-Za-z0-9]+$')
      .limit(2, { referencedTable: 'attempts' })
      .limit(2)
      .abortSignal(AbortSignal.timeout(5000))
      .maybeSingle()
    if (!error && !data) return status
    const id = z.string().uuid().safeParse(data?.attempts?.length === 1 ? data.attempts[0].id : null)
    if (!error && id.success) {
      return {
        ...status,
        customer_options: { ...options, trial_available: false, checkout_available: false, pending_checkout_id: id.data },
      }
    }
  } catch {
    // The verified plan remains usable if the optional lookup fails.
  }
  console.warn('Billing checkout discovery unavailable')
  return status
}
