import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { canStartLiveBilling, scopeLiveBillingAdmissions } from '@/lib/server/billing/pilot-admission'

const subjectUserId = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'
const other = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb'
const third = 'cccccccc-cccc-4ccc-8ccc-cccccccccccc'
const fourth = 'dddddddd-dddd-4ddd-8ddd-dddddddddddd'
const origin = 'https://pilot.example.invalid'
const invitation = 'BILLING_LIVE_PILOT_TEACHER_IDS'
const fetcher = vi.fn<typeof fetch>()
const config = { supabaseOrigin: origin, admissionEnabled: true, checkoutAdmissionEnabled: true }
const options = { has_billing_customer: true, trial_available: true, checkout_available: true,
  pending_checkout_id: null, paid_terms: null }
const runtime = { getStatus: vi.fn(), startTrial: vi.fn(), applyDue: vi.fn() }

beforeEach(() => {
  vi.resetAllMocks()
  vi.stubGlobal('fetch', fetcher)
  vi.stubEnv('NEXT_PUBLIC_SUPABASE_URL', origin)
  vi.stubEnv('NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY', 'fixture')
  vi.stubEnv('SUPABASE_SECRET_KEY', 'fixture')
  vi.stubEnv(invitation, subjectUserId)
})
afterEach(() => {
  vi.unstubAllEnvs()
  vi.unstubAllGlobals()
})

describe('first live billing group', () => {
  it.each([undefined, '', '*', 'all', other, 'teacher@example.invalid', subjectUserId + ',',
    subjectUserId + ',*', subjectUserId + ',' + subjectUserId.toUpperCase(),
    [subjectUserId, other, third, fourth].join(','), ' '.repeat(300) + subjectUserId])(
    'rejects absent, foreign, malformed or over-cap membership without any reads (%#)', async list => {
      vi.stubEnv(invitation, list)
      expect(await canStartLiveBilling(subjectUserId, origin)).toBe(false)
      expect(fetcher).not.toHaveBeenCalled()
    })
  it('requires an exact target, account, current teacher role and verified address, requesting only the ID', async () => {
    vi.stubEnv(invitation, [other, subjectUserId.toUpperCase(), third].join(', '))
    fetcher.mockResolvedValueOnce(Response.json([{ id: subjectUserId }]))
    expect(await canStartLiveBilling(subjectUserId, origin)).toBe(true)
    expect(fetcher).toHaveBeenCalledOnce()
    const [url, init] = fetcher.mock.calls[0]
    const target = new URL(String(url))
    expect(target.origin + target.pathname).toBe(origin + '/rest/v1/users')
    expect(Object.fromEntries(target.searchParams)).toEqual({
      select: 'id', id: 'eq.' + subjectUserId, role: 'eq.teacher', email_verified_at: 'not.is.null',
    })
    expect(init).toMatchObject({ method: 'GET', redirect: 'manual' })
    expect(init?.signal).toBeDefined()
    expect(await canStartLiveBilling(subjectUserId, 'https://wrong.example.invalid')).toBe(false)
    expect(fetcher).toHaveBeenCalledOnce()
  })
  it('closes admission when verification is absent, ambiguous or unavailable', async () => {
    for (const result of [Response.json([]), Response.json([{ id: other }]),
      Response.json([{ id: subjectUserId }, { id: other }]), Response.json({}, { status: 403 })]) {
      fetcher.mockResolvedValueOnce(result)
      expect(await canStartLiveBilling(subjectUserId, origin)).toBe(false)
    }
    vi.stubEnv('SUPABASE_SECRET_KEY', '')
    expect(await canStartLiveBilling(subjectUserId, origin)).toBe(false)
  })
  it('keeps paid access, pending checkout and worker operations available with admission closed', async () => {
    const status = { state: 'paid', classroom_limit: 5, can_start_paid_work: true,
      customer_options: { ...options, pending_checkout_id: other, paid_terms: { currency: 'cad' } } }
    runtime.getStatus.mockResolvedValue(status)
    const scoped = scopeLiveBillingAdmissions(runtime, { ...config, admissionEnabled: false, checkoutAdmissionEnabled: false })
    expect(await scoped.getStatus({ subjectUserId })).toEqual({ ...status, customer_options: {
      ...status.customer_options, trial_available: false, checkout_available: false,
    } })
    await scoped.applyDue({ limit: 5 })
    expect(runtime.applyDue).toHaveBeenCalledWith({ limit: 5 })
    expect(fetcher).not.toHaveBeenCalled()
  })
  it('rechecks a listed teacher on trial start without relying on a previous offer', async () => {
    runtime.getStatus.mockResolvedValue({ customer_options: options })
    const scoped = scopeLiveBillingAdmissions(runtime, config)
    fetcher.mockResolvedValueOnce(Response.json([{ id: subjectUserId }])).mockResolvedValueOnce(Response.json([]))
      .mockResolvedValueOnce(Response.json([]))
    expect((await scoped.getStatus({ subjectUserId })).customer_options).toEqual(options)
    await expect(scoped.startTrial({ subjectUserId, operationId: other })).rejects.toMatchObject({ code: 'billing_trial_ineligible' })
    expect(runtime.startTrial).not.toHaveBeenCalled()
  })

  it.each(['withdrawn', 'unavailable'])('recovers only existing access on exact replay when verification is %s', async reason => {
    if (reason === 'withdrawn') vi.stubEnv(invitation, '')
    else fetcher.mockResolvedValueOnce(Response.json({}, { status: 403 }))
    const status = { subject_user_id: subjectUserId, state: 'trial', classroom_limit: 5 }
    runtime.getStatus.mockResolvedValue({ ...status, customer_options: options })
    fetcher.mockResolvedValueOnce(Response.json([{ subject_user_id: subjectUserId, operation_id: other }]))
    const scoped = scopeLiveBillingAdmissions(runtime, config)
    expect(await scoped.startTrial({ subjectUserId, operationId: other.toUpperCase() })).toStrictEqual(status)
    const [url, init] = fetcher.mock.calls.at(-1)!
    const target = new URL(String(url))
    expect(target.origin + target.pathname).toBe(origin + '/rest/v1/billing_trials')
    expect(Object.fromEntries(target.searchParams)).toEqual({
      select: 'subject_user_id,operation_id', subject_user_id: 'eq.' + subjectUserId, operation_id: 'eq.' + other,
    })
    expect(init).toMatchObject({ method: 'GET', redirect: 'manual' })
    expect(init?.signal).toBeDefined()
    expect(runtime.getStatus).toHaveBeenCalledWith({ subjectUserId })
    expect(runtime.startTrial).not.toHaveBeenCalled()
  })

  it('refuses missing, unavailable, foreign or different operations without a grant or status read', async () => {
    vi.stubEnv(invitation, '')
    const scoped = scopeLiveBillingAdmissions(runtime, config)
    for (const result of [Response.json([]), Response.json({}, { status: 403 }),
      Response.json([{ subject_user_id: third, operation_id: other }]),
      Response.json([{ subject_user_id: subjectUserId, operation_id: third }])]) {
      fetcher.mockResolvedValueOnce(result)
      await expect(scoped.startTrial({ subjectUserId, operationId: other })).rejects.toMatchObject({ code: 'billing_trial_ineligible' })
    }
    expect(runtime.getStatus).not.toHaveBeenCalled()
    expect(runtime.startTrial).not.toHaveBeenCalled()
  })
})
