import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createLiveTrialLifecycleRuntime } from '@/lib/server/billing/lifecycle-runtime'

const subjectUserId = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'
const id = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb'
const config = { supabaseOrigin: 'https://billing.example.invalid', projectRef: 'abcdefghijklmnopqrst', stripeAccount: 'acct_test' }
const options = { trial_available: false, has_billing_customer: true, checkout_available: false,
  pending_checkout_id: null, paid_terms: null }
const free = { subject_user_id: subjectUserId, state: 'free', plan_key: 'free', offering_version_id: null,
  classroom_limit: 0, access_ends_at: null, renewal_at: null, can_start_paid_work: false,
  retryable: false, revision: 0, customer_options: options }
const trial = { ...free, state: 'trial', plan_key: 'plus', classroom_limit: 5, can_start_paid_work: true }
const input = { subjectUserId, discoverCheckout: true }
const live = () => createLiveTrialLifecycleRuntime({ ...config, providerMode: 'live' })
const fetcher = vi.fn<typeof fetch>()

beforeEach(() => {
  vi.stubEnv('NEXT_PUBLIC_SUPABASE_URL', config.supabaseOrigin)
  vi.stubEnv('NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY', 'fixture')
  vi.stubEnv('SUPABASE_SECRET_KEY', 'fixture')
  vi.stubGlobal('fetch', fetcher.mockReset())
})
afterEach(() => {
  vi.unstubAllEnvs()
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

describe('first payment discovery', () => {
  it.each([free, trial])('returns only the attempt ID without changing $state access', async status => {
    fetcher.mockResolvedValueOnce(Response.json(status)).mockResolvedValueOnce(Response.json([{ id }]))
    expect(await live().getStatus(input)).toEqual({ ...status, customer_options: { ...options, pending_checkout_id: id } })
    expect(fetcher).toHaveBeenCalledTimes(2)
    const [url, init] = fetcher.mock.calls[1]
    const request = new URL(String(url))
    expect(request.origin + request.pathname).toBe(config.supabaseOrigin + '/rest/v1/stripe_checkout_attempts')
    expect(init?.method).toBe('GET')
    expect(init?.signal).toBeDefined()
    expect(Object.fromEntries(request.searchParams)).toEqual({
      select: 'id,binding:stripe_billing_subscription_bindings!subscription_id!inner(effects:stripe_billing_invoice_effects!subscription_id())',
      subject_user_id: 'eq.' + subjectUserId, status: 'eq.bound',
      'binding.subject_user_id': 'eq.' + subjectUserId, 'binding.provider_mode': 'eq.live',
      'binding.stripe_account': 'eq.' + config.stripeAccount, 'binding.is_current': 'eq.true',
      'binding.terminal_confirmed_at': 'is.null', 'binding.obligations_cleared_at': 'is.null',
      'binding.last_period_end': 'is.null', 'binding.effects': 'is.null',
      'binding.reconcile_state': 'in.(queued,retry,attention)', limit: '2',
    })
  })

  it('skips ordinary reads, trial-only deployments, existing attempts and ineligible accounts', async () => {
    fetcher.mockResolvedValueOnce(Response.json(free)).mockResolvedValueOnce(Response.json(free))
    expect(await live().getStatus({ subjectUserId })).toEqual(free)
    expect(await createLiveTrialLifecycleRuntime(config).getStatus(input)).toEqual(free)
    const statuses = [
      ...['paid', 'unmanaged', 'synchronization_pending', 'renewal_grace'].map(state => ({ ...free, state })),
      { ...free, customer_options: { ...options, pending_checkout_id: id } },
      { ...free, customer_options: { ...options, has_billing_customer: false } },
      { ...free, customer_options: undefined },
    ]
    for (const status of statuses) {
      fetcher.mockResolvedValueOnce(Response.json(status))
      expect(await live().getStatus(input)).toEqual(status)
    }
    expect(fetcher).toHaveBeenCalledTimes(2 + statuses.length)
  })

  it('requires a verified subject before the optional read', async () => {
    fetcher.mockResolvedValueOnce(Response.json({ ...free, subject_user_id: id }))
    await expect(live().getStatus(input)).rejects.toThrow('Billing access status is unavailable')
    expect(fetcher).toHaveBeenCalledTimes(1)
  })

  it('preserves access on empty, malformed, ambiguous and failed reads without logging identifiers', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    for (const result of [Response.json([]), Response.json([{ id: 'invalid' }]), Response.json([{ id }, { id }]),
      Response.json({ message: subjectUserId }, { status: 403 })]) {
      fetcher.mockResolvedValueOnce(Response.json(free)).mockResolvedValueOnce(result)
      expect(await live().getStatus(input)).toEqual(free)
    }
    expect(warn.mock.calls).toEqual(Array(3).fill(['Billing checkout discovery unavailable']))
  })
})
