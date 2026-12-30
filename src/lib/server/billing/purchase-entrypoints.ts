import { requireRole } from '@/lib/auth'
import { canStartLiveBilling } from './pilot-admission'
import { createBillingPurchaseHandlers } from '@/lib/server/billing/purchase-handlers'
import { readBillingPurchaseConfig } from '@/lib/server/billing/purchase-config'
import { createBillingPurchaseRuntime } from '@/lib/server/billing/purchase-runtime'
import { readBillingLivePaymentWorkerConfig } from './live-target'

const readPurchaseConfiguration = () => readBillingLivePaymentWorkerConfig() ?? readBillingPurchaseConfig()

export const billingPurchaseHandlers = createBillingPurchaseHandlers({
  configuration: readPurchaseConfiguration,
  authenticate: () => requireRole('teacher'),
  async loadRuntime(admissionSubjectId) {
    const config = readPurchaseConfiguration()
    if (!config) throw new Error('Billing purchase runtime is unavailable')
    if ('providerMode' in config && config.checkoutAdmissionEnabled) {
      // Disable only *new* reservations. The existing service still checks
      // ownership and recovers a stored operation while admission is closed.
      const admitted = !!admissionSubjectId && config.providerWritesEnabled
        && await canStartLiveBilling(admissionSubjectId, config.supabaseOrigin)
      return createBillingPurchaseRuntime({ ...config, checkoutAdmissionEnabled: admitted })
    }
    return createBillingPurchaseRuntime(config)
  },
})
