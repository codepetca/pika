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
    || (status.state !== 'free' && status.state !== 'trial')) return status

  try {
    const { data, error } = await client.from('stripe_checkout_attempts')
      .select('id,binding:stripe_billing_subscription_bindings!subscription_id!inner(effects:stripe_billing_invoice_effects!subscription_id())')
      .eq('subject_user_id', status.subject_user_id)
      .eq('status', 'bound')
      .eq('binding.subject_user_id', status.subject_user_id)
      .eq('binding.provider_mode', 'live')
      .eq('binding.stripe_account', stripeAccount)
      .eq('binding.is_current', true)
      .is('binding.terminal_confirmed_at', null)
      .is('binding.obligations_cleared_at', null)
      .is('binding.last_period_end', null)
      .in('binding.reconcile_state', ['queued', 'retry', 'attention'])
      .is('binding.effects', null)
      .limit(2)
      .abortSignal(AbortSignal.timeout(5000))
      .maybeSingle()
    if (!error && !data) return status
    const id = z.string().uuid().safeParse(data?.id)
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
