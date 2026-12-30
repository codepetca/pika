import { getServiceRoleClient } from '@/lib/supabase'
import { createTargetBoundFetch } from '@/lib/server/supabase-target'
import { createBillingStripeClient } from '@/lib/server/billing/runtime'
import { REPOLIGHT_CATALOG_RELEASE_TAG } from '@/lib/billing/launch-catalog'
import type { BillingPurchaseConfig } from '@/lib/server/billing/purchase-config'
import type { BillingLiveCheckoutConfig } from '@/lib/server/billing/live-target'
import { createBillingPurchaseStore, createLiveBillingPurchaseStore } from '@/lib/server/billing/purchase-store'
import { createCheckoutService } from '@/lib/server/billing/checkout-service'
import { createStripeCheckoutPort, createStripeCheckoutProvider } from '@/lib/server/billing/stripe-checkout-provider'
import { listLaunchPurchaseCatalog, validateLaunchCheckoutOffering } from '@/lib/server/billing/purchase-catalog'
import { isStripeTaxReady } from '@/lib/server/billing/stripe-tax-readiness'
import { verifyPortalConfiguration } from '@/lib/server/billing/portal-provider'
import type { BillingPurchaseRuntime } from '@/lib/server/billing/purchase-handlers'

/** Called only after configuration and request authorization pass. */
export function createBillingPurchaseRuntime(config: BillingPurchaseConfig | BillingLiveCheckoutConfig): BillingPurchaseRuntime & {
  reconcileCheckouts(input: { limit: number }): Promise<{ processed: number; failed: number }>
} {
  const stripe = createBillingStripeClient(config.secretKey)
  const client = getServiceRoleClient({ fetch: createTargetBoundFetch(config.supabaseOrigin) })
  const port = createStripeCheckoutPort(stripe)
  if ('providerMode' in config) {
    const liveConfig = config
    const taxMode = process.env.BILLING_LIVE_STRIPE_TAX_ADMISSION_ENABLED === 'true' ? 'stripe_exclusive' : undefined
    const store = createLiveBillingPurchaseStore({
      rpc: (name, args) => client.rpc(name, args).abortSignal(AbortSignal.timeout(5_000)),
    }, config)
    async function authorizeNewCheckout(): Promise<boolean> {
      if (!liveConfig.checkoutAdmissionEnabled || !liveConfig.providerWritesEnabled || !liveConfig.portalConfigurationId) return false
      try {
        const { data, error } = await client.rpc('billing_live_checkout_activation_ready_v1', {
          p_project_ref: liveConfig.projectRef, p_stripe_account: liveConfig.stripeAccount,
        }).abortSignal(AbortSignal.timeout(5_000))
        if (error || data !== true) return false
        await verifyPortalConfiguration({ getAccount: () => stripe.accounts.retrieve(null),
          getConfiguration: id => stripe.billingPortal.configurations.retrieve(id) },
        { account: liveConfig.stripeAccount, configurationId: liveConfig.portalConfigurationId, providerMode: 'live',
          ...(taxMode && { requireBillingAddressUpdates: true }) })
        if (taxMode && !await isStripeTaxReady(stripe, liveConfig.stripeAccount)) return false
        return true
      } catch { return false }
    }
    return {
      ...createCheckoutService({
        store,
        provider: createStripeCheckoutProvider(port, config),
        stripeAccount: config.stripeAccount, returnOrigin: config.appOrigin,
        providerMode: config.providerMode,
        checkoutAdmissionEnabled: config.checkoutAdmissionEnabled,
        providerWritesEnabled: config.providerWritesEnabled,
        authorizeProviderWrite: store.authorizeProviderWrite,
        authorizeNewCheckout,
        async needsAttention({ attemptId, subjectUserId }) {
          const { data, error } = await client.from('stripe_checkout_attempts')
            .select('id,binding:stripe_billing_subscription_bindings!subscription_id!inner(reconcile_state)')
            .eq('id', attemptId).eq('subject_user_id', subjectUserId).eq('status', 'bound')
            .eq('binding.subject_user_id', subjectUserId).eq('binding.stripe_account', liveConfig.stripeAccount)
            .eq('binding.provider_mode', 'live').eq('binding.is_current', true)
            .eq('binding.reconcile_state', 'attention')
            .abortSignal(AbortSignal.timeout(5_000)).maybeSingle()
          if (error) throw new Error('Checkout review lookup failed')
          return data?.id === attemptId && data.binding?.reconcile_state === 'attention'
        },
        validateOffering: offering => validateLaunchCheckoutOffering(offering, REPOLIGHT_CATALOG_RELEASE_TAG, taxMode),
      }),
      async listCatalog() {
        if (!await authorizeNewCheckout()) return []
        return listLaunchPurchaseCatalog({
          stripeAccount: config.stripeAccount, providerMode: config.providerMode, release: REPOLIGHT_CATALOG_RELEASE_TAG, taxMode,
          listOfferings: () => store.listOfferings({ stripe_account: config.stripeAccount }),
        })
      },
    }
  }
  const store = createBillingPurchaseStore(client)
  const service = createCheckoutService({
    store, provider: createStripeCheckoutProvider(port),
    stripeAccount: config.stripeAccount, returnOrigin: config.appOrigin,
    validateOffering: offering => validateLaunchCheckoutOffering(offering, config.catalogRelease),
  })
  return {
    ...service,
    listCatalog: () => listLaunchPurchaseCatalog({
      stripeAccount: config.stripeAccount, release: config.catalogRelease,
      listOfferings: () => store.listOfferings({ stripe_account: config.stripeAccount }),
    }),
  }
}
