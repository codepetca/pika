import { NextRequest } from 'next/server'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const mock = vi.hoisted(() => ({
  config: vi.fn(), liveConfig: vi.fn(), paymentConfig: vi.fn(), authenticate: vi.fn(), runtime: vi.fn(), liveRuntime: vi.fn(),
  startTrial: vi.fn(), getStatus: vi.fn(), liveWorker: vi.fn(), paymentWorker: vi.fn(),
}))
vi.mock('@/lib/auth', () => ({ requireRole: mock.authenticate }))
vi.mock('@/lib/server/billing/purchase-config', () => ({ readBillingPurchaseConfig: mock.config }))
vi.mock('@/lib/server/billing/live-target', () => ({ readBillingLiveTrialConfig: mock.liveConfig, readBillingLivePaymentWorkerConfig: mock.paymentConfig }))
vi.mock('@/lib/server/billing/payment-runtime', () => ({ processLiveBillingPaymentLifecycle: mock.paymentWorker }))
vi.mock('@/lib/server/billing/lifecycle-runtime', () => ({
  createBillingLifecycleRuntime: mock.runtime, createLiveTrialLifecycleRuntime: mock.liveRuntime,
  processLiveTrialLifecycle: mock.liveWorker,
}))
import { GET as status } from '@/app/api/billing/subscription/route'
import { POST as trial } from '@/app/api/billing/trial/route'
import { POST as processLiveTrial } from '@/app/api/billing/trial/process/route'
import { POST as processLivePayment } from '@/app/api/billing/stripe/live/process/route'
import { BILLING_ACCESS_NOTICE_HEADER } from '@/lib/billing/subscription'
import { BillingLifecycleEligibilityError } from '@/lib/server/billing/lifecycle-service'

const subject = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'
const operationId = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb'
const origin = 'http://localhost:3000'
const context = { params: Promise.resolve({}) }
const access = { subject_user_id: subject, state: 'trial', plan_key: 'plus', offering_version_id: null,
  classroom_limit: 5, access_ends_at: '2026-10-27T19:00:00Z', renewal_at: null,
  can_start_paid_work: true, retryable: false, revision: 1 }
function request(body: unknown = { operationId }, headers = {}) {
  return new NextRequest(`${origin}/api/billing/trial`, { method: 'POST',
    headers: { origin, 'content-type': 'application/json', ...headers }, body: JSON.stringify(body) })
}
afterEach(() => {
  vi.unstubAllGlobals()
  vi.unstubAllEnvs()
})
beforeEach(() => {
  vi.stubEnv('BILLING_LIVE_PILOT_TEACHER_IDS', '')
  vi.resetAllMocks()
  mock.config.mockReturnValue({ appOrigin: origin })
  mock.authenticate.mockResolvedValue({ id: subject })
  mock.runtime.mockReturnValue(mock)
  mock.liveRuntime.mockReturnValue(mock)
  mock.startTrial.mockResolvedValue(access)
  mock.getStatus.mockResolvedValue(access)
})
describe('billing lifecycle API boundaries', () => {
  it('hides both endpoints without constructing clients when disabled', async () => {
    mock.config.mockReturnValue(null)
    for (const handler of [status, trial]) expect((await handler(request(), context)).status).toBe(404)
    expect(mock.authenticate).not.toHaveBeenCalled()
    expect(mock.runtime).not.toHaveBeenCalled()
  })
  it.each(['AuthenticationError', 'AuthorizationError'])('rejects %s before database access', async name => {
    mock.authenticate.mockRejectedValue(Object.assign(new Error('Denied'), { name }))
    for (const handler of [status, trial]) expect((await handler(request(), context)).status).toBe(name === 'AuthenticationError' ? 401 : 403)
    expect(mock.authenticate).toHaveBeenCalledWith('teacher')
    expect(mock.runtime).not.toHaveBeenCalled()
  })
  it('uses authenticated identity and exposes public Pro naming without internal account IDs', async () => {
    const response = await trial(request(), context)
    expect(response.status).toBe(200)
    expect(response.headers.get('cache-control')).toBe('private, no-store')
    expect(mock.startTrial).toHaveBeenCalledWith({ subjectUserId: subject, operationId })
    const result = await response.json()
    expect(result).toMatchObject({ state: 'trial', plan: 'pro', classroomLimit: 5, canStartPaidWork: true })
    expect(result).not.toHaveProperty('subject_user_id')
    expect(result).not.toHaveProperty('plan_key')
  })
  it('reads actual effective state, ignoring payment claims and account IDs in the URL', async () => {
    mock.getStatus.mockResolvedValue({ ...access, state: 'free', plan_key: 'free', classroom_limit: 0, can_start_paid_work: false })
    const response = await status(new NextRequest(`${origin}/api/billing/subscription?paid=true&subjectUserId=${operationId}`), context)
    expect(response.status).toBe(200)
    expect(mock.getStatus).toHaveBeenCalledWith({ subjectUserId: subject })
    expect(await response.json()).toMatchObject({ state: 'free', plan: 'free', classroomLimit: 0, canStartPaidWork: false })
  })
  it.each([
    ['trial', 168 * 3600 + 1, false, undefined],
    ['trial', 168 * 3600, false, 'ending_within_seven_days'],
    ['paid', 24 * 3600 + 1, false, 'ending_within_seven_days'],
    ['paid', 24 * 3600, false, 'ending_within_24_hours'],
    ['paid', 24 * 3600, true, undefined],
    ['renewal_grace', 168 * 3600, false, 'payment_overdue'],
    ['renewal_grace', 0, false, undefined],
    ['free', 0, false, 'ended'],
    ['synchronization_pending', 3600, false, undefined],
  ])('projects %s at %i seconds from a verified cutoff with renewal %s', async (state, seconds, renewing, notice) => {
    const now = Date.parse('2026-10-31T15:15:22Z')
    const clock = vi.spyOn(Date, 'now').mockReturnValue(now)
    const cutoff = new Date(now + seconds * 1000).toISOString()
    mock.getStatus.mockResolvedValue({
      ...access, state, access_ends_at: cutoff, renewal_at: renewing ? cutoff : null,
      can_start_paid_work: !['free', 'synchronization_pending'].includes(state),
    })
    try {
      const url = `${origin}/api/billing/subscription?now=2027-01-01`
      const legacy = await status(new NextRequest(url), context)
      expect(await legacy.json()).not.toHaveProperty('accessNotice')
      const response = await status(new NextRequest(url, {
        headers: { [BILLING_ACCESS_NOTICE_HEADER]: '1' },
      }), context)
      expect(response.status).toBe(200)
      const payload = await response.json()
      expect(payload.accessEndsAt).toBe(cutoff)
      expect(payload.accessNotice).toBe(notice)
    } finally {
      clock.mockRestore()
    }
  })

  it('keeps live status available while new trial admission is off', async () => {
    const config = { appOrigin: 'https://pika.codepet.ca', projectRef: 'live-project', admissionEnabled: false }
    mock.liveConfig.mockReturnValue(config)
    mock.config.mockReturnValue(null)
    mock.getStatus.mockResolvedValue({ ...access, customer_options: {
      trial_available: true, checkout_available: false, pending_checkout_id: null,
      has_billing_customer: false, paid_terms: null,
    } })

    const response = await status(new NextRequest(`${config.appOrigin}/api/billing/subscription`), context)
    expect(response.status).toBe(200)
    expect(await response.json()).toMatchObject({ state: 'trial', options: { trialAvailable: false, checkoutAvailable: false } })
    expect((await trial(request(), context)).status).toBe(404)
    expect(mock.liveRuntime).toHaveBeenCalledExactlyOnceWith({ ...config, checkoutAdmissionEnabled: false })
    expect(mock.runtime).not.toHaveBeenCalled()
    expect(mock.startTrial).not.toHaveBeenCalled()
  })

  it('keeps an uninvited teacher’s status but denies both offers and direct trial requests', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => Response.json([])))
    const config = { appOrigin: origin, projectRef: 'live-project', admissionEnabled: true }
    mock.liveConfig.mockReturnValue(config)
    mock.paymentConfig.mockReturnValue({ ...config, checkoutAdmissionEnabled: true, providerWritesEnabled: true })
    mock.getStatus.mockResolvedValue({ ...access, customer_options: {
      trial_available: true, checkout_available: true, pending_checkout_id: operationId,
      has_billing_customer: true, paid_terms: null,
    } })
    const result = await status(new NextRequest(`${origin}/api/billing/subscription?invited=true`), context)
    expect(await result.json()).toMatchObject({ state: 'trial', classroomLimit: 5, options: {
      trialAvailable: false, checkoutAvailable: false, pendingCheckoutId: operationId, hasBillingCustomer: true,
    } })
    expect((await trial(request(), context)).status).toBe(409)
    expect(mock.startTrial).not.toHaveBeenCalled()
  })

  it('preserves live trial status and admission when payment configuration is invalid', async () => {
    const supabaseOrigin = 'https://billing.example.invalid'
    vi.stubEnv('BILLING_LIVE_PILOT_TEACHER_IDS', subject)
    vi.stubEnv('NEXT_PUBLIC_SUPABASE_URL', supabaseOrigin)
    vi.stubEnv('NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY', 'fixture')
    vi.stubEnv('SUPABASE_SECRET_KEY', 'fixture')
    vi.stubGlobal('fetch', vi.fn(async () => Response.json([{ id: subject }])))
    const config = { appOrigin: 'https://pika.codepet.ca', projectRef: 'live-project', admissionEnabled: true, supabaseOrigin }
    mock.liveConfig.mockReturnValue(config)
    mock.paymentConfig.mockImplementation(() => { throw new Error('Invalid live payment worker configuration') })
    mock.getStatus.mockResolvedValue({ ...access, customer_options: {
      trial_available: true, checkout_available: true, pending_checkout_id: null,
      has_billing_customer: false, paid_terms: null,
    } })
    const response = await status(new NextRequest(`${config.appOrigin}/api/billing/subscription`), context)
    expect(response.status).toBe(200)
    expect(await response.json()).toMatchObject({ state: 'trial', options: { trialAvailable: true, checkoutAvailable: false } })
    expect((await trial(request(undefined, { origin: config.appOrigin }), context)).status).toBe(200)
    expect(mock.startTrial).toHaveBeenCalledWith({ subjectUserId: subject, operationId })
    expect(mock.runtime).not.toHaveBeenCalled()
  })

  it('reads paid status during an admission pause and requires the separate worker bearer', async () => {
    const config = { appOrigin: 'https://pika.codepet.ca', projectRef: 'live-project',
      workerSecret: 'live-payment-secret'.repeat(3), checkoutAdmissionEnabled: false, providerWritesEnabled: false }
    const paidWorkerRequest = (authorization?: string) => new NextRequest(`${config.appOrigin}/api/billing/stripe/live/process`, {
      method: 'POST', headers: authorization ? { authorization: `Bearer ${authorization}` } : {},
    })
    expect((await processLivePayment(paidWorkerRequest(), context)).status).toBe(404)
    mock.paymentConfig.mockReturnValue(config)
    mock.getStatus.mockResolvedValue({ ...access, state: 'paid', plan_key: 'pro', customer_options: {
      trial_available: true, checkout_available: true, pending_checkout_id: operationId, has_billing_customer: true, paid_terms: null,
    } })
    const response = await status(new NextRequest(`${config.appOrigin}/api/billing/subscription`), context)
    expect(await response.json()).toMatchObject({ state: 'paid', plan: 'max', options: {
      trialAvailable: false, checkoutAvailable: false, pendingCheckoutId: operationId,
    } })
    expect((await trial(request(), context)).status).toBe(404)
    expect((await processLivePayment(paidWorkerRequest('trial-secret'), context)).status).toBe(401)
    expect(mock.paymentWorker).not.toHaveBeenCalled()
    mock.paymentWorker.mockResolvedValue({ closeouts: { closed: 1 } })
    expect((await processLivePayment(paidWorkerRequest(config.workerSecret), context)).status).toBe(200)
    expect(mock.paymentWorker).toHaveBeenCalledExactlyOnceWith(config)
  })
  it('runs live recovery with its own worker bearer when admission is off', async () => {
    const config = { appOrigin: 'https://pika.codepet.ca', workerSecret: 'trial-worker-secret'.repeat(2), admissionEnabled: false }
    const workerRequest = (bearer?: string) => new NextRequest(`${config.appOrigin}/api/billing/trial/process`, {
      method: 'POST', headers: bearer ? { authorization: `Bearer ${bearer}` } : {},
    })
    expect((await processLiveTrial(workerRequest(config.workerSecret), context)).status).toBe(404)
    mock.liveConfig.mockReturnValue(config)
    expect((await processLiveTrial(workerRequest('wrong'), context)).status).toBe(401)
    expect(mock.liveWorker).not.toHaveBeenCalled()
    mock.liveWorker.mockResolvedValue({ lifecycle: { processed: 1 }, assignmentReleases: { released: 1 } })
    const response = await processLiveTrial(workerRequest(config.workerSecret), context)
    expect(response.status).toBe(200)
    expect(response.headers.get('cache-control')).toBe('private, no-store')
    expect(mock.liveWorker).toHaveBeenCalledExactlyOnceWith(config)
  })
  it('projects only customer-safe options and the purchased terms', async () => {
    mock.getStatus.mockResolvedValue({ ...access, state: 'paid', plan_key: 'pro',
      customer_options: { trial_available: false, checkout_available: false, pending_checkout_id: null,
        has_billing_customer: true, paid_terms: { currency: 'cad', interval: 'year', unit_amount: 55900, upgrade_available: false } } })
    const response = await status(new NextRequest(`${origin}/api/billing/subscription`), context)
    expect(await response.json()).toMatchObject({ state: 'paid', plan: 'max', options: {
      trialAvailable: false, checkoutAvailable: false, pendingCheckoutId: null, hasBillingCustomer: true,
      paidTerms: { currency: 'cad', interval: 'year', unitAmount: 55900, upgradeAvailable: false },
    } })
  })

  it.each(['https://attacker.example', 'null', 'http://localhost:3001'])('rejects mutation origin %s', async badOrigin => {
    expect((await trial(request(undefined, { origin: badOrigin }), context)).status).toBe(403)
    expect(mock.runtime).not.toHaveBeenCalled()
  })
  it.each([{ operationId, subjectUserId: subject }, { operationId, now: '2026-01-01T00:00:00Z' }, { operationId, plan: 'max' }, { operationId: 'invalid' }])('rejects client identity, time, plan or malformed operation: %j', async input => {
    expect((await trial(request(input), context)).status).toBe(400)
    expect(mock.runtime).not.toHaveBeenCalled()
  })
  it('bounds actual body bytes before decoding, without trusting content-length', async () => {
    expect((await trial(request({ padding: 'x'.repeat(5000) }), context)).status).toBe(413)
    expect(mock.runtime).not.toHaveBeenCalled()
  })
  it('rejects unsupported content type and malformed JSON', async () => {
    expect((await trial(request(undefined, { 'content-type': 'text/plain' }), context)).status).toBe(415)
    const malformed = new NextRequest(`${origin}/api/billing/trial`, { method: 'POST', headers: { origin, 'content-type': 'application/json' }, body: '{' })
    expect((await trial(malformed, context)).status).toBe(400)
    expect(mock.runtime).not.toHaveBeenCalled()
  })
  it('maps lifetime eligibility conflict to a safe409', async () => {
    mock.startTrial.mockRejectedValue(new BillingLifecycleEligibilityError())
    expect((await trial(request(), context)).status).toBe(409)
  })
  it('rejects a foreign-account runtime result instead of exposing it', async () => {
    mock.getStatus.mockResolvedValue({ ...access, subject_user_id: operationId })
    expect((await status(new NextRequest(`${origin}/api/billing/subscription`), context)).status).toBe(500)
  })
})
